"""What the phone and the computer share: sentences that were not sent yet, conversations, and the pictures of both.

Every browser keeps its own as before. Here is the copy through which they hear of each other: the table shared in the history, and the
folder shared with one file per picture, under its SHA-256. An older release knows neither of them and leaves both alone.

A write says from which state it was made (was), and how many its writer has sent (n). When somebody else has written since then, both
stay: the later words get a row of their own beside the first (aside). Nothing is ever replaced that its writer had not seen. The table has one
number that every write moves on (rev). A page keeps the number that it knows, and asks for what came after it.

The words of a sentence that was sent or cleared are erased. Its row stays without them, so that a phone that comes back does not bring it again.
"""
import asyncio
import contextlib
import datetime
import hashlib
import json
import logging
import os
import re
import sqlite3
import threading
import time
import uuid

from aiohttp import web

from noctq_config import CONFIG

FOLDER = CONFIG.data_dir / 'shared'
REGRET = float(os.environ.get('NOCTQ_REGRET') or 60)  # Seconds that a deleted conversation can be taken back. The button for it is on the page for eight at most. After that nothing is left of it.
NOTE = 'newest.txt'  # In there: the newest number that a page may know, see prepare().
KINDS = {'.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp'}
NAME = r'[0-9a-f]{64}\.(?:png|jpg|webp)'
NAMED = re.compile(f'"({NAME})"')
HEADER = 'X-NoctQ-Shared'
DRAFT, TURN, TALK, STORE = 'draft', 'turn', 'talk', 'store'
SENT, CLEARED = 'sent', 'cleared'
OPEN = (None, 'cut', 'next', 'waits')  # How a turn ends whose answer is not there yet, see talk.js.
SILENT = 60  # Seconds without a byte. A phone that fell asleep would keep an update waiting.
UNUSED = 7 * 86400  # Seconds until the start of the workbench deletes a picture that nothing names.
PART = 1 << 20
BEGINS = 91  # Letters of a question in the list of conversations. The page shows 90, and dots when there are more.
WRONG = '草稿或對話的資料格式不正確。'
FULL = '電腦的磁碟滿了，沒有存下來。請先清出一些空間。'
MADE = ('CREATE TABLE IF NOT EXISTS shared(id TEXT PRIMARY KEY, kind TEXT, key TEXT, place INTEGER, rev INTEGER, changed TEXT, device TEXT, '
        'last TEXT, heard TEXT, how TEXT, ended TEXT, pictures TEXT, body TEXT)')
INDEXES = ('CREATE INDEX IF NOT EXISTS shared_rev ON shared(rev)', 'CREATE INDEX IF NOT EXISTS shared_news ON shared(kind, rev)', 'CREATE INDEX IF NOT EXISTS shared_turns ON shared(kind, key, place)',
           'CREATE INDEX IF NOT EXISTS shared_pictures ON shared(pictures) WHERE pictures IS NOT NULL')
log = logging.getLogger('noctq-board.shared')
_one = threading.Lock()
_now = {'store': '', 'rev': 0}


# ---------- small things ----------
def written(value):
    """JSON that can be stored and sent. Half an emoji is no reason to lose a sentence, and neither UTF-8 nor SQLite takes one."""
    text = json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    return re.sub('[\ud800-\udfff]', lambda m: f'\\u{ord(m[0]):04x}', text)


def names_in(text):
    """The pictures that a body names, wherever they stand in it. So one in a field of a newer version counts as well."""
    return ' '.join(dict.fromkeys(NAMED.findall(text))) or None


def stamp():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def newest(c):
    return c.execute('SELECT MAX(rev) FROM shared').fetchone()[0] or 0


def store_of(c):
    return c.execute('SELECT key FROM shared WHERE kind=?', (STORE,)).fetchone()[0]


def there():
    """The names of the pictures that are here."""
    try:
        with os.scandir(FOLDER) as files:
            return {file.name for file in files if re.fullmatch(NAME, file.name)}
    except FileNotFoundError:
        return set()


def wanted(c):
    """The names of all pictures that something open names."""
    return {name for row in c.execute('SELECT pictures FROM shared WHERE pictures IS NOT NULL') for name in row[0].split()}


# ---------- the number of the table ----------
def mark():
    """What a page compares: another store or another number means news."""
    return f"{_now['store']}-{_now['rev']}"


