"""Run every Python test in parallel processes. python tests/run_all.py [part of a test name ...] [2/6]

2/6 takes the second of six shares. All of them together are the whole run, for a run that may be ended between two of them (tools/measure.py).

It first says which folder and branch it tests. A group that fails runs once more by itself at the end, so a busy computer can be told from a broken program."""
import os
import re
import subprocess
import sys
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import alone  # noqa: E402
from programs import Together  # noqa: E402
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


def run(workers, group):
    started = time.monotonic()
    with subprocess.Popen([sys.executable, '-B', '-X', 'utf8', '-c',
                           'import sys,unittest;sys.path.insert(0,sys.argv[1]);unittest.main(module=None,argv=["t","--durations","3",*sys.argv[2:]])',
                           str(HERE), *group], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace') as process:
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


def shared(parts, share):
    """Every sixth group for 2/6, counted from the second. The long ones stand first, so each share gets some of them."""
    part, of = map(int, share.split('/'))
    if not 1 <= part <= of:
        sys.exit(f'{share} is no share. The first of six is 1/6.')
    return parts[part - 1::of]


def split(groups):
    return [tests[i:i + size] for (_, size), tests in groups.items() for i in range(0, len(tests), size)]


def main():
    sys.stdout.reconfigure(errors='backslashreplace')  # A sign in the title of a commit must not end the run.
    Together().add()  # The workers end with this process, also when it is killed.
    with tempfile.TemporaryDirectory() as folder:
        alone.settle(folder)
        run_tests(sys.argv[1:])


def run_tests(wanted):
    share = next((w for w in wanted if re.fullmatch(r'\d+/\d+', w)), None)
    wanted, groups = [w for w in wanted if w != share], {}
    for name, size in names(unittest.defaultTestLoader.discover(str(HERE))):
        if not wanted or any(w in name for w in wanted):
            groups.setdefault((name.rsplit('.', 1)[0], size), []).append(name)
    parts = split(groups)
    # The longest first, or the last one of them runs alone at the end.
    parts.sort(key=lambda p: next((n for n, name in enumerate(LONG) if name in p[0]), len(LONG)))
    print(place(), flush=True)
    started, failed, count, workers = time.monotonic(), [], 0, Together()
    with ThreadPoolExecutor(WORKERS) as pool:
        try:
            for future in [pool.submit(run, workers, part) for part in parts]:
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
            pool.shutdown(wait=False, cancel_futures=True)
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
