"""The copy of the history that is made before another version of the program opens it."""
import contextlib
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_before as before


class Before(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db, self.place, self.now = self.root / 'board-history.sqlite3', self.root / 'backup', 0
        self.write('CREATE TABLE jobs(id TEXT)', "INSERT INTO jobs VALUES ('first')")

    def write(self, *lines):
        with contextlib.closing(sqlite3.connect(self.db)) as c, c:
            c.execute('PRAGMA journal_mode=WAL')
            for line in lines:
                c.execute(line)

    def start(self, version):
        """Every start of a test has a second of its own."""
        self.now += 1
        with mock.patch.object(before, 'program', return_value=version), mock.patch.object(before.time, 'strftime', return_value=f'2026-01-02 0304{self.now:02}'):
            return before.keep(self.db, self.place)

    def read(self, path, line):
        with contextlib.closing(sqlite3.connect(path)) as c:
            return c.execute(line).fetchall()

    def files(self):
        return sorted(p.name for p in (self.place / before.FOLDER).iterdir())

    def test_the_copy_is_as_the_older_version_left_it(self):
        with contextlib.closing(sqlite3.connect(self.db)) as c:  # Still open, so the last line lies only in the file beside it.
            c.execute('PRAGMA journal_mode=WAL')
            c.execute("INSERT INTO jobs VALUES ('second')")
            c.commit()
            copy = self.start('one')
        self.write('ALTER TABLE jobs ADD COLUMN new TEXT')
        self.assertEqual(self.read(copy, 'SELECT * FROM jobs'), [('first',), ('second',)])
        self.assertEqual(self.files(), [copy.name, before.MARK], 'one file that stands for itself')

    def test_only_another_program_makes_one_and_three_stay(self):
        first = self.start('one')
        self.assertIsNone(self.start('one'))
        for version in ('two', 'one', 'three'):  # Going back is another program too.
            self.assertTrue(self.start(version))
        self.assertEqual(len(before.copies(self.place / before.FOLDER)), before.MOST)
        self.assertFalse(first.exists(), 'the oldest one goes')

    def test_a_new_workbench_has_nothing_to_copy(self):
        self.db = self.root / 'none.sqlite3'
        self.assertIsNone(self.start('one'))
        self.assertEqual(self.files(), [before.MARK])
        self.assertFalse(self.db.exists())

    def test_a_copy_that_fails_does_not_stop_the_start_and_is_tried_again(self):
        with mock.patch.object(before.os, 'replace', side_effect=OSError(28, 'full')), self.assertLogs('noctq-board.before', 'ERROR'):
            self.assertIsNone(self.start('one'))
        self.assertEqual(self.files(), [])
        self.assertIn('沒有存下來：磁碟空間不夠。', before.warning()['text'])
        self.assertIn('one', before.warning()['id'], 'another version is told about once more')
        self.assertTrue(self.start('one').is_file())
        self.assertIsNone(before.warning())

    def test_a_history_that_is_damaged_is_said_so(self):
        self.db.write_bytes(b'no database' * 500)
        with self.assertLogs('noctq-board.before', 'ERROR'):
            self.assertIsNone(self.start('one'))
        self.assertIn('歷史紀錄的檔案壞了', before.warning()['text'])

    def test_every_file_of_the_program_counts(self):
        app = self.root / 'app'
        app.mkdir()
        with mock.patch.object(before, 'APP', app):
            (app / 'noctq_a.py').write_text('1')
            one = before.program()
            self.assertEqual(before.program(), one)
            (app / 'noctq_a.py').write_text('2')
            self.assertNotEqual(before.program(), one)


if __name__ == '__main__':
    unittest.main()
