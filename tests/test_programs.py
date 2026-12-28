"""Nothing of a test stays when it ends, also when somebody kills it."""
import contextlib
import ctypes
import io
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from ctypes import wintypes
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import alone  # noqa: E402, F401
import programs  # noqa: E402
from test_page import FLOWS, browser  # noqa: E402

HERE, PYTHON = Path(__file__).resolve().parent, Path(sys.executable).stem.lower()
# What a flow of the page starts: a workbench, its ComfyUI, node and a browser. Then nothing more happens.
TEST = '''import sys, tempfile
sys.path.insert(0, sys.argv[1])
import lab, programs
with programs.place(), tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
    lab.Environment(folder).start()
    page = "import {launch} from './driver.mjs'; const b = await launch(process.argv[1]); await b.page(800, 600); console.log('open'); setInterval(() => { }, 1000);"
    print('begins', flush=True)
    done = programs.Together().run(['node', '--input-type=module', '-e', page, folder], float(sys.argv[3]), cwd=sys.argv[2])
    print('over', done.returncode, done.stdout.strip(), flush=True)
    sys.stdin.read()
'''


def running(family):
    """The names of the programs that still run, for example ['brave', 'node', 'python']."""
    found = []
    for pid in family.members():
        if handle := programs.kernel.OpenProcess(0x1000, False, pid):  # PROCESS_QUERY_LIMITED_INFORMATION
            name, size = ctypes.create_unicode_buffer(1024), wintypes.DWORD(1024)
            if programs.kernel.QueryFullProcessImageNameW(wintypes.HANDLE(handle), 0, name, ctypes.byref(size)):
                found.append(Path(name.value).stem.lower())
            programs.kernel.CloseHandle(handle)
    return sorted(found)


def browsers(names):
    return [name for name in names if name in ('brave', 'chrome', 'msedge')]