def tell(rev, store=None):
    """This number is in the history now. The note beside it is for prepare()."""
    with _one:
        if store:
            _now.update(store=store, rev=rev)
        elif rev > _now['rev']:
            _now['rev'] = rev
        else:
            return
        with contextlib.suppress(OSError):  # Without the note, only an older copy of the history is not noticed at once.
            FOLDER.mkdir(parents=True, exist_ok=True)
            (FOLDER / NOTE).write_text(mark(), 'utf-8')


def prepare(c):
    """At the start. Returns (store, rev) for tell(), when that is stored.

    store is the name of this table. Its numbers mean nothing in another one. When somebody put an older copy of the history into its place,
    the numbers would be given out a second time, and a page would miss what got them. So the table gets a new name then, and every page asks for all of it."""
    c.execute(MADE)
    for line in INDEXES:
        c.execute(line)
    found = c.execute('SELECT id, key FROM shared WHERE kind=?', (STORE,)).fetchone()
    store, rev = found[1] if found else None, newest(c)
    try:
        noted, _, told = (FOLDER / NOTE).read_text('utf-8').partition('-')
        older = noted == store and int(told) > rev
    except (OSError, ValueError):
        older = False
    if not store or older:
        store, rev = uuid.uuid4().hex, rev + 1
        c.execute('INSERT OR REPLACE INTO shared(id, kind, key, place, rev) VALUES (?,?,?,?,?)', (STORE, STORE, store, 0, rev))
    return store, rev


def look_again(db):
    """Another process wrote the history: a backup was brought back."""
    with db() as c:
        rev = newest(c)
    tell(rev)


# ---------- the rule for a write ----------
def alike(a, b):
    """Whether two drafts say the same. What stands under 'settings' does not count."""
    return {**a, 'settings': None} == {**b, 'settings': None}


def goes(row, was_ours, key, body, ask):
    """What to do with a write about a row that is there: 'write' it, 'leave' the row as it is, or put it 'beside' the row."""
    now = json.loads(row['body']) if row['body'] else None
    if row['kind'] == TURN:
        if now is None:  # A question that was taken back stays away.
            return 'leave'
        if body is None:
            return 'write' if was_ours or ask and ask == now.get('ask') else 'leave'
        ended, ends = now.get('end') not in OPEN, body.get('end') not in OPEN
        if body.get('ask') == now.get('ask'):  # Two pages heard the same answer.
            longer = len(body.get('answer') or '') > len(now.get('answer') or '')
            return 'write' if ends and not ended or ends == ended and (was_ours or not ended and longer) else 'leave'
        if not ended and not now.get('ask'):  # It waited to be asked.
            return 'write'
        if not ends and not body.get('ask'):
            return 'write' if was_ours else 'leave'
    if body == now and key == row['key']:
        return 'leave'
    if was_ours:
        return 'write'
    if body is None:  # The end of an older state.
        return 'leave'
    return 'write' if row['kind'] == DRAFT and now and key == row['key'] and alike(now, body) else 'beside'


