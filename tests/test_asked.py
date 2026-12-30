"""What a training asks its models before it learns: how it is kept, how the page gets it, and that it goes nowhere else."""
import asyncio
import contextlib
import json
import sys
import tempfile
import threading
import time
import unittest
import zipfile
from pathlib import Path
from unittest import mock
from urllib.parse import quote

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app'), str(Path(__file__).resolve().parents[1] / 'tools')]
import alone  # noqa: E402, F401
import noctq_asked as asked
import noctq_backup as backup
import noctq_daily as daily
import noctq_helper as helper
import noctq_training as training
import train_style as tool
from lab import Environment, picture, png
from noctq_basalt import Away
from noctq_lease import LeaseBusy
from test_daily import KINDS, Bench

PNG = b'a picture'


class Asked(unittest.TestCase):
    """The module, with questions that a test answers itself."""

    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True))) / 'training-asked'
        self.addCleanup(asked.end)
        self.addCleanup(asked._picture.set, None)
        self.addCleanup(asked._logged.clear)
        asked._logged.clear()

    def ask(self, request, *pieces, system='rules', whole=True, error=None, answer=None, sent=True, **how):
        """One question. pieces: what the model writes, (True,) for a piece of a thought, or a number of seconds to wait."""
        async def model():
            if tell := helper.at_work.get():
                await asyncio.to_thread(tell, False)
                if sent:
                    tell(True)
            heard = helper.listens.get() or (lambda piece, thought=False: None)
            for piece in pieces:
                if isinstance(piece, (int, float)):
                    await asyncio.sleep(piece)
                elif piece == (True,):
                    heard('', thought=True)
                else:
                    heard(piece)
            if error:
                raise error
            return ''.join(p for p in pieces if isinstance(p, str)) if answer is None else answer
        with asked.question(system, request, {'helper': 'builtin', 'png': PNG, **how}) as over:
            said = asyncio.run(model())
            over(said, whole)
        return said

    def rows(self, file='a.png', name='style', key='k', **more):
        return asked.course(self.home, name, file, key=key, **more)

    def test_a_question_is_kept_with_all_that_belongs_to_it(self):
        asked.begin(self.home, 'style', 'k')
        asked.picture('a.png')
        with contextlib.ExitStack():
            asked.during('第 1 份')(self.ask)('what is there?', '人物：', '一位少年', tokens=300, temperature=.01, first='one picture', helper='basalt:Fast')
            asked.during('找手')(self.ask)('where?', 'a hand', system='point')
        out = self.rows()
        first, second = out['rows']
        self.assertEqual({k: first[k] for k in ('n', 'stage', 'try', 'model', 'tokens', 'heat', 'picture', 'asked', 'said', 'end')},
                         {'n': 1, 'stage': '第 1 份', 'try': 1, 'model': 'basalt:Fast', 'tokens': 300, 'heat': .01, 'picture': True, 'asked': 'what is there?', 'said': '人物：一位少年', 'end': 'ok'})
        self.assertEqual([k for k in ('cut', 'wrong', 'why', 'loop', 'sure', 'think') if k in first], [], 'what there is nothing to say about is not in the line')
        self.assertLessEqual({'waited', 'first', 'seconds', 'at', 'thought'}, {*first})
        self.assertEqual((second['stage'], second['tokens'], second['heat'], second['model']), ('找手', 600, .2, 'Qwen3-VL 8B · ComfyUI'), 'what is not said is what ask() takes by itself')
        self.assertEqual(out['rules'], {first['rule']: 'one picture\n\nrules', second['rule']: 'point'}, 'a large model gets the line about the picture first')
        self.assertIsNone(out['now'])

    def test_a_rule_is_there_once_for_a_run_and_comes_once(self):
        asked.begin(self.home, 'style', 'k')
        for file in ('a.png', 'b.png'):
            asked.picture(file)
            for n in range(3):
                self.ask(f'{n}', 'yes')
        folder, = self.home.iterdir()
        self.assertEqual(sorted(p.name.partition('-')[0] for p in folder.iterdir()), ['a.png.jsonl', 'b.png.jsonl', 'rule', 'run.json'])
        whole = self.rows()
        self.assertEqual(([r['n'] for r in whole['rows']], len(whole['rules'])), ([1, 2, 3], 1))
        later = self.rows(since=2, run=whole['run'])
        self.assertEqual(([r['n'] for r in later['rows']], later['from'], later['rules']), ([3], 2, {}))
        self.assertEqual(self.rows(since=3, run=whole['run'])['rows'], [])
        self.assertEqual(self.rows(since=2, run='of another run')['from'], 0, 'then all of it comes anew')

    def test_an_answer_grows_and_a_thought_is_only_counted(self):
        asked.begin(self.home, 'style', 'k')
        asked.picture('a.png')
        seen, over = [], threading.Event()

        def look():
            while not over.wait(.05):
                if now := self.rows()['now']:
                    seen.append(now)
        with mock.patch.object(asked, 'EVERY', .1):
            watcher = threading.Thread(target=look)
            watcher.start()
            self.ask('long', .3, (True,), (True,), .3, '一', .3, '二', '三', .5)
            over.set()
            watcher.join()
        states = list(dict.fromkeys(now['state'] for now in seen))
        self.assertEqual(states[-3:], ['read', 'think', 'write'])
        self.assertEqual([now['said'] for now in seen if now['state'] == 'write'][-1], '一二三', 'also the piece behind which nothing comes for a while')
        self.assertEqual({now['thought'] for now in seen if now['state'] == 'write'}, {2})
        self.assertTrue(all(now['said'] == '' for now in seen if now['state'] == 'think'))
        self.assertGreater(seen[-1]['seconds'], 1)
        row, = self.rows()['rows']
        self.assertEqual((row['said'], row['thought']), ('一二三', 2))
        self.assertAlmostEqual(row['first'], .3, delta=.25)

    def test_the_wait_for_the_card_is_no_time_of_the_model_and_no_second_try(self):
        asked.begin(self.home, 'style', 'k')
        asked.picture('a.png')
        for error in (LeaseBusy('busy'), Away('no engine')):
            with self.assertRaises(type(error)):
                self.ask('once', error=error, sent=isinstance(error, Away))
            now = self.rows()['now']
            self.assertEqual((now['state'], now['n'], now['try'], self.rows()['rows']), ('engine' if isinstance(error, Away) else 'wait', 1, 1, []))
        time.sleep(.3)
        self.ask('once', 'yes')
        row, = self.rows()['rows']
        self.assertEqual((row['n'], row['try'], row['end']), (1, 1, 'ok'))
        self.assertGreaterEqual(row['waited'], .3)
        self.assertGreaterEqual(row['seconds'], row['waited'])

    def test_a_second_try_says_why(self):
        asked.begin(self.home, 'style', 'k')
        asked.picture('a.png')
        with self.assertRaises(RuntimeError):
            self.ask('x', '一半', error=RuntimeError('和模型的連線中斷'))
        asked.again('failed')
        self.ask('x', '简体')
        asked.again('script')
        self.ask('x', '繁體')
        self.ask('y', 'yes')
        self.assertEqual([(r['try'], r.get('why'), r['end'], r.get('wrong'), r['said']) for r in self.rows()['rows']],
                         [(1, None, 'failed', '和模型的連線中斷', '一半'), (2, 'failed', 'ok', None, '简体'), (3, 'script', 'ok', None, '繁體'), (1, None, 'ok', None, 'yes')])

    def test_the_words_of_the_model_count_and_not_what_the_program_makes_of_them(self):
        asked.begin(self.home, 'style', 'k')
        asked.picture('a.png')
        self.ask('judge', '1｜對\n', '2｜錯', answer='1｜0.03\n2｜0.91', odds=('錯', '對'))
        self.ask('boxes', '{"boxes": [1, 2', answer='', whole=False)
        self.ask('in one piece', answer='all of it')
        self.assertEqual([(r['said'], r.get('sure'), r.get('cut', False)) for r in self.rows()['rows']], [('1｜對\n2｜錯', '1｜0.03\n2｜0.91', False), ('{"boxes": [1, 2', None, True), ('all of it', None, False)])

    def test_the_questions_of_the_folder_belong_to_no_picture(self):
        asked.begin(self.home, 'style', 'k')
        asked.picture('a.png')
        asked.during(asked.LIST)(self.ask)('which points?', 'hair', png=None)
        self.ask('and here?', 'yes')
        out = asked.listed(self.home, 'style', 'k')
        self.assertEqual(([p['file'] for p in out['pictures']], out['folder']['count'], out['folder']['stage']), (['a.png'], 1, '清單'))
        self.assertEqual([r['asked'] for r in self.rows(asked.FOLDER)['rows']], ['which points?'])
        self.assertEqual(asked.files(self.home, 'style'), ['a.png', 'folder'])

    def test_several_pictures_at_once_do_not_get_mixed_up(self):
        asked.begin(self.home, 'style', 'k')

        def work(file):
            asked.picture(file)
            for n in range(12):
                asked.during(f'第 {n % 3 + 1} 份')(self.ask)(f'{file} {n}', file, f' {n}')
        threads = [threading.Thread(target=work, args=(f'{n}.png',)) for n in range(6)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        numbers = []
        for n in range(6):
            rows = self.rows(f'{n}.png')['rows']
            self.assertEqual([(r['asked'], r['said'], r['stage'], r['try']) for r in rows], [(f'{n}.png {m}', f'{n}.png {m}', f'第 {m % 3 + 1} 份', 1) for m in range(12)])
            numbers += [r['n'] for r in rows]
        self.assertEqual(sorted(numbers), [*range(1, 73)])
        self.assertEqual(asked._logged, set())

    def test_the_list_puts_those_in_work_first_and_names_every_fault(self):
        asked.begin(self.home, 'style', 'k')
        asked.picture('done.png')
        self.ask('1', 'yes')
        with self.assertRaises(RuntimeError):
            self.ask('2', error=RuntimeError('broken'))
        asked.again('failed')
        self.ask('2', *['她的手放在桌上，'] * 9, whole=False)
        asked.picture('later.png')
        self.ask('1', 'yes')
        path = next(self.home.iterdir()) / 'later.png.jsonl'
        row = json.loads(path.read_text('utf-8'))
        with path.open('a', encoding='utf-8') as lines:
            lines.write(json.dumps({**row, 'n': 90, 'at': row['at'] - 150, 'seconds': 75, 'waited': 10}) + '\n' + json.dumps({**row, 'n': 91, 'at': row['at'] - 75, 'seconds': 75, 'waited': 20}) + '\n{"n": 92, "sta')
        asked.picture('now.png')
        halted = threading.Event()

        def hang():
            asked.picture('now.png')
            with contextlib.suppress(tool.Stopped):
                self.ask('1', 'yes, ', *[.05] * 60, error=tool.Stopped())
            halted.set()
        thread = threading.Thread(target=hang)
        thread.start()
        deadline = time.monotonic() + 5
        while not self.rows('now.png')['now'] or self.rows('now.png')['now']['state'] != 'write':
            self.assertLess(time.monotonic(), deadline)
            time.sleep(.05)
        out = asked.listed(self.home, 'style', 'k')
        self.assertEqual([p['file'] for p in out['pictures']], ['now.png', 'later.png', 'done.png'])
        now, later, done = out['pictures']
        self.assertEqual((now['now']['state'], now['halt'], now['count']), ('write', False, 1))
        self.assertEqual({k: later[k] for k in ('count', 'slow', 'failed', 'again', 'cut', 'loop', 'now')}, {'count': 3, 'slow': 1, 'failed': 0, 'again': 0, 'cut': 0, 'loop': 0, 'now': None}, 'the wait for the card is not slow')
        self.assertEqual({k: done[k] for k in ('count', 'slow', 'failed', 'again', 'cut', 'loop')}, {'count': 3, 'slow': 0, 'failed': 1, 'again': 1, 'cut': 1, 'loop': 1})
        # The process is gone. What was being answered is still there, and nobody takes it for work that goes on.
        gone = asked.listed(self.home, 'style', None)['pictures'][0]
        self.assertEqual((gone['file'], gone['now'], gone['halt']), ('now.png', None, True))
        self.assertEqual((self.rows('now.png', key=None)['now']['over'], self.rows('now.png', key=None)['now']['said']), (True, 'yes, '))
        thread.join()
        self.assertTrue(halted.is_set())
        self.assertEqual([(r['end'], r['said']) for r in self.rows('now.png')['rows']], [('stopped', 'yes, ')])
        self.assertTrue(asked.listed(self.home, 'style', 'k')['pictures'][0]['halt'], 'the person stopped it here')

    def test_three_runs_stay_and_one_that_asks_nothing_pushes_none_out(self):
        for n in range(5):
            asked.begin(self.home, f'style {n % 2}', f'{n}')
            asked.picture('a.png')
            if n != 3:
                self.ask(f'run {n}', 'yes')
            asked.end()
            time.sleep(.01)
        self.assertEqual([json.loads((p / 'run.json').read_text('utf-8'))['key'] for p in sorted(self.home.iterdir())], ['1', '2', '4'])
        self.assertEqual(self.rows(name='style 0', key=None)['rows'][0]['asked'], 'run 4', 'the newest one')
        asked.forget(self.home, 'style 0')
        self.assertEqual([len([*self.home.iterdir()]), asked.files(self.home, 'style 0'), asked.files(self.home, 'style 1')], [1, [], ['a.png']])
        self.assertEqual(self.rows(name='style 0'), {'run': None, 'from': 0, 'rows': [], 'rules': {}, 'now': None, 'work': False, 'folder': None})
        asked.forget(self.home, 'nobody knows this one')

    def test_a_picture_that_the_newest_run_did_not_touch_keeps_its_older_course(self):
        for file in ('a.png', 'b.png'):
            asked.begin(self.home, 'style', file)
            asked.picture(file)
            self.ask(file, 'yes')
            time.sleep(.01)
        self.assertEqual([(p['file'], p['old']) for p in asked.listed(self.home, 'style', None)['pictures']], [('b.png', False), ('a.png', True)])
        self.assertEqual(self.rows('a.png')['rows'][0]['asked'], 'a.png')

    def test_a_picture_that_waits_for_the_list_of_the_folder(self):
        asked.begin(self.home, 'style', 'old')
        asked.picture('a.png')
        self.ask('from the last run', 'yes')
        time.sleep(.01)
        asked.begin(self.home, 'style', 'k')
        seen = {}

        def look():
            time.sleep(.8)
            seen.update(work=self.rows(work=True), idle=self.rows(), folder=self.rows(asked.FOLDER), listed=asked.listed(self.home, 'style', 'k'))
        reader = threading.Thread(target=look)
        reader.start()
        asked.during(asked.LIST)(self.ask)('which lines?', '人物\n', 1.4, '頭髮')
        reader.join()
        self.assertEqual((seen['work']['rows'], seen['work']['now'], seen['work']['folder']['state']), ([], None, 'write'), 'what an older run asked is not what happens now')
        self.assertGreater(seen['work']['folder']['seconds'], .1)
        self.assertEqual([r['asked'] for r in seen['idle']['rows']], ['from the last run'], 'and it can still be read as long as the picture is not in work')
        self.assertEqual((seen['folder']['now']['said'], seen['folder']['folder']), ('人物\n', None))
        self.assertEqual((seen['listed']['folder']['now']['state'], [p['file'] for p in seen['listed']['pictures']]), ('write', ['a.png']))
        self.assertIsNone(self.rows(work=True)['folder'], 'the list is there')

    def test_no_error_in_here_reaches_the_run(self):
        asked.begin(self.home, 'style', 'k')
        asked.picture('a.png')
        with self.assertLogs(asked.log, 'WARNING') as told, mock.patch.object(asked.json, 'dumps', side_effect=OSError('the private words of somebody')):
            self.assertEqual([self.ask('x', 'yes'), self.ask('x', 'yes')], ['yes', 'yes'])
        self.assertEqual([line for line in told.output if 'private' in line], [])
        self.assertEqual(len(told.output), 1, 'the same kind is told once')
        asked._logged.clear()
        with self.assertLogs(asked.log, 'WARNING'), mock.patch.object(asked.os, 'replace', side_effect=OSError('full')):
            self.assertEqual(self.ask('y', 'yes'), 'yes')
        self.assertEqual(self.rows()['rows'][-1]['asked'], 'y', 'only the copy of the moment was lost')
        asked._logged.clear()
        with self.assertLogs(asked.log, 'WARNING'), mock.patch.object(asked.Question, 'words', side_effect=KeyError('odd')), self.assertRaisesRegex(RuntimeError, 'the real one'):
            self.ask('z', error=RuntimeError('the real one'))
        asked.end()
        self.assertEqual(self.ask_without_a_run(), 'yes')

    def ask_without_a_run(self):
        with asked.question('rules', 'x', {'helper': 'builtin'}) as over:
            over('yes', True)
        self.assertIsNone(helper.at_work.get())
        self.assertIsNone(helper.listens.get())
        asked.again('failed')
        return 'yes'

    def test_a_reader_that_holds_the_file_costs_nothing_but_a_copy(self):
        asked.begin(self.home, 'style', 'k')
        asked.picture('a.png')
        self.ask('first', 'yes')
        folder, = self.home.iterdir()
        path = folder / 'a.png.now'
        path.write_text('{}')
        with path.open():
            self.ask('second', 'yes')
        self.assertEqual([r['asked'] for r in self.rows()['rows']], ['first', 'second'])
        self.assertIsNone(self.rows()['now'], 'what is left of it has the number of a question that is over')

    def test_who_runs_in_circles(self):
        hand = '她的手放在桌上，'
        for text, words, least in (
                (hand * 7, '她的手放在桌上', 7),
                ('人物：一位少年，' + hand * 7 + '她的手', '她的手放在桌上', 7),
                ('好' * 40, '好', 40),
                ('對\n' * 20, '對', 19),
                ('背景是一片藍色的天空，有雲。' * 5, '背景是一片藍色的天空', 5),
                ('\n'.join(f'{n}. 背景有一棵很高的樹' for n in range(1, 9)), '背景有一棵很高的樹', 8),
                ('，'.join(f'畫面左側的手握著杯子，{x}' for x in '一二三四五六'), '畫面左側的手握著杯子', 6),
                ('the hand holds a cup, ' * 6, 'the hand holds a cup', 5),
                ('{"boxes":[' + '{"label":"手","bbox_2d":[1,2,3,4]},' * 30, '手', 30)):
            with self.subTest(text=text[:30]):
                found = asked.repeated(text)
                self.assertIsNotNone(found)
                self.assertIn(words, found[0])
                self.assertGreaterEqual(found[1], least)
        for text in ('', '對', '無', '1｜對\n2｜對\n3｜對\n4｜對\n5｜對\n6｜對\n7｜對\n8｜對\n9｜對\n10｜對', '\n'.join(f'{n}｜0.0{n % 7}' for n in range(1, 30)), '\n'.join(f'{n}｜看不出來' for n in range(1, 30)),
                     '人物：一位少年，站著\n頭髮：黑色短髮\n眼睛：棕色眼睛看著畫面左下方\n衣服：白色長袖襯衫，襯衫領口敞開', '……………………………………', '- - - - - - - - - - - -', '1｜左邊的人\n2｜左邊的人\n3｜右邊的人\n4｜右邊的人',
                     '{"boxes":[' + ','.join(f'{{"label":"手","bbox_2d":[{n},{n + 5},{n + 90},{n + 200}]}}' for n in range(1, 30)) + ']}'):
            with self.subTest(text=text[:30]):
                self.assertIsNone(asked.repeated(text))
        began = time.monotonic()
        for text in ('甲乙丙' * 8000, ''.join(chr(0x4e00 + n * n % 9973) for n in range(30000))):
            asked.repeated(text)
        self.assertLess(time.monotonic() - began, 3, 'also in an answer of thirty thousand letters')


class Run(unittest.TestCase):
    """The hooks in the real functions of a run, without a model."""

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        self.enterContext(mock.patch.multiple(training, HOME=self.root / 'style-training', LORAS=self.root / 'loras'))
        self.enterContext(mock.patch.object(tool, 'say'))
        self.enterContext(mock.patch.multiple(tool, LOOK_AGAIN=.01, BREATH=.01, LONGEST=.01))
        self.addCleanup(asked.end)
        asked.begin(training.questions(), 'style', 'k')
        asked.picture('a.png')
        (training.HOME / 'style').mkdir(parents=True)
        self.chosen = {**training.settings(training.HOME / 'style'), '描述模型': 'builtin'}

    def rows(self, file='a.png'):
        return asked.course(training.questions(), 'style', file, key='k')['rows']

    def test_where_it_is(self):
        self.assertEqual(training.questions(), self.root / 'training-asked')
        with mock.patch.object(training, 'HOME', training.CONFIG.data_dir / 'style-training'):
            self.assertEqual(training.questions(), training.CONFIG.data_dir / 'training-asked')

    def test_a_blank_answer_and_foreign_characters_are_told_apart(self):
        answers = iter([RuntimeError('本機模型的回覆是空白的'), ('这是简体字', True), ('這是繁體字', True)])

        async def ask(system, request, **how):
            helper.at_work.get()(True)
            said = next(answers)
            if isinstance(said, Exception):
                raise said
            return said
        with mock.patch.object(tool, 'ask', ask), mock.patch.object(tool, 'traditional', lambda text: text):
            self.assertEqual(tool.answered('rules', PNG, self.chosen), '這是繁體字')
        self.assertEqual([(r['try'], r.get('why'), r['end'], r['said']) for r in self.rows()], [(1, None, 'failed', ''), (2, 'failed', 'ok', '这是简体字'), (3, 'script', 'ok', '這是繁體字')])
        self.assertGreaterEqual(self.rows()[1]['heat'], .5, 'the second try is asked in another way, and that is seen')

    def test_after_the_last_try_the_next_question_is_a_new_one(self):
        async def ask(system, request, **how):
            return '这是简体字', True
        with mock.patch.object(tool, 'ask', ask), mock.patch.object(tool, 'traditional', lambda text: text):
            tool.answered('rules', PNG, self.chosen)
            tool.answered('other rules', PNG, self.chosen)
        self.assertEqual([r['try'] for r in self.rows()], [1, 2, 1, 2])

    def test_every_step_has_its_name(self):
        """Whatever a step asks: its questions carry the name of that step, and the one after it has its own again."""
        def ask_now(*of, **more):
            with asked.question('rules', 'x', {'helper': 'builtin'}) as over:
                over('yes', True)
        with mock.patch.multiple(tool, extra=mock.Mock(side_effect=lambda *of, **more: ask_now() or ''), listen=mock.DEFAULT):
            tool.hands(PNG, self.chosen)
            tool.listed_once(training.HOME / 'style', self.chosen)
        names = {tool.hands: '找手', tool.closer: '細看', tool.listed_once: '清單', tool.settled: '合成 · 對照圖片', tool.composed: '合成 · 重寫成一份', tool.proven: '合成 · 核對', tool.merged: '合成 · 照你的要求', tool.compare: '檢查', tool.correct: '修正', tool.write_out: '寫描述'}
        self.assertEqual([r['stage'] for r in self.rows()], ['找手'])
        self.assertEqual([r['stage'] for r in self.rows(asked.FOLDER)], ['清單'])
        for step, name in names.items():
            with self.subTest(name=name):
                seen = []
                asked.during(name)(lambda: seen.append(asked.stage.get()))()
                self.assertEqual((seen, asked.stage.get()), ([name], ''))
                self.assertTrue(hasattr(step, '__wrapped__'), 'the step is named where it begins')


class Workbench(unittest.TestCase):
    """The real program, the fake engine, and what the page gets."""

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.addClassCleanup(cls.temporary.cleanup)
        cls.env = Environment(cls.temporary.name, 'main', ollama=True, basalt=True).start()
        cls.addClassCleanup(cls.env.stop)
        cls.kept = cls.env.folder / 'data' / 'training-asked'
        cls.env.call('/api/models', {'ask': 'Fast-35B-Uncensored'})  # This starts the engine, so that a test can tell it what to answer.

    def get(self, path, code=200):
        got, answer = self.env.call('/api/training/' + quote(path, safe='/?=&*'))
        self.assertEqual(got, code, answer)
        return answer

    def send(self, path, body=None):
        got, answer = self.env.call('/api/training/' + quote(path), body or {})
        self.assertEqual(got, 200, answer)
        return answer

    def until(self, look, seconds=60):
        deadline = time.monotonic() + seconds
        while not (found := look()):
            self.assertLess(time.monotonic(), deadline)
            time.sleep(.1)
        return found

    def style(self, name, model, pictures=1, **more):
        self.send(name + '/create')
        self.send(name + '/settings', {'描述長度': 'usual', '去背': False, '描述模型': model, '檢查模型': model, **more})
        for n in range(pictures):
            self.send(name + '/picture', {'file': f'{n}.png', 'data': png(picture((640, 480), (n * 40, 90, 60)))})

    def test_a_whole_run(self):
        for model, engine in (('basalt:Fast-35B-Uncensored', 'basalt_url'), ('ollama', 'ollama_url')):
            with self.subTest(model=model):
                name, before = f'過程 {engine}', self.env.call('/api/training-progress')[1]
                self.style(name, model, 2, 寫幾份=2)
                self.assertEqual((self.get(name)['asked'], self.get(name + '/asked'), self.get(name + '/asked/0.png')['rows']), ([], {'pictures': [], 'folder': None}, []))
                self.env.control(engine, answer='人物：一位少年，站著\n頭髮：黑色短髮\n衣服：白色長袖襯衫\n背景：藍色的牆')
                self.send(name + '/run', {'step': 'describe'})
                self.until(lambda: not self.get(name)['run']['going'])
                self.assertEqual(self.get(name)['asked'], ['0.png', '1.png'])
                out = self.get(name + '/asked')
                self.assertEqual(sorted(p['file'] for p in out['pictures']), ['0.png', '1.png'])
                for row in out['pictures']:
                    self.assertEqual((row['now'], row['halt'], row['failed']), (None, False, 0))
                    course = self.get(f'{name}/asked/{row["file"]}')
                    self.assertEqual(len(course['rows']), row['count'])
                    stages = list(dict.fromkeys(r['stage'] for r in course['rows']))
                    self.assertEqual(stages[:4], ['找手', '第 1 份', '第 2 份', '合成 · 對照圖片'])
                    self.assertIn('合成 · 重寫成一份', stages)
                    self.assertEqual({r['rule'] for r in course['rows']}, {*course['rules']})
                    self.assertTrue(all(r['picture'] and r['asked'] and r['said'] and r['end'] == 'ok' and r['seconds'] >= r['waited'] for r in course['rows']), course['rows'])
                    if engine == 'basalt_url':
                        self.assertTrue(all('first' in r for r in course['rows']), 'every answer came piece by piece')
                        judged = next(r for r in course['rows'] if r.get('sure'))
                        self.assertIn('1｜對', judged['said'])
                        self.assertIn('1｜0.', judged['sure'])
                    half = self.get(f'{name}/asked/{row["file"]}?from={row["count"] - 1}&run={course["run"]}')
                    self.assertEqual((half['rows'], half['rules'] == {} or list(half['rules']) == [course['rows'][-1]['rule']]), (course['rows'][-1:], True))
                # Whoever may only ask how far a run is hears nothing of all this.
                after = self.env.call('/api/training-progress')[1]
                self.assertLessEqual({*after}, {'going', 'ended', 'failed', 'stopped', 'step', 'phase', 'done', 'total', 'left', 'after', 'began', 'elapsed', 'loss', 'curve', 'stopping', 'settings'}, before)
                said = json.dumps(after, ensure_ascii=False)
                self.assertFalse([word for word in (name, '0.png', '少年', '找手', '合成') if word in said], said)
                self.assertFalse([p for p in (self.env.folder / 'data/style-training').rglob('*') if p.suffix in ('.jsonl', '.now') or 'asked' in p.name], 'nothing of it lies in the training')
                # A training that is deleted takes it along.
                self.assertTrue([*self.kept.iterdir()])
                self.send(name + '/forget')
                self.assertEqual([*self.kept.iterdir()], [])

    def test_what_is_answered_right_now(self):
        fast = 'basalt:Fast-35B-Uncensored'
        self.style('正在寫', fast, 2, 寫幾份=1)
        self.env.control('basalt_url', answer='人物：一位少年，站著，手放在膝蓋上，看著畫面左下方。背景是藍色的牆，牆上有一扇窗', pace=.06)
        self.addCleanup(self.env.control, 'basalt_url', pace=0, answer='人物：一位少年，站著')
        self.send('正在寫/run', {'step': 'describe'})
        grows = []

        def look():
            for row in self.get('正在寫/asked')['pictures']:
                if (now := self.get(f'正在寫/asked/{row["file"]}')['now']) and now['said']:
                    grows.append((row['file'], now['n'], now['said']))
            return len({said for file, n, said in grows if (file, n) == grows[0][:2]}) > 2
        self.until(look)
        same = [said for file, n, said in grows if (file, n) == grows[0][:2]]
        self.assertTrue(all(later.startswith(earlier) for earlier, later in zip(same, same[1:])), same)
        busy = self.until(lambda: [p for p in self.get('正在寫/asked')['pictures'] if p['now']])
        self.assertIn(busy[0]['now']['state'], ('wait', 'read', 'write'))
        self.send('正在寫/stop')
        self.until(lambda: not self.get('正在寫')['run']['going'])
        ends = [self.get(f'正在寫/asked/{p["file"]}') for p in self.get('正在寫/asked')['pictures']]
        self.assertTrue(any(end['rows'] and end['rows'][-1]['end'] == 'stopped' for end in ends), 'the last question says that the person stopped it')
        self.assertTrue(all(end['now'] is None for end in ends))
        self.send('正在寫/forget')

    def test_who_asks_for_what_is_not_there(self):
        self.style('空的', 'ollama')
        self.assertEqual(self.get('沒有這個/asked', 404), {'error': '找不到這個訓練。'})
        self.assertEqual(self.get('沒有這個/asked/a.png', 404), {'error': '找不到這張圖。'})
        self.assertEqual(self.env.call('/api/training/' + quote('空的') + '/asked/..%5Crun')[0], 404)
        for query in ('?from=-1', '?from=x', '?from=9', '?run=x&from=4', ''):
            self.assertEqual(self.get('空的/asked/0.png' + query)['rows'], [], query)
        self.assertEqual(self.get('空的/asked/*')['rows'], [])
        self.send('空的/forget')


class Backup(Bench):
    PASS = {}

    def test_it_is_in_no_backup(self):
        """Questions with a mark in them lie in the data folder, beside a training that a backup takes. Nothing that it collects holds them, and nothing comes from their folder."""
        mark = 'a mark that only the questions have'
        self.job(1, 'words of the history')
        self.train('style')
        asked.begin(training.questions(), 'style', 'k')
        self.addCleanup(asked.end)
        asked.picture('mum.png')
        with asked.question(mark, mark, {'helper': 'builtin'}) as over:
            over(mark, True)
        self.assertEqual(training.questions(), self.base / 'training-asked')
        there = [p for p in training.questions().rglob('*') if p.is_file()]
        self.assertGreater(sum(mark.encode() in p.read_bytes() for p in there), 1)

        class Nothing:
            files = set()

            def holds(self, name):
                return False
            lora = holds
        pieces = daily.gather(KINDS, Nothing(), everything=True)
        self.assertIn(daily.TRAININGS, [p.kind for p in pieces])
        for n, piece in enumerate(pieces):
            goal = self.root / f'piece{n}.zip'
            if piece.make:
                piece.make(goal)
                with zipfile.ZipFile(goal) as z:
                    self.assertFalse([name for name in z.namelist() if 'asked' in name or mark.encode() in z.read(name)], piece.kind)
            else:
                self.assertNotIn('training-asked', piece.path.parts)
                self.assertNotIn(mark.encode(), piece.path.read_bytes())
        self.assertFalse([path for path, _ in backup.training_parts('style') if 'training-asked' in path.parts])
        goal = self.root / 'to give away.zip'
        backup.pack({'name': 'style', 'look': None, 'loras': [], 'training': 'style', 'shots': []}, goal)
        with zipfile.ZipFile(goal) as z:
            self.assertTrue(z.namelist())
            self.assertFalse([name for name in z.namelist() if mark.encode() in z.read(name)])


if __name__ == '__main__':
    unittest.main()
