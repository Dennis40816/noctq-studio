"""The checks of the repository find what went wrong before, and have nothing to say about the present code."""
import contextlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'tools')]
import alone  # noqa: E402
import check_repo as repo  # noqa: E402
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
    'tests/page/flows.mjs': 'const flows = {\n  async home() {\n  },\n  wall: () => {},\n};\n',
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

    def test_every_setting_is_in_the_example_and_explained(self):
        self.finds({'noctq.example.json': json.dumps({'_port': 'Where.', 'port': 1, 'port_two': 2})}, ('noctq.example.json', '沒有說明'))
        self.finds({'noctq.example.json': json.dumps({'_port': 'x', 'port': 1, 'gone': 3})}, ('noctq.example.json', '少了設定 port_two'), ('noctq.example.json', '有 gone'))

    def test_a_test_reads_its_own_settings_first(self):
        self.finds({'tests/test_two.py': '"""Two."""\nimport noctq_board\nimport alone\n'}, ('test_two.py:2', 'import alone'))
        self.finds({'tests/test_two.py': '"""Two."""\ndef test():\n    from noctq_board import x\n'}, ('test_two.py:3', 'import alone'))
        self.finds({'tests/test_two.py': '"""Two."""\nimport json\n'})

    def test_what_the_documents_name_is_there(self):
        self.finds({'docs/NEW.md': '[a](GONE.md)\n[b](DEVELOPMENT.md#沒有)\n`app/noctq_gone.py`\n`gone.js`\n`tests/test_one.py`\n'},
                   ('NEW.md:1', 'GONE.md'), ('NEW.md:2', '#沒有'), ('NEW.md:3', 'noctq_gone.py'), ('NEW.md:4', 'gone.js'))

    def test_the_names_of_the_models(self):
        self.finds({'board_ui/board.js': '// The page.\nconst a="內建模型",b="去審查 8B";\n'}, ('board.js:2', 'Qwen4 · Basalt'))
        self.finds({'board_ui/board.js': "// The page.\nconst plain=s=>s.replace(/^去審查\\s*/,'');\n", 'board_ui/video.html': FILES['board_ui/video.html'] + '<button>去審查版</button>\n'})

    def test_a_flow_that_never_runs(self):
        self.finds({'tests/page/flows.mjs': 'const flows = {\n  async home() {\n  },\n  async lost() {\n  },\n};\n'}, ('flows.mjs:4', 'lost'))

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


class Runner(unittest.TestCase):
    def go(self, *codes):
        """What run_all.py says when the group ends with these codes, one run after the other."""
        left, out = list(codes), io.StringIO()
        case = unittest.TestSuite([unittest.FunctionTestCase(lambda: None)])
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


if __name__ == '__main__':
    unittest.main()
