"""Several pictures in work at the same time, without a graphics card. A made-up model answers at different speeds, and it knows every picture by its colour."""
import asyncio
import contextlib
import io
import itertools
import json
import os
import random
import re
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app'), str(Path(__file__).resolve().parents[1] / 'tools')]
import alone  # noqa: E402, F401
import noctq_basalt
import noctq_harness as harness
import noctq_helper
import noctq_training as training
import train_style as tool
from test_several import KINDS, lines

THINGS = '蘋果 香蕉 西瓜 鳳梨 草莓 葡萄 檸檬 櫻桃 芒果 木瓜 番茄 南瓜'.split()  # Every picture shows one of them, and no other picture has it.


class AtOnce(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        config = {'large': {'basalt:Fast': 'Fast', 'ollama': 'own-qwen4:32k'}, 'vision_model': ''}
        self.enterContext(mock.patch.multiple(training, HOME=self.root / 'style-training', LORAS=self.root / 'loras', CONFIG=mock.Mock(**config)))
        self.enterContext(mock.patch.dict(training.CHOICES, dict.fromkeys(training.MODELS, ('builtin', 'ollama', 'basalt:Fast'))))
        self.enterContext(mock.patch.object(tool, 'CONFIG', mock.Mock(helper_clip='', keep_model_seconds=0, **config)))
        self.enterContext(mock.patch.object(tool, 'smaller', lambda data, look: data.getvalue()))
        self.enterContext(mock.patch.object(tool.LEASE, 'cool'))
        self.enterContext(mock.patch.object(tool, 'measure'))  # It asks ComfyUI.
        self.enterContext(mock.patch.multiple(tool, LOOK_AGAIN=.01, BREATH=.01, LONGEST=.01, at_once=lambda helper: self.seats if helper.startswith('basalt:') else 1, granted=lambda: self.granted))
        self.out = self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        self.seats, self.granted, self.wrong, self.together, self.slow = 4, 4, {}, 0, lambda thing, kind: random.uniform(0, .02)
        self.folder = training.HOME / '我的'
        self.folder.mkdir(parents=True)
        self.settle()
        self.asked, self.now, self.most, self.models, self.lock = [], [], 0, set(), threading.Lock()
        self.enterContext(mock.patch.object(tool, 'ask', self.answer))
        self.addCleanup(lambda: self.assertEqual([t.name for t in threading.enumerate() if t.name.startswith('NoctQ picture')], [], 'nobody works on after the end'))

    def settle(self, **more):
        training.change(self.folder, {'去背': False, '描述模型': 'basalt:Fast', '檢查模型': 'basalt:Fast', '描述長度': 'rich', '指示語言': '原本', '自動修正': True, '寫幾份': 3, **more})

    def add(self, count=8, ending='.png'):
        """{file: what it shows}"""
        made = {}
        for n in range(count):
            Image.new('RGB', (640, 480), (n * 20, 90, 60)).save(self.folder / f'{n:02}{ending}')
            made[f'{n:02}{ending}'] = THINGS[n]
        return made

    async def answer(self, system, request, *, helper, png=None, seat=None, **how):
        """The model. It says what it was shown just now, and never remembers anything."""
        kind = next((k for k in KINDS if system.startswith(getattr(harness, k)[:150].split('%s')[0])), 'WRITE')
        thing = png and THINGS[Image.open(io.BytesIO(png)).getpixel((0, 0))[0] // 20]
        with self.lock:
            self.asked.append((thing, kind, request, seat, helper))
            self.now.append((seat, thing, helper))
            self.most = max(self.most, len(self.now))
            self.models.add(frozenset(helper for _, _, helper in self.now))
            second = len({seat for thing, _, _, seat, _ in self.asked if thing}) > 1  # Until then the first one is alone, because it loads the model.
        try:
            deadline = time.monotonic() + 30
            while second and self.most < self.together and time.monotonic() < deadline:
                await asyncio.sleep(.005)  # Nobody gets an answer before so many are in work, however busy the computer is.
            await asyncio.sleep(self.slow(thing, kind))
            if error := self.wrong.get(thing):
                raise error
        finally:
            with self.lock:
                self.now.remove((seat, thing, helper))
        said = lines(request)
        if kind == 'JUDGE':
            return ''.join(f'{n}｜{0 if not re.search("|".join(THINGS), p) or thing in p else 1:.2f}\n' for n, p in said), True
        if kind == 'FINAL':
            return '人物：' + '，'.join(p for _, p in said), True
        if kind in ('WRITE', 'REVISE'):
            return f'人物：一位拿著{thing}的少年，坐著\n頭髮：黑色短髮\n衣服：印著{thing}的藍色外套\n背景：畫著{thing}的牆壁', True
        return {'LIST': '人物，頭髮，眼睛，衣服，姿勢，背景，光線，構圖，配件', 'OBEY': '1｜有', 'POINT': ''}.get(kind, '無'), True

    def words(self, file):
        return training.words_of(self.folder / file)

    def own(self, made):
        """Every description tells of its own picture, and of no other one."""
        for file, thing in made.items():
            self.assertEqual({t for t in THINGS if t in self.words(file)}, {thing}, file)

    def until(self, condition, seconds=10):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            if condition():
                return
            time.sleep(.01)
        self.fail('condition not reached')

    @contextlib.contextmanager
    def running(self, *what, step='describe'):
        """The run in a thread, as the page sees it from another process."""
        ends = []

        def work():
            try:
                tool.run('我的', step, *what)
            except BaseException as exc:
                ends.append(exc)
        thread = threading.Thread(target=work)
        thread.start()
        try:
            yield ends
        finally:
            thread.join(30)
            self.assertFalse(thread.is_alive())

    def test_nothing_of_one_picture_gets_into_another(self):
        for more in ({}, {'寫幾份': 1}, {'寫幾份': 1, '自動修正': False}, {'純提示': True, '描述方向': '描述這張圖'}):
            with self.subTest(**more):
                made = self.add(12)
                for file in self.folder.glob('*.txt'):
                    file.unlink()
                for file in self.folder.glob('*.json'):
                    file.unlink()
                self.settle(**more)
                self.asked, self.most, self.together = [], 0, 4
                # The first ones are the slowest, so later ones overtake them all the time.
                self.slow = lambda thing, kind: (.1 if more.get('純提示') else .02) + random.uniform(0, .004 * (12 - THINGS.index(thing)) if thing else .02)
                tool.run('我的', 'describe')
                self.own(made)
                self.assertEqual((self.most, self.granted), (4, 4), 'they were in work together')
                for thing, kind, request, *_ in self.asked:
                    self.assertLessEqual({t for t in THINGS if t in request}, {thing}, f'{kind} was asked with words of another picture')
                self.assertLessEqual(len([kind for _, kind, *_ in self.asked if kind == 'LIST']), 1, 'the list for all of them is made once')
                self.assertEqual({p['file']: (p['checked'], p['doubts']) for p in training.detail('我的')['pictures']} if not more.get('純提示') else {}, dict.fromkeys(made, (True, [])) if not more.get('純提示') else {})
                self.assertEqual((training.state()['doing'], training.last('我的')['failed'], training.state().get('gave_up')), ([], False, []))

    def test_every_picture_asks_all_its_questions_from_one_seat(self):
        self.add(10)
        tool.run('我的', 'describe')
        seats = {}
        for thing, _, _, seat, _ in self.asked:
            if thing:
                seats.setdefault(seat, []).append(thing)
        self.assertEqual({*seats}, {1, 2, 3, 4})
        for seat, things in seats.items():
            runs = [thing for thing, _ in itertools.groupby(things)]
            self.assertEqual(len(runs), len({*runs}), f'seat {seat} came back to a picture, so the engine had to read it again: {runs}')
        self.assertEqual(len({(seat, thing) for seat, things in seats.items() for thing in things}), 10, 'and no picture had two seats')

    def test_one_at_a_time_is_as_it_was(self):
        made = self.add(4)
        self.seats, orders, threads = 1, [], set()
        real = tool.write_out
        with mock.patch.object(tool, 'write_out', lambda path: (threads.add(threading.current_thread()), real(path))[1]), mock.patch.object(tool, 'granted', side_effect=AssertionError('nobody asks the engine')):
            for helper in ('basalt:Fast', 'ollama'):
                self.settle(描述模型=helper, 檢查模型=helper)
                for file in self.folder.glob('*.txt'):
                    file.unlink()
                self.asked = []
                tool.run('我的', 'describe', tool.ALL)
                self.own(made)
                orders.append([thing for thing, _ in itertools.groupby(thing for thing, kind, *_ in self.asked if thing)])
                self.assertEqual({seat for *_, seat, _ in self.asked}, {None}, 'the questions are the same as before')
        self.assertEqual((orders, self.most, threads), ([[*made.values()]] * 2, 1, {threading.current_thread()}), 'one after the other, in their order, without a second thread')
        self.assertEqual(training.state()['doing'], [])
        self.assertNotIn('at once', ' '.join(training.state()['spans']))

    def test_only_basalt_does_several(self):
        with mock.patch.multiple(noctq_helper.noctq_ollama, MODELS={'ollama': 'big', 'basalt:Fast': 'Fast'}), mock.patch.object(noctq_basalt, 'MODELS', {'Fast': 'x'}):
            for options, many in (({}, 4), ({'max-running': 1}, 1), ({'max-running': 6}, 6), ({'max-running': 'auto'}, 1)):
                with mock.patch.object(noctq_basalt.CONFIG, 'basalt_options', options):
                    self.assertEqual([noctq_helper.at_once(helper) for helper in ('basalt:Fast', 'ollama', 'builtin', 'clip')], [many, 1, 1, 1], options)

    def test_a_training_that_remembers_a_model_that_is_gone_gets_one_on_basalt(self):
        def now(main, large, *names):
            with mock.patch.multiple(noctq_helper.CONFIG, vision_model=main, large=large):
                return [noctq_helper.still(name) for name in names]
        self.assertEqual(now('new:1', {'ollama': 'new:1', 'basalt:Fast': 'Fast'}, 'ollama', 'ollama:new:1', 'ollama:old:1', 'basalt:Fast', 'builtin', None), ['ollama', 'ollama', 'basalt:Fast', 'basalt:Fast', 'builtin', None])
        self.assertEqual(now('', {'basalt:Fast': 'Fast'}, 'ollama', 'ollama:old:1', 'basalt:Gone'), ['basalt:Fast', 'basalt:Fast', 'basalt:Gone'])
        self.assertEqual(now('', {'ollama:new:1': 'new:1', 'basalt:Fast': 'Fast'}, 'ollama', 'ollama:new:1'), ['basalt:Fast', 'ollama:new:1'], 'the main one is gone, and another one of Ollama stays what it is')
        self.assertEqual(now('new:1', {'ollama': 'new:1', 'ollama:third:1': 'third:1'}, 'ollama:old:1'), ['ollama'], 'without Basalt it is the first one that is left')
        self.assertEqual(now('', {}, 'ollama'), ['ollama'])

    def test_two_models_are_never_asked_at_the_same_time(self):
        made = self.add(6)
        for writer, checker, most in (('basalt:Fast', 'ollama', 4), ('ollama', 'basalt:Fast', 4), ('ollama', 'builtin', 1)):
            with self.subTest(writer=writer, checker=checker):
                for file in (*self.folder.glob('*.txt'), *self.folder.glob('*.json')):
                    file.unlink()
                self.settle(描述模型=writer, 檢查模型=checker, 描述長度='usual')
                self.asked, self.most, self.models, self.slow = [], 0, set(), lambda thing, kind: .3 if most > 1 else .01  # Long enough to meet each other on a busy computer.
                tool.run('我的', 'describe')
                self.own(made)
                self.assertEqual({len(some) for some in self.models}, {1})
                self.assertEqual([helper for helper, _ in itertools.groupby(helper for *_, helper in self.asked)], [writer, checker], 'each of them is loaded once')
                self.assertEqual(self.most, most)
                self.assertEqual(len({thing for thing, _, _, seat, helper in self.asked if helper == checker}), 6)
                self.assertEqual({seat is None for *_, seat, helper in self.asked if not helper.startswith('basalt:')}, {True})

    def test_the_first_one_loads_the_model_alone(self):
        self.add(6)
        self.granted, alone = None, []

        def slow(thing, kind):
            alone.append(len(self.now))
            if len(alone) == 5:
                self.granted = 2  # The card has no room for four.
            return .01
        self.slow = slow
        tool.run('我的', 'describe')
        self.assertEqual((set(alone[:5]), self.most), ({1}, 2), 'and then only as many as the engine has room for')

    def test_a_stop_ends_all_of_them_and_keeps_what_is_written(self):
        made = self.add(10)
        self.settle(寫幾份=1, 自動修正=False)
        self.slow = lambda thing, kind: .02 if THINGS.index(thing or '蘋果') < 3 else 60
        with self.running() as ends:
            self.until(lambda: len(self.now) == 4 and all(self.words(file) for file in [*made][:3]))
            began = time.monotonic()
            (training.HOME / 'stop').touch()
        self.assertLess(time.monotonic() - began, 4)
        self.assertEqual((ends, self.now), ([], []), 'every question was given up')
        self.own({file: made[file] for file in [*made][:3]})
        self.assertEqual([self.words(file) for file in [*made][3:]], [''] * 7)
        view = training.last('我的')
        self.assertEqual((view['text'][:3], view['failed'], training.state()['doing']), ('已停止', False, []))
        # Pressed again, it does the others.
        self.slow = lambda thing, kind: 0
        self.asked = []
        tool.run('我的', 'describe')
        self.own(made)
        self.assertFalse({thing for thing, kind, *_ in self.asked if kind == 'WRITE'} & {*THINGS[:3]}, 'nothing is written twice')

    def test_one_that_goes_wrong_costs_only_itself(self):
        made = self.add(8)
        self.wrong = {THINGS[2]: RuntimeError('模型沒有回答')}
        tool.run('我的', 'describe')
        self.own({file: thing for file, thing in made.items() if file != '02.png'})
        self.assertEqual((self.words('02.png'), training.state()['gave_up']), ('', [['describe', '02.png', '模型沒有回答']]))
        self.assertIn('這幾張沒有寫成功：02.png（模型沒有回答）', training.last('我的')['text'])
        tries = [n for n, (thing, *_) in enumerate(self.asked) if thing == THINGS[2]]
        self.assertGreater(tries[-1], max(n for n, (thing, *_) in enumerate(self.asked) if thing not in (THINGS[2], None)), 'it came once more, when the others were done')
        self.assertIn('02.png', self.out.getvalue())

    def test_all_that_go_wrong_together_are_one_trouble(self):
        self.add(4)
        self.wrong, self.slow = {thing: RuntimeError('連線中斷') for thing in THINGS}, lambda thing, kind: .05
        with mock.patch.multiple(tool, BREATH=.5, LONGEST=60), self.assertRaisesRegex(SystemExit, '正在替 0\\d.png 寫描述.*沒有完成：連線中斷'):
            began = time.monotonic()
            tool.run('我的', 'describe')
        self.assertLess(time.monotonic() - began, 5, 'half a second and then a whole one, and not 7.5 seconds after four at once')
        self.assertTrue(training.last('我的')['failed'])

    def test_a_card_that_never_comes_ends_the_run(self):
        self.add(6)
        self.slow = lambda thing, kind: .05 if thing == THINGS[1] else 60
        self.wrong = {THINGS[1]: tool.GpuAdmissionError('顯示卡滿了')}
        with mock.patch.object(tool, 'PATIENCE', 0), self.assertRaisesRegex(SystemExit, '正在替 01.png 寫描述.*沒有完成：顯示卡滿了'):
            began = time.monotonic()
            tool.run('我的', 'describe')
        self.assertLess(time.monotonic() - began, 5, 'the others are given up')
        self.assertEqual((self.now, training.state()['doing']), ([], []))

    def test_what_waits_for_the_card_says_so(self):
        self.add(4)
        real, busy = self.answer, threading.Event()

        async def ask(*of, **how):
            if not busy.is_set():
                raise tool.LeaseBusy('顯卡由「別的」環境使用中。這次沒有送出，請稍後再試。')
            return await real(*of, **how)
        with mock.patch.multiple(tool, ask=ask, LOOK_AGAIN=.3), self.running():
            try:
                self.until(lambda: (now := training.state()).get('waiting') and len(now['doing']) == 4)
                self.assertEqual(training.state()['text'], tool.WAITS + '顯卡由「別的」環境使用中。')
            finally:
                busy.set()
            self.until(lambda: not training.state()['waiting'])
        self.assertEqual(training.last('我的')['failed'], False)

    def test_a_picture_that_the_person_asks_for_is_next(self):
        made = self.add(12)
        self.settle(寫幾份=1, 自動修正=False)
        self.slow = lambda thing, kind: .1
        with self.running():
            self.until(lambda: len(self.now) == 4)
            training.ask_for('describe', '11.png')
            training.ask_for('describe', '10.png')
            training.ask_for('describe', '09.png')
            training.drop([1])
            self.until(lambda: training.state()['joined'] == 3)
        begun = [thing for n, (thing, *_) in enumerate(self.asked) if thing and thing not in [t for t, *_ in self.asked[:n]]]
        self.assertEqual(({*begun[4:6]}, begun[-1]), ({THINGS[11], THINGS[9]}, THINGS[10]), 'as soon as a seat is free, and the one that was taken out of the line keeps its turn')
        self.own(made)

    def test_the_same_picture_is_never_in_work_twice(self):
        self.add(1)
        self.settle(寫幾份=1, 自動修正=False)
        for ending in ('.jpg', '.webp'):  # Their words would be in the same file.
            Image.new('RGB', (640, 480), (20, 90, 60)).save(self.folder / f'00{ending}')
        together = []
        self.slow = lambda thing, kind: together.append(len(self.now)) or .1
        with self.running(tool.ALL):
            self.until(lambda: self.now)
            training.ask_for('describe', '00.png')
        self.assertEqual({*together}, {1})

    def test_the_page_sees_all_of_them(self):
        self.add(8)
        self.settle(寫幾份=1, 自動修正=False)
        self.slow, seen = lambda thing, kind: .06, []
        with self.running() as ends, mock.patch.object(training, 'running', lambda: training.state()):
            while not training.state().get('ended'):
                if (view := training.last('我的')) and view.get('doing'):
                    seen.append(view)
                time.sleep(.01)
        self.assertFalse(ends)
        most = max(seen, key=lambda view: len(view['doing']))
        self.assertEqual((most['text'], len(most['doing']), most['total']), ('正在同時處理 4 張圖', 4, 8))
        self.assertEqual(len({row['file'] for row in most['doing']}), 4)
        self.assertRegex(most['doing'][0]['text'], r'正在(替|檢查) 0\d.png')
        self.assertEqual((most['file'], most['text'].startswith('正在')), (most['doing'][0]['file'], True))
        done = [view['done'] for view in seen]
        self.assertEqual((done, {*done} >= {0, 4}), (sorted(done), True), 'it only goes up')
        self.assertTrue(all(len(view['doing']) + view['done'] <= 8 for view in seen))
        self.assertIsNotNone(seen[-1]['left'])
        self.assertIn('at once', ' '.join(training.state()['spans']), 'and how long one takes then is known by itself')

    def test_how_long_it_still_takes(self):
        training.begin('我的', 'describe', os.getpid())
        for count, behind, left in ((4, 60 * 4, 100), (4, 0, 40), (1, 0, 40), (1, None, None)):
            desk = tool.Desk()
            desk.seats = 4
            for n in range(count):
                desk.works.append(tool.Work('describe', f'{n}.png', 'describe', 'basalt:Fast', False))
                desk.works[-1].since, desk.works[-1].usual = time.time() - 20, 60
            desk.tell(behind, done=0, total=8)
            for said in (training.last('我的')['left'], training.how_far()['left']):
                self.assertAlmostEqual(said, left, delta=2, msg='the last one alone is not done four times as fast') if left else self.assertIsNone(said)
        training.note(left=100, counted=time.time() - 30)
        self.assertAlmostEqual(training.last('我的')['left'], 70, delta=2)

    def test_a_run_that_was_cut_off_goes_on_with_all_that_were_in_work(self):
        made = self.add(6)
        for file, thing in made.items():
            training.put((self.folder / file).with_suffix('.txt'), f'舊的{thing}')
        training.begin('我的', 'describe', os.getpid(), files=(training.ALL,))
        # Two that the person had asked for were in work when the process went away, and they are counted as begun.
        training.ask_for('describe', '01.png')
        training.ask_for('describe', '02.png')
        marks = [mark for _, _, mark in training.asked()]
        training.note(old=[], joined=2, doing=[{'file': f'0{n}.png', 'text': '', 'since': 0, 'usual': None, 'wish': ['describe', f'0{n}.png', marks[n - 1]]} for n in (1, 2)] + [{'file': '03.png', 'text': '', 'since': 0, 'usual': None, 'wish': None}])
        training.put(self.folder / '02.txt', '我自己寫的')  # Meanwhile the person wrote this one.
        tool.prepare(self.folder, 'describe', joined=2)
        self.assertEqual({thing for thing, *_ in self.asked if thing}, {THINGS[1]})
        self.own({'01.png': THINGS[1]})
        self.assertEqual((self.words('02.png'), self.words('03.png'), training.state()['doing']), ('我自己寫的', '舊的' + THINGS[3], []))

    def test_words_that_somebody_types_meanwhile_stay(self):
        made = self.add(4)
        self.slow = lambda thing, kind: .05
        with self.running():
            self.until(lambda: len(self.now) == 4)
            training.put(self.folder / '02.txt', '我自己寫的')
        self.assertEqual(self.words('02.png'), '我自己寫的')
        self.own({file: thing for file, thing in made.items() if file != '02.png'})

    def test_what_is_noted_for_every_picture_is_not_lost(self):
        """One file holds something of all of them, and all of them write into it at the same time."""
        made = self.add(12)
        paths = [self.folder / file for file in made]

        def write(path):
            for n in range(5):
                training.keep_check(path, f'{path.name} {n}', [])
                training.keep_merged(path, f'{path.name} {n}', 3, True)
                tool.gave_up('describe', path.name, f'{n}')
                tool.unwritten(path)
        threads = [threading.Thread(target=write, args=(path,)) for path in paths]
        training.begin('我的', 'describe', os.getpid())
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual({file: row['words'] for file, row in training.checks(self.folder).items()}, {file: f'{file} 4' for file in made})
        self.assertEqual({file: row['words'] for file, row in json.loads((self.folder / training.MERGED).read_text('utf-8')).items()}, {file: f'{file} 4' for file in made})
        self.assertEqual((sorted(file for _, file, _ in training.state()['gave_up']), sorted(training.state()['odd'])), (sorted(made), sorted(made)))


if __name__ == '__main__':
    unittest.main()
