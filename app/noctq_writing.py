"""The words that a model writes for a sentence, on the page while they come, and every version of them.

POST /api/writing begins one and answers at once. It goes on by itself until it is done or stopped, like a question of the conversation, and
GET /api/writing/ID brings all of it to whoever asks, see noctq_live.py. It stands in the line for the card without an end, so it comes between two
pictures of a batch. Only a finished text is a version. It is in the history before any page hears of it.

A sentence has a sheet, and the versions are its rows in the table shared (kind 'words'): key is the sheet, the order is that of place. A row is
only added, and no text in it is ever changed, so nothing that was written is lost. Only an empty place is filled, when that picture has its words, see filled(). An older release does not know the kind and leaves it alone. The rows go when
the last picture of the sheet is deleted for good and no open sentence names it, see erase().

Nothing of a text goes into a file or a log.
"""
import asyncio
import json
import logging
import re
import secrets
import time
import uuid
from contextlib import suppress

from aiohttp import web

import noctq_beside as beside
import noctq_each
import noctq_effort
import noctq_extend as extension
import noctq_record
import noctq_shared as shared
import noctq_stop
from noctq_expand import Unchanged, tidy
from noctq_graph import NEGATIVE
from noctq_helper import is_large
from noctq_lease import notify
from noctq_live import Live, hears, joined
from noctq_script import traditional

