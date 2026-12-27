"""How a picture came about: what was typed, every question to a helper model, what the workbench decided, and what the image model got.

It listens where all of that passes anyway: noctq_helper for the questions, noctq_comfy.execute for the final graph, details_for() in
noctq_board for the words that belong together. Two context variables say whose work it is. Without them nothing is kept.

The work itself only puts a small object into a line. One thread writes, so nothing waits for a disk, and whatever goes wrong in here is
logged by its kind and forgotten. The file is no part of the history, because the history goes into every backup and this must not.
A picture that is deleted for good takes its record along, see forget().

Words are often written before their picture has a job. They wait in memory under the hash of the text that came out, and the job that is
drawn with this text takes them. The pictures of one sentence point to the same words. What nobody sends never reaches the disk.
"""
import functools
import hashlib
import json
import logging
import queue
import sqlite3
import sys
import threading
import time
import zlib
from collections import OrderedDict
from concurrent.futures import Future
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field

import noctq_stop
import noctq_why as why
from noctq_config import CONFIG
from noctq_script import traditional

FILE = CONFIG.data_dir / 'how-drawn.sqlite3'
LONG = 80  # A text of more characters is stored once, packed, for all that use it.
WAITING = 400  # Writings in memory. The oldest one goes first. A record then says that it is not known.
log = logging.getLogger('noctq-board.record')
_job = ContextVar('noctq_record_of_this_job', default=None)
_open = ContextVar('noctq_record_that_is_open', default=None)

# How the rules of a writer are named, found by how they begin. (module, constant): (name, what they ask for, in our own words).
RULES = {
    ('noctq_expand', 'SYSTEM'): ('寫新圖的規則', '把一句話寫成整張圖的描述'),
    ('noctq_expand', 'EDIT_SYSTEM'): ('寫改圖的規則', '看著底圖，寫清楚要改什麼'),
    ('noctq_expand', 'MORE_SYSTEM'): ('再補細節的規則', '在寫好的字後面加新的細節'),
    ('noctq_expand', 'REVISE_SYSTEM'): ('照意見改寫的規則', '照你的意見改寫現有的字'),
    ('noctq_expand', 'POINT_SYSTEM'): ('補上漏掉東西的規則', '寫出漏掉的東西在哪裡、長什麼樣子'),
    ('noctq_expand', 'RESTYLE_SYSTEM'): ('換畫風的規則', '寫出畫面裡的東西換畫風後的樣子'),
    ('noctq_followed', 'PICTURE'): ('核對新圖的規則', '逐項看圖裡有沒有'),
    ('noctq_followed', 'EDIT'): ('核對改圖的規則', '比較改之前和改之後'),
    ('noctq_followed', 'READ'): ('讀出圖上文字的規則', '照圖上的樣子抄下來'),
    ('noctq_prompt', 'STYLE_SYSTEM'): ('補畫風空格的規則', '替畫風裡的空格選字'),
}


@dataclass(eq=False)
class Box:
    """One text or one look at a picture: its questions, in their order, and what came of them."""
    kind: str
    about: dict
    typed: str = ''
    made: str | None = None
    asked: list = field(default_factory=list)
    at: float = field(default_factory=time.time)
    item: int | None = None  # Its row, once somebody uses it.

    def became(self, text):
        self.made = text
        return text

    def found(self, points):
        self.about['points'] = points


class Question:
    def __init__(self, asked):
        self.asked = asked

    def answered(self, answer, done=True):
        self.asked['answer'], self.asked['end'] = answer, 'ok' if done else 'short'
        return answer


class Nobody:
    """Nobody keeps this one."""

    def answered(self, answer, done=True):
        return answer


# ---------- for whoever works ----------
def lost(exc):
    """Never more than the kind of the error: a message can quote what somebody wrote."""
    log.warning('Something about how a picture was drawn was not kept: %s', type(exc).__name__)


def quiet(work):
    @functools.wraps(work)
    def careful(*args, **more):
        try:
            return work(*args, **more)
        except Exception as exc:
            lost(exc)
    return careful


