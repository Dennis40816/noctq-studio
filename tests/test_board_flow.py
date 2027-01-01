"""The whole path from the HTTP request to the finished PNG, with a synthetic ComfyUI."""
import base64
import hashlib
import html
import io
import json
import os
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import unittest.mock
import urllib.error
import urllib.parse
import urllib.request
import uuid
from contextlib import closing
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_styles
from noctq_workflow_receipt import validate_graph
from lab import Environment, Service, free_port, mask, picture, png
from noctq_lease import Lease, process_key
from noctq_owned_png import without_text
from noctq_supervise import keep
from scenes import fill


class BoardFlow(unittest.TestCase):
    GROUP = 3

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.lease = Path(cls.temporary.name) / 'shared-lease'
        cls.main = Environment(cls.temporary.name, 'main', cls.lease).start()

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def setUp(self):
        self.main.control(mode='ok', steps_delay=.01, history_errors=0, lose_reply=False, writer='')

    def batch_end(self):
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            listing = self.main.call('/api/jobs')[1]
            if listing['last_batch']:
                return listing
            time.sleep(.1)
        self.fail('the batch did not end')

    def test_page_has_settings_and_no_placeholders(self):
        code, page = self.main.call('/', raw=True)
        text = page.decode()
        self.assertEqual(code, 200)
        self.assertNotIn('{{', text)
        self.assertIn(self.main.settings['comfy_url'], text)
        self.assertNotIn(self.temporary.name, text)
        for name in ('board.css', 'board.js', 'talk.js'):
            there = (Path(__file__).resolve().parents[1] / 'board_ui' / name).is_file()
            self.assertEqual(self.main.call('/static/' + name, raw=True)[0], 200 if there else 404, name)

    def test_text_to_image_records_where_the_time_went(self):
        job = self.main.wait(self.main.submit())
        self.assertEqual(job['status'], 'done', job)
        self.assertEqual(job['result']['size'], [1920, 1080])
        self.assertIn('sample', job['result']['timing'])
        self.assertGreaterEqual(job['result']['timing']['total'], job['result']['timing']['sample'])

    def test_a_running_job_shows_its_newest_step_and_forgets_it_afterwards(self):
        self.main.control(steps_delay=.15)
        jid = self.main.submit()
        job = self.main.wait(jid, states=('running',), where=lambda j: j.get('preview', 0) > 1)
        self.assertGreater(job['step'], 0)
        code, body = self.main.call('/api/preview/' + jid, raw=True)
        self.assertEqual((code, body[:2]), (200, b'\xff\xd8'))
        self.main.control(steps_delay=.01)
        job = self.main.wait(jid)
        self.assertNotIn('preview', job)
        self.assertEqual(self.main.call('/api/preview/' + jid, raw=True)[0], 204)

    def test_edit_with_reference(self):
        job = self.main.wait(self.main.submit(upload=png(picture())))
        self.assertEqual(job['status'], 'done', job)
        code, body = self.main.call('/image/' + job['id'], raw=True)
        self.assertEqual((code, body[:4]), (200, b'\x89PNG'))

    def test_an_edit_of_a_drawn_picture_does_not_pack_it_again(self):
        first = self.main.wait(self.main.submit())
        drawn = (self.main.folder / 'comfy/output' / Path(first['result']['image_path']).name).read_bytes()
        job = self.main.wait(self.main.submit(prompt='make it blue', previous=first['id']))
        self.assertEqual(job['status'], 'done', job)
        kept = (self.main.folder / 'data/references' / f"board-{job['id']}.png").read_bytes()
        self.assertEqual(kept, without_text(drawn))
        graph = json.loads(Image.open(io.BytesIO(self.main.call('/image/' + job['id'], raw=True)[1])).text['prompt'])
        self.assertEqual([n['is_changed'] for n in graph.values() if n['class_type'] == 'LoadImage'], [[hashlib.sha256(kept).hexdigest()]], 'ComfyUI got the same file')
        with Image.open(io.BytesIO(kept)) as a, Image.open(io.BytesIO(drawn)) as b:
            self.assertEqual((a.text, a.tobytes()), ({}, b.tobytes()))
        # A file from outside is packed anew.
        job = self.main.wait(self.main.submit(prompt='make it blue', upload=base64.b64encode(drawn).decode()))
        kept = (self.main.folder / 'data/references' / f"board-{job['id']}.png").read_bytes()
        self.assertNotEqual(kept, without_text(drawn))
        self.assertEqual(Image.open(io.BytesIO(kept)).tobytes(), Image.open(io.BytesIO(drawn)).tobytes())

    def finished(self, job):
        self.assertEqual(job['status'], 'done', job.get('error'))
        with Image.open(self.main.folder / 'comfy/output' / Path(job['result']['image_path']).name) as image:
            image.load()
            return image.copy()

    def test_solid_pictures_have_no_alpha_channel(self):
        self.assertEqual(self.finished(self.main.wait(self.main.submit())).mode, 'RGB')

    def test_a_transparent_picture_stays_transparent(self):
        job = self.main.wait(self.main.submit(prompt='一隻卡通企鵝', backdrop='none', aspect='1:1'))
        image = self.finished(job)
        self.assertEqual((image.mode, image.getpixel((2, 2))[3], image.getpixel((image.width // 2, image.height // 2))[3]), ('RGBA', 0, 255))
        self.assertEqual((job['prompt'], job['result']['checks']['level'], job['result']['alpha']), ('一隻卡通企鵝', 'ok', True))
        with Image.open(io.BytesIO(self.main.call(job['result']['thumb_url'], raw=True)[1])) as small:
            self.assertEqual(small.convert('RGBA').getpixel((2, 2))[3], 0)
        self.main.control(mode='same')
        solid = self.main.wait(self.main.submit(prompt='一隻卡通企鵝', backdrop='none'))
        self.assertEqual(solid['result']['checks']['items'][0]['code'], 'opaque')

    def test_the_background_of_a_picture_can_be_removed(self):
        first = self.main.wait(self.main.submit())
        job = self.main.wait(self.main.submit(prompt='', previous=first['id'], backdrop='none', preset='quality'))
        image = self.finished(job)
        self.assertEqual((image.mode, image.getpixel((2, 2))[3], job['result']['checks']['level']), ('RGBA', 0, 'ok'))
        self.assertEqual((job['prompt'], job['result']['alpha']), ('去掉背景，只留下主體。', True))
        named = self.main.wait(self.main.submit(prompt='左邊的杯子', reference_from=job['id'], backdrop='none'))
        self.assertEqual((named['status'], named['prompt']), ('done', '左邊的杯子'))

    def test_a_tile_keeps_its_render_size(self):
        job = self.main.wait(self.main.submit(backdrop='tile', aspect='16:9', preset='draft'))
        self.assertEqual((job['status'], job['result']['size']), ('done', [1536, 864]))

    def test_extending_keeps_the_pixels_of_the_original(self):
        base = picture((960, 640))
        job = self.main.wait(self.main.submit(prompt='', upload=png(base), extend='9:16', preset='draft'))
        image, extended = self.finished(job), job['result']['extended']
        left, top, right, bottom = extended['box']
        self.assertTrue(extended['kept'] and image.height > image.width)
        middle = image.crop((left + 40, top + 40, right - 40, bottom - 40))
        wanted = base.resize((right - left, bottom - top), Image.Resampling.LANCZOS).crop((40, 40, right - left - 40, bottom - top - 40))
        self.assertEqual(middle.tobytes(), wanted.tobytes())
        self.assertEqual((job['prompt'], job['result']['checks']['level']), ('把畫面自然延伸到 9:16。', 'ok'))
        self.assertLess(job['result']['checks']['unpainted_share'], .05)
        again = self.main.wait(self.main.submit(prompt='改成下雪的夜晚', reference_from=job['id'], extend='1:1', preset='draft'))
        self.assertEqual((again['status'], again['result']['extended']['kept']), ('done', False))
        self.main.control(mode='same')
        grey = self.main.wait(self.main.submit(prompt='', upload=png(base), extend='9:16', preset='draft'))
        self.assertEqual(grey['result']['checks']['items'][0]['code'], 'unpainted')

    def test_refining_keeps_the_picture_and_makes_it_larger(self):
        first = self.main.wait(self.main.submit(preset='draft', aspect='4:3'))
        job = self.main.wait(self.main.submit(prompt=first['prompt'], previous=first['id'], refine=True))
        self.assertEqual((job['status'], job['result']['refined'], job['result']['checks']['level']), ('done', True, 'ok'), job.get('error'))
        self.assertGreater(job['result']['size'][0], first['result']['size'][0] * 1.5)
        code, answer = self.main.call('/api/jobs', {'prompt': '', 'previous': job['id'], 'refine': True})
        self.assertEqual((code, '最大尺寸' in answer['error']), (400, True))
        self.main.control(mode='tint')
        other = self.main.wait(self.main.submit(prompt='', previous=first['id'], refine=True))
        self.assertEqual(other['result']['checks']['items'][0]['code'], 'drifted')

    def test_new_kinds_are_refused_where_they_make_no_sense(self):
        image, words = png(picture()), 'x'
        for extra in ({'extend': '9:16'}, {'refine': True}, {'upload': image, 'backdrop': 'tile'}, {'backdrop': 'red'},
                      {'upload': image, 'backdrop': 'none', 'extend': '1:1'}, {'upload': image, 'upload2': image, 'backdrop': 'none'},
                      {'upload': image, 'extend': '4:3'}, {'upload': image, 'extend': '7:3'}, {'upload': image, 'upload2': image, 'extend': '1:1'},
                      {'upload': image, 'extend': '1:1', 'size': '1024x1024'}, {'upload': image, 'extend': '1:1', 'refine': True}):
            with self.subTest(extra={k: str(v)[:12] for k, v in extra.items()}):
                self.assertEqual(self.main.call('/api/jobs', {'prompt': words, 'preset': 'draft', **extra})[0], 400)

    def test_a_short_prompt_gets_details_once_for_the_whole_batch(self):
        before = self.main.control()['prompt']
        jid = self.main.submit(prompt='一碗拉麵', expand=True, count=2)
        self.batch_end()
        self.assertEqual(self.main.control()['prompt'], before + 3)
        jobs = [j for j in self.main.call('/api/jobs')[1]['jobs'] if j['options'].get('typed') == '一碗拉麵']
        self.assertEqual(len(jobs), 2)
        self.assertEqual(len({j['prompt'] for j in jobs}), 1)
        first = next(j for j in jobs if j['id'] == jid)
        self.assertTrue(first['prompt'].startswith('一碗拉麵，置於畫面中央'))
        self.assertTrue(first['options']['expanded'])
        self.assertIn('write', first['result']['timing'])
        body = self.main.call('/image/' + jid, raw=True)[1]
        self.assertNotIn('sent', first['options'])  # nothing was added, so there is nothing more to show
        self.assertIn('置於畫面中央', json.loads(Image.open(io.BytesIO(body)).info['prompt'])['4']['inputs']['prompt'])

    ANOTHER = '第<number>種畫面：<scene>主要顏色是褐色和米色。'

    def words_of(self, typed, count):
        """What the pictures of the last batch were drawn from, the first one first."""
        jobs = [j for j in self.main.call('/api/jobs')[1]['jobs'] if (j['options'].get('typed') or j['prompt']) == typed][:count]
        self.assertEqual([j['status'] for j in jobs], ['done'] * count)
        return [j['prompt'] for j in reversed(jobs)]

    def test_every_picture_of_a_batch_can_get_words_of_its_own(self):
        self.main.control(writer=self.ANOTHER)
        self.main.submit(prompt='一碗蕎麥麵', expand=True, count=3, vary=True)
        self.batch_end()
        self.assertEqual(self.words_of('一碗蕎麥麵', 3), [fill(self.ANOTHER, n) for n in '123'])
        first, second = self.main.control()['asked'][-3:-1]
        self.assertNotIn('This is number', first)
        self.assertIn('The camera is far away', second)
        for job in self.main.call('/api/jobs')[1]['jobs'][:3]:
            self.assertEqual((job['options']['expanded'], 'vary' in job['options'], 'expand' in job['options']), (True, False, False))
        self.assertEqual([job['options']['apart'] for job in reversed(self.main.call('/api/jobs')[1]['jobs'][:3])], [['照原句'], ['遠景', '黃昏'], ['近景', '陰天']], 'the page says it below each of them')

    def test_words_that_were_read_belong_to_the_first_picture_of_a_batch(self):
        self.main.control(writer=self.ANOTHER)
        read = '一碗蕎麥麵，熱氣往上，木桌邊緣有一道舊刻痕。'
        self.main.submit(prompt='一碗蕎麥麵', expand=True, count=3, vary=True, first=read)
        self.batch_end()
        words = self.words_of('一碗蕎麥麵', 3)
        self.assertEqual(words[0], read)
        self.assertEqual(words[1:], [fill(self.ANOTHER, n) for n in '23'])
        self.assertNotIn('first', self.main.call('/api/jobs')[1]['jobs'][0]['options'])

    def test_a_batch_in_the_line_keeps_that_too(self):
        self.main.control(writer=self.ANOTHER, steps_delay=.05)
        self.main.submit(prompt='先畫的')
        self.main.submit(prompt='一碗烏龍麵', expand=True, count=2, vary=True)
        self.main.control(steps_delay=.01)
        self.batch_end()
        self.assertEqual(len(set(self.words_of('一碗烏龍麵', 2))), 2)

    def test_every_picture_of_an_edit_says_the_same_change_in_other_words(self):
        self.main.control(writer=self.ANOTHER)
        # As the page sends it: the first one is drawn from the words as they were typed.
        self.main.submit(prompt='換成藍色', first='換成藍色', upload=png(picture()), expand=True, count=3, vary=True)
        self.batch_end()
        words = self.words_of('換成藍色', 3)
        self.assertEqual(words, ['換成藍色', *(fill(self.ANOTHER, n) for n in '23')])
        asked = [a for a in self.main.control()['asked'] if 'This is number' in a][-2:]
        for told in asked:
            self.assertIn('Ask for exactly the same change', told)
            self.assertNotIn('The camera is', told, 'nothing else is left open')
        jobs = [j['options'] for j in self.main.call('/api/jobs')[1]['jobs'][:3]]
        self.assertEqual([bool(o.get('expanded')) for o in jobs], [True, True, False])
        self.assertFalse(any(k in o for o in jobs for k in ('vary', 'expand', 'first', 'apart')), 'of an edit only the wording differs')
        self.main.submit(prompt='換成紅色', upload=png(picture()), expand=True, count=2)
        self.batch_end()
        self.assertEqual(len(set(self.words_of('換成紅色', 2))), 1, 'without the choice both have the same words')

    def test_one_picture_needs_no_words_of_its_own(self):
        self.main.control(writer=self.ANOTHER)
        self.assertNotIn('vary', self.main.wait(self.main.submit(prompt='一碗冷麵', expand=True, vary=True))['options'])

    def test_a_text_that_fails_costs_no_picture_of_the_batch(self):
        self.main.control(writer='too short')
        self.main.submit(prompt='一碗米粉', expand=True, count=2, vary=True)
        self.batch_end()
        self.assertEqual(self.words_of('一碗米粉', 2), ['一碗米粉'] * 2)
        self.assertIn('用原句', self.main.call('/api/jobs')[1]['jobs'][0]['options']['write_note'])

    def test_the_own_sentence_stays_in_front_of_what_the_helper_wrote(self):
        wrote = '雜技演員站在空曠的練習場中央，頭上頂著一疊書，手裡拿著綠色氣球，柔和的日光從左側照來，背景是黃色的木欄杆。'
        self.main.control(writer=wrote)
        job = self.main.wait(self.main.submit(prompt='雜技演員騎獨輪車', expand=True, own_words=True))
        self.assertEqual((job['prompt'], job['options']['typed']), ('雜技演員騎獨輪車\n' + wrote, '雜技演員騎獨輪車'))

    def test_the_original_sentence_is_used_when_no_details_come(self):
        for answer in ('broken', 'too short'):
            self.main.control(writer=answer)
            job = self.main.wait(self.main.submit(prompt='一碗拉麵', expand=True))
            self.assertEqual((job['status'], job['prompt']), ('done', '一碗拉麵'), job)
            self.assertIn('已用原句生圖', job['options']['write_note'])
            self.assertNotIn('。，', job['options']['write_note'])

    def test_a_failed_writer_belongs_to_one_job_and_keeps_the_notes_about_the_picture(self):
        self.main.control(writer='broken')
        clear = picture().convert('RGBA')
        clear.putalpha(120)
        first = self.main.wait(self.main.submit(prompt='改成冬天', upload=png(clear), expand=True))
        self.assertIn('已用原句改圖', first['options']['write_note'])
        self.assertTrue(first['options']['notes'], first['options'])
        self.main.control(writer='')
        again = self.main.wait(self.main.submit(prompt='改成冬天', reference_from=first['id'], expand=True))
        self.assertEqual((again['options'].get('write_note'), again['options']['notes']), (None, first['options']['notes']))

    def graph_of(self, jid):
        body = self.main.call('/image/' + jid, raw=True)[1]
        return json.loads(Image.open(io.BytesIO(body)).info['prompt'])

    def words_in(self, jid, node):
        return self.graph_of(jid)[node]['inputs']['prompt']

    def test_a_style_redraws_a_picture_with_and_without_words(self):
        ink = next(s for s in self.main.call('/api/options')[1]['styles'] if s['id'] == 'ink')
        style = {'name': ink['name'], 'text': ink['text']}
        alone = self.main.wait(self.main.submit(prompt='', upload=png(picture()), style=style, expand=True))
        self.assertEqual((alone['status'], alone['prompt'], alone['options']['style_only']), ('done', '改成水墨畫', True), alone)
        self.assertNotIn('typed', {k for k, v in alone['options'].items() if v})  # the person wrote nothing
        writer = json.dumps(self.main.control()['last_writer'], ensure_ascii=False)
        self.assertIn('Art style: ' + ink['text'], writer)
        sent, details = self.words_in(alone['id'], '5'), alone['options']['style_details']
        self.assertIn('重畫後的樣子：' + details, sent)
        self.assertIn(ink['text'], sent)
        self.assertNotIn('改成水墨畫', sent)
        self.assertEqual(alone['options']['sent'], sent)
        both = self.main.wait(self.main.submit(prompt='外面改成下雪', reference_from=alone['id'], style=style, expand=True))
        sent = self.words_in(both['id'], '5')
        self.assertIn(ink['text'], sent)
        self.assertIn(both['prompt'], sent)
        self.assertEqual((both['options']['typed'], both['options']['style']), ('外面改成下雪', style))
        self.assertIn('redrawn in another art style', json.dumps(self.main.control()['last_writer']))
        found = self.main.call('/api/jobs?q=' + urllib.parse.quote('水墨畫'))[1]['jobs']
        self.assertIn(both['id'], [j['id'] for j in found])

    LOOK = {'name': '晨光', 'text': '柔和的厚塗插畫，暖色光。', 'lora': 'mine-600.safetensors', 'strength': .8}

    def file_of(self, jid):
        """The trained file that this picture was drawn with, or None."""
        node = self.graph_of(jid).get('60')
        return node and (node['inputs']['lora_name'], node['inputs']['strength_model'])

    def test_an_edit_in_the_style_of_its_picture_redraws_nothing_else(self):
        base = self.main.wait(self.main.submit(prompt='一位女子站在書店裡', style=self.LOOK))['id']
        kept = self.main.wait(self.main.submit(prompt='讓她揮手', previous=base, style=self.LOOK, kept=True))
        self.assertEqual(self.words_in(kept['id'], '5'), '讓她揮手\n改完的地方和整張圖是同一種畫風：柔和的厚塗插畫，暖色光。')
        self.assertEqual((kept['options']['kept'], self.file_of(kept['id'])), (True, ('mine-600.safetensors', .8)))
        # The writer is not told to describe everything in another style.
        self.main.wait(self.main.submit(prompt='讓她揮手', previous=base, style=self.LOOK, kept=True, expand=True))
        self.assertNotIn('another art style', self.main.control()['asked'][-1])

    def test_a_request_comes_before_a_new_style_and_may_change_the_pose(self):
        base = self.main.wait(self.main.submit(prompt='一位女子站在書店裡'))['id']
        job = self.main.wait(self.main.submit(prompt='讓她揮手', previous=base, style=self.LOOK))
        sent = self.words_in(job['id'], '5')
        self.assertTrue(sent.startswith('讓她揮手\n同時把整張畫面用下面的畫風重新畫過。'), sent)
        self.assertTrue(sent.endswith('除了前面要求的改動，主體的身分、姿勢、位置、取景和構圖都維持不變。'), sent)
        self.assertNotIn('kept', job['options'])

    def test_a_short_request_reaches_the_model_in_the_words_of_the_person(self):
        written = '女子舉起右手向鏡頭揮手，手掌張開，手指自然分開，手肘微彎，臉上帶著微笑，其他部分和原圖相同。'
        self.main.control(writer=written)
        for style in ({}, {'style': self.LOOK}):
            job = self.main.wait(self.main.submit(prompt='讓她揮手', upload=png(picture()), expand=True, own_words=True, **style))
            self.assertTrue(self.words_in(job['id'], '5').startswith('讓她揮手\n' + written), job['prompt'])
            anew = self.main.wait(self.main.submit(prompt='讓她揮手', upload=png(picture()), expand=True, **style))
            self.assertTrue(self.words_in(anew['id'], '5').startswith(written), anew['prompt'])

    def test_the_style_of_a_picture_goes_along_a_row_of_edits(self):
        base = self.main.wait(self.main.submit(prompt='一位女子站在書店裡', style=self.LOOK))['id']
        first = self.main.wait(self.main.submit(prompt='讓她揮手', previous=base))
        second = self.main.wait(self.main.submit(prompt='換成紅色外套', previous=first['id']))
        self.assertEqual([j['options']['wears'] for j in (first, second)], [self.LOOK] * 2)
        self.assertEqual([self.file_of(j['id']) for j in (first, second)], [None, None], 'nobody asked for the style here')
        # Taken off by the person, it does not come back.
        off = self.main.wait(self.main.submit(prompt='改成照片', previous=second['id'], plain=True))
        after = self.main.wait(self.main.submit(prompt='換成藍色外套', previous=off['id']))
        self.assertEqual([j['options']['wears'] for j in (off, after)], [None, None])

    def test_a_larger_and_a_wider_picture_are_drawn_with_the_file_of_their_style(self):
        base = self.main.wait(self.main.submit(prompt='一位女子站在書店裡', style=self.LOOK))['id']
        edit = self.main.wait(self.main.submit(prompt='讓她揮手', previous=base))['id']
        for name, body in (('larger', {'refine': True}), ('wider', {'extend': '1:1'}), ('wider, the style is shown', {'extend': '1:1', 'style': self.LOOK, 'kept': True})):
            job = self.main.wait(self.main.submit(prompt='', previous=edit, **body))
            self.assertEqual((job['status'], self.file_of(job['id'])), ('done', ('mine-600.safetensors', .8)), (name, job))
            if 'extend' in body:
                self.assertTrue(job['options']['extend_only'], name)
                self.assertNotIn('重新畫過', self.words_in(job['id'], '5'), name)

    def test_a_style_whose_file_is_gone_does_not_stop_a_larger_picture(self):
        base = self.main.wait(self.main.submit(prompt='一位女子站在書店裡', style=self.LOOK))['id']
        self.main.control(loras=['other.safetensors'])
        self.addCleanup(self.main.control, loras=['mine-600.safetensors', 'other.safetensors', 'chatrlabs-omni-turbo-8step-fp32.safetensors', 'notes.txt'])
        job = self.main.wait(self.main.submit(prompt='', previous=base, refine=True))
        self.assertEqual((job['status'], self.file_of(job['id'])), ('done', None), job)

    def test_kept_counts_only_for_an_edit_with_a_style(self):
        for body in ({'prompt': '一隻狐狸', 'style': self.LOOK}, {'prompt': '讓她揮手', 'upload': png(picture())}):
            job = self.main.wait(self.main.submit(kept=True, **body))
            self.assertEqual((job['status'], 'kept' in job['options']), ('done', False), job)

    def test_a_style_without_words_still_draws_when_the_writer_fails_or_is_off(self):
        style = {'name': '蠟筆', 'text': '用蠟筆畫，線條粗。'}
        self.main.control(writer='抱歉，我無法協助。')
        failed = self.main.wait(self.main.submit(prompt='', upload=png(picture()), style=style, expand=True))
        self.assertEqual((failed['status'], failed['prompt']), ('done', '改成蠟筆'))
        self.assertIn('已只照畫風改圖', failed['options']['write_note'])
        off = self.main.wait(self.main.submit(prompt='', reference_from=failed['id'], style=style))
        self.assertEqual(self.words_in(failed['id'], '5'), self.words_in(off['id'], '5'))
        self.assertNotIn('style_details', off['options'])

    def test_a_batch_writes_the_details_of_a_style_once(self):
        style = {'name': '蠟筆', 'text': '用蠟筆畫，線條粗。'}
        self.main.submit(prompt='', upload=png(picture()), style=style, expand=True, count=2)
        self.batch_end()
        jobs = [j for j in self.main.call('/api/jobs')[1]['jobs'] if j['prompt'] == '改成蠟筆'][:2]
        self.assertEqual([j['status'] for j in jobs], ['done', 'done'])
        self.assertEqual(jobs[0]['options']['style_details'], jobs[1]['options']['style_details'])
        self.assertEqual(self.words_in(jobs[0]['id'], '5'), self.words_in(jobs[1]['id'], '5'))

    def test_a_style_belongs_to_a_new_picture_too(self):
        style = {'name': '我的畫風', 'text': '用蠟筆畫，線條粗。'}
        job = self.main.wait(self.main.submit(prompt='一隻紅狐狸', style=style))
        self.assertEqual((job['status'], job['prompt']), ('done', '一隻紅狐狸'))
        self.assertEqual(self.words_in(job['id'], '4'), '一隻紅狐狸\n\n整張畫面的畫風：用蠟筆畫，線條粗。')
        alone = self.main.wait(self.main.submit(prompt='', style=style))
        self.assertEqual((alone['prompt'], self.words_in(alone['id'], '4')), ('我的畫風', style['text']))

    def test_the_steps_of_both_samplers_count_as_one_row(self):
        style, seen = {'name': '我的畫風', 'text': '用蠟筆畫，線條粗。'}, []
        self.main.control(steps_delay=.03)
        jid = self.main.submit(prompt='一隻紅狐狸', style=style, style_pictures=[png(picture((800, 600)))])
        end = time.monotonic() + 25
        while time.monotonic() < end:
            job = next(j for j in self.main.call('/api/jobs')[1]['jobs'] if j['id'] == jid)
            if job['status'] not in ('queued', 'running'):
                break
            if job.get('step'):
                seen.append((job['step'], job['total']))
        self.assertEqual(job['status'], 'done', job)
        self.assertEqual({total for _, total in seen}, {16}, seen)
        self.assertEqual([step for step, _ in seen], sorted(step for step, _ in seen), 'the bar never goes back')

    def test_a_style_brings_its_pictures_to_a_new_picture(self):
        style, shown = {'name': '我的畫風', 'text': '用蠟筆畫，線條粗。'}, [png(picture((800, 600))), png(picture((600, 800)))]
        job = self.main.wait(self.main.submit(prompt='一隻紅狐狸', style=style, style_pictures=shown, aspect='3:4', negative='文字'))
        self.assertEqual((job['status'], job['options']['typed'], job.get('reference_url')), ('done', None, None), job)
        self.assertEqual(job['result']['size'], [1024, 1344], 'the size of any other new picture')
        words, graph = self.words_in(job['id'], '5'), self.graph_of(job['id'])
        self.assertTrue(words.startswith('只把 <image1> 和 <image2> 當成畫風參考'), words)
        self.assertTrue(words.endswith('用蠟筆畫，線條粗。\n畫面：一隻紅狐狸'), words)
        self.assertEqual([graph['37']['inputs'][k] for k in ('width', 'height')], [1024, 1344])
        # The words alone draw the first steps. So the new picture does not repeat the person and the pose of the pictures.
        self.assertEqual((self.words_in(job['id'], '38'), graph['39']['inputs']['end_at_step'], graph['6']['inputs']['start_at_step']), ('用蠟筆畫，線條粗。\n畫面：一隻紅狐狸', 2, 2))
        self.assertEqual([self.main.call(url, raw=True)[0] for url in job['style_urls']], [200, 200])
        self.assertIn('不讀排除的內容', job['options']['notes'][0])
        # The same again has copies of its own, and so has every picture of a batch.
        code, again = self.main.call('/api/again', {'id': job['id']})
        self.assertEqual(code, 202, again)
        again = self.main.wait(again['id'])
        self.assertEqual((again['status'], len(again['style_urls'])), ('done', 2))
        self.assertNotEqual(again['options']['style_ref'], job['options']['style_ref'])
        first = self.main.submit(prompt='一隻紅狐狸', style=style, style_pictures=shown[:1], count=2)
        self.main.wait(first)
        end = time.monotonic() + 25
        while self.main.call('/api/jobs')[1].get('batch') and time.monotonic() < end:
            time.sleep(.05)
        two = self.main.call('/api/jobs')[1]['jobs'][:2]
        self.assertEqual([(j['status'], len(j['style_urls'])) for j in two], [('done', 1)] * 2)
        self.assertTrue(self.words_in(first, '5').startswith('只把 <image1> 當成畫風參考'))

    def test_the_writer_and_an_edit_get_only_the_words_of_a_style(self):
        style, shown = {'name': '我的畫風', 'text': '用蠟筆畫，線條粗。'}, [png(picture())]
        job = self.main.wait(self.main.submit(prompt='一隻紅狐狸', style=style, style_pictures=shown, expand=True))
        self.assertTrue(job['options']['expanded'], job)
        self.assertIn('畫面：' + job['prompt'], self.words_in(job['id'], '5'))
        edit = self.main.wait(self.main.submit(prompt='戴上帽子', upload=png(picture()), style=style, style_pictures=shown))
        self.assertEqual((edit['status'], edit.get('style_urls')), ('done', None), edit)
        clear = self.main.wait(self.main.submit(prompt='一隻紅狐狸', style=style, style_pictures=shown, backdrop='none'))
        self.assertEqual((clear['status'], clear.get('style_urls')), ('done', None), clear)
        self.assertIn('只用畫風的文字', clear['options']['notes'][0])
        for wrong in (shown * 3, 'x', [1]):
            self.assertEqual(self.main.call('/api/jobs', {'prompt': 'x', 'preset': 'draft', 'style': style, 'style_pictures': wrong})[0], 400)

    def test_a_soft_style_is_drawn_without_sharpening(self):
        plain = {'name': '柔和', 'text': 'soft gradients'}
        for style, nodes in ((plain, {'20', '21'}), ({**plain, 'soft': True}, set())):
            job = self.main.wait(self.main.submit(prompt='一隻紅狐狸', style=style, expand=False))
            self.assertEqual((job['status'], job['options']['style'], job['result']['shaped']), ('done', style, bool(nodes)), job)
            self.assertEqual(set(self.graph_of(job['id'])) & {'20', '21'}, nodes)
        self.assertEqual(self.main.wait(self.main.submit(prompt='x', style={**plain, 'soft': False}, expand=False))['options']['style'], plain)

    def test_a_trained_style_goes_onto_the_model_in_every_kind_of_picture(self):
        style = {'name': '我的', 'text': 'NQ, thick paint', 'lora': 'mine-600.safetensors', 'strength': .8}
        shown = [png(picture())]
        for more in ({}, {'upload': png(picture())}, {'style_pictures': shown}):
            with self.subTest(more=list(more)):
                job = self.main.wait(self.main.submit(prompt='一隻紅狐狸', style=style, expand=False, **more))
                self.assertEqual((job['status'], job['options']['style']), ('done', style), job)
                graph = self.graph_of(job['id'])
                self.assertEqual(graph['60']['inputs'], {'model': ['1', 0], 'lora_name': 'mine-600.safetensors', 'strength_model': .8})
                self.assertEqual([k for k, n in graph.items() if n['inputs'].get('model') == ['1', 0]], ['60'])
        plain = self.main.wait(self.main.submit(prompt='一隻紅狐狸', style={'name': 'a', 'text': 'b'}, expand=False))
        self.assertNotIn('60', self.graph_of(plain['id']))

    def test_only_the_selection_is_drawn_in_a_style(self):
        style, size, box = {'name': '我的', 'text': 'NQ, thick paint.', 'lora': 'mine-600.safetensors', 'strength': 1}, (1200, 800), (300, 200, 800, 600)
        base = picture(size)
        given = {'upload': png(base), 'region_mask': mask(size, box), 'style': style, 'expand': False}
        for prompt, preset, words in (('把頭髮改成白色短髮', 'draft', noctq_styles.PART.format('把頭髮改成白色短髮', 'NQ, thick paint')),
                                      ('', 'draft', noctq_styles.PART_ONLY.format('NQ, thick paint')),
                                      ('把頭髮改成白色', 'localfast', noctq_styles.PART.format('把頭髮改成白色', 'NQ, thick paint'))):
            with self.subTest(prompt=prompt, preset=preset):
                job = self.main.wait(self.main.submit(prompt=prompt, preset=preset, **given))
                self.assertEqual((job['status'], job['options']['style']), ('done', style), job)
                body = self.main.call('/image/' + job['id'], raw=True)[1]
                with Image.open(io.BytesIO(body)) as made:
                    self.assertEqual(made.size, size)
                    changed = ImageChops.difference(made.convert('RGB'), base.convert('RGB')).getbbox()
                    self.assertTrue(changed and changed[0] >= box[0] and changed[1] >= box[1] and changed[2] <= box[2] + 1 and changed[3] <= box[3] + 1, changed)
                graph = self.graph_of(job['id'])
                self.assertEqual(graph['5']['inputs']['prompt'], words)
                self.assertEqual(graph['60']['inputs']['lora_name'], 'mine-600.safetensors')
        again = self.main.wait(self.main.submit(prompt='x', reference_from=job['id'], style=style, expand=False))
        self.assertEqual((again['status'], bool(again['options']['region_mask'])), ('done', True), again)
        self.assertEqual(self.words_in(again['id'], '5'), noctq_styles.PART.format('x', 'NQ, thick paint'))
        # The writer hears that only a part is changed.
        self.main.wait(self.main.submit(prompt='把頭髮改成白色短髮', **{**given, 'expand': True}))
        self.assertIn('The changed part is also drawn in one art style', json.dumps(self.main.control()['last_writer']))

    def test_the_page_gets_the_trained_styles_with_their_words(self):
        folder = self.main.folder / 'comfy/output/loras'
        folder.mkdir(parents=True, exist_ok=True)
        head = json.dumps({'__metadata__': {'noctq_name': '我的', 'noctq_look': 'NQ, thick paint'}}).encode()
        (folder / 'mine-600.safetensors').write_bytes(len(head).to_bytes(8, 'little') + head)
        self.assertEqual(self.main.call('/api/trained-styles'), (200, [{'file': 'mine-600.safetensors', 'name': '我的', 'text': 'NQ, thick paint', 'bytes': len(head) + 8},
                                                                    {'file': 'other.safetensors', 'name': '', 'text': '', 'bytes': None},
                                                                    {'file': 'chatrlabs-omni-turbo-8step-fp32.safetensors', 'name': '', 'text': '', 'bytes': None}]))

    def test_a_style_is_refused_where_it_makes_no_sense(self):
        image, good = png(picture()), {'name': 'a', 'text': 'b'}
        for extra in ({'style': 'ink'}, {'style': {'name': 'a'}}, {'style': {'name': 'a', 'text': ' '}}, {'style': {**good, 'more': 1}}, {'style': {**good, 'soft': 'yes'}}, {'style': {**good, 'lora': 'a.txt'}}, {'style': {**good, 'lora': 'a.safetensors', 'strength': 'x'}},
                      {'style': {'name': 'a', 'text': 'b' * 4000}}, {'style': good, 'upload': image, 'refine': True}):
            with self.subTest(extra={k: str(v)[:20] for k, v in extra.items()}):
                self.assertEqual(self.main.call('/api/jobs', {'prompt': 'x', 'preset': 'draft', **extra})[0], 400)

    def test_the_text_of_a_borrowed_style_is_kept_when_details_are_added(self):
        merged = 'New scene / 新場景：一碗拉麵\n\nVisual style only / 只借用風格（不要複製原圖的人物）：水彩'
        job = self.main.wait(self.main.submit(prompt=merged, typed='一碗拉麵', expand=True))
        self.assertEqual((job['options']['typed'], job['options']['composed']), ('一碗拉麵', merged), job)
        self.assertNotEqual(job['prompt'], merged)

    def test_a_short_edit_is_written_out_by_a_writer_that_sees_the_picture(self):
        job = self.main.wait(self.main.submit(prompt='把 pic1 的雪橇換成藍色', upload=png(picture()), expand=True))
        self.assertEqual(job['status'], 'done', job)
        self.assertEqual(job['options']['typed'], '把 pic1 的雪橇換成藍色')
        self.assertIn('置於畫面中央', job['prompt'])
        writer = self.main.control()['last_writer']
        self.assertEqual(writer['30']['inputs']['images.image1'], ['51', 0])
        self.assertRegex(writer['41']['inputs']['image'], r'\.png$')
        body = self.main.call('/image/' + job['id'], raw=True)[1]
        self.assertIn('把 <image1> 的雪橇', json.loads(Image.open(io.BytesIO(body)).info['prompt'])['5']['inputs']['prompt'])

    def test_the_sentence_about_the_second_picture_does_not_make_a_short_edit_long(self):
        said = '把整張照片重新畫成水墨畫，主體留在原來的位置，大小不變\n\n換成 pic2 的畫風。只借 pic2 的畫法、筆觸、顏色與紙張，不要畫出 pic2 裡的東西；以 pic1 為底圖，其他內容依指令保留。'
        self.main.control(writer='整張畫面改以手繪水墨重新畫成，主體用濃淡不同的墨色暈染，邊緣留下乾筆的飛白，背景只剩幾筆淡墨與宣紙的紋理，照片的質感與細節全部消失。主體的姿勢、位置、取景和原本的構圖都維持不變。')
        first = self.main.wait(self.main.submit(prompt=said, upload=png(picture()), upload2=png(picture()), expand=True))
        again = self.main.wait(self.main.submit(prompt=said, reference_from=first['id'], expand=True))
        for job in (first, again):
            self.assertEqual((job['status'], job['options']['typed']), ('done', said), job)
        self.assertEqual(self.main.control()['last_writer']['30']['inputs']['images.image2'], ['52', 0])
        alone = self.main.wait(self.main.submit(prompt=said, upload=png(picture()), expand=True))
        self.assertTrue(alone['prompt'].startswith(said), alone)  # With one picture the same words are long, so they stay.

    def test_a_long_prompt_keeps_every_word_and_gets_details_behind_it(self):
        long = ('A red fox stands on a mossy log in an autumn forest at dawn, ' * 4).strip()
        more = 'Its fur is thick and orange with a white chest, and low light from the left touches the wet bark.'
        self.main.control(writer=more)
        for body in ({'prompt': long}, {'prompt': long, 'upload': png(picture())}):
            job = self.main.wait(self.main.submit(expand=True, own_words=True, **body))
            self.assertEqual((job['status'], job['prompt'], job['options']['typed']), ('done', f'{long}. {more}', long), job)
            anew = self.main.wait(self.main.submit(expand=True, **body))
            self.assertEqual((anew['status'], anew['prompt'], anew['options']['typed']), ('done', f'{long}. {more}', long), anew)  # Writing it anew would make it shorter.

    def test_what_an_edit_is_to_leave_out_reaches_the_writer_and_nobody_else(self):
        words = '桌面乾淨，木紋清楚，只有一盞檯燈亮著，暖黃色的光落在桌角，其他東西的位置和取景都維持不變。'
        self.main.control(writer=words)
        asked = lambda: json.dumps(self.main.control()['last_writer'], ensure_ascii=False)
        edit = {'prompt': '把檯燈打開', 'upload': png(picture()), 'negative': ' 杯子、text '}
        job = self.main.wait(self.main.submit(expand=True, **edit))
        self.assertEqual((job['status'], job['prompt'], job['options']['negative']), ('done', words, '杯子、text'), job)
        self.assertIn('see this in the finished picture: 杯子、text', asked())  # Also a word that is usual for a new picture.
        status, seen = self.main.call('/api/write-preview', edit)
        self.assertEqual((status, seen['text']), (200, words), seen)
        self.assertIn('finished picture: 杯子', asked())
        status, _ = self.main.call('/api/write-preview', {**edit, 'negative': ''})
        self.assertEqual(status, 200)
        self.assertNotIn('finished picture', asked())
        plain = self.main.wait(self.main.submit(**{**edit, 'negative': '  '}))
        self.assertIsNone(plain['options'].get('negative'), plain)

    def test_a_job_knows_which_words_to_avoid_came_with_its_sentence(self):
        kept = lambda job: (job['status'], job['options'].get('negative'), job['options'].get('negative_guests'))
        job = self.main.wait(self.main.submit(prompt='一座燈塔', negative='blurry，文字，浮水印，貓', negative_guests=['文字', ' 浮水印 ', '狗', '', 7]))
        self.assertEqual(kept(job), ('done', 'blurry，文字，浮水印，貓', ['文字', '浮水印']), 'only those that are in the list')
        again = self.main.wait(self.main.call('/api/again', {'id': job['id']})[1]['id'])
        self.assertEqual(kept(again), kept(job), 'one more picture has them too')
        for negative, guests in ((None, ['文字']), ('貓', ['文字']), ('貓', '貓'), ('貓', None), ('貓', {'貓': 1})):
            with self.subTest(negative=negative, guests=guests):
                job = self.main.wait(self.main.submit(prompt='一座燈塔', negative_guests=guests, **({'negative': negative} if negative else {})))
                self.assertEqual(kept(job), ('done', negative, None), 'nothing is refused for it')
        self.main.control(writer='桌面乾淨，木紋清楚，只有一盞檯燈亮著，暖黃色的光落在桌角，其他東西的位置和取景都維持不變。')
        edit = {'prompt': '把檯燈打開', 'upload': png(picture()), 'negative': ' 杯子、文字 ', 'negative_guests': ['文字']}
        self.assertEqual(kept(self.main.wait(self.main.submit(expand=True, **edit))), ('done', '杯子、文字', ['文字']))

    def test_details_can_be_read_before_anything_is_drawn(self):
        before = len(self.main.call('/api/jobs')[1]['jobs'])
        status, first = self.main.call('/api/write-preview', {'prompt': '一碗拉麵', 'preset': 'draft'})
        self.assertEqual(status, 200, first)
        self.assertTrue(first['text'].startswith('一碗拉麵，置於畫面中央'))
        rounds = ['碗緣有一圈細細的藍色花紋，湯面浮著幾點金黃色的油光，後方木桌上放著一雙深色筷子和一個小陶杯。',
                  '牆邊的層架擺滿玻璃罐，天花板垂下三盞圓形紙燈籠，地磚是霧面的灰綠色，窗外有一棵矮松樹和石階。']
        text = first['text']
        for more in rounds:  # every round keeps the last one
            self.main.control(writer=more)
            status, again = self.main.call('/api/write-preview', {'prompt': text, 'preset': 'draft', 'more': True})
            self.assertEqual((status, again), (200, {'text': text + more}))
            text = again['text']
        words = {'prompt': '把 pic1 的雪橇換成藍色', 'preset': 'draft', 'upload': png(picture()), 'upload2': png(picture())}
        status, edit = self.main.call('/api/write-preview', words)
        self.assertEqual((status, edit['text']), (200, more), edit)  # What the writer says is all that is sent,
        status, edit = self.main.call('/api/write-preview', {**words, 'own_words': True})
        self.assertEqual((status, edit['text']), (200, '把 pic1 的雪橇換成藍色\n' + more), edit)  # unless the words of the person are to stay in front.
        self.assertEqual(self.main.control()['last_writer']['30']['inputs']['images.image2'], ['52', 0])
        night = '夜裡的老街上掛著一排紙燈籠，石板路面映著暖黃色的光，一位撐傘的女子從木造店家前面走過，遠處的山影是深藍色。'
        self.main.control(writer=night)
        status, anew = self.main.call('/api/write-preview', {'prompt': text, 'preset': 'draft', 'hint': '改成夜景', 'negative': '霓虹招牌'})
        self.assertEqual((status, anew['text']), (200, night), anew)  # Written again, as a whole.
        asked = json.dumps(self.main.control()['last_writer'], ensure_ascii=False)
        self.assertIn('Change:', asked)
        self.assertIn('改成夜景', asked)
        self.assertIn('霓虹招牌', asked)  # What is to be left out goes along.
        self.main.control(writer=more)
        self.assertEqual(len(self.main.call('/api/jobs')[1]['jobs']), before)
        status, same = self.main.call('/api/write-preview', {'prompt': text, 'preset': 'draft', 'more': True})
        self.assertEqual((status, same), (400, {'error': '這次沒有補出新的細節'}))
        for detail, wanted in (('brief', '60 to 90 characters'), ('rich', '230 to 320 characters')):
            self.main.control(writer=None)
            self.assertEqual(self.main.call('/api/write-preview', {'prompt': '一碗拉麵', 'preset': 'draft', 'detail': detail})[0], 200)
            self.assertTrue(any(wanted in text for text in self.main.control()['asked'][-4:]), detail)
        self.assertEqual(self.main.call('/api/jobs', {'prompt': '一碗拉麵', 'preset': 'draft', 'detail': 'huge'})[0], 400)
        self.assertEqual(self.main.call('/api/write-preview', {'prompt': '', 'preset': 'draft'})[0], 400)
        self.assertEqual(self.main.call('/api/write-preview', {'prompt': '', 'extend': '1:1', 'upload': png(picture())})[0], 400)
        self.main.control(writer='too short')
        status, failed = self.main.call('/api/write-preview', {'prompt': '一碗拉麵', 'preset': 'draft'})
        self.assertEqual(status, 400, failed)

    def test_the_look_that_was_read_first_is_drawn_without_a_second_writer(self):
        style, base = {'name': '水彩', 'text': '透明水彩，紙紋明顯。'}, png(picture())
        status, seen = self.main.call('/api/write-preview', {'prompt': '', 'preset': 'draft', 'upload': base, 'style': style})
        self.assertEqual(status, 200, seen)
        asked = len(self.main.control()['asked'])
        job = self.main.wait(self.main.submit(prompt=seen['text'], look=True, upload=base, style=style))
        self.assertEqual((job['status'], job['prompt'], job['options']['style_details']), ('done', '改成水彩', seen['text']), job)
        self.assertEqual(len(self.main.control()['asked']), asked)
        sent = json.loads(Image.open(io.BytesIO(self.main.call('/image/' + job['id'], raw=True)[1])).info['prompt'])['5']['inputs']['prompt']
        self.assertIn('畫面裡的東西重畫後的樣子：' + seen['text'], sent)
        self.assertNotIn('同時照這個要求修改內容', sent)

    def test_what_was_written_ahead_is_drawn_at_once(self):
        def asked():
            return len(self.main.control()['asked'])
        words, count = {'prompt': '一隻狐狸坐在石頭上', 'expand': True}, asked()
        self.assertTrue(self.main.call('/api/write-ahead', words)[1]['ready'])
        self.assertTrue(self.main.call('/api/write-ahead', words)[1]['ready'])
        self.assertEqual(asked(), count + 1, 'the same words are written once')
        first = self.main.wait(self.main.submit(**words))
        self.assertEqual((first['status'], first['options']['expanded'], asked()), ('done', True, count + 1), first)
        # The same words with the same seed give the same text, although this one was not written ahead.
        again = self.main.wait(self.main.submit(**words, seed=first['options']['seed']))
        self.assertEqual((again['prompt'], asked()), (first['prompt'], count + 2))
        self.assertEqual(self.main.control()['last_writer']['30']['inputs']['sampling_mode.seed'], first['options']['seed'])
        # Read first, then drawn: the same writing serves both.
        self.assertTrue(self.main.call('/api/write-ahead', {**words, 'prompt': '一座燈塔'})[1]['ready'])
        self.assertTrue(self.main.call('/api/write-preview', {'prompt': '一座燈塔'})[1]['text'].startswith('一座燈塔'))
        self.assertEqual(asked(), count + 3)

    def test_what_will_be_added_can_be_read_and_written_in_another_way(self):
        words = {'prompt': '一隻狐狸坐在石頭上', 'expand': True}
        first = self.main.call('/api/write-ahead', words)[1]
        self.assertTrue(first['ready'] and first['text'].startswith('一隻狐狸坐在石頭上'), first)
        count, seed = len(self.main.control()['asked']), self.main.control()['last_writer']['30']['inputs']['sampling_mode.seed']
        self.assertTrue(self.main.call('/api/write-ahead', {**words, 'other': True})[1]['ready'])
        other = self.main.control()['last_writer']['30']['inputs']['sampling_mode.seed']
        self.assertEqual((len(self.main.control()['asked']), other != seed), (count + 1, True))
        self.assertEqual(self.main.wait(self.main.submit(**words))['options']['seed'], other, 'the picture gets the words that were read')

    def test_words_to_avoid_reach_the_writer_and_the_image_model(self):
        def told():
            return json.dumps(self.main.control()['last_writer'], ensure_ascii=False)
        words = {'prompt': '一隻狐狸走在雨中的街上', 'expand': True}
        self.assertTrue(self.main.call('/api/write-ahead', words)[1]['ready'])
        self.assertNotIn('does not want to see', told())
        count = len(self.main.control()['asked'])
        job = self.main.wait(self.main.submit(**words, negative='雨傘'))  # Not the words that were written without it.
        self.assertEqual((job['status'], len(self.main.control()['asked']), job['result']['negative']), ('done', count + 1, '雨傘'), job)
        self.assertIn('does not want to see this in the picture: 雨傘', told())
        self.assertEqual(self.main.call('/api/write-preview', {'prompt': '一座燈塔', 'negative': '海鷗'})[0], 200)
        self.assertIn('picture: 海鷗', told())

    def test_the_same_words_twice_are_two_pictures(self):
        words = {'prompt': '一隻貓坐在窗邊', 'expand': True}
        self.assertTrue(self.main.call('/api/write-ahead', words)[1]['ready'])
        self.main.control(steps_delay=.2)
        busy = self.main.submit(prompt='一隻白鷺', expand=False)
        self.main.wait(busy, states=('running',))
        waiting = [self.main.submit(**words) for _ in range(2)]
        self.main.control(steps_delay=.01)
        jobs = [self.main.wait(jid) for jid in waiting]
        self.assertEqual([(j['status'], j['options']['expanded']) for j in jobs], [('done', True)] * 2, jobs)
        self.assertNotEqual(jobs[0]['options']['seed'], jobs[1]['options']['seed'])

    def test_another_seed_does_not_wait_for_words_that_it_cannot_use(self):
        self.main.control(steps_delay=.3)  # Writing takes three seconds.
        answers, words = {}, {'prompt': '一座風車', 'expand': True}
        draft = threading.Thread(target=lambda: answers.update(old=self.main.call('/api/write-ahead', words)))
        draft.start()
        time.sleep(.6)
        jid = self.main.submit(**words, seed=5)
        draft.join(10)
        self.assertEqual(answers['old'], (200, {'ready': False}), 'they are given up')
        self.main.control(steps_delay=.01)
        job = self.main.wait(jid)
        self.assertEqual((job['status'], job['options']['seed'], job['options']['expanded']), ('done', 5, True), job)

    def test_nothing_waits_for_words_that_nobody_wants(self):
        self.main.control(steps_delay=.2)  # Writing takes two seconds.
        answers = {}
        draft = threading.Thread(target=lambda: answers.update(old=self.main.call('/api/write-ahead', {'prompt': '一輛紅色的卡車', 'expand': True})))
        draft.start()
        time.sleep(.6)
        started = time.monotonic()
        jid = self.main.submit(prompt='一隻白鷺', expand=False, turbo=True)
        self.main.wait(jid, states=('running', 'done'))
        draft.join(10)
        self.assertEqual((answers['old'], time.monotonic() - started < 2), ((200, {'ready': False}), True), 'other words end it')
        self.main.control(steps_delay=.01)
        self.assertEqual(self.main.wait(jid)['prompt'], '一隻白鷺')
        # A picture with the same words waits for them instead of beginning again.
        self.main.control(steps_delay=.1)
        count = len(self.main.control()['asked'])
        draft = threading.Thread(target=lambda: answers.update(same=self.main.call('/api/write-ahead', {'prompt': '一座木橋', 'expand': True})))
        draft.start()
        time.sleep(.3)
        jid = self.main.submit(prompt='一座木橋', expand=True)
        draft.join(10)
        self.main.control(steps_delay=.01)
        job = self.main.wait(jid)
        self.assertEqual((job['status'], job['options']['expanded'], len(self.main.control()['asked'])), ('done', True, count + 1), job)
        # Only a new picture and the built-in model.
        for more in ({'expand': False}, {'upload': png(picture())}, {'backdrop': 'none', 'prompt': '', 'upload': png(picture())}):
            self.assertEqual(self.main.call('/api/write-ahead', {'prompt': '一座木橋', 'expand': True, **more})[1], {'ready': False}, more)
        self.assertEqual(self.main.call('/api/write-ahead', {'prompt': ''})[0], 400)

    def test_a_stop_during_the_writing_ends_the_job(self):
        self.main.control(steps_delay=.3)
        jid = self.main.submit(prompt='一碗拉麵', expand=True)
        self.main.wait(jid, states=('running',), where=lambda j: j['stage'] == '補寫畫面細節')
        self.assertEqual(self.main.call('/api/stop', {'key': jid})[0], 202)
        self.assertEqual(self.main.wait(jid)['stage'], '已停止')

    def test_a_stop_at_the_end_of_a_graph_is_not_lost(self):
        """ComfyUI has just finished the words or a picture. The picture stays, but nothing new begins."""
        for how, status in (({'expand': True}, 'failed'), ({'count': 3}, 'done')):
            with self.subTest(how=how):
                before = self.main.control(history_errors=99)['prompt']
                jid = self.main.submit(**how)
                self.main.wait(jid, ('running',), where=lambda _: self.main.control()['history_errors'] < 95)
                self.assertEqual(self.main.call('/api/stop', {'key': jid})[0], 202)
                self.main.wait(jid, ('running',), where=lambda _: self.main.call('/api/jobs')[1]['stop']['problem'])
                self.main.control(history_errors=0)
                self.assertEqual(self.main.wait(jid)['status'], status)
                while self.main.call('/api/jobs')[1]['active']:
                    time.sleep(.05)
                self.assertEqual(self.main.control()['prompt'], before + 1)

    def test_an_edit_never_reuses_the_seed_of_its_base(self):
        first = self.main.wait(self.main.submit(seed=42))
        second = self.main.wait(self.main.submit(previous=first['id'], seed=42))
        self.assertEqual([second['options']['asked_seed'], second['options']['seed'], second['result']['seed']], [42, 43, 43])
        # The whole history counts, and so does a downloaded picture that is uploaded again.
        third = self.main.wait(self.main.submit(previous=second['id'], seed=42))
        self.assertEqual(third['result']['seed'], 44)
        body = self.main.call('/image/' + second['id'], raw=True)[1]
        again = self.main.wait(self.main.submit(upload=base64.b64encode(body).decode(), seed=43))
        self.assertEqual(again['result']['seed'], 44)
        other = self.main.wait(self.main.submit(previous=first['id'], seed=7))
        self.assertNotIn('asked_seed', other['options'])

    def test_a_batch_of_edits_skips_the_seed_of_its_base_once(self):
        base = self.main.wait(self.main.submit(seed=101))
        start = self.main.submit(previous=base['id'], seed=100, count=3)
        self.batch_end()
        jobs = [j for j in self.main.call('/api/jobs')[1]['jobs'] if j['options'].get('previous') == base['id']]
        self.assertIn(start, [j['id'] for j in jobs])
        self.assertEqual(sorted(j['result']['seed'] for j in jobs), [100, 102, 103])

    def test_a_batch_of_edits_sends_its_picture_under_one_name(self):
        def sent(job):
            with Image.open(self.main.folder / 'comfy/output' / Path(self.main.job(job)['result']['image_path']).name) as image:
                graph = json.loads(image.text['prompt'])
            return {n['inputs']['image'] for n in graph.values() if n['class_type'] == 'LoadImage'}
        base = self.main.wait(self.main.submit())
        start = self.main.submit(previous=base['id'], count=2)
        self.batch_end()
        two = [j['id'] for j in self.main.call('/api/jobs')[1]['jobs'] if j['options'].get('staged') == start]
        self.assertEqual(len(two), 2)
        self.assertEqual(*map(sent, two))  # ComfyUI uses what it encoded for the first picture again.
        alone = self.main.wait(self.main.submit(previous=base['id']))
        self.assertNotEqual(sent(alone['id']), sent(start))
        self.assertEqual(list((self.main.folder / 'comfy/input').iterdir()), [])

    def test_a_hiccup_of_comfyui_costs_no_picture(self):
        before = self.main.control(history_errors=3, lose_reply=True)['prompt']
        job = self.main.wait(self.main.submit())
        self.assertEqual(job['status'], 'done', job['error'])
        self.assertEqual(self.main.control()['prompt'], before + 1)

    def test_staged_pictures_are_removed_after_use(self):
        staged = self.main.folder / 'comfy/input'
        staged.mkdir(parents=True, exist_ok=True)
        other = staged / 'somebody-else.png'
        other.write_bytes(b'x')
        before = set(staged.iterdir())
        self.main.wait(self.main.submit(upload=png(picture()), upload2=png(picture())))
        self.main.control(mode='oom')
        self.main.wait(self.main.submit(upload=png(picture())))
        self.main.control(mode='ok')
        size = (1200, 800)
        # The replay package of a cropped region edit still needs its staged file, until the job is deleted for good.
        job = self.main.wait(self.main.submit(upload=png(picture(size)), region_mask=mask(size, (300, 200, 800, 600))))
        self.assertEqual(len(set(staged.iterdir()) - before), 1)
        self.main.call('/api/archive', {'ids': [job['id']], 'archive': True})
        revision = self.main.call('/api/jobs')[1]['trash_revision']
        self.assertEqual(self.main.call('/api/trash/purge', {'mode': 'selected', 'ids': [job['id']], 'revision': revision, 'confirm': True})[0], 200)
        self.assertEqual(set(staged.iterdir()), before)
        self.assertIn(other, before)

    def test_a_clean_download_has_no_prompt(self):
        secret = 'secret' + uuid.uuid4().hex
        job = self.main.wait(self.main.submit(prompt=secret))
        full, clean = (self.main.call('/image/' + job['id'] + query, raw=True) for query in ('', '?clean=1'))
        self.assertEqual((full[0], clean[0]), (200, 200))
        self.assertIn(secret.encode(), full[1])
        self.assertNotIn(secret.encode(), clean[1])
        with Image.open(io.BytesIO(full[1])) as a, Image.open(io.BytesIO(clean[1])) as b:
            self.assertEqual((b.text, a.tobytes()), ({}, b.tobytes()))

    def queued(self, jid, env=None):
        """The entry of a job in the queue of ComfyUI, as its page reads it: number, id, graph and extra data."""
        with urllib.request.urlopen((env or self.main).settings['comfy_url'] + '/queue', timeout=5) as answer:
            rows = json.load(answer)
        return next(row for row in rows['queue_running'] + rows['queue_pending'] if row[3]['client_id'] == jid)

    def test_a_running_job_can_be_opened_in_comfyui_and_in_the_workbench(self):
        first, second = png(picture()), png(picture((480, 640), (20, 90, 60)))
        for name, body in {'text': {}, 'edit': {'upload': first}, 'pair': {'upload': first, 'upload2': second}}.items():
            with self.subTest(name):
                self.main.control(steps_delay=.15)
                jid = self.main.submit(**body)
                self.main.wait(jid, states=('running',), where=lambda j: j.get('step'))
                _, pid, graph, extra = self.queued(jid)[:4]
                workflow = extra['extra_pnginfo']['workflow']
                self.assertEqual((workflow['id'], {str(n['id']): n['type'] for n in workflow['nodes']}), (pid, {k: n['class_type'] for k, n in graph.items()}))
                self.assertEqual(sum(n['type'] == 'LoadImage' for n in workflow['nodes']), len(body))
                code, shown = self.main.call(f'/api/jobs/{jid}/graph')
                self.assertEqual((code, shown), (200, {k: {'class_type': n['class_type'], 'inputs': n['inputs']} for k, n in graph.items()}))
                self.main.control(steps_delay=.01)
                job = self.main.wait(jid)
                self.assertEqual(job['status'], 'done', job['error'])
                self.assertEqual(self.main.call(f'/api/jobs/{jid}/graph')[0], 404, 'the PNG has it from now on')
                full, clean = (self.main.call('/image/' + jid + query, raw=True)[1] for query in ('', '?clean=1'))
                with Image.open(io.BytesIO(full)) as a, Image.open(io.BytesIO(clean)) as b:
                    self.assertEqual((json.loads(a.text['workflow']), set(json.loads(a.text['prompt'])), b.text), (workflow, set(graph), {}))

    def test_a_picture_is_drawn_when_comfyui_does_not_describe_its_nodes(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:  # A workbench of its own, because this one may know them from another picture.
            env = Environment(folder)
            self.addCleanup(env.stop)
            env.start()
            env.control(no_info=True, steps_delay=.15)
            jid = env.submit()
            env.wait(jid, states=('running',), where=lambda j: j.get('step'))
            self.assertNotIn('extra_pnginfo', self.queued(jid, env)[3])
            env.control(steps_delay=.01)
            self.assertEqual(env.wait(jid)['status'], 'done')
            # What it did not tell is asked again for the next picture, and what it told is not.
            env.control(no_info=False)
            asked = [env.wait(env.submit()) and env.control()['info'] for _ in range(2)]
            self.assertEqual((asked[0] > 5, asked[1] - asked[0]), (True, 0), asked)

    def test_the_end_of_a_graph_is_heard_at_once(self):
        code = """
import asyncio, json
from aiohttp import WSMessage, WSMsgType
import noctq_board as board
heard = []
board.noctq_comfy.over = heard.append
async def told():
    for node in ('30', '31', '6', '9', None):
        yield WSMessage(WSMsgType.TEXT, json.dumps({'type': 'executing', 'data': {'node': node, 'prompt_id': 'p'}}), None)
clock = board.StageClock(board.noctq_steps.Way())
asyncio.run(board.run_events('job', told(), clock))
print(heard, clock.name)"""
        self.assertEqual(self.main.run(code), "['p'] save")

    def test_the_icon_is_served_when_it_exists(self):
        icon = Path(__file__).resolve().parents[1] / 'board_ui/icon.svg'
        request = urllib.request.Request(f'http://127.0.0.1:{self.main.board_port}/static/icon.svg')
        if icon.is_file():
            with urllib.request.urlopen(request, timeout=5) as answer:
                self.assertEqual(answer.headers['Content-Type'], 'image/svg+xml')
        else:
            self.assertEqual(self.main.call('/static/icon.svg', raw=True)[0], 404)
        self.assertEqual(self.main.call('/static/index.svg', raw=True)[0], 404)

    def test_a_phone_gets_what_it_needs_to_put_the_page_among_its_apps(self):
        def fetch(path):
            with urllib.request.urlopen(f'http://127.0.0.1:{self.main.board_port}{path}', timeout=5) as answer:
                return answer.headers['Content-Type'], answer.read()
        kind, body = fetch('/static/app.webmanifest')
        self.assertTrue(kind.startswith('application/manifest+json'), kind)
        signs = json.loads(body)['icons']
        self.assertEqual([sign['sizes'] for sign in signs], ['192x192', '512x512', '512x512'])
        for sign in signs:
            kind, body = fetch(sign['src'])
            self.assertEqual((kind, body[:4]), ('image/png', bytes([137]) + b'PNG'))
            self.assertEqual('{}x{}'.format(*(int.from_bytes(body[at:at + 4], 'big') for at in (16, 20))), sign['sizes'])

    def test_a_bad_second_picture_is_called_what_the_page_calls_it(self):
        answer = self.main.call('/api/jobs', {'prompt': 'x', 'upload': png(picture()), 'upload2': '!!'})[1]
        self.assertTrue(answer['error'].startswith('參考圖'), answer)

    def test_out_of_memory_is_not_reported_as_busy(self):
        self.main.control(mode='oom')
        job = self.main.wait(self.main.submit())
        self.assertEqual(job['status'], 'failed')
        self.assertIn('顯存不足', job['error'])
        self.assertNotIn('{', job['error'])

    def test_missing_model_names_the_file_and_the_next_step(self):
        self.main.control(mode='missing-model')
        job = self.main.wait(self.main.submit())
        self.assertIn('NoctQ_V4_int8_convrot.safetensors', job['error'])
        self.assertIn('Setup-NoctQ.ps1', job['error'])

    def test_stop_ends_only_this_job(self):
        self.main.control(steps_delay=.4)
        jid = self.main.submit()
        self.main.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
        self.assertEqual(self.main.call('/api/stop', {'key': jid})[0], 202)
        self.assertEqual(self.main.wait(jid)['stage'], '已停止')

    def test_models_are_unloaded_unless_the_batch_continues(self):
        before = self.main.control()['free']
        self.main.wait(self.main.submit())
        self.assertGreater(self.main.control()['free'], before)
        before = self.main.control()['free']
        self.main.wait(self.main.submit(keep_warm=30))
        self.assertEqual(self.main.control()['free'], before)
        status = self.main.call('/api/gpu-status')[1]
        lease, memory = status['lease'], status['memory']
        self.assertEqual((lease['state'], lease['mine']), ('warm', True))
        self.assertTrue(memory is None or 0 <= memory['free_mib'] <= memory['total_mib'], memory)
        second = self.main.wait(self.main.submit(keep_warm=30))
        self.assertTrue(second['result']['warm_start'])
        self.assertEqual(self.main.call('/api/gpu-release', {})[1]['lease']['state'], 'free')
        self.assertGreater(self.main.control()['free'], before)

    def test_the_models_leave_when_the_rest_of_a_batch_is_dropped(self):
        self.main.control(steps_delay=.15)
        jid = self.main.submit(count=3)
        self.main.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
        before = self.main.control()['free']
        self.assertEqual(self.main.call('/api/stop', {'key': jid, 'scope': 'rest'})[0], 202)
        self.assertEqual(self.main.wait(jid)['status'], 'done')
        self.assertGreater(self.main.control()['free'], before)
        self.assertEqual(self.main.call('/api/gpu-status')[1]['lease']['state'], 'free')

    def test_eight_steps_need_the_file_that_makes_them(self):
        job = self.main.wait(self.main.submit(turbo=True))
        self.assertEqual((job['result']['steps'], job['options'].get('turbo')), (25, None))

    def test_a_very_long_picture_is_refused_before_it_waits(self):
        code, answer = self.main.call('/api/jobs', {'prompt': '', 'preset': 'draft', 'upload': png(picture((300, 4200))), 'extend': '16:9'})
        self.assertEqual((code, '太細長' in answer['error']), (400, True), answer)

    def test_wrong_keep_warm_does_not_block_the_next_job(self):
        self.assertEqual(self.main.call('/api/jobs', {'prompt': 'x', 'keep_warm': 99999})[0], 400)
        self.assertEqual(self.main.wait(self.main.submit())['status'], 'done')

    def test_sizes_from_the_page_are_accepted(self):
        presets = self.main.call('/api/options')[1]['presets']
        for preset, aspect in (('draft', '16:9'), ('quality', '3:4'), ('ultra', '1:1'), ('quality', '820x1200'), ('draft', '2560x1440')):
            job = self.main.wait(self.main.submit(preset=preset, aspect=aspect))
            self.assertEqual(job['status'], 'done', (preset, aspect, job['error']))
            self.assertEqual(job['result']['size'], presets[preset]['text'].get(aspect) or [int(v) for v in aspect.split('x')])
        self.assertEqual(self.main.call('/api/jobs', {'prompt': 'x', 'aspect': '5:1'})[0], 400)
        code, out = self.main.call('/api/jobs', {'prompt': 'x', 'aspect': '100x5000'})
        self.assertEqual((code, '256 到 4096' in out['error']), (400, True), out)
        # A pattern keeps the size that was drawn, because every cut would show as a seam. With the pictures of a style the size is exact too.
        tile = self.main.wait(self.main.submit(aspect='820x1200', backdrop='tile', preset='quality'))
        self.assertEqual(tile['result']['size'], [1184, 1728])
        style = {'name': '我的', 'text': '厚塗插畫'}
        like = self.main.wait(self.main.submit(aspect='820x1200', style=style, style_pictures=[png(picture())]))
        self.assertEqual((like['status'], like['result']['size']), ('done', [820, 1200]), like)
        # The longer text knows which way the picture stands.
        self.main.wait(self.main.submit(aspect='820x1200', expand=True))
        self.assertIn('Frame: tall', json.dumps(self.main.control()['last_writer']))

    def test_region_edit_on_a_small_and_a_large_canvas(self):
        """Small canvases used to fail after the whole render, because their sides were not multiples of 32."""
        for size in ((1000, 700), (1920, 1080), (2752, 1536), (4096, 1400)):
            w, h = size
            job = self.main.wait(self.main.submit(upload=png(picture(size)), region_mask=mask(size, (w * .3, h * .3, w * .7, h * .7))))
            self.assertEqual(job['status'], 'done', (size, job['error']))
            self.assertEqual(tuple(job['result']['size']), size)
            self.assertEqual(job['options']['region_feather'], 6)

    def test_region_edit_of_a_large_picture_can_borrow_from_a_second_one(self):
        size = (1920, 1080)
        job = self.main.wait(self.main.submit(upload=png(picture(size)), upload2=png(picture((500, 400))),
                                              region_mask=mask(size, (600, 300, 1200, 800))))
        self.assertEqual(job['status'], 'done', job['error'])
        self.assertEqual(tuple(job['result']['size']), size)
        code, answer = self.main.call('/api/jobs', {'prompt': 'x', 'upload': png(picture((4100, 900))), 'region_mask': mask((4100, 900), (600, 300, 1200, 800))})
        self.assertEqual(code, 400)
        self.assertIn('4096', answer['error'])

    def test_broken_pictures_are_reported(self):
        seen = {}
        for mode in ('ok', 'black', 'noise'):
            self.main.control(mode=mode)
            seen[mode] = self.main.wait(self.main.submit())['result']['checks']
        self.main.control(mode='same')
        seen['same'] = self.main.wait(self.main.submit(upload=png(picture((1184, 672)))))['result']['checks']
        self.assertEqual((seen.pop('ok')['level'], {k: v['items'][0]['code'] for k, v in seen.items()}),
                         ('ok', {'black': 'black', 'noise': 'noise', 'same': 'unchanged'}))
        self.main.control(mode='cut')
        job = self.main.wait(self.main.submit())
        self.assertEqual((job['status'], '檔案不完整' in job['error']), ('failed', True), job)

    def test_a_batch_counts_the_pictures_to_look_at(self):
        self.main.control(mode='black')
        self.main.submit(count=2)
        self.assertEqual(self.batch_end()['last_batch']['warned'], 2)

    def test_a_region_edit_loses_the_colour_cast_and_can_be_replayed(self):
        self.main.control(mode='cast')
        size = (1600, 900)
        job = self.main.wait(self.main.submit(upload=png(picture(size)), region_mask=mask(size, (600, 300, 1000, 600))))
        self.assertEqual(job['status'], 'done', job['error'])
        self.assertEqual(job['result']['region_colour'], [8, 2, -7])
        self.assertNotIn('seam', [i['code'] for i in job['result']['checks']['items']])
        code, package = self.main.call(f"/api/jobs/{job['id']}/replay-package", {}, raw=True,
                                       headers={'X-NoctQ-Replay': '1', 'Sec-Fetch-Site': 'same-origin'})
        self.assertEqual((code, package[:2]), (200, b'PK'))

    def test_what_the_selection_missed_comes_along(self):
        """The fake model paints the middle of the crop. This selection covers a part of that."""
        size = (1600, 900)
        base, chosen = picture(size), Image.new('L', size, 0)
        for box in ((600, 300, 740, 600), (980, 300, 1000, 600)):
            ImageDraw.Draw(chosen).rectangle(box, fill=255)
        given = {'upload': png(base), 'region_mask': png(chosen)}
        for exact in (False, True):
            with self.subTest(exact=exact):
                job = self.main.wait(self.main.submit(region_exact=exact, **given))
                self.assertEqual((job['status'], job['options']['region_exact']), ('done', exact), job)
                with Image.open(io.BytesIO(self.main.call('/image/' + job['id'], raw=True)[1])) as made:
                    made = made.convert('RGB')
                self.assertEqual(made.getpixel((720, 450)), (200, 30, 60))
                self.assertEqual(made.getpixel((850, 450)) == (200, 30, 60), not exact)
                self.assertEqual(made.getpixel((850, 330)), base.getpixel((850, 330)))
                self.assertEqual(job['result']['region_grown'] > 0, not exact)
                self.assertTrue(exact or 'seam' not in [i['code'] for i in job['result']['checks']['items']])
                code, package = self.main.call(f"/api/jobs/{job['id']}/replay-package", {}, raw=True,
                                               headers={'X-NoctQ-Replay': '1', 'Sec-Fetch-Site': 'same-origin'})
                self.assertEqual((code, package[:2]), (200, b'PK'))
        again = self.main.wait(self.main.submit(reference_from=job['id']))
        self.assertTrue(again['options']['region_exact'])
        again = self.main.wait(self.main.submit(reference_from=job['id'], region_exact=False))
        self.assertGreater(again['result']['region_grown'], 0)

    def test_unchanged_history_costs_no_payload(self):
        self.main.wait(self.main.submit())
        request = urllib.request.Request(f'http://127.0.0.1:{self.main.board_port}/api/jobs')
        with urllib.request.urlopen(request, timeout=5) as answer:
            tag = answer.headers['ETag']
        self.assertEqual(self.main.call('/api/jobs', raw=True, headers={'If-None-Match': tag}), (304, b''))
        jid = self.main.submit()
        self.assertEqual(self.main.call('/api/jobs', raw=True, headers={'If-None-Match': tag})[0], 200)
        self.main.wait(jid)

    def test_a_waiting_page_hears_of_a_change_at_once(self):
        self.main.wait(self.main.submit())
        ask = lambda **more: urllib.request.Request(f'http://127.0.0.1:{self.main.board_port}/api/jobs', headers=more)
        with urllib.request.urlopen(ask(), timeout=5) as answer:
            tag = answer.headers['ETag']

        def held(seconds):
            begun = time.monotonic()
            code = self.main.call('/api/jobs', raw=True, headers={'If-None-Match': tag, 'X-NoctQ-Wait': seconds})[0]
            return code, time.monotonic() - begun

        code, took = held('0.6')
        self.assertEqual(code, 304)
        self.assertGreaterEqual(took, .55)
        for odd in ('nan', '-5', 'soon'):
            code, took = held(odd)
            self.assertEqual(code, 304, odd)
            self.assertLess(took, .5, odd)
        heard = []
        page = threading.Thread(target=lambda: heard.append(held('3')))
        page.start()
        time.sleep(.3)
        jid = self.main.submit()
        page.join(5)
        self.assertEqual(heard[0][0], 200)
        self.assertLess(heard[0][1], 2)
        self.main.wait(jid)

    def test_search_and_older_pages(self):
        word = 'needle%' + uuid.uuid4().hex[:6]
        jid = self.main.submit(prompt='a ' + word + ' in hay')
        self.main.wait(jid)
        self.main.wait(self.main.submit(prompt='a needle in hay'))
        found = self.main.call('/api/jobs?q=' + urllib.parse.quote('hay ' + word))[1]
        self.assertEqual([j['id'] for j in found['jobs']], [jid])
        typed = 'word' + uuid.uuid4().hex[:6]
        jid = self.main.submit(prompt='a barn in a field', typed=typed)
        self.main.wait(jid)
        self.assertEqual([j['id'] for j in self.main.call('/api/jobs?q=' + typed)[1]['jobs']], [jid])
        name = Path(self.main.job(jid)['result']['image_path']).name
        for words in (name, name[:-4].upper(), 'barn ' + name[11:30]):
            self.assertEqual([j['id'] for j in self.main.call('/api/jobs?q=' + urllib.parse.quote(words))[1]['jobs']], [jid])
        for words in ('comfy/output', 'wide', self.main.folder.parent.name + '_'):
            self.assertEqual(self.main.call('/api/jobs?q=' + urllib.parse.quote(words))[1]['jobs'], [], words)
        older = self.main.call('/api/jobs?before=' + jid)[1]['jobs']
        self.assertNotIn(jid, [j['id'] for j in older])

    def test_a_step_without_words_is_found_by_its_name(self):
        """A card says 放大精修, so that is what somebody looks for."""
        base = self.main.submit(prompt='a lantern ' + uuid.uuid4().hex[:6])
        self.main.wait(base)
        steps = {name: self.main.wait(self.main.submit(prompt='', previous=base, **body))['id'] for name, body in
                 (('放大精修', {'refine': True}), ('延伸到 1:1', {'extend': '1:1'}), ('去背', {'backdrop': 'none'}))}
        for name, jid in steps.items():
            found = {j['id'] for j in self.main.call('/api/jobs?q=' + urllib.parse.quote(name))[1]['jobs']}
            self.assertEqual(found & {base, *steps.values()}, {jid}, name)

    def test_the_whole_trash_can_be_paged(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            lab = Environment(folder)
            try:
                lab.start()
                lab.fill_trash(230)
                first = lab.call('/api/jobs')[1]
                self.assertEqual((len(first['trash']), first['trash_more'], first['trash_count'], first['jobs']), (100, True, 230, []))
                seen, more = [j['id'] for j in first['trash']], True
                while more:
                    page = lab.call('/api/jobs?trash=1&before=' + seen[-1])[1]
                    seen += [j['id'] for j in page['trash']]
                    more = page['trash_more']
                self.assertEqual(seen, [f'{n:032x}' for n in range(230, 0, -1)])
                found = lab.call('/api/jobs?trash=1&q=' + urllib.parse.quote('deleted 7 end'))[1]
                self.assertEqual(found['trash'][-1]['id'], f'{7:032x}')
                many = lab.call('/api/archive', {'ids': [f'{n:032x}' for n in range(1001)], 'archive': False})
                self.assertEqual((many[0], '1,001' in many[1]['error']), (400, True))
                self.assertEqual(lab.call('/api/archive', {'ids': seen[:120], 'archive': False})[1]['changed'], 120)
                revision = lab.call('/api/jobs')[1]['trash_revision']
                gone = lab.call('/api/trash/purge', {'mode': 'selected', 'ids': seen[120:], 'revision': revision, 'confirm': True})
                self.assertEqual((gone[0], gone[1].get('changed')), (200, 110))
            finally:
                lab.stop()

    def test_thumbnails_are_small(self):
        job = self.main.wait(self.main.submit(upload=png(picture((1600, 900)))))
        for url in (job['result']['thumb_url'], job['reference_thumb_url']):
            code, data = self.main.call(url, raw=True)
            self.assertEqual((code, data[8:12]), (200, b'WEBP'))
            self.assertLess(len(data), 60000)

    def test_a_batch_runs_on_the_server(self):
        jid = self.main.submit(count=4, seed=7, upload=png(picture()))
        listing = self.batch_end()
        self.assertEqual((listing['last_batch']['id'], listing['last_batch']['done']), (jid, 4))
        made = listing['jobs'][:4]
        self.assertEqual(listing['last_batch']['ids'], [j['id'] for j in reversed(made)])
        self.assertEqual([j['options']['seed'] for j in made], [10, 9, 8, 7])
        self.assertTrue(all(j['status'] == 'done' for j in made))
        self.assertTrue(all(j['result']['warm_start'] for j in made[:3]))
        self.assertEqual(self.main.call('/api/gpu-status')[1]['lease']['state'], 'free')

    def test_the_rest_of_a_batch_can_be_dropped(self):
        self.main.control(steps_delay=.05)
        jid = self.main.submit(count=5)
        self.main.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
        self.assertEqual(self.main.call('/api/stop', {'key': jid, 'scope': 'rest'})[0], 202)
        self.assertEqual(self.main.wait(jid)['status'], 'done')
        listing = self.main.call('/api/jobs')[1]
        self.assertIsNone(listing['active'])
        self.assertEqual((listing['last_batch']['done'], listing['last_batch']['total']), (1, 1))

    def test_every_picture_of_a_batch_is_tried_and_it_says_why_they_failed(self):
        self.main.control(mode='oom')
        before = self.main.control()['prompt']
        self.main.submit(count=4)
        listing = self.batch_end()
        self.assertEqual([listing['last_batch'][k] for k in ('done', 'failed', 'total')], [0, 4, 4])
        self.assertEqual((self.main.control()['prompt'], [j['status'] for j in listing['jobs'][:4]]), (before + 4, ['failed'] * 4))
        self.assertIn('顯存不足', listing['last_batch']['reason'])

    def test_references_can_be_used_again_without_a_new_upload(self):
        size = (1200, 800)
        first = self.main.wait(self.main.submit(upload=png(picture(size)), region_mask=mask(size, (300, 200, 800, 600))))
        again = self.main.wait(self.main.submit(reference_from=first['id']))
        self.assertEqual(again['status'], 'done', again['error'])
        self.assertEqual(again['options']['region_mask'], f"board-{again['id']}-mask.png")

    def test_the_nearly_solid_pictures_of_the_model_count_as_solid(self):
        size = (1600, 1200)
        base = picture(size).convert('RGBA')
        base.putalpha(252)
        job = self.main.wait(self.main.submit(upload=png(base), region_mask=mask(size, (300, 200, 800, 600))))
        self.assertEqual(job['status'], 'done', job)
        self.assertFalse(job['options'].get('notes'), job['options'])

    def test_transparent_references_get_a_white_background(self):
        clear = Image.new('RGBA', (400, 300), (0, 0, 0, 0))
        job = self.main.wait(self.main.submit(upload=png(clear)))
        self.assertIn('白底', job['options']['notes'][0])
        stored = Image.open(io.BytesIO(self.main.call(job['reference_url'], raw=True)[1]))
        self.assertEqual(stored.getpixel((5, 5)), (255, 255, 255))

    def test_a_refused_request_leaves_no_files(self):
        folder = self.main.folder / 'data/references'
        before = set(folder.iterdir())
        code, answer = self.main.call('/api/jobs', {'prompt': 'x', 'upload': png(picture()), 'region_mask': png(picture())})
        self.assertEqual(code, 400)
        self.assertIn('遮罩', answer['error'])
        self.assertEqual(self.main.call('/api/jobs', {'prompt': 'x', 'upload': 'bm90IGFuIGltYWdl'})[0], 400)
        self.assertEqual(set(folder.iterdir()), before)

    def test_deleting_forever_removes_every_copy_of_the_picture(self):
        size, secret = (1200, 800), 'secret' + uuid.uuid4().hex
        job = self.main.wait(self.main.submit(prompt=secret, upload=png(picture(size)), region_mask=mask(size, (300, 200, 800, 600))))
        child = self.main.wait(self.main.submit(previous=job['id']))
        output = self.main.folder / 'comfy/output'
        self.assertEqual(len(list(output.glob(f"*{job['id']}*"))), 2)
        ids = [job['id'], child['id']]
        self.assertEqual(self.main.call('/api/archive', {'ids': ids, 'archive': True})[1], {'changed': 2, 'ids': ids})
        listing = self.main.call('/api/jobs')[1]
        code, done = self.main.call('/api/trash/purge', {'mode': 'selected', 'ids': ids, 'revision': listing['trash_revision'],
                                                         'confirm': True, 'delete_owned_png': True})
        self.assertEqual((code, done['removed_png'], done['kept_png']), (200, 2, 0))
        for jid in ids:
            self.assertEqual(list(output.glob(f'*{jid}*')), [])
        self.assertFalse((self.main.folder / f"data/references/board-{job['id']}-roi.png").exists())
        for file in (self.main.folder / 'data').glob('board-history.sqlite3*'):
            self.assertNotIn(secret.encode(), file.read_bytes())

    def test_deleting_forever_counts_the_files_that_are_still_there(self):
        output, jobs = self.main.folder / 'comfy/output', [self.main.wait(self.main.submit()) for _ in range(3)]
        drawn, back, lost = (next(output.glob(f"*{job['id']}*")) for job in jobs)
        shutil.copy2(back, copy := self.main.folder / 'copy.png')  # The same bytes and the same time, as after a restore.
        copy.replace(back)
        lost.unlink()
        ids = [job['id'] for job in jobs]
        self.main.call('/api/archive', {'ids': ids, 'archive': True})
        code, done = self.main.call('/api/trash/purge', {'mode': 'selected', 'ids': ids, 'revision': self.main.call('/api/jobs')[1]['trash_revision'],
                                                         'confirm': True, 'delete_owned_png': True})
        self.assertEqual((code, done['changed'], done['removed_png'], done['kept_png']), (200, 3, 1, 1))
        self.assertEqual([path.exists() for path in (drawn, back, lost)], [False, True, False])

    def test_a_second_copy_does_not_touch_the_running_one(self):
        self.main.control(steps_delay=.05)
        jid = self.main.submit()
        self.main.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
        second = subprocess.run(self.main.board.command, env=self.main.board.env, capture_output=True, timeout=30)
        self.assertNotEqual(second.returncode, 0)
        self.assertEqual(self.main.wait(jid)['status'], 'done')

    def test_localhost_leads_to_the_real_address(self):
        request = urllib.request.Request(f'http://127.0.0.1:{self.main.board_port}/', headers={'Host': f'localhost:{self.main.board_port}'})
        class Stay(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *_):
                return None
        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.build_opener(Stay).open(request, timeout=5)
        self.assertEqual((caught.exception.code, caught.exception.headers['Location']), (302, f'http://127.0.0.1:{self.main.board_port}/'))

    def test_a_damaged_row_does_not_hide_the_history(self):
        good = self.main.wait(self.main.submit())
        with closing(sqlite3.connect(self.main.folder / 'data/board-history.sqlite3')) as c, c:
            c.execute("INSERT INTO jobs(id,created,prompt,options,status,stage) VALUES (?,?,?,?,?,?)",
                      ('f' * 32, '2020-01-01', 'old', '{broken', 'done', 'x'))
        found = {j['id']: j for j in self.main.call('/api/jobs?q=old')[1]['jobs']}
        self.assertTrue(found['f' * 32]['damaged'])
        self.assertEqual(self.main.call('/api/jobs?q=no_such_word')[0], 200)
        self.assertEqual(self.main.job(good['id'])['status'], 'done')


class Helpers(unittest.TestCase):
    """The same questions, answered by the built-in model, by a second text encoder and by a model in Ollama."""
    PAIR = {'en': 'Soft side light over muted green and brown tones, fine grain.', 'zh': '柔和的側光，低彩度的綠色與褐色，帶細微顆粒。'}

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name, ollama=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def setUp(self):
        self.main.call('/api/gpu-release', {})  # A large model stays for a moment after a question of the test before.
        self.main.control(mode='ok', steps_delay=.01, writer='')
        self.main.control('ollama_url', answer='', delay=0, vision=True, asked=None, unloads=0)

    def answers(self, value):
        """Both models give the same answer. The built-in one wraps it, as language models like to do."""
        text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
        self.main.control(writer=f'Here it is:\n```json\n{text}\n```' if text.startswith('{') else text)
        self.main.control('ollama_url', answer=text)

    def test_both_helpers_describe_a_picture(self):
        self.answers(self.PAIR)
        for helper in ('builtin', 'clip', 'ollama'):
            for route, extra in (('/api/describe', {'bilingual': True}), ('/api/describe-original', {})):
                code, out = self.main.call(route, {'upload': png(picture()), 'helper': helper, **extra})
                self.assertEqual((code, out.get('prompt_pair')), (200, self.PAIR), out)
        self.assertEqual(out['source_size'], [640, 480])
        asked = self.main.control('ollama_url')['asked']
        self.assertEqual((asked['model'], len(asked['messages'][1]['images'])), ('helper:test', 1))
        self.assertEqual(list((self.main.folder / 'comfy/input').iterdir()), [])

    def test_a_plain_answer_needs_no_json(self):
        self.answers('Warm evening light, long shadows and coarse paper grain in muted earth tones.')
        for helper in ('builtin', 'clip', 'ollama'):
            code, out = self.main.call('/api/describe', {'upload': png(picture()), 'helper': helper})
            self.assertEqual((code, out['prompt'][:18]), (200, 'Warm evening light'), out)

    def test_who_is_in_front_is_found_and_kept_with_the_picture(self):
        thing = lambda name, how='part', seen='': {'name': name, 'how': how, 'seen': seen}
        rows = [{'things': [thing('花瓶'), thing('檸檬', seen='半顆')]}]
        self.answers({'places': rows + rows})
        for helper in ('builtin', 'ollama'):
            self.assertEqual(self.main.call('/api/places', {'text': '花瓶後面有一顆檸檬', 'helper': helper}), (200, {'places': rows}))
        self.assertEqual(self.main.call('/api/places', {'text': ' '})[0], 400)
        job = self.main.wait(self.main.submit(prompt='花瓶後面有一顆檸檬。花瓶在檸檬的前面。', typed='花瓶後面有一顆檸檬', places=rows + [{'things': [thing('桌子')]}]))
        self.assertEqual((job['status'], job['options']['places']), ('done', rows))
        self.assertNotIn('places', self.main.wait(self.main.submit(prompt='一顆檸檬', places='x'))['options'])

    def test_both_helpers_translate_and_fill_in(self):
        self.answers({'zh': '草地上的狐狸', 'en': 'A fox on the grass'})
        for helper in ('builtin', 'clip', 'ollama'):
            code, out = self.main.call('/api/prompt-preview', {'text': '草地上的狐狸', 'helper': helper})
            self.assertEqual((code, out), (200, {'zh': '草地上的狐狸', 'en': 'A fox on the grass'}))
        self.answers({'slot_0': '海邊'})
        for helper in ('builtin', 'clip', 'ollama'):
            code, out = self.main.call('/api/style-preview', {'brief': '旅人彈琴', 'template': '水彩，在 [場景]', 'values': {'場景': ''}, 'helper': helper})
            self.assertEqual((code, out), (200, {'values': {'場景': '海邊'}}))

    def test_both_helpers_put_a_style_into_the_form(self):
        self.answers({'text': '水彩畫。顏色淡。\n[髮色]頭髮。', 'apart': ['一隻貓'], 'open': ['線條']})
        for helper in ('builtin', 'clip', 'ollama'):
            code, out = self.main.call('/api/style-form', {'text': '淡淡的水彩，一隻貓，[髮色]頭髮', 'helper': helper})
            self.assertEqual((code, out), (200, {'text': '水彩畫。顏色淡。\n[髮色]頭髮。', 'apart': ['一隻貓'], 'open': ['線條'], 'missing': [], 'added': [], 'lost': [], 'fresh': [], 'same': False}), helper)
        chats = self.main.control('ollama_url')['chats']
        code, out = self.main.call('/api/style-form', {'text': '淡淡的水彩，[場景]', 'helper': 'ollama'})
        self.assertEqual((code, out['missing'], out['added'], self.main.control('ollama_url')['chats'] - chats), (200, ['[場景]'], ['[髮色]'], 2), 'it asked once more')
        self.assertEqual(self.main.call('/api/style-form', {'text': ' '})[0], 400)
        self.answers('不是 JSON')
        self.assertEqual(self.main.call('/api/style-form', {'text': '水彩', 'helper': 'ollama'}), (503, {'error': '模型的回覆不完整。'}))

    def test_a_page_that_does_not_wait_any_more_ends_the_form_of_a_style(self):
        self.main.control('ollama_url', delay=30, answer='x')
        origin, body = f'http://127.0.0.1:{self.main.board_port}', json.dumps({'text': '水彩', 'helper': 'ollama'}).encode()
        with socket.create_connection(('127.0.0.1', self.main.board_port)) as s:
            s.sendall(f'POST /api/style-form HTTP/1.1\r\nHost: 127.0.0.1:{self.main.board_port}\r\nOrigin: {origin}\r\nX-NoctQ-Board: 1\r\nContent-Type: application/json\r\nContent-Length: {len(body)}\r\n\r\n'.encode() + body)
            until = time.monotonic() + 15
            while not (now := self.main.call('/api/jobs')[1])['analyzing'] and time.monotonic() < until:
                time.sleep(.1)
            self.assertEqual((now['analyzing'], now['vision']['task']), (True, 'form'))
        until = time.monotonic() + 10
        while (now := self.main.call('/api/jobs')[1])['analyzing'] and time.monotonic() < until:
            time.sleep(.1)
        self.assertFalse(now['analyzing'], 'long before the model would have answered')
        self.main.control('ollama_url', delay=0)

    def test_a_gap_of_a_style_is_filled_when_it_is_drawn(self):
        style = {'name': '卡片', 'text': '一張[季節]主題的卡片，用[顏料]畫成。', 'soft': True}
        self.answers({'slot_0': '冬天', 'slot_1': '水彩'})
        job = self.main.wait(self.main.submit(prompt='一隻貓', style=style, style_gaps=True))
        self.assertEqual((job['status'], job['options']['style']['text'], job['options'].get('gaps')), ('done', '一張冬天主題的卡片，用水彩畫成。', None), job)
        self.answers({'slot_0': '', 'slot_1': ''})  # No word for it: nothing is drawn, as before.
        job = self.main.wait(self.main.submit(prompt='一隻貓', style=style, style_gaps=True))
        self.assertEqual((job['status'], '「卡片」還有空格要你自己填：季節、顏料' in job['error']), ('failed', True), job)
        self.main.control(writer=None)
        job = self.main.wait(self.main.submit(prompt='一隻貓', style=style))
        self.assertEqual(job['options']['style']['text'], style['text'], 'only when the page asks for it')

    def test_an_answer_that_was_cut_off_is_refused(self):
        self.main.control(writer='{"en": "A long report that never')
        code, out = self.main.call('/api/describe-original', {'upload': png(picture())})
        self.assertEqual(code, 503)
        self.assertIn('不完整', out['error'])

    def test_a_large_model_stays_for_the_next_question_and_leaves_for_a_picture(self):
        before = self.main.control('ollama_url')
        words = '一碗熱騰騰的拉麵放在木桌上，湯面冒著白煙，旁邊有一雙筷子，窗外是下雨的街道，暖黃的燈光從左上方照下來。'
        for route, body, answer in (('/api/prompt-preview', {'text': '草地上的狐狸'}, {'zh': '草地上的狐狸', 'en': 'A fox on the grass'}), ('/api/describe', {'upload': png(picture())}, words), ('/api/write-preview', {'prompt': '一碗拉麵'}, words)):
            self.answers(answer)
            self.assertEqual(self.main.call(route, {**body, 'helper': 'ollama'})[0], 200, route)
            self.assertEqual((self.main.control('ollama_url')['loaded'], self.main.call('/api/gpu-status')[1]['lease']['state']), (True, 'warm'), route)
        now = self.main.control('ollama_url')
        self.assertEqual((now['loads'] - before['loads'], now['chats'] - before['chats'] > 2), (1, True))
        self.assertEqual(self.main.wait(self.main.submit())['status'], 'done')
        self.assertFalse(self.main.control('ollama_url')['loaded'])

    def test_a_text_names_the_models_of_the_last_picture(self):
        """With KEEPS_LAST in noctq_comfy.py. Or ComfyUI forgets them, and the next picture loads them again. As it comes, a text names only its own model."""
        loads = lambda graph: sorted(json.dumps(n['inputs'], sort_keys=True) for n in graph.values() if n['class_type'] in ('UNETLoader', 'CLIPLoader', 'VAELoader'))
        for keeps in ('', '1'):
            with self.subTest(keeps=keeps), tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
                with unittest.mock.patch.dict(os.environ, NOCTQ_KEEPS_LAST=keeps):
                    env = Environment(folder)
                try:
                    env.start()
                    env.control(writer='一碗熱騰騰的拉麵放在木桌上，湯面冒著白煙，旁邊有一雙筷子，窗外是下雨的街道，暖黃的燈光從左上方照下來。')
                    job = env.wait(env.submit(prompt='一碗拉麵'))
                    drawn = loads(json.loads(Image.open(io.BytesIO(env.call('/image/' + job['id'], raw=True)[1])).text['prompt']))
                    self.assertEqual(env.call('/api/write-preview', {'prompt': '一碗拉麵'})[0], 200)
                    self.assertEqual((len(drawn), loads(env.control()['last_writer'])), (3, drawn if keeps else [n for n in drawn if 'clip_name' in n]))
                finally:
                    env.stop()

    def test_a_question_leaves_the_models_of_the_last_picture(self):
        self.answers({'zh': '草地上的狐狸', 'en': 'A fox on the grass'})

        def ask():
            self.assertEqual(self.main.call('/api/prompt-preview', {'text': '草地上的狐狸'})[0], 200)
            return self.main.control()['free'], self.main.call('/api/gpu-status')[1]['lease']['state']
        self.main.wait(self.main.submit(keep_warm=30))
        free = self.main.control()['free']
        self.assertEqual(ask(), (free, 'warm'))
        self.assertTrue(self.main.wait(self.main.submit(keep_warm=0))['result']['warm_start'])
        free = self.main.control()['free']
        self.assertEqual(ask(), (free + 1, 'free'), 'nothing was there before the question, so nothing stays')

    def test_the_larger_model_writes_for_a_picture_job_and_leaves_the_card(self):
        long = '把畫面中央的橢圓改成深紅色的方塊，邊緣清楚，放在原本的位置，光線方向不變。背景的線條、顏色和取景都維持不變，方塊表面平滑，沒有其他新物件。'
        self.answers(long)
        for body, sent in (({'prompt': '一碗拉麵'}, long), ({'prompt': '中間換成紅色方塊', 'upload': png(picture())}, long)):
            job = self.main.wait(self.main.submit(expand=True, helper='ollama', **body))
            self.assertEqual((job['status'], job['prompt'], job['options']['helper']), ('done', sent, 'ollama'), job)
        seen = self.main.control('ollama_url')
        self.assertEqual((len(seen['asked']['messages'][1]['images']), seen['loaded']), (1, False))
        self.assertGreaterEqual(seen['unloads'], 2)

    def test_a_model_that_thinks_for_too_long_still_leaves_the_card(self):
        large = lambda **values: self.main.control('ollama_url', **values)
        self.addCleanup(large, levels={}, thought='')
        large(answer='', thought='先想一想', levels={'helper:test': {'values': [False, 'low', 'high']}})
        self.main.call('/api/models')  # The engine tells how much it can think.
        code, out = self.main.call('/api/prompt-preview', {'text': '草地上的狐狸', 'helper': 'ollama', 'think': 'high'})
        self.assertEqual((code, '想得太久' in out['error'], self.main.call('/api/gpu-status')[1]['lease']['state']), (503, True, 'warm'), out)
        self.main.call('/api/gpu-release', {})
        self.assertFalse(large()['loaded'])
        self.main.control(steps_delay=.1)
        jid = self.main.submit(prompt='一碗拉麵', expand=True, helper='ollama', think='high')
        self.main.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
        self.assertFalse(large()['loaded'], 'the picture needs the room')
        self.assertIn('想得太久', self.main.wait(jid)['options']['write_note'])

    def test_one_text_loads_the_large_model_once(self):
        rounds = [f'第{n}句說明畫面裡的光線、材質和遠近，讓整張圖看起來更完整' for n in range(1, 9)]
        self.answers('。'.join(rounds) + '。')
        before = self.main.control('ollama_url')
        count = lambda: {k: self.main.control('ollama_url')[k] - before[k] for k in ('chats', 'loads')}
        job = self.main.wait(self.main.submit(prompt='一碗拉麵', expand=True, helper='ollama', detail='rich'))
        self.assertEqual((job['status'], job['options']['expanded']), ('done', True), job)
        self.assertGreater(count()['chats'], 1)
        self.assertEqual((count()['loads'], self.main.control('ollama_url')['loaded']), (1, False), 'and it is gone before the picture')
        # A text that is only shown leaves the model for the next round. Another model takes its place, and a picture gets the card.
        for helper, loads in (('ollama', 2), ('ollama', 2), ('ollama:second:35b', 3)):
            self.assertEqual(self.main.call('/api/write-preview', {'prompt': '一碗拉麵', 'helper': helper, 'detail': 'rich'})[0], 200)
            self.assertEqual((count()['loads'], self.main.control('ollama_url')['loaded']), (loads, True), helper)
            self.assertEqual(self.main.call('/api/gpu-status')[1]['lease']['state'], 'warm')
        self.assertEqual(self.main.wait(self.main.submit())['status'], 'done')
        self.assertEqual((count()['loads'], self.main.control('ollama_url')['loaded']), (3, False))

    def test_a_picture_that_is_drawn_again_loads_the_large_model_once(self):
        """Its words are written, and then where the missed things are."""
        self.answers('碗放在木桌上，熱氣往上飄，旁邊有一雙筷子和一杯茶，光線從側面照來，背景是安靜的小店，主要顏色是褐色和米色。')
        self.main.control(seen=[json.dumps({'points': [{'want': '方塊是紅色', 'seen': seen, 'verdict': verdict}]}, ensure_ascii=False) for seen, verdict in (('方塊是藍色', 'no'), ('方塊是紅色', 'yes'))])
        before = self.main.control('ollama_url')
        first = self.main.submit(prompt='方塊改成紅色', upload=png(picture()), helper='ollama', follow='builtin', redraw=True)
        again = self.main.wait(first, where=lambda j: j.get('result', {}).get('redrawn'))['result']['redrawn']
        self.assertEqual(self.main.wait(again)['status'], 'done')
        now = self.main.control('ollama_url')
        self.assertGreater(now['chats'] - before['chats'], 1)
        self.assertEqual((now['loads'] - before['loads'], now['loaded']), (1, False), 'and it is gone before the picture')

    ANOTHER = '第<number>種畫面：<scene>主要顏色是褐色和米色。'

    def test_the_words_of_a_batch_are_written_while_the_large_model_is_there(self):
        self.answers(self.ANOTHER)
        self.main.control('ollama_url', delay=.3)
        before = self.main.control('ollama_url')
        jid, stages = self.main.submit(prompt='一碗拉麵', expand=True, helper='ollama', count=4, vary=True), set()
        self.main.wait(jid, ('queued', 'running', 'done', 'failed'), where=lambda j: stages.add(j['stage']) or j['status'] == 'done')
        now = self.main.control('ollama_url')
        self.assertEqual([now[k] - before[k] for k in ('chats', 'loads')] + [now['loaded']], [4, 1, False], 'all of them at once, and it is gone before the picture')
        self.assertTrue({'補寫第 2 份，共 4 份', '補寫第 4 份，共 4 份'} <= stages, stages)
        until = time.monotonic() + 30
        while not (listing := self.main.call('/api/jobs')[1])['last_batch'] and time.monotonic() < until:
            time.sleep(.1)
        jobs = listing['jobs'][:4]
        self.assertEqual([j['prompt'] for j in jobs], [fill(self.ANOTHER, n) for n in '4321'])
        self.assertEqual({(j['status'], j['options']['typed'], j['options']['helper'], j['options']['expanded']) for j in jobs}, {('done', '一碗拉麵', 'ollama', True)})
        self.assertEqual(len({j['options']['seed'] for j in jobs}), 4)
        *later, first = [j['result']['timing'] for j in jobs]
        self.assertEqual((first['texts'], [t.get('words') for t in later], 'words' in first), (4, ['ready'] * 3, False))
        self.assertTrue(.9 <= first['more'] < first['write'], first)
        self.assertGreaterEqual(first['write'], 1.2, 'the seconds of all four texts')
        self.assertLess(first.get('wait', 0), 1.2, 'nobody waited for the card in that time')
        self.assertFalse([t for t in later if 'write' in t or 'texts' in t], 'their words were there')

    def nothing_to_do(self):
        """The test before this one may have left pictures to look at."""
        until = time.monotonic() + 30
        while not self.main.call('/api/write-ahead', {'prompt': '一片葉子', 'expand': True})[1]['ready'] and time.monotonic() < until:
            time.sleep(.2)
        self.main.call('/api/gpu-release', {})

    def test_a_large_model_writes_ahead_for_every_picture(self):
        """While somebody types it is loaded once, and the pictures find their words."""
        def asked():
            now = self.main.control('ollama_url')
            return now['chats'] - before['chats'], now['loads'] - before['loads']
        self.answers(self.ANOTHER)
        self.nothing_to_do()
        before, words = self.main.control('ollama_url', delay=.2), {'prompt': '一碗拉麵', **{'expand': True, 'helper': 'ollama'}}
        two = {**words, 'count': 2, 'vary': True}
        self.assertTrue(self.main.call('/api/write-ahead', words)[1]['ready'])
        self.assertEqual(asked(), (1, 1))
        # One more picture needs one more text, and the model is still there. So it is for other words.
        self.assertTrue(self.main.call('/api/write-ahead', two)[1]['ready'])
        self.assertEqual(asked(), (2, 1))
        other = {**two, 'prompt': '一碗烏龍麵'}
        self.assertTrue(self.main.call('/api/write-ahead', other)[1]['ready'])
        self.assertEqual(asked(), (4, 1))
        jid = self.main.submit(**other)
        self.main.wait(jid)
        until = time.monotonic() + 30
        while not (listing := self.main.call('/api/jobs')[1])['last_batch'] and time.monotonic() < until:
            time.sleep(.1)
        jobs = listing['jobs'][:2]
        self.assertEqual([(j['status'], j['options']['typed'], j['options']['expanded']) for j in jobs], [('done', '一碗烏龍麵', True)] * 2, jobs)
        self.assertEqual((asked(), len({j['prompt'] for j in jobs})), ((4, 1), 2), 'nothing is written or loaded again')
        self.assertFalse(self.main.control('ollama_url')['loaded'], 'it is gone before the picture')

    def test_other_words_do_not_throw_out_the_large_model_that_writes_ahead(self):
        self.answers(self.ANOTHER)
        self.nothing_to_do()
        before, answers = self.main.control('ollama_url', delay=1.5), {}
        ask = lambda name, prompt: answers.update({name: self.main.call('/api/write-ahead', {'prompt': prompt, 'expand': True, 'helper': 'ollama', 'count': 2, 'vary': True})[1]['ready']})
        drafts = [threading.Thread(target=ask, args=pair) for pair in (('first', '一碗拉麵'), ('second', '一碗烏龍麵'), ('third', '一碗冷麵'))]
        for draft in drafts:
            draft.start()
            time.sleep(.4)
        for draft in drafts:
            draft.join(30)
        now = self.main.control('ollama_url')
        self.assertEqual(answers, {'first': False, 'second': False, 'third': True}, 'only the last words are wanted')
        self.assertEqual((now['chats'] - before['chats'], now['loads'] - before['loads']), (3, 1), 'one text ends, two are written, and it was loaded once')

    def test_nothing_more_is_written_for_pictures_that_were_dropped(self):
        self.answers(self.ANOTHER)
        self.main.control('ollama_url', delay=2)
        before = self.main.control('ollama_url')['chats']
        jid = self.main.submit(prompt='一碗拉麵', expand=True, helper='ollama', count=6, vary=True)
        self.main.wait(jid, ('running',), where=lambda j: self.main.control('ollama_url')['chats'] == before + 2)
        started, run = time.monotonic(), self.main.call('/api/jobs')[1]['batch']
        self.assertEqual((run['left'], run['vary'], run['texts']), (5, True, 5), 'the page counts the time of the texts that are still to be written')
        self.assertEqual(self.main.call('/api/stop', {'key': jid, 'scope': 'rest'})[0], 202)
        job = self.main.wait(jid)
        self.assertEqual((job['status'], job['prompt']), ('done', fill(self.ANOTHER, 1)))
        self.assertLess(time.monotonic() - started, 6)
        now = self.main.control('ollama_url')
        self.assertEqual((now['chats'], now['loaded']), (before + 2, False))
        self.assertEqual(self.main.call('/api/jobs')[1]['last_batch']['total'], 1)

    def test_stopping_the_first_picture_ends_the_words_for_the_others(self):
        self.answers(self.ANOTHER)
        self.main.control('ollama_url', delay=2)
        before = self.main.control('ollama_url')['chats']
        jid = self.main.submit(prompt='一碗拉麵', expand=True, helper='ollama', count=6, vary=True)
        self.main.wait(jid, ('running',), where=lambda j: self.main.control('ollama_url')['chats'] == before + 2)
        self.main.call('/api/stop', {'key': jid})
        self.assertEqual(self.main.wait(jid)['stage'], '已停止')
        self.assertEqual(self.main.control('ollama_url')['loaded'], False)
        self.assertIsNone(self.main.call('/api/jobs')[1]['active'])

    LARGE = {'expand': True, 'helper': 'ollama', 'own_words': True}
    MORE = '碗放在木桌上，熱氣往上飄，旁邊有一雙筷子和一杯茶，光線從側面照來，背景是安靜的小店，主要顏色是褐色和米色。'

    def lined_up(self, *bodies):
        """These jobs wait together behind a picture that is still drawn. Returns their ids and what the large model had done before them."""
        self.answers(self.MORE)
        self.main.control(steps_delay=.3)
        self.main.wait(self.main.submit(prompt='a lighthouse'), ('running',), where=lambda j: j['step'] >= 1)
        before = self.main.control('ollama_url')
        ids = [self.main.submit(**body) for body in bodies]
        self.assertEqual([job['id'] for job in self.main.call('/api/jobs')[1]['line']], ids)
        self.main.control(steps_delay=.01)
        return ids, before

    def test_the_words_of_the_jobs_in_line_are_written_while_the_large_model_is_there(self):
        self.main.control('ollama_url', delay=.3)
        (first, edit, second, plain), before = self.lined_up({'prompt': '一碗拉麵', **self.LARGE}, {'prompt': '中間換成紅色方塊', 'upload': png(picture()), **self.LARGE},
                                                             {'prompt': '一鍋火鍋', 'count': 2, 'vary': False, **self.LARGE}, {'prompt': '一杯茶', 'expand': True, 'own_words': True})
        stages = set()
        one = self.main.wait(first, ('waiting', 'queued', 'running', 'done', 'failed'), where=lambda j: stages.add(j['stage']) or j['status'] == 'done')
        self.assertIn('補寫第 2 件（排隊中）', stages)
        self.assertEqual((one['prompt'], one['result']['timing']['texts']), ('一碗拉麵\n' + self.MORE, 3), 'the edit in line as well')
        self.assertTrue(.2 < one['result']['timing']['more'] < one['result']['timing']['write'], one['result']['timing'])
        waiting = self.main.job(second)
        self.assertEqual((waiting['prompt'], waiting['options']['typed'], 'expand' in waiting['options']), ('一鍋火鍋\n' + self.MORE, '一鍋火鍋', False))
        self.main.control(steps_delay=.1)
        self.assertEqual(self.main.wait(second, ('running',))['words'], 'ready', 'the page counts no time for them')
        self.main.control(steps_delay=.01)
        done = [self.main.wait(jid) for jid in (edit, second, plain)]
        self.assertEqual([(j['status'], j['prompt'].split('\n')[0], 'line' in j['options']) for j in done], [('done', text, False) for text in ('中間換成紅色方塊', '一鍋火鍋', '一杯茶')])
        timing = done[1]['result']['timing']
        self.assertEqual((timing['words'], 'write' in timing, 'texts' in timing), ('ready', False, False))
        now = self.main.control('ollama_url')
        self.assertEqual((now['loads'] - before['loads'], now['chats'] - before['chats'], now['loaded']), (1, 3, False), 'once for all of them, also for the edit, which has a picture to look at')
        self.assertEqual(len(now['asked']['messages'][1].get('images', ())), 0, 'the last one is a new picture again')
        batch = [j for j in self.main.call('/api/jobs')[1]['jobs'] if j['options'].get('typed') == '一鍋火鍋']
        self.assertEqual([(j['status'], j['prompt']) for j in batch], [('done', '一鍋火鍋\n' + self.MORE)] * 2)

    def test_the_batches_in_line_get_all_their_words_at_once(self):
        """Sent one after the other, the same work must not load the large model for each of them."""
        (first, second, edit), before = self.lined_up({'prompt': '一碗拉麵', 'count': 2, 'vary': True, **self.LARGE}, {'prompt': '一盤水餃', 'count': 3, 'vary': True, **self.LARGE},
                                                      {'prompt': '中間換成紅色方塊', 'upload': png(picture()), 'count': 2, 'vary': True, **self.LARGE})
        self.answers(self.ANOTHER)
        self.main.wait(edit)
        until = time.monotonic() + 30
        while (listing := self.main.call('/api/jobs')[1])['active'] and time.monotonic() < until:
            time.sleep(.1)
        now, made = self.main.control('ollama_url'), {jid: [j for j in listing['jobs'] if j.get('batch') == jid] for jid in (first, second, edit)}
        self.assertEqual((now['loads'] - before['loads'], now['loaded']), (1, False), 'once for seven pictures')
        self.assertEqual([len(jobs) for jobs in made.values()], [2, 3, 2])
        for jid, text in ((first, '一碗拉麵'), (second, '一盤水餃'), (edit, '中間換成紅色方塊')):
            self.assertEqual({(j['status'], j['options'].get('typed'), 'expand' in j['options'], 'vary' in j['options'], 'line' in j['options']) for j in made[jid] if j['options'].get('typed')}, {('done', text, False, False, False)})
            self.assertEqual(len({j['prompt'] for j in made[jid]}), len(made[jid]), 'words of its own for every picture')
            self.assertEqual(len({j['options']['seed'] for j in made[jid]}), len(made[jid]))
            self.assertEqual([j['options'].get('apart') for j in reversed(made[jid])], [None] * 2 if jid == edit else [['照原句'], ['遠景', '黃昏'], ['近景', '陰天']][:len(made[jid])])
        self.assertFalse([j for jid in (second, edit) for j in made[jid] if 'write' in j['result']['timing']])

    def test_a_batch_in_line_writes_the_rest_when_it_is_its_turn(self):
        (first, second), before = self.lined_up({'prompt': '一碗拉麵', 'count': 10, 'vary': True, **self.LARGE}, {'prompt': '一盤水餃', 'count': 4, 'vary': True, **self.LARGE})
        self.answers(self.ANOTHER)
        self.main.wait(second, seconds=60)
        until = time.monotonic() + 60
        while (listing := self.main.call('/api/jobs')[1])['active'] and time.monotonic() < until:
            time.sleep(.1)
        made, now = [j for j in listing['jobs'] if j.get('batch') == second], self.main.control('ollama_url')
        self.assertEqual((now['loads'] - before['loads'], now['chats'] - before['chats']), (2, 14), 'twelve at once, and the last two')
        self.assertEqual(([j['status'] for j in made], len({j['prompt'] for j in made}), {j['options']['typed'] for j in made}), (['done'] * 4, 4, {'一盤水餃'}))

    def test_a_change_that_waits_for_its_picture_gets_its_words_when_that_is_there(self):
        """Before that the large model would write about a picture that it has never seen."""
        self.answers(self.MORE)
        self.main.control(steps_delay=.3)
        self.main.wait(self.main.submit(prompt='a lighthouse'), ('running',), where=lambda j: j['step'] >= 1)
        before = self.main.control('ollama_url')
        first = self.main.submit(prompt='一碗拉麵', **self.LARGE)
        change = self.main.submit(prompt='中間換成紅色方塊', previous=first, **self.LARGE)
        self.assertEqual(self.main.job(change)['options']['needs'], first)
        self.main.control(steps_delay=.01)
        one, two = self.main.wait(first), self.main.wait(change)
        self.assertEqual((one['status'], two['status'], 'texts' in one['result']['timing'], 'words' in two['result']['timing']), ('done', 'done', False, False))
        now = self.main.control('ollama_url')
        self.assertEqual((now['loads'] - before['loads'], len(now['asked']['messages'][1]['images']), now['loaded']), (2, 1, False), 'it saw the picture')

    def test_a_job_that_is_taken_out_of_the_line_keeps_its_own_words(self):
        self.main.control('ollama_url', delay=1.5)
        (first, gone, last), before = self.lined_up(*({'prompt': text, **self.LARGE} for text in ('一碗拉麵', '一盤水餃', '一杯茶')))
        self.main.wait(first, ('running',), where=lambda j: self.main.control('ollama_url')['chats'] == before['chats'] + 2)
        self.assertEqual(self.main.call('/api/unqueue', {'ids': [gone]})[0], 200)
        self.main.control('ollama_url', delay=0)
        self.assertEqual([self.main.wait(jid)['status'] for jid in (first, last)], ['done', 'done'])
        trash = next(j for j in self.main.call('/api/jobs?trash=1')[1]['trash'] if j['id'] == gone)
        self.assertEqual((trash['prompt'], trash['stage'], 'expanded' in trash['options']), ('一盤水餃', '已取消', False))
        self.assertEqual((self.main.job(last)['prompt'], self.main.control('ollama_url')['loaded']), ('一杯茶\n' + self.MORE, False))

    def test_a_stop_during_the_words_of_the_next_job_ends_only_the_first_one(self):
        self.main.control('ollama_url', delay=1.5)
        (first, second), before = self.lined_up({'prompt': '一碗拉麵', **self.LARGE}, {'prompt': '一盤水餃', **self.LARGE})
        self.main.wait(first, ('running',), where=lambda j: self.main.control('ollama_url')['chats'] == before['chats'] + 2)
        self.main.call('/api/stop', {'key': first})
        self.main.control('ollama_url', delay=0)
        self.assertEqual(self.main.wait(first)['stage'], '已停止')
        done = self.main.wait(second)
        self.assertEqual((done['status'], done['prompt'], self.main.control('ollama_url')['loaded']), ('done', '一盤水餃\n' + self.MORE, False))

    def test_a_batch_that_is_cut_short_does_not_load_the_model_again_for_the_line(self):
        self.main.control('ollama_url', delay=1.5)
        (first, second), before = self.lined_up({'prompt': '一碗拉麵', 'count': 4, 'vary': True, **self.LARGE}, {'prompt': '一盤水餃', **self.LARGE})
        self.main.wait(first, ('running',), where=lambda j: self.main.control('ollama_url')['chats'] == before['chats'] + 2)
        self.assertEqual(self.main.call('/api/stop', {'key': first, 'scope': 'rest'})[0], 202)
        self.main.control('ollama_url', delay=0)
        one, two = self.main.wait(first), self.main.wait(second)
        self.assertEqual((one['status'], 'texts' in one['result']['timing']), ('done', False), 'the model left with the text that nobody wants any more')
        self.assertEqual((two['status'], two['prompt'], 'words' in two['result']['timing']), ('done', '一盤水餃\n' + self.MORE, False), 'and comes back for the one that needs it')

    def test_a_waiting_job_that_cannot_be_read_costs_no_other_picture(self):
        self.main.control('ollama_url', delay=1)
        (first, odd, last), before = self.lined_up(*({'prompt': text, **self.LARGE} for text in ('一碗拉麵', '一盤水餃', '一杯茶')))
        with closing(sqlite3.connect(self.main.folder / 'data/board-history.sqlite3')) as c, c:
            c.execute("UPDATE jobs SET options=json_remove(options, '$.seed') WHERE id=?", (odd,))
        done = [self.main.wait(jid) for jid in (first, odd, last)]
        self.assertEqual([j['status'] for j in done], ['done', 'failed', 'done'], done[0]['error'])
        self.assertEqual((done[2]['prompt'], self.main.control('ollama_url')['loaded']), ('一杯茶\n' + self.MORE, False))

    def test_a_second_large_model_can_be_chosen(self):
        page = html.unescape(self.main.call('/', raw=True)[1].decode())
        listed = json.loads(re.search(r'data-large-models="(\[.*?\])" data-', page)[1])
        self.assertEqual([row[:3] for row in listed], [['ollama', 'helper:test', ''], ['ollama:second:35b', 'second:35b', 'Second']])
        self.answers({'zh': '草地上的狐狸', 'en': 'A fox on the grass'})
        for helper, model in (('ollama:second:35b', 'second:35b'), ('ollama', 'helper:test')):
            self.assertEqual(self.main.call('/api/prompt-preview', {'text': '草地上的狐狸', 'helper': helper})[0], 200)
            seen = self.main.control('ollama_url')
            self.assertEqual((seen['asked']['model'], seen['loaded']), (model, True), 'the one that answered stays for the next question')
        self.assertEqual(self.main.control('ollama_url')['unloads'], 1, 'and it gives the card to the other one')
        self.main.call('/api/gpu-release', {})
        self.assertFalse(self.main.control('ollama_url')['loaded'])
        self.answers('一碗熱騰騰的拉麵放在木桌上，湯面冒著白煙，旁邊有一雙筷子，窗外是下雨的街道，暖黃的燈光從左上方照下來。')
        job = self.main.wait(self.main.submit(prompt='一碗拉麵', expand=True, helper='ollama:second:35b'))
        self.assertEqual((job['status'], job['options']['helper'], job['options']['expanded']), ('done', 'ollama:second:35b', True), job)
        self.assertEqual(self.main.control('ollama_url')['asked']['model'], 'second:35b')
        self.assertEqual(self.main.call('/api/prompt-preview', {'text': 'x', 'helper': 'ollama:gone'})[0], 400)
        # The main one is still found under the name that it had among the others.
        job = self.main.wait(self.main.submit(prompt='一碗拉麵', expand=True, helper='ollama:helper:test'))
        self.assertEqual((job['status'], job['options']['helper'], job['options']['expanded']), ('done', 'ollama', True), job)

    def test_the_second_text_encoder_writes_but_does_not_draw(self):
        job = self.main.wait(self.main.submit(prompt='一碗拉麵', expand=True, helper='clip'))
        self.assertEqual((job['status'], job['options']['helper'], job['options']['expanded']), ('done', 'clip', True), job)
        self.assertEqual(self.main.control()['last_writer']['2']['inputs']['clip_name'], 'other_uncensored.safetensors')
        body = self.main.call('/image/' + job['id'], raw=True)[1]
        self.assertEqual(json.loads(Image.open(io.BytesIO(body)).info['prompt'])['2']['inputs']['clip_name'], 'qwen3vl_8b_int8_convrot.safetensors')

    def test_a_sentence_about_a_child_is_written_like_any_other(self):
        job = self.main.wait(self.main.submit(prompt='小孩放風箏', expand=True))
        self.assertEqual((job['status'], job['options']['expanded']), ('done', True), job)

    def test_a_silent_ollama_costs_no_picture(self):
        self.main.control('ollama_url', vision=False)
        job = self.main.wait(self.main.submit(prompt='換成紅色', upload=png(picture()), expand=True, helper='ollama'))
        self.assertEqual((job['status'], job['prompt']), ('done', '換成紅色'), job)
        self.assertIn('不能看圖', job['options']['write_note'])

    def test_stop_works_while_the_larger_model_writes(self):
        self.main.control('ollama_url', delay=15)
        jid = self.main.submit(prompt='一碗拉麵', expand=True, helper='ollama')
        self.main.wait(jid, states=('running',), where=lambda j: self.main.control('ollama_url')['asked'])
        started = time.monotonic()
        self.main.call('/api/stop', {'key': jid})
        self.assertEqual(self.main.wait(jid)['stage'], '已停止')
        self.assertLess(time.monotonic() - started, 8)

    def test_an_unknown_helper_is_refused(self):
        self.assertEqual(self.main.call('/api/jobs', {'prompt': 'fox', 'preset': 'draft', 'helper': 'cloud'})[0], 400)


class PoseOfAPhoto(unittest.TestCase):
    GROUP = 3

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name, pose_model='pose.safetensors', pose_control='control.safetensors').start()

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def graph(self, job):
        with Image.open(next((self.main.folder / 'comfy/output').glob(f"*{job['result']['image_path'][-46:-12]}*_00001_.png"), job['result']['image_path'])) as im:
            return json.loads(im.text['prompt'])

    def staged(self, graph, key):
        return self.main.folder / 'comfy/input' / graph[key]['inputs']['image']

    def test_a_photo_gives_the_area_the_figure_and_the_words(self):
        base = picture((1200, 800))
        code, got = self.main.call('/api/pose', {'upload': png(base), 'photo': png(picture((900, 1200)))})
        self.assertEqual(code, 200, got)
        area, figure = (Image.open(io.BytesIO(base64.b64decode(got[key]))) for key in ('mask', 'figure'))
        self.assertEqual((area.size, area.mode, figure.size), (base.size, 'L', base.size))
        self.assertEqual([area.getpixel(p) for p in ((600, 400), (5, 5), (1190, 790))], [255, 0, 0])
        self.assertTrue(got['words'].startswith('讓他改成這個姿勢：'))
        self.assertIn('他還是穿著', got['words'])
        self.assertEqual(list((self.main.folder / 'comfy/input').glob('*')), [], 'the staged pictures are gone')
        self.assertEqual(self.main.call('/api/jobs')[1]['jobs'], [], 'nothing was drawn')
        # The person that the user marked is the one that is read.
        self.main.call('/api/pose', {'upload': png(base), 'photo': png(picture((900, 1200))), 'region_mask': mask(base.size, (300, 100, 700, 700))})
        graph = self.main.control()['last_pose']
        self.assertEqual([n['inputs'] for n in graph.values() if n['class_type'] == 'PrimitiveBoundingBox'], [{'x': 300, 'y': 100, 'width': 401, 'height': 601}])

        # The person follows the figure, and a job that repeats this one does so too. Both are cut to the part that the model gets.
        given = {'region_mask': got['mask'], 'pose': got['figure'], 'expand': False}
        job = self.main.wait(self.main.submit(prompt=got['words'], upload=png(base), **given))
        again = self.main.wait(self.main.submit(prompt=got['words'], reference_from=job['id'], expand=False))
        for done in (job, again):
            self.assertEqual((done['status'], done['options']['pose']), ('done', f"board-{done['id']}-pose.png"), done)
            graph = self.graph(done)
            self.assertEqual(graph['6']['inputs']['model'], ['65', 0])
            self.assertEqual({k: graph['65']['inputs'][k] for k in ('image', 'inpaint_image', 'mask', 'model_patch')},
                             {'image': ['62', 0], 'inpaint_image': ['63', 0], 'mask': ['64', 0], 'model_patch': ['61', 0]})
            self.assertEqual(graph['63']['inputs']['image'], graph['4']['inputs']['image'])
        saved = self.main.folder / 'data/references'
        self.assertEqual(len(list(saved.glob('board-*-pose.png'))), 2)

    def test_what_cannot_work_is_said(self):
        base = png(picture((1200, 800)))
        self.main.control(people=0)
        self.assertEqual(self.main.call('/api/pose', {'upload': base, 'photo': base}), (400, {'error': '底圖裡找不到人物，或看不到肩膀。有好幾個人時，先圈出要改的那個人。'}))
        self.main.control(people=1)
        self.assertEqual(self.main.call('/api/pose', {'photo': base})[0], 400)
        self.assertEqual(self.main.call('/api/jobs', {'prompt': 'x', 'upload': base, 'pose': base})[1]['error'], '照片的姿勢要和選區一起送出。')
        code, answer = self.main.call('/api/jobs', {'prompt': 'x', 'upload': base, 'region_mask': mask((1200, 800), (300, 200, 800, 600)), 'pose': png(picture((600, 400)))})
        self.assertEqual((code, answer['error']), (400, '姿勢圖和底圖的大小不同，請重新選照片。'))


class EightSteps(unittest.TestCase):
    GROUP = 3

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name, turbo_lora='chatrlabs-omni-turbo-8step-fp32.safetensors').start()

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def draw(self, **body):
        job = self.main.wait(self.main.submit(**body))
        self.assertEqual(job['status'], 'done', job)
        path = self.main.folder / 'comfy' / 'output' / Path(job['result']['image_path']).name
        with Image.open(path) as im:
            graph = json.loads(im.text['prompt'])
        return job, graph

    def test_pictures_and_edits_take_eight_steps_when_the_page_asks_for_it(self):
        job, graph = self.draw(turbo=True)
        self.assertEqual((job['result']['steps'], job['result']['turbo'], job['result']['negative']), (8, True, ''))
        self.assertEqual(graph['6']['inputs']['sampler_name'], 'er_sde')
        self.assertEqual((graph['4']['class_type'], graph['4']['inputs']['prompt']), ('TextEncodeMingImageEdit', job['result']['sent'] if 'sent' in job['result'] else job['prompt']))
        edited, graph = self.draw(turbo=True, prompt='make it red', previous=job['id'])
        self.assertEqual((edited['result']['steps'], graph['28']['inputs']['model']), (8, ['30', 0]))
        larger, graph = self.draw(turbo=True, prompt='', previous=job['id'], refine=True)
        self.assertEqual((larger['result']['steps'], larger['result']['turbo'], graph['6']['inputs']['denoise'], '29' in graph), (4, True, .4, True))
        full, graph = self.draw()
        self.assertEqual((full['result']['steps'], full['result'].get('turbo'), '29' in graph), (25, None, False))

    def test_a_sampler_and_a_schedule_can_be_chosen(self):
        listed = self.main.call('/api/samplers')[1]
        self.assertEqual((listed['samplers'][0], 'er_sde' in listed['samplers'], 'beta' in listed['schedules']), ('euler', True, True))
        job, graph = self.draw(sampler='er_sde', schedule='beta')
        self.assertEqual([graph['6']['inputs'][k] for k in ('sampler_name', 'scheduler', 'steps')], ['er_sde', 'beta', 25])
        self.assertEqual([job['options'][k] for k in ('sampler', 'schedule')], ['er_sde', 'beta'])
        edited, graph = self.draw(prompt='make it red', previous=job['id'], sampler='dpmpp_2m', schedule='simple')
        self.assertEqual(graph['6']['inputs']['sampler_name'], 'dpmpp_2m')
        larger, graph = self.draw(prompt='', previous=job['id'], refine=True, sampler='er_sde')
        self.assertEqual((graph['6']['inputs']['sampler_name'], larger['options'].get('sampler')), ('euler', None), 'a picture is made larger in the usual way')
        self.assertEqual(self.main.call('/api/jobs', {'prompt': 'a fox', 'sampler': 'a b'})[0], 400)

    def test_eight_steps_stay_when_there_are_words_to_avoid(self):
        job = self.draw(turbo=True, negative='clouds')[0]
        self.assertEqual((job['result']['steps'], job['result']['negative'], job['options']['negative']), (8, '', 'clouds'), 'the writer avoids them, the fast model cannot')

    def test_a_missing_file_is_named(self):
        self.main.control(mode='missing-model')
        job = self.main.wait(self.main.submit(turbo=True))
        self.main.control(mode='ok')
        self.assertIn('Setup-NoctQ.ps1', job['error'])


class Followed(unittest.TestCase):
    """The local model compares finished pictures with the request, and new work goes first."""
    GROUP = 2

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name, ollama=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def setUp(self):
        self.main.control(mode='ok', steps_delay=.01, writer='', pointer='')
        self.looking(lambda now: not now or not (now['now'] or now['waiting']))  # The last picture of the test before would take the answer that is meant for this one.
        self.sees(('一隻狐狸', '一隻狐狸', 'yes'))

    def sees(self, *points):
        """The answer about the next picture. Lists of points are the answers for one picture after another."""
        answers = [json.dumps({'points': [dict(zip(('want', 'seen', 'verdict'), p)) for p in one]}, ensure_ascii=False)
                   for one in (points if isinstance(points[0], list) else [points])]
        self.main.control(seen=answers)

    def compared(self, jid):
        return self.main.wait(jid, where=lambda j: j.get('result', {}).get('followed'))['result']['followed']

    def looking(self, test, seconds=20):
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            now = self.main.call('/api/jobs')[1]['looking']
            if test(now):
                return now
            time.sleep(.05)
        self.fail(f'the line of pictures is {now}')

    def asked(self):
        graph = self.main.control()['last_writer']
        return graph['29']['inputs']['value'], graph['30']['inputs']['prompt'], sum(n['class_type'] == 'LoadImage' for n in graph.values())

    def test_a_new_picture_is_compared_with_the_words_of_the_user(self):
        self.main.control(writer='一隻紅狐狸坐在長滿青苔的石頭上，柔和的晨光從左側照來，背景是模糊的森林，毛髮清楚。')
        jid = self.main.submit(prompt='一隻狐狸', expand=True, follow='builtin')
        found = self.compared(jid)
        self.assertEqual((found['level'], found['points']), ('ok', [{'want': '一隻狐狸', 'seen': '一隻狐狸', 'verdict': 'yes'}]))
        system, text, pictures = self.asked()
        self.assertIn('finished picture shows', system)
        self.assertEqual((text, pictures), ('Request: 一隻狐狸', 1))
        self.assertIsNone(self.main.call('/api/jobs')[1]['looking'])
        self.assertEqual(list((self.main.folder / 'comfy/input').iterdir()), [])

    def test_an_edit_is_compared_with_its_original(self):
        self.sees(('大衣改成紅色', '大衣是紅色', 'yes'), ('戴上帽子', '沒有帽子', 'no'))
        found = self.compared(self.main.submit(prompt='大衣改成紅色，戴上帽子', upload=png(picture()), upload2=png(picture((300, 200))), follow='clip'))
        self.assertEqual(found['level'], 'warn')
        system, text, pictures = self.asked()
        self.assertIn('Picture 1 is the original', system)
        self.assertEqual((text, pictures), ('Edit request: 大衣改成紅色，戴上帽子', 3))
        self.assertEqual(self.main.control()['last_writer']['2']['inputs']['clip_name'], 'other_uncensored.safetensors')

    def test_nothing_is_compared_without_the_wish_or_without_words(self):
        self.main.wait(self.main.submit())
        self.main.wait(self.main.submit(prompt='', upload=png(picture()), backdrop='none', follow='builtin'))
        self.looking(lambda now: not now)
        self.assertFalse([j for j in self.main.call('/api/jobs')[1]['jobs'] if 'transparent background' in j['options'].get('sent', '') and 'followed' in j['result']])

    def test_new_work_goes_first(self):
        first = self.main.submit(follow='builtin')
        self.main.wait(first)
        self.main.control(steps_delay=1.5)  # Reading takes fifteen seconds now.
        self.looking(lambda now: now and now['now'] == first)
        time.sleep(.6)
        started = time.monotonic()
        self.main.control(steps_delay=.01)
        second = self.main.submit(follow='builtin')
        self.assertNotIn('followed', self.main.wait(first)['result'])
        self.assertEqual(self.main.wait(second)['status'], 'done')
        self.assertLess(time.monotonic() - started, 8)
        for jid in (first, second):
            self.assertEqual(self.compared(jid)['level'], 'ok')

    def test_a_question_to_the_helper_goes_first(self):
        first = self.main.submit(follow='builtin')
        self.main.wait(first)
        self.main.control(steps_delay=1.5)
        self.looking(lambda now: now and now['now'] == first)
        started = time.monotonic()
        self.main.control(steps_delay=.01, writer=json.dumps({'zh': '狐狸', 'en': 'A fox'}))
        self.assertEqual(self.main.call('/api/prompt-preview', {'text': '狐狸'})[0], 200)
        self.assertLess(time.monotonic() - started, 8)
        self.compared(first)

    def test_a_batch_is_compared_when_it_is_complete(self):
        self.main.submit(prompt='three boats', count=3, follow='builtin')
        until, jobs = time.monotonic() + 30, []
        while time.monotonic() < until and sum('followed' in j.get('result', {}) for j in jobs) < 3:
            jobs = [j for j in self.main.call('/api/jobs')[1]['jobs'] if j['prompt'] == 'three boats']
            time.sleep(.1)
        self.assertEqual([j['result']['followed']['level'] for j in jobs], ['ok'] * 3)

    def test_an_answer_that_cannot_be_read_changes_nothing(self):
        self.main.control(seen='I cannot help with that.')
        jid = self.main.submit(follow='builtin')
        failed = self.looking(lambda now: now and now['failed'] and now['failed']['id'] == jid)
        self.assertIn('無法使用', failed['failed']['text'])
        self.assertNotIn('followed', self.main.wait(jid)['result'])
        self.sees(('森林', '沙漠', 'no'))
        code, out = self.main.call('/api/compare', {'id': jid})
        self.assertEqual((code, jid in (out['looking']['now'], *out['looking']['waiting'])), (202, True))
        self.assertEqual(self.compared(jid)['level'], 'warn')

    def test_requests_that_cannot_work_are_refused(self):
        refined = self.main.wait(self.main.submit(prompt='', upload=png(picture((800, 600))), refine=True))['id']
        for body, code in (({'id': refined}, 400), ({'id': 'f' * 32}, 404), ({}, 404), ({'id': refined, 'helper': 'ollama'}, 400)):
            self.assertEqual(self.main.call('/api/compare', body)[0], code, body)
        self.assertEqual(self.main.call('/api/jobs', {'prompt': 'fox', 'follow': 'ollama'})[0], 400)
        self.assertEqual(self.main.call('/api/redraw', {'id': refined})[0], 400)
        self.assertEqual(self.main.call('/api/redraw', {'id': 'f' * 32})[0], 404)

    def test_a_picture_that_the_check_warns_about_is_drawn_anew(self):
        self.addCleanup(self.main.control, mode='ok')
        self.main.control(mode='same')
        first = self.main.wait(self.main.submit(prompt='make it blue', upload=png(picture()), seed=5))
        self.assertEqual(first['result']['checks']['items'][0]['code'], 'unchanged')
        self.main.control(mode='ok')
        code, made = self.main.call('/api/redraw', {'id': first['id']})
        self.assertEqual((code, made['options']['redraw_of'], made['options']['seed'] != 5), (202, first['id'], True))
        made = self.main.wait(made['id'])
        self.assertEqual((made['status'], made['result']['checks']['level']), ('done', 'ok'))
        self.assertEqual(self.main.call('/api/redraw', {'id': made['id']})[0], 400, 'nothing is wrong with this one')

    MISSED = [('小孩', '草地上的小孩', 'yes'), ('風箏', '只有一條線', 'no')]
    THERE = [('小孩', '草地上的小孩', 'yes'), ('風箏', '在天空中央', 'yes')]

    def repeated(self, first):
        """The picture that was drawn because the first one missed something."""
        other = self.main.wait(first, where=lambda j: j.get('result', {}).get('redrawn'))['result']['redrawn']
        return self.main.wait(other)

    def test_a_picture_that_misses_something_is_drawn_once_more(self):
        self.sees(self.MISSED, self.MISSED)
        self.main.control(writer='一個小孩站在草地上，手裡握著線軸，頭微微抬起，陽光從左側照來，背景是遠處的樹林，畫面乾淨明亮。')
        first = self.main.submit(prompt='小孩放風箏', expand=True, follow='builtin', redraw=True, seed=7)
        again = self.repeated(first)
        opts = again['options']
        self.assertEqual((opts['redraw_of'], opts['missed'], opts['typed'], opts['expanded']), (first, ['風箏'], '小孩放風箏', True))
        self.assertNotEqual(opts['seed'], 7)
        self.assertTrue(opts['sent'].endswith('畫面中必須清楚看到：風箏。'), opts['sent'])
        self.assertEqual(self.compared(again['id'])['level'], 'warn')
        time.sleep(1)  # Once is enough, even when the second one misses it too.
        data = self.main.call('/api/jobs')[1]
        self.assertEqual((data['jobs'][0]['id'], data['active'], data['redrawing']), (again['id'], None, None))

    def test_the_second_picture_keeps_the_text_of_the_first(self):
        written = lambda: len([t for t in self.main.control()['asked'] if t.startswith('小孩放風箏\nFrame:')])
        self.sees(self.MISSED, self.THERE)
        before = written()  # Other tests of this class send the same words.
        first = self.main.submit(prompt='小孩放風箏', expand=True, follow='builtin', redraw=True)
        again = self.repeated(first)
        old = self.main.job(first)
        self.assertEqual((again['prompt'], again['options']['typed']), (old['prompt'], '小孩放風箏'))
        self.assertEqual(again['options']['sent'], old['prompt'] + '\n畫面中必須清楚看到：風箏。')
        self.assertEqual(self.compared(again['id'])['level'], 'ok')
        self.assertEqual(written(), before + 1, 'nothing is written twice')

    WHERE = '風箏飛在小孩頭頂右上方的空曠天空，約有小孩身體一半大，紅色菱形布面，白線一路連到他手中的線軸。'

    def test_the_second_picture_says_where_the_missed_thing_is(self):
        self.sees(self.MISSED, self.THERE)
        self.main.control(pointer=self.WHERE)
        first = self.main.submit(prompt='小孩放風箏', expand=True, follow='builtin', redraw=True)
        again = self.repeated(first)
        old = self.main.job(first)
        self.assertEqual(again['prompt'], old['prompt'], 'the text of the request stays as it was')
        self.assertEqual(again['options']['sent'], old['prompt'] + self.WHERE + '\n畫面中必須清楚看到：風箏。')
        asked = [t for t in self.main.control()['asked'] if 'Missing: ' in t]
        self.assertTrue(asked[-1].startswith('Request: 小孩放風箏\nMissing: 風箏\nDescription:\n' + old['prompt']), asked[-1])

    def test_a_text_of_the_user_alone_gets_no_words_of_the_helper(self):
        self.sees(self.MISSED, self.THERE)
        self.main.control(pointer=self.WHERE)
        again = self.repeated(self.main.submit(prompt='小孩放風箏', follow='builtin', redraw=True))
        self.assertEqual(again['options']['sent'], '小孩放風箏\n畫面中必須清楚看到：風箏。')

    def test_letters_that_nobody_asked_for_are_left_out(self):
        self.sees(self.MISSED, self.THERE)
        self.main.control(pointer='風箏飛在右上方的空曠天空，紅色菱形布面上寫著「春風」，白線連到小孩手中的線軸。')
        first = self.main.submit(prompt='小孩放風箏', expand=True, follow='builtin', redraw=True)
        self.assertEqual(self.repeated(first)['options']['sent'], self.main.job(first)['prompt'] + '\n畫面中必須清楚看到：風箏。')

    def test_a_change_of_style_is_repeated_with_its_own_description(self):
        self.sees([('整張圖是水墨畫', '一般照片', 'no')], [('整張圖是水墨畫', '水墨畫', 'yes')])
        ink = next(s for s in self.main.call('/api/options')[1]['styles'] if s['id'] == 'ink')
        first = self.main.submit(prompt='', upload=png(picture()), style={'name': ink['name'], 'text': ink['text']}, expand=True, follow='builtin', redraw=True)
        again = self.repeated(first)
        self.assertEqual(again['options']['sent'], self.main.job(first)['options']['sent'] + '\n必須做到：整張圖是水墨畫。')

    def test_a_name_on_a_sign_is_read_and_not_guessed(self):
        self.sees([('書店', '書店', 'yes'), ('招牌寫著「晨光」', '晨光', 'yes')])
        self.main.control(texts='{"texts": ["光辰"]}')
        first = self.main.submit(prompt='書店，招牌寫著「晨光」', follow='builtin', redraw=True)
        self.assertEqual([(p['want'], p['verdict']) for p in self.compared(first)['points']], [('書店', 'yes'), ('「晨光」字樣', 'no')])
        self.main.control(texts='{"texts": ["晨光"]}')
        again = self.repeated(first)
        self.assertTrue(again['options']['sent'].endswith('畫面中必須清楚看到：「晨光」字樣。'), again['options']['sent'])
        self.assertEqual(self.compared(again['id'])['level'], 'ok')

    def test_an_edit_is_done_again_from_its_own_base(self):
        self.sees([('大衣是紅色', '大衣是米色', 'no')], [('大衣是紅色', '大衣是紅色', 'yes')])
        first = self.main.submit(prompt='大衣改成紅色', upload=png(picture()), follow='builtin', redraw=True, detail='300-500')
        again = self.repeated(first)
        self.assertEqual((self.main.wait(first)['options'].get('expanded'), again['options']['detail']), (None, '300-500'), 'sent as typed, and written out the way that was chosen')
        # The words went out as they were typed, and that was not enough. This time the writer looks at the base as well.
        self.assertEqual((again['options']['expanded'], again['options']['typed']), (True, '大衣改成紅色'))
        self.assertIn('大衣改成紅色', again['prompt'])
        self.assertTrue(again['options']['sent'].endswith('\n必須做到：大衣是紅色。'), again['options']['sent'])
        self.assertEqual(self.main.call(again['reference_url'], raw=True)[0], 200)
        self.assertEqual(self.compared(again['id'])['level'], 'ok')

    def test_nothing_is_drawn_again_without_the_wish(self):
        self.sees(self.MISSED)
        for body in ({}, {'count': 2, 'redraw': True}):
            jid = self.main.submit(prompt='小孩放風箏', follow='builtin', **body)
            self.assertEqual(self.compared(jid)['level'], 'warn')
            self.looking(lambda now: not now)
            time.sleep(.5)
            self.assertFalse([j for j in self.main.call('/api/jobs')[1]['jobs'] if j['options'].get('redraw_of') == jid])
        # The user can still ask for it.
        code, made = self.main.call('/api/redraw', {'id': jid})
        self.assertEqual((code, made['options']['missed']), (202, ['風箏']), made)
        self.assertEqual(self.repeated(jid)['id'], made['id'])
        self.compared(made['id'])  # Else its check takes the first answer of the next test.

    def tries(self, first, count):
        """All pictures of one request as soon as nothing more comes, the newest first."""
        until, calm = time.monotonic() + 120, 0
        while time.monotonic() < until and calm < 8:
            now = self.main.call('/api/jobs')[1]
            found = [j for j in now['jobs'] if first in (j['id'], j['options'].get('redraw_of'))]
            calm = calm + 1 if not now['active'] and not now['looking'] and len(found) >= count else 0
            time.sleep(.1)
        self.assertEqual(len(found), count)
        return found

    def test_the_best_of_several_tries_stands_in_front(self):
        both = [('小孩', '沒有人', 'no'), ('風箏', '只有一條線', 'no')]
        self.sees(both, self.MISSED, both, self.THERE)
        first = self.main.submit(prompt='小孩在放風箏', follow='builtin', redraw='all')
        fourth, third, second, root = self.tries(first, 4)
        self.assertEqual(root['id'], first)
        self.assertEqual([j['options'].get('round') for j in (root, second, third, fourth)], [None, 1, 2, 3])
        self.assertEqual({j['options']['redraw_of'] for j in (second, third, fourth)}, {first})
        self.assertEqual((third['options']['missed'], fourth['options']['missed']), (['風箏'], ['風箏']), 'always what the best one still misses')
        self.assertEqual([j['result']['behind'] for j in (second, third, fourth)], [True, True, False])
        self.assertEqual(root['result']['redrawn'], fourth['id'])

    def test_two_tries_are_two_and_a_worse_one_stays_behind(self):
        self.sees(self.MISSED)
        first = self.main.submit(prompt='小孩在放風箏', follow='builtin', redraw=2)
        third, second, root = self.tries(first, 3)
        self.assertEqual((root['id'], second['result']['behind'], third['result']['behind']), (first, True, True))

    def test_a_broken_picture_is_drawn_again_at_once(self):
        self.main.control(mode='black once')
        first = self.main.submit(prompt='a red fox', follow='builtin', redraw=True, mend=True)
        again, root = self.tries(first, 2)
        self.assertEqual((root['id'], again['options']['redraw_of'], again['options']['round'], again['options']['missed']), (first, first, 0, []))
        self.assertEqual((again['result']['behind'], root['result'].get('followed')), (False, None))
        self.assertEqual((again['prompt'], again['options'].get('sent')), (root['prompt'], None))
        self.main.control(mode='black')  # It happens once, and also without a comparison.
        again, root = self.tries(self.main.submit(prompt='a green fox', mend=True), 2)
        self.assertEqual((again['result']['behind'], again['options'].get('mend')), (True, None))

    def graph_of(self, jid):
        """What was sent to ComfyUI for a finished picture, as its file carries it."""
        with Image.open(io.BytesIO(self.main.call('/image/' + jid, raw=True)[1])) as picture_:
            return json.loads(picture_.text['prompt'])

    WAYS = ['把指令寫清楚', '改用敢改取樣', '加強指令']

    def change(self, **body):
        """An edit as the page sends it while 壞掉的圖馬上重畫 is on."""
        return self.main.submit(prompt='make it blue', upload=png(picture()), mend=True, seed=5, **body)

    def test_a_change_that_did_nothing_takes_every_way_and_then_says_so(self):
        self.addCleanup(self.main.control, mode='ok')
        self.main.control(mode='same')
        first = self.change()
        *others, root = self.tries(first, 4)
        others.reverse()
        self.assertEqual([j['options']['ladder']['name'] for j in others], self.WAYS)
        self.assertEqual([(j['options']['round'], j['options']['redraw_of'], j['options']['ladder']['from'], j['options']['broken']) for j in others],
                         [(n, first, first, 'unchanged') for n in (1, 2, 3)])
        self.assertEqual(len({j['options']['seed'] for j in (root, *others)}), 4)
        self.assertEqual({j['status'] for j in (root, *others)}, {'done'}, 'every try stays in the history')
        self.assertTrue(all(j['result']['checks']['items'][0]['code'] == 'unchanged' for j in (root, *others)))
        # None of the tries stands as the answer, and the one that does says that every way was used.
        self.assertEqual(([j['result']['behind'] for j in others], root['result'].get('behind'), root['result']['spent']), ([True] * 3, None, 3))
        written, daring, guided = others
        self.assertEqual((written['options']['expanded'], daring['options']['sampler'], guided['options']['guidance']), (True, 'er_sde', 3.0))
        self.assertEqual([daring['options'].get('expanded'), daring['prompt']], [None, 'make it blue'], 'only one way writes the words out')
        graphs = [self.graph_of(j['id']) for j in (daring, guided)]
        self.assertEqual([sorted(n['inputs'].get('cfg') for n in g.values() if 'cfg' in n.get('inputs', {})) for g in graphs][1], [3.0])
        self.assertEqual([any(n['class_type'] == 'KSamplerAdvanced' for n in g.values()) for g in graphs], [False, False], 'no way draws from the words alone')
        for job, graph in zip((daring, guided), graphs):
            with self.subTest(job['options']['ladder']['name']):
                self.assertEqual(validate_graph(graph, tuple(job['result']['size']))[0], 'reference')

    def test_the_try_that_changes_the_picture_stands_in_front(self):
        self.addCleanup(self.main.control, mode='ok')
        self.main.control(mode='same but guided')
        first = self.change(follow='builtin', redraw=True)
        *others, root = self.tries(first, 4)
        newest = others[0]
        self.assertEqual((newest['options']['ladder']['name'], newest['result']['checks']['level'], newest['result']['behind']), ('加強指令', 'ok', False))
        self.assertEqual(([j['result']['behind'] for j in others[1:]], root['result']['redrawn'], 'spent' in root['result']), ([True] * 2, newest['id'], False))

    def test_the_first_way_can_be_enough_and_a_batch_is_looked_at_too(self):
        self.addCleanup(self.main.control, mode='ok')
        self.main.control(mode='same once')
        first = self.change()
        again, root = self.tries(first, 2)
        self.assertEqual((root['result']['behind'], again['result']['behind'], root['result']['redrawn']), (True, False, again['id']))
        self.main.control(mode='same once')
        first = self.change(count=2)
        self.main.wait(first)
        until, mine = time.monotonic() + 60, []
        # Between two of them nothing is active for a moment. What is left over would be drawn inside the next test.
        while time.monotonic() < until and ((now := self.main.call('/api/jobs')[1])['active'] or now['line'] or sum(j['status'] == 'done' for j in mine) < 3):
            mine = [j for j in now['jobs'] if first in (j['id'], j['options'].get('series'), j['options'].get('redraw_of'))]
            time.sleep(.05)
        self.assertEqual(sorted(j['options'].get('ladder', {}).get('name', '') for j in mine), ['', '', '把指令寫清楚'], mine)

    def test_with_the_switch_off_nothing_is_tried(self):
        self.addCleanup(self.main.control, mode='ok')
        self.main.control(mode='same')
        first = self.main.submit(prompt='make it blue', upload=png(picture()), seed=5)
        only = self.tries(first, 1)[0]
        self.assertEqual((only['result']['checks']['items'][0]['code'], 'spent' in only['result']), ('unchanged', False))

    def test_a_way_that_fails_does_not_end_the_ladder(self):
        self.addCleanup(self.main.control, mode='ok', trip=0)
        self.main.control(mode='same', trip=2)  # The first further try runs out of memory.
        first = self.change()
        *others, root = self.tries(first, 4)
        others.reverse()
        self.assertEqual([(j['options']['ladder']['name'], j['status']) for j in others], list(zip(self.WAYS, ['failed', 'done', 'done'])))
        self.assertEqual(root['result']['spent'], 3)

    def test_the_last_way_that_fails_still_ends_with_a_word(self):
        self.addCleanup(self.main.control, mode='ok', trip=0)
        self.main.control(mode='same', trip=4)
        first = self.change()
        *others, root = self.tries(first, 4)
        self.assertEqual((others[0]['status'], root['result']['spent']), ('failed', 3))

    def test_a_selection_that_came_back_as_it_was_takes_the_ways_too(self):
        self.addCleanup(self.main.control, mode='ok')
        self.main.control(mode='same')
        size = (1216, 832)
        first = self.main.submit(prompt='make it blue', upload=png(picture(size)), region_mask=mask(size, (300, 200, 800, 600)), mend=True)
        found = self.tries(first, 4)
        self.assertEqual({j['status'] for j in found}, {'done'}, [j.get('error') for j in found])
        self.assertEqual(found[-1]['result']['spent'], 3)

    def test_one_more_by_hand_goes_by_the_switch_of_now(self):
        self.addCleanup(self.main.control, mode='ok')
        self.main.control(mode='same')
        first = self.change()
        root = self.tries(first, 4)[-1]
        code, made = self.main.call('/api/redraw', {'id': root['id'], 'mend': False})  # Switched off by now.
        self.assertEqual(code, 202, made)
        only = self.tries(made['id'], 1)[0]
        self.assertEqual((only['options'].get('mend'), 'spent' in only['result']), (None, False))
        code, again = self.main.call('/api/again', {'id': made['id'], 'mend': True})  # And on again.
        self.assertEqual(code, 202, again)
        self.assertEqual(self.tries(again['id'], 4)[-1]['result']['spent'], 3)

    def test_deleting_the_first_picture_does_not_end_the_ladder(self):
        self.addCleanup(self.main.control, mode='ok', steps_delay=.01)
        self.main.control(mode='same', steps_delay=.05)
        first = self.change()
        self.main.wait(first)
        self.assertEqual(self.main.call('/api/archive', {'ids': [first], 'archive': True})[0], 200)
        until = time.monotonic() + 90
        while time.monotonic() < until and ((now := self.main.call('/api/jobs')[1])['active'] or now['line']):
            time.sleep(.05)
        mine = [j for j in now['jobs'] if j['options'].get('redraw_of') == first]
        self.assertEqual(sorted(j['options']['ladder']['used'].__len__() for j in mine), [1, 2, 3])

    def test_the_pictures_of_a_batch_are_replaced_by_the_tries_that_changed_them(self):
        self.addCleanup(self.main.control, mode='ok')
        self.main.control(mode='same but guided')
        first = self.change(count=4)
        self.main.wait(first)
        until = time.monotonic() + 120
        while time.monotonic() < until and ((now := self.main.call('/api/jobs')[1])['active'] or now['line'] or not now['last_batch']):
            time.sleep(.05)
        jobs = {j['id']: j for j in now['jobs']}
        roots = [j for j in now['jobs'] if first in (j['id'], j['options'].get('series'))]
        self.assertEqual(len(roots), 4)
        for root in roots:
            mine = [j for j in now['jobs'] if j['options'].get('redraw_of') == root['id']]
            self.assertEqual(sorted(len(j['options']['ladder']['used']) for j in mine), [1, 2, 3], 'each takes its own ways')
        shown = [jobs[i] for i in now['last_batch']['ids']]
        self.assertEqual([(j['options'].get('ladder', {}).get('name'), j['result']['behind']) for j in shown], [('加強指令', False)] * 4)

    def test_the_look_of_the_model_and_the_ladder_come_to_an_end_together(self):
        self.addCleanup(self.main.control, mode='ok')
        self.main.control(mode='same but guided')
        self.sees(self.MISSED)  # The model always finds that something is missing.
        first = self.change(follow='builtin', redraw=2)
        found = self.tries(first, 6)  # The first one, its three ways, and the two that the look asks for.
        self.assertEqual(sorted(len(j['options'].get('missed') or ()) > 0 for j in found), [False] * 4 + [True] * 2)

    def test_a_change_of_a_picture_that_is_still_climbing_begins_with_the_one_that_changed(self):
        self.addCleanup(self.main.control, mode='ok', steps_delay=.01)
        self.main.control(mode='same but guided', steps_delay=.1)
        first = self.change()
        later = self.main.submit(prompt='make it red', previous=first, after=first, mend=False)
        done = self.main.wait(later, seconds=90)
        winner = next(j for j in self.main.call('/api/jobs')[1]['jobs'] if j['options'].get('redraw_of') == first and not j['result']['behind'])
        self.assertEqual((done['options']['previous'], winner['options']['ladder']['name']), (winner['id'], '加強指令'))

    def test_a_change_sent_after_a_try_that_changed_nothing_begins_with_the_one_that_did(self):
        self.addCleanup(self.main.control, mode='ok', steps_delay=.01, others=False)
        self.main.control(mode='same but guided', steps_delay=.1)
        first = self.change()
        self.main.wait(first, ('running',), where=lambda j: j['step'] >= 1)
        # A try stands in the line for a tenth of a second only, and a slow look misses it. While somebody else uses ComfyUI, the first one cannot end.
        self.main.control(others=True)
        self.main.wait(first)
        until, tried = time.monotonic() + 20, None
        while time.monotonic() < until and not tried:
            tried = next((j['id'] for j in self.main.call('/api/jobs')[1]['jobs'] if j['options'].get('redraw_of') == first), None)
            time.sleep(.02)
        self.assertTrue(tried, 'no other way was tried')
        # The page may name a try that still waits, because it goes on from the same picture.
        later = self.main.submit(prompt='make it red', previous=first, after=tried, mend=False)
        self.assertEqual(self.main.job(later)['status'], 'waiting')
        self.main.control(others=False)
        done = self.main.wait(later, seconds=90)
        winner = next(j for j in self.main.call('/api/jobs')[1]['jobs'] if j['options'].get('redraw_of') == first and not j['result']['behind'])
        self.assertNotEqual(tried, winner['id'])
        self.assertEqual(done['options']['previous'], winner['id'])

    def test_a_change_of_one_of_two_pictures_begins_with_that_one_although_its_tries_changed_nothing(self):
        self.addCleanup(self.main.control, mode='ok', steps_delay=.01, others=False)
        start = self.main.wait(self.main.submit())['id']
        for second in ('unchanged', 'changed'):
            # Whoever stands on the first picture goes on from it. Whoever still stands on the one before both goes on from the newest.
            for stands in ('first', 'start'):
                with self.subTest(second=second, stands=stands):
                    self.main.control(mode='same' if second == 'unchanged' else 'same once', steps_delay=.1, others=False)
                    first = self.main.submit(prompt='make it blue', previous=start, mend=True, count=2)
                    self.main.wait(first)
                    other = self.found(lambda j: j['options'].get('series') == first)
                    self.main.wait(other, ('running',), where=lambda j: j['step'] >= 1)
                    self.main.control(others=True)  # No try can end before the change is sent.
                    self.main.wait(other)
                    self.main.control(mode='same')
                    tried = self.found(lambda j: j['options'].get('redraw_of') == first)
                    later = self.main.submit(prompt='add a hat', previous={'first': first, 'start': start}[stands], after=tried, mend=False)
                    self.assertEqual(self.main.job(later)['status'], 'waiting')
                    self.main.control(others=False, steps_delay=.01)
                    done = self.main.wait(later, seconds=90)
                    names = {start: 'start', first: 'first', other: 'second'}
                    self.assertEqual(names.get(done['options']['previous'], 'a try'), {'first': 'first', 'start': 'second'}[stands])
                    self.looking(lambda now: not self.main.call('/api/jobs')[1]['active'], 60)

    def found(self, test, seconds=20):
        """The id of the newest job like this, as soon as there is one."""
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            if jid := next((j['id'] for j in self.main.call('/api/jobs')[1]['jobs'] if test(j)), None):
                return jid
            time.sleep(.02)
        self.fail('there is no such job')

    def test_wider_cut_out_and_enlarged_pictures_are_not_counted_as_unchanged(self):
        self.addCleanup(self.main.control, mode='ok')
        first = self.main.wait(self.main.submit())
        self.main.control(mode='same')
        for body in (dict(upload=png(picture()), extend='1:1', prompt=''), dict(upload=png(picture()), backdrop='none', prompt=''), dict(previous=first['id'], refine=True, prompt='')):
            with self.subTest(sorted(body)):
                jid = self.main.submit(mend=True, **body)
                only = self.tries(jid, 1)[0]
                self.assertEqual((only['status'], [i['code'] for i in only['result']['checks']['items'] if i['code'] == 'unchanged'], 'spent' in only['result']), ('done', [], False))

    def test_a_try_that_nobody_wants_leaves_no_trace(self):
        self.sees(self.MISSED)
        first = self.main.submit(prompt='小孩在放風箏', follow='builtin', redraw='all')
        self.compared(first)
        self.main.control(steps_delay=.5)
        until = time.monotonic() + 15
        while time.monotonic() < until and not (going := self.main.call('/api/jobs')[1]['redrawing']):
            time.sleep(.05)
        self.main.wait(going, states=('running',))
        self.assertEqual(self.main.call('/api/stop', {'key': going})[0], 202)
        self.main.control(steps_delay=.01)
        only = self.tries(first, 1)[0]
        self.assertEqual((only['id'], 'redrawn' in only['result']), (first, False))

    def test_new_work_ends_a_picture_that_nobody_asked_for(self):
        self.sees(self.MISSED)
        first = self.main.submit(prompt='小孩放風箏', follow='builtin', redraw=True)
        self.compared(first)
        self.main.control(steps_delay=.5)
        until = time.monotonic() + 15
        while time.monotonic() < until and not self.main.call('/api/jobs')[1]['redrawing']:
            time.sleep(.05)
        going = self.main.call('/api/jobs')[1]['redrawing']
        self.main.wait(going, states=('running',))
        started = time.monotonic()
        self.main.control(steps_delay=.01)
        second = self.main.submit(prompt='a green teapot')
        self.assertEqual(self.main.wait(second)['status'], 'done')
        self.assertLess(time.monotonic() - started, 9)
        jobs = self.main.call('/api/jobs')[1]['jobs']
        self.assertNotIn(going, [j['id'] for j in jobs])
        self.assertNotIn('redrawn', next(j for j in jobs if j['id'] == first)['result'])


class Line(unittest.TestCase):
    """What the user sends while a picture is being made waits for its turn."""

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name).start()

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def setUp(self):
        self.main.control(mode='ok', steps_delay=.15)
        self.addCleanup(self.rest)

    def rest(self):
        self.main.control(mode='ok', steps_delay=.01)
        until = time.monotonic() + 30
        while time.monotonic() < until:
            now = self.main.call('/api/jobs')[1]
            if not now['active'] and not now['line']:
                return
            time.sleep(.05)
        self.fail('the line did not end')

    def busy(self, **body):
        jid = self.main.submit(**body)
        self.main.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
        return jid

    def line(self):
        return [job['id'] for job in self.main.call('/api/jobs')[1]['line']]

    def test_jobs_wait_and_are_drawn_in_their_order(self):
        first = self.busy()
        second = self.main.submit(prompt='a green teapot', count=2, seed=7)
        third = self.main.submit(prompt='make it blue', upload=png(picture()))
        listing = self.main.call('/api/jobs')[1]
        self.assertEqual([(j['id'], j['text'], j['count']) for j in listing['line']], [(second, 'a green teapot', 2), (third, 'make it blue', 1)])
        self.assertEqual([(j['status'], j['stage']) for j in listing['jobs'][:2]], [('waiting', '排隊中')] * 2)
        self.main.control(steps_delay=.01)
        self.assertEqual(self.main.wait(third)['status'], 'done')
        made = self.main.call('/api/jobs')[1]['jobs'][:4]
        self.assertEqual([j['id'] for j in made if j['id'] in (first, second, third)], [third, second, first])
        self.assertEqual([j['options']['seed'] for j in made if j['prompt'] == 'a green teapot'], [8, 7])
        self.assertTrue(all(j['status'] == 'done' and 'line' not in j['options'] for j in made))
        self.assertTrue(all(j['result']['warm_start'] for j in made[:3]))  # The models stay between them.

    def test_the_end_of_a_batch_is_told_although_another_job_begins_at_once(self):
        first = self.main.submit(count=2)
        after = self.main.submit(prompt='a green teapot')
        self.main.wait(after)
        last = self.main.call('/api/jobs')[1]['last_batch']
        self.assertEqual((last['id'], last['done'], last['total'], last['reason']), (first, 2, 2, None))
        # What is sent to a free workbench forgets it, as before.
        self.rest()
        self.main.wait(self.main.submit())
        self.assertIsNone(self.main.call('/api/jobs')[1]['last_batch'])

    def test_a_waiting_job_can_be_taken_out_and_keeps_its_picture(self):
        self.busy()
        jid = self.main.submit(prompt='make it blue', upload=png(picture()))
        last = self.main.submit(prompt='a green teapot')
        self.assertEqual(self.main.call('/api/unqueue', {'ids': [jid]}), (200, {'removed': [jid]}))
        self.assertEqual(self.line(), [last])
        self.assertEqual(self.main.call('/api/unqueue', {'ids': [jid]})[0], 409)
        gone = self.main.call('/api/jobs?trash=1')[1]['trash'][0]
        self.assertEqual((gone['id'], gone['stage']), (jid, '已取消'))
        again = self.main.submit(prompt='make it blue', reference_from=jid)
        self.main.control(steps_delay=.01)
        self.assertEqual(self.main.wait(again)['status'], 'done')
        for wrong in ({}, {'ids': []}, {'ids': [3]}):
            self.assertEqual(self.main.call('/api/unqueue', wrong)[0], 400, wrong)

    def test_a_stop_ends_one_job_and_the_next_one_starts(self):
        first = self.busy()
        second = self.main.submit(prompt='a green teapot')
        self.assertEqual(self.main.call('/api/stop', {'key': first})[0], 202)
        self.assertEqual(self.main.wait(first)['stage'], '已停止')
        self.main.control(steps_delay=.01)
        self.assertEqual(self.main.wait(second)['status'], 'done')

    def test_further_tries_go_right_behind_their_picture_and_a_stop_ends_them(self):
        self.main.control(mode='same')
        first = self.busy(prompt='make it blue', upload=png(picture()), mend=True)
        other = self.main.submit(prompt='a green teapot')
        until = time.monotonic() + 20
        while time.monotonic() < until and len(now := self.main.call('/api/jobs')[1]['line']) < 2:
            time.sleep(.02)
        self.assertEqual([(j['id'] == other, (j.get('again') or {}).get('way'), (j.get('again') or {}).get('of')) for j in now],
                         [(False, '把指令寫清楚', first), (True, None, None)], now)
        tried = now[0]['id']
        self.main.wait(tried, ('running',), seconds=40, where=lambda j: j['step'] >= 1)
        self.assertEqual(self.main.call('/api/stop', {'key': tried})[0], 202)
        self.main.control(mode='ok', steps_delay=.01)
        self.assertEqual(self.main.wait(other)['status'], 'done')
        jobs = self.main.call('/api/jobs')[1]['jobs']
        self.assertEqual([j['id'] for j in jobs if first in (j['id'], j['options'].get('redraw_of'))], [tried, first], 'no further way was taken')

    def test_one_more_picture_of_the_same_request(self):
        first = self.main.wait(self.main.submit(prompt='make it blue', upload=png(picture()), seed=5))
        self.busy()
        codes = [self.main.call('/api/again', {'id': first['id']}) for _ in range(2)]
        self.assertEqual([(c, j['status'], j['prompt'], j['options']['size']) for c, j in codes], [(202, 'waiting', 'make it blue', None)] * 2)
        self.main.control(steps_delay=.01)
        made = [self.main.wait(j['id']) for _, j in codes]
        self.assertEqual([j['status'] for j in made], ['done'] * 2)
        self.assertEqual(len({5, *(j['options']['seed'] for j in made)}), 3)
        self.assertNotIn('redraw_of', made[0]['options'])
        self.assertEqual(self.main.call('/api/again', {'id': 'f' * 32})[0], 404)

    def test_pictures_that_come_from_one_another_are_one_group(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder)
            self.addCleanup(env.stop)
            env.start()
            made = lambda **body: env.wait(env.submit(**body))
            again = lambda jid: env.wait(env.call('/api/again', {'id': jid})[1]['id'])
            listing = lambda: env.call('/api/jobs')[1]
            first, other = made(), made(prompt='a green teapot')
            self.assertEqual(([first['family'], other['family']], listing()['families']), ([first['id'], other['id']], {}))
            blue = made(prompt='make it blue', previous=first['id'])
            more = [again(first['id']), again(blue['id']), made(prompt='', previous=blue['id'], refine=True), made(prompt='', previous=first['id'], backdrop='none'),
                    made(prompt='', previous=first['id'], extend='9:16'), made(prompt='make it red', reference_from=blue['id'])]
            self.assertEqual({j['family'] for j in (blue, *more)}, {first['id']})
            self.assertEqual((more[0]['options']['again_of'], 'redraw_of' in more[0]['options']), (first['id'], False))
            self.assertEqual(listing()['families'], {first['id']: 8})
            # Edits of one file belong together, however often it is added. Another file is another group.
            file, second = png(picture()), png(picture(color=(10, 200, 30)))
            one, two, three = made(prompt='add snow', upload=file), made(prompt='add rain', upload=file), made(prompt='add snow', upload=second)
            kept = made(prompt='add hail', reference_from=one['id'])
            self.assertEqual((one['family'], one['family'] == kept['family'], one['family'] == three['family']), (two['family'], True, False))
            self.assertEqual(listing()['families'], {first['id']: 8, one['family']: 3})
            code, group = env.call('/api/families/' + one['family'])
            self.assertEqual((code, [j['id'] for j in group['jobs']]), (200, [kept['id'], two['id'], one['id']]))
            self.assertEqual(env.call('/api/families/' + 'f' * 32), (200, {'jobs': []}))
            # Several favourites at once, and what moved to the trash is told by name.
            self.assertEqual(env.call('/api/star', {'ids': [two['id'], one['id']], 'on': True}), (200, {'changed': 2, 'starred': True}))
            self.assertEqual({j['id'] for j in env.call('/api/jobs?starred=1')[1]['jobs']}, {two['id'], one['id']})
            for wrong in ({'ids': [], 'on': True}, {'ids': ['x'], 'on': True}, {'ids': one['id'], 'on': True}, {'ids': [one['id']], 'on': 1}):
                self.assertEqual(env.call('/api/star', wrong)[0], 400, wrong)
            self.assertEqual(env.call('/api/archive', {'ids': [kept['id'], blue['id'], 'f' * 32], 'archive': True})[1], {'changed': 2, 'ids': [kept['id'], blue['id']]})
            now = listing()
            self.assertEqual(now['families'], {first['id']: 7, one['family']: 2})
            # The picture between two others is deleted for good. They stay together, and so does what is made from them.
            env.call('/api/trash/purge', {'mode': 'selected', 'ids': [blue['id']], 'revision': now['trash_revision'], 'confirm': True})
            self.assertEqual(made(prompt='add a hat', previous=more[1]['id'])['family'], first['id'])
            self.assertEqual(listing()['families'][first['id']], 8)

    def test_the_line_waits_for_comfyui_instead_of_failing(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder)
            self.addCleanup(env.stop)
            env.start()
            env.control(steps_delay=.15)
            env.wait(env.submit(), ('running',), where=lambda j: j['step'] >= 1)
            second = env.submit(prompt='a green teapot')
            env.board.kill()
            env.comfy.kill()
            with closing(sqlite3.connect(env.folder / 'data/board-history.sqlite3')) as c, c:
                c.execute("DELETE FROM jobs WHERE status='running'")
            env.board.start()
            until = time.monotonic() + 15
            while time.monotonic() < until and not env.call('/api/jobs')[1]['line_note']:
                time.sleep(.1)
            self.assertIn('ComfyUI', env.call('/api/jobs')[1]['line_note'])
            self.assertEqual(env.job(second)['status'], 'waiting')
            env.comfy.start()
            self.assertEqual(env.wait(second)['status'], 'done')
            self.assertIsNone(env.call('/api/jobs')[1]['line_note'])

    def test_a_stop_after_a_restart_ends_the_further_tries_of_the_whole_batch(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder)
            self.addCleanup(env.stop)
            env.start()
            env.control(mode='same', steps_delay=.15)
            env.submit(prompt='make it blue', upload=png(picture()), mend=True, seed=5, count=3)
            listing = lambda: env.call('/api/jobs')[1]
            further = lambda: [j for j in listing()['line'] if j.get('again')]

            def until(true):
                end = time.monotonic() + 60
                while time.monotonic() < end:
                    if found := true():
                        return found
                    time.sleep(.02)
                self.fail(listing())

            until(lambda: (now := listing()).get('batch') and len(now['batch']['ids']) == 2 and any(j.get('again') for j in now['line']))
            env.board.kill()
            env.control(mode='same', steps_delay=.3)
            env.board.start()
            batch = until(lambda: (now := listing()).get('batch') and now['batch']['left'] == 0 and now['active']
                          and now['batch']['current'] == now['batch']['ids'][-1] and any(j.get('again') for j in now['line']) and now['batch'])
            self.assertEqual(env.call('/api/stop', {'key': batch['current']})[0], 202)
            self.assertEqual(further(), [])

    def test_a_restart_keeps_the_line(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder)
            self.addCleanup(env.stop)
            env.start()
            env.control(steps_delay=.15)
            first = env.submit()
            env.wait(first, ('running',), where=lambda j: j['step'] >= 1)
            second, third = env.submit(prompt='a green teapot', count=2), env.submit(prompt='make it blue', upload=png(picture()))
            env.board.kill()
            env.board.start()
            self.assertEqual([j['id'] for j in env.call('/api/jobs')[1]['line']], [second, third])
            env.control(steps_delay=.01)
            self.assertEqual(env.wait(third)['status'], 'done')
            made = env.call('/api/jobs')[1]['jobs']
            self.assertEqual([j['status'] for j in made], ['done'] * 4)
            self.assertTrue(made[-1]['result']['recovered'])


class TwoEnvironments(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(self.temporary.cleanup)
        lease = Path(self.temporary.name) / 'shared-lease'
        self.main = Environment(self.temporary.name, 'main', lease)
        self.test = Environment(self.temporary.name, 'test', lease, ollama=True, basalt=True)
        self.addCleanup(self.main.stop)
        self.addCleanup(self.test.stop)
        self.main.start()
        self.test.start()

    def test_the_second_environment_waits_and_says_why(self):
        self.main.control(steps_delay=.15)
        first = self.main.submit()
        self.main.wait(first, ('running',), where=lambda j: j['step'] >= 1)
        second = self.test.submit()
        waiting = self.test.wait(second, ('running',), where=lambda j: '等待顯卡' in j['stage'])
        self.assertIn('「main」環境', waiting['stage'])
        self.assertEqual(self.test.control()['prompt'], 0)
        seen = self.main.call('/api/gpu-status')[1]['lease']
        self.assertEqual([w['environment'] for w in seen['waiting']], ['test'])
        self.assertEqual(self.main.wait(first)['status'], 'done')
        self.assertEqual(self.test.wait(second)['status'], 'done')

    def seen(self, env, model):
        """Wait until this workbench shows the model, and return what else it says about the card."""
        until = time.monotonic() + 20
        while time.monotonic() < until:
            lease = env.call('/api/gpu-status')[1]['lease']
            if lease.get('model') == model:
                return lease['state'], lease['mine'], lease['use']
            time.sleep(.03)
        self.fail((model, lease))

    def test_each_one_shows_the_model_of_the_other(self):
        self.main.control(steps_delay=.05)
        self.test.control(steps_delay=.05)
        self.test.control('ollama_url', answer='一碗熱騰騰的拉麵放在木桌上，湯面冒著白煙，旁邊有一雙筷子，窗外是下雨的街道，暖黃的燈光從左上方照下來。', delay=1.5)
        # A picture is read by a large model. The name comes with the card, before the engine has loaded anything.
        for helper, model in (('basalt:Fast-35B-Uncensored', 'Fast · Basalt'), ('ollama:second:35b', 'Second · Ollama')):
            work = threading.Thread(target=self.test.call, args=('/api/describe', {'upload': png(picture()), 'helper': helper}))
            work.start()
            self.assertEqual(self.seen(self.main, model), ('busy', False, '看圖'))
            work.join()
        # A large model writes, then the image model draws with a trained style, and it stays.
        style = {'name': '厚塗', 'text': '厚塗的插畫', 'lora': 'thick-v1-500.safetensors'}
        jid = self.test.submit(prompt='一碗拉麵', expand=True, helper='ollama:second:35b', style=style, keep_warm=30)
        self.assertEqual(self.seen(self.main, 'Second · Ollama'), ('busy', False, '寫文字'))
        self.assertEqual(self.seen(self.main, 'NoctQ V4 + 畫風「厚塗」'), ('busy', False, None))
        self.assertEqual(self.test.wait(jid)['status'], 'done')
        self.assertEqual(self.seen(self.main, 'NoctQ V4 + 畫風「厚塗」'), ('warm', False, None))
        self.assertEqual(self.seen(self.test, 'NoctQ V4 + 畫風「厚塗」'), ('warm', True, None))
        note = json.dumps(json.loads((Path(self.test.settings['gpu_lease_dir']) / 'holder.json').read_text('utf-8')), ensure_ascii=False)
        for private in (jid, '拉麵', 'safetensors', Path(self.temporary.name).name):
            self.assertNotIn(private, note)

    def test_a_changed_draft_does_not_pass_the_one_who_waits_for_the_card(self):
        self.main.control(steps_delay=.3)  # Writing takes three seconds.
        answers = {}
        draft = threading.Thread(target=lambda: answers.update(old=self.main.call('/api/write-ahead', {'prompt': '一座風車', 'expand': True})))
        draft.start()
        until = time.monotonic() + 5
        while self.main.call('/api/gpu-status')[1]['lease']['state'] != 'busy' and time.monotonic() < until:
            time.sleep(.05)
        jid = self.test.submit()
        self.test.wait(jid, ('running',), where=lambda j: '等待顯卡' in j['stage'])
        self.assertEqual(self.main.call('/api/write-ahead', {'prompt': '兩座風車', 'expand': True}), (200, {'ready': False}))
        draft.join(10)
        self.assertEqual(self.test.wait(jid)['status'], 'done')

    def test_the_model_that_stays_for_the_descriptions_gives_way_to_the_other_environment(self):
        self.test.control('ollama_url', answer='人物：一位少年，站著')
        for what, body in (('create', {}), ('settings', {'描述長度': 'usual', '去背': False}), ('picture', {'file': 'a.png', 'data': png(picture())}), ('run', {'step': 'describe'})):
            code, answer = self.test.call('/api/training/style/' + what, body)
            self.assertEqual(code, 200, answer)
        until = time.monotonic() + 30
        while time.monotonic() < until and self.main.call('/api/gpu-status')[1]['lease'].get('use') != '留給訓練圖的描述':
            time.sleep(.05)
        self.assertEqual(self.seen(self.main, 'helper:test · Ollama'), ('warm', False, '留給訓練圖的描述'), 'it says for whom')
        self.assertTrue(self.test.control('ollama_url')['loaded'])
        started = time.monotonic()
        self.assertEqual(self.main.wait(self.main.submit())['status'], 'done')
        self.assertLess(time.monotonic() - started, 10)
        self.assertFalse(self.test.control('ollama_url')['loaded'])

    def test_kept_models_give_way_to_the_other_environment(self):
        self.main.wait(self.main.submit(keep_warm=300))
        self.assertEqual(self.main.control()['free'], 0)
        started = time.monotonic()
        self.assertEqual(self.test.wait(self.test.submit())['status'], 'done')
        self.assertLess(time.monotonic() - started, 10)
        self.assertEqual(self.main.control()['free'], 1)


class Crash(unittest.TestCase):
    def test_a_crash_of_comfyui_does_not_lose_the_job(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            lab = Environment(folder, supervised=True).start()
            try:
                lab.control(steps_delay=.2)
                jid = lab.submit(upload=png(picture()))
                lab.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
                lab.end_comfy(0xC0000005 - 2**32)  # os._exit takes a signed number
                job = lab.wait(jid, seconds=45)
                self.assertEqual((job['status'], job['result']['retried']), ('done', True), job['error'])
            finally:
                lab.stop()

    def test_only_native_crashes_start_the_service_again(self):
        for codes, started in (([0], 1), ([1], 1), ([0xFFFFFFFF], 1), ([0xC000013A], 1), ([0xC0000005, 0], 2), ([-1073741819] * 9, 3)):
            left = list(codes)
            keep(['x'], run=lambda _: left.pop(0), clock=lambda: 0, sleep=lambda _: None, say=lambda *a, **k: None)
            self.assertEqual(len(codes) - len(left), started, codes)


class Restart(unittest.TestCase):
    def test_an_open_page_hears_of_a_new_model(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder, ollama=True)
            self.addCleanup(env.stop)
            env.start()

            def tags():
                return re.search(r'data-page="(\w{12})"', env.call('/', raw=True)[1].decode()).group(1), env.call('/api/jobs')[1]['page']
            page, told = tags()
            self.assertEqual(page, told)
            env.board.kill()
            env.board.start()
            self.assertEqual(tags(), (page, page), 'the same program and the same models')
            env.board.kill()
            env.settings['vision_models']['third:1b'] = 'Third'
            Path(env.board.env['NOCTQ_CONFIG']).write_text(json.dumps(alone.own_ports(env.settings)), encoding='utf-8')
            env.board.start()
            now, told = tags()
            self.assertEqual(now, told)
            self.assertNotEqual(now, page)

    def test_a_restarted_workbench_collects_the_running_image(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder)
            self.addCleanup(env.stop)
            env.start()
            env.control(steps_delay=.15)
            jid = env.submit(upload=png(picture()))
            env.wait(jid, ('running',), where=lambda j: j['step'] >= 2)
            env.board.kill()
            env.board.start()
            job = env.wait(jid, ('done',))
            self.assertTrue(job['result']['recovered'])
            self.assertEqual(env.control()['prompt'], 1)
            # The pictures of a style are no base picture, so here the workbench brings the result to the typed size.
            like = env.submit(aspect='820x1200', style={'name': '厚塗', 'text': '厚塗插畫'}, style_pictures=[png(picture())])
            env.wait(like, ('running',), where=lambda j: j['step'] >= 1)
            env.board.kill()
            env.board.start()
            job = env.wait(like, ('done',))
            self.assertEqual((job['result']['recovered'], job['result']['size']), (True, [820, 1200]))
            self.assertGreaterEqual(env.control()['free'], 1)
            self.assertEqual(list((env.folder / 'comfy/input').iterdir()), [])
            self.assertEqual(env.wait(env.submit())['status'], 'done')
            # A stop after the restart unloads the models too.
            env.control(steps_delay=.3)
            jid = env.submit()
            env.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
            env.board.kill()
            env.board.start()
            env.wait(jid, ('running',), where=lambda j: j['stage'] == '接回先前的工作')
            before = env.control(mode='noted first')['free']
            self.assertEqual(env.call('/api/stop', {'key': jid})[0], 202)
            self.assertEqual(env.wait(jid)['stage'], '已停止')
            self.assertGreater(env.control(mode='ok')['free'], before)
            # A batch shares one name. When nobody collects its picture, deleting any job of it removes the file.
            jid = env.submit(upload=png(picture()), count=2)
            env.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
            env.board.kill()
            left = env.folder / 'comfy/input'
            self.assertEqual(len(list(left.iterdir())), 1)
            with closing(sqlite3.connect(env.folder / 'data/board-history.sqlite3')) as c, c:
                other = jid[::-1]
                c.execute("UPDATE jobs SET id=?, status='failed', archived_at='2026-01-01T00:00:00' WHERE id=?", (other, jid))
            env.board.start()
            revision = env.call('/api/jobs')[1]['trash_revision']
            self.assertEqual(env.call('/api/trash/purge', {'mode': 'selected', 'ids': [other], 'revision': revision, 'confirm': True})[0], 200)
            self.assertEqual(list(left.iterdir()), [])
            env.stop()


class LockedHistory(unittest.TestCase):
    def test_a_waiting_job_keeps_its_place(self):
        """A restore can hold the history for longer than a write waits. A job that can never start makes way instead."""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            said = Environment(folder).run('''import asyncio, json, sqlite3, noctq_board as b
b.INBOX.mkdir(parents=True)
b.boot()
names = [n * 32 for n in 'abc']
for jid in names:
    b.insert(jid, 'x', None, {'preset': 'draft', 'seed': 1, 'line': {'count': 1}}, waits=True)
    b.line.append(b.in_line(jid, 'x', {}))
with b.db() as c:
    c.execute("UPDATE jobs SET options='[]' WHERE id=?", (names[1],))
began, seen, tried, settle = [], [], [], b.settle

async def yes(*_, **__):
    return True

async def busy(jid, **fields):
    if fields.get('status') == 'queued' and len(tried) < 2:
        tried.append(jid)
        raise sqlite3.OperationalError('database is locked')
    seen.append([job['id'][0] for job in b.line])
    await settle(jid, **fields)

def begin(jid, *_, **__):
    began.append(jid[0])
    b.active = None
b.comfy_answers, b.clear_way, b.settle, b.begin = yes, yes, busy, begin
b.looker.start = lambda: None

async def go():
    await asyncio.wait_for(b.serve_line(), 20)
    await asyncio.gather(*b.tasks)
asyncio.run(go())
print(json.dumps([[t[0] for t in tried], began, seen[0], b.line, b.get(names[1])['status']]))''')
        self.assertEqual(json.loads(said.splitlines()[-1]), [['a', 'a'], ['a', 'c'], ['b', 'c'], [], 'failed'], said)


class CutOff(unittest.TestCase):
    """A crash, a power cut or a forced restart while a picture is drawn, see noctq_underway.py."""

    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True))
        self.lab = Environment(folder, ollama=True)
        self.addCleanup(self.lab.stop)
        self.lab.start()
        self.lab.control(steps_delay=.15)

    def all_ends(self, comfy=False):
        self.lab.board.kill()
        if comfy:
            self.lab.comfy.kill()
            self.lab.comfy.start()
        self.lab.control(steps_delay=.15)
        self.lab.board.start()

    def test_a_cut_off_ladder_goes_on_where_it_was(self):
        self.lab.control(mode='same')
        first = self.lab.submit(prompt='make it blue', upload=png(picture()), mend=True)
        for used in (1, 3):  # While a try is drawn, twice.
            until = time.monotonic() + 40
            while time.monotonic() < until and not (running := [j for j in self.now()['jobs'] if j['status'] == 'running' and len(j['options'].get('ladder', {}).get('used', ())) == used and j['step'] >= 1]):
                time.sleep(.02)
            self.assertTrue(running)
            self.all_ends(comfy=used == 3)
            self.lab.control(mode='same')
        self.lab.control(steps_delay=.01)
        until = time.monotonic() + 60
        while time.monotonic() < until and ((now := self.now())['active'] or now['line'] or not any(j['result'].get('spent') for j in now['jobs'] if j.get('result'))):
            time.sleep(.1)
        tried = sorted((len(j['options']['ladder']['used']), j['status']) for j in now['jobs'] if j['options'].get('redraw_of') == first)
        self.assertEqual(tried, [(1, 'done'), (2, 'done'), (3, 'done')])

    def test_a_fourth_try_that_still_waits_from_before_is_drawn_as_a_plain_edit(self):
        """Its way was taken out of the ladder while it stood in the line."""
        self.lab.control(mode='same')
        first = self.lab.submit(prompt='make it blue', upload=png(picture()))
        self.lab.wait(first)
        self.lab.submit(prompt='a green fox')  # It is drawn, so the next one waits.
        waiting = self.lab.submit(prompt='make it blue', upload=png(picture()), mend=True)
        self.lab.board.kill()
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, c:
            row = c.execute('SELECT status, options FROM jobs WHERE id=?', (waiting,)).fetchone()
            self.assertEqual(row[0], 'waiting')
            old = {'from': first, 'root': first, 'set': first, 'used': ['written', 'sampling', 'guidance', 'words_first'], 'way': 'words_first', 'name': '前幾步只看字'}
            options = {**json.loads(row[1]), 'redraw_of': first, 'round': 4, 'broken': 'unchanged', 'lead': True, 'ladder': old}
            c.execute('UPDATE jobs SET options=? WHERE id=?', (json.dumps(options, ensure_ascii=False), waiting))
        self.lab.control(steps_delay=.01, mode='same')
        self.lab.board.start()
        done = self.lab.wait(waiting, seconds=60)
        self.assertEqual(done['status'], 'done', done.get('error'))
        until = time.monotonic() + 30
        while time.monotonic() < until and ((now := self.now())['active'] or now['line']):
            time.sleep(.05)
        jobs = {j['id']: j for j in now['jobs']}
        self.assertEqual((jobs[first]['result']['spent'], [j for j in jobs.values() if j['options'].get('redraw_of') == first and j['id'] != waiting]), (4, []))
        with Image.open(io.BytesIO(self.lab.call('/image/' + waiting, raw=True)[1])) as picture_:
            self.assertNotIn('KSamplerAdvanced', {n['class_type'] for n in json.loads(picture_.text['prompt']).values()})

    def now(self):
        return self.lab.call('/api/jobs')[1]

    def drawn(self, count, seconds=40):
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            now = self.now()
            if not now['active'] and not now['line'] and len(now['jobs']) >= count:
                break
            time.sleep(.05)
        time.sleep(.5)  # Nothing more comes.
        now = self.now()
        self.assertEqual((now['active'], now['line']), (None, []))
        return sorted(now['jobs'], key=lambda j: (j.get('nth', 0), j['created']))

    def begun(self, jid):
        return self.lab.wait(jid, ('running',), where=lambda j: j['step'] >= 1)

    def noted(self):
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c:
            return c.execute('SELECT * FROM underway').fetchall()

    def test_the_rest_of_a_batch_is_drawn(self):
        jid = self.lab.submit(prompt='換成夏天', upload=png(picture()), count=4, seed=7)
        self.begun(jid)
        later = self.lab.submit(prompt='a green teapot')
        self.all_ends()
        self.assertEqual(self.now()['batch']['left'], 3)
        self.lab.wait(jid, ('done',))
        self.lab.control(steps_delay=.01)
        jobs = self.drawn(5)
        made = [j for j in jobs if j['id'] != later]
        self.assertEqual([(j['status'], j['batch'], j['nth'], j['options']['seed'], j['prompt']) for j in made], [('done', jid, n, 7 + n, '換成夏天') for n in range(4)], [j['error'] for j in jobs])
        self.assertTrue(made[0]['result']['recovered'])
        self.assertEqual(self.lab.control()['prompt'], 5, 'nothing is drawn a second time')
        self.assertGreater(self.lab.job(later)['created'], made[-1]['created'], 'the line goes on behind it')
        self.assertEqual({len(self.lab.call(j['reference_url'], raw=True)[1]) for j in made}, {len(self.lab.call(made[0]['reference_url'], raw=True)[1])})
        self.assertEqual(list((self.lab.folder / 'comfy/input').iterdir()), [])
        self.assertEqual(self.noted(), [], 'no words stay behind')

    def test_words_that_were_written_for_it_are_not_lost(self):
        self.lab.control('ollama_url', answer='一座燈塔立在海邊的岩石上，天空是深藍色，浪花打在岸邊，遠方有一艘小船，光線從左側照來。')
        jid = self.lab.submit(prompt='一座燈塔', count=3, expand=True, vary=True, helper='ollama:second:35b')
        self.begun(jid)
        words = self.now()['batch']['words']
        self.assertEqual(len(words), 2)
        self.lab.control('ollama_url', answer='這一句不該出現，因為每一張的文字都已經寫好了，畫面裡只有一張空的桌子和一扇窗戶，光線很暗。')
        self.all_ends()
        self.lab.wait(jid, ('done',))
        self.lab.control(steps_delay=.01)
        jobs = self.drawn(3)
        self.assertEqual([(j['status'], j['prompt']) for j in jobs], [('done', p) for p in (jobs[0]['prompt'], *words)], [j['error'] for j in jobs])

    def test_every_picture_gets_its_own_words_also_after_it(self):
        """The first one has the words that the person read, and the others count on from there."""
        writer = {'writer': '版本<number>：<scene>碗的邊緣有細小的裂紋。'}
        asked = dict(prompt='一碗蕎麥麵', expand=True, count=4, vary=True, first='我讀過的這一句，桌上有一碗麵。')
        whole = [asked['first'], '版本2', '版本3', '版本4']

        def words(jid):
            return [(j['status'], j['prompt'] if j['prompt'] == asked['first'] else j['prompt'][:3]) for j in self.drawn(1) if j.get('batch') == jid]
        self.lab.control(**writer)
        jid = self.lab.submit(**asked)
        for nth in (0, 1, 2):  # With several, two, and one still to come.
            until = time.monotonic() + 40
            while (now := next((j for j in self.now()['jobs'] if j.get('nth') == nth and j['step'] >= 1 and j['status'] == 'running'), None)) is None and time.monotonic() < until:
                time.sleep(.05)
            self.assertTrue(now, nth)
            self.all_ends()
            self.lab.control(**writer)
        self.assertEqual(words(jid), [('done', w) for w in whole])
        # Lost twice. By hand it goes on with all of them, and each has words of its own.
        jid = self.lab.submit(**asked)
        for _ in range(2):
            self.begun(jid)
            self.all_ends(comfy=True)
            self.lab.control(**writer)
        self.lab.wait(jid, ('failed',), where=lambda j: '沒有留下' in j['error'])
        self.assertEqual(self.lab.call('/api/again', {'id': jid, 'instead': True})[0], 202)
        self.assertEqual(words(jid), [('done', w) for w in whole])

    def test_a_model_that_fills_a_gap_counts_as_sent(self):
        """It is loaded for that. When it ends the computer, it must not do so at every start."""
        slow = {'writer': '{"slot_0":"冬天"}', 'steps_delay': .6}
        self.lab.control(**slow)
        jid = self.lab.submit(prompt='一隻貓', style={'name': '卡片', 'text': '一張[季節]主題的卡片。', 'soft': True}, style_gaps=True)
        for tries in (0, 1):
            self.lab.wait(jid, ('running',), where=lambda j: '空格' in j['stage'] and self.lab.control()['asked'])
            self.assertEqual([row[2:] for row in self.noted()], [(1, tries)])
            self.all_ends(comfy=True)
            self.lab.control(**slow)
        self.lab.wait(jid, ('failed',), where=lambda j: '沒有留下' in j['error'])
        # The same for the words about what the first picture missed.
        said = self.lab.run('''import noctq_board as b
seen = []
b.keep_note = lambda jid, sent=None: seen.append(sent)
def ask(text, points, *_):
    seen.append(points)
    raise b.Unchanged('no words')
b.point_out = ask
b.write_missed('a' * 32, {'missed': ['a hat'], 'expanded': True, 'seed': 1}, 'a cat')
print(seen)''')
        self.assertEqual(said, "[True, ['a hat'], False]")

    def gaps_that_wait(self, count):
        """The question about the gap of their style waits for somebody else's work in ComfyUI. Returns (their ids, what waits until one of them does)."""
        self.lab.control(writer='{"slot_0":"冬天"}', others=True, steps_delay=.01)
        style = {'name': '卡片', 'text': '一張[季節]主題的卡片。', 'soft': True}
        return [self.lab.submit(prompt='一隻貓', style=style, style_gaps=True) for _ in range(count)], lambda jid: self.lab.wait(jid, ('running',), where=lambda j: '別的工作' in j['stage'])

    def test_a_gap_that_waited_for_comfyui_was_never_sent(self):
        (jid,), waits = self.gaps_that_wait(1)
        for _ in range(3):  # However often.
            waits(jid)
            self.lab.board.kill()
            self.lab.board.start()
        waits(jid)
        self.assertEqual([row[2:] for row in self.noted()], [(0, 0)])
        self.lab.control(others=False)
        job = self.lab.wait(jid)
        self.assertEqual((job['status'], '冬天' in job['options']['style']['text']), ('done', True))

    def test_a_gap_that_waits_for_comfyui_stops_at_once(self):
        (first, second, third), waits = self.gaps_that_wait(3)
        waits(first)
        self.assertEqual(self.lab.call('/api/stop', {'key': first})[0], 202)
        self.assertEqual(self.lab.wait(first, ('failed',), seconds=3)['stage'], '已停止')
        waits(second)
        time.sleep(1.5)  # The question of the first one has ended as well.
        health = self.lab.call('/health')[1]
        self.assertEqual((health['busy'], health['working']), (False, False), 'the next one waits, and an update can still come')
        self.lab.control(others=False)
        self.assertEqual([self.lab.wait(jid)['status'] for jid in (second, third)], ['done', 'done'])
        self.assertIn('冬天', self.lab.job(third)['options']['style']['text'])

    def test_a_picture_in_the_trash_is_not_drawn_again(self):
        def cut(jid):
            """It was with ComfyUI, and that one is up but does not answer."""
            self.begun(jid)
            self.lab.board.kill()
            self.lab.comfy.kill()
            deaf = socket.create_server(('127.0.0.1', self.lab.comfy.port))
            self.lab.board.start()
            self.assertEqual(self.lab.job(jid)['status'], 'failed')
            return deaf

        def back(deaf):
            deaf.close()
            self.lab.comfy.start()
            self.lab.control(steps_delay=.01)
        # The rest of a batch goes on.
        first = self.lab.submit(prompt='a tower', count=3, seed=5)
        deaf = cut(first)
        self.assertEqual(self.lab.call('/api/archive', {'ids': [first], 'archive': True})[1]['changed'], 1)
        back(deaf)
        jobs = self.drawn(2)
        self.assertEqual([(j['status'], j['options']['seed'], j['nth']) for j in jobs], [('done', 6, 1), ('done', 7, 2)])
        self.assertEqual(self.lab.control()['prompt'], 2)
        self.assertEqual([(j['id'], j['status']) for j in self.now()['trash']], [(first, 'failed')])
        self.assertEqual(self.noted(), [])
        # Not when the others are there too.
        self.lab.control(steps_delay=.15)
        second = self.lab.submit(prompt='a boat', count=3)
        self.lab.wait(second)
        until = time.monotonic() + 20
        while (now := self.now()['active']) in (None, second) and time.monotonic() < until:
            time.sleep(.05)
        deaf = cut(now)
        self.assertEqual(self.lab.call('/api/archive', {'ids': [second, now], 'archive': True})[1]['changed'], 2)
        back(deaf)
        self.assertEqual(len(self.drawn(2)), 2)
        self.assertEqual(self.lab.control()['prompt'], 0)

    def test_what_waited_for_the_card_was_never_sent(self):
        other = Lease(self.lab.folder / 'lease', 'other')
        with other.hold('train'):
            first = self.lab.submit(prompt='a red house', count=2, seed=5)
            self.lab.wait(first, ('running',), where=lambda j: '等待顯卡' in j['stage'])
            second = self.lab.submit(prompt='a green teapot')
            for _ in range(3):  # However often.
                self.lab.board.kill()
                self.lab.board.start()
                self.lab.wait(first, ('running',), where=lambda j: '等待顯卡' in j['stage'])
                self.assertEqual([j['id'] for j in self.now()['line']], [second])
        self.lab.control(steps_delay=.01)
        jobs = self.drawn(3)
        self.assertEqual([j['status'] for j in jobs], ['done'] * 3, [j['error'] for j in jobs])
        self.assertEqual(sorted((j['nth'], j['options']['seed']) for j in jobs if j.get('batch') == first), [(0, 5), (1, 6)])
        self.assertEqual(self.lab.control()['prompt'], 3)

    def test_a_picture_that_ends_the_computer_is_tried_once_more(self):
        part = self.lab.submit(prompt='換成一隻貓', upload=png(picture((1400, 1200))), region_mask=mask((1400, 1200), (300, 300, 600, 600)))  # Its crop is made anew.
        self.begun(part)
        self.all_ends(comfy=True)
        self.lab.wait(part, ('done',))
        first = self.lab.submit(prompt='a red house', count=3, seed=5)
        self.begun(first)
        self.all_ends(comfy=True)
        self.begun(first)
        self.assertEqual((self.now()['batch']['total'], self.now()['batch']['left']), (3, 2))
        self.all_ends(comfy=True)
        job = self.lab.wait(first, ('failed',), where=lambda j: '沒有留下' in j['error'])
        self.drawn(1)
        now = self.now()
        self.assertEqual((now['last_batch']['failed'], now['last_batch']['total'], '沒有留下' in now['last_batch']['reason']), (1, 3, True), 'it says that some are missing')
        self.all_ends()
        self.assertEqual([j['status'] for j in self.drawn(1) if j['id'] != part], ['failed'], 'not at every start')
        # By hand it goes on, with all of them.
        self.lab.control(steps_delay=.01)
        self.assertEqual(self.lab.call('/api/again', {'id': job['id'], 'instead': True})[0], 202)
        self.assertEqual([(j['status'], j['nth']) for j in self.drawn(4) if j['id'] != part], [('done', 0), ('done', 1), ('done', 2)])

    def test_a_batch_that_was_stopped_stays_stopped(self):
        first = self.lab.submit(prompt='a red house', count=3)
        self.begun(first)
        self.assertEqual(self.lab.call('/api/stop', {'key': first, 'scope': 'rest'})[0], 202)
        self.all_ends()
        self.assertEqual([(j['id'], j['status']) for j in self.drawn(1)], [(first, 'done')], 'only the one that was still wanted')
        second = self.lab.submit(prompt='a green teapot', count=3)
        self.begun(second)
        self.assertEqual(self.lab.call('/api/stop', {'key': second})[0], 202)
        self.all_ends()
        self.assertEqual({j['id'] for j in self.drawn(2)}, {first, second})
        # Also when it is stopped after the start, while ComfyUI still draws the one of before.
        third = self.lab.submit(prompt='a blue boat', count=3)
        self.begun(third)
        self.all_ends()
        self.lab.wait(third, ('running',), where=lambda j: j['stage'] == '接回先前的工作')
        self.assertEqual(self.lab.call('/api/stop', {'key': third})[0], 202)
        self.assertEqual(self.lab.wait(third)['stage'], '已停止')
        self.assertEqual({j['id'] for j in self.drawn(3)}, {first, second, third})

    def test_a_comfyui_that_is_slow_to_answer_is_asked_again(self):
        """Nothing listens: nothing is drawn there. No answer in time: it may still have the picture."""
        said = self.lab.run('''import noctq_board as b
def ask(*answers):
    asked = []
    def api(route, data=None):
        if route == '/queue':
            asked.append(route)
        problem = answers[min(len(asked), len(answers)) - 1]
        if problem:
            raise problem
        return {'queue_running': [], 'queue_pending': []}
    b.noctq_comfy.api, b.release_memory = api, lambda *_, **__: None
    return b.collect_result('a' * 32, {}), len(asked)
print(ask(TimeoutError(), TimeoutError(), None), ask(OSError(), None), ask(ConnectionRefusedError(), None))''')
        self.assertEqual(said, '(None, 3) (None, 2) (None, 1)')


def put_question(env, messages, model='ollama', method='POST', plain=False, think=None, key=None, instead=None, **headers):
    """A question of the page in the conversation. The reply is still open, and has one JSON object per line."""
    address = f'http://127.0.0.1:{env.board_port}'
    request = urllib.request.Request(address + '/api/talk', method=method, data=json.dumps({'model': model, **({'plain': True} if plain else {}), **({'think': think} if think else {}), **({'id': key} if key else {}), **({'instead': instead} if instead else {}), 'messages': messages}).encode() if method == 'POST' else None,
                                     headers={'Origin': address, 'X-NoctQ-Board': '1', 'Content-Type': 'application/json', **headers})
    return urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30)


class Basalt(unittest.TestCase):
    """A second engine for large models. The workbench starts it for the first question and takes the card back from it."""
    NAME = 'Fast-35B-Uncensored'
    HELPER = 'basalt:' + NAME
    LONG = '一碗熱騰騰的拉麵放在木桌上，湯面冒著白煙，旁邊有一雙筷子，窗外是下雨的街道，暖黃的燈光從左上方照下來。'

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name, ollama=True, basalt=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def setUp(self):
        self.main.call('/api/gpu-release', {})
        self.assertIn(self.main.call('/api/prompt-preview', {'text': '草地上的狐狸', 'helper': self.HELPER})[0], (200, 503), 'it runs from here on, whatever it answered')
        self.main.call('/api/gpu-release', {})  # Or the workbench unloads its model in the middle of the test.
        self.fast(answer=self.LONG, delay=0, pace=0, fail=0, why='D:/a/private/path does not fit', stuck=False, starting=False, loading=False, slow=0, loaded=None, asked=None, unloads=0, loads=0, chats=0)

    def fast(self, **values):
        return self.main.control('basalt_url', **values)

    def ask(self, path='v1/chat/completions', **body):
        request = urllib.request.Request(f'http://127.0.0.1:{self.main.board_port}/ollama/{path}', data=json.dumps(body).encode() if body else None, headers={'Content-Type': 'application/json'})
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30) as reply:
                return reply.status, reply.read().decode()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read().decode()

    def test_it_is_in_the_list_and_starts_with_the_settings_of_the_file(self):
        page = html.unescape(self.main.call('/', raw=True)[1].decode())
        self.assertIn(f'["{self.HELPER}", "{self.NAME}", "Fast", ["off", "low", "high", "xhigh"]]]', page, 'the engine has said how much it can think')
        config = self.fast()['config']
        self.assertEqual([(m['alias'], Path(m['model']).name) for m in config['models']], [(self.NAME, self.NAME + '.basalt')])
        self.assertEqual((config['server']['host'], config['server']['lazy'], config['server']['totals-file']), ('127.0.0.1', True, 'none'), 'for this computer only, and it counts nothing')
        self.assertEqual((config['engine']['vision-cache-mib'], config['engine']['idle-unload']), (0, 330), 'no picture is kept, and the card is not kept for ever')
        self.assertEqual(sorted(p.name for p in (self.main.folder / 'data/basalt').rglob('*')), ['config.json', 'key', 'running.json', 'temp'], 'nothing of a question is kept')
        code, out = self.main.call('/api/prompt-preview', {'text': 'x', 'helper': 'basalt:gone'})
        self.assertEqual(code, 400)
        self.assertIn('沒有這個 Basalt 模型', out['error'])

    def test_who_asks_how_much_it_thinks_leaves_no_model_without_a_holder(self):
        """A reading leaves its model for a minute. That one still leaves the card then, or when somebody wants it back."""
        self.main.control('ollama_url', answer=json.dumps({'zh': '草地上的狐狸', 'en': 'A fox on the grass'}, ensure_ascii=False))
        self.assertEqual(self.main.call('/api/prompt-preview', {'text': '草地上的狐狸', 'helper': 'ollama'})[0], 200)
        look = lambda: (self.main.control('ollama_url')['loaded'], self.main.call('/api/gpu-status')[1]['lease']['state'])
        self.assertEqual(self.main.call('/api/models', {'ask': self.NAME})[0], 200)
        self.assertEqual(look(), (True, 'warm'))
        self.main.call('/api/gpu-release', {})
        self.assertEqual(look(), (False, 'free'))

    def test_what_it_only_thought_is_no_answer(self):
        code = ("import asyncio, noctq_basalt as b\n"
                f"text, weights, whole = asyncio.run(b.chat('s', 't', model={self.NAME!r}, tokens=50, odds=True))\n"
                "print(text, ''.join(w['token'] for w in weights).strip() == text, whole)")
        for answer, text in (('1｜對\n</think>\n\n1｜錯', '1｜錯'), ('1｜對', '1｜對')):
            self.fast(answer=answer)
            self.assertEqual(self.main.run(code), f'{text} True True')
        self.fast(answer='1｜對\n</think>')
        self.assertTrue(self.main.run(code).startswith('1｜對 '))

    def test_several_questions_at_the_same_time_keep_their_places(self):
        lines = ("import asyncio, noctq_basalt as b, noctq_helper as h, noctq_ollama as o\n"
                 f"helper, model = {self.HELPER!r}, {self.NAME!r}\n"
                 "left = []\n"
                 "o.unload = lambda m: left.append(m)\n"
                 "ask = lambda n, **k: h.ask('s', f't{n}', helper=helper, keep=60, seat=n, timeout=20)\n"
                 "async def go():\n"
                 "    print(b.at_once(), h.at_once(helper), h.at_once('ollama'), h.at_once('builtin'), b.granted())\n"
                 "    await ask(1)\n"
                 "    print(b.granted(), len(await asyncio.gather(*map(ask, (1, 2, 3, 4)))))\n")
        self.fast(delay=.5, most=0, seats=[])
        self.assertEqual(self.main.run(lines + "asyncio.run(go())\nprint(left)").splitlines(), ['4 4 1 1 None', '4 4', '[]'])
        seen = self.fast(delay=0)
        self.assertEqual((seen['most'], seen['chats'], seen['loads'], seen['unloads']), (4, 5, 1, 0), 'together, and nobody unloads the model of the others')
        self.assertEqual(sorted(map(tuple, seen['seats'][1:])), [(f'noctq-{n}', '1') for n in (1, 2, 3, 4)], 'each has a place of its own, so what it has read stays there')
        # The card may have room for fewer than the settings ask for.
        self.fast(slots=2)
        self.assertEqual(self.main.run("import noctq_basalt as b; print(b.granted())"), '2')
        # One that goes wrong does not end the others, and one alone asks as before.
        self.fast(slots=None, seats=[], loaded=None, unloads=0)
        code = lines + ("async def wrong():\n"
                        "    await ask(1)\n"
                        "    two = [asyncio.create_task(ask(n)) for n in (1, 2)]\n"
                        "    await asyncio.sleep(.5)\n"
                        "    two[0].cancel()\n"
                        "    print([type(end).__name__ for end in await asyncio.gather(*two, return_exceptions=True)], left == [model])\n"
                        "asyncio.run(wrong())")
        self.fast(delay=1)
        self.assertEqual(self.main.run(code), "['CancelledError', 'tuple'] True", 'the model goes when the other one has its answer')
        self.fast(delay=0, seats=[], loaded=None)
        self.main.call('/api/prompt-preview', {'text': 'x', 'helper': self.HELPER})
        self.assertEqual({tuple(seat) for seat in self.fast()['seats']}, {(None, None)})

    def test_it_starts_again_with_other_settings(self):
        file = self.main.folder / 'data/basalt/config.json'
        kept, before = file.read_text('utf-8'), json.loads((file.parent / 'running.json').read_text('utf-8'))
        self.fast(chats=7)
        self.main.call('/api/prompt-preview', {'text': 'x', 'helper': self.HELPER})
        self.assertEqual(self.fast()['chats'], 8, 'the same one goes on')
        file.write_text(kept.replace('32768', '4096'), 'utf-8')
        self.main.call('/api/prompt-preview', {'text': 'x', 'helper': self.HELPER})
        self.assertEqual((self.fast()['chats'], file.read_text('utf-8')), (1, kept))
        self.assertNotEqual(json.loads((file.parent / 'running.json').read_text('utf-8')), before)

    def test_an_engine_that_is_slow_or_still_starts_is_not_started_twice(self):
        note = self.main.folder / 'data/basalt/running.json'
        for state, after in (({'slow': 3}, {}), ({'starting': True}, {'starting': False})):
            before = note.read_text('utf-8')
            self.fast(chats=0, **state)
            if after:
                threading.Timer(2.5, self.fast, kwargs=after).start()  # Whoever asked first did not wait for it.
            self.assertEqual(self.main.call('/api/write-preview', {'prompt': '一碗拉麵', 'helper': self.HELPER, 'detail': 'rich'})[0], 200, state)
            self.assertEqual((note.read_text('utf-8'), self.fast(slow=0)['chats'] > 0), (before, True), state)

    def test_what_a_program_left_behind_does_not_stay_on_the_card(self):
        ask = "import noctq_basalt as b; print(b.loading(), b.clear(), bool(b.ours()))"
        self.assertEqual(self.main.run(ask), 'False False True', 'it has no model')
        temp = self.main.folder / 'data/basalt/temp'
        for state, there in (({'loaded': self.NAME}, False), ({'loading': True}, True), ({'starting': True}, True), ({'slow': 9}, True)):
            self.main.call('/api/prompt-preview', {'text': 'x', 'helper': self.HELPER})
            self.fast(**state)
            (temp / 'picture.img').write_text('x')
            self.assertEqual(self.main.run(ask), f'{there} True False', state)
            self.assertFalse(temp.exists(), 'and a picture that it was reading is gone')
        self.assertEqual(self.main.run(ask), 'False False False', 'nothing runs')
        self.main.call('/api/prompt-preview', {'text': 'x', 'helper': self.HELPER})
        self.fast(loading=True)
        code = "import noctq_gpu as g\nprint(g.admit_gpu(lambda *a: {'queue_running': [], 'queue_pending': []}, threshold=6000, read_gpu=lambda **k: 100, sleep=lambda s: None), bool(g.noctq_basalt.ours()))"
        self.assertEqual(self.main.run(code), '100 False', 'a picture does not start beside a model that is still being loaded')

    def test_another_engine_on_the_port_hears_nothing(self):
        note = self.main.folder / 'data/basalt/running.json'
        kept = note.read_text('utf-8')
        self.addCleanup(note.write_text, kept, 'utf-8')
        note.write_text('[1, 1]', 'utf-8')
        code, out = self.main.call('/api/prompt-preview', {'text': 'x', 'helper': self.HELPER})
        self.assertEqual((code, self.fast()['chats']), (503, 0))
        self.assertIn('已經有別的 Basalt', out['error'])

    def test_it_writes_for_a_picture_and_leaves_the_card(self):
        for body, pictures in (({'prompt': '一碗拉麵'}, 0), ({'prompt': '中間換成紅色方塊', 'upload': png(picture())}, 1)):
            job = self.main.wait(self.main.submit(expand=True, helper=self.HELPER, **body))
            self.assertEqual((job['status'], job['options']['helper'], job['options']['expanded']), ('done', self.HELPER, True), job)
            seen = self.fast()
            content = seen['asked']['messages'][-1]['content']
            self.assertEqual((sum(part['type'] == 'image_url' for part in content) if pictures else type(content), seen['loaded']), (1 if pictures else str, None))
            self.assertEqual((seen['asked']['model'], seen['asked']['enable_thinking']), (self.NAME, False))
        self.assertEqual((seen['loads'], seen['unloads']), (2, 2))

    def test_it_answers_with_a_schema(self):
        self.fast(answer='{"zh": "草地上的狐狸", "en": "A fox on the grass"}')
        self.assertEqual(self.main.call('/api/prompt-preview', {'text': '草地上的狐狸', 'helper': self.HELPER}), (200, {'zh': '草地上的狐狸', 'en': 'A fox on the grass'}))
        asked = self.fast()['asked']['response_format']
        self.assertEqual((asked['type'], sorted(asked['json_schema']['schema']['required'])), ('json_schema', ['en', 'zh']))

    def test_the_engines_take_turns(self):
        """Neither of them knows of the other, so both would load a model at the same time."""
        self.main.control('ollama_url', answer=self.LONG, delay=0, loaded=False, vision=True, unloads=0, chats=0)
        for helper, there in ((self.HELPER, (True, False)), ('ollama', (False, True)), (self.HELPER, (True, False))):
            self.assertEqual(self.main.call('/api/write-preview', {'prompt': '一碗拉麵', 'helper': helper, 'detail': 'rich'})[0], 200)
            self.assertEqual((bool(self.fast()['loaded']), self.main.control('ollama_url')['loaded']), there, helper)
        self.assertEqual(self.main.call('/api/gpu-status')[1]['loaded'], [self.NAME])
        self.assertEqual(self.main.wait(self.main.submit())['status'], 'done')
        self.assertIsNone(self.fast()['loaded'], 'the picture got the memory')
        for model, there in (('helper:test', (False, True)), (self.NAME, (True, False)), ('helper:test', (False, True))):  # The same for another program.
            self.assertEqual(self.ask(model=model)[0], 200)
            self.assertEqual((bool(self.fast()['loaded']), self.main.control('ollama_url')['loaded']), there, model)

    def talk(self, model=HELPER, **message):
        """(what it had to do first, the answer, the last line)"""
        with put_question(self.main, [{'role': 'user', 'content': '在嗎', **message}], model) as reply:
            parts = [json.loads(line) for line in reply]
        return [p['state'] for p in parts if p.get('state') in ('load', 'read')], ''.join(p.get('text', '') for p in parts if 'state' not in p), parts[-1]

    def lease(self):
        return self.main.call('/api/gpu-status')[1]['lease']

    def until(self, condition, seconds=15):
        end = time.monotonic() + seconds
        while not condition():
            self.assertLess(time.monotonic(), end, 'condition not reached')
            time.sleep(.05)

    def test_a_conversation_can_use_it(self):
        self.fast(delay=1.6)
        states, text, last = self.talk()
        self.assertEqual((states, text, last['done'], last['full']), (['load'], self.LONG, 'stop', round((3000 + len(self.LONG)) / 32768, 2)))
        self.assertAlmostEqual(last['load'], 1.5, delta=.5)  # Until the first word, without the time for reading.
        asked = self.fast(delay=0)['asked']
        self.assertEqual(([m['role'] for m in asked['messages']], asked['messages'][1]['content'], asked['enable_thinking'], 'max_tokens' in asked), (['system', 'user'], '在嗎', False, False))
        now = self.lease()
        self.assertEqual((now['state'], now['kept'], now['model'], self.main.call('/api/gpu-status')[1]['loaded']), ('warm', 'talk', 'Fast · Basalt', [self.NAME]))
        states, _, last = self.talk(content='', images=['aGk='])
        self.assertEqual((states, last['load']), (['read'], 0))
        self.assertEqual(self.fast()['asked']['messages'][1]['content'], [{'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,aGk='}}])
        self.assertEqual((self.fast()['loads'], self.fast()['unloads']), (1, 0), 'it stayed for the next question')
        # The other engine takes the card, and gives it back.
        self.main.control('ollama_url', answer='好', delay=0, pace=0, loaded=False, refuse='', error_line='')
        for model, there in (('ollama', (False, True)), (self.HELPER, (True, False))):
            self.assertEqual(self.talk(model)[0], ['load'])
            self.assertEqual((bool(self.fast()['loaded']), self.main.control('ollama_url')['loaded']), there, model)
        self.assertEqual(self.main.wait(self.main.submit())['status'], 'done')
        self.assertIsNone(self.fast()['loaded'], 'a picture got the memory')
        self.assertEqual(self.main.call('/api/talk', {'model': 'basalt:gone', 'messages': [{'role': 'user', 'content': 'x'}]})[0], 400)

    def test_a_thought_makes_way_for_the_answer(self):
        """Now and then it thinks although it should not, and then writes all of it once more."""
        for pace in (0, .01):
            for answer, shown in (('想一想\n</think>\n\n你好\n再見', '你好\n再見'), ('用 </think> 結束', '結束'), ('只有想\n</think>\n', '只有想\n</think>')):
                self.fast(answer=answer, pace=pace)
                text = ''
                with put_question(self.main, [{'role': 'user', 'content': '在嗎'}], self.HELPER) as reply:
                    for part in map(json.loads, reply):
                        if 'state' not in part and 'text' in part:
                            text = part['text'] if part.get('anew') else text + part['text']
                self.assertEqual(part['done'], 'stop')
                if '只有' not in shown:
                    self.assertEqual(text, shown, (answer, pace))
                else:
                    self.assertTrue(text.startswith('只有想'), 'better than nothing')

    def test_it_thinks_as_much_as_somebody_chose(self):
        self.fast(thought='先想一想', answer='好', pace=.01)
        with put_question(self.main, [{'role': 'user', 'content': '在嗎'}], self.HELPER, think='xhigh') as reply:
            parts = [json.loads(line) for line in reply]
        self.assertEqual((''.join(p['text'] for p in parts if 'text' in p and 'state' not in p), parts[-1]['full']), ('好', round(3001 / 32768, 2)))
        asked = self.fast()['asked']
        self.assertEqual((asked['reasoning_effort'], 'enable_thinking' in asked, 'max_tokens' in asked), ('xhigh', False, False))
        self.assertEqual([asked[k] for k in ('temperature', 'top_p', 'top_k')], [.7, .8, 20], 'left to the engine it is 1, and foreign words slip in')
        self.fast(answer=self.LONG, pace=0)
        body = {'prompt': '一碗拉麵', 'helper': self.HELPER}
        self.assertEqual(self.main.call('/api/write-preview', {**body, 'think': 'low'})[0], 200)
        asked = self.fast()['asked']
        self.assertEqual((asked['reasoning_effort'], asked['reasoning_budget_tokens'], asked['max_tokens']), ('low', 8192, 8192 + 640), 'the answer keeps its own room')
        for level in ('off', 'gigantic', 7):  # A level that the model does not have counts for nothing.
            self.assertEqual(self.main.call('/api/write-preview', {**body, 'think': level, 'more': True})[0], 200)
            self.assertEqual((self.fast()['asked']['enable_thinking'], 'reasoning_effort' in self.fast()['asked']), (False, False), level)
        self.fast(answer='', thought='想' * 9000)
        code, out = self.main.call('/api/prompt-preview', {'text': 'x', 'helper': self.HELPER, 'think': 'high'})
        self.assertEqual(code, 503)
        self.assertIn('想得太久', out['error'])

    def test_a_question_to_it_can_be_taken_back(self):
        self.fast(delay=20)
        reply = put_question(self.main, [{'role': 'user', 'content': 'x'}], self.HELPER)
        self.until(lambda: self.fast()['chats'])
        reply.close()
        self.until(lambda: self.lease()['state'] == 'free', 5)
        self.assertEqual((self.fast()['loaded'], self.fast()['unloads']), (None, 1), 'nobody wants what was being loaded')
        self.fast(delay=0, pace=.05, answer='字' * 400)
        reply = put_question(self.main, [{'role': 'user', 'content': 'x'}], self.HELPER)
        while 'state' in json.loads(reply.readline()):
            pass
        reply.close()
        self.until(lambda: self.lease()['state'] == 'warm', 3)
        self.fast(answer='好', pace=0)
        self.assertEqual((self.talk()[:2], self.fast()['loads']), ((['read'], '好'), 2), 'the model stayed')

    def test_a_conversation_says_what_went_wrong_with_it(self):
        for status, words in ((503, 'Basalt 沒有載入模型。可能是顯存或記憶體不夠，請關掉不用的程式再試一次。'), (500, 'Basalt 沒有完成這次回覆，請再試一次。')):
            self.fast(fail=status)
            _, text, end = self.talk()
            self.assertEqual((text, end['error'], self.lease()['state']), ('', words, 'free'))
            self.assertIn('does not fit', end['detail'], 'the page that asked hears the words of the engine')
        words = 'prompt (40000 tokens) leaves no room to answer in the context (32768); requests are never truncated'
        self.fast(fail=400, why=words)
        self.assertEqual((self.talk()[2], self.lease()['state']), ({'error': '這段對話太長，模型一次讀不下。', 'detail': words, 'long': True, 'read': 40000, 'context': 32768}, 'warm'), 'nothing is wrong with the model, so it stays')
        self.fast(fail=0, pace=.05, answer='字' * 400)
        with put_question(self.main, [{'role': 'user', 'content': 'x'}], self.HELPER) as reply:
            while 'state' in json.loads(reply.readline()):
                pass
            self.main.end_basalt()
            self.assertEqual(json.loads(reply.read().splitlines()[-1]), {'error': 'Basalt 的程式中途結束了，所以沒有答完。請再問一次。'})
        self.assertEqual(self.talk()[1], '人物：一位少年，站著', 'it starts again for the next question')
        self.main.board.log.seek(0)
        kept = self.main.board.log.read().decode(errors='replace')
        self.assertFalse('字字' in kept or 'private/path' in kept, 'and no file does')

    def test_another_program_finds_it_in_the_same_list(self):
        self.assertEqual([m['id'] for m in json.loads(self.ask('v1/models')[1])['data']], ['helper:test', 'second:35b', self.NAME])
        code, text = self.ask(model=self.NAME, stream=True, max_tokens=500)
        self.assertEqual(code, 200)
        self.assertTrue(text.endswith('data: [DONE]\n\n'), text)
        self.assertEqual(self.main.call('/api/gpu-status')[1]['lease']['state'], 'warm')
        for path in ('api/chat', 'v1/unload', 'v1/%2e%2e/api/monitor'):
            self.assertEqual(self.ask(path, model=self.NAME)[0], 400, path)
        self.assertNotEqual(self.ask(model=[self.NAME])[0], 500)

    def test_what_goes_wrong_is_said_in_words(self):
        for status, words in ((503, '顯存或記憶體不夠'), (500, '再試一次')):
            self.fast(fail=status)
            code, out = self.main.call('/api/prompt-preview', {'text': 'x', 'helper': self.HELPER})
            self.assertEqual(code, 503)
            self.assertIn(words, out['error'])
            self.assertNotIn('private', out['error'])

    def test_stop_ends_an_engine_that_does_not_listen(self):
        for stuck in (False, True):
            self.fast(delay=60, stuck=stuck, chats=0)
            jid = self.main.submit(prompt='一碗拉麵', expand=True, helper=self.HELPER)
            self.main.wait(jid, states=('running',), where=lambda j: self.fast()['chats'])
            started = time.monotonic()
            self.main.call('/api/stop', {'key': jid})
            self.assertEqual(self.main.wait(jid)['stage'], '已停止')
            self.assertLess(time.monotonic() - started, 16 if stuck else 4)
        self.assertEqual(self.main.end_basalt(), '', 'it was ended already')
        self.assertEqual(self.main.wait(self.main.submit(prompt='一碗拉麵', expand=True, helper=self.HELPER))['status'], 'done')
        self.assertEqual(self.main.end_basalt(), 'Stopped Basalt', 'and it starts again with the next question')