def take(c, kind, id, writer, n, was=0, body=None, key='', how='', ask=None, device='', when=None, again=False, aside='', seen=None):
    """Store one write by the rule. Returns the id of the row in which it is. The caller has begun the transaction with BEGIN IMMEDIATE.

    body: None ends the row. Then how says why, and its words are erased. when: of an older turn that is moved here.
    aside: the row for these words when they go beside this one. The page makes a new name for every sentence. So a request that comes again
    finds the same row, and a second sentence of the same writer never comes into the place of his first one. A turn has the name of its question.
    seen: the newest number of each writer that these words go back to, as in heard. A row that has nothing newer is an older state of them, also in an older copy of the history.
    again: the page had this from here, or moves it here, and did not change it. It only counts when there is no such row, or an older state of it."""
    row = c.execute('SELECT * FROM shared WHERE id=?', (id,)).fetchone()
    heard, asks = json.loads(row['heard'] or '{}') if row else {}, body and kind == TURN and not again
    if row:
        if row['kind'] != kind:
            raise ValueError(WRONG)
        asked = kind == TURN and (ask or (body or {}).get('ask'))
        older = bool(seen) and all(last <= seen.get(who, 0) for who, last in heard.items())
        ours, own, there = older or row['last'] == writer or row['rev'] == was, aside or f'{id}.{asked or writer}', json.loads(row['body']) if row['body'] else None
        if again and not seen:
            return id
        if (aside or asked or not ours) and c.execute('SELECT 1 FROM shared WHERE id=? AND kind=?', (own, kind)).fetchone():
            what = 'beside'  # These words went there before, so what follows them does too.
        elif again:
            if body is None or there == body or n <= heard.get(writer, 0):  # What became of these very words is known: somebody went on from them.
                return id
            if older:
                what = 'write'
            elif there is None or alike(there, body):
                return id
            else:
                what = 'beside'
        elif n <= heard.get(writer, 0):  # It has arrived already, or something newer has overtaken it.
            return id
        else:
            what = goes(row, ours, key or row['key'], body, ask)
        if what == 'beside':
            # The other device may have laid the same words beside it, for example when both send again what an older copy of the history does not have.
            beside = () if asked or not body else c.execute('SELECT id, body FROM shared WHERE kind=? AND substr(id,1,?)=? AND body IS NOT NULL ORDER BY rev', (kind, len(id) + 1, id + '.')).fetchall()
            own = own if any(r['id'] == own for r in beside) else next((r['id'] for r in beside if json.loads(r['body']) == body), own)
            return take(c, kind, own, writer, n, 0, body, key or row['key'], how, ask, device, when, again, '', seen if again else None)
        asks = asks and body.get('ask') not in (None, (there or {}).get('ask'))
        if what == 'leave':
            c.execute('UPDATE shared SET heard=? WHERE id=?', (written({**heard, writer: n}), id))
            return id
        heard = {**heard, **seen} if older else heard
    elif again:
        heard = seen or {}
    text, rev = None if body is None else written(body), newest(c) + 1
    values = {'kind': kind, 'key': key or (row['key'] if row else ''), 'rev': rev, 'changed': when or stamp(), 'device': device, 'last': writer, 'heard': written({**heard, writer: n}),
              'how': how or CLEARED if body is None else None, 'pictures': text and names_in(text), 'body': text, **({} if row else {'id': id, 'place': rev})}
    if row:
        c.execute(f"UPDATE shared SET {','.join(name + '=?' for name in values)} WHERE id=?", (*values.values(), id))
    else:
        c.execute(f"INSERT INTO shared({','.join(values)}) VALUES ({','.join('?' * len(values))})", (*values.values(),))
    if asks:  # A new question brings a deleted conversation back. The end of an answer that was still being written does not.
        c.execute('UPDATE shared SET ended=NULL, how=NULL, rev=? WHERE id=? AND kind=? AND ended IS NOT NULL', (rev + 1, values['key'], TALK))
    elif again and kind == TURN:  # Only one browser had this, and its conversation was deleted for good on another device. It is there again for a moment, see sweep().
        c.execute('UPDATE shared SET how=NULL, rev=? WHERE id=? AND kind=? AND how IS NOT NULL', (rev + 1, values['key'], TALK))
    return id


def delete(c, talk, deleted):
    """Put a conversation away, or take it back."""
    if not c.execute('SELECT 1 FROM shared WHERE id=? AND kind=?', (talk, TALK)).fetchone():
        c.execute('INSERT INTO shared(id, kind, key, place) VALUES (?,?,?,0)', (talk, TALK, talk))
    c.execute('UPDATE shared SET ended=?, rev=? WHERE id=? AND how IS NULL', (stamp() if deleted else None, newest(c) + 1, talk))


def erase(c, talk):
    """Delete a conversation for good. Returns the names of the pictures that nothing else names."""
    delete(c, talk, True)
    mine = {name for row in c.execute('SELECT pictures FROM shared WHERE kind=? AND key=? AND pictures IS NOT NULL', (TURN, talk)) for name in row[0].split()}
    c.execute('UPDATE shared SET body=NULL, pictures=NULL, how=? WHERE kind=? AND key=?', (CLEARED, TURN, talk))
    c.execute('UPDATE shared SET how=?, rev=? WHERE id=?', (CLEARED, newest(c) + 1, talk))
    return mine - wanted(c)


def sweep(c, now=None):
    """Delete for good what was deleted a while ago. Returns the names of the pictures that nothing else names."""
    late = ((now or datetime.datetime.now(datetime.timezone.utc)) - datetime.timedelta(seconds=REGRET)).isoformat()
    return set().union(*[erase(c, row[0]) for row in c.execute('SELECT id FROM shared WHERE kind=? AND how IS NULL AND ended<=?', (TALK, late)).fetchall()])


