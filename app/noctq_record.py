"""How a picture came about: what was typed, every question to a helper model, what the workbench decided, and what the image model got.

It listens where all of that passes anyway: noctq_helper for the questions, noctq_comfy.execute for the final graph, details_for() in
noctq_board for the words that belong together. Two context variables say whose work it is. Without them nothing is kept.

The work itself only puts a small object into a line. One thread writes, so nothing waits for a disk, and whatever goes wrong in here is
logged by its kind and forgotten. The file is no part of the history, because the history goes into every backup and this must not.
A picture that is deleted for good takes its record along, see forget().

Words are often written before their picture has a job. They wait in memory, and the job that is drawn with the text that came out, from
the sentence that was typed, takes them. The pictures of one sentence point to the same words. What nobody sends never reaches the disk.
Words for a picture that waits in line or comes later in its batch are stored with that job already. So are these, held under its id with
a mark in front (see hold()), and they last as long as somebody may still draw them. Words that the person changed are found by the text
that he changed: before(text) tells that one, and what it was before, the last one first.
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
from collections import OrderedDict, deque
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
HELD = '~'  # In front of the id of the job that words are held for.
PLACES = b'places'  # In the place of the hash of a text: a search for what hides what makes none.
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
    ('noctq_proof', 'PROOF'): ('校對描述的規則', '比對描述和你的句子，找出不一樣的地方'),
    ('noctq_expand', 'RESTYLE_SYSTEM'): ('換畫風的規則', '寫出畫面裡的東西換畫風後的樣子'),
    ('noctq_followed', 'PICTURE'): ('核對新圖的規則', '逐項看圖裡有沒有'),
    ('noctq_followed', 'EDIT'): ('核對改圖的規則', '比較改之前和改之後'),
    ('noctq_followed', 'READ'): ('讀出圖上文字的規則', '照圖上的樣子抄下來'),
    ('noctq_prompt', 'STYLE_SYSTEM'): ('補畫風空格的規則', '替畫風裡的空格選字'),
    ('noctq_front', 'SYSTEM'): ('找誰在前面的規則', '從句子裡找出互相遮住的東西'),
}


class Unread(RuntimeError):
    """The file gave no answer in time. That is not the same as a picture without a record."""


@dataclass(eq=False)
class Box:
    """One text, one look at a picture or one search for what hides what: its questions, in their order, and what came of them."""
    kind: str
    about: dict
    typed: str = ''
    said: str = ''  # What the person typed, when typed is what the page or a writer made of it.
    made: str | None = None
    asked: list = field(default_factory=list)
    at: float = field(default_factory=time.time)
    item: int | None = None  # Its row, once somebody uses it.
    sha: bytes | None = None  # Of what it made.
    names: set = field(default_factory=set)  # Hashes of all that it can be found by: what was typed for it, and for the words that it began with.
    before: 'Box | int | None' = None  # The words that it began with: a box, or a row.

    def became(self, text):
        self.made = text
        return text

    def found(self, points):
        self.about['points'] = points

    def placed(self, places):
        self.about['places'] = places
        return places

    def made_way(self):
        """New work came first. It is asked again later, so this try leaves nothing."""
        self.kind = ''


class Question:
    def __init__(self, asked):
        self.asked = asked

    def really(self, system=None, **settings):
        """What the model gets in the end, where that is not what the question began with."""
        if system is not None:
            self.asked['system'] = system
        self.asked['set'].update({k: v for k, v in settings.items() if v is not None})

    def answered(self, answer, done=True):
        self.asked['answer'], self.asked['end'] = answer, 'ok' if done else 'short'
        return answer


class Nobody:
    """Nobody keeps this one."""

    def really(self, system=None, **settings):
        pass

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
def start(jid, opts, reference, prompt, batch=None, before=None):
    """The work of this context is for this picture from now on. Returns what end() needs. batch: (which picture, how many, whether each has its own words) of one sentence."""
    token = _job.set((jid, opts, bool(reference), batch, before))
    fixed = any(opts.get(k) for k in ('refine', 'extend_only', 'cutout_only', 'style_only'))  # Then the prompt is a sentence of the workbench.
    typed, look = '' if fixed else (opts.get('typed') or prompt).strip(), opts.get('style')
    names = [typed, *([opts['composed']] if opts.get('composed') else [])]
    _later(_begin, jid, {
        'typed': typed, **({'composed': prompt} if opts.get('typed') and opts.get('expand') and prompt != typed else {}), 'avoid': opts.get('negative'),
        **({'style': {k: look[k] for k in ('name', 'text', 'lora', 'strength') if k in look}} if look else {}),
        'set': {k: opts[k] for k in ('preset', 'aspect', 'size', 'detail', 'turbo', 'fine', 'sampler', 'schedule', 'helper', 'think', 'seed', 'extend', 'backdrop', 'own_words', 'more') if opts.get(k) is not None},
        **({'batch': list(batch)} if batch else {}), 'base': opts.get('previous') or ('upload' if reference else None), 'helpers': len(opts.get('helpers') or ())})
    if opts.get('places'):
        _later(_placed, jid, names, opts['places'])
    if not opts.get('expand') and (not fixed or opts.get('style_details')):  # Without other words of the person only the text itself can tell where it comes from.
        told = opts.get('typed') or opts.get('expanded') or opts.get('style_details')
        _later(_known, jid, opts.get('style_details') or prompt, names if told else [], bool(opts.get('expanded') or opts.get('style_details')), before)
    return token


@quiet
def end(token):
    if token:
        _job.reset(token)


@contextmanager
def writing(prompt, what='write', said=None):
    """The questions in here make one text. Whoever has it says became(text). Without a question it was written before, and that one counts.

    said: what the person typed, when the prompt is more than that."""
    box = Box('words', {'for': what}, prompt or '', prompt or '' if said is None else said)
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
        _later(_known, job[0], box.made, [box.typed, box.said], True, job[4])


@contextmanager
def looking(jid):
    """The questions in here compare a finished picture with the request. One without a result is kept too, except when it made_way()."""
    box = Box('looked', {})
    token = _open.set(box)
    try:
        yield box
    except Exception as exc:
        if isinstance(exc, (noctq_stop.Stopped, noctq_stop.Detached)):
            box.made_way()
        raise
    except BaseException:
        box.made_way()
        raise
    finally:
        _open.reset(token)
        if box.kind:
            _later(_keep, box, jid)


@contextmanager
def ordering(text):
    """The question in here finds what hides what in a sentence. Whoever has the answer says placed(places). It waits in memory for a picture that uses it."""
    box = Box('places', {}, text or '', text or '')
    token = _open.set(box)
    try:
        yield box
    finally:
        _open.reset(token)
        if box.asked and 'places' in box.about:
            _later(_keep, box, None)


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
        jid, opts, edit, batch, _ = job
        what = why.told(graph)
        _later(_note, jid, 'choices', {'list': why.choices(opts, what, edit, has_turbo=bool(CONFIG.turbo_lora), batch=batch)})
        _later(_note, jid, 'sent', what)


@quiet
def note(jid, kind, **about):
    _later(_note, jid, kind, about)


def hold(jid, texts, *names, before=None):
    """These words are stored with this job, or with the batch that it belongs to, for pictures that are drawn later. names: what they were written from."""
    _later(_hold, jid, tuple(texts), names, before)


def cut(text, letters, *names):
    """This is what somebody kept of the last writing for these words that was stopped. letters: what had come of its answer."""
    _later(_cut_off, text, letters, names)


def hand_over(ids, jid):
    """What was held for these jobs is drawn with this one now."""
    _later(_hand_over, tuple(i for i in ids if i != jid), jid)


def let_go(ids):
    """Nobody draws the words any more that were held for these jobs. What a picture uses stays with that picture."""
    _later(_let_go, tuple(ids))


def forget_soon(ids):
    """forget() without a wait, for whoever still has the card. What fails now is done with the next one, or after the next start."""
    _later(_forget, frozenset(ids))


def forget(ids, seconds=10):
    """Take the records of these pictures away, also from the free space of the file. True when nothing of them is left.

    It waits for its turn behind all that is still to be written, and what comes later for them is dropped."""
    until = time.monotonic() + seconds
    try:
        return _wait(_forget, seconds, frozenset(ids)) is True
    except Unread:
        return False


def tidy(living):
    """After a start: records of pictures that are not in the history any more. living: a function that returns the ids that are."""
    try:
        _wait(_tidy, 60, living)
    except Unread:
        pass  # It is noted, and the next start does it.


def read(jid):
    """[step], in the order of time. Rules of a writer come as {'id', 'name', 'chars'}, see rule(). An empty list: there is no record. Unread: nobody knows."""
    return _wait(_read, 5, jid)


def rule(jid, number):
    """The whole of one text that this picture uses, or None. Or Unread."""
    return _wait(_rule, 5, jid, number)


def briefs(ids, rules=False):
    """For the diagnosis: ({id: why.brief()}, [{'name', 'about', 'text', 'used'}]). The rules come once each, and only when they are wanted. Or Unread."""
    return _wait(_briefs, 6, ids, rules)


# ---------- the one thread that has the file ----------
_line = queue.SimpleQueue()
_thread = None
_starting = threading.Lock()
_db = None  # These are only touched by the thread.
_gone = set()
_owed = set()  # To be forgotten, and the file did not let us.
_kept = OrderedDict()  # {Box: None}, the oldest first.
_cuts = deque(maxlen=8)  # Writings that were stopped. Only cut() makes something of them.


def _later(work, *args):
    global _thread
    if not (_thread and _thread.is_alive()):
        with _starting:
            if not (_thread and _thread.is_alive()):
                _thread = threading.Thread(target=_run, name='how-drawn', daemon=True)
                _thread.start()
    _line.put((work, args, None))


def _wait(work, seconds, *args):
    """The answer of that work, or Unread when there is none in time. Then it is done later all the same."""
    until, failed = time.monotonic() + seconds, None
    for _ in range(2):  # A damaged file goes with the first try, and the second one finds a new one.
        answer = Future()
        _later(_answer, answer, work, args)
        try:
            return answer.result(max(.1, until - time.monotonic()))
        except Exception as exc:  # TimeoutError too.
            lost(exc)
            failed = exc
        if not isinstance(failed, sqlite3.DatabaseError) or time.monotonic() >= until:
            break
    raise Unread(type(failed).__name__) from None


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
                if _owed:  # The file lets us write again.
                    _forget(())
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
    for box in _boxes():
        box.item = None
        if isinstance(box.before, int):
            box.before = None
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
                CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, at REAL NOT NULL, about TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS names(sha BLOB NOT NULL, name BLOB NOT NULL, item INTEGER NOT NULL, PRIMARY KEY(sha, name, item)) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS holds(item INTEGER NOT NULL, text INTEGER NOT NULL, PRIMARY KEY(item, text)) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS told(job TEXT NOT NULL, item INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(job, item)) WITHOUT ROWID;
                CREATE INDEX IF NOT EXISTS told_item ON told(item);
                CREATE INDEX IF NOT EXISTS names_item ON names(item);
                CREATE INDEX IF NOT EXISTS holds_text ON holds(text);''')
        except BaseException:
            c.close()
            raise
        _db = c
    return _db


def _sha(text):
    return hashlib.sha256(text.strip().encode()).digest()[:16]


def _put(c, kind, about, at=None):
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
    item = c.execute('INSERT INTO items(kind, at, about) VALUES (?,?,?)', (kind, at or time.time(), json.dumps(packed(about), ensure_ascii=False))).lastrowid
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
    if jid.removeprefix(HELD) not in _gone:
        for step in _way(c, item):
            c.execute('INSERT OR IGNORE INTO told(job, item, n) VALUES (?,?,(SELECT COALESCE(MAX(n), 0) + 1 FROM told WHERE job=?))', (jid, step, jid))


def _way(c, item):
    """This row, and before it those of the words that it began with, the first one first."""
    found = []
    while item and item not in found and (row := c.execute('SELECT about FROM items WHERE id=?', (item,)).fetchone()):
        found.insert(0, item)
        item = json.loads(row[0]).get('before')
    return found


def _boxes():
    """All in memory, also those that only stand before another one."""
    seen = {}
    for box in _kept:
        while isinstance(box, Box) and id(box) not in seen:
            seen[id(box)] = box
            box = box.before
    return list(seen.values())


def _clean(c):
    c.execute('DELETE FROM items WHERE id NOT IN (SELECT item FROM told)')
    c.execute('DELETE FROM names WHERE item NOT IN (SELECT id FROM items)')
    c.execute('DELETE FROM holds WHERE item NOT IN (SELECT id FROM items)')
    c.execute('DELETE FROM texts WHERE id NOT IN (SELECT text FROM holds)')


def _begin(jid, about):
    """What was typed. A job that was cut off begins again, and only its words stay."""
    if jid in _gone:
        return
    with _open_file() as c:
        if c.execute("DELETE FROM told WHERE job=? AND item IN (SELECT id FROM items WHERE kind NOT IN ('words','places'))", (jid,)).rowcount:
            _clean(c)
        _tell(c, jid, _put(c, 'typed', about))


def _note(jid, kind, about):
    if jid in _gone:
        return
    with _open_file() as c:
        _tell(c, jid, _put(c, kind, about))


def _keep(box, jid):
    """A text, a look or a search is complete."""
    if box.made is not None or box.kind == 'places':
        _remember(box)
    elif box.kind == 'words' and box.asked[-1]['end'] == 'stopped':
        _cuts.append(box)
    if jid and jid not in _gone:
        with _open_file() as c:
            _tell(c, jid, _stored(c, box, jid))


def _cut_off(text, letters, names):
    names = {_sha(name) for name in names}
    if box := next((b for b in reversed(_cuts) if names & {_sha(b.typed), _sha(b.said)}), None):
        _cuts.remove(box)
        box.made = text
        if letters:
            box.asked[-1]['answer'] = letters
        _remember(box)


def _remember(box):
    box.names = {_sha(box.typed), _sha(box.said)}
    if box.kind == 'places':
        box.sha = PLACES
        box.names |= set(_things(box.about['places']))
    else:
        box.sha = _sha(box.made)
        if box.typed.strip():  # Words that a model wrote can be written once more. Then what was typed for the first ones was typed for these too.
            box.before = _came(box.typed, _sha(box.said) if box.said.strip() != box.typed.strip() else None)
            box.names |= box.before.names if isinstance(box.before, Box) else {row[0] for row in _db.execute('SELECT name FROM names WHERE item=?', (box.before,))} if box.before else set()
    _kept[box] = None
    while len(_kept) > WAITING:
        _kept.popitem(last=False)


def _things(places):
    """One hash for each place, whoever stands in front there: the person may have changed that."""
    return [_sha('\n'.join(sorted(thing['name'] for thing in place['things']))) for place in places]


def _came(text, name=None):
    """The last words that were written with this result, in memory and then in the file: a box, or a row. name: the hash of what was typed for them, or None for any.

    Two sentences can get the same words. Then only what was typed tells them apart."""
    sha = text if text is PLACES else _sha(text)
    for box in reversed(_kept):
        if box.sha == sha and (name is None or name in box.names):
            return box
    if c := _open_file(create=False):
        row = c.execute('SELECT MAX(item) FROM names WHERE sha=?' + (' AND name=?' if name else ''), (sha, name) if name else (sha,)).fetchone()
        return row[0]
    return None


def _stored(c, box, jid=None):
    if not isinstance(box, Box):
        return box
    if box.item is None or not c.execute('SELECT 1 FROM items WHERE id=?', (box.item,)).fetchone():
        about = {**box.about, 'asked': box.asked}
        if box.before and (before := _stored(c, box.before)):
            about['before'] = before
        if box.kind == 'places':
            about['typed'] = box.typed
        elif box.about.get('for') == 'proof':  # Its answers are corrections and no text, see noctq_proof.
            about.update(typed=box.typed, made=box.made)
        elif box.kind == 'words':
            used, taken, added = why.compared([traditional(q['answer'], box.typed) if q.get('answer') else '' for q in box.asked], box.made or '', box.typed)
            about.update(typed=box.typed, made=box.made, asked=[{**q, 'used': u} for q, u in zip(box.asked, used)], taken=taken, added=added)
        elif 'points' not in about:
            about['failed'] = True
        else:
            row = c.execute("SELECT i.about FROM told t JOIN items i ON i.id=t.item WHERE t.job=? AND i.kind='sent' ORDER BY t.n DESC LIMIT 1", (jid,)).fetchone()
            text = _whole(c, json.loads(row[0]))['text'] if row else None
            about['points'] = [{**p, **({'written': why.stands(p['want'], text)} if text and p.get('verdict') != 'yes' else {})} for p in box.about['points']]
        box.item = _put(c, box.kind, about, box.at)
        if box.sha:
            c.executemany('INSERT OR IGNORE INTO names VALUES (?,?,?)', [(box.sha, name, box.item) for name in box.names])
    return box.item


def _known(jid, text, typed, sure=True, before=None):
    """This picture is drawn from words that were written before. Find out how, in memory and then in the file.

    typed: what they can have been written from. Empty when nobody said it, and then the words alone have to do.
    sure: somebody wrote them. Else the page may only have put lines of its own behind what was typed, or behind what was written."""
    if jid in _gone:
        return None
    names = [_sha(t) for t in typed]
    found = next(filter(None, (_came(text, name) for name in names or [None])), None) or next(filter(None, (_came(t) for t in typed if t.strip() and text.strip().startswith(t.strip()))), None)
    if not found and not names:
        return None
    with _open_file() as c:
        if found:
            return _tell(c, jid, _stored(c, found))
        if c.execute("SELECT 1 FROM told t JOIN items i ON i.id=t.item WHERE t.job=? AND i.kind='words'", (jid,)).fetchone():
            return None
        if text.strip() in {t.strip() for t in typed}:
            return None  # Nobody wrote anything.
        if earlier := before(text) if before else []:  # The person has changed what was written, and the versions tell what that was.
            box = _of_these(earlier, names)
        else:
            box = next((b for b in reversed(_kept) if b.made and any(t.strip() and name in b.names for t, name in zip(typed, names)) and why.compared([b.made], text)[0][0]), None)
        if box:
            _tell(c, jid, _stored(c, box))
        if box or earlier or sure:
            _tell(c, jid, _put(c, 'words', {'for': 'write', **({'edited': True} if box or earlier else {}), **({} if box else {'lost': True}), 'asked': [], 'made': text}))


def _of_these(texts, names):
    """The writing that one of these texts came from, by what it was written from. Without that the text itself has to do."""
    return next(filter(None, (_came(text, name) for text in texts for name in (*names, None))), None)


def _placed(jid, typed, places):
    """What hides what was put in order for this picture. Somebody asked a model for it, or the person named it alone."""
    names = [_sha(t) for t in typed if t.strip()] + _things(places)
    if found := next(filter(None, (_came(PLACES, name) for name in names)), None):
        with _open_file() as c:
            _tell(c, jid, _stored(c, found))


def _hold(jid, texts, typed, before=None):
    names = [_sha(t) for t in dict.fromkeys(typed)]
    if jid not in _gone:
        with _open_file() as c:
            for text in texts:
                found = next(filter(None, (_came(text, name) for name in names)), None)
                if found := found or before and _of_these(before(text), names):
                    _tell(c, HELD + jid, _stored(c, found))


def _hand_over(ids, jid):
    if c := _open_file(create=False):
        with c:
            for old in ids:
                for item, in c.execute('SELECT item FROM told WHERE job=? ORDER BY n', (HELD + old,)).fetchall():
                    _tell(c, HELD + jid, item)
                c.execute('DELETE FROM told WHERE job=?', (HELD + old,))


def _let_go(ids):
    if c := _open_file(create=False):
        with c:
            if sum(c.execute('DELETE FROM told WHERE job=?', (HELD + jid,)).rowcount for jid in ids):
                _clean(c)
        _away(c)
        c.execute('PRAGMA wal_checkpoint(TRUNCATE)')  # No copy of the words stays beside the file.


def _away(c):
    """The boxes whose row is gone. They forget it, because its number comes back for another one."""
    left = {row[0] for row in c.execute('SELECT id FROM items')}
    found = []
    for box in _boxes():
        if box.item is not None and box.item not in left:
            box.item = None
            found.append(box)
        if isinstance(box.before, int) and box.before not in left:
            box.before = None
    return found


def _forget(ids):
    _gone.update(ids)
    _owed.update(ids)
    c = _open_file(create=False)
    if c is not None:
        with c:
            c.executemany('DELETE FROM told WHERE job=?', [(mark + jid,) for jid in _owed for mark in ('', HELD)])
            _clean(c)
        away = _away(c)
        names = set().union(*(b.names for b in away)) if away else set()
        for box in [b for b in _kept if b in away or b.item is None and b.names & names]:  # Also a draft from the same sentence that nobody has sent yet.
            del _kept[box]
        for box in _kept:
            if box.before in away:
                box.before = None
        if c.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone()[0]:
            return False
    _owed.clear()
    return True


def _tidy(living):
    c = _open_file(create=False)
    if c is not None:
        here = {row[0].removeprefix(HELD) for row in c.execute('SELECT DISTINCT job FROM told')}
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
        step.pop('before', None)
        if kind == 'typed':
            begun = at
        if kind == 'words':
            drawn = _drawn_from(c, item)
            step['shared'] = len(drawn - {jid}) if jid in drawn else 0  # How many other pictures.
            if begun and at < begun - .05 and not step.get('lost') and not step.get('edited'):
                step['ahead'] = True
        steps.append(step)
    # Words that were noted while the job still waited stand before what was typed. A person reads it the other way round.
    return sorted(steps, key=lambda s: s['kind'] != 'typed')


def _drawn_from(c, item):
    """The pictures that have these words. One whose words were changed by hand has others by now."""
    return {row[0] for row in c.execute("""SELECT job FROM told d WHERE item=? AND substr(job, 1, 1)<>? AND NOT EXISTS
                                         (SELECT 1 FROM told t JOIN items i ON i.id=t.item WHERE t.job=d.job AND i.id<>d.item AND i.kind='words' AND json_extract(i.about, '$.edited'))""", (item, HELD))}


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