class TwoModelsOfBasalt(unittest.TestCase):
    """One engine with two models. The second always thinks, and needs settings of its own."""
    FAST, MUSE = 'Fast-35B-Uncensored', 'Muse-30B-Attn3.50'
    OWN = {'spec': 0, 'kv': 'int8', 'max-running': 2, 'max-context': 65536, 'reasoning-wrap-up': 'bare'}

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name, basalt={f'models/{cls.MUSE}.basalt': {'name': 'Muse', 'options': cls.OWN}}).start()

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def setUp(self):
        self.main.call('/api/gpu-release', {})
        self.ask(self.FAST)  # The engine runs from here on.
        self.main.call('/api/gpu-release', {})
        self.fast(answer='一艘小船', thought='', loaded=None, asked=None, unloads=0, loads=0, chats=0)

    def fast(self, **values):
        return self.main.control('basalt_url', **values)

    def ask(self, name, think=None, **message):
        """(answer, last line)"""
        with put_question(self.main, [{'role': 'user', 'content': '這是什麼', **message}], 'basalt:' + name, think=think) as reply:
            parts = [json.loads(line) for line in reply]
        self.states = [p['state'] for p in parts if 'state' in p]
        return ''.join(p['text'] for p in parts if 'text' in p and 'state' not in p), parts[-1]

    def said(self):
        return {key: value for key, value in self.fast()['asked'].items() if 'reasoning' in key or 'think' in key}

    def test_each_has_its_name_its_levels_and_its_own_settings(self):
        page = html.unescape(self.main.call('/', raw=True)[1].decode())
        self.assertIn(f'["basalt:{self.FAST}", "{self.FAST}", "Fast", ["off", "low", "high", "xhigh"]], ["basalt:{self.MUSE}", "{self.MUSE}", "Muse", ["off", "low", "medium", "high", "xhigh"]]]', page, 'the second one has the level "off" from us, because it can be stopped')
        self.assertIn(f'{{"basalt:{self.FAST}": 32768, "basalt:{self.MUSE}": 65536}}', page, 'the page knows how much each of them can read')
        fast, muse = self.fast()['config']['models']
        self.assertEqual(set(fast), {'alias', 'model'}, 'the first one has what it always had')
        self.assertEqual({key: value for key, value in muse.items() if key not in ('alias', 'model')}, self.OWN)
        self.assertEqual(self.main.run(f"import noctq_basalt as b, noctq_helper as h; print(b.at_once({self.FAST!r}), h.at_once('basalt:{self.MUSE}'), b.at_once())"), '4 2 4')

    def test_the_conversation_goes_from_one_to_the_other_and_back(self):
        note = self.main.folder / 'data/basalt/running.json'
        before = note.read_text('utf-8')
        for n, (name, context) in enumerate(((self.MUSE, 65536), (self.FAST, 32768), (self.MUSE, 65536)), 1):
            for picture in ({}, {'images': ['aGk=']}):
                answer, end = self.ask(name, **picture)
                self.assertEqual((answer, end['done'], end['context']), ('一艘小船', 'stop', context))
            seen = self.fast()
            self.assertEqual((seen['loaded'], seen['loads'], seen['unloads']), (name, n, n - 1), 'the other one left first, and each was loaded once')
        self.assertEqual(note.read_text('utf-8'), before, 'it is the same engine all the time')

    def test_a_model_that_always_thinks_answers_at_once_without_a_level(self):
        thought = '先看看這張圖裡有什麼' * 5
        self.fast(thought=thought)
        self.assertEqual((self.ask(self.MUSE)[0], self.said()), ('一艘小船', {'enable_thinking': False, 'reasoning_budget_tokens': 1}))
        for level in ('low', 'medium', 'high', 'xhigh'):
            self.assertEqual((self.ask(self.MUSE, level)[0], self.said()), ('一艘小船', {'reasoning_effort': level}), 'the engine keeps room for the answer by itself')
        self.assertEqual((self.ask(self.FAST)[0], self.said()), ('一艘小船', {'enable_thinking': False}), 'the other one is asked as before')
        self.assertEqual((self.ask(self.FAST, 'medium')[0], self.said()), ('一艘小船', {'enable_thinking': False}), 'it has no such level')
        # A long thought is seen as one, so nobody takes the wait for a standstill.
        self.fast(pace=.03)
        self.assertEqual((self.ask(self.MUSE, 'high')[0], self.states[-1]), ('一艘小船', 'think'))
        self.fast(pace=0)
        # The short questions of the workbench have few tokens. The end of a thought is not taken from them.
        code = "import asyncio, noctq_basalt as b\nprint(asyncio.run(b.chat('s', 't', model=%r, tokens=4))[::2])"
        for name, tokens in ((self.MUSE, 36), (self.FAST, 4)):
            self.assertEqual(self.main.run(code % name), "('一艘小船', True)")
            self.assertEqual(self.fast()['asked']['max_tokens'], tokens)


