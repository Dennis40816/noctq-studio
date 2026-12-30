"""tools/measure_close_look.py with a model that is made up: no model server, no graphics card."""
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'tests'), str(ROOT / 'app'), str(ROOT / 'tools')]
import alone  # noqa: E402, F401
import measure_close_look as measure
import noctq_harness
import noctq_training as training
import train_style as tool

# A copy of the program without its history has no older instructions to compare with.
HAS_BEFORE = subprocess.run(['git', '-C', str(ROOT), 'cat-file', '-e', f'{measure.BEFORE}^{{commit}}'], capture_output=True).returncode == 0


@unittest.skipUnless(HAS_BEFORE, f'needs the commit {measure.BEFORE}')
class MeasureCloseLook(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (self.root / 'pictures').mkdir()
        Image.new('RGB', (640, 640), (120, 90, 60)).save(self.root / 'pictures' / '一.png')
        self.enterContext(mock.patch.object(tool, 'say'))
        self.enterContext(mock.patch.multiple(tool, ENOUGH=1, LOOK_AGAIN=.01))
        self.enterContext(mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})))

    def test_the_old_instructions_are_those_from_before_and_come_back(self):
        chosen, now = {**training.DEFAULTS, '指示語言': '中文'}, (noctq_harness.LOOKS, tool.LOOKS, noctq_harness.CHINESE)
        with measure.instructions(False):
            said = ''.join(noctq_harness.speak(look, chosen) for look in tool.LOOKS)
            self.assertEqual(tool.LOOKS, noctq_harness.LOOKS)
            self.assertNotIn('重心', said)
            self.assertNotIn('長條物', said)
            self.assertEqual(re.findall('[A-Za-z]{2,}', said), [], 'all of it is still in Chinese')
        self.assertEqual((noctq_harness.LOOKS, tool.LOOKS, noctq_harness.CHINESE), now)
        self.assertIn('重心', noctq_harness.speak(tool.LOOKS[0], chosen))

    def test_three_ways_side_by_side_with_their_numbers(self):
        systems = []

        async def ask(system, request, **how):
            systems.append(system)
            if system == tool.POINT:
                return '[{"label":"頭","bbox_2d":[460,160,540,240]}]', True
            if system.startswith(noctq_harness.speak(tool.CLOSE, training.DEFAULTS)[:40]):
                return '1｜戴著金色耳環', True
            if system == tool.JUDGE:
                return '\n'.join(f'{n}｜對' for n in range(1, 30)), True
            if '人物：' in system:
                return '人物：一位少年，坐在木椅上', True
            return '無', True
        with mock.patch.object(tool, 'ask', ask):
            results = measure.main([str(self.root / 'pictures'), str(self.root / 'out'), '--model', 'ollama', '--drafts', '1'])
            self.assertIs(tool.ask, ask, 'what was replaced is back')
        ways = results['一.png']
        self.assertEqual(list(ways), ['舊指示', '新指示', '新指示＋細看'])
        self.assertEqual([w['failed'] for w in ways.values()], ['', '', ''])
        self.assertEqual(['耳環' in w['words'] for w in ways.values()], [False, False, True])
        self.assertEqual([w['closer'] for w in ways.values()], [[], [], ['戴著金色耳環']])
        self.assertEqual(ways['新指示＋細看']['questions'], ways['新指示']['questions'] + 1, 'one question more')
        self.assertEqual(ways['新指示＋細看']['phrases'], ways['新指示']['phrases'] + 1)
        self.assertEqual(sum('重心' in system for system in systems), 2, 'only the two new ways tell of the rules')
        report = (self.root / 'out' / '比較.md').read_text('utf-8')
        for part in ('舊指示 | 新指示 | 新指示＋細看', '每張秒數', '戴著金色耳環', '## 一.png'):
            self.assertIn(part, report)
        self.assertTrue((self.root / 'out' / ways['舊指示']['picture']).is_file())
        self.assertEqual(json.loads((self.root / 'out' / 'results.json').read_text('utf-8')), results)
        with mock.patch.object(tool, 'ask', ask), self.assertRaises(SystemExit):
            measure.main([str(self.root / 'pictures'), str(self.root / 'out'), '--model', 'ollama'])

    def test_the_built_in_model_cannot_be_measured(self):
        with self.assertRaises(SystemExit):
            measure.main([str(self.root / 'pictures'), str(self.root / 'out'), '--model', 'builtin'])


if __name__ == '__main__':
    unittest.main()
