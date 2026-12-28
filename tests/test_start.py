"""The start scripts, the test page for the phone and the commands that start along. Every service is a stand-in on a free port."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import alone  # noqa: E402, F401
from lab import _open, free_port  # noqa: E402
from programs import Together  # noqa: E402

SERVE = '''\
import http.server, json, os, socketserver, sys
from pathlib import Path


def serve(port, **said):
    class Page(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(json.dumps({'pid': os.getpid(), 'busy': False, **said}).encode())
        do_POST, log_message = do_GET, lambda *_: None
    socketserver.ThreadingTCPServer(('127.0.0.1', port), Page).serve_forever()


'''
BOARD = SERVE + '''\
here = Path(__file__).resolve().parent
if (here / 'broken').exists():
    sys.exit('KeyError: broken')
said = json.loads(Path(os.environ.get('NOCTQ_CONFIG') or here.parent / 'noctq.local.json').read_text('utf-8-sig'))
serve(said['board_port'], version=1, settings=said, names=[name for name in os.environ if name.startswith('NOCTQ_')])
'''
COMFY = SERVE + "serve(int(sys.argv[sys.argv.index('--port') + 1]))\n"
BOOT = SERVE + '''\
said = json.loads((Path(__file__).resolve().parents[1] / 'noctq.local.json').read_text('utf-8'))
serve(said['board_port'] if sys.argv[1] == 'board' else int(said['comfy_url'].rpartition(':')[2]), name=sys.argv[1])
'''
# What kept the preview running before tools/preview.py. This one takes a while until it starts the workbench.
OLD = '''\
import os, subprocess, sys, time
time.sleep(4)
subprocess.run([sys.executable, '-s', '-B', '-X', 'utf8', sys.argv[1]], env={**os.environ, 'NOCTQ_CONFIG': sys.argv[2]})
'''


@unittest.skipUnless(sys.platform == 'win32' and shutil.which('git'), 'needs Windows and Git')
class Start(unittest.TestCase):
    GROUP = 1  # Each has services of its own.
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix='測試 a ', ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        self.folder, self.programs, self.started = Path(folder.name).resolve(), Together(), []
        self.addCleanup(self.end)
        self.box, self.page = self.folder / 'box', free_port()
        self.board, self.comfy = free_port(), free_port()
        self.data = self.box / 'cache/live-data'
        for name in ('Start-Test.ps1', 'Service-Tools.ps1', 'app/noctq_config.py', 'app/noctq_supervise.py', 'tools/preview.py'):
            self.put(self.box / name, (ROOT / name).read_bytes())
        self.put(self.box / 'app/test_boot.py', BOOT)
        self.put(self.box / 'cache/live/app/noctq_board.py', BOARD)
        self.settings(self.box, sandbox={'enabled': True}, board_port=self.board, comfy_url=f'http://127.0.0.1:{self.comfy}', gpu_lease_dir='cache/gpu')
        (self.box / 'python_embeded').mkdir()
        for file in Path(sys.base_prefix).iterdir():  # Enough of a Python for the stand-ins.
            if file.suffix in ('.exe', '.dll', '.pyd', '.zip', '._pth'):
                shutil.copy(file, self.box / 'python_embeded')
        self.env = {**{key: value for key, value in os.environ.items() if not key.startswith('NOCTQ_')}, 'PYTHONHOME': sys.base_prefix}

    def put(self, path, content):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content if isinstance(content, bytes) else content.encode())

    def settings(self, folder, check=alone.own_ports, **said):
        self.put(folder / 'noctq.local.json', json.dumps(check({'ollama_url': f'http://127.0.0.1:{free_port()}', 'basalt_url': f'http://127.0.0.1:{free_port()}', 'other_ollama_url': '', 'ollama_autostart': False, **said})))

    def main(self, **said):
        """Beside it a folder like the one of every day, with all of its real scripts."""
        self.home, self.own = self.folder / 'main 版', free_port()
        for name in ('.gitignore', '.gitattributes', 'Start-NoctQ.ps1', 'Restart-NoctQ.ps1', 'Update-NoctQ.ps1', 'Service-Tools.ps1', *(f'app/noctq_{part}.py' for part in ('config', 'setup', 'start_with', 'supervise'))):
            self.put(self.home / name, (ROOT / name).read_bytes())
        self.put(self.home / 'app/noctq_basalt.py', '')
        self.put(self.home / 'app/noctq_board.py', BOARD)
        self.put(self.home / 'comfy/main.py', COMFY)
        self.settings(self.home, python=sys.executable, board_port=self.own, comfy_url=f'http://127.0.0.1:{free_port()}', comfy_dir='comfy', **said)

    def program(self, *command, env=None):
        process = subprocess.Popen(command, env=env or self.env, stdin=subprocess.DEVNULL, stdout=self.said, stderr=self.said, creationflags=subprocess.CREATE_NO_WINDOW)
        self.programs.add(process)
        self.started.append(process)
        return process

    def end(self):
        self.programs.end()
        for process in self.started:
            process.wait()

    def script(self, file, *words, code=0, shell='powershell', env=None):
        with tempfile.TemporaryFile() as self.said:  # Not a pipe, because the services would keep it open.
            ended = self.program(shutil.which(shell) or 'powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', str(file), *words, env=env).wait(240)
            self.said.seek(0)
            said = self.said.read()
        said = said.decode('utf-8', 'replace')
        self.assertEqual(ended, code, said)
        return said

    def preview(self, *words, **how):
        return self.script(self.box / 'Start-Test.ps1', '-Preview', '--port', str(self.page), *words, **how)

    def ask(self, port):
        try:
            with _open(f'http://127.0.0.1:{port}/health', timeout=20) as reply:
                return json.load(reply)
        except OSError:
            return None

    def until(self, what, seconds=60):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            if found := what():
                return found
            time.sleep(.2)
        self.fail('\n'.join(f'{file}\n{file.read_text("utf-8", "replace")}' for file in (*self.folder.rglob('*.log'),)))

    def test_the_preview_and_its_comfyui_start_and_nothing_else(self):
        said = self.preview()
        self.assertIn(f'Ready: preview on {self.page}', said)
        first = self.ask(self.page)
        self.assertEqual({key: first['settings'][key] for key in ('environment', 'label', 'board_port', 'data_dir', 'comfy_dir', 'gpu_lease_dir', 'backup_dir')},
                         {'environment': 'preview', 'label': '測試版', 'board_port': self.page, 'data_dir': str(self.data / 'data'), 'comfy_dir': str(self.box / 'ComfyUI'), 'gpu_lease_dir': str(self.box / 'cache/gpu'), 'backup_dir': ''})
        self.assertTrue((self.data / 'data').is_dir())
        self.assertEqual((first['names'], self.ask(self.board)), (['NOCTQ_CONFIG'], None), 'the workbench of the test environment stays off')
        comfy = self.ask(self.comfy)
        self.assertEqual(comfy['name'], 'comfy')
        said = self.preview(shell='pwsh')
        self.assertEqual((said.count('Already running'), self.ask(self.page)['pid'], self.ask(self.comfy)['pid']), (2, first['pid'], comfy['pid']), said)
        subprocess.run(['taskkill', '/F', '/PID', str(first['pid'])], capture_output=True, check=True)
        self.assertNotEqual(self.until(lambda: self.ask(self.page))['pid'], first['pid'], 'it starts again when it ends')
        (self.data / 'stop').touch()
        log = self.box / 'logs/preview.out.log'
        self.until(lambda: 'stopped, because' in log.read_text('utf-8'))
        self.assertIsNone(self.ask(self.page))
        self.assertIn('stays off', self.preview())
        self.assertEqual((self.ask(self.page), self.ask(self.comfy)['pid']), (None, comfy['pid']))
        (self.data / 'stop').unlink()
        self.assertIn('Ready: preview', self.preview())

    def test_without_the_switch_the_test_environment_starts(self):
        script = self.box / 'Start-Test.ps1'
        self.script(script)
        first = self.until(lambda: self.ask(self.board)), self.until(lambda: self.ask(self.comfy))
        self.assertEqual([one['name'] for one in first], ['board', 'comfy'])
        said = self.script(script, shell='pwsh')
        self.assertEqual((said.count('Already running'), self.ask(self.board), self.ask(self.comfy)), (2, *first), said)
        self.assertFalse(self.data.exists())

    def test_a_preview_that_the_old_script_started_is_kept(self):
        self.put(self.data / 'run.py', OLD)
        self.put(self.data / 'settings.json', json.dumps({'board_port': self.page}))
        with tempfile.TemporaryFile() as self.said:
            self.program(str(self.box / 'python_embeded/python.exe'), '-s', '-B', '-u', (self.data / 'run.py').as_posix(), str(self.box / 'cache/live/app/noctq_board.py'), str(self.data / 'settings.json'))
        for shell in ('powershell', 'pwsh'):  # The first one comes before the port is open.
            said = self.preview(shell=shell)
            self.assertIn(f'Already running preview {self.page}', said)
        self.assertEqual(self.ask(self.page)['settings'], {'board_port': self.page})
        self.assertFalse((self.box / 'logs/preview.out.log').exists())

    def test_another_program_at_the_port_is_left_alone(self):
        self.put(self.folder / 'other.py', COMFY)
        with tempfile.TemporaryFile() as self.said:
            self.program(sys.executable, str(self.folder / 'other.py'), '--port', str(self.page))
        there = self.until(lambda: self.ask(self.page))
        self.assertIn(f'Occupied port {self.page}', self.preview(code=1))
        self.assertEqual(self.ask(self.page), there)

    def test_a_preview_that_does_not_stay_up_says_why(self):
        self.put(self.box / 'cache/live/app/broken', '')
        said = self.preview(code=1)
        self.assertIn('does not stay up', said)
        self.assertIn('KeyError: broken', said)
        self.assertEqual((self.data / 'board.log').read_text('utf-8').count('KeyError: broken'), 3)

    def test_the_preview_never_uses_a_port_of_the_main_copy(self):
        def shown(*words):  # It only tells what it would do, and connects to nothing.
            done = subprocess.run([sys.executable, '-s', '-B', '-X', 'utf8', str(self.box / 'tools/preview.py'), '--show', *words], env=self.env, capture_output=True, timeout=60)
            return done.returncode, done.stdout.decode('ascii'), done.stderr.decode('utf-8').strip()
        code, said, _ = shown()
        self.assertEqual((code, json.loads(said)), (0, {'folder': str(self.box), 'code': str(self.box / 'cache/live'), 'data': str(self.data), 'label': '測試版', 'board': str(self.box / 'cache/live/app/noctq_board.py'),
                                                        'stop': str(self.data / 'stop'), 'port': 18213, 'stopped': False}))
        self.assertEqual(shown('--port', '18189'), (1, '', '--port is a port of the main copy. The preview needs another one.'))
        for key, said in (('comfy_url', {'comfy_url': 'http://127.0.0.1:18188'}), ('ollama_url', {'ollama_url': 'http://127.0.0.1:18190'}), ('basalt_url', {'basalt_url': 'http://127.0.0.1:18191'})):
            with self.subTest(key):
                self.settings(self.box, check=dict, **{'comfy_url': f'http://127.0.0.1:{self.comfy}', **said})
                self.assertEqual(shown(), (1, '', f'{key} is a port of the main copy. The preview needs another one.'))
        for missing in ({'comfy_url': f'http://127.0.0.1:{self.comfy}'}, {'ollama_url': f'http://127.0.0.1:{self.comfy}'}):
            self.put(self.box / 'noctq.local.json', json.dumps(missing))
            self.assertIn('is a port of the main copy', shown()[2], 'an address that is not there is the one of the main copy')
        self.assertFalse(self.data.exists())

    def test_the_main_copy_starts_the_preview_along_and_never_disturbs_it(self):
        seen = self.folder / 'seen.txt'
        along = [f"& '{self.box / 'Start-Test.ps1'}' -Preview --port {self.page}", f"$pid, $PWD.Path, @(Get-ChildItem Env:NOCTQ_*).Count | Set-Content -Encoding utf8 '{seen}'; Start-Sleep 600",
                 "& 'Z:\\gone\\Start-Test.ps1' -Preview", "throw '不行'"]
        self.main(start_with=along)
        code, version = self.folder / 'repo', self.home / 'app/noctq_board.py'
        shutil.copytree(self.home, code, ignore=shutil.ignore_patterns('noctq.local.json', 'comfy'))
        for words in (('init', '-q', '-b', 'main'), ('add', '-A'), ('commit', '-qm', 'one')):
            self.git(code, *words)
        self.put(code / 'app/noctq_board.py', BOARD.replace('version=1', 'version=2'))
        self.git(code, 'commit', '-qam', 'two')

        with_5 = {**self.env, 'PATH': os.pathsep.join(part for part in self.env['PATH'].split(os.pathsep) if not (Path(part) / 'pwsh.exe').is_file()), 'NOCTQ_DRIVES': ''}
        said = self.script(self.home / 'Start-NoctQ.ps1', '-NoBrowser', env=with_5)
        first = self.ask(self.own)
        self.assertEqual((first['version'], said.count('Started: '), said.count('Starting along: ')), (1, 2, 3), said)
        self.assertIn('was not found', said)
        page = self.until(lambda: self.ask(self.page))
        test = self.ask(self.comfy)
        logs = [self.home / f'logs/start-with-{n}.log' for n in range(1, 5)]
        said = [self.until(lambda: log.is_file() and 'ended with' in log.read_text('utf-8') and log.read_text('utf-8')) for log in (logs[0], logs[2], logs[3])]
        self.assertIn(f'Ready: preview on {self.page}', said[0])
        self.assertIn('ended with 0', said[0])
        self.assertIn('不行', said[2])
        self.assertNotIn('ended with 0', said[1] + said[2])
        sleeper, place, names = self.until(lambda: seen.is_file() and seen.read_text('utf-8-sig').split('\n')[:3])
        self.assertEqual((Path(place), names, 'ended' in logs[1].read_text('utf-8')), (self.home, '0', False), 'nobody waits for this one')
        subprocess.run(['taskkill', '/F', '/PID', sleeper], capture_output=True)

        said = self.script(self.home / 'Restart-NoctQ.ps1', shell='pwsh')
        second = self.ask(self.own)
        self.assertNotEqual(second['pid'], first['pid'], said)
        self.until(lambda: logs[0].read_text('utf-8').count('Already running') == 2)
        said = self.script(self.home / 'Update-NoctQ.ps1', '-From', str(code))
        self.assertEqual((self.ask(self.own)['version'], 'was not found' in said), (2, True), said)
        self.until(lambda: logs[0].read_text('utf-8').count('Already running') == 4)
        self.script(self.home / 'Restart-NoctQ.ps1', '-Stop')
        self.assertIsNone(self.ask(self.own))
        self.assertEqual((self.ask(self.page), self.ask(self.comfy)), (page, test), 'the same two all the time')

    def git(self, at, *words):
        subprocess.run(['git', '-C', str(at), '-c', 'user.name=t', '-c', 'user.email=t@t', *words], capture_output=True, check=True)

    def test_a_command_is_added_and_taken_out_without_touching_the_rest(self):
        self.main()
        file, script = self.home / 'noctq.local.json', self.home / 'Start-NoctQ.ps1'
        before = ('\ufeff{ "_note": "手寫的",\r\n  "label": "",\r\n  "comfy_args": ["--lowvram",   "1"],\r\n  "python": %s, "board_port": %d}\r\n' % (json.dumps(sys.executable), self.own)).encode()
        file.write_bytes(before)
        commands = [f"& '{self.box / 'Start-Test.ps1'}' -Preview", f'& "{self.box / "Start-Test.ps1"}" -Preview']
        lines = [json.dumps(command, ensure_ascii=False) for command in commands]
        for shell, command in zip(('powershell', 'pwsh'), commands):
            said = self.script(script, '-With', command, shell=shell)
            self.assertNotIn('will not start', said)
            self.assertIn('已加入', said)
        self.assertEqual(file.read_bytes().decode(), before.decode().replace('}', ',\r\n  "start_with": [\r\n    %s,\r\n    %s\r\n  ]}' % (*lines,)))
        self.assertEqual(sorted(kept.stat().st_size for kept in self.home.glob('*.bak'))[0], len(before))
        self.assertIn('已經有', self.script(script, '-With', commands[0].upper()))
        self.assertIn(commands[1], self.script(script, '-Without', 'no such', code=1))
        self.assertEqual(len([*self.home.glob('*.bak')]), 2, 'nothing was written')
        for command in commands:
            self.script(script, '-Without', command)
        self.assertEqual(file.read_bytes(), before)
        self.assertIn('was not found', self.script(script, '-With', 'Z:\\my folder\\a.ps1'))
        self.assertIsNone(self.ask(self.own), 'none of this starts anything')


if __name__ == '__main__':
    unittest.main()
