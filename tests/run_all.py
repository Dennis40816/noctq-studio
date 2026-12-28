"""Run every Python test in parallel processes. python tests/run_all.py [part of a test name ...]

It first says which folder and branch it tests. A group that fails runs once more by itself at the end, so a busy computer can be told from a broken program."""
import contextlib
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import alone  # noqa: E402
from programs import Together, place as browser_place  # noqa: E402
WORKERS = min(8, max(4, (os.cpu_count() or 4) // 2))  # The tests mostly wait, so four of them fit on a small machine.
LONG = ('page.PageTest.test_training', 'page.PageTest.test_trained', 'page.PageTest.test_redraw', 'page.PageTest.test_batch', 'board_flow', 'page.', 'train_style.TrainingPage')
AGAIN = 6  # With more failed groups than that, the program is broken and not the computer busy.
PATIENCE = 120  # No new second try after so many seconds of them. CI ends after ten minutes, and its summary with it.
SHARED = 4  # tests of one class reuse its services, so they travel in small groups. A class may set GROUP.


def names(suite):
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from names(item)
        else:
            yield item.id(), getattr(item, 'GROUP', SHARED)


class Turns:
    """Who may work now. A group that has its browser goes before the others, and one that still waits for a browser keeps nobody from working."""

    def __init__(self, count):
        self.free, self.first, self.changed, self.over = count, 0, threading.Condition(), threading.Event()

    @contextlib.contextmanager
    def one(self, first=False):
        with self.changed:
            self.first += first
            self.changed.wait_for(lambda: self.free and (first or not self.first))
            self.first -= first
            self.free -= 1
            self.changed.notify_all()
        try:
            yield
        finally:
            with self.changed:
                self.free += 1
                self.changed.notify_all()


def browsers(group):
    """How many browsers the tests of this group open at once."""
    where, _, name = group[0].rpartition('.test_')
    if where != 'test_page.PageTest':
        return 0
    from test_page import PageTest
    return PageTest.BROWSERS.get(name, 1)


def work(workers, turns, group):
    if count := browsers(group):
        with browser_place(count, stopped=turns.over.is_set), turns.one(first=True):
            return run(workers, group, NOCTQ_TEST_PLACED='1')
    with turns.one():
        return run(workers, group)


def run(workers, group, **more):
    started = time.monotonic()
    with subprocess.Popen([sys.executable, '-B', '-X', 'utf8', '-c',
                           'import sys,unittest;sys.path.insert(0,sys.argv[1]);unittest.main(module=None,argv=["t","--durations","3",*sys.argv[2:]])',
                           str(HERE), *group], env={**os.environ, **more}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace') as process:
        workers.add(process)
        output = process.communicate()[0]
    waited = sum(map(int, re.findall(r'^waited (\d+) s for a browser$', output, re.M)))  # Other tests of this computer had them all.
    return group, process.returncode, output, time.monotonic() - started - waited


def place():
    def git(*words):
        try:
            return subprocess.run(['git', '-C', str(HERE.parent), *words], capture_output=True, text=True, encoding='utf-8', errors='replace').stdout.strip()
        except OSError:  # Only this line needs Git.
            return ''
    said, branch = git('log', '-1', '--format=%h %s', '--decorate=no'), git('branch', '--show-current')
    return f'tests of {HERE.parent.as_posix()} [{branch or "no branch"}] at {said[:80] or "no commit"}'


def split(groups):
    return [tests[i:i + size] for (_, size), tests in groups.items() for i in range(0, len(tests), size)]


def main():
    sys.stdout.reconfigure(errors='backslashreplace')  # A sign in the title of a commit must not end the run.
    Together().add()  # The workers end with this process, also when it is killed.
    with tempfile.TemporaryDirectory() as folder:
        alone.settle(folder)
        run_tests(sys.argv[1:])


def run_tests(wanted):
    groups = {}
    for name, size in names(unittest.defaultTestLoader.discover(str(HERE))):
        if not wanted or any(w in name for w in wanted):
            groups.setdefault((name.rsplit('.', 1)[0], size), []).append(name)
    parts = split(groups)
    # The longest first, or the last one of them runs alone at the end.
    parts.sort(key=lambda p: next((n for n, name in enumerate(LONG) if name in p[0]), len(LONG)))
    print(place(), flush=True)
    started, failed, count, workers = time.monotonic(), [], 0, Together()
    turns, flows = Turns(WORKERS), [part for part in parts if browsers(part)]
    others = [part for part in parts if not browsers(part)]
    with ThreadPoolExecutor(WORKERS) as pool, ThreadPoolExecutor(WORKERS) as waiting:
        try:
            for future in [waiting.submit(work, workers, turns, part) for part in flows] + [pool.submit(work, workers, turns, part) for part in others]:
                while not future.done():
                    time.sleep(.1)  # On Windows Ctrl+C reaches a sleep, but not the wait for a result.
                group, code, output, seconds = future.result()
                count += len(group)
                if seconds > 25:
                    print(f'--- slow, {seconds:.0f} s\n' + output.partition('Slowest')[2], flush=True)
                if code:
                    failed.append(group)
                    print(f'--- failed after {seconds:.0f} s: {" ".join(group)}\n{output}', flush=True)
        except KeyboardInterrupt:
            turns.over.set()
            for each in (pool, waiting):
                each.shutdown(wait=False, cancel_futures=True)
            workers.end()
            sys.exit('stopped, and nothing of it runs any more')
    unsteady, again = [], time.monotonic()
    for group in list(failed) if len(failed) <= AGAIN else ():
        if time.monotonic() - again > PATIENCE:
            print(f'--- not tried again, because the second tries took too long: {" ".join(group)}', flush=True)
            continue
        _, code, output, seconds = run(workers, group)
        if code:
            print(f'--- failed again, alone, after {seconds:.0f} s: {" ".join(group)}\n{output}', flush=True)
        else:
            failed.remove(group)
            unsteady.append(group)
    print(f'{count} tests in {time.monotonic() - started:.0f} s, {len(failed)} failed groups' + (f', {len(unsteady)} unsteady' if unsteady else ''))
    for group in unsteady:
        print(f'UNSTEADY, it failed among the others and passed alone: {" ".join(group)}')
        if os.environ.get('GITHUB_ACTIONS'):  # Nobody reads the log of a green run.
            print(f'::warning title=Unsteady test::{" ".join(group)}')
    sys.exit(bool(failed) or not count)


if __name__ == '__main__':
    main()
