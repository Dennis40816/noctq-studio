"""Update-NoctQ.ps1 with a repository on this disk. Nothing is downloaded, and nothing is started."""
import http.server
import json
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RESTART = "if(Test-Path (Join-Path $PSScriptRoot 'busy')){{throw 'A job is running. Nothing was stopped.'}}\nWrite-Output 'restarted {}'\n"


@unittest.skipUnless(sys.platform == 'win32' and shutil.which('git'), 'needs Windows and Git')
class Update(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix='更新 a ', ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        self.repo, self.live = Path(folder.name) / 'repo', Path(folder.name) / 'live 版'
        self.git('init', '-q', '-b', 'main', str(self.repo), at=Path(folder.name))
        for name in ('.gitattributes', '.gitignore', 'Update-NoctQ.ps1'):
            shutil.copy(ROOT / name, self.repo)
        self.commit('第一版', a='one', 舊的='old')
        shutil.copytree(self.repo, self.live, ignore=shutil.ignore_patterns('.git'))  # As a .zip has it.
        self.mine = {'noctq.local.json': json.dumps({'board_port': 9}), 'styles/水彩/畫風.json': 'mine', 'app/a.sqlite3': 'mine'}
        for name, text in self.mine.items():
            (self.live / name).parent.mkdir(parents=True, exist_ok=True)
            (self.live / name).write_text(text, 'utf-8')

    def git(self, *words, at=None):
        subprocess.run(['git', '-C', str(at or self.repo), '-c', 'user.name=t', '-c', 'user.email=t@t', *words], capture_output=True, check=True)

    def commit(self, name, **files):
        shutil.rmtree(self.repo / 'app', ignore_errors=True)
        (self.repo / 'app').mkdir()
        for file, text in files.items():
            (self.repo / 'app' / f'{file}.py').write_text(text + '\n', 'utf-8')
        (self.repo / 'Restart-NoctQ.ps1').write_text(RESTART.format(name), 'utf-8-sig')
        self.git('add', '-A')
        self.git('commit', '-qm', name)

    def update(self, *words, code=0, shell='powershell'):
        done = subprocess.run([shutil.which(shell) or 'powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', str(self.live / 'Update-NoctQ.ps1'), '-From', str(self.repo), *words],
                              capture_output=True, timeout=60)
        said = (done.stdout + done.stderr).decode('utf-8', 'replace')
        self.assertEqual(done.returncode, code, said)
        for name, text in self.mine.items():
            self.assertEqual((self.live / name).read_text('utf-8'), text, name)
        return said

    def program(self):
        return {p.stem: p.read_text('utf-8').strip() for p in (self.live / 'app').glob('*.py')}

    def board(self, said):
        """A workbench that answers this. said: {path: answer}, and it may change later."""
        class Board(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                answer = said.get(urllib.parse.unquote(self.path))
                self.send_response(404 if answer is None else 200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.end_headers()
                self.wfile.write(json.dumps(answer, ensure_ascii=False).encode())

            log_message = lambda *_: None
        server = http.server.HTTPServer(('127.0.0.1', 0), Board)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.mine['noctq.local.json'] = json.dumps({'board_port': server.server_port})
        (self.live / 'noctq.local.json').write_text(self.mine['noctq.local.json'], 'utf-8')

    def test_there_and_back(self):
        old, new = self.program(), {'a': 'two', 'new': 'new'}
        self.commit('第二版', **new)
        self.assertIn('第二版', self.update('-Check'))
        self.assertEqual(self.program(), old)
        (self.live / 'busy').touch()
        self.assertIn('The version was not changed', self.update(code=1))
        self.assertEqual(self.program(), old, 'the program that still runs fits its files')
        (self.live / 'busy').unlink()
        self.assertIn('restarted 第二版', self.update())
        self.assertEqual(self.program(), new)
        self.assertIn('Already at', self.update())
        self.assertIn('restarted 第一版', self.update('-Back', shell='pwsh'))
        self.assertEqual(self.program(), old)

    def test_a_version_that_does_not_start_can_be_left(self):
        self.commit('第二版', a='two')
        (self.repo / 'Restart-NoctQ.ps1').write_text("throw 'It does not start.'", 'utf-8-sig')
        self.git('commit', '-qam', '壞的')
        old = self.program()
        self.assertIn('Update-NoctQ.ps1 -Back', self.update(code=1))
        self.assertIn('restarted 第一版', self.update('-Back'))
        self.assertEqual(self.program(), old)

    def test_what_somebody_changed_is_kept(self):
        (self.live / 'app/a.py').write_text('mine too', 'utf-8')
        self.commit('第二版', a='two')
        self.assertIn('app/a.py', self.update('-Check'))
        self.update()
        self.assertEqual(self.program()['a'], 'two')
        self.assertEqual([p.read_text('utf-8') for p in self.live.glob('cache/changed-*/app/a.py')], ['mine too'])

    def test_a_job_is_asked_for_before_any_file_changes(self):
        self.board({'/health': {'busy': True}})
        old = self.program()
        self.commit('第二版', a='two')
        self.assertIn('Nothing was changed', self.update(code=1))
        self.assertEqual(self.program(), old)

    def test_only_a_style_that_learns_goes_on_during_an_update(self):
        busy, said = {'busy': True, 'active': False, 'analyzing': False}, {}

        def older(phase, **more):  # It does not say yet what a restart would cut off.
            return {'/health': {**busy, **more}, '/api/training': {'running': '水彩 a'}, '/api/training/水彩 a': {'run': {'step': 'train', 'phase': phase}}}
        self.board(said)
        old = self.program()
        self.commit('第二版', a='two')
        for answers in ({'/health': {**busy, 'working': True, 'training': 'train'}}, {'/health': {**busy, 'working': False, 'training': 'try'}},
                        older('try'), older(None), older('train', active=True), {'/health': busy, '/api/training': {'running': None}}):
            with self.subTest(answers):
                said.clear()
                said.update(answers)
                self.assertIn('Nothing was changed', self.update(code=1))
                self.assertEqual(self.program(), old)
        for n, answers in enumerate(({'/health': {**busy, 'working': False, 'training': 'train'}}, older('train'))):
            with self.subTest(answers):
                said.clear()
                said.update(answers)
                self.commit(f'之後 {n}', a=str(n))
                self.assertIn(f'restarted 之後 {n}', self.update())
                self.assertEqual(self.program()['a'], str(n))

    def test_both_scripts_ask_in_the_same_way(self):
        """The update asks before it has the new files, so it cannot use a function from another one."""
        asked = [(ROOT / name).read_text('utf-8').partition('function Test-Busy')[2].partition('\n}')[0] for name in ('Update-NoctQ.ps1', 'Restart-NoctQ.ps1')]
        self.assertTrue(asked[0])
        self.assertEqual(*asked)


if __name__ == '__main__':
    unittest.main()