WORDS = 'words'
NAME = re.compile('[0-9a-f]{32}')
HELD = 3600  # Seconds that a finished writing stays in the memory for a page that lost its connection. After that the row in the history tells of it.
COMES = 8  # Seconds that a job waits for a writing nobody here has heard of. The page may still be sending the pictures for it.
SECONDS, LOADS = 150, 240  # For one text, and more for a large model. They count from the moment when the card is there.
LATE = '補寫太久沒有回應，所以停了。舊的還在。'
WAITS = {'image': '這張畫完就寫', 'talk': '等對話答完', 'look': '看完圖就寫', 'train': '訓練做完這一步就寫', 'vision': '前一段文字寫完就寫'}
HOW = ('first', 'other', 'hint', 'more', 'hand', 'half', 'auto')
WRONG = '補寫的資料格式不正確。'
LINES = {'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}
log = logging.getLogger('noctq-board.writing')
writings = {}  # {id: Writing}
jobs = {}  # {job: Live} of the pictures that write for themselves.
halted = {}  # {id: when} of the writings that were stopped before they came here.


class Writing:
    def __init__(self, id, sheet, typed=''):
        self.id, self.sheet, self.typed, self.live, self.handle = id, sheet, typed, Live(), noctq_stop.Generation(uuid.uuid4().hex)
        self.task = self.since = self.ended = None  # since: when the card was there.
        self.result = None  # The version, or None when nothing came of it.
        self.texts = []  # What is ready of a set.
        self.alike = {}  # {number: how often it was written again} of those that are nearly another one all the same.
        self.apart = {}  # {number: short names} of what each text of a set was asked to show, for the page.
        self.spent = 0  # Seconds that the model needed.
        self.failed = None  # Why a set has no more texts than these.


def going():
    """The writing of this moment or the next one in line, or None."""
    return next((w for w in writings.values() if w.task and not w.task.done()), None)


def busy():
    return going() is not None


def view():
    """For the listing. No letters and no number of them, or every piece would build the listing anew. typed: the sentence, so that every page can bring it back."""
    w = going()
    return w and {'id': w.id, 'sheet': w.sheet, 'state': w.live.state['state'], 'typed': w.typed}


# ---------- versions ----------
def version(row):
    return {'id': row['id'], 'changed': row['changed'], **json.loads(row['body'])}


def versions(c, sheet):
    return [version(row) for row in c.execute('SELECT * FROM shared WHERE kind=? AND key=? AND body IS NOT NULL ORDER BY place, rev', (WORDS, sheet))]


def find(c, id):
    row = c.execute('SELECT * FROM shared WHERE kind=? AND id=? AND body IS NOT NULL', (WORDS, id)).fetchone()
    return version(row) if row else None


def keep(board, sheet, id, body):
    """Store one more version. Returns it. The same id twice is the same version."""
    with board.db() as c:
        c.execute('BEGIN IMMEDIATE')
        if not (row := c.execute('SELECT 1 FROM shared WHERE id=?', (id,)).fetchone()):
            place, rev = (c.execute('SELECT MAX(place) FROM shared WHERE kind=? AND key=?', (WORDS, sheet)).fetchone()[0] or 0) + 1, shared.newest(c) + 1
            c.execute('INSERT INTO shared(id, kind, key, place, rev, changed, heard, body) VALUES (?,?,?,?,?,?,?,?)', (id, WORDS, sheet, place, rev, shared.stamp(), '{}', shared.written(body)))
        found = find(c, id)
    if not row:
        shared.tell(rev)
    return found


def filled(board, sheet, version, id, texts, body):
    """Words that pictures of a set wrote when it was their turn. texts: {number of the picture: its words}. They get the empty places of this version.
    When there is none, or something else stands there by now, or these were told of another thing that must not appear, all of them together are a version of their own. Returns the version that has them."""
    with board.db() as c:
        c.execute('BEGIN IMMEDIATE')
        row = version and c.execute('SELECT body FROM shared WHERE kind=? AND key=? AND id=? AND body IS NOT NULL', (WORDS, sheet, version)).fetchone()
        there = json.loads(row['body']) if row else {}
        now = [*there.get('texts', ())]
        now += [None] * (max(texts) + 1 - len(now))
        fits = bool(there) and all(now[n] in (None, text) for n, text in texts.items()) and (there.get('avoid') or '') == (body.get('avoid') or '')
        for n, text in texts.items():
            now[n] = text
        if fits:
            if now == there['texts']:
                return version
            rev = shared.newest(c) + 1
            c.execute('UPDATE shared SET body=?, rev=?, changed=? WHERE id=?', (shared.written({**there, 'texts': now}), rev, shared.stamp(), version))
    if fits:
        shared.tell(rev)
        return version
    if there:  # It goes on from that one, whose sentence it is. What was only taken over from there heard what was said there.
        body = {**{k: v for k, v in body.items() if k not in ('sentence', 'typed')}, **{k: there[k] for k in ('sentence', 'typed') if k in there}, 'from': version, **heard_before(there, {n: text for n, text in enumerate(now) if text and n not in texts}, body)}
    with board.db() as c:
        taken = c.execute('SELECT 1 FROM shared WHERE id=?', (id,)).fetchone()
    return keep(board, sheet, uuid.uuid4().hex if taken else id, {**body, 'texts': now})['id']


def told_of(version, text):
    """What must not appear, as it was told to whoever wrote this text. older: {number: that} of the texts that a version took over from the one before it, see heard_before()."""
    n = str(version['texts'].index(text)) if text in version['texts'] else None
    return version.get('older', {}).get(n, version.get('avoid'))


def heard_before(there, taken, body):
    """What a new version with this body has to say about the texts that it takes over from that one: what their writer was told must not appear, where that is another thing now, and what they were asked to show. taken: {number: text}."""
    older = {str(n): heard for n, text in taken.items() if (heard := told_of(there, text) or '') != (body.get('avoid') or '')}
    apart = names(there, [taken.get(n) for n in range(len(there['texts']))])
    return {**({'older': older} if older else {}), **({'apart': apart} if apart else {})}


def changed_from(c, id, text):
    """What this text of a version was before a person changed it, the last one first. An empty list: he did not."""
    found, seen, v = [], set(), find(c, id)
    n = v['texts'].index(text) if v and text in v['texts'] else None
    while n is not None and v and v['id'] not in seen:
        seen.add(v['id'])
        now, hand = v['texts'][n] if n < len(v['texts']) else None, v['how'] == 'hand'
        v = find(c, v.get('from'))
        before = v['texts'][n] if v and n < len(v['texts']) else None
        if not hand and before != now:
            break  # A model wrote it.
        if before and before != (found or [text])[-1]:
            found.append(before)
    return found


def still_alike(alike, texts, fixed):
    """What was noted about texts that are nearly another one of their set, {number: how often they were written again}, as far as it is true of these texts."""
    return {n: tries for n, tries in alike.items() if n.isdecimal() and int(n) < len(texts) and texts[int(n)] and type(tries) is int
            and noctq_each.alike(texts[int(n)], [t for m, t in enumerate(texts) if t and m != int(n)], fixed)} if isinstance(alike, dict) else {}


def names(version, texts=None):
    """{number: short names} of what the texts of a version were asked to show. texts: only of those that still stand there as they are in the version."""
    found, there = (version or {}).get('apart') or {}, (version or {}).get('texts') or []
    return found if texts is None else {n: said for n, said in found.items() if int(n) < min(len(there), len(texts)) and there[int(n)] == texts[int(n)]}


def of_jobs(c, ids):
    """The sheets that these pictures name."""
    found = set()
    for jid in ids:
        row = c.execute('SELECT options FROM jobs WHERE id=?', (jid,)).fetchone()
        with suppress(ValueError, TypeError, AttributeError):
            found.add(json.loads(row[0]).get('sheet'))
    return {sheet for sheet in found if isinstance(sheet, str)}


def erase(c, sheets):
    """Delete the versions of these sheets that no picture and no open sentence names any more."""
    open_ones = {((json.loads(row[0]).get('settings') or {}).get('written') or {}).get('sheet') for row in c.execute('SELECT body FROM shared WHERE kind=? AND body IS NOT NULL', (shared.DRAFT,))} if sheets else ()
    gone = [s for s in sheets if s not in open_ones and not c.execute("SELECT 1 FROM jobs WHERE json_valid(options) AND json_extract(options,'$.sheet')=? LIMIT 1", (s,)).fetchone()]
    c.executemany('DELETE FROM shared WHERE kind=? AND key=?', [(WORDS, s) for s in gone])
    return gone


# ---------- what is asked ----------
def text_list(value, count=100):
    """The words of every picture of a set: a text, or None for one that gets its own when it is its turn. They are checked as the words of a sentence are, see check_request()."""
    if not isinstance(value, list) or any(t is not None and not isinstance(t, str) for t in value):
        raise ValueError(WRONG)
    return [t.strip() or None if t else None for t in value][:count]


def why(text):
    """What a writing waits for, in a few words. The seconds of the lease would be news every second."""
    from noctq_gpu import LEASE
    now = LEASE.describe()
    if now['state'] == 'busy' and now['mine'] and now['task'] in WAITS:
        return WAITS[now['task']]
    return re.sub('，已 [^）]*(?=）)', '', text)


def half(live, n, source, own, sentence):
    """What is worth keeping of a text that was stopped: whole sentences, or None."""
    settled, raw = live.texts.get(n, ('', ''))
    settled = '' if settled.strip() == source.strip() else settled  # Nothing was written behind the words that it began with.
    if settled:
        return settled
    behind = live.texts.get(n, ('', ''))[0]
    for least in (None, 2):  # The second time a single short sentence is enough: somebody has seen it.
        with suppress(Unchanged):
            text = traditional(tidy(raw, '' if behind else sentence, least), sentence)
            return joined(behind, text) if behind else sentence.rstrip() + '\n' + text if own and not text.startswith(sentence.rstrip()) else text
    return None


def said(exc):
    """What the page says about a writing that failed."""
    if isinstance(exc, (Unchanged, ValueError, RuntimeError)) and str(exc):
        return str(exc)[:300]
    return '本機模型服務沒有回應。'


def mount_writing(app, board):
    turn, closing = asyncio.Lock(), []

    def write(w, opts, prompts, sources, sentence):
        """In a thread that holds the card. prompts: what each text begins with. Those that are there already are not written again. sentence: what the person wrote."""
        from noctq_comfy import clear_staged, upload
        from noctq_reference import flatten
        uid, texts, forever = uuid.uuid4().hex, w.texts, float('inf')
        asked = '\n'.join(filter(None, (sentence, opts.get('hint')))) if opts.get('hint') or opts.get('more') else None
        try:
            with board.shown_text(opts['helper'], forever) if is_large(opts.get('helper')) else board.image_slot(board.noctq_comfy.api, uses=board.noctq_names.helper(opts.get('helper')), wait=forever):
                names = [upload(extension.png(flatten(source())), uid, n) for n, source in enumerate(sources, 1)]
                for n, prompt in enumerate(prompts):
                    if prompt is None or texts[n] is not None:
                        continue
                    w.live.at, w.since = n, time.monotonic()
                    theirs = {**opts, 'seed': (opts['seed'] + n) % 2**32, 'request': opts.get('typed') or sentence}  # The writer of a change hears the sentence too.
                    if theirs.get('style_only') and theirs.get('more'):
                        theirs['style_details'] = prompt
                    try:
                        if len(prompts) > 1:  # Every picture of the set gets words of its own, also when a change makes them alike.
                            keep_one(w, n, board.own_details(theirs, prompt, names, n, [t for t in texts if t], asked), None if asked or names else theirs, sentence)
                        else:
                            texts[n] = board.details_for(theirs, prompt, names)
                    except Unchanged as exc:
                        if not any(texts):
                            raise
                        w.failed = said(exc)
                        break  # The pictures without one get theirs when it is their turn. What was to be changed stays as it is, see go().
                    finally:
                        w.spent += time.monotonic() - w.since
                    w.live.settled(texts[n])
        finally:
            w.since = None
            clear_staged(uid)

    def keep_one(w, n, found, opts, sentence):
        """found: as own_details() returns it. opts: None for a change, which is asked the same for every text."""
        w.texts[n], tries, same = found
        if same:
            w.alike[str(n)] = tries
        elif opts and (said := board.shown_as(opts, sentence, n, tries, same)):
            w.apart[str(n)] = said

    def cut_off(w, n, prompt, opts, sentence):
        """What a stop leaves of this text, or None: whole sentences of it, or else the whole text that was only too near another one."""
        letters = w.live.texts.get(n, ('', ''))[1]
        if text := half(w.live, n, prompt, bool(opts.get('own_words')), sentence):
            noctq_record.cut(text, letters, prompt, opts.get('typed') or prompt)
            return text
        text, tries = w.live.whole.get(n, (None, 0))
        if text:
            w.alike[str(n)] = tries
        return text

    async def from_ahead(w, key, opts, count, sentence):
        """The words that were written while he typed, also when they are still on their way."""
        ahead, texts = board.ahead, w.texts
        if not key or ahead.seed(key) is None:
            return
        opts['seed'] = ahead.seed(key)
        live = ahead.live
        live.joins(w.live)
        try:
            while ahead.running and ahead.seed(key) is not None:
                if w.handle.stopping():
                    await ahead.pause(5)
                await asyncio.sleep(.05)
        finally:
            live.leaves(w.live)
        ahead.give(key)
        for n in range(count):
            if found := ahead.take(key, (opts['seed'] + n) % 2**32):
                keep_one(w, n, found, opts if count > 1 else None, sentence)
                w.live.at = n
                w.live.settled(texts[n])

    async def my_turn(w):
        """One writing at a time, in the order of the presses."""
        if not turn.locked():
            return await turn.acquire()
        w.live.tell('wait', '前一次寫完就寫')
        mine = asyncio.ensure_future(turn.acquire())
        try:
            while not (await asyncio.wait({mine}, timeout=.2))[0]:
                noctq_stop.check()
        except BaseException:
            if not mine.cancel():
                turn.release()
            raise

    async def go(w, b, opts, prompt, prompts, sources, key, body):
        noctq_stop.current.set(w.handle)
        hears.set(w.live)
        notify.set(lambda text: w.live.tell('wait', why(text)))
        limit = SECONDS + (LOADS if is_large(opts.get('helper')) else 0) + (noctq_effort.TIME if opts.get('think') else 0)
        w.texts = [None] * len(prompts)
        how, failed, edits = body['how'], None, bool(opts.get('hint') or opts.get('more'))
        try:
            await my_turn(w)
            try:
                noctq_stop.check()
                await from_ahead(w, key, opts, len(prompts), prompt)
                if any(p is not None and t is None for p, t in zip(prompts, w.texts)):
                    noctq_stop.check()
                    await board.clear_way(key=None)  # What the workbench does by itself makes way. A picture that somebody asked for does not, so this one stands in the line.
                    work = asyncio.ensure_future(asyncio.to_thread(write, w, opts, prompts, sources, prompt))
                    while not (await asyncio.wait({work}, timeout=.5))[0]:
                        more = noctq_effort.TIME if w.live.state['state'] == 'proof' else 0  # It thinks first, whatever the writer does. Its time counts from its own start.
                        if w.since and time.monotonic() - max(w.since, w.live.fresh) > limit + more and not failed:  # For every try of a text.
                            failed = LATE
                            w.handle.request()
                    work.result()
            finally:
                turn.release()
        except noctq_stop.Stopped:
            if failed and w.live.state['state'] == 'proof':  # The text is whole. Only the comparison took too long.
                failed = None
            elif not failed:
                how = 'half'
            if not failed:
                w.texts = [t or p and cut_off(w, n, p, opts, prompt) for n, (t, p) in enumerate(zip(w.texts, prompts))]
        except noctq_stop.Detached:
            return
        except Exception as exc:
            log.warning('A text was not written: %s', type(exc).__name__)
            failed = said(exc)
        end, texts, told, failed = {'done': None}, w.texts, {}, failed or w.failed
        if any(texts):  # What is there of a set stays, and the version says why there is no more.
            if stayed := [n for n, (text, before) in enumerate(zip(texts, prompts)) if edits and before and not text]:  # A change of several texts that got only so far. The others are still those that he has read.
                texts, told = [text or before for text, before in zip(texts, prompts)], {'stayed': stayed}
            told.update({'seconds': round(w.spent)} if w.spent >= 1 else {}, **({'failed': failed} if failed else {}), **({'alike': w.alike} if w.alike else {}), **({'apart': w.apart} if w.apart else {}), **({'rounds': rounds} if (rounds := sum(w.live.tries.values())) else {}))
            try:
                if stayed and (there := await asyncio.to_thread(stored, body.get('from'))):
                    told.update(heard_before(there, {n: texts[n] for n in stayed}, body))
                w.result = await asyncio.to_thread(keep, board, w.sheet, w.id, {**body, **told, 'how': how, 'texts': texts})
                end = {'done': w.result}
                board.hold_for_line(w.id, texts)
            except Exception as exc:  # The text itself is there, so the page gets it all the same.
                log.exception('A version was not stored')
                end = {'done': {'id': w.id, **body, **told, 'how': how, 'texts': texts}, 'lost': type(exc).__name__}
        elif failed:
            end = {'failed': failed}
        w.live.close(**end)

    async def run(w, *args):
        board.bump()
        try:
            await go(w, *args)
        except Exception as exc:
            log.exception('A writing came to nothing')
            w.live.close(failed=said(exc))
        finally:
            if w.live.end is None and not closing:
                w.live.close(done=None)
            w.ended = time.monotonic()
            board.bump()
            asyncio.get_running_loop().call_soon(board.looker.start)

    async def begin(req):
        try:
            b = await board.body(req)
            id, sheet = b.get('id'), b.get('sheet')
            if not all(isinstance(v, str) and NAME.fullmatch(v) for v in (id, sheet)):
                raise ValueError(WRONG)
            if id in writings:
                return board.reply({'id': id}, 202)
            hint, more, given = b.get('hint'), b.get('more') is True, text_list(b['texts']) if b.get('texts') is not None else None
            hint = hint.strip() if isinstance(hint, str) else ''
            if (hint or more) and not any(given or ()):
                raise ValueError('還沒有可以改的字。')
            count = b.get('count', 1)
            many = type(count) is int and count > 1 and b.get('vary') is True and not (hint or more or b.get('look') is True)
            prompt, count, fixed, opts = board.check_request({**{k: v for k, v in b.items() if k not in ('texts', 'first', 'writing')}, **({'expand': True} if many else {'expand': 'now', 'count': 1})})
            if 'expand' not in opts:
                raise ValueError('這個做法不需要文字，沒有可以補寫的內容。')
            opts.update({'hint': hint} if hint else {}, **({'more': True} if more else {}), **({'part': True} if b.get('region_mask') is not None else {}))
            count = min(count, board.WRITTEN_AT_ONCE) if opts.get('vary') and is_large(opts.get('helper')) else 1
            prompts = given if hint or more else [opts.get('style_details') or prompt] * count
            other = b.get('other') is True
            key = None if hint or more or other or opts.get('style_only') else board.written_key(prompt, opts, fixed)
            if other:  # With the seed that he typed the same words would come again. That seed is for the picture.
                opts['seed'] = secrets.randbelow(2**32)
            sources = await board.draft_pictures(b)
        except json.JSONDecodeError:
            return board.error(400, '資料格式不正確。')
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc) or WRONG)
        now = time.monotonic()
        for old in [k for k, w in writings.items() if w.ended and now - w.ended > HELD]:
            del writings[old]
        asked = b.get('typed') if isinstance(b.get('typed'), str) else None
        w = writings[id] = Writing(id, sheet, asked or prompt)
        for old in [k for k, when in halted.items() if now - when > HELD]:
            del halted[old]
        if halted.pop(id, None):  # The stop was faster than the pictures that came along.
            w.live.close(done=None)
            w.ended = now
            return board.reply({'id': id}, 202)
        body = {'sentence': prompt, **({'typed': asked} if asked is not None and asked != prompt else {}), 'how': 'hint' if hint else 'more' if more else 'other' if other else 'first', **({'hint': hint} if hint else {}),
                **{k: b[k] for k in ('from', 'base') if isinstance(b.get(k), str)}, **{k: opts[k] for k in ('helper', 'think', 'seed', 'places') if opts.get(k) is not None},
                **({'style': opts['style']['name']} if opts.get('style') else {}), **({'look': True} if opts.get('style_only') else {}), **({'avoid': b['negative'].strip()} if isinstance(b.get('negative'), str) else {}),
                **({'whole': True} if not opts.get('own_words') else {})}
        w.task = asyncio.create_task(run(w, b, opts, prompt, prompts, sources, key, body))
        return board.reply({'id': id}, 202)

    async def listen(req):
        """All of it until now, and then the rest."""
        id = req.match_info['id']
        live = jobs.get(id[4:]) if id.startswith('job:') else writings[id].live if id in writings else None
        if not live:
            done = await asyncio.to_thread(stored, id)
            if not done:
                return board.error(404, '工作台重新啟動，這次沒寫完。')
            live = Live()
            live.close(done=done)
        out = web.StreamResponse(headers=LINES)
        with suppress(ConnectionError):
            await out.prepare(req)
            await live.listen(lambda part: out.write(shared.written(part).encode() + b'\n'), lambda: closing or req.transport is None or req.transport.is_closing())
        return out

    def stored(id):
        with board.db() as c:
            return find(c, id)

    async def stop(req):
        w = writings.get(req.match_info['id'])
        if w and w.task and not w.task.done():
            w.handle.request()
            await asyncio.wait({w.task}, timeout=20)
        elif not w and NAME.fullmatch(req.match_info['id']):
            halted[req.match_info['id']] = time.monotonic()
        return board.reply({'stopped': True})

    async def words(req):
        sheet = req.match_info['sheet']

        def read():
            with board.db() as c:
                return versions(c, sheet)
        return board.reply({'versions': await asyncio.to_thread(read)})

    async def add(req):
        """A version that no model wrote now: words that were changed by hand, or ones that were written ahead and are used. gone: true, a sentence was wiped and nobody took that back."""
        sheet = req.match_info['sheet']
        try:
            b = await board.body(req)
            if not NAME.fullmatch(sheet):
                raise ValueError(WRONG)
            if b.get('gone') is True:
                def drop():
                    with board.db() as c:
                        c.execute('BEGIN IMMEDIATE')
                        gone = erase(c, {sheet})
                    if gone:
                        with board.db() as c:
                            c.execute('PRAGMA wal_checkpoint(TRUNCATE)')
                    return gone
                return board.reply({'gone': bool(await asyncio.to_thread(drop))})
            id, texts = b.get('id'), text_list(b.get('texts'))
            if not isinstance(id, str) or not NAME.fullmatch(id) or not any(texts) or b.get('how') not in HOW or not isinstance(b.get('sentence'), str):
                raise ValueError(WRONG)
        except (ValueError, TypeError, AttributeError) as exc:
            return board.error(400, str(exc) or WRONG)
        body = {k: b[k] for k in ('sentence', 'typed', 'how', 'hint', 'from', 'helper', 'think', 'style', 'seed', 'base', 'look', 'avoid', 'whole', 'places', 'seconds', 'rounds', 'older') if b.get(k) is not None}
        if not isinstance(body.get('older'), dict):
            body.pop('older', None)
        if alike := still_alike(b.get('alike'), texts, b['sentence']):  # A change by hand may have made two of them different.
            body['alike'] = alike
        if apart := names(await asyncio.to_thread(stored, body['from']) if isinstance(body.get('from'), str) else None, texts):
            body['apart'] = apart
        return board.reply(await asyncio.to_thread(keep, board, sheet, id, {**body, 'texts': texts}))

    async def sent(req):
        """The words that the image model would get for this draft. Nothing is asked and nothing is drawn."""
        try:
            return board.reply(composed(board, await board.body(req)))
        except (ValueError, TypeError, AttributeError) as exc:
            return board.error(400, str(exc) or WRONG)

    async def leave(_app):
        closing.append(True)
        works = [w for w in writings.values() if w.task and not w.task.done()]
        for w in works:
            w.handle.request()
        if works:
            await asyncio.wait({w.task for w in works}, timeout=15)

    app.on_shutdown.append(leave)
    app.add_routes([web.post('/api/writing', begin), web.get('/api/writing/{id}', listen), web.post('/api/writing/{id}/stop', stop),
                    web.get('/api/words/{sheet}', words), web.post('/api/words/{sheet}', add), web.post('/api/sent', sent)])


