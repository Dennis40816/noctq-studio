"""Sentences that were not sent yet and conversations, on the phone and on the computer. Nothing of them may be lost without the person seeing it."""
import asyncio
import base64
import contextlib
import hashlib
import io
import json
import os
import random
import re
import socket
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from contextlib import closing
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_shared as shared
from lab import Environment, picture
from test_folders import fill

HELPER = 'ollama:helper:test'


def photo(color=(90, 120, 150), kind='PNG'):
    data = io.BytesIO()
    picture((64, 48), color).save(data, kind)
    return data.getvalue()


def name_of(data, ending='.png'):
    return hashlib.sha256(data).hexdigest() + ending


class Table:
    """The table alone, in memory."""

    def __init__(self):
        self.c = sqlite3.connect(':memory:', isolation_level=None)
        self.c.row_factory = sqlite3.Row
        self.c.execute('CREATE TABLE jobs(id TEXT PRIMARY KEY, folder TEXT)')
        self.store, _ = shared.prepare(self.c)

    def put(self, id, writer, n, was=0, body=None, kind='draft', key='new', store=None, **more):
        return shared.save(self.c, [shared.checked({'id': id, 'writer': writer, 'n': n, 'was': was, 'body': body, 'kind': kind, 'key': key, **more})], store)[0][1]

    def rows(self):
        return {row['id']: row for row in self.c.execute("SELECT * FROM shared WHERE kind IN ('draft','turn')")}

    def words(self):
        return {id: json.loads(row['body']) if row['body'] else row['how'] for id, row in self.rows().items()}

    def news(self, since=0, store=None):
        return shared.changes(self.c, since, store, lambda jid: None, lambda ask: False)