class Gateway(unittest.TestCase):
    """Another program asks for a language model through the workbench, and waits in the same line."""
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.main = Environment(cls.temporary.name, ollama=True).start()
        cls.address = f'http://127.0.0.1:{cls.main.board_port}/ollama/'

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def setUp(self):
        self.main.call('/api/gpu-release', {})
        self.main.control('ollama_url', answer='好的', delay=0, loaded=False, unloads=0, chats=0)

    def ask(self, path='v1/chat/completions', headers=None, **body):
        """(status, text). A program sends no Origin, unlike a page."""
        request = urllib.request.Request(self.address + path, data=json.dumps(body).encode() if body else None, headers={'Content-Type': 'application/json', **(headers or {})})
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30) as reply:
                return reply.status, reply.read().decode()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read().decode()

    def lease(self):
        return self.main.call('/api/gpu-status')[1]['lease']

    def test_an_answer_is_passed_on_and_its_model_stays_until_a_picture_needs_the_card(self):
        self.assertEqual(self.ask('v1/models'), (200, '{"data": [{"id": "helper:test"}, {"id": "second:35b"}]}'))
        self.assertEqual(self.lease()['state'], 'free', 'a list needs no card')
        self.assertEqual(self.ask(model='helper:test', stream=True), (200, 'data: 好\n\ndata: 的\n\ndata: [DONE]\n\n'))
        self.assertEqual([self.lease()[k] for k in ('state', 'model', 'use')], ['warm', 'helper:test · Ollama', None])
        self.assertEqual(json.loads(self.ask(model='helper:test')[1])['choices'][0]['message']['content'], '好的')
        seen = self.main.control('ollama_url')
        self.assertEqual((seen['chats'], seen['unloads']), (2, 0))
        self.assertEqual(self.main.wait(self.main.submit(prompt='一隻狐狸'))['status'], 'done')
        self.assertEqual(self.main.control('ollama_url')['unloads'], 1, 'the picture got the memory')

    def test_a_question_waits_for_a_picture_and_hears_that_it_is_in_line(self):
        self.main.control(steps_delay=.8)
        try:
            jid = self.main.submit(prompt='一隻貓')
            self.main.wait(jid, states=('running',), where=lambda j: self.lease()['state'] == 'busy')
            status, text = self.ask(model='helper:test', stream=True)
            self.assertEqual(status, 200)
            self.assertRegex(text, r'^: 顯卡由本工作台使用中（生圖.*\n\n')
            self.assertTrue(text.endswith('data: 好\n\ndata: 的\n\ndata: [DONE]\n\n'), text)
        finally:
            self.main.control(steps_delay=.01)

    def test_a_program_that_stops_asking_frees_the_card(self):
        self.main.control('ollama_url', delay=20)
        address = urllib.parse.urlsplit(self.address)
        with socket.create_connection((address.hostname, address.port)) as s:
            data = json.dumps({'model': 'helper:test', 'stream': True})
            s.sendall(f'POST /ollama/v1/chat/completions HTTP/1.1\r\nHost: {address.netloc}\r\nContent-Length: {len(data)}\r\n\r\n{data}'.encode())
            until = time.monotonic() + 8
            while not self.main.control('ollama_url')['chats'] and time.monotonic() < until:
                time.sleep(.1)
            self.assertEqual(self.lease()['state'], 'busy')
        until = time.monotonic() + 8
        while self.lease()['state'] == 'busy' and time.monotonic() < until:
            time.sleep(.1)
        self.assertEqual(self.lease()['state'], 'warm')

    def test_a_run_refuses_others_only_while_it_uses_the_card(self):
        note = self.main.folder / 'data/style-training/run.json'
        note.parent.mkdir(parents=True, exist_ok=True)
        self.addCleanup(note.unlink)
        run = {'name': '我的', 'step': 'describe', 'pid': os.getpid(), 'key': process_key(os.getpid()), 'ended': False}
        for more, status in (({}, 503), ({'waiting': False, 'gone': None}, 503), ({'waiting': True}, 200), ({'step': 'train', 'gone': 1.5}, 200), ({'step': 'train'}, 503), ({'ended': True}, 200)):
            note.write_text(json.dumps(run | more), 'utf-8')
            with self.subTest(more=more):
                answer = self.ask(model='helper:test')
                self.assertEqual(answer[0], status, answer)

    def test_only_something_like_a_name_is_shown_and_every_question_is_passed_on(self):
        for model, shown in (('hf.co/owner/Some-7B-Uncensored:Q4', 'Some-7B'), ('second:35b', 'Second · Ollama'), ('9' * 5000, '其他模型'), ('一句話 <b>\n', '其他模型')):
            started = time.monotonic()
            self.assertEqual(self.ask(model=model)[0], 200 if model == 'second:35b' else 404, 'the answer is the one of Ollama')
            self.assertLess(time.monotonic() - started, 15)
            self.assertEqual(self.lease()['model'], shown)

    def test_what_goes_wrong_is_said_in_words(self):
        self.assertEqual(self.ask(model='other', stream=True)[0], 404)
        for headers in ({'Origin': 'http://example.com'}, {'Sec-Fetch-Site': 'cross-site'}):
            self.assertEqual(self.ask(model='helper:test', headers=headers)[0], 403, 'no page of another site')
        self.assertEqual(self.main.control('ollama_url')['chats'], 0)