async def ahead_live(req, ahead, key, write):
    """The words that are written while somebody types, as they come, and then what write() says."""
    out, own = web.StreamResponse(headers=LINES), Live()

    async def follow():
        from_ = None
        while not work.done():
            if ahead.writes(key) and ahead.live is not from_:
                from_ = ahead.live
                from_.joins(own)
            await asyncio.wait({work}, timeout=.05)
        if from_:
            from_.leaves(own)
        try:
            said = work.result()
        except Exception as exc:  # It only saves time. The picture writes its own words then.
            log.info('Nothing was written ahead: %s', type(exc).__name__)
            said = {'ready': False}
        own.close(**said)
    work = asyncio.ensure_future(write())
    follows = asyncio.ensure_future(follow())
    with suppress(ConnectionError):
        await out.prepare(req)
        await own.listen(lambda part: out.write(shared.written(part).encode() + b'\n'), lambda: req.transport is None or req.transport.is_closing())
    await asyncio.wait({follows})
    return out


# ---------- the words of a job ----------
async def arrived(id, tell, stored):
    """(the version or what is like one, whether it is stored, why there is none) of the writing that a job was sent with, when it is done. The caller does not hold the card.

    stored(): the version, for a writing that ended before a restart."""
    own, seen, until = hears.get(), None, time.monotonic() + COMES
    while not (w := writings.get(id)):
        if found := await stored():
            return found, True, ''
        if time.monotonic() > until:
            return None, False, '工作台沒有收到這次補寫'
        noctq_stop.check()
        tell()
        await asyncio.sleep(.3)
    try:
        while w.task and not w.task.done():
            noctq_stop.check()
            tell()
            if own and not seen:
                seen = w.live
                seen.joins(own)  # Whoever looks at the empty picture sees the words come.
            await asyncio.wait({w.task}, timeout=.3)
    finally:
        if seen:
            seen.leaves(own)
    if w.result:
        return w.result, True, ''
    end = w.live.end or {}
    return end.get('done'), False, end.get('failed') or '已經停止'