class Rule(unittest.TestCase):
    """What becomes of a write. The table has the last word, so all of this is said to it alone."""

    def setUp(self):
        self.enterContext(mock.patch.object(shared, 'FOLDER', Path(self.enterContext(tempfile.TemporaryDirectory()))))
        self.t = Table()
        self.addCleanup(lambda: self.t.c.close())

    def test_both_sentences_stay_when_two_wrote_from_the_same_state(self):
        put, words = self.t.put, self.t.words
        self.assertEqual(put('d', 'phone', 1, body={'prompt': 'a'}), 'd')
        seen = self.t.rows()['d']['rev']
        self.assertEqual(put('d', 'desk', 1, seen, {'prompt': 'b'}), 'd', 'it had seen the words that it replaces')
        self.assertEqual(put('d', 'phone', 2, seen, {'prompt': 'c'}), 'd.phone')
        self.assertEqual(words(), {'d': {'prompt': 'b'}, 'd.phone': {'prompt': 'c'}})
        self.assertEqual(put('d', 'phone', 2, seen, {'prompt': 'c'}), 'd.phone', 'its answer was lost, so it comes again')
        self.assertEqual(put('d', 'phone', 3, seen, {'prompt': 'd'}), 'd.phone')
        self.assertEqual(words(), {'d': {'prompt': 'b'}, 'd.phone': {'prompt': 'd'}})
        self.assertEqual(put('d', 'phone', 4, seen), 'd.phone', 'the end of an older state ends its own words only')
        self.assertEqual(words(), {'d': {'prompt': 'b'}, 'd.phone': 'cleared'})

    def test_two_sentences_of_one_page_stay_beside_the_same_one(self):
        """He took the sentence of the computer into the box of the phone, and both wrote at once again."""
        put, words = self.t.put, self.t.words
        put('d', 'phone', 1, body={'prompt': 'boat'})
        first = self.t.rows()['d']['rev']
        put('d', 'desk', 1, first, {'prompt': 'boat of the computer'})
        self.assertEqual(put('d', 'phone', 2, first, {'prompt': 'a long story'}, aside='d.phone.2'), 'd.phone.2')
        self.assertEqual(put('d', 'phone', 3, first, {'prompt': 'a long story, and on'}, aside='d.phone.2'), 'd.phone.2', 'the answer was lost, and he wrote on')
        seen = self.t.rows()['d']['rev']
        put('d', 'desk', 2, seen, {'prompt': 'boat of the computer, more'})
        for _ in 'twice':
            self.assertEqual(put('d', 'phone', 4, seen, {'prompt': 'boat of the computer, second'}, aside='d.phone.4'), 'd.phone.4')
        self.assertEqual(words(), {'d': {'prompt': 'boat of the computer, more'}, 'd.phone.2': {'prompt': 'a long story, and on'}, 'd.phone.4': {'prompt': 'boat of the computer, second'}})
        put('d', 'phone', 5, seen, how='sent', aside='d.phone.4')
        self.assertEqual((words()['d.phone.4'], words()['d']), ('sent', {'prompt': 'boat of the computer, more'}), 'the end goes where the words went')

    def test_an_older_copy_gets_the_newer_words_again(self):
        put, words = self.t.put, self.t.words
        put('d', 'phone', 1, body={'prompt': 'a boat'})
        newer = {'prompt': 'a boat at dusk'}
        # Two pages have what the phone wrote later. The first one brings it back, and the second one makes no other row.
        self.assertEqual(put('d', 'desk', 8, body=newer, again=True, seen={'phone': 5}, aside='d.desk.8'), 'd')
        rev = self.t.rows()['d']['rev']
        self.assertEqual(put('d', 'phone', 9, body=newer, again=True, seen={'phone': 5}, aside='d.phone.9'), 'd')
        self.assertEqual((words(), self.t.rows()['d']['rev']), ({'d': newer}, rev))
        # Somebody has written there meanwhile: both stay. And what is over stays so.
        put('d', 'other', 1, rev, {'prompt': 'something else'})
        self.assertEqual([put('d', 'desk', n, body=newer, again=True, seen={'phone': 5}, aside='d.desk.10') for n in (10, 11)], ['d.desk.10'] * 2)
        self.assertEqual(words(), {'d': {'prompt': 'something else'}, 'd.desk.10': newer})
        put('d', 'other', 2, how='sent')
        self.assertEqual(put('d', 'phone', 12, body=newer, again=True, seen={'phone': 5}, aside='d.phone.12'), 'd')
        self.assertEqual(words(), {'d': 'sent', 'd.desk.10': newer})

    def test_late_words_do_not_come_back_after_the_end(self):
        put, words = self.t.put, self.t.words
        self.assertEqual(put('d', 'phone', 2), 'd', 'the end has overtaken the words')
        put('d', 'phone', 1, body={'prompt': 'a'})
        self.assertEqual(words(), {'d': 'cleared'})
        put('e', 'phone', 5, body={'prompt': '早上的海'})
        put('e', 'phone', 7, how='sent')
        put('e', 'phone', 6, body={'prompt': '早上的海邊'})
        self.assertEqual((words()['e'], self.t.rows()['e']['pictures']), ('sent', None))
        self.assertNotIn('早上', str([tuple(row) for row in self.t.c.execute('SELECT * FROM shared')]), 'its words are erased')

    def test_what_is_a_difference(self):
        put, words, one = self.t.put, self.t.words, name_of(b'1')
        put('d', 'phone', 1, body={'prompt': 'a', 'settings': {'count': 1}})
        rev = self.t.rows()['d']['rev']
        self.assertEqual(put('d', 'desk', 1, body={'prompt': 'a', 'settings': {'count': 1}}), 'd')
        self.assertEqual(self.t.rows()['d']['rev'], rev, 'the same is no news')
        self.assertEqual(put('d', 'desk', 2, body={'prompt': 'a', 'settings': {'count': 4}}), 'd', 'only a setting is another one, so the later one counts')
        self.assertEqual(words(), {'d': {'prompt': 'a', 'settings': {'count': 4}}})
        for n, more in enumerate(({'body': {'prompt': 'a', 'pictures': [{'name': one}]}}, {'body': {'prompt': 'a'}, 'key': 'f' * 32}, {'body': {'prompt': 'a', 'of a newer version': 1}}), 1):
            self.assertEqual(put('d', f'other{n}', 1, **more), f'd.other{n}')
        self.assertEqual(len(words()), 4)

    def test_what_the_table_has_lost_or_ended(self):
        put, words = self.t.put, self.t.words
        put('d', 'desk', 1, how='sent')
        put('e', 'desk', 1, body={'prompt': 'newer'})
        for id in 'def':
            self.assertEqual(put(id, 'phone', 1, body={'prompt': 'as it was'}, again=True), id)
        self.assertEqual(words(), {'d': 'sent', 'e': {'prompt': 'newer'}, 'f': {'prompt': 'as it was'}})

    def test_half_an_emoji_and_names_anywhere(self):
        one, two = name_of(b'1'), name_of(b'2', '.jpg')
        put = self.t.put
        put('d', 'phone', 1, body={'prompt': '好\ud83d', 'later': {'deep': [{'x': one}]}, 'words': f'not {two}'})
        self.assertEqual(self.t.words()['d']['prompt'], '好\ud83d')
        self.assertEqual(self.t.news()['lacks'], [one])
        shared.written(self.t.news()).encode()
        (shared.FOLDER / one).write_bytes(b'1')
        self.assertEqual(self.t.news()['lacks'], [])

    def test_the_numbers_of_another_table_mean_nothing(self):
        put = self.t.put
        put('d', 'desk', 1, body={'prompt': 'b'})
        rev = self.t.rows()['d']['rev']
        self.assertEqual(put('d', 'phone', 1, rev, {'prompt': 'a'}, store='another'), 'd.phone')
        self.assertEqual(put('d', 'phone', 2, rev, {'prompt': 'a'}, store=self.t.store), 'd')
        now = self.t.news()
        self.assertEqual([self.t.news(since, store)['since'] for since, store in ((now['rev'], now['store']), (now['rev'], None), (now['rev'] + 1, now['store']), (now['rev'], 'another'))], [now['rev'], now['rev'], 0, 0])
        with self.assertRaises(ValueError):
            put('store', 'desk', 1, body={'prompt': 'b'})

    def turn(self, id, writer, n, was=0, **turn):
        return self.t.put(id, writer, n, was, turn, 'turn', 'talk')

    def test_two_pages_hear_one_answer(self):
        turn, words = self.turn, self.t.words
        turn('t', 'phone', 1, question='?', ask='a', end='cut', answer='')
        turn('t', 'desk', 1, question='?', ask='a', end='cut', answer='abc')
        turn('t', 'phone', 2, question='?', ask='a', end='cut', answer='ab')
        self.assertEqual(words()['t']['answer'], 'abc', 'what was read already is not taken away')
        turn('t', 'phone', 3, question='?', ask='a', end='stop', answer='abcd')
        turn('t', 'desk', 2, question='?', ask='a', end='stopped', answer='abc')
        turn('t', 'desk', 3, question='?', ask='a', end='cut', answer='abcde')
        self.assertEqual((words()['t']['end'], [*words()]), ('stop', ['t']), 'the first end stays')
        # Asked anew, by the one who saw it.
        turn('t', 'desk', 4, self.t.rows()['t']['rev'], question='?', ask='b', end='cut', answer='')
        self.assertEqual((words()['t']['ask'], [*words()]), ('b', ['t']))
        # And from an older state, while the other device asks too. Both answers stay.
        turn('t', 'phone', 4, question='?', ask='c', end='cut', answer='')
        self.assertEqual({id: t['ask'] for id, t in words().items()}, {'t': 'b', 't.c': 'c'})
        # Once more, so that the same page has asked twice beside the same turn. All three answers stay.
        turn('t', 'phone', 5, question='?', ask='c', end='stop', answer='of c')
        turn('t', 'phone', 6, question='?', ask='d', end='cut', answer='')
        self.assertEqual({id: (t['ask'], t['answer']) for id, t in words().items()}, {'t': ('b', ''), 't.c': ('c', 'of c'), 't.d': ('d', '')})
        self.t.put('t', 'phone', 7, kind='turn', key='talk', ask='d')
        self.assertEqual({id: t if t == 'cleared' else t['ask'] for id, t in words().items()}, {'t': 'b', 't.c': 'c', 't.d': 'cleared'}, 'a question that is taken back is the one with its name')

    def test_a_question_that_was_taken_back_stays_away(self):
        turn, words = self.turn, self.t.words
        turn('t', 'phone', 1, question='?', ask='a', end='cut', answer='')
        turn('t', 'desk', 1, self.t.rows()['t']['rev'], question='?', ask='a', end='cut', answer='a')
        self.t.put('t', 'phone', 2, kind='turn', key='talk', ask='z')
        self.assertEqual(words()['t']['ask'], 'a', 'that was another question')
        self.t.put('t', 'phone', 3, kind='turn', key='talk', ask='a')
        turn('t', 'desk', 2, question='?', ask='a', end='stopped', answer='')
        self.assertEqual(words(), {'t': 'cleared'})
        self.assertEqual(self.t.news()['talks'], [{'id': 'talk', 'rev': self.t.rows()['t']['rev'], 'how': 'cleared'}])

    def test_a_diagnosis_that_waits_is_one_turn(self):
        turn, words = self.turn, self.t.words
        turn('t', 'phone', 1, question='?', end='waits')
        turn('t', 'phone', 2, question='?', ask='t', end='cut', answer='')
        turn('t', 'desk', 1, question='?', ask='t', end='cut', answer='')
        turn('t', 'late', 1, question='?', end='waits')
        self.assertEqual({id: (t.get('ask'), t['end']) for id, t in words().items()}, {'t': ('t', 'cut')})


# ---------- the game ----------
class Record:
    """What a tab keeps in the browser. It is there after a reload and after the tab was closed."""

    def __init__(self, id, was, body, n, dirty, heard=None):
        self.id, self.was, self.body, self.n, self.dirty, self.again = id, was, body, n, dirty, False
        self.aside, self.heard = None, heard


class Bench:
    def __init__(self):
        self.t, self.jobs = Table(), []

    def older(self, copy):
        """Somebody put an older copy of the history into its place."""
        self.t.c.close()
        self.t.c = copy
        self.t.store, _ = shared.prepare(copy)


