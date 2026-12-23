"""The parts of the training tool that need no graphics card: pictures, settings, what comes next and the saved files."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import train_style as tool


class TrainStyle(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(mock.patch.multiple(tool, HOME=self.root / 'style-training', LORAS=self.root / 'loras'))
        self.folder = tool.HOME / '我的'
        self.folder.mkdir(parents=True)
        tool.LORAS.mkdir()

    def add(self, name='a.png', size=(800, 600), image=None):
        (image or Image.new('RGB', size, (120, 90, 60))).save(self.folder / name)
        return self.folder / name

    def test_the_corners_of_a_rounded_screenshot_are_cut_off(self):
        image = Image.new('RGBA', (400, 300), (0, 0, 0, 0))
        ImageDraw.Draw(image).rounded_rectangle((0, 0, 399, 299), 20, (200, 100, 50, 255))
        seen = tool.opened(self.add(image=image))
        self.assertEqual(seen.mode, 'RGB')
        self.assertEqual({seen.getpixel(p) for p in ((0, 0), (seen.width - 1, 0), (0, seen.height - 1), (seen.width - 1, seen.height - 1))}, {(200, 100, 50)})
        self.assertGreater(seen.width, 360)
        self.assertEqual(tool.opened(self.add()).size, (800, 600))

    def test_a_picture_keeps_its_shape_and_a_small_one_grows_at_most_twice(self):
        for size, wanted in (((4000, 3000), (896, 672)), ((3000, 4000), (672, 896)), ((350, 256), (704, 512)), ((768, 768), (768, 768))):
            with self.subTest(size=size):
                self.assertEqual(tool.fitted(Image.new('RGB', size), 768).size, wanted)

    def test_the_settings_follow_the_number_of_pictures_until_somebody_sets_them(self):
        self.add()
        first = tool.settings(self.folder)
        self.assertEqual((first['steps'], first['look']), (600, 'NQSTYLE，日系 2.5D 厚塗插畫'))
        for n in range(29):
            self.add(f'{n}.png', (64, 64))
        self.assertEqual(tool.settings(self.folder)['steps'], 2000)
        path = self.folder / tool.SETTINGS
        path.write_text(json.dumps({'代號': 'AB1', '畫風說明': '水彩', '步數': 900, '每幾步存一份': 300}, ensure_ascii=False), 'utf-8')
        own = tool.settings(self.folder)
        self.assertEqual((own['steps'], own['every'], own['look'], own['容量']), (900, 300, 'AB1，水彩', 16))
        path.write_text('{', 'utf-8')
        with self.assertRaisesRegex(SystemExit, '格式有誤'):
            tool.settings(self.folder)

    def test_the_menu_offers_the_step_that_is_missing(self):
        self.assertEqual(tool.next_step('我的'), 'open')
        picture = self.add()
        self.assertEqual(tool.next_step('我的'), 'describe')
        picture.with_suffix('.txt').write_text('一位學生', 'utf-8')
        self.assertEqual(tool.next_step('我的'), 'train')
        for file in ('我的-v1-1000', '我的-v2-1000', '我的-v2-200', '我的二-v9-5'):
            (tool.LORAS / f'{file}.safetensors').write_bytes(b'')
        self.assertEqual(tool.saved('我的'), [(200, '我的-v2-200.safetensors'), (1000, '我的-v2-1000.safetensors')])
        os.utime(picture, (1, 1))
        os.utime(picture.with_suffix('.txt'), (1, 1))
        self.assertEqual(tool.next_step('我的'), 'try')
        self.add('new.png')  # One picture more: it needs its words, and then everything is trained again.
        self.assertEqual(tool.next_step('我的'), 'describe')

    def test_a_changed_scene_is_drawn_again_and_the_others_are_kept(self):
        (tool.LORAS / '我的-v1-600.safetensors').write_bytes(b'')
        path, drawn = self.folder / tool.SETTINGS, []

        def draw(prompt, look, lora, target):
            drawn.append((prompt, lora))
            Image.new('RGB', (640, 480)).save(target)

        with mock.patch.object(tool, 'draw', draw), mock.patch.object(tool, 'say'):
            for scenes in (['貓', '狗'], ['貓', '狗'], ['貓', '鳥']):
                path.write_text(json.dumps({'試畫': scenes}, ensure_ascii=False), 'utf-8')
                sheet = tool.attempt('我的')
        file = '我的-v1-600.safetensors'
        self.assertEqual(drawn, [('貓', None), ('狗', None), ('貓', file), ('狗', file), ('鳥', None), ('鳥', file)])
        with Image.open(sheet) as image:
            self.assertEqual(image.size, (1296, 1016))

    def test_words_that_somebody_wrote_stay(self):
        self.add('a.png').with_suffix('.txt').write_text('我寫的', 'utf-8')
        self.add('b.png')

        async def answer(system, text, **options):
            self.assertTrue(options['png'].startswith(b'\x89PNG'))
            return '一位\n學生 ', True

        with mock.patch.object(tool, 'ask', answer), mock.patch.object(tool, 'say'):
            tool.describe('我的')
        self.assertEqual([(self.folder / n).read_text('utf-8') for n in ('a.txt', 'b.txt')], ['我寫的', '一位 學生'])

    def test_training_waits_for_the_words_of_every_picture(self):
        self.add()
        with mock.patch.object(tool, 'say'), self.assertRaisesRegex(SystemExit, 'a.png'):
            tool.train('我的')

    def test_a_missing_service_ends_with_a_plain_message(self):
        self.add()
        with mock.patch.object(tool, 'ask', side_effect=OSError('refused')), mock.patch.object(tool, 'say'), self.assertRaisesRegex(SystemExit, '確認工作台已啟動'):
            tool.main(['describe', '我的'])


if __name__ == '__main__':
    unittest.main()