@quiet
def start(jid, opts, reference, prompt, batch=None):
    """The work of this context is for this picture from now on. Returns what end() needs. batch: (which picture, how many, whether each has its own words) of one sentence."""
    token = _job.set((jid, opts, bool(reference), batch))
    fixed = any(opts.get(k) for k in ('refine', 'extend_only', 'cutout_only', 'style_only'))  # Then the prompt is a sentence of the workbench.
    typed, look = '' if fixed else (opts.get('typed') or prompt).strip(), opts.get('style')
    _later(_begin, jid, {
        'typed': typed, **({'composed': prompt} if opts.get('typed') and opts.get('expand') and prompt != typed else {}), 'avoid': opts.get('negative'),
        **({'style': {k: look[k] for k in ('name', 'text', 'lora', 'strength') if k in look}} if look else {}),
        'set': {k: opts[k] for k in ('preset', 'aspect', 'size', 'detail', 'turbo', 'fine', 'sampler', 'schedule', 'helper', 'think', 'seed', 'extend', 'backdrop', 'own_words', 'more') if opts.get(k) is not None},
        **({'batch': list(batch)} if batch else {}), 'base': opts.get('previous') or ('upload' if reference else None), 'helpers': len(opts.get('helpers') or ())})
    if not opts.get('expand') and (opts.get('typed') or opts.get('expanded') or opts.get('style_details')):
        _later(_known, jid, opts.get('style_details') or prompt, typed, bool(opts.get('expanded') or opts.get('style_details')))
    return token


@quiet
def end(token):
    if token:
        _job.reset(token)


@contextmanager
def writing(prompt, what='write'):
    """The questions in here make one text. Whoever has it says became(text). Without a question it was written before, and that one counts."""
    box = Box('words', {'for': what}, prompt or '')
    token = _open.set(box)
    try:
        yield box
    finally:
        _open.reset(token)
        _close(box)


@quiet
def _close(box):
    job = _job.get()
    if box.asked:
        _later(_keep, box, job and job[0])
    elif job and box.made and box.made != box.typed:
        _later(_known, job[0], box.made, box.typed)


@contextmanager
def looking(jid):
    """The questions in here compare a finished picture with the request. Kept only when something was found, so a look that made way leaves nothing."""
    box = Box('looked', {})
    token = _open.set(box)
    try:
        yield box
    finally:
        _open.reset(token)
        if 'points' in box.about:
            _later(_keep, box, jid)


@contextmanager
def for_another():
    """What is written in here is for a picture of its own. That one finds it by its words."""
    token = _job.set(None)
    try:
        yield
    finally:
        _job.reset(token)


@contextmanager
def question(system, text, model, pictures=0, **settings):
    """One question to a helper model. Say answered(answer) inside. An error goes on as it is."""
    box = _open.get()
    if box is None:
        yield Nobody()
        return
    asked, began = {'model': model, 'system': system, 'user': text, 'pictures': pictures, 'set': {k: v for k, v in settings.items() if v is not None}, 'end': 'failed'}, time.monotonic()
    try:
        yield Question(asked)
    except BaseException as exc:
        asked.update({'end': 'stopped'} if isinstance(exc, (noctq_stop.Stopped, noctq_stop.Detached)) or not isinstance(exc, Exception) else {'end': 'failed', 'error': type(exc).__name__})
        raise
    finally:
        asked['seconds'] = round(time.monotonic() - began, 1)
        box.asked.append(asked)


@quiet
def sent(graph):
    """The graph of the picture, right before ComfyUI gets it."""
    if job := _job.get():
        jid, opts, edit, batch = job
        what = why.told(graph)
        _later(_note, jid, 'choices', {'list': why.choices(opts, what, edit, has_turbo=bool(CONFIG.turbo_lora), batch=batch)})
        _later(_note, jid, 'sent', what)


@quiet
def note(jid, kind, **about):
    _later(_note, jid, kind, about)


def forget(ids, seconds=10):
    """Take the records of these pictures away, also from the free space of the file. True when nothing of them is left.

    It waits for its turn behind all that is still to be written, and what comes later for them is dropped."""
    until = time.monotonic() + seconds
    return any(_wait(_forget, max(.1, until - time.monotonic()), frozenset(ids)) is True for _ in range(2))  # A damaged file goes with the first try, and the second one finds nothing.


def tidy(living):
    """After a start: records of pictures that are not in the history any more. living: a function that returns the ids that are."""
    _wait(_tidy, 60, living)


def read(jid):
    """[step], in the order of time. Rules of a writer come as {'id', 'name', 'chars'}, see rule()."""
    return _wait(_read, 5, jid) or []