class Page:
    """How a page has to behave, see the plan. It is the counterpart that board_ui has to be."""
    names = 0

    def __init__(self, bench, device, seen=True):
        Page.names += 1
        self.bench, self.device, self.name = bench, device, f'W{Page.names}'
        self.held, self.since, self.store, self.n, self.flying, self.sending = None, 0, None, 0, [], None
        self.others, self.left = {}, []  # The other open sentences, and what still has to go there without a box.
        if seen:
            self.pull(fresh=True)

    @property
    def text(self):
        return self.held and self.held.body

    def write(self, body, world):
        world.live.discard(self.text)
        self.n += 1
        if not self.held:
            if body is None:
                return
            world.ids += 1
            self.held = Record(f'd{world.ids}', 0, None, 0, False)
        self.held.body, self.held.n, self.held.dirty, self.held.again = body, self.n, True, False
        self.held.aside = self.held.aside or self.beside()
        if body is None:
            self.others.pop(self.held.id, None)
        if body:
            world.live.add(body)

    def beside(self):
        return f'{self.held.id}.{self.name}.{self.held.n}'

    def row(self):
        h = self.held
        h.aside = h.aside or self.beside()
        return 'again' if h.again else 'row', h.id, h.n, h.was, h.body, self.store, h.aside, h.heard

    def push(self):
        h = self.held
        if h and (h.dirty or h.again):
            self.flying.append(self.row())
        self.flying += self.left

    def swap(self):
        """He takes another sentence out of the list. The one in the box stays open."""
        h, waiting = self.held, [r for r in self.others.values() if not self.held or r['id'] != self.held.id]
        if self.sending or not waiting:
            return
        if h and h.body:
            if h.dirty or h.again:
                self.left.append(self.row())
            self.others[h.id] = {'id': h.id, 'rev': h.was, 'body': {'prompt': h.body}, 'heard': h.heard, 'aside': h.aside}
        elif h:
            self.left.append(self.row())
        r = random.choice(waiting)
        self.held = Record(r['id'], r['rev'], r['body']['prompt'], 0, False, heard=r.get('heard'))
        for x in self.left:
            if x[1] == self.held.id and x[4]:  # It is his own, and still on its way.
                self.left.remove(x)
                self.others.pop(x[1], None)
                kind, _, self.held.n, self.held.was, self.held.body, _, self.held.aside, self.held.heard = x
                self.held.dirty, self.held.again = kind == 'row', kind == 'again'
                break

    def send(self):
        """He presses the button. The end has a number of its own, higher than the words."""
        h = self.held
        if h and h.body and not self.sending:
            self.n += 1
            self.sending = (h.n, self.n)
            self.flying.append(('job', h.id, self.n, h.was, h.body, self.store, h.aside, h.heard))

    def deliver(self, lost, world):
        if not self.flying:
            return
        x = self.flying.pop(random.randrange(len(self.flying)))
        kind, id, n, was, body, store, aside, seen = x
        more = {**({'aside': aside} if aside else {}), **({'seen': seen} if seen else {})}
        if kind == 'job':
            self.bench.jobs.append(body)
            shared.end(self.bench.t.c, shared.end_of({'draft': {'id': id, 'writer': self.name, 'n': n, 'was': was, 'store': store, **more}}))
            world.live.discard(body)
            return self.answered(lost, n, id)
        c, h = self.bench.t.c, self.held
        sent = shared.checked({'id': id, 'kind': 'draft', 'key': 'new', 'writer': self.name, 'n': n, 'was': was, 'body': body and {'prompt': body}, 'again': kind == 'again', **more})
        told = shared.stands(c, *shared.save(c, [sent], store)[0], lambda jid: None)
        if x in self.left:
            if not lost:
                self.left.remove(x)
            return
        if lost or not h or h.id != id:
            return
        now = told.get('now')
        if not now or now['last'] == self.name:
            h.id = told['at']
            if h.id != id:
                h.aside = None if h.n == n else self.beside()
        if not now:
            h.was, h.heard = told['rev'], {**(h.heard or {} if told['at'] == id else {}), self.name: n}
        if h.n != n:
            return  # He has typed on, and that goes next.
        h.dirty = h.again = False
        if now:
            h.was, h.heard, h.body = now['rev'], now['heard'], now['body']['prompt'] if 'body' in now else None
        if h.body is None:
            self.held = None

    def answered(self, lost, n, id):
        if not self.sending or self.sending[1] != n:
            return
        words, self.sending = self.sending[0], None
        if not lost and self.held and self.held.id == id and self.held.n == words:  # Nothing new was typed, so the box gets empty.
            self.held = None
            self.others.pop(id, None)

    def lose(self):
        if self.flying:
            kind, id, n, *_ = self.flying.pop()
            if kind == 'job':
                self.answered(True, n, id)

    def pull(self, fresh=False):
        news = self.bench.t.news(self.since, self.store)
        h, known = self.held, self.since
        again = self.store is not None and (news['store'] != self.store or news['rev'] < self.since)
        self.since, self.store = news['rev'], news['store']
        if h and again:
            h.was = 0  # The numbers of another table mean nothing.
        self.left = [(*x[:3], 0, *x[4:]) for x in self.left] if again else self.left
        if again:  # It may be an older copy. What this page knows goes there again.
            for r in self.others.values():
                if (not h or r['id'] != h.id) and r['id'] not in [x[1] for x in self.left]:
                    self.n += 1
                    self.left.append(('again', r['id'], self.n, 0, r['body']['prompt'], news['store'], f"{r['id']}.{self.name}.{self.n}", r.get('heard')))
        if news['since'] == 0:
            self.others = {}
        for r in news['drafts']:
            self.others.pop(r['id'], None)
            if 'body' in r:
                self.others[r['id']] = r
        if self.sending:  # Its end is told once more when the answer does not come, see look().
            self.since = known if not again else 0
            return
        rows = {row['id']: row for row in news['drafts']}
        if h and again and not h.dirty and h.body:  # What an older copy says is no news.
            self.n += 1
            h.again, h.n = True, self.n
            return
        if h and not h.dirty and news['since'] == 0 and h.id not in rows:  # It is over, or the workbench has lost it. It says which.
            h.again = True
            if not h.n:
                self.n += 1
                h.n = self.n
        if h and not h.dirty and h.id in rows and rows[h.id]['rev'] > h.was:
            h.was, h.heard, body = rows[h.id]['rev'], rows[h.id]['heard'], rows[h.id].get('body')
            h.body = body and body['prompt']
            if body is None:
                self.held = None
        if not self.held:
            new = [row for row in news['drafts'] if 'body' in row and row['id'] not in [x[1] for x in self.left]]
            if new and (fresh or known):
                self.held = Record(new[-1]['id'], new[-1]['rev'], new[-1]['body']['prompt'], 0, False, heard=new[-1]['heard'])

    def reload(self):
        self.sending = None  # What was on its way may still arrive, and nobody hears the answer.
        self.since = 0 if random.random() < .5 else self.since


class World:
    def __init__(self):
        self.live, self.n, self.ids = set(), 0, 0


