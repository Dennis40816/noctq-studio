"""A picture keeps its number in its group for ever, and no other one of that group ever gets it."""
import sqlite3
import sys
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_brothers as brothers
import noctq_family as family
import test_daily as daily
from lab import Environment
from test_folders import fill


class Table(unittest.TestCase):
    """The history without a workbench."""

    def setUp(self):
        self.c = sqlite3.connect(':memory:')
        self.addCleanup(self.c.close)
        self.c.execute('CREATE TABLE jobs(id TEXT PRIMARY KEY, created TEXT, prompt TEXT, options TEXT, archived_at TEXT, family TEXT, batch TEXT, nth INTEGER, picked TEXT, status TEXT, folder TEXT, number INTEGER)')
        family.prepare(self.c)
        self.time = 0

    def add(self, *ids, group='g', gone=False, **more):
        """As an older release writes them."""
        for jid in ids:
            self.time += 1
            row = {'id': jid, 'created': f'2026-01-01T00:{self.time:02}', 'prompt': 'a fox', 'options': '{}', 'status': 'done', 'family': group, 'archived_at': '2026-02-01' if gone else None, **more}
            self.c.execute(f"INSERT INTO jobs({','.join(row)}) VALUES ({','.join('?' * len(row))})", tuple(row.values()))

    def numbers(self, group='g'):
        return dict(self.c.execute('SELECT id, number FROM jobs WHERE family=? ORDER BY number', (group,)))

    def test_older_rows_get_what_the_page_showed(self):
        self.add('a', 'b')
        self.add('thrown', gone=True)
        self.add('c')
        self.add('x', group='other')
        family.number(self.c)
        self.assertEqual((self.numbers(), self.numbers('other')), ({'a': 1, 'b': 2, 'c': 3, 'thrown': 4}, {'x': 1}), 'what lies in the trash was not counted, so it comes behind')
        written = self.c.total_changes
        family.number(self.c)
        self.assertEqual(self.c.total_changes, written, 'a second start changes nothing')
        # An older release goes on for a while: it draws, deletes for good and knows of no number.
        self.c.execute("DELETE FROM jobs WHERE id IN ('b', 'thrown')")
        self.add('d', 'e')
        family.number(self.c)
        self.assertEqual(self.numbers(), {'a': 1, 'c': 3, 'd': 5, 'e': 6})

    def test_what_lay_in_a_folder_comes_behind(self):
        # The older page counted what lies in a folder by itself, and the rest without it.
        self.add('a', 'b')
        self.add('kept', folder='f')
        self.add('c', 'd')
        self.add('thrown', gone=True, folder='f')
        family.number(self.c)
        self.assertEqual(self.numbers(), {'a': 1, 'b': 2, 'c': 3, 'd': 4, 'kept': 5, 'thrown': 6})

    def test_a_row_that_leaves_no_trace_gives_its_number_back(self):
        self.add('a', 'b', 'c')
        family.number(self.c)
        self.c.execute("DELETE FROM jobs WHERE id='c'")  # For good, so nobody gets the 3.
        self.add('repeat')
        family.number(self.c, 'g')
        self.assertEqual((self.numbers()['repeat'], family.upcoming(self.c, 'a'), family.upcoming(self.c, 'c')), (4, 5, None))
        self.c.execute("DELETE FROM jobs WHERE id='repeat'")
        family.take_back(self.c, 'g', 4)
        self.assertEqual(family.upcoming(self.c, 'a'), 4)
        family.take_back(self.c, 'g', 2)
        self.assertEqual(family.upcoming(self.c, 'a'), 4, 'only the last one can go back')

    def test_nobody_gets_the_number_of_a_picture_that_is_gone_for_good(self):
        self.add('a', 'b', 'c')
        family.number(self.c)
        self.c.execute("DELETE FROM jobs WHERE id='c'")
        self.add('d')
        family.number(self.c, 'g')
        self.assertEqual(self.numbers(), {'a': 1, 'b': 2, 'd': 4})
        self.c.execute('DELETE FROM jobs')
        self.add('e')
        family.number(self.c, 'g')
        self.assertEqual(self.numbers(), {'e': 5}, 'also when all of them are gone')

    def test_two_groups_become_one(self):
        self.add('x', group='h', batch='s', nth=0)
        self.add('a', 'b', 'c')
        self.add('y', batch='s', nth=1)
        family.number(self.c)
        self.c.execute("DELETE FROM jobs WHERE id='c'")
        family.join(self.c, [('h', 's'), ('g', 's')])
        family.number(self.c)
        self.assertEqual(self.numbers('h'), {'a': 1, 'b': 2, 'y': 4, 'x': 5}, 'the larger group keeps its numbers, whatever the name')
        # An older release did the same without a word of numbers. The one that is older keeps the number.
        self.add('z', group='k')
        family.number(self.c)
        self.c.execute("UPDATE jobs SET family='h' WHERE id='z'")
        family.number(self.c)
        self.assertEqual(self.numbers('h'), {'a': 1, 'b': 2, 'y': 4, 'x': 5, 'z': 6})

    def test_edits_of_one_file_come_together(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            for name, data in (('one', b'same'), ('two', b'same'), ('three', b'another')):
                (path / name).write_bytes(data)
            base = path / 'history.sqlite3'
            with closing(sqlite3.connect(base)) as c, c:
                c.execute('CREATE TABLE jobs(id TEXT PRIMARY KEY, created TEXT, reference TEXT, family TEXT, archived_at TEXT, folder TEXT, number INTEGER)')
                family.prepare(c)
                c.executemany('INSERT INTO jobs(id, created, reference, family) VALUES (?,?,?,?)', [('1', '1', 'one', '1'), ('1b', '2', '', '1'), ('2', '3', 'two', '2'), ('3', '4', 'three', '3')])
                family.number(c)

            @contextmanager
            def db():
                with closing(sqlite3.connect(base)) as c, c:
                    yield c
            self.assertEqual(family.gather_added(db, path), 4)
            with closing(sqlite3.connect(base)) as c:
                self.assertEqual(c.execute('SELECT id, number FROM jobs ORDER BY id').fetchall(), [('1', 1), ('1b', 2), ('2', 3), ('3', 1)])


class Bench(daily.Bench):
    """A history that goes into a backup and comes back."""
    PASS = daily.Restore.PASS  # Without a password it stays on this computer.

    def ask(self, *lines):
        with closing(sqlite3.connect(self.db)) as c, c:
            return [c.execute(line).fetchall() for line in lines][-1]

    def new(self, name=None):
        if name:
            self.move_to(name)
        self.ask(*(f'ALTER TABLE jobs ADD COLUMN {x}' for x in ('archived_at TEXT', 'family TEXT', 'folder TEXT', 'batch TEXT', 'nth INTEGER', 'picked TEXT', 'number INTEGER')))
        with closing(sqlite3.connect(self.db)) as c, c:
            family.prepare(c)

    def draw(self, *numbers):
        """Pictures of one group."""
        for n in numbers:
            self.job(n, str(n))
            self.ask(f"UPDATE jobs SET family='g', created='2026-01-01T00:00:{n:02}' WHERE id='{n:032x}'")
            with closing(sqlite3.connect(self.db)) as c, c:
                family.number(c, 'g')

    def numbers(self):
        return dict(self.ask('SELECT CAST(prompt AS INTEGER), number FROM jobs ORDER BY number'))

    def test_a_backup_brings_the_numbers_back(self):
        self.new()
        self.draw(1, 2, 3, 4)
        self.ask(f"DELETE FROM jobs WHERE id='{4:032x}'")
        self.back_up()
        # Meanwhile one was deleted for good, and others came.
        self.ask(f"DELETE FROM jobs WHERE id='{2:032x}'")
        self.draw(5, 6)
        self.assertEqual(self.numbers(), {1: 1, 3: 3, 5: 5, 6: 6})
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(self.numbers(), {1: 1, 2: 2, 3: 3, 5: 5, 6: 6})
        # An empty workbench knows from the backup that the number 4 was given.
        self.new('two')
        self.assertFalse(self.restore()['failed'])
        self.draw(7)
        self.assertEqual(self.numbers(), {1: 1, 2: 2, 3: 3, 7: 5})
        # Here somebody went on in the same group before the backup came.
        self.new('three')
        self.draw(8, 9)
        self.assertFalse(self.restore()['failed'])
        self.draw(10)
        self.assertEqual(self.numbers(), {8: 1, 9: 2, 3: 3, 1: 5, 2: 6, 10: 7}, 'what is there keeps its number')

    def test_a_backup_of_an_older_release_has_none(self):
        for n in (1, 2, 3):
            self.job(n, str(n))
        self.ask('ALTER TABLE jobs ADD COLUMN family TEXT', "UPDATE jobs SET family='g', created=id")
        self.back_up()
        self.new('two')
        self.draw(8, 9)
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(self.numbers(), {8: 1, 9: 2, 1: 3, 2: 4, 3: 5})


class Workbench(unittest.TestCase):
    def setUp(self):
        self.lab = Environment(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)), together=True)
        self.addCleanup(self.lab.stop)
        self.lab.start()

    def rest(self):
        until = time.monotonic() + 40
        while time.monotonic() < until:
            now = self.lab.call('/api/jobs')[1]
            if not now['active'] and not now['line']:
                return now
            time.sleep(.05)
        self.fail('it did not end')

    def numbers(self, group):
        """{id: number} of what can be seen, the oldest first."""
        return {j['id']: j['number'] for j in reversed(self.lab.call('/api/families/' + group)[1]['jobs'])}

    def throw(self, *ids, back=False):
        self.assertEqual(self.lab.call('/api/archive', {'ids': [*ids], 'archive': not back})[1]['changed'], len(ids))

    def purge(self):
        self.assertEqual(self.lab.call('/api/trash/purge', {'mode': 'all', 'revision': self.lab.call('/api/jobs')[1]['trash_revision'], 'confirm': True})[0], 200)

    def test_numbers_stay_whatever_is_deleted(self):
        first = self.lab.submit(count=3)
        now = self.rest()
        one, two, three = ids = [j['id'] for j in now['jobs']][::-1]
        self.assertEqual((one, self.numbers(first)), (first, dict(zip(ids, (1, 2, 3)))))
        # In the trash, and back again.
        self.throw(two)
        self.assertEqual(self.numbers(first), {one: 1, three: 3})
        self.assertEqual(self.lab.call('/api/jobs')[1]['trash'][0]['number'], 2)
        four = self.lab.wait(self.lab.submit(prompt='at night', previous=three))['id']
        self.throw(two, back=True)
        self.assertEqual(self.numbers(first), {one: 1, two: 2, three: 3, four: 4})
        # The last one is deleted for good, and the workbench starts again.
        self.throw(four)
        self.purge()
        self.lab.board.kill()
        self.lab.board.start()
        five = self.lab.wait(self.lab.submit(prompt='in the rain', previous=three))
        self.assertEqual((five['number'], five['family']), (5, first))
        again = self.lab.wait(self.lab.call('/api/again', {'id': one})[1]['id'])
        self.assertEqual(self.numbers(first), {one: 1, two: 2, three: 3, five['id']: 5, again['id']: 6}, 'a copy of the options takes no number along')

    def test_several_join_at_the_same_moment(self):
        first = self.lab.wait(self.lab.submit())['id']
        self.lab.control(steps_delay=.05)
        with ThreadPoolExecutor(8) as pool:
            ids = [*pool.map(lambda n: self.lab.submit(prompt=f'change {n}', previous=first), range(8))]
        self.lab.control(steps_delay=.01)
        self.rest()
        found = self.numbers(first)
        self.assertEqual((sorted(found.values()), set(found)), ([*range(1, 10)], {first, *ids}))

    def until(self, ready):
        until = time.monotonic() + 40
        while time.monotonic() < until:
            now = self.lab.call('/api/jobs')[1]
            if ready(now):
                return now
            time.sleep(.02)
        self.fail('it did not come')

    def test_the_places_that_wait_say_the_numbers_they_get(self):
        """Another change of the same picture joins the line while a batch is drawn. It takes a number between them."""
        def promised(now):
            batch, number = now['batch'], {j['id']: j['number'] for j in now['jobs']}
            return [*(number[jid] for jid in batch['ids']), *range(batch['next'], batch['next'] + batch['total'] - len(batch['ids']))]
        first = self.lab.wait(self.lab.submit())['id']
        self.lab.control(steps_delay=.06)
        self.lab.submit(prompt='a blue scarf', previous=first, count=4)
        self.assertEqual(promised(self.until(lambda now: now['batch'])), [2, 3, 4, 5])
        other = self.lab.submit(prompt='a green hat', previous=first)
        now = self.lab.call('/api/jobs')[1]
        self.assertEqual((promised(now), self.lab.job(other)['number']), ([2, 4, 5, 6], 3))
        self.assertEqual(promised(self.until(lambda now: len((now['batch'] or {}).get('ids', ())) == 2)), [2, 4, 5, 6], 'and they keep to it')
        # The workbench ends in the middle and starts again. The rest is a batch of its own.
        self.lab.board.kill()
        self.lab.board.start()
        self.assertEqual(promised(self.until(lambda now: now['batch'] and now['active'])), [4, 5, 6])
        self.lab.control(steps_delay=.01)
        self.rest()
        said = {j['number']: j['prompt'] for j in self.lab.call('/api/jobs')[1]['jobs']}
        self.assertEqual([n for n in sorted(said) if 'scarf' in said[n]], [2, 4, 5, 6])

    def test_a_repeat_that_has_to_go_takes_no_number_along(self):
        """A picture that came out broken is drawn once more by itself. New work ends that, and so does a stop. Neither leaves a trace."""
        first = self.lab.wait(self.lab.submit())['id']
        for n, stops in ((2, False), (4, True)):
            self.lab.control(mode='black once', steps_delay=.01)
            self.assertEqual(self.lab.wait(self.lab.submit(prompt='a blue scarf', previous=first, mend=True))['number'], n)
            self.lab.control(steps_delay=.5)
            again = self.until(lambda now: now['redrawing'])['redrawing']
            self.assertEqual(self.lab.wait(again, states=('running',))['number'], n + 1)
            self.lab.control(steps_delay=.01)
            if stops:
                self.assertEqual(self.lab.call('/api/stop', {'key': again})[0], 202)
                self.until(lambda now: not now['active'])
            self.assertEqual(self.lab.wait(self.lab.submit(prompt='at night', previous=first))['number'], n + 1)
        self.rest()
        self.assertEqual(sorted(self.numbers(first).values()), [1, 2, 3, 4, 5])

    def test_a_folder_changes_no_number(self):
        ids = fill(self.lab.folder, 3, family='a' * 32)
        self.assertEqual(self.lab.call('/api/folders', {'name': '風景', 'ids': [ids[1]]})[0], 200)
        self.assertEqual(self.numbers('a' * 32), dict(zip(ids, (1, 2, 3))))

    def test_an_older_history_is_numbered_at_the_first_start(self):
        ids = fill(self.lab.folder, 4, family='a' * 32)
        self.throw(ids[1])
        self.lab.board.kill()
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, c:
            c.executescript('DROP INDEX jobs_number; ALTER TABLE jobs DROP COLUMN number; DROP TABLE numbers')
        self.lab.board.start()
        self.assertEqual(self.numbers('a' * 32), {ids[0]: 1, ids[2]: 2, ids[3]: 3})
        self.throw(ids[1], back=True)
        self.assertEqual(self.numbers('a' * 32)[ids[1]], 4)


if __name__ == '__main__':
    unittest.main()
