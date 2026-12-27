"""A picture that is put into a folder leaves the finished ones, and nothing of it is ever lost."""
import json
import sqlite3
import sys
import tempfile
import unittest
import urllib.parse
from contextlib import closing
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_folders as folders
from lab import Environment, picture

NOBODY = 'f' * 32


def fill(folder, count, first=1, **more):
    """Finished pictures of a history, without a workbench. The higher the number, the newer the picture."""
    out = folder / 'comfy/output'
    out.mkdir(parents=True, exist_ok=True)
    rows = []
    for n in range(first, first + count):
        jid = f'{n:032x}'
        file = out / f'NoctQ_Wide_{jid}_00001_.png'
        picture((64, 48)).save(file)
        row = {'id': jid, 'created': f'2026-01-01T{n // 3600:02}:{n // 60 % 60:02}:{n % 60:02}+00:00', 'prompt': f'picture {n} end', 'options': '{}', 'status': 'done', 'stage': '', 'family': jid,
               'result': json.dumps({'image_path': str(file), 'size': [64, 48], 'seed': n}), **more}
        rows.append(row)
    with closing(sqlite3.connect(folder / 'data/board-history.sqlite3')) as c, c:
        c.executemany(f"INSERT INTO jobs({','.join(rows[0])}) VALUES ({','.join('?' * len(rows[0]))})", [tuple(row.values()) for row in rows])
    return [row['id'] for row in rows]