def rule(jid, number):
    """The whole of one text that this picture uses, or None."""
    return _wait(_rule, 5, jid, number)


def briefs(ids, rules=False):
    """For the diagnosis: ({id: why.brief()}, [{'name', 'about', 'text', 'used'}]). The rules come once each, and only when they are wanted."""
    return _wait(_briefs, 8, ids, rules) or ({}, [])


# ---------- the one thread that has the file ----------
_line = queue.SimpleQueue()
_thread = None
_starting = threading.Lock()
_db = None  # These are only touched by the thread.
_gone = set()
_kept = OrderedDict()  # {hash of a text: its Box}
_from = {}  # {hash of what was typed: the last Box that was written from it}


def _later(work, *args):
    global _thread
    if not (_thread and _thread.is_alive()):
        with _starting:
            if not (_thread and _thread.is_alive()):
                _thread = threading.Thread(target=_run, name='how-drawn', daemon=True)
                _thread.start()
    _line.put((work, args, None))


def _wait(work, seconds, *args):
    """The answer of that work, or None when there is none in time. It is done later all the same."""
    try:
        answer = Future()
        _later(_answer, answer, work, args)
        return answer.result(seconds)
    except Exception as exc:  # TimeoutError too.
        lost(exc)
        return None


def _answer(answer, work, args):
    try:
        answer.set_result(work(*args))
    except BaseException as exc:
        answer.set_exception(exc)
        raise


def close(seconds=2):
    """The workbench ends. What is in the line is written, as long as that takes no more than this."""
    global _thread
    if _thread and _thread.is_alive():
        _line.put((None, (), None))
        _thread.join(seconds)
    _thread = None


def _run():
    global _db
    while True:
        work, args, _ = _line.get()
        if work is None:
            break
        for again in (False, True):
            try:
                work(*args)
            except BaseException as exc:
                lost(exc)
                if isinstance(exc, sqlite3.Error) and _mend(exc) and work is not _answer and not again:
                    continue  # In the new file.
            break
    if _db:
        _db.close()
        _db = None


def _mend(exc):
    """True when the file was damaged and begins anew. For any other trouble only this one note is lost."""
    global _db
    if _db:
        try:
            _db.rollback()
        except sqlite3.Error:
            pass
    if getattr(exc, 'sqlite_errorcode', 0) & 0xff not in (sqlite3.SQLITE_CORRUPT, sqlite3.SQLITE_NOTADB):
        return False
    if _db:
        _db.close()
        _db = None
    for box in {id(b): b for b in (*_kept.values(), *_from.values())}.values():
        box.item = None
    try:
        for end in ('', '-wal', '-shm'):
            FILE.with_name(FILE.name + end).unlink(missing_ok=True)
        log.warning('The file about how pictures were drawn was damaged. It begins anew.')
        return True
    except OSError as again:
        lost(again)
        return False


def _open_file(create=True):
    global _db
    if _db is None and (create or FILE.exists()):
        c = sqlite3.connect(FILE, timeout=5, check_same_thread=False)
        try:
            c.execute('PRAGMA journal_mode=WAL')
            c.execute('PRAGMA synchronous=NORMAL')
            c.execute('PRAGMA secure_delete=ON')  # Deleted words are overwritten.
            c.executescript('''
                CREATE TABLE IF NOT EXISTS texts(id INTEGER PRIMARY KEY, sha BLOB NOT NULL UNIQUE, body BLOB NOT NULL);
                CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, at REAL NOT NULL, made BLOB, about TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS holds(item INTEGER NOT NULL, text INTEGER NOT NULL, PRIMARY KEY(item, text)) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS told(job TEXT NOT NULL, item INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(job, item)) WITHOUT ROWID;
                CREATE INDEX IF NOT EXISTS told_item ON told(item);
                CREATE INDEX IF NOT EXISTS holds_text ON holds(text);
                CREATE INDEX IF NOT EXISTS items_made ON items(made) WHERE made IS NOT NULL;''')
        except BaseException:
            c.close()
            raise
        _db = c
    return _db


def _sha(text):
    return hashlib.sha256(text.strip().encode()).digest()[:16]