class Talking(unittest.TestCase):
    """The conversation on the page: a question to a large model, streamed back as one JSON object per line."""
    GROUP = 3
    ERROR = 'Ollama 沒有完成這次回答。'

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        port = free_port()
        cls.app = Service(port, [sys.executable, str(Path(__file__).with_name('fake_ollama.py')), str(port), 'theirs:70b'], None).start()  # As if other programs used it.
        cls.main = Environment(cls.temporary.name, ollama=True, other_ollama_url=f'http://127.0.0.1:{port}', vision_models={'second:35b': 'Second', 'gone:7b': ''}).start()
        cls.address = f'http://127.0.0.1:{cls.main.board_port}'

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.app.kill()
        cls.temporary.cleanup()

    def setUp(self):
        self.main.control(mode='ok', steps_delay=.01, writer='')
        self.ollama(answer='')
        self.until(lambda: self.lease()['state'] != 'busy')
        self.main.call('/api/gpu-release', {})
        self.ollama(answer='你好嗎', delay=0, pace=.01, error_line='', refuse='', num_ctx=16384, vision=True, vram=0, loaded=False, unloads=0, loads=0, chats=0, levels={}, thought='', falls=0)

    def ollama(self, **values):
        return self.main.control('ollama_url', **values)

    def counted(self):
        seen = self.ollama()
        return seen['chats'], seen['loads'], seen['unloads']

    def lease(self):
        return self.main.call('/api/gpu-status')[1]['lease']

    def until(self, condition, seconds=15):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if condition():
                return
            time.sleep(.05)
        self.fail('condition not reached')

    def open(self, text='在嗎', model='ollama', messages=None, method='POST', **headers):
        return put_question(self.main, messages or [{'role': 'user', 'content': text}], model, method, **headers)

    def ask(self, *args, **options):
        """(states, text, last line)"""
        with self.open(*args, **options) as reply:
            parts = [json.loads(line) for line in reply]
        self.assertTrue({'done', 'error'} & set(parts[-1]), parts[-1])
        self.assertFalse([p for p in parts[:-1] if 'done' in p or 'error' in p], 'only the last line ends it')
        words = [n for n, p in enumerate(parts) if 'text' in p and 'state' not in p]
        self.assertFalse(words and [p for p in parts[words[0]:] if 'state' in p], 'no state behind the first word')
        return [p for p in parts if 'state' in p], ''.join(parts[n]['text'] for n in words), parts[-1]

    def outside(self, **values):
        self.main.control('other_ollama_url', **values)

    def test_an_answer_comes_word_by_word_and_says_what_it_waits_for(self):
        self.ollama(delay=.6)
        before = [{'role': 'user', 'content': '在嗎'}, {'role': 'assistant', 'content': '在'}, {'role': 'user', 'content': '這是什麼', 'images': ['aGk=']}]
        with self.open(messages=before) as reply:
            self.assertEqual([reply.headers[k] for k in ('Content-Type', 'Cache-Control', 'X-Content-Type-Options')], ['application/x-ndjson', 'no-store', 'nosniff'])
            parts = [json.loads(line) for line in reply]
        self.assertEqual([p for p in parts if p.get('state') != 'wait'][:-1], [{'state': 'load'}, {'text': '你'}, {'text': '好'}, {'text': '嗎'}])
        asked = self.ollama()['asked']
        rules, *rest = asked['messages']
        self.assertEqual((rules['role'], rest), ('system', before))
        self.assertIn('繁體中文', rules['content'])
        self.assertEqual((asked['model'], asked['stream'], asked['think'], asked['options']), ('helper:test', True, False, {'num_ctx': 16384}))
        # The person can read what is added, and leave it out.
        self.assertEqual(self.main.call('/api/talk')[1]['rules'], rules['content'])
        with self.open(messages=before, plain=True) as reply:
            reply.read()
        self.assertEqual(self.ollama()['asked']['messages'], before, 'nothing but the conversation')
        self.assertEqual(self.main.run('import noctq_talk; print(noctq_talk.KEEP)'), '120')
        self.assertGreater(asked['keep_alive'], 120, 'longer than the workbench keeps it')
        read = sum(len(m['content']) for m in asked['messages']) + 3
        self.assertEqual(parts[-1], {'done': 'stop', 'load': 31.2, 'full': round(read / 16384, 2), 'read': read, 'context': 16384})
        self.assertEqual((asked['truncate'], asked['shift']), (False, False), 'Ollama leaves nothing out silently')
        self.ollama(num_ctx=0)
        self.ask()
        self.assertEqual(self.ollama()['asked']['options'], {'num_ctx': 32768}, 'the model file names none')

    def test_it_thinks_as_much_as_somebody_chose(self):
        first, second = {'values': ['low', 'medium', 'high'], 'default': 'medium'}, {'values': [True, False], 'default': True}
        self.ollama(thought='先想一想', delay=.5, pace=.1, levels={'helper:test': first, 'second:35b': second})
        rows = {row['id']: row.get('levels') for row in self.main.call('/api/models')[1]['models']}
        self.assertEqual((rows['ollama'], rows['ollama:second:35b'], rows['ollama:gone:7b'], rows['builtin']), (['low', 'medium', 'high'], ['off', 'on'], None, None))
        self.assertIn('["ollama", "helper:test", "", ["low", "medium", "high"]]', html.unescape(self.main.call('/', raw=True)[1].decode()))
        states, text, last = self.ask(think='high')
        self.assertEqual(([s['state'] for s in states if s['state'] != 'wait'], text), (['load', 'think'], '你好嗎'), 'the page hears that it thinks, and not what')
        asked = self.ollama()['asked']
        self.assertEqual((asked['think'], last['full']), ('high', round((sum(len(m['content']) for m in asked['messages']) + 3) / 16384, 2)), 'the next question does not have the thought in it')
        for model, think, sent in (('ollama', None, False), ('ollama', 'max', False), ('ollama:second:35b', 'on', True), ('ollama:second:35b', 'off', False), ('ollama:second:35b', 'high', False)):
            self.ask(model=model, **({'think': think} if think else {}))
            self.assertEqual(self.ollama()['asked']['think'], sent, (model, think))
        self.ollama(answer='', delay=0, pace=0)
        self.assertEqual((self.ask(think='low')[1], self.ollama()['asked']['think']), ('', 'low'), 'a thought without an answer ends too')
        # An older Ollama only says whether a model can think, and a model that is loaded anew can have lost it.
        self.ollama(levels={'helper:test': True}, answer='你好嗎')
        self.ask(think='high')
        self.assertEqual((self.ollama()['asked']['think'], self.main.run('import noctq_effort as e; print(e.levels("helper:test"))')), (False, "['off', 'on']"))
        self.ollama(levels={})
        self.ask(think='on')
        self.assertEqual((self.ollama()['asked']['think'], self.main.run('import noctq_effort as e; print(e.levels("helper:test"), e.levels("gone:7b"))')), (False, '[] None'))

    def test_what_is_written_for_a_picture_is_thought_through(self):
        self.ollama(levels={'helper:test': {'values': [False, 'low', 'max'], 'default': 'low'}}, thought='先想一想', answer='一碗熱騰騰的拉麵放在木桌上，湯面冒著白煙，旁邊有一雙筷子，暖色的燈光從左上方照下來。')
        self.main.call('/api/models')
        job = self.main.wait(self.main.submit(prompt='一碗拉麵', expand=True, helper='ollama', think='max'))
        self.assertEqual((job['status'], job['options']['think'], job['options']['expanded']), ('done', 'max', True), job)
        asked = self.ollama()['asked']
        self.assertEqual((asked['think'], asked['options']['num_ctx'], asked['options']['num_predict']), ('max', 8192 * 2, 640 + 8192), 'the thought has room of its own')
        for body in ({'helper': 'ollama'}, {'helper': 'ollama', 'think': 'off'}, {'think': 'max'}):
            job = self.main.wait(self.main.submit(prompt='一碗拉麵', expand=True, **body))
            self.assertEqual((job['status'], job['options'].get('think')), ('done', body.get('think') if 'helper' in body else None))
        self.assertEqual((self.ollama()['asked']['think'], self.ollama()['asked']['options']['num_ctx']), (False, 8192), 'without a choice nothing changes')
        # The other things that a helper does.
        self.ollama(answer='{"zh": "草地上的狐狸", "en": "A fox on the grass"}')
        self.assertEqual(self.main.call('/api/prompt-preview', {'text': '草地上的狐狸', 'helper': 'ollama', 'think': 'low'})[0], 200)
        self.assertEqual((self.ollama()['asked']['think'], self.ollama()['asked']['options']['num_predict']), ('low', 450 + 8192))
        self.ollama(answer='{"slot_0": "陽光"}')
        self.assertEqual(self.main.call('/api/style-preview', {'brief': '狐狸', 'template': '[light] 的畫面', 'values': {'light': ''}, 'helper': 'ollama', 'think': 'low'}), (200, {'values': {'light': '陽光'}}))
        self.assertEqual(self.ollama()['asked']['think'], 'low')
        self.ollama(answer='Soft light from the left, muted palette, fine film grain.')
        self.assertEqual(self.main.call('/api/describe', {'upload': png(picture()), 'helper': 'ollama', 'think': 'max'})[0], 200)
        self.assertEqual((self.ollama()['asked']['think'], self.lease()['state']), ('max', 'warm'), 'it stays for the next question')
        self.ollama(answer='')
        code, out = self.main.call('/api/prompt-preview', {'text': 'x', 'helper': 'ollama', 'think': 'low'})
        self.assertEqual(code, 503)
        self.assertIn('想得太久', out['error'])

    def test_the_model_stays_for_the_next_question_and_for_other_programs(self):
        self.assertEqual(self.ask()[0][-1], {'state': 'load'})
        self.assertEqual(self.lease()['kept'], 'talk')
        states, text, last = self.ask()
        self.assertEqual((states[-1], text, last['load']), ({'state': 'read'}, '你好嗎', 0))
        for _ in range(2):
            request = urllib.request.Request(self.address + '/ollama/v1/chat/completions', data=json.dumps({'model': 'helper:test'}).encode(), headers={'Content-Type': 'application/json'})
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30) as reply:
                self.assertEqual(reply.status, 200)
            self.assertEqual(self.lease()['kept'], 'chat')
            self.assertEqual(self.ask()[0][-1], {'state': 'read'})
        self.assertEqual(self.counted(), (6, 1, 0), 'loaded once')
        self.assertEqual(self.ask(model='ollama:second:35b')[0][-1], {'state': 'load'})
        self.assertEqual((self.counted(), self.ollama()['asked']['model']), ((7, 2, 1), 'second:35b'))
        self.assertEqual(self.main.call('/api/gpu-release', {})[1]['lease']['state'], 'free')
        self.assertEqual(self.counted(), (7, 2, 2))

    def test_a_picture_takes_the_card_between_two_answers_and_waits_during_one(self):
        self.ask()
        self.assertEqual(self.main.wait(self.main.submit())['status'], 'done')
        self.assertEqual((self.counted(), self.lease()['state']), ((1, 1, 1), 'free'))
        self.ollama(answer='一二三四五六七八九十' * 6, pace=.03)
        answers = []
        talk = threading.Thread(target=lambda: answers.append(self.ask()))
        talk.start()
        self.until(lambda: self.lease().get('task') == 'talk')
        jid = self.main.submit()
        self.assertIn('對話', self.main.wait(jid, ('running',), where=lambda j: '等待顯卡' in j['stage'])['stage'])
        talk.join(20)
        self.assertEqual((answers[0][1], answers[0][2]['done']), ('一二三四五六七八九十' * 6, 'stop'), 'the answer is complete')
        self.assertEqual(self.main.wait(jid)['status'], 'done')

    def test_a_training_takes_the_card_at_once_and_a_question_waits_for_it(self):
        self.ask()
        self.assertEqual((self.lease()['kept'], self.counted()), ('talk', (1, 1, 0)))
        code = ("import sys; sys.path.insert(0, sys.argv[1])\nfrom noctq_lease import Lease\n"
                "with Lease(sys.argv[2], sys.argv[3]).hold('train', wait=20):\n    print('held', flush=True)\n    sys.stdin.readline()\n")
        settings = self.main.settings
        training = subprocess.Popen([sys.executable, '-c', code, str(Path(__file__).resolve().parents[1] / 'app'), settings['gpu_lease_dir'], settings['environment']],
                                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        try:
            began = time.monotonic()
            self.assertEqual(training.stdout.readline().strip(), 'held')
            self.assertLess(time.monotonic() - began, 10)
            self.assertEqual((self.counted(), self.ollama()['loaded']), ((1, 1, 1), False), 'the model has left before the training has the card')
            # One question is taken back, another one waits until the training has ended.
            reply = self.open()
            while '訓練畫風' not in json.loads(reply.readline()).get('text', ''):
                pass
            self.assertEqual([n['task'] for n in self.lease()['waiting']], ['talk'])
            reply.close()
            self.until(lambda: not self.lease()['waiting'], 5)
            answers = []
            talk = threading.Thread(target=lambda: answers.append(self.ask()))
            talk.start()
            self.until(lambda: self.lease()['waiting'])
            time.sleep(1)
            self.assertEqual((self.lease()['task'], self.counted(), self.ollama()['loaded']), ('train', (1, 1, 1), False), 'no model beside a training')
        finally:
            training.communicate('\n', timeout=20)
        talk.join(20)
        self.assertEqual(answers[0][1], '你好嗎')

    def test_the_model_leaves_with_the_panel(self):
        close = lambda: self.main.call('/api/gpu-release', {'talk': True})[1]
        self.assertEqual(close(), {'released': False}, 'there is none')
        self.ask()
        self.assertEqual((close(), self.lease()['state'], self.counted()), ({'released': True}, 'free', (1, 1, 1)))
        # Stopped a moment before.
        self.ollama(answer='字' * 400, pace=.05)
        reply = self.open()
        while 'state' in json.loads(reply.readline()):
            pass
        reply.close()
        self.assertEqual((close(), self.lease()['state'], self.counted()), ({'released': True}, 'free', (2, 2, 2)))
        # What is kept for the next picture stays.
        self.main.wait(self.main.submit(keep_warm=60))
        self.until(lambda: self.lease()['state'] == 'warm')
        self.assertEqual((close(), self.lease()['kept']), ({'released': False}, 'image'))

    def test_a_question_during_a_picture_is_answered_after_it(self):
        self.main.control(steps_delay=.3)
        jid = self.main.submit()
        self.main.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
        states, text, _ = self.ask()
        self.assertTrue(any('生圖' in s.get('text', '') for s in states), states)
        # The card is free a moment before the picture is filed.
        self.assertEqual((states[-1]['state'], text, self.main.wait(jid)['status']), ('load', '你好嗎', 'done'))

    def test_a_page_that_is_gone_gives_the_card_back(self):
        quiet = lambda: not self.main.call('/health')[1]['busy']
        # In line, with a picture that is larger than what the server reads at once.
        self.main.control(steps_delay=.4)
        jid = self.main.submit()
        self.main.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
        reply = self.open(messages=[{'role': 'user', 'content': 'x', 'images': ['A' * 9_000_000]}])
        self.until(lambda: self.lease()['waiting'])
        reply.close()
        self.until(lambda: not self.lease()['waiting'], 3)
        self.assertEqual(self.main.wait(jid)['status'], 'done')
        self.assertEqual(self.counted(), (0, 0, 0), 'the model never heard of it')
        # While the model is loaded.
        self.ollama(delay=20)
        reply = self.open()
        self.until(lambda: self.ollama()['chats'])
        self.assertEqual(self.lease()['task'], 'talk')
        reply.close()
        self.until(lambda: self.lease()['state'] == 'free', 5)
        self.assertEqual(self.counted(), (1, 1, 1))
        self.until(quiet, 3)
        # While it writes.
        self.ollama(delay=0, answer='字' * 400, pace=.05)
        reply = self.open()
        while 'state' in json.loads(reply.readline()):
            pass
        reply.close()
        self.until(lambda: self.lease()['state'] == 'warm', 3)
        self.assertEqual((self.lease()['kept'], self.counted()), ('talk', (2, 2, 1)), 'the model stays')
        self.until(quiet, 3)
        self.ollama(answer='好')
        self.assertEqual(self.ask()[:2], ([{'state': 'read'}], '好'))
        # While it reads the question. The model was there before, so it stays as well.
        self.ollama(delay=20)
        reply = self.open()
        self.until(lambda: self.ollama()['chats'] == 4)
        reply.close()
        self.until(lambda: self.lease()['state'] == 'warm', 3)
        self.assertEqual((self.lease()['kept'], self.counted()), ('talk', (4, 2, 1)))
        self.until(quiet, 3)
        self.ollama(delay=0)
        self.assertEqual((self.ask()[0], self.counted()), ([{'state': 'read'}], (5, 2, 1)))

    def test_what_goes_wrong_is_said_and_the_card_is_free(self):
        self.assertEqual(self.ask(model='ollama:gone:7b')[1:], ('', {'error': 'Ollama 裡沒有模型 gone:7b。'}))
        self.ollama(vision=False)
        self.assertEqual(self.ask(messages=[{'role': 'user', 'content': '', 'images': ['aGk=']}])[2], {'error': '這個模型不能看圖。', 'blind': True})  # The page offers to send the words alone.
        self.assertEqual((self.counted(), self.lease()['state']), ((0, 0, 0), 'free'))
        self.ollama(answer='', error_line='model requires more system memory (30 GiB) than is available (9 GiB)')
        self.assertEqual(self.ask()[1:], ('', {'error': '電腦的記憶體不夠載入這個模型，要 30 GiB，只剩 9 GiB。請關掉不用的大程式再試一次。', 'detail': 'model requires more system memory (30 GiB) than is available (9 GiB)'}))
        self.assertEqual((self.counted(), self.lease()['state']), ((1, 1, 1), 'free'))
        self.ollama(answer='', error_line='', refuse='bad request')
        self.assertEqual(self.ask()[1:], ('', {'error': self.ERROR, 'detail': 'bad request'}))
        self.assertEqual(self.lease()['state'], 'free')
        self.ollama(answer='一半', refuse='', error_line='something broke')
        self.assertEqual(self.ask()[1:], ('一半', {'error': self.ERROR, 'detail': 'something broke'}))
        self.assertEqual(self.lease()['state'], 'warm')
        self.ollama(answer='字' * 400, error_line='', pace=.05)
        with self.open() as reply:
            while 'state' in json.loads(reply.readline()):
                pass
            self.main.ollama.kill()
            self.assertEqual(json.loads(reply.read().splitlines()[-1]), {'error': 'Ollama 的程式中途結束了，所以沒有答完。請再問一次。'})
        self.assertEqual(self.ask()[2], {'error': 'Ollama 沒有啟動。'})
        self.assertNotEqual(self.lease()['state'], 'busy')
        self.main.ollama.start()
        self.ollama(answer='又好了')
        self.assertEqual(self.ask()[1], '又好了')

    def test_a_question_that_is_too_long_leaves_the_model_there(self):
        words = 'request (40960 tokens) exceeds the available context size (16384 tokens), try increasing it'
        self.ask()
        self.ollama(refuse=words)
        states, text, end = self.ask()
        self.assertEqual((states[-1], text, end), ({'state': 'read'}, '', {'error': '這段對話太長，模型一次讀不下。', 'detail': words, 'long': True, 'read': 40960, 'context': 16384}))
        self.assertEqual((self.lease()['kept'], self.counted()), ('talk', (1, 1, 0)))
        self.ollama(refuse='')
        self.assertEqual((self.ask()[0], self.counted()), ([{'state': 'read'}], (2, 1, 0)), 'the same question with fewer words is answered at once')

    def test_the_pictures_of_a_group_come_from_the_history_with_their_numbers(self):
        first = self.main.wait(self.main.submit(upload=png(picture((900, 600))), upload2=png(picture((300, 300), (10, 200, 10)))))
        name = lambda of, tag, area=2000, jid=first['id']: {'id': jid, 'of': of, 'tag': tag, 'area': area}
        ask = lambda *images, **more: self.ask(messages=[{'role': 'user', 'content': '看圖', 'images': [*images]}], **more)
        states, text, end = ask(name('reference', '0'), name('result', '1'), name('result', '1', 200), name('reference2', 'R1'), 'aGk=')
        self.assertEqual((text, end['done'], 'lost' in end), ('你好嗎', 'stop', False))
        self.assertLessEqual({s.get('text') for s in states if '正在準備圖片' in s.get('text', '')}, {f'正在準備圖片 {n} / 4' for n in range(1, 5)})
        asked = self.ollama()['asked']['messages'][-1]
        self.assertEqual((asked['content'], len(asked['images']), asked['images'][-1]), ('看圖', 5, 'aGk='), 'a picture that the page sends itself stays as it is')
        base, large, small, second = [Image.open(io.BytesIO(base64.b64decode(i))) for i in asked['images'][:4]]
        self.assertEqual((base.format, base.size, second.size), ('JPEG', (900, 600 + 38), (300, 300 + 28)), 'nothing is made larger, and the bar stands above it')
        w, h = first['result']['size']
        self.assertEqual(large.width, round(w * min(1, (2000 * 1024 / (w * h * 17 / 16)) ** .5)))
        self.assertAlmostEqual(small.width * small.height / 1024, 200, delta=12)
        for image in (base, large, small, second):
            bar = max(28, round((image.height - 28) / 17))
            self.assertLess(max(image.getpixel((image.width - 4, bar // 2))), 24, 'black beside the number')
            self.assertGreater(image.convert('L').crop((0, 0, bar * 2, bar)).getextrema()[1], 200, 'the number is white')
        for wrong in ('0' * 32, first['id']):  # One that nobody knows, and one whose file is gone.
            if wrong == first['id']:
                Path(first['result']['image_path']).unlink()
            _, text, end = ask(name('result', '7', jid=wrong), name('reference', '0'))
            asked = self.ollama()['asked']['messages'][-1]
            self.assertEqual((text, end['lost'], asked['content'], len(asked['images'])), ('你好嗎', ['7'], '看圖\n（編號 7 的圖檔已經不在，所以沒有附上。）', 1), 'the question goes on without it')

    def listen(self, key, stop=False):
        request = urllib.request.Request(f'http://127.0.0.1:{self.main.board_port}/api/talk/{key}' + '/stop' * stop, data=b'{}' if stop else None, headers={
            'Origin': f'http://127.0.0.1:{self.main.board_port}', 'X-NoctQ-Board': '1', 'Content-Type': 'application/json'})
        return urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30)

    def test_a_question_goes_on_without_its_page(self):
        text = '一二三四五六七八九十' * 4
        self.ollama(answer=text, pace=.03)
        words = [{'role': 'user', 'content': 'x'}]
        with put_question(self.main, words, 'ollama:helper:test', key='first') as reply:
            while 'text' not in json.loads(reply.readline()):
                pass
        with self.listen('first') as reply:  # The screen was dark for a moment.
            parts = [json.loads(line) for line in reply.read().splitlines()]
        spoken = [p for p in parts if 'text' in p]
        self.assertEqual((spoken[0].get('anew'), ''.join(p['text'] for p in spoken), parts[-1]['done']), (True, text, 'stop'))
        self.assertFalse(any(p.get('anew') for p in spoken[1:]))
        # It is there for a page that comes much later, and for one that did not hear that its question had arrived.
        for again in (lambda: self.listen('first'), lambda: put_question(self.main, words, 'ollama:helper:test', key='first')):
            with again() as reply:
                parts = [json.loads(line) for line in reply.read().splitlines()]
            self.assertEqual(([p for p in parts if 'text' in p], parts[-1]['done']), ([{'text': text, 'anew': True}], 'stop'))
        self.assertEqual(self.counted()[0], 1, 'it was asked once')
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.listen('nobody')
        self.assertEqual(caught.exception.code, 404)
        # Stopped, also by a page that is not connected, and before the question has arrived.
        with put_question(self.main, words, 'ollama:helper:test', key='second') as reply:
            while 'text' not in json.loads(reply.readline()):
                pass
        for key in ('second', 'third'):
            with self.listen(key, stop=True) as reply:
                self.assertEqual(json.loads(reply.read()), {'stopped': True})
        self.assertEqual(self.lease()['state'], 'warm')
        with self.listen('second') as reply:
            parts = [json.loads(line) for line in reply.read().splitlines()]
        self.assertLess(len(''.join(p.get('text', '') for p in parts)), len(text))
        self.assertEqual(parts[-1], {'done': 'stopped'})
        with put_question(self.main, words, 'ollama:helper:test', key='third') as reply:
            self.assertEqual(json.loads(reply.read().splitlines()[-1]), {'done': 'stopped'})
        self.assertEqual(self.counted()[0], 2)

    def test_a_new_question_cuts_in(self):
        text, words, by = '一二三四五六七八九十' * 4, [{'role': 'user', 'content': 'x'}], 'ollama:helper:test'
        end = lambda key: [json.loads(line) for line in self.listen(key).read().splitlines()][-1]

        def cut_in(key, before, when, instead):
            """All that the page hears of the second question, which comes as soon as the first one is that far."""
            with put_question(self.main, words, by, key=before) as reply:
                while not when(json.loads(reply.readline())):
                    pass
                with put_question(self.main, words, by, key=key, instead=instead) as after:
                    return [json.loads(line) for line in after.read().splitlines()]
        # During the answer: it ends where it is, and the model stays for the new question. An id that nobody knows does no harm.
        self.ollama(answer=text, pace=.03)
        parts = cut_in('b', 'a', lambda p: 'text' in p, ['unheard of', 'a', 7])
        self.assertEqual((''.join(p.get('text', '') for p in parts), parts[-1]['done'], end('a')), (text, 'stop', {'done': 'stopped'}))
        self.assertEqual(self.counted(), (2, 1, 0))
        # While the model is loaded: that goes on, and the new question says so.
        self.main.call('/api/gpu-release', {})
        self.until(lambda: self.ollama()['unloads'] == 1)
        self.ollama(delay=1.5, pace=.01, unloads=0, loads=0, chats=0)
        began = time.monotonic()
        parts = cut_in('d', 'c', lambda p: p.get('state') == 'load', ['c'])
        self.assertLess(time.monotonic() - began, 6)
        self.assertIn('load', [p.get('state') for p in parts])
        self.assertEqual((''.join(p.get('text', '') for p in parts), parts[-1]['done'], end('c')), (text, 'stop', {'done': 'stopped'}))
        self.assertEqual(self.counted(), (2, 1, 0), 'it was loaded once')
        # A question that is stopped while it waits for that takes the one before along.
        self.main.call('/api/gpu-release', {})
        self.until(lambda: self.ollama()['unloads'] == 1)
        self.ollama(delay=20, unloads=0, loads=0, chats=0)
        first = put_question(self.main, words, by, key='e')
        self.until(lambda: self.ollama()['chats'] == 1)
        second = put_question(self.main, words, by, key='f', instead=['e'])
        json.loads(second.readline())
        with self.listen('f', stop=True) as reply:
            self.assertEqual(json.loads(reply.read()), {'stopped': True})
        for reply in (first, second):
            with reply:
                self.assertEqual(json.loads(reply.read().splitlines()[-1]), {'done': 'stopped'})
        self.until(lambda: self.lease()['state'] == 'free', 5)
        self.assertEqual(self.counted(), (1, 1, 1))

    def test_a_model_that_ends_while_it_is_loaded_is_tried_once_more(self):
        self.ollama(falls=1)
        states, answer, end = self.ask()
        self.assertEqual((answer, end['done']), ('你好嗎', 'stop'))
        self.assertIn({'state': 'load', 'text': '第一次沒有載入成功，正在再試一次'}, states)
        self.ollama(falls=2)
        _, answer, end = self.ask()
        self.assertEqual((answer, end.get('detail'), self.ollama()['falls']), ('', 'llama runner process has terminated: exit status 2', 0))
        self.assertEqual((self.lease()['state'], self.ask()[1]), ('free', '你好嗎'))

    def test_a_check_of_a_picture_does_not_push_the_model_out(self):
        self.main.control(seen=[json.dumps({'points': [{'want': '狐狸', 'seen': '狐狸', 'verdict': 'yes'}]}, ensure_ascii=False)])
        first = self.main.submit(prompt='一隻狐狸', follow='builtin')
        self.main.wait(first)
        self.assertEqual(self.ask()[1], '你好嗎')
        time.sleep(2.5)  # The check starts a second and a half after the last work.
        self.assertEqual(self.main.call('/api/jobs')[1]['looking'], {'now': None, 'waiting': [first], 'failed': None})
        self.assertEqual((self.lease()['kept'], self.ask()[0][-1]), ('talk', {'state': 'read'}))
        self.assertEqual(self.counted(), (2, 1, 0))
        self.main.wait(self.main.submit())  # This one takes the card, and then the check is next.
        self.main.wait(first, where=lambda j: j['result'].get('followed'))
        # Somebody who asks for a check does not wait until the model has left by itself.
        self.assertEqual((self.ask()[1], self.lease()['kept']), ('你好嗎', 'talk'))
        unloads = self.ollama()['unloads']
        self.assertEqual(self.main.call('/api/compare', {'id': first})[0], 202)
        self.until(lambda: self.main.call('/api/jobs')[1]['looking'] is None, 8)
        self.assertEqual((self.ollama()['unloads'], self.lease().get('kept')), (unloads + 1, None))

    def test_the_stop_of_a_run_leaves_the_model_of_the_conversation(self):
        folder = self.main.folder / 'data/style-training'
        (folder / '我的').mkdir(parents=True, exist_ok=True)
        self.addCleanup((folder / 'stop').unlink, missing_ok=True)
        self.addCleanup((folder / 'run.json').unlink)
        (folder / 'run.json').write_text(json.dumps({'name': '我的', 'step': 'train', 'pid': os.getpid(), 'key': process_key(os.getpid()), 'ended': False, 'began': time.time(), 'done': 0, 'total': 0}), 'utf-8')
        self.ask()
        self.assertEqual(self.main.call('/api/training/' + urllib.parse.quote('我的') + '/stop', {})[0], 200)
        self.assertTrue((folder / 'stop').exists())
        self.assertEqual((self.lease().get('kept'), self.counted()), ('talk', (1, 1, 0)))

    def test_a_check_that_somebody_asked_for_follows_the_answer(self):
        self.main.control(seen=[json.dumps({'points': [{'want': '狐狸', 'seen': '狐狸', 'verdict': 'yes'}]}, ensure_ascii=False)])
        first, second = (self.main.submit(prompt='一隻狐狸') for _ in range(2))
        for jid in (first, second):
            self.main.wait(jid)
        looking = lambda: self.main.call('/api/jobs')[1]['looking']
        checked = lambda jid: self.main.wait(jid, seconds=9, where=lambda j: j['result'].get('followed'))

        def answering():
            talk = threading.Thread(target=self.ask)
            talk.start()
            self.until(lambda: self.lease().get('task') == 'talk')
            return talk
        # He asks for it while the model writes.
        self.ollama(answer='字' * 40, pace=.05)
        talk = answering()
        self.assertEqual(self.main.call('/api/compare', {'id': first})[0], 202)
        self.assertEqual(looking(), {'now': None, 'waiting': [first], 'failed': None})
        talk.join(20)
        checked(first)
        # It runs already when a question comes.
        self.main.control(steps_delay=.5)
        self.assertEqual(self.main.call('/api/compare', {'id': second})[0], 202)
        self.until(lambda: self.lease().get('task') == 'look')
        talk = answering()
        self.assertEqual(looking(), {'now': None, 'waiting': [second], 'failed': None})
        self.main.control(steps_delay=.01)
        talk.join(20)
        checked(second)

    def test_a_helper_is_not_late_because_of_an_answer(self):
        code = """
import asyncio, time
import noctq_board as board
ended = []
async def work():
    try:
        await asyncio.sleep(2.6)
        return 'answered'
    finally:
        ended.append(1)
async def main():
    for _ in range(2):
        try:
            print(await board.wait_assistant(work(), 1.2), end=' ')
        except asyncio.TimeoutError:
            print('late', end=' ')
        print(len(ended), board.assistant_task, end=' ')
        board.answering = lambda: False
asyncio.run(main())"""
        self.ollama(answer='字' * 400, pace=.05)
        with self.open() as reply:
            self.until(lambda: self.lease().get('task') == 'talk')
            self.assertEqual(self.main.run(code), 'answered 1 None late 2 None')
            reply.close()
        self.until(lambda: self.lease()['state'] == 'warm')

    def test_no_word_of_a_conversation_is_left_anywhere(self):
        word = 'Zwetschgenkuchen'
        self.ollama(answer=word)
        self.assertEqual(self.ask(word, messages=[{'role': 'user', 'content': word, 'images': [word]}])[1], word)
        for wrong in ({'error_line': f'cannot read {word}'}, {'answer': ''}, {'refuse': f'cannot read {word}'}):
            self.ollama(**wrong)
            self.assertEqual(self.ask(word)[2]['error'], self.ERROR)  # The page that asked also hears the words of the engine. No file does.
        for stream in (True, False):  # OpenCode sends the same kind of text.
            request = urllib.request.Request(self.address + '/ollama/v1/chat/completions', data=json.dumps({'model': 'helper:test', 'stream': stream, 'messages': [{'role': 'user', 'content': word}]}).encode(), headers={'Content-Type': 'application/json'})
            self.main.control(steps_delay=.35 if stream else .01)
            if stream:  # It hears a sign of life first, so the answer of Ollama comes too late to be the status.
                self.main.wait(self.main.submit(), ('running',), where=lambda j: j['step'] >= 1)
            try:
                with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30) as reply:
                    self.assertIn(word, reply.read().decode())
            except urllib.error.HTTPError as exc:
                self.assertIn(word, exc.read().decode())
        for messages in ([{'role': word, 'content': word}], [{'role': 'user', 'content': [word]}], [word]):
            with self.assertRaises(urllib.error.HTTPError) as caught:
                self.ask(messages=messages)
            self.assertNotIn(word, caught.exception.read().decode())
        self.until(lambda: self.lease()['state'] != 'busy')
        self.main.call('/api/gpu-release', {})
        looked = 0
        for path in self.main.folder.rglob('*'):
            if path.is_file():
                looked += 1
                self.assertNotIn(word.encode(), path.read_bytes(), path)
        self.assertGreater(looked, 3)
        self.main.board.log.seek(0)
        output = self.main.board.log.read().decode(errors='replace')
        self.assertNotIn(word, output)
        self.assertIn('A question on the page was not answered: RuntimeError', output)
        self.assertIn('A question from another program was not answered: status 400', output)

    def test_only_the_page_itself_can_ask(self):
        for headers in ({'Origin': 'http://example.com'}, {'Origin': ''}, {'X-NoctQ-Board': ''}):
            with self.assertRaises(urllib.error.HTTPError) as caught:
                self.open(**headers)
            self.assertEqual(caught.exception.code, 403)
        code, told = self.main.call('/api/talk')  # A look at the rules asks no model.
        self.assertEqual((code, self.counted()), (200, (0, 0, 0)))
        self.assertTrue(told['rules'])
        talk = lambda **b: self.main.call('/api/talk', b)
        one = [{'role': 'user', 'content': 'x'}]
        for b in ({}, {'model': 'ollama'}, {'model': 'ollama', 'messages': []}, *({'model': 'ollama', 'messages': [{**one[0], 'images': [i]}]} for i in (3, {}, {'id': '../x', 'of': 'result', 'tag': '1', 'area': 9}, {'id': '0' * 32, 'of': 'mask', 'tag': '1', 'area': 9}, {'id': '0' * 32, 'of': 'result', 'tag': '1', 'area': 0}, {'id': '0' * 32, 'of': 'result', 'tag': 1, 'area': 9})), {'model': 'ollama', 'messages': [{'role': 'system', 'content': 'x'}]},
                  {'model': 'builtin', 'messages': one}, {'model': ['ollama'], 'messages': one}, {'model': 'ollama:nobody:1b', 'messages': one}):
            code, told = talk(**b)
            self.assertEqual((code, set(told)), (400, {'error'}), b)
            self.assertRegex(told['error'], '^[^a-z]*(Ollama[^a-z]*)?。$')
        self.assertEqual(self.counted(), (0, 0, 0))

    def test_another_ollama_is_named_and_gives_the_card_back(self):
        look = lambda: self.main.call('/api/gpu-status')[1]['outside']
        self.ask()
        self.outside(loaded=True, vram=900 * 2**20, unloads=0)
        time.sleep(2.1)  # The numbers are up to two seconds old.
        self.assertIsNone(look(), 'too small to be in the way')
        self.outside(vram=9 * 2**30)
        self.until(look)
        self.assertEqual(look(), {'model': 'theirs:70b', 'mib': 9216})
        self.assertEqual(self.main.call('/api/gpu-release', {'outside': True}), (200, {'released': True}))
        self.assertIsNone(look(), 'at once')
        self.assertEqual((self.main.control('other_ollama_url')['unloads'], self.counted(), self.lease()['kept']), (1, (1, 1, 0), 'talk'), 'and ours stays')
        self.assertEqual(self.main.call('/api/gpu-release', {'outside': 'yes'})[1]['lease']['state'], 'free', 'without a clear word it is the old request')
        self.app.kill()
        try:
            self.assertEqual(self.main.call('/api/gpu-release', {'outside': True}), (200, {'released': True}))
            started = time.monotonic()
            self.assertIsNone(look())
            self.assertLess(time.monotonic() - started, 1.5, 'a closed port costs no time')
        finally:
            self.app.start()


if __name__ == '__main__':
    unittest.main()