# ---------- what a page hears ----------
def turn_of(row, _=None):
    return {**{key: row[key] for key in ('id', 'place', 'rev', 'changed', 'last')}, **({'body': json.loads(row['body'])} if row['body'] else {'how': row['how']})}


def draft_of(row, picture):
    told = {**{key: row[key] for key in ('id', 'key', 'rev', 'changed', 'device', 'last')}, 'heard': json.loads(row['heard'] or '{}')}
    if not row['body']:
        return {**told, 'how': row['how']}
    based = {'base': picture(row['key'])} if re.fullmatch('[0-9a-f]{32}', row['key'] or '') else {}
    return {**told, 'body': json.loads(row['body']), **based}


def stands(c, sent, at, picture):
    """What became of one write. now: something else stands there, such as an end that has overtaken these words. The page may have passed that number already."""
    row = c.execute('SELECT * FROM shared WHERE id=?', (at,)).fetchone()
    mine = row['last'] == sent['writer'] and json.loads(row['heard'])[sent['writer']] == sent['n']
    return {'id': sent['id'], 'at': at, 'rev': row['rev'], 'n': sent['n'], **({} if mine else {'now': (draft_of if row['kind'] == DRAFT else turn_of)(row, picture)})}


def shown_in(c, turn):
    """The picture of the history that stands for a diagnosis: {id, of}, and the folder that it is in."""
    cast = turn.get('cast')
    if not isinstance(cast, dict) or not cast:
        return None
    one = cast.get(str(turn.get('now'))) or [*cast.values()][-1]
    row = c.execute('SELECT folder FROM jobs WHERE id=?', (one.get('id'),)).fetchone()
    return {**{key: one.get(key) for key in ('id', 'of')}, **({'folder': row[0]} if row and row[0] else {})}


def head_of(c, talk, asking):
    """One conversation for the list. how: nothing of it is left. ended: it was deleted and can be taken back."""
    about = c.execute('SELECT ended, how, rev FROM shared WHERE id=? AND kind=?', (talk, TALK)).fetchone()
    count, rev = c.execute('SELECT COUNT(body), MAX(rev) FROM shared WHERE kind=? AND key=?', (TURN, talk)).fetchone()
    told = {'id': talk, 'rev': max(rev or 0, about['rev'] if about else 0)}
    if about and about['how'] or not count and not (about and about['ended']):
        return {**told, 'how': CLEARED}
    changed = c.execute('SELECT MAX(changed) FROM shared WHERE kind=? AND key=? AND body IS NOT NULL', (TURN, talk)).fetchone()[0]
    told.update(changed=changed, count=count, ended=about['ended'] if about else None)
    if not count:
        return told
    first, last = (json.loads(c.execute(f'SELECT body FROM shared WHERE kind=? AND key=? AND body IS NOT NULL ORDER BY place {way} LIMIT 1', (TURN, talk)).fetchone()[0]) for way in ('', 'DESC'))
    begins = {key: str(first[key])[:BEGINS] for key in ('question', 'shown', 'topic') if first.get(key)}
    return {**told, 'begins': begins, 'picture': shown_in(c, first), 'pictures': len(first.get('pictures') or ()), 'end': last.get('end'), 'asking': bool(last.get('ask')) and asking(last['ask'])}


def changes(c, since, store, picture, asking):
    """What came after since. All of it when the page knows another store, or a number that is not given out yet.

    Of all of it, the drafts that are over are not told: there is one for every sentence that was ever sent. Conversations that are gone are told."""
    here, rev = store_of(c), newest(c)
    if store and store != here or since > rev:
        since = 0
    drafts = c.execute(f"SELECT * FROM shared WHERE kind=? AND rev>? {'' if since else 'AND body IS NOT NULL'} ORDER BY rev", (DRAFT, since)).fetchall()
    talks = [row[0] for row in c.execute('SELECT DISTINCT key FROM shared WHERE kind IN (?,?) AND rev>?', (TURN, TALK, since)).fetchall()]
    words = [row[0] for row in c.execute("SELECT DISTINCT key FROM shared WHERE kind='words' AND rev>?", (since,)).fetchall()] if since else []  # The sheets with new versions, see noctq_writing.py. A page without a number asks for its own sheets.
    return {'store': here, 'rev': rev, 'since': since, 'drafts': [draft_of(row, picture) for row in drafts], 'talks': [head_of(c, talk, asking) for talk in talks], **({'words': words} if words else {}), 'lacks': sorted(wanted(c) - there())}