# ---------- what is really sent ----------
def composed(board, b):
    """{'text', 'parts': [{'name', 'text'}], 'later': [...]}. nth: which picture of a set it is about. The same functions compose it as for a real picture, see sent_edit() and sent_like() in noctq_reference.py and sent() in noctq_wide.py."""
    from noctq_reference import sent_edit, sent_like
    from noctq_wide import sent as sent_new
    texts = text_list(b['texts']) if b.get('texts') is not None else []
    prompt, count, _, opts = board.check_request({k: v for k, v in b.items() if k not in ('texts', 'writing', 'nth')})
    nth = b['nth'] if type(b.get('nth')) is int and 0 <= b['nth'] < count else 0
    written = nth < len(texts) and bool(texts[nth])
    first = None if written or nth else opts.get('first')  # The first picture is drawn from these words of his as they are.
    words = texts[nth] if written else first or ('' if opts.get('style_only') else prompt)
    style, backdrop, helpers = opts.get('style'), opts.get('backdrop'), beside.asked(b)
    edits = any(b.get(k) for k in ('upload', 'previous', 'reference_from'))
    details = (words if opts.get('style_only') else '') or opts.get('style_details') or ''
    words = '' if opts.get('style_only') else words
    if opts.get('refine'):
        text = prompt
    elif edits:
        text = sent_edit(words, {'style': style, 'part': b.get('region_mask') is not None, 'kept': bool(opts.get('kept')), 'extend': opts.get('extend'), 'cutout': backdrop == 'none',
                                 'keep': bool(opts.get('extend_only') or opts.get('cutout_only'))}, 1 + len(helpers), details)
    elif helpers or b.get('style_pictures') and style and not backdrop:
        like = len(b.get('style_pictures') or ()) if style and not backdrop else 0
        about = [about for about, *_ in helpers]
        text = sent_like(words, style, [*beside.manner(about), *range(len(helpers) + 1, len(helpers) + like + 1)], backdrop == 'none', len(helpers) + like)
    else:
        text = sent_new(words, style, backdrop)
    core = words or details
    before, found, after = text.partition(core) if core else ('', '', text)
    if core and not found:  # pic1 has another name for the model, so the words themselves differ.
        before, core, after = '', text, ''
    names = '、'.join(n for n, on in (('畫風', style), ('背景', backdrop), ('延伸', opts.get('extend'))) if on) or '其他'
    parts = [{'name': name, 'text': part.strip()} for name, part in ((names, before), ('補寫' if written else '你寫的', core), (names, after)) if part.strip()]
    waits = opts.get('expand') and not written and not first and not (opts.get('style_only') and details)
    later = [*(['補寫：輪到時才寫'] if waits else []), *(['畫風的空格：輪到時補上'] if opts.get('gaps') else []),
             *(['其他張：輪到時才寫'] if count > 1 and opts.get('vary') and any(t is None for n, t in enumerate([*texts, *[None] * count][:count]) if n != nth) else [])]
    fast, avoid = bool(opts.get('turbo')) or edits or bool(helpers), (opts.get('negative') or '').strip()
    return {'text': text, 'parts': parts, 'later': later, **({'negative': opts.get('negative') if opts.get('negative') is not None else NEGATIVE} if not fast else {}), **({'unread': True} if fast and avoid else {})}
