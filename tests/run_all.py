"""Run every Python test in parallel processes. python tests/run_all.py [part of a test name ...]"""
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKERS = min(8, max(4, (os.cpu_count() or 4) // 2))  # The tests mostly wait, so four of them fit on a small machine.
LONG = ('page.PageTest.test_training', 'page.PageTest.test_trained', 'page.PageTest.test_redraw', 'page.PageTest.test_batch', 'board_flow', 'page.', 'train_style.TrainingPage')
SHARED = 4  # tests of one class reuse its services, so they travel in small groups. A class may set GROUP.


def names(suite):
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from names(item)
        else:
            yield item.id(), getattr(item, 'GROUP', SHARED)


def run(group):
    started = time.monotonic()
    done = subprocess.run([sys.executable, '-B', '-X', 'utf8', '-c',
                           'import sys,unittest;sys.path.insert(0,sys.argv[1]);unittest.main(module=None,argv=["t","--durations","3",*sys.argv[2:]])',
                           str(HERE), *group], capture_output=True, text=True, encoding='utf-8', errors='replace')
    return group, done.returncode, done.stderr + done.stdout, time.monotonic() - started


def split(groups):
    return [tests[i:i + size] for (_, size), tests in groups.items() for i in range(0, len(tests), size)]


def main():
    # Without the settings of this computer, a test gives the same answer here and in CI.
    with tempfile.TemporaryDirectory() as folder:
        plain = Path(folder) / 'settings.json'
        # Never the ComfyUI, the Ollama or the Tailscale that is in use, and never the queue for the graphics card that is in use.
        plain.write_text(json.dumps({'comfy_url': 'http://127.0.0.1:18298', 'ollama_url': 'http://127.0.0.1:18299', 'other_ollama_url': '', 'tailscale_exe': str(Path(folder) / 'no-tailscale.exe'), 'gpu_lease_dir': str(Path(folder) / 'lease')}), encoding='utf-8')
        os.environ['NOCTQ_CONFIG'] = str(plain)
        run_tests(sys.argv[1:])


def run_tests(wanted):
    sys.path.insert(0, str(HERE))
    groups = {}
    for name, size in names(unittest.defaultTestLoader.discover(str(HERE))):
        if not wanted or any(w in name for w in wanted):
            groups.setdefault((name.rsplit('.', 1)[0], size), []).append(name)
    parts = split(groups)
    # The longest first, or the last one of them runs alone at the end.
    parts.sort(key=lambda p: next((n for n, name in enumerate(LONG) if name in p[0]), len(LONG)))
    started, failed, count = time.monotonic(), 0, 0
    with ThreadPoolExecutor(WORKERS) as pool:
        for group, code, output, seconds in pool.map(run, parts):
            count += len(group)
            if seconds > 25:
                print(f'--- slow, {seconds:.0f} s\n' + output.partition('Slowest')[2], flush=True)
            if code:
                failed += 1
                print(f'--- failed after {seconds:.0f} s: {" ".join(group)}\n{output}', flush=True)
    print(f'{count} tests in {time.monotonic() - started:.0f} s, {failed} failed groups')
    sys.exit(bool(failed) or not count)


if __name__ == '__main__':
    main()