def turns(c, talk, since):
    rows = c.execute('SELECT * FROM shared WHERE kind=? AND key=? AND +rev>? ORDER BY place', (TURN, talk, since)).fetchall()
    return [turn_of(row) for row in rows if row['body'] or since]


# ---------- pictures ----------
def path_of(name):
    """Where this picture is, or None. The name is checked here, wherever it comes from."""
    path = FOLDER / name if isinstance(name, str) and re.fullmatch(NAME, name) else None
    return path if path and path.is_file() else None


def ending(begins):
    """What the first bytes say. The name that a phone gives a photo is often wrong."""
    if begins.startswith(b'\x89PNG\r\n\x1a\n'):
        return '.png'
    if begins.startswith(b'\xff\xd8\xff'):
        return '.jpg'
    if begins[:4] == b'RIFF' and begins[8:12] == b'WEBP':
        return '.webp'
    raise ValueError('無法讀取這張圖。請用 PNG、JPG 或 WebP。')


async def receive(content):
    """Write the bytes into a file while they come. Returns the name of the picture. What breaks off leaves nothing."""
    FOLDER.mkdir(parents=True, exist_ok=True)
    half, sha, begins, part = FOLDER / f'.{uuid.uuid4().hex}.tmp', hashlib.sha256(), b'', bytearray()

    def add(file, data):
        sha.update(data)
        file.write(data)

    def finish(file):
        file.flush()
        os.fsync(file.fileno())  # Or a power cut leaves the name with nothing in it.
        file.close()
        goal = FOLDER / (sha.hexdigest() + ending(begins))
        if goal.is_file():
            with contextlib.suppress(OSError):
                os.utime(goal)  # Nothing may name it yet, see tidy().
            return goal.name
        for last in [False] * 40 + [True]:
            try:
                os.replace(half, goal)
                return goal.name
            except PermissionError:  # A virus scanner looks at it.
                if last:
                    raise
                time.sleep(.05)
    try:
        with half.open('wb') as file:
            while data := await asyncio.wait_for(content.readany(), SILENT):
                part += data
                if len(begins) < 12:
                    begins = bytes(part[:12])
                    if len(begins) == 12:
                        ending(begins)  # What is no picture does not have to come in full.
                if len(part) >= PART:
                    await asyncio.to_thread(add, file, bytes(part))
                    part.clear()
            await asyncio.to_thread(add, file, bytes(part))
            return await asyncio.to_thread(finish, file)
    finally:
        with contextlib.suppress(OSError):
            half.unlink(missing_ok=True)


def tidy(db):
    """At the start: delete the pictures that nothing names any more, and halves. Should one be missed after all, lacks asks for it."""
    before = time.time() - UNUSED
    try:
        with os.scandir(FOLDER) as files:
            old = [file.name for file in files if (re.fullmatch(NAME, file.name) or file.name.endswith('.tmp')) and file.stat().st_mtime < before]
        with db() as c:
            used = wanted(c) if old else ()
        drop(name for name in old if name not in used)
    except FileNotFoundError:
        pass
    except (OSError, sqlite3.Error) as exc:
        log.warning('The pictures of drafts were not tidied up: %r', exc)


def drop(names):
    for name in names:
        with contextlib.suppress(OSError):  # Somebody looks at it right now. A later start deletes it.
            (FOLDER / name).unlink(missing_ok=True)


def forget(db, names):
    """Something was deleted for good, and its row is empty already. Its words are still in the log of the database."""
    with db() as c:
        c.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        names = names - wanted(c)
    drop(names)