def play(seed, older=False):
    """Two or three pages, and requests that overtake each other, come late or never. older: once, an older copy of the history is put into its place."""
    random.seed(seed)
    bench, world, copy = Bench(), World(), None
    pages, left, away = [Page(bench, 'phone'), Page(bench, 'desk'), Page(bench, 'desk')], [], set()
    steps = random.randrange(5, 70)
    for step in range(steps):
        page, what = random.choice(pages), random.random()
        off = page.device in away
        if older and step == steps // 3:
            copy = sqlite3.connect(':memory:', isolation_level=None)
            copy.row_factory = sqlite3.Row
            bench.t.c.backup(copy)
        if older and step == steps // 3 * 2 and copy:
            (shared.FOLDER / shared.NOTE).write_text(f"{bench.t.store}-{shared.newest(bench.t.c)}")
            bench.older(copy)
        if what < .28:
            world.n += 1
            page.write(f'w{world.n}', world)
        elif what < .32:
            page.write(None, world)
        elif what < .42:
            page.send()
        elif what < .50:
            away ^= {page.device}
        elif what < .66:
            page.push()
        elif what < .80 and not off:
            page.deliver(random.random() < .25, world)
        elif what < .84:
            page.lose()
        elif what < .87:
            page.reload()
        elif what < .93:
            page.swap()
        elif what < .95:  # The tab is closed. Its record stays in the browser of its device.
            left.append(page)
            page.reload()
            pages[pages.index(page)] = Page(bench, page.device, seen=not off)
        elif not off:
            page.pull()
    for _ in range(8):  # Everybody is back.
        for page in pages + left:
            while page.flying:
                page.deliver(False, world)
            page.push()
            while page.flying:
                page.deliver(False, world)
            page.pull()
            if page in left and page.held and not page.held.dirty and not page.held.again:
                page.held = None  # The record of a closed tab has done its work.
    open_rows = [row['prompt'] for row in bench.t.words().values() if isinstance(row, dict)]
    boxes = {page.text for page in pages} - {None}
    bench.t.c.close()
    problems = []
    if any(page.left or page.held and (page.held.dirty or page.held.again) for page in pages + left):
        problems.append('somebody still waits')
    if not boxes <= {*open_rows}:
        problems.append(f'a box shows what is not kept: {boxes - {*open_rows}}')
    if not older:
        if world.live - {*open_rows}:
            problems.append(f'lost {world.live - {*open_rows}}')
        if {*open_rows} & {*bench.jobs}:
            problems.append(f'drawn and still there: {({*open_rows} & {*bench.jobs})}')
        if len(open_rows) != len({*open_rows}):
            problems.append('twice')
    return [f'seed {seed}: {problem}' for problem in problems]


class Game(unittest.TestCase):
    """Played at random. ROUNDS in the environment plays more of them."""
    ROUNDS = int(os.environ.get('ROUNDS', 500))

    def setUp(self):
        self.enterContext(mock.patch.object(shared, 'FOLDER', Path(self.enterContext(tempfile.TemporaryDirectory()))))

    def test_no_sentence_is_lost_and_none_comes_back(self):
        self.assertEqual([x for seed in range(self.ROUNDS) for x in play(seed)][:5], [])

    def test_an_older_copy_gets_what_the_pages_still_have(self):
        self.assertEqual([x for seed in range(self.ROUNDS // 3) for x in play(seed, older=True)][:5], [])


# ---------- the workbench ----------
class Served(unittest.TestCase):
    """The workbench itself, without a page."""
    GROUP = 100
    MORE = {}

    @classmethod
    def setUpClass(cls):
        cls.lab = Environment(cls.enterClassContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)), **cls.MORE)
        cls.addClassCleanup(lambda: cls.lab.stop())
        cls.lab.start()

    def look(self, since=0, **query):
        code, told = self.lab.call('/api/shared?since=' + str(since) + ''.join(f'&{k}={v}' for k, v in query.items()))
        self.assertEqual(code, 200, told)
        return told

    def write(self, *rows, writer='phone', since=0, **more):
        code, told = self.lab.call('/api/shared', {'writer': writer, 'device': 'phone', 'since': since, 'rows': [*rows], **more})
        self.assertEqual(code, 200, told)
        return told

    def draft(self, id, n=1, was=0, body=None, **more):
        return {'id': id, 'kind': 'draft', 'key': 'new', 'n': n, 'was': was, 'body': body, **more}

    def turn(self, talk, id, n=1, **turn):
        return {'id': id, 'kind': 'turn', 'key': talk, 'n': n, 'was': 0, 'body': {'id': id, 'question': '?', 'pictures': [], 'answer': '', 'end': 'stop', 'ask': id + '-ask', **turn}}

    def upload(self, data, path='/api/shared/picture', **headers):
        origin = f'http://127.0.0.1:{self.lab.board_port}'
        request = urllib.request.Request(origin + path, data=data, headers={'Origin': origin, 'X-NoctQ-Board': '1', 'Content-Type': 'application/octet-stream', **headers})
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=20) as reply:
                return reply.status, json.load(reply)
        except urllib.error.HTTPError as exc:
            return exc.code, json.load(exc)

    def poll(self, etag, number, wait=3):
        """(status, seconds, the number that it tells)"""
        begun = time.monotonic()
        request = urllib.request.Request(f'http://127.0.0.1:{self.lab.board_port}/api/jobs', headers={'If-None-Match': etag, 'X-NoctQ-Wait': str(wait), **({shared.HEADER: number} if number else {})})
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=20) as reply:
                return reply.status, time.monotonic() - begun, reply.headers.get(shared.HEADER)
        except urllib.error.HTTPError as exc:
            return exc.code, time.monotonic() - begun, exc.headers.get(shared.HEADER)

    def etag(self):
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f'http://127.0.0.1:{self.lab.board_port}/api/jobs') as reply:
            self.assertNotIn(shared.HEADER, reply.headers, 'a page of an older release hears nothing of it')
            return reply.headers['ETag']

    @property
    def folder(self):
        return self.lab.folder / 'data/shared'

    @contextlib.contextmanager
    def table(self):
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, c:
            yield c


