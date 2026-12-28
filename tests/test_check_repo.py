"""The checks of the repository find what went wrong before, and have nothing to say about the present code."""
import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import unittest.mock
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'tools')]
import alone  # noqa: E402
import check_repo as repo  # noqa: E402
import lab  # noqa: E402
import run_all  # noqa: E402

LOCK = '"""Words."""\n# OWNER-LOCK BEGIN\nA = 1\n# OWNER-LOCK END\nB = 2\n'
FILES = {
    'app/noctq_board.py': '"""Server."""\nASSETS = (\'board.css\', \'board.js\')\n',
    'app/noctq_video.py': '"""Videos."""\nFILES = (\'video.js\',)\n',
    'app/noctq_config.py': '"""Settings."""\nDEFAULTS = {\n    \'port\': 1,\n    \'port_two\': 2,\n}\n',
    'app/noctq_prompt.py': LOCK, 'app/noctq_expand.py': LOCK,
    'board_ui/index.html': '<link href="/static/board.css?v=1">\n<script src="/static/board.js?v=1"></script>\n',
    'board_ui/video.html': '<script src="/video/video.js?t=1"></script>\n',
    'board_ui/board.css': '/* The page. */\n', 'board_ui/board.js': "'use strict';\n// The page.\nconst names=['Qwen4 · Basalt'];\n", 'board_ui/video.js': '// Videos.\n',
    'noctq.example.json': json.dumps({'_port': 'Where. port_two is the other one.', 'port': 1, 'port_two': 2}),
    'tests/test_one.py': '"""One."""\nimport alone\nimport noctq_board\n',
    'tests/test_page.py': '"""Flows."""\nNAMES = \'home\', \'wall\'\n',
    'tests/page/flows.mjs': '// Flows.\nconst flows = {\n  async home() {\n  },\n  wall: () => {},\n};\n',
    'docs/GUIDE.md': '# 說明\n## 第一次 使用\n見[上面](#第一次-使用)、[開發](DEVELOPMENT.md#測試)、`app/noctq_board.py`、`board.js`、[站](https://example.com/x.md)。ComfyUI 的 `main.py`。\n',
    'docs/DEVELOPMENT.md': '# 開發\n## 測試\n',
}