# ---------- the way back ----------
def bring_back(c):
    """The rows of a backup, which is attached as old. Returns (sentences, conversations) that came.

    What is here stays as it is, also when it is over. Only a conversation that was deleted for good comes back: whoever deletes it is told that the backups still have it.
    What comes gets new numbers, so that every page hears of it."""
    held = {row[1] for row in c.execute('PRAGMA old.table_info(shared)')}
    if 'id' not in held:  # It was made by an older release.
        return 0, 0
    c.execute(MADE)
    names = [row[1] for row in c.execute('PRAGMA main.table_info(shared)') if row[1] in held and row[1] not in ('place', 'rev')]
    id, kind, key, body, heard, rev, drafts, talks = *map(names.index, ('id', 'kind', 'key', 'body', 'heard')), newest(c), 0, set()
    here = {row[0]: row[1:] for row in c.execute('SELECT id, body IS NULL, heard FROM main.shared')}
    erased = {row[0] for row in c.execute('SELECT id FROM main.shared WHERE kind=? AND how IS NOT NULL', (TALK,))}
    for row in c.execute(f"SELECT {','.join(names)} FROM old.shared WHERE kind<>? ORDER BY place, rev", (STORE,)).fetchall():
        if row[id] in here:
            empty, since = here[row[id]]
            if not (row[kind] == TURN and row[body] and row[key] in erased and empty):
                continue
            c.execute('DELETE FROM main.shared WHERE id=?', (row[id],))
            then, since = json.loads(row[heard] or '{}'), json.loads(since or '{}')
            row = [*row]
            row[heard] = written({who: max(then.get(who, 0), since.get(who, 0)) for who in {**then, **since}})
        rev += 1
        c.execute(f"INSERT INTO main.shared({','.join(names)},place,rev) VALUES ({'?,' * len(names)}?,?)", (*row, rev, rev))
        drafts += bool(row[kind] == DRAFT and row[body])
        talks |= {row[key]} if row[kind] == TURN and row[body] else set()
    for talk in talks & erased:
        rev += 1
        then = c.execute('SELECT ended FROM old.shared WHERE id=? AND kind=?', (talk, TALK)).fetchone()
        c.execute('UPDATE main.shared SET how=NULL, ended=?, rev=? WHERE id=?', (then and then[0], rev, talk))
    return drafts, len(talks)


# ---------- HTTP ----------
def checked(b, kind=None):
    """The words of one write as take() wants them. ValueError when they cannot be meant for it."""
    def has(name, usual, *kinds):
        value = b.get(name)
        if value is not None and type(value) not in kinds:
            raise ValueError(WRONG)
        return usual if value is None else value
    if not isinstance(b, dict):
        raise ValueError(WRONG)
    kind = kind or b.get('kind')
    found = {'kind': kind, 'id': has('id', '', str), 'writer': has('writer', '', str), 'n': has('n', 0, int), 'was': has('was', 0, int), 'device': has('device', '', str)}
    if not found['id'] or not found['writer'] or found['n'] <= 0 or kind not in (DRAFT, TURN) or kind == TURN and not b.get('key'):
        raise ValueError(WRONG)
    when, seen = has('when', None, int, float), has('seen', None, dict)
    if seen and any(type(last) is not int for last in seen.values()):
        raise ValueError(WRONG)
    return {**found, 'key': has('key', '', str), 'body': has('body', None, dict), 'how': has('how', '', str), 'ask': has('ask', None, str), 'again': has('again', False, bool), 'aside': has('aside', '', str), 'seen': seen,
            'when': None if when is None else (datetime.datetime(1970, 1, 1, tzinfo=datetime.timezone.utc) + datetime.timedelta(milliseconds=when)).isoformat()}


def end_of(b):
    """The draft that a job ends, for insert(). None when the job came without one."""
    if b.get('draft') is None:
        return None
    return {**checked(b['draft'], DRAFT), 'body': None, 'how': SENT, 'store': b['draft'].get('store')}


def end(c, draft):
    """The same words cannot wait any more when their job is stored. This belongs to its transaction. Returns the number for tell()."""
    return newest(c) if save(c, [draft], draft['store']) else 0


def save(c, rows, store=None):
    """Store these writes of one page. store: the one that their numbers are from."""
    here = store_of(c)
    return [(row, take(c, **{key: value for key, value in row.items() if key != 'store'} | ({'was': 0} if store and store != here else {}))) for row in rows]


