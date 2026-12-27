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
                  'curl http://127.0.0.1:18212/ # not 18189')
        self.assertIsNone(self.ask('mcp__claude-in-chrome__navigate', {'url': 'http://127.0.0.1:18213/'}))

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
        self.runs('taskkill //F //PID 1234', 'kill 1234', 'kill $PID', 'kill -9 $!')
        self.runs('Stop-Process -Id 1234', 'Get-CimInstance Win32_Process | Where-Object CommandLine -match "wt-work" | ForEach-Object { Stop-Process -Id $_.ProcessId }',
                  'Get-Process python | Where-Object Path -like "*wt-work*" | Stop-Process', tool='PowerShell')

    # Git

    def test_the_shared_stash(self):
        self.stops('stash', 'git stash', 'git stash -u', 'git stash pop', 'git stash push', 'git stash clear', 'git stash drop', 'git stash apply', f'cd "{self.work}" && git stash && ls', 'git -C . stash pop', 'git stash apply stash@{0}')
        self.stops('stash', 'git stash; git checkout x', tool='PowerShell')
        self.runs('git stash list', 'git stash push -u -m "wt-work before the merge"', 'git stash list --format="%H %gs"', 'git stash apply 1234567890abcdef', 'git stash drop "stash@{2}"', 'echo git stash', 'grep -n "git stash" docs/GUIDE.md')

    def test_closed_commits(self):
        self.stops('提交', f'git show {self.old}', f'git show {self.old[:8]} --stat', f'git show {self.closed} --name-only', 'git show main', 'git show main:app/other.py', 'git diff main', 'git diff main..HEAD', 'git diff main HEAD -- app',
                   f'git diff {self.old}~1 HEAD', 'git log -p', 'git log -p -- app/other.py', 'git log --stat', 'git log -Sone', 'git log -G"one" --format=%h -2', 'git blame app/other.py', 'git format-patch main', 'git grep one main',
                   'git archive main', f'git -C "{self.work}" log -p main -1', 'git cat-file -p main:app/other.py')
        self.stops('提交', 'git diff', 'git diff HEAD~1', 'git grep one', cwd=self.main)
        self.runs('git log --oneline -20', 'git log --all --format="%h %ad %s"', 'git log -p -1', 'git log --stat -2', 'git show', 'git show HEAD --stat', f'git show {self.first}:app/more.py', f'git show -s {self.closed}', 'git diff', 'git diff --stat',
                  'git diff HEAD~1', f'git diff {self.fork}..HEAD', 'git diff --cached', 'git diff main...HEAD', 'git status', 'git merge-base main HEAD', 'git log main --format=%s', 'git grep one', 'git diff --quiet main', 'git branch --contains main', 'git fetch')
        self.runs('git status', 'git log --oneline', 'git merge work', cwd=self.main)

    def test_a_closed_tree_is_not_read(self):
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
        self.runs('cd ../wt-gone || exit 1; ls', 'cd ../wt-gone && ls', 'cd app; ls', 'mkdir -p new; cd new; ls', 'set -e\ncd ../wt-gone\nls', 'cd "$SOMEWHERE"; ls', 'cd ../wt-gone')

    # The locked sections

    def test_locked_lines_are_not_printed(self):
        self.stops('OWNER-LOCK', 'cat app/noctq_expand.py', 'grep -A 3 "open line 20" app/noctq_expand.py', 'grep -n RULE app/*.py', 'grep -rn "sealed" app', 'grep -rnE "RULE|x" .', 'sed -n 15,25p app/noctq_expand.py', 'sed "s/a/b/" app/noctq_prompt.py',
                   'head -30 app/noctq_expand.py', 'tail -n 22 app/noctq_expand.py', 'tail -n +10 app/noctq_expand.py', 'git show HEAD:app/noctq_expand.py', 'git grep RULE', 'git grep -n RULE -- app', 'git diff app/noctq_expand.py',
                   'cat app/noctq_expand.py | grep def', 'for f in app/noctq_expand.py; do cat $f; done', 'grep -v open app/noctq_expand.py', 'grep -rn "RU[L]E" app --include=*.py', 'rg "MORE" app', r'grep -n "nothing\|MORE" app/noctq_expand.py',
                   'awk "/def/" app/noctq_expand.py', 'ls app/*.py | xargs grep RULE')
        self.stops('OWNER-LOCK', 'Get-Content app/noctq_expand.py', 'Select-String -Path app/*.py -Pattern "RULE"', 'gc app/noctq_expand.py -TotalCount 30', 'Get-Content app/noctq_expand.py -Raw | Select-String def', tool='PowerShell')
        for given in ({}, {'offset': 10, 'limit': 20}, {'offset': 23}):
            self.assertRegex(self.ask('Read', {'file_path': str(self.work / 'app/noctq_expand.py'), **given}), 'OWNER-LOCK')
        for given in ({'path': 'app'}, {}, {'path': 'app/noctq_expand.py'}, {'glob': '*.{py,js}'}, {'path': 'app', 'type': 'py'}):
            self.assertRegex(self.ask('Grep', {'pattern': 'RULE', 'output_mode': 'content', **given}), 'OWNER-LOCK', given)
        self.assertRegex(self.ask('Grep', {'pattern': 'open line 20', 'output_mode': 'content', 'path': 'app', '-A': 2}), 'OWNER-LOCK')

    def test_the_open_lines_can_be_read(self):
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

    # Before a commit and a push

    def test_a_push_needs_a_scan(self):
        self.stops('掃描', 'git push', 'git push origin work', 'git push -u origin HEAD:refs/heads/work')
        self.runs('git push origin --delete old', 'git push --dry-run')
        note = self.main / '.git/noctq_scanned'
        note.write_text(self.git(self.work, 'rev-parse', 'HEAD^{tree}') + '\n')
        self.addCleanup(note.unlink)
        self.runs('git push', 'git push origin work', 'git push -u origin HEAD:refs/heads/work')
        self.stops('掃描', 'git push origin main')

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
            words = guard.answer({'hook_event_name': event})['hookSpecificOutput']['additionalContext']
            self.assertIn('AGENTS.md', words)
            self.assertLess(len(words), 4000)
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


if __name__ == '__main__':
    unittest.main()