class Drafts(Served):
    def test_a_sentence_goes_from_the_phone_to_the_computer_and_back(self):
        before = self.look()
        body = {'prompt': '海邊的車站', 'settings': {'count': 2}}
        told = self.write(self.draft('go', body=body), since=before['rev'])
        self.assertEqual(told['rows'], [{'id': 'go', 'at': 'go', 'n': 1, 'rev': told['rev']}])
        row = self.look(before['rev'], store=before['store'])['drafts']
        self.assertEqual([(r['id'], r['key'], r['device'], r['last'], r['body']) for r in row], [('go', 'new', 'phone', 'phone', body)])
        self.write(self.draft('go', was=row[0]['rev'], body={'prompt': '海邊的車站，雨後'}), writer='desk', device='computer')
        self.assertEqual([r['body']['prompt'] for r in self.look()['drafts'] if r['id'] == 'go'], ['海邊的車站，雨後'])
        now = self.look()
        self.assertEqual((self.look(now['rev'])['drafts'], self.look(now['rev'])['since']), ([], now['rev']), 'only what changed comes')
        self.write(self.draft('go', n=2, was=now['drafts'][-1]['rev']))
        gone = self.look(now['rev'])['drafts']
        self.assertEqual([(r['id'], r['how'], 'body' in r) for r in gone], [('go', 'cleared', False)])
        self.assertNotIn('go', [r['id'] for r in self.look()['drafts']], 'a page that asks for all of it only gets what is open')

    def test_words_that_were_overtaken_hear_what_stands_there(self):
        self.write(self.draft('over', n=1, body={'prompt': 'a'}))
        self.write(self.draft('over', n=3, how='sent'))
        row = self.write(self.draft('over', n=2, body={'prompt': 'ab'}), since=self.look()['rev'])['rows'][0]
        self.assertEqual((row['now']['how'], 'body' in row['now']), ('sent', False), 'although the page has passed that number')

    def test_a_question_and_the_end_of_its_words_are_one_write(self):
        self.write(self.draft('box', body={'question': '?'}, key='talk:new'))
        told = self.write(self.turn('fresh', 'q', end='cut'), self.draft('box', n=2, how='sent', key='talk:new'), since=1)
        self.assertEqual(([r['how'] for r in told['drafts'] if r['id'] == 'box'], [t['id'] for t in told['talks'] if t['id'] == 'fresh']), (['sent'], ['fresh']))

    def test_what_is_no_draft_is_refused_and_nothing_of_it_is_stored(self):
        good = self.draft('good', body={'prompt': 'x'})
        for wrong in ({**good, 'n': 'x'}, {**good, 'n': 0}, {**good, 'kind': 'store'}, {**good, 'body': 'x'}, {**good, 'id': ''}, {**self.turn('', 'x')}, 'x'):
            self.assertEqual(self.lab.call('/api/shared', {'writer': 'p', 'rows': [good, wrong]})[0], 400, wrong)
        self.assertEqual(self.lab.call('/api/shared', {'rows': [good]})[0], 400, 'nobody says who wrote it')
        self.assertEqual(self.lab.call('/api/shared?since=x')[0], 400)
        self.assertNotIn('good', [r['id'] for r in self.look()['drafts']])

    def test_the_picture_that_a_sentence_changes_comes_along(self):
        jid = fill(self.lab.folder, 1, first=700)[0]
        self.lab.call('/api/folders', {'name': '家人', 'ids': [jid]})
        gone = 'e' * 32
        self.write(self.draft('based', body={'prompt': '加一頂帽子'}, key=jid), self.draft('baseless', body={'prompt': 'x'}, key=gone))
        found = {r['id']: r for r in self.look()['drafts']}
        self.assertEqual((found['based']['base']['id'], bool(found['based']['base']['folder']), found['baseless']['base']), (jid, True, None))
        self.lab.call('/api/archive', {'ids': [jid], 'archive': True})
        self.assertTrue(next(r for r in self.look()['drafts'] if r['id'] == 'based')['base']['archived_at'], 'it lies in the trash')

    def test_a_job_ends_its_sentence(self):
        told = self.write(self.draft('sent', n=5, body={'prompt': 'a red fox'}))
        jid = self.lab.submit(draft={'id': 'sent', 'writer': 'phone', 'device': 'phone', 'n': 7, 'was': told['rows'][0]['rev']})
        self.write(self.draft('sent', n=6, body={'prompt': 'a red fo'}))  # These words were still on their way.
        now = [r for r in self.look(told['rev'])['drafts'] if r['id'] == 'sent']
        self.assertEqual([(r['how'], r['device'], 'body' in r) for r in now], [('sent', 'phone', False)])
        self.lab.wait(jid)

    def test_a_job_that_is_refused_ends_nothing(self):
        told = self.write(self.draft('refused', body={'prompt': 'x'}))
        end = {'id': 'refused', 'writer': 'phone', 'n': 2, 'was': told['rows'][0]['rev']}
        for wrong in ({'prompt': '', 'draft': end}, {'prompt': 'x', 'previous': 'f' * 32, 'draft': end}, {'prompt': 'x', 'draft': {**end, 'n': 'x'}}, {'prompt': 'x', 'draft': 'refused'}):
            self.assertEqual(self.lab.call('/api/jobs', wrong)[0], 400, wrong)
        self.assertEqual([r['body'] for r in self.look()['drafts'] if r['id'] == 'refused'], [{'prompt': 'x'}])
        self.assertIsNone(self.lab.call('/api/jobs')[1]['active'])

    def test_newer_words_that_arrive_before_the_job_stay(self):
        told = self.write(self.draft('both', body={'prompt': 'a'}))
        self.write(self.draft('both', body={'prompt': 'b'}, was=told['rows'][0]['rev']), writer='desk')
        self.lab.wait(self.lab.submit(draft={'id': 'both', 'writer': 'phone', 'n': 2, 'was': told['rows'][0]['rev']}))
        self.assertEqual([r['body'] for r in self.look()['drafts'] if r['id'] == 'both'], [{'prompt': 'b'}])
        # A job whose words never came leaves a note, so that they do not come later.
        self.lab.wait(self.lab.submit(draft={'id': 'never', 'writer': 'phone', 'n': 2, 'was': 0}))
        self.write(self.draft('never', body={'prompt': 'late'}))
        self.assertNotIn('never', [r['id'] for r in self.look()['drafts']])

    def test_a_page_that_waits_hears_of_it_at_once(self):
        now, tag = self.look(), self.etag()
        number = f"{now['store']}-{now['rev']}"
        self.assertEqual(self.poll(tag, number, 0), (304, mock.ANY, number))
        timer = threading.Timer(.5, lambda: self.write(self.draft('news', body={'prompt': 'x'})))
        timer.start()
        code, seconds, told = self.poll(tag, number)
        timer.join()
        self.assertEqual((code, told), (304, f"{now['store']}-{self.look()['rev']}"))
        self.assertLess(seconds, 2)
        self.assertLess(self.poll(tag, number)[1], 1, 'it does not know yet')
        code, seconds, told = self.poll(tag, None)
        self.assertEqual((code, told), (304, None))
        self.assertGreater(seconds, 2.5, 'a page of an older release waits as before')

    def test_a_photo(self):
        data = photo()
        name, before = name_of(data), self.look()
        self.assertEqual(self.upload(data), (200, {'name': name, 'lacked': False}))
        self.assertEqual(self.upload(data)[1]['name'], name)
        self.assertEqual([p.name for p in self.folder.iterdir() if p.name.startswith(name[:20])], [name], 'the same photo is one file')
        self.assertEqual(self.look()['rev'], before['rev'], 'nobody waits for it')
        self.assertEqual(self.lab.call('/api/shared/picture/' + name, raw=True), (200, data))
        for kind, ending in (('JPEG', '.jpg'), ('WEBP', '.webp')):
            other = photo((1, 2, 3), kind)
            self.assertEqual(self.upload(other)[1]['name'], name_of(other, ending))
        self.assertEqual((self.upload(b'')[0], self.upload(b'GIF89a and more of it')[0]), (400, 400))
        for wrong in ('..%2f..%2fsettings.json', '..%5csettings.json', 'newest.txt', name.upper(), name[:-4] + '.gif', '0' * 64 + '.png'):
            self.assertEqual(self.lab.call('/api/shared/picture/' + wrong, raw=True)[0], 404, wrong)

    def test_a_large_photo_comes_in_parts(self):
        data = photo() + os.urandom(70 << 20)  # More than any other request may have.
        self.assertEqual(self.upload(data)[1]['name'], name_of(data))
        self.assertEqual((self.folder / name_of(data)).stat().st_size, len(data))
        self.assertEqual(self.folder.stat() and [p.name for p in self.folder.iterdir() if p.name.endswith('.tmp')], [])

    def test_a_photo_that_is_still_missing(self):
        data = photo((9, 9, 9))
        name = name_of(data)
        self.write(self.draft('photo', body={'prompt': 'x', 'pictures': [{'name': name, 'w': 64, 'h': 48}]}))
        self.assertIn(name, self.look()['lacks'])
        row = next(r for r in self.look()['drafts'] if r['id'] == 'photo')
        # Somebody else changes the words. The name goes back with them, and so the photo is still asked for.
        self.write(self.draft('photo', was=row['rev'], body={**row['body'], 'prompt': 'xy'}), writer='desk')
        now = self.look()
        self.assertIn(name, now['lacks'])
        self.assertEqual(self.upload(data)[1], {'name': name, 'lacked': True})
        news = self.look(now['rev'])
        self.assertEqual((news['rev'] > now['rev'], news['drafts'], name in news['lacks']), (True, [], False), 'every page hears that it is there, and no row has changed')
        self.write(self.draft('photo', n=9, was=0, body={**row['body'], 'prompt': 'xyz'}), writer='desk')
        self.assertEqual([r['body']['prompt'] for r in self.look()['drafts'] if r['id'].startswith('photo')], ['xyz'], 'its number is still the same')

    def test_a_photo_that_breaks_off_leaves_nothing(self):
        there = {p.name for p in self.folder.iterdir()}
        with socket.create_connection(('127.0.0.1', self.lab.board_port)) as s:
            s.sendall((f'POST /api/shared/picture HTTP/1.1\r\nHost: 127.0.0.1:{self.lab.board_port}\r\nOrigin: http://127.0.0.1:{self.lab.board_port}\r\nX-NoctQ-Board: 1\r\nContent-Length: 5000000\r\n\r\n').encode() + photo())
            time.sleep(.5)
            self.assertTrue(self.lab.call('/health')[1]['busy'], 'an update waits for it')
        deadline = time.monotonic() + 10
        while self.lab.call('/health')[1]['busy'] and time.monotonic() < deadline:
            time.sleep(.1)
        self.assertFalse(self.lab.call('/health')[1]['busy'])
        self.assertEqual({p.name for p in self.folder.iterdir()}, there)