def mount_shared(app, board):
    import noctq_talk  # It needs path_of(), and so does the backup, which needs nothing of it.
    loop = None

    def picture(jid):
        """The row of the history, for a page that has not loaded it. None: it was deleted for good."""
        row = board.get(jid)
        return board.state(row) if row else None

    def answer(value, status=200):
        return web.Response(text=written(value), status=status, content_type='application/json')

    def news(c, b):
        since = b.get('since') or 0
        if type(since) is not int or not isinstance(b.get('store') or '', str):
            raise ValueError(WRONG)
        return changes(c, since, b.get('store'), picture, noctq_talk.asked_now)

    def runs(work, writes):
        """work(c, req, b) in one transaction. The number is told as soon as it is stored."""
        async def act(req):
            def do(b):
                with board.db() as c:
                    c.execute('BEGIN IMMEDIATE' if writes else 'BEGIN')  # All that one answer says is of the same moment.
                    out, rev = work(c, req.match_info, b), newest(c)
                tell(rev)
                if (gone := out.pop('gone', None)) is not None:
                    forget(board.db, gone)
                return out
            try:
                return answer(await asyncio.to_thread(do, await board.body(req) if writes else {'since': int(req.query.get('since') or 0), 'store': req.query.get('store')}))
            except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
                return board.error(400, WRONG)
            except sqlite3.Error as exc:
                if getattr(exc, 'sqlite_errorcode', 0) & 0xff != sqlite3.SQLITE_FULL:
                    raise
                return answer({'error': FULL, 'full': True}, 507)
        return act

    def look(c, _, b):
        return news(c, b)

    def write(c, _, b):
        about, given = {key: b[key] for key in ('writer', 'device') if key in b}, b.get('rows') or []
        rows = [stands(c, row, at, picture) for row, at in save(c, [checked({**about, **row}) for row in given], b.get('store'))]
        return {**news(c, b), 'rows': rows}

    def read_talk(c, at, b):
        head, here = head_of(c, at['id'], noctq_talk.asked_now), store_of(c)
        since = b['since'] if b['since'] <= head['rev'] and b['store'] in (None, here) else 0
        return {**head, 'store': here, 'since': since, 'turns': turns(c, at['id'], since)}

    def change_talk(c, at, b):
        if b.get('forever') is not True and type(b.get('deleted')) is not bool:
            raise ValueError(WRONG)
        if b.get('forever') is True:
            gone = erase(c, at['id'])
            return {**news(c, b), 'gone': gone}
        delete(c, at['id'], b['deleted'])
        if b['deleted']:
            later()
        return news(c, b)

    def tidy():
        try:
            with board.db() as c:
                c.execute('BEGIN IMMEDIATE')
                before = newest(c)
                gone, rev = sweep(c), newest(c)
            if rev != before:
                tell(rev)
                forget(board.db, gone)
        except (sqlite3.Error, OSError) as exc:  # The next one that is deleted, or the next start, does it.
            log.warning('Deleted conversations are still there: %s', type(exc).__name__)

    def later():
        """Called from the thread that writes."""
        loop.call_soon_threadsafe(loop.call_later, REGRET + 1, loop.run_in_executor, None, tidy)

    async def begin(_app):
        nonlocal loop
        loop = asyncio.get_running_loop()
        loop.run_in_executor(None, tidy)

    async def keep(req):
        try:
            name = await receive(req.content)
            lacked = await asyncio.to_thread(arrived, name)
        except asyncio.TimeoutError:
            return board.error(408, '圖片傳到一半就停了，請再試一次。')
        except ValueError as exc:
            return board.error(400, str(exc))
        except OSError as exc:
            import noctq_daily
            return answer({'error': FULL, 'full': True}, 507) if noctq_daily.full(exc) else board.error(500, f'沒有存下這張圖：{exc.strerror or exc}')
        return answer({'name': name, 'lacked': lacked})

    def arrived(name):
        """Whether something waited for this picture. Then it is news for every page, and no row changes for it."""
        with board.db() as c:
            c.execute('BEGIN IMMEDIATE')
            lacked = name in wanted(c)
            if lacked:
                c.execute('UPDATE shared SET rev=? WHERE kind=?', (newest(c) + 1, STORE))
            rev = newest(c)
        tell(rev)
        return lacked

    async def show(req):
        path = path_of(req.match_info['name'])
        return web.FileResponse(path, headers={'Content-Type': KINDS[path.suffix]}) if path else board.error(404, '找不到這張圖。')

    app.on_startup.append(begin)
    app.add_routes([web.get('/api/shared', runs(look, False)), web.post('/api/shared', runs(write, True)), web.post('/api/shared/picture', keep), web.get('/api/shared/picture/{name}', show),
                    web.get('/api/shared/talk/{id}', runs(read_talk, False)), web.post('/api/shared/talk/{id}', runs(change_talk, True))])
