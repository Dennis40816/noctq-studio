"""Nothing of a test stays when it ends, also when somebody kills it."""
import ctypes
import subprocess
import sys
import time
import unittest
from ctypes import wintypes
from pathlib import Path

import alone  # noqa: F401
import programs
from test_page import FLOWS, browser

HERE, PYTHON = Path(__file__).resolve().parent, Path(sys.executable).stem.lower()
# What a flow of the page starts: a workbench, its ComfyUI, node and a browser. Then nothing more happens.
TEST = '''import sys, tempfile
sys.path.insert(0, sys.argv[1])
import lab, programs
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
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


if __name__ == '__main__':
    unittest.main()