@unittest.skipUnless(programs.WINDOWS and browser(), 'needs Windows, Node 22 and Brave, Chrome or Edge')
class EndTest(unittest.TestCase):
    def begin(self, seconds):
        family = programs.Together()
        self.addCleanup(family.end)
        test = subprocess.Popen([sys.executable, '-B', '-X', 'utf8', '-c', TEST, str(HERE), str(FLOWS.parent), str(seconds)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.addCleanup(test.communicate)
        self.addCleanup(test.kill)
        family.add(test)
        self.assertEqual(test.stdout.readline(), 'begins\n')
        return family, test

    def until(self, wanted, family, what, seconds=30):
        deadline = time.monotonic() + seconds
        while not wanted(names := running(family)):
            self.assertLess(time.monotonic(), deadline, f'{what}, but these run: {names}')
            time.sleep(.05)

    def test_nothing_stays_of_a_test_that_was_killed(self):
        family, test = self.begin(200)
        self.until(lambda names: 'node' in names and names.count(PYTHON) >= 3 and len(browsers(names)) >= 3, family, 'the test, its two services, node and a browser')
        test.kill()  # This one alone, and nothing tells the others.
        self.until(lambda names: not names, family, 'all of them end')

    def test_nothing_stays_of_a_flow_that_takes_too_long(self):
        family, test = self.begin(6)
        self.assertRegex(test.stdout.readline(), '^over 1 ')
        names = running(family)
        self.assertEqual((names.count('node'), browsers(names)), (0, []), 'the browser is gone before the next one may start')
        self.assertGreaterEqual(names.count(PYTHON), 3, 'and the test goes on')


@unittest.skipUnless(programs.WINDOWS, 'needs Windows')
class EvenTest(unittest.TestCase):
    def test_what_gives_way_to_all_others_gets_the_priority_of_the_test(self):
        kernel = programs.kernel
        code = 'import ctypes, sys; k = ctypes.WinDLL("kernel32"); k.GetCurrentThread.restype = ctypes.c_void_p; print(k.SetThreadPriority(ctypes.c_void_p(k.GetCurrentThread()), 0x10000), flush=True); sys.stdin.read()'  # THREAD_MODE_BACKGROUND_BEGIN
        for what, flags in ('a thread', 0), ('a program', subprocess.IDLE_PRIORITY_CLASS):
            with self.subTest(what):
                family = programs.Together()
                self.addCleanup(family.end)
                slow = subprocess.Popen([sys.executable, '-B', '-c', code], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, creationflags=flags)
                self.addCleanup(slow.communicate)
                self.addCleanup(slow.kill)
                family.add(slow)
                self.assertEqual(slow.stdout.readline(), '1\n')
                family.even()
                self.assertEqual(kernel.GetPriorityClass(int(slow._handle)), kernel.GetPriorityClass(kernel.GetCurrentProcess()))
                self.assertEqual(programs.hurry(family.members(), 0, 4), 0, 'none of its threads is slow any more')


class FolderTest(unittest.TestCase):
    def test_what_still_ends_by_itself_has_the_time_for_it(self):
        family, code = programs.Together(), 'import sys, time; time.sleep(1); open(sys.argv[1], "w").write("closed")'
        with tempfile.TemporaryDirectory() as folder:
            note = Path(folder, 'note')
            done = family.run([sys.executable, '-B', '-c', 'import subprocess, sys; subprocess.Popen([sys.executable, "-B", "-c", *sys.argv[1:]], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)', code, str(note)], timeout=20, stay=True)
            self.assertEqual((done.returncode, note.exists()), (0, False))
            family.leave(20)
            self.assertEqual(note.read_text(), 'closed')

    def test_the_folder_of_a_run_goes_as_soon_as_nobody_holds_it(self):
        code = 'import sys, time; file = open(sys.argv[1], "w"); print("held", flush=True); time.sleep(1.5)'
        with programs.own_folder(programs.Together()) as folder:
            Path(folder, 'browser').mkdir()
            other = subprocess.Popen([sys.executable, '-B', '-c', code, str(Path(folder, 'browser', 'Cookies'))], stdout=subprocess.PIPE, text=True)
            self.addCleanup(other.communicate)
            self.assertEqual(other.stdout.readline(), 'held\n')
        self.assertFalse(Path(folder).exists())

    @unittest.skipUnless(programs.WINDOWS, 'elsewhere a file that is open can be deleted')
    def test_a_folder_that_is_held_for_good_does_not_hold_the_test(self):
        with contextlib.redirect_stderr(io.StringIO()) as said, programs.own_folder(programs.Together(), seconds=.5) as folder:
            held = open(Path(folder, 'held'), 'w')
        held.close()
        shutil.rmtree(folder)
        self.assertIn(folder, said.getvalue())


class PlaceTest(unittest.TestCase):
    def test_a_place_is_free_again_when_its_test_was_killed(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.dict(os.environ, NOCTQ_TEST_BROWSERS='2', NOCTQ_TEST_PLACED=''):
            code = 'import sys, pathlib; sys.path.insert(0, sys.argv[1]); import programs\nwith programs.place(2, pathlib.Path(sys.argv[2])): print("held", flush=True); sys.stdin.read()'
            other = subprocess.Popen([sys.executable, '-B', '-c', code, str(HERE), folder], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
            self.addCleanup(other.communicate)
            self.addCleanup(other.kill)
            self.assertEqual(other.stdout.readline(), 'held\n')
            self.assertEqual([programs._lock(Path(folder) / str(n)) for n in range(2)], [None, None])
            other.kill()
            other.wait()
            with programs.place(3, Path(folder)):  # Never more than there are.
                self.assertIsNone(programs._lock(Path(folder) / '1'))
            for n in range(2):
                programs._lock(Path(folder) / str(n)).close()

    def test_who_is_stopped_does_not_wait_for_a_place(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.dict(os.environ, NOCTQ_TEST_BROWSERS='1', NOCTQ_TEST_PLACED=''):
            with programs.place(1, Path(folder)):
                with self.assertRaises(InterruptedError), programs.place(1, Path(folder), stopped=lambda: True):
                    self.fail('there was no place')
            with programs.place(1, Path(folder), stopped=lambda: True) as waited:
                self.assertLess(waited, 5)

    def test_the_number_of_places_changes_for_everyone(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.dict(os.environ, NOCTQ_TEST_BROWSERS='', NOCTQ_TEST_PLACED=''):
            place, room = Path(folder), Path(folder) / 'room'
            self.assertGreaterEqual(programs.room(place), 4)
            room.write_text('1')
            with programs.place(1, place):
                self.assertEqual(programs.room(place), 1)
                threading.Timer(.4, room.write_text, ['2']).start()
                with programs.place(1, place) as waited:  # It waits already when a second place appears.
                    self.assertGreater(waited, .2)

    def test_who_has_a_place_does_not_wait_for_another(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.dict(os.environ, NOCTQ_TEST_BROWSERS='1', NOCTQ_TEST_PLACED=''):
            with programs.place(1, Path(folder)), mock.patch.dict(os.environ, NOCTQ_TEST_PLACED='1'), programs.place(1, Path(folder)) as waited:
                self.assertEqual(waited, 0)


if __name__ == '__main__':
    unittest.main()