class Talks(Served):
    MORE = {'ollama': True}

    def talk(self, id, since=0, **query):
        code, told = self.lab.call(f'/api/shared/talk/{id}?since={since}' + ''.join(f'&{k}={v}' for k, v in query.items()))
        self.assertEqual(code, 200)
        return told

    def head(self, id, since=0):
        return next((t for t in self.look(since)['talks'] if t['id'] == id), None)

    def test_the_list_and_the_turns(self):
        jid = fill(self.lab.folder, 1, first=800)[0]
        self.write(self.turn('one', 'a', question='字' * 200, pictures=[{'name': '0' * 64 + '.jpg'}]), self.turn('one', 'b', end='cut', ask='nobody'), self.turn('two', 'c', shown='診斷', topic='海邊', cast={'0': {'id': jid, 'of': 'result'}}, now='0'))
        head, two = self.head('one'), self.head('two')
        self.assertEqual({k: v for k, v in head.items() if k not in ('rev', 'changed')}, {'id': 'one', 'count': 2, 'ended': None, 'begins': {'question': '字' * 91}, 'picture': None, 'pictures': 1, 'end': 'cut', 'asking': False})
        self.assertEqual((two['picture'], two['begins']), ({'id': jid, 'of': 'result'}, {'question': '?', 'shown': '診斷', 'topic': '海邊'}))
        whole = self.talk('one')
        self.assertEqual([t['id'] for t in whole['turns']], ['a', 'b'])
        self.write(self.turn('one', 'a', n=2, question='字', answer='好'))
        self.assertEqual([(t['id'], t['body']['answer']) for t in self.talk('one', whole['rev'])['turns']], [('a', '好')], 'only what changed')
        self.assertEqual([t['id'] for t in self.talk('one')['turns']], ['a', 'b'], 'the order stays')
        self.assertEqual([len(self.talk('one', since, **more)['turns']) for since, more in ((10**9, {}), (whole['rev'], {'store': 'another'}))], [2, 2], 'a number from somewhere else means all of it')
        self.assertEqual(self.talk('nobody')['turns'], [])

    def test_an_older_conversation_keeps_its_time(self):
        self.assertEqual([[*row] for row in self.write(*({**self.turn('moved', f'm{n}'), 'when': 1.7e12, 'again': True} for n in range(3)))['rows']], [['id', 'at', 'rev', 'n']] * 3, 'what was sent does not come back')
        head = self.head('moved')
        self.assertEqual((head['changed'], head['count']), ('2023-11-14T22:13:20+00:00', 3))
        self.write(*({**self.turn('moved', f'm{n}'), 'when': 1.7e12, 'again': True} for n in range(3)), writer='desk')
        self.assertEqual((self.head('moved')['rev'], self.head('moved')['count']), (head['rev'], 3), 'moved twice, and there once')

    def test_delete_and_take_back(self):
        name = self.upload(photo((3, 2, 1)))[1]['name']
        self.write(self.turn('away', 'x', end='cut', pictures=[{'name': name}]))
        change = lambda **b: self.lab.call('/api/shared/talk/away', b)
        code, told = change(deleted=True)
        self.assertEqual((code, bool(next(t for t in told['talks'] if t['id'] == 'away')['ended'] or '')), (200, True))
        self.assertTrue(self.head('away')['ended'], 'a page that asks for all of it hears of the deleted ones too')
        # The end of the answer that was still being written changes nothing about that.
        self.write(self.turn('away', 'x', n=2, answer='late', pictures=[{'name': name}]))
        self.assertTrue(self.head('away')['ended'])
        change(deleted=False)
        self.assertEqual((self.head('away')['ended'], self.talk('away')['turns'][0]['body']['answer']), (None, 'late'))
        for again in (self.turn('away', 'y', n=3), {**self.turn('away', 'x', n=4, ask='anew', end='cut')}):  # A new one, and the same one asked anew.
            change(deleted=True)
            self.write(again)
            self.assertIsNone(self.head('away')['ended'], 'a new question brings it back')
        self.assertEqual((change()[0], change(deleted='yes')[0]), (400, 400))

    def test_deleted_for_good(self):
        both, own = (self.upload(photo(color))[1]['name'] for color in ((3, 3, 1), (3, 3, 2)))
        words = '只有這裡才有的字'
        self.write(self.turn('forever', 'f1', question=words, pictures=[{'name': both}, {'name': own}]), self.draft('keeps', body={'pictures': [{'name': both}]}))
        since = self.look()['rev']
        self.assertEqual(self.lab.call('/api/shared/talk/forever', {'forever': True})[0], 200)
        self.assertEqual([p.is_file() for p in (self.folder / both, self.folder / own)], [True, False], 'the other one is still named')
        self.assertEqual((self.head('forever', since)['how'], self.head('forever')['how'], self.talk('forever')['turns']), ('cleared', 'cleared', []))
        for file in (self.lab.folder / 'data').glob('board-history.sqlite3*'):
            self.assertNotIn(words.encode(), file.read_bytes(), file.name)
        # A phone that still has it cannot bring it back, and neither can the button of the trash. A new question can.
        self.write(self.turn('forever', 'f1', question=words), writer='desk')
        self.lab.call('/api/shared/talk/forever', {'deleted': False})
        self.assertEqual(self.head('forever')['how'], 'cleared')
        self.write(self.turn('forever', 'f2', question='新的'))
        self.assertEqual((self.head('forever').get('how'), self.head('forever')['count']), (None, 1))

    def test_a_deleted_one_is_gone_a_moment_later(self):
        """Nobody has to delete it a second time. Until then it can be taken back."""
        name, words = self.upload(photo((3, 3, 4)))[1]['name'], '過一會兒就沒有的字'
        self.write(self.turn('soon', 's1', question=words, pictures=[{'name': name}]), self.turn('stays', 's2', question='留著'))
        for deleted in (True, False, True):
            self.lab.call('/api/shared/talk/soon', {'deleted': deleted})
        self.assertEqual((self.head('soon')['count'], (self.folder / name).is_file()), (1, True))
        until = time.monotonic() + 30
        while 'how' not in self.head('soon') and time.monotonic() < until:
            time.sleep(.2)
        self.assertEqual((self.head('soon')['how'], self.talk('soon')['turns'], self.head('stays')['count']), ('cleared', [], 1))
        while (self.folder / name).is_file() and time.monotonic() < until:
            time.sleep(.1)
        self.assertFalse((self.folder / name).is_file())
        for file in (self.lab.folder / 'data').glob('board-history.sqlite3*'):
            self.assertNotIn(words.encode(), file.read_bytes(), file.name)

    def test_what_only_one_browser_had_joins_the_deleted_ones(self):
        """It comes late, from a page of before. The conversation stays deleted, and all of it can be taken back."""
        change = lambda talk, **b: self.lab.call('/api/shared/talk/' + talk, b)
        for talk, what in (('bin', {'deleted': True}), ('erased', {'forever': True})):
            self.write(self.turn(talk, talk + '1', question='一'))
            change(talk, **what)
            self.write({**self.turn(talk, talk + '2', question='二'), 'when': 1.7e12, 'again': True}, writer='desk')
            self.assertTrue(self.head(talk).get('ended'), 'it is still deleted')
        change('bin', deleted=False)
        change('erased', deleted=False)
        self.assertEqual([[t['body']['question'] for t in self.talk(talk)['turns']] for talk in ('bin', 'erased')], [['一', '二'], ['二']])
        self.assertEqual([self.head(talk)['ended'] for talk in ('bin', 'erased')], [None, None])

    def test_a_question_that_is_being_answered(self):
        self.lab.control('ollama_url', answer='一二三四五' * 6, pace=.1)
        origin = f'http://127.0.0.1:{self.lab.board_port}'
        self.write(self.turn('live', 'l', end='cut', ask='live-ask'))
        request = urllib.request.Request(origin + '/api/talk', data=json.dumps({'id': 'live-ask', 'model': HELPER, 'messages': [{'role': 'user', 'content': 'x'}]}).encode(), headers={'Origin': origin, 'X-NoctQ-Board': '1', 'Content-Type': 'application/json'})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30) as reply:
            reply.readline()
            self.assertEqual((self.head('live')['asking'], self.head('live')['end']), (True, 'cut'))
            reply.read()
        self.assertFalse(self.head('live')['asking'])

    def test_a_question_names_the_photos_that_are_here(self):
        self.lab.control('ollama_url', answer='好', pace=0)
        large = io.BytesIO()
        picture((1200, 800)).save(large, 'WEBP')
        name = self.upload(large.getvalue())[1]['name']

        def ask(*images):
            code, raw = self.lab.call('/api/talk', {'model': HELPER, 'messages': [{'role': 'user', 'content': '看圖', 'images': [{'id': i, 'of': 'shared', 'tag': '', 'area': 100} for i in images]}]}, raw=True)
            self.assertEqual(code, 200, raw)
            return json.loads(raw.splitlines()[-1]), self.lab.control('ollama_url')['asked']['messages'][-1]
        end, asked = ask(name)
        from PIL import Image
        with Image.open(io.BytesIO(base64.b64decode(asked['images'][0]))) as sent:
            self.assertEqual((sent.format, sent.width * sent.height <= 100 * 1024 * 1.05, 'lost' in end), ('JPEG', True, False))
        end, asked = ask('0' * 64 + '.png')
        self.assertEqual((end['lost'], asked['content']), ([''], '看圖\n（這裡有一張圖，圖檔已經不在，所以沒有附上。）'))
        for wrong in ('0' * 32, '../' + name, 5):
            self.assertEqual(self.lab.call('/api/talk', {'model': HELPER, 'messages': [{'role': 'user', 'content': 'x', 'images': [{'id': wrong, 'of': 'shared', 'tag': '', 'area': 100}]}]})[0], 400)


