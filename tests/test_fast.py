"""What makes the workbench quick on another device, and what must not change by it."""
import asyncio
import gzip
import io
import json
import os
import re
import shutil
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
from types import SimpleNamespace
from unittest import mock

from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import lab
import noctq_board as board
import noctq_family as family
import noctq_folders as folders
import noctq_history as history
from lab import Environment, picture, png
from test_phone import NAME

KEPT = 'private, max-age=31536000, immutable'
NOBODY = 'f' * 32


class Fast(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = Path(cls.enterClassContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        cls.web = folder / 'web'  # Its own copy of the page, so that a test can bring an update.
        shutil.copytree(lab.ROOT / 'board_ui', cls.web)
        cls.main = Environment(folder, tailscale={})
        cls.main.board.command = [*cls.main.python, '-c', f'import pathlib, sys; sys.path.insert(0, {str(lab.ROOT / "app")!r}); import noctq_board; noctq_board.WEB = pathlib.Path({str(cls.web)!r}); noctq_board.main()']
        cls.addClassCleanup(cls.main.stop)
        cls.main.start()
        cls.main.call('/api/phone', {'on': True})

    def get(self, path, away=True, **headers):
        """What a browser gets, on a phone or on this computer."""
        host = NAME if away else f'127.0.0.1:{self.main.board_port}'
        request = urllib.request.Request(f'http://127.0.0.1:{self.main.board_port}{path}', headers={'Host': host, 'Accept-Encoding': 'gzip, deflate, br', **headers})
        try:
            with lab._open(request, timeout=20) as answer:
                return answer.status, answer.read(), answer.headers
        except urllib.error.HTTPError as exc:
            with exc:
                return exc.code, exc.read(), exc.headers

    def tag(self, away=True):
        """The address of the scripts, as the page names it now."""
        _, page, head = self.get('/', away)
        self.assertEqual(head['Cache-Control'], 'no-store')
        return re.search(rb'/static/board\.js\?v=([0-9a-f]+)"', gzip.decompress(page) if head['Content-Encoding'] else page)[1].decode()

    # ---------- fewer bytes ----------
    def test_only_another_device_gets_it_packed(self):
        jobs = [self.main.wait(self.main.submit(prompt='a red fox ' * 40)) for _ in range(3)]
        for path in ('/api/jobs', '/', '/static/board.js', '/static/board.css'):
            (_, plain, here), (code, packed, there) = self.get(path, away=False), self.get(path)
            self.assertEqual((code, here['Content-Encoding'], there['Content-Encoding'], there['Vary']), (200, None, 'gzip', 'Accept-Encoding'), path)
            self.assertEqual(gzip.decompress(packed), plain, path)
            self.assertLess(len(packed), len(plain) * .6, path)
            self.assertEqual((here['Content-Type'], here['Cache-Control']), (there['Content-Type'], there['Cache-Control']), path)
        self.assertEqual(self.get('/api/jobs', **{'If-None-Match': self.get('/api/jobs')[2]['ETag']})[:2], (304, b''), 'a list without news is still an empty answer')
        code, data, head = self.get('/image/' + jobs[0]['id'])
        self.assertEqual((code, data[:4], head['Content-Encoding']), (200, b'\x89PNG', None), 'a picture is as small as it gets')

    def test_who_does_not_ask_for_it_gets_it_as_it_is(self):
        jid = self.main.wait(self.main.submit(prompt='a red fox ' * 300))['id']
        for path in ('/api/jobs', '/', '/static/board.js', '/static/board.css', '/static/board.js?v=' + self.tag()):
            code, data, head = self.get(path, **{'Accept-Encoding': 'identity'})
            self.assertEqual((code, head['Content-Encoding'], data), (200, None, self.get(path, away=False)[1]), path)
        self.assertEqual(json.loads(self.get('/api/jobs', **{'Accept-Encoding': 'identity'})[1])['jobs'][0]['id'], jid)

    # ---------- what stays in the browser ----------
    def test_a_file_stays_in_the_browser_only_under_its_own_address(self):
        for away in (True, False):
            tag = self.tag(away)
            for name in ('board.js', 'talk.js', 'board.css'):
                self.assertEqual(self.get(f'/static/{name}?v={tag}', away)[2]['Cache-Control'], KEPT, name)
            for other in ('/static/board.js', '/static/board.js?v=0', '/static/board.js?v=', '/static/icon.svg?v=' + tag, '/static/app.webmanifest'):
                self.assertEqual(self.get(other, away)[2]['Cache-Control'], 'no-cache', other)

    def test_after_an_update_the_page_gets_the_new_scripts_at_once(self):
        before = self.tag()
        for away in (True, False):
            self.get(f'/static/board.js?v={before}', away)
        file = self.web / 'board.js'
        old = file.read_bytes()
        self.addCleanup(file.write_bytes, old)
        file.write_bytes(old + b'\n// updated\n')
        for away in (True, False):
            now = self.tag(away)
            self.assertNotEqual(now, before)
            for tag, kept in ((now, KEPT), (before, 'no-cache')):  # A page from before the update still runs. It must not keep the new file under the old address.
                _, data, head = self.get(f'/static/board.js?v={tag}', away)
                self.assertTrue((gzip.decompress(data) if head['Content-Encoding'] else data).endswith(b'// updated\n'))
                self.assertEqual(head['Cache-Control'], kept)

    def test_no_picture_of_the_person_stays_in_the_browser(self):
        jid = self.main.wait(self.main.submit(upload=png(picture())))['id']
        for path in (f'/image/{jid}', f'/image/{jid}?clean=1', f'/reference/{jid}', f'/api/thumb/{jid}', f'/api/thumb/{jid}?w=640', f'/api/thumb/{jid}?w=1200', f'/api/thumb/{jid}?of=reference', f'/api/thumb/{jid}?of=reference&w=1200', '/api/jobs'):
            for away in (True, False):
                code, _, head = self.get(path, away)
                self.assertEqual((code, head['Cache-Control']), (200, 'no-store'), path)

    # ---------- small pictures ----------
    def test_a_small_picture_fills_a_screen_but_is_never_blown_up(self):
        job = self.main.wait(self.main.submit(upload=png(picture((3000, 1000)))))
        with Image.open(io.BytesIO(self.get(job['reference_url'])[1])) as im:
            whole = im.size
        for url, size in ((job['result']['thumb_url'] + '?', job['result']['size']), (job['reference_thumb_url'] + '&', whole)):
            for asked in (0, 320, 640, 1200, 2048, 9999):
                code, data, head = self.get(f'{url}w={asked}')
                with Image.open(io.BytesIO(data)) as small:
                    self.assertEqual((code, small.format, head['Content-Type'], small.width), (200, 'WEBP', 'image/webp', min(2048, max(96, asked), size[0])), (url, asked))
                    self.assertAlmostEqual(small.height, small.width * size[1] / size[0], delta=1)
        self.assertEqual(self.get(job['result']['thumb_url'] + '?w=wide')[0], 400)

    def test_the_pictures_beside_the_base_have_small_ones_of_their_own(self):
        style = {'name': '蠟筆', 'text': '用蠟筆畫'}
        edit = self.main.wait(self.main.submit(upload=png(picture((1200, 600))), upload2=png(picture((700, 1400)))))
        new = self.main.wait(self.main.submit(style=style, style_pictures=[png(picture((800, 600))), png(picture((600, 900)))]))
        shapes = {}
        for url in (edit['reference_thumb_url'], edit['reference2_url'], *new['style_urls']):
            kind, jid = url.split('/')[1], url.split('/')[-1]
            whole = f'/reference/{jid.split("?")[0]}' if kind == 'api' else url
            small = url if kind == 'api' else f'/api/thumb/{jid}?of={kind}'
            with Image.open(io.BytesIO(self.get(small)[1])) as a, Image.open(io.BytesIO(self.get(whole)[1])) as b:
                self.assertEqual((a.format, a.width), ('WEBP', 320), small)
                self.assertAlmostEqual(a.height / a.width, b.height / b.width, delta=.01, msg=small)
                shapes[small] = round(a.height / a.width, 1)
        self.assertEqual(list(shapes.values()), [.5, 2, .8, 1.5])
        self.assertEqual(self.get(f"/api/thumb/{edit['id']}?of=style_ref")[0], 404, 'this job has none')

    def test_a_deleted_picture_has_no_small_one(self):
        jid, other = (self.main.wait(self.main.submit(upload=png(picture())))['id'] for _ in range(2))
        paths = [f'/api/thumb/{jid}{more}' for more in ('?w=320', '?w=640', '?w=1200', '?of=reference', '?of=reference&w=1200')]
        self.assertEqual([self.get(path)[1][8:12] for path in paths], [b'WEBP'] * 5)
        self.main.call('/api/archive', {'ids': [jid], 'archive': True})
        self.assertEqual([self.get(path)[0] for path in paths], [200] * 5, 'the trash still shows it')
        purge = {'confirm': True, 'mode': 'selected', 'ids': [jid], 'revision': self.main.call('/api/jobs')[1]['trash_revision']}
        self.assertEqual(self.main.call('/api/trash/purge', purge)[0], 200)
        self.assertEqual([self.get(path)[0] for path in (*paths, f'/image/{jid}', f'/reference/{jid}')], [404] * 7)
        self.assertEqual([self.get(path)[0] for path in (f'/api/thumb/{NOBODY}', '/api/thumb/x')], [404] * 2)
        self.assertEqual(self.get(f'/api/thumb/{other}')[0], 200, 'the others stay')

    def test_a_file_that_was_replaced_or_taken_away_is_noticed(self):
        job = self.main.wait(self.main.submit())
        file = next((self.main.folder / 'comfy/output').glob(f"*{job['id']}*"))
        first = self.get(job['result']['thumb_url'])[1]
        self.assertEqual(self.get(job['result']['thumb_url'])[1], first)
        Image.new('RGB', job['result']['size'], (200, 30, 30)).save(file)
        with Image.open(io.BytesIO(self.get(job['result']['thumb_url'])[1])) as im:
            red, green, _ = im.convert('RGB').getpixel((5, 5))
        self.assertTrue(red > 150 and green < 80, (red, green))
        file.unlink()
        self.assertEqual(self.get(job['result']['thumb_url'])[0], 404)

    def test_a_start_makes_the_first_small_pictures_by_itself(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        env = Environment(folder)
        self.addCleanup(env.stop)
        env.start()
        jid = env.wait(env.submit())['id']
        env.board.kill()
        ready = folder / 'ready'
        env.board.command = [*env.python, '-c', f"""import pathlib, sys
sys.path.insert(0, {str(lab.ROOT / 'app')!r})
import noctq_board as board
real = board.prepare_first_screen
async def told():
    await real()
    pathlib.Path({str(ready)!r}).touch()
board.prepare_first_screen = told
board.main()"""]
        stored = lambda: sorted(p.relative_to(env.folder).as_posix() for part in ('comfy', 'data') for p in (env.folder / part).rglob('*') if p.is_file() and 'sqlite3' not in p.name)
        before = stored()
        env.board.start()
        deadline = time.monotonic() + 30
        while not ready.exists() and time.monotonic() < deadline:
            time.sleep(.05)
        self.assertTrue(ready.exists(), env.board.output())
        self.assertEqual(stored(), before, 'they stay in memory')
        file = next((env.folder / 'comfy/output').glob(f'*{jid}*'))
        was = file.stat()
        file.write_bytes(b'no picture any more')  # With the old time, so only one that was made before can still be shown.
        os.utime(file, ns=(was.st_atime_ns, was.st_mtime_ns))
        for more in ('', '?w=640'):
            code, data = env.call(f'/api/thumb/{jid}{more}', raw=True)
            self.assertEqual((code, data[8:12]), (200, b'WEBP'), more)

    # ---------- the trash ----------
    def test_rows_of_the_trash_that_a_page_has_are_not_sent_again(self):
        job, other = (self.main.wait(self.main.submit(prompt=p)) for p in ('a red fox', 'a boat'))
        self.main.fill_trash(150)
        self.main.call('/api/archive', {'ids': [job['id']], 'archive': True})

        def ask(**headers):
            _, data, head = self.get('/api/jobs', away=False, **headers)
            return json.loads(data), head['X-NoctQ-Trash']
        whole, silent = ask()
        self.assertIsNone(silent, 'an older page gets what it always got')
        first, mark = ask(**{'X-NoctQ-Trash': '0'})
        self.assertEqual((first, len(first['trash'])), (whole, 100))
        short, same = ask(**{'X-NoctQ-Trash': mark})
        self.assertEqual((same, short), (mark, {k: v for k, v in whole.items() if k != 'trash'}))
        self.assertEqual(self.get('/api/jobs?trash=1', away=False, **{'X-NoctQ-Trash': mark})[1], self.get('/api/jobs?trash=1', away=False)[1], 'who opens the trash gets it')
        # Every change of these rows is told, also when only a file went missing.
        next((self.main.folder / 'comfy/output').glob(f"*{job['id']}*")).unlink()
        gone, mark = ask(**{'X-NoctQ-Trash': mark})
        self.assertTrue(gone['trash'][0]['missing'])
        self.main.call('/api/archive', {'ids': [other['id']], 'archive': True})
        now, _ = ask(**{'X-NoctQ-Trash': mark})
        self.assertEqual(([j['id'] for j in now['trash'][:2]], now['trash']), ([other['id'], job['id']], ask()[0]['trash']))

    # ---------- the step of the running picture ----------
    def listing(self, tag='', **headers):
        code, data, head = self.get('/api/jobs', **({'If-None-Match': tag} if tag else {}), **headers)
        return code, json.loads(gzip.decompress(data) if head['Content-Encoding'] else data) if data else None, head['ETag'], len(data)

    def test_a_step_sends_only_the_step(self):
        star = self.main.wait(self.main.submit())['id']
        self.main.control(steps_delay=.3)
        self.addCleanup(self.main.control, steps_delay=.01)
        jid = self.main.submit(prompt='a boat')
        self.main.wait(jid, ('running',), where=lambda j: j['step'] >= 2)  # The second step tells when the load was over, so it brings the whole list once.
        _, whole, tag, _ = self.listing()
        shown, seen, short = {j['id']: j for j in whole['jobs']}, [], {'X-NoctQ-Steps': '1'}
        for _ in range(4):
            before = tag
            code, answer, tag, size = self.listing(tag, **short, **{'X-NoctQ-Wait': '3'})
            self.assertEqual((code, list(answer), list(answer['steps'])), (200, ['steps'], [jid]))
            self.assertLess(size, 400)
            self.assertNotEqual(tag, before)
            shown[jid].update(answer['steps'][jid])
            seen.append(shown[jid]['step'])
            _, now, same, _ = self.listing()
            if same == tag:  # No step came between the two questions, so both have to say the same.
                now = {j['id']: j for j in now['jobs']}
                shown[jid]['way']['now'] = now[jid]['way']['now']  # Its clock goes on between any two answers. The page counts on by itself.
                self.assertEqual(shown, now)
        self.assertEqual(seen, sorted(seen))
        self.assertGreater(seen[-1], seen[0])  # The same step may come twice, because its preview is news as well.
        self.assertIn('jobs', self.listing(tag.replace('-', '-9'))[1], 'a page that does not ask for the step alone gets everything')
        self.assertIn('jobs', self.listing('"0-0"', **short)[1], 'and so does one that had something else')
        _, _, tag, _ = self.listing()
        self.main.call('/api/star', {'id': star, 'on': True})
        _, answer, tag, _ = self.listing(tag, **short)
        self.assertTrue(next(j for j in answer['jobs'] if j['id'] == star)['starred'])
        self.main.control(steps_delay=.01)
        self.main.wait(jid)
        self.assertEqual(next(j for j in self.listing(tag, **short)[1]['jobs'] if j['id'] == jid)['status'], 'done', 'the end is no step')


class Memory(unittest.IsolatedAsyncioTestCase):
    """How the small pictures are kept, without a workbench."""

    def setUp(self):
        self.go, self.made = threading.Event(), []
        self.addCleanup(self.go.set)
        self.enterContext(mock.patch.multiple(board, thumbs=board.OrderedDict(), making={}, small_copy=self.copy))

    def copy(self, jid, which, width):
        self.made.append((jid, which, width))
        self.go.wait(10)
        return Path(__file__), Path(__file__).stat().st_mtime_ns, b'x' * width

    def ask(self, jid, width):
        return board.thumb(SimpleNamespace(match_info={'id': jid}, query={'w': str(width)}))

    async def test_whoever_asks_for_the_same_one_waits_for_the_first(self):
        asked = [asyncio.create_task(self.ask('a', 320)) for _ in range(8)]
        await asyncio.sleep(.1)
        asked[0].cancel()  # The first one went away. The others still get it.
        self.go.set()
        self.assertEqual([(await one).body for one in asked[1:]], [b'x' * 320] * 7)
        self.assertEqual(len((await self.ask('a', 320)).body), 320)
        self.assertEqual((self.made, board.making), ([('a', 'result', 320)], {}))

    async def test_one_that_was_on_its_way_during_a_deletion_is_not_kept(self):
        asked = asyncio.create_task(self.ask('a', 320))
        await asyncio.sleep(.1)
        with mock.patch.object(board, 'purges', board.purges + 1):
            self.go.set()
            await asked
            self.assertEqual(list(board.thumbs), [])

    async def test_the_oldest_go_when_there_is_no_more_room(self):
        self.go.set()
        with mock.patch.object(board, 'THUMBS_MOST', 1000):
            for jid, width in (('a', 400), ('b', 400), ('a', 400), ('c', 400)):  # The one that was looked at again stays.
                await self.ask(jid, width)
            self.assertEqual([key[0] for key in board.thumbs], ['a', 'c'])
            self.assertEqual(len((await self.ask('d', 2000)).body), 2000)
            self.assertEqual([key[0] for key in board.thumbs], ['d'], 'one that is larger than all the room is still shown')


class Ahead(unittest.IsolatedAsyncioTestCase):
    """The small pictures that are made after a start, before the page asks for them. Without a workbench."""

    def setUp(self):
        self.made = []
        file = Path(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True))) / 'history.sqlite3'
        self.enterContext(mock.patch.multiple(board, DB=file, thumbs=board.OrderedDict(), making={}, small_copy=self.copy, active=None))
        with board.db() as c:
            c.execute('CREATE TABLE jobs(id TEXT PRIMARY KEY, created TEXT, status TEXT, family TEXT, folder TEXT, folder_was TEXT, archived_at TEXT)')
            folders.prepare(c)

    def copy(self, jid, which, width):
        self.made.append((jid, which, width))
        if jid == 'broken':
            raise OSError('not a picture')
        return Path(__file__), Path(__file__).stat().st_mtime_ns, b'x'

    def rows(self, *rows):
        """(id, family) from the newest to the oldest, and where it is not drawn or lies elsewhere: status, folder, archived_at."""
        with board.db() as c:
            for n, (jid, group, *more) in enumerate(rows):
                status, folder, gone = (*more, *('done', None, None)[len(more):])
                c.execute('INSERT INTO jobs(id, created, status, family, folder, archived_at) VALUES (?,?,?,?,?,?)', (jid, f'{100_000 - n:06}', status, group, folder, gone))

    def test_home_comes_first_and_then_the_wall_as_the_page_asks_for_them(self):
        self.rows(('thrown', 'a', 'done', None, 'x'), ('filed', 'a', 'done', 'f'), ('failed', 'b', 'failed'), *((f'a{n}', 'a') for n in range(6)), ('alone', None),
                  *((f'g{n}', f'g{n}') for n in range(80)))
        home = ['a0', 'a1', 'a2', 'a3', 'alone', *(f'g{n}' for n in range(6))]  # Eight squares, the newest group with its newest four.
        wall = home + [f'g{n}' for n in range(6, 59)]
        self.assertEqual(len(wall), board.WALL_AHEAD)
        self.assertEqual(board.first_screen(), [(jid, 'result', 320) for jid in home] + [(jid, 'result', 640) for jid in wall])

    async def test_they_are_there_when_the_page_asks(self):
        self.rows(('new', None), ('broken', None), ('old', None))
        with self.assertLogs(board.log, 'WARNING'):
            await board.prepare_first_screen()
        self.assertEqual(list(board.thumbs), [(jid, 'result', width) for width in (320, 640) for jid in ('new', 'old')], 'one that cannot be read does not stop the others')
        many = len(self.made)
        await board.thumb(SimpleNamespace(match_info={'id': 'old'}, query={}))
        self.assertEqual(len(self.made), many, 'the page gets the one that is there')

    async def test_drawing_and_writing_go_first(self):
        self.rows(('new', None), ('old', None))
        for busy in (mock.patch.object(board, 'active', 'x'), mock.patch.object(board.noctq_writing, 'busy', lambda: True), mock.patch.object(board, 'vision_active', True)):
            with busy:
                work = asyncio.create_task(board.prepare_first_screen())
                await asyncio.sleep(.2)
                self.assertEqual(self.made, [], busy.attribute)
                work.cancel()
        with mock.patch.object(board, 'active', 'x'):
            work = asyncio.create_task(board.prepare_first_screen())
            await asyncio.sleep(.2)
        await asyncio.wait_for(work, 10)  # The job is over, so it goes on.
        self.assertEqual(len(self.made), 4)


class Trash(unittest.TestCase):
    def test_counting_it_does_not_walk_through_the_whole_history(self):
        with closing(sqlite3.connect(':memory:')) as c:
            c.execute('CREATE TABLE jobs(id TEXT PRIMARY KEY, archived_at TEXT, status TEXT)')
            c.execute('CREATE INDEX jobs_trash ON jobs(archived_at DESC) WHERE archived_at IS NOT NULL')  # As boot() makes it.
            c.executemany('INSERT INTO jobs VALUES (?,?,?)', [(f'{n * 7919 % 5000:032x}', f'2026-01-{n % 28 + 1:02}' if n % 50 == 0 else None, 'done' if n % 100 else 'waiting') for n in range(5000)])
            asked = []
            c.set_trace_callback(asked.append)
            found = history.read_trash_snapshot(c)
            c.set_trace_callback(None)
            how = ' '.join(row[3] for row in c.execute('EXPLAIN QUERY PLAN ' + asked[0]))
            self.assertIn('jobs_trash', how)
            # The revision comes from the rows in this order. Another order would refuse a deletion that somebody has confirmed.
            rows = sorted(c.execute("SELECT id, archived_at FROM jobs WHERE archived_at IS NOT NULL AND status='done'"))
            self.assertEqual((len(rows), found.ids), (50, frozenset(row[0] for row in rows)))
            self.assertEqual(found.revision, history.hashlib.sha256(json.dumps(rows, separators=(',', ':')).encode()).hexdigest())


class Covers(unittest.TestCase):
    def test_a_group_is_found_without_a_walk_through_the_whole_history(self):
        with closing(sqlite3.connect(':memory:')) as c:
            c.execute('CREATE TABLE jobs(id TEXT PRIMARY KEY, created TEXT, status TEXT, family TEXT, folder TEXT, folder_was TEXT, archived_at TEXT)')
            folders.prepare(c)
            c.execute("INSERT INTO folders(id, name) VALUES ('f', 'x')")
            rows = [(f'{n:032x}', f'{n:06}', 'done' if n % 7 else 'failed', f'g{n % 300}', 'f' if n % 5 == 0 else None, 'x' if n % 11 == 0 else None) for n in range(3000)]
            c.executemany('INSERT INTO jobs(id, created, status, family, folder, archived_at) VALUES (?,?,?,?,?,?)', rows)
            asked = []
            c.set_trace_callback(asked.append)
            found = family.covers(c, [('g0', None), ('g0', 'f'), ('g1', None), ('none', None)])
            c.set_trace_callback(None)
            for one in asked:
                self.assertIn('jobs_places (family=? AND folder=? AND status=?)', ' '.join(row[3] for row in c.execute('EXPLAIN QUERY PLAN ' + one)))
            newest = lambda group, place: sorted((row[0] for row in rows if (row[2], row[3], row[4], row[5]) == ('done', group, place, None)), reverse=True)[:4]
            self.assertEqual({tile: [row[0] for row in shown] for tile, shown in found.items()}, {f'{g}/{f or ""}': ids for g, f in (('g0', None), ('g0', 'f'), ('g1', None)) if len(ids := newest(g, f)) > 1})
            self.assertEqual(len(found['g1/']), 4)


if __name__ == '__main__':
    unittest.main()