class Folders(unittest.TestCase):
    def setUp(self):
        self.lab = Environment(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        self.addCleanup(self.lab.stop)
        self.lab.start()

    def ask(self, path, code=200, **b):
        got = self.lab.call('/api/folders' + path, b)
        self.assertEqual(got[0], code, got)
        return got[1]

    def now(self, *held, also=()):
        return self.lab.call('/api/jobs', headers={'X-NoctQ-Folders': ','.join(held), 'X-NoctQ-Also': ','.join(also)})[1]

    def ids(self, query=''):
        return [j['id'] for j in self.lab.call('/api/jobs' + query)[1]['jobs']]

    def told(self):
        return [(f['name'], f['count'], f['cover']) for f in self.now()['folders']]

    def test_a_picture_goes_into_a_folder_and_back(self):
        one, two, three = fill(self.lab.folder, 3)
        files = sorted((p.name, p.stat().st_mtime_ns) for p in (self.lab.folder / 'comfy/output').iterdir())
        self.assertEqual((self.now()['folders'], self.now()['spread']), ([], {}))
        made = self.ask('', name='  風景\n 照 ', ids=[one, three])
        self.assertEqual((made['name'], made['moved']), ('風景 照', {one: None, three: None}))
        now = self.now(made['id'])
        self.assertEqual(([j['id'] for j in now['jobs']], now['count'], now['pictures']), ([two], 1, 1))
        self.assertNotIn('folder', now['jobs'][0])
        self.assertEqual(now['folders'], [{'id': made['id'], 'name': '風景 照', 'count': 2, 'rows': 2, 'cover': three}])
        self.assertEqual(([(j['id'], j['folder']) for j in now['held'][made['id']]['jobs']], now['held'][made['id']]['has_more']), ([(three, made['id']), (one, made['id'])], False))
        self.assertEqual(self.lab.call(f'/image/{three}', raw=True)[0], 200)
        # Into another one, and each of them back to where it was.
        other = self.ask('', name='人物')
        self.assertEqual(self.ask('/move', ids=[two, three, three, NOBODY], to=other['id']), {'moved': {two: None, three: made['id']}})
        self.assertEqual(self.told(), [('人物', 2, three), ('風景 照', 1, one)], 'the one that was used last comes first')
        self.assertEqual(self.ask('/move', places={two: None, three: made['id']})['moved'], {two: other['id'], three: other['id']})
        self.assertEqual(self.told(), [('人物', 0, None), ('風景 照', 2, three)], 'what is taken back is no use of it')
        self.assertEqual(self.ask('/move', ids=[one, three], to=None)['moved'], {one: made['id'], three: made['id']})
        self.assertEqual(self.ids(), [three, two, one])
        self.assertEqual(sorted((p.name, p.stat().st_mtime_ns) for p in (self.lab.folder / 'comfy/output').iterdir()), files, 'no file was touched')

    def test_names(self):
        self.assertEqual([self.ask('', **more)['name'] for more in ({}, {'name': ' '}, {'name': '新資料夾 3'}, {'name': ''}, {'name': '新資料夾'})], ['新資料夾', '新資料夾 2', '新資料夾 3', '新資料夾 4', '新資料夾'])
        long = 'a very long name ' * 40
        fid = self.ask('', name=long)['id']
        self.assertEqual(self.ask('/name', id=fid, name='短'), {'id': fid, 'name': '短', 'was': long.strip()})
        self.assertEqual(self.ask('/name', id=fid, name=' ')['name'], '短', 'without a new name it keeps the old one')
        for path, b in (('', {'name': 3}), ('', {'name': 'x', 'ids': 'abc'}), ('/move', {}), ('/move', {'ids': [3], 'to': fid}), ('/name', {'name': 'x'}), ('/delete', {}), ('/where', {})):
            self.ask(path, 400, **b)
        for path in ('/name', '/delete'):
            self.ask(path, 404, id=NOBODY, name='x')
        self.assertIn('不在了', self.ask('/move', 404, ids=[NOBODY], to=NOBODY)['error'])

    def test_a_folder_that_was_only_made_for_the_picture_goes_with_it(self):
        one, two = fill(self.lab.folder, 2)
        made = self.ask('', ids=[one])
        self.ask('/move', places={one: None}, unless_empty=made['id'])
        self.assertEqual(self.told(), [])
        made = self.ask('', ids=[one])
        self.ask('/move', ids=[two], to=made['id'])
        self.ask('/move', places={one: None}, unless_empty=made['id'])
        self.assertEqual((self.told(), self.ids()), ([('新資料夾', 1, two)], [one]), 'somebody has put another one in')

    def test_deleting_a_folder_loses_no_picture_and_can_be_taken_back(self):
        one, two, three, four = fill(self.lab.folder, 4)
        made, other = self.ask('', name='風景', ids=[one, two, three]), self.ask('', name='人物')
        self.lab.call('/api/archive', {'ids': [three], 'archive': True})
        self.assertEqual(self.ask('/delete', id=made['id'])['changed'], 2)
        now = self.now(made['id'])
        self.assertEqual(([j['id'] for j in now['jobs']], [f['name'] for f in now['folders']], now['held'][made['id']]['jobs']), ([four, two, one], ['人物'], []))
        self.ask('/move', 404, ids=[one], to=made['id'])
        self.ask('/delete', 404, id=made['id'])
        # One goes somewhere else before the folder comes back.
        self.ask('/move', ids=[two], to=other['id'])
        self.ask('/delete', id=made['id'], back=True)
        self.assertEqual((sorted(self.told()), self.ids()), ([('人物', 1, two), ('風景', 1, one)], [four]))
        self.lab.call('/api/archive', {'ids': [three], 'archive': False})
        self.assertEqual(sorted(self.told()), [('人物', 1, two), ('風景', 2, three)], 'the one in the trash still belongs to it')

    def test_the_trash_gives_back_to_the_folder(self):
        one, two = fill(self.lab.folder, 2)
        made = self.ask('', name='風景', ids=[one, two])
        self.lab.call('/api/archive', {'ids': [one, two], 'archive': True})
        now = self.now(made['id'])
        self.assertEqual((now['jobs'], self.told(), [j['folder'] for j in now['trash']]), ([], [('風景', 0, None)], [made['id']] * 2))
        self.lab.call('/api/archive', {'ids': [one], 'archive': False})
        self.assertEqual((self.told(), self.ids()), ([('風景', 1, one)], []))
        self.ask('/delete', id=made['id'])
        self.lab.call('/api/archive', {'ids': [two], 'archive': False})
        self.assertEqual(self.ids(), [two, one], 'its folder is gone, so it is one of the finished ones')

    def test_a_search_and_older_pictures(self):
        ids = fill(self.lab.folder, 230)[::-1]
        made = self.ask('', name='風景', ids=ids[:150])['id']
        now = self.now(made)
        self.assertEqual(([j['id'] for j in now['jobs']], now['has_more'], now['count']), (ids[150:], False, 80))
        self.assertEqual(([j['id'] for j in now['held'][made]['jobs']], now['held'][made]['has_more']), (ids[:100], True))
        self.assertEqual(self.ids(f'?folder={made}&before={ids[99]}'), ids[100:150])
        words = urllib.parse.quote('picture 200 end')
        self.assertEqual((self.ids(f'?q={words}'), self.ids(f'?folder=any&q={words}'), self.ids(f'?folder={made}&q={words}'), self.ids(f'?folder={NOBODY}&q={words}')), ([], [ids[30]], [ids[30]], []))
        self.lab.call('/api/star', {'ids': [ids[0], ids[-1]], 'on': True})
        self.assertEqual((self.ids('?starred=1'), self.ids('?starred=1&folder=any')), ([ids[-1]], [ids[0]]))
        self.assertEqual(self.lab.call('/api/jobs?folder=somewhere')[0], 400)
        # A page that comes back to a picture finds it, wherever it is.
        self.assertEqual([(j['id'], j.get('folder')) for j in self.now(also=[ids[120], ids[160], NOBODY])['also']], [(ids[120], made)])
        # And it asks where its older ones are, when something was moved.
        self.lab.call('/api/archive', {'ids': [ids[200]], 'archive': True})
        self.assertEqual(self.ask('/where', ids=[ids[149], ids[150], ids[200], NOBODY]), {'places': {ids[149]: made, ids[150]: None}, 'groups': {made: {ids[149]: 1}}, 'lists': []})
        before = self.now()['placed']
        self.lab.call('/api/star', {'id': ids[3], 'on': True})
        self.assertEqual(self.now()['placed'], before)
        self.ask('/move', ids=[ids[200]], to=made)
        self.assertNotEqual(self.now()['placed'], before)

    def test_the_last_tasks_wherever_they_lie(self):
        ids = fill(self.lab.folder, 130)[::-1]
        made = self.ask('', name='風景', ids=ids[1:120:2])['id']
        self.lab.call('/api/archive', {'ids': [ids[4]], 'archive': True})
        kept = [i for i in ids if i != ids[4]]
        first = self.lab.call('/api/jobs?folder=all')[1]
        self.assertEqual(([j['id'] for j in first['jobs']], first['has_more'], [k for k in ('held', 'also', 'brothers') if k in first]), (kept[:100], True, []), 'in the order of time, without the trash')
        self.assertEqual({j.get('folder') for j in first['jobs']}, {None, made})
        rest = self.lab.call(f'/api/jobs?folder=all&before={kept[99]}')[1]
        self.assertEqual(([j['id'] for j in rest['jobs']], rest['has_more']), (kept[100:], False))
        self.assertNotIn(ids[1], self.ids(), 'the ordinary answer is the same as before')

    def test_what_a_list_of_a_page_lacks(self):
        ids = fill(self.lab.folder, 30)[::-1]
        made = self.ask('', name='風景', ids=ids[10:20])['id']
        def lacks(have, *lists):
            told = self.ask('/where', ids=have, lists=[{'folder': folder, 'upto': upto and [self.when[upto], upto]} for folder, upto in lists])
            return [([j['id'] for j in one['jobs']], one['whole']) for one in told['lists']]
        self.when = {j['id']: j['created'] for j in self.now()['jobs'] + self.now(made)['held'][made]['jobs']}
        self.assertEqual(lacks(ids, (None, None), (made, None)), [([], True)] * 2)
        # The finished ones were loaded down to the 25th, and the folder to its end. Another page moves some to and fro.
        self.ask('/move', ids=[ids[12], ids[14]], to=None)
        self.ask('/move', ids=[ids[2], ids[27]], to=made)
        self.assertEqual(lacks([*ids[:10], *ids[20:25]], (None, ids[24]), (made, None)), [([ids[12], ids[14]], True), ([n for n in ids[10:20] if n not in (ids[12], ids[14])] + [ids[27]], True)])
        self.assertEqual(lacks([], (None, ids[2]), (NOBODY, None)), [([ids[0], ids[1]], True), ([], True)])
        self.lab.call('/api/archive', {'ids': [ids[14]], 'archive': True})
        self.assertEqual(lacks([*ids[:10], *ids[20:]], (None, None)), [([ids[12]], True)], 'what lies in the trash is on none of them')
        # A very long one comes in parts, and the page asks for the next in its usual way.
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, mock.patch.object(folders, 'AT_A_TIME', 3):
            self.assertEqual([([r[0] for r in rows], whole) for rows, whole in (folders.lacking(c, {ids[0]}, None, None), folders.lacking(c, set(ids[4:]), None, None))], [(ids[1:2] + ids[3:5], False), ([ids[0], ids[1], ids[3]], True)])

    def test_two_pages_take_back_what_they_did(self):
        one, two, three, four = fill(self.lab.folder, 4)
        # The first page makes a folder, the second one fills and deletes it. Then both press the button, the first one first.
        made = self.ask('', name='風景', ids=[one])
        self.ask('/move', ids=[two, three], to=made['id'])
        self.ask('/delete', id=made['id'])
        self.ask('/move', places={one: None}, unless_empty=made['id'])
        self.assertEqual((self.told(), self.ids()), ([], [four, three, two, one]))
        self.ask('/delete', id=made['id'], back=True)
        self.assertEqual((self.told(), self.ids()), ([('風景', 3, three)], [four]))
        # One of them goes into another folder and back again, before the folder comes back.
        other = self.ask('', name='人物')['id']
        self.ask('/delete', id=made['id'])
        self.assertEqual(self.ask('/move', ids=[two], to=other)['moved'], {two: None})
        self.ask('/move', places={two: None})
        self.ask('/delete', id=made['id'], back=True)
        self.assertEqual((sorted(self.told()), self.ids()), ([('人物', 0, None), ('風景', 3, three)], [four]))
        # What stayed somewhere else was let go. It is not drawn back by a later one.
        self.ask('/delete', id=made['id'])
        self.ask('/move', ids=[two], to=other)
        self.ask('/delete', id=made['id'], back=True)
        self.ask('/move', ids=[two], to=None)
        self.ask('/delete', id=made['id'])
        self.ask('/delete', id=made['id'], back=True)
        self.assertEqual((sorted(self.told()), self.ids()), ([('人物', 0, None), ('風景', 2, three)], [four, two]))

    def test_a_group_is_counted_at_every_place(self):
        env, made = self.lab, lambda **b: self.lab.wait(self.lab.submit(**b))
        first = made()
        second, third = made(prompt='at night', previous=first['id']), made(prompt='in the snow', previous=first['id'])
        alone = made(prompt='a green teapot')
        family = first['family']
        self.assertEqual((self.now()['families'], self.now()['spread']), ({family: 3}, {}))
        fid = self.ask('', name='狐狸', ids=[first['id'], alone['id']])['id']
        self.assertEqual((self.now()['families'], self.now()['spread']), ({family: 2}, {family: {'': 2, fid: 1}}))
        self.assertEqual({j['id'] for j in env.call('/api/families/' + family)[1]['jobs']}, {first['id'], second['id'], third['id']})
        self.ask('/move', ids=[second['id'], third['id']], to=fid)
        now = self.now(fid)
        self.assertEqual((now['families'], now['spread'], now['held'][fid]['groups']), ({}, {}, {family: 3}))
        self.assertEqual(env.call('/api/jobs?folder=any&q=snow')[1]['groups'], {fid: {family: 3}}, 'a search finds one of them, and tells of the others')
        self.assertEqual(self.ask('/where', ids=[third['id']])['groups'], {fid: {family: 3}}, 'and so does the answer about where they are')
        # What is made from a picture in a folder is new work. It belongs to the same group.
        newest = made(prompt='with a hat', previous=first['id'])
        self.assertEqual((newest['family'], 'folder' in newest, self.now()['spread']), (family, False, {family: {fid: 3, '': 1}}))
        again = env.wait(env.call('/api/again', {'id': alone['id']})[1]['id'])
        self.assertEqual((again['family'], self.ids()), (alone['family'], [again['id'], newest['id']]))

    def test_a_restart_and_a_step_back_to_the_older_release(self):
        one, two, three = fill(self.lab.folder, 3)
        made, gone = self.ask('', name='風景', ids=[one]), self.ask('', name='刪掉的', ids=[two])
        self.ask('/delete', id=gone['id'])
        self.lab.board.kill()
        # What the older release does with the file: its columns, its indexes, one new picture and one that is deleted for good.
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, c:
            self.assertEqual({r[0] for r in c.execute('SELECT id FROM jobs WHERE archived_at IS NULL')}, {one, two, three}, 'every picture is there')
            for made_there in ("CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY)", 'CREATE INDEX IF NOT EXISTS jobs_shown ON jobs(created DESC, id DESC) WHERE archived_at IS NULL'):
                c.execute(made_there)
            c.execute("INSERT INTO jobs(id,created,prompt,reference,options,status,stage,family) VALUES (?,?,?,?,?,?,?,?)", ('a' * 32, '2026-02-01T00:00:00+00:00', 'drawn by the older one', None, '{}', 'failed', '', 'a' * 32))
            c.execute('DELETE FROM jobs WHERE id=?', (three,))
            c.execute('UPDATE jobs SET folder=? WHERE id=?', (NOBODY, two))  # Its restore knows the column, and not the table of the folders.
        self.lab.board.start()
        self.assertEqual((self.ids(), self.told()), (['a' * 32, two], [('風景', 1, one)]))
        self.ask('/delete', 404, id=gone['id'], back=True)
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c:
            self.assertEqual((c.execute('SELECT COUNT(*) FROM folders').fetchone()[0], c.execute('SELECT COUNT(*) FROM jobs WHERE folder_was IS NOT NULL').fetchone()[0]), (1, 0), 'a folder that was deleted is forgotten')


if __name__ == '__main__':
    unittest.main()