class Start(Served):
    """What is there after the workbench was started again, or was another one for a while."""
    GROUP = 1

    def setUp(self):
        self.lab = Environment(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        self.addCleanup(self.lab.stop)
        self.lab.start()

    @classmethod
    def setUpClass(cls):
        pass

    def test_a_restart_keeps_all_of_it_and_tidies_up(self):
        used, fresh, old = (self.upload(photo((n, 0, 0)))[1]['name'] for n in (1, 2, 3))
        self.write(self.draft('d', body={'prompt': 'x', 'pictures': [{'name': used}]}), self.turn('talk', 't'))
        (self.folder / '.half.tmp').write_bytes(b'half')
        for name in (used, old, '.half.tmp'):
            os.utime(self.folder / name, (time.time() - 8 * 86400,) * 2)
        before = self.look()
        self.lab.board.kill()
        self.lab.board.start()
        self.assertEqual(self.look(), before)
        deadline = time.monotonic() + 10
        while (self.folder / old).exists() and time.monotonic() < deadline:
            time.sleep(.05)
        self.assertEqual({p.name for p in self.folder.iterdir()}, {used, fresh, shared.NOTE})

    def test_an_older_copy_of_the_history_has_another_name(self):
        """Its numbers are given out a second time. A page that trusted them would miss what got them, or replace words that it never saw."""
        db, copy = self.lab.folder / 'data/board-history.sqlite3', self.lab.folder / 'copy.sqlite3'
        self.write(self.draft('d', body={'prompt': 'a'}))
        with closing(sqlite3.connect(db)) as c, closing(sqlite3.connect(copy)) as out:
            c.backup(out)
        row = self.write(self.draft('d', n=2, body={'prompt': 'ab'}))
        seen = self.look()
        self.lab.board.kill()
        for file in db.parent.glob(db.name + '*'):
            file.unlink()
        copy.rename(db)
        self.lab.board.start()
        self.write(self.draft('d', was=1, body={'prompt': 'desk'}), writer='desk')
        now = self.look(seen['rev'], store=seen['store'])
        self.assertNotEqual(now['store'], seen['store'])
        self.assertEqual(now['since'], 0, 'the page gets all of it')
        told = self.write(self.draft('d', n=3, was=row['rows'][0]['rev'], body={'prompt': 'abc'}), store=seen['store'])
        self.assertIn('abc', [r['body']['prompt'] for r in told['drafts']])
        self.lab.board.kill()
        self.lab.board.start()
        self.assertEqual(self.look()['store'], now['store'], 'once, not at every start')

    def test_a_step_back_to_the_older_release_and_forward_again(self):
        """The older one knows neither the table nor the folder. It opens the history, draws, and deletes for good."""
        name = self.upload(photo())[1]['name']
        self.write(self.draft('d', body={'prompt': 'x', 'pictures': [{'name': name}]}), self.turn('talk', 't'))
        one, two = fill(self.lab.folder, 2)
        before = self.look()
        self.lab.board.kill()
        with self.table() as c:
            c.execute('CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY)')
            c.execute("INSERT INTO jobs(id,created,prompt,options,status,stage,family) VALUES (?,?,?,?,?,?,?)", ('a' * 32, '2026-02-01T00:00:00+00:00', 'drawn by the older one', '{}', 'failed', '', 'a' * 32))
            c.execute('DELETE FROM jobs WHERE id=?', (two,))
        self.lab.board.start()
        self.assertEqual((self.look(), self.lab.call('/api/shared/picture/' + name, raw=True)[0]), (before, 200))
        self.assertEqual([j['id'] for j in self.lab.call('/api/jobs')[1]['jobs']], ['a' * 32, one])

    def test_a_history_of_the_older_release(self):
        fill(self.lab.folder, 3)
        self.lab.board.kill()
        with self.table() as c:
            c.execute('DROP TABLE shared')
        (self.folder / shared.NOTE).unlink()
        self.lab.board.start()
        self.assertEqual((self.look()['drafts'], len(self.lab.call('/api/jobs')[1]['jobs'])), ([], 3))
        self.write(self.draft('d', body={'prompt': 'x'}))
        self.assertEqual(len(self.look()['drafts']), 1)


class Trouble(unittest.TestCase):
    def test_a_sending_that_falls_silent_ends_and_leaves_no_half(self):
        class Silent:
            parts = [photo()]

            async def readany(self):
                if self.parts:
                    return self.parts.pop()
                await asyncio.sleep(60)
        with tempfile.TemporaryDirectory() as folder, mock.patch.multiple(shared, FOLDER=Path(folder) / 'shared', SILENT=.1):
            with self.assertRaises(asyncio.TimeoutError):
                asyncio.run(shared.receive(Silent()))
            self.assertEqual([*(Path(folder) / 'shared').iterdir()], [])

    def test_a_full_disk_says_so_and_keeps_what_was_there(self):
        """The database may not grow, as on a disk without room."""
        from aiohttp import web
        from aiohttp.test_utils import TestClient, TestServer

        class Board:
            limit = 0

            @contextlib.contextmanager
            def db(self):
                c = sqlite3.connect(path)
                c.row_factory = sqlite3.Row
                if self.limit:
                    c.execute(f'PRAGMA max_page_count={self.limit}')
                try:
                    with c:
                        yield c
                finally:
                    c.close()

            async def body(self, req):
                return json.loads(await req.read())

            def error(self, status, message):
                return web.json_response({'error': message}, status=status)

        async def go():
            app, board = web.Application(), Board()
            shared.mount_shared(app, board)
            with board.db() as c:
                c.execute('CREATE TABLE jobs(id TEXT, folder TEXT)')
                known = shared.prepare(c)
            shared.tell(known[1], known[0])
            async with TestClient(TestServer(app)) as client:
                async def write(n, words):
                    reply = await client.post('/api/shared', json={'writer': 'p', 'rows': [{'id': 'd', 'kind': 'draft', 'n': n, 'body': {'prompt': words}}]})
                    return reply.status, await reply.json()
                first = await write(1, 'x')
                board.limit = 1
                full = await write(2, 'y' * 100000)
                with mock.patch.object(shared.os, 'fsync', side_effect=OSError(28, 'No space left on device')):
                    reply = await client.post('/api/shared/picture', data=photo())
                    sent = reply.status, await reply.json()
                board.limit = 0
                return first[0], full, sent, (await write(2, 'yy'))[1]['drafts'][0]['body'], [p.name for p in shared.FOLDER.iterdir()]
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(shared, 'FOLDER', Path(folder) / 'shared'):
            path = Path(folder) / 'x.sqlite3'
            first, full, sent, after, files = asyncio.run(go())
        self.assertEqual((first, full, sent), (200, (507, {'error': shared.FULL, 'full': True}), (507, {'error': shared.FULL, 'full': True})))
        self.assertEqual((after, files), ({'prompt': 'yy'}, [shared.NOTE]))


class Back(unittest.TestCase):
    """The rows of a backup, without the backup."""

    def test_what_is_here_stays_as_it_is(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(shared, 'FOLDER', Path(folder) / 'shared'):
            path, here = Path(folder) / 'old.sqlite3', Table()
            here.put('open', 'p', 1, body={'prompt': 'then'})
            here.put('sent later', 'p', 1, body={'prompt': 'then'})
            here.put('lost', 'p', 1, body={'prompt': 'then'})
            here.put('over then', 'p', 1)
            for n in (1, 2, 3):
                here.put(f't{n}', 'p', 1, body={'question': n}, kind='turn', key='talk')
            with closing(sqlite3.connect(path)) as out:
                here.c.backup(out)
            here.put('open', 'p', 2, body={'prompt': 'now'})
            here.put('sent later', 'p', 2, how='sent')
            here.c.execute("DELETE FROM shared WHERE id IN ('lost', 't1', 't2', 't3')")
            rev, store = shared.newest(here.c), here.store
            here.c.execute('ATTACH ? AS old', (str(path),))
            self.assertEqual(shared.bring_back(here.c), (1, 1))
            self.assertEqual({id: words for id, words in here.words().items() if id[0] != 't'}, {'open': {'prompt': 'now'}, 'sent later': 'sent', 'lost': {'prompt': 'then'}, 'over then': 'cleared'})
            news = here.news(rev, store)
            self.assertEqual(([r['id'] for r in news['drafts']], [t['id'] for t in news['talks']]), (['lost'], ['talk']), 'a page hears of them')
            self.assertEqual([t['body']['question'] for t in shared.turns(here.c, 'talk', 0)], [1, 2, 3])
            self.assertEqual(shared.bring_back(here.c), (0, 0))
            here.c.close()

    def test_a_conversation_that_was_deleted_for_good_comes_back(self):
        """The question before it says that the backups still have it. What was sent, cleared or taken back stays away."""
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(shared, 'FOLDER', Path(folder) / 'shared'):
            path, here = Path(folder) / 'old.sqlite3', Table()
            for talk in ('erased', 'binned', 'stays'):
                for n in (1, 2):
                    here.put(f'{talk}{n}', 'p', n, body={'question': f'{talk} {n}', 'ask': f'{talk}{n}'}, kind='turn', key=talk)
            here.put('draft', 'p', 9, body={'prompt': 'then'})
            shared.delete(here.c, 'binned', True)
            with closing(sqlite3.connect(path)) as out:
                here.c.backup(out)
            for talk in ('erased', 'binned'):
                shared.erase(here.c, talk)
            here.put('stays2', 'p', 10, kind='turn', key='stays', ask='stays2')
            here.put('draft', 'p', 11, how='sent')
            rev, store = shared.newest(here.c), here.store
            self.assertEqual([t['id'] for t in here.news()['talks'] if 'how' not in t], ['stays'])
            here.c.execute('ATTACH ? AS old', (str(path),))
            self.assertEqual(shared.bring_back(here.c), (0, 2))
            news = {t['id']: t for t in here.news(rev, store)['talks']}
            self.assertEqual({id: (t['count'], bool(t['ended'])) for id, t in news.items()}, {'erased': (2, False), 'binned': (2, True)}, 'every page hears of it, and what was among the deleted ones is there again')
            self.assertEqual([t['body']['question'] for t in shared.turns(here.c, 'erased', 0)], ['erased 1', 'erased 2'])
            self.assertEqual((here.words()['stays2'], here.words()['draft']), ('cleared', 'sent'))
            self.assertEqual(shared.bring_back(here.c), (0, 0))
            # A late request of a page from before changes nothing about it.
            here.put('erased1', 'p', 1, body={'question': 'late', 'ask': 'erased1'}, kind='turn', key='erased')
            self.assertEqual(here.words()['erased1']['question'], 'erased 1')
            here.c.close()

    def test_a_question_mark_in_a_name_is_no_picture(self):
        self.assertIsNone(shared.names_in(shared.written({'prompt': f'看 "{name_of(b"1")}"'})))
        self.assertTrue(re.fullmatch(shared.NAME, shared.names_in(shared.written({'x': name_of(b'1')}))))


if __name__ == '__main__':
    unittest.main()