def _put(c, kind, about, at=None, made=None):
    """Write one step and return its row."""
    used = set()

    def packed(value, key=''):
        if isinstance(value, str) and (len(value) > LONG or key == 'system'):
            body = value.encode()
            sha = hashlib.sha256(body).digest()[:16]
            c.execute('INSERT OR IGNORE INTO texts(sha, body) VALUES (?,?)', (sha, zlib.compress(body)))
            used.add(number := c.execute('SELECT id FROM texts WHERE sha=?', (sha,)).fetchone()[0])
            return {'t': number, **({'name': rule_name(value)[0], 'chars': len(value)} if key == 'system' else {})}
        if isinstance(value, dict):
            return {k: packed(v, k) for k, v in value.items()}
        return [packed(v) for v in value] if isinstance(value, (list, tuple)) else value
    item = c.execute('INSERT INTO items(kind, at, made, about) VALUES (?,?,?,?)', (kind, at or time.time(), made and _sha(made), json.dumps(packed(about), ensure_ascii=False))).lastrowid
    c.executemany('INSERT INTO holds VALUES (?,?)', [(item, t) for t in used])
    return item


def rule_name(system):
    """(name, what it asks for). By its beginning, because the end changes with the length that is wanted."""
    for (module, constant), said in RULES.items():
        known = getattr(sys.modules.get(module), constant, None)
        if isinstance(known, str) and known[:200] == system[:200]:
            return said
    return '給模型的規則', ''


def _tell(c, jid, item):
    if jid not in _gone:
        c.execute('INSERT OR IGNORE INTO told(job, item, n) VALUES (?,?,(SELECT COALESCE(MAX(n), 0) + 1 FROM told WHERE job=?))', (jid, item, jid))


def _clean(c):
    c.execute('DELETE FROM items WHERE id NOT IN (SELECT item FROM told)')
    c.execute('DELETE FROM holds WHERE item NOT IN (SELECT id FROM items)')
    c.execute('DELETE FROM texts WHERE id NOT IN (SELECT text FROM holds)')


def _begin(jid, about):
    """What was typed. A job that was cut off begins again, and only its words stay."""
    if jid in _gone:
        return
    with _open_file() as c:
        if c.execute("DELETE FROM told WHERE job=? AND item IN (SELECT id FROM items WHERE kind<>'words')", (jid,)).rowcount:
            _clean(c)
        _tell(c, jid, _put(c, 'typed', about))


def _note(jid, kind, about):
    if jid in _gone:
        return
    with _open_file() as c:
        _tell(c, jid, _put(c, kind, about))


def _keep(box, jid):
    """A text or a look is complete."""
    if box.made is not None:
        _remember(box)
    if jid and jid not in _gone:
        with _open_file() as c:
            _tell(c, jid, _stored(c, box, jid))


def _remember(box):
    _kept[_sha(box.made)] = box
    if box.typed.strip():
        _from[_sha(box.typed)] = box
    while len(_kept) > WAITING:
        _, old = _kept.popitem(last=False)
        if _from.get(_sha(old.typed)) is old:
            del _from[_sha(old.typed)]


def _stored(c, box, jid=None):
    if box.item is None or not c.execute('SELECT 1 FROM items WHERE id=?', (box.item,)).fetchone():
        about = {**box.about, 'asked': box.asked}
        if box.kind == 'words':
            used, taken, added = why.compared([traditional(q['answer'], box.typed) if q.get('answer') else '' for q in box.asked], box.made or '', box.typed)
            about.update(typed=box.typed, made=box.made, asked=[{**q, 'used': u} for q, u in zip(box.asked, used)], taken=taken, added=added)
        else:
            row = c.execute("SELECT i.about FROM told t JOIN items i ON i.id=t.item WHERE t.job=? AND i.kind='sent' ORDER BY t.n DESC LIMIT 1", (jid,)).fetchone()
            text = _whole(c, json.loads(row[0]))['text'] if row else None
            about['points'] = [{**p, **({'written': why.stands(p['want'], text)} if text and p.get('verdict') != 'yes' else {})} for p in box.about['points']]
        box.item = _put(c, box.kind, about, box.at, box.made)
    return box.item


