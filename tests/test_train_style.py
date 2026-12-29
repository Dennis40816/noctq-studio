"""Training a style without a graphics card: pictures, settings, what comes next, the page's requests and the run itself."""
import asyncio
import base64
import ctypes
import functools
import hashlib
import importlib.util
import io
import json
import math
import msvcrt
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.error
import urllib.request
import zipfile
import zlib
from contextlib import contextmanager, nullcontext, suppress
from pathlib import Path
from unittest import mock

from PIL import Image, ImageDraw, PngImagePlugin

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app'), str(Path(__file__).resolve().parents[1] / 'tools')]
import alone  # noqa: E402, F401
import noctq_basalt
import noctq_body
import noctq_effort
import noctq_english
import noctq_gpu
import noctq_harness
import noctq_helper
import noctq_lease
import noctq_ollama
import noctq_pose
import noctq_traditional
import noctq_training as training
import train_style as tool
import training_progress
from lab import Environment, Service, _open, free_port, picture, png

REAL_LONGER = tool.longer
TINY = base64.b64decode(png(picture((640, 640))))


class TrainStyle(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(mock.patch.multiple(training, HOME=self.root / 'style-training', LORAS=self.root / 'loras', MEASURED=self.root / 'measured'))
        self.enterContext(mock.patch.object(tool, 'say'))
        self.enterContext(mock.patch.object(noctq_harness, 'speak', lambda text, chosen: text))  # the class Harness is about the language
        self.enterContext(mock.patch.object(tool, 'laid', lambda words, lines: words))  # the class Lines is about the line breaks
        self.enterContext(mock.patch.object(tool.LEASE, 'cool'))
        self.enterContext(mock.patch.object(tool, 'longer', lambda prompt, look: prompt))
        self.enterContext(mock.patch.multiple(tool, LOOK_AGAIN=.01, BREATH=.01, LONGEST=.01))
        self.folder = training.HOME / '我的'
        self.folder.mkdir(parents=True)
        training.change(self.folder, {'去背': False, '描述長度': 'usual'})
        training.LORAS.mkdir()

    def add(self, name='a.png', size=(800, 600), image=None, words=None):
        path = self.folder / name
        (image or Image.new('RGB', size, (120, 90, 60))).save(path)
        if words is not None:
            path.with_suffix('.txt').write_text(words, 'utf-8')
        return path

    def result(self, *names):
        for name in names:
            (training.LORAS / f'{name}.safetensors').write_bytes(b'')

    def test_who_asks_how_far_it_is_hears_numbers_and_nothing_else(self):
        self.assertEqual(training.how_far(), {'going': False}, 'nothing ran yet')
        me = {'pid': os.getpid(), 'key': training.process_key(os.getpid())}
        (training.HOME / 'stop').touch()
        training.note(**me, name='秘密', step='train', phase='train', done=424, total=2000, left=9000, after=420, began=time.time() - 3900, away=300, gone=None, curve=[[10, .315], [424, .243]],
                      text='秘密的句子', tells='秘密', file='秘密.png', missed={'秘密.png': ['秘密', 'late', '']}, mark='秘密', old=['秘密.png'], odd=['秘密.png'], trying='秘密')
        told = training.how_far()
        self.assertAlmostEqual(told.pop('elapsed'), 3600, delta=5)
        self.assertAlmostEqual(told.pop('began'), time.time() - 3900, delta=5)
        self.assertEqual(told, {'going': True, 'ended': False, 'failed': False, 'stopped': False, 'step': 'train', 'phase': 'train', 'done': 424, 'total': 2000, 'left': 9000, 'after': 420,
                                'loss': [424, .243], 'curve': [[10, .315], [424, .243]], 'stopping': True, 'settings': None}, 'there is no such training any more')
        training.note(step='秘密', phase='秘密', done='秘密', left='秘密', curve=[['秘密', '秘密']], ended='秘密', text='已停止。秘密')
        self.assertNotIn('秘密', json.dumps(training.how_far(), ensure_ascii=False), 'also when a field holds what does not belong there')
        self.assertEqual([training.how_far()[k] for k in ('going', 'ended', 'stopped', 'step', 'elapsed')], [False, True, True, None, None])

    def test_of_the_settings_only_those_are_told_that_say_nothing_of_the_pictures(self):
        private = {'代號': '秘密', '畫風說明': '秘密', '描述方向': '秘密', '必寫項目': '秘密', '試畫': ['秘密'], '考題': ['秘密.png'], '不去背': ['秘密.png'], '試畫種子': 4711, '新的一項': '秘密'}
        plain = {'描述模型': 'ollama', '檢查模型': 'ollama', '描述長度': 'rich', '偏重': '平衡', '寫幾份': 3, '步數': 1200, '自動修正': True, '去背': False, '學習速度': .0001}
        large = mock.Mock(large={'ollama': 'large:35b'})
        with mock.patch.object(training, 'CONFIG', large):
            training.put(self.folder / training.SETTINGS, json.dumps({**plain, **private, '描述思考': {'large:35b': 'low', '秘密': 'high'}, '檢查思考': {'large:35b': 'high'}, '略過的指示': ['骨架', '秘密']}))
            training.note(name='我的', step='describe', pid=4)
            told = training.how_far()['settings']
            self.assertEqual({k: told[k] for k in plain}, plain)
            self.assertEqual((told['描述思考'], told['檢查思考'], told['略過的指示']), ('low', 'high', ['骨架']))
            self.assertEqual(set(told), {*training.CHOICES, '寫幾份', '補寫句數', '步數', '每幾步存一份', '圖片邊長', '學習速度', '容量', '自動修正', '純提示', '去背', '寫完就訓練', '描述思考', '檢查思考', '略過的指示'},
                             'whoever adds one here tells the person: it leaves the workbench')
            self.assertEqual(set(private) & set(told), set())
            self.assertNotRegex(json.dumps(told, ensure_ascii=False), '秘密|4711')
            wrong = {key: '秘密' for key in told}  # Somebody wrote into the file by hand.
            training.put(self.folder / training.SETTINGS, json.dumps(wrong))
            self.assertNotIn('秘密', json.dumps(training.how_far(), ensure_ascii=False))
            training.put(self.folder / training.SETTINGS, '{秘密')
            self.assertIsNone(training.how_far()['settings'])
            (self.folder / training.SETTINGS).unlink()
            self.assertIsNone(training.how_far()['settings'])
            for name in ('../秘密', '秘密', None, 5):
                training.note(name=name)
                self.assertNotIn('秘密', json.dumps(training.how_far(), ensure_ascii=False))

    def test_who_looks_after_the_workbench_can_stop_a_run_and_go_on_with_it(self):
        def go():
            with mock.patch.object(training, 'start') as start:
                why = training.steer('go')
            self.assertEqual(start.called, not why)
            return why or (*start.call_args.args, start.call_args.kwargs['phase'])

        def begun(*files, step='describe', **more):
            training.begin('我的', step, os.getpid(), files=files)
            training.note(**{'pid': 4, 'ended': True, 'text': '已停止。', **more})  # Another program has this number.
        self.assertEqual((training.steer('stop'), go()), ('still', 'nothing'), 'nothing ran yet')
        self.add('a.png', words='一位少年')
        self.add('b.png')
        training.begin('我的', 'describe', os.getpid())
        self.assertEqual((go(), training.how_far()['stopping']), ('going', False))
        training.ask_for('describe', 'a.png')
        self.assertEqual((training.steer('stop'), training.how_far()['stopping'], go()), ('', True, 'going'), 'it has not come to its end yet')
        training.note(ended=True, text='已停止。')
        self.assertEqual((training.steer('stop'), go()), ('still', ('我的', 'describe', None)))
        self.assertEqual([(training.HOME / f).exists() for f in ('stop', 'asked')], [False, False], 'as after a press of the person')
        begun(training.ALL)
        self.assertEqual(go(), ('我的', 'describe', training.ALL, None), 'those that still have the old words are made anew, and no others')
        begun('a.png')
        self.assertEqual(go(), 'nothing', 'a single picture is asked for by the person')
        begun(text='做好 2 張。')
        self.assertEqual(go(), 'done')
        begun(failed=True, text='連不上模型。')
        self.assertEqual(go(), ('我的', 'describe', None), 'a run that failed is not done')
        self.broken_off(ended=True, text='已停止。')
        self.assertEqual(go(), ('我的', 'train', training.ONWARD, 'ready'), 'from the last copy')
        training.change(self.folder, {'容量': 8})
        self.assertEqual(go(), 'changed', 'it would learn something else')
        shutil.rmtree(self.folder)
        self.assertEqual(go(), 'nothing')

    def test_a_training_that_was_stopped_from_outside_goes_on_from_its_last_copy(self):
        self.add(words='一位少年')
        until, seen = self.processes('hang', 'go on')
        training.start('我的', 'train')
        until(lambda now: now.get('done') == 29)
        self.assertEqual((training.steer('go'), training.steer('stop')), ('going', ''))
        self.assertRegex(until(lambda now: now.get('ended'))['text'], '^已停止')
        self.assertEqual(training.steer('go'), '')
        end = until(lambda now: now.get('ended'))
        self.assertEqual(([s['first'] for s in seen()], end['failed'], end['text']), ([1, 26], False, tool.TRIED))
        self.assertEqual(training.steer('go'), 'done')

    def in_here(self, writes):
        """What start() does, in this process. writes: what stands for the model, with the path of a picture."""
        def start(name, step, *files, **more):
            training.begin(name, step, os.getpid(), files=files, **more)
            with mock.patch.multiple(tool, write_out=writes, follow_up=lambda p: 'check', compare=lambda p: training.keep_check(p, '，'.join(training.phrases(training.words_of(p))), [])), \
                    mock.patch('traceback.print_exc'), suppress(SystemExit):
                tool.run(name, step, *files)
        return start

    def test_a_run_that_goes_on_from_outside_hears_what_the_person_asks_for(self):
        for name in 'abcdef':
            self.add(f'{name}.png')
        order = []

        def writes(path):
            order.append(path.name)
            training.put(path.with_suffix('.txt'), f'第 {len(order)} 個')
            if len(order) == 1:
                training.ask_for('describe', 'e.png')
                training.ask_for('describe', 'f.png')
            if len(order) == 4:
                training.halt()
            if len(order) == 5:
                training.ask_for('describe', 'a.png')
            return True
        self.in_here(writes)('我的', 'describe')
        self.assertEqual((training.state()['joined'], training.state()['text'][:3]), (2, '已停止'))
        with mock.patch.object(training, 'start', self.in_here(writes)):
            self.assertEqual(training.steer('go'), '')
        self.assertEqual((''.join(name[0] for name in order), training.words_of(self.folder / 'a.png')), ('aefbcad', '第 6 個'))

    def test_a_run_that_found_no_model_tries_all_of_it_once_more(self):
        for name in 'abc':
            self.add(f'{name}.png')

        def works(path):
            training.put(path.with_suffix('.txt'), '一位少年')
            return True
        self.in_here(mock.Mock(side_effect=RuntimeError('連不上模型')))('我的', 'describe')
        self.assertTrue(training.state()['failed'])
        with mock.patch.object(training, 'start', self.in_here(works)):
            self.assertEqual((training.steer('go'), training.steer('go')), ('', 'done'))
        self.assertEqual([training.words_of(p) for p in training.pictures(self.folder)], ['一位少年'] * 3)

    def test_a_run_whose_process_is_gone_can_be_stopped_too(self):
        self.add('a.png', words='一位少年')
        self.add('b.png')
        training.begin('我的', 'describe', os.getpid())
        for file in ('a.png', 'b.png'):
            training.ask_for('describe', file)
        training.note(pid=4, joined=1)  # Another program has this number.
        with mock.patch.object(training, 'start') as start:
            self.assertEqual((training.steer('stop'), training.take_up(), start.called), ('', False, False), 'the next look would take it up')
            self.assertEqual((training.steer('go'), start.call_args.args), ('', ('我的', 'describe')))
        self.assertEqual(((training.HOME / 'stop').exists(), training.state()['joined'], len(training.asked())), (False, 1, 2), 'it broke off, so what was asked for still waits')

    def test_the_line_about_how_far_it_is(self):
        now = {'going': True, 'ended': False, 'failed': False, 'stopped': False, 'step': 'train', 'phase': 'train', 'done': 424, 'total': 2000, 'left': 9000, 'after': 600, 'elapsed': 3600, 'loss': [420, .2434]}
        line = training_progress.told(now)
        for part in ('訓練中', '第 424 / 2000 步', '誤差 0.243（第 420 步）', '已經 1 小時 0 分', '還要約 2 小時 40 分'):
            self.assertIn(part, line)
        self.assertEqual(training_progress.told({**now, 'going': False, 'ended': True, 'phase': 'try', 'done': 19, 'total': 20}), '訓練做完了 · 誤差 0.243（第 420 步）')
        self.assertIn('訓練沒有完成', training_progress.told({**now, 'going': False, 'ended': True, 'failed': True}))
        self.assertIn('訓練中斷了', training_progress.told({**now, 'going': False}))
        self.assertIn('第 3 / 16 張', training_progress.told({**now, 'phase': 'try', 'done': 3, 'total': 16}))
        self.assertEqual(training_progress.told({'going': False}), '沒有訓練的紀錄。')

    def test_what_a_training_is_made_with_is_told_in_words(self):
        said = {'描述模型': 'basalt:Qwen4-35B', '檢查模型': 'builtin', '描述思考': 'off', '檢查思考': 'high', '寫幾份': 3, '去背': False, '自動修正': True, '略過的指示': []}
        self.assertEqual(training_progress.made_with({'settings': said}).splitlines(),
                         ['寫描述：Qwen4-35B（不思考）', '檢查與合成：builtin（思考：高）', '寫幾份 3 · 去背 否 · 自動修正 是 · 略過的指示 沒有'])
        self.assertEqual([training_progress.made_with(now) for now in ({}, {'settings': None})], ['', ''], 'an older workbench, or no training')
        self.assertEqual({*training_progress.THINKS}, {*noctq_effort.ORDER})

    def test_the_tool_stops_and_goes_on_and_says_what_came_of_it(self):
        now = {'going': True, 'ended': False, 'step': 'describe', 'done': 3, 'total': 16}
        for args, answer, code, line in ((['1', 'stop'], {'did': True, 'why': None}, 0, '已請它停止。做到一半的會留著。'), (['go', '1'], {'did': True, 'why': None}, 0, '接著做了。'),
                                         (['1', 'go'], {'did': False, 'why': 'changed'}, 1, training_progress.WHY['changed'])):
            with self.subTest(args=args), mock.patch.object(training_progress, 'ask', return_value={**now, **answer}) as ask, mock.patch('builtins.print') as said:
                self.assertEqual(training_progress.main(args), code)
                self.assertEqual(ask.call_args.args, ('1', next(a for a in args if a != '1')))
                self.assertEqual([c.args[0].splitlines()[0] for c in said.call_args_list], [line, '寫描述進行中 · 第 3 / 16 張'])
        with mock.patch.object(training_progress, 'ask') as ask, mock.patch('builtins.print'):
            self.assertEqual([training_progress.main(a) for a in (['stop'], ['1', 'stop', 'go'], ['1', 'start'])], [2, 2, 2])
            ask.assert_not_called()
        with mock.patch.object(training_progress, 'ask', side_effect=urllib.error.HTTPError('', 405, '', {}, None)), mock.patch('builtins.print') as said:
            self.assertEqual(training_progress.main(['1', 'stop']), 1)
        self.assertIn('更新之後才可以', said.call_args[0][0])

    def test_the_noise_of_a_training_changes_only_when_a_comparison_asks_for_it(self):
        self.assertEqual((tool.SHIFT, tool.SEED), (0, 7))
        self.assertEqual([tool.shift_of({'偏重': f}) for f in ('保留內容', '平衡', '畫風更強')], [1.8, 1, .55])
        with mock.patch.object(tool, 'SHIFT', 1.3):
            self.assertEqual(tool.shift_of({'偏重': '平衡'}), 1.3)
        for share in (.1, .5, .9):
            self.assertIs(tool.shifted(share, 1), share)
            self.assertGreater(tool.shifted(share, 1.83), share)
        self.assertEqual((tool.shifted(0., 1.83), tool.shifted(1., 1.83)), (0, 1))

    def test_the_corners_of_a_rounded_screenshot_are_cut_off(self):
        image = Image.new('RGBA', (400, 300), (0, 0, 0, 0))
        ImageDraw.Draw(image).rounded_rectangle((0, 0, 399, 299), 20, (200, 100, 50, 255))
        seen = tool.opened(self.add(image=image))
        self.assertEqual(seen.mode, 'RGB')
        self.assertEqual({seen.getpixel(p) for p in ((0, 0), (seen.width - 1, 0), (0, seen.height - 1), (seen.width - 1, seen.height - 1))}, {(200, 100, 50)})
        self.assertGreater(seen.width, 360)
        self.assertEqual(tool.opened(self.add()).size, (800, 600))

    def test_a_turned_picture_is_told_from_its_header(self):
        turned = Image.Exif()
        turned[0x0112] = 6
        plain, other = ((self.folder / n).read_bytes() for n in (self.add('one.png', (40, 20)).name, self.add('two.png', (60, 90)).name))
        notes = turned.tobytes()
        chunk = (len(notes)).to_bytes(4, 'big') + b'eXIf' + notes + zlib.crc32(b'eXIf' + notes).to_bytes(4, 'big')
        end = plain.rindex(b'IEND') - 4
        xmp = PngImagePlugin.PngInfo()
        xmp.add_itxt('XML:com.adobe.xmp', '<x tiff:Orientation="8"/>')
        files = {'plain.png': (plain, (40, 20)), 'behind.png': (plain[:end] + chunk + plain[end:], (20, 40))}
        for name, options in (('before.png', {'exif': turned}), ('xmp.png', {'pnginfo': xmp}), ('a.jpg', {'exif': turned}), ('a.webp', {'exif': turned})):
            out = io.BytesIO()
            Image.new('RGB', (40, 20)).save(out, {'.png': 'PNG', '.jpg': 'JPEG', '.webp': 'WEBP'}[Path(name).suffix], **options)
            files[name] = out.getvalue(), (20, 40)
        for name, (data, size) in files.items():
            with self.subTest(name):
                (self.folder / name).write_bytes(data)
                self.assertEqual((training.shape(self.folder / name), training.opened(self.folder / name).size), (size, size))
        (self.folder / 'plain.png').write_bytes(other)
        self.assertEqual(training.shape(self.folder / 'plain.png'), (60, 90), 'another picture under the same name')

    def test_a_picture_is_read_once_however_often_the_page_asks(self):
        path = self.add(words='一位少年')
        self.add('b.png')
        first = training.detail('我的'), training.view(path)
        with mock.patch.object(training.Image, 'open', side_effect=AssertionError('read again')):
            again = training.detail('我的'), training.view(path)
        self.assertEqual(first, again)
        training.keep_mask(path, Image.new('L', (800, 600), 255))
        whole = training.view(path, cut=True)
        mask = Image.new('L', (800, 600), 0)
        mask.paste(255, (0, 0, 400, 600))
        time.sleep(.02)
        training.keep_mask(path, mask)
        self.assertNotEqual(whole, training.view(path, cut=True), 'a new cutout is shown')

    def test_a_picture_keeps_its_shape_and_a_small_one_grows_at_most_twice(self):
        for size, wanted in (((4000, 3000), (896, 672)), ((3000, 4000), (672, 896)), ((350, 256), (704, 512)), ((768, 768), (768, 768))):
            with self.subTest(size=size):
                self.assertEqual(tool.fitted(Image.new('RGB', size), 768).size, wanted)

    def test_the_settings_follow_the_number_of_pictures_until_somebody_sets_them(self):
        self.add()
        first = training.settings(self.folder)
        self.assertEqual((first['steps'], first['look']), (600, 'NQSTYLE，日系 2.5D 厚塗插畫'))
        for n in range(29):
            self.add(f'{n}.png', (64, 64))
        self.assertEqual(training.settings(self.folder)['steps'], 2000)
        training.change(self.folder, {'代號': 'AB1', '畫風說明': '水彩', '步數': 900, '每幾步存一份': 300})
        own = training.settings(self.folder)
        self.assertEqual((own['steps'], own['every'], own['look'], own['容量']), (900, 300, 'AB1，水彩', 16))
        (self.folder / training.SETTINGS).write_text('{"步數": 900}', 'utf-8')  # From before one could choose who writes, and how much.
        with mock.patch.dict(training.DEFAULTS, {'描述模型': 'ollama', '檢查模型': 'ollama'}):
            old = lambda: [training.settings(self.folder)[k] for k in ('描述模型', '檢查模型', '描述長度', '去背', '寫完就訓練')]
            self.assertEqual(old(), ['builtin', 'builtin', 'usual', False, False])
            training.change(self.folder, {'描述模型': 'clip'})
            self.assertEqual(old()[:2], ['clip', 'clip'], 'before there was a choice, the model that wrote also checked')
            training.change(self.folder, {'檢查模型': 'builtin'})
            training.change(self.folder, {'描述模型': 'ollama'})
            self.assertEqual(old()[:2], ['ollama', 'builtin'])
        for bad in ({'步數': '多'}, {'步數': 1.5}, {'容量': 0}, {'畫風說明': ' '}, {'試畫': []}, {'試畫': ['']}, {'考題': ['none.png']}, {'考題': 'a.png'}, {'沒有': 1}, {'步數': True}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                training.change(self.folder, bad)
        (self.folder / training.SETTINGS).write_text('{', 'utf-8')
        with self.assertRaisesRegex(ValueError, '格式有誤'):
            training.settings(self.folder)

    def test_the_check_follows_the_model_that_writes_until_somebody_chooses_another(self):
        (self.folder / training.SETTINGS).unlink()
        with mock.patch.dict(training.DEFAULTS, {'描述模型': 'ollama', '檢查模型': 'ollama'}):
            training.settings(self.folder)
            self.assertIn('檢查模型', training.noted(self.folder / training.SETTINGS), 'a new training has all of its settings in the file')
            for new, wanted in (({'描述模型': 'clip'}, ['clip', 'clip']), ({'描述模型': 'builtin', '檢查模型': 'clip'}, ['builtin', 'clip']), ({'描述模型': 'ollama'}, ['ollama', 'clip']),
                                ({'檢查模型': 'ollama'}, ['ollama', 'ollama']), ({'步數': 700}, ['ollama', 'ollama']), ({'描述模型': 'clip', '檢查模型': 'ollama'}, ['clip', 'ollama'])):
                with self.subTest(new=new):
                    training.change(self.folder, new)
                    self.assertEqual([training.settings(self.folder)[k] for k in ('描述模型', '檢查模型')], wanted)

    def test_the_next_step_is_the_one_that_is_missing(self):
        self.assertEqual(training.next_step('我的'), 'open')
        path = self.add(words=' ')
        self.assertEqual(training.next_step('我的'), 'describe')
        path.with_suffix('.txt').write_text('一位學生', 'utf-8')
        self.assertEqual(training.next_step('我的'), 'train')
        for straight, step in ((False, 'cut'), (True, 'train')):  # The training finds the missing backgrounds by itself, so who wants no stop gets none.
            training.change(training.HOME / '我的', {'去背': True, '寫完就訓練': straight})
            self.assertEqual(training.next_step('我的'), step)
        training.change(training.HOME / '我的', {'去背': False, '寫完就訓練': False})
        self.result('我的-v1-1000', '我的-v2-1000', '我的-v2-200', '我的二-v9-5')
        self.assertEqual(training.saved('我的'), [(200, '我的-v2-200.safetensors'), (1000, '我的-v2-1000.safetensors')])
        os.utime(path, (1, 1))
        os.utime(path.with_suffix('.txt'), (1, 1))
        self.assertEqual(training.next_step('我的'), 'try')
        with mock.patch.object(tool, 'draw', lambda prompt, look, lora, target, like: Image.new('RGB', (640, 480)).save(target)):
            tool.run('我的', 'try')
        self.assertEqual(training.next_step('我的'), 'pick')
        self.add('new.png')  # One picture more: it needs its words, and then everything is trained again.
        self.assertEqual(training.next_step('我的'), 'describe')

    def test_a_changed_scene_is_drawn_again_and_the_others_are_kept(self):
        self.result('我的-v1-600')
        drawn = []

        def draw(prompt, look, lora, target, like):
            drawn.append((prompt, lora))
            Image.new('RGB', (640, 480)).save(target)

        with mock.patch.object(tool, 'draw', draw):
            for scenes in (['貓', '狗'], ['貓', '狗'], ['貓', '鳥']):
                training.change(self.folder, {'試畫': scenes})
                tool.run('我的', 'try')
        file = '我的-v1-600.safetensors'
        self.assertEqual(drawn, [('貓', None), ('狗', None), ('貓', file), ('狗', file), ('鳥', None), ('鳥', file)])
        with Image.open(self.folder / training.TRIALS / '比較.jpg') as image:
            self.assertEqual(image.size, (1296, 1016))

    def test_every_result_is_drawn_with_the_same_longer_words(self):
        self.add('b.png', words='一位老人')
        self.result('我的-v1-300', '我的-v1-600')
        training.change(self.folder, {'試畫': ['貓', '狗'], '考題': ['b.png']})
        chosen, drawn, asked = training.settings(self.folder), [], []
        old = [name for file in (None, '我的-v1-300.safetensors', '我的-v1-600.safetensors') for name in training.trials(self.folder, chosen, file)]
        (self.folder / training.TRIALS).mkdir()
        for name in old:  # Drawn before the words were written out. They stay as they are, and nothing is missing.
            Image.new('RGB', (64, 48)).save(self.folder / training.TRIALS / name)

        def longer(prompt, look):
            asked.append(prompt)
            return prompt + '坐在窗邊，午後的光'
        with mock.patch.object(tool, 'longer', longer), mock.patch.object(tool, 'draw', lambda prompt, look, lora, target, like: (drawn.append(prompt), Image.new('RGB', (64, 48)).save(target))):
            tool.run('我的', 'try')
            self.assertEqual((drawn, asked), ([], []))
            (self.folder / training.TRIALS / old[-1]).unlink()
            tool.run('我的', 'try')
            self.assertEqual((drawn, asked), (['一位老人', '貓坐在窗邊，午後的光', '狗坐在窗邊，午後的光'] * 3, ['貓', '狗']), 'small and large pictures never stand side by side')
            self.assertEqual(training.next_step('我的') in ('pick', 'describe', 'train'), True)
            self.result('我的-v2-600')
            drawn.clear()
            tool.run('我的', 'try')
        self.assertEqual((drawn, asked), (['一位老人', '貓坐在窗邊，午後的光', '狗坐在窗邊，午後的光'], ['貓', '狗']), 'the next training is compared with the same words')
        self.assertEqual([s['text'] for s in training.detail('我的')['scenes']][1], '貓坐在窗邊，午後的光')

    def test_the_words_of_a_scene_are_written_like_on_the_page(self):
        self.enterContext(mock.patch.object(tool, 'image_slot', lambda *a: nullcontext((None, 0))))
        for answer, wanted in ((mock.Mock(return_value='貓，長毛'), '貓，長毛'), (mock.Mock(side_effect=tool.Unchanged('x')), '貓')):
            with mock.patch.object(tool, 'expand', answer):
                self.assertEqual(REAL_LONGER('貓', '水彩'), wanted)
            self.assertEqual(answer.call_args.kwargs['style']['text'], '水彩')

    def test_a_picture_that_was_kept_back_is_drawn_and_not_learned(self):
        self.add('a.png', words='一位學生')
        exam = self.add('b.png', (600, 800), words='一位老人')
        self.result('我的-v1-600')
        for path in self.folder.iterdir():
            os.utime(path, (1, 1))
        os.utime(training.LORAS / '我的-v1-600.safetensors', (2, 2))  # The clock of Windows may not move between two lines of a test.
        self.assertEqual(training.next_step('我的'), 'try')
        training.change(self.folder, {'考題': ['b.png'], '試畫': ['貓']})
        self.assertEqual(training.next_step('我的'), 'train', 'the training that exists has seen this picture')
        chosen = training.settings(self.folder)
        self.assertEqual([p.name for p in training.taught(self.folder, chosen)], ['a.png'])
        self.assertEqual(training.scenes(self.folder, chosen), [('一位老人', exam), ('貓', None)])
        self.result('我的-v2-600')
        drawn = []
        with mock.patch.object(tool, 'draw', lambda prompt, look, lora, target, like: (drawn.append((prompt, like)), Image.new('RGB', (720, 960)).save(target))):
            tool.run('我的', 'try')
        self.assertEqual(drawn, [('一位老人', exam), ('貓', None)] * 2)
        with Image.open(self.folder / training.TRIALS / '比較.jpg') as image:
            self.assertEqual(image.size, (648 * 3, 1016))
        self.assertEqual(training.detail('我的')['scenes'], [{'words': '一位老人', 'text': '一位老人', 'file': 'b.png'}, {'words': '貓', 'text': '貓', 'file': None}])
        training.change(self.folder, {'考題': ['a.png', 'b.png']})
        with self.assertRaisesRegex(SystemExit, '至少要有一張'):
            tool.run('我的', 'train')
        training.move(self.folder, 'b.png')  # A name that is gone does no harm.
        self.assertEqual(len(training.scenes(self.folder, training.settings(self.folder))), 2)

    def test_only_the_subject_is_learned_and_every_picture_has_its_own_mask(self):
        path, plain = self.add(words='一位學生'), self.add('empty.png', (640, 640), words='沒有人的房間')
        self.assertEqual(training.next_step('我的'), 'train')
        training.change(self.folder, {'去背': True})
        self.assertEqual(training.next_step('我的'), 'cut')
        asked = []

        def edit(request):
            given = tool.INBOX / request['reference']
            with Image.open(given) as sent:
                asked.append(sent.size)
                clear = Image.new('RGBA', sent.size, (0, 0, 0, 0))
            if len(asked) == 1:  # The left half is the subject. Nothing is found in the other picture.
                clear.paste((90, 90, 90, 255), (0, 0, clear.width // 2, clear.height))
            clear.save(self.root / 'made.png')
            return {'image_path': str(self.root / 'made.png')}

        with mock.patch.object(tool, 'edit', edit), mock.patch.object(tool, 'INBOX', self.root / 'references'):
            tool.run('我的', 'cut')
            self.assertEqual((len(asked), training.next_step('我的'), list((self.root / 'references').iterdir()), (self.root / 'made.png').exists()), (2, 'train', [], False))
            chosen = training.settings(self.folder)
            counts = tool.share(path, chosen, 56, 42)
            self.assertEqual((counts.size, counts.getpixel((5, 20)), counts.getpixel((50, 20))), ((56, 42), 255, 0))
            self.assertIsNone(tool.share(plain, chosen, 48, 48), 'nothing was found, so all of it is learned')
            self.assertEqual([p['cut']['found'] for p in training.detail('我的')['pictures']], [True, False])
            for of, kind, mode in ((True, 'image/webp', 'RGBA'), (False, 'image/jpeg', 'RGB')):
                body, got = training.view(path, of)
                with Image.open(io.BytesIO(body)) as seen:
                    self.assertEqual((got, seen.mode, seen.size), (kind, mode, (480, 360)))
            # Another picture under the same name needs its own mask. The one that was asked back before is not used for it.
            self.add(size=(900, 700), words='一位學生')
            self.assertEqual(training.detail('我的')['uncut'], ['a.png'])
            training.change(self.folder, {'考題': ['a.png']})  # It is not learned, so nothing has to be cut out.
            self.assertEqual(training.next_step('我的'), 'train')
            # The person may want all of one picture. Its mask stays, for when that changes.
            training.change(self.folder, {'考題': [], '不去背': ['a.png', 'empty.png']})
            self.assertEqual((training.next_step('我的'), tool.share(path, training.settings(self.folder), 56, 42)), ('train', None))
            self.assertEqual([p['cut'] for p in training.detail('我的')['pictures']], [None, None])
            training.move(self.folder, 'empty.png')  # The list still names it, and may be changed all the same.
            training.change(self.folder, {'不去背': ['empty.png']})
            training.move(self.folder, 'empty.png', back=True)
            self.assertEqual((training.next_step('我的'), training.detail('我的')['uncut']), ('cut', ['a.png']))
            training.change(self.folder, {'不去背': [], '去背': False})
            self.assertEqual(training.next_step('我的'), 'train')
            self.assertIsNone(tool.share(plain, training.settings(self.folder), 48, 48))
        with self.assertRaises(ValueError):
            training.change(self.folder, {'去背': 1})
        # A training from before this setting stays what it was. A new one starts with it.
        (self.folder / training.SETTINGS).write_text('{"步數": 700}', 'utf-8')
        self.assertFalse(training.settings(self.folder)['去背'])
        (training.HOME / '新的').mkdir()
        self.assertTrue(training.settings(training.HOME / '新的')['去背'])

    def test_words_that_somebody_wrote_stay(self):
        self.add('a.png', words='我寫的')
        self.add('b.png')

        async def answer(system, text, **options):
            self.assertTrue(options['png'].startswith(b'\x89PNG'))
            return {tool.JUDGE: '1｜錯', tool.INSTEAD: '1｜一位老師'}.get(system, '一位\n學生 '), True

        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe')
        self.assertEqual([(self.folder / n).read_text('utf-8') for n in ('a.txt', 'b.txt')], ['我寫的', '一位 學生'])
        self.assertEqual([(p['checked'], p['doubts']) for p in training.detail('我的')['pictures']],
                         [(False, []), (True, [('一位 學生', '一位老師')])], 'what the model wrote is checked once by itself')
        self.assertIn('自動檢查過一次', training.last('我的')['text'])

    def test_one_picture_is_done_alone_and_others_can_join(self):
        first, second, third = self.add('a.png', words='舊的'), self.add('b.png'), self.add('c.png', words='不動')
        done, seen, line = [], [], []

        async def answer(system, text, **options):
            line.append(training.last('我的')['waits'])
            done.append(training.running()['text'])
            seen.append((training.last('我的')['file'], 0 <= training.last('我的')['spent'] < 5))
            if system == tool.JUDGE:
                return '1｜對', True
            if len(done) == 1:  # While it writes, the person asks for more, and one of them is gone before its turn.
                training.ask_for('describe', 'b.png')
                training.ask_for('describe', 'gone.png')
                training.ask_for('cut', 'c.png')
            else:
                second.with_suffix('.txt').write_text('我剛打的', 'utf-8')
            return '新的', True

        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'cut_out', done.append):
            tool.run('我的', 'describe', 'a.png')
        self.assertEqual(done, ['正在替 a.png 寫描述', '正在檢查 a.png 的描述', '正在替 b.png 寫描述', third])
        self.assertEqual(seen, [('a.png', True)] * 2 + [('b.png', True)], 'the page can show which one it is, and for how long already')
        self.assertEqual(line, [[], ['b.png', 'gone.png', 'c.png'], ['gone.png', 'c.png']], 'the page can show which ones wait')
        self.assertIsNone(training.state()['file'], 'nothing is being done after the last one')
        self.assertEqual([training.words_of(p) for p in (first, second, third)], ['新的', '我剛打的', '不動'], 'what was typed meanwhile stays')
        with mock.patch.object(tool, 'ask', answer):  # The next run starts with an empty line.
            tool.run('我的', 'describe', 'a.png')
        self.assertEqual(len(done), 6)

    def test_words_that_are_typed_while_a_picture_waits_stay(self):
        """What counts is how they were when the person asked. What the model wrote since then is no reason."""
        for n in 'abcdef':
            self.add(f'{n}.png', words='舊的描述')
        type_in = lambda n, text='我自己寫的': training.put(self.folder / f'{n}.txt', text)
        words = lambda: [training.words_of(p) for p in training.pictures(self.folder)]
        done = []

        async def answer(system, text, **options):
            if system == tool.JUDGE:
                return '1｜對', True
            done.append(training.last('我的')['file'][0])
            if len(done) == 1:
                type_in('d', '先寫好的')
                training.keep_hint(self.folder / 'c.png', '他坐著')
                for n in 'abcdef':  # The first one is asked for once more while it is written.
                    training.ask_for('describe', f'{n}.png')
                type_in('b')
                type_in('c')
                type_in('e', '')
                with (training.HOME / 'asked').open('a', encoding='utf-8') as line:
                    line.write('["describe", "f.png"]\n')  # From a workbench that did not say it yet.
            return f'新的{len(done)}', True

        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe', 'a.png')
        self.assertEqual((''.join(done), words()), ('aadeff', ['新的2', '我自己寫的', '我自己寫的', '新的3', '新的4', '新的6']))
        self.assertEqual((training.hint(self.folder / 'c.png'), training.state()['missed']), ('他坐著', {'c.png': ['他坐著', 'late', '']}), 'the page says why')
        self.assertEqual((training.state()['odd'], training.state()['failed'], training.last('我的')['text']), ([], False, tool.READY['describe']))
        # A check that was asked for after the typing does not say that the words may go.
        training.keep_hint(self.folder / 'c.png', '')
        done.clear()

        async def anew(system, text, **options):
            if system == tool.JUDGE:
                return '1｜對', True
            done.append(training.last('我的')['file'][0])
            if len(done) == 1:
                type_in('b', '這也是我寫的')
                training.ask_for('check', 'b.png')
            return '全部重寫的', True
        with mock.patch.object(tool, 'ask', anew):
            tool.run('我的', 'describe', training.ALL)
        self.assertEqual((''.join(done), words()[1], training.state()['old']), ('acdef', '這也是我寫的', []))

        async def again(system, text, **options):
            return '1｜對' if system == tool.JUDGE else '再寫的', True
        # The same between the press and the start of the process.
        training.begin('我的', 'describe', os.getpid(), files=('b.png',))
        type_in('b', '又改了')
        with mock.patch.object(tool, 'ask', again):
            tool.run('我的', 'describe', 'b.png')
            self.assertEqual(words()[1], '又改了')
            tool.run('我的', 'describe', 'b.png')
        self.assertEqual((words()[1], training.older(self.folder / 'b.png')[-1]), ('再寫的', '又改了'), 'asked for after that, it is written')

    def test_a_picture_that_waits_can_be_taken_out(self):
        for n in 'abcde':
            self.add(f'{n}.png')
        done, waits = [], []

        async def answer(system, text, **options):
            if system == tool.JUDGE:
                return '1｜對', True
            done.append(training.last('我的')['file'])
            if len(done) == 1:
                for n in 'bcde':
                    training.ask_for('describe', f'{n}.png')
                training.drop([0, 2])  # The next one, and one in the middle.
                waits.append(training.last('我的')['waits'])
                self.assertEqual(training.last('我的')['places'], [[1, 'c.png'], [3, 'e.png']], 'the others keep their places')
            elif done[-1] == 'c.png':
                training.ask_for('describe', 'b.png')  # Asked for again, it is done after all.
                training.drop([3])
                waits.append(training.last('我的')['waits'])
            return '新的', True

        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe', 'a.png')
            self.assertEqual((done, waits), (['a.png', 'c.png', 'b.png'], [['c.png', 'e.png'], ['b.png']]))
            tool.run('我的', 'describe', 'd.png')
        self.assertEqual(done[3:], ['d.png'], 'what was taken out of one run means nothing to the next one')
        self.assertEqual(training.dropped(), set())

    def test_what_a_person_wants_in_every_description_is_there_in_the_end(self):
        """The check cannot see a name in a picture, so the correction took it out again, now and then."""
        path, asked = self.add('a.png'), []
        wish = '稱呼他為小夜。寫出視線方向'
        training.change(self.folder, {'描述方向': wish, '描述長度': 'usual', '自動修正': True})
        answers = {tool.DESCRIBE: ['人物：小夜站著\n頭髮：黑色短髮\n視線：看著畫面左側\n衣服：藍色上衣'],
                   tool.JUDGE: ['1｜錯\n2｜對\n3｜對\n4｜對', '1｜對', '1｜錯'], tool.INSTEAD: ['1｜一位少年站著', '1｜一位少年'],
                   tool.OBEY: ['1｜沒有稱呼他為小夜\n2｜有'], tool.REVISE: ['小夜站著，黑色短髮，視線看著畫面左側，藍色上衣。']}

        async def answer(system, text, **options):
            kind = next(k for k in answers if system.startswith(k))
            asked.append((kind, text))
            return answers[kind].pop(0), True

        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe')
        self.assertEqual(training.words_of(path), '小夜站著，黑色短髮，視線看著畫面左側，藍色上衣。', training.state()['text'])
        rules = next(text for kind, text in asked if kind == tool.OBEY)
        self.assertIn('1. 稱呼他為小夜\n2. 寫出視線方向\n', rules)
        self.assertIn('一位少年站著', rules, 'the words after the correction are looked at')
        self.assertIn('第一句：一位少年站著', rules)
        self.assertIn('最後一句：藍色上衣', rules)
        change = next(text for kind, text in asked if kind == tool.REVISE)
        self.assertTrue('稱呼他為小夜' in change and '寫出視線方向' not in change, change)
        row = training.detail('我的')['pictures'][0]
        self.assertEqual([tuple(x) for x in row['doubts']], [('小夜站著', '一位少年')], 'the person can still see what the check thinks of it')

    def test_pictures_with_the_same_name_and_another_ending_keep_their_own_words(self):
        folder = self.root / '同名'
        folder.mkdir()

        def put(file, words, before=()):
            (folder / file).write_bytes(file.encode())
            (folder / file).with_suffix('.txt').write_text(words, 'utf-8')
            for old in before:
                training.keep_old(folder / file, old)

        def has(place=folder):
            return {p.name: (training.words_of(p), training.older(p)) for p in place.iterdir() if p.suffix in training.SUFFIXES}
        put('a.png', 'png 的描述', ['png 第一版'])
        training.move(folder, 'a.png')
        put('a.jpg', 'jpg 的描述', ['jpg 第一版'])
        put('a.b.png', '另一個名字')
        training.move(folder, 'a.jpg')
        self.assertEqual(has(folder / training.REMOVED), {'a (2).png': ('png 的描述', ['png 第一版']), 'a.jpg': ('jpg 的描述', ['jpg 第一版'])})
        training.move(folder, 'a.jpg', back=True)
        self.assertEqual(has(), {'a.jpg': ('jpg 的描述', ['jpg 第一版']), 'a.b.png': ('另一個名字', [])})
        put('c.png', 'png 的描述', ['png 第一版'])
        training.move(folder, 'c.png')
        put('c.jpg', 'jpg 的描述', ['jpg 第一版'])
        training.move(folder, 'c.png', back=True)
        self.assertEqual({name: said for name, said in has().items() if name[0] == 'c'}, {'c.jpg': ('jpg 的描述', ['jpg 第一版']), 'c-2.png': ('png 的描述', ['png 第一版'])},
                         'brought back beside the other one, it gets a name of its own')

    def test_two_pictures_that_share_their_words_leave_and_come_back_with_them(self):
        """Copied into the folder by hand, a.png and a.jpg have one file of words."""
        for files in (['a.jpg', 'a.png'], ['a.png', 'a.jpg']):
            with self.subTest(files):
                folder = self.root / ('共用' + files[0][-3:])
                folder.mkdir()
                for file in files:
                    (folder / file).write_bytes(file.encode())
                (folder / 'a.txt').write_text('兩張一起的描述', 'utf-8')
                training.move(folder, files[0])
                self.assertEqual(training.words_of(folder / files[1]), '兩張一起的描述', 'the one that stays keeps them')
                training.move(folder, files[1])
                self.assertEqual(training.pictures(folder), [])
                for file in files:
                    training.move(folder, file, back=True)
                self.assertEqual({p.name: training.words_of(p) for p in training.pictures(folder)}, {file: '兩張一起的描述' for file in files})

    def test_a_file_in_use_costs_no_description(self):
        folder = self.root / '占用'
        folder.mkdir()
        for name in 'ab':
            (folder / f'{name}.png').write_bytes(name.encode())
            training.keep_old(folder / f'{name}.png', f'{name} 第一版')
            (folder / f'{name}.txt').write_text(f'{name} 第二版', 'utf-8')
        files, whole = ['a.png', 'b.png'], training.put

        def state():
            return [(training.words_of(folder / file), training.older(folder / file)) for file in files]

        def busy(path, text):
            if path.name == 'b.txt':
                raise PermissionError(13, 'in use')
            whole(path, text)
        was = state()
        with mock.patch.object(training, 'put', busy), self.assertRaises(PermissionError):
            training.clear(folder, files)
        self.assertEqual(state(), was, 'all of them or none')
        training.clear(folder, files)
        self.assertEqual(state(), [('', [])] * 2)
        with mock.patch.object(training, 'put', busy), self.assertRaises(PermissionError):
            training.clear(folder, files, back=True)
        training.clear(folder, files, back=True)
        self.assertEqual(state(), was, 'a second try brings back what the first one could not')

    @unittest.skipUnless(os.name == 'nt', 'elsewhere an open file can be renamed')
    def test_a_picture_in_use_stays_with_its_words(self):
        folder = self.root / '圖被占用'
        folder.mkdir()
        files = ['a.png', 'b.png', 'c.png']
        for file in files:
            (folder / file).write_bytes(file.encode())
            training.keep_old(folder / file, f'{file} 第一版')
            (folder / file).with_suffix('.txt').write_text(f'{file} 第二版', 'utf-8')
            training.keep_hint(folder / file, f'{file} 的要求')

        def state(place=folder):
            return {p.name: (training.words_of(p), training.older(p), training.hint(p)) for p in training.pictures(place)}
        was = state()
        with open(folder / 'b.png', 'rb'):
            with self.assertRaises(PermissionError):
                training.remove(folder, ['b.png'])
            self.assertEqual(state(), was, 'one picture')
            with self.assertRaises(PermissionError):
                training.remove(folder, files)
            self.assertEqual(state(), was, 'all of them stay, because one cannot leave')
            aside = folder / training.REMOVED
            self.assertEqual([p.name for p in aside.rglob('*') if p.is_file()], [], 'and nothing is left behind')
        training.remove(folder, files)
        self.assertEqual(state(), {})
        with open(folder / training.REMOVED / 'b.png', 'rb'), self.assertRaises(PermissionError):
            training.remove(folder, files, back=True)
        training.remove(folder, files, back=True)
        self.assertEqual({name: said[:2] for name, said in state().items()}, {name: said[:2] for name, said in was.items()}, 'a second try brings back the rest')

        def busy(path, text, whole=training.put):
            if path.name == 'b.txt':
                raise PermissionError(13, 'in use')
            whole(path, text)
        for file in files:
            training.keep_hint(folder / file, f'{file} 的要求')
        with mock.patch.object(training, 'put', busy), self.assertRaises(PermissionError):
            training.clear(folder, files)
        self.assertEqual(state(), was, 'what was asked for stays as well when the descriptions cannot be emptied')

    def test_a_mark_of_the_model_is_not_a_part_of_the_words(self):
        path = self.add('a.png')

        async def answer(system, text, **options):
            return ('1｜對' if system == tool.JUDGE else '人物：一位少年\n頭髮：黑色短髮\n光線：陽光從左邊來，</think>補充：領口有縫線'), True
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe')
        self.assertEqual(training.words_of(path), '一位少年，黑色短髮，陽光從左邊來，領口有縫線。')

    def test_the_beginning_stays_when_english_is_used(self):
        for wish, words in {'Start with NQ25D': ['NQ25D'], 'Begin with: NQ25D, 1boy, solo': ['NQ25D', '1boy', 'solo'], 'The first phrase must be "a photo"': ['a photo'],
                            'Always start with NQ25D, then the clothes': ['NQ25D'], 'Start with the pose, then the clothes': [], 'Do not start with NQ25D': []}.items():
            with self.subTest(wish):
                self.assertEqual(tool.fixed(wish), (words, []))
        self.assertEqual(tool.fixed('End with "soft light"'), ([], ['soft light']))
        self.assertEqual(tool.told('開頭：NQ25D\n人物：一位少年\n頭髮：深褐色，短髮\n眼睛：棕色', wish='Start with NQ25D'), ['NQ25D', '一位少年', '深褐色頭髮', '短髮', '棕色眼睛'])
        self.assertEqual(tool.told('Person: A young man, sitting\n頭髮：dark brown, short\n背景：a field', wish='用英文寫'), ['A young man', 'sitting', 'dark brown hair', 'short', 'a field'])

    def test_what_an_english_wish_tells_to_do_is_never_copied(self):
        """Begin with: describe the pose stood at the beginning of every description."""
        for wish, words in {
            **{wish: [] for wish in ('Begin with: describe the pose', 'First line: describe the subject', 'Start with: subject, pose, clothes', 'Start with: write in English', 'Opening line: short summary', 'Start with: 20 words',
                                     'At the beginning: say who it is', '開頭：describe the pose', '開頭 describe the pose first', '每張開頭寫 the pose', '格式：describe the person, then the clothes', '格式：plain text', '開頭用 English')},
            **{wish: ['NQ25D'] for wish in ('Start with: NQ25D, keep it short', 'Start with NQ25D and describe the pose', 'Start with NQ25D: describe the pose', 'Start with the trigger word NQ25D', 'Start with: always NQ25D',
                                            'Start with: NQ25D, clothes, background', '開頭：NQ25D, describe the clothes', '開頭：Start with NQ25D')},
            # These are words to copy.
            '開頭：1girl, solo, looking at viewer': ['1girl', 'solo', 'looking at viewer'], '開頭 a photo of': ['a photo of'], 'Start with: full body shot': ['full body shot'], 'Start with "describe the pose"': ['describe the pose'],
        }.items():
            with self.subTest(wish):
                self.assertEqual(tool.fixed(wish), (words, []))
        self.assertEqual(tool.fixed('End with: mention the light'), ([], []))
        self.assertEqual(tool.fixed('結尾寫 high quality'), ([], ['high quality']))
        wish = 'Start with NQ25D, describe the clothes'  # The model copies the rule itself, too.
        self.assertEqual(tool.placed(['Start with NQ25D', 'describe the clothes', 'a boy', 'blue jacket'], wish), ['NQ25D', 'a boy', 'blue jacket'])

    def test_a_label_that_nobody_asked_for_counts_only_with_a_wish(self):
        answer = '人物：一位少年\n視線：看著畫面左側\n**鞋子**：白色\n配色：無\n以下是描述'
        self.assertEqual(tool.told(answer), ['一位少年'])
        self.assertEqual(tool.told(answer, wish='寫出視線'), ['一位少年', '視線看著畫面左側', '鞋子白色'])
        self.assertEqual(tool.told('人物：一位少年\n注意：已依要求不提到背景\n時鐘顯示12:30\n頭髮：黑色', wish='不要提到背景'), ['一位少年', '黑色頭髮'])
        for wish, words in {
            '每一張都用這個格式開頭：NQ25D，小夜，然後才寫畫面。主角一律稱呼為小夜，不寫少年': (['NQ25D', '小夜'], []), '最後一句固定寫「柔和的插畫光」。不要提到背景': ([], ['柔和的插畫光']),
            '開頭：1girl, solo, 然後寫衣服顏色和表情': (['1girl', 'solo'], []), '每張開頭寫觸發詞 mychar，結尾寫 high quality': (['mychar'], ['high quality']),
            '第一句固定是 nq25d style': (['nq25d style'], []), '[mychar] 開頭，依序描述：髮色、眼睛': (['mychar'], []), '都以小夜開頭': (['小夜'], []), '格式：\nNQ25D，小夜\n人物的動作': (['NQ25D', '小夜'], []),
            '格式：NQ25D，[人物]，[衣服]，[背景]': (['NQ25D'], []),
            # These name a subject, and it is not the same words in every picture.
            '開頭先寫人物的動作，再寫衣服，最後寫光線': ([], []), '格式：人物，髮型，衣服，背景': ([], []), '開頭：一句話總結畫面': ([], []), '多寫衣服的材質和光影': ([], []), '第一句寫視線看向哪裡': ([], []), '': ([], [])}.items():
            with self.subTest(wish=wish):
                self.assertEqual(tool.fixed(wish), words)
        self.assertEqual(tool.placed(['小夜', '黑色短髮', 'NQ25D、小夜', '白色上衣'], '開頭：NQ25D，小夜。結尾：插畫光'), ['NQ25D', '小夜', '黑色短髮', '白色上衣', '插畫光'])
        self.assertEqual(tool.forbidden('主角稱呼為小夜，不寫少年、少女或老人。不要提到背景'), ['少年', '少女', '老人', '背景'])
        self.assertEqual([tool.forbidden(w) for w in ('特別寫眼鏡', '分別寫左手和右手', '別寫眼鏡')], [[], [], ['眼鏡']])
        for heading in ('NQ25D，小夜，畫面描述', 'NQ25D，小夜，畫面描述如下：', 'NQ25D，小夜\n畫面：'):
            self.assertEqual(tool.told(heading + '\n人物：小夜坐在長椅上\n背景：操場', wish='開頭：NQ25D，小夜'), ['NQ25D', '小夜', '小夜坐在長椅上', '操場'], heading)
        stray = '每一張都用這個格式開頭：NQ25D，小夜，然後才寫畫面'  # A real answer: a line of its own for a colon, and a label for all of it.
        self.assertEqual(tool.placed(tool.told('NQ25D，小夜，站在軌道旁。\n標籤：一位短髮女性與軌道背景\n：\n人物：小夜站在軌道旁\n頭髮：深棕色', wish=stray), stray),
                         ['NQ25D', '小夜', '站在軌道旁', '小夜站在軌道旁', '深棕色頭髮'])
        self.assertEqual(tool.told('一位少女站在窗邊，黑色短髮。\n稱呼：小夜', wish='稱呼她為小夜'), [], 'a paragraph stays as it is')
        self.assertEqual(tool.told('人物：一位少年\n開頭：NQ25D\n最後一句：柔和的插畫光', wish='開頭：NQ25D\n最後一句：柔和的插畫光'), ['一位少年', 'NQ25D', '柔和的插畫光'], 'the label says where, not what')

    def test_what_is_not_there_leaves_nothing_behind(self):
        self.assertEqual(tool.told('人物：一位女性\n配件：除了圍裙之外，人物身上沒有其他明顯的項鍊、耳環或帽子等配件\n頭髮：黑色'), ['一位女性', '黑色頭髮'])
        self.assertEqual(tool.told('衣服：白色襯衫，領口沒有扣上、袖子捲到手肘'), ['白色襯衫', '領口沒有扣上', '袖子捲到手肘'])
        for line in ('除了衣領有白色滾邊外，全身都是黑色', '除了一盞檯燈外，房間一片昏暗', '除了左側的一棵樹以外，都是草地'):
            with self.subTest(line=line):
                self.assertEqual(tool.told('衣服：' + line), line.split('，'), 'this tells what is there')

    def test_only_a_quotation_a_code_and_a_name_are_put_there_by_the_program(self):
        """Every description began with 下一刻, a word out of a sentence that told what to write."""
        name = '\n主角一律稱呼為小夜'
        for wish, words in {
            '開頭NQ25D，下一刻的動作，光線': ['NQ25D'], '格式：NQ25D，下一刻，人物': ['NQ25D'], '開頭用「NQ25D」，下一刻的動作也要寫': ['NQ25D'], '開頭：NQ25D，描寫人物下一刻的動作': ['NQ25D'],
            '格式：NQ25D，小夜，然後才寫畫面': ['NQ25D', '小夜'], '開頭：NQ25D，小夜': ['NQ25D', '小夜'], '開頭：小夜': ['小夜'], '開頭：小夜，放在最前面': ['小夜'], '開頭：小夜，最後寫光線': ['小夜'], '開頭：以小夜開頭': ['小夜'], '開頭固定是小夜': ['小夜'], '開頭「柔和的光，小夜」': ['柔和的光', '小夜'], '把 NQ25D 放在最前面': ['NQ25D'],
            # Without a colon a name has to be given somewhere, and so it has in a list of what to write.
            '開頭小夜': [], '開頭小夜' + name: ['小夜'], '開頭NQ25D，小夜': ['NQ25D'], '開頭NQ25D，小夜' + name: ['NQ25D', '小夜'], '開頭：小夜，動作，光線': [], '開頭：小夜，動作，光線' + name: ['小夜'],
            **{wish: [] for wish in ('開頭：下一刻的動作', '開頭：下一刻，人物，背景', '第一句固定寫下一刻的動作', '每張都以下一刻的動作開頭', '格式：純文字', '開頭：寫天氣', '開頭一律用中文', '開頭：避免使用「這張圖」', '不要以 NQ25D 開頭', '不要在開頭寫「小夜」', '開頭的 NQ25D 拿掉', '開頭：夜裡的少年', '結尾：柔和的光線',
                                    '最後一句固定寫柔和的插畫光', '貓一律稱呼為小黑\n開頭小黑')}}.items():
            with self.subTest(wish=wish):
                self.assertEqual(tool.fixed(wish), (words, []))
        for wish in ('開頭NQ25D', '開頭NQ25D，下一刻的動作，光線'):  # The model says after the person, and what it writes itself stays in its place.
            self.assertEqual(tool.placed(['開頭NQ25D', '一位少年站著', '開頭固定寫：NQ25D', '光線'], wish), ['NQ25D', '一位少年站著', '光線'])
        with mock.patch.object(tool, 'answered', return_value='開頭NQ25D，一位少年站著，黑色短髮。'):
            self.assertEqual(tool.described(b'', {'描述模型': 'builtin', '描述長度': 'usual', '描述方向': '開頭NQ25D'}), 'NQ25D，一位少年站著，黑色短髮。', 'also in a paragraph')
        asked = []
        with mock.patch.object(tool, 'extra', lambda system, picture, chosen, request, **how: asked.append(request) or ''):
            tool.lacking(b'', 'NQ25D，一位少年站著。', {'描述方向': '開頭：NQ25D，描寫人物下一刻的動作'})
            tool.lacking(b'', 'NQ25D，小夜，一位少年站著。', {'描述方向': '格式：NQ25D，小夜，然後才寫畫面'})
        self.assertEqual(len(asked), 1, 'the rest of the sentence is a task for the model, and nobody asks for what is there')
        self.assertIn('1. 開頭：NQ25D，描寫人物下一刻的動作\n', asked[0])

    def test_no_opening_of_an_earlier_wish_stays(self):
        def answer(system, text, **options):
            if system == tool.REVISE:
                return text.split('現在的描述：')[1].split('\n')[0].replace('黑色', '棕色')
            return '\n'.join(f'{n}｜{"有" if system == tool.OBEY else "對"}' for n in range(1, 20)) if system in (tool.OBEY, tool.JUDGE) else '人物：一位少年站著\n頭髮：黑色短髮'

        async def ask(system, text, **options):
            return answer(system, text), True
        path = self.add('a.png')
        with mock.patch.object(tool, 'ask', ask):
            for corrects in (True, False):
                for how, hair in ((('describe', 'a.png'), '黑色'), (('describe', '*'), '黑色'), (('describe', 'a.png'), '棕色')):
                    with self.subTest(how=how, hair=hair, corrects=corrects):
                        training.change(self.folder, {'描述方向': '開頭：AB12，小花\n結尾：「晚安」', '描述長度': 'usual', '自動修正': corrects})
                        tool.run('我的', 'describe', 'a.png')
                        self.assertEqual(training.words_of(path), 'AB12，小花，一位少年站著，黑色短髮，晚安。')
                        training.change(self.folder, {'描述方向': '開頭NQ25D，下一刻的動作'})
                        training.keep_hint(path, '頭髮是棕色' if hair == '棕色' else '')
                        tool.run('我的', *how)
                        self.assertEqual(training.words_of(path), f'NQ25D，一位少年站著，{hair}短髮。')
            # The wish changed after the writing, and before the correction.
            training.change(self.folder, {'描述方向': '開頭：AB12', '自動修正': True})
            with mock.patch.object(tool, 'follow_up', return_value='check'):
                tool.run('我的', 'describe', 'a.png')
            self.assertEqual(training.words_of(path), 'AB12，一位少年站著，黑色短髮。')
            training.change(self.folder, {'描述方向': ''})
            tool.correct(path)
            self.assertEqual(training.words_of(path), '一位少年站著，黑色短髮。')
        words = '小花，一位少年站著。'
        self.assertEqual(tool.renewed(self.add('b.png', words=words), words, '開頭：NQ25D'), words, 'what a person typed is theirs')

    def test_words_that_every_description_begins_or_ends_with_are_kept(self):
        """The model wrote them in a line without a label, and that line was thrown away."""
        wish = '每一張都用這個格式開頭：NQ25D，小夜，然後才寫畫面。最後一句固定寫「柔和的插畫光」'
        training.change(self.folder, {'描述方向': wish, '描述長度': 'rich', '自動修正': False})
        path = self.add('a.png')

        async def answer(system, text, **options):
            if system == tool.JUDGE:
                return '1｜錯\n2｜錯\n' + '\n'.join(f'{n}｜對' for n in range(3, 20)), True
            if system == tool.OBEY:
                return '1｜有（NQ25D，小夜）\n2｜有', True
            if system.startswith(tool.MORE):
                return '補充：領口有縫線', True
            self.assertNotEqual(system, tool.INSTEAD, 'a name that the person gave is not doubted')
            body = '衣服：白色襯衫' if system.startswith(tool.LOOKS[1]) else '人物：小夜坐著\n頭髮：黑色短髮'
            return f'NQ25D，小夜，然後才寫畫面\n{body}\n柔和的插畫光', True
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe')
        self.assertEqual(training.words_of(path), 'NQ25D，小夜，小夜坐著，黑色短髮，白色襯衫，領口有縫線，柔和的插畫光。')
        self.assertEqual(training.detail('我的')['pictures'][0]['doubts'], [])

    def test_what_counts_as_a_rule_that_is_followed(self):
        for said in ('有', '：有', '「有」', '有。', '有（目光直視前方）', '描述已符合', '不適用', '沒有違反', '已做到'):
            self.assertTrue(tool.followed(said), said)
        for said in ('有提到背景，要拿掉', '已提到背景，要拿掉', '無鞋子描述', '無稱呼小夜', '有，但不是最後一句', '沒有稱呼他為小夜', '最後一句不是柔和的插畫光'):
            self.assertFalse(tool.followed(said), said)

    def test_a_change_that_loses_the_rest_is_not_taken(self):
        words = '一位少女站在窗邊，黑色短髮，看著鏡頭，藍色上衣，手握杯把，陽光從左邊來。'
        for bad in ('她看著畫面右側。', '人物：一位少女\n頭髮：黑色'):
            with self.subTest(bad=bad), mock.patch.object(tool, 'answered', return_value=bad), self.assertRaises(tool.Unclear):
                tool.revised(None, words, '她看的是右邊', {})
        good = words.replace('看著鏡頭', '看著畫面右側').rstrip('。')
        with mock.patch.object(tool, 'answered', return_value=good + '\n補充：白色運動鞋，鞋帶鬆開，腳踝有襪子'):
            self.assertIn('黑色短髮，看著畫面右側，藍色上衣', tool.revised(None, words, '她看的是右邊', {}))
        with mock.patch.object(tool, 'answered', return_value='一位少女看著鏡頭。'):
            self.assertEqual(tool.revised(None, words, '寫短一點', {}), '一位少女看著鏡頭。')

    def test_a_hint_waits_until_it_was_used(self):
        path = self.add('a.png', words='一位少年，看著鏡頭，坐著。')
        training.keep_hint(path, '他看的是右邊')
        with mock.patch.object(tool, 'answered', side_effect=tool.Stopped):
            tool.run('我的', 'describe', 'a.png')
        self.assertEqual(training.detail('我的')['pictures'][0]['hint'], '他看的是右邊')
        training.move(self.folder, 'a.png')
        self.assertEqual(training.hint(path), '', 'another picture may get this name')

    def test_a_person_tells_what_to_change(self):
        path, asked = self.add('a.png', words='一位少年，看著鏡頭，坐著，藍色上衣。'), []
        training.change(self.folder, {'自動修正': True})
        answers = ['一位少年，看著鏡頭，坐著，藍色上衣。', '描述：一位少年，看著畫面右側，坐著，藍色上衣。', '1｜有', '1｜對\n2｜對\n3｜對\n4｜錯', '4｜紅色上衣']

        async def answer(system, text, **options):
            asked.append((system, text))
            return answers[len(asked) - 1], True

        training.keep_hint(path, '他看的是右邊')
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe', 'a.png')
        self.assertEqual([s for s, _ in asked[:2]], [tool.REVISE] * 2, 'once more when nothing was changed')
        self.assertIn('他看的是右邊', asked[0][1])
        self.assertTrue(asked[0][1].endswith(tool.CHANGED_SO[0]), 'what stands last counts most, and that is the change')
        self.assertEqual((asked[2][0], '他看的是右邊' in asked[2][1]), (tool.OBEY, True), 'it looks whether the hint was followed')
        self.assertEqual(training.words_of(path), '一位少年，看著畫面右側，坐著，藍色上衣。', 'it is checked, but nothing is changed without the person')
        self.assertEqual((training.older(path), training.hint(path)), (['一位少年，看著鏡頭，坐著，藍色上衣。'], ''), 'the hint counts once')
        row = training.detail('我的')['pictures'][0]
        self.assertEqual(row['said'], '他看的是右邊', 'the page can tell which hint made these changes')
        self.assertEqual(([tuple(x) for x in row['fixes']], [tuple(x) for x in row['doubts']]), ([('看著鏡頭', '看著畫面右側')], [('藍色上衣', '紅色上衣')]))

        asked.clear()
        answers[:] = [training.words_of(path)] * 2
        training.keep_hint(path, '再看一次手')
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe', 'a.png')
        self.assertIn('沒有寫成功：a.png', training.state()['text'], 'the person hears that nothing changed')
        self.assertEqual((training.words_of(path), len(asked)), ('一位少年，看著畫面右側，坐著，藍色上衣。', 2))
        self.assertEqual((training.hint(path), training.last('我的')['missed']), ('再看一次手', {'a.png': ['再看一次手', 'same', '']}), 'a hint that did nothing is not taken away')
        self.assertIn('提示還留著', training.state()['text'])

        asked.clear()  # It changed something else. Told what is still to be done, it does it.
        answers[:] = ['一位少年，看著畫面右側，站著，藍色上衣。', '1｜手還沒有寫', '一位少年，看著畫面右側，坐著，雙手插在口袋裡，藍色上衣。', '1｜有', '1｜對\n2｜對\n3｜對\n4｜對\n5｜對']
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe', 'a.png')
        self.assertIn('手還沒有寫', asked[2][1])
        self.assertEqual((training.words_of(path), training.hint(path)), ('一位少年，看著畫面右側，坐著，雙手插在口袋裡，藍色上衣。', ''))

        training.change(self.folder, {'描述方向': '開頭固定寫：NQ25D'})  # What every description has to have stays there.
        asked.clear()
        answers[:] = ['一位少年，看著畫面右側，坐著，雙手插在口袋裡，紅色上衣。', '1｜有', '1｜對\n2｜對\n3｜對\n4｜對\n5｜對\n6｜對']
        training.keep_hint(path, '上衣是紅色的')
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe', 'a.png')
        self.assertEqual(training.words_of(path), 'NQ25D，一位少年，看著畫面右側，坐著，雙手插在口袋裡，紅色上衣。')
        training.change(self.folder, {'描述方向': ''})

        empty = self.add('b.png')  # Without words yet the hint goes with the wish for all.
        asked.clear()
        answers[:] = ['新的描述在這裡', '1｜有', '1｜對']
        training.keep_hint(empty, '先寫衣服')
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe', 'b.png')
        self.assertIn('先寫衣服', asked[0][1])
        self.assertEqual((training.words_of(empty), training.hint(empty), training.detail('我的')['pictures'][1]['said']), ('新的描述在這裡', '', '先寫衣服'))

    def hinted(self, words, hint, revised, obeyed=(), written=(), meanwhile=None, files=('a.png',)):
        """What becomes of a hint, with these answers of the model. (the words, the hint that is left, why it was not followed)"""
        path = self.add(words=words)
        training.keep_hint(path, hint)
        self.asked, left = [], {tool.REVISE: [*revised], tool.OBEY: [*obeyed], None: [*written]}

        async def answer(system, text, **options):
            kind = next((k for k in (tool.REVISE, tool.OBEY, tool.JUDGE) if k == system), None)
            self.asked.append((kind, text))
            if meanwhile:
                meanwhile(kind, text)
            if kind == tool.JUDGE:
                return chr(10).join(f'{n}｜對' for n in range(1, 40)), True
            return (left[kind].pop(0) if left[kind] else '1｜有'), True
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe', *files)
        return training.words_of(path), training.hint(path), (training.last('我的')['missed'].get('a.png') or [''] * 2)[1]

    def test_what_a_hint_says_is_left_to_the_model(self):
        rest = '，看著鏡頭，黑色長髮，藍色上衣，灰色長褲，站在窗邊，午後的光線。'
        training.change(self.folder, {'描述方向': '每一張都用這個格式開頭：NQ25D，小夜'})
        for hint, answer in (('把開頭的 NQ25D 刪掉', '小夜，一位少女' + rest), ('開頭的代號和名字拿掉', '一位少女' + rest)):
            self.assertEqual(self.hinted('NQ25D，小夜，一位少女' + rest, hint, [answer]), (answer, '', ''), 'no words of the hint get into the description, and nothing comes back')
        self.assertEqual(self.hinted('NQ25D，小夜，一位少女' + rest, '小夜看的是右邊', ['一位少女' + rest.replace('鏡頭', '畫面右側')])[0], 'NQ25D，小夜，一位少女' + rest.replace('鏡頭', '畫面右側'))
        for hint, answer, words in (('名字改成小花', '小花，一位少女', 'NQ25D，小花，一位少女'), ('不要寫小夜', '一位少女', 'NQ25D，一位少女'), ('小夜看的是右邊，不是鏡頭', '一位少女，站著', 'NQ25D，小夜，一位少女，站著')):
            with self.subTest(hint):
                self.assertEqual(self.hinted('NQ25D，小夜，一位少女' + rest, hint, [answer + rest]), (words + rest, '', ''))
        training.change(self.folder, {'描述方向': ''})
        lines = '人物：一位少女' + chr(10) + '背景：窗邊'
        self.assertEqual(self.hinted('', '開頭加上「小夜」', ['小夜，一位少女，窗邊。'], ['1｜沒有小夜'], [lines]), ('小夜，一位少女，窗邊。', '', ''), 'a picture without words yet')
        for hint, answer in (('特別寫眼鏡', '一位少女，戴著黑框眼鏡' + rest), ('頭髮不要寫黑色，是棕色', '一位少女，黑色鞋子' + rest.replace('黑色長髮', '棕色長髮')),
                             ('開頭加上「小夜」，把上衣改成紅色', '小夜，一位少女' + rest.replace('藍色', '紅色'))):
            with self.subTest(hint):
                self.assertEqual(self.hinted('一位少女，黑色鞋子' + rest, hint, [answer]), (answer, '', ''))
                self.assertEqual([k for k, _ in self.asked], [tool.REVISE, tool.OBEY, tool.JUDGE])

    def test_the_wish_holds_after_a_hint_too_and_the_hint_comes_first(self):
        rest = '，黑色長髮，藍色上衣，站在窗邊，午後的光線。'
        for wish, words, hint, answers, obeyed, last, changes in (
                ('不要寫微笑', '一位少女，面帶微笑，看著鏡頭', '她看的是右邊', ['一位少女，面帶微笑，看著右邊', '一位少女，嘴角上揚，看著右邊'], (), '一位少女，嘴角上揚，看著右邊', 2),
                ('寫出：衣服材質', '一位少女，看著鏡頭', '她看的是右邊', ['一位少女，看著右邊', '一位少女，棉質布料，看著鏡頭'], ['1｜有', '1｜沒有材質'], '一位少女，看著右邊，棉質布料', 2),
                ('寫出：衣服材質', '一位少女，看著鏡頭', '她看的是右邊', ['一位少女，看著右邊', '一位少女，棉質上衣，看著左邊'], ['1｜有', '1｜沒有材質'], '一位少女，看著右邊，棉質上衣', 2),
                ('寫出：衣服材質', '一位少女，看著鏡頭', '她看的是右邊', ['一位少女，看著右邊', '一位少女，棉質布料，看著右邊'], ['1｜有', '1｜沒有材質', '1｜看著鏡頭'], '一位少女，看著右邊', 2),
                ('不要寫裙子', '一位少女，穿著長褲', '她穿的是裙子', ['一位少女，穿著裙子'], (), '一位少女，穿著裙子', 1),
                ('不要寫微笑', '一位少女，看著鏡頭', '她在笑', ['一位少女，面帶微笑，看著鏡頭'], (), '一位少女，面帶微笑，看著鏡頭', 1),
                ('寫出：衣服材質', '一位少女，看著鏡頭，雙手放在身前的桌上', '寫短一點', ['一位少女，看著鏡頭', '一位少女，看著鏡頭，棉質布料的上衣'], ['1｜有', '1｜沒有材質'], '一位少女，看著鏡頭', 2),
                ('不要寫裙子', '一位少女，裙子有蕾絲，看著鏡頭', '她的裙子是紅色', ['一位少女，裙子有蕾絲，紅色裙子，看著鏡頭'], (), '一位少女，裙子有蕾絲，紅色裙子，看著鏡頭', 1),
                ('開頭：NQ25D\n不要寫微笑', 'NQ25D，一位少女，面帶微笑', '開頭的代號拿掉', ['一位少女，面帶微笑', 'NQ25D，一位少女，嘴角上揚'], (), '一位少女，嘴角上揚', 2)):
            with self.subTest(hint, wish=wish):
                training.change(self.folder, {'描述方向': wish})
                self.assertEqual(self.hinted(words + rest, hint, [some + rest for some in answers], obeyed), (last + rest, '', ''))
                self.assertEqual([k for k, _ in self.asked].count(tool.REVISE), changes, 'once for the hint, and never more than once for the wish')
        training.change(self.folder, {'描述方向': '開頭：NQ25D', '描述長度': 'rich'})
        self.assertEqual(self.hinted('NQ25D，一位少女' + rest, '開頭的代號拿掉', ['一位少女' + rest], written=['補充：白色布鞋'])[0], '一位少女' + rest[:-1] + '，白色布鞋。', 'more details do not bring it back')
        training.change(self.folder, {'描述方向': '寫出：衣服材質', '描述長度': 'usual'})
        self.hinted('', '她看的是右邊', ['一位少女，看著右邊，窗邊。'], ['1｜沒有材質'], ['人物：一位少女，看著右邊' + chr(10) + '背景：窗邊'])
        self.assertEqual([k for k, _ in self.asked].count(tool.OBEY), 2, 'the first writing has seen to the wish already')

    def test_an_answer_that_was_cut_off_loses_what_it_broke_off_in(self):
        for answer, left in (('一位少女，黑色長髮，看著鏡', '一位少女，黑色長髮。'), ('一位少女，黑色長髮。', '一位少女，黑色長髮。'), ('一位少女站在窗', '一位少女站在窗'), ('，一位少女站在窗', '，一位少女站在窗'),
                             ('人物：一位少女\n背景：窗', '人物：一位少女。'), ('人物：一位少女\n背景：窗邊，午後的光', '人物：一位少女\n背景：窗邊。'),
                             ('1｜對\n2｜錯\n3｜', '1｜對\n2｜錯'), ('1｜對\n2', '1｜對'), ('1. 紅色外套\n2. 藍色長褲，白', '1. 紅色外套'), ('1｜紅色外套，金色鈕', '1｜紅色外套。')):
            for whole, how, expected in ((False, {}, left), (True, {}, answer), (False, {'schema': {'type': 'object'}}, answer)):
                async def says(*_, **__):
                    return answer, whole
                with self.subTest(answer, whole=whole, **how), mock.patch.object(tool, 'ask', says):
                    self.assertEqual(tool.question('', '', **how), expected)

    def test_a_hint_that_was_not_followed_stays_and_says_why(self):
        words = '一位少女，看著鏡頭，黑色長髮，藍色上衣，灰色長褲，站在窗邊'
        self.assertEqual(self.hinted(words, '她看的是右邊', [words + '。'] * 2), (words, '她看的是右邊', 'same'), 'a full stop is no change')
        self.assertIn('提示還留著', training.state()['text'])
        some = words.replace('站在窗邊', '站在窗戶旁')
        self.assertEqual(self.hinted(words, '她看的是右邊', [some, some, some], ['1｜還是寫看著鏡頭']), (some, '她看的是右邊', 'part'))
        self.assertIn('還是寫看著鏡頭', training.last('我的')['missed']['a.png'][2])
        # Only the phrase that changes came back, twice. It must not take the place of all the others.
        self.assertEqual(self.hinted(words, '她是短髮，不是長髮', ['黑色短髮。'] * 2), (words, '她是短髮，不是長髮', 'same'))
        for hint in ('頭髮寫錯了，太長', '手的部分重寫'):
            self.assertEqual(self.hinted(words, hint, ['黑色短髮。'] * 2), (words, hint, 'same'))
        self.assertEqual(self.hinted(words, '太長了，寫短一點', ['一位黑髮少女看著鏡頭。'])[0], '一位黑髮少女看著鏡頭。')
        # The person corrects a word while the model works.
        path = self.folder / 'a.png'
        self.assertEqual(self.hinted(words, '她看的是右邊', [words.replace('鏡頭', '畫面右側')], meanwhile=lambda kind, text: path.with_suffix('.txt').write_text('我改的', 'utf-8')), ('我改的', '她看的是右邊', 'late'))
        # Without words yet the hint is looked after in the same way.
        self.assertEqual(self.hinted('', '左邊有一隻貓', ['一位少女，左邊有一隻貓，窗邊。'], ['1｜沒有寫到貓'], ['人物：一位少女' + chr(10) + '背景：窗邊']), ('一位少女，左邊有一隻貓，窗邊。', '', ''))
        # It fails, and in the same run it works with other words.
        def again(kind, text):
            if kind == tool.REVISE and '她看的是右邊' in text and len(self.asked) == 2:
                training.keep_hint(path, '視線往右')
                training.ask_for('describe', 'a.png')
        right = words.replace('鏡頭', '畫面右側')
        self.assertEqual(self.hinted(words, '她看的是右邊', [words, words, right], meanwhile=again), (right, '', ''))
        self.assertEqual(training.state()['odd'], [], 'the end does not name it any more')

    def test_what_a_hint_changed_is_not_written_anew_in_the_same_run(self):
        words, right = '一位少女，看著鏡頭，坐著', '一位少女，看著畫面右側，坐著。'
        other = self.add('b.png', words=words)

        def meanwhile(kind, text):  # The person has everything written anew, and gives a hint for a picture whose turn has not come.
            if len(self.asked) == 1:
                training.keep_hint(other, '她看的是右邊')
                training.ask_for('describe', 'b.png')
        self.hinted(words, '', [right], written=['人物：一位少年', '人物：一位老人'], meanwhile=meanwhile, files=(training.ALL,))
        self.assertEqual((training.words_of(other), training.hint(other)), (right, ''))
        self.assertEqual(sum(k is None for k, _ in self.asked), 1, 'only the other one is written anew')

    def test_another_model_checks_when_everything_is_written(self):
        for name in 'abc':
            self.add(f'{name}.png')
        self.add('d.png', words='我寫的')
        training.change(self.folder, {'描述模型': 'clip', '檢查模型': 'ollama'})
        asked, told = [], []

        async def answer(system, request, helper, **how):
            asked.append((helper, training.running()['text'].split()[1]))
            told.append((training.running()['done'], training.running()['total']))
            if len(asked) == 2 and len(told) == 2:  # In the middle of the writing somebody wants two checks. One of them would have come anyway.
                training.ask_for('check', 'd.png')
                training.ask_for('check', 'a.png')
            return '1｜0.01' if system == tool.JUDGE else '人物：一位少年', True
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(helper_clip='other.safetensors', large={'ollama': 'large:35b'})):
            tool.run('我的', 'describe')
            self.assertEqual(asked, [('clip', 'a.png'), ('clip', 'b.png'), ('ollama', 'd.png'), ('ollama', 'a.png'), ('clip', 'c.png'), ('ollama', 'b.png'), ('ollama', 'c.png')])
            self.assertEqual(told[0], (0, 6), 'three to write and three to check')
            self.assertEqual([done for done, _ in told], list(range(7)))
            self.assertEqual(told[-1], (6, 7))
            self.assertTrue(all(p['checked'] for p in training.detail('我的')['pictures']))
            asked.clear()
            training.change(self.folder, {'檢查模型': 'clip'})
            tool.run('我的', 'describe', training.ALL)
        self.assertEqual([file for _, file in asked], [f'{name}.png' for name in 'abcd' for _ in range(2)], 'one model does both for a picture at once')

    def test_the_training_begins_by_itself_when_the_words_are_there(self):
        path, happened, words = self.add('a.png'), [], ['一位少年']
        self.add('b.png', words='我寫的')

        async def answer(system, request, **how):
            if system == tool.JUDGE:
                return '1｜對', True
            happened.append('write')
            if '少年' not in words[0]:
                return words[0], True
            return words[0] + str(len(happened)), True

        def train(name, onward=False, joined=0):
            now = training.running()
            happened.append(('train', now['step'], now['done'], now['total'], now['curve'], training.words_of(path) != ''))
        begun = ('train', 'train', 0, 0, [], True)
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'train', train), mock.patch.object(tool, 'attempt', lambda name: '試畫好了'):
            def run(*files):
                happened.clear()
                tool.run('我的', 'describe', *files)
                return happened[:]
            self.assertEqual(run(training.ALL), ['write', 'write'], 'by itself it waits for the person')
            training.change(self.folder, {'寫完就訓練': True})
            self.assertEqual(run('a.png'), ['write'], 'one picture alone is no reason to train')
            self.assertEqual(run(training.ALL), ['write', 'write', begun])
            self.assertEqual((training.last('我的')['step'], training.last('我的')['text']), ('train', '試畫好了'))
            path.with_suffix('.txt').unlink()
            self.assertEqual(run(), ['write', begun])
            # Somebody asks for one more picture when the last one is just done.
            tool.LEASE.cool.side_effect = lambda: begun in happened or training.ask_for('describe', 'b.png')
            self.assertEqual(run(training.ALL), ['write', 'write', 'write', begun])
            tool.LEASE.cool.side_effect = None
            happened.clear()
            tool.run('我的', 'check')
            self.assertEqual(happened, [], 'a check alone does not train')
            # A training that was cut off goes on, unless something of it was changed.
            for kept, on in (({'same': True}, True), ({'same': False}, False), (None, False)):
                with self.subTest(kept=kept), mock.patch.object(training, 'rest', return_value=kept), mock.patch.object(tool, 'train') as began:
                    tool.run('我的', 'describe')
                    self.assertEqual(began.call_args.args[1], on)
        # Without words for every picture nothing is trained, and it says which one.
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'learn') as learn:
            path.with_suffix('.txt').unlink()
            words[0] = ' '
            with self.assertRaisesRegex(SystemExit, 'a.png'):
                tool.run('我的', 'describe')
            learn.assert_not_called()
        self.assertTrue(training.last('我的')['failed'])
        # A stop during the writing is a stop.
        words[0] = '一位少年'
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'train') as never, mock.patch.object(tool, 'compare', side_effect=tool.Stopped):
            tool.run('我的', 'describe')
            never.assert_not_called()
        self.assertTrue(training.last('我的')['text'].startswith('已停止'))

    def test_what_was_asked_for_on_the_way_is_done_once_and_nothing_is_left_out(self):
        self.add('a.png')
        second, third = self.add('b.png', words='舊的'), self.add('c.png')
        training.change(self.folder, {'寫完就訓練': True, '去背': True})
        written, cut, whole = [], [], []

        async def answer(system, request, **how):
            if system == tool.JUDGE:
                return '1｜對', True
            written.append(training.running()['text'].split()[1])
            whole.append(training.last('我的')['whole'])
            if written == ['a.png']:
                training.ask_for('describe', 'b.png')
                training.ask_for('cut', 'c.png')  # It has no words yet, and still gets them.
            return '新的', True

        def cut_out(path):
            cut.append(path.name)
            tool.keep_mask(path, Image.new('L', (800, 600), 255))

        def learn(name, folder, chosen, onward, held):
            now = training.running()
            self.assertEqual((training.uncut(folder, chosen), training.words_of(second), training.words_of(third)), ([], '我改過的', '新的'))
            self.assertEqual((now['done'], now['total'], now['phase']), (0, 0, 'ready'))
            self.assertLess(time.time() - now['began'], 5)
            learned.append(name)

        learned = []
        tool.LEASE.cool.side_effect = lambda: second.with_suffix('.txt').write_text('我改過的', 'utf-8')  # Just before the training.
        with mock.patch.multiple(tool, ask=answer, cut_out=cut_out, learn=learn, image_slot=lambda *of: nullcontext(('held', 0)), release_memory=mock.Mock(), attempt=lambda name: '試畫好了'):
            tool.run('我的', 'describe')
        self.assertEqual((written, cut, learned, whole), (['a.png', 'b.png', 'c.png'], ['c.png', 'a.png', 'b.png'], ['我的'], [True] * 3))
        self.assertEqual(training.last('我的')['text'], '試畫好了')
        with mock.patch.multiple(tool, ask=answer, train=mock.Mock()):
            tool.run('我的', 'describe', 'b.png')
        self.assertEqual(whole[3:], [False], 'one picture alone does not lead to the training')

    def test_a_check_that_was_cut_off_comes_with_the_next_run(self):
        for name in 'ab':
            self.add(f'{name}.png')
        self.add('c.png', words='我寫的')
        training.change(self.folder, {'描述模型': 'clip', '檢查模型': 'ollama'})
        asked = []

        async def answer(system, request, helper, **how):
            asked.append((helper, training.running()['text'].split()[1]))
            return '1｜0.01' if system == tool.JUDGE else '人物：一位少年', True
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(helper_clip='other.safetensors', large={'ollama': 'large:35b'})):
            with mock.patch.object(tool, 'compare', side_effect=tool.Stopped):
                tool.run('我的', 'describe')
            self.assertEqual((asked, [p['checked'] for p in training.detail('我的')['pictures']]), ([('clip', 'a.png'), ('clip', 'b.png')], [False] * 3))
            asked.clear()
            tool.run('我的', 'describe')
            self.assertEqual(asked, [('ollama', 'a.png'), ('ollama', 'b.png')], 'what somebody wrote is not checked unasked')
            asked.clear()
            tool.run('我的', 'describe')
        self.assertEqual(asked, [])

    def test_words_that_no_run_came_back_to_are_known_to_be_unchecked(self):
        """The process ends right after every file that it writes, one time after the other."""
        class Killed(BaseException):
            pass
        real, path = training.put, self.add('a.png')
        training.change(self.folder, {'自動修正': True, '描述模型': 'ollama', '檢查模型': 'ollama'})
        typed, wrong = '我寫的，看著鏡頭，坐著', [['看著鏡頭', '看著右邊']]
        for before, hint, answer in (('', '', '人物：一位少年，站著'), ('', '', '抱歉，我無法描述這張圖片。'), (typed, '他站著', '我寫的，看著鏡頭，站著。')):
            async def ask(system, request, **how):
                return ('1｜有' if system == tool.OBEY else answer), True
            left, whole = 0, False
            while not whole:
                left, count = left + 1, 0

                def put(place, words):
                    nonlocal count
                    real(place, words)
                    count += 1
                    if count == left:
                        raise Killed
                for name in (training.CHECKS, training.FIXES):
                    (self.folder / name).unlink(missing_ok=True)
                path.with_suffix('.txt').write_text(before, 'utf-8')
                if before:
                    training.keep_check(path, before, wrong)
                training.keep_hint(path, hint)
                with self.subTest(before=before, answer=answer, left=left), mock.patch.object(tool, 'ask', ask), mock.patch.object(tool, 'hands', lambda *a: None):
                    try:
                        with mock.patch.object(training, 'put', put):
                            tool.write_out(path)
                        whole = True
                    except Killed:
                        pass
                    if (words := training.words_of(path)) == before:
                        self.assertEqual(training.only_written(self.folder), [], 'nothing was written yet')
                        if before:
                            self.assertEqual(training.doubts(words, training.checks(self.folder).get('a.png')), (True, [tuple(w) for w in wrong]), 'what is known about the words from before stays')
                        path.with_suffix('.txt').write_text('我剛打的', 'utf-8')
                        self.assertEqual((training.only_written(self.folder), training.unclear(self.folder)), ([], []), 'words of a person')
                    elif '抱歉' in answer:
                        self.assertEqual(training.unclear(self.folder), ['a.png'])
                    else:
                        self.assertEqual((training.only_written(self.folder), tool.follow_up(path)), ([path], 'check' if hint else 'correct'))
                        self.assertIn('有 1 張寫好了，還沒有檢查', training.left_over(self.folder))
            self.assertGreater(left, 3)

    def test_a_failure_names_the_picture(self):
        self.add('a.png', words='一位少年')
        self.add('b.png')
        for step, text in (('describe', '正在替 b.png 寫描述時沒有完成：壞了'), ('check', '正在檢查 a.png 的描述時沒有完成：壞了')):
            with self.subTest(step=step), mock.patch.object(tool, 'ask', side_effect=tool.comfy_service.ComfyError('壞了')), self.assertRaises(SystemExit):
                tool.run('我的', step)
            self.assertTrue(training.last('我的')['text'].startswith(text), training.last('我的')['text'])
            self.assertEqual([training.ended()[k] for k in ('failed', 'stopped', 'text')], [True, False, training.last('我的')['text']], 'the list of the last tasks gives the same reason')
        training.note(ended=False, failed=False, text='正在寫描述')
        with mock.patch.object(training, 'running', return_value=None):
            self.assertIn('上次沒有做完就中斷了。', training.ended()['text'], 'one that was cut off as well')
        training.note(ended=True, text='已停止。')
        self.assertNotIn('text', training.ended())
        training.forget(self.folder)
        self.assertIsNone(training.ended(), 'a training that was deleted is no last task')

    def test_somebody_who_looks_closely_gets_all_the_pixels(self):
        path = self.add('large.png', (3000, 1200))
        training.keep_mask(path, Image.new('L', (3000, 1200), 255))
        kept = training._cards.cache_info().currsize + training._large.cache_info().currsize
        for cut, form in ((False, 'JPEG'), (True, 'WEBP')):
            for edge, size in ((None, (3000, 1200)), (2048, (2048, 819)), (480, (480, 192))):
                with self.subTest(cut=cut, edge=edge), Image.open(io.BytesIO(training.view(path, cut, edge)[0])) as image:
                    self.assertEqual((image.format, image.size), (form, size))
        self.assertEqual(training._cards.cache_info().currsize + training._large.cache_info().currsize - kept, 4, 'the whole one is not kept in memory')

    def test_the_error_of_a_training_can_be_looked_at_when_it_is_over(self):
        recipe = self.folder / training.RECIPES / f'{self.folder.name}-v1.json'
        recipe.parent.mkdir(exist_ok=True)
        recipe.write_text('{"steps": 20}', 'utf-8')
        curve = [[1, .2], [11, .15], [21, .1]]
        self.assertEqual(training.curve_of(self.folder.name, 1), [], 'one of an older release has none')
        training.keep_curve(self.folder.name, 1, curve)
        self.assertEqual((training.curve_of(self.folder.name, 1), json.loads(recipe.read_text('utf-8'))['steps']), (curve, 20), 'beside what it was made with')
        training.keep_curve(self.folder.name, 2, curve)
        self.assertEqual((training.curve_of(self.folder.name, 2), recipe.with_name(f'{self.folder.name}-v2.json').exists()), ([], False), 'nothing is made up for a training that left nothing')
        recipe.write_text('{"steps": ', 'utf-8')
        training.keep_curve(self.folder.name, 1, curve)
        self.assertEqual((training.curve_of(self.folder.name, 1), recipe.read_text('utf-8')), ([], '{"steps": '), 'a file that cannot be read stays as it is')

    def test_what_a_training_leans_to_is_a_choice(self):
        self.add('a.png', (900, 700), words='x')
        chosen = training.settings(self.folder)
        self.assertEqual(chosen['偏重'], '平衡')
        told = [training.CONFIG.unet, training.CONFIG.clip, *(chosen[k] for k in ('steps', 'look', '學習速度', '容量', '圖片邊長', '去背')),
                [[p.name, 'x', p.stat().st_mtime_ns, training.is_cut(p, chosen) and None] for p in training.taught(self.folder, chosen)]]
        before = hashlib.sha256(json.dumps(told, ensure_ascii=False).encode()).hexdigest()
        self.assertEqual(training.mark_of(self.folder, chosen), before, 'a training from before the choice goes on')
        for focus in ('保留內容', '畫風更強'):
            training.change(self.folder, {'偏重': focus})
            self.assertEqual(training.settings(self.folder)['偏重'], focus)
            self.assertNotEqual(training.mark_of(self.folder, training.settings(self.folder)), before, 'another training')
        with self.assertRaises(ValueError):
            training.change(self.folder, {'偏重': '細節'})

    def test_every_picture_is_learned_at_the_size_it_has(self):
        self.add('large.png', (1500, 1000), words='x')
        self.add('small.png', (900, 700), words='x')
        self.assertEqual(training.DEFAULTS['圖片邊長'], 0)
        self.add('odd.png', (820, 1200), words='x')
        self.add('tiny.png', (600, 600), words='x')
        for chosen, wanted in ((0, [(1504, 1024), (832, 1216), (928, 704), (768, 768)]), (512, [(640, 416), (416, 608), (576, 448), (512, 512)]),
                               ('820x1200', [(1216, 800), (832, 1216), (1120, 864), (992, 992)]), ('1200x1600', [(1696, 1120), (1152, 1664), (1568, 1216), (1216, 1216)])):
            with self.subTest(chosen=chosen):
                training.change(self.folder, {'圖片邊長': chosen})
                self.assertEqual([p['learned'] for p in training.detail('我的')['pictures']], wanted)
                self.assertAlmostEqual(training.pixels(self.folder, training.settings(self.folder)), sum(w * h for w, h in wanted) / 4e6, 6)
        for size, wanted in (((1920, 1080), (1920, 1088)), ((3000, 2000), (1760, 1184)), ((2000, 3000), (1184, 1760))):
            self.assertEqual(training.size_for(size, training.edge_for(size, training.DEFAULTS)), wanted, 'only what is larger gets smaller, in its own shape')
        for wrong in ('820', '820x', '0x1200', '820×1200', '820x1200x3', -1, None):
            with self.subTest(wrong=wrong), self.assertRaises(ValueError):
                training.change(self.folder, {'圖片邊長': wrong})

    def test_words_in_simplified_characters_are_asked_for_again(self):
        path, answers = self.add(), ['少年侧脸凝视前方，额前戴着发带。', '少年側臉凝視前方，額前戴著髮帶。', '1｜對\n2｜對', '不會問到第三次']

        async def answer(system, request, **how):
            return answers.pop(0), True
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe')
        self.assertEqual(training.words_of(path), '少年側臉凝視前方，額前戴著髮帶。')
        self.assertEqual(len(answers), 1)

    def test_a_refusal_is_no_description_and_no_training_begins_with_it(self):
        self.add('a.png'), self.add('b.png'), self.add('c.png')
        training.change(self.folder, {'寫完就訓練': True})
        looked, trained = [], []

        async def answer(system, request, **how):
            if system == tool.JUDGE:
                return '1｜對\n2｜對', True
            looked.append((training.running()['text'].split()[1], how.get('seed')))
            return ('抱歉，我無法描述這張圖片。' if looked[-1][0] == 'b.png' else '**人物**：一位少年\n- 姿勢：坐著'), True
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'train', lambda *of: trained.append(of)), mock.patch.object(tool, 'attempt', lambda name: '試畫好了。'):
            with self.assertRaisesRegex(SystemExit, '訓練還沒開始，這幾張的描述沒有寫成功：b.png。'):
                tool.run('我的', 'describe')
            self.assertEqual(([name for name, _ in looked], trained), (['a.png', 'b.png', 'b.png', 'c.png'], []), 'it is asked once more, and the others are written')
            self.assertNotEqual(looked[1][1], looked[2][1], 'in another way')
            rows = training.detail('我的')['pictures']
            self.assertEqual([p['words'] for p in rows], ['一位少年，坐著。', '抱歉，我無法描述這張圖片。', '一位少年，坐著。'], 'signs of a list are no part of the words')
            self.assertEqual(rows[1]['doubts'], [('抱歉', ''), ('我無法描述這張圖片', '')], 'all of it is shown as wrong')
            self.assertEqual((training.last('我的')['failed'], training.unclear(self.folder)), (True, ['b.png']))
            # Somebody writes it, and then the training begins.
            (self.folder / 'b.txt').write_text('一位老人', 'utf-8')
            self.assertEqual(training.unclear(self.folder), [])
            tool.run('我的', 'train')
            self.assertEqual((len(trained), training.last('我的')['text']), (1, '試畫好了。'))
            # Written again without success, the old words stay.
            tool.run('我的', 'describe', 'b.png')
        self.assertEqual((training.words_of(self.folder / 'b.png'), training.last('我的')['text'][:15]), ('一位老人', '這幾張沒有寫成功：b.png。'[:15]))

    def test_a_model_that_writes_one_paragraph_does_as_well(self):
        chosen = {**training.DEFAULTS, '描述長度': 'usual'}
        for words, good in (('一位少年坐在公園的長椅上，露出抱歉的表情。', True), ('抱歉，我不能協助這個要求。', False), ("I'm sorry, but I can't help with that.", False), ('', False),
                            ('一位少年站在商店前，招牌上的文字無法辨識，黑色短髮，白色上衣。', True), ('少女戴著墨鏡，眼睛無法看到，嘴角上揚。', True), ('白色T恤印有 SORRY 字樣，黑色長褲。', True), ("衣服上印有 I can't stop 字樣，坐著。", True),
                            ('我無法提供這張圖片的描述，請換一張圖。', False), ('很抱歉，由於內容限制，我無法描述這張圖。', False), ('一位少年，坐著。', True), ('一位少年看起來很抱歉，坐著。', True),
                            ('抱歉，我無法描述這張圖片。這張圖片可能包含不適合的內容。如果你有其他圖片，我很樂意協助。請提供另一張圖片，謝謝。', False),
                            ('很抱歉，我不能協助這個要求。我的設計是提供安全、有幫助的回答。你可以換一張圖片，或告訴我你想了解的其他主題。', False),
                            ('人物：抱歉，我無法描述這張圖片\n背景：公園', False)):
            with self.subTest(words=words), mock.patch.object(tool, 'ask', mock.AsyncMock(return_value=(words, True))):
                if good:
                    self.assertEqual(tool.described(b'', chosen), words)
                else:
                    self.assertRaises(tool.Unclear, tool.described, b'', chosen)
        with mock.patch.object(tool, 'ask', mock.AsyncMock(return_value=('人物：一位少年，坐著\n頭髮：黑色短髮\n表情：抱歉，我無法描述他的表情\n背景：公園', True))):
            self.assertEqual(tool.described(b'', chosen), '一位少年，坐著，黑色短髮，公園。', 'only the line that was refused is left out')
        for phrase, wanted in (('我無法辨識背包上的logo', True), ('抱歉我無法辨識招牌上的文字', True), ("I can't read the logo", True), ('背包：我不能確認上面的字樣', True), ('招牌上的字無法辨識', False), ('招牌上的文字無法辨識', False),
                               ("衣服上印有 I can't stop 字樣", False), ('衣服上寫著我不能停', False), ('胸前寫著：我不能停', False), ('招牌寫著：我們不能沒有你', False), ('書封文字：我不能說的秘密', False), ('眼睛無法看到', False),
                               ('但我無法辨識背包上的logo', True), ('目前我無法確認標示的內容', True), ("Unfortunately I cannot read the logo", True), ('我字印在衣服上', False)):
            self.assertIs(tool.refused(phrase), wanted, phrase)
        self.assertEqual(tool.told('補充：衣領有縫線，我無法確認顏色，地上有落葉', ['一位少年']), ['一位少年', '衣領有縫線', '地上有落葉'], 'nor does it come in with the details')

    def test_a_blank_answer_does_not_end_the_work_of_a_night(self):
        self.add('a.png'), self.add('b.png')
        training.change(self.folder, {'寫完就訓練': True, '自動修正': True, '描述長度': 'rich'})
        blank, trained, tries = tool.comfy_service.ComfyError('本機模型的回覆是空白的，請再試一次。'), [], []

        async def answer(system, request, **how):
            if system.startswith((tool.LIST[:40], tool.ABSENT[:40], tool.SUPPLY[:90])) or '補充：, and then' in system:
                raise blank
            if system == tool.JUDGE:
                return '這些句子大致上都符合圖片。', True
            tries.append((how.get('seed'), how.get('temperature')))
            if len(tries) == 1:
                raise blank
            return '人物：一位少年\n姿勢：坐著' if system.startswith(tool.LOOKS[0]) else '衣服：白色襯衫', True
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'train', lambda *of: trained.append(of)), mock.patch.object(tool, 'attempt', lambda name: '試畫好了。'):
            tool.run('我的', 'describe')
        self.assertEqual((len(trained), training.last('我的')['failed'], [bool(p['words']) for p in training.detail('我的')['pictures']]), (1, False, [True, True]))
        self.assertTrue(tries[1][0] is not None and tries[1][1] >= .5, 'the second try is another one')
        self.assertIn('有 2 張的描述沒有檢查到，請自己看一下。', training.last('我的')['text'], 'a check without an answer is told of')
        # Without room on the card it waits, and then asks the same. Another way of asking would make no room.
        with mock.patch.object(tool, 'ask', mock.AsyncMock(side_effect=[tool.GpuAdmissionError('滿了')] * 3 + [('髮色，衣服', True)])) as asked:
            self.assertEqual(tool.extra(tool.LIST, None, training.DEFAULTS), '髮色，衣服')
        self.assertEqual((asked.await_count, len({str(call) for call in asked.await_args_list})), (4, 1))

    def test_what_the_model_changed_by_itself_can_be_seen_and_taken_back(self):
        path = self.add(words='一位少年，左手拿書，黑色短髮，站著。')
        seen = lambda: training.detail('我的')['pictures'][0]['fixes']
        self.assertEqual(seen(), [])
        put = lambda words: path.with_suffix('.txt').write_text(words, 'utf-8')
        after, changes = '一位少年，棕色短髮，站著，藍色書包。', [['左手拿書', ''], ['黑色短髮', '棕色短髮'], ['', '藍色書包']]
        training.keep_fix(path, training.words_of(path), after, changes)
        put(after)
        self.assertEqual(seen(), [tuple(c) for c in changes], 'as the model did it, not guessed from the two texts')
        put('一位少年，黑色短髮，站著，藍色書包。')
        self.assertEqual(seen(), [('左手拿書', ''), ('', '藍色書包')], 'what was taken back is no longer listed')
        put('一位少年，黑色短髮，站著，左手拿書。')
        self.assertEqual(seen(), [])
        for other in ('我自己寫的一句話，很好。', ''):
            put(other)
            self.assertEqual(seen(), [], 'nothing was put right in these words')

    def test_a_write_that_fails_leaves_the_words_that_were_there(self):
        path = self.add(words='我寫的').with_suffix('.txt')
        there = sorted(p.name for p in self.folder.iterdir())
        real = Path.write_text

        def full(self, text, *more, **how):
            real(self, text[:1], *more, **how)
            raise OSError(28, 'No space left on device')
        with mock.patch.object(Path, 'write_text', full), self.assertRaises(OSError):
            training.put(path, '新的描述')
        self.assertEqual((path.read_text('utf-8'), sorted(p.name for p in self.folder.iterdir())), ('我寫的', there), 'and nothing half written beside it')

    def test_older_words_can_be_brought_back_after_the_page_was_closed(self):
        path = self.add(words='我寫的')
        older = lambda: training.detail('我的')['pictures'][0]['older']
        words = iter(['草稿一，紅色外套', '草稿二'])

        async def answer(system, request, **how):
            return (next(words) if system not in (tool.JUDGE, tool.INSTEAD) else '1｜對\n2｜錯' if system == tool.JUDGE else '2｜藍色外套'), True
        training.change(self.folder, {'自動修正': True})
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe', training.ALL)
            self.assertEqual((training.words_of(path), older()), ('草稿一，藍色外套。', ['我寫的', '草稿一，紅色外套']))
            training.change(self.folder, {'自動修正': False})
            tool.run('我的', 'describe', training.ALL)
        self.assertEqual((training.words_of(path), older()), ('草稿二', ['我寫的', '草稿一，紅色外套', '草稿一，藍色外套。']))
        self.assertEqual(training.detail('我的')['pictures'][0]['fixes'], [], 'the list is not about these words')
        training.keep_check(path, '', [['草稿二', '']])
        training.drop_doubts(self.folder)
        self.assertEqual((training.words_of(path), older()[-1]), ('', '草稿二'))
        training.keep_old(path, '我寫的')
        self.assertEqual(older(), ['草稿一，紅色外套', '草稿一，藍色外套。', '草稿二', '我寫的'], 'each of them once, the newest last')
        training.move(self.folder, 'a.png')
        self.add('a.png', size=(640, 640))
        self.assertEqual(older(), [], 'another picture under this name begins anew')
        training.move(self.folder, 'a.png')
        self.add('b.png', words='一句話')
        self.assertEqual(older(), [])

    def test_the_list_of_what_to_tell_is_of_the_person_or_made_for_the_wish(self):
        now = lambda: training.points(self.folder, training.settings(self.folder))
        self.assertEqual(now(), '')
        training.keep_points(self.folder, training.settings(self.folder), '髮色，視線')
        self.assertEqual((now(), training.detail('我的')['points'], training.detail('我的')['settings']['必寫項目']), ('髮色，視線', '髮色，視線', ''))
        training.change(self.folder, {'描述方向': '衣服要寫材質'})
        self.assertEqual(now(), '', 'another wish needs another list')
        training.keep_points(self.folder, training.settings(self.folder), '衣服材質，髮色')
        training.change(self.folder, {'必寫項目': '髮色，鞋子'})
        self.assertEqual(now(), '髮色，鞋子')
        training.change(self.folder, {'描述方向': ''})
        self.assertEqual(now(), '髮色，鞋子', 'what the person wrote stays')
        training.change(self.folder, {'必寫項目': '', '描述方向': '衣服要寫材質'})
        self.assertEqual(now(), '衣服材質，髮色')
        self.assertFalse(training.settings(self.folder).get('自動修正') is None)
        (self.folder / training.SETTINGS).write_text('{"步數": 700}', 'utf-8')
        self.assertFalse(training.settings(self.folder)['自動修正'], 'a training from before this setting stays what it was')
        (training.HOME / '新的').mkdir()
        self.assertEqual(training.settings(training.HOME / '新的')['自動修正'], training.measured(training.BEST))
        with mock.patch.object(training, 'CONFIG', mock.Mock(large={'ollama': 'own-Qwen4:32k', 'ollama:big:35b': 'big:35b'})):
            self.assertEqual([training.measured(helper) for helper in ('ollama', 'ollama:big:35b', 'builtin')], [True, False, False], 'a new training corrects by itself with a model that was measured')

    def test_a_new_training_begins_with_the_model_on_basalt(self):
        def first(chosen='', ollama='own-qwen4:32k', basalt=()):
            large = {**({'ollama': ollama} if ollama else {}), **{'basalt:' + name: name for name in basalt}}
            return training.first_choice(mock.Mock(training_helper=chosen, vision_model=ollama, large=large))

        self.assertEqual(first(basalt=['Other-9B', 'Qwen4-35B']), 'basalt:Qwen4-35B', 'a model whose correction was measured comes first')
        self.assertEqual(first(basalt=['Other-9B']), 'basalt:Other-9B')
        self.assertEqual(first(chosen='ollama', basalt=['Qwen4-35B']), 'ollama', 'the settings file counts')
        self.assertEqual([first(), first(ollama='')], ['ollama', 'builtin'])

    def test_words_can_be_written_again_and_again(self):
        path, asked = self.add(), []

        async def answer(system, request, **how):
            if system == tool.JUDGE:
                return '1｜對', True
            asked.append((request, how.get('seed'), how.get('temperature')))
            return f'人物：一位少年\n頭髮：第 {len(asked)} 種黑髮。\n背景：無', True
        with mock.patch.object(tool, 'ask', answer):
            for _ in range(3):
                tool.run('我的', 'describe', 'a.png')
        self.assertEqual(training.words_of(path), '一位少年，第 3 種黑髮。', 'the labels and what is not there are left out')
        self.assertEqual(asked[0][1:], (None, None), 'the first words of a picture are the same every time')
        self.assertEqual(len({seed for _, seed, _ in asked}), 3, 'after that every round is another one')

    def test_a_stop_does_not_wait_for_the_model(self):
        self.add()
        gone = []

        async def thinks(*a, **k):
            threading.Timer(.3, (training.HOME / 'stop').touch).start()
            try:
                await asyncio.sleep(60)
            finally:
                gone.append(True)
        began = time.monotonic()
        with mock.patch.object(tool, 'ask', thinks):
            tool.run('我的', 'describe')
        self.assertLess(time.monotonic() - began, 8)
        self.assertEqual((gone, training.words_of(self.folder / 'a.png')), ([True], ''), 'the question was taken back')
        self.assertRegex(training.last('我的')['text'], '已停止')
        self.assertFalse(training.last('我的')['failed'])
        self.assertIsNone(tool.noctq_stop.current.get())

    def test_a_stop_ends_the_process_while_the_models_load(self):
        class Gone(BaseException):
            pass
        training.begin('我的', 'train', os.getpid())
        left = threading.Event()
        with mock.patch.object(os, '_exit', lambda code: left.set()):
            with tool.nothing_to_lose('我的'):
                self.assertFalse(left.wait(.6), 'nobody asked for it')
                (training.HOME / 'stop').touch()
                self.assertTrue(left.wait(5))
            self.assertRegex(training.last('我的')['text'], '已停止')
            self.assertFalse(training.last('我的')['going'])

    @contextmanager
    def loop(self):
        """The real loop of the training on the processor, with a tiny model and 60 steps. learn(stop=, crash=, bad=): the step after which it is stopped or breaks off, and the steps with a number that is none."""
        import torch._dynamo  # The first step would load it below, where the modules are put back at the end. The next test in this process could not load it again.
        self.add(words='一位少年')
        self.add('b.png', words='一隻貓')

        class Net(torch.nn.Module):
            def forward(self, x, sigma, words, transformer_options=None):
                at['step'] = at.get('step', 0) + 1
                return x @ self.pair[0].T @ self.pair[1].T * (math.nan if at['step'] in at.get('bad', ()) else 1)

        class Model:
            diffusion_model = Net()
            requires_grad_, get_dtype_inference, process_latent_in = lambda self, on: self, lambda self: torch.float32, lambda self, x: x

        def adapted(net, rank, dice, device):
            net.pair = torch.nn.Parameter(torch.randn(2, 8, generator=dice)), torch.nn.Parameter(torch.zeros(8, 2))
            return {'diffusion_model.x': net.pair}

        memory = types.SimpleNamespace(get_torch_device=lambda: 'cpu', load_models_gpu=lambda *a, **k: None, unload_all_models=lambda: None, soft_empty_cache=lambda: None, in_training=False)
        loader = types.SimpleNamespace(load_diffusion_model=lambda path: types.SimpleNamespace(model=Model()))
        comfy = types.SimpleNamespace(sd=loader, model_management=memory)
        rows = [(torch.randn(1, 4, 8, 8, generator=torch.Generator().manual_seed(n)), torch.zeros(1, 3, 4), None) for n in range(5)]
        chosen, note, at = {**training.settings(self.folder), 'steps': 60, 'every': 25}, training.note, {}

        def told(**more):
            note(**more)
            if at.get('stop', -1) == more.get('done'):
                (training.HOME / 'stop').touch()
            if at.get('crash', -1) == more.get('done'):
                raise MemoryError

        def learn(onward=False, card=None, **where):
            at.clear()
            at.update(where)
            (training.HOME / 'stop').unlink(missing_ok=True)
            tool.learn('我的', self.folder, chosen, onward, card)

        with mock.patch.dict(sys.modules, {'comfy': comfy, 'comfy.sd': loader, 'comfy.model_management': memory}), mock.patch.object(training, 'note', told), mock.patch.object(os, 'fsync'), mock.patch.object(tool.comfy_service, 'api', side_effect=ConnectionRefusedError), \
                mock.patch.multiple(tool, library=lambda: lambda kind, file: file, encoded=lambda *a: rows, adapted=adapted, recipe=lambda *a: {}, nothing_to_lose=nullcontext):
            yield types.SimpleNamespace(learn=learn, chosen=chosen, rows=rows, memory=memory, at=at)

    def drawing(self, real, draw=None, **more):
        """A ComfyUI that is there, so that what was kept is drawn between two steps. drawn: [(steps, 0 for no style, or the picture of which scene, the last step)]."""
        training.change(self.folder, {'試畫': ['貓', '狗']})
        drawn = []

        def painted(words, look, lora, target, like):
            tool.random.random()  # The order of the pictures comes from the same source.
            drawn.append((int(re.search(r'-(\d+)\.s', lora)[1]) if lora else 0, words, training.state()['done']))
            if draw:
                draw(*drawn[-1])
            Image.new('RGB', (64, 48)).save(target)
        for name, value in {'painted': painted, 'written': lambda words, look, strict=False: words + '，很長', 'require_idle': lambda api: True, 'admit_gpu': mock.Mock(), 'release_memory': mock.Mock(), 'roomy': lambda api: True, **more}.items():
            self.enterContext(mock.patch.object(tool, name, value))
        self.enterContext(mock.patch.object(tool.LEASE, 'wished', more.get('wished', lambda: False)))
        training.begin('我的', 'train', os.getpid())
        return drawn

    def ended(self, number=None):
        """The numbers of a complete training."""
        from safetensors.torch import load_file
        return load_file(training.LORAS / f"我的-v{number or max(training.versions('我的'))}-60.safetensors")

    def same(self, one, other):
        import torch
        self.assertEqual([key for key in one if not torch.equal(one[key], other[key])], [])

    BETWEEN = [(25, '貓，很長', 25), (25, '狗，很長', 25), (0, '貓，很長', 25), (0, '狗，很長', 25), (50, '貓，很長', 50), (50, '狗，很長', 50)]

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_what_was_kept_is_drawn_between_two_steps(self):
        import noctq_maintenance
        seen, asks = [], noctq_maintenance.Maintenance().training

        def draw(steps, words, done):
            now, view = training.state(), training.detail('我的')
            seen.append((asks(), now['phase'], now['trying'], real.memory.in_training, training.rest(self.folder, real.chosen)['step'], training.trained(now)))
            texts.append(now['text'])
            self.assertEqual((view['run']['trying'], view['run']['going']), (steps, True))
            shown.append([(s, n) for _, s, n in view['run']['trials']])
            after.append(now['after'])
            time.sleep(.5)
        texts, shown, after = [], [], []
        with self.loop() as real:
            real.learn()
            before, curve = self.ended(), training.state()['curve']
            drawn = self.drawing(real, draw)
            self.assertEqual(training.detail('我的')['run']['trials'], [], 'nothing of this training is there yet')
            began = time.time()
            with mock.patch.object(tool.LEASE, 'lend') as lend:
                real.learn(card='card')
            took = time.time() - began
            lend.assert_not_called()  # Nobody asked for the card, so nobody waits.
            self.same(before, self.ended())
            self.assertEqual((training.state()['curve'], len(curve)), (curve, 60), 'no step of the curve is missing')
            self.assertEqual(drawn, self.BETWEEN)
            self.assertEqual(seen, [('try', 'train', steps, False, done, False) for steps, _, done in drawn], 'it needs ComfyUI, and the training is saved')
            self.assertEqual(texts[:3:2] + texts[4:5], ['正在試畫第 25 步這一份（1 / 4），畫完會接著練', '正在試畫沒有訓練的樣子（3 / 4），畫完會接著練', '正在試畫第 50 步這一份（1 / 2），畫完會接著練'])
            self.assertEqual(shown[5], [(50, 0), (0, 1), (0, 0), (25, 1), (25, 0)], 'the newest first')
            draws, now = training.state()['draw'], training.state()
            self.assertGreater(draws, .49)
            self.assertEqual(after[0], 8 * training.DRAW + training.SWAP, 'four now, and two for each of the other results')
            self.assertLess(after[5], training.DRAW, 'this one, and two of the last result, as fast as those before')
            self.assertEqual((asks(), now['trying'], now['away'], now['gone']), ('train', None, 0, None))
            self.assertLess(now['pace'] * training.pixels(self.folder, real.chosen) * 50, took - 3, 'the pictures took three seconds of it')
            self.assertAlmostEqual(now['after'], 2 * draws)
            # At the end only the last one is missing.
            last = []
            with mock.patch.object(tool, 'draw', lambda words, look, lora, target, like: (last.append((lora, words)), Image.new('RGB', (64, 48)).save(target))), mock.patch.object(tool, 'longer', side_effect=AssertionError):
                for _ in range(2):
                    self.assertEqual((tool.attempt('我的'), last), (tool.TRIED, [('我的-v2-60.safetensors', '貓，很長'), ('我的-v2-60.safetensors', '狗，很長')]))

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_a_trial_that_goes_wrong_costs_no_training(self):
        def fails(*at, why=OSError(28, 'No space left on device')):
            def draw(steps, words, done):
                tries.append((steps, words))
                if len(tries) in at:
                    raise why
            return draw

        def broken(*of):
            raise ValueError('設定.json 的格式有誤')
        every = range(1, 99)
        end = {0: 0, 25: 0, 50: 0, 60: 2}
        with self.loop() as real:
            real.learn()
            before = self.ended()
            for name, draw, more, tried, left in (
                    ('one picture', fails(2), {}, 6, {**end, 25: 1}),
                    ('every picture', fails(*every), {}, 4, {**end, 0: 2, 25: 2, 50: 2}),
                    ('no memory', fails(*every, why=MemoryError()), {}, 4, {**end, 0: 2, 25: 2, 50: 2}),
                    ('ComfyUI does not end', fails(1, why=tool.TooLong('x')), {}, 5, {**end, 25: 2}),
                    ('ComfyUI ends in the middle', fails(3, 4, why=ConnectionRefusedError()), {}, 8, {**end, 0: 0}),
                    ('ComfyUI is away', None, {'require_idle': mock.Mock(side_effect=tool.GpuAdmissionError('連不上 ComfyUI'))}, 0, {**end, 0: 2, 25: 2, 50: 2}),
                    ('no room on the card', None, {'admit_gpu': mock.Mock(side_effect=tool.GpuAdmissionError('滿了'))}, 0, {**end, 0: 2, 25: 2, 50: 2}),
                    ('no words', None, {'written': mock.Mock(side_effect=tool.comfy_service.ComfyError('沒有回答'))}, 0, {**end, 0: 2, 25: 2, 50: 2}),
                    ('no words for one scene', None, {'written': lambda words, look, strict: broken() if words == '貓' else words}, 3, {**end, 0: 1, 25: 1, 50: 1})):
                tries = []
                with self.subTest(name), contextmanager(self.apart)():
                    drawn = self.drawing(real, draw, **more)
                    real.learn(card='card')
                    self.same(before, self.ended())
                    self.assertIsNone(training.rest(self.folder, real.chosen))
                    missing = {c['steps']: c['pictures'].count(None) for c in training.detail('我的')['results']}
                    self.assertEqual((len(drawn), missing), (tried, left))
                    # The end draws what is missing, each picture once and with the same words.
                    drawn.clear()
                    with mock.patch.multiple(tool, draw=lambda words, look, lora, target, like: (drawn.append(words), Image.new('RGB', (64, 48)).save(target)), longer=lambda words, look: words + '，很長'):
                        self.assertEqual((tool.attempt('我的'), len(drawn)), (tool.TRIED, sum(left.values())))
            # The settings cannot be read for a moment, or the words cannot be kept.
            put = training.put
            for name, where, what in (('settings', tool, broken), ('put', training, lambda path, text: broken() if path.name == training.TOLD else put(path, text))):
                with self.subTest(name), contextmanager(self.apart)():
                    drawn = self.drawing(real)
                    with mock.patch.object(where, name, what):
                        real.learn(card='card')
                    self.same(before, self.ended())
                    self.assertEqual(drawn, [])

    def apart(self):
        """Nothing of an earlier part of the test is left: no trial pictures, and no words."""
        shutil.rmtree(self.folder / training.TRIALS, ignore_errors=True)
        yield

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_a_trial_that_is_cut_off_goes_on_with_what_is_missing(self):
        class Gone(BaseException):
            pass

        def draw(steps, words, done):
            if ends and len(drawn) == ends[0]:
                raise ends[1]
        ends = [2, Gone()]
        with self.loop() as real:
            real.learn()
            before = self.ended()
            drawn = self.drawing(real, draw)
            with self.assertRaises(Gone):  # The process is gone in the middle of the second picture.
                real.learn(card='card')
            now = training.state()
            self.assertEqual((training.rest(self.folder, real.chosen), now['done'], training.trained(now)), ({'step': 25, 'steps': 60, 'same': True}, 25, False))
            training.note(whole=True, step='train', trying=25)
            with mock.patch.multiple(training, running=lambda: None, settings=lambda folder: real.chosen), mock.patch.object(training, 'start') as start:
                self.assertTrue(training.take_up())
            self.assertEqual((start.call_args.args, start.call_args.kwargs['again'][1]), (('我的', 'train', training.ONWARD), 1))
            # The next process draws the rest first. No step is learned twice, and none is left out.
            ends.clear(), drawn.clear()
            training.begin('我的', 'train', os.getpid(), again=[26, 1], files=(training.ONWARD,))
            real.learn(True, 'card')
            self.same(before, self.ended())
            self.assertEqual((drawn, real.at['step']), (self.BETWEEN[1:], 35))
            # Broken off at the same place once more, it is left for the end. A picture must not cost the training.
            for again, tried in (([26, 1], 4), ([26, 2], 0)):
                with self.subTest(again=again), contextmanager(self.apart)():
                    with self.assertRaises(MemoryError):
                        real.learn(crash=26)
                    drawn.clear()
                    training.note(again=again, pid=os.getpid(), ended=False)
                    real.learn(True, 'card')
                    self.assertEqual((sum(done == 25 for *_, done in drawn), sum(done == 50 for *_, done in drawn), real.at['step']), (tried, 2 if tried else 4, 35))
                    self.same(before, self.ended())

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_the_pictures_of_the_person_come_before_the_trial_pictures(self):
        happened, wishes = [], iter([False, False, True])  # Before the words of both scenes, and before the first picture.

        def lend(card, check):
            now = training.state()
            happened.append((card, len(drawn), bool(now['gone']), tool.release_memory.call_count, real.memory.in_training))
            time.sleep(.3)
        with self.loop() as real:
            real.learn()
            before = self.ended()
            drawn = self.drawing(real, lambda *of: self.assertIsNone(training.state()['gone']))
            with mock.patch.object(tool.LEASE, 'wished', lambda: training.state()['trying'] is not None and next(wishes, False)), mock.patch.object(tool.LEASE, 'lend', lend):
                real.learn(card='card')
            self.same(before, self.ended())
        self.assertEqual((happened, drawn), ([('card', 0, True, 1, False)], self.BETWEEN), 'ComfyUI has let go of its models first')
        self.assertTrue(.29 < training.state()['away'] < 1, 'only that time is no part of the run')

    def comfy(self):
        """The ComfyUI stand-in as a process of its own, and a memory that is made up."""
        port = free_port()
        service = Service(port, [sys.executable, '-B', '-X', 'utf8', str(Path(__file__).with_name('fake_comfy.py')), str(port), str(self.root / 'comfy')], dict(os.environ)).start()
        self.addCleanup(service.kill)
        self.card()
        for where, name, value in ((tool.CONFIG, 'comfy_url', f'http://127.0.0.1:{port}'), (tool.CONFIG, 'comfy_output', self.root / 'comfy' / 'output'), (tool, 'admit_gpu', noctq_gpu.admit_gpu),
                                   (tool, 'LIMIT_MIB', 0), (noctq_gpu, 'LIMIT_MIB', 0), (tool.comfy_service, 'used_vram_mib', lambda quiet=False: 0), (tool, 'expand', lambda words, *of, **how: words + '，很長')):
            self.enterContext(mock.patch.object(where, name, value))

        def control(**values):
            request = urllib.request.Request(tool.CONFIG.comfy_url + '/control', data=json.dumps(values).encode())
            with _open(request, timeout=5) as reply:
                return json.load(reply)
        return service, control

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_a_stop_ends_a_trial_picture_at_once(self):
        api = tool.comfy_service.api
        with self.loop() as real, mock.patch.object(tool.comfy_service, 'api', api), mock.patch.object(tool.LEASE, 'wished', lambda: False):
            service, control = self.comfy()
            real.learn()
            before = self.ended()
            training.change(self.folder, {'試畫': ['貓']})
            training.begin('我的', 'train', os.getpid())
            control(steps_delay=5)
            stopped = []

            def stop():
                while not api('/queue')['queue_running']:
                    time.sleep(.02)
                stopped.append(time.monotonic())
                (training.HOME / 'stop').touch()
            threading.Thread(target=stop, daemon=True).start()
            with self.assertRaises(tool.Stopped):
                real.learn(card='card')
            self.assertLess(time.monotonic() - stopped[0], 9)
            self.assertEqual((api('/queue'), training.rest(self.folder, real.chosen)['step'], training.saved('我的')), ({'queue_running': [], 'queue_pending': []}, 25, [(25, '我的-v2-25.safetensors')]))
            # It goes on from there, with the picture that is missing.
            control(steps_delay=0)
            real.learn(True, 'card')
            self.same(before, self.ended())
            self.assertEqual([c['pictures'].count(None) for c in training.detail('我的')['results']], [0, 0, 0, 1])
            self.assertEqual([p.name for p in (self.root / 'comfy' / 'output').iterdir()], [], 'ComfyUI keeps no copy')

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_a_comfyui_that_is_closed_during_a_trial_picture_ends_no_training(self):
        api = tool.comfy_service.api
        with self.loop() as real, mock.patch.object(tool.comfy_service, 'api', api), mock.patch.object(tool.LEASE, 'wished', lambda: False):
            service, control = self.comfy()
            real.learn()
            before = self.ended()
            training.change(self.folder, {'試畫': ['貓']})
            training.begin('我的', 'train', os.getpid())
            control(steps_delay=5)

            def close():
                while not api('/queue')['queue_running']:
                    time.sleep(.02)
                service.process.kill()
            threading.Thread(target=close, daemon=True).start()
            with mock.patch.object(tool.comfy_service, 'UNREACHABLE_LIMIT', 1):
                real.learn(card='card')
            self.same(before, self.ended())

    def test_a_trial_picture_has_an_end(self):
        """ComfyUI answers, but the job does not end. Or it does not answer at all."""
        pid, asked = '12345678-1234-5678-1234-567812345678', []

        def api(path, *data):
            asked.append(path)
            if silent:
                raise TimeoutError
            return {'cancelled': True} if data else {'queue_running': [[1, pid, {}, {'client_id': tool.noctq_stop.job_id()}]], 'queue_pending': []}

        def work():
            began = time.monotonic()
            while time.monotonic() - began < 5:
                tool.noctq_stop.check(api, pid)
                time.sleep(.02)
        training.begin('我的', 'train', os.getpid())
        with mock.patch.multiple(tool, TURN=.1, GRACE=.2), mock.patch.object(training, 'DRAW', 0):
            for silent, stop, end in ((False, False, tool.TooLong), (True, False, tool.TooLong), (False, True, tool.Stopped), (True, True, tool.Stopped)):
                with self.subTest(silent=silent, stop=stop):
                    asked.clear()
                    (training.HOME / 'stop').touch() if stop else (training.HOME / 'stop').unlink(missing_ok=True)
                    began = time.monotonic()
                    with self.assertRaises(end):
                        tool.in_turn(work)
                    self.assertLess(time.monotonic() - began, 2)
                    self.assertEqual(f'/api/jobs/{pid}/cancel' in asked, not silent)
            self.assertIsNone(tool.noctq_stop.current.get())
            (training.HOME / 'stop').unlink()
            self.assertIsNone(tool.in_turn(lambda: tool.noctq_stop.check(api, pid)), 'in time nothing happens')

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_a_trial_picture_that_never_ends_holds_up_nothing(self):
        """ComfyUI goes on with it after the cancel. Without memory on the card that is no matter. With it the page says what helps."""
        texts, note, used = [], training.note, [9000, 9000, 0]

        def noted(**more):
            texts.append(more.get('text'))
            note(**more)
        with self.loop() as real:
            real.learn()
            before = self.ended()
            self.drawing(real, mock.Mock(side_effect=tool.TooLong('x')), roomy=lambda api: False, LIMIT_MIB=6000, used_vram_mib=lambda quiet: used.pop(0) if len(used) > 1 else used[0])
            busy = {'queue_running': [[1, 'x', {}, {'client_id': 'training-1'}]], 'queue_pending': []}
            with mock.patch.object(tool.comfy_service, 'api', return_value=busy), mock.patch.object(tool.LEASE, 'lend') as lend, mock.patch.object(training, 'note', noted):
                real.learn(card='card')
                self.assertEqual(lend.call_count, 2, 'the card is free for others meanwhile')
                self.assertTrue(tool.jammed())
                busy['queue_pending'].append([2, 'y', {}, {'client_id': 'a picture of the person'}])
                self.assertFalse(tool.jammed())
            self.same(before, self.ended())
        self.assertEqual(sum('重新啟動 ComfyUI 之後，會自己接著練' in str(t) for t in texts), 2)

    def test_an_error_of_the_writer_is_no_answer_between_two_steps(self):
        try:
            raise tool.Unchanged('補寫失敗') from tool.comfy_service.ComfyError('沒有回答')
        except tool.Unchanged as exc:
            failed = exc
        with mock.patch.object(tool, 'expand', side_effect=failed):
            self.assertEqual(tool.written('貓', '水彩'), '貓', 'at the end it is drawn with its short words')
            with self.assertRaises(tool.comfy_service.ComfyError):
                tool.written('貓', '水彩', True)
        with mock.patch.object(tool, 'expand', side_effect=tool.Unchanged('夠長了')):
            self.assertEqual(tool.written('貓', '水彩', True), '貓')

    def test_a_restart_waits_for_the_trial_pictures_between_two_steps(self):
        import noctq_maintenance
        asks = noctq_maintenance.Maintenance().training
        self.assertEqual(asks(), '')
        training.begin('我的', 'train', os.getpid())
        self.assertEqual(asks(), 'prepare')
        for phase, trying, wanted in (('ready', None, 'ready'), ('train', None, 'train'), ('train', 500, 'try'), ('train', 0, 'try'), ('train', None, 'train'), ('try', None, 'try')):
            training.note(phase=phase, trying=trying)
            self.assertEqual(asks(), wanted)
        training.note(phase='train', trying=500)
        training.begin('我的', 'train', os.getppid(), again=[1, 1], phase='ready')
        self.assertIsNone(training.state()['trying'], 'the next process has not begun to draw')

    def test_the_time_that_is_left_counts_every_trial_picture_once(self):
        self.add(words='一位少年')
        training.change(self.folder, {'試畫': ['貓', '狗'], '步數': 1000, '每幾步存一份': 300})
        training.note(pace=2, draw=10)
        chosen = training.settings(self.folder)
        size = training.pixels(self.folder, chosen)

        def left(done=0):
            steps, after = training.expected(self.folder, chosen, done)
            return round(steps / 2 / size), after
        # Kept at 300, 600, 900 and 1000. The card changes hands for the first three.
        self.assertEqual(left(), (1000, 10 * 2 * 5 + 3 * training.SWAP))
        self.result('我的-v1-300')
        self.assertEqual(left(300), (700, 10 * 2 * 5 + 2 * training.SWAP))
        (self.folder / training.TRIALS).mkdir()
        for file in ('我的-v1-300.safetensors', None):
            for name in training.trials(self.folder, chosen, file):
                Image.new('RGB', (64, 48)).save(self.folder / training.TRIALS / name)
        self.assertEqual((left(300), left(450)), ((700, 10 * 2 * 3 + 2 * training.SWAP), (550, 10 * 2 * 3 + 2 * training.SWAP)))
        self.assertEqual(left(), (1000, 10 * 2 * 4 + 3 * training.SWAP), 'the next training is compared with the same pictures without a style')
        self.result('我的-v1-600', '我的-v1-900', '我的-v1-1000')
        self.assertEqual(left(1000), (0, 10 * 2 * 3))
        self.assertEqual(training.minutes(self.folder, chosen, 1000), 3)

    def test_words_that_a_person_wrote_meanwhile_stay(self):
        """A picture did not work, and while the others were done the person wrote its words by hand."""
        for whole in (False, True):
            for n in 'abc':
                self.add(f'{n}.png', words='舊的描述' if whole else '')
            asked = []

            async def answer(system, request, helper, **how):
                file = training.running()['text'].split()[1]
                asked.append(file)
                if file == 'a.png':
                    raise OSError('斷線')
                if file == 'c.png':
                    training.put(self.folder / 'a.txt', '我自己寫的')
                return '1｜0.01' if system == tool.JUDGE else '人物：一位少年', True
            with self.subTest(whole=whole), mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'pause'):
                tool.run('我的', 'describe', *[training.ALL] * whole)
                self.assertEqual(training.words_of(self.folder / 'a.png'), '我自己寫的')
                self.assertNotIn('a.png', asked[1:][asked[1:].index('c.png'):], 'nobody asks for it again')
                self.assertEqual((training.state()['old'], training.state()['gave_up'], training.state()['failed']), ([], [], False))
                self.assertEqual(training.words_of(self.folder / 'b.png'), '一位少年。')

    def test_words_that_are_typed_while_all_are_written_anew_stay(self):
        old = lambda: [self.add(f'{n}.png', words='舊的描述') for n in 'abcde']
        words = lambda: [training.words_of(p) for p in training.pictures(self.folder)]
        type_in = lambda name, text: training.put(self.folder / f'{name}.txt', text)
        asked, new = [], '一位少年。'
        old()

        async def answer(system, request, helper, **how):
            if system == tool.JUDGE:
                return '1｜0.01', True
            asked.append(file := training.running()['text'].split()[1])
            if len(asked) == 1:  # The others wait. What is empty is written, and so is a picture that the person asks for after that.
                type_in('b', '')
                type_in('c', '我自己寫的')
                type_in('d', '也是我寫的')
                training.ask_for('describe', 'd.png')
            if file == 'e.png' and asked.count(file) < 3:  # Asked in two ways it does not work, so it comes once more at the end.
                type_in('e', '寫到一半時打的')
                raise OSError('斷線')
            return '人物：一位少年', True
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'pause'):
            tool.run('我的', 'describe', training.ALL)
            self.assertEqual((asked, words()), (['a.png', 'd.png', 'b.png', 'e.png', 'e.png'], [new, new, '我自己寫的', new, '寫到一半時打的']))
            self.assertEqual((training.state()['old'], training.state()['gave_up'], training.state()['failed']), ([], [], False))
            self.assertEqual([p['checked'] for p in training.detail('我的')['pictures']], [True, True, False, True, False])
            # The same when the run is cut off meanwhile. It had just written the first one, and it did not get to say so.
            old()
            training.begin('我的', 'describe', os.getpid(), files=(training.ALL,))
            asked[:] = ['e.png'] * 2
            type_in('a', '剛寫好的。')
            training.keep_check(self.folder / 'a.png', '', [], '剛寫好的。')
            type_in('c', '我自己寫的')
            training.note(pid=4)
            training.begin('我的', 'describe', os.getpid(), again=[0, 1], files=(training.ALL,))
            with mock.patch.object(tool, 'compare', return_value=None) as compare:
                tool.run('我的', 'describe', training.ALL)
        self.assertEqual((words(), training.state()['old']), (['剛寫好的。', new, '我自己寫的', new, new], []))
        self.assertEqual([c.args[0].name for c in compare.call_args_list], ['b.png', 'd.png', 'e.png', 'a.png'], 'what the run wrote is checked, and not what somebody typed')

    def test_what_changes_while_a_training_waits_for_the_card_counts(self):
        self.add(words='一位少年')
        self.add('b.png', words='一隻貓')
        training.change(self.folder, {'步數': 700, '畫風說明': '舊的說明', '去背': False})
        learned = []

        @contextmanager
        def slot(api, *what):
            if not learned:
                learned.append(None)
                training.change(self.folder, {'步數': 1500, '畫風說明': '新的說明'})
                self.add('c.png', words='')
            yield 'card', None

        def learn(name, folder, chosen, onward, card):
            learned.append((chosen['steps'], chosen['look'], [p.name for p in training.taught(folder, chosen)]))
            self.assertEqual(training.state()['mark'], training.mark_of(folder, chosen))
        with mock.patch.multiple(tool, image_slot=slot, learn=learn, release_memory=mock.Mock(), leave_card=mock.Mock()):
            tool.train('我的')
        self.assertEqual(learned, [None, (1500, 'NQSTYLE，新的說明', ['a.png', 'b.png'])], 'and nothing is learned without its words')

    def test_who_presses_the_button_trains_with_a_marked_description(self):
        for n in 'abcdefgh':
            self.add(f'{n}.png', words=f'描述{n}')
        training.keep_unclear(self.folder / 'a.png', '描述a')
        for alone, count in ((False, 8), (True, 7)):
            training.begin('我的', 'train', os.getpid())
            training.note(alone=alone)
            tool.leave_out(self.folder)
            self.assertEqual(len(training.taught(self.folder, training.settings(self.folder))), count)

    def test_a_training_that_should_go_on_goes_on_after_a_crash_at_its_start(self):
        self.add(words='一位少年')
        chosen = training.settings(self.folder)
        training.put(self.folder / training.REST, 'x')
        for mark, step in ((training.mark_of(self.folder, chosen), [('train', (training.ONWARD,))]), ('an older one', [])):
            training.put(self.folder / training.RESTING, json.dumps({'step': 900, 'steps': chosen['steps'], 'mark': mark}))
            training.begin('我的', 'train', os.getpid())
            training.note(whole=True, onward=True, ended=False)
            began = []
            with self.subTest(mark=mark), mock.patch.object(training, 'running', lambda: None), mock.patch.object(training, 'start', lambda name, step, *files, **more: began.append((step, files))):
                self.assertEqual(training.take_up(), bool(step))
                self.assertEqual(began, step, 'never from the first step without a word')

    def test_writing_all_anew_checks_what_was_only_written_before_it_broke_off(self):
        for n in 'abc':
            self.add(f'{n}.png', words='舊的描述')
        training.begin('我的', 'describe', os.getpid())
        training.note(old=['c.png'])
        for n in 'ab':
            training.put(self.folder / f'{n}.txt', '新的描述。')
        training.put(self.folder / training.CHECKS, json.dumps({f'{n}.png': {'words': '', 'wrong': []} for n in 'ab'}))
        self.assertEqual([p.name for p in training.only_written(self.folder)], ['a.png', 'b.png'])
        with mock.patch.object(tool, 'write_out', lambda path: True), mock.patch.object(tool, 'follow_up', lambda path: 'check'), mock.patch.object(tool, 'compare') as compare:
            tool.prepare(self.folder, 'describe', (training.ALL,))
        self.assertEqual({c.args[0].name for c in compare.call_args_list}, {'a.png', 'b.png', 'c.png'})

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_a_stop_on_a_full_disk_keeps_the_steps(self):
        import safetensors.torch as files
        save = files.save_file

        def full(*args, **more):
            (training.HOME / 'stop').touch()
            raise OSError(28, 'No space left on device')
        with self.loop() as real:
            for steps in (25, 60):  # The last one has to end as a complete training, too.
                with self.subTest(steps=steps):
                    real.chosen['steps'] = steps
                    with mock.patch.object(files, 'save_file', full), self.assertRaises(tool.Stopped):
                        real.learn()
                    at = min(25, steps)
                    self.assertEqual(training.rest(self.folder, real.chosen)['step'], at)
                    self.assertEqual(training.versions('我的'), {})
                    with mock.patch.object(files, 'save_file', save):
                        real.learn(True)
                    self.assertEqual(max(max(made)[0] for made in training.versions('我的').values()), steps)
                    self.assertIsNone(training.rest(self.folder, real.chosen))
                    for made in training.LORAS.glob('*.safetensors'):
                        made.unlink()

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_a_training_that_was_cut_off_ends_like_one_that_was_not(self):
        import torch
        from safetensors.torch import load_file

        def made(number):
            return load_file(training.LORAS / f'我的-v{number}-60.safetensors')

        with self.loop() as real:
            learn, chosen, rows, memory, at = real.learn, real.chosen, real.rows, real.memory, real.at
            learn()
            self.assertIsNone(training.rest(self.folder, chosen), 'a training that is complete leaves nothing to go on with')
            with self.assertRaises(tool.Stopped):
                learn(stop=37)
            self.assertEqual(training.rest(self.folder, chosen), {'step': 37, 'steps': 60, 'same': True})
            learn(onward=True)
            with self.assertRaises(MemoryError):
                learn(crash=40)
            self.assertEqual(training.rest(self.folder, chosen)['step'], 25, 'it goes on from what was saved last')
            learn(onward=True)
            with self.assertRaises(MemoryError):
                learn(crash=40)
            # A new training that is stopped while the models load leaves the one that was cut off alone.
            (training.HOME / 'stop').touch()
            with self.assertRaises(tool.Stopped):
                tool.learn('我的', self.folder, chosen)
            self.assertEqual((training.rest(self.folder, chosen)['step'], max(training.versions('我的'))), (25, 4))
            # A stop in the last step comes too late: the training is complete.
            with self.assertRaises(tool.Stopped):
                learn(onward=True, stop=60)
            self.assertIsNone(training.rest(self.folder, chosen))
            with mock.patch.object(torch, 'save', side_effect=RuntimeError('unexpected pos')):  # A full disk.
                learn()
            self.assertIn(60, [steps for steps, _ in training.saved('我的')])
            self.assertEqual([p.name for p in self.folder.iterdir() if p.name.startswith('接續')], [])
            # After a training that went wrong nothing offers to go on.
            with self.assertRaises(tool.Stopped):
                learn(stop=30)
            with mock.patch.object(math, 'isfinite', return_value=False), self.assertRaisesRegex(SystemExit, '發散'):
                learn(onward=True)
            self.assertIsNone(training.rest(self.folder, chosen))
            # Words that change while they are being read are seen as a change.
            with mock.patch.object(tool, 'encoded', lambda *a: (self.add(words='一位少女'), rows)[1]), self.assertRaises(tool.Stopped):
                learn(stop=30)
            self.assertFalse(training.rest(self.folder, chosen)['same'])
            with self.assertRaises(MemoryError):
                learn(crash=40)
            # A picture may go first in the middle. The training ends with the same numbers.
            at.clear()
            lent, stands, wishes, room, loads = [], [], iter(range(1, 99)), iter((True, False, True, True)), []

            def load(models, **how):  # The first load is the beginning. After the second time the card is full once.
                loads.append(len(lent))
                if len(loads) == 3:
                    raise torch.OutOfMemoryError('full')
            with mock.patch.object(tool.LEASE, 'wished', lambda: next(wishes) in (20, 41)), mock.patch.object(tool, 'roomy', lambda api: next(room)), mock.patch.object(memory, 'load_models_gpu', load), \
                    mock.patch.object(tool.LEASE, 'lend', lambda card, check: (time.sleep(.05), stands.append((training.state()['gone'], training.state().get('away', 0))), lent.append((card, memory.in_training, training.rest(self.folder, chosen)['step'])))):
                tool.learn('我的', self.folder, chosen, False, 'card')
            self.assertEqual((lent, memory.in_training), ([('card', False, 20)] + [('card', False, 41)] * 3, False), 'stored before it is lent, and lent again until there is room')
            self.assertEqual(loads, [0, 1, 3, 4])
            self.assertTrue(all(gone for gone, _ in stands), 'the page knows that it stands still')
            self.assertEqual((stands[0][1], training.state()['gone']), (0, None))
            self.assertGreater(training.state()['away'], .15)
            aside = max(training.versions('我的'))
            with mock.patch.object(tool.LEASE, 'wished', lambda: True), mock.patch.object(tool.LEASE, 'lend', side_effect=tool.Stopped), self.assertRaises(tool.Stopped):
                tool.learn('我的', self.folder, chosen, False, 'card')
            self.assertEqual(training.rest(self.folder, chosen)['step'], 1, 'a stop while the picture is drawn')
            with self.assertRaises(MemoryError):
                learn(crash=40)
        for key, value in made(1).items():
            self.assertTrue(torch.equal(value, made(aside)[key]), key)
        self.assertEqual(sorted(training.versions('我的'))[:4], [1, 2, 3, 4], 'going on belongs to the same training')
        self.assertTrue(any(v.abs().sum() > 0 for v in made(1).values()))
        for number in (2, 3):
            for key, value in made(1).items():
                self.assertTrue(torch.equal(value, made(number)[key]), f'{number} {key}')
        # What it learned from has changed, so it cannot go on.
        self.add('b.png', words='兩隻貓')
        self.assertFalse(training.rest(self.folder, chosen)['same'])
        with self.assertRaisesRegex(SystemExit, '不能接著練'), mock.patch.object(tool, 'prepare'):
            tool.train('我的', True)
        self.assertEqual(training.detail('我的')['rest'] | {'minutes': 0}, {'step': 25, 'steps': 60, 'same': False, 'minutes': 0})
        (self.folder / training.REST).write_bytes(b'half')
        with self.assertRaisesRegex(SystemExit, '重新訓練'):
            tool.rested(self.folder)

    def test_the_person_chooses_the_model_the_length_and_what_every_description_says(self):
        self.add()
        asked = []

        async def answer(system, request, **how):
            asked.append((system, request, how['helper']))
            if system == tool.JUDGE:
                return '\n'.join(f'{n}｜對' for n in range(1, 20)), True
            if system == tool.OBEY:
                return '1｜有', True
            if system.startswith(tool.MORE):
                return '補充：領口有縫線，無眼鏡，無袖背心，站著', True
            return '衣服：白色襯衫，站著\n補充：衣服是棉布' if system.startswith(tool.LOOKS[1]) else '人物：一位少年，站著\n右手：右手拿書，一位少年', True
        for bad in ({'描述模型': 'cloud'}, {'檢查模型': ''}, {'寫完就訓練': 1}, {'描述長度': 3}, {'描述方向': None}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                training.change(self.folder, bad)
        self.assertEqual({training.settings(self.folder)[k] for k in ('描述模型', '描述長度', '描述方向')}, {'builtin', 'usual', ''})
        training.change(self.folder, {'描述模型': 'clip', '檢查模型': 'clip', '描述長度': 'rich', '描述方向': '衣服要寫材質'})
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(helper_clip='other.safetensors', large={})):
            tool.run('我的', 'describe')
        self.assertEqual(training.words_of(self.folder / 'a.png'), '一位少年，站著，右手拿書，白色襯衫，衣服是棉布，領口有縫線，無袖背心。', 'nothing is said twice, and nothing about what is missing')
        self.assertEqual([a[0] for a in asked], [tool.LOOKS[0] + tool.WISH + tool.LATER, tool.LOOKS[1] + tool.WISH + tool.ANYWHERE, *[tool.MORE + tool.WISH] * 2, tool.OBEY, tool.JUDGE],
                         'a long one takes two looks, and two more while it is short')
        self.assertIn('已經寫好的描述：一位少年，站著，右手拿書，白色襯衫，衣服是棉布\n', asked[2][1])
        self.assertTrue(all(a[1].startswith('每一張圖的描述都要照這個要求寫：衣服要寫材質\n') for a in asked[:4]))
        self.assertEqual({a[2] for a in asked}, {'clip'}, 'the same model checks what it wrote')
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(helper_clip='', large={})):  # A training from another workbench.
            training.change(self.folder, {'描述方向': '', '描述長度': 'usual'})
            tool.run('我的', 'describe', training.ALL)
        self.assertEqual(asked[6], (tool.DESCRIBE, '請用台灣的繁體中文，仔細看圖，逐項回答。', 'builtin'))

    def test_the_check_names_the_phrases_that_the_picture_does_not_show(self):
        path, other = self.add(words='一位少年，棕色眼睛看著前方，左手拿書。'), self.add('b.png', words='一隻貓')
        self.add('c.png')
        answers = ['1｜對\n2｜錯\n3. ｜ 錯。\n9｜錯', '2｜看著左下方\n3. ｜右手拿書。\n9｜沒有這一項', '1｜對']

        async def answer(system, request, **how):
            self.assertEqual(system, tool.INSTEAD if len(answers) == 2 else tool.JUDGE)
            asked.append(request.splitlines()[:-1])
            return answers.pop(0), True
        asked = []
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'check')
        self.assertEqual(asked, [['1. 一位少年', '2. 棕色眼睛看著前方', '3. 左手拿書'], ['2. 棕色眼睛看著前方', '3. 左手拿書'], ['1. 一隻貓']])
        view = lambda: [(p['checked'], p['doubts']) for p in training.detail('我的')['pictures']]
        wrong = [('棕色眼睛看著前方', '看著左下方'), ('左手拿書', '右手拿書')]
        self.assertEqual(view(), [(True, wrong), (True, []), (True, [])])
        path.with_suffix('.txt').write_text('一位少年，看著左下方，左手拿書。', 'utf-8')
        self.assertEqual(view()[0], (True, wrong[1:]), 'what the check itself said is not checked again')
        other.with_suffix('.txt').write_text('一隻狗', 'utf-8')
        self.assertEqual([p.name for p in training.unchecked(self.folder)], ['b.png'])
        self.assertEqual(training.next_step('我的'), 'describe', 'the check is never in the way')

    def test_the_model_in_ollama_is_asked_how_sure_it_is(self):
        path = self.add(words='一位少年，棕色眼睛看著前方，毛衣下擺有洗水標，黑色短髮，坐著。')
        training.change(self.folder, {'檢查模型': 'ollama'})
        asked = []

        async def answer(system, request, **how):
            asked.append((system, how.get('odds'), request.splitlines()[:-1]))
            return ('1｜0.02\n2｜0.71\n3｜0.64\n4｜0.19\n5｜錯' if system == tool.JUDGE else '2｜棕色眼睛看著前方 ｜ 看著左下方。\n3｜看不到\n5｜坐著'), True
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
            tool.run('我的', 'check')
        self.assertEqual(asked[0], (tool.JUDGE, ('錯', '對'), ['1. 一位少年', '2. 棕色眼睛看著前方', '3. 毛衣下擺有洗水標', '4. 黑色短髮', '5. 坐著']))
        self.assertEqual(asked[1], (tool.INSTEAD, None, ['2. 棕色眼睛看著前方', '3. 毛衣下擺有洗水標', '5. 坐著']), 'only the doubtful ones are looked at again')
        self.assertEqual(training.detail('我的')['pictures'][0]['doubts'], [('棕色眼睛看著前方', '看著左下方'), ('毛衣下擺有洗水標', ''), ('坐著', '')], 'nothing stands for what is not there')
        training.drop_doubts(self.folder)
        self.assertEqual(training.words_of(path), '一位少年，黑色短髮。')
        row = training.detail('我的')['pictures'][0]
        self.assertEqual((row['checked'], row['doubts']), (True, []), 'what is left was checked')

    def corrector(self, **answers):
        """A model that answers by the kind of question. The kinds of the questions come back in a list."""
        kinds, asked = {getattr(tool, kind): kind for kind in ('JUDGE', 'INSTEAD', 'LIST', 'ABSENT', 'SUPPLY')} | {tool.MORE + tool.EDGE: 'MORE'}, []

        async def answer(system, request, png=None, **how):
            kind = kinds.get(system, 'WRITE')
            asked.append(kind)
            self.assertEqual(png is None, kind == 'LIST', 'only the list is made without a picture')
            said = answers.get(kind, '無')
            return said(request) if callable(said) else said, True
        self.enterContext(mock.patch.object(tool, 'ask', answer))
        self.enterContext(mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'own-qwen4:32k'})))
        self.enterContext(mock.patch.object(training, 'CONFIG', mock.Mock(large={'ollama': 'own-qwen4:32k'})))
        return asked

    @staticmethod
    def doubting(**likely):
        """Answers the check: these words are wrong with this likelihood, and everything else is right."""
        return lambda request: ''.join(f'{n}｜{next((v for word, v in likely.items() if word in p), 0):.2f}\n' for n, p in re.findall(r'(\d+)[.] (.*)', request))

    LOOK = {'描述模型': 'ollama', '檢查模型': 'ollama', '描述長度': 'usual', '描述方向': '', '必寫項目': ''}

    def test_what_a_hint_denies_is_still_doubted(self):
        said = tool.own_words({'描述方向': '角色叫小夜', '這張的提示': '不是黑色短髮，是棕色長髮。not a red coat, blue coat'})
        for word, trusted in (('小夜', True), ('棕色長髮', True), ('blue coat', True), ('黑色短髮', False), ('red coat', False)):
            self.assertEqual(word in said, trusted, word)

    def test_the_check_hears_what_the_person_said(self):
        a = self.add('a.png', words='一位少年，穿棉布襯衫，看著右邊，黑色短髮')
        asked = []

        async def answer(system, request, **how):
            asked.append((system, request))
            return ('1｜0.01\n2｜0.90\n3｜0.90\n4｜0.90' if system.startswith(tool.JUDGE) else '2｜麻布襯衫\n4｜棕色短髮' if system.startswith(tool.INSTEAD) else '無'), True
        self.enterContext(mock.patch.object(tool, 'ask', answer))
        harness = tool.noctq_harness
        training.change(self.folder, {'描述方向': '衣服要寫材質\n開頭：NQ25D', '指示語言': '原本'})
        training.keep_hint(a, '她看著右邊')
        tool.compare(a)
        heard = '這個人對每一張圖的要求：衣服要寫材質\n這個人對這張圖說過：她看著右邊\n'
        self.assertEqual([system for system, _ in asked], [tool.JUDGE, tool.INSTEAD + harness.HEED], 'how likely a mistake is was measured without it')
        self.assertTrue(asked[0][1].startswith('1. '), asked[0][1])
        self.assertTrue(asked[1][1].startswith(heard + '2. '), 'without the code, which the program puts there: ' + asked[1][1])
        self.assertNotIn('看著右邊', asked[1][1][len(heard):], 'their own words are not doubted')
        asked.clear()
        with mock.patch.object(harness, 'JUDGE_HEARS', True):
            tool.compare(a)
        self.assertEqual((asked[0][0], asked[0][1].startswith(heard + '1. ')), (tool.JUDGE + harness.JUDGE_HEED, True))
        self.assertEqual(harness.speak(asked[0][0], {'指示語言': '中文'}), asked[0][0], 'its words stay as they are in every language')
        # The hint is gone from its field when it was followed, and still holds for the words that follow it.
        training.keep_hint(a, '')
        training.keep_fix(a, '一位少年', training.words_of(a), [['', '看著右邊']], '她看著右邊')
        asked.clear()
        tool.compare(a)
        self.assertTrue(asked[1][1].startswith(heard), asked[1][1])
        training.change(self.folder, {'描述方向': '開頭：NQ25D'})
        training.put(a.with_suffix('.txt'), '別的描述，黑色短髮')
        asked.clear()
        tool.compare(a)
        self.assertEqual(asked[1][0], tool.INSTEAD, 'nothing was said about these words')
        # The same for what is left out.
        asked.clear()
        tool.left_out(b'', ['一位少年'], ['背景'], {**training.settings(self.folder), '描述方向': '不要寫背景'})
        self.assertEqual(asked[0][0], tool.ABSENT + harness.HEED + harness.COVERED)
        self.assertTrue(asked[0][1].startswith('這個人對每一張圖的要求：不要寫背景\nChecklist: '), asked[0][1])

    def test_what_is_doubted_is_put_right_in_two_rounds(self):
        asked = self.corrector(JUDGE=self.doubting(紅色外套=.9, 地板=.3, 左手拿書=.7, 眉毛微蹙=.5, 頭部微微傾斜=.6, 黑色短髮=.3, 右手拿著刀=.8),
                               INSTEAD=lambda request: '\n'.join(f'{n}｜{now}' for n, p in re.findall(r'(\d+)[.] (.*)', request) for word, now in {
                                   '紅色': '藍色外套', '地板': '看不到', '左手': '右手拿著刀', '傾斜': '頭部微微傾斜', '黑色': '黑色短髮'}.items() if word in p))
        now, changes, missed = tool.corrected(b'', '一位少年，紅色外套，地板為棕色，左手拿書，眉毛微蹙，頭部微微傾斜，黑色短髮。', self.LOOK)
        self.assertEqual(now, ['一位少年', '藍色外套', '眉毛微蹙', '黑色短髮'], 'a new phrase that is doubted goes, a vague one needs more doubt, and what is said twice stays unless the doubt is large')
        self.assertEqual(changes, [['紅色外套', '藍色外套'], ['地板為棕色', ''], ['左手拿書', ''], ['頭部微微傾斜', '']])
        self.assertEqual((asked, missed), (['JUDGE', 'INSTEAD', 'JUDGE'], []), 'no third round')

    def test_the_first_phrase_comes_back_when_the_new_one_is_much_worse(self):
        for first, then, back in ((.3, .8, True), (.3, .5, True), (.3, .49, False), (.55, .9, True), (.56, 1, False), (.3, .1, None)):
            asked = self.corrector(JUDGE=self.doubting(左手抱書=first, 右手抱書=then), INSTEAD='2｜右手抱書')
            now, changes, missed = tool.corrected(b'', '一位少年，左手抱書，黑色短髮', self.LOOK)
            middle = ['右手抱書'] if back is None else ['左手抱書'] if back else []
            self.assertEqual((now, changes), (['一位少年', *middle, '黑色短髮'], [] if back else [['左手抱書', ''.join(middle)]]), (first, then))
            self.assertEqual((asked, missed), (['JUDGE', 'INSTEAD', 'JUDGE'], []), 'it costs no question')
        self.corrector(JUDGE=self.doubting(various=.3, 一雙=.3, 木桌=.9, 兩隻=.9), INSTEAD='2｜木桌' + chr(10) + '4｜兩隻手')
        self.assertEqual(tool.corrected(b'', '一位少年，various 書籍，雙手抱書，畫面下方有一雙抱著書的手', self.LOOK)[0], ['一位少年', '雙手抱書'], 'an English word and a hand that is told twice do not come back')

    def test_what_is_left_out_is_asked_for_last(self):
        long, asked = [f'第{n}件東西放在畫面裡的第{n}個位置上面' for n in range(30)], []

        def absent(request):
            asked.append(request)
            return '視線方向'
        kinds = self.corrector(JUDGE=self.doubting(右下方=.3, 左下方=.4, 左手抱書=.3, 右手抱書=.9, 看著鏡頭=.1), ABSENT=absent, SUPPLY='視線方向｜雙眼看著鏡頭',
                               INSTEAD=lambda request: chr(10).join(f'{n}｜' + ('視線看向左下方' if '視線' in p else '右手抱書') for n, p in re.findall(r'([0-9]+)[.] (.*)', request)))
        now, changes, _ = tool.corrected(b'', '，'.join(['視線看向右下方', '左手抱書', *long]), self.LOOK, ['視線方向', '髮色'])
        self.assertEqual((now[0], now[-1], len(now)), ('左手抱書', '雙眼看著鏡頭', 32))
        self.assertEqual(changes, [['視線看向右下方', ''], ['', '雙眼看著鏡頭']])
        self.assertNotRegex(asked[0], '視線看向|右手抱書', 'the question has the words that stay')
        self.assertIn('左手抱書', asked[0])
        self.assertEqual(kinds, ['JUDGE', 'INSTEAD', 'JUDGE', 'ABSENT', 'SUPPLY', 'JUDGE'])

    def test_a_hand_that_comes_back_is_not_told_twice(self):
        self.corrector(JUDGE=self.doubting(左手抱書=.3, 桌上=.9), INSTEAD='2｜書本放在桌上')
        self.assertEqual(tool.corrected(b'', '一位少年，左手抱書，畫面左側有一隻抱著書的手', self.LOOK)[:2], (['一位少年', '左手抱書'], [['畫面左側有一隻抱著書的手', '']]))

    def test_a_right_description_stays_as_it_is(self):
        asked = self.corrector(JUDGE=self.doubting())
        self.assertEqual(tool.corrected(b'', '一位少年，黑色短髮。', self.LOOK), (['一位少年', '黑色短髮'], [], []))
        self.assertEqual(asked, ['JUDGE'])

    def test_english_and_hands_that_are_told_twice_go(self):
        self.corrector(JUDGE=self.doubting(), INSTEAD='2｜various 書籍')
        words = '一位老婦人，various 書籍，雙手抱著貓，畫面右下方有一雙抱著虎斑貓的手，上衣印著 NIKE'
        self.assertEqual(tool.corrected(b'', words, self.LOOK)[0], ['一位老婦人', '雙手抱著貓', '上衣印著 NIKE'])
        self.assertEqual(tool.corrected(b'', '畫面中央有一雙老人的手', self.LOOK)[0], ['畫面中央有一雙老人的手'], 'a picture of nothing but hands')

    def test_a_phrase_that_ends_like_a_verdict_is_no_verdict(self):
        for answer in ('1. 雙腿交錯｜對', '1. 雙腿交1.00｜0.02', '1｜對', '1｜0.02'):
            self.corrector(JUDGE=answer + chr(10) + '2. 耳朵戴著耳環一對｜錯', INSTEAD='2｜耳朵上有一個耳環')
            wrong, missed = tool.compared(b'', '雙腿交錯，耳朵戴著耳環一對', self.LOOK)
            self.assertEqual((wrong, missed), ([('耳朵戴著耳環一對', '耳朵上有一個耳環')], []), answer)

    def test_a_sailor_suit_is_no_hand(self):
        self.corrector(JUDGE=self.doubting())
        for other in ('深藍色水手服', '背景有洗手台', '桌上有一本手帳', '桌上有手電筒'):
            self.assertEqual(tool.corrected(b'', f'{other}，畫面右側有一隻放在桌上的手', self.LOOK)[0], [other, '畫面右側有一隻放在桌上的手'])
        self.assertEqual(tool.corrected(b'', '右手把書抱在胸前，畫面中有一隻抱著書的手', self.LOOK)[0], ['右手把書抱在胸前'])

    def test_letters_in_the_picture_and_usual_loan_words_stay(self):
        words = ['白色上衣胸前印有adidas字樣', '招牌上寫著open', '穿著白色T-shirt', '黑色oversize外套', '胸前有「love」', '背包上有nike的logo', '瓶身標示milk', '霓虹燈排成cafe']
        asked = self.corrector(JUDGE=self.doubting())
        self.assertEqual((tool.corrected(b'', '，'.join(words), self.LOOK)[0], asked), (words, ['JUDGE']))
        self.corrector(JUDGE=self.doubting(), INSTEAD='1｜黑色shirt' + chr(10) + '2｜various 印花')
        self.assertEqual(tool.corrected(b'', '黑色shirt，various 印花，一位少年', self.LOOK)[0], ['一位少年'], 'words that slipped in')

    def test_a_correction_in_two_parts_keeps_both(self):
        for doubt in (.3, .7):
            self.corrector(JUDGE=self.doubting(棕色=doubt), INSTEAD='2｜藍色眼睛，看著畫面左下方')
            self.assertEqual(tool.corrected(b'', '一位少年，棕色眼睛看著畫面左下方', self.LOOK)[:2], (['一位少年', '藍色眼睛看著畫面左下方'], [['棕色眼睛看著畫面左下方', '藍色眼睛看著畫面左下方']]), doubt)
            self.assertEqual(tool.compared(b'', '一位少年，棕色眼睛看著畫面左下方', self.LOOK)[0], [('棕色眼睛看著畫面左下方', '藍色眼睛看著畫面左下方')] if doubt > .55 else [])
        for answer, now in (('看著畫面左下方，藍色眼睛', '藍色眼睛看著畫面左下方'), ('看著畫面右上方，棕色眼睛', '棕色眼睛看著畫面右上方')):
            self.corrector(JUDGE=self.doubting(左下方=.7), INSTEAD='2｜' + answer)
            self.assertEqual(tool.compared(b'', '一位少年，棕色眼睛看著畫面左下方', self.LOOK)[0], [('棕色眼睛看著畫面左下方', now)], 'in the order of the old phrase')
        for old, answer, now in (('少年的棕色眼睛看著畫面左下方', '棕色眼睛，看著畫面右上方', '棕色眼睛看著畫面右上方'), ('白色上衣搭配藍色長褲與紅色球鞋', '白色上衣，搭配黑色長褲，紅色球鞋', '白色上衣搭配黑色長褲紅色球鞋'),
                                 ('黑色短髮額前有劉海', '黑色短髮，凌亂，額前有劉海', '黑色短髮凌亂額前有劉海'), ('黑色短髮額前有劉海', '凌亂，黑色短髮，額前有劉海', '凌亂黑色短髮額前有劉海'), ('棕色眼睛看著左邊', '眼睛，棕色眼睛，看著鏡頭', '棕色眼睛看著鏡頭'),
                                 ('穿著白色短袖上衣的少年雙手抱書', '少年，右手抱書', '少年右手抱書'), ('畫面右側的書架上擺滿書籍', '書架上，放著盆栽', '書架上放著盆栽'), ('坐在長椅上的少年看著左方', '看著右方，少年', '少年看著右方')):
            with self.subTest(old=old, answer=answer):
                self.corrector(JUDGE=self.doubting(**{old: .7}), INSTEAD='2｜' + answer)
                self.assertEqual(tool.compared(b'', f'一位少年，{old}', self.LOOK)[0], [(old, now)], 'it stands where the old words are gone')
        self.corrector(JUDGE=self.doubting(棕色=.3), INSTEAD='2｜棕色眼睛，看著畫面左下方')
        self.assertEqual(tool.corrected(b'', '一位少年，棕色眼睛看著畫面左下方', self.LOOK)[0], ['一位少年', '棕色眼睛看著畫面左下方'], 'all of it is the same again')
        self.corrector(JUDGE=self.doubting(棕色=.3), INSTEAD='2｜棕色短髮，髮尾外翹')
        self.assertEqual(tool.corrected(b'', '一位少年，棕色短髮', self.LOOK)[0], ['一位少年', '棕色短髮'], 'the phrase itself, and more')

    def test_what_is_not_there_is_not_told(self):
        self.corrector(JUDGE=self.doubting(纖薄=.9, 眼鏡=.9), INSTEAD='2｜肩膀線條柔和，不算纖薄' + chr(10) + '3｜沒有戴眼鏡')
        self.assertEqual(tool.corrected(b'', '一位少年，肩膀纖薄，戴著眼鏡', self.LOOK)[0], ['一位少年', '肩膀線條柔和'])

    def test_a_new_phrase_without_an_answer_is_not_kept(self):
        self.corrector(JUDGE=lambda request: '1｜0.90' if '紅色' in request else '', INSTEAD='1｜藍色外套')
        self.assertEqual(tool.corrected(b'', '紅色外套，一位少年', self.LOOK), (['一位少年'], [['紅色外套', '']], ['一位少年']))

    def test_what_a_long_description_leaves_out_comes_in_and_is_checked(self):
        long = [f'第{n}件東西放在畫面裡的第{n}個位置上面' for n in range(30)]
        asked = self.corrector(JUDGE=self.doubting(夕陽=.7), ABSENT='背景，光線方向，沒有這一項', SUPPLY='背景｜背景是紅色跑道\n光線方向｜夕陽從右側照過來\n髮色｜無')
        now, changes, _ = tool.corrected(b'', '，'.join(long), self.LOOK, ['髮色', '背景', '光線方向'])
        self.assertEqual((now[-1], len(now), changes), ('背景是紅色跑道', 31, [['', '背景是紅色跑道']]))
        self.assertEqual(asked, ['JUDGE', 'ABSENT', 'SUPPLY', 'JUDGE'])

    def looking_back(self, sees='', untold='無', nouns='無', there='', **answers):
        """A model for the look backwards. there: what it can point at, by name. Gives back [(kind of question, request, whether it had the picture)]."""
        asked = []
        kinds = {tool.JUDGE: 'JUDGE', tool.INSTEAD: 'INSTEAD', tool.SIGHT: 'SIGHT', tool.LOST: 'LOST', tool.NOUNS: 'NOUNS', tool.LOCATE: 'LOCATE', tool.ABSENT: 'ABSENT', tool.SUPPLY: 'SUPPLY', tool.SAME: 'SAME'}

        def point(request):
            names = dict(line.split('. ', 1) for line in re.findall(r'^\d+\. .+$', request, re.M))
            return json.dumps({'boxes': [{'label': n, 'bbox_2d': [1, 2, 300, 400]} for n, name in names.items() if name in there]}, ensure_ascii=False)
        said = {'SIGHT': sees, 'LOST': untold, 'NOUNS': nouns, 'LOCATE': point, **answers}

        async def answer(system, request, png=None, **how):
            kind = next(kind for start, kind in kinds.items() if system.startswith(start))
            asked.append((kind, request, png is not None))
            text = said.get(kind, '無')
            return text(request) if callable(text) else text, True
        self.enterContext(mock.patch.object(tool, 'ask', answer))
        for module in (tool, training):
            self.enterContext(mock.patch.object(module, 'CONFIG', mock.Mock(large={'ollama': 'own-qwen4:32k'})))
        return asked

    BACK = {**LOOK, '反查': True}

    def test_the_look_backwards_is_off_until_a_program_turns_it_on(self):
        self.assertIs(training.DEFAULTS['反查'], False)
        self.assertIs(training.settings(self.folder)['反查'], False)
        asked = self.looking_back(sees='桌上有一顆蘋果', untold='1', nouns='1｜蘋果', JUDGE=self.doubting(蘋果=.15))
        for chosen in (self.LOOK, {**self.LOOK, '反查': False}):
            asked.clear()
            self.assertEqual(tool.corrected(b'', '一位少年，手裡拿著蘋果', chosen)[:2], (['一位少年', '手裡拿著蘋果'], []))
            self.assertEqual([kind for kind, *_ in asked], ['JUDGE'])
        training.change(self.folder, {'反查': True})
        self.assertIs(training.settings(self.folder)['反查'], True)
        with self.assertRaises(ValueError):
            training.change(self.folder, {'反查': 'yes'})

    def test_what_is_left_out_is_seen_without_the_description(self):
        asked = self.looking_back(sees='1. 一位少年坐著\n- 畫面右側有一盞路燈\n後面是一道磚牆\n天上有一架飛機\n看不到左手', untold='2，3，4',
                                  JUDGE=self.doubting(飛機=.9))
        now, changes, _ = tool.corrected(b'', '一位少年，坐著', self.BACK)
        self.assertEqual(now, ['一位少年', '坐著', '畫面右側有一盞路燈', '後面是一道磚牆'], 'what is covered stays out, and so does what the check does not find')
        self.assertEqual(changes, [['', '畫面右側有一盞路燈'], ['', '後面是一道磚牆']])
        self.assertEqual([(kind, picture) for kind, _, picture in asked], [('JUDGE', True), ('SIGHT', True), ('LOST', False), ('SAME', False), ('JUDGE', True)], 'four more questions for a picture, three when at most one comes in')
        self.assertNotIn('少年', asked[1][1], 'it has not read the description')
        self.assertEqual(asked[2][1].split('請用')[0], '事實：\n1. 一位少年坐著\n2. 畫面右側有一盞路燈\n3. 後面是一道磚牆\n4. 天上有一架飛機\n\n描述：一位少年，坐著\n')

    def test_the_look_backwards_keeps_the_length_and_the_direction_of_the_person(self):
        asked = self.looking_back(sees='畫面右側有一盞路燈\n後面是一道很長很長很長的紅色磚牆\n地上有少女的影子', untold='1，2，3', JUDGE=self.doubting())
        now = tool.corrected(b'', '一位少年，坐著', {**self.BACK, '描述方向': '不要寫少女，60 字以內'})[0]
        self.assertEqual(now, ['一位少年', '坐著', '畫面右側有一盞路燈', '後面是一道很長很長很長的紅色磚牆'])
        self.assertIn('不要寫少女', next(request for kind, request, _ in asked if kind == 'LOST'), 'it hears what the person wants')
        self.assertNotIn('影子', next(request for kind, request, _ in asked if kind == 'LOST'))
        asked.clear()
        long = '，'.join(f'第{n}件東西放在畫面裡' for n in range(6))
        self.assertEqual(len(tool.corrected(b'', long, {**self.BACK, '描述方向': '50 字以內'})[0]), 6)
        self.assertEqual([kind for kind, *_ in asked], ['JUDGE'], 'there is no room, so nothing is asked')

    def test_a_thing_that_cannot_be_pointed_at_goes_when_it_is_doubted_too(self):
        judge = self.doubting(蘋果=.15, 雨傘=.15, 花瓶=.0, 短髮=.15)
        asked = self.looking_back(nouns='1｜蘋果\n2｜雨傘', there=['雨傘'], JUDGE=judge, INSTEAD='2｜手裡拿著蘋果')
        now, changes, _ = tool.corrected(b'', '一位少年，手裡拿著蘋果，背後有雨傘，桌上有花瓶', self.BACK)
        self.assertEqual((now, changes), (['一位少年', '背後有雨傘', '桌上有花瓶'], [['手裡拿著蘋果', '']]))
        self.assertEqual([kind for kind, *_ in asked], ['JUDGE', 'NOUNS', 'LOCATE', 'INSTEAD', 'SIGHT'])
        self.assertEqual(asked[1][1].split('請用')[0], '1. 手裡拿著蘋果\n2. 背後有雨傘\n', 'only what is doubted')
        self.assertEqual((asked[1][2], asked[2][1].split('請用')[0]), (False, '1. 蘋果\n2. 雨傘\n'), 'the names without the sentences')

    def test_what_is_there_stands_for_a_thing_that_cannot_be_pointed_at(self):
        judge = self.doubting(蘋果=.15)
        for now_there, words in (('手裡拿著橘子', ['一位少年', '手裡拿著橘子']), ('手裡握著一顆蘋果', ['一位少年']), ('看不到', ['一位少年'])):
            self.looking_back(nouns='1｜蘋果', JUDGE=judge, INSTEAD='2｜' + now_there)
            self.assertEqual(tool.corrected(b'', '一位少年，手裡拿著蘋果', self.BACK)[0], words, now_there)
        self.looking_back(nouns='1｜蘋果', JUDGE=self.doubting(蘋果=.15, 橘子=.9), INSTEAD='2｜手裡拿著橘子')
        self.assertEqual(tool.corrected(b'', '一位少年，手裡拿著蘋果', self.BACK)[0], ['一位少年'], 'it does not come back when what stands for it is wrong')
        self.looking_back(sees='桌上有一顆蘋果', untold='1', nouns='1｜蘋果', JUDGE=judge)
        self.assertEqual(tool.corrected(b'', '一位少年，手裡拿著蘋果', self.BACK)[0], ['一位少年'], 'nor does the look bring it back')

    def test_one_weak_signal_takes_nothing_away(self):
        words = '一位少年，手裡拿著蘋果'
        stays = ['一位少年', '手裡拿著蘋果']
        for case, more in {'it can be pointed at': {'nouns': '1｜蘋果', 'there': ['蘋果'], 'JUDGE': self.doubting(蘋果=.15)},
                           'it is not doubted': {'nouns': '1｜蘋果', 'JUDGE': self.doubting(蘋果=.05)},
                           'the pointing gave no answer': {'nouns': '1｜蘋果', 'JUDGE': self.doubting(蘋果=.15), 'LOCATE': '無'},
                           'its answer was cut off': {'nouns': '1｜蘋果', 'JUDGE': self.doubting(蘋果=.15), 'LOCATE': '{"boxes": [{"label": "1", "bbox_2d": [1, 2'},
                           'its boxes cannot be told apart': {'nouns': '1｜蘋果', 'JUDGE': self.doubting(蘋果=.15), 'LOCATE': '{"boxes": [{"label": "fruit", "bbox_2d": [1, 2, 3, 4]}]}'},
                           'a name that the phrase does not have': {'nouns': '1｜香蕉', 'JUDGE': self.doubting(蘋果=.15)},
                           'it names no thing': {'nouns': '無', 'JUDGE': self.doubting(蘋果=.15)}}.items():
            with self.subTest(case=case):
                self.looking_back(**more)
                self.assertEqual(tool.corrected(b'', words, self.BACK)[0], stays)
        asked = self.looking_back(nouns='1｜蘋果', JUDGE=self.doubting(蘋果=.15))
        tool.corrected(b'', words, {**self.BACK, '描述模型': 'builtin', '檢查模型': 'builtin'})
        self.assertEqual([kind for kind, *_ in asked], ['JUDGE', 'SIGHT'], 'the built-in model cannot point')

    def test_only_what_has_a_shape_of_its_own_is_pointed_at(self):
        # The model names such words although it was told not to, and it cannot box them. Then true phrases would go.
        for phrase, name in {'窗外照進柔和的陽光': '陽光', '衣服的主色是紅色': '紅色', '畫面左側比較暗': '左側', '房間裡有安靜的氣氛': '氣氛', '整張圖是厚塗的畫風': '畫風', '少年留著黑色短髮': '黑色短髮',
                             '少年的左手放著': '左手', '袖子上有幾道皺褶': '皺褶', '背景是一片模糊': '背景', '地上有長長的影子': '影子', '少年看起來很開心的表情': '表情',
                             'warm sunlight comes in': 'warm sunlight', 'the coat is dark red': 'dark red', 'a calm mood in the room': 'calm mood', 'short black hair': 'black hair', 'on the left side': 'left side'}.items():
            with self.subTest(name=name):
                asked = self.looking_back(nouns=f'1｜{name}', JUDGE=self.doubting(**{phrase: .15}))
                chosen = {**self.BACK, '指示語言': '英文'} if phrase.isascii() else self.BACK
                self.assertEqual(tool.corrected(b'', phrase, chosen)[0], [phrase])
                self.assertNotIn('LOCATE', [kind for kind, *_ in asked])

    def test_a_pointing_that_is_read_in_part_takes_nothing_away(self):
        words = '手裡拿著蘋果，背後有雨傘'
        one = '{"label": "1", "bbox_2d": [1, 2, 3, 4]}'
        for case, answer in {'another label': '{"boxes": [' + one + ', {"label": "umbrella", "bbox_2d": [1, 2, 3, 4]}]}',
                             'a point and no box': '{"boxes": [' + one + ', {"label": "2", "point_2d": [5, 6]}]}',
                             'a box without a label': '{"boxes": [' + one + ', {"bbox_2d": [5, 6, 7, 8]}]}',
                             'cut off behind a box': '{"boxes": [' + one,
                             'cut off behind its numbers': '{"boxes": [{"label": "1", "bbox_2d": [1, 2, 3, 4]'}.items():
            with self.subTest(case=case):
                self.looking_back(nouns='1｜蘋果\n2｜雨傘', JUDGE=self.doubting(蘋果=.15, 雨傘=.15), LOCATE=answer)
                self.assertEqual(tool.corrected(b'', words, self.BACK)[0], ['手裡拿著蘋果', '背後有雨傘'])

    def test_a_phrase_that_several_drafts_tell_is_not_pointed_at_for_a_little_doubt(self):
        phrase = '手裡拿著蘋果'
        asked = self.looking_back(nouns='1｜蘋果')
        known = [([(1, phrase)], {1: .15}, [])]
        self.assertEqual(tool.corrected(b'', phrase, self.BACK, known=known, agreed={phrase: .35})[0], [phrase])
        self.assertNotIn('NOUNS', [kind for kind, *_ in asked])

    def test_nothing_is_added_when_the_person_wants_it_short(self):
        for chosen in ({'描述方向': '寫短一點'}, {'這張的提示': '太長了，簡短一點'}):
            with self.subTest(chosen=chosen):
                asked = self.looking_back(sees='後面是一道磚牆', untold='1', JUDGE=self.doubting())
                self.assertEqual(tool.corrected(b'', '一位少年，坐著', {**self.BACK, **chosen})[0], ['一位少年', '坐著'])
                self.assertEqual([kind for kind, *_ in asked], ['JUDGE'])

    def test_the_length_wished_for_one_picture_holds_too(self):
        self.looking_back(sees='畫面右側有一盞很高很高的黑色路燈\n後面是一道很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長的紅色磚牆', untold='1，2', JUDGE=self.doubting())
        now = tool.corrected(b'', '一位少年，坐著', {**self.BACK, '這張的提示': '50 字以內'})[0]
        self.assertEqual(now, ['一位少年', '坐著', '畫面右側有一盞很高很高的黑色路燈'])

    def test_one_thing_is_not_added_twice_in_other_words(self):
        asked = self.looking_back(sees='畫面右側有一盞路燈\n右邊有路燈\n地上有一雙拖鞋', untold='1，2，3', JUDGE=self.doubting(), SAME='3｜4')
        self.assertEqual(tool.corrected(b'', '一位少年，坐著', self.BACK)[0], ['一位少年', '坐著', '畫面右側有一盞路燈', '地上有一雙拖鞋'])
        self.assertIn('3. 畫面右側有一盞路燈\n4. 右邊有路燈\n', next(request for kind, request, _ in asked if kind == 'SAME'))
        self.looking_back(sees='畫面右側有一盞路燈\n地上有一雙拖鞋', untold='1，2', JUDGE=self.doubting(), SAME='1｜3')
        self.assertEqual(tool.corrected(b'', '右邊立著一盞燈，坐著', self.BACK)[0], ['右邊立著一盞燈', '坐著', '地上有一雙拖鞋'], 'a phrase that was there stays, and the new one does not join it')

    def test_what_tells_nothing_new_does_not_come_in(self):
        for case, words, sees, answers in (('it is there', '一位少年坐在長椅上', '少年坐在長椅上', {}),
                                           ('it just went', '一位少年，手裡拿著蘋果', '蘋果拿在手裡', {'JUDGE': self.doubting(手裡拿著蘋果=.9)}),
                                           ('it looks another way', '一位少年看著左邊', '少年的目光看向右邊', {}),
                                           ('one more hand', '畫面左側的手握著杯子', '少年有兩隻手', {})):
            with self.subTest(case=case):
                self.looking_back(**{'sees': sees, 'untold': '1', 'JUDGE': self.doubting(), **answers})
                now = tool.corrected(b'', words, self.BACK)[0]
                self.assertNotIn(sees, now)
        self.looking_back(sees='有一顆蘋果\n桌上有一顆蘋果', untold='1，2', JUDGE=self.doubting())
        self.assertEqual(tool.corrected(b'', '一位少年', self.BACK)[0], ['一位少年', '桌上有一顆蘋果'])

    def test_the_look_backwards_reads_labelled_lines_like_other_answers(self):
        self.looking_back(sees='**背景：後面是一道磚牆**\n背景：無\n- 人物： 一位少女站在門口\n以下是畫面中的內容：', untold='1，2，3，4', JUDGE=self.doubting())
        self.assertEqual(tool.corrected(b'', '一位少年', self.BACK)[0], ['一位少年', '後面是一道磚牆', '一位少女站在門口'])
        self.looking_back(sees='1. A street lamp stands on the left.\n- Background: a brick wall is behind.', untold='1，2', JUDGE=self.doubting())
        self.assertEqual(tool.corrected(b'', 'a boy', {**self.BACK, '指示語言': '英文'})[0], ['a boy', 'A street lamp stands on the left', 'a brick wall is behind'])

    def test_a_check_of_the_new_phrases_that_fails_keeps_the_correction(self):
        def judge(request):
            if '磚牆' in request.split('\n')[0]:
                raise RuntimeError('the model went away')
            return self.doubting(蘋果=.9)(request)
        self.looking_back(sees='後面是一道磚牆', untold='1', JUDGE=judge)
        self.assertEqual(tool.corrected(b'', '一位少年，手裡拿著蘋果', self.BACK)[0], ['一位少年'])

    def test_every_question_of_the_look_backwards_is_listed_like_the_others(self):
        path = self.add(words='一位少年，手裡拿著蘋果。')
        self.looking_back(sees='後面是一道磚牆', untold='1', nouns='1｜蘋果', JUDGE=self.doubting(蘋果=.15))
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama', '反查': True})
        home = self.root / 'asked'
        tool.noctq_asked.begin(home, '我的', 'k')
        self.addCleanup(tool.noctq_asked.end)
        self.addCleanup(tool.noctq_asked._picture.set, None)
        tool.noctq_asked.picture('a.png')
        tool.correct(path)
        rows = tool.noctq_asked.course(home, '我的', 'a.png')['rows']
        self.assertEqual([row['stage'] for row in rows], ['修正', '反查 · 指認', '反查 · 指認', '修正', '反查 · 漏寫', '反查 · 漏寫', '修正'])
        self.assertEqual(training.words_of(path), '一位少年，後面是一道磚牆。')

    def test_the_measure_of_the_look_backwards_draws_its_pictures_and_counts(self):
        import measure_look_back as measure
        folder = self.root / 'measure'
        with mock.patch('builtins.print'):
            measure.main([str(folder)])
        truth = json.loads((folder / measure.TRUTH).read_text('utf-8'))
        self.assertEqual({p.name for p in folder.iterdir()}, {*truth, measure.TRUTH})
        for name, entry in truth.items():
            with self.subTest(name=name):
                missing, wrong = measure.counted(entry['words'], entry, truth)
                self.assertEqual(len(missing), 3 if name == 'house.png' else 2)
                self.assertEqual(len(wrong), 2 if name == 'table.png' else 1)
        self.assertEqual(measure.counted('a red ball on two tables, a catalogue', {'there': ['球|ball', '桌|table', '窗|window']}, {'x': {'there': ['貓|cat']}}), (['窗'], []))

    def test_the_measure_reads_names_that_need_two_things_in_one_phrase(self):
        import measure_look_back as measure
        self.assertTrue(measure.named('紅&杯|red&cup', '桌上有一個紅色的陶瓷杯'))
        self.assertFalse(measure.named('紅&杯|red&cup', '紅色的桌子，上面有一個杯子'), 'not in two phrases')
        self.assertEqual([measure.named('red&cup', words) for words in ('two red cups', 'a bored cupid')], [True, False])
        truth = {'a': {'there': ['紅&杯'], 'not_there': ['藍&杯'], 'others_absent': False}, 'b': {'there': ['貓']}}
        self.assertEqual(measure.counted('藍色的杯子，一隻貓', truth['a'], truth), (['紅&杯'], ['藍色的杯子']), 'what a person did not list is not held against a labelled picture')
        self.assertEqual(measure.counted('藍色的杯子，一隻貓', {**truth['a'], 'others_absent': True}, truth)[1], ['藍色的杯子', '一隻貓'])

    def measured_model(self):
        """A model for the whole way of several drafts. It writes what it does not see, and the look backwards has an opinion on the apple and the wall."""
        asked = []
        kinds = {tool.JUDGE: 'JUDGE', tool.INSTEAD: 'INSTEAD', tool.SIGHT: 'SIGHT', tool.LOST: 'LOST', tool.NOUNS: 'NOUNS', tool.LOCATE: 'LOCATE', tool.SAME: 'SAME', tool.CLASH: 'CLASH',
                 tool.ABSENT: 'ABSENT', tool.SUPPLY: 'SUPPLY', tool.LIST: 'LIST', tool.POINT: 'POINT'}
        judge = self.doubting(蘋果=.15)
        drafts = iter(['，手裡拿著蘋果'])  # Only the first draft tells of the apple. What all of them tell is not pointed at for a little doubt.

        async def answer(system, request, png=None, **how):
            kind = next((kind for start, kind in kinds.items() if system.startswith(start)), 'COMPOSE' if '事實：\n' in request else 'DRAFT')
            asked.append((kind, system, request, how.get('seed')))
            facts = '，'.join(re.findall(r'^\d+\. (.+)$', request, re.M))
            return {'JUDGE': judge(request), 'SIGHT': '後面是一道磚牆', 'LOST': '1' if '磚牆' in request else '無', 'NOUNS': '\n'.join(f'{n}｜蘋果' for n, p in re.findall(r'^(\d+)\. (.+)$', request, re.M) if '蘋果' in p) or '無',
                    'LOCATE': '{"boxes": []}', 'LIST': '人物，姿勢，視線，手，衣服，背景，光線，景別', 'COMPOSE': '補充：' + facts, 'DRAFT': f'人物：一位少年，坐著\n補充：背後有雨傘{next(drafts, "") if kind == "DRAFT" else ""}'}.get(kind, '無'), True
        self.enterContext(mock.patch.object(tool, 'ask', answer))
        for module in (tool, training):
            self.enterContext(mock.patch.object(module, 'CONFIG', mock.Mock(large={'ollama': 'own-qwen4:32k'})))
        return asked, answer

    def test_the_measure_merges_the_same_drafts_with_and_without_the_step(self):
        import measure_look_back as measure
        folder, out = self.root / 'measure', self.root / 'result'
        folder.mkdir()
        picture((640, 480)).save(folder / 'a.png')
        truth = {'a.png': {'there': ['蘋果', '傘', '磚牆'], 'not_there': ['時鐘'], 'others_absent': False}}
        measure.written(folder / measure.TRUTH, json.dumps(truth, ensure_ascii=False))
        asked, answer = self.measured_model()
        args = measure.arguments([str(folder), '--model', 'x', '--engine', 'unused', '--length', 'usual'])
        self.assertEqual(args.copies, 3)
        with mock.patch('builtins.print'):
            text = measure.runs(tool, training, args, folder, truth, out, 'ollama')
        self.assertIs(tool.ask, answer, 'what stood in for it is taken away again')
        kinds = [kind for kind, *_ in asked]
        self.assertEqual((kinds.count('DRAFT'), kinds.count('POINT')), (3, 1), 'the hands and the drafts are asked once for both ways')
        same = [(system, request, seed) for _, system, request, seed in asked]
        self.assertEqual(len(same), len(set(same)), 'a question that both ways ask goes to the model once')
        results = json.loads((out / measure.RESULTS).read_text('utf-8'))
        row = results['pictures']['a.png']
        self.assertEqual(len(row['drafting']['drafts']['words']), 3)
        off, on = row['ways']['off'], row['ways']['on']
        self.assertEqual((off['words'], on['words']), ('一位少年，坐著，背後有雨傘，手裡拿著蘋果。', '一位少年，坐著，背後有雨傘，後面是一道磚牆。'))
        self.assertEqual((on['unfound'], on['overlooked'], off['unfound'], off['overlooked']), ({'手裡拿著蘋果': ['蘋果']}, ['後面是一道磚牆'], {}, []))
        self.assertEqual((off['whole'], on['whole']), (True, True))
        self.assertGreater(on['questions'], off['questions'], 'the step asks more, and what it shares counts in both')
        counts = results['counts']
        self.assertEqual((counts['pictures']['a.png']['lost'], counts['total']['lost'], counts['total']['missing'], counts['total']['made_up']), (['蘋果'], 1, {'off': 1, 'on': 1}, {'off': 0, 'on': 0}))
        self.assertEqual(text, (out / measure.SUMMARY).read_text('utf-8'))
        for part in ('反查開了以後，弄丟了 1 樣真的東西', '手裡拿著蘋果（蘋果）', '| a.png | 1 → 1 |'):
            self.assertIn(part, text)

        asked.clear()
        with mock.patch('builtins.print'):
            measure.runs(tool, training, args, folder, truth, out, 'ollama')
        self.assertEqual(asked, [], 'what is finished is not done again')
        measure.written(folder / measure.TRUTH, json.dumps({'a.png': {**truth['a.png'], 'there': ['傘', '磚牆']}}, ensure_ascii=False))
        with mock.patch('builtins.print'):
            measure.main([str(folder), '--out', str(out)])
        self.assertEqual(json.loads((out / measure.RESULTS).read_text('utf-8'))['counts']['total']['lost'], 0, 'a truth list that changed is counted again without a model')
        (folder / measure.TRUTH).unlink()
        with mock.patch('builtins.print'):
            measure.main([str(folder), '--out', str(out)])
        self.assertIn('還沒有標註', (out / measure.SUMMARY).read_text('utf-8'))
        picture((320, 320)).save(folder / 'a.png')
        with mock.patch('builtins.print'):
            measure.runs(tool, training, args, folder, truth, out, 'ollama')
        self.assertEqual([kind for kind, *_ in asked].count('DRAFT'), 3, 'another picture under the same name is done again')

    def one_picture_measured(self, there=('蘋果', '傘', '磚牆')):
        """A measure of one picture through runs(). Gives back the module, a function that runs it and returns (the summary, the row), and the folder of the results."""
        import measure_look_back as measure
        folder, out = self.root / 'measure', self.root / 'result'
        folder.mkdir()
        picture((640, 480)).save(folder / 'a.png')
        truth = {'a.png': {'there': [*there], 'not_there': ['時鐘'], 'others_absent': False}}
        measure.written(folder / measure.TRUTH, json.dumps(truth, ensure_ascii=False))
        args = measure.arguments([str(folder), '--model', 'x', '--engine', 'unused', '--length', 'usual'])

        def run():
            with mock.patch('builtins.print'):
                text = measure.runs(tool, training, args, folder, truth, out, 'ollama')
            return text, json.loads((out / measure.RESULTS).read_text('utf-8'))['pictures']['a.png']
        return measure, run, out

    def test_the_measure_asks_again_what_found_the_card_taken(self):
        import measure_look_back as measure
        came = []

        async def ask(system, request, png=None, **how):
            came.append(system)
            if len(came) == 1:
                raise tool.LeaseBusy('somebody else has the card')
            return '好', True
        asking = measure.Asking(ask)
        with self.assertRaises(tool.LeaseBusy):
            asyncio.run(asking('s', 'r'))
        self.assertEqual(asyncio.run(asking('s', 'r')), ('好', True))
        self.assertEqual(len(came), 2)

    def test_the_measure_gives_no_verdict_when_the_engine_tells_no_probabilities(self):
        _, run, _ = self.one_picture_measured()
        _, answer = self.measured_model()

        async def words_only(system, request, png=None, **how):
            text, done = await answer(system, request, png=png, **how)
            return (re.sub(r'0\.\d\d', '對', text) if system.startswith(tool.JUDGE) else text), done
        with mock.patch.object(tool, 'ask', words_only):
            text, _ = run()
        self.assertIn('不能下結論', text)
        self.assertIn('引擎沒有給機率', text)
        self.assertNotIn('沒有弄丟', text)

    def test_the_measure_does_not_count_a_picture_whose_step_got_no_answer(self):
        measure, run, out = self.one_picture_measured()
        _, answer = self.measured_model()

        async def silent(system, request, png=None, **how):
            if system.startswith(tool.NOUNS):
                raise RuntimeError('the model went away')
            return await answer(system, request, png=png, **how)
        with mock.patch.object(tool, 'ask', silent):
            text, row = run()
        self.assertIn('不能下結論', text)
        self.assertIn('沒有回答（找名稱）', text)
        self.assertNotIn('沒有弄丟', text)
        counts = json.loads((out / measure.RESULTS).read_text('utf-8'))['counts']['total']
        self.assertEqual((counts['pictures'], counts['unsound'], counts['labelled']), (1, 1, 0))
        self.measured_model()
        text, row = run()
        self.assertEqual(row['ways']['on']['unfound'], {'手裡拿著蘋果': ['蘋果']}, 'what was not measured well is done once more')
        self.assertIn('弄丟了 1 樣', text)
        self.assertTrue([*out.glob('results-*.json')], 'and what was there is kept aside')

    def test_the_measure_does_not_count_a_picture_that_one_way_did_not_merge(self):
        _, run, _ = self.one_picture_measured()
        _, answer = self.measured_model()

        async def breaks(system, request, png=None, **how):
            if '事實：\n' in request and '磚牆' in request and not system.startswith(tool.LOST):
                raise RuntimeError('the model went away')
            return await answer(system, request, png=png, **how)
        with mock.patch.object(tool, 'ask', breaks):
            text, row = run()
        self.assertEqual((row['ways']['off']['whole'], row['ways']['on']['whole']), (True, False))
        self.assertIn('不能下結論', text)
        self.assertIn('沒有合成成功', text)

    def test_the_measure_does_not_keep_a_picture_with_one_draft_only(self):
        _, run, _ = self.one_picture_measured()
        _, answer = self.measured_model()
        came = []

        async def once(system, request, png=None, **how):
            text, done = await answer(system, request, png=png, **how)
            if text.startswith('人物：'):
                came.append(request)
                if len(came) > 1:
                    raise RuntimeError('the model went away')
            return text, done
        with mock.patch.object(tool, 'ask', once):
            _, row = run()
        self.assertNotIn('ways', row)
        self.assertNotIn('drafting', row, 'the next run writes them again')
        self.assertIn('只寫成 1 份初稿', row['error'])

    def test_the_counting_of_the_measure_is_not_fooled_by_parts_of_other_things(self):
        import measure_look_back as measure
        swapped = '藍色的杯子和紅色的盤子'
        self.assertEqual([measure.named(t, swapped) for t in ('紅&杯', '藍&盤', '藍&杯', '紅&盤')], [False, False, True, True])
        self.assertEqual([measure.named(t, '穿著白色和服') for t in ('白&服',)], [True])
        self.assertEqual([measure.named(t, '右手拿著書、左手拿著杯子') for t in ('左&手&杯', '左&手&書', '右&手&書')], [True, False, True])
        self.assertTrue(measure.named('左&手&書', '左手拿著杯子和書'))
        self.assertFalse(measure.named('看&右', '看不到右手'))
        self.assertFalse(measure.named('看&上', '看起來上衣很新'))
        entry = {'there': ['書', '書架'], 'not_there': ['腿'], 'others_absent': False}
        self.assertEqual(measure.counted('牆上有書架，桌子擋住他的腿', entry, {}), (['書'], []), 'a shelf is no book, and what is hidden is not claimed to be seen')
        self.assertEqual(measure.counted('書架上放著書，看得到他的腿', entry, {}), ([], ['看得到他的腿']))

    def test_the_measure_gives_both_ways_one_answer_to_a_try_with_a_random_seed(self):
        import measure_look_back as measure
        came = []

        async def ask(system, request, png=None, **how):
            came.append(how['seed'])
            return str(len(came)), True
        asking = measure.Asking(ask)
        ways = []
        for seeds in ((11, 12), (21, 22)):
            asking.begin()
            ways.append([asyncio.run(asking('s', 'r', seed=seed, temperature=.7))[0] for seed in seeds])
        self.assertEqual(ways, [['1', '2'], ['1', '2']], 'the other way gets the same answers, and two tries of one way stay two')

    def test_the_measure_says_which_pictures_its_verdict_leaves_out(self):
        import measure_look_back as measure
        way = lambda **more: {'words': '一顆蘋果', 'questions': 1, 'seconds': 0, 'whole': True, 'unanswered': [], 'plain': 0, 'unread': 0, 'asked': {'回頭看': 1}, **more}
        truth = {name: {'there': ['蘋果'], 'others_absent': False} for name in ('a.png', 'b.png')}
        drafting = {'drafts': {'words': ['一', '二']}, 'questions': 1, 'seconds': 0}
        results = {'copies': 3, 'pictures': {'a.png': {'drafting': drafting, 'ways': {'off': way(), 'on': way()}},
                                             'b.png': {'drafting': drafting, 'ways': {'off': way(), 'on': way(unanswered=['指認'])}}}}
        text = measure.summary(self.root, truth, results)[0]
        for part in ('沒有弄丟清單上真的東西（另有 1 張不算）', '指認一次都沒有跑', 'b.png（不算）', '初稿只寫成 2 份'):
            self.assertIn(part, text)
        results['pictures']['a.png']['ways']['on']['unread'] = 1
        self.assertIn('不能下結論', measure.summary(self.root, truth, results)[0])
        del truth['a.png']
        results['pictures']['a.png']['ways']['on']['unread'] = 0
        text = measure.summary(self.root, truth, results)[0]
        self.assertIn('不能下結論：有標註的圖都沒有照規矩跑完', text)
        self.assertNotIn('還沒有標註', text)

    def test_the_measure_runs_through_with_a_stand_in_engine(self):
        folder, engine = self.root / 'measure', self.root / 'basalt.cmd'
        folder.mkdir()
        picture((640, 480)).save(folder / 'a.png')
        engine.write_text(f'@"{sys.executable}" -B -X utf8 "{Path(__file__).with_name("fake_basalt.py")}" %*\n', 'utf-8')
        command = [sys.executable, '-B', '-X', 'utf8', str(Path(__file__).resolve().parents[1] / 'tools/measure_look_back.py'), str(folder), '--unlabelled',
                   '--engine', f'http://127.0.0.1:{free_port()}', '--model-file', str(self.root / 'Stand-in.basalt'), '--basalt-exe', str(engine), '--lease', str(self.root / 'lease'), '--admission', '0']
        done = subprocess.run(command, capture_output=True, encoding='utf-8', timeout=120, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        self.assertEqual(done.returncode, 0, done.stderr[-3000:] + ((folder / 'result/summary.md').read_text('utf-8') if (folder / 'result/summary.md').is_file() else ''))
        results = json.loads((folder / 'result/results.json').read_text('utf-8'))
        row = results['pictures']['a.png']
        self.assertNotIn('error', row)
        self.assertEqual((len(row['drafting']['drafts']['words']), row['ways']['off']['whole'], row['ways']['on']['whole']), (3, True, True), done.stderr[-3000:])
        self.assertIn('還沒有標註', (folder / 'result/summary.md').read_text('utf-8'))

    def test_the_harder_pictures_are_drawn_and_get_a_page_to_label_them_on(self):
        import draw_look_back_pictures as draw
        folder = self.root / 'made'
        port = free_port()
        service = Service(port, [sys.executable, '-B', '-X', 'utf8', str(Path(__file__).with_name('fake_comfy.py')), str(port), str(self.root / 'comfy')], dict(os.environ)).start()
        self.addCleanup(service.kill)
        said = self.root / 'workbench.json'
        said.write_text(json.dumps({'comfy_dir': 'comfy', 'gpu_lease_dir': 'lease', 'gpu_admission_mib': 0, 'board_port': 18189, 'basalt_exe': 'never.exe'}), 'utf-8')
        command = [sys.executable, '-B', '-X', 'utf8', str(Path(__file__).resolve().parents[1] / 'tools/draw_look_back_pictures.py'), str(folder), '--settings', str(said), '--comfy', f'http://127.0.0.1:{port}']
        done = subprocess.run(command, capture_output=True, encoding='utf-8', timeout=120, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        self.assertEqual(done.returncode, 0, done.stdout[-1000:] + done.stderr[-3000:])
        files = [file for file, *_ in draw.PICTURES]
        self.assertEqual((len(files), sorted(p.name for p in folder.iterdir())), (12, sorted([*files, 'label.html'])))
        page = (folder / 'label.html').read_text('utf-8')
        self.assertEqual(page.count('<section '), 12)
        again = subprocess.run([*command, '--only', 'p03'], capture_output=True, encoding='utf-8', timeout=60, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        self.assertNotIn('秒', again.stdout, 'what is there is not drawn again')
        if node := shutil.which('node'):
            (self.root / 'page.js').write_text(draw.SCRIPT + "\nconsole.log(JSON.stringify(truth([{name: 'a.png', marks: [['紅&杯', 'there'], ['藍&杯', 'not'], ['貓', '']], more: ' 傘|umbrella \\n\\n', gone: ''}, {name: 'b.png', marks: [['貓', '']], more: '', gone: ''}])))", 'utf-8')
            made = subprocess.run([node, str(self.root / 'page.js')], capture_output=True, encoding='utf-8', timeout=60, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            self.assertEqual(json.loads(made.stdout or 'null'), {'a.png': {'there': ['紅&杯', '傘|umbrella'], 'not_there': ['藍&杯'], 'others_absent': False}}, made.stderr[-2000:])

    def test_a_description_that_became_too_short_is_filled_once_more(self):
        rounds = iter(range(10, 99))
        more = lambda request: '補充：' + '，'.join(f'畫面的角落裡看得到小東西{next(rounds)}號' for _ in range(10))
        asked = self.corrector(JUDGE=self.doubting(), MORE=more)
        now, *_ = tool.corrected(b'', '一位少年，黑色短髮', self.LOOK, ['髮色'])
        self.assertEqual(asked, ['JUDGE', 'ABSENT', 'MORE', 'JUDGE', 'ABSENT', 'MORE', 'JUDGE'], 'and then it is enough')
        self.assertEqual(len(now), 22)

    def test_a_limit_of_characters_is_read_from_the_wish(self):
        for wish, most in {'200 字以內': 200, '描述控制在200字以內': 200, '每張圖的描述最多 300 個字': 300, '不要超過兩百五十字': 250, '約 150 到 200 字': 200, '200字左右': 200, '衣服要寫材質，全部 180 字以下': 180,
                           '至少 100 字，最多 200 字': 200, '400 字以上': None, '至少 400 字': None, '不少於 400 字': None, '一句 20 字以內': None, '每一句都要短，20 字以內': None, '背景 50 字以內': None,
                           '開頭的代號 10 個字': None, '衣服要寫材質': None, '要寫出背號 100': None, '': None, '1' * 60 + ' 字以內': None}.items():
            with self.subTest(wish=wish):
                self.assertEqual(tool.longest(wish), most)

    def test_a_limit_is_read_in_the_words_of_every_day(self):
        for wish in ('200字內就好', '200字就好', '盡量200字以內', '200字以內！', '這張200字就好', '一張 200 字', '不要寫超過200字', '縮到200字', '200字以内', '150~200字之間', '不超過 200 字喔', '衣服要寫材質，頂多200字'):
            with self.subTest(wish=wish):
                self.assertEqual(tool.longest(wish), 200)
        for wish in ('這張至少200字', '加到 600 字', '不要少於200字', '寫滿200字', '200字不夠', '人物和衣服都要寫，各100字', '每個 50 字以內'):
            with self.subTest(wish=wish):
                self.assertIsNone(tool.longest(wish))
        self.assertEqual(tool.fixed('開頭：NQ25D，小夜，每張最多200字'), (['NQ25D', '小夜'], []), 'a limit behind a name does not turn it into a list of what to write')
        for topic in ('風景', '標題', '主體', '年代', '故事', '食物', '總評'):
            with self.subTest(topic=topic):
                self.assertEqual(tool.fixed(f'開頭：NQ25D，{topic}，200 字以內'), (['NQ25D'], []), 'and this is what to write of')

    def test_a_shorter_part_is_no_shorter_description(self):
        for said in ('寫短一點', '簡潔一點', '不要太長', '不要這麼長', '字太多了', '太多了，刪掉一半', '不用這麼詳細', '描述太長', '只寫少年坐在長椅上'):
            with self.subTest(said=said):
                self.assertTrue(tool.shorter(said))
        for said in ('背景簡單一點', '頭髮再短一點', '頭髮寫錯了，太長', '頭髮不要太長', '人物寫短一點', '每一句短一點', '黑色短髮', ''):
            with self.subTest(said=said):
                self.assertFalse(tool.shorter(said))

    def test_what_tells_of_the_picture_asks_for_no_shorter_description(self):
        for said in ('房間很簡潔，沒有雜物', '背景是簡潔的白牆', '簡潔的白牆', '睫毛不要太長', '尾巴不要那麼長', '招牌上的字太多，不用寫出來', '刪掉一些背景的雜物', '桌上的書刪掉一些', '刪掉一半的書', '不怕囉嗦，越詳細越好'):
            with self.subTest(said=said):
                self.assertEqual((bool(tool.SHORTER.search(said)), tool.shorter(said)), (False, False))
        for said in ('簡潔', '寫簡潔一點', '描述要簡潔', '文字簡潔', '整體簡潔一點', '每張都不要太長', '衣服要寫材質，不要太長', '描述不要這麼長', '字太多了', '刪掉一些', '描述刪掉一半', '刪掉一些字', '不要囉嗦', '寫得太囉嗦', '字數太多'):
            with self.subTest(said=said):
                self.assertTrue(tool.shorter(said))

    def test_a_reason_is_no_part_that_is_to_be_shorter(self):
        for said in ('看手機的人比較多所以描述短一點', '新手也看得懂，描述短一點', '人物很多但寫短一點', '除了人物以外都寫短一點', '以人物為主精簡描述', '表情照舊描述短一點'):
            with self.subTest(said=said):
                self.assertTrue(tool.shorter(said))
        for said in ('人物詳細但背景短一點', '衣服很重要所以背景寫短一點', '人物的描述短一點'):
            with self.subTest(said=said):
                self.assertFalse(tool.shorter(said))

    def test_a_wish_for_more_is_no_wish_for_less(self):
        for said in ('至少寫 300 字', '每張至少寫三百字，衣服寫細一點', '只寫了 100 字，再多寫一點'):
            with self.subTest(said=said):
                self.assertFalse(tool.shorter(said))
        for said in ('少寫一點', '少寫背景以外的東西', '只寫人物', '只要寫人物'):
            with self.subTest(said=said):
                self.assertTrue(tool.shorter(said))

    def test_the_person_sets_how_many_phrases_come_in_at_once(self):
        numbers = iter(range(100, 999))
        more = lambda request: '補充：' + '，'.join(f'角落裡的東西{next(numbers)}' for _ in range(40))
        for most, wanted in ((None, 26), (3, 8), (30, 62)):
            with self.subTest(most=most):
                look = {**self.LOOK, **({'補寫句數': most} if most else {})}
                question, n = tool.details(look)
                self.corrector(JUDGE=self.doubting(), MORE=more)
                with mock.patch.object(tool, 'extra', lambda system, picture, chosen, request, **how: more(request) if system.startswith(question) else '無'), mock.patch.object(tool, 'ENOUGH', 10 ** 6):
                    self.assertEqual(len(tool.corrected(b'', '一位少年，黑色短髮', look, ['髮色'])[0]), wanted)
        self.assertEqual(tool.details({}), (tool.MORE, 12), 'the question that was measured')
        self.assertIn('then 20 to 30 short phrases', tool.details({'補寫句數': 30})[0])
        for bad in (0, -1, 1.5, '12', True):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                training.change(self.folder, {'補寫句數': bad})
        training.change(self.folder, {'補寫句數': 20})
        self.assertEqual(training.settings(self.folder)['補寫句數'], 20)

    def test_nothing_comes_in_beyond_the_limit_of_the_person(self):
        self.corrector(JUDGE=self.doubting(), ABSENT='無')
        more = '補充：' + '，'.join(f'角落裡的東西{n}' for n in range(100, 140))
        with mock.patch.object(tool, 'extra', lambda system, *of, **how: more if system.startswith(tool.MORE) else '無'):
            now = tool.corrected(b'', '一位少年，黑色短髮', {**self.LOOK, '描述方向': '60 字以內'}, ['髮色'])[0]
        self.assertTrue(50 < len('，'.join(now)) <= 60, now)
        self.assertEqual(now[:2], ['一位少年', '黑色短髮'], 'what was there stays')
        asked = self.corrector(JUDGE=self.doubting(), ABSENT='鞋子', SUPPLY='鞋子｜腳上是白色布鞋')
        full = '，'.join(['一位少年坐在長椅上', *(f'角落裡的東西{n}號' for n in range(10, 16))])
        self.assertEqual(('，'.join(tool.corrected(b'', full, {**self.LOOK, '描述方向': '60 字以內'}, ['鞋子'])[0]), asked), (full, ['JUDGE']), 'nobody asks when no phrase has room')

    def test_the_points_of_the_person_come_in_before_the_details(self):
        answer = lambda system, text, **options: '補充：多出來的細節' if system.startswith(tool.MORE) else '人物：一位少年站著\n頭髮：黑色短髮\n背景：操場'
        asked = []

        async def ask(system, text, png=None, **options):
            asked.append(system)
            return answer(system, text), True
        look = {**self.LOOK, '描述長度': 'rich', '描述方向': '200 字以內', '自動修正': True}
        for changes, hint, more in (({}, '', False), ({'自動修正': False}, '', True), ({}, '外套是紅色', True), ({'描述方向': ''}, '', True)):
            with self.subTest(changes=changes, hint=hint), mock.patch.object(tool, 'ask', ask), mock.patch.object(tool, 'hands', return_value={}):
                asked.clear()
                tool.described(b'', {**look, **changes}, hint=hint)
                self.assertEqual(any(system.startswith(tool.MORE) for system in asked), more)

    def test_several_points_in_one_line_are_told_apart(self):
        for answer, wanted in (('畫面左側的手放在後腦勺｜畫面右側的手放在耳側｜配件無｜近處物件無', ['畫面左側的手放在後腦勺', '畫面右側的手放在耳側']),
                               ('鞋子｜腳上是白色布鞋\n配件｜無', ['腳上是白色布鞋']), ('| 鞋子 | 腳上是白色布鞋 |', ['腳上是白色布鞋']), ('抱歉，我無法確認。', [])):
            with self.subTest(answer=answer):
                self.corrector(ABSENT='鞋子，配件', SUPPLY=answer)
                self.assertEqual(tool.left_out(b'', ['一位少年'], ['鞋子', '配件'], self.LOOK), wanted)

    LONG = '，'.join(f'第{n}件東西放在畫面裡的第{n}個位置上面' for n in range(10, 34))

    def rewriting(self, *answers, more='補充：' + '，'.join(f'畫面的角落裡看得到一件小東西{n}號' for n in range(100, 140))):
        """A model that changes a description. These are its answers, and what it tells when it is asked for more."""
        answers, asked = iter(answers), []

        async def answer(system, request, png=None, **how):
            kind = 'REVISE' if system == tool.REVISE else 'MORE' if system.startswith(tool.MORE) else 'OTHER'
            asked.append(kind)
            return next(answers) if kind == 'REVISE' else more if kind == 'MORE' else '', True
        self.enterContext(mock.patch.object(tool, 'ask', answer))
        return asked

    def test_a_change_that_drops_too_much_is_asked_for_once_more(self):
        parts, look = tool.phrases(self.LONG), {**self.LOOK, '描述長度': 'rich'}
        self.assertGreater(len(self.LONG), tool.ENOUGH)
        for hint, answers, wanted, times in (('外套是紅色', (parts[:16], parts[:23]), parts[:23], 2), ('外套是紅色', (parts[:16], parts[:15]), parts[:16], 2),
                                             ('不要寫背景', (parts[:12],), parts[:12], 1), ('寫短一點', (parts[:3],), parts[:3], 1), ('200 字以內', (parts[:8],), parts[:8], 1)):
            with self.subTest(hint=hint, times=times):
                asked = self.rewriting(*('，'.join(a) + '。' for a in answers))
                self.assertEqual(tool.phrases(tool.revised(b'', self.LONG, hint, look)), wanted)
                self.assertEqual(asked, ['REVISE'] * times)

    def test_one_phrase_never_takes_the_place_of_a_description(self):
        look, phrase = {**self.LOOK, '描述長度': 'rich'}, '衣服是白色棉質襯衫。'
        for hint in ('衣服要寫材質，200字以內', '背景簡單一點', '頭髮再短一點', '笑容少一點', '裙子縮短', '寫短一點', '要寫鞋子的顏色，400 字以內'):
            with self.subTest(hint=hint):
                asked = self.rewriting(phrase, phrase)
                with self.assertRaises(tool.Unclear):
                    tool.revised(b'', self.LONG, hint, look)
                self.assertEqual(asked, ['REVISE'] * 2)
        parts = tool.phrases(self.LONG)
        for hint, some in (('200字以內', parts[:4]), ('背景簡單一點', parts[:12]), ('簡潔一點', parts[:4])):
            with self.subTest(hint=hint, some=len(some)):
                self.rewriting('，'.join(some) + '。')
                self.assertEqual(tool.phrases(tool.revised(b'', self.LONG, hint, look)), some, 'a description that is only shorter is taken')

    def test_what_the_person_wants_shorter_is_not_filled_again(self):
        parts, look = tool.phrases(self.LONG), {**self.LOOK, '描述長度': 'rich'}
        short = '，'.join(parts[:14]) + '。'
        for wish, hint in (('', '簡潔一點'), ('', '不要這麼長'), ('', '字太多了'), ('', '人物寫短一點'), ('簡潔一點', ''), ('不要太長', '')):
            with self.subTest(wish=wish, hint=hint):
                self.assertEqual((tool.filled(b'', short, self.LONG, {**look, '描述方向': wish}, hint), self.rewriting()), (short, []))
        self.rewriting()
        self.assertGreaterEqual(len(tool.filled(b'', short, self.LONG, {**look, '描述方向': '背景簡單一點'})), tool.ENOUGH, 'a wish about one part takes nothing from the rest')

    def test_what_a_hint_took_away_does_not_come_back_later(self):
        """The second time that details came in, only what the last change took away was kept out."""
        parts, look = tool.phrases(self.LONG), {**self.LOOK, '描述長度': 'rich'}
        before = '，'.join(['頭上戴著紅色毛帽', *parts]) + '。'
        self.rewriting(more='補充：頭上戴著紅色毛帽，領口有一圈細縫線')
        after = tool.phrases(tool.filled(b'', '，'.join(parts[:12]) + '。', '，'.join(parts[:20]) + '。', look, '把毛帽刪掉', never=tool.phrases(before)))
        self.assertEqual(after, [*parts[:12], '領口有一圈細縫線'])
        training.change(self.folder, {'描述長度': 'rich'})
        path, less, calls = self.add(words=before), '，'.join(parts[:12]) + '。', []
        training.keep_hint(path, '把毛帽刪掉')

        def heeded(picture, words, hint, chosen):  # The model looks once more, and gives fewer words back.
            calls.append(words)
            return less, []
        self.rewriting('，'.join(parts) + '。', more='補充：頭上戴著紅色毛帽，領口有一圈細縫線')
        with mock.patch.object(tool, 'heeded', heeded):
            tool.write_out(path)
        now = path.with_suffix('.txt').read_text('utf-8')
        self.assertEqual(len(calls), 1)
        self.assertIn('領口有一圈細縫線', now)
        self.assertNotIn('毛帽', now)
        path.with_suffix('.txt').write_text(before, 'utf-8')
        training.keep_hint(path, '把毛帽刪掉')
        self.rewriting('，'.join(parts[:14]) + '。', more='補充：頭上戴著紅色毛帽，領口有一圈細縫線')
        firsts = []
        with mock.patch.object(tool, 'heeded', lambda picture, words, *_: (words, [])), mock.patch.object(tool, 'wished', lambda picture, words, first, *_: firsts.append(first) or words):
            tool.write_out(path)
        self.assertIn('領口有一圈細縫線', path.with_suffix('.txt').read_text('utf-8'))
        self.assertIn('領口有一圈細縫線', firsts[0], 'a detail that came in is not what the hint changed')

    def test_a_short_description_gets_no_longer_by_a_change(self):
        parts, look = tool.phrases(self.LONG), {**self.LOOK, '描述長度': 'rich'}
        before = '，'.join(parts[:6]) + '。'
        self.rewriting()
        after = tool.filled(b'', '，'.join(parts[:3]) + '。', before, look, '刪掉重複的')
        self.assertTrue(len(before) - 25 < len(after) <= len(before), (len(before), len(after)))

    def test_a_description_that_a_change_made_short_is_filled_again(self):
        parts, look = tool.phrases(self.LONG), {**self.LOOK, '描述長度': 'rich'}
        short = '，'.join(parts[:14]) + '。'
        self.assertLess(len(short), tool.ENOUGH)
        self.rewriting()
        after = tool.filled(b'', short, self.LONG, look, '外套是紅色')
        self.assertGreaterEqual(len(after), tool.ENOUGH)
        self.assertEqual(tool.phrases(after)[:14], parts[:14], 'nothing that is there changes')
        for why, words, before, chosen, hint in (('it is long enough', self.LONG, self.LONG, look, ''), ('the person wants it short', short, self.LONG, look, '寫短一點'), ('the person gave a limit', short, self.LONG, look, '300 字以內'),
                                                 ('a limit for every picture', short, self.LONG, {**look, '描述方向': '最多 300 字'}, ''), ('a plain description', short, self.LONG, {**look, '描述長度': 'usual'}, ''),
                                                 ('it was short before', '一位少年，黑色的短髮。', '一位少年，黑色短髮。', look, ''), ('nothing changed', '一位少年，坐著。', '一位少年，坐著。', look, '')):
            with self.subTest(why=why):
                asked = self.rewriting()
                self.assertEqual((tool.filled(b'', words, before, chosen, hint), asked), (words, []))

    def test_what_a_change_took_away_does_not_come_back(self):
        parts, look = tool.phrases(self.LONG), {**self.LOOK, '描述長度': 'rich', '描述方向': '不要寫書包\n最後寫光線'}
        words = '，'.join([*parts[:14], '陽光從左邊照進來']) + '。'
        self.rewriting(more='補充：' + '，'.join([parts[20], '肩上背著書包', '沒有戴帽子', '領口有一圈細縫線']))
        after = tool.phrases(tool.filled(b'', words, self.LONG, look))
        self.assertEqual(after, [*parts[:14], '領口有一圈細縫線', '陽光從左邊照進來'], 'and what the person wants last stays last')
        before, now = '，'.join(['NQ25D', '面帶笑容並戴著珍珠耳環', *parts[:14]]) + '。', '，'.join(['面帶笑容', *parts[:13]]) + '。'
        self.rewriting(more='補充：戴著珍珠耳環，邊緣可 seeing 藍色袖子，領口有一圈細縫線')
        look = {**look, '描述方向': '開頭：NQ25D'}
        self.assertEqual(tool.phrases(tool.filled(b'', now, before, look, '開頭的代號拿掉')), ['面帶笑容', *parts[:13], '領口有一圈細縫線'], 'not a half of it, no English word, and not the opening')

    def test_the_list_is_made_once_for_every_wish(self):
        asked = self.corrector(LIST=lambda request: ('衣服材質，' if '材質' in request else '') + '髮色，髮型、眼睛，視線方向，表情，姿勢，衣服，背景，背景，光線。')
        chosen = {**self.LOOK, '描述長度': 'rich'}
        self.assertEqual(tool.checklist(self.folder, chosen), ['髮色', '髮型', '眼睛', '視線方向', '表情', '姿勢', '衣服', '背景', '光線'])
        tool.checklist(self.folder, chosen)
        self.assertEqual(asked, ['LIST'], 'once for all pictures')
        chosen['描述方向'] = '要寫衣服的材質'
        self.assertEqual((tool.checklist(self.folder, chosen)[0], len(asked)), ('衣服材質', 2), 'the wish is part of the list')

    def test_an_answer_that_is_no_list_does_no_harm(self):
        self.corrector(LIST='好的，沒問題')
        points = tool.checklist(self.folder, {**self.LOOK, '描述長度': 'rich'})
        self.assertTrue({'人物', '頭髮', '背景', '光線'} <= {*points}, points)

    def test_the_words_from_before_the_correction_are_kept(self):
        path = self.add(words='一位少年，紅色外套。')
        self.corrector(JUDGE=self.doubting(紅色=.9), INSTEAD='2｜藍色外套')
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        with mock.patch.object(training, 'keep_fix') as kept:
            tool.correct(path)
            kept.assert_called_once_with(path, '一位少年，紅色外套。', '一位少年，藍色外套。', [['紅色外套', '藍色外套']])
            self.assertEqual(training.older(path), ['一位少年，紅色外套。'])
            self.assertEqual((training.words_of(path), training.unchecked(self.folder)), ('一位少年，藍色外套。', []), 'it counts as checked')
            self.corrector(JUDGE=self.doubting())
            tool.correct(path)
            path.with_suffix('.txt').write_text('一位少年；藍色外套', 'utf-8')
            tool.correct(path)
            self.assertEqual((kept.call_count, training.words_of(path), training.unchecked(self.folder)), (1, '一位少年；藍色外套', []), 'nothing to put right, so not a letter changes')

    def test_a_description_is_never_emptied(self):
        path = self.add(words='紅色外套。')
        self.corrector(JUDGE=self.doubting(紅色=.9), INSTEAD='1｜看不到')
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        tool.correct(path)
        self.assertEqual((training.words_of(path), training.checks(self.folder)['a.png']['wrong']), ('紅色外套。', [['紅色外套', '']]), 'the person sees it instead')

    def test_words_that_are_typed_during_the_correction_stay(self):
        path = self.add(words='一位少年，紅色外套。')

        def typed(request):
            path.with_suffix('.txt').write_text('我寫的', 'utf-8')
            return '2｜藍色外套'
        self.corrector(JUDGE=self.doubting(紅色=.9), INSTEAD=typed)
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        with mock.patch.object(training, 'keep_fix') as kept:
            tool.correct(path)
        self.assertEqual((training.words_of(path), kept.called, training.unchecked(self.folder)), ('我寫的', False, [path]))

    def test_only_words_of_the_model_are_corrected_and_only_when_the_person_wants_it(self):
        path = self.add(words='一位少年')
        for on, tag, written, wanted in ((True, 'own-qwen4:32k', '一位少年', 'correct'), (False, 'own-qwen4:32k', '一位少年', 'check'), (True, 'qwen3.6:35b', '一位少年', 'correct'), (True, 'own-qwen4:32k', '別的字', 'check')):
            training.keep_check(path, '', [], written)
            with (self.subTest(on=on, tag=tag, written=written), mock.patch.object(training, 'CONFIG', mock.Mock(large={'ollama': tag})),
                  mock.patch.object(tool, 'settings', lambda folder, on=on: {**training.DEFAULTS, '檢查模型': 'ollama', '自動修正': on})):
                self.assertEqual(tool.follow_up(path), wanted)

    def test_what_was_taken_out_does_not_come_back_unseen(self):
        long = [f'第{n}件東西放在畫面裡的第{n}個位置上面' for n in range(30)]
        self.corrector(JUDGE=self.doubting(夕陽=.95), INSTEAD='31｜看不到', ABSENT='光線方向', SUPPLY='光線方向｜夕陽從右側照過來')
        now, changes, _ = tool.corrected(b'', '，'.join([*long, '夕陽從右側照過來']), self.LOOK, ['光線方向'])
        self.assertEqual((now, changes), (long, [['夕陽從右側照過來', '']]))
        # The answer for one phrase may be another phrase that is doubted itself.
        self.corrector(JUDGE=self.doubting(左手=.9, 右手=.95), INSTEAD='2｜右手拿刀' + chr(10) + '3｜看不到')
        self.assertEqual(tool.corrected(b'', '一位少年，左手拿書，右手拿刀', self.LOOK)[0], ['一位少年'])

    def test_two_hands_and_a_watch_are_no_repetition(self):
        self.corrector(JUDGE=self.doubting())
        for words in (['畫面左側有一隻握著筆的手', '畫面右側有一隻托著下巴的手'], ['手腕戴著黑色手錶', '桌上放著手機', '畫面右側有一隻托著下巴的手']):
            self.assertEqual(tool.corrected(b'', '，'.join(words), self.LOOK)[:2], (words, []))
        self.assertEqual(tool.corrected(b'', '畫面右側的手托著下巴，畫面右側有一隻托著下巴的手', self.LOOK)[0], ['畫面右側的手托著下巴'])

    def test_the_wish_holds_for_what_is_added_too(self):
        asked, wish = [], '不要寫背景'

        async def answer(system, request, **how):
            asked.append((system, request))
            return '髮色' if system.startswith(tool.ABSENT) else '髮色｜黑色短髮' if system.startswith(tool.SUPPLY) else '補充：手裡拿著書', True
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'own-qwen4:32k'})):
            tool.left_out(b'', ['一位少年'], ['髮色'], {**self.LOOK, '描述方向': wish})
        for system, request in asked[1:]:
            self.assertTrue(system.endswith(tool.WISH) and wish in request, request)
        self.assertEqual(len(asked), 3)

    def test_answers_that_are_no_phrases_do_not_become_words(self):
        def shown(answer, *phrases):
            self.corrector(INSTEAD=answer)
            return tool.instead(b'', [*enumerate(phrases, 1)], self.LOOK)
        self.assertEqual(shown('1｜正確。' + chr(10) + '2｜正確，是深色短髮' + chr(10) + '3｜是漸層色的天空' + chr(10) + '4｜無法判斷' + chr(10) + '5｜白色無線耳機，看不到外套', '拿著杯子', '黑色短髮', '純色天空', '戴戒指', '紅色外套', '站著'),
                         {1: ['拿著杯子'], 2: ['黑色短髮'], 3: ['漸層色的天空'], 4: [], 5: ['白色無線耳機'], 6: None})
        self.corrector(JUDGE=self.doubting(杯子=.25, 紅色=.9, 短髮=.3), INSTEAD='3｜藍色外套，一位少年' + chr(10) + '4｜正確')
        self.assertEqual(tool.corrected(b'', '一位少年，手握著杯子，紅色外套，黑色短髮', self.LOOK)[0], ['一位少年', '手握著杯子', '藍色外套', '黑色短髮'], 'no answer is no proof, and nothing is told twice')
        self.corrector(JUDGE=self.doubting(), ABSENT='配件', SUPPLY='配件｜少年沒有戴眼鏡')
        long = [f'第{n}件東西放在畫面裡的第{n}個位置上面' for n in range(30)]
        self.assertEqual(tool.corrected(b'', '，'.join(long), self.LOOK, ['配件'])[0], long)

    def test_english_that_belongs_there_stays(self):
        self.corrector(JUDGE=self.doubting(), INSTEAD='1｜various 書籍')
        self.assertEqual(tool.corrected(b'', '白色 polo 衫，胸前有紅色 logo', self.LOOK)[0], ['白色 polo 衫', '胸前有紅色 logo'])
        for wish in ('每張都要寫 bokeh', '用英文寫'):
            self.assertEqual(tool.corrected(b'', '背景有 bokeh', {**self.LOOK, '描述方向': wish})[0], ['背景有 bokeh'])

    def test_a_correction_that_was_cut_off_goes_on(self):
        self.add('a.png'), self.add('b.png')
        self.add('c.png', words='我寫的紅色外套')
        answers = {'WRITE': '人物：一位少年' + chr(10) + '衣服：紅色外套', 'JUDGE': self.doubting(紅色=.9), 'INSTEAD': lambda request: f"{request.split('.')[0]}｜藍色外套"}
        self.corrector(**answers)
        training.change(self.folder, {'描述模型': 'builtin', '檢查模型': 'ollama', '自動修正': True})
        words = lambda: [training.words_of(p) for p in training.pictures(self.folder)]

        def begin():
            for name in 'ab':
                (self.folder / f'{name}.txt').unlink(missing_ok=True)
            with mock.patch.object(tool, 'hands', lambda *a: None), mock.patch.object(tool, 'correct', side_effect=tool.Stopped):
                tool.run('我的', 'describe')
            self.assertEqual(words(), ['一位少年，紅色外套。', '一位少年，紅色外套。', '我寫的紅色外套'])
            self.assertIn('有 2 張寫好了，還沒有檢查', training.last('我的')['text'])
        begin()
        tool.run('我的', 'check')
        self.assertEqual(words(), ['一位少年，藍色外套。', '一位少年，藍色外套。', '我寫的紅色外套'])
        begin()  # And the training that begins by itself does not begin with what is left behind.
        training.change(self.folder, {'寫完就訓練': True})
        with mock.patch.object(tool, 'train') as train, mock.patch.object(tool, 'attempt', lambda name: '試畫好了'):
            train.side_effect = lambda *a: self.assertEqual(words()[:2], ['一位少年，藍色外套。'] * 2)
            tool.run('我的', 'train')
        train.assert_called_once()
        training.begin('我的', 'describe', os.getpid())  # The same after a power cut.
        training.note(pid=4)
        training.keep_check(self.folder / 'a.png', '', [], '一位少年，藍色外套。')
        self.assertIn('有 1 張寫好了，還沒有檢查', training.last('我的')['text'])

    def test_a_picture_that_is_removed_meanwhile_ends_nothing(self):
        self.add('a.png'), self.add('b.png')

        async def answer(system, request, **how):
            if 'a.png' in training.running()['text']:
                training.move(self.folder, 'a.png')
            return '1｜對' if system == tool.JUDGE else '一位少年', True
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'describe')
        self.assertEqual(([training.words_of(p) for p in training.pictures(self.folder)], training.last('我的')['failed']), (['一位少年'], False))
        made = self.root / 'made.png'

        def edit(request):
            Image.new('RGBA', (64, 64)).save(made)
            training.move(self.folder, 'b.png')
            return {'image_path': str(made)}
        with mock.patch.object(tool, 'edit', edit), mock.patch.object(tool, 'INBOX', self.root / 'references'):
            tool.cut_out(self.folder / 'b.png')
        self.assertFalse(made.exists())

    def test_a_run_writes_corrects_and_leaves_the_words_of_the_person_alone(self):
        path, own = self.add(), self.add('b.png', words='我寫的紅色外套')
        asked = self.corrector(WRITE='人物：一位少年\n衣服：紅色外套', JUDGE=self.doubting(紅色=.9), INSTEAD=lambda request: f"{request.split('.')[0]}｜藍色外套")
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama', '自動修正': True})
        with mock.patch.object(tool, 'hands', lambda *a: None):
            tool.run('我的', 'describe')
            self.assertEqual((training.words_of(path), training.words_of(own)), ('一位少年，藍色外套。', '我寫的紅色外套'))
            self.assertTrue({p['file']: p['checked'] for p in training.detail('我的')['pictures']}['a.png'])
            asked.clear()
            tool.run('我的', 'check')
        self.assertEqual((asked, training.words_of(own)), (['JUDGE', 'INSTEAD'], '我寫的紅色外套'), 'a check that the person asks for only shows')
        self.assertEqual(training.checks(self.folder)['b.png']['wrong'], [['我寫的紅色外套', '藍色外套']])

    def test_settings_are_never_read_half_written(self):
        self.add()
        training.settings(self.folder)
        wrong, over = [], threading.Event()

        def read():
            while not over.is_set():
                try:
                    training.settings(self.folder)
                except Exception as exc:
                    wrong.append(repr(exc))
        readers = [threading.Thread(target=read) for _ in range(4)]
        for reader in readers:
            reader.start()
        try:
            for n in range(150):
                training.change(self.folder, {'步數': 100 + n, '試畫': ['一隻貓' * 400]})
        finally:
            over.set()
            for reader in readers:
                reader.join()
        self.assertEqual((wrong[:3], training.settings(self.folder)['步數']), ([], 249))
        self.assertEqual([p.name for p in self.folder.glob('*.tmp')], [])

    def test_every_model_has_its_own_line_between_right_and_doubtful(self):
        self.add()
        large = {'ollama': 'owner/Big-3.6-35B:Q4', 'ollama:my-Qwen4:32k': 'my-Qwen4:32k'}
        for helper, doubtful in (('ollama', ['黑色短髮', '坐著', '手拿書']), ('ollama:my-Qwen4:32k', ['手拿書']), ('ollama:gone:1b', ['手拿書'])):
            async def answer(system, request, **how):
                if system == tool.INSTEAD:
                    return '', True
                return ('1｜0.10\n2｜0.21\n3｜0.55\n4｜0.56' if how['odds'] and how['helper'] != 'builtin' else '1｜對\n2｜對\n3｜對\n4｜錯'), True
            with self.subTest(helper=helper), mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(helper_clip='', large=large)):
                wrong, missed = tool.compared(tool.shown(self.folder / 'a.png'), '一位少年，黑色短髮，坐著，手拿書', {**training.DEFAULTS, '描述模型': helper})
                self.assertEqual(([said for said, _ in wrong], missed), (doubtful, []))

    def test_a_long_description_is_checked_in_parts(self):
        said = [f'第{n}句' for n in range(1, tool.AT_ONCE + 4)]
        self.add(words='，'.join(said) + '。')
        asked = []

        async def answer(system, request, **how):
            if system == tool.INSTEAD:
                return '2｜別的', True
            asked.append(request.splitlines()[:-1])
            return '\n'.join(f'{n}｜{"錯" if n == 2 else "對"}' for n in range(1, len(asked[-1]) + 1)), True
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'check')
        self.assertEqual([len(a) for a in asked], [tool.AT_ONCE, 3])
        self.assertEqual(asked[1][0], f'1. {said[tool.AT_ONCE]}', 'every part counts from one')
        self.assertEqual(training.detail('我的')['pictures'][0]['doubts'], [(said[1], '別的'), (said[tool.AT_ONCE + 1], '別的')])
        asked.clear()
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
            tool.compared(tool.shown(self.folder / 'a.png'), '，'.join(said), {**training.DEFAULTS, '描述模型': 'ollama'})
        self.assertEqual([len(a) for a in asked], [len(said)], 'the model in Ollama takes all of them at once')

    def test_a_model_that_copies_the_phrases_is_understood(self):
        self.add()
        said = '站在門的對面，穿著紅色外套，戴著錯視圖案的帽子，手拿一本書'
        for judged in ('1｜站在門的對面｜對\n2｜穿著紅色外套｜錯\n3｜戴著錯視圖案的帽子｜對\n4｜手拿一本書｜錯。', '1. 站在門的0.02面 0.01\n2. 穿著紅色外套 0.97\n3. 戴著0.60視圖案的帽子 0.05\n4. 手拿一本書：0.88', '1｜對\n2｜錯\n3|对\n4、错',
                       '1｜0.02，沒有問題\n2｜0.98，外套是藍色\n3｜對（帽子有圖案）\n4｜錯：手上沒有書'):
            async def answer(system, request, **how):
                return ('2｜藍色外套\n4｜看不到' if system == tool.INSTEAD else judged), True
            with self.subTest(judged=judged), mock.patch.object(tool, 'ask', answer):
                self.assertEqual(tool.compared(tool.shown(self.folder / 'a.png'), said, training.DEFAULTS), ([('穿著紅色外套', '藍色外套'), ('手拿一本書', '')], []))

    def test_phrases_without_an_answer_are_not_taken_for_right(self):
        self.add(words='一位少年，黑色短髮，紅色外套，坐著，手拿書。')
        for answers, doubts, checked, asked in ((['1｜對\n2｜對\n3｜', '1｜錯\n2｜對\n3｜對', '1｜藍色外套'], [('紅色外套', '藍色外套')], True, [5, 3, 1]),
                                                (['1｜對\n2｜對', '看不懂', '1｜對\n2｜對\n3｜對\n4｜對\n5｜對'], [], False, [5, 3])):
            seen, left = [], list(answers)

            async def answer(system, request, **how):
                seen.append(sum(line[:1].isdigit() for line in request.splitlines()))
                return left.pop(0), True
            with self.subTest(answers=answers), mock.patch.object(tool, 'ask', answer):
                (self.folder / training.CHECKS).unlink(missing_ok=True)
                tool.run('我的', 'check')
                row = training.detail('我的')['pictures'][0]
                self.assertEqual((row['doubts'], row['checked'], seen), (doubts, checked, asked))
        with mock.patch.object(tool, 'ask', answer):
            tool.run('我的', 'check')
        self.assertEqual(seen, [5, 3, 5], 'the same button asks about all of it again')

    def test_the_model_in_ollama_sees_a_smaller_copy_and_stays_until_the_run_is_over(self):
        self.add(size=(3000, 2000))
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        for name, helper, size, stays, times in (('large:35b', 'ollama', (1536, 1024), 60, 3), ('', 'builtin', (3000, 2000), None, 2)):
            asked = []

            async def answer(system, request, **how):
                asked.append((how['helper'], Image.open(io.BytesIO(how['png'])).size, how.get('keep')))
                return '1｜對' if system == tool.JUDGE else '人物：一位少年', True
            with self.subTest(name=name), mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': name} if name else {})):
                tool.run('我的', 'describe', training.ALL)
                self.assertEqual(asked, [(helper, size, stays)] * times, 'without that model the built-in one writes')

    def test_the_model_in_ollama_points_at_the_hands_before_it_writes(self):
        self.add()
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama', '描述長度': 'rich'})
        one = '```json\n[{"label":"頭","bbox_2d":[400,100,600,300]},{"bbox_2d":[700,400,800,500],"label":"手"},{"label":"動物的腳","bbox_2d":[10,400,90,500]}]\n```'
        two = '[{"label":"手","bbox_2d":[100,400,200,500]},{"label":"手","bbox_2d":[700,400,800,500]}]'
        for boxes, told, left, words in ((one, '已經確認看得到的手：畫面右側一隻。只有這一隻，不要寫成雙手。\n', False, '一位少年，坐著'),
                                         (two, '已經確認看得到的手：畫面左側一隻，畫面右側一隻。沒有別的手。\n', True, '一位少年，雙手抱著膝蓋，坐著'),
                                         ('看不到人物', '', True, '一位少年，雙手抱著膝蓋，坐著')):
            asked = []

            async def answer(system, request, **how):
                if system == tool.POINT:
                    return boxes, True
                if system == tool.WHOSE:
                    return '1｜本人', True
                if system != tool.JUDGE:
                    asked.append((system, request))
                return '人物：一位少年\n姿勢：雙手抱著膝蓋，坐著', True
            with self.subTest(boxes=boxes), mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
                tool.run('我的', 'describe', training.ALL)
                self.assertTrue(all(request.startswith(told) for _, request in asked), asked[0][1])
                self.assertEqual('畫面左側的手：' in asked[0][0], left, 'a side without a hand is not asked about')
                self.assertEqual(training.words_of(self.folder / 'a.png'), words + '。')

    LARGE = {**training.DEFAULTS, '描述模型': 'ollama', '檢查模型': 'ollama', '描述長度': 'rich'}

    def pointed(self, there, *answers, bones=None, **chosen):
        """What hands() makes of these boxes, [(label, x, y)], and of these answers to the question whose they are. Also the questions."""
        asked, answers = [], [*answers]
        boxes = json.dumps([{'label': name, 'bbox_2d': [x - 40, y - 40, x + 40, y + 40]} for name, x, y in there], ensure_ascii=False)

        async def answer(system, request, **how):
            asked.append((system, request, how))
            return boxes if system == tool.POINT else answers.pop(0), True
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
            return tool.hands(TINY, {**self.LARGE, **chosen}, bones), asked

    def test_a_hand_that_reaches_in_is_not_one_of_the_person(self):
        """The black sleeve of somebody who put a scarf on her became her own black sweater, and the check found nothing wrong with it."""
        there = [('頭', 500, 200), ('手', 700, 400), ('手', 300, 400)]
        seen, asked = self.pointed(there, '1｜別人\n2｜別人', '1｜别人\n2｜別人（手臂從畫面邊緣伸進來）')
        self.assertEqual(seen, {'左': 0, '右': 0, '別人': {'左': 1, '右': 1}})
        self.assertTrue(asked[1][1].startswith('圖中主要的人物只有一位。\n手的位置：\n1. bbox_2d [260, 360, 340, 440]\n2. bbox_2d [660, 360, 740, 440]\n答案只能是其中一個：本人（'), asked[1][1])
        self.assertEqual({how['png'] for *_, how in asked}, {asked[0][2]['png']}, 'the same picture comes first every time, so it is read once')
        said = tool.known(seen)
        self.assertIn('從畫面外伸進來的別人的手：畫面左側一隻，畫面右側一隻。', said)
        self.assertTrue(said.startswith('已經確認看得到的手：沒有。') and said.endswith('沒有別的手。\n'), said)
        look = tool.lines_for(tool.LOOKS[0], seen)
        self.assertEqual((look.count('側的手：'), look.count('\n別人的手：')), (0, 1))
        self.assertIn('\n別人的手：', tool.lines_for(tool.DESCRIBE, seen))
        self.assertEqual(tool.told('姿勢：站著\n別人的手：別人的手從畫面左側伸進來，別人的雙手拉著圍巾', seen=seen), ['站著', '別人的手從畫面左側伸進來', '別人的雙手拉著圍巾'])

    def test_whose_a_hand_is_takes_two_answers_that_agree(self):
        one, two = [('頭', 500, 200), ('手', 300, 600)], [('頭', 500, 200), ('手', 300, 600), ('手', 700, 600)]
        for there, answers, wanted, questions in (
                (one, ['1｜本人', '1｜本人'], {'左': 1, '右': 0}, 3),
                (two, ['1. 本人\n2. 本人', '1｜「本人」\n2｜「本人」'], {'左': 1, '右': 1}, 3),
                (one, ['1｜本人', '1｜別人', '1｜別人'], {'左': 0, '右': 0, '別人': {'左': 1, '右': 0}}, 4),
                (one, ['1｜別人', '1｜本人', '1｜分不清'], {'左': 0, '右': 0, '不明': {'左': 1, '右': 0}}, 4),
                (one, ['1｜分不清', '1｜分不清'], {'左': 0, '右': 0, '不明': {'左': 1, '右': 0}}, 3),
                (two, ['1｜本人\n2｜別人', '1｜本人', '1｜別人\n2｜別人'], {'左': 1, '右': 0, '別人': {'左': 0, '右': 1}}, 4),
                (one, ['看起來是她的手'], {'左': 1, '右': 0}, 2),  # No answer to the question. Then it is as it was without it.
                ([('手', 300, 600)], [], {'左': 1, '右': 0}, 1)):  # Hands alone are what the picture is about.
            with self.subTest(answers=answers):
                seen, asked = self.pointed(there, *answers)
                self.assertEqual((seen, len(asked)), (wanted, questions))
        self.assertEqual(self.pointed(one, 略過的指示=['認手'])[0], {'左': 1, '右': 0}, 'switched off, nobody asks')
        self.assertIn('分不清是誰的手：畫面左側一隻。寫它在做什麼就好，不要說是誰的。', tool.known({'左': 0, '右': 0, '不明': {'左': 1, '右': 0}}))
        self.assertEqual(tool.lines_for(tool.LOOKS[0], {'左': 0, '右': 0, '不明': {'左': 1, '右': 0}}).count('側的手：'), 1, 'what it does is still told')

    def test_a_place_too_small_for_a_hand_is_looked_at_by_itself(self):
        """Arms held behind the back: it pointed at both elbows, and the description told of two hands."""
        def seen(answer, small, **chosen):
            asked = []
            boxes = json.dumps([{'label': '頭', 'bbox_2d': [400, 20, 600, 220]}, {'label': '手', 'bbox_2d': [600, 400, 600 + small, 400 + small]}], ensure_ascii=False)

            async def ask(system, request, **how):
                asked.append((system, how['png']))
                return {tool.POINT: boxes, tool.THERE: answer}.get(system, '1｜本人'), True
            with mock.patch.object(tool, 'ask', ask), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
                return tool.hands(TINY, {**self.LARGE, **chosen}), asked
        none, asked = seen('看不到', 20)
        self.assertEqual((none, [system for system, _ in asked]), ({'左': 0, '右': 0}, [tool.POINT, tool.THERE]), 'and nobody asks whose it is')
        self.assertNotEqual(asked[0][1], asked[1][1], 'only that place is shown')
        self.assertEqual(seen('看得到', 20)[0], {'左': 0, '右': 1})
        large, asked = seen('看不到', 60)
        self.assertEqual((large, len(asked)), ({'左': 0, '右': 1}, 3), 'large enough, so it is not asked about')

    def test_with_several_persons_every_hand_gets_its_own(self):
        there = [('頭', 700, 200), ('頭', 300, 200), ('手', 600, 500), ('手', 400, 500)]
        seen, asked = self.pointed(there, '1｜左邊的人\n2｜右邊的人', '1｜左邊的人\n2｜右邊的人')
        self.assertIn('圖中有 2 個人。左邊的人：頭在 bbox_2d [260, 160, 340, 240]。右邊的人：頭在 bbox_2d [660, 160, 740, 240]。', asked[1][1])
        self.assertIn('答案只能是其中一個：左邊的人、右邊的人、別人（', asked[1][1])
        self.assertEqual(seen, {'左': 1, '右': 1, '人數': 2, '誰': [['左', 0], ['右', 1]]})
        self.assertIn('畫面左側有一隻是左邊的人的。畫面右側有一隻是右邊的人的。', tool.known(seen))
        doubt = self.pointed(there, '1｜左邊的人\n2｜右邊的人', '1｜右邊的人\n2｜右邊的人', '1｜分不清\n2｜右邊的人')[0]
        self.assertEqual(doubt, {'左': 0, '右': 1, '不明': {'左': 1, '右': 0}, '人數': 2, '誰': [['右', 1]]})
        three = self.pointed([('頭', 500, 200), *there], '1｜左起第一個人\n2｜左起第三個人', '1｜左起第一個人\n2｜左起第三個人')[0]
        self.assertEqual(three['誰'], [['左', 0], ['右', 2]])
        self.assertIn('左起第三個人的', tool.known(three))
        self.assertEqual(json.loads(json.dumps(seen)), seen, 'it is kept beside the drafts')

    # A person who stands and waves: the arm on the left side of the picture is up, the other one hangs. In a picture of 640 x 640.
    WAVES = {'body': [[320, 130, .9], [320, 200, .9], [270, 200, .9], [220, 150, .9], [200, 80, .9], [370, 200, .9], [390, 280, .9], [395, 360, .9],
                      [290, 360, .9], [285, 460, .9], [280, 560, .9], [350, 360, .9], [355, 460, .9], [360, 560, .9], [310, 120, .9], [330, 120, .9], [300, 125, .9], [340, 125, .9]],
             'hands': {'右': [[200, 80 - n, .9] for n in range(21)], '左': [[395, 360 + n, .9] for n in range(21)]},
             'feet': {'右': [[260, 580, .9], [265, 582, .9], [285, 570, .9]], '左': [[380, 580, .9], [375, 582, .9], [355, 570, .9]]}}
    MEASURED = {'size': [640, 640], 'joints': WAVES}
    HEAD, HIGH, LOW = ('頭', 500, 190), ('手', 312, 110), ('手', 617, 580)

    def test_where_the_limbs_point_goes_along(self):
        seen, _ = self.pointed([self.HEAD, self.HIGH, self.LOW], '1｜本人\n2｜本人', '1｜本人\n2｜本人', bones=self.MEASURED)
        lines = seen['身體']
        for one in ('軀幹：從脖子到腰朝下方，直立', '畫面左側的前臂：從手肘朝上方，手肘微彎', '畫面右側的小腿：從膝蓋朝下方，膝蓋伸直', '畫面左側的手：從手腕朝上方，比頭、肩膀、腰、膝蓋高'):
            self.assertIn(one, lines)
        self.assertTrue(tool.posture(seen, self.LARGE).startswith(tool.BODY + '頭：'))
        for look in (tool.LOOKS[0], tool.DESCRIBE, noctq_harness.final(self.LARGE)):
            self.assertEqual(tool.lines_for(look, seen).count('\n手腳：'), 1)
        self.assertNotIn('手腳：', tool.lines_for(tool.LOOKS[1], seen) + tool.lines_for(tool.LOOKS[0], {'左': 1, '右': 1}))
        self.assertEqual(tool.told('姿勢：站著\n手腳：畫面左側的手臂向上舉過頭，雙腿伸直', seen=seen), ['站著', '畫面左側的手臂向上舉過頭', '雙腿伸直'])
        self.assertNotIn('身體', self.pointed([self.HEAD, self.HIGH], '1｜本人', '1｜本人')[0], 'not measured')

    def test_only_what_is_sure_to_be_of_this_person_is_told(self):
        """SDPose guesses the hand in a pocket, and it takes the hand of somebody else for one of this person."""
        def told(there, answer, bones=self.MEASURED):
            return '\n'.join(self.pointed(there, answer, answer, bones=bones)[0].get('身體', []))
        hidden = told([self.HEAD, self.HIGH], '1｜本人')
        self.assertIn('畫面左側的手：', hidden)
        self.assertNotIn('畫面右側的手：', hidden)
        self.assertIn('畫面右側的前臂：', hidden, 'the arm is there all the same')
        lent = told([self.HEAD, self.HIGH, self.LOW], '1｜別人\n2｜本人')
        self.assertNotRegex(lent, '畫面左側的(?:手|前臂)：')
        self.assertIn('畫面左側的上臂：', lent)
        self.assertEqual(told([('頭', 100, 800), self.HIGH], '1｜本人'), '', 'the head is somewhere else, so these are the joints of somebody else')
        self.assertEqual(told([self.HEAD, ('頭', 900, 200), self.HIGH], '1｜左邊的人'), '', 'nobody knows which of the two was measured')
        self.assertEqual(told([self.HEAD, self.HIGH], '1｜本人', {'size': [640, 640], 'joints': None}), '')
        portrait = {**self.WAVES, 'body': [[x, y, .9 if n in (0, 1, 2, 5, 14, 15, 16, 17) else .1] for n, (x, y, _) in enumerate(self.WAVES['body'])]}
        self.assertEqual(told([self.HEAD], '', {'size': [640, 640], 'joints': portrait}), '', 'a portrait shows no limbs')

    def test_the_limbs_are_measured_once_and_before_the_first_question(self):
        order, ready = [], mock.Mock(large={'ollama': 'large:35b'}, pose_model='sdpose.safetensors', helper_clip='')
        for n, name in enumerate('abc'):
            picture((640, 640), (n, 0, 0)).save(self.folder / f'{name}.png')
        (self.folder / 'c.txt').write_text('已經有描述。', 'utf-8')
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})

        def slot(api, *_, uses, **__):
            order.append(uses['model'])
            return nullcontext()
        with mock.patch.multiple(tool, CONFIG=ready, image_slot=slot, ALONG=0, comfy_there=mock.Mock()), mock.patch.object(noctq_pose, 'reader', return_value='sdpose.safetensors'), \
                mock.patch.object(noctq_pose, 'measured', side_effect=lambda data, model: order.append('one') or self.WAVES) as measured:
            tool.measure(self.folder)
            self.assertEqual(order, ['SDPose', 'one', 'one'], 'only those without words, and the card is taken once')
            self.assertEqual(training.bones(self.folder / 'a.png'), {'of': mock.ANY, 'by': 'sdpose.safetensors', 'size': [640, 640], 'joints': self.WAVES})
            tool.measure(self.folder)
            self.assertEqual(len(order), 3, 'it is known by now')
            tool.measure(self.folder, (training.ALL,))
            self.assertEqual(order[3:], ['SDPose', 'one'])
            picture((320, 640)).save(self.folder / 'a.png')
            self.assertIsNone(training.bones(self.folder / 'a.png'), 'another picture under the same name')
            measured.side_effect = RuntimeError('ComfyUI 找不到指定的模型檔。')
            tool.measure(self.folder, ('a.png',))  # Without it the model goes by the picture alone.
            for off in ({'略過的指示': ['骨架']}, {'純提示': True}, {'略過的指示': [], '純提示': False, '描述模型': 'builtin'}):
                training.change(self.folder, off)
                del order[:]
                tool.measure(self.folder, ('a.png',))
                self.assertEqual(order, [], off)

    @contextmanager
    def sdpose(self, *answers, model='sdpose.safetensors'):
        """A graphics card that measures. It gives the widths of what it was shown."""
        shown, answers = [], list(answers)

        def one(data, used):
            shown.append(Image.open(io.BytesIO(data)).size[0])
            if answers and (now := answers.pop(0)):
                raise now
            return self.WAVES
        ready = mock.Mock(large={'ollama': 'large:35b'}, pose_model=model, helper_clip='')
        with mock.patch.multiple(tool, CONFIG=ready, image_slot=lambda *_, **__: nullcontext(), ALONG=0, comfy_there=mock.Mock()), mock.patch.object(noctq_pose, 'reader', return_value=model), \
                mock.patch.object(noctq_pose, 'measured', side_effect=one):
            yield shown

    def another(self, name, **files):
        """Another training that is measured, with these pictures of the first one: name='the file there'."""
        folder = training.HOME / name
        folder.mkdir()
        training.change(folder, {'去背': False, '描述模型': 'ollama', '檢查模型': 'ollama'})
        for ours, theirs in files.items():
            shutil.copyfile(self.folder / f'{theirs}.png', folder / f'{ours}.png')  # The time of the file is a new one.
        return folder

    def test_a_picture_that_was_measured_once_is_never_measured_again(self):
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        for width in (640, 650, 660):
            picture((width, 640)).save(self.folder / f'{width}.png')
        with self.sdpose(None, None, tool.Stopped()) as shown, self.assertRaises(tool.Stopped):
            tool.measure(self.folder)
        self.assertEqual((shown, [training.bones(p) is not None for p in training.pictures(self.folder)]), ([640, 650, 660], [True, True, False]), 'each is kept as soon as it is measured')
        other = self.another('另一個', x='640', y='650', z='660')
        with self.sdpose() as shown:
            tool.measure(other)
        self.assertEqual((shown, training.bones(other / 'x.png')), ([660], {'of': mock.ANY, 'by': 'sdpose.safetensors', 'size': [640, 640], 'joints': self.WAVES}), 'another name in another training')
        shutil.rmtree(self.folder)
        shutil.rmtree(other)
        with mock.patch.object(tool, 'comfy_there', side_effect=AssertionError('nobody needs ComfyUI for this')):
            self.folder.mkdir()
            for width in (640, 650, 660):
                picture((width, 640)).save(self.folder / f'{width}.png')
            training.change(self.folder, {'去背': False, '描述模型': 'ollama', '檢查模型': 'ollama'})
            with self.sdpose() as shown:
                tool.measure(self.folder, (training.ALL,))
        self.assertEqual((shown, None in [training.bones(p) for p in training.pictures(self.folder)]), ([], False), 'the training was deleted and made anew')
        kept = b''.join(p.read_bytes() for p in training.MEASURED.iterdir()).decode('utf-8')
        self.assertNotRegex(kept, '我的|另一個|png')
        with self.sdpose(model='a newer one') as shown:
            tool.measure(self.another('新的', x='640'))
        self.assertEqual(shown, [640], 'another model sees better or worse')

    def test_what_an_older_release_measured_is_found_in_its_training(self):
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        for n in range(3):
            Image.new('RGB', (640, 640), (n, 0, 0)).save(self.folder / f'{n}.png')  # The three files have the same size.
        with self.sdpose():
            tool.measure(self.folder)
        shutil.rmtree(training.MEASURED)
        Image.new('RGB', (640, 640), (9, 0, 0)).save(self.folder / '1.png')  # Another picture under the same name since then.
        training.put(training.HOME / 'run.json', '{}')
        other = self.another('另一個', a='0', b='1', c='2')
        with self.sdpose() as shown:
            tool.measure(other)
        self.assertEqual((len(shown), [training.bones(p)['joints'] == self.WAVES for p in training.pictures(other)]), (1, [True] * 3))
        self.assertEqual(len([*training.MEASURED.iterdir()]), 3, 'from now on it is known without that training')

    def test_notes_that_cannot_be_read_or_kept_cost_only_the_measuring(self):
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        path, put = self.add('a.png'), training.put

        def full(to, text):
            if to.parent == training.MEASURED:
                raise OSError(28, 'No space left on device')
            put(to, text)
        with self.sdpose() as shown, mock.patch.object(training, 'put', full):
            tool.measure(self.folder)
        self.assertEqual((shown, training.bones(path)['joints']), ([800], self.WAVES), 'a full disk')
        for broken in ('{', '[]', 'null', '"x"', '5', '{"by": "", "size": [1, 1]}', '{"joints": {}}', '{"joints": null, "size": null}', '{"joints": [], "size": [1, 1]}', '{"joints": {"body": 5}, "size": [1, 1]}'):
            training.MEASURED.mkdir(exist_ok=True)
            (training.MEASURED / f'{training._content(path)}.json').write_text(broken, 'utf-8')
            (self.folder / training.BONES).unlink()
            with self.subTest(broken), self.sdpose() as shown:
                tool.measure(self.folder)
                self.assertEqual((shown, training.bones(path)['joints']), ([800], self.WAVES))

    def test_what_somebody_broke_in_the_folder_of_the_training_is_measured_anew(self):
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        path = self.add('a.png')
        with self.sdpose():
            tool.measure(self.folder)
        good = json.loads((self.folder / training.BONES).read_text('utf-8'))['a.png']
        other = self.another('另一個', x='a')
        for broken in ('[]', 'null', '"x"', '{"a.png": 5}', '{"a.png": []}', json.dumps({'a.png': {**good, 'joints': []}}), json.dumps({'a.png': {**good, 'size': [640]}}), json.dumps({'a.png': {**good, 'of': 5}}), json.dumps({'a.png': {**good, 'of': [[]]}})):
            shutil.rmtree(training.MEASURED)
            (self.folder / training.BONES).write_text(broken, 'utf-8')
            (other / training.BONES).unlink(missing_ok=True)
            with self.subTest(broken[:60]), self.sdpose() as shown:
                self.assertIsNone(training.bones(path))
                tool.measure(other)
                tool.measure(self.folder)
                self.assertEqual((len(shown), training.bones(path)['joints']), (1, self.WAVES))

    def test_a_picture_that_is_taken_out_or_replaced_meanwhile_costs_only_itself(self):
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        for width in (640, 650, 660, 670):
            picture((width, 640)).save(self.folder / f'{width}.png')
        new, content = self.root / 'new.png', training._content
        picture((900, 640)).save(new)
        with self.sdpose() as shown:
            measured = noctq_pose.measured

            def meanwhile(data, model):
                joints = measured(data, model)
                if shown[-1] == 640:
                    training.move(self.folder, '640.png')
                    training.move(self.folder, '650.png')
                if shown[-1] == 660:
                    shutil.copyfile(new, self.folder / '660.png')
                return joints
            with mock.patch.object(noctq_pose, 'measured', meanwhile):
                tool.measure(self.folder)
        self.assertEqual((shown, [training.bones(p) is not None for p in training.pictures(self.folder)]), ([640, 660, 670], [False, True]))
        other = self.another('另一個', x='660')
        with self.sdpose() as shown:
            tool.measure(other)
        self.assertEqual((shown, training.bones(other / 'x.png')['size']), ([900], [900, 640]), 'nobody takes the limbs of the picture before for those of the new one')
        third = self.another('第三個', x='670', z='670')

        def looks(path):
            if path.name == 'z.png' and (third / 'x.png').exists():
                training.move(third, 'x.png')
            return content(path)
        with self.sdpose() as shown, mock.patch.object(training, '_content', looks):
            tool.measure(third)
        self.assertEqual((shown, training.bones(third / 'z.png')['joints']), ([], self.WAVES))

    def test_a_single_picture_does_not_wait_until_all_others_were_read(self):
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        for width in (640, 650, 660):
            picture((width, 640)).save(self.folder / f'{width}.png')
        with self.sdpose() as shown, mock.patch.object(training, '_content', wraps=training._content) as read:
            tool.measure(self.folder, ('650.png',))
            self.assertEqual((shown, {c.args[0].name for c in read.call_args_list}), ([650], {'650.png'}))
            (self.folder / training.BONES).unlink()
            tool.measure(self.folder, ('640.png',))
            self.assertEqual(shown, [650, 640])
            (self.folder / training.BONES).unlink()
            shutil.rmtree(training.MEASURED)
            with mock.patch.object(tool, 'ALONG', 60):
                tool.measure(self.folder, ('650.png',))
        self.assertEqual(shown[2:], [650, 640, 660], 'the others come along, because a person often asks for them next')

    def test_a_photo_is_made_smaller_once_for_all_questions(self):
        photo, part, sent = tool.shown(self.add(size=(3000, 2000))), base64.b64decode(png(picture((2000, 2000)))), []
        chosen = {**training.settings(self.folder), '描述模型': 'ollama'}
        with mock.patch.object(tool, 'smaller', wraps=tool.smaller) as made, mock.patch.object(tool, 'is_large', return_value=True), \
                mock.patch.object(tool, 'question', side_effect=lambda system, *_, png, raw=False, **__: sent.append(png) or (('好。', True) if raw else '好。')):
            for system in (tool.LIST, tool.JUDGE, tool.CLASH):
                tool.answered(system, photo, chosen)
            tool.plainly(photo, chosen)
            self.assertEqual(made.call_count, 1)
            tool.answered(tool.LIST, part, chosen)
            self.assertEqual(made.call_count, 2, 'a part that is cut out for one question')
            tool.answered(tool.LIST, None, chosen)
        self.assertEqual([one and max(Image.open(io.BytesIO(one)).size) < 2000 for one in sent], [True] * 5 + [None])
        self.assertEqual(len({*sent[:4]}), 1)

    def test_without_comfyui_the_descriptions_go_on(self):
        picture((640, 640)).save(self.folder / 'a.png')
        training.change(self.folder, {'描述模型': 'ollama', '檢查模型': 'ollama'})
        ready, refused = mock.Mock(large={'ollama': 'large:35b'}, helper_clip=''), OSError('refused')
        with mock.patch.multiple(tool, CONFIG=ready, COMING=.05, pause=mock.Mock(), say=mock.DEFAULT, image_slot=mock.Mock(side_effect=lambda *_, **__: nullcontext())) as seen, \
                mock.patch.object(tool.comfy_service, 'api', side_effect=refused) as api, mock.patch.object(noctq_pose, 'reader', return_value='sdpose.safetensors') as reader, \
                mock.patch.object(noctq_pose, 'measured', return_value=self.WAVES) as measured:
            tool.measure(self.folder)
            self.assertIn('ComfyUI 沒有開', seen['say'].call_args.args[0])
            measured.assert_not_called()
            api.side_effect = [refused, {}]  # It was only starting.
            with mock.patch.object(tool, 'COMING', 60):
                tool.measure(self.folder)
            measured.assert_called_once_with(mock.ANY, 'sdpose.safetensors')
            (self.folder / training.BONES).unlink()
            shutil.rmtree(training.MEASURED)
            api.side_effect, reader.return_value = None, ''
            tool.measure(self.folder)  # A ComfyUI without SDPose.
            measured.assert_called_once()

    def test_sdpose_is_found_without_a_setting(self):
        with mock.patch.object(noctq_pose, 'CONFIG', mock.Mock(pose_model='')) as config, mock.patch.object(noctq_pose, 'api') as api:
            for there, wanted in (([], ''), (['anima.safetensors'], ''), (['a/SDPose_body.safetensors', 'sdpose_wholebody_fp16.safetensors', 'x.safetensors'], 'sdpose_wholebody_fp16.safetensors'),
                                  (['a/SDPose_body.safetensors'], 'a/SDPose_body.safetensors')):
                api.return_value = there
                self.assertEqual(noctq_pose.reader(), wanted)
            config.pose_model = 'mine.safetensors'
            self.assertEqual(noctq_pose.reader(), 'mine.safetensors')

    def test_the_joints_of_the_node_are_read(self):
        flat = lambda points: [v for p in points for v in p]
        node = [{'people': [{'pose_keypoints_2d': flat(self.WAVES['body']), 'foot_keypoints_2d': flat(self.WAVES['feet']['左'] + self.WAVES['feet']['右']),
                             'hand_right_keypoints_2d': flat(self.WAVES['hands']['左']), 'hand_left_keypoints_2d': flat(self.WAVES['hands']['右'])}]}]
        self.assertEqual(noctq_body.joints_of(json.dumps(node)), self.WAVES, 'the node calls the left hand the right one')
        for nobody in ([{'people': []}], [{}], [{'people': [{'pose_keypoints_2d': [0] * 54}]}]):
            self.assertIsNone(noctq_body.joints_of(json.dumps(nobody)))
        upside = {**self.WAVES, 'body': [[x, 640 - y, sure] for x, y, sure in self.WAVES['body']], 'hands': {own: [[x, 640 - y, s] for x, y, s in some] for own, some in self.WAVES['hands'].items()}}
        self.assertIn('軀幹：從脖子到腰朝上方，上下顛倒，腰比頭高', noctq_body.facts(upside, (640, 640)))
        self.assertEqual(re.findall('[\u4e00-\u9fff]', ''.join(noctq_body.facts(self.WAVES, (640, 640), True))), [])
        self.assertEqual(len(noctq_body.facts(self.WAVES, (640, 640), True)), len(noctq_body.facts(self.WAVES, (640, 640))))
        self.assertEqual({k for k in noctq_body.CHINESE}, {k for k in noctq_body.ENGLISH})

    @unittest.skipUnless(sys.platform == 'win32', 'the table is one of Windows')
    def test_simplified_characters_become_traditional_ones(self):
        for given, wanted in (('肩膀放松，头部微侧', '肩膀放鬆，頭部微側'), ('黑色短发，发丝垂在额前', '黑色短髮，髮絲垂在額前'), ('双手背在身后', '雙手背在身後'), ('一只手放在口袋里', '一隻手放在口袋裡'),
                              ('松樹林的後方有一座城堡', '松樹林的後方有一座城堡'), ('招牌寫著「头发」', '招牌寫著「头发」'), ('皇后戴著王冠', '皇后戴著王冠'), ('', ''),
                              ('采用俯視，人物位于中央，身体靠著墻壁，几縷髮絲', '採用俯視，人物位於中央，身體靠著牆壁，幾縷髮絲'), ('茶几上有丰富的水果，神采奕奕的于小姐', '茶几上有豐富的水果，神采奕奕的于小姐')):
            self.assertEqual(noctq_traditional.traditional(given), wanted)

        async def answer(system, request, **how):
            return '头发：黑色短发', True
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
            self.assertEqual(tool.answered(tool.DESCRIBE, TINY, self.LARGE), '頭髮：黑色短髮')
            self.assertEqual(tool.answered(tool.DESCRIBE, TINY, {**self.LARGE, '描述方向': '用簡體中文寫'}), '头发：黑色短发')

    def test_what_is_said_twice_stays_once(self):
        words = '一位少年，黑色短髮，雙眼直視前方，目光平視正前方，白色長袖襯衫，襯衫領口敞開，藍色長褲，站在教室裡，雙手抱胸，窗外有樹，午後的陽光，黑板在後方。'

        def left(answer, words=words, **more):
            async def ask(system, request, **how):
                return answer, True
            with mock.patch.object(tool, 'ask', ask), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
                return tool.unrepeated(TINY, words, {**self.LARGE, **more})
        self.assertEqual(left('3｜4'), words.replace('雙眼直視前方，', ''))
        self.assertEqual(left('無'), words)
        self.assertEqual(left('5｜7'), words, 'each of them has a colour of its own')
        self.assertEqual(left('｜'.join(map(str, range(1, 13)))), words, 'a model that names all of them did not look')
        self.assertEqual(left('3｜4', 描述方向='最後一句固定寫「雙眼直視前方」').count('雙眼直視前方'), 1)
        self.assertEqual(left('1｜2', '一位少年，少年。'), '一位少年，少年。', 'a short one is not asked about')

    def test_a_plain_wall_is_told_of_once(self):
        """One description told seven times of the same wall."""
        said = ['一位少年', '米白色的牆面位於人物後方', '黑色短髮', '背景是單一的米白色牆面', '人物後方是大面積米黃色單色牆壁', '牆上掛著時鐘', '身上沒有任何裝飾', '白色襯衫', '整體光線均勻明亮', '光線柔和', '陽光從畫面左側照進來']
        self.assertEqual(tool.once_bare(said, set()), ['一位少年', '米白色的牆面位於人物後方', '黑色短髮', '牆上掛著時鐘', '身上沒有任何裝飾', '白色襯衫', '整體光線均勻明亮', '陽光從畫面左側照進來'])
        self.assertEqual(tool.once_bare(said, {*said}), said, 'the words of a person stay')
        self.assertEqual(tool.once_bare(['牆面平整沒有紋理', '背景是大面積的米白色', '單調的米白色背景'], set()), ['牆面平整沒有紋理', '背景是大面積的米白色'], 'its colour, and that it is a wall')
        self.assertEqual([tool.plain_ground(p) for p in ('白色上衣', '素面無花紋', '背景與地面交接處有踢腳板', 'a white wall', '室內的白牆')], [None] * 5)

    def test_who_does_what_is_no_repetition(self):
        """It took 一位女性, 正在做單手倒立 and 一隻手支撐全身重量 for the same, and the description told of nobody."""
        words = '一位體型修長的女性，正在做單手倒立，全身鏡頭，深色的眼睛，身體呈倒立狀態，僅靠一隻手支撐全身的重量，綠色的長袖上衣，灰色長褲，木質地板，米白色牆面，地板上有影子，木地板上有淡淡的影子。'

        def left(answer, lead):
            async def ask(system, request, **how):
                return answer, True
            with mock.patch.object(tool, 'ask', ask), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
                return tool.unrepeated(TINY, words, self.LARGE, lead)
        self.assertEqual(left('1｜2｜5｜6\n11｜12', 2), words.replace('地板上有影子，', ''))
        self.assertEqual(left('2｜6', 2), words, 'the beginning stays')
        self.assertEqual(left('5｜6', 2), words.replace('身體呈倒立狀態，', ''), 'two that the model finds alike')

    def test_a_hand_of_somebody_else_is_told_of_as_one(self):
        """The model wrote 兩隻手從畫面左側伸入 under the label 別人的手. Without the label the hands and their black sleeves would be those of the woman."""
        two, viewer = {'左': 0, '右': 0, '別人': {'左': 2, '右': 0}}, {'左': 0, '右': 1, '別人': {'左': 1, '右': 1}}
        self.assertEqual(tool.told('別人的手：兩隻手從畫面左側伸入，手臂穿著黑色長袖，布料厚實', seen=two), ['兩隻別人的手從畫面左側伸入', '別人的手臂穿著黑色長袖', '布料厚實'])
        for phrase, seen, now in (('畫面左側的手握著杯子', viewer, '畫面左側別人的手握著杯子'), ('畫面右側的手搭在手臂上', viewer, '畫面右側的手搭在手臂上'),
                                  ('兩隻手拉著圍巾', two, '兩隻別人的手拉著圍巾'), ('兩隻手拉著圍巾', viewer, '兩隻手拉著圍巾'), ('兩隻手插在口袋裡', two, '兩隻手插在口袋裡'),
                                  ('畫面左側的手臂自然下垂', two, '畫面左側的手臂自然下垂'), ('一雙別人的手', two, '一雙別人的手'), ('兩隻手拉著圍巾', None, '兩隻手拉著圍巾'),
                                  ('兩隻手拉著圍巾', {'左': 1, '右': 1}, '兩隻手拉著圍巾'),
                                  ('the hand on the left side of the picture holds a cup', viewer, "somebody else's hand on the left side of the picture holds a cup")):
            with self.subTest(phrase=phrase):
                self.assertEqual(tool.lent(phrase, seen), now)

    def test_a_phrase_that_leans_on_another_stays_with_it(self):
        """大片米白色的牆面 went as a repetition, and 佔據了畫面上方 was about the shirt then."""
        draft = '一位少年，黑色短髮。\n背景：大片米白色的牆面，佔據了畫面上方。\n地板上有影子，位於手掌下方。'
        words = '一位少年，黑色短髮，藍色襯衫，佔據了畫面上方，人物後方是米白色的牆面，木地板，位於手掌下方。'
        self.assertEqual(tool.phrases(tool.attached(words, [draft], set())), ['一位少年', '黑色短髮', '藍色襯衫', '人物後方是米白色的牆面', '佔據了畫面上方', '木地板'])
        self.assertIn('位於手掌下方', tool.attached(words, [draft], {'位於手掌下方'}), 'what the person wants stays')
        for fine in ('一位少年，位於畫面中央。', '大片米白色的牆面，佔據了畫面上方。'):  # One without a known place, and one in its place.
            self.assertEqual(tool.attached(fine, [draft], set()), fine)

    def test_a_phrase_says_what_it_is_about_without_its_label(self):
        """A description told 來自上方 of nothing, and 因面向牆壁而無法看見 of eyes that nobody can see."""
        for line, words in {'光線：來自上方，均勻明亮': ['光線來自上方', '均勻明亮'], '光線：柔和的日光': ['柔和的日光'], '光線：明亮均勻': ['光線明亮均勻'],
                            '背景：是大面積的米白色牆面': ['大面積的米白色牆面'], '背景：是否有窗看不出來': ['是否有窗看不出來'],
                            '眼睛：因背對畫面而完全不可見，被頭髮和背影遮擋': [], '表情：嘴巴和臉頰均不可見': [], '表情：因面向牆壁而無法看見五官神態': [],
                            '姿勢：背對鏡頭，頭髮被帽子蓋住': ['背對鏡頭', '頭髮被帽子蓋住'],
                            '畫面左側的手：握成堅硬的拳頭': ['畫面左側的手握成堅硬的拳頭'], '畫面左側的手：緊握拳頭放在胸前': ['畫面左側的手緊握拳頭放在胸前']}.items():
            with self.subTest(line=line):
                self.assertEqual(tool.told(line), words)

    def test_a_part_of_a_hand_stays_with_its_hand(self):
        lines = ['畫面左側的手：向前伸直，手指張開', '畫面右側的手：貼在胸前，手肘向內彎曲']
        self.assertEqual(tool.attached('一位少年，畫面左側的手向前伸直，手指張開，手肘向內彎曲，紅色外套。', lines, set()),
                         '一位少年，畫面左側的手向前伸直，手指張開，畫面右側的手肘向內彎曲，紅色外套。')
        self.assertEqual(tool.attached('一位少年，手指張開，紅色外套。', lines, set()), '一位少年，畫面左側的手指張開，紅色外套。')
        fine = '一位少年，畫面右側的手貼在胸前，手肘向內彎曲，手腕有錶。'
        self.assertEqual(tool.attached(fine, lines, set()), fine)

    def test_a_hand_is_in_the_air_or_on_the_ground(self):
        """One draft of three had the sides the wrong way round, and the description said both of the same hand."""
        for a, b, sure in (('畫面右側的手懸空', '畫面右側的手掌平貼在淺棕色木地板上', 2), ('畫面右側的手懸空', '畫面左側的手掌平貼在木地板上', 0), ('畫面左側的手懸空未碰地', '畫面左側的手懸浮在地板上方', 0),
                           ('畫面右側的手臂支撐身體', '畫面右側的手懸空', 2), ('畫面右側的腿懸空', '畫面右側的手撐在地上', 0), ('畫面左側的手握著杯子', '畫面左側的手貼在地上', 0)):
            with self.subTest(a=a, b=b):
                self.assertEqual((tool.exclude(a, b) > 1, tool.exclude(b, a) > 1), (sure > 1,) * 2)

    def test_a_phrase_inside_another_goes(self):
        async def ask(system, request, **how):
            return '無', True
        words = '一位女性，正在倒立，深色的眼睛，綠色的上衣是柔軟布料，是柔軟布料，灰色長褲，木質地板，手指張開，畫面左側的手指張開貼地，腰間有皺褶，領口寬鬆，銀色拉鍊。'
        with mock.patch.object(tool, 'ask', ask), mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
            self.assertEqual(tool.unrepeated(TINY, words, self.LARGE, 2), words.replace('，是柔軟布料', ''))

    def test_a_phrase_about_a_hand_names_the_hand(self):
        """Without the label, 插在口袋深處 is about nothing."""
        for line, words in {'畫面左側的手：向畫面左下方張開，手指放鬆': ['畫面左側的手向畫面左下方張開', '手指放鬆'],
                            '畫面右側的手：手掌平按在地板上': ['畫面右側的手掌平按在地板上'],
                            '畫面右側的手：握著杯子的把手': ['畫面右側的手握著杯子的把手'],
                            '畫面右側的手：五指張開': ['畫面右側的五指張開'],
                            '畫面右側的手：畫面右側的手拿著書': ['畫面右側的手拿著書'],
                            '別人的手：從畫面右側伸入，放在肩上': ['別人的手從畫面右側伸入', '放在肩上'],
                            '別人的手：一隻別人的手放在肩上': ['一隻別人的手放在肩上'],
                            '畫面左側的手：看不到': [], '畫面左側的手：無': [],
                            'Hand on the left: rests on the table': ['the hand on the left side of the picture rests on the table'],
                            'Hand on the left: fingers spread': ['fingers spread'],
                            "Somebody else's hand: reaches in from the right": ["somebody else's hand reaches in from the right"],
                            '手腳：畫面左側的手臂舉過頭': ['畫面左側的手臂舉過頭'], '人物：一位少年': ['一位少年']}.items():
            with self.subTest(line=line):
                self.assertEqual(tool.told(line), words)

    def test_what_belongs_to_somebody_else_leaves_the_description(self):
        seen, asked = {'左': 0, '右': 0, '別人': {'左': 1, '右': 0}}, []

        def told(answer):
            async def ask(system, request, **how):
                asked.append((system, request))
                return answer, True
            return mock.patch.object(tool, 'ask', ask)
        words = '一位少女，紅色圍巾，黑色長袖上衣，別人的手拉著圍巾，看著鏡頭。'
        with mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'large:35b'})):
            for answer, left in (('3，4', '一位少女，紅色圍巾，別人的手拉著圍巾，看著鏡頭。'), ('無', words), ('1，2，3，4，5', words), ('8', words), ('', words)):
                with self.subTest(answer=answer), told(answer):
                    self.assertEqual(tool.unmixed(TINY, words, seen, self.LARGE), left)
            self.assertIn('3. 黑色長袖上衣\n', asked[0][1])
            del asked[:]
            with told('3'):
                for fine in (None, {'左': 1, '右': 1}, {'左': 0, '右': 0, '不明': {'左': 1, '右': 0}}):
                    self.assertEqual(tool.unmixed(TINY, words, fine, self.LARGE), words)
                self.assertEqual(tool.unmixed(TINY, words, seen, {**self.LARGE, '略過的指示': ['認手']}), words)
            self.assertEqual(asked, [], 'no question when nobody else is there, or when the step is off')

    def test_chained_and_endless_phrases_are_put_right(self):
        self.assertEqual(tool.told('衣服：紫紅色圓領毛衣、毛衣表面有針織紋理、毛衣下擺寬鬆\n背景：藍天、草地、樹'), ['紫紅色圓領毛衣', '毛衣表面有針織紋理', '毛衣下擺寬鬆', '藍天、草地、樹'])
        self.assertEqual(tool.told('補充：' + '，'.join(f'{x}右側較暗' for x in ('杯身', '手指', '圍裙', '天空', '髮絲')) + '，杯緣反光'), ['杯身右側較暗', '手指右側較暗', '圍裙右側較暗', '杯緣反光'])

    def test_a_training_keeps_what_it_was_made_with(self):
        self.add('船.png', size=(1200, 900), words='一艘船')
        self.add('考.png', words='一隻貓')
        training.change(self.folder, {'考題': ['考.png'], '步數': 700})
        model = self.root / 'model.safetensors'
        model.write_bytes(b'weights')
        source = {'name': tool.CONFIG.unet, 'bytes': 7, 'sha256': 'abc', 'repo': 'owner/model', 'revision': 'main', 'path': 'files/model.safetensors'}
        (self.root / 'models.json').write_text(json.dumps({'models': [source]}), 'utf-8')
        with mock.patch.object(tool, 'ROOT', self.root), mock.patch.dict(sys.modules, {'comfyui_version': mock.Mock(__version__='0.49.0'), 'torch': mock.MagicMock(__version__='2.14')}):
            sys.modules['torch'].cuda.get_device_name.return_value = 'Card'
            made = json.loads(json.dumps(tool.recipe('我的', 2, self.folder, training.settings(self.folder), lambda kind, file: str(model)), ensure_ascii=False))
        self.assertEqual(made['圖片'], [{'檔名': '船.png', '描述': '一艘船', '訓練大小': [1216, 928], '只學主體': False}])
        self.assertEqual((made['考題'], made['訓練']['步數'], made['環境']['ComfyUI'], made['環境']['顯示卡']), (['考.png'], 700, '0.49.0', 'Card'))
        self.assertEqual(made['模型']['生圖'], {'檔名': tool.CONFIG.unet, 'bytes': 7, 'sha256': 'abc', '下載': 'https://huggingface.co/owner/model/resolve/main/files/model.safetensors'})
        self.assertEqual(made['寫描述'], {'描述模型': 'builtin', '檢查模型': 'builtin', '描述長度': 'usual', '描述方向': '', '自動修正': False, '必寫項目': ''})
        self.assertEqual(made['模型']['VAE'], {'檔名': tool.CONFIG.vae, 'bytes': 7}, 'a model that the catalog does not know')
        self.assertIn('我的-v2-700.safetensors', json.dumps(made['試畫的 ComfyUI 工作流'], ensure_ascii=False))
        self.assertNotIn(self.root.name, json.dumps(made), 'no path of this computer')

    def test_training_waits_for_the_words_of_every_picture(self):
        self.add()
        with self.assertRaisesRegex(SystemExit, 'a.png'):
            tool.run('我的', 'train')
        self.assertTrue(training.last('我的')['failed'])

    def test_a_training_is_tried_at_once_and_a_wish_to_stop_is_heard(self):
        self.add(words='一位學生')

        @contextmanager
        def card(api, task, uses):
            self.assertEqual((task, uses), ('train', {'model': 'NoctQ V4', 'use': '學畫風「我的」'}))
            yield 'held', 0

        def learn(name, folder, chosen, onward, held):
            self.assertEqual((onward, held), (False, 'held'))
            self.assertEqual(training.running()['step'], 'train')
            self.result('我的-v1-600')
            before = training.last('我的')
            self.assertEqual((before['phase'], before['curve']), ('ready', []))
            self.assertGreater(before['left'], before['after'], 'how long it will take is known from the start')
            tool.tell(1, 2, '正在訓練', left=60, phase='train', curve=[[1, .5]])
            self.assertEqual({k: training.last('我的')[k] for k in ('phase', 'curve', 'after')}, {'phase': 'train', 'curve': [[1, .5]], 'after': before['after']})
            self.assertEqual({k: training.last('我的')[k] for k in ('done', 'total', 'left', 'going')}, {'done': 1, 'total': 2, 'left': 60, 'going': True})
            if stop:
                (training.HOME / 'stop').touch()
                self.assertTrue(training.last('我的')['stopping'])
            tool.tell(2, 2, '正在訓練')

        drawn, leave = [], mock.Mock()

        def draw(prompt, look, lora, target, like):
            leave.assert_called_once_with()  # The trained model still on the card leaves no room for a picture.
            drawn.append(lora)
            now = training.last('我的')
            self.assertEqual((now['phase'], now['after']), ('try', 0))
            self.assertGreater(now['left'], 0)
            Image.new('RGB', (640, 480)).save(target)

        with mock.patch.multiple(tool, image_slot=card, release_memory=mock.Mock(), learn=learn, leave_card=leave, draw=draw):
            for stop, count, words in ((True, 0, '已停止'), (False, 8, '試畫好了')):
                tool.run('我的', 'train')
                self.assertEqual(len(drawn), count)
                self.assertIn(words, training.last('我的')['text'])
                self.assertIsNone(training.running())

    def test_a_missing_service_and_a_run_that_was_cut_off_say_so(self):
        self.add()
        with mock.patch.object(tool, 'ask', side_effect=OSError('refused')), self.assertRaisesRegex(SystemExit, '確認工作台已啟動'):
            tool.run('我的', 'describe')
        training.begin('我的', 'train', os.getpid())
        training.note(pid=4)  # Another program has this number now.
        self.assertIsNone(training.running())
        self.assertIn('中斷', training.last('我的')['text'])
        self.assertIsNone(training.last('別的'))
        for phase, kept, wanted in (('train', None, '請重新訓練。'), ('train', {'same': True}, '可以從存好的地方接著練。'), ('train', {'same': False}, '改過了，請重新訓練。'), ('try', None, '按「試畫比較」會接著畫。')):
            with self.subTest(phase=phase, kept=kept), mock.patch.object(training, 'rest', return_value=kept):
                training.note(phase=phase)
                self.assertTrue(training.last('我的')['text'].endswith(wanted))

    def test_two_runs_never_meet(self):
        self.add(words='一位學生')
        with mock.patch.object(training, 'running', return_value={'name': '別的', 'pid': 1}), self.assertRaisesRegex(SystemExit, '「別的」正在處理'):
            tool.run('我的', 'train')

    def test_the_end_of_a_run_never_comes_with_words_from_before_it(self):
        # The page stops asking when a run has ended, so it would show empty words until it is opened again.
        file, read, ended = self.add(), training.words_of, []

        def slow(path):  # The run writes its last words and ends right after this file was read.
            words = read(path)
            file.with_suffix('.txt').write_text('一位老師', 'utf-8')
            ended.append(True)
            return words

        with mock.patch.multiple(training, words_of=slow, last=lambda name: {'going': not ended}):
            first, second = training.detail('我的'), training.detail('我的')
        self.assertEqual((first['run']['going'], first['pictures'][0]['words']), (True, ''))
        self.assertEqual((second['run']['going'], second['pictures'][0]['words']), (False, '一位老師'))

    # ---------- the work of a night does not end because of one bad moment ----------
    def answers(self, *bad, refused=(), checked=True):
        """The model describes every picture but these. bad: (file, how often it fails), without a number always. Gives what was asked, in its order."""
        left, asked = {b if isinstance(b, str) else b[0]: math.inf if isinstance(b, str) else b[1] for b in bad}, []

        async def ask(system, request, **how):
            file = training.running()['text'].split()[1]
            if system == tool.JUDGE:
                if not checked:
                    raise tool.comfy_service.ComfyError('沒有回答。')
                return '1｜對\n2｜對', True
            asked.append(file)
            if left.get(file, 0) > 0:
                left[file] -= .5  # A question is asked in two ways before the picture counts as failed.
                raise tool.comfy_service.ComfyError('本機模型的回覆是空白的。')
            return ('抱歉，我無法描述這張圖片。' if file in refused else f'人物：一位少年，{file[0]}'), True
        self.enterContext(mock.patch.object(tool, 'ask', ask))
        return asked

    def night(self, count, **settings):
        """So many pictures, and a training that begins by itself. Gives [(what it learns from, whether it goes on)]."""
        for n in range(count):
            self.add(f'{n}.png')
        training.change(self.folder, {'寫完就訓練': True, **settings})
        trained = []

        def learn(name, folder, chosen, onward, held):
            trained.append(([p.name for p in training.taught(folder, training.settings(folder))], onward))
            self.result('我的-v1-600')
        self.enterContext(mock.patch.multiple(tool, learn=learn, image_slot=lambda *of: nullcontext((None, 0)), release_memory=mock.Mock(), attempt=lambda name: tool.TRIED))
        return trained

    def test_a_picture_without_an_answer_comes_again_when_the_others_are_done(self):
        trained, asked = self.night(10), self.answers(('2.png', 1))
        tool.run('我的', 'describe')
        self.assertEqual(asked, [f'{n}.png' for n in (0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 2)], 'at the end once more')
        self.assertEqual([len(files) for files, _ in trained], [10])
        run = training.last('我的')
        self.assertEqual((run['text'], run['tells'], run['failed']), (tool.TRIED, False, False), 'in the end nothing is missing, so nothing is told')

    def test_what_failed_twice_is_named_with_its_reason(self):
        self.night(10)
        training.change(self.folder, {'寫完就訓練': False})
        asked = self.answers('2.png')
        tool.run('我的', 'describe')
        self.assertEqual((asked.count('2.png'), len([p for p in training.pictures(self.folder) if training.words_of(p)])), (4, 9))
        run = training.last('我的')
        self.assertEqual((run['text'], run['tells'], run['failed']), ('這幾張沒有寫成功：2.png（本機模型的回覆是空白的）。按那張圖上的 ⋯ 可以再試一次。', True, False))
        # The person asks for it again during the next run, and then it works after all.
        (self.folder / '1.txt').unlink()
        failing, answer = [True], tool.ask

        async def later(system, request, **how):
            if training.running()['text'].split()[1] == '2.png' and not failing:
                return ('1｜對' if system == tool.JUDGE else '人物：一位老人'), True
            return await answer(system, request, **how)

        def wish(kind, file, why=''):
            real(kind, file, why)
            if why and failing:
                failing.clear()
                training.ask_for('describe', '2.png')
        real = tool.gave_up
        with mock.patch.multiple(tool, ask=later, gave_up=wish):
            tool.run('我的', 'describe')
        self.assertEqual((training.words_of(self.folder / '2.png'), training.last('我的')['tells']), ('一位老人。', False))

    def test_a_run_ends_only_when_not_a_single_picture_worked(self):
        self.night(5)
        asked, waited = self.answers(*[f'{n}.png' for n in range(5)]), []
        with mock.patch.multiple(tool, BREATH=10, LONGEST=160, pause=waited.append), self.assertRaisesRegex(SystemExit, '4.png 寫描述時沒有完成：本機模型的回覆是空白的'):
            tool.run('我的', 'describe')
        self.assertEqual((asked[::2], waited), ([f'{n}.png' for n in (*range(5), *range(5))], [10, 20, 40, 80, *[160] * 5]), 'every picture twice, and more and more time in between')
        self.assertTrue(training.last('我的')['failed'])
        self.assertFalse(training.take_up(), 'it ended, so nobody goes on with it')

    def test_a_service_that_comes_back_finds_every_picture_waiting(self):
        trained, tries = self.night(10), []

        async def ask(system, request, **how):
            if system == tool.JUDGE:
                return '1｜對', True
            tries.append(training.running()['text'].split()[1])
            if 4 < len(tries) <= 16:  # Six pictures in a row, and each of them is asked for in two ways.
                raise tool.comfy_service.ComfyError('Ollama 沒有完成這次回覆，請再試一次。')
            return '一位少年', True
        with mock.patch.object(tool, 'ask', ask):
            tool.run('我的', 'describe')
        self.assertEqual(([len(files) for files, _ in trained], training.last('我的')['text']), ([10], tool.TRIED))

    def test_many_bad_pictures_among_good_ones_do_not_hold_up_the_night(self):
        self.night(16)
        training.change(self.folder, {'寫完就訓練': False})
        self.answers(*[f'{n}.png' for n in range(0, 16, 2)])
        waited = []
        with mock.patch.multiple(tool, BREATH=10, LONGEST=160, pause=waited.append):
            tool.run('我的', 'describe')
        self.assertEqual((max(waited), training.last('我的')['failed'], len(training.state()['gave_up'])), (160, False, 8))

    def test_pictures_without_a_description_are_left_out(self):
        trained = self.night(10)
        self.add('考.png')
        training.change(self.folder, {'考題': ['考.png']})
        self.answers('2.png', refused=['5.png', '考.png'])
        tool.run('我的', 'describe')
        self.assertEqual(trained, [([f'{n}.png' for n in (0, 1, 3, 4, 6, 7, 8, 9)], False)])
        run = training.last('我的')
        self.assertEqual((run['text'], run['tells']), (tool.TRIED + '這幾張沒有可用的描述，這次沒有拿來訓練：2.png（本機模型的回覆是空白的）、5.png、考.png。', True))
        self.assertEqual([p for _, p in training.scenes(self.folder, training.settings(self.folder)) if p], [], 'nobody draws from the words of a refusal')
        self.assertEqual(training.next_step('我的'), 'try', 'a picture without words does not hold up what comes next')
        # The person writes one of them. The next training learns from it.
        time.sleep(.02)
        (self.folder / '2.txt').write_text('一位老人', 'utf-8')
        self.assertEqual(training.next_step('我的'), 'train')
        tool.run('我的', 'train')
        self.assertEqual([f for f in trained[1][0] if f in ('2.png', '5.png')], ['2.png', '5.png'])

    def test_a_person_looks_first_when_many_descriptions_are_missing(self):
        for count, bad, trains in ((15, 3, True), (15, 4, False), (6, 1, True), (5, 1, False)):
            with self.subTest(count=count, bad=bad):
                for file in self.folder.glob('*.*'):
                    if file.name != training.SETTINGS:
                        file.unlink()
                trained = self.night(count)
                training.leave(self.folder, words=[])
                self.answers(refused=[f'{n}.png' for n in range(bad)])
                if trains:
                    tool.run('我的', 'describe')
                else:
                    with self.assertRaisesRegex(SystemExit, '訓練還沒開始，這幾張的描述沒有寫成功：0.png'):
                        tool.run('我的', 'describe')
                    self.assertEqual((trained, training.settings(self.folder)['left']['words']), ([], []))
                    tool.run('我的', 'train')  # The person saw it and presses the button.
                self.assertEqual([len(files) for files, _ in trained], [count - bad if trains else count])
        # Without any description there is nothing to learn, however often somebody presses.
        for file in self.folder.glob('*.txt'):
            file.unlink()
        with self.assertRaisesRegex(SystemExit, '訓練還沒開始'):
            tool.run('我的', 'train')

    def test_a_person_who_starts_the_training_is_not_stopped_by_what_was_not_checked(self):
        trained = self.night(3)
        self.answers(refused=['0.png'], checked=False)
        with self.assertRaisesRegex(SystemExit, '訓練還沒開始'):
            tool.run('我的', 'describe')
        self.assertEqual(len(training.only_written(self.folder)), 2)
        tool.run('我的', 'train')
        self.assertEqual([files for files, _ in trained], [['0.png', '1.png', '2.png']], 'the page marked it, and the person wants it so')
        self.assertIn('這幾張的描述沒有檢查到，請自己看一下：1.png（沒有回答）、2.png（沒有回答）。', training.last('我的')['text'])

    def test_a_question_waits_for_the_card_and_says_why(self):
        self.add('a.png')
        seen, real = [], tool.pause

        async def ask(system, request, **how):
            if len(seen) < 3:
                raise tool.LeaseBusy('顯卡由「別的」環境使用中（生圖，已 20 秒）。這次沒有送出，請稍後再試。')
            return ('1｜對' if system == tool.JUDGE else '一位少年'), True

        def pause(seconds):
            seen.append(training.last('我的')['text'])
            real(seconds)
        with mock.patch.multiple(tool, ask=ask, pause=pause):
            tool.run('我的', 'describe')
        self.assertEqual(seen, [tool.WAITS + '顯卡由「別的」環境使用中（生圖，已 20 秒）。'] * 3)
        self.assertEqual((training.words_of(self.folder / 'a.png'), training.last('我的')['failed']), ('一位少年', False))
        # A stop is heard during the wait.
        seen.clear()
        threading.Timer(.3, (training.HOME / 'stop').touch).start()
        began = time.monotonic()
        with mock.patch.multiple(tool, LOOK_AGAIN=60, ask=mock.AsyncMock(side_effect=tool.GpuAdmissionError('滿了'))):
            tool.run('我的', 'describe', 'a.png')
        self.assertLess(time.monotonic() - began, 5)
        self.assertEqual((training.last('我的')['failed'], training.last('我的')['text'][:3], training.words_of(self.folder / 'a.png')), (False, '已停止', '一位少年'))

    def card(self, **how):
        """The real way to the card, with a line of its own and a memory that is made up."""
        lease = noctq_lease.Lease(self.root / 'lease', 'test')
        self.enterContext(mock.patch.multiple(noctq_gpu, LEASE=lease, admit_gpu=functools.partial(noctq_gpu.admit_gpu, **{'threshold': 0, 'leftovers': lambda: None, **how}), release_memory=mock.Mock(), used_vram_mib=lambda quiet=False: 0))
        self.enterContext(mock.patch.object(tool, 'release_memory', mock.Mock()))
        return lease

    def test_the_page_says_who_uses_the_card(self):
        self.card()
        other = noctq_lease.Lease(self.root / 'lease', '別的').acquire('image')
        training.begin('我的', 'train', os.getpid())
        training.note(text='正在做事')
        inside, texts = [], []

        def works():
            tool.patient(on_card)

        def on_card():
            with noctq_gpu.image_slot(tool.comfy_service.api, 'train'):
                time.sleep(2)
                inside.append(training.state()['text'])
                inside.append(training.state()['waiting'])
        with mock.patch.object(tool.comfy_service, 'api', return_value={'queue_running': [], 'queue_pending': []}):
            thread = threading.Thread(target=works)
            thread.start()
            deadline = time.monotonic() + 10
            while time.monotonic() < deadline and '別的' not in (texts or [''])[-1]:
                texts.append(training.state()['text'])
                time.sleep(.05)
            self.assertEqual((inside, training.running()['waiting']), ([], True), 'and other programs learn that it does not use the card')
            other._lease.release(other)
            thread.join(10)
        self.assertRegex(texts[-1], '^' + tool.WAITS + '顯卡由「別的」環境使用中（生圖')
        self.assertEqual((inside, training.state()['text'], training.state()['waiting']), (['正在做事', False], '正在做事', False), 'with the card it says again what is being done')

    def test_a_training_does_not_need_comfyui(self):
        self.card()
        self.add(words='一位少年')
        training.change(self.folder, {'試畫': ['一']})
        real = tool.pause

        def learn(name, folder, chosen, onward, held):
            learned.append(time.monotonic() - began)
            self.result('我的-v1-600')

        def pause(seconds):
            now = training.state()
            texts.append((now['phase'], now['text'], now['waiting']))
            if now['phase'] == 'try':  # A trial picture needs it. It waits on, until a stop.
                (training.HOME / 'stop').touch()
            real(seconds)
        # One that is closed holds no memory, so the training begins at once. One that does not answer gets a while.
        for trouble, phases in ((ConnectionRefusedError, ['try']), (TimeoutError, ['ready', 'try'])):
            learned, texts = [], []
            with self.subTest(trouble=trouble), mock.patch.object(tool.comfy_service, 'api', side_effect=trouble), mock.patch.multiple(tool, LOOK_AGAIN=.1, GONE=.35, learn=learn, pause=pause):
                began = time.monotonic()
                tool.run('我的', 'train')
                self.assertEqual((len(learned), list(dict.fromkeys(phase for phase, _, _ in texts))), (1, phases))
                self.assertGreater(learned[0], .3 if 'ready' in phases else 0)
                self.assertEqual({(why[:len(tool.WAITS) + 11], waiting) for _, why, waiting in texts}, {(tool.WAITS + '連不上 ComfyUI', True)})
                self.assertEqual(training.last('我的')['text'][:3], '已停止')

    def test_what_a_run_says_after_the_wait_stays(self):
        training.begin('我的', 'train', os.getpid())
        training.note(text='等顯示卡空下來')
        with tool.explained('等顯示卡空下來'):
            noctq_lease.notify.get()('顯卡由「別的」環境使用中。')
            self.assertEqual((training.state()['text'], training.state()['waiting']), (tool.WAITS + '顯卡由「別的」環境使用中。', True))
            training.note(text='正在載入模型，大約 1 分鐘')
            time.sleep(1.8)
            self.assertEqual((training.state()['text'], training.state()['waiting']), ('正在載入模型，大約 1 分鐘', False))
        self.assertEqual(training.state()['text'], '正在載入模型，大約 1 分鐘')

    def test_the_model_of_a_run_stays_only_when_the_workbench_can_look_after_it(self):
        lease, big = noctq_lease.Lease(self.root / 'lease', 'test'), 'big:35b'
        for name, seconds, there, stopped in ((big, 60, True, False), (big, 60, False, False), (big, 60, True, True), (big, 0, True, False), ('other', 60, True, False)):
            stays = (name, seconds, there, stopped) == (big, 60, True, False)
            with self.subTest(name=name, seconds=seconds, there=there, stopped=stopped), mock.patch.multiple(training, LEASE=lease, CONFIG=mock.Mock(keep_model_seconds=seconds, large={'ollama': big})), \
                    mock.patch.multiple(noctq_ollama, there=lambda model: there, unload=mock.DEFAULT) as engine:
                if stopped:  # In the last moment, when the run did not hear it any more.
                    (training.HOME / 'stop').touch()
                self.assertEqual((training.adopt(name), lease.kept('model'), engine['unload'].called), (stays, big if stays else None, there is False or stopped))
                (training.HOME / 'stop').unlink(missing_ok=True)
                lease.cool()
                self.assertEqual(lease.describe()['state'], 'free')
        with mock.patch.object(tool, 'CONFIG', mock.Mock(board_addr=f'127.0.0.1:{free_port()}')):
            tool.hand_over('我的', big)
        tool.LEASE.cool.assert_called_once_with()  # Nobody is there, so the run gives the card back by itself.

    def test_the_model_leaves_also_when_the_log_takes_no_more_words(self):
        self.add()
        end = tool.READY

        async def answer(*a, **k):
            return '一位少年', True

        def full(*words):
            if words[0] in end.values():
                raise OSError(28, 'No space left on device')
        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'say', full), mock.patch.object(tool.LEASE, 'kept', return_value='big:35b'), mock.patch.object(tool, 'hand_over') as over:
            self.assertRaises(OSError, tool.run, '我的', 'describe', 'a.png')
        over.assert_called_once_with('我的', 'big:35b')
        self.assertTrue(training.state()['ended'])

    def test_a_model_is_not_taken_over_at_the_cost_of_others(self):
        """Somebody was quicker than the workbench at the end of a run. The run has unloaded its model for them, so there is nothing to wait for."""
        lease, big, gone = noctq_lease.Lease(self.root / 'lease', 'test'), 'big:35b', []

        def adopted():
            answers = []
            work = threading.Thread(target=lambda: answers.append(training.adopt(big)), daemon=True)
            work.start()
            work.join(3)
            return answers
        with mock.patch.multiple(training, LEASE=lease, CONFIG=mock.Mock(keep_model_seconds=60, large={'ollama': big})), mock.patch.multiple(noctq_ollama, there=lambda model: False, unload=mock.DEFAULT) as engine:
            for task, model in (('talk', big), ('chat', 'other'), ('image', None)):
                with self.subTest(task=task, state='kept'):
                    with lease.hold(task) as held:
                        held.keep(60, lambda: gone.append(task), model)
                    self.assertEqual((adopted(), lease.kept(), gone), ([False], task, []), 'what others keep stays')
                    lease.cool()
                    gone.clear()
            for task in ('talk', 'train', 'image'):
                with self.subTest(task=task, state='busy'), lease.hold(task):
                    self.assertEqual((adopted(), lease.describe()['waiting']), ([False], []), 'nobody stands in the line for a model that is gone')
            self.assertFalse(engine['unload'].called)

    def test_a_language_model_that_is_away_is_waited_for(self):
        """Both engines: the question was never asked, so it may be asked again."""
        for engine in (noctq_ollama, noctq_basalt):
            with self.subTest(engine=engine.__name__), mock.patch.multiple(engine, CONFIG=mock.Mock(ollama_exe=None, basalt_exe=None), **{'healthy' if engine is noctq_ollama else 'health': mock.AsyncMock(return_value=None)}), \
                    mock.patch.object(noctq_basalt, 'settings', dict), self.assertRaises(tool.Away):
                asyncio.run(engine.ensure(None))
        with mock.patch.object(noctq_basalt, 'settings', dict), mock.patch.multiple(noctq_basalt, health=mock.AsyncMock(return_value=True), ours=lambda: None), self.assertRaises(tool.Away):
            asyncio.run(noctq_basalt.ensure(None))  # The port belongs to somebody else.

    def test_a_stop_during_the_look_at_the_memory_is_a_stop(self):
        self.add(words='一位少年')
        self.card(threshold=1000, wait_seconds=60, read_gpu=lambda: 9000)
        with mock.patch.object(tool.comfy_service, 'api', return_value={'queue_running': [], 'queue_pending': []}):
            threading.Timer(.5, (training.HOME / 'stop').touch).start()
            began = time.monotonic()
            tool.run('我的', 'train')
        self.assertLess(time.monotonic() - began, 5)
        self.assertEqual((training.last('我的')['text'][:3], training.last('我的')['failed']), ('已停止', False))

    def test_a_cutout_that_does_not_work_costs_only_itself(self):
        trained, cut = self.night(3, 去背=True, 寫完就訓練=False), []
        for n in range(3):
            (self.folder / f'{n}.txt').write_text('一位少年', 'utf-8')

        def edit(request):
            cut.append(training.running()['text'].split()[1])
            if cut[-1] == '1.png':
                raise tool.comfy_service.ComfyError('去背沒有產生圖片。')
            Image.new('RGBA', (64, 64), (1, 2, 3, 255)).save(self.root / 'made.png')
            return {'image_path': str(self.root / 'made.png')}
        self.enterContext(mock.patch.multiple(tool, edit=edit, INBOX=self.root / 'references'))
        tool.run('我的', 'train')
        self.assertEqual((cut, [len(files) for files, _ in trained]), (['0.png', '1.png', '2.png', '1.png'], [3]))
        self.assertEqual(training.last('我的')['text'], tool.TRIED + '這幾張沒有去背成功，整張都拿來學了：1.png（去背沒有產生圖片）。')
        self.assertEqual((training.settings(self.folder)['left']['cut'], training.next_step('我的')), (['1.png'], 'try'))
        # The same training that goes on learns the same, also when the cutout would work now. A new one tries again.
        chosen = training.settings(self.folder)
        for file in (training.REST, training.RESTING):
            training.put(self.folder / file, json.dumps({'step': 25, 'steps': 600, 'mark': training.mark_of(self.folder, chosen)}))
        cut.clear()
        tool.run('我的', 'train', training.ONWARD)
        self.assertEqual((cut, trained[1][1]), ([], True))
        self.assertIn('1.png（去背沒有產生圖片）', training.last('我的')['text'], 'it is still named')
        tool.run('我的', 'train')
        self.assertEqual(cut, ['1.png', '1.png'])

    def broken_off(self, **more):
        """A training that was cut off after 30 of 60 steps, with a copy of step 25."""
        chosen = training.settings(self.folder)
        mark = training.mark_of(self.folder, chosen)
        training.put(self.folder / training.REST, 'x')
        training.put(self.folder / training.RESTING, json.dumps({'step': 25, 'steps': 60, 'mark': mark}))
        (training.HOME / 'run.json').unlink(missing_ok=True)
        training.begin('我的', 'train', os.getpid())
        training.note(**{'whole': True, 'phase': 'train', 'done': 30, 'total': 60, 'mark': mark, 'pid': 4, **more})  # Another program has this number.

    def taken(self, before=lambda: None, **more):
        """(what is started for a run that was cut off, its files, the count), or how it is left to the person."""
        self.broken_off(**more)
        before()
        with mock.patch.object(training, 'start') as start:
            went = training.take_up()
        self.assertEqual(went, start.called)
        return (start.call_args.args[1:], start.call_args.kwargs['again']) if went else training.state()['text'] if training.state()['ended'] else None

    def test_a_training_is_taken_up_unless_the_person_has_a_word_in_it(self):
        self.add(words='一位少年')
        taken = self.taken

        def copy(step=25, mark=None):
            training.put(self.folder / training.RESTING, json.dumps({'step': step, 'steps': 60, 'mark': mark or training.state()['mark']}))
        # One picture with words, and the step of the copy.
        self.assertEqual(taken(), (('train', '+'), [26, 1]))
        self.assertEqual(taken(again=[26, 1]), (('train', '+'), [26, 2]))
        self.assertRegex(taken(again=[26, 3]), '同一個地方中斷了 3 次')
        self.assertTrue(training.last('我的')['failed'])
        self.assertEqual(taken(lambda: copy(50), again=[26, 3]), (('train', '+'), [51, 1]), 'with a newer copy it begins to count anew')
        self.assertEqual(taken((self.folder / training.RESTING).unlink), (('train',), [1, 1]), 'without a copy from the beginning')
        self.assertEqual(taken(lambda: copy(mark='of an older training')), (('train',), [26, 1]))
        self.assertIsNone(taken((training.HOME / 'stop').touch), 'after a stop')
        self.assertIsNone(taken(pid=os.getpid()), 'it still goes on')
        self.assertIsNone(taken(lambda: os.utime(training.HOME / 'run.json', (1, 1))), 'long ago')
        self.assertIsNone(taken(whole=False), 'a single picture is asked for by somebody who is there')
        self.assertEqual(taken(ended=True, text='做完了'), '做完了')
        self.assertRegex(taken(lambda: (self.folder / 'a.txt').write_text('一位老人', 'utf-8')), '改過了，所以沒有自己接著練')

    def test_every_step_of_a_night_is_taken_up(self):
        self.add(words='一位少年')
        for more, wanted in (({'step': 'describe', 'phase': None}, ('describe',)), ({'step': 'describe', 'phase': None, 'old': ['a.png']}, ('describe', '*')), ({'step': 'cut', 'phase': None}, ('cut',)),
                             ({'step': 'check', 'phase': None}, ('check',)), ({'step': 'try', 'phase': 'try'}, ('try',)), ({'phase': 'try', 'done': 3}, ('try',)), ({'done': 60}, ('try',)),
                             ({'phase': None}, ('train',)), ({'phase': None, 'alone': True}, ('describe',)), ({'phase': 'ready'}, ('train', '+'))):
            with self.subTest(more):
                self.assertEqual(self.taken(**more)[0], wanted)

    def test_a_training_that_was_done_is_not_called_unfinished(self):
        self.add(words='一位少年')
        self.result('我的-v1-60')
        for more in ({'done': 60}, {'phase': 'try', 'done': 0, 'total': 0}):
            with self.subTest(more):
                self.broken_off(**more)
                self.assertEqual(training.last('我的')['text'], '上次沒有做完就中斷了。訓練已經做完，只差試畫。按「試畫比較」會接著畫。')
        self.assertEqual(training.next_step('我的'), 'try')
        training.leave(self.folder, words=['a.png'], cut=[])
        training.begin('我的', 'try', os.getpid(), again=[1, 1])
        with mock.patch.object(tool, 'attempt', lambda name: tool.TRIED):
            tool.run('我的', 'try')
        self.assertEqual(training.last('我的')['text'], tool.TRIED + '這幾張沒有可用的描述，這次沒有拿來訓練：a.png。', 'the end of the training is told then')

    def test_a_training_that_fails_goes_on_by_itself(self):
        self.add(words='一位少年')
        trained = self.night(1, 寫完就訓練=False)
        with mock.patch.object(tool, 'learn', side_effect=RuntimeError('CUDA error')), mock.patch.object(tool.traceback, 'print_exc') as told:
            with mock.patch.object(training, 'start') as start, self.assertRaises(SystemExit):
                start.side_effect = lambda *of, **how: told.assert_called_once_with()  # The log has it before the next process writes there.
                tool.run('我的', 'train')
            start.assert_called_once_with('我的', 'train', again=[1, 1], phase='ready')
            # Without memory for a new process it is left to the workbench.
            with mock.patch.object(training.subprocess, 'Popen', side_effect=OSError(1455, 'The paging file is too small')), self.assertRaises(SystemExit):
                tool.run('我的', 'train')
            self.assertFalse(training.state()['ended'])
            training.note(pid=4)
            with mock.patch.object(training, 'start') as start:
                self.assertTrue(training.take_up())
            training.note(pid=os.getpid(), again=[1, 3], phase='ready')
            with mock.patch.object(training, 'begin'), self.assertRaisesRegex(SystemExit, 'CUDA error'):
                tool.run('我的', 'train')
        self.assertEqual((training.state()['ended'], training.last('我的')['text']), (True, '沒有完成：CUDA error'), 'after the third time it says so')
        with mock.patch.object(tool, 'learn', side_effect=SystemExit('訓練發散了。')), mock.patch.object(training, 'start') as start, self.assertRaises(SystemExit):
            tool.run('我的', 'train')
        start.assert_not_called()  # It would go wrong again.
        # Nobody gave the card back for hours. Another process would wait as long.
        with mock.patch.object(tool, 'learn', side_effect=tool.GpuAdmissionError('滿了')), mock.patch.object(tool, 'PATIENCE', 0), mock.patch.object(training, 'start') as start, self.assertRaisesRegex(SystemExit, '滿了'):
            tool.run('我的', 'train')
        start.assert_not_called()
        self.assertEqual(trained, [])

    def processes(self, *plan):
        """The real program for every process, with steps that need no card."""
        (self.folder / 'plan.json').write_text(json.dumps(plan), 'utf-8')
        self.enterContext(mock.patch.object(training, 'TOOL', Path(__file__).with_name('fake_training.py')))
        self.enterContext(mock.patch.dict(os.environ, NOCTQ_TEST_HOME=str(training.HOME)))

        def until(what):
            deadline = time.monotonic() + 40
            while time.monotonic() < deadline:
                if what(training.state()):
                    return training.state()
                time.sleep(.05)
            self.fail(f'{training.state()}\n' + (self.folder / training.LOG).read_text('utf-8', 'replace'))

        def seen():
            return [json.loads(line) for line in (self.folder / 'seen.jsonl').read_text('utf-8').splitlines()]

        def gone(now):  # They hold the log until they are gone, and on a busy computer a moment longer.
            try:
                if any(noctq_lease.process_key(s['pid']) for s in seen()):
                    return False
                (self.folder / training.LOG).unlink(missing_ok=True)
                return True
            except PermissionError:
                return False
        self.addCleanup(until, gone)
        return until, seen

    def test_a_training_goes_on_in_a_new_process_while_the_old_one_is_still_there(self):
        self.add(words='一位少年')
        until, seen = self.processes('raise', 'go on')
        first = training.start('我的', 'train')
        end = until(lambda now: now.get('ended'))
        self.assertEqual([(s['first'], s['before']) for s in seen()], [(1, False), (26, True)], 'the old process was there when the new one began at the copy')
        self.assertEqual((end['failed'], end['again'], end['text'], end['pid']), (False, [26, 1], tool.TRIED, seen()[1]['pid']))
        self.assertEqual((training.next_step('我的'), training.rest(self.folder, training.settings(self.folder))), ('try', None))
        self.assertIn('the device was lost', (self.folder / training.LOG).read_text('utf-8', 'replace'))
        self.assertEqual(first.wait(20), 1)

    def test_a_training_whose_process_was_killed_goes_on(self):
        self.add(words='一位少年')
        until, seen = self.processes('hang', 'go on')
        first = training.start('我的', 'train')
        until(lambda now: now.get('done') == 29)
        self.assertFalse(training.take_up(), 'it is still there')
        first.kill()
        first.wait()
        self.assertIsNone(training.running())
        self.assertTrue(training.take_up())
        end = until(lambda now: now.get('ended'))
        self.assertEqual(([s['first'] for s in seen()], end['failed'], end['text']), ([1, 26], False, tool.TRIED))

    @unittest.skipUnless(sys.platform == 'win32', 'needs Windows')
    def test_the_workbench_is_restarted_beside_a_training(self):
        self.add(words='一位少年')
        until, _ = self.processes('hang')
        source, place = Path(__file__).resolve().parents[1], self.root / '程式 a'
        for name in ('app', 'board_ui', 'comfy_nodes', 'tools'):
            shutil.copytree(source / name, place / name, ignore=shutil.ignore_patterns('__pycache__'))
        for script in source.glob('*.ps1'):
            shutil.copy(script, place)
        (place / 'comfy').mkdir()
        (place / 'comfy/main.py').write_text(f"import runpy, sys\nsys.argv = ['', sys.argv[sys.argv.index('--port') + 1], {str(place / 'comfy')!r}]\n"
                                             f"runpy.run_path({str(source / 'tests/fake_comfy.py')!r}, run_name='__main__')\n", 'utf-8')
        board, comfy, ollama, basalt = (free_port() for _ in range(4))
        (place / 'noctq.local.json').write_text(json.dumps(alone.own_ports({
            'python': sys.executable, 'board_port': board, 'comfy_url': f'http://127.0.0.1:{comfy}', 'comfy_dir': 'comfy', 'data_dir': str(self.root), 'gpu_lease_dir': str(self.root / 'lease'),
            'gpu_admission_mib': 0, 'ollama_url': f'http://127.0.0.1:{ollama}', 'ollama_autostart': False, 'other_ollama_url': '', 'basalt_url': f'http://127.0.0.1:{basalt}', 'vision_model': ''})), 'utf-8')
        env, said = {**os.environ, 'NOCTQ_CONFIG': str(place / 'noctq.local.json')}, self.root / 'said.txt'

        def script(name, *words):
            with said.open('wb') as out:  # Not a pipe, because the services would keep it open.
                code = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', str(place / name), *words], env=env, stdout=out, stderr=out, timeout=120).returncode
            return code, said.read_text('utf-8', 'replace')

        def asked(path):
            with _open(f'http://127.0.0.1:{board}{path}', timeout=20) as reply:
                return json.load(reply)
        run = training.start('我的', 'train')
        self.addCleanup(run.wait)
        self.addCleanup(run.kill)
        until(lambda now: now.get('done') == 29)
        self.addCleanup(script, 'Restart-NoctQ.ps1', '-Stop', '-Force')
        code, told = script('Start-NoctQ.ps1', '-NoBrowser')
        self.assertEqual(code, 0, told)
        before = asked('/health')
        self.assertEqual([before[k] for k in ('busy', 'working', 'training')], [True, False, 'train'])
        code, told = script('Restart-NoctQ.ps1')
        self.assertEqual(code, 0, told)
        after = asked('/health')
        self.assertNotEqual(after['pid'], before['pid'], 'another workbench')
        self.assertIsNone(run.poll(), 'and the same training')
        self.assertEqual((training.running()['pid'], asked('/api/training')['running'], after['training']), (run.pid, '我的', 'train'))
        code, told = script('Restart-NoctQ.ps1', '-Stop')
        self.assertEqual((code, 'Nothing was stopped' in told), (1, True), told)
        training.note(trying=25)  # Now it draws with ComfyUI what it just kept, and then it goes on.
        self.assertEqual([asked('/health')[k] for k in ('working', 'training')], [False, 'try'])
        code, told = script('Restart-NoctQ.ps1')
        self.assertEqual((code, 'Nothing was stopped' in told, asked('/health')['pid']), (1, True, after['pid']), told)
        training.note(trying=None)
        self.assertEqual(asked('/health')['training'], 'train')
        training.note(phase='try')  # The training is over, and it draws the rest.
        code, told = script('Restart-NoctQ.ps1')
        self.assertEqual((code, 'Nothing was stopped' in told, asked('/health')['pid']), (1, True, after['pid']), told)

    def test_a_night_that_was_cut_off_does_not_train_with_the_old_words(self):
        for n in range(6):
            self.add(f'{n}.png', words=f'舊的描述{n}')
        training.change(self.folder, {'寫完就訓練': True})
        until, seen = self.processes('hang at 3.png', 'go on')
        first = training.start('我的', 'describe', training.ALL)
        until(lambda now: '3.png' in str(now.get('text')))
        first.kill()
        first.wait()
        self.assertEqual(training.last('我的')['text'], '上次沒有做完就中斷了。還有 3 張是原來的描述。')
        self.assertTrue(training.take_up())
        end = until(lambda now: now.get('ended'))
        pids = list(dict.fromkeys(s['pid'] for s in seen()))
        self.assertEqual([s['first'] for s in seen()], ['0.png', '3.png', 1], 'the second one goes on with the rest, and then trains')
        self.assertEqual([training.words_of(p) for p in training.pictures(self.folder)], [f'一位新的少年，坐著{pids[n > 2]}。' for n in range(6)], 'every description is new, and none was written twice')
        self.assertEqual((end['step'], end['failed'], end['text'], end['old']), ('train', False, tool.TRIED, []))

    def test_a_run_that_was_cut_off_before_its_first_word_is_taken_up(self):
        real = training.subprocess.Popen

        def killed(*of, **how):
            made = real(*of, **how)
            made.kill()
            made.wait()
            return made
        until, seen = self.processes('go on', 'go on')
        for popen in (killed, real):
            for n in range(2):
                self.add(f'{n}.png', words=f'舊的描述{n}')
            training.note(name='我的', ended=True, onward=True, gave_up=[['describe', '0.png', '上次的原因']], odd=['0.png'])  # The run before this one.
            with self.subTest(popen=popen), mock.patch.object(training.subprocess, 'Popen', popen):
                first = training.start('我的', 'describe', training.ALL)
                first.kill()
                first.wait()
            self.assertIsNone(training.running())
            self.assertEqual((training.last('我的')['going'], training.last('我的')['text']), (False, '上次沒有做完就中斷了。還有 2 張是原來的描述。'))
            self.assertTrue(training.take_up())
            end = until(lambda now: now.get('ended'))
            self.assertEqual((end['failed'], end['odd'], [training.words_of(p)[:5] for p in training.pictures(self.folder)]), (False, [], ['一位新的少'] * 2))
        with mock.patch.object(training.subprocess, 'Popen', killed):
            training.start('我的', 'describe', '0.png')
        self.assertEqual((training.last('我的')['going'], training.last('我的')['text'], training.take_up()), (False, '上次沒有做完就中斷了。再按一次會接著做。', False), 'one picture is asked for by somebody who is there')

    def test_a_training_that_was_to_go_on_never_begins_anew(self):
        self.add(words='一位少年')
        for files, same, wanted in (((), True, ('train',)), ((training.ONWARD,), True, ('train', '+')), ((training.ONWARD,), False, None)):
            self.broken_off()
            if not same:
                training.put(self.folder / training.RESTING, json.dumps({'step': 25, 'steps': 60, 'mark': 'older'}))
            with self.subTest(files=files, same=same), mock.patch.object(training, 'process_key', return_value=None):
                with mock.patch.object(training.subprocess, 'Popen', return_value=mock.Mock(pid=4)):
                    training.start('我的', 'train', *files)
                with mock.patch.object(training, 'start') as start:
                    self.assertEqual(training.take_up(), wanted is not None)
                if wanted:
                    self.assertEqual(start.call_args.args[1:], wanted)
                else:
                    self.assertRegex(training.last('我的')['text'], '請重新訓練')

    def test_a_stop_tells_how_many_descriptions_are_the_old_ones(self):
        for n in range(3):
            self.add(f'{n}.png', words='舊的')
        asked = self.answers()
        with mock.patch.object(tool, 'compare', side_effect=[None, tool.Stopped]):
            tool.run('我的', 'describe', training.ALL)
        self.assertEqual(asked, ['0.png', '1.png'])
        self.assertTrue(training.last('我的')['text'].startswith('已停止。做好的部分都留著。還有 1 張是原來的描述。'), training.last('我的')['text'])
        asked.clear()
        tool.run('我的', 'describe', training.ALL)
        self.assertEqual(asked, ['0.png', '1.png', '2.png'], 'a person who presses it again wants all of them')

    def test_a_description_that_another_program_reads_ends_nothing(self):
        trained = self.night(6)
        for n in range(3):
            (self.folder / f'{n}.txt').write_text('一位少年', 'utf-8')
        self.answers()
        held = (self.folder / '1.txt').open('r+b')
        msvcrt.locking(held.fileno(), msvcrt.LK_NBLCK, 20)

        def let_go():
            held.seek(0)
            msvcrt.locking(held.fileno(), msvcrt.LK_UNLCK, 20)
            held.close()
        with self.assertRaises(PermissionError):
            (self.folder / '1.txt').read_bytes()
        threading.Timer(.6, let_go).start()
        tool.run('我的', 'describe')
        self.assertEqual(([len(files) for files, _ in trained], training.last('我的')['failed']), ([6], False))

    def test_a_picture_that_nobody_can_read_is_left_out_and_named(self):
        trained = self.night(8)
        (self.folder / '1.png').write_bytes(b'this is no picture')
        whole = (self.folder / '2.png').read_bytes()
        for name in ('2.png', '3.png'):
            (self.folder / name).write_bytes(whole[:len(whole) // 2])  # Its header is fine.
        (self.folder / '3.txt').write_text('一位少年', 'utf-8')  # Nobody asks about this one before the training.
        for n in range(8, 16):
            self.add(f'{n}.png')
        asked = self.answers()
        self.assertEqual([p['file'] for p in training.detail('我的')['pictures'] if p['size'] == (1, 1)], ['1.png'], 'the page shows it, so that it can be taken out')
        tool.run('我的', 'describe')
        self.assertEqual([file for file in asked if file in ('1.png', '2.png', '3.png')], [])
        self.assertEqual([sorted(files) for files, _ in trained], [sorted(f'{n}.png' for n in range(16) if n not in (1, 2, 3))])
        self.assertEqual(training.last('我的')['text'], tool.TRIED + '這幾張沒有可用的描述，這次沒有拿來訓練：1.png（這張圖讀不出來）、2.png（這張圖讀不出來）、3.png（這張圖讀不出來）。')

    def test_a_picture_that_was_left_out_stays_out_in_the_next_process(self):
        self.night(6)
        self.answers(refused=['4.png'])
        with mock.patch.object(tool, 'learn', side_effect=RuntimeError('CUDA error')), mock.patch.object(tool.traceback, 'print_exc'), mock.patch.object(training, 'start') as start, self.assertRaises(SystemExit):
            tool.run('我的', 'describe')
        start.assert_called_once()
        self.assertEqual(json.loads((self.folder / training.LEFT).read_text('utf-8')), {'words': ['4.png'], 'cut': []})
        self.assertNotIn('4.png', (self.folder / training.SETTINGS).read_text('utf-8'), 'the page writes that file too')
        # The next process begins from the first step, and from a copy.
        for files in ((), (training.ONWARD,)):
            with self.subTest(files=files):
                if files:
                    chosen = training.settings(self.folder)
                    for file in (training.REST, training.RESTING):
                        training.put(self.folder / file, json.dumps({'step': 25, 'steps': 600, 'mark': training.mark_of(self.folder, chosen)}))
                training.note(pid=4)
                training.begin('我的', 'train', os.getpid(), again=[1, 1], phase='ready')
                learned = []
                with mock.patch.object(tool, 'learn', lambda name, folder, chosen, onward, held: learned.append([p.name for p in training.taught(folder, chosen)])):
                    tool.run('我的', 'train', *files)
                self.assertEqual(learned, [[f'{n}.png' for n in range(6) if n != 4]])
                self.assertIn('這次沒有拿來訓練：4.png。', training.last('我的')['text'])

    def test_a_run_waits_for_hours_and_then_ends(self):
        self.add('a.png'), self.add('b.png')
        now, slept = [0.], []

        def pause(seconds):
            slept.append(training.state()['waiting'])
            now[0] += 600
        clock = types.SimpleNamespace(monotonic=lambda: now[0], time=time.time, sleep=time.sleep, strftime=time.strftime)
        # Ollama is gone. The question waits, and the next picture does not wait as long again.
        with mock.patch.multiple(tool, pause=pause, time=clock, ask=mock.AsyncMock(side_effect=tool.Away('Ollama 沒有啟動。'))), self.assertRaisesRegex(SystemExit, 'a.png 寫描述時沒有完成：Ollama 沒有啟動'):
            tool.run('我的', 'describe')
        self.assertEqual((len(slept), {*slept}, training.last('我的')['failed']), (48, {True}, True), 'eight hours')
        # Whoever holds the card gives it back in the end. That wait has no limit.
        slept.clear()
        busy = [tool.LeaseBusy('顯卡使用中。')] * 100 + [tool.GpuAdmissionError('滿了')] * 40
        with mock.patch.multiple(tool, pause=pause, time=clock, ask=mock.AsyncMock(side_effect=[*busy, *[('一位少年', True), ('1｜對', True)] * 2])):
            tool.run('我的', 'describe')
        self.assertEqual((len(slept), training.last('我的')['failed']), (140, False))

    def test_a_trial_picture_that_fails_costs_only_itself(self):
        self.add(words='一位少年')
        training.change(self.folder, {'試畫': ['一', '二', '三', '四']})
        self.result('我的-v1-300', '我的-v1-600')
        drawn, bad = [], []

        def draw(prompt, look, lora, target, like):
            drawn.append((lora and lora[6:9], prompt))
            if drawn[-1] in bad:
                raise tool.comfy_service.ComfyError('顯存不足')
            Image.new('RGB', (64, 48)).save(target)
        everything = [(lora, prompt) for lora in (None, '300', '600') for prompt in '一二三四']
        self.enterContext(mock.patch.object(tool, 'draw', draw))
        # All pictures of one result fail. The results after it are drawn, and the bad ones come again at the end.
        bad += [('300', prompt) for prompt in '一二三四']
        tool.run('我的', 'try')
        self.assertEqual(drawn, everything + bad)
        run = training.last('我的')
        self.assertEqual((run['text'], run['tells'], run['failed'], training.next_step('我的')), ('訓練的結果都在，但有 4 張試畫沒畫成，按「試畫比較」會補畫。原因：顯存不足', True, False, 'try'))
        drawn.clear(), bad.clear()
        tool.run('我的', 'try')
        self.assertEqual((drawn, training.last('我的')['text'], training.next_step('我的')), ([('300', p) for p in '一二三四'], tool.TRIED, 'pick'), 'only what is missing')
        # Without ComfyUI nothing works. It is not asked for every picture of the night.
        for file in (self.folder / training.TRIALS).glob('*.jpg'):
            file.unlink()
        drawn.clear()
        bad += everything
        with self.assertRaisesRegex(SystemExit, '有 12 張試畫沒畫成'):
            tool.run('我的', 'try')
        self.assertEqual(len(drawn), 10)

    def test_a_scene_without_longer_words_is_drawn_with_its_own(self):
        self.add(words='一位少年')
        training.change(self.folder, {'試畫': ['一', '二']})
        self.result('我的-v1-600')
        drawn = []

        def longer(prompt, look):
            if prompt == '一':
                raise tool.comfy_service.ComfyError('沒有回答')
            return prompt + '，比較長'

        def draw(prompt, look, lora, target, like):
            drawn.append(prompt)
            Image.new('RGB', (64, 48)).save(target)
        with mock.patch.multiple(tool, longer=longer, draw=draw):
            tool.run('我的', 'try')
        self.assertEqual((drawn, training.next_step('我的')), (['一', '二，比較長'] * 2, 'pick'))

    def test_a_full_disk_does_not_end_a_run(self):
        self.addCleanup(training._unsaved.clear)
        training.begin('我的', 'train', os.getpid())
        training.note(done=1)
        real, full = Path.open, [True]

        def opened(path, *of, **how):
            if full and path.name.startswith('run-'):
                raise OSError(28, 'No space left on device')
            return real(path, *of, **how)
        with mock.patch.object(Path, 'open', opened):
            training.note(done=2, gave_up=[['cut', 'a.png', '滿了']])
            training.note(done=3)
            self.assertEqual(json.loads((training.HOME / 'run.json').read_text('utf-8'))['done'], 1)
            self.assertEqual((training.state()['done'], len(training.state()['gave_up'])), (3, 1), 'the run itself still knows it')
            with self.assertRaises(OSError):
                training.note(pid=4)  # The page learns of it when it begins a run for somebody.
            full.clear()
            training.note(text='weiter')
        now = json.loads((training.HOME / 'run.json').read_text('utf-8'))
        self.assertEqual((now['done'], len(now['gave_up']), now['text']), (3, 1, 'weiter'), 'the next note brings all of it')
        # Another program holds the file.
        with mock.patch.object(training.os, 'replace', side_effect=PermissionError), mock.patch.object(training.time, 'sleep'):
            training.note(done=4)
        with mock.patch.object(Path, 'read_text', side_effect=PermissionError), mock.patch.object(training.time, 'sleep'):
            self.assertEqual((training.state()['done'], training.state()['name']), (4, '我的'))

    @unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('safetensors'), 'the real loop needs PyTorch')
    def test_a_training_gets_over_bad_steps_and_a_full_disk(self):
        import torch
        import safetensors.torch as files
        with self.loop() as real:
            learn, newest = real.learn, lambda: max(training.versions('我的'))
            good = lambda: all(v.isfinite().all() for v in files.load_file(training.LORAS / f'我的-v{newest()}-60.safetensors').values())
            learn(bad=[1, 5, 6, 60])
            self.assertTrue(good(), 'a step without a number is left out')
            learn(bad=range(20, 29))
            self.assertTrue(good(), 'nine in a row')
            with self.assertRaisesRegex(SystemExit, '發散'):
                learn(bad=range(20, 30))
            self.assertIsNone(training.rest(self.folder, real.chosen))
            # The copy is on the disk before it gets the name of the older one.
            happened, replace = [], os.replace

            def moved(source, target):
                happened.append(Path(target).name)
                replace(source, target)
            with mock.patch.object(os, 'fsync', lambda number: happened.append('sync')), mock.patch.object(os, 'replace', moved), self.assertRaises(MemoryError):
                learn(crash=26)
            copies = [(before, name) for before, name in zip(happened, happened[1:]) if name in (training.REST, training.RESTING)]
            self.assertEqual(copies, [('sync', training.REST), ('sync', training.RESTING)])
            # Another program holds the copy. The training goes on without a newer one.
            with mock.patch.object(os, 'replace', lambda a, b: replace(a, b) if Path(b).name != training.REST else (_ for _ in ()).throw(PermissionError(13, 'in use'))):
                learn()
            self.assertTrue(good())
            # What is finished waits for room, and says so.
            texts, save, note = [], files.save_file, training.note

            def full(tensors, path, metadata):
                if len(texts) < 3:
                    raise files.SafetensorError('I/O error: no space left') if hasattr(files, 'SafetensorError') else OSError(28, 'no space left')
                save(tensors, path, metadata=metadata)

            def noted(**more):
                if '存不進硬碟' in str(more.get('text')):
                    texts.append(more['text'])
                note(**more)
            with mock.patch.object(files, 'save_file', full), mock.patch.object(training, 'note', noted):
                learn()
            self.assertEqual((len(texts), good(), [*training.LORAS.glob('*.new')]), (3, True, []))
            self.assertIn('請清出空間，會自己接著做', texts[0])
            # A stop is heard during that wait.
            before = newest()
            with mock.patch.object(files, 'save_file', side_effect=OSError(28, 'no space left')), mock.patch.object(tool, 'LOOK_AGAIN', 30), self.assertRaises(tool.Stopped):
                threading.Timer(2, (training.HOME / 'stop').touch).start()
                learn()
            self.assertEqual(newest(), before)


class Harness(unittest.TestCase):
    """What the models are told: one language, every step to be seen, and some that can be left out."""

    CHINESE = {**training.DEFAULTS, '指示語言': '中文'}
    FORMAT = {'JSON', 'label', 'bbox'}  # the names that the answer about the hands is read by
    KINDS = 'ONE_PICTURE POINT THERE WHOSE BODY LIMBS OTHERS MIXED SAME DESCRIBE RICH MORE REVISE WISH ANYWHERE LATER OBEY INSTEAD LIST ABSENT SUPPLY SIGHT NOUNS LOCATE'.split()

    def test_the_questions_are_in_one_language(self):
        for kind in self.KINDS:
            text = getattr(noctq_harness, kind)
            said = noctq_harness.speak(text, self.CHINESE)
            self.assertEqual(set(re.findall('[A-Za-z]{2,}', said)) - self.FORMAT, set(), kind)
            self.assertTrue(said != text or kind in ('POINT', 'THERE', 'WHOSE', 'BODY'), kind)  # those were Chinese from the start
            self.assertEqual(noctq_harness.speak(text, {'指示語言': '原本'}), text, kind)
            self.assertEqual(sorted(set(re.findall('[｜#]', text))), sorted(set(re.findall('[｜#]', said))), f'{kind}: the marks that the answer is read by')
        for look in tool.LOOKS:
            for line in re.findall('^[\u4e00-\u9fff]{1,6}：', look, re.M):
                self.assertIn(line, noctq_harness.speak(look, self.CHINESE), 'every line is still asked for')
        for count in (8, 12, 20):
            said = noctq_harness.speak(tool.details({'補寫句數': count})[0] + tool.EDGE, self.CHINESE)
            self.assertEqual(re.findall('[A-Za-z]{2,}', said), [], count)
            self.assertIn('補充：', said)

    def test_a_step_can_be_left_out_and_only_that_one(self):
        asks = {'找手': tool.POINT, '補細節': tool.MORE + tool.WISH, '補漏寫': tool.SUPPLY, '核對要求': tool.OBEY}
        for off in asks:
            chosen = {**self.CHINESE, '略過的指示': [off]}
            self.assertEqual([key for key, text in asks.items() if noctq_harness.skipped(text, chosen)], [off])
            self.assertFalse(any(noctq_harness.skipped(text, chosen) for text in (tool.JUDGE, tool.INSTEAD, tool.REVISE, *tool.LOOKS)), off)
        self.assertTrue(noctq_harness.skipped(tool.ABSENT, {'略過的指示': ['補漏寫']}))
        for language in ('中文', '原本'):
            chosen = {**self.CHINESE, '指示語言': language}
            said, without = noctq_harness.asked(noctq_harness.RICH + tool.EDGE, chosen), noctq_harness.asked(noctq_harness.RICH + tool.EDGE, {**chosen, '略過的指示': ['邊緣']})
            self.assertEqual((without, len(said) > len(without)), (noctq_harness.speak(noctq_harness.RICH, chosen), True))

    def test_a_step_that_is_left_out_is_not_asked(self):
        asked = []

        async def ask(system, *of, **how):
            asked.append(system)
            return '補充：手裡拿著書', True

        with mock.patch.object(tool, 'ask', ask):
            self.assertEqual(tool.extra(tool.MORE, None, {**self.CHINESE, '略過的指示': ['補細節']}), '')
            self.assertEqual(asked, [])
            self.assertNotEqual(tool.extra(tool.MORE, None, self.CHINESE), '')
            self.assertEqual(len(asked), 1)

    def test_the_page_shows_every_step(self):
        for length in ('usual', 'rich'):
            steps = noctq_harness.shown({**self.CHINESE, '描述長度': length, '略過的指示': ['核對要求']})
            self.assertEqual([step['key'] for step in steps if not step['on']], ['核對要求'])
            self.assertEqual([step['key'] for step in steps if step['optional']], list(noctq_harness.OPTIONAL))
            self.assertTrue(all(step['text'] and not set(re.findall('[A-Za-z]{2,}', step['text'])) - self.FORMAT for step in steps if step['key'] != '檢查'))

    def test_marks_that_are_copied_with_their_quotes_are_understood(self):
        said = {}
        with mock.patch.object(tool, 'question', lambda system, *of, **how: next(answer for name, answer in said.items() if system == noctq_harness.asked(name, self.CHINESE))), \
                mock.patch.object(tool, 'listen'):
            for line in ('2.、「｜」藍色外套', '2.、藍色外套', '2「｜」藍色外套', '2、「｜」藍色外套。', '2. 紅色外套「｜」藍色外套', '2｜藍色外套'):
                said[tool.INSTEAD] = line
                self.assertEqual(tool.instead(None, [(2, '紅色外套')], self.CHINESE), {2: ['藍色外套']}, line)
            said[tool.INSTEAD] = '2.、「｜」「OPEN」招牌掛在門上'
            self.assertEqual(tool.instead(None, [(2, '門上沒有東西')], self.CHINESE), {2: ['「OPEN」招牌掛在門上']}, 'a sign keeps its quotes')
            for line, lacks in (('1.、「｜」有', []), ('1.、「｜」沒有寫材質', [('衣服要寫材質', '沒有寫材質')])):
                said[tool.OBEY] = line
                self.assertEqual(tool.unmet(None, '一位少年，藍色外套', ['衣服要寫材質'], self.CHINESE), lacks, line)
            said[tool.SUPPLY] = '髮色、「｜」黑色短髮'
            self.assertEqual(tool.SUPPLIED.fullmatch(tool.extra(tool.SUPPLY, None, self.CHINESE))[1], '黑色短髮')
            said[tool.MORE] = '「補充：」袖口有縫線「，」領口打開'
            self.assertEqual(tool.told(tool.extra(tool.MORE, None, self.CHINESE)), ['袖口有縫線', '領口打開'])

    def test_the_check_keeps_the_words_that_it_was_measured_with(self):
        self.assertEqual(noctq_harness.asked(tool.JUDGE, self.CHINESE), tool.JUDGE)
        shown = next(step['text'] for step in noctq_harness.shown(self.CHINESE) if step['key'] == '檢查')
        self.assertEqual(shown, tool.JUDGE.strip(), 'the page shows what is really asked')


class English(unittest.TestCase):
    """Descriptions in English: the questions, how the answers are read, and what is kept."""

    HAN = re.compile('[\u4e00-\u9fff]')

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(mock.patch.multiple(training, HOME=self.root / 'style-training', LORAS=self.root / 'loras', MEASURED=self.root / 'measured'))
        self.enterContext(mock.patch.object(tool, 'say'))
        self.enterContext(mock.patch.multiple(tool, LOOK_AGAIN=.01, BREATH=.01, LONGEST=.01))
        self.folder = training.HOME / 'Eng'
        self.folder.mkdir(parents=True)
        picture((640, 640)).save(self.folder / 'a.png')
        self.path = self.folder / 'a.png'

    def settle(self, **more):
        training.change(self.folder, {'指示語言': '英文', '描述模型': 'builtin', '檢查模型': 'builtin', '描述長度': 'usual', '自動修正': False, **more})
        return training.settings(self.folder)

    def answer(self, **by):
        """by: the beginning of a question, as the model gets it, and the answer or a list of them."""
        self.asked = []

        async def ask(system, request, **how):
            self.asked.append((system, request, how))
            kind = next((k for k in ('JUDGE', 'INSTEAD', 'OBEY', 'REVISE', 'LIST', 'ABSENT', 'SUPPLY', 'POINT', 'WHOSE', 'MIXED') if system.startswith(noctq_harness.speak(getattr(tool, k), {'指示語言': '英文'})[:200])), None)
            kind = kind or ('MORE' if 'already there' in system else 'LOOK')
            said = by[kind]
            return (said.pop(0) if isinstance(said, list) else said), True
        self.enterContext(mock.patch.object(tool, 'ask', ask))

    def test_nothing_chinese_is_asked_but_the_two_words_of_the_check(self):
        for kind in 'ONE_PICTURE SIDES POINT THERE WHOSE BODY LIMBS OTHERS MIXED SAME EDGE DESCRIBE RICH MORE REVISE WISH ANYWHERE LATER OBEY INSTEAD LIST ABSENT SUPPLY SIGHT NOUNS LOCATE'.split():
            said = noctq_harness.speak(getattr(noctq_harness, kind), {'指示語言': '英文'})
            self.assertEqual((self.HAN.findall(said), 'Chinese' in said, '：' in said), ([], False, False), (kind, said))
        for look in tool.LOOKS:
            self.assertEqual(self.HAN.findall(noctq_harness.speak(look.replace(tool.SIDES, tool.EDGE + tool.SIDES), {'指示語言': '英文'})), [])
        for count in (8, 12, 20):
            self.assertEqual(self.HAN.findall(noctq_harness.speak(tool.details({'補寫句數': count})[0], {'指示語言': '英文'})), [])
        self.assertEqual(noctq_harness.asked(tool.JUDGE, {'指示語言': '英文'}), tool.JUDGE)
        for step in noctq_harness.shown(self.settle(描述長度='rich')):
            self.assertTrue(step['key'] == '檢查' or not self.HAN.search(step['text'].replace(noctq_harness.HERE, '')), step['key'])
        for off in noctq_harness.OPTIONAL:
            self.assertTrue(noctq_harness.shown(self.settle(略過的指示=[off])))

    def test_every_label_of_the_questions_is_read(self):
        for look in (tool.DESCRIBE, *tool.LOOKS):
            said = noctq_harness.speak(look, {'指示語言': '英文'})
            labels = re.findall('(?m)^([A-Z][A-Za-z ]{2,20}): ', said)
            self.assertGreater(len(labels), 5)
            for label in labels:
                self.assertRegex(noctq_english.taken(f'**{label}:** one thing, another thing.'), '^[^：]+：one thing，another thing$', label)

    def test_a_point_of_a_number_or_a_name_ends_no_phrase(self):
        for words in ('a door with No. 7', 'a door with No.  7', 'a screen that says v1. 5', 'a wall of 3.5 metres', 'a sign of Mr. Li', 'Mt. Fuji far away'):
            self.assertEqual(noctq_english.taken(f'Background: {words}, soft light.'), f'背景：{words}，soft light')
        self.assertEqual(noctq_english.taken('Background: the end of a road. Next to it a dog, the first. Trees.'), '背景：the end of a road，Next to it a dog，the first，Trees')

    def test_an_answer_becomes_a_description(self):
        self.settle(描述方向='Always name the fabric.')
        self.answer(LOOK='Person: a boy, standing\n**Framing:** medium shot, from the front.\nHair: short black hair\nEyes: brown eyes, looking to the lower left\nExpression: none\n'
                         'Pose: the hand on the left side holds a cup\nClothes: blue cotton jacket, no hat\nBackground: a cafe with a sign that says "OPEN"\nLight: soft daylight from the right.', OBEY='1｜yes')
        self.assertTrue(tool.write_out(self.path))
        self.assertEqual(training.words_of(self.path), 'a boy, standing\nmedium shot, from the front\nshort black hair\nbrown eyes, looking to the lower left\nthe hand on the left side holds a cup\n'
                                                       'blue cotton jacket\na cafe with a sign that says "OPEN\nsoft daylight from the right')
        for system, request, _ in self.asked:
            self.assertEqual(self.HAN.findall(system + request), [], request)
        self.assertIn('Always name the fabric.', self.asked[0][1])

    def test_a_rule_that_was_not_followed_is_put_right(self):
        self.settle(描述方向='Always name the fabric.')
        self.answer(LOOK='Person: a boy\nHair: short black hair\nClothes: blue jacket\nLight: daylight', OBEY='1｜name the fabric of the jacket', JUDGE='1｜對',
                    REVISE='a boy, short black hair, blue cotton jacket, daylight.')
        self.assertTrue(tool.write_out(self.path))
        self.assertEqual(training.words_of(self.path), 'a boy\nshort black hair\nblue cotton jacket\ndaylight', 'the new phrase stands in the line of the old one')
        self.assertTrue(all(not self.HAN.search(system + request) for system, request, _ in self.asked if not system.startswith(tool.JUDGE)))

    def test_a_hint_changes_the_words(self):
        self.settle()
        training.put(self.path.with_suffix('.txt'), 'a boy, short black hair, red jacket, daylight')
        training.keep_hint(self.path, 'the jacket is blue')
        self.answer(REVISE='Description: a boy, short black hair, blue jacket, daylight.', OBEY='1｜yes')
        self.assertTrue(tool.write_out(self.path))
        self.assertEqual((training.words_of(self.path), training.hint(self.path)), ('a boy, short black hair, blue jacket, daylight', ''))

    def test_a_wrong_phrase_is_put_right_and_the_rest_stays(self):
        self.settle(自動修正=True)
        training.put(self.path.with_suffix('.txt'), 'a boy, brown eyes looking left, red jacket, wooden table')
        self.answer(JUDGE=['1｜對\n2｜對\n3｜錯\n4｜錯', '1｜對'], INSTEAD='3｜blue jacket\n4｜not visible')
        tool.correct(self.path)
        self.assertEqual(training.words_of(self.path), 'a boy, brown eyes looking left, blue jacket')
        self.settle()
        self.answer(JUDGE='1｜對\n2｜對\n3｜錯', INSTEAD='3｜green jacket')
        tool.compare(self.path)
        self.assertEqual(training.checks(self.folder)['a.png']['wrong'], [['blue jacket', 'green jacket']])

    def test_a_detailed_one_goes_on_until_it_tells_enough(self):
        chosen = self.settle(描述長度='rich')
        first = 'Person: a boy\nHair: short black hair\nClothes: blue jacket with a zip\nBackground: a street\nLight: evening light'
        self.answer(LOOK=[first, 'Details: silver buttons\nFar: a red bus'], MORE='More: ' + ', '.join(f'{n} small {thing} beside the {place}' for n, thing, place in
                    [('one', 'lamp', 'door'), ('two', 'chairs', 'window'), ('three', 'cups', 'wall')]))
        words = tool.described(b'', chosen)
        self.assertIn('silver buttons', words)
        self.assertIn('two small chairs beside the window', words)
        self.assertEqual(sum('already there' in system for system, *_ in self.asked), 2, 'a detailed one asks for more, twice at most')

    def test_an_answer_in_chinese_is_asked_for_once_more(self):
        chosen = self.settle()
        self.answer(LOOK=['人物：一位少年\n頭髮：黑色短髮', 'Person: a boy\nHair: short black hair\nEyes: brown eyes'])
        self.assertEqual(noctq_english.spelled(tool.described(b'', chosen)), 'a boy, short black hair, brown eyes')
        self.assertIn('without a single Chinese character', self.asked[-1][1])

    def test_the_hands_are_found(self):
        chosen = self.settle()
        self.answer(POINT='{"boxes":[{"label":"hand","bbox_2d":[100,1,200,2]},{"label":"head","bbox_2d":[1,1,60,60]},{"label":"animal paw","bbox_2d":[800,1,900,2]}]}', WHOSE='1｜own')
        seen = tool.hands(TINY, chosen)
        self.assertEqual(seen, {'左': 1, '右': 0})
        self.assertEqual(self.asked[0][2]['schema']['properties']['boxes']['items']['properties']['label']['enum'], ['head', 'hand', 'animal paw'])
        self.assertEqual(self.HAN.findall(self.asked[1][1]), [])
        for more in ({}, {'別人': {'左': 1, '右': 0}}, {'不明': {'左': 0, '右': 2}}, {'誰': [['左', 0], ['右', 1]]}):
            self.assertEqual(self.HAN.findall(tool.known({**seen, **more}, True)), [], more)
        for answer, one in (('1｜Other', {'左': 0, '右': 0, '別人': {'左': 1, '右': 0}}), ('1: unclear', {'左': 0, '右': 0, '不明': {'左': 1, '右': 0}})):
            self.answer(POINT='[{"label":"hand","bbox_2d":[100,1,200,2]},{"label":"head","bbox_2d":[1,1,60,60]}]', WHOSE=answer)
            self.assertEqual(tool.hands(TINY, chosen), one)

    def test_a_refusal_is_no_description(self):
        chosen = self.settle()
        self.answer(LOOK="I'm sorry, but I can't help with that.")
        with self.assertRaises(tool.Unclear):
            tool.described(b'', chosen)

    def test_the_list_of_points_is_made_again_in_english(self):
        chinese = {**self.settle(描述長度='rich'), '指示語言': '中文'}
        training.keep_points(self.folder, chinese, '髮色，衣服')
        self.assertEqual(training.points(self.folder, chinese), '髮色，衣服')
        chosen = training.settings(self.folder)
        self.answer(LIST='hair colour, eye direction', ABSENT='hair colour', SUPPLY='hair colour｜short black hair', MORE='none')
        points = tool.checklist(self.folder, chosen)
        self.assertEqual(points[:3], ['person', 'framing', 'hair colour'])
        self.assertEqual(tool.left_out(b'', ['a boy'], points, chosen), ['short black hair'])


class Lines(unittest.TestCase):
    """A description keeps the line breaks of the model."""

    MODEL = '人物：一位少年，站著\n頭髮：黑色短髮\n衣服：紅色外套，白色襯衫\n光線：傍晚的陽光'
    WORDS = '一位少年，站著。\n黑色短髮。\n紅色外套，白色襯衫。\n傍晚的陽光。'

    def setUp(self):
        English.setUp(self)
        self.asked = []

    settle, answer = English.settle, English.answer

    def test_the_words_are_laid_as_the_model_wrote_them(self):
        lines = self.MODEL.splitlines()
        for words, want in {
            '一位少年，站著，黑色短髮，紅色外套，白色襯衫，傍晚的陽光。': self.WORDS,
            'NQ25D，一位少年，站著，黑色短髮，藍色外套，白色襯衫，傍晚的陽光，木頭地板，遠處的樹。': 'NQ25D，一位少年，站著。\n黑色短髮。\n藍色外套，白色襯衫。\n傍晚的陽光。\n木頭地板，遠處的樹。',
            '一位少年，站著，紅色外套，傍晚的陽光。': '一位少年，站著。\n紅色外套。\n傍晚的陽光。',
            '貓，狗。': '貓，狗。',
        }.items():
            with self.subTest(words=words):
                self.assertEqual(tool.laid(words, lines), want)
                self.assertEqual(training.phrases(tool.laid(words, lines)), training.phrases(words), 'only the breaks are new')
                self.assertEqual(tool.laid(tool.laid(words, lines), lines), want)
        for one in ([], ['一位少年，站著，黑色短髮。'], ['', '一位少年', ' ']):
            self.assertEqual(tool.laid('一位少年，黑色短髮。', one), '一位少年，黑色短髮。')
        self.assertEqual(tool.flat(self.WORDS), '一位少年，站著，黑色短髮，紅色外套，白色襯衫，傍晚的陽光。')
        self.assertEqual(tool.flat('a boy, standing\nshort hair'), 'a boy, standing, short hair')

    def test_from_the_answer_to_the_file_and_through_every_change(self):
        chosen = self.settle(指示語言='原本', 自動修正=True)

        async def ask(system, request, **how):
            self.asked.append((system, request))
            kind = next((k for k in ('JUDGE', 'INSTEAD', 'REVISE', 'DESCRIBE') if system.startswith(getattr(tool, k)[:200])), '')
            return self.said[kind].pop(0), True
        self.enterContext(mock.patch.object(tool, 'ask', ask))
        self.said = {'DESCRIBE': [self.MODEL], 'JUDGE': ['1｜對\n2｜對\n3｜對\n4｜錯\n5｜對\n6｜對', '1｜對'], 'INSTEAD': ['4｜藍色外套'], 'REVISE': ['一位少年，坐著，黑色短髮，藍色外套，白色襯衫，傍晚的陽光。']}
        self.assertTrue(tool.write_out(self.path))
        self.assertEqual(training.words_of(self.path), self.WORDS)
        self.assertEqual(tool.follow_up(self.path), 'correct', 'the words are still those of the model')
        tool.correct(self.path)
        self.assertEqual(training.words_of(self.path), self.WORDS.replace('紅色', '藍色'))
        self.assertEqual(training.older(self.path), [self.WORDS])
        self.assertEqual(training.fixes(training.words_of(self.path), training.noted(self.folder / training.FIXES)['a.png']), [('紅色外套', '藍色外套')])
        training.keep_hint(self.path, '他坐著')
        with mock.patch.object(tool, 'unmet', return_value=[]):
            tool.write_out(self.path)
        self.assertEqual(training.words_of(self.path), self.WORDS.replace('紅色', '藍色').replace('站著', '坐著'))
        self.assertIn('現在的描述：一位少年，站著，黑色短髮，藍色外套，白色襯衫，傍晚的陽光。\n', self.asked[-1][1], 'the questions stay as they were')
        self.assertEqual(chosen['指示語言'], '原本')

    def test_a_phrase_that_goes_leaves_the_lines(self):
        self.assertEqual(training.without(self.WORDS, {'站著'}), '一位少年\n黑色短髮。\n紅色外套，白色襯衫。\n傍晚的陽光。')
        self.assertEqual(training.without(self.WORDS, {'黑色短髮', '傍晚的陽光'}), '一位少年，站著。\n紅色外套，白色襯衫。')
        self.assertEqual(training.without('一位少年，站著，黑色短髮。', {'站著'}), '一位少年，黑色短髮。')


class Plain(unittest.TestCase):
    """The picture and the words of the person, and nothing else. The answer stays as it came."""

    def setUp(self):
        English.setUp(self)
        training.put(self.folder / training.HINTS, '{}')
        self.asked = []

    def turn(self, **more):
        training.change(self.folder, {'描述模型': training.BEST, '檢查模型': training.BEST, '去背': False, '純提示': True, **more})
        return training.settings(self.folder)

    def answer(self, *said):
        said = [*said]

        async def ask(system, request, **how):
            self.asked.append((system, request, how))
            now = said.pop(0)
            return now if isinstance(now, tuple) else (now, True)
        self.enterContext(mock.patch.object(tool, 'ask', ask))

    def row(self):
        with mock.patch.object(training, 'last', return_value=None):
            return training.detail('Eng')['pictures'][0]

    def test_only_the_words_of_the_person_are_sent_and_the_answer_stays(self):
        said = '人物：一位少年，一位少年。\n\n**衣服**: 蓝色外套, 沒有帽子；畫面左側的手｜右手\n1. 這樣寫'
        self.turn(描述方向='開頭寫 NQ25D。\n衣服要寫材質', 描述長度='rich', 自動修正=True)
        self.answer(said)
        tool.prepare(self.folder, 'describe')
        self.assertEqual([(s, r) for s, r, _ in self.asked], [('', '開頭寫 NQ25D。\n衣服要寫材質')], 'one question, without rules')
        self.assertNotIn('first', self.asked[0][2])
        self.assertEqual(self.asked[0][2]['tokens'], 2048)
        self.assertEqual(self.path.with_suffix('.txt').read_text('utf-8'), said)
        self.assertEqual((training.only_written(self.folder), self.row()['half'], self.row()['doubts']), ([], False, []))
        tool.prepare(self.folder, 'describe')
        self.assertEqual(len(self.asked), 1, 'nothing follows by itself')

    def test_the_built_in_model_gets_no_rule_of_comfyui(self):
        """Its loader puts one in front of every text that is not a whole turn already."""
        def turn(system, pictures):
            graph = noctq_helper.text_graph(system, '描述這張圖片。', 7, pictures=pictures, temperature=.2, tokens=9, look=.8)
            return graph[noctq_helper.WRITER]['inputs']['prompt']
        picture = '<|vision_start|><|image_pad|><|vision_end|>'
        self.assertEqual(turn('', ['a.png']), f'<|im_start|>user\n{picture}描述這張圖片。<|im_end|>\n<|im_start|>assistant\n')
        self.assertEqual(turn('', []), '<|im_start|>user\n描述這張圖片。<|im_end|>\n<|im_start|>assistant\n')
        self.assertEqual(turn('規則', ['a.png']), '描述這張圖片。', 'with rules it stays as it was')

    def test_without_words_it_asks_the_plain_question(self):
        self.assertEqual(noctq_harness.sent(self.turn()), '描述這張圖片。')
        self.assertEqual(noctq_harness.sent(self.turn(指示語言='英文')), 'Describe this picture.')
        self.assertEqual(noctq_harness.sent(self.turn(描述方向=' 只寫衣服 ')), '只寫衣服')

    def test_a_hint_goes_with_the_description_that_it_is_about(self):
        self.turn(描述方向='寫短一點')
        training.put(self.path.with_suffix('.txt'), '一位少年，紅色外套')
        training.keep_hint(self.path, '外套是藍色')
        self.answer('一位少年，藍色外套')
        tool.write_out(self.path)
        self.assertEqual(self.asked[0][:2], ('', '寫短一點\n\n一位少年，紅色外套\n\n外套是藍色'))
        self.assertEqual((training.words_of(self.path), training.older(self.path), training.hint(self.path)), ('一位少年，藍色外套', ['一位少年，紅色外套'], ''))

    def test_a_refusal_and_a_cut_answer_are_marked(self):
        self.turn()
        training.put(self.path.with_suffix('.txt'), '舊的描述')
        self.answer('很抱歉，我無法描述這張圖片，因為內容不清楚，請換一張。', ('一位少年，黑色短', False))
        tool.write_out(self.path)
        self.assertEqual((training.words_of(self.path)[:3], training.older(self.path), training.unclear(self.folder)), ('很抱歉', ['舊的描述'], ['a.png']))
        tool.write_out(self.path)
        self.assertEqual((training.words_of(self.path), self.row()['half'], training.unclear(self.folder)), ('一位少年，黑色短', True, []), 'nothing is taken off')
        training.put(self.path.with_suffix('.txt'), '一位少年，黑色短髮')
        self.assertFalse(self.row()['half'], 'the person wrote the end')

    def test_a_check_marks_and_changes_nothing(self):
        self.turn(自動修正=True)
        self.answer('一位少年，紅色外套', '1｜對\n2｜錯', '2｜藍色外套')
        tool.write_out(self.path)
        tool.prepare(self.folder, 'check')
        self.assertEqual((training.words_of(self.path), self.row()['doubts']), ('一位少年，紅色外套', [('紅色外套', '藍色外套')]))

    def test_the_other_switches_stay_and_old_settings_work(self):
        training.change(self.folder, {'略過的指示': ['補細節'], '自動修正': True, '描述長度': 'rich'})
        was = training.settings(self.folder)
        self.assertFalse(was['純提示'])
        training.change(self.folder, {'純提示': True})
        self.assertEqual({**training.settings(self.folder), '純提示': False}, was)
        training.change(self.folder, {'純提示': False})
        self.assertEqual(training.settings(self.folder), was)
        old = json.loads(training.got(self.folder / training.SETTINGS))
        del old['純提示']
        training.put(self.folder / training.SETTINGS, json.dumps(old))
        self.assertEqual(training.settings(self.folder), was)
        with self.assertRaises(ValueError):
            training.change(self.folder, {'純提示': 'ja'})


class TrainingPage(unittest.TestCase):
    """The same through the workbench, with the real program and the ComfyUI stand-in."""

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.addClassCleanup(cls.temporary.cleanup)
        cls.main = Environment(cls.temporary.name, 'main', ollama=True, basalt=True).start()
        cls.addClassCleanup(cls.main.stop)
        cls.home = cls.main.folder / 'data' / 'style-training'

    def send(self, path, body=None, code=200, env=None):
        got, answer = (env or self.main).call('/api/training/' + training_path(path), body or {})
        self.assertEqual(got, code, answer)
        return answer

    def wait(self, name, env=None):
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            view = (env or self.main).call('/api/training/' + training_path(name))[1]
            if not view['run']['going']:
                return view
            time.sleep(.2)
        self.fail('the run did not end: ' + (self.home / name / training.LOG).read_text('utf-8'))

    def lease(self, env=None):
        return (env or self.main).call('/api/gpu-status')[1]['lease']

    def until(self, condition, seconds=10):
        deadline = time.monotonic() + seconds
        while not condition():
            self.assertLess(time.monotonic(), deadline)
            time.sleep(.05)

    def stays(self, env=None):
        """Wait until the workbench has taken over the model of the run that has just ended. Between two questions of a run the note does not say for whom it is."""
        self.until(lambda: self.lease(env).get('use') == '留給訓練圖的描述')
        self.assertEqual([self.lease(env)[k] for k in ('state', 'mine')], ['warm', True])

    def style(self, name, helper, env=None):
        self.send(name + '/create', env=env)
        self.send(name + '/settings', {'描述長度': 'usual', '去背': False, '描述模型': helper, '檢查模型': helper, '寫幾份': 1}, env=env)
        self.send(name + '/picture', {'file': 'a.png', 'data': png(picture())}, env=env)
        if not env:
            self.addCleanup(self.send, name + '/forget')  # Another test compares the whole list.

    def test_how_far_it_is_can_be_asked_without_seeing_what_is_trained(self):
        self.style('只有我知道', 'ollama')
        self.send('只有我知道/run', {'step': 'describe'})
        self.wait('只有我知道')
        self.send('只有我知道/words', {'file': 'a.png', 'words': '不給別人看的描述'})
        code, answer = self.main.call('/api/training-progress')
        self.assertEqual((code, answer['step'], answer['going'], answer['ended']), (200, 'describe', False, True))
        self.assertLessEqual(set(answer), {'going', 'ended', 'failed', 'stopped', 'step', 'phase', 'done', 'total', 'left', 'after', 'began', 'elapsed', 'loss', 'curve', 'stopping', 'settings'})
        self.assertEqual([answer['settings'][k] for k in ('描述模型', '檢查模型', '描述長度', '寫幾份', '檢查思考')], ['ollama', 'ollama', 'usual', 1, 'off'])
        for private in ('只有我知道', '不給別人看的描述', 'a.png'):
            self.assertNotIn(private, json.dumps(answer, ensure_ascii=False))
        self.assertEqual(training_progress.ask(self.main.board_port), answer)
        said = training_progress.ask(self.main.board_port, 'stop')
        self.assertEqual((said.pop('did'), said.pop('why'), said), (False, 'still', answer), 'it is over, so nothing changes')
        self.assertTrue(answer['failed'], 'the model had no answer')
        said = training_progress.ask(self.main.board_port, 'go')
        self.assertEqual([said[k] for k in ('did', 'why', 'going', 'step')], [True, None, True, 'describe'])
        self.assertNotIn('只有我知道', json.dumps(said, ensure_ascii=False))
        self.wait('只有我知道')
        self.assertEqual((self.home / '只有我知道/a.txt').read_text('utf-8'), '不給別人看的描述', 'what the person wrote meanwhile stays')
        for wrong in ({}, {'do': 'train'}, {'do': ['go']}, {'do': None}):
            self.assertEqual(self.main.call('/api/training-progress', wrong)[0], 400, wrong)
        plain = urllib.request.Request(f'http://127.0.0.1:{self.main.board_port}/api/training-progress', b'{"do": "stop"}', {'Content-Type': 'application/json'})
        with self.assertRaises(urllib.error.HTTPError) as refused:
            urllib.request.urlopen(plain, timeout=10)
        self.assertEqual(refused.exception.code, 403, 'another page in the browser cannot stop it')

    def test_half_an_emoji_does_not_empty_the_words(self):
        self.style('半個', 'ollama')
        for said, kept in (('我手寫的長描述', '我手寫的長描述'), ('新的描述 \ud83d', '新的描述'), ('好\ud83d的 \U0001f600', '好的 \U0001f600')):
            self.send('半個/words', {'file': 'a.png', 'words': said})
            self.assertEqual((self.home / '半個/a.txt').read_text('utf-8'), kept)

    def test_an_older_workbench_cannot_be_asked_how_far_it_is(self):
        with mock.patch.object(training_progress, 'ask', side_effect=urllib.error.HTTPError('', 404, '', {}, None)), mock.patch('builtins.print') as said:
            self.assertEqual(training_progress.main(['1']), 1)
        self.assertIn('還沒有進度接口', said.call_args[0][0])
        with mock.patch('builtins.print'):
            self.assertEqual([training_progress.main(a) for a in ([], ['1', '2'], ['1', '--all'])], [2, 2, 2], 'it asks nobody without a port')

    def test_the_list_tells_of_a_restart_that_waits(self):
        self.assertNotIn('restart', self.main.call('/api/training')[1])
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder, mock.patch.dict(os.environ, NOCTQ_RESTART='9-3'):
            other = Environment(folder, 'other').start()
            try:
                self.assertIn('在 3:00 到 9:00 之間自己重開', other.call('/api/training')[1]['restart'])
            finally:
                other.stop()

    def test_the_page_learns_what_is_missing_and_a_run_begins_without_it(self):
        self.assertEqual(self.main.call('/api/training/' + training_path('沒有這個/needs')), (404, {'error': '找不到這個訓練。'}))
        self.send('清單/create')
        self.send('清單/picture', {'file': 'a.png', 'data': png(picture((640, 480)))})
        before = self.main.control('ollama_url', answer='人物：一位少年，站著')

        def needs():
            code, answer = self.main.call('/api/training/' + training_path('清單/needs'))
            self.assertEqual(code, 200, answer)
            return [(r['what'], r['name'], r['verdict']) for r in answer['needs']]
        files = [('生圖模型', 'NoctQ_V4_int8_convrot.safetensors', 'no'), ('文字模型', 'qwen3vl_8b_int8_convrot.safetensors', 'no'), ('VAE', 'qwen_image_2.1_vae_bf16.safetensors', 'no')]
        self.assertEqual(needs(), [('寫描述和檢查的模型', 'helper:test', 'yes'), ('ComfyUI', '', 'no'), *files])
        main = self.main.folder / 'comfy' / 'main.py'
        self.addCleanup(main.unlink)
        main.write_text('')
        self.send('清單/settings', {'檢查模型': 'basalt:Fast-35B-Uncensored'})
        self.assertEqual(needs(), [('寫描述的模型', 'helper:test', 'yes'), ('檢查描述的模型', 'Fast', 'no'), ('ComfyUI', '', 'yes'), *files])
        after = self.main.control('ollama_url')
        self.assertEqual([after[k] for k in ('loads', 'unloads', 'chats')], [before[k] for k in ('loads', 'unloads', 'chats')], 'nothing is loaded for a look')
        # It only tells. The run begins, and with every description there the models that write do not matter any more.
        self.send('清單/run', {'step': 'describe'})
        self.wait('清單')
        self.assertEqual(needs(), [('ComfyUI', '', 'yes'), *files])

    def test_the_settings_show_every_model_and_what_each_training_has_chosen(self):
        self.send('舊的模型/create')
        self.send('新的模型/create')
        self.send('新的模型/settings', {'描述模型': 'ollama:second:35b'})
        self.send('新的模型/settings', {'檢查模型': 'builtin'})
        broken, unread = self.home / '壞掉的模型', self.home / '沒打開過'
        for folder in (broken, unread):
            folder.mkdir()
            self.addCleanup(shutil.rmtree, folder)
        (broken / training.SETTINGS).write_text('{', 'utf-8')
        code, out = self.main.call('/api/models')
        self.assertEqual((code, out['fresh'], [m['id'] for m in out['models']]), (200, {'writer': 'ollama', 'checker': 'ollama', 'writer_thinks': {}, 'checker_thinks': {}}, ['unet', 'vae', 'builtin', 'clip', 'ollama', 'ollama:second:35b', 'basalt:Fast-35B-Uncensored']))
        chosen = {t['name']: (t['writer'], t['checker']) for t in out['trainings']}
        self.assertEqual([chosen.get(name) for name in ('舊的模型', '新的模型', '沒打開過', '壞掉的模型')], [('ollama', 'ollama'), ('ollama:second:35b', 'builtin'), ('ollama', 'ollama'), None])
        self.assertFalse((unread / training.SETTINGS).exists(), 'a look writes nothing')

    def test_the_person_chooses_what_a_new_training_begins_with(self):
        def choose(**new):
            code, out = self.main.call('/api/models', new)
            return (code, out['fresh']) if code == 200 else (code, out['error'])
        self.addCleanup((self.home / training.FRESH).unlink, missing_ok=True)
        self.main.control('ollama_url', levels={'second:35b': {'values': [False, 'low', 'high'], 'default': 'low'}})
        self.send('早就有的/create')
        second, fast = 'ollama:second:35b', 'basalt:Fast-35B-Uncensored'
        self.assertEqual(choose(描述模型=second), (200, {'writer': second, 'checker': second, 'writer_thinks': {}, 'checker_thinks': {}}), 'one model does both until somebody chooses another')
        self.assertEqual(choose(檢查模型=fast)[1]['checker'], fast)
        self.assertEqual(choose(描述思考={'second:35b': 'high'})[1]['writer_thinks'], {'second:35b': 'high'})
        self.assertEqual(choose(描述思考={'helper:test': 'low'})[1]['writer_thinks'], {'second:35b': 'high', 'helper:test': 'low'}, 'each model keeps its own')
        fresh = self.send('之後才有的/create')['settings']
        self.assertEqual([fresh[k] for k in (*training.MODELS, *training.THOUGHTS)], [second, fast, {'second:35b': 'high', 'helper:test': 'low'}, {}])
        chosen = {t['name']: (t['writer'], t['checker'], t['writer_thinks']) for t in self.main.call('/api/models')[1]['trainings']}
        self.assertEqual((chosen['早就有的'], chosen['之後才有的']), (('ollama', 'ollama', {}), (second, fast, {'second:35b': 'high', 'helper:test': 'low'})), 'those that exist stay as they are')
        for bad in ({'描述模型': 'none'}, {'步數': 3}, {'描述思考': 'high'}, {'描述思考': {'none': 'high'}}, {'檢查思考': {'second:35b': 3}}, []):
            with self.subTest(bad=bad):
                self.assertEqual(self.main.call('/api/models', bad)[0], 400)
        self.assertEqual(choose()[1]['checker'], fast, 'and nothing of a wrong request is kept')
        (self.home / training.FRESH).write_text('{"描述模型": "ollama:gone", "檢查模型": "builtin", "描述思考": 3}', 'utf-8')
        self.assertEqual(choose()[1], {'writer': fast, 'checker': 'builtin', 'writer_thinks': {}, 'checker_thinks': {}}, 'a model that has left the settings gives its place to the first one on Basalt')

    def test_an_engine_is_asked_how_much_a_model_can_think(self):
        levels = lambda out: {m['name']: m.get('levels') for m in out['models']}
        known = {'values': [False, 'low', 'high'], 'default': 'low'}
        self.main.control('ollama_url', levels={'helper:test': known, 'second:35b': known}, chats=0, loads=0)
        code, out = self.main.call('/api/models', {'ask': 'second:35b'})
        self.assertEqual((code, levels(out)['second:35b']), (200, ['off', 'low', 'high']))
        code, out = self.main.call('/api/models', {'ask': 'Fast-35B-Uncensored'})
        self.assertEqual((code, levels(out)['Fast-35B-Uncensored']), (200, ['off', 'low', 'high', 'xhigh']), 'it started for that')
        self.assertEqual([self.main.control(engine)[k] for engine in ('ollama_url', 'basalt_url') for k in ('chats', 'loads')][:2], [0, 0], 'and no model was loaded')
        self.assertEqual(self.main.call('/api/models', {'ask': 'none'}), (400, {'error': '設定裡沒有這個模型。'}))

    def test_the_model_that_writes_and_the_one_that_checks_think_as_much_as_was_chosen(self):
        self.main.control('ollama_url', answer='人物：一位少年，站著', thought='先看一看，對', chats=0, loads=0, levels={'second:35b': {'values': [False, 'low', 'high'], 'default': 'low'}})
        self.main.call('/api/models')
        self.style('想一想', 'ollama:second:35b')
        view = self.send('想一想/settings', {'檢查思考': {'second:35b': 'high'}})
        self.assertEqual([view['settings'][k] for k in training.THOUGHTS], [{}, {'second:35b': 'high'}])
        self.send('想一想/run', {'step': 'describe'})
        view = self.wait('想一想')
        self.assertFalse(view['run']['failed'], view['run'])
        self.assertEqual([(p['words'], p['checked']) for p in view['pictures']], [('一位少年，站著。', True)])
        seen = self.main.control('ollama_url')
        self.assertIn(tool.JUDGE, seen['asked']['messages'][-1]['content'])
        self.assertEqual((seen['asked']['think'], seen['asked']['options']['num_ctx'], seen['loads']), ('high', 8192 * 2, 1), 'the one that writes asks with the same context, so the model is loaded once')
        self.send('想一想/settings', {'檢查思考': {'second:35b': 'off'}})
        self.send('想一想/run', {'step': 'describe', 'file': 'a.png'})
        self.assertFalse(self.wait('想一想')['run']['failed'])
        seen = self.main.control('ollama_url', thought='')
        self.assertEqual((seen['asked']['think'], seen['asked']['options']['num_ctx']), (False, 8192))

    def test_the_larger_model_stays_for_all_pictures_and_then_leaves(self):
        self.main.control('ollama_url', answer='人物：一位少年，站著', unloads=0, chats=0, loaded=False)
        fresh = self.send('大模型/create')['settings']
        self.assertEqual([fresh[k] for k in ('描述模型', '檢查模型', '描述長度', '寫幾份', '寫完就訓練')], ['ollama', 'ollama', 'rich', 3, False], 'a new training begins with the best pair')
        self.send('大模型/settings', {'描述長度': 'usual', '寫幾份': 1})
        for n in range(3):
            self.send('大模型/picture', {'file': f'{n}.png', 'data': png(picture((640, 480 + 16 * n)))})
        self.send('大模型/settings', {'描述模型': 'ollama:second:35b', '檢查模型': 'ollama:second:35b'})
        self.send('大模型/run', {'step': 'describe'})
        view = self.wait('大模型')
        self.assertFalse(view['run']['failed'], view['run'])
        self.assertEqual([(p['words'], p['checked']) for p in view['pictures']], [('一位少年，站著。', True)] * 3)
        seen = self.main.control('ollama_url')
        self.assertEqual(seen['asked']['model'], 'second:35b', 'the one that was chosen')
        self.assertEqual((seen['chats'], seen['unloads'], seen['loaded']), (9, 0, True), 'loaded once for three pictures: where the hands are, the words, and a check')
        self.assertEqual((seen['asked']['options']['seed'], seen['asked']['keep_alive'] > 60), (7, True))
        # The picture comes before the rules, and what stands before it is the same in every question. So Ollama reads it once.
        first, shown, last = seen['asked']['messages']
        self.assertEqual((first['content'], shown['content'], len(shown['images']), 'images' in last), (noctq_harness.speak(tool.ONE_PICTURE, training.DEFAULTS), '', 1, False))
        self.assertIn(tool.JUDGE, last['content'])
        self.stays()
        self.assertEqual(self.main.wait(self.main.submit(prompt='x', expand=False))['status'], 'done', 'the card is free again')
        seen = self.main.control('ollama_url')
        self.assertEqual((seen['unloads'], seen['loaded']), (1, False), 'it left for the picture')

    def test_several_drafts_become_one_and_the_model_is_loaded_once(self):
        self.main.control('ollama_url', answer='人物：一位少年，站著', unloads=0, loads=0, chats=0, loaded=False)
        self.send('三份/create')
        self.addCleanup(self.send, '三份/forget')
        self.send('三份/settings', {'描述長度': 'usual', '去背': False})
        for n in range(2):
            self.send('三份/picture', {'file': f'{n}.png', 'data': png(picture((640, 480 + 16 * n)))})
        self.send('三份/run', {'step': 'describe'})
        view = self.wait('三份')
        self.assertFalse(view['run']['failed'], view['run'])
        self.assertEqual([(p['words'], p['checked'], p['doubts'], p['fixes'], p['merged']) for p in view['pictures']], [('一位少年，站著。', True, [], [], {'of': 3, 'whole': True, 'waits': False})] * 2)
        self.assertEqual(view['run']['text'], tool.READY['merge'])
        seen = self.main.control('ollama_url')
        self.assertEqual((seen['chats'], seen['loads'], seen['unloads']), (14, 1, 0), 'for each picture: the hands, three drafts, the check, what excludes one another, and the one of them')
        self.stays()
        self.assertEqual(self.main.wait(self.main.submit(prompt='x', expand=False))['status'], 'done', 'the card is free again')
        self.main.control('ollama_url', chats=0, loads=0, unloads=0)  # The other tests count from zero.

    def test_the_faster_engine_does_the_same(self):
        fast = 'basalt:Fast-35B-Uncensored'
        self.send('快的/create')
        self.send('快的/settings', {'描述長度': 'usual', '去背': False, '描述模型': fast, '檢查模型': fast, '寫幾份': 1})
        for n in range(3):
            self.send('快的/picture', {'file': f'{n}.png', 'data': png(picture((640, 480 + 16 * n)))})
        self.send('快的/run', {'step': 'describe'})
        view = self.wait('快的')
        self.assertFalse(view['run']['failed'], view['run'])
        self.assertEqual([(p['words'], p['checked']) for p in view['pictures']], [('一位少年，站著。', True)] * 3)
        seen = self.main.control('basalt_url')
        self.assertEqual((seen['chats'], seen['loads'], seen['unloads'], bool(seen['loaded'])), (9, 1, 0, True), 'loaded once for three pictures')
        self.assertEqual((seen['asked']['logprobs'], seen['asked']['seed']), (True, 7))
        first, second = seen['asked']['messages']
        self.assertEqual((first['content'], [part['type'] for part in second['content']]), (noctq_harness.speak(tool.ONE_PICTURE, training.DEFAULTS), ['image_url', 'text']), 'the picture comes before the rules, so it is read once')
        self.assertIn(tool.JUDGE, second['content'][1]['text'])
        self.stays()
        self.assertEqual(self.main.wait(self.main.submit(prompt='x', expand=False))['status'], 'done', 'the card is free again')
        seen = self.main.control('basalt_url')
        self.assertEqual((seen['loads'], seen['unloads'], seen['loaded']), (1, 1, None), 'and gone for the picture')

    def test_every_press_on_a_picture_finds_the_model_of_the_last_one(self):
        self.main.control('ollama_url', answer='人物：一位少年，站著')
        for name, helper, engine in (('一張一張', 'ollama', 'ollama_url'), ('一張一張快的', 'basalt:Fast-35B-Uncensored', 'basalt_url')):
            with self.subTest(helper=helper):
                self.style(name, helper)
                self.send(name + '/run', {'step': 'describe', 'file': 'a.png'})
                self.assertFalse(self.wait(name)['run']['failed'])
                before = self.main.control(engine)
                for body in ({'step': 'check'}, {'step': 'describe', 'hint': '他坐著'}, {'step': 'describe'}):  # The first comes at once, while the workbench may still take the model over.
                    self.send(name + '/run', {**body, 'file': 'a.png'})
                    self.assertFalse(self.wait(name)['run']['failed'])
                    self.stays()
                    self.until(lambda: not self.main.call('/health')[1]['busy'], 2)  # A model that stays is no job.
                after = self.main.control(engine)
                self.assertGreater(after['chats'], before['chats'] + 2)
                self.assertEqual((after['loads'], after['unloads'], bool(after['loaded'])), (before['loads'], before['unloads'], True))
                began = time.monotonic()
                self.assertEqual(self.main.wait(self.main.submit(prompt='x', expand=False))['status'], 'done')
                self.assertLess(time.monotonic() - began, 8)
                self.assertFalse(self.main.control(engine, chats=0, loads=0, unloads=0)['loaded'])  # The other tests count from zero.

    def test_a_stop_and_the_button_free_the_card_at_once(self):
        self.main.control('ollama_url', answer='人物：一位少年，站著', chats=0)
        self.addCleanup(self.main.control, 'ollama_url', delay=0)
        self.style('停下來', 'ollama')

        def press():
            self.send('停下來/run', {'step': 'describe', 'file': 'a.png'})

        def freed():
            self.until(lambda: self.lease()['state'] == 'free' and not self.main.control('ollama_url')['loaded'], 5)
        press()
        self.wait('停下來')
        self.stays()
        self.assertEqual(self.main.call('/api/gpu-release', {})[1]['lease']['state'], 'free')
        freed()
        press()
        self.wait('停下來')
        self.stays()
        press()  # It is stopped before it has asked anything.
        self.send('停下來/stop')
        self.assertRegex(self.wait('停下來')['run']['text'], '已停止')
        freed()
        self.main.control('ollama_url', delay=8, chats=0)
        press()
        self.until(lambda: self.main.control('ollama_url')['chats'])
        self.send('停下來/stop')
        self.assertRegex(self.wait('停下來')['run']['text'], '已停止')
        freed()

    def test_a_stop_counts_also_for_a_run_that_has_just_broken_off(self):
        """The page still shows it as going on, and the workbench would take it up within a minute."""
        self.main.control('ollama_url', answer='人物：一位少年，站著', delay=5, chats=0)
        self.addCleanup(self.main.control, 'ollama_url', delay=0)
        self.style('斷掉', 'ollama')
        self.send('斷掉/run', {'step': 'describe'})
        self.until(lambda: self.main.control('ollama_url')['chats'])
        pid = json.loads((self.home / 'run.json').read_text('utf-8'))['pid']
        os.kill(pid, signal.SIGTERM)
        self.until(lambda: noctq_lease.process_key(pid) is None)
        self.send('斷掉/stop')
        self.wait('斷掉')
        self.assertEqual(self.main.run('import noctq_training; print(noctq_training.take_up())'), 'False', 'nothing goes on by itself after a stop')
        self.main.control('ollama_url', delay=0)
        self.assertFalse(self.send('斷掉/run', {'step': 'describe'})['run']['stopping'])
        view = self.wait('斷掉')
        self.assertEqual((view['run']['failed'], view['pictures'][0]['words']), (False, '一位少年，站著。'), 'the person can go on')
        self.send('斷掉/stop')
        self.assertFalse((self.home / 'stop').exists(), 'there is nothing to stop any more')

    def test_how_long_a_model_stays_is_a_setting(self):
        for seconds in (0, 3):
            with self.subTest(seconds=seconds), tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
                env = Environment(folder, 'other', ollama=True, keep_model_seconds=seconds).start()
                try:
                    env.control('ollama_url', answer='人物：一位少年，站著')
                    self.style('時間', 'ollama', env)
                    self.send('時間/run', {'step': 'describe'}, env=env)
                    self.wait('時間', env)
                    seen, lease = env.control('ollama_url'), self.lease(env)
                    if not seconds:
                        self.assertEqual((seen['loaded'], seen['unloads'], lease['state']), (False, 1, 'free'), 'it is gone before the end of the run')
                        continue
                    self.stays(env)
                    env.board.kill()  # What it kept is still there for whoever comes next.
                    env.board.start()
                    self.assertFalse(env.call('/health')[1]['busy'])
                    self.send('時間/run', {'step': 'check', 'file': 'a.png'}, env=env)
                    self.wait('時間', env)
                    self.stays(env)
                    self.assertEqual([env.control('ollama_url')[k] for k in ('loads', 'unloads')], [1, 0])
                    self.until(lambda: self.lease(env)['state'] == 'free', 8)
                    self.assertFalse(env.control('ollama_url')['loaded'])
                finally:
                    env.stop()
        self.assertGreater(min(noctq_ollama.KEPT, noctq_basalt.LEFT), 300, 'the engines do not free it before the workbench does')

    def test_descriptions_can_be_emptied_and_come_back(self):
        self.send('重來/create')
        for name in 'abc':
            self.send('重來/picture', {'file': f'{name}.png', 'data': png(picture((640, 480 + ord(name))))})
        for name in 'ab':
            self.send('重來/words', {'file': f'{name}.png', 'words': f'{name} 的描述'})
        folder = self.home / '重來'
        training.put(folder / training.HINTS, json.dumps({'a.png': '看左邊', 'b.png': '看右邊'}))

        def words(body):
            view = self.send('重來/clear', body)
            return [p['words'] for p in view['pictures']], [p['hint'] for p in view['pictures']]
        self.assertEqual(words({'files': ['a.png']}), (['', 'b 的描述', ''], ['', '看右邊', '']))
        self.assertEqual(words({'files': ['a.png'], 'back': True})[0], ['a 的描述', 'b 的描述', ''])
        self.assertEqual(words({}), ([''] * 3, [''] * 3), 'all of them')
        self.assertEqual([p['older'] for p in self.send('重來/clear')['pictures']], [[], [], []], 'nothing stands behind them, and a second time changes nothing')
        self.send('重來/words', {'file': 'a.png', 'words': '新的'})
        self.assertEqual(words({'files': ['a.png', 'b.png', 'c.png'], 'back': True})[0], ['新的', 'b 的描述', ''], 'new words stay')
        self.assertEqual([p['older'] for p in self.send('重來/clear', {'files': ['c.png']})['pictures']], [['a 的描述'], [], []], 'what came back stands behind the new words')
        # What was there before goes and comes with them, in the same order.
        for text in ('b 第二版', 'b 第三版'):
            self.send('重來/words', {'file': 'b.png', 'words': text, 'keep': True})
        was = [(p['words'], p['older']) for p in self.send('重來/clear', {'files': []})['pictures']]
        self.assertEqual(was[1], ('b 第三版', ['b 的描述', 'b 第二版']))
        self.assertEqual([(p['words'], p['older']) for p in self.send('重來/clear')['pictures']], [('', [])] * 3)
        self.assertEqual([(p['words'], p['older']) for p in self.send('重來/clear', {'back': True})['pictures']], was)
        # Emptied by hand, a picture may still have older ones. They go too.
        self.send('重來/words', {'file': 'b.png', 'words': ''})
        self.assertEqual([(p['words'], p['older']) for p in self.send('重來/clear')['pictures']], [('', [])] * 3)
        self.assertEqual(self.send('重來/clear', {'back': True})['pictures'][1]['older'], was[1][1])
        self.send('重來/clear')
        training.keep_old(folder / 'b.png', '模型的第一版')
        self.assertEqual(self.send('重來/clear', {'files': [], 'back': True})['pictures'][1]['older'], ['模型的第一版'], 'only what came after it')
        self.send('重來/clear', {'files': ['../a.png']}, code=400)
        self.send('重來/forget')

    def test_all_pictures_can_be_removed_and_come_back(self):
        self.send('整批/create')
        for n, name in enumerate('abc'):
            self.send('整批/picture', {'file': f'{name}.png', 'data': png(picture((640, 480 + n)))})
        self.send('整批/words', {'file': 'a.png', 'words': '第一版'})
        self.send('整批/words', {'file': 'a.png', 'words': '第二版', 'keep': True})
        self.send('整批/settings', {'考題': ['b.png'], '不去背': ['c.png']})
        files, folder = ['a.png', 'b.png', 'c.png'], self.home / '整批'
        was = self.send('整批/clear', {'files': []})
        gone = self.send('整批/remove', {'files': files})
        self.assertEqual((gone['pictures'], gone['settings']['畫風說明']), ([], was['settings']['畫風說明']))
        now = self.send('整批/remove', {'files': files, 'back': True})
        self.assertEqual([{k: p[k] for k in ('file', 'words', 'older')} for p in now['pictures']], [{k: p[k] for k in ('file', 'words', 'older')} for p in was['pictures']])
        self.assertEqual([now['settings'][k] for k in ('考題', '不去背')], [['b.png'], ['c.png']])
        # Another picture under the same name costs neither of them.
        self.send('整批/remove', {'files': files})
        self.send('整批/picture', {'file': 'a.png', 'data': png(picture((700, 700)))})
        self.assertEqual([p['words'] for p in self.send('整批/remove', {'files': files, 'back': True})['pictures']], ['', '', ''])
        with Image.open(folder / 'a.png') as image:
            self.assertEqual(image.size, (700, 700))
        self.send('整批/remove', {'files': ['a.png']})
        aside = folder / training.REMOVED
        self.assertEqual({p.name for p in aside.glob('a*.png')}, {'a.png', 'a (2).png'})
        self.assertEqual((aside / 'a (2).txt').read_text('utf-8'), '第二版')
        self.assertEqual(training.noted(aside / training.OLDER / 'a (2).png.json')['words'], ['第一版'])
        self.send('整批/remove', {'files': ['b.png', '../a.png']}, code=400)
        self.assertTrue((folder / 'b.png').exists(), 'one bad name, and nothing moves')
        self.send('整批/forget')

    def test_a_run_hears_the_person_while_the_model_thinks(self):
        self.send('慢慢寫/create')
        self.addCleanup(self.send, '慢慢寫/forget')
        self.send('慢慢寫/settings', {'去背': False, '描述模型': 'clip', '檢查模型': 'clip', '描述長度': 'usual'})
        for name in 'abc':
            self.send('慢慢寫/picture', {'file': f'{name}.png', 'data': png(picture((640, 480 + ord(name))))})
            if name != 'a':
                self.send('慢慢寫/words', {'file': f'{name}.png', 'words': '一位少年'})
        folder = self.home / '慢慢寫'
        training.put(folder / training.HINTS, json.dumps({'b.png': '沒有照做的舊提示'}))
        self.main.control(steps_delay=2)  # Twenty seconds for each answer.
        self.addCleanup(self.main.control, steps_delay=.01)
        self.send('慢慢寫/run', {'step': 'describe', 'file': 'a.png'})
        self.send('慢慢寫/run', {'step': 'describe', 'file': 'b.png', 'hint': ''})
        self.assertEqual(training.noted(folder / training.HINTS), {}, 'the person took the old hint away')
        for hint in ('他看的是右邊', '', '他看的是左邊'):
            view = self.send('慢慢寫/run', {'step': 'describe', 'file': 'c.png', 'hint': hint})
        self.assertEqual((view['run']['waits'], view['pictures'][2]['hint']), (['b.png', 'c.png'], '他看的是左邊'), 'it waits once, with what was said last')
        run = self.main.call('/api/training')[1]['run']
        self.assertEqual((run['name'], run['waits']), ('慢慢寫', [{'place': 0, 'step': 'describe', 'file': 'b.png'}, {'place': 1, 'step': 'describe', 'file': 'c.png'}]))
        out = lambda **body: self.main.call('/api/training/' + training_path('慢慢寫/unqueue'), body)
        self.assertEqual([out(key=run['key'], places=wrong)[0] for wrong in (None, [], ['0'], [True])], [400] * 4)
        self.assertEqual((out(key='another run', places=[0])[0], out(key=run['key'], places=[7])[0]), (409, 409))
        code, view = out(key=run['key'], places=[0])
        self.assertEqual((code, view['run']['waits'], view['run']['places']), (200, ['c.png'], [[1, 'c.png']]))
        self.assertEqual(out(key=run['key'], places=[0])[0], 409, 'it is gone already')
        view = self.send('慢慢寫/run', {'step': 'describe', 'file': 'b.png'})
        self.assertEqual(view['run']['waits'], ['c.png', 'b.png'], 'and it can be asked for again')
        view = out(key=run['key'], places=[1])[1]
        self.assertEqual((view['run']['waits'], view['pictures'][2]['hint']), (['b.png'], '他看的是左邊'), 'what was said about the picture stays')
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline and not self.main.control()['asked']:
            time.sleep(.1)
        for body in ({'model': 'helper:test', 'messages': [{'role': 'user', 'content': 'x'}]}, {'model': 'Fast-35B-Uncensored', 'messages': [], 'prompt': 'x', 'keep_alive': 0}):
            code, answer = self.main.call('/ollama/v1/chat/completions', body, headers={'Origin': ''})
            self.assertEqual((code, answer['error']['message']), (503, 'NoctQ 正在寫訓練用的描述，做完就可以使用。'), 'another program would push the model out after every picture')
        began = time.monotonic()
        self.assertTrue(self.send('慢慢寫/stop')['run']['stopping'])
        view = self.wait('慢慢寫')
        self.assertLess(time.monotonic() - began, 10, 'it does not wait for the answer')
        self.assertEqual((view['run']['failed'], view['pictures'][0]['words'], view['pictures'][2]['hint']), (False, '', '他看的是左邊'))
        self.assertRegex(view['run']['text'], '已停止')
        self.main.control(steps_delay=.01)
        self.assertEqual(self.main.wait(self.main.submit(prompt='x', expand=False))['status'], 'done', 'the card is free again')

    def test_one_press_goes_from_the_words_to_the_training(self):
        self.main.control('ollama_url', answer='人物：一位少年，站著', unloads=0, chats=0, loaded=False)
        self.send('一次做完/create')
        self.send('一次做完/settings', {'描述長度': 'usual', '去背': False, '寫完就訓練': True, '自動修正': True})
        self.send('一次做完/picture', {'file': 'a.png', 'data': png(picture((640, 500)))})
        self.send('一次做完/settings', {'考題': ['a.png']})  # Nothing is left to learn from, so it stops before it needs the real card.
        self.send('一次做完/run', {'step': 'describe'})
        view = self.wait('一次做完')
        self.assertEqual([(p['words'], p['checked']) for p in view['pictures']], [('一位少年，站著。', True)])
        self.assertEqual((view['run']['step'], view['run']['failed']), ('train', True), 'it went on')
        self.assertIn('每一張圖都留作考題了', view['run']['text'])
        seen = self.main.control('ollama_url')
        self.assertEqual((seen['unloads'], seen['loaded']), (1, False), 'the model that wrote left the card first')
        self.assertEqual(self.main.wait(self.main.submit(prompt='x', expand=False))['status'], 'done', 'and the card is free again')

    def test_from_pictures_to_a_style_that_can_be_chosen(self):
        for bad in ('a:b', '..', ' '):
            self.send(f'{bad}/create', code=400)
        self.send('厚塗/words', {'file': 'a.png', 'words': 'x'}, code=404)
        self.assertEqual(self.send('厚塗/create')['next'], 'open')
        self.send('厚塗/settings', {'描述模型': 'builtin', '檢查模型': 'builtin', '描述長度': 'usual'})
        view = self.send('厚塗/picture', {'file': r'C:\pic\男孩.png', 'data': png(picture((640, 480)))})
        self.send('厚塗/picture', {'file': '男孩.png', 'data': png(picture((640, 480)))})  # The same one again.
        view = self.send('厚塗/picture', {'file': '男孩.png', 'data': png(picture((640, 520)))})
        self.assertEqual([(p['file'], p['small']) for p in view['pictures']], [('男孩-2.png', False), ('男孩.png', True)])
        self.send('厚塗/picture', {'file': 'x.png', 'data': 'aGVsbG8='}, code=400)
        self.assertEqual(view['next'], 'describe')
        self.send('厚塗/words', {'file': '男孩.png', 'words': ' 我寫的 '})
        self.send('厚塗/words', {'file': '../a.png', 'words': 'x'}, code=400)
        self.send('厚塗/run', {'step': 'describe'})
        view = self.wait('厚塗')
        self.assertFalse(view['run']['failed'], view['run'])
        self.assertEqual((view['next'], view['pictures'][1]['words'], view['uncut']), ('cut', '我寫的', ['男孩-2.png', '男孩.png']))
        self.assertTrue(view['pictures'][0]['words'])
        self.assertGreater(view['minutes'], 2)
        # All of the words again, and then a check of them. The check finds something in the first picture of two.
        self.send('厚塗/run', {'step': 'describe', 'all': True})
        self.assertNotEqual(self.wait('厚塗')['pictures'][1]['words'], '我寫的')
        self.send('厚塗/words', {'file': '男孩.png', 'words': '我寫的'})
        self.main.control(verdicts='1｜錯', instead='1｜模型看到的')
        self.send('厚塗/run', {'step': 'check'})
        view = self.wait('厚塗')
        self.assertFalse(view['run']['failed'], view['run'])
        self.assertEqual((view['pictures'][1]['checked'], view['pictures'][1]['doubts']), (True, [['我寫的', '模型看到的']]))
        # The subject is a step of its own. One picture can be done alone, and again when it is wrong.
        self.send('厚塗/run', {'step': 'cut', 'file': '男孩.png'})
        self.assertEqual(self.wait('厚塗')['uncut'], ['男孩-2.png'])
        self.send('厚塗/run', {'step': 'cut'})
        view = self.wait('厚塗')
        self.assertEqual(view['next'], 'train', view['run'])
        self.assertEqual([p['cut']['found'] for p in view['pictures']], [True, True])
        code, data = self.main.call('/api/training/' + training_path('厚塗/picture/男孩.png?of=cutout'), raw=True)
        self.assertEqual((code, data[8:12]), (200, b'WEBP'))
        code, data = self.main.call('/api/training/' + training_path('厚塗/picture/男孩.png?whole=1'), raw=True)
        with Image.open(io.BytesIO(data)) as image:
            self.assertEqual((code, list(image.size)), (200, view['pictures'][1]['size']))
        for file in ('男孩.png', '男孩-2.png'):  # The second one joins the run of the first.
            self.send('厚塗/run', {'step': 'cut', 'file': file})
        again = self.wait('厚塗')
        self.assertEqual((again['next'], again['run']['failed']), ('train', False), again['run'])
        self.assertTrue(all(a['cut']['made'] != b['cut']['made'] for a, b in zip(again['pictures'], view['pictures'])))
        self.send('厚塗/run', {'step': 'cut', 'file': 'none.png'}, code=400)
        self.assertEqual(self.send('厚塗/settings', {'不去背': ['男孩.png']})['pictures'][1]['cut'], None)
        self.send('厚塗/settings', {'不去背': []})
        # A picture leaves together with its words, and comes back with them.
        self.assertEqual(len(self.send('厚塗/remove', {'file': '男孩.png'})['pictures']), 1)
        self.assertEqual(self.send('厚塗/remove', {'file': '男孩.png', 'back': True})['pictures'][1]['words'], '我寫的')
        self.send('厚塗/settings', {'步數': -1}, code=400)
        self.assertEqual(self.send('厚塗/settings', {'步數': 700, '試畫': ['一隻貓']})['steps'], 700)
        # The training needs the real card. Its result is put here, and the scenes are drawn for real.
        (self.main.folder / 'comfy' / 'output' / 'loras').mkdir(parents=True, exist_ok=True)
        (self.main.folder / 'comfy' / 'output' / 'loras' / '厚塗-v1-700.safetensors').write_bytes(b'')
        self.assertEqual(self.main.call('/api/training/' + training_path('厚塗'))[1]['next'], 'try')
        self.send('厚塗/run', {'step': 'try'})
        view = self.wait('厚塗')
        self.assertFalse(view['run']['failed'], view['run'])
        self.assertEqual((view['next'], [r['steps'] for r in view['results']]), ('pick', [0, 700]))
        for path in (f"厚塗/picture/{view['results'][1]['pictures'][0]}?of=trial", '厚塗/picture/男孩.png'):
            code, data = self.main.call('/api/training/' + training_path(path), raw=True)
            self.assertEqual((code, data[:2]), (200, b'\xff\xd8'))
        size = sum(p.stat().st_size for p in (self.home / '厚塗').glob('*.png'))
        told = self.main.call('/api/training')[1]
        # When it was made, when it ended and how long it took are for the list of the last tasks.
        made, at, seconds = told['styles'][0].pop('made'), told['last'].pop('at'), told['last'].pop('seconds')
        self.assertTrue(time.time() - 600 < made <= at <= time.time() + 1 and 0 <= seconds < 600, (made, at, seconds))
        self.assertEqual(told, {'styles': [{'name': '厚塗', 'pictures': 2, 'bytes': size}], 'running': None,
                                'last': {'name': '厚塗', 'step': 'try', 'failed': False, 'stopped': False}})
        self.assertFalse(self.main.call('/health')[1]['busy'])

    def bring(self, file, data, code=200):
        origin = f'http://127.0.0.1:{self.main.board_port}'
        request = urllib.request.Request(origin + '/api/style-import?file=' + training_path(file), data=data,
                                         headers={'Origin': origin, 'X-NoctQ-Board': '1', 'Content-Type': 'application/octet-stream'})
        try:
            with _open(request, timeout=20) as reply:
                got, answer = reply.status, json.loads(reply.read())
        except urllib.error.HTTPError as exc:
            got, answer = exc.code, json.loads(exc.read())
        self.assertEqual(got, code, answer)
        return answer

    def export(self, code=200, **wanted):
        got, answer = self.main.call('/api/style-pack', wanted)
        self.assertEqual(got, code, answer)
        if code != 200:
            return answer['error']
        got, data = self.main.call(answer['url'], raw=True)
        self.assertEqual(got, 200, data[:200])
        return data

    def lora(self, name, words, more=b''):
        """A LoRA file with its own name and words, in the folder of the workbench."""
        about = json.dumps({'__metadata__': {'noctq_name': name.split('-v')[0], 'noctq_look': words}}).encode()
        data = len(about).to_bytes(8, 'little') + about + more
        folder = self.main.folder / 'comfy' / 'output' / 'loras'
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f'{name}.safetensors').write_bytes(data)
        return data

    def test_a_style_leaves_with_the_loras_that_were_ticked_and_comes_back(self):
        loras = self.main.folder / 'comfy' / 'output' / 'loras'
        first, second = self.lora('夜雨-v1-300', 'NQY，夜雨', b'1'), self.lora('夜雨-v2-600', 'NQY，夜雨第二版', b'2')
        files, shot = ['夜雨-v1-300.safetensors', '夜雨-v2-600.safetensors'], png(picture((64, 48)))
        style = {'name': '夜雨2.5D：我的', 'text': 'NQY，夜雨', 'soft': True, 'lora': files[1],
                 'loras': [{'file': files[0], 'strength': 1, 'text': '', 'soft': False}, {'file': files[1], 'strength': .8, 'text': 'NQY，夜雨第二版', 'soft': True}]}
        packed = self.export(**style, cover=shot, pictures=[shot, shot])
        with zipfile.ZipFile(io.BytesIO(packed)) as z:
            self.assertEqual(sorted(z.namelist()), sorted('夜雨2.5D：我的/' + x for x in (
                '畫風.json', '畫風圖/預覽.png', '畫風圖/參考圖-1.png', '畫風圖/參考圖-2.png', *('畫風檔/' + f for f in files))))
        expected = {'kind': 'style', **style, 'cover': shot, 'pictures': [shot, shot], 'training': None}
        self.assertEqual(self.bring('x.zip', packed), expected, 'what is there already is used again')
        self.assertEqual(sorted(p.name for p in loras.glob('夜雨*')), files)
        # In another workbench: one file is missing, and another one has the name of the second.
        (loras / files[0]).unlink()
        (loras / files[1]).write_bytes(b'mine')
        there = self.bring('x.zip', packed)
        self.assertEqual((there['lora'], [x['file'] for x in there['loras']]), ('夜雨-v2-600-2.safetensors', [files[0], '夜雨-v2-600-2.safetensors']))
        self.assertEqual([(loras / f).read_bytes() for f in (*files, '夜雨-v2-600-2.safetensors')], [first, b'mine', second])
        # Without a LoRA it is a style of words and pictures. No training folder comes from it.
        words = {'name': '字', 'text': '細線'}
        self.assertEqual(self.bring('x.zip', self.export(**words)), {'kind': 'style', **words, 'soft': False, 'lora': None, 'loras': [], 'cover': None, 'pictures': [], 'training': None})
        self.assertFalse([p for p in self.home.iterdir() if p.name.startswith(('夜雨', '字', '.import'))])
        for bad, said in (({**words, 'loras': [{'file': 'none.safetensors'}]}, '找不到這些 LoRA'), ({**words, 'loras': [{'file': '../a.safetensors'}]}, '格式'), ({'name': 'a'}, '沒有可以匯出'),
                          ({**words, 'training': '沒有這個'}, '找不到這個訓練'), ({**words, 'cover': 'aGVsbG8='}, '沒有匯出'), ({**words, 'loras': 'x'}, '格式')):
            self.assertIn(said, self.export(400, **bad))
        self.assertEqual(self.main.call('/api/style-pack/none')[0], 404)
        for path in loras.glob('夜雨*'):
            path.unlink()

    def test_a_backup_brings_everything_back(self):
        loras = self.main.folder / 'comfy' / 'output' / 'loras'
        loras.mkdir(parents=True, exist_ok=True)
        about = json.dumps({'__metadata__': {'noctq_name': '水彩', 'noctq_look': 'NQW，水彩插畫'}}).encode()
        result = len(about).to_bytes(8, 'little') + about + b'numbers'
        self.send('水彩/create')
        self.send('水彩/picture', {'file': '船.png', 'data': png(picture((640, 480)))})
        self.send('水彩/words', {'file': '船.png', 'words': '一艘船'})
        self.send('水彩/settings', {'步數': 650, '試畫': ['一隻貓'], '代號': 'NQW'})
        self.send('水彩/run', {'step': 'cut'})
        self.wait('水彩')
        (loras / '水彩-v1-650.safetensors').write_bytes(result)
        recipe = self.home / '水彩' / training.RECIPES / '水彩-v1.json'
        recipe.parent.mkdir()
        recipe.write_text('{"模型": 1}', 'utf-8')
        folder = self.home / '水彩'
        training.keep_old(folder / '船.png', '一艘紅色的船')
        training.keep_fix(folder / '船.png', '一艘船，紅色的帆', '一艘船', [['紅色的帆', '']])
        training.keep_points(folder, {'描述方向': '', '描述長度': 'rich'}, '船身，帆')
        self.send('水彩/run', {'step': 'try'})
        before = self.wait('水彩')
        self.assertEqual(before['next'], 'pick', before['run'])
        self.assertEqual((before['pictures'][0]['older'], before['pictures'][0]['fixes'], before['points']), (['一艘紅色的船'], [['紅色的帆', '']], '船身，帆'))
        # The style may have another name than its training.
        style = {'name': '水彩的', 'text': 'NQW，水彩插畫', 'soft': True, 'lora': '水彩-v1-650.safetensors', 'loras': [{'file': '水彩-v1-650.safetensors', 'strength': 1, 'text': '', 'soft': False}]}
        packed, bare, old = self.export(**style, training='水彩'), self.export(training='水彩'), io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(packed)) as z, zipfile.ZipFile(old, 'w') as before_styles:
            self.assertEqual({n.split('/')[1] for n in z.namelist()}, {'船.png', '船.txt', training.SETTINGS, training.TRIALS, training.CUTOUTS, training.RECIPES, training.POINTS, '畫風檔', '畫風.json'})
            self.assertEqual(z.read('水彩/畫風檔/水彩-v1-650.safetensors'), result)
            for info in z.infolist():
                if not info.filename.endswith('畫風.json'):
                    before_styles.writestr(info, z.read(info))
        with zipfile.ZipFile(io.BytesIO(bare)) as z:
            self.assertEqual({n.split('/')[1] for n in z.namelist()}, {'船.png', '船.txt', training.SETTINGS, training.TRIALS, training.CUTOUTS, training.RECIPES, training.POINTS}, 'the pictures alone')

            self.assertFalse([n for n in z.namelist() if '紅色' in z.read(n).decode('utf-8', 'ignore')], 'words that were replaced do not leave with it')
        before['pictures'][0].update(older=[], fixes=[])

        def same(view, name):
            for key in ('pictures', 'settings', 'steps', 'look', 'scenes', 'next', 'points'):
                mine = [{**p, 'made': 0, 'cut': p['cut']['found']} for p in view[key]] if key == 'pictures' else view[key]
                theirs = [{**p, 'made': 0, 'cut': p['cut']['found']} for p in before[key]] if key == 'pictures' else before[key]
                self.assertEqual(mine, theirs, key)
            self.assertEqual([r['file'] for r in view['results']], [None, f'{name}-v1-650.safetensors'])
            self.assertTrue(all(all(r['pictures']) for r in view['results']), view['results'])
        # Beside the one that is there, under the next free name. Then in its own place, after the pictures were deleted.
        back = {'kind': 'style', **style, 'cover': None, 'pictures': []}
        self.assertEqual(self.bring('x.zip', packed), {**back, 'training': '水彩-2'}, 'the style keeps the file that it had')
        same(self.main.call('/api/training/' + training_path('水彩-2'))[1], '水彩-2')
        self.assertEqual((self.home / '水彩-2' / training.RECIPES / '水彩-2-v1.json').read_text('utf-8'), '{"模型": 1}')
        self.assertEqual((loras / '水彩-2-v1-650.safetensors').read_bytes(), result)
        self.assertNotIn('水彩', [s['name'] for s in self.send('水彩/forget')['styles']])
        self.assertTrue((loras / '水彩-v1-650.safetensors').exists(), 'a style that is in use stays')
        self.assertEqual(self.bring('x.zip', old.getvalue()), {'kind': 'training', 'name': '水彩'}, 'a backup from before the styles were in it')
        same(self.main.call('/api/training/' + training_path('水彩'))[1], '水彩')
        # In another workbench, where a training of the same name has other results, both go by the new name.
        (loras / '水彩-v1-650.safetensors').write_bytes(b'mine')
        (loras / '水彩-2-v1-650.safetensors').unlink()
        self.send('水彩-2/forget')
        there = self.bring('x.zip', packed)
        self.assertEqual((there['training'], there['lora']), ('水彩-2', '水彩-2-v1-650.safetensors'))
        (loras / '水彩-v1-650.safetensors').write_bytes(result)
        # A result alone. The same file is there once, another one with its name stands beside it.
        style = {'kind': 'lora', 'name': '水彩', 'text': 'NQW，水彩插畫'}
        self.assertEqual(self.bring('水彩-v1-650 (1).safetensors', result), {**style, 'file': '水彩-v1-650.safetensors'})
        self.assertEqual(self.bring('水彩-v1-650.safetensors', result + b'!'), {**style, 'file': '水彩-v1-650-2.safetensors'})
        for name in ('水彩', '水彩-2'):
            self.send(name + '/forget')

    def test_a_style_file_is_kept_from_a_path(self):
        def file(words, name='色鉛筆'):
            head = json.dumps({'__metadata__': {'noctq_name': name, 'noctq_look': words}}).encode()
            return len(head).to_bytes(8, 'little') + head

        def take(path, code=200):
            got, answer = self.main.call('/api/style-file', {'path': str(path)})
            self.assertEqual(got, code, answer)
            return answer
        cloud, loras = Path(self.temporary.name) / '雲端 硬碟', self.main.folder / 'comfy' / 'output' / 'loras'
        cloud.mkdir()
        source = cloud / '色鉛筆.safetensors'
        source.write_bytes(file('透明的色鉛筆'))
        expected = {'kind': 'lora', 'file': '色鉛筆.safetensors', 'name': '色鉛筆', 'text': '透明的色鉛筆', 'path': str(source)}
        self.assertEqual(take(f'  "{source}" '), expected, 'the quotes of Explorer are no part of the path')
        self.assertEqual(take(source), expected, 'the same file is not kept twice')
        # A new version stands beside the old one, because pictures and other styles still name that.
        source.write_bytes(file('濃的色鉛筆'))
        self.assertEqual(take(source)['file'], '色鉛筆-2.safetensors')
        source.unlink()
        self.assertEqual({p.name: p.read_bytes() for p in loras.glob('色鉛筆*')},
                         {'色鉛筆.safetensors': file('透明的色鉛筆'), '色鉛筆-2.safetensors': file('濃的色鉛筆')}, 'both stay when the source is away')
        before = sorted(loras.iterdir())
        (cloud / 'a.safetensors').write_bytes(b'hello')
        (cloud / 'b.zip').write_bytes(b'PK\3\4')
        for path, words in ((source, '找不到'), (cloud, '資料夾'), (cloud / 'a.safetensors', '不是 LoRA'), (cloud / 'b.zip', '不完整'),
                            ('色鉛筆.safetensors', '完整的路徑'), ('', '完整的路徑'), ('https://example.com/a.safetensors', '網址')):
            self.assertIn(words, take(path, code=400)['error'])
        self.assertEqual(sorted(loras.iterdir()), before)
        shutil.rmtree(cloud)

    def ask(self, what, path, code=200):
        got, answer = self.main.call('/api/style-' + what, {'path': path and str(path)})
        self.assertEqual(got, code, answer)
        return answer if code == 200 else answer['error']

    def test_an_exported_style_comes_in_by_its_path(self):
        loras, there = self.main.folder / 'comfy' / 'output' / 'loras', self.main.downloads / '給 手機'
        there.mkdir()
        self.lora('晨霧-v1-300', 'NQF，晨霧', b'1' * 3_000_000)
        self.send('晨霧/create')
        self.send('晨霧/picture', {'file': '船.png', 'data': png(picture((640, 480)))})
        shot = png(picture((64, 48)))
        style = {'name': '晨霧', 'text': 'NQF，晨霧', 'soft': False, 'lora': '晨霧-v1-300.safetensors', 'loras': [{'file': '晨霧-v1-300.safetensors', 'strength': 1, 'text': '', 'soft': False}]}
        (there / '晨霧.zip').write_bytes(self.export(**style, cover=shot, training='晨霧'))
        self.send('晨霧/forget')
        (loras / '晨霧-v1-300.safetensors').unlink()
        expected = {'kind': 'style', **style, 'cover': shot, 'pictures': [], 'training': '晨霧'}
        self.assertEqual(self.ask('file', f' "{there / "晨霧.zip"}"\n'), expected, 'the quotes of Explorer are no part of the path')
        self.assertTrue((loras / '晨霧-v1-300.safetensors').is_file())
        self.send('晨霧/forget')
        self.assertEqual(self.bring('晨霧.zip', (there / '晨霧.zip').read_bytes()), expected, 'the same as when a page sends it')
        self.send('晨霧/forget')
        self.assertFalse([p for p in self.home.iterdir() if p.name.startswith(('.import', '晨霧'))])
        shutil.rmtree(there)

    def test_the_folders_of_the_computer_can_be_looked_through(self):
        there = self.main.downloads / '找檔案'
        for folder in ('b 夾', 'A 夾', '.git', '藏起來'):
            (there / folder).mkdir(parents=True)
        for n, name in enumerate(('舊.zip', '新.SAFETENSORS', 'c.txt', '雲.zip')):
            (there / name).write_bytes(b'x' * (n + 1))
            os.utime(there / name, (1000 + n, 1000 + n))
        kernel = ctypes.WinDLL('kernel32')
        kernel.SetFileAttributesW(str(there / '藏起來'), 0x2)
        kernel.SetFileAttributesW(str(there / '雲.zip'), 0x1000)  # As a cloud drive marks a file that it has not brought down.
        found = self.ask('folder', f'"{there}"')
        self.assertEqual((found['path'], found['up']), (str(there), str(self.main.downloads)))
        self.assertEqual([(f['name'], f['path'], f['bytes'], f['time'], f['away']) for f in found['files']],
                         [('雲.zip', str(there / '雲.zip'), 4, 1003, True), ('新.SAFETENSORS', str(there / '新.SAFETENSORS'), 2, 1001, False), ('舊.zip', str(there / '舊.zip'), 1, 1000, False)], 'the newest first')
        self.assertEqual([f['name'] for f in found['folders']], ['A 夾', 'b 夾', '.git', '藏起來'], 'what Windows hides comes last')
        # It begins with the downloads. Above a drive is the computer itself.
        self.assertEqual(self.ask('folder', '')['path'], str(self.main.downloads))
        self.assertEqual(self.ask('folder', None), {'path': None, 'up': None, 'files': [], 'folders': [{'name': '下載', 'path': str(self.main.downloads)}]})
        self.assertEqual(self.ask('folder', there / '舊.zip'), {'file': str(there / '舊.zip')}, 'a file is there to be brought in')
        for path, words in ((there / '沒有', '找不到這個檔案或資料夾'), (there / 'a?b', '找不到'), ('找檔案', '完整的路徑'), ('https://example.com/a.zip', '網址')):
            self.assertIn(words, self.ask('folder', path, 400))
        # What cannot be read says why, and what to do: a folder of somebody else, a file that is in use, and one that is still in the cloud.
        subprocess.run(['icacls', there / 'b 夾', '/deny', '*S-1-1-0:(RD)'], check=True, capture_output=True)
        try:
            self.assertIn('Windows 不讓工作台看這個資料夾', self.ask('folder', there / 'b 夾', 400))
        finally:
            subprocess.run(['icacls', there / 'b 夾', '/remove:d', '*S-1-1-0'], check=True, capture_output=True)
        kernel.CreateFileW.restype, kernel.CloseHandle.argtypes = ctypes.c_void_p, [ctypes.c_void_p]
        for name, words in (('舊.zip', '別的程式正在用它'), ('雲.zip', '還在雲端')):
            held = kernel.CreateFileW(str(there / name), 0x80000000, 0, None, 3, 0, None)  # Nobody else may open it.
            self.assertNotEqual(held, ctypes.c_void_p(-1).value)
            try:
                self.assertIn(words, self.ask('file', there / name, 400))
            finally:
                kernel.CloseHandle(held)
        self.assertIn('不是 LoRA', self.ask('file', there / '雲.zip', 400), 'and it is read as soon as it can be')
        shutil.rmtree(there)

    def test_a_training_is_deleted_as_a_whole(self):
        self.send('雲/create')
        self.send('雲/picture', {'file': '雲.png', 'data': png(picture((640, 480)))})
        folder, path = self.home / '雲', self.home / '雲' / training.LOG
        with path.open('ab'):  # As a run that is just about to end.
            with mock.patch.object(training, 'HOME', self.home), mock.patch.object(training.time, 'monotonic', side_effect=[0, 99]):
                self.assertRaises(PermissionError, training.forget, folder) if os.name == 'nt' else None
            self.assertTrue((folder / '雲.png').exists())
            closing = threading.Event()
            threading.Timer(.6, closing.set).start()
            answer = threading.Thread(target=self.send, args=('雲/forget',))
            answer.start()
            closing.wait(5)
        answer.join(20)
        self.assertFalse(folder.exists())
        self.assertFalse(list(self.home.glob('.removed-*')))

    def test_a_file_that_is_no_backup_changes_nothing(self):
        def packed(**files):
            out = io.BytesIO()
            with zipfile.ZipFile(out, 'w') as z:
                for name, data in files.items():
                    z.writestr(name, data)
            return out.getvalue()
        image = io.BytesIO()
        picture((64, 64)).save(image, 'PNG')
        self.main.call('/api/training')
        before = sorted(str(p) for p in self.main.folder.rglob('*') if 'log' not in p.name)
        good = packed(**{'夜景/a.png': image.getvalue(), '夜景/a.txt': '一座橋'})
        half = image.getvalue()[:len(image.getvalue()) * 2 // 3]  # A download that was cut off would end every step of the training.
        for name, data in (('a.zip', good[:60]), ('a.zip', packed(**{'a/b.txt': 'words'})), ('a.zip', packed(**{'a/b.png': b'no picture'})), ('a.zip', packed(**{'a/b.png': half})),
                           ('a.safetensors', b'hello'), ('a.safetensors', b''), ('a.zip', packed(**{'a/畫風.json': 'x'})), ('a.zip', packed(**{'a/畫風.json': '{"name": "a"}'})),
                           ('a.zip', packed(**{'a/畫風.json': '{"name": "a", "text": "b"}', 'a/畫風圖/預覽.jpg': b'x'})), ('a.zip', packed(**{'a/../../../b.png': image.getvalue()}))):
            self.bring(name, data, code=400)
        self.assertEqual(sorted(str(p) for p in self.main.folder.rglob('*') if 'log' not in p.name), before)
        # Pictures that the person packed without a folder are a training too. Its name is the name of the file.
        self.assertEqual(self.bring('夜景.zip', packed(**{'a.png': image.getvalue(), 'a.txt': '一座橋', 'run.exe': b'x'}))['name'], '夜景')
        # A result of another training stays out, also when one with its name is there.
        loras = self.main.folder / 'comfy' / 'output' / 'loras'
        loras.mkdir(parents=True, exist_ok=True)
        (loras / '別的-v1-5.safetensors').write_bytes(b'mine')
        other = packed(**{'橋/a.png': image.getvalue(), '橋/畫風檔/別的-v1-5.safetensors': b'other', '橋/畫風檔/別的-v1-6.safetensors': b'other'})
        self.assertEqual(self.bring('x.zip', other)['name'], '橋')
        self.assertEqual({p.name: p.read_bytes() for p in loras.glob('別的*')}, {'別的-v1-5.safetensors': b'mine'})
        self.send('橋/forget')
        view = self.main.call('/api/training/' + training_path('夜景'))[1]
        self.assertEqual(([p['words'] for p in view['pictures']], view['next']), (['一座橋'], 'cut'))
        self.assertFalse(list((self.home / '夜景').glob('*.exe')))
        self.send('夜景/forget')


def training_path(path):
    from urllib.parse import quote
    return quote(path, safe='/?=')


if __name__ == '__main__':
    unittest.main()