class Repo(unittest.TestCase):
    def make(self, **changes):
        folder = tempfile.TemporaryDirectory(prefix='noctq-repo-', ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        for name, text in {**FILES, **changes.pop('files', {})}.items():
            if text is not None:
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_text(text, 'utf-8', newline='\n')
        return root

    def finds(self, files, *wanted):
        """Exactly these, each as (part of the place, part of the words)."""
        found = repo.check(self.make(files=files))
        self.assertEqual(len(found), len(wanted), found)
        for place, words in wanted:
            self.assertTrue(any(place in f.where and words in f.says for f in found), (place, words, found))

    def test_the_present_code_is_fine(self):
        self.assertEqual([f'{f.where}: {f.says}' for f in [*repo.check(), *repo.syntax(ROOT)]], [])

    def test_a_good_one_is_fine(self):
        self.finds({})

    def test_a_page_file_is_known_in_both_places(self):
        self.finds({'board_ui/new.js': '// New.\n'}, ('board_ui/new.js', 'ASSETS'))
        page = FILES['board_ui/index.html'] + '<script src="/static/new.js?v=1"></script>\n'
        self.finds({'board_ui/new.js': '// New.\n', 'board_ui/index.html': page}, ('index.html:3', '404'), ('board_ui/new.js', '還沒有登記'))
        listed = FILES['app/noctq_board.py'].replace("'board.js'", "'board.js', 'new.js'")
        self.finds({'board_ui/new.js': '// New.\n', 'app/noctq_board.py': listed}, ('board_ui/new.js', '沒有載入'))
        self.finds({'board_ui/new.js': '// New.\n', 'app/noctq_board.py': listed, 'board_ui/index.html': page})
        self.finds({'app/noctq_board.py': listed, 'board_ui/index.html': page}, ('index.html:3', '不存在'), ('noctq_board.py', '不在 board_ui'))
        self.finds({'board_ui/index.html': FILES['board_ui/index.html'] * 2}, ('index.html', '兩次'), ('index.html', '兩次'))
        self.finds({'app/noctq_video.py': '"""Videos."""\nPARTS = ()\n'}, ('noctq_video.py', '清單'), ('video.html', '404'), ('video.js', '還沒有登記'))

    def test_every_file_says_what_it_is_for(self):
        self.finds({'app/noctq_new.py': 'import os\n', 'board_ui/board.css': 'a{}\n'}, ('noctq_new.py:1', 'docstring'), ('board.css:1', '註解'))
        self.finds({'app/noctq_new.py': '#!/usr/bin/env python\n"""New."""\n', 'board_ui/board.css': '/* x */\n'})

    def test_every_test_file_says_it_too(self):
        self.finds({'tests/a.test.cjs': "'use strict';\nconst a=1;\n", 'tests/page/b.mjs': 'import a from "a";\n'}, ('a.test.cjs:1', '註解'), ('b.mjs:1', '註解'))
        self.finds({'tests/a.test.cjs': "'use strict';\n// A.\n", 'tests/page/b.mjs': '// B.\n'})

    def test_every_setting_is_in_the_example_and_explained(self):
        self.finds({'noctq.example.json': json.dumps({'_port': 'Where.', 'port': 1, 'port_two': 2})}, ('noctq.example.json', '沒有說明'))
        self.finds({'noctq.example.json': json.dumps({'_port': 'x', 'port': 1, 'gone': 3})}, ('noctq.example.json', '少了設定 port_two'), ('noctq.example.json', '有 gone'))

    def test_a_test_reads_its_own_settings_first(self):
        self.finds({'tests/test_two.py': '"""Two."""\nimport noctq_board\nimport alone\n'}, ('test_two.py:2', 'import alone'))
        self.finds({'tests/test_two.py': '"""Two."""\ndef test():\n    from noctq_board import x\n'}, ('test_two.py:3', 'import alone'))
        self.finds({'tests/test_two.py': '"""Two."""\nimport json, noctq_board\n'}, ('test_two.py:2', 'import alone'))
        self.finds({'tests/test_two.py': '"""Two."""\nimport importlib\nx = importlib.import_module("noctq_board")\n'}, ('test_two.py:3', 'import alone'))
        self.finds({'tests/test_two.py': '"""Two."""\nimport json\nfrom pathlib import Path\n'})

    def test_what_the_documents_name_is_there(self):
        self.finds({'docs/NEW.md': '[a](GONE.md)\n[b](DEVELOPMENT.md#沒有)\n`app/noctq_gone.py`\n`gone.js`\n`tests/test_one.py`\n'},
                   ('NEW.md:1', 'GONE.md'), ('NEW.md:2', '#沒有'), ('NEW.md:3', 'noctq_gone.py'), ('NEW.md:4', 'gone.js'))

    def test_links_that_work_on_the_web(self):
        self.finds({'docs/NEW.md': '[a](GUIDE.md#%E7%AC%AC%E4%B8%80%E6%AC%A1-%E4%BD%BF%E7%94%A8)\n[b](../../../issues)\n[c](#same-1)\n## Same\n## Same\n[d](../app)\n'})
        self.finds({'docs/NEW.md': '```\n# not a heading\n```\n[a](#not-a-heading)\n[b](#same-1)\n## Same\n'}, ('NEW.md:4', '#not-a-heading'), ('NEW.md:5', '#same-1'))

    @unittest.skipUnless(shutil.which('git'), 'needs Git')
    def test_what_everybody_else_gets(self):
        root = self.make(files={'.gitignore': '/cache/\n/HANDOFF*.md\n', 'HANDOFF-1.md': '`tools/old_probe.py` [x](gone.md)\n', 'cache/pic.md': 'x\n', 'docs/NEW.md': '[a](../cache/pic.md)\n[b](guide.md)\n[c](GUIDE.md)\n[d](../app)\n'})
        subprocess.run(['git', '-C', str(root), 'init', '-q'], check=True, capture_output=True)
        found = [f.where for f in repo.check(root)]
        self.assertEqual(found, ['docs/NEW.md:1', 'docs/NEW.md:2'], 'an ignored note is private, an ignored or misspelt file is a dead link')
        out = io.StringIO()
        out.reconfigure = lambda **_: None
        with contextlib.redirect_stdout(out):
            repo.main(['--root', str(root)])
        self.assertRegex(out.getvalue(), '還沒有 git add：.*docs/GUIDE.md')

    def test_the_syntax_of_the_page(self):
        root = self.make(files={'board_ui/board.js': '// The page.\nlet a = 1;\nlet b = ;\n'})
        with unittest.mock.patch.object(shutil, 'which', lambda _: None):
            self.assertEqual((len(repo.syntax(root)), repo.syntax(root, [root / 'board_ui/board.js'])), (1, []), 'asked for, and by the hook')
        if shutil.which('node'):
            self.assertEqual([f.where for f in repo.syntax(root)], ['board_ui/board.js:3'])

    def test_the_names_of_the_models(self):
        self.finds({'board_ui/board.js': '// The page.\nconst a="內建模型",b="去審查 8B";\n'}, ('board.js:2', 'Qwen4 · Basalt'))
        self.finds({'board_ui/board.js': "// The page.\nconst plain=s=>s.replace(/^去審查\\s*/,'');\n", 'board_ui/video.html': FILES['board_ui/video.html'] + '<button>去審查版</button>\n'})

    def test_a_flow_that_never_runs(self):
        self.finds({'tests/page/flows.mjs': '// Flows.\nconst flows = {\n  async home() {\n  },\n  async lost() {\n  },\n};\n'}, ('flows.mjs:5', 'lost'))
        self.finds({'tests/page/flows.mjs': '// Flows.\nconst flows = {\n  async home() {\n    await flows.part([1]);\n  },\n  async part(sizes) {\n  },\n  async lost({p}) {\n    if (p) {\n    }\n  },\n};\n'}, ('flows.mjs:8', 'lost'))

    def test_two_of_the_same_name(self):
        one = '"""A."""\nimport unittest\n\n\nclass A(unittest.TestCase):\n    def test_a(self):\n        pass\n'
        self.finds({'tests/test_a.py': one + '\n    async def test_a(self):\n        pass\n'}, ('test_a.py:9', '第 6 行'))
        self.finds({'tests/test_a.py': one + '\n\nclass B(unittest.TestCase):\n    def test_a(self):\n        def test_a():\n            pass\n'})  # Another class, and one inside of another.
        self.finds({'tests/page/flows.mjs': '// Flows.\nconst flows = {\n  async home() {\n  },\n  async home() {\n  },\n};\n'}, ('flows.mjs:5', '有兩個'))

    def test_the_signs_of_a_locked_section(self):
        self.finds({'app/noctq_prompt.py': LOCK.replace('END', 'BEGIN')}, ('noctq_prompt.py', '成對'))

    def test_one_file_at_a_time_for_the_hook(self):
        root = self.make(files={'board_ui/new.js': '// New.\nlet a = ;\n', 'board_ui/other.js': '// Other.\n', 'app/noctq_bad.py': '"""Bad."""\ndef x(:\n'})
        found = repo.about(root, root / 'board_ui/new.js')
        self.assertEqual({f.file for f in found}, {'board_ui/new.js'})
        self.assertIn('還沒有登記', found[0].says)
        self.assertEqual(any('語法' in f.says for f in found), bool(shutil.which('node')))
        self.assertIn('語法', repo.about(root, root / 'app/noctq_bad.py')[0].says)
        self.assertEqual(repo.about(root, root / 'app/noctq_config.py'), [])

    @unittest.skipUnless(shutil.which('git'), 'needs Git')
    def test_the_locked_sections_since_a_commit(self):
        root = self.make()
        for words in (['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x']):
            subprocess.run(['git', '-C', str(root), '-c', 'core.autocrlf=false', *words], check=True, capture_output=True)
        path = root / 'app/noctq_expand.py'
        path.write_text(LOCK.replace('B = 2', 'B = 3'), 'utf-8', newline='\n')
        self.assertEqual(list(repo.locked_since(root, 'HEAD')), [])
        path.write_text(LOCK.replace('A = 1', 'A = 3'), 'utf-8', newline='\n')
        out = io.StringIO()
        out.reconfigure = lambda **_: None
        with contextlib.redirect_stdout(out):
            self.assertEqual(repo.main(['--root', str(root), '--locked-since', 'HEAD']), 1)
        self.assertIn('noctq_expand.py', out.getvalue())
        self.assertNotIn('A = ', out.getvalue())


class Settings(unittest.TestCase):
    GOOD = {'board_port': 18300, 'comfy_url': 'http://127.0.0.1:18301', 'ollama_url': 'http://127.0.0.1:18302', 'basalt_url': 'http://127.0.0.1:18303/', 'other_ollama_url': ''}

    def test_a_test_never_gets_an_address_of_the_daily_workbench(self):
        self.assertEqual(alone.own_ports(self.GOOD), self.GOOD)
        for key in self.GOOD:
            with self.assertRaisesRegex(ValueError, key):
                alone.own_ports({k: v for k, v in self.GOOD.items() if k != key})
        for key, value in (('board_port', 18189), ('comfy_url', 'http://127.0.0.1:18188'), ('basalt_url', 'http://127.0.0.1:18191/'), ('other_ollama_url', 'http://127.0.0.1:11434')):
            with self.assertRaisesRegex(ValueError, key):
                alone.own_ports({**self.GOOD, key: value})
        self.assertEqual(alone.MAIN, {18188, 18189, 18190, 18191, 18886})
        for port in alone.MAIN:
            with self.assertRaisesRegex(ValueError, 'ollama_url'):
                alone.own_ports({**self.GOOD, 'ollama_url': f'http://127.0.0.1:{port}'})

    def test_the_services_of_a_test_ask_too(self):
        with tempfile.TemporaryDirectory() as folder, self.assertRaisesRegex(ValueError, 'comfy_url'):
            lab.Environment(folder, comfy_url='http://127.0.0.1:18188')


class Runner(unittest.TestCase):
    def go(self, *codes, groups=1):
        """What run_all.py says when the groups end with these codes, one run after the other."""
        left, out = list(codes), io.StringIO()
        case = unittest.TestSuite([type(f'Case{n}', (unittest.TestCase,), {'test': lambda self: None})('test') for n in range(groups)])
        with unittest.mock.patch.object(run_all, 'run', lambda workers, group: (group, left.pop(0), 'the reason', 1)), \
                unittest.mock.patch.object(run_all, 'Together', unittest.mock.Mock), \
                unittest.mock.patch.object(unittest.defaultTestLoader, 'discover', lambda _: case), contextlib.redirect_stdout(out), self.assertRaises(SystemExit) as end:
            run_all.run_tests([])
        self.assertEqual(left, [])
        return end.exception.code, out.getvalue()

    def test_a_busy_computer_is_not_a_broken_program(self):
        code, said = self.go(0)
        self.assertEqual((bool(code), 'UNSTEADY' in said), (False, False))
        self.assertIn(ROOT.name, said.splitlines()[0])
        code, said = self.go(1, 0)
        self.assertEqual((bool(code), 'UNSTEADY' in said, '0 failed groups' in said), (False, True, True))
        code, said = self.go(1, 1)
        self.assertEqual((bool(code), 'UNSTEADY' in said, 'failed again, alone' in said), (True, False, True))

    def test_several_groups(self):
        code, said = self.go(1, 1, 0, 1, groups=2)
        self.assertEqual((bool(code), said.count('UNSTEADY'), '1 failed groups, 1 unsteady' in said), (True, 1, True))
        code, said = self.go(*[1] * 7, groups=7)
        self.assertEqual((bool(code), '7 failed groups' in said), (True, True), 'a broken program is not tried again')
        self.go(*[1] * 12, groups=6)

    def test_who_waits_for_a_browser_keeps_nobody_from_working(self):
        turns, order, held = run_all.Turns(1), [], threading.Event()

        def work(name, first):
            with turns.one(first):
                order.append(name)
        with turns.one():
            threads = [threading.Thread(target=work, args=('another one', False)), threading.Thread(target=work, args=('with its browser', True))]
            for thread in threads:
                thread.start()
                held.wait(.1)
        for thread in threads:
            thread.join(5)
        self.assertEqual(order, ['with its browser', 'another one'])
        self.assertEqual((turns.free, turns.first), (1, 0))
        self.assertEqual([run_all.browsers([name]) for name in ('test_page.PageTest.test_looks', 'test_page.PageTest.test_trash', 'test_lease.LeaseTest.test_x')], [2, 1, 0])

    def test_the_second_tries_come_to_an_end(self):
        with unittest.mock.patch.object(run_all, 'PATIENCE', -1):
            code, said = self.go(1, 1, groups=2)
        self.assertEqual((bool(code), said.count('not tried again')), (True, 2))

    def test_an_unsteady_test_is_seen_in_ci(self):
        for value, seen in (('true', True), ('', False)):
            with unittest.mock.patch.dict('os.environ', GITHUB_ACTIONS=value):
                self.assertEqual('::warning' in self.go(1, 0)[1], seen)

    def test_the_first_line_never_ends_the_run(self):
        with unittest.mock.patch.object(run_all.subprocess, 'run', side_effect=FileNotFoundError):
            self.assertIn('no commit', run_all.place())
        done = subprocess.run([sys.executable, '-B', '-c', 'import sys;sys.path.insert(0,sys.argv[1]);import run_all;run_all.place=lambda:chr(10003);run_all.run_tests=lambda w:print(run_all.place());run_all.main()', str(ROOT / 'tests')],
                              capture_output=True, env={**os.environ, 'PYTHONIOENCODING': 'cp950', 'PYTHONUTF8': '0'})
        self.assertEqual((done.returncode, done.stdout.strip()), (0, b'\\u2713'), done.stderr)


if __name__ == '__main__':
    unittest.main()
