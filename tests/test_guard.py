"""The hooks for agents: what they stop, what they leave alone, and that a broken one holds up nobody. A small repository stands for the real one."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'tools')]
import alone  # noqa: E402, F401
import guard  # noqa: E402
import open_lines  # noqa: E402

SECRET = 'the sealed words'
LOCKED = ''.join(f'open line {n}\n' for n in range(1, 21)) + f'# OWNER-LOCK BEGIN\nRULE = "{SECRET}"\nMORE = 1\n# OWNER-LOCK END\n' + ''.join(f'def later_{n}(): pass\n' for n in range(1, 21))


@unittest.skipUnless(shutil.which('git'), 'needs Git')
class Guard(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory(prefix='noctq guard ', ignore_cleanup_errors=True)
        cls.addClassCleanup(folder.cleanup)
        cls.main = Path(folder.name).resolve() / 'copy'
        cls.work = cls.main / 'cache/wt-work'
        cls.main.mkdir()
        cls.git(cls.main, 'init', '-q', '-b', 'main')
        for name, text in (('app/noctq_board.py', 'import json\n'), ('app/noctq_expand.py', LOCKED), ('app/noctq_prompt.py', LOCKED), ('app/other.py', 'one = 1\n'),
                           ('board_ui/board.js', '// page\n'), ('docs/GUIDE.md', '# Guide\n'), ('tests/run_all.py', ''), ('tools/scan_private.py', '# noctq_scanned\n'), ('.gitignore', '/cache/\n')):
            cls.put(cls.main / name, text)
        cls.save(cls.main, 'Start')
        cls.put(cls.main / 'app/other.py', 'one = 2\n')
        cls.old = cls.save(cls.main, 'Claude do not read this commit')
        cls.put(cls.main / 'app/other.py', 'one = 3\n')
        cls.fork = cls.save(cls.main, 'Go on')
        cls.git(cls.main, 'worktree', 'add', '-q', '-b', 'work', str(cls.work))
        cls.put(cls.main / 'app/other.py', 'one = 4\n')
        cls.closed = cls.save(cls.main, 'Claude do not read this commit forever')
        cls.put(cls.work / 'app/more.py', 'two = 2\n')
        cls.first = cls.save(cls.work, 'More')
        cls.put(cls.work / 'app/more.py', 'two = 3\n')
        cls.save(cls.work, 'Even more')
        patch = mock.patch.object(guard, 'WORKED_ON', (cls.old,))
        patch.start()
        cls.addClassCleanup(patch.stop)
        env = mock.patch.dict(os.environ)
        env.start()
        cls.addClassCleanup(env.stop)
        os.environ.pop('NOCTQ_CONFIG', None)

    @staticmethod
    def put(path, text):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, 'utf-8', newline='\n')

    @staticmethod
    def git(at, *words):
        return subprocess.run(['git', '-C', str(at), '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', *words],
                              capture_output=True, check=True, text=True, encoding='utf-8').stdout.strip()

    @classmethod
    def save(cls, at, title):
        cls.git(at, 'add', '-A')
        cls.git(at, 'commit', '-q', '-m', title)
        return cls.git(at, 'rev-parse', 'HEAD')

    def ask(self, tool, given, cwd=None, event='PreToolUse'):
        reply = guard.answer({'hook_event_name': event, 'tool_name': tool, 'cwd': str(cwd or self.work), 'session_id': self.id(), 'tool_input': given})
        out = (reply or {}).get('hookSpecificOutput', {})
        self.assertNotIn(SECRET, json.dumps(reply))
        return out.get('permissionDecisionReason') if out.get('permissionDecision') == 'deny' else None

    def told(self, command):
        """The words beside a command that runs."""
        reply = guard.answer({'hook_event_name': 'PreToolUse', 'tool_name': 'Bash', 'cwd': str(self.work), 'session_id': f'{os.getpid()}{time.time_ns()}', 'tool_input': {'command': command}})
        self.assertNotIn('permissionDecision', json.dumps(reply), command)
        return (reply or {}).get('hookSpecificOutput', {}).get('additionalContext', '')

    def stops(self, says, *commands, tool='Bash', cwd=None):
        for command in commands:
            with self.subTest(command=command):
                reason = self.ask(tool, {'command': command}, cwd)
                self.assertRegex(reason or 'it runs', says)
                self.assertIn('改成', reason.replace('正式版不能動。只結束', '改成'))

    def runs(self, *commands, tool='Bash', cwd=None):
        for command in commands:
            with self.subTest(command=command):
                self.assertIsNone(self.ask(tool, {'command': command}, cwd))

    # The daily workbench

    def test_the_ports_of_the_daily_workbench(self):
        self.stops('正式版的埠', 'curl -s http://127.0.0.1:18189/health', 'curl localhost:18188/queue | head', 'x=$(curl -s "http://127.0.0.1:18190/api/tags"); echo "$x"', 'OLLAMA_HOST=127.0.0.1:18190 ollama list',
                   'U=http://127.0.0.1:18189; curl "$U/health"', 'for p in 18212 18189; do curl 127.0.0.1:$p; done', 'cd . && bash -c "curl 127.0.0.1:18191"',
                   'python -c "import urllib.request as u; u.urlopen(\'http://127.0.0.1:18189/\')"', "python - <<'EOF'\nimport socket\nsocket.create_connection(('127.0.0.1', 18886))\nEOF",
                   'python -m http.server 18189', 'python app/thing.py --port=18188')
        self.stops('正式版的埠', 'Invoke-RestMethod http://127.0.0.1:18189/health', '$r = iwr "http://localhost:18188/queue" -TimeoutSec 3', 'Test-NetConnection 127.0.0.1 -Port 18190', '& curl.exe 127.0.0.1:18189', tool='PowerShell')
        self.stops('正式版的程式', 'Get-NetTCPConnection -LocalPort 18189 | ForEach-Object { Stop-Process -Id $_.OwningProcess }', tool='PowerShell')
        self.assertRegex(self.ask('mcp__claude-in-chrome__navigate', {'url': 'http://127.0.0.1:18189/', 'tabId': 1}), '正式版的埠')

    def test_naming_a_port_is_fine(self):
        self.runs('python tools/training_progress.py 18189', 'grep -rn "127.0.0.1:18189" docs', 'grep -n 18189 app/other.py', 'git commit -m "Say that 127.0.0.1:18189 is taken"', 'echo "never 127.0.0.1:18189"',
                  "cat > notes.md <<'EOF'\nhttp://127.0.0.1:18189 is the daily one\nEOF", 'curl http://127.0.0.1:18212/health', 'curl http://127.0.0.1:181890/', 'python tests/run_all.py lease', 'netstat -ano | grep 18189',
                  'curl http://127.0.0.1:18212/ # not 18189', 'gh issue view 3 --comment "localhost:18188 is not used"', 'codex exec "Never connect to 127.0.0.1:18189 or localhost:18188."',
                  '[ "$url" = "http://127.0.0.1:18189" ] && echo daily', 'export NOTE="127.0.0.1:18189 is closed"', "python - <<'EOF'\n# it must not connect\nprint('127.0.0.1:18189' in open('a.md').read())\nEOF",
                  'node tests/page/run.mjs --port 18213 --note "not 127.0.0.1:18189"')
        self.runs("Write-Host 'http://127.0.0.1:18189'", "Set-Content -Path notes.md -Value 'never http://127.0.0.1:18189'", tool='PowerShell')
        self.stops('正式版的埠', './run.sh http://127.0.0.1:18189', 'COMFY=http://127.0.0.1:18188 ./run.sh', 'node look.mjs --url=http://127.0.0.1:18189/x', 'python look.py -p 18189')
        self.stops('正式版的埠', "(New-Object Net.WebClient).DownloadString('http://127.0.0.1:18189/')", "$c = New-Object Net.Sockets.TcpClient('127.0.0.1', 18189)", tool='PowerShell')
        self.assertIsNone(self.ask('mcp__browse__execute', {'code': '// not 127.0.0.1:18189\nreturn 1'}))
        self.assertIsNone(self.ask('TodoWrite', {'todos': [{'content': 'Nothing opens http://127.0.0.1:18189'}]}))
        for tool, given in (('mcp__claude-in-chrome__javascript_tool', {'text': "await fetch('http://127.0.0.1:18189/')"}), ('mcp__browse__execute', {'code': "await page.goto('http://localhost:18188')"}),
                            ('mcp__claude-in-chrome__browser_batch', {'actions': [{'input': {'url': 'http://127.0.0.1:18189'}}]})):
            self.assertRegex(self.ask(tool, given) or '', '正式版的埠', tool)
        self.assertIsNone(self.ask('mcp__claude-in-chrome__navigate', {'url': 'http://127.0.0.1:18213/'}))

    def test_a_number_in_an_address_is_no_port(self):
        self.runs('curl "http://127.0.0.1:18212/history?since=18189"', 'curl -s http://localhost:18213/jobs/18188', 'curl "127.0.0.1:18212/x?seed=18190&n=2"', 'curl "https://example.com/?id=18886#18189"')
        self.runs('irm "http://127.0.0.1:18212/history?since=18189"', tool='PowerShell')
        self.stops('正式版的埠', 'curl "http://127.0.0.1:18189/history?since=18212"', 'curl "127.0.0.1:18188/x?seed=1"', 'curl http://127.0.0.1:18212/x?a=1 http://127.0.0.1:18189/x', 'nc 127.0.0.1 18189', 'H=127.0.0.1; curl "http://$H:18189/x?a=1"')

    def test_a_number_that_a_call_sends_is_no_port(self):
        self.runs("curl http://127.0.0.1:18213/api/x -d '{\"seed\":18189}'", "curl -sX POST -H 'X-Seed: 18189' --json '{\"seed\": 18188}' http://127.0.0.1:18213/x", 'curl -so out-18189.json http://127.0.0.1:18213/x', 'curl http://127.0.0.1:18213/x -F seed=18190 --output 18189.png',
                  'wget -O out-18189.html http://127.0.0.1:18213/', 'wget --post-data="seed=18189" http://127.0.0.1:18213/')
        self.runs("irm http://127.0.0.1:18213/x -Method Post -Body '{\"seed\":18189}'", 'iwr http://127.0.0.1:18213/x -OutFile out-18189.png', "$b = '{\"seed\":18189}'; irm http://127.0.0.1:18213/x -Body $b", tool='PowerShell')
        self.stops('正式版的埠', "curl -d '{\"seed\":18213}' http://127.0.0.1:18189/x", 'curl -o out.json 127.0.0.1:18189', 'curl -O http://127.0.0.1:18189/x', 'curl -s -o a.json http://127.0.0.1:18213/x http://127.0.0.1:18188/y', 'curl -x 127.0.0.1:18189 http://example.com',
                   'curl -d "$(curl 127.0.0.1:18189/x)" http://127.0.0.1:18213/', 'wget -d http://127.0.0.1:18189/')
        self.stops('正式版的埠', "irm -Body '{}' http://127.0.0.1:18189/x", 'iwr -OutFile a.png -Uri http://127.0.0.1:18189/x', '$u = "http://[::1]:18189/x"; irm $u', 'irm -Headers @{ a = "b"} http://127.0.0.1:18189/x', tool='PowerShell')

    def test_a_workbench_without_its_own_settings(self):
        self.stops('沒有自己的設定', 'python -s -B app/noctq_board.py', f'python "{self.work.as_posix()}/app/noctq_board.py"')
        self.runs('NOCTQ_CONFIG=x.json python app/noctq_board.py', 'export NOCTQ_CONFIG=x.json; python app/noctq_board.py', 'python -m py_compile app/noctq_board.py')
        self.runs('$env:NOCTQ_CONFIG = "x.json"; python app/noctq_board.py', tool='PowerShell')
        (self.main / 'noctq.local.json').write_text('{}')
        self.addCleanup((self.main / 'noctq.local.json').unlink)
        self.runs('python app/noctq_board.py', cwd=self.main)

    def test_programs_are_ended_by_number(self):
        self.stops('用名稱結束', 'taskkill //F //IM python.exe', 'taskkill /IM node.exe /F', 'pkill -f noctq', 'killall node')
        self.stops('用名稱結束', 'Stop-Process -Name python -Force', 'Get-Process python | Stop-Process', 'Get-Process -Name brave | Stop-Process -Force', tool='PowerShell')
        self.stops('用名稱結束', 'kill $(pgrep -f noctq_board)', 'P=$(pidof python); kill $P', 'ps aux | grep python | cut -c 1-9 | xargs kill')
        self.stops('用名稱結束', 'Get-Process python | ForEach-Object { Stop-Process -Id $_.Id -Force }', 'Get-Process python | % { $_.Kill() }', 'Stop-Process -Id (Get-Process python).Id -Force', '(Get-Process -Name python).Kill()',
                   'Get-CimInstance Win32_Process -Filter "Name=\'python.exe\'" | ForEach-Object { Stop-Process -Id $_.ProcessId }', 'taskkill /F /FI "IMAGENAME eq python.exe"', '$p = Get-Process python; $p.Kill()',
                   'Get-Process | Where-Object { $_.Name -eq "python" } | Stop-Process', tool='PowerShell')
        self.stops('正式版的程式', 'P=$(lsof -ti :18189); kill $P', 'kill $(lsof -ti :18189)', 'for p in $(netstat -ano | grep 18189 | cut -c 70-); do taskkill //PID $p; done')
        self.stops('正式版的程式', '$p = (Get-NetTCPConnection -LocalPort 18189).OwningProcess; Stop-Process -Id $p', tool='PowerShell')
        self.runs('taskkill //F //PID 1234', 'kill 1234', 'kill $PID', 'kill -9 $!', 'kill 4321; echo "18189 was not touched"', 'taskkill //F //T //PID 18188', 'python x.py & P=$!; sleep 1; kill $P', 'kill $(cat server.pid)', 'grep -n ".Kill()" app/other.py')
        self.runs('Stop-Process -Id 18188', '$p = Start-Process python -PassThru; Stop-Process -Id $p.Id', 'Get-NetTCPConnection -LocalPort 18213 | ForEach-Object { Stop-Process -Id $_.OwningProcess }',
                  'Get-Process python; Stop-Process -Id 1234', tool='PowerShell')
        self.runs('Stop-Process -Id 1234', 'Get-CimInstance Win32_Process | Where-Object CommandLine -match "wt-work" | ForEach-Object { Stop-Process -Id $_.ProcessId }',
                  'Get-Process python | Where-Object Path -like "*wt-work*" | Stop-Process', tool='PowerShell')

    def test_a_name_picked_from_the_list_of_programs(self):
        self.stops('用名稱結束', "ps -ef | grep python | awk '{print $2}' | xargs kill -9", "kill $(ps -ef | grep python | awk '{print $2}')", "ps -W | grep python | awk '{print $1}' | xargs kill -9",
                   "tasklist | grep python | awk '{print $2}' | xargs -I{} taskkill //F //PID {}", "kill $(tasklist | grep python | awk '{print $2}')", "ps -ef | grep -i 'python.exe' | grep -v grep | awk '{print $2}' | xargs --no-run-if-empty kill",
                   "ps -ef | awk '/python/ {print $2}' | xargs -L1 kill", "P=$(ps -ef | grep node | awk '{print $2}'); kill $P", "for p in $(ps -ef | grep python | awk '{print $2}'); do kill $p; done", "ps -ef | grep python | awk '{print $2}' | while read p; do kill $p; done",
                   'tasklist //FI "IMAGENAME eq python.exe" | awk \'{print $2}\' | xargs -n1 taskkill //F //PID', "kill `ps -ef | grep noctq_board.py | awk '{print $2}'`", "ps aux | grep -E 'python|node' | awk '{print $2}' | xargs kill")
        self.stops('用名稱結束', 'Get-Process | ? ProcessName -eq python | Stop-Process -Force', 'Get-Process | Where-Object { $_.ProcessName -like "python*" } | Stop-Process', 'Get-Process | ? Name -in python,node | Select-Object -ExpandProperty Id | Stop-Process',
                   'Get-Process | ? { $_.ProcessName -eq "python" -and $_.Id -ne $PID } | Stop-Process', '$p=(Get-Process python); Stop-Process -Id $p.Id', '@(Get-Process python) | Stop-Process', 'ps python | kill', tool='PowerShell')
        self.runs("ps -ef | grep wt-work | awk '{print $2}' | xargs kill -9", "ps -ef | grep python | grep wt-work | awk '{print $2}' | xargs kill", 'kill $(ps -ef | grep "$PWD/app" | awk \'{print $2}\')', "ps aux | grep '/tmp/mine/python' | awk '{print $2}' | xargs kill",
                  "ps -ef | grep 'python -m http.server' | awk '{print $2}' | xargs kill", "ps -ef | grep my_server.py | awk '{print $2}' | xargs kill", "ps -ef | awk '$3 == 4321 {print $2}' | xargs kill", 'kill $(ps -o pid= --ppid 4321)', "ps -ef | grep python | grep 18213 | awk '{print $2}' | xargs kill",
                  "ps -ef | grep python | awk '{print $2}'", 'ps -ef | grep python; kill 1234', 'ps -p 1234 && kill 1234', 'tasklist | grep python; taskkill //F //PID 1234', "ps -ef | grep python | awk -v p=$$ '$3==p {print $2}' | xargs kill", 'cat mine.pid | xargs kill')
        self.runs('Get-Process | ? Path -like "*wt-work*" | Stop-Process', 'Get-Process | ? ProcessName -eq python | ? Path -like "C:/mine/*" | Stop-Process', 'Get-CimInstance Win32_Process | ? ParentProcessId -eq 4321 | % { Stop-Process -Id $_.ProcessId }', 'Get-Process | ? Id -eq 1234 | Stop-Process',
                  '$old = 1, 2; Get-Process python | ? Id -notin $old | Stop-Process', 'Get-Process | ? ProcessName -eq python', 'Get-Process -Id 1234 | Stop-Process', tool='PowerShell')

    def test_a_name_picked_through_a_variable(self):
        pick, ends = '$p = Get-Process | Where-Object { $_.ProcessName -eq "python" }; ', ('$p | Stop-Process -Force', 'Stop-Process -Id $p.Id', 'kill $p.Id', 'foreach ($q in $p) { Stop-Process -Id $q.Id }', 'if ($p) { Stop-Process -Id $p.Id -Force }', '$p.Kill()', '$p | % { $_.Kill() }')
        self.stops('用名稱結束', *(pick + e for e in ends), *('$p = Get-Process | ? Name -eq node; ' + e for e in ends), *('$p = Get-Process | ?{$_.Name -eq "node"}\n' + e for e in ends), *('$p = (Get-Process | ? Name -eq node); ' + e for e in ends), tool='PowerShell')
        self.stops('用名稱結束', 'foreach ($p in Get-Process python) { Stop-Process -Id $p.Id }', 'foreach ($p in Get-Process python) { Write-Host $p.Id; Stop-Process -Id $p.Id }', 'foreach ($p in (Get-Process python)) { Write-Host $p.Id; $p.Kill() }', 'foreach ($p in Get-Process | ? Name -eq python) { $p.Kill() }',
                   '$ids = Get-Process | ? { $_.ProcessName -eq "python" } | % Id; Stop-Process -Id $ids', '$ids = Get-Process | ? { $_.ProcessName -eq "python" } | % { $_.Id }; Stop-Process -Id $ids', 'Get-Process python | %{ Stop-Process -Id $_.Id }', tool='PowerShell')
        self.stops('正式版的程式', 'foreach ($c in Get-NetTCPConnection -LocalPort 18189) { Stop-Process -Id $c.OwningProcess }', tool='PowerShell')
        self.runs(*('$p = Get-Process | ? Path -like "*wt-work*"; ' + e for e in ends), *('$p = Get-Process | Where-Object { $_.Path -like "*wt-work*" }; ' + e for e in ends), *('$p = Start-Process python -PassThru; ' + e for e in ends), pick + '$p.Count; Stop-Process -Id 1234', pick + '$p | Select-Object Id, Path', tool='PowerShell')
        self.runs('foreach ($p in Get-Process python) { $p.Path }', 'foreach ($p in Get-Process python) { if ($p.Path -like "*wt-work*") { Stop-Process -Id $p.Id } }', 'foreach ($p in Get-Process python) { if ($p.Path -notlike "*wt-work*") { continue }; $p.Kill() }', 'foreach ($id in 1234, 5678) { Stop-Process -Id $id }',
                  'foreach ($c in Get-NetTCPConnection -LocalPort 18213) { Stop-Process -Id $c.OwningProcess }', '$ids = Get-Process | ? { $_.Path -like "*wt-work*" } | % Id; Stop-Process -Id $ids', '$ids = Get-Content mine.txt | % { [int]$_ }; Stop-Process -Id $ids', '$p = Get-Process -Id 1234 | Select-Object Id; Stop-Process -Id $p.Id', '$old = (Get-Process python).Id; $p = Get-Process python | ? { $_.Id -notin $old }; $p | Stop-Process', tool='PowerShell')

    def test_a_name_that_is_only_checked(self):
        """The number is known. The name is looked at before the program is ended."""
        ends = "if ($p.ProcessName -eq 'python') { Stop-Process -Id $p.Id }"
        self.runs("$p = Get-Process -Id 4321; if ($p.ProcessName -eq 'python') { Stop-Process -Id 4321 }", "if ((Get-Process -Id 4321).ProcessName -eq 'python') { Stop-Process -Id 4321 }", 'Get-Process -Id 4321 | ? ProcessName -eq python | Stop-Process',
                  "$srv = Start-Process python -PassThru; $p = Get-Process -Id $srv.Id; if ($p.Name -eq 'python') { Stop-Process -Id $p.Id }", "$srv = Start-Process python -PassThru; if ($srv.Name -eq 'python') { $srv.Kill() }", '$p = Get-Process -ErrorAction SilentlyContinue -Id 4321; ' + ends,
                  '$c = Get-NetTCPConnection -LocalPort 18213; $p = Get-Process -Id $c.OwningProcess; ' + ends, '$p = Get-Process -Id (Get-NetTCPConnection -LocalPort 18213).OwningProcess; ' + ends, 'Get-NetTCPConnection -LocalPort 18213 | % { $p = Get-Process -Id $_.OwningProcess; ' + ends + ' }',
                  '$id = Get-Content mine.pid; $p = Get-Process -Id $id -ErrorAction SilentlyContinue; if ($p -and $p.Name -like "python*") { Stop-Process -Id $id -Force }', '$n = (Get-Process python).Count; $p = Start-Process python -ArgumentList $n -PassThru; Stop-Process -Id $p.Id',
                  '$all = Get-Process python; $mine = $all | ? Path -like "*wt-work*"; $mine | Stop-Process', tool='PowerShell')
        self.stops('用名稱結束', '$p = Get-Process python; Get-Process -Id $p.Id | Stop-Process', '$q = Get-Process python; $p = Get-Process -Id $q.Id; ' + ends, 'Get-Process -Id (Get-Process python).Id | Stop-Process', '$all = Get-Process; $p = $all | ? Name -eq python; $p | Stop-Process',
                   '$p = Get-Process -ErrorAction Ignore; $p = $p | ? Name -eq python; $p | Stop-Process', 'Get-Process -Id 4321; Get-Process | ? Name -eq python | Stop-Process', '$p = Get-Process -Id 4321; if ($p.Name -eq "python") { Stop-Process -Name python }', 'foreach ($i in (Get-Process python).Id) { $p = Get-Process -Id $i; ' + ends + ' }',
                   "Invoke-CimMethod -Query \"select * from Win32_Process where name='python.exe'\" -MethodName Terminate", tool='PowerShell')
        self.stops('正式版的程式', '$c = Get-NetTCPConnection -LocalPort 18189; $p = Get-Process -Id $c.OwningProcess; ' + ends, 'Get-NetTCPConnection -LocalPort 18189 | % { $p = Get-Process -Id $_.OwningProcess; ' + ends + ' }', tool='PowerShell')
        self.runs('ps -p 4321 -o comm= | grep -q python && kill 4321', 'tasklist //FI "PID eq 4321" | grep python && taskkill //PID 4321', 'name=$(ps -p 4321 -o comm=); if [ "$name" = python ]; then kill 4321; fi')
        self.stops('用名稱結束', 'ps -e | while read pid tty time name; do [ "$name" = python ] && kill $pid; done', "A=$(ps -ef | grep python); P=$(echo \"$A\" | awk '{print $2}'); kill $P")

    # Git

    def test_the_shared_stash(self):
        self.stops('stash', 'git stash', 'git stash -u', 'git stash pop', 'git stash push', 'git stash clear', 'git stash drop', 'git stash apply', f'cd "{self.work}" && git stash && ls', 'git -C . stash pop', 'git stash apply stash@{0}', 'git stash push -u', 'git stash push -u more.md')
        self.stops('stash', 'git stash; git checkout x', tool='PowerShell')
        self.runs('git stash list', 'git stash push -u -m "wt-work before the merge"', 'git stash list --format="%H %gs"', 'git stash apply 1234567890abcdef', 'git stash push -um "tag"', 'git stash push -kum tag', 'git stash show', 'git stash drop "stash@{2}"', 'echo git stash', 'grep -n "git stash" docs/GUIDE.md')

    def test_closed_commits(self):
        self.stops('提交', f'git show {self.old}', f'git show {self.old[:8]} --stat', f'git show {self.closed} --name-only', 'git show main', 'git show main:app/other.py', 'git diff main', 'git diff main..HEAD', 'git diff main HEAD -- app',
                   f'git diff {self.old}~1 HEAD', 'git log -p', 'git log -p -- app/other.py', 'git log --stat', 'git log -Sone', 'git log -G"one" --format=%h -2', 'git blame app/other.py', 'git format-patch main', 'git grep one main',
                   'git blame -L 1,5 app/other.py', 'git blame -L 1,+3 -- app/other.py', 'git log -p -S one', 'git log -S one --oneline --name-only', 'git log -G one -- app', 'git log -p --format "%h"', 'git reflog -p -3 main',
                   'git archive main', f'git -C "{self.work}" log -p main -1', 'git cat-file -p main:app/other.py', 'git show ":/Claude do not read"', 'git diff --exit-code main')
        self.stops('提交', 'git show :app/other.py', 'git cat-file -p :0:app/other.py', 'git diff', 'git diff HEAD~1', 'git grep one', cwd=self.main)
        self.runs('git log --oneline -20', 'git log --all --format="%h %ad %s"', 'git log -p -1', 'git log --stat -2', 'git show', 'git show HEAD --stat', f'git show {self.first}:app/more.py', f'git show -s {self.closed}', 'git show ":/More"', 'git show :app/more.py', 'git diff', 'git diff --stat',
                  'git diff HEAD~1', f'git diff {self.fork}..HEAD', 'git diff --cached', 'git diff main...HEAD', 'git status', 'git merge-base main HEAD', 'git log main --format=%s', 'git grep one', 'git diff --quiet main', 'git branch --contains main', 'git fetch', 'git reflog -5', 'git log -p -n 1', 'git log -L 1,1:app/more.py -s -1')
        self.runs('git status', 'git log --oneline', 'git merge work', cwd=self.main)

    def test_files_from_a_closed_commit_are_told(self):
        for command in ('git checkout main -- app/other.py', 'git restore --source=main app/other.py', 'git restore -s main app/other.py', f'git cherry-pick -n {self.closed}'):
            self.assertIn('同樣不能讀', self.told(command), command)
        for command in ('git checkout HEAD -- app/other.py', 'git checkout main', 'git restore app/other.py', f'git cherry-pick {self.first}'):
            self.assertEqual(self.told(command), '', command)

    def test_a_folder_ends_with_its_brackets(self):
        main, work = self.main.as_posix(), self.work.as_posix()
        self.runs(f'(cd "{main}" && git log --oneline -3); cat app/other.py', f'pushd "{main}" >/dev/null; git status; popd >/dev/null; grep -n one app/other.py', f'X=$(cd "{main}" && pwd); cat app/other.py',
                  f"bash -c 'cd \"{main}\" && ls'; cat app/other.py")
        self.runs(f'Push-Location "{main}"; git status; Pop-Location; Get-Content app/other.py', tool='PowerShell')
        self.stops('不能讀', f'(cd "{work}"; ls); cat app/other.py', f'pushd "{work}"; popd; cat app/other.py', cwd=self.main)
        self.stops('不能讀', f'(cd "{main}" && ls; cat app/other.py)')

    def test_a_closed_tree_is_not_read(self):
        self.stops('不能讀', 'git ls-files app | while read f; do cat "$f"; done', cwd=self.main)
        self.stops('不能讀', 'Get-ChildItem app -Recurse -Filter *.py | Select-String one', 'Get-ChildItem app/*.py | ForEach-Object { Get-Content $_ }', 'foreach ($f in Get-ChildItem app/*.py) { Get-Content $f }', tool='PowerShell', cwd=self.main)
        self.runs('ls app | grep other', cwd=self.main)
        self.runs('Get-ChildItem app -Name | Select-String other', tool='PowerShell', cwd=self.main)
        self.stops('不能讀', 'cat app/other.py', 'grep -rn one app', 'sed -n 1,5p app/other.py', 'rg one', 'head app/*.py', cwd=self.main)
        self.stops('不能讀', f'cat "{self.main.as_posix()}/app/other.py"', f'cd "{self.main.as_posix()}" && cat app/other.py', f'cd "{self.work.as_posix()}" || exit 1; cd ../..; grep one app/other.py', 'find ../../app -name "*.py" | xargs grep one',
                   'find ../../app -name "*.py" -exec cat {} +')
        self.stops('不能讀', f'Get-Content "{self.main}\\app\\other.py"' if os.name == 'nt' else f'Get-Content "{self.main}/app/other.py"', tool='PowerShell')
        self.assertRegex(self.ask('Read', {'file_path': str(self.main / 'app/other.py')}), '不能讀')
        self.assertRegex(self.ask('Grep', {'pattern': 'one', 'path': str(self.main / 'app')}), '不能讀')
        self.assertRegex(self.ask('Grep', {'pattern': 'one'}, self.main), '其他工作樹|不能讀')
        self.assertRegex(self.ask('Grep', {'pattern': 'one', 'path': str(self.main / 'cache')}), '其他工作樹')
        self.stops('其他工作樹', 'grep -rn one cache', cwd=self.main)
        self.put(self.main / 'CLAUDE.md', 'rules of this computer\n')  # Nobody tracks it.
        self.addCleanup((self.main / 'CLAUDE.md').unlink)
        self.assertIsNone(self.ask('Read', {'file_path': str(self.main / 'CLAUDE.md')}))
        self.runs('ls app', 'cat CLAUDE.md', 'python tests/run_all.py', cwd=self.main)
        self.runs('cat app/other.py', 'grep -rn one tests', f'cd "{self.work.as_posix()}" || exit 1\ngrep -n one app/other.py')
        self.assertIsNone(self.ask('Read', {'file_path': str(self.work / 'app/other.py')}))

    def test_a_folder_that_is_not_there(self):
        self.stops('沒有「', 'cd ../wt-gone; ls', 'cd ../wt-gone\npython tests/run_all.py')
        self.stops('沒有「', 'Set-Location ../wt-gone; python tests/run_all.py', tool='PowerShell')
        self.runs('cd ../wt-gone || exit 1; ls', 'cd ../wt-gone && ls', 'cd app; ls', 'mkdir -p new; cd new; ls', 'set -e\ncd ../wt-gone\nls', 'cd "$SOMEWHERE"; ls', 'cd ../wt-gone',
                  'python tools/make.py --out new1; cd new1; ls', 'npm create vite@latest demo; cd demo; npm i', '[ -d build ] && cd build; ls', 'cd nothing 2>/dev/null || cd app; ls')

    # The locked sections

    def test_locked_lines_are_not_printed(self):
        self.stops('OWNER-LOCK', 'cat app/noctq_expand.py', 'grep -A 3 "open line 20" app/noctq_expand.py', 'grep -n RULE app/*.py', 'grep -rn "sealed" app', 'grep -rnE "RULE|x" .', 'sed -n 15,25p app/noctq_expand.py', 'sed "s/a/b/" app/noctq_prompt.py',
                   'head -30 app/noctq_expand.py', 'tail -n 22 app/noctq_expand.py', 'tail -n +10 app/noctq_expand.py', 'git show HEAD:app/noctq_expand.py', 'git grep RULE', 'git grep -n RULE -- app', 'cat <app/noctq_expand.py', 'cat <<< hello\ncat app/noctq_expand.py', 'ls app/*.py | while read f; do cat "$f"; done',
                   'cat app/noctq_expand.py | grep def', 'for f in app/noctq_expand.py; do cat $f; done', 'grep -v open app/noctq_expand.py', 'grep -rn "RU[L]E" app --include=*.py', 'rg "MORE" app', r'grep -n "nothing\|MORE" app/noctq_expand.py',
                   'awk "/def/" app/noctq_expand.py', 'ls app/*.py | xargs grep RULE')
        self.stops('OWNER-LOCK', 'Get-ChildItem app/*.py | Select-String "MORE"', 'Get-Content app/noctq_expand.py', 'Select-String -Path app/*.py -Pattern "RULE"', 'gc app/noctq_expand.py -TotalCount 30', 'Get-Content app/noctq_expand.py -Raw | Select-String def', tool='PowerShell')
        for given in ({}, {'offset': 10, 'limit': 20}, {'offset': 23}):
            self.assertRegex(self.ask('Read', {'file_path': str(self.work / 'app/noctq_expand.py'), **given}), 'OWNER-LOCK')
        for given in ({'path': 'app'}, {}, {'path': 'app/noctq_expand.py'}, {'glob': '*.{py,js}'}, {'path': 'app', 'type': 'py'}):
            self.assertRegex(self.ask('Grep', {'pattern': 'RULE', 'output_mode': 'content', **given}), 'OWNER-LOCK', given)
        self.assertRegex(self.ask('Grep', {'pattern': 'open line 20', 'output_mode': 'content', 'path': 'app', '-A': 2}), 'OWNER-LOCK')

    def test_a_patch_beside_a_locked_section(self):
        path, out = self.work / 'app/noctq_expand.py', '-- . ":!app/noctq_prompt.py" ":!app/noctq_expand.py"'
        self.addCleanup(self.git, self.work, 'checkout', '-q', 'HEAD', '--', '.')
        self.put(path, LOCKED.replace('open line 20\n', 'open line twenty\n'))
        self.assertIn(SECRET, self.git(self.work, 'diff'))
        self.stops('OWNER-LOCK', 'git diff', 'git diff -- app', 'git diff app/noctq_expand.py', 'git diff --color --word-diff', 'git diff HEAD | grep def', 'git add -A && git diff --cached', 'git commit -qam x && git show', 'git commit -qam x; git log -p -1')
        self.runs('git diff -U0', 'git diff -U0 app/noctq_expand.py', f'git diff {out}', 'git diff --stat', 'git diff | wc -l', 'git diff > x.patch', 'git diff -- tests', f'git diff {self.fork}..HEAD {out}', 'git show HEAD -- . ":(exclude)app/noctq_expand.py"')
        self.put(path, LOCKED.replace('def later_1()', 'def later_x()'))
        self.assertIn('MORE', self.git(self.work, 'diff', '-U0'), 'the heading of a part is the line above')
        self.stops('OWNER-LOCK', 'git diff', 'git diff -U0')
        self.runs('git -c diff.default.xfuncname="^-$" diff -U0')
        self.put(path, LOCKED.replace('def later_9()', 'def later_x()'))
        self.runs('git diff', 'git diff app/noctq_expand.py')
        self.git(self.work, 'switch', '-q', '-c', 'beside')
        self.addCleanup(self.git, self.work, 'switch', '-q', 'work')
        self.put(path, LOCKED.replace('open line 20\n', 'open line twenty\n'))
        self.save(self.work, 'Beside')
        self.stops('OWNER-LOCK', 'git show', 'git log -p -1', 'git diff HEAD~1', 'git diff HEAD~1 -- app')
        self.runs('git show --stat', 'git show -U0', f'git show {out}', 'git log -p -1 -- tests')

    def test_the_files_of_the_index(self):
        self.stops('OWNER-LOCK', 'git show :app/noctq_expand.py', 'git show :0:app/noctq_expand.py', 'git show :2:app/noctq_prompt.py', 'git cat-file -p :app/noctq_expand.py', 'git show :./app/noctq_expand.py', 'git show :app/noctq_expand.py | head -40', 'git grep RULE :app/noctq_expand.py')
        self.runs('git show :app/other.py', 'git show :0:app/other.py', 'git cat-file -p :app/other.py', 'git show :app/noctq_expand.py | wc -l', 'git show :app/noctq_expand.py > x.py', 'git cat-file -s :app/noctq_expand.py', 'git diff -- ":!app/noctq_expand.py"', 'git grep "one =" -- ":(top)app"', 'git show HEAD -- ":/app"')
        self.addCleanup(self.git, self.work, 'reset', '-q')
        for number, name, words in ((1, 'prompt', LOCKED), (2, 'prompt', LOCKED), (3, 'prompt', LOCKED.replace('open line 20\n', 'open line twenty\n')), (2, 'expand', LOCKED), (3, 'expand', LOCKED.replace('open line 3\n', 'open line three\n'))):  # As a merge with a conflict leaves them.
            self.put(self.work / 'cache.txt', words)
            blob = self.git(self.work, 'hash-object', '-w', 'cache.txt')
            (self.work / 'cache.txt').unlink()
            subprocess.run(['git', '-C', str(self.work), 'update-index', '--index-info'], input=f'100644 {blob} {number}\tapp/noctq_{name}.py\n'.encode(), check=True)
        self.assertIn(SECRET, self.git(self.work, 'diff', ':2:app/noctq_prompt.py', ':3:app/noctq_prompt.py'))
        self.stops('OWNER-LOCK', 'git diff :2:app/noctq_prompt.py :3:app/noctq_prompt.py', 'git show :3:app/noctq_prompt.py')
        self.runs('git diff :2:app/noctq_expand.py :3:app/noctq_expand.py', 'git diff -U0 :2:app/noctq_prompt.py :3:app/noctq_prompt.py', 'git diff --stat :2:app/noctq_prompt.py :3:app/noctq_prompt.py')

    def test_a_patch_of_two_files_and_of_a_stash(self):
        self.put(self.work / 'x.py', LOCKED.replace('line 20', 'line twenty'))
        self.addCleanup((self.work / 'x.py').unlink)
        shutil.copy(self.work / 'x.py', self.main.parent)
        self.stops('OWNER-LOCK', 'git diff --no-index app/noctq_expand.py x.py', 'git diff --no-index -- x.py app/noctq_expand.py', f'git diff app/noctq_expand.py "{self.main.parent.as_posix()}/x.py"')
        self.stops('不能讀', f'git diff --no-index "{self.main.as_posix()}/app/other.py" x.py', 'git diff app/other.py ../../app/other.py')
        self.runs('git diff --no-index app/other.py app/more.py', 'git diff --no-index --stat app/noctq_expand.py x.py', 'git diff --no-index app/noctq_expand.py x.py | wc -l', 'git diff --no-index app/noctq_expand.py app/noctq_expand.py')
        path = self.work / 'app/noctq_expand.py'
        self.addCleanup(self.git, self.work, 'stash', 'clear')
        self.put(path, LOCKED.replace('open line 3\n', 'open line three\n'))
        self.git(self.work, 'stash', 'push', '-m', 'far')
        self.put(path, LOCKED.replace('open line 20\n', 'open line twenty\n'))
        self.git(self.work, 'stash', 'push', '-m', 'near')
        self.assertIn(SECRET, self.git(self.work, 'stash', 'show', '-p'))
        self.stops('OWNER-LOCK', 'git stash show -p', 'git stash show -p stash@{0}', 'git stash show --patch 0', 'git stash show -p -u', 'git stash show -p -- app', 'git diff --exit-code stash@{0}')
        self.runs('git stash show', 'git stash show --stat', 'git stash show -p stash@{1}', 'git stash show -p 1', 'git stash show -p | wc -l', 'git diff "stash@{0}^1" "stash@{0}" -- . ":!app/noctq_expand.py"')

    def test_powershell_reads_in_brackets(self):
        reads = ('(Get-Content app/{0})[15..30]', '(Get-Content app/{0}) | Select-Object -First 30', '$l = (Get-Content app/{0}); $l[15..30]', '$l=(Get-Content "app/{0}"); $l[15..30]', '$l=Get-Content app/{0}; $l[15..30]', '@(Get-Content app/{0})[15..30]',
                 'foreach($l in (Get-Content app/{0})){{$l}}', '((Get-Content app/{0}) -join "x").Substring(5)', 'Write-Output (gc app/{0} -Raw)', '[IO.File]::ReadAllText("app/{0}")', "[System.IO.File]::ReadAllLines('app/{0}')[15..30]", '$t = [IO.File]::ReadAllText("$PWD/app/{0}", [Text.Encoding]::UTF8); $t',
                 '[IO.File]::ReadAllText((Resolve-Path app/{0}))', '([IO.File]::ReadAllLines("app/{0}")) | Select-Object -Skip 15')
        self.stops('OWNER-LOCK', *(r.format('noctq_expand.py') for r in reads), tool='PowerShell')
        self.stops('不能讀', *(r.format('other.py') for r in reads), tool='PowerShell', cwd=self.main)
        self.stops('OWNER-LOCK', 'foreach ($f in @(Get-ChildItem app/*.py)) { Get-Content $f }', '(Select-String -Path app/*.py -Pattern RULE)', tool='PowerShell')
        self.runs(*(r.format('other.py') for r in reads), tool='PowerShell')
        self.runs('(Get-Content app/noctq_expand.py).Count', '(Get-Content app/noctq_expand.py | Measure-Object -Line).Lines', '(Get-Content app/noctq_expand.py) | Measure-Object -Line', '(gc app/noctq_expand.py -TotalCount 15)', '[IO.File]::ReadAllText("app/noctq_expand.py").Length',
                  "(Get-Content app/noctq_expand.py) -replace 'line 3', 'line three' | Set-Content app/noctq_expand.py", "$t = [IO.File]::ReadAllText('app/noctq_expand.py'); [IO.File]::WriteAllText('app/noctq_expand.py', $t.Replace('line 3', 'x'))", '(Select-String -Path app/*.py -Pattern RULE).Count',
                  '(Get-Item app/noctq_expand.py).Length', "Write-Host '[IO.File]::ReadAllText(app/noctq_expand.py)'", 'if (Test-Path app/noctq_expand.py) { "there" }', '$x = @(1, 2); $x[0]', tool='PowerShell')
        self.runs('(cat app/noctq_expand.py) | wc -l', 'grep -n "ReadAllText(.app/noctq_expand.py.)" app/other.py')
        self.stops('OWNER-LOCK', '(cat app/noctq_expand.py); wc -l app/other.py', 'cat "$PWD/app/noctq_expand.py"')
        self.stops('正式版的埠', 'foreach ($p in @(18212, 18189)) { curl.exe "127.0.0.1:$p" }', tool='PowerShell')

    def test_powershell_edits_print_nothing(self):
        x, y = 'app/noctq_expand.py', "-replace 'line 3', 'x'"
        read = f"$c = [IO.File]::ReadAllText('{x}'); $c = $c.Replace('line 3', 'x'); "
        self.runs(f'(Get-Content {x}) | ForEach-Object {{ $_ {y} }} | Set-Content {x}', f'(Get-Content {x}) | %{{ $_ {y} }} | Out-File {x}', f'Get-Content {x} | ForEach-Object {{ if ($_) {{ $_ {y} }} }} | Set-Content {x}', f'Get-ChildItem {x} | % {{ (Get-Content $_) {y} | Set-Content $_ }}',
                  f'{read}Set-Content {x} $c -NoNewline', f"{read}[IO.File]::WriteAllText('{x}', $c)", f'{read}$c | Out-File {x}', f'$c = (Get-Content {x} -Raw) {y}; Set-Content {x} $c', f'$c = Get-Content {x} -Raw\n$c = $c {y}\nSet-Content -Path "{x}" -Value $c',
                  f'Set-Content {x} ((Get-Content {x} -Raw) {y})', f'if (Test-Path {x}) {{ $c = (Get-Content {x} -Raw); Set-Content {x} $c }}', f'$c = (Get-Content {x}); $c.Count', f'$c = (Get-Content {x}); "lines: $($c.Count)"', f'$c = [IO.File]::ReadAllText("{x}"); $c.Length',
                  f'$null = (Get-Content {x})', f'[void](Get-Content {x})', f'foreach ($f in Get-ChildItem app/*.py) {{ $t = Get-Content $f -Raw; $t = $t {y}; Set-Content $f $t }}', f'Get-ChildItem app/*.py | % {{ $t = Get-Content $_ -Raw; $t {y} | Set-Content $_ }}', f'$c = Get-Content {x} -Raw; [IO.File]::WriteAllText("$PWD/{x}", $c.Replace("a", "b"))', f'$c = (git show :{x}); $c.Count', f'Get-Content {x} | ? {{ $_ -match "def" }} | Measure-Object', tool='PowerShell')
        self.stops('OWNER-LOCK', f'(Get-Content {x}) | ForEach-Object {{ $_ {y} }}', f'(Get-Content {x}) | ForEach-Object {{ $_ {y} }}; Set-Content a.txt b', f'Get-Content {x} | % {{ Write-Host $_; $_ }} | Set-Content {x}', f'Get-Content {x} | % {{ $_; "a" | Set-Content b }}',
                   f'$c = (Get-Content {x}); $c.Count; $c', f'$c = (Get-Content {x} -Raw) {y}; $c', f'$c = [IO.File]::ReadAllText("{x}"); Write-Output $c', f'$c = [IO.File]::ReadAllText("{x}"); $c = $c.Replace("a", "b"); Set-Content app/other.py "one"; $c', f'($c = Get-Content {x})', f'$c = (Get-Content {x}); "$c"',
                   f'Get-Content {x}; Set-Content {x} "a"', f'if ($a = 1) {{ Get-Content {x} }}', f'Get-ChildItem {x} | % {{ $n = 1; Get-Content $_ }}', f'$c = 1; Get-Content {x}', f'Set-Content a.txt (Get-Date); Get-Content {x}', tool='PowerShell')
        self.stops('OWNER-LOCK', f'LC_ALL=C cat {x}', f'c=1 cat {x}; echo $c')
        self.stops('OWNER-LOCK', f'cat {x} | tee /dev/stderr | wc -l', f'{{ cat {x}; }} | sort')
        self.runs(f'cat {x} | sort | uniq -c | wc -l', f'{{ cat {x}; }} | wc -l')
        self.stops('不能讀', '$c = (Get-Content app/other.py); $c.Count', tool='PowerShell', cwd=self.main)

    def test_a_whole_path_for_dotnet(self):
        """.NET does not follow the folder of PowerShell, so an edit names the whole path in brackets."""
        x = 'app/noctq_expand.py'
        read = f"$t = Get-Content {x} -Raw; $t = $t.Replace('line 3', 'x'); "
        paths = '(Resolve-Path {0})', '(Resolve-Path {0}).Path', "(Join-Path $PWD '{0}')", "(Join-Path (Get-Location) '{0}')", '"$PWD/{0}"'
        self.runs(*(f'{read}[IO.File]::WriteAllText({p.format(x)}, $t)' for p in paths), *(f'{read}[System.IO.File]::WriteAllText({p.format(x)}, $t, [Text.UTF8Encoding]::new($false))' for p in paths), tool='PowerShell')
        self.stops('OWNER-LOCK', *(f'{read}[IO.File]::WriteAllText({p.format("app/other.py")}, "one"); $t' for p in paths), f'{read}$t', f'{read}Resolve-Path {x}; $t', tool='PowerShell')
        # The path stands in a variable first, and the file is read by its plain name.
        full = [f'$full = {p.format(x)}; {read}' for p in (*paths, 'Resolve-Path {0}', '(Get-Item {0}).FullName')]
        self.runs(*(f + w for f in full for w in ('[IO.File]::WriteAllText($full, $t)', 'Set-Content $full $t', '$t | Set-Content -Path $full', '$t | Out-File $full')), tool='PowerShell')
        other = f"$full = Join-Path $PWD 'copy.txt'; {read}"
        self.stops('OWNER-LOCK', *(f + '$t; $full' for f in full), full[0] + 'Set-Content copy.txt $full; $t', other + "[IO.File]::WriteAllText($full, 'one'); $t", f"{read}[IO.File]::WriteAllText('copy.txt', $t); $t", tool='PowerShell')

    def test_edits_in_place_and_files_that_differ(self):
        x = 'app/noctq_expand.py'
        self.runs(*(f"perl {flags} 's/open line 3$/x/' {x}" for flags in ('-pi -e', '-i -pe', '-pi.bak -e', '-i.bak -pe', '-0pi -e', '-0777 -pi -e', '-lpi -e', '-Mutf8 -pi -e')), f"sed -i 's/open line 3$/x/' {x}", "perl -ne 'print' app/other.py")
        self.stops('OWNER-LOCK', f"perl -ne 'print if /def/' {x}", f"perl -pe 's/a/b/' {x}", f'perl -neprint {x}', f"perl -Mstrict -ne 'print' {x}", f"perl -0777 -ne 'print' {x}")
        self.runs(f'diff -q app/other.py {x}', f'diff --brief app/other.py {x}', f'diff -wq app/other.py {x} && echo same', f'cmp -s app/other.py {x}', 'diff app/other.py app/more.py')
        self.stops('OWNER-LOCK', f'diff app/other.py {x}', f'diff -u app/other.py {x}', f'diff --unified=0 app/other.py {x}')

    def test_a_program_that_prints_a_locked_file_is_told(self):
        self.assertIn('open_lines.py', self.told('''python -c "print(open('app/noctq_expand.py').read())"'''))
        self.assertEqual(self.told('''python -c "import ast; ast.parse(open('app/noctq_expand.py').read())"'''), '')

    def test_the_file_tools_of_desktop_commander(self):
        tool, file = 'mcp__plugin_desktop-commander_desktop-commander__', str(self.work / 'app/noctq_expand.py')
        for name, given in (('read_file', {'path': file}), ('read_file', {'path': file, 'offset': 19, 'length': 5}), ('read_file', {'path': file, 'offset': -30}), ('read_multiple_files', {'paths': ['x', file]}),
                            ('start_search', {'path': str(self.work / 'app'), 'pattern': 'RULE = "', 'searchType': 'content', 'literalSearch': True}), ('interact_with_process', {'pid': 1, 'input': f"Get-Content '{file}'"}),
                            ('edit_block', {'file_path': file, 'old_string': 'MORE = 1', 'new_string': 'MORE = 2'}), ('write_file', {'path': file, 'content': 'x'})):
            self.assertRegex(self.ask(tool + name, given) or '', 'OWNER-LOCK', name)
        for name, given in (('read_file', {'path': file, 'length': 20}), ('start_search', {'path': str(self.work / 'app'), 'pattern': 'RULE'}), ('write_file', {'path': file, 'content': 'x', 'mode': 'append'}), ('list_directory', {'path': file}),
                            ('start_search', {'path': str(self.work / 'app'), 'pattern': 'RULE', 'searchType': 'content', 'filePattern': '*.js'}), ('interact_with_process', {'pid': 1, 'input': 'print(1)'})):
            self.assertIsNone(self.ask(tool + name, given), name)
        listed = json.loads((ROOT / '.claude/settings.json').read_text('utf-8'))['hooks']['PreToolUse'][0]['matcher'].split('|')
        self.assertLessEqual({tool + n for n in ('read_file', 'read_multiple_files', 'start_search', 'interact_with_process', 'edit_block', 'write_file')} | {'mcp__claude-in-chrome__javascript_tool'}, set(listed))

    def test_folders_that_the_maintainer_closed(self):
        daily = self.main.parent / 'Daily'
        self.put(daily / 'data/history.json', '{}')
        read = lambda: [self.ask('Bash', {'command': f'cat "{daily.as_posix()}/data/history.json"'}), self.ask('Read', {'file_path': str(daily / 'data/history.json')}), self.ask('Grep', {'pattern': 'x', 'path': str(daily)})]  # noqa: E731
        with mock.patch.object(guard, 'HERE', self.work / 'tools'):
            self.assertEqual(read(), [None] * 3)
            self.put(self.main / guard.CLOSED_FOLDERS, f'# the daily one\n{daily}\n')
            self.addCleanup((self.main / guard.CLOSED_FOLDERS).unlink)
            for reason in read():
                self.assertRegex(reason or '', '不能讀的資料夾')
            self.runs('cat app/other.py', f'cat "{daily.as_posix()}2/x"', f'ls "{daily.as_posix()}"')

    def test_a_loop_does_not_hold_up_the_hook(self):
        started = time.monotonic()
        self.runs('for p in a b c d e f g h; do python -c "$p $p $p $p $p $p $p $p"; done', 'for a in 1 2 3 4 5 6 7 8 9; do for b in 1 2 3 4 5 6 7 8 9; do for c in 1 2 3 4 5 6 7 8 9; do for d in 1 2 3 4 5 6 7 8 9; do echo $a $b$c$d$a; done; done; done; done')
        self.assertLess(time.monotonic() - started, 1)

    def test_the_open_lines_can_be_read(self):
        self.runs("sed -n '26,40p;40q' app/noctq_expand.py", 'cat < app/other.py')
        self.runs('grep -n "def later" app/noctq_expand.py', 'grep -rn "one = " app', 'grep -n -o "OWNER-LOCK [A-Z]*" app/noctq_expand.py', 'grep -rln RULE app', 'grep -c RULE app/noctq_expand.py', 'sed -n 1,15p app/noctq_expand.py',
                  "sed -n '26,40p' app/noctq_expand.py", 'head -5 app/noctq_expand.py', 'tail -5 app/noctq_expand.py', "awk 'NR<21||NR>24' app/noctq_expand.py | grep def", 'sha256sum app/noctq_expand.py', 'cat app/noctq_expand.py | wc -l',
                  'cp app/noctq_expand.py x.py', 'python -m py_compile app/noctq_expand.py', 'grep -rn RULE app --exclude=noctq_expand.py --exclude=noctq_prompt.py', 'rg RULE app -g "!noctq_expand.py" -g "!noctq_prompt.py"',
                  'git diff -U0 app/noctq_expand.py', 'git grep RULE -- app ":!app/noctq_expand.py" ":!app/noctq_prompt.py"', 'grep -rn RULE app --include=*.js', 'git log --oneline -- app/noctq_expand.py', 'git diff --stat app/noctq_expand.py',
                  'python tools/open_lines.py app/noctq_expand.py --find RULE')
        for given in ({'offset': 1, 'limit': 20}, {'offset': 25}):
            self.assertIsNone(self.ask('Read', {'file_path': str(self.work / 'app/noctq_expand.py'), **given}))
        for given in ({'pattern': 'def later', 'output_mode': 'content'}, {'pattern': 'RULE'}, {'pattern': 'RULE', 'output_mode': 'content', 'glob': '*.js'}, {'pattern': 'RULE', 'output_mode': 'content', 'type': 'js'}):
            self.assertIsNone(self.ask('Grep', {'path': 'app', **given}), given)

    def test_locked_lines_are_not_changed(self):
        file = {'file_path': str(self.work / 'app/noctq_expand.py')}
        self.assertRegex(self.ask('Edit', {**file, 'old_string': 'MORE = 1', 'new_string': 'MORE = 2'}), '逐 byte')
        self.assertRegex(self.ask('Write', {**file, 'content': 'nothing\n'}), '逐 byte')
        self.assertIsNone(self.ask('Edit', {**file, 'old_string': 'open line 20\n', 'new_string': 'open line 20\nand another\n'}))
        self.assertIsNone(self.ask('Write', {**file, 'content': 'first\n' + LOCKED}))
        path = Path(file['file_path'])
        self.addCleanup(self.git, self.work, 'checkout', 'HEAD', '--', 'app/noctq_expand.py')
        self.put(path, LOCKED.replace('MORE = 1', 'MORE = 2'))  # By a script, for example.
        self.stops('逐 byte', 'git commit -am x', 'git add -A && git commit -m x')
        self.put(path, LOCKED.replace('line 3', 'line three'))
        self.runs('git commit -am x')

    def test_a_mended_merge_is_committed(self):
        name = 'app/noctq_expand.py'
        path, commits = self.work / name, ('git add -A && git commit --no-edit', f"git add {name} app/other.py && git commit -q -m 'Merge theirs'", f'git add {name}; git commit --no-edit', 'git commit -am x')
        start = self.git(self.work, 'rev-parse', 'HEAD')
        self.addCleanup(self.git, self.work, 'branch', '-D', 'theirs')
        self.addCleanup(self.git, self.work, 'switch', '-q', 'work')
        self.addCleanup(self.git, self.work, 'reset', '-q', '--hard', start)
        self.git(self.work, 'switch', '-q', '-c', 'theirs')
        self.put(path, LOCKED.replace('line 3\n', 'line of theirs\n').replace('later_9', 'later_theirs'))
        self.save(self.work, 'Theirs')
        self.git(self.work, 'switch', '-q', 'work')
        self.put(path, LOCKED.replace('line 3\n', 'line of ours\n'))
        self.save(self.work, 'Ours')
        with self.assertRaises(subprocess.CalledProcessError):
            self.git(self.work, 'merge', 'theirs')
        self.assertIn('<<<<<<<', path.read_text('utf-8'))
        mended = LOCKED.replace('line 3\n', 'line of both\n').replace('later_9', 'later_theirs')
        for added in (False, True):
            self.put(path, mended)
            self.runs(*commits)
            self.put(path, mended.replace('MORE = 1', 'MORE = 2'))
            self.stops('逐 byte', *commits)
            advice = re.search(r'git checkout -m -- \S+?\.py', self.ask('Bash', {'command': commits[0]}))
            self.assertNotIn('git checkout HEAD', self.ask('Bash', {'command': commits[0]}))
            self.git(self.work, *advice[0].split()[1:])
            self.assertIn('later_theirs', path.read_text('utf-8'), 'what the other side changed is still there')
            self.assertIn('<<<<<<<', path.read_text('utf-8'))
            self.put(path, mended)
            self.git(self.work, 'add', '-A')
        self.put(path, 'nothing\n')
        self.stops('逐 byte', 'git commit -am x')
        self.put(path, mended)
        self.runs(*commits)
        self.git(self.work, 'commit', '-qam', 'Merge theirs')
        self.put(path, 'nothing\n')
        self.stops('git checkout HEAD', 'git commit -am x')

    # Before a commit and a push

    def test_a_push_needs_a_scan(self):
        self.stops('掃描', 'git push', 'git push origin work', 'git push -u origin HEAD:refs/heads/work')
        self.runs('git push origin --delete old', 'git push --dry-run')
        scan = 'python tools/scan_private.py --untracked --commits'
        self.runs(f'{scan} && git push origin work', f'git add -A && git commit -qm x && {scan} && git push', f'set -e\n{scan}\ngit push')
        self.stops('掃描', f'{scan}; git push', f'{scan} | tail -1 && git push', f'{scan} && git commit -qm x && git push', 'python tools/scan_private.py && git push')
        note = self.main / '.git/noctq_scanned.d' / self.git(self.work, 'rev-parse', 'HEAD')
        self.put(note, 'words')
        self.addCleanup(shutil.rmtree, note.parent)
        self.runs('git push', 'git push origin work', 'git push -u origin HEAD:refs/heads/work')
        self.assertEqual(self.told('git push'), '')
        self.stops('掃描', 'git push origin main', 'git add -A && git commit -qm "New" && git push origin work', "git commit -m \"$(cat <<'EOF'\nDon't show it twice\nEOF\n)\" && git push origin work")
        self.stops('stash', "git commit -m \"$(cat <<'EOF'\nDon't show it twice\nEOF\n)\"\ngit stash pop")
        self.stops('掃描', 'git commit -qam New; git push', tool='PowerShell')
        self.put(note, 'no words')
        self.assertIn('個人字詞', self.told('git push'))
        self.git(self.work, 'commit', '-q', '--allow-empty', '-m', 'The same files')
        self.addCleanup(self.git, self.work, 'reset', '-q', 'HEAD~1')
        self.stops('掃描', 'git push')

    def test_a_page_without_a_word_in_the_guide_is_told_once(self):
        self.put(self.work / 'board_ui/board.js', '// another page\n')
        self.addCleanup(self.git, self.work, 'checkout', 'HEAD', '--', '.')
        said = {'hook_event_name': 'PreToolUse', 'tool_name': 'Bash', 'cwd': str(self.work), 'session_id': f'{os.getpid()}{time.time()}', 'tool_input': {'command': 'git commit -am x'}}
        first = guard.answer(said)['hookSpecificOutput']
        self.assertIn('GUIDE.md', first['additionalContext'])
        self.assertNotIn('permissionDecision', first)
        self.assertIsNone(guard.answer(said))

    # As Claude Code runs it

    def hook(self, said, *, env=None, raw=None, project=ROOT):
        settings = json.loads((ROOT / '.claude/settings.json').read_text('utf-8'))
        one = settings['hooks']['PreToolUse'][0]['hooks'][0]
        command = [sys.executable, *[a.replace('${CLAUDE_PROJECT_DIR}', str(project)) for a in one['args']]]
        return subprocess.run(command, input=raw if raw is not None else json.dumps(said).encode(), capture_output=True, env={**os.environ, **(env or {})}, timeout=30)

    def test_the_settings_run_it_in_time(self):
        said = {'hook_event_name': 'PreToolUse', 'tool_name': 'Bash', 'cwd': str(self.work), 'session_id': 'x', 'tool_input': {'command': 'git stash'}}
        done = self.hook(said)
        self.assertEqual((done.returncode, done.stderr), (0, b''))
        self.assertEqual(json.loads(done.stdout)['hookSpecificOutput']['permissionDecision'], 'deny')
        self.assertEqual(self.hook(said, env={'NOCTQ_GUARD': '0'}).stdout, b'')
        slow = {**said, 'tool_input': {'command': f'cd "{self.work.as_posix()}" || exit 1; ls app; git status; grep -rn one nothing; git log --oneline; grep -rn "one = " app; git log -p'}}
        took = []
        for _ in range(3):
            started = time.monotonic()
            self.assertEqual(self.hook(slow).returncode, 0)
            took.append(time.monotonic() - started)
        self.assertLess(min(took), 1)

    def test_a_broken_guard_holds_up_nobody(self):
        done = self.hook(None, raw=b'{ nonsense')
        self.assertEqual(done.returncode, 0)
        self.assertNotIn('permissionDecision', json.loads(done.stdout)['hookSpecificOutput'])
        self.assertIn('沒有查成', json.loads(done.stdout)['hookSpecificOutput']['additionalContext'])
        for raw in (b'null', b'[]', b'"x"', b'1'):
            self.assertEqual(self.hook(None, raw=raw).returncode, 0, raw)
        done = self.hook(None, raw=b'\xef\xbb\xbf' + json.dumps({'hook_event_name': 'PreToolUse', 'tool_name': 'Bash', 'cwd': str(self.work), 'tool_input': {'command': 'git stash'}}).encode())
        self.assertIn(b'deny', done.stdout)
        for given in ({}, {'command': None}, {'command': 'echo "never closed'}, {'command': "cat <<'EOF'\nno end"}, {'command': '$(((`'}, {'command': '\0'}, {'command': 'grep'}, {'command': 'git'}, {'command': 'cd'}, {'command': 'sed -n'}):
            with self.subTest(given=given):
                self.assertIsNone(self.ask('Bash', given))
                self.assertIsNone(self.ask('PowerShell', given))
        self.assertIsNone(self.ask('Bash', {'command': 'cat app/other.py'}, self.work / 'gone'))

    def test_a_folder_without_the_guard(self):
        """Python ends with 2 when a script is missing, and for a hook that means no. An older branch does not have the file."""
        said = {'hook_event_name': 'PreToolUse', 'tool_name': 'Bash', 'cwd': str(self.work), 'session_id': 'x', 'tool_input': {'command': 'git stash'}}
        done = self.hook(said, project=self.work)
        self.assertEqual((done.returncode, done.stdout, done.stderr), (0, b'', b''))
        self.put(self.main / 'tools/guard.py', 'print("the one of the main folder")\n')
        self.addCleanup((self.main / 'tools/guard.py').unlink)
        self.assertIn(b'main folder', self.hook(said, project=self.work).stdout)
        self.put(self.main / 'tools/guard.py', 'this is no program\n')
        self.assertNotIn(self.hook(said, project=self.work).returncode, (0, 2), 'an error that lets the command run')

    def test_everybody_hears_the_rules(self):
        for event in ('SessionStart', 'SubagentStart'):
            words = guard.answer({'hook_event_name': event, 'cwd': str(self.work)})['hookSpecificOutput']['additionalContext']
            self.assertLess(len(words), 4000)
            for tool in re.findall(r'"([^"]+/tools/\w+\.py)"', words):
                self.assertTrue(Path(tool).is_file(), tool)
            self.assertIn('open_lines.py"', words, 'an older worktree does not have it')
            self.assertIn(f'"{ROOT.as_posix()}/tools/guard.py" rules', words)
        self.put(self.work / 'AGENTS.md', 'rules')
        self.addCleanup((self.work / 'AGENTS.md').unlink)
        self.put(self.main / 'AGENTS.md', 'rules')
        self.addCleanup((self.main / 'AGENTS.md').unlink)
        named = guard.welcome(self.work).rpartition('完整規則：')[2]
        self.assertEqual(named, f'{self.work.as_posix()}/AGENTS.md')
        self.assertIsNone(self.ask('Read', {'file_path': named}), 'the way that is named is open')
        self.assertTrue(guard.welcome(self.main).endswith(' rules'), 'the copy of a closed tree is not named')
        said = subprocess.run([sys.executable, '-B', str(ROOT / 'tools/guard.py'), 'rules'], capture_output=True, check=True).stdout.decode()
        self.assertEqual(said.split(), (ROOT / 'AGENTS.md').read_text('utf-8').split())
        settings = json.loads((ROOT / '.claude/settings.json').read_text('utf-8'))['hooks']
        self.assertEqual(set(settings), {'PreToolUse', 'PostToolUse', 'SessionStart', 'SubagentStart'})
        for groups in settings.values():
            for one in [h for g in groups for h in g['hooks']]:
                self.assertLessEqual(one['timeout'], 10)
                self.assertNotIn('onFailure', one)
                self.assertIn('is_file()', one['args'][5], 'a missing file must not stop everything')


class OpenLines(unittest.TestCase):
    def test_sections_are_left_out_and_the_numbers_stay(self):
        got = list(open_lines.shown(LOCKED))
        self.assertNotIn(SECRET, str(got))
        self.assertEqual((len(got), got[19], got[20], got[21]), (41, (20, 'open line 20'), (21, None), (25, 'def later_1(): pass')))
        self.assertEqual(list(open_lines.shown(LOCKED, 19, 26))[1:3], [(20, 'open line 20'), (21, None)])

    def test_a_search_does_not_find_or_surround_them(self):
        self.assertEqual(list(open_lines.shown(LOCKED, find=re.compile('RULE|MORE'))), [])
        around = list(open_lines.shown(LOCKED, find=re.compile('line 20|later_1\\('), around=5))
        self.assertNotIn(SECRET, str(around))
        self.assertIn((21, None), around)

    def test_a_section_without_an_end(self):
        self.assertEqual(open_lines.sections('a\n# OWNER-LOCK BEGIN\nb\nc\n'), [(2, 4)])

    def test_a_section_without_a_beginning(self):
        self.assertEqual(open_lines.sections('a\n# OWNER-LOCK BEGN\nb\n# OWNER-LOCK END\nc\n'), [(1, 4)])
        self.assertEqual(open_lines.sections('# OWNER-LOCK BEGIN\n# OWNER-LOCK END\na\n# OWNER-LOCK END\nc\n'), [(1, 2), (3, 4)])

    def test_what_is_printed(self):
        with tempfile.TemporaryDirectory() as folder:
            def said(*words, text=LOCKED):
                (Path(folder) / 'a.py').write_text(text, 'utf-8')
                done = subprocess.run([sys.executable, '-B', str(ROOT / 'tools/open_lines.py'), str(Path(folder) / 'a.py'), *words], capture_output=True, check=True)
                self.assertNotIn(SECRET.encode(), done.stdout + done.stderr)
                return done.stdout.decode().splitlines(), done.stderr.decode()
            self.assertEqual((len(said()[0]), said()[1]), (41, ''))
            for words, first, last, many in ((('--lines', '19-26'), '19: ', '26: ', 5), (('--lines', '43-'), '43: ', '44: ', 2), (('--lines', '43'), '43: ', '43: ', 1), (('--lines', '-2'), '1: ', '2: ', 2), (('--find', 'line 20|later_1\\(', '-C', '5'), '15: ', '30: ', 13)):
                got = said(*(f'{words[0]}={words[1]}', *words[2:]))[0]
                self.assertEqual((got[0].startswith(first), got[-1].startswith(last), len(got)), (True, True, many), (words, got))
            self.assertIn('do not fit', said(text=LOCKED.replace('BEGIN', 'BEGN'))[1])


if __name__ == '__main__':
    unittest.main()