def _known(jid, text, typed, sure=True):
    """This picture is drawn from words that were written before. Find out how, in memory and then in the file.

    sure: somebody wrote them. Else the page may only have put lines of its own behind what was typed."""
    if jid in _gone:
        return
    c, sha = _open_file(), _sha(text)
    with c:
        if box := _kept.get(sha):
            return _tell(c, jid, _stored(c, box))
        if row := c.execute('SELECT id FROM items WHERE made=? ORDER BY id DESC LIMIT 1', (sha,)).fetchone():
            return _tell(c, jid, row[0])
        if c.execute("SELECT 1 FROM told t JOIN items i ON i.id=t.item WHERE t.job=? AND i.kind='words'", (jid,)).fetchone():
            return None
        if text.strip() == typed.strip():
            return None  # Nobody wrote anything.
        if typed.strip() and (box := _from.get(_sha(typed))) and why.compared([box.made], text)[0][0]:  # The person has changed what was written.
            _tell(c, jid, _stored(c, box))
            return _tell(c, jid, _put(c, 'words', {'for': 'write', 'edited': True, 'asked': [], 'made': text}))
        if sure:
            _tell(c, jid, _put(c, 'words', {'for': 'write', 'lost': True, 'asked': [], 'made': text}))


def _forget(ids):
    _gone.update(ids)
    c = _open_file(create=False)
    if c is None:
        return True
    with c:
        c.executemany('DELETE FROM told WHERE job=?', [(jid,) for jid in ids])
        _clean(c)
    left = {row[0] for row in c.execute('SELECT id FROM items')}
    away = {id(b) for b in _kept.values() if b.item is not None and b.item not in left}
    typed = {_sha(b.typed) for b in _kept.values() if id(b) in away}
    for table in (_kept, _from):  # Also a draft from the same sentence that nobody has sent yet.
        for key in [k for k, b in table.items() if id(b) in away or b.item is None and _sha(b.typed) in typed]:
            del table[key]
    return c.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone()[0] == 0


def _tidy(living):
    c = _open_file(create=False)
    if c is not None:
        here = {row[0] for row in c.execute('SELECT DISTINCT job FROM told')}
        if over := here - set(living()):
            _forget(over)


def _whole(c, about):
    """The same with its long texts. The rules of a writer stay a name and a length."""
    if isinstance(about, dict):
        if 't' in about:
            if 'chars' in about:
                return {'id': about['t'], 'name': about['name'], 'chars': about['chars']}
            row = c.execute('SELECT body FROM texts WHERE id=?', (about['t'],)).fetchone()
            return zlib.decompress(row[0]).decode() if row else ''
        return {k: _whole(c, v) for k, v in about.items()}
    return [_whole(c, v) for v in about] if isinstance(about, list) else about


def _read(jid):
    c = _open_file(create=False)
    if c is None:
        return []
    steps, begun = [], None
    for item, kind, at, about in c.execute('SELECT i.id, i.kind, i.at, i.about FROM told t JOIN items i ON i.id=t.item WHERE t.job=? ORDER BY t.n', (jid,)).fetchall():
        step = {'kind': kind, 'at': round(at, 1), **_whole(c, json.loads(about))}
        if kind == 'typed':
            begun = at
        if kind == 'words':
            step['shared'] = c.execute('SELECT COUNT(*) - 1 FROM told WHERE item=?', (item,)).fetchone()[0]
            if begun and at < begun - .05 and not step.get('lost') and not step.get('edited'):
                step['ahead'] = True
        steps.append(step)
    # Words that were noted while the job still waited stand before what was typed. A person reads it the other way round.
    return sorted(steps, key=lambda s: s['kind'] != 'typed')


def _rule(jid, number):
    c = _open_file(create=False)
    row = c and c.execute('SELECT x.body FROM texts x JOIN holds h ON h.text=x.id JOIN told t ON t.item=h.item WHERE t.job=? AND x.id=? LIMIT 1', (jid, number)).fetchone()
    return zlib.decompress(row[0]).decode() if row else None


def _briefs(ids, rules):
    found, texts = {}, {}
    for jid in ids:
        if steps := _read(jid):
            found[jid] = why.brief(steps)
            for q in (q for s in steps if s['kind'] == 'words' for q in s.get('asked', ())) if rules else ():
                texts.setdefault(q['system']['id'], [jid, set()])[1].add(jid)
    out = []
    for number, (jid, used) in texts.items():
        text = _rule(jid, number)
        name, about = rule_name(text)
        out.append({'name': name, 'about': about, 'text': text, 'used': [i for i in ids if i in used]})
    return found, out
