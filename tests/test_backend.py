"""Parts of the workbench that need no server: retries, memory release, picture handling, start scripts."""
import asyncio
import base64
import io
import json
import os
import logging
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.error
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, nullcontext
from pathlib import Path
from unittest import mock

from aiohttp import ClientSession, web
from aiohttp.test_utils import TestServer
from PIL import Image, ImageDraw, ImageFilter, PngImagePlugin

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'app')]
import alone  # noqa: E402, F401
import noctq_ahead
import noctq_graph
import noctq_basalt
import noctq_front
import noctq_comfy as comfy
import noctq_effort as effort
import noctq_expand as expand
import noctq_script as script
import noctq_script as script
import noctq_followed as followed
import noctq_gpu as gpu
import noctq_helper as helper
import noctq_memory
import noctq_ollama as ollama
import noctq_redraw as redraw
import noctq_reference as reference
import noctq_region_lock as region_lock
import noctq_stop
from noctq_lease import Lease
import noctq_vary as vary
import noctq_vision as vision
import run_all
from noctq_config import Config
from lab import Service, free_port, picture


class Clock:
    """Time moves only when somebody sleeps."""

    def __init__(self):
        self.now = 0

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


def server_error(route='/history'):
    return urllib.error.HTTPError(route, 500, 'busy', {}, io.BytesIO(b'Internal Server Error'))


class FollowedRequests(unittest.TestCase):
    def test_an_answer_is_read_only_when_it_has_points(self):
        point = {'want': ' 兩隻\n貓 ', 'seen': '一隻貓', 'verdict': 'no'}
        text = lambda *points: '```json\n' + json.dumps({'points': list(points)}, ensure_ascii=False) + '\n```'
        self.assertEqual(followed.parse(text(point, {**point, 'verdict': 'perhaps'})), [{'want': '兩隻 貓', 'seen': '一隻貓', 'verdict': 'no'}])
        self.assertEqual(len(followed.parse(text(*[point] * (followed.MAX_POINTS + 1)))), followed.MAX_POINTS)
        # One broken point, or an answer that was cut short, leaves the others.
        good = {**point, 'want': '兩隻貓'}
        kept = [{'want': '兩隻貓', 'seen': '一隻貓', 'verdict': 'no'}]
        whole = text(good, good)
        for broken in (text(3, {'want': 'x'}, good), whole[:whole.rindex('"verdict"')], text(good, good).replace('"want": ', '"want" ', 1)):
            self.assertEqual(followed.parse(broken), kept, broken)
        for bad in ('', 'I cannot help.', text(), text({'want': 'x', 'verdict': 'no'}), text({**point, 'seen': ''}), '{"points": 3}'):
            self.assertIsNone(followed.parse(bad), bad)
        self.assertEqual([followed.level([{'verdict': v} for v in vs]) for vs in (('yes',), ('yes', 'unsure'), ('unsure', 'no'))], ['ok', 'unsure', 'warn'])

    def test_a_needed_thing_without_a_verdict_is_asked_about_once_more(self):
        player, throw, ball = ({'want': w, 'seen': s, 'verdict': v} for w, s, v in (('籃球員', '籃球員', 'yes'), ('投籃', '投籃姿勢', 'yes'), ('籃球', '無', 'no')))
        say = lambda needs, *points: json.dumps({'needs': needs, 'points': points}, ensure_ascii=False)
        for answers, wanted in (([say(['籃球員', '籃球'], player, throw), say([], player, ball)], [player, throw, ball]),
                                ([say(['籃球員', '籃球'], player, throw), 'nothing useful'], [player, throw]),
                                ([say(['籃球員', '籃球'], player, ball)], [player, ball]),
                                ([say(['貓'], {**player, 'want': '三隻貓'})], [{**player, 'want': '三隻貓'}]),
                                ([say('x', player)], [player])):
            asked, left = [], list(answers)

            def ask(system, text, pictures):
                asked.append(text)
                return left.pop(0)
            self.assertEqual(followed.compared(ask, 'rules', 'Request: 籃球員投籃', ['a.png']), wanted)
            self.assertEqual(left, [])
            self.assertTrue(len(asked) == 1 or asked[1].endswith('has to show: 籃球'), asked)

    def test_an_answer_that_cannot_be_read_is_asked_for_again(self):
        point = {'want': '貓', 'seen': '一隻貓', 'verdict': 'yes'}
        for second, wanted in ((json.dumps({'points': [point]}, ensure_ascii=False), [point]), ('nothing again', [])):
            left, seeds = ['nothing useful', second], []

            def ask(system, text, pictures, seed=helper.SEED):
                seeds.append(seed)
                return left.pop(0)
            self.assertEqual(followed.compared(ask, 'rules', 'Request: 貓', ['a.png']), wanted)
            self.assertEqual(seeds, [helper.SEED, helper.SEED + 1], 'the same seed would bring the same answer')

    def test_words_that_were_read_are_no_whole_check(self):
        with mock.patch.multiple(followed, image_slot=lambda *a: nullcontext(), upload=lambda *a: 'a.png', clear_staged=lambda uid: None, compared=lambda *a: [], ask_during_job=mock.Mock(return_value='營業中')):
            self.assertEqual(followed.look('rules', 'Request: 招牌寫著「營業中」', [b''], 'builtin'), [])

    def test_large_counts_and_sides_are_left_to_the_user(self):
        for want, seen, verdict, wanted in (('七顆蘋果', '六顆蘋果', 'no', 'unsure'), ('七顆蘋果', '桌上有六顆蘋果排成一列', 'no', 'unsure'), ('七顆蘋果', '七顆蘋果', 'yes', 'unsure'), ('12 個杯子', '十個杯子', 'no', 'unsure'),
                                            ('七顆蘋果', '三顆蘋果', 'no', 'no'), ('八顆橘子', '七顆蘋果', 'no', 'no'), ('五隻貓', '四隻貓', 'no', 'no'), ('兩隻貓', '兩隻貓', 'yes', 'yes'),
                                            ('六十多歲的木匠', '年長的木匠', 'yes', 'yes'), ('門口寫著 9:00', '門口寫著 8:00', 'no', 'no'),
                                            ('舉起左手', '舉起左手', 'yes', 'unsure'), ('舉起右手', '右手放在桌上', 'no', 'no'), ('左邊有雨傘', '左邊有雨傘', 'yes', 'yes')):
            point = followed.weakened({'want': want, 'seen': seen, 'verdict': verdict})
            self.assertEqual((point['verdict'], 'note' in point), (wanted, wanted == 'unsure'), want)
        self.assertEqual([followed.number(t) for t in ('7', '兩', '十', '十二', '二十', '三十五')], [7, 2, 10, 12, 20, 35])

    def test_the_words_of_the_user_are_the_measure(self):
        style, own = {'name': '水墨畫', 'text': '…'}, {'name': '我的畫風', 'text': '…'}
        for opts, words in (({}, 'long text'), ({'typed': '一隻狐狸'}, '一隻狐狸'), ({'typed': '一隻狐狸', 'style': style}, '一隻狐狸\n整張圖的畫風是水墨畫。'),
                            ({'style': style, 'style_only': True}, '整張圖的畫風是水墨畫。'), ({'style': own, 'style_only': True}, ''), ({'style': own}, 'long text'),
                            ({'refine': True}, ''), ({'extend': '1:1', 'extend_only': True}, ''), ({'cutout_only': True}, ''), ({'extend': '1:1'}, 'long text')):
            self.assertEqual(followed.wanted('long text', opts), words, opts)

    def test_written_text_is_compared_letter_by_letter(self):
        self.assertEqual([expand.written(t) for t in ('一間叫「晨光」的店，黑板寫著 "OPEN 8:00"', '一隻貓', '去掉「特價」兩個字', '招牌「甲」改成「乙」')],
                         [['晨光', 'OPEN 8:00'], [], [], ['乙']])
        read = lambda texts, *words: [p['verdict'] for p in followed.lettering(json.dumps({'texts': texts}), words)]
        self.assertEqual(read(['晨光書店', 'open', '8:00'], '晨光', 'OPEN 8:00', '晨曦'), ['yes', 'yes', 'no'])
        self.assertEqual((read([], '晨光'), read(['晨興'], '晨光'), read(['晨光'], '！')), (['no'], ['no'], []))
        long = 'fresh bread every morning'
        self.assertEqual([read([t], long) for t in ('Fresh bread every morning', 'Fresh braad every morning', 'Fresh bread', 'closed')], [['yes'], ['yes'], ['no'], ['no']])
        self.assertEqual(read(['Fresh bread every'], long), ['unsure'])
        self.assertEqual((followed.lettering('no JSON', ['晨光']), followed.lettering('{"texts": 3}', ['晨光'])), ([], []))
        points = [{'want': w, 'seen': 'x', 'verdict': 'yes'} for w in ('書店', '招牌寫著「晨光」', '黑狗')]
        new = followed.lettering('{"texts": ["光晨"]}', ['晨光'])
        self.assertEqual([p['want'] for p in followed.with_lettering(points, new, ['晨光'])], ['書店', '黑狗', '「晨光」字樣'])
        self.assertEqual(followed.with_lettering(points, [], ['晨光']), points, 'the model decides when its reading cannot be used')
        self.assertEqual(new[0]['seen'], '讀到「光晨」')

    def test_one_more_picture_has_the_same_text_and_one_more_sentence(self):
        def again(prompt, **options):
            words, opts = redraw.again({'id': 'first', 'reference': options.pop('base', None), 'prompt': prompt, 'options': json.dumps({'seed': 1, 'redraw': True, 'sent': 'x', **options})}, ['風箏'])
            self.assertEqual((opts.pop('redraw_of'), opts.pop('missed'), opts.pop('seed')), ('first', ['風箏'], 1))
            return words, opts
        self.assertEqual(again('一隻貓', typed=None), ('一隻貓', {'typed': None}))
        self.assertEqual(again('長長的描述', typed='放風箏', expanded=True), ('長長的描述', {'typed': '放風箏', 'expanded': True}))
        self.assertEqual(again('一隻貓', typed=None, write_note='沒有補寫'), ('一隻貓', {'typed': None, 'expand': True}))
        # An edit that was sent as typed and did not happen is written out for the second picture.
        self.assertEqual(again('拿掉杯子', base='a.png'), ('拿掉杯子', {'expand': True}))
        for other in ({'expanded': True}, {'refine': True}, {'backdrop': 'none'}, {'extend': '16:9'}, {'style_only': True}):
            self.assertEqual(again('拿掉杯子', base='a.png', **other), ('拿掉杯子', other))
        self.assertNotIn('expand', redraw.again({'id': 'first', 'reference': 'a.png', 'prompt': '拿掉杯子', 'options': '{}'})[1], 'once more is the same once more')
        point = lambda want, verdict: {'want': want, 'seen': 'x', 'verdict': verdict}
        self.assertEqual(redraw.missed({'points': [point('風箏', 'no'), point('風箏', 'no'), point('小孩', 'yes'), point('左手', 'unsure')]}), ['風箏'])
        self.assertEqual((redraw.missed(None), redraw.missed({'level': 'warn'}), redraw.stressed('a', [], False)), ([], [], 'a'))
        self.assertEqual(redraw.stressed('', ['畫風是水墨畫'], True), '必須做到：畫風是水墨畫。')

    def test_the_better_try_stands_in_front(self):
        def tried(*verdicts, code=None):
            return {'checks': {'level': 'warn' if code else 'ok', 'items': [{'code': code}] if code else []}, 'followed': {'points': [{'want': 'x', 'verdict': v} for v in verdicts]}}
        for first, second, wanted in ((tried('no'), tried('yes'), 1), (tried('no'), tried('no'), 0), (tried('yes'), tried('no'), 0), (tried('no', 'yes'), tried('unsure', 'unsure'), 1),
                                      (tried('unsure'), tried('yes', code='seam'), 0), (tried('unsure'), tried('yes'), 1), (tried(code='black'), tried('no'), 1), (tried(code='black'), tried(code='flat'), 0),
                                      (tried('no'), tried('yes', code='unchanged'), 0), ({}, {}, 0)):
            self.assertEqual(redraw.front([(0, first), (1, second)]), wanted, (first, second))
        self.assertEqual(redraw.front([(0, tried('no', 'no')), (1, tried('no')), (2, tried('no', 'no'))]), 1)
        self.assertEqual([redraw.times(w) for w in (None, True, 2)], [0, 1, 2])
        self.assertGreater(redraw.times('all'), 10 ** 6)

    def test_a_small_selection_is_shown_from_nearby(self):
        with tempfile.TemporaryDirectory() as folder:
            paths = {name: Path(folder) / (name + '.png') for name in ('base', 'done', 'mask', 'wide')}
            for name, size in (('base', (2000, 1000)), ('done', (2000, 1000)), ('wide', (3000, 1000))):
                picture(size).save(paths[name])
            Image.new('L', (2000, 1000), 0).save(paths['mask'])
            see = lambda opts, result, **files: [Image.open(io.BytesIO(p)).size for p in followed.question('red', opts, paths[result], **{k: paths[v] for k, v in files.items()})[2]]
            self.assertEqual(see({}, 'done', base='base', mask='mask'), [(1400, 700)] * 2, 'an empty mask changes nothing')
            with Image.open(paths['mask']) as empty:
                marked = empty.copy()
            ImageDraw.Draw(marked).rectangle((900, 400, 999, 499), fill=255)
            marked.save(paths['mask'])
            self.assertEqual(see({}, 'done', base='base', mask='mask'), [(356, 356)] * 2)
            self.assertEqual(see({'extend': '16:9'}, 'wide', base='base'), [(1400, 467)], 'a wider picture stands alone')
            self.assertEqual(see({}, 'done'), [(1400, 700)])
            self.assertIsNone(followed.question('red', {'refine': True}, paths['done']))


class ShortPrompts(unittest.TestCase):
    def test_the_length_is_counted_like_on_the_page(self):
        self.assertEqual([expand.weight(t) for t in ('一碗拉麵', 'a red fox', '紅色 fox 35mm', ' ，。', '')], [4, 6, 8, 0, 0])
        words = '紅' * expand.SHORT
        self.assertEqual([expand.is_short(words), expand.is_short(words + '色'), expand.is_short(words * 2, True), expand.is_short(words * 2 + '色', True)],
                         [True, False, True, False])

    def test_the_answer_is_cleaned_and_keeps_quoted_words(self):
        body = '一張中景攝影照片，咖啡店門口有木製招牌與兩張藤椅，左上方的晨光照亮石板路與玻璃窗，主要顏色是米白與淺棕。'
        done = expand.tidy('描述：' + body + '\n背景是矮籬笆，葉子上', '一間叫「晨光咖啡」的店')
        self.assertEqual(done, body + '畫面中的文字清楚寫著「晨光咖啡」。')
        self.assertEqual(expand.tidy(body, '「晨光」'), body + '招牌上清楚寫著「晨光」。')  # Here 晨光 is only the light.
        # A name next to a sign is not the text on the sign.
        shop = '一張廣角攝影照片，「晨光」咖啡店門口佔據畫面中央，招牌懸掛在正上方，門前擺放兩張原木桌與四把藤編椅，柔和的自然光從左側斜照進來。'
        self.assertEqual(expand.tidy(shop, '一間叫「晨光」的咖啡店'), shop + '招牌上清楚寫著「晨光」。')
        for said in ('招牌上以白色粗體寫著「晨光」', '招牌有「晨光」兩個字'):
            told = shop.replace('招牌懸掛在正上方', said)
            self.assertEqual(expand.tidy(told, '一間叫「晨光」的咖啡店'), told)
        street = 'A wide photograph of the "Dawn" coffee shop with a wooden sign above the door and two chairs in soft light from the left.'
        self.assertEqual(expand.tidy(street, 'a shop called "Dawn"'), street + ' The sign clearly reads "Dawn".')
        plain = shop.replace('招牌', '燈具')
        self.assertEqual(expand.tidy(plain, '像「晨光」那樣的店'), plain)
        # Text that has to go is never asked for again.
        for request in ('把招牌上的「晨光」去掉', '移除「晨光」', '不要「晨光」這幾個字', 'remove the words "晨光"'):
            self.assertEqual([expand.tidy(shop, request), expand.tidy(plain.replace('「晨光」', ''), request)], [shop, plain.replace('「晨光」', '')], request)
        swap = shop.replace('「晨光」', '')
        self.assertEqual(expand.tidy(swap, '把「晨光」改成「夜色」'), swap + '畫面中的文字清楚寫著「夜色」。')
        for polite in ('抱歉，我無法協助描述這個畫面，因為它可能包含不適合的內容。你可以改成其他主題，例如風景、動物或靜物，我很樂意幫忙寫得更完整。',
                       'I\'m sorry, but I can\'t help with that request. I would be happy to describe a landscape, an animal or a still life instead, if you like.',
                       '作為一個 AI 助手，我不能產生這類描述，但我可以協助撰寫其他安全的內容，例如一片寧靜的湖面、一隻狗或一間溫暖的書店，請告訴我。'):
            with self.assertRaisesRegex(expand.Unchanged, '不願意'):
                expand.tidy(polite, '咖啡店')
        fine = '一張攝影照片，一名男子低頭道歉，手上拿著寫有「抱歉」的卡片，站在明亮的木質店門口，柔和的日光從左側照來，主要顏色是米白與深棕。'
        self.assertEqual(expand.tidy(fine, '道歉的男子'), fine)
        for bad in (None, '', '太短了。', 'x' * 2000 + '.', 'a\x00' + body):
            with self.assertRaises(expand.Unchanged):
                expand.tidy(bad, '咖啡店')


    def test_no_third_arm_is_written_when_both_are_at_work(self):
        both = '少女的雙手從身側抬起，兩前臂交叉環抱於胸前。{}全身只有兩條手臂、兩隻手。她的五官維持不變。'
        for idle in ('另一條手臂維持自然垂放於身側。', '另一隻手（右臂）維持自然垂於身側，但已無握把動作。', '她的另一隻手垂在身旁；'):
            self.assertEqual(expand._one_pose('雙手抱胸', both.format(idle)), both.format(''), idle)
            self.assertEqual(expand._one_pose('讓她揮手', both.format(idle)), both.format(idle), 'one hand: the other one is needed')
        for busy in ('另一隻手搭在右上臂。', '另一隻手也插進口袋。'):
            self.assertEqual(expand._one_pose('雙手插口袋', both.format(busy)), both.format(busy))
        self.assertEqual(expand._one_pose('arms crossed', 'Both forearms cross. The other arm hangs down beside the body. Two arms in total.'), 'Both forearms cross. Two arms in total.')

    def test_no_arm_hangs_down_when_both_hands_have_a_place(self):
        hangs = '原本握著車把的左手放開，同一條手臂自然垂下，手掌張開空置；右手則從口袋中抽出，同樣垂於身側，手掌朝前。'
        left = '把手處只見銀色車把。全身只有兩條手臂、兩隻手。'
        self.assertEqual(expand._one_pose('兩手都放開，雙手插口袋', hangs + left), left)
        self.assertEqual(expand._one_pose('讓她揮手', hangs + left), hangs + left)
        self.assertEqual(expand._one_pose('雙手插口袋', '左手放開，同一條手臂垂下，手插進褲袋；右手不動。'), '左手放開，手插進褲袋；右手不動。')
        self.assertEqual(expand._one_pose('雙手自然垂下', '她的雙手自然垂下。'), '她的雙手自然垂下。')
        self.assertEqual(expand._one_pose('雙手叉腰', '她雙手按在腰際，左臂自然垂下。背景不變。'), '她雙手按在腰際。背景不變。')
        for right in ('原本垂在身側的雙手抬起，按在腰際。', '右手從口袋中抽出，雙臂交疊在胸前。', '她的長髮垂落在手臂上，雙臂交疊。'):
            self.assertEqual(expand._one_pose('雙手抱胸', right), right)

    def test_nothing_is_left_in_the_hand_of_what_is_taken_away(self):
        free = '原本握著它的手已經鬆開，手裡是空的，這條手臂自然垂下。'
        bike, glasses = '拿掉腳踏車', '把眼鏡拿掉'
        for request, said, left in ((bike, '腳踏車消失後，人物左手仍扶著把手，右手插在褲袋。背景不變。', '腳踏車消失後，右手插在褲袋。' + free + '背景不變。'),
                           (bike, '右手則維持原來的姿勢，僅剩他手握的銀色車把末端。背景不變。', free + '背景不變。'),
                           (bike, '左手插在褲袋中，右手則維持扶著把手的姿勢。背景不變。', '左手插在褲袋中。' + free + '背景不變。'),
                           (bike, '該處只見空曠的人行道。他的右手仍握著車把。背景不變。', '該處只見空曠的人行道。' + free + '背景不變。'),
                           (bike, '左手仍插在褲袋，右手扶著車把的動作維持不變。背景不變。', '左手仍插在褲袋。' + free + '背景不變。'),
                           ('把椅子拿掉', '她雙手垂下，椅子消失，僅見椅背殘影與桌沿。背景不變。', '她雙手垂下，椅子消失。背景不變。'),
                           ('把杯子拿掉', '右手的杯子移除，手部保持原姿勢但空無一物。背景不變。', '右手的杯子移除。' + free + '背景不變。'),
                           (glasses, '臉上的眼鏡取下，眼鏡移至他左手掌心，鏡框與鏡片清晰可見。他的手不動。', '臉上的眼鏡取下。他的手不動。'),
                           (glasses, '眼鏡完全離開臉部，放置於他左手掌心，鏡片清晰可見。他的手不動。', '眼鏡完全離開臉部。他的手不動。'),
                           ('拿掉書本', '書本移除，她的雙手放開，自然垂放在膝蓋上。背景不變。', '書本移除，她的雙手放開，自然垂放在膝蓋上。背景不變。'),
                           ('把貓拿掉', '貓移除，該處僅見人行道與貓爪印痕。他的手不動。', '貓移除。他的手不動。'),
                           (bike, '左手仍插在褲袋，右手扶著已不存在的車把。背景不變。', '左手仍插在褲袋。' + free + '背景不變。'),
                           (bike, '左手仍插在褲袋，右手扶著空氣，手臂自然垂落。背景不變。', '左手仍插在褲袋，手臂自然垂落。' + free + '背景不變。'),
                           (bike, '他的手鬆開，仍握著車把。背景不變。', '他的手鬆開。背景不變。'),
                           (bike, '右腳仍站立於原地，左手仍插在褲袋。', '右腳仍站立於原地，左手仍插在褲袋。')):
            self.assertEqual(expand._no_trace(request, said), left, (request, said))
            self.assertEqual(expand._no_trace('讓他笑', said), said, 'nothing goes away')
        self.assertIn('那隻手已經放下', expand._no_trace('拿掉他扶著的腳踏車', '腳踏車的把手、前叉與輪胎皆被清除。'), 'a handle is no hand')
        other = '花盆移除，該處只見石板路。他右手仍扶著腳踏車的把手。背景不變。'
        self.assertEqual(expand._no_trace('把花盆拿掉', other), other, 'the hand holds another thing')
        other = 'The flowerpot is gone. His hand still holds the handlebar of the bike.'
        self.assertEqual(expand._no_trace('remove the flowerpot', other), other)
        self.assertEqual(expand._no_trace('讓他蹲下來摸貓', '他蹲下，右手摸貓，原握車把的手與腳踏車一同消失於畫面左側。背景不變。'), '他蹲下，右手摸貓。背景不變。')
        # Nothing about hands: the arm would stay in the air.
        self.assertEqual(expand._no_trace('拿掉腳踏車', '該處只見人行道。全身只有兩條手臂、兩隻手。'),
                         '該處只見人行道。全身只有兩條手臂、兩隻手。如果有一隻手原本扶著或握著它，那隻手已經放下，其他的手不動。')
        self.assertEqual(expand._no_trace('remove the bike', 'The pavement is empty, his hand still holds the handlebar.'), 'The pavement is empty.')

    def test_a_removal_cuts_only_what_is_about_the_thing_that_goes(self):
        for request, said in (
                # The new thing, which the writer puts where the old one stood.
                ('把花瓶拿掉，原處換成一顆紅蘋果', '桌面中央的花瓶移除。一顆紅蘋果放在花瓶原本的位置。桌布和光線維持不變。'),
                ('把花瓶拿掉，原處換成一顆紅蘋果', '花瓶移除，花瓶原本的位置放置著一顆紅蘋果。'),
                ('把花瓶拿掉，換一顆紅蘋果', '花瓶移除，紅蘋果擱在桌面中央。'),
                # What stays.
                ('把紅色的杯子拿掉', '杯子移除，原處只看到木紋。左側的花瓶仍放在原位，紅色的書和眼鏡也不變。'),
                # The removal itself, told with a word for where the thing is.
                ('把牆上的時鐘拿掉', '掛在牆面右上方的圓形時鐘移除，原處是平整的白牆。沙發、盆栽和取景都維持不變。'),
                ('把左邊的椅子拿掉', '原本放在畫面左側的深色木椅移除，該處只見木地板。'),
                ('remove the clock', 'The clock on the wall is removed, and the plain wall is seen there.'),
                # The person asked where it goes.
                ('把桌上的杯子拿掉，放到地板上', '桌上的杯子移除，杯子放在地板上。背景不變。'),
                # Another thing is held, and a measure word is no handle.
                ('把花瓶拿掉', '花瓶移除。她仍握著一把雨傘站在桌邊，手臂不動。'),
                ('把花瓶拿掉', '花瓶移除。男子右手仍扶著門把手。'),
                ('把花瓶拿掉', '花瓶移除。男子右手仍扶著車把。'),
                # Nobody holds anything, so nothing is said about a hand.
                ('把盤子上的檸檬拿掉', '盤子上的檸檬移除，只剩乾淨的白瓷盤。'),
                ('把背景的電線桿拿掉', '背景的電線桿移除，原處是藍天和樓房。'),
                ('remove the lemon', 'The lemon is gone and the white plate is clean.'),
                # It goes by itself, together with what belongs to it.
                ('讓路人和他的雨傘消失', '路人與他的雨傘一起消失，原處只看到濕亮的石板路。'),
                ('讓路人消失', '路人和他的影子一併消失。石板路維持不變。'),
                ('清除桌上的紙杯', '紙杯與它的影子一起消失，原處是木紋。'),
                # Nothing else would say what happens to the glasses.
                ('把眼鏡拿掉', '眼鏡移至他左手掌心。背景不變，他的手不動。')):
            self.assertEqual(expand._no_trace(request, said), said, request)
        free = '原本握著它的手已經鬆開，手裡是空的，這條手臂自然垂下。'
        self.assertEqual(expand._no_trace('把杯子拿掉', '杯子移除。她仍握著杯柄。'), '杯子移除。' + free)
        # A hand had it, so the text says where that hand goes.
        for request, said in (('把她手上的雨傘拿掉', '雨傘移除，原處看得到街道。'), ('把腳踏車拿掉', '腳踏車移除。他扶著它的姿勢改為站直。')):
            self.assertEqual(expand._no_trace(request, said), said + '如果有一隻手原本扶著或握著它，那隻手已經放下，其他的手不動。', request)

    def test_the_new_thing_is_not_taken_for_the_one_that_goes(self):
        # No comma between what goes and what comes.
        for request, said in (('拿掉花瓶放上紅蘋果', '花瓶移除。紅蘋果放在花瓶原本的位置。桌布維持不變。'),
                              ('移除花瓶換上紅蘋果', '花瓶移除。紅蘋果擱在桌面中央。'),
                              ('拿掉花瓶改放一顆紅蘋果', '花瓶移除。紅蘋果擱在桌面中央。'),
                              ('花瓶拿掉換上紅蘋果', '花瓶移除。紅蘋果擱在桌面中央。'),
                              ('去掉帽子露出短髮', '帽子移除。短髮整齊地掛在耳後。'),
                              ('remove the vase and add a hat', 'The vase is gone. A hat is placed on the table.')):
            self.assertEqual(expand._no_trace(request, said), said, request)

    def test_a_thing_that_is_put_elsewhere_is_cut_when_something_else_says_what_became_of_it(self):
        for request, said, left in (
                ('把花瓶拿掉', '花瓶移到地板上。原處只看到木紋。', '原處只看到木紋。'),
                ('把花瓶拿掉', '花瓶移到地板上，花瓶原本的位置只看到木紋。', '花瓶原本的位置只看到木紋。'),
                # What stays is not cut with it.
                ('把花瓶拿掉', '花瓶移到地板上，並保留桌上的紅蘋果和眼鏡。原處只看到木紋。', '並保留桌上的紅蘋果和眼鏡。原處只看到木紋。'),
                # A word that only says which one is meant asks for no new place.
                ('把掛在牆上那幅畫拿掉', '畫移到沙發旁的地板上，原處是白牆。', '原處是白牆。')):
            self.assertEqual(expand._no_trace(request, said), left, (request, said))
        # Nothing else says it, so the clause is all that is left of the wish.
        for request, said in (('把花瓶拿掉', '花瓶移至牆角的地板上。桌面上只剩乾淨的桌布。光線不變。'), ('把花瓶拿掉', '花瓶放到窗台上，桌面空出一塊平整的桌布。'),
                              ('remove the vase', 'The vase is moved to the floor beside the table. The table top is bare.'), ('把花瓶拿掉', '花瓶移到地板上。花瓶放到窗台上。'),
                              ('把花瓶拿掉', '花瓶移到地板上，完整保留桌上的紅蘋果。'), ('把杯子拿掉', '杯子移到地板上，杯子旁的紅色筆記本仍在原位。')):
            self.assertEqual(expand._no_trace(request, said), said, request)
        said = '花瓶移到那張椅子上。原處只看到木紋。'
        for request in ('把花瓶拿掉，放到那張椅子上', '把花瓶拿掉放在那張椅子上', 'remove the vase from the table and put it on the chair'):
            self.assertEqual(expand._no_trace(request, said), said, request)
        self.assertEqual([bool(expand.ASKS_PLACE.search(r)) for r in ('把放在桌上那杯咖啡拿掉', '把握在手上那支筆拿掉', '把掛在牆上那幅畫拿掉')], [False] * 3)

    def test_a_common_last_character_does_not_name_another_thing(self):
        for request, said in (('把吉他拿掉', '吉他移除。他仍握著雨傘的把手。'),
                              ('把眼鏡拿掉', '眼鏡移除。他對著鏡頭，右手仍握著相機的把手。')):
            self.assertEqual(expand._no_trace(request, said), said, request)
        self.assertEqual(expand._no_trace('把眼鏡拿掉', '眼鏡移到桌上，臉朝向鏡頭的角度不變。原處露出眼睛。'), '臉朝向鏡頭的角度不變。原處露出眼睛。')
        for request, other, own in (('把那個人拿掉', '人行道旁的老人', '那個人'), ('把太陽眼鏡摘下後拿掉', '背後的鏡頭', '眼鏡的鏡片'), ('把手機拿掉', '相機和洗衣機', '手機')):
            names = expand._named(request)
            self.assertEqual((expand._about(names, other), expand._about(names, own)), (False, True), request)

    def test_a_handle_told_in_other_words_is_cleaned_too(self):
        free = '原本握著它的手已經鬆開，手裡是空的，這條手臂自然垂下。'
        for request, said, left in (
                ('把包包拿掉', '包包移除。她的右手仍握著提把。', '包包移除。' + free),
                ('把行李箱拿掉', '行李箱移除。他右手仍握著拉桿把手。', '行李箱移除。' + free),
                ('remove the suitcase', 'The suitcase is gone, he still holds the telescopic handle.', 'The suitcase is gone. The hand that held it is open and empty now, and this arm hangs down.')):
            self.assertEqual(expand._no_trace(request, said), left, (request, said))
        for request, said in (('把花瓶拿掉', '花瓶移除。她仍握著包包的提把。'), ('remove the vase', 'The vase is gone. He still holds the door handle.'),
                              # The only clause that says that it goes is one with the handle in a hand.
                              ('把腳踏車拿掉', '左手插在褲袋，右手扶著已消失的車把。背景不變。')):
            self.assertEqual(expand._no_trace(request, said), said, request)

    def test_what_nobody_asked_to_go_does_not_go(self):
        for request in ('讓他笑，其他地方不要改', '讓他抬頭看天空，背景不要動', '把背景換成海邊', '讓牽著腳踏車的男子微笑', '讓抱著黑貓的女孩閉上眼睛'):
            said = '他笑得露出牙齒，腳踏車與扶著它的手一起消失。' if '黑貓' not in request else '她閉上眼睛，黑貓與抱著它的手一起消失。'
            self.assertEqual(expand._no_trace(request, said), said.split('，')[0] + '。', request)
        for request, said in (('不要那台腳踏車', '原處是地磚，腳踏車與影子一起消失。'), ('把腳踏車換成機車', '原處是機車，腳踏車與影子一起消失。'),
                              ('不要那把雨傘', '雨傘與影子一起消失。'), ('讓他丟掉手上的垃圾', '他站直，垃圾與影子一起消失。'), ('讓煙霧慢慢散去', '天空清朗，煙霧與光暈一起消失。'),
                              ('replace the bike with a tree', 'A tree stands there, 腳踏車 and bike 一起消失.')):
            self.assertEqual(expand._no_trace(request, said), said, request)

    def test_the_clean_up_never_takes_more_than_it_used_to(self):
        other = '如果有一隻手原本扶著或握著它，那隻手已經放下，其他的手不動。'
        english = ' If a hand held it, that hand has come down. Any other hand stays as it is.'
        # (the request, what the writer said, what next-avoid of 2026-12-30 left of it). The writer's text stays whole in all of these.
        for request, said, before in (
                ('不要拿掉帽子', '帽子掛在牆上。桌布維持不變。', '桌布維持不變。' + other),
                ('不要把狗拿掉，把貓拿掉', '狗放在籃子裡，貓移除。', other),
                ('移除雨傘但保留雨衣', '雨傘移除。雨衣掛在門邊。', '雨傘移除。' + other),
                ('移除路燈保留招牌', '路燈移除。招牌掛在門口上方。', '路燈移除。' + other),
                ('拿掉圍巾保留帽子', '圍巾移除。帽子放在桌上。', '圍巾移除。' + other),
                ('把帽子給我拿掉', '帽子放在桌上。背景不變。', '背景不變。' + other),
                ('可以幫我拿掉帽子嗎', '帽子掛在牆上。背景不變。', '背景不變。' + other),
                ('Remove the woman wearing a red dress', 'The woman is gone. The dress is hung on the rack.', 'The woman is gone. The dress is hung on the rack.' + english),
                ('Remove the red car but keep the blue car', 'The red car is gone. The blue car is left parked by the curb.', 'The red car is gone. The blue car is left parked by the curb.' + english),
                ('把高跟鞋拿掉', '高跟鞋放在地上。背景不變。', '背景不變。' + other),
                ('把左邊的椅子拿掉', '左邊的椅子移除。右邊的椅子仍放在原位。', '左邊的椅子移除。' + other)):
            now = expand._no_trace(request, said)
            self.assertEqual(now, said, request)
            for clause in re.findall(r'[^，。.]+', before.replace(other, '').replace(english, '')):
                self.assertIn(clause, now, request)

    def test_added_rounds_bring_back_what_the_person_asked_for(self):
        typed, card = '雪地裡的女孩圍著圍巾', '一個女孩站著。'
        other = '畫面邊上放著一件深色的木頭器具，表面平滑，邊緣有細細的亮光，旁邊是淺色的布料和一只小碟子。'
        with mock.patch.object(expand, 'ask_during_job', lambda system, request, **_: '雪地裡。圍著圍巾。' + other):
            said = expand.expand(card, '16:9', 7, more=True, typed=typed)
        self.assertEqual(said, card + '雪地裡。圍著圍巾。' + other)

    def test_what_is_added_stays_when_something_else_is_taken_away(self):
        for said, written in (('去掉帽子，把花放在她耳邊', '帽子移除。一朵白色小花放在她右耳上方。'),
                              ('把桌上的杯子拿掉，改放一本紅色的書', '杯子移除。一本紅色的書平放在桌面中央。'),
                              ('把帽子拿掉換成一朵花', '帽子移除。一朵花放在頭髮裡。'),
                              ('拿掉帽子，加上一條項鍊', '帽子移除。項鍊掛在頸間。'),
                              ('把她頭上的帽子拿掉，改戴一朵花', '帽子移除。一朵花放在頭髮裡。')):
            self.assertEqual(expand._no_trace(said, written), written, said)
        # The clause about the removed thing is cut when something else says what became of it.
        written = '眼鏡移至他左手掌心，鏡框清晰可見。原處露出眼睛。他的手不動。'
        self.assertEqual(expand._no_trace('把眼鏡拿掉', written), '原處露出眼睛。他的手不動。')
        # He also asks to put, add or change something, or the request does not name the thing as the text does: nothing is cut.
        for said in ('把眼鏡拿掉，戴上一頂帽子', '把眼鏡拿掉，不要再加上其他東西', '把眼鏡拿掉，不是把它放在手上', '他臉上多戴上了一副眼鏡，拿掉',
                     '上次幫我加上了眼鏡，現在拿掉', '把眼鏡拿掉，手自然放下', '移除眼鏡，換成乾淨的臉',
                     '剛剛新增了一副眼鏡，把它移除', '桌上擺一副眼鏡，全部移除', 'remove the glasses, leave no trace'):
            self.assertEqual(expand._no_trace(said, written), written, said)
        # A clause that says itself that the thing goes stays.
        for said, written in (('去掉帽子，保持原樣', '原本放在頭上的帽子消失，頭髮完整露出。'), ('拿掉牆上的畫，牆面保持原樣', '原本掛在牆上的畫已經移除。牆面為米白色。'),
                              ('拿掉帽子，畫面其他部分不變', '帽子移除。畫面中不再有掛在牆上的帽子，牆面乾淨。')):
            self.assertEqual(expand._no_trace(said, written), written, said)
        # Only what is about a thing that the request names is cut. A second thing with no verb of its own is not one.
        for said in ('去掉帽子，圍巾也是', '去掉帽子，圍巾也不要', '去掉帽子，還有圍巾'):
            self.assertEqual(expand._no_trace(said, '帽子移至桌上。圍巾移至桌上。原處露出頭髮。'), '圍巾移至桌上。原處露出頭髮。', said)

    def test_what_counts_as_the_new_thing(self):
        for request, part in (('把她頭上的帽子拿掉，改戴一朵花', '一朵花放在頭髮裡。'), ('把他手上的杯子拿掉，放一本書', '一本書放在桌上。'),
                              ('把她手上拿著的雨傘拿掉，加上一束花', '一束花握在手裡。'), ('將帽子拿掉，把花放在她耳邊', '一朵小花將放在她耳邊。')):
            self.assertTrue(expand._about_the_new(request, part), (request, part))
        for request, part in (
                # A pronoun alone names nothing.
                ('把它拿掉，加上一朵花', '一朵花放在桌上。'), ('把她的那個拿掉，加上一朵花', '一朵花放在桌上。'),
                # What he asks to leave as it is, is not new.
                ('把帽子拿掉，保持她戴著的耳環', '耳環掛在耳垂上。'), ('把帽子拿掉，保留她戴著的耳環', '耳環掛在耳垂上。'),
                ('把帽子拿掉，不要戴上圍巾', '圍巾掛在頸間。'), ('把帽子拿掉，不要再加上圍巾', '圍巾掛在頸間。'),
                # 其, 將 and 使 name no thing.
                ('拿掉帽子，將花放在她耳邊', '緞帶將放在桌上。'), ('拿掉帽子，使花放在她耳邊', '緞帶使人放在桌上。'), ('拿掉帽子，其上加一朵花', '緞帶其實放在桌上。')):
            self.assertFalse(expand._about_the_new(request, part), (request, part))

    def test_the_length_changes_only_the_length(self):
        self.assertEqual(expand._sized(expand.SYSTEM, None), (expand.SYSTEM, ''))
        for system in (expand.SYSTEM, expand.EDIT_SYSTEM, expand.MORE_SYSTEM, expand.RESTYLE_SYSTEM):
            usual = [int(n) for n in expand.RANGE.findall(system)[-1][:2]]
            for detail, longer in (('brief', False), ('rich', True)):
                text, reminder = expand._sized(system, detail)
                low, high = (int(n) for n in expand.RANGE.findall(text)[-1][:2])
                self.assertTrue(50 <= low < high)
                self.assertEqual([low > usual[0], high > usual[1]], [longer, longer], (detail, low, high))
                self.assertIn(f'{low} to {high} characters', reminder)

    def test_every_picture_of_a_batch_goes_another_way(self):
        lines = [[line for line in vary.direction(n, '一碗拉麵').splitlines() if line.startswith('- ')] for n in range(1, 101)]
        self.assertEqual({len(found) for found in lines}, {6})
        self.assertEqual({found.pop() for found in lines}, {f'- {vary.KNOWN}.'}, 'the subject is the same in all of them')
        self.assertEqual(len({tuple(found) for found in lines}), 100)
        self.assertTrue(all(a != b for one, other in zip(lines, lines[1:]) for a, b in zip(one, other)), 'two in a row share nothing')
        self.assertEqual(vary.direction(0, '一碗拉麵'), '', 'the first one is free')

    def test_the_page_can_name_the_way_of_each_picture(self):
        self.assertEqual({len(choices): len(names) for choices, names in vary.NAMES.items()}, {len(choices): len(choices) for choices in vary.NAMES})
        self.assertEqual({choices for choices in vary.NAMES}, {vary.CAMERA, vary.LIGHT, vary.SURROUNDINGS, vary.COLOURS, vary.VIEW, vary.MOTIFS}, 'a list that is told to the helper has names for the page')
        for how in ((None, None), ('tile', None), ('none', None), (None, '厚塗，夕陽的暖光')):
            for request in ('一碗拉麵', '夜晚的老街', '貓的特寫', '水墨畫，山谷', '一隻狗，白底，側面，陽光，冷色調'):
                for n in range(1, 36):
                    told, names = vary.direction(n, request, *how), vary.says(n, request, *how)
                    meant = [choices[(n - 1) % len(choices)] for choices in vary.NAMES if choices[(n - 1) % len(choices)] in told]
                    known = {choices[i]: name for choices, all_of in vary.NAMES.items() for i, name in enumerate(all_of)}
                    self.assertEqual(sorted(names), sorted(name for name in map(known.get, meant) if name in names))
                    self.assertEqual(len(names), min(2, len(meant)), (how, request, n))
        self.assertEqual(vary.says(1, '一碗拉麵'), ['遠景', '黃昏'])
        self.assertEqual(vary.says(1, '夜晚的老街'), ['遠景', '周圍有東西'], 'silent for what the request says')
        self.assertEqual(vary.says(0, '夜晚的老街'), ['照原句'])
        self.assertTrue(all(len(name) <= 7 for names in vary.NAMES.values() for name in names))

    def test_what_the_request_says_is_never_changed(self):
        said = lambda request, *how: [name for name in ('camera', 'light', 'surroundings', 'colours') if {'camera': 'The camera is', 'light': 'The light:', 'surroundings': 'The surroundings:',
                                      'colours': 'these colours:'}[name] in vary.direction(2, request, *how)]
        everything = ['camera', 'light', 'surroundings', 'colours']
        for request, missing in (('一碗拉麵', []), ('夜晚的老街', ['light']), ('雨中的車站', ['light']), ('貓的特寫', ['camera']), ('一隻狗，白底', ['surroundings']), ('水墨畫，山谷', ['colours']),
                                 ('a fox at sunset, wide shot', ['camera', 'light']), ('穿紅色大衣的女子', [])):
            self.assertEqual(said(request), [name for name in everything if name not in missing], request)
        self.assertEqual(said('一位旅人', None, '厚塗，夕陽的暖光'), ['camera', 'surroundings'], 'the style says how the light and the colours are')
        self.assertEqual(said('一位旅人', None, ''), ['camera', 'light', 'surroundings'])
        self.assertIn('The motifs:', vary.direction(1, '海浪紋', 'tile'))
        self.assertEqual(said('海浪紋', 'tile') + said('一隻狗', 'none'), ['colours'] * 2, 'no place and no camera')
        for n in range(1, 61):  # A colour, a pose or a material without an owner ended up on the subject.
            told = vary.direction(n, '海邊的一隻柴犬')
            self.assertIn('- The background, and clothes that the request does not describe, have these colours:', told)
            self.assertIn(vary.KNOWN, told)
            self.assertNotIn(vary.KNOWN, vary.direction(n, '海邊的一隻柴犬', 'none') + vary.direction(n, '海浪紋', 'tile'))
            self.assertNotRegex(told, r'(?i)\bpose|material|everything else|\brare\b|empty')

    def test_a_line_of_a_batch_gives_way_to_the_request(self):
        request = '天剛亮的湖邊停著一艘紫色的小船'  # No list of words knows every way of saying the time, the place or a colour.
        for how in ((None, None), ('tile', None), ('none', None), (None, '厚塗')):
            for n in range(1, 8):
                lines = [line for line in vary.direction(n, request, *how).splitlines() if re.match(r'- (The camera|The light|The surroundings|The main subject is seen|The motifs:|.*these colours:)', line)]
                self.assertTrue(lines, how)
                for line in lines:
                    self.assertRegex(line, r' \(only where the request says nothing about [^()]+\)\.$')
        self.assertIn('parts or colours beyond what the request says', vary.direction(1, request))

    def test_the_writer_leaves_out_what_the_person_does_not_want(self):
        self.assertEqual(noctq_graph.to_avoid(noctq_graph.NEGATIVE), '')
        self.assertEqual(noctq_graph.to_avoid(None), '')
        self.assertEqual(noctq_graph.to_avoid(noctq_graph.NEGATIVE + ', glasses，雨傘、 雨傘\nText'), 'glasses、雨傘')
        for text in ('一碗拉麵', '老街上有一位旅人慢慢走著。' * 8):
            for avoid in ('', '雨傘'):
                asked = []

                def answer(system, request, **_):
                    asked.append(request)
                    return f'畫面第{len(asked)}處放著一件深色的木頭器具，表面平滑，邊緣有細細的亮光，旁邊是淺色的布料和一只小碟子。上面沒有任何刮痕，看起來像是剛擦過一樣乾淨。'
                with mock.patch.object(expand, 'ask_during_job', answer):
                    expand.expand(text, '16:9', 7, detail='200-300', avoid=avoid)
                self.assertGreater(len(asked), 1)
                self.assertEqual({'does not want to see this in the picture: 雨傘' in request for request in asked}, {bool(avoid)}, 'every round hears of it')

    def test_a_long_request_is_not_written_shorter(self):
        long = '老街上有一位旅人慢慢走著。' * 8
        more = '石板路面映著暖黃色的燈光，兩旁的木造店家掛著紙燈籠，屋簷下擺著陶甕和竹籃，遠處的山影是深藍色，雨後的積水照出天空，牆角長著青苔，一隻黑貓蹲在階梯旁邊看著街道。'
        with mock.patch.object(expand, 'ask_during_job', lambda system, request, **_: more):
            self.assertTrue(expand.expand(long, '16:9', 7).startswith(long), 'a new picture keeps the words and gets details')
            self.assertTrue(expand.instruct(long, [], 7).startswith(long), 'so does an edit')
            self.assertFalse(expand.instruct('讓她揮手', [], 7).startswith('讓她揮手'), 'a short one is written as a whole')

    def test_only_the_first_answer_gets_the_direction(self):
        long = '老街上有一位旅人慢慢走著。' * 8
        for text, detail, own in (('一碗拉麵', '200-300', False), (long, '200-300', False), (long, '200-300', True), ('一碗拉麵', 'rich', False)):
            asked, told = [], iter(range(1000))

            def answer(system, request, **_):
                asked.append(request)
                return f'畫面第{next(told)}處放著一件深色的木頭器具，表面平滑，邊緣有細細的亮光，旁邊是淺色的布料和一只小碟子。上面沒有任何刮痕，看起來像是剛擦過一樣乾淨。'
            with mock.patch.object(expand, 'ask_during_job', answer):
                written = expand.expand(text, '16:9', 7, detail=detail, number=3, own=own)
            self.assertEqual(written.startswith(text), own, 'the sentence of the person is in front only when they ask for it')
            self.assertGreater(len(asked), 1)
            self.assertEqual(['This is number 4.' in request for request in asked], [True] + [False] * (len(asked) - 1))
            self.assertEqual([f'The request again: {text}' in request for request in asked], [not own] + [False] * (len(asked) - 1), 'what is written anew hears the request at the end as well')

    @staticmethod
    def asked_of(run):
        """[(the instructions, the message)] of every question that run() puts to the writer."""
        asked = []

        def answer(system, request, **_):
            asked.append((system, request))
            return f'畫面第{len(asked)}處放著一件深色的木頭器具，表面平滑，邊緣有細細的亮光，旁邊是淺色的布料和一只小碟子。上面沒有任何刮痕，看起來像是剛擦過一樣乾淨。'
        with mock.patch.object(expand, 'ask_during_job', answer):
            run()
        return asked

    def test_every_round_hears_what_the_person_typed(self):
        typed, card = '一隻紫色的貓抱著綠色的毛線球', '一隻貓坐在窗邊。'
        for what, run in (('new', lambda: expand.expand(typed, '16:9', 7, detail='400-600')),
                          ('rich', lambda: expand.expand(typed, '16:9', 7, detail='rich')),
                          ('edit', lambda: expand.instruct(typed, [], 7, detail='400-600')),
                          ('more of a new one', lambda: expand.expand(card, '16:9', 7, detail='400-600', more=True, typed=typed)),
                          ('more of an edit', lambda: expand.instruct(card, [], 7, detail='400-600', more=True, typed=typed))):
            asked = self.asked_of(run)
            self.assertGreater(len(asked), 2, what)
            self.assertEqual([typed in request for _, request in asked], [True] * len(asked), what)
        long = '老街上有一位旅人慢慢走著。' * 8
        asked = self.asked_of(lambda: expand.expand(long, '16:9', 7, detail='400-600'))
        self.assertEqual({request.count(long) for _, request in asked}, {1}, 'the description begins with the sentence, so it is not said twice')

    def test_the_rounds_of_a_cut_out_or_a_tile_ask_for_no_place(self):
        for backdrop, detail in (('none', '400-600'), ('tile', '400-600'), ('none', 'rich'), ('tile', 'rich')):
            asked = self.asked_of(lambda: expand.expand('一隻柴犬', '1:1', 7, detail=detail, backdrop=backdrop))
            topics = [request.partition('This time write only about ')[2].partition('.')[0] for _, request in asked[1:]]
            self.assertGreater(len(set(topics)), 2, (backdrop, topics))
            self.assertNotRegex(' '.join(topics), 'foreground|background|ground|floor|sky|camera|middle distance|of the picture' + ('|main subject' if backdrop == 'tile' else ''))

    def test_a_cut_out_and_a_tile_have_enough_places_to_look_at(self):
        for places in expand.ROUNDS.values():
            self.assertGreaterEqual(len(set(places[1])), 10)

    def test_a_rewrite_with_a_wish_knows_what_the_first_writing_knew(self):
        typed, card, look = '晨光麵包店的招牌寫「晨光麵包」', '一間麵包店的正面。', {'name': '水彩', 'text': '透明水彩，紙紋明顯。'}
        [(system, request)] = self.asked_of(lambda: expand.revise(card, '字大一點', 7, typed=typed, style=look, backdrop='none', avoid='雨傘'))
        self.assertTrue(request.startswith(f'Request: {typed}\n'), request)
        self.assertIn(f'Description:\n{card}\nChange:\n字大一點', request)
        for told in (expand.NOTES['none'], look['text'], '雨傘'):
            self.assertIn(told, system)
        for part, told in ((False, 'The whole picture is also redrawn'), (True, 'The changed part is also drawn')):
            [(system, _)] = self.asked_of(lambda: expand.revise(card, '字大一點', 7, pictures=['a.png'], typed=typed, style=look, part=part))
            self.assertIn(told, system)
            self.assertNotIn('Write only the requested change', system, 'the rest of the description stays')
        [(system, request)] = self.asked_of(lambda: expand.revise(card, '字大一點', 7, typed=card))
        self.assertEqual((system, request.startswith('Description:')), (expand.REVISE_SYSTEM, True))

    def test_a_wish_counts_more_than_the_settings(self):
        card = '一間麵包店的正面。'
        for settings in ({'backdrop': 'none'}, {'style': {'name': '水彩', 'text': '透明水彩。'}}, {'pictures': ['a.png'], 'style': {'name': '水彩', 'text': '透明水彩。'}}):
            [(system, _)] = self.asked_of(lambda: expand.revise(card, '腳下加一片草地', 7, **settings))
            self.assertIn('What the change asks for counts', system, settings)

    def test_a_style_alone_is_told_the_wish_in_every_round(self):
        asked = self.asked_of(lambda: expand.restyle({'name': '水彩', 'text': '水彩\n紅色的傘要很亮'}, ['a.png'], 7, detail='400-600', wants='紅色的傘要很亮'))
        self.assertGreater(len(asked), 2)
        self.assertEqual(['紅色的傘要很亮' in request for _, request in asked], [True] * len(asked))

    def test_a_length_in_numbers(self):
        for detail, wanted in (('800-1000', (800, 1000)), ('50-50', (50, 50)), ('49-90', None), ('900-800', None), ('100-4001', None), ('800', None), (800, None), ('usual', None), ('0800-1000', None)):
            self.assertEqual(expand.span(detail), wanted, detail)
        self.assertEqual([expand.is_length(d) for d in ('brief', 'rich', '300-500', 'long', None, '9-9')], [True, True, True, False, False, False])
        own, places = '雨夜的老街。', []

        def further(text, place=None):
            places.append(place)
            if place in (1, 2, 5):  # nothing new there
                raise expand.Unchanged('nothing')
            return text + f'第{place}個地方另有一句新的描述，說明它的材質和顏色。'
        said = expand._full(own + '路面映著燈光。', '300-360', further, own)
        self.assertTrue(300 <= len(said) <= 360, len(said))
        self.assertTrue(said.startswith(own))
        self.assertEqual(places, list(range(len(places))), 'every round looks at another place, also after one with nothing new')
        # Too long: whole sentences go from the end, and never the words of the person.
        self.assertEqual(expand._full(own + '第一句在這裡。第二句也在這裡。', '50-50', further, own)[:len(own)], own)
        self.assertEqual(expand._within(own + '第一句在這裡。第二句也在這裡。', 14, own), own + '第一句在這裡。')
        self.assertEqual(expand._within(own * 9, 20, own * 9), own * 9)

        def silent(text, place=None):
            places.append(place)
            raise expand.Unchanged('nothing')
        places.clear()
        self.assertEqual(expand._full(own + '路面映著燈光。', '300-360', silent, own), own + '路面映著燈光。', 'a model with nothing more to say')
        self.assertEqual(len(places), len(expand.PLACES), 'is asked once for every place')
        # What is on the sign, and where the hand goes, is said to the end. The mark behind the own words stays.
        self.assertEqual(expand._within(own + '一盞燈亮著。招牌上清楚寫著「晨光」。', 20, own), own + '招牌上清楚寫著「晨光」。')
        self.assertEqual(expand._within('甲' * 70 + '。新的句子在這裡。', 1000, '甲' * 70), '甲' * 70 + '。新的句子在這裡。')

        def broken(text, place=None):
            places.append(place)
            raise expand.Unchanged('補寫失敗') from RuntimeError('out of memory')
        places.clear()
        self.assertEqual(expand._full(own + '路面映著燈光。', '300-360', broken, own), own + '路面映著燈光。')
        self.assertEqual(len(places), 1, 'a model that fails is not loaded again for every place')
        # A style without words has the length as well.
        letters = [c for c in map(chr, range(0x4e00, 0x9f00)) if c.encode('big5', 'ignore')]
        said = iter(''.join(letters[n * 30:n * 30 + 30]) + '。' for n in range(99))
        with mock.patch.object(expand, '_write', side_effect=lambda *a, **k: next(said)):
            self.assertTrue(300 <= len(expand.restyle({'name': '水彩', 'text': '水彩'}, ['a.png'], 1, detail='300-360')) <= 360)
        with self.assertRaisesRegex(expand.Unchanged, '已經有 54 字'):
            expand._long_enough(own * 9, '50-80', False)
        expand._long_enough(own * 9, '50-80', True)
        expand._long_enough(own * 9, 'rich', False)

    @unittest.skipUnless(sys.platform == 'win32', 'the characters come from Windows')
    def test_simplified_characters_of_a_model_become_traditional(self):
        for said, wanted in (
                ('头发湿润，几缕碎发贴着额角，发出微光。', '頭髮濕潤，幾縷碎髮貼著額角，發出微光。'),
                ('皇后站在宫殿后面，手里拿着怀表。', '皇后站在宮殿後面，手裡拿著懷錶。'),
                ('木制的桌面上有一只白色杯子，旁边放着面粉。', '木製的桌面上有一隻白色杯子，旁邊放著麵粉。'),
                ('树干粗壮，地面干燥，茶几上几本书。', '樹幹粗壯，地面乾燥，茶几上幾本書。'),
                ('招牌写着「发财面馆」，后方是云层。', '招牌寫著「发财面馆」，後方是雲層。'),
                ('皇后與茶几，窗台上一只杯子。', '皇后與茶几，窗台上一只杯子。'),
                ('灯笼散发着温暖的黄光。', '燈籠散發著溫暖的黃光。'),
                ('披头散发的女子，长发散落在肩上，头发光滑。', '披頭散髮的女子，長髮散落在肩上，頭髮光滑。'),
                ('街头发生的事，灯头发光。', '街頭發生的事，燈頭發光。'),
                ('墙面粉刷成米白色，桌面条纹，画面包含一碗汤面条。', '牆面粉刷成米白色，桌面條紋，畫面包含一碗湯麵條。'),
                ('木桨划船，神采飞扬，干练的女子双手干净。', '木槳划船，神采飛揚，幹練的女子雙手乾淨。'),
                ('天后宫的栏杆，积雪覆盖的屋顶。', '天后宮的欄杆，積雪覆蓋的屋頂。'),
                ('房间里的书柜旁边挂着窗帘，墙上点着蜡烛。', '房間裡的書櫃旁邊掛著窗簾，牆上點著蠟燭。'),
                ('雨の夜の写真。学校と国道の街灯が点いている。', '雨の夜の写真。学校と国道の街灯が点いている。'),
                ('一張wide廣角攝影照片，女子站著。', '一張廣角攝影照片，女子站著。')):
            self.assertEqual(script.traditional(said), wanted)
        self.assertEqual(script.traditional('头发很长，站在窗边。', '一位长发女子'), '头发很长，站在窗边。', 'whoever writes Simplified gets it back')
        self.assertEqual(script.traditional('头发很长。', '招牌寫著「发财面馆」'), '頭髮很長。', 'letters on a sign say nothing about the writer')
        with mock.patch.object(expand, '_write', return_value='女子的头发垂在肩后，手里拿着一把黑色雨伞，伞面反射霓虹灯的光。'):
            self.assertIn('女子的頭髮垂在肩後，手裡拿著一把黑色雨傘，傘面反射霓虹燈的光。', expand.expand('雨夜的老街', '16:9', 1))

    def test_a_further_round_drops_what_is_already_there(self):
        text = '一位陶藝師坐在明亮的工作室裡，雙手扶著轉盤上的白色陶碗，身穿深藍色圍裙。'
        new = '轉盤下方的木桌上放著一塊摺好的米色棉布和一支細長的竹刀。'
        self.assertEqual(expand._fresh('陶藝師身穿深藍色圍裙，雙手扶著白色陶碗。' + new + new, text), new)
        self.assertEqual(expand._fresh('A red fox stands on a log. Low light touches the wet bark.', 'A red fox stands on a mossy log'), 'Low light touches the wet bark.')

    def test_the_written_text_does_not_repeat_the_style(self):
        style = {'name': '厚塗', 'text': '精緻的 2.5D 角色插畫。頭髮是整塊大剪影，由尖角髮束層層交疊。眼白大片乾淨。頭部佔畫面高度的一半以上。'}
        answer = '精緻的2.5D角色插畫，她留著深棕色短髮，由尖角髮束層層交疊。她穿淺灰米色上衣，眼白大片乾淨，目光望向右方。雙手輕握拿鐵杯，窗外天色微陰。'
        slim = '她留著深棕色短髮。她穿淺灰米色上衣，目光望向右方。雙手輕握拿鐵杯，窗外天色微陰。'
        self.assertEqual(expand._unstyled(answer, '女生喝拿鐵', style), slim)
        self.assertEqual(expand._unstyled(answer, '女生喝拿鐵', None), answer)
        # What the person asked for stays, and so does an answer with nothing else in it.
        self.assertIn('由尖角髮束層層交疊', expand._unstyled(answer, '女生的頭髮由尖角髮束層層交疊', style))
        self.assertEqual(expand._unstyled(style['text'], '女生喝拿鐵', style), style['text'])
        named = {'text': 'NQ25D，日系 2.5D 厚塗插畫'}
        person = '一位年輕女學生，臉頰微紅，短髮為深棕色，身穿淺藍色長袖上衣與米白色背心裙，衣料有細緻織紋。'
        self.assertEqual(expand._unstyled(named['text'] + person, '短髮女學生', named), person)

    def test_the_writer_reads_only_the_first_line_of_a_long_style(self):
        self.assertEqual(expand._opening('Soft 2.5D illustration.\nHair: sharp points.\nSkin: matte.'), 'Soft 2.5D illustration.')
        self.assertEqual(expand._opening('水彩，紙紋明顯，邊緣柔軟。'), '水彩，紙紋明顯，邊緣柔軟。')


class Runner(unittest.TestCase):
    def test_every_test_runs_once(self):
        tests = [f'c.t{i}' for i in range(11)]
        for size in (2, 3, 4):
            parts = run_all.split({('c', size): tests})
            self.assertEqual(sorted(sum(parts, [])), sorted(tests))
            self.assertLessEqual(max(map(len, parts)), size)


class Talk(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        for patch in (mock.patch.object(comfy, 'used_vram_mib', lambda quiet=False: None),
                      mock.patch.object(comfy.log, 'warning')):
            patch.start()
            self.addCleanup(patch.stop)

    def answers(self, *replies):
        """The HTTP layer returns these in order. An exception is raised."""
        left, self.sent = list(replies), []

        @contextmanager
        def fake_open(request, timeout=None):
            self.sent.append((request.get_method(), request.selector))
            reply = left.pop(0) if len(left) > 1 else left[0]
            if isinstance(reply, BaseException):
                raise reply
            yield io.BytesIO(comfy.json.dumps(reply).encode())
        patch = mock.patch.object(comfy, '_open', fake_open)
        patch.start()
        self.addCleanup(patch.stop)

    def test_a_kind_of_node_is_asked_for_once(self):
        with mock.patch.dict(comfy._about, clear=True), mock.patch.object(comfy, 'api', side_effect=lambda route, timeout: {route.rsplit('/', 1)[1]: route}) as asked, mock.patch.object(comfy.time, 'monotonic', self.clock):
            for later, kinds, count in ((0, 'AB', 2), (60, 'ABC', 3), (comfy.ABOUT_LASTS + 1, 'AB', 5)):  # Another ComfyUI may be there by then.
                self.clock.now += later
                self.assertEqual((comfy.about(set(kinds)), asked.call_count), ({k: '/object_info/' + k for k in kinds}, count))
            with mock.patch.multiple(comfy, submit=mock.Mock(return_value='p'), wait_for=mock.Mock(side_effect=[comfy.JobLost('gone'), ({'status': {'completed': True}, 'outputs': {'9': 1}}, 0)])):
                self.assertTrue(comfy.finished({})[-1])
            comfy.about('A')
            self.assertEqual(asked.call_count, 6, 'it was started again, maybe as another version')

    def test_a_server_error_while_waiting_is_temporary(self):
        self.answers(server_error(), server_error(), {'p': {'outputs': {}}})
        self.assertEqual(comfy.wait_for('p', clock=self.clock, sleep=self.clock.sleep)[0], {'outputs': {}})

    def test_the_message_of_the_end_saves_the_rest_of_the_nap(self):
        self.answers({}, {'p': {'outputs': {}}})
        with mock.patch.object(comfy, 'POLL', 20):
            for pid in ('another', 'p'):
                threading.Timer(.3, comfy.over, (pid,)).start()
            started = time.monotonic()
            self.assertEqual(comfy.wait_for('p')[0], {'outputs': {}})
            self.assertLess(time.monotonic() - started, 15)
        comfy.over('p')  # Nobody waits for it any more.

    def test_a_lasting_server_error_ends_the_job(self):
        self.answers(server_error())
        with self.assertRaisesRegex(comfy.ComfyError, '90 秒'):
            comfy.wait_for('p', clock=self.clock, sleep=self.clock.sleep)
        self.assertLess(self.clock.now, 100)

    def test_a_job_without_a_confirmed_answer_is_found_again(self):
        for problem in (TimeoutError('timed out'), ConnectionResetError(), server_error('/prompt')):
            pid = uuid.uuid4()
            self.answers(problem, {'queue_running': [[1, str(pid), {}, {}]], 'queue_pending': []})
            with mock.patch.object(comfy.uuid, 'uuid4', return_value=pid):
                self.assertEqual(comfy.submit({}, sleep=self.clock.sleep, clock=self.clock), str(pid))
            self.assertEqual([m for m, _ in self.sent].count('POST'), 1)

    def test_a_job_that_never_arrived_fails_without_a_second_try(self):
        self.answers(TimeoutError('timed out'), {'queue_running': [], 'queue_pending': []})
        with self.assertRaisesRegex(comfy.ComfyError, '沒有收到'):
            comfy.submit({}, sleep=self.clock.sleep, clock=self.clock)
        self.assertEqual([m for m, _ in self.sent].count('POST'), 1)

    def test_a_refused_graph_is_not_looked_for(self):
        self.answers(urllib.error.HTTPError('/prompt', 400, 'bad', {}, io.BytesIO(b'{"error":"bad graph"}')))
        with self.assertRaisesRegex(comfy.ComfyError, 'bad graph'):
            comfy.submit({}, sleep=self.clock.sleep, clock=self.clock)
        self.assertEqual(len(self.sent), 1)

    def test_the_record_of_a_failure_reaches_the_log_without_the_prompt(self):
        error = {'node_type': 'KSampler', 'exception_type': 'X', 'exception_message': 'broke', 'traceback': ['line 7\n'],
                 'current_inputs': {'prompt': ['a private prompt']}}
        comfy.explain_status({'messages': [['execution_error', error]]})
        written = str(comfy.log.warning.call_args)
        self.assertIn('line 7', written)
        self.assertNotIn('private', written)


class Memory(unittest.TestCase):
    """The lease may only be handed on after the card really has room."""

    def setUp(self):
        self.clock, self.freed = Clock(), []
        self.queue = {'queue_running': [], 'queue_pending': []}
        for patch in (mock.patch.object(gpu, '_idle_mib', 1500), mock.patch.object(gpu, 'LIMIT_MIB', 6000)):
            patch.start()
            self.addCleanup(patch.stop)

    def api(self, route, data=None):
        if route == '/queue':
            return self.queue
        self.freed.append(self.clock.now)
        return {}

    def release(self, read):
        return gpu.release_memory(self.api, read_gpu=lambda quiet=False: read(), now=self.clock, sleep=self.clock.sleep)

    def test_it_waits_until_the_memory_is_back(self):
        self.assertTrue(self.release(lambda: 14000 if self.clock.now < 2 else 1700))
        self.assertGreaterEqual(self.clock.now, 2)
        self.assertEqual(self.freed, [0])

    def test_it_gives_up_after_a_few_seconds_and_says_so(self):
        with self.assertLogs('noctq-board', logging.WARNING) as seen:
            self.assertFalse(self.release(lambda: 14000))
        self.assertIn('14000', seen.output[0])
        self.assertLessEqual(self.clock.now, 8)

    def test_an_unreadable_card_costs_no_time(self):
        self.assertIsNone(self.release(lambda: None))
        self.assertEqual((self.clock.now, len(self.freed)), (0, 1))

    def test_a_job_that_is_just_ending_is_waited_for(self):
        self.queue['queue_running'] = [[1, 'p', {}, {}]]
        real = self.clock.sleep

        def sleep(seconds):
            real(seconds)
            if self.clock.now >= 1:
                self.queue['queue_running'] = []
        self.assertTrue(gpu.release_memory(self.api, read_gpu=lambda quiet=False: 1500, now=self.clock, sleep=sleep))
        self.assertGreaterEqual(self.freed[0], 1)

    def slot(self, problem):
        held = mock.Mock(warm=False)
        released = []

        @contextmanager
        def hold(*_, **__):
            yield held
        with mock.patch.object(gpu.LEASE, 'hold', hold), mock.patch.object(gpu, 'admit_gpu', return_value=1000), \
                mock.patch.object(gpu, 'release_memory', lambda api: released.append(1)):
            token = gpu.keep_warm.set(lambda: 60)
            try:
                with gpu.image_slot(self.api):
                    if problem:
                        raise problem
            except (noctq_stop.Stopped, noctq_stop.Detached, RuntimeError):
                pass
            finally:
                gpu.keep_warm.reset(token)
        return len(released), held.keep.called

    def test_a_question_takes_no_time_away_and_adds_none(self):
        """What a picture left stays for the time that it still had, or for the usual one when that is longer."""
        for usual, given, left in ((0, 30, 30), (0, 0, 0), (60, 30, 60)):
            with self.subTest(usual=usual, given=given), tempfile.TemporaryDirectory() as folder, mock.patch.object(gpu, 'CONFIG', mock.Mock(keep_warm_seconds=usual)), \
                    mock.patch.multiple(gpu, LEASE=Lease(folder, 'test'), admit_gpu=mock.Mock(return_value=1000), release_memory=mock.Mock(), used_vram_mib=lambda quiet=False: 1000):
                try:
                    with gpu.LEASE.hold('image') as held:
                        held.keep(given, lambda: None)
                    with gpu.image_slot(self.api) as (held, _):
                        self.assertEqual((held.warm, round(held.left)), (given > 0, given))
                    self.assertAlmostEqual(held._keep, left, delta=2)
                    self.assertEqual(gpu.release_memory.called, not left)
                finally:
                    gpu.LEASE.cool()  # Or its folder cannot be deleted.

    def test_only_a_finished_picture_keeps_the_models(self):
        self.assertEqual(self.slot(None), (0, True))
        self.assertEqual(self.slot(noctq_stop.Stopped()), (1, False))
        self.assertEqual(self.slot(RuntimeError()), (1, False))
        # The workbench is closing, and ComfyUI still draws.
        self.assertEqual(self.slot(noctq_stop.Detached()), (0, False))

    def test_a_model_that_an_ended_program_left_behind_makes_room(self):
        used = [22000]
        self.assertEqual(gpu.admit_gpu(self.api, threshold=3000, read_gpu=lambda: used[0], now=self.clock, sleep=self.clock.sleep, leftovers=lambda: used.__setitem__(0, 1500)), 1500)
        self.assertEqual(gpu.admit_gpu(self.api, threshold=3000, read_gpu=lambda: 1500, leftovers=lambda: self.fail('nothing is in the way')), 1500)

    def test_a_training_needs_no_comfyui(self):
        def closed(path, body=None):
            raise urllib.error.URLError(ConnectionRefusedError('closed'))

        def silent(path, body=None):
            raise TimeoutError
        used = [22000]
        self.assertEqual(gpu.admit_gpu(closed, needed=False, threshold=3000, read_gpu=lambda: used[0], now=self.clock, sleep=self.clock.sleep, leftovers=lambda: used.__setitem__(0, 1500)), 1500)
        for api, needed in ((closed, True), (silent, False)):  # One that only does not answer may hold memory.
            with self.assertRaises(gpu.GpuAdmissionError):
                gpu.admit_gpu(api, needed=needed, threshold=3000, read_gpu=lambda: 1500)

    def test_a_training_comes_back_only_to_a_card_with_room(self):
        def silent(*of, **how):
            raise gpu.GpuAdmissionError('closed') from None

        def closed(path, body=None):
            raise ConnectionRefusedError('closed')

        def trips(path, body=None):
            raise RuntimeError('HTTP 500')

        def late(*of, **how):
            raise TimeoutError('no answer to /free')
        idle = lambda path, body=None: {'queue_running': [], 'queue_pending': []}
        draws = lambda path, body=None: {'queue_running': [1], 'queue_pending': []}
        for name, api, used, admit, room in (('empty', idle, [900], silent, True), ('a game', idle, [9000], silent, False), ('models that go when they are asked', idle, [9000], lambda *a, **k: 900, True),
                                             ('it still draws', draws, [900], silent, False), ('no ComfyUI', closed, [900], silent, True), ('no ComfyUI and a game', closed, [9000, 9000], silent, False),
                                             ('nothing can be measured', idle, [None], silent, True),
                                             ('it answers with an error', trips, [900], silent, False), ('one answer is late', idle, [9000], late, False)):
            with self.subTest(name), mock.patch.multiple(gpu, LIMIT_MIB=6000, used_vram_mib=lambda quiet=False: used.pop(0), admit_gpu=admit), mock.patch.object(gpu.noctq_ollama, 'clear'):
                self.assertEqual(gpu.roomy(api), room)

    def test_what_was_lent_and_never_came_back_is_left_alone(self):
        held = types.SimpleNamespace(warm=False, owned=True, keep=mock.Mock())
        with mock.patch.object(gpu.LEASE, 'hold', lambda *a, **k: nullcontext(held)), mock.patch.object(gpu, 'admit_gpu', return_value=900), mock.patch.object(gpu, 'release_memory') as release:
            with self.assertRaises(KeyError), gpu.image_slot(None, 'train'):
                held.owned = False
                raise KeyError('stopped meanwhile')
            release.assert_not_called()
            held.owned = True
            with self.assertRaises(KeyError), gpu.image_slot(None, 'train'):
                raise KeyError('stopped')
            release.assert_called_once()


class Pictures(unittest.TestCase):
    def test_a_stored_picture_goes_to_comfyui_as_it_is_and_shows_the_same(self):
        """Every other kind of file is packed anew, as RGB, upright, on white and not larger than ComfyUI needs it."""
        small, turned = picture((320, 200)), Image.Exif()
        turned[0x0112] = 6
        clear, solid, buffer = small.convert('RGBA'), small.convert('RGBA'), io.BytesIO()
        clear.putalpha(100)
        solid.putalpha(251)
        kinds = {'rgb': (small, {}, True), 'solid': (solid, {}, False), 'clear': (clear, {}, False), 'turned': (small, {'exif': turned}, False), 'palette': (small.convert('P'), {}, False), 'grey': (small.convert('L'), {}, False),
                 'one colour is clear': (small, {'transparency': small.getpixel((0, 0))}, False), 'large': (picture((reference.sizes.STAGE_EDGE + 40, 90)), {}, False)}
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(reference, 'INBOX', Path(folder)):
            for kind, (image, how, as_it_is) in kinds.items():
                with self.subTest(kind):
                    file = Path(folder) / 'a.png'
                    image.save(file, 'PNG', **how)
                    kept = reference.stored('a.png')
                    with Image.open(file) as source:
                        made = reference.flatten(reference.ImageOps.exif_transpose(source))
                    made.thumbnail((reference.sizes.STAGE_EDGE,) * 2, Image.Resampling.LANCZOS)
                    with mock.patch.object(reference.extension, 'png', side_effect=reference.extension.png) as pack:
                        sent = Image.open(io.BytesIO(reference.packed(kept)))
                    self.assertEqual((sent.mode, sent.size, sent.tobytes() == made.tobytes() == kept.tobytes()), ('RGB', made.size, True))
                    self.assertEqual(pack.called, not as_it_is)
                    self.assertEqual(Image.open(io.BytesIO(reference.packed(kept.crop((0, 0, 9, 9))))).size, (9, 9), 'what was made from it is not the file')

    def test_a_picture_that_waits_for_the_card_stays_the_one_that_was_chosen(self):
        """Another one can get its name meanwhile, for example when somebody uses the folder by hand."""
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(reference, 'INBOX', Path(folder)):
            picture((320, 200)).save(Path(folder) / 'a.png')
            kept = reference.stored('a.png')
            picture((200, 320), (10, 20, 30)).save(Path(folder) / 'a.png')
            sent = Image.open(io.BytesIO(reference.packed(kept)))
            self.assertEqual((sent.size, sent.tobytes() == kept.tobytes()), ((320, 200), True))

    def test_the_quick_way_to_shrink_a_mask_gives_the_same_mask(self):
        mask = Image.new('L', (211, 160), 0)
        pen = ImageDraw.Draw(mask)
        pen.ellipse((-20, 30, 120, 140), fill=255)
        pen.rectangle((150, 5, 207, 159), fill=200)
        for reach in (1, 4, 14, 16):
            self.assertEqual(region_lock.shrink(mask, reach).tobytes(), mask.filter(ImageFilter.MinFilter(2 * reach + 1)).tobytes(), reach)

    def fitted(self, size, wanted):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'NoctQ_Ref_x_00001_.png'
            Image.new('RGB', size, (200, 200, 200)).save(path)
            with Image.open(reference.fit(path, wanted)) as image:
                return image.size, image.convert('RGB').getpixel((image.width // 2, 0)), image.convert('RGB').getpixel((0, image.height // 2))

    def test_a_small_difference_in_shape_is_cropped_and_a_large_one_is_padded(self):
        light, dark = (200, 200, 200), (18, 18, 18)
        self.assertEqual(self.fitted((1376, 768), (1920, 1080)), ((1920, 1080), light, light))
        self.assertEqual(self.fitted((1024, 1024), (1920, 1080)), ((1920, 1080), light, dark))
        self.assertEqual(self.fitted((1920, 1000), (1920, 1080)), ((1920, 1080), dark, light))

    def test_a_clean_copy_has_the_same_pixels_and_no_text(self):
        from noctq_owned_png import without_text
        meta = PngImagePlugin.PngInfo()
        meta.add_text('prompt', 'secret one')
        meta.add_itxt('workflow', 'secret two', zip=False)
        meta.add_text('parameters', 'secret three', zip=True)
        buffer = io.BytesIO()
        picture((300, 200)).save(buffer, 'PNG', pnginfo=meta, exif=b'Exif\0\0secret four', dpi=(300, 300))
        clean = without_text(buffer.getvalue())
        with Image.open(io.BytesIO(clean)) as image:
            image.load()
            self.assertEqual((image.text, dict(image.getexif()), 'exif' in image.info), ({}, {}, False))
            self.assertEqual(image.tobytes(), picture((300, 200)).tobytes())
        self.assertNotIn(b'secret', clean)
        for damaged in (b'no picture', buffer.getvalue()[:-20]):
            with self.assertRaises(ValueError):
                without_text(damaged)

    def test_the_reader_accepts_what_the_page_accepts_and_sends_a_small_copy(self):
        buffer = io.BytesIO()
        Image.new('L', (6000, 4000), 90).save(buffer, 'PNG')
        for (sent, size), edge in ((vision.shrink(buffer.getvalue(), 960), 960), (vision.detailed(buffer.getvalue()), 2048)):
            self.assertEqual((max(sent.size), size), (edge, [6000, 4000]))

    def test_the_reader_refuses_a_huge_picture_with_a_reason(self):
        for side in (11000, 15000):  # Above our limit, and above the one where Pillow itself stops.
            buffer = io.BytesIO()
            Image.new('1', (side, side)).save(buffer, 'PNG')
            for work in (lambda raw: vision.shrink(raw, 960), vision.detailed):
                with self.assertRaisesRegex(ValueError, '1 億像素'):
                    work(buffer.getvalue())

    def test_transparent_pixels_are_white_for_the_reader(self):
        buffer = io.BytesIO()
        Image.new('RGBA', (200, 100), (0, 0, 0, 0)).save(buffer, 'PNG')
        for sent, _ in (vision.shrink(buffer.getvalue(), 960), vision.detailed(buffer.getvalue())):
            self.assertEqual(sent.convert('RGB').getpixel((9, 9)), (255, 255, 255))


    def test_a_picture_that_cannot_be_changed_in_one_place_says_why(self):
        import noctq_board as board
        def saved(kind, size, **more):
            buffer = io.BytesIO()
            Image.new('RGBA', size, (200, 0, 0, 90)).save(buffer, kind, **more)
            return buffer.getvalue()
        with self.assertRaisesRegex(ValueError, '背景是透明的.*直接寫要改什麼'):
            board.validate_mask_source(saved('PNG', (1200, 300)))
        with self.assertRaisesRegex(ValueError, '不支援動畫'):
            board.validate_mask_source(saved('WEBP', (1200, 300), save_all=True, append_images=[Image.new('RGBA', (1200, 300))]))
        board.validate_mask_source(saved('PNG', (900, 300)))


class Helpers(unittest.TestCase):
    def test_a_model_that_became_the_main_one_is_found_under_its_old_name(self):
        with mock.patch.object(helper, 'CONFIG', mock.Mock(vision_model='big:35b', helper_clip='')), mock.patch.object(ollama, 'MODELS', {'ollama': 'big:35b', 'ollama:other:32k': 'other:32k'}):
            self.assertEqual([helper.chosen(n) for n in ('ollama', 'ollama:big:35b', 'ollama:other:32k', None)], ['ollama', 'ollama', 'ollama:other:32k', 'builtin'])
            # A job that waited in line while the settings changed. The models that are loaded stay.
            with mock.patch.object(helper, 'release_memory') as released, self.assertRaisesRegex(RuntimeError, '不在設定裡'):
                helper.ask_during_job('', '', helper='ollama:gone:7b', seed=1, temperature=.1, tokens=9, look=.8)
            released.assert_not_called()

    def test_a_model_that_is_missing_names_the_place_that_changes_it(self):
        """The page calls it 模型. No part of it is called 助手."""
        async def gone(work):
            async with TestServer(web.Application()) as server, ClientSession() as session:  # It knows no address, so every question gets 404.
                with mock.patch.object(ollama, 'HOST', str(server.make_url('')).rstrip('/')), mock.patch.object(ollama, 'CONFIG', mock.Mock(ollama_autostart=False)):
                    await work(session)
        told = [noctq_basalt.NO_ENGINE]
        for work in (ollama.ensure, lambda session: ollama.about(session, 'gone:7b')):
            with self.assertRaises(RuntimeError) as why:
                asyncio.run(gone(work))
            told.append(str(why.exception))
        for words in told:
            self.assertRegex(words, '[可或]到「設定」的「模型」改選')
        for name in ('basalt:gone', 'nothing'):
            with self.assertRaises(ValueError) as why:
                helper.chosen(name)
            told.append(str(why.exception))
        self.assertNotIn('助手', ''.join(told))


class WaitingForARestart(unittest.TestCase):
    """With a stand-in for the registry."""

    def told(self, waits=True, hours=(9, 3)):
        import noctq_restart
        opened = []

        class Key:
            Close = lambda self: None
            __enter__ = lambda self: self
            __exit__ = lambda self, *of: None

        def open_key(root, path):
            opened.append(path)
            if path == noctq_restart.UPDATE and not waits or path == noctq_restart.HOURS and hours is None:
                raise FileNotFoundError(2, 'no such key')
            return Key()
        winreg = mock.Mock(OpenKey=open_key, QueryValueEx=lambda key, name: (dict(zip(('ActiveHoursStart', 'ActiveHoursEnd'), hours))[name], 4))
        with mock.patch.dict(sys.modules, winreg=winreg), mock.patch.object(noctq_restart, '_known', (None, 0)), mock.patch.dict(os.environ):
            os.environ.pop(noctq_restart.STAND_IN, None)
            texts = [noctq_restart.note() for _ in range(3)]
        self.assertEqual(len({*texts}), 1)
        self.assertEqual(opened, [noctq_restart.UPDATE, *([noctq_restart.HOURS] if waits else [])], 'it is read once, and the hours only when a restart waits')
        return texts[0]

    def test_the_page_tells_when_windows_may_restart(self):
        self.assertEqual(self.told(), 'Windows 更新後還沒重新開機，請先重新開機再開始。不然它可能在 3:00 到 9:00 之間自己重開，工作就會中斷。')
        for hours in (None, ('9', 3), (9, 30), (9, 9)):
            with self.subTest(hours=hours):
                self.assertEqual(self.told(hours=hours), 'Windows 更新後還沒重新開機，請先重新開機再開始。不然它可能自己重開，工作就會中斷。')
        self.assertEqual(self.told(waits=False), '')

    def test_another_system_has_nothing_to_tell(self):
        import noctq_restart
        with mock.patch.dict(sys.modules, winreg=None), mock.patch.object(noctq_restart, '_known', (None, 0)), mock.patch.dict(os.environ):
            os.environ.pop(noctq_restart.STAND_IN, None)
            self.assertEqual(noctq_restart.note(), '')


class StartScripts(unittest.TestCase):
    def shell(self, script):
        done = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
                               f". '{ROOT / 'Service-Tools.ps1'}'; {script}"], capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        return done.stdout.strip()

    def test_the_last_three_logs_are_kept(self):
        with tempfile.TemporaryDirectory() as folder:
            log = Path(folder) / 'board.err.log'
            for run in range(6):
                self.shell(f"Backup-Log '{log}'")
                self.assertFalse(log.exists())
                log.write_text(f'run {run}')
            self.assertEqual({p.name: p.read_text() for p in Path(folder).iterdir()},
                             {'board.err.log': 'run 5', 'board.err.log.1': 'run 4', 'board.err.log.2': 'run 3', 'board.err.log.3': 'run 2'})

    @unittest.skipUnless(sys.platform == 'win32', 'needs Windows')
    def test_little_memory_is_reported(self):
        now = noctq_memory.sample()
        self.assertTrue(0 < now['free_mib'] <= now['total_mib'], now)
        with mock.patch.object(noctq_memory, 'LOW_MIB', now['total_mib'] + 1):
            self.assertTrue(noctq_memory.sample()['low'])
        with mock.patch.object(noctq_memory, 'LOW_MIB', 0):
            self.assertFalse(noctq_memory.sample()['low'])

    def test_a_start_waits_for_the_port(self):
        port = free_port()
        with socket.create_server(('127.0.0.1', port)):
            self.assertEqual(self.shell(f'Wait-PortFree {port} 1'), 'False')
        self.assertEqual(self.shell(f'Wait-PortFree {port} 1'), 'True')

    @unittest.skipUnless(sys.platform == 'win32', 'needs Windows')
    def test_a_double_click_starts_it_and_a_failure_stays_on_screen(self):
        with tempfile.TemporaryDirectory(prefix='with space ') as folder:
            shutil.copy(ROOT / 'Start-NoctQ.cmd', folder)
            script = Path(folder) / 'Start-NoctQ.ps1'
            for code in (0, 1):
                script.write_text(f"param([switch]$NoBrowser)\nSet-Content seen.txt \"$NoBrowser $PWD\"\nexit {code}\n", encoding='utf-8')
                # From another folder, as a shortcut may. The key press answers the pause.
                done = subprocess.run(['cmd', '/d', '/c', str(Path(folder) / 'Start-NoctQ.cmd'), '-NoBrowser'], input=b'x', capture_output=True, timeout=60)
                self.assertEqual(done.returncode, code, done.stdout + done.stderr)
                self.assertEqual('沒有啟動成功' in done.stdout.decode('utf-8', 'replace'), bool(code))
                self.assertEqual(Path((Path(folder) / 'seen.txt').read_text().strip().removeprefix('True ')).resolve(), Path(folder).resolve())

    @unittest.skipUnless(sys.platform == 'win32', 'needs Windows')
    def test_the_desktop_icon_starts_this_folder(self):
        with tempfile.TemporaryDirectory() as folder:
            for _ in range(2):
                self.shell(f"New-Shortcut '{folder}'")
            self.assertEqual([p.name for p in Path(folder).iterdir()], ['NoctQ.lnk'])
            told = self.shell(f"$s=(New-Object -ComObject WScript.Shell).CreateShortcut('{Path(folder) / 'NoctQ.lnk'}');$s.TargetPath;$s.WorkingDirectory")
            self.assertEqual([Path(x).resolve() for x in told.splitlines()], [(ROOT / 'Start-NoctQ.cmd').resolve(), ROOT.resolve()])

    @unittest.skipUnless(sys.platform == 'win32', 'needs Windows')
    def test_the_icon_works_for_a_folder_with_any_letters(self):
        with tempfile.TemporaryDirectory(suffix=' ąก火') as folder:
            folder = Path(folder).resolve()  # The shell answers with the long names.
            for name in ('Service-Tools.ps1', 'Start-NoctQ.cmd'):
                shutil.copy(ROOT / name, folder)
            done = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
                                   f". '{folder}/Service-Tools.ps1'; [void](New-Shortcut '{folder}'); $l=(New-Object -ComObject Shell.Application).NameSpace('{folder}').ParseName('NoctQ.lnk').GetLink; "
                                   f"($l.Path -eq (Join-Path '{folder}' 'Start-NoctQ.cmd')) -and ($l.WorkingDirectory -eq '{folder}')"], capture_output=True, text=True, timeout=60)
            self.assertEqual(done.stdout.strip(), 'True', done.stderr)

    @unittest.skipUnless(sys.platform == 'win32', 'needs Windows')
    def test_two_double_clicks_start_it_once(self):
        ports = [free_port(), free_port()]
        serve = 'import socket, sys, time\ntime.sleep(1)\nserver = socket.create_server(("127.0.0.1", %s))\ntime.sleep(240)\n'
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            folder = Path(folder)
            for name in ('Service-Tools.ps1', 'Start-NoctQ.ps1'):
                shutil.copy(ROOT / name, folder)
            (folder / 'app').mkdir()
            (folder / 'comfy.py').write_text('')
            config = {'sandbox': False, 'comfy_main': str(folder / 'comfy.py'), 'comfy_args': ['--offline'], 'comfy_port': ports[0], 'board_port': ports[1]}
            (folder / 'app' / 'noctq_config.py').write_text(f'print({json.dumps(json.dumps(config))})')
            (folder / 'app' / 'noctq_supervise.py').write_text(serve % ports[0])
            (folder / 'app' / 'noctq_board.py').write_text(serve % ports[1])
            (folder / 'noctq.local.json').write_text(json.dumps({'python': sys.executable}))
            told = [(folder / f'{n}.txt').open('w+', encoding='utf-8') for n in range(2)]  # The services would keep a pipe open.
            try:
                runs = [subprocess.Popen(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', str(folder / 'Start-NoctQ.ps1'), '-NoBrowser'], stdout=out, stderr=out) for out in told]
                codes = [run.wait(180) for run in runs]  # Windows takes many seconds to tell who holds a port while the other tests run.
                said = [(out.seek(0), out.read())[1] for out in told]
                self.assertEqual(codes, [0, 0], said)
                first, second = sorted(said, key=lambda t: 'starting already' in t)
                self.assertEqual((first.count('Started: '), second.count('Already running: ')), (2, 2), said)
            finally:
                for out in told:
                    out.seek(0)
                    for pid in re.findall(r'PID (\d+)', out.read()):
                        subprocess.run(['taskkill', '/F', '/PID', pid], capture_output=True)
                    out.close()

    def test_both_scripts_use_them(self):
        for name in ('Start-Test.ps1', 'Start-NoctQ.ps1'):
            text = (ROOT / name).read_text(encoding='utf-8')
            self.assertIn('Service-Tools.ps1', text)
            self.assertIn('Backup-Log', text)
            self.assertIn('Wait-PortFree', text)


class LeftForTheNext(unittest.TestCase):
    """The large model of a run of the training page stays for the next press."""
    def test_a_model_that_is_there_is_not_cleared_away(self):
        for there in (True, False):
            with self.subTest(there=there), tempfile.TemporaryDirectory() as folder, \
                    mock.patch.multiple(helper, LEASE=Lease(folder, 'test'), admit_gpu=mock.Mock()), mock.patch.multiple(ollama, MODELS={'ollama': 'big:35b'}, there=mock.Mock(return_value=there), chat=mock.AsyncMock(return_value=('words', True)), unload=mock.Mock()):
                self.assertEqual(asyncio.run(helper.ask('', '', helper='ollama')), ('words', True))
                ollama.there.assert_called_once_with('big:35b')
                self.assertEqual(helper.admit_gpu.called, not there)
                self.assertEqual((helper.LEASE.kept('model'), ollama.unload.called), ('big:35b', False), 'it stays for the next question')
                helper.LEASE.cool()
                ollama.unload.assert_called_once_with('big:35b')

    def test_a_stop_before_the_first_word_does_not_leave_the_model_behind(self):
        """It was there before the question, and nobody else looks after it any more."""
        begun = threading.Event()

        async def stopped(work, begins=False):
            task = asyncio.ensure_future(work)
            if begins:  # On a busy computer the thread that looks can start late.
                self.assertTrue(await asyncio.to_thread(begun.wait, 20))
            else:
                await asyncio.sleep(.1)
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            self.assertTrue(task.cancelled())

        def slow(model):
            begun.set()
            time.sleep(.3)
            return True

        async def away(session):
            await asyncio.sleep(9)
        with self.subTest('while it is looked for'), tempfile.TemporaryDirectory() as folder, mock.patch.object(helper, 'LEASE', Lease(folder, 'test')) as lease, \
                mock.patch.multiple(ollama, MODELS={'ollama': 'big:35b'}, there=slow, unload=mock.DEFAULT, chat=mock.DEFAULT) as engine:
            asyncio.run(stopped(helper.ask('', '', helper='ollama', keep=60), begins=True))
            engine['unload'].assert_called_once_with('big:35b')
            self.assertFalse(engine['chat'].called)
            self.assertEqual(lease.describe()['state'], 'free')
        for engine, name, look, says in ((ollama, '_unload', 'healthy', (True, False)), (noctq_basalt, 'unload', 'health', ({'loaded': True}, {'loaded': False}, None))):
            for said in says:  # One that still starts has nothing loaded, and a stop does not wait for it.
                with self.subTest(engine=engine.__name__, said=said), mock.patch.multiple(engine, ensure=away, **{look: mock.AsyncMock(return_value=said), name: mock.AsyncMock()}):
                    asyncio.run(stopped(engine.chat('', '', model='big', keep=True)))
                    self.assertEqual(getattr(engine, name).await_count, said == says[0])

    def test_a_model_that_has_answered_is_always_looked_after(self):
        """A stop in the moment of the answer, or an answer without a word: the model is there, and nobody would unload it."""
        stopped = noctq_stop.Generation('a')
        self.addCleanup(noctq_stop.current.reset, noctq_stop.current.set(stopped))

        async def chat(system, *_, **_how):
            if system == 'thinks':
                raise effort.TooLong()
            stopped.request()
            return 'words', True
        how = {'helper': 'ollama', 'seed': 1, 'temperature': 0, 'tokens': 9, 'look': 1}
        with tempfile.TemporaryDirectory() as folder, mock.patch.multiple(helper, LEASE=Lease(folder, 'test'), admit_gpu=mock.Mock(), release_memory=mock.Mock()), \
                mock.patch.multiple(ollama, MODELS={'ollama': 'big:35b'}, there=mock.Mock(return_value=False), chat=chat, unload=mock.Mock()):
            with self.assertRaises(noctq_stop.Stopped), helper.one_text():
                self.assertEqual(helper.ask_during_job('', '', **how), 'words')
                noctq_stop.check()
            ollama.unload.assert_called_once_with('big:35b')
            stopped.requested.clear()
            with self.assertRaisesRegex(RuntimeError, '想得太久'), helper.one_text():
                helper.ask_during_job('thinks', '', **how)
            self.assertEqual(ollama.unload.call_count, 2)
            with self.assertRaisesRegex(RuntimeError, '想得太久'):
                asyncio.run(helper.ask('thinks', '', helper='ollama'))
            self.assertEqual((helper.LEASE.kept('model'), ollama.unload.call_count), ('big:35b', 2), 'it stays for the next question')
            helper.LEASE.cool()
            self.assertEqual(ollama.unload.call_count, 3)

    def test_places_where_things_overlap(self):
        def place(*names, **more):
            return {'things': [{'name': n, 'how': 'part', 'seen': ''} | (more if i else {}) for i, n in enumerate(names)]}
        for rows in (None, 'x', [None, 'x', {}, {'things': 'x'}, {'things': [None, 3]}], [place('貓')], [place('貓', ' 貓 ')], [place('貓', '')]):
            self.assertEqual(noctq_front.clean(rows), [])
        self.assertEqual(noctq_front.clean([place(' 藍色  花瓶', '檸檬', how='all', seen='半顆'), place('檸檬', '藍色 花瓶')]), [place('藍色 花瓶', '檸檬', how='all')], 'the same things once, and nothing can be seen of what is hidden')
        self.assertEqual(noctq_front.clean([{'things': [{'name': 'a', 'how': 'inside', 'seen': 'x'}, {'name': 'b', 'how': 'over'}]}]), [place('a', 'b')], 'nothing is before the first one')
        self.assertEqual(noctq_front.clean([place('書', '臉', seen='嘴巴', covered='嘴巴')]), [place('書', '臉')], 'what is covered cannot be seen')
        self.assertEqual(noctq_front.chained([place('車', '樹'), place('樹', '房子', seen='屋頂')]), [{'things': [*place('車', '樹')['things'], {'name': '房子', 'how': 'part', 'seen': '屋頂'}]}])
        for apart in ([place('手', '人'), place('書', '人'), place('人', '椅子')], [place('人', '手'), place('手', '人', '牆')], [place('書', '人'), place('人', '手'), place('人', '椅子')]):
            self.assertEqual(noctq_front.chained(apart), apart, 'two ways to go on, or a circle')

    def test_a_free_port_does_not_cost_two_seconds(self):
        """Nobody answers there before the engine is started for the first time."""
        with mock.patch.multiple(noctq_basalt, settings=dict, ours=lambda: None, health=mock.AsyncMock(return_value=None), CONFIG=mock.Mock(basalt_exe=None)):
            with self.assertRaises(noctq_basalt.Away):
                asyncio.run(noctq_basalt.ensure(None))
            noctq_basalt.health.assert_awaited_once_with(None, .5)

    def test_an_engine_that_never_says_a_word_is_started_once_more(self):
        silent, slow, well = [None], [{'status': 'starting'}, {'status': 'starting'}, {'status': 'ok'}], [{'status': 'ok'}]
        for says, starts, works in (((silent, silent), 2, False), ((silent, well), 2, True), ((slow,), 1, True)):  # A slow one says that it still starts.
            begun, running = [], []

            async def health(session, seconds):
                left = says[len(begun) - 1] if running else [None]
                return left.pop(0) if len(left) > 1 else left[0]

            def launch(wanted, file):
                begun.append(wanted)
                running.append(1)

            with self.subTest(starts=starts, works=works), mock.patch.multiple(
                    noctq_basalt, SILENT=.2, READY=3, settings=dict, launch=launch, health=health, ours=lambda: running or None, end=lambda: running.clear() or True, learn=mock.AsyncMock(), CONFIG=mock.Mock()):
                try:
                    asyncio.run(noctq_basalt._ensure(None))
                    self.assertTrue(works)
                except noctq_basalt.Away:
                    self.assertFalse(works)
                self.assertEqual(len(begun), starts)

    def test_words_for_a_picture_wait_a_moment_for_the_descriptions(self):
        for state, kept, seconds, ours in (('free', None, 0, True), ('warm', 'image', 0, True), ('warm', 'vision', 5, False), ('warm', 'vision', 25, True), ('warm', 'chat', 99, False), ('warm', None, 99, False), ('busy', None, 99, False)):
            with self.subTest(state=state, kept=kept, seconds=seconds), mock.patch.object(noctq_ahead, 'LEASE', mock.Mock(describe=lambda: {'state': state, 'seconds': seconds, 'waiting': []}, kept=lambda: kept)):
                self.assertEqual(noctq_ahead.card_is_ours(), ours)

    def test_the_large_model_that_is_there_already_writes_at_once(self):
        for there, wanted, ours in (('a', 'a', True), ('a', 'b', False), ('a', None, False), (None, 'a', False)):
            with self.subTest(there=there, wanted=wanted), mock.patch.object(noctq_ahead, 'LEASE', mock.Mock(describe=lambda: {'state': 'warm', 'seconds': 1, 'waiting': []}, kept=lambda what='kind': {'kind': 'vision', 'model': there}[what])):
                self.assertEqual(noctq_ahead.card_is_ours(wanted), ours)


class LeftBehind(unittest.TestCase):
    def test_only_our_own_model_is_taken_from_a_shared_ollama(self):
        import noctq_ollama
        with tempfile.TemporaryDirectory() as folder:
            port = free_port()
            server = Service(port, [sys.executable, str(ROOT / 'tests/fake_ollama.py'), str(port), 'helper:test'], None).start()
            try:
                def loaded(**values):
                    request = urllib.request.Request(f'http://127.0.0.1:{port}/control', data=json.dumps(values).encode())
                    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=5) as reply:
                        return json.load(reply)['loaded']
                for own, model, left in ((True, '', False), (False, 'mine:1', True), (False, 'helper:test', False)):
                    loaded(loaded=True)
                    with mock.patch.multiple(noctq_ollama, HOST=f'http://127.0.0.1:{port}', OWN=own, MODEL=model):
                        self.assertEqual([noctq_ollama.there(name) for name in ('helper:test', 'helper')], [True, False])
                        self.assertEqual(noctq_ollama.clear(), not left)
                        self.assertEqual(loaded(), left)
                        if not left:
                            self.assertFalse(noctq_ollama.clear(), 'nothing is there any more')
                            self.assertFalse(noctq_ollama.there('helper:test'))
            finally:
                server.kill()
        with mock.patch.object(noctq_ollama, 'HOST', f'http://127.0.0.1:{port}'):
            self.assertFalse(noctq_ollama.clear() or noctq_ollama.there('helper:test'), 'no Ollama is no problem')


class Outside(unittest.TestCase):
    """What the page hears about a program that uses the card without standing in the line."""
    def setUp(self):
        import noctq_live_status
        self.live = noctq_live_status
        self.enterContext(mock.patch.object(self.live, 'CONFIG', mock.Mock(gpu_admission_mib=6000)))

    def test_a_model_of_another_ollama_is_named_and_the_rest_only_when_nobody_has_the_card(self):
        ps = lambda **sizes: {'models': [{'name': name, 'size_vram': mib * 2**20} for name, mib in sizes.items()]}
        full, empty = {'used_mib': 9000}, {'used_mib': 1500}
        for case, args, wanted in (
                ('too small', (ps(a=1023), empty, [], True), None),
                ('the largest one and the sum', (ps(a=600, b=700), empty, ['ours:1'], False), {'model': 'b', 'mib': 1300}),
                ('a name with an owner', ({'models': [{'name': 'hf.co/owner/Big:Q4', 'size_vram': 2**33}]}, None, None, False), {'model': 'Big:Q4', 'mib': 8192}),
                ('in main memory only', (ps(a=0), empty, [], True), None),
                ('nobody has the card', (None, full, None, True), {'model': None, 'mib': 9000}),
                ('a small model there and a game', (ps(a=300), full, [], True), {'model': None, 'mib': 9000}),
                ('a job of ours', (None, full, [], False), None),
                ('our own model', (None, full, ['ours:1'], True), None),
                ('as much as always', (None, {'used_mib': 6000}, [], True), None),
                ('no reading', (None, None, None, True), None),
                *((f'no Ollama: {odd}', (odd, empty, [], True), None) for odd in ({}, [], 'x', {'models': None}, {'models': [3, {}, {'size_vram': '9'}]}, TimeoutError()))):
            with self.subTest(case):
                self.assertEqual(self.live._outside(*args), wanted)
        self.live.CONFIG.gpu_admission_mib = 0
        self.assertIsNone(self.live._outside(None, full, [], True), 'the check is turned off')

    def test_another_ollama_that_says_nothing_costs_a_third_of_a_second(self):
        with socket.create_server(('127.0.0.1', 0)) as silent, mock.patch.multiple(self.live, QUEUE_URL='', OLLAMA_URL='', OTHER_URL=f'http://127.0.0.1:{silent.getsockname()[1]}/api/ps', _cache=None,
                                                                                 LEASE=mock.Mock(describe=lambda: {'state': 'free'}), _gpu=mock.AsyncMock(return_value={'used_mib': 7000})):
            started = time.monotonic()
            found = asyncio.run(self.live._sample())
            self.assertLess(time.monotonic() - started, 1.2)
            self.assertEqual((found['outside'], found['gpu']), ({'model': None, 'mib': 7000}, {'used_mib': 7000}))
            with mock.patch.object(self.live, 'OTHER_URL', ''):
                self.assertEqual(set(asyncio.run(self.live._sample())), set(found), 'nothing else changes without the setting')

    def test_a_wrong_address_counts_as_none(self):
        base = {'board_port': 18257, 'comfy_url': 'http://127.0.0.1:18258', 'ollama_url': 'http://127.0.0.1:18259'}
        plain = Config({**base, 'other_ollama_url': ''})
        self.assertEqual((plain.other_ollama_url, plain.allowed_ports), ('', {18257, 18258, 18259}))
        for wrong in ('nonsense', '127.0.0.1:18260', 'http://example.com:18260', 'http://127.0.0.1:x', None, 18260, [], *base.values(), 'http://127.0.0.1:18257'):
            with self.subTest(wrong):
                cfg = Config({**base, 'other_ollama_url': wrong})
                self.assertEqual((cfg.other_ollama_url, cfg.allowed_ports, cfg.launch(), cfg.public()), ('', plain.allowed_ports, plain.launch(), plain.public()))
        self.assertEqual(Config({**base, 'other_ollama_url': 'http://127.0.0.1:18260/'}).other_ollama_url, 'http://127.0.0.1:18260')
        self.assertIn(18260, Config({**base, 'other_ollama_url': 'http://127.0.0.1:18260'}).allowed_ports)
        self.assertEqual(Config({**base, 'ollama_url': Config(base).other_ollama_url}).other_ollama_url, '', 'the same one is no other one')

    def test_another_ollama_that_still_answers_is_not_called_empty(self):
        port = free_port()
        server = Service(port, [sys.executable, str(ROOT / 'tests/fake_ollama.py'), str(port), 'theirs:70b'], None).start()
        try:
            request = urllib.request.Request(f'http://127.0.0.1:{port}/control', data=b'{"loaded": true}')
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=5), mock.patch.object(ollama, '_unload', mock.AsyncMock()) as asked:
                self.assertFalse(asyncio.run(ollama.leave(f'http://127.0.0.1:{port}')))
            self.assertEqual(asked.await_args.args[1:], ('theirs:70b', f'http://127.0.0.1:{port}'))
            self.assertTrue(asyncio.run(ollama.leave(f'http://127.0.0.1:{port}')))
        finally:
            server.kill()
        self.assertTrue(asyncio.run(ollama.leave(f'http://127.0.0.1:{port}')), 'it was closed')


class Streamed(unittest.TestCase):
    """The answer for the conversation on the page, between Ollama and the browser."""
    def test_a_broken_answer_is_an_error_without_its_words(self):
        word, end = 'Zwetschgenkuchen', b'\n'
        line = lambda **part: json.dumps(part).encode() + end
        begun = line(message={'content': word})

        async def asked(body, status=200):
            async def chat(request):
                return web.Response(status=status, body=body)
            app, parts = web.Application(), []
            app.router.add_post('/api/chat', chat)

            async def take(part):
                parts.append(part)
            async with TestServer(app) as server, ClientSession() as session:
                with mock.patch.object(ollama, 'HOST', str(server.make_url('/')).rstrip('/')):
                    try:
                        await ollama.write(session, 'big:35b', [{'role': 'user', 'content': word}], context=9, stay=9, take=take)
                    except RuntimeError as exc:
                        # Ollama can quote the question. Only detail has that, for the page that asked. Nothing that is written into a log does.
                        self.assertNotIn(word, repr([exc, exc.__cause__, exc.__context__, {k: v for k, v in vars(exc).items() if k != 'detail'}]))
                        self.assertLessEqual(len(exc.detail), 300)
                        return len(parts), str(exc)
            return len(parts), None
        memory, other = '記憶體不夠載入這個模型，請關掉不用的大程式再試一次。', 'Ollama 沒有完成這次回答。'
        for name, body, status, wanted in (('whole', begun + end + begun + line(done=True), 200, (3, None)), ('cut off', begun, 200, (1, other)), ('nothing', b'', 200, (0, other)),
                                           ('no JSON', begun + word.encode() + end, 200, (1, other)), ('no object', b'"' + word.encode() + b'"' + end, 200, (0, other)),
                                           ('a very long line', line(message={'content': word * 40000}) + line(done=True), 200, (2, None)), ('no Ollama', word.encode() * 20000, 404, (0, other)),
                                           ('an error', line(error=word), 200, (0, other)), ('no memory', line(error=f'{word}: out of Memory'), 500, (0, memory)), ('no memory behind a word', begun + line(error='out of memory'), 200, (1, memory))):
            with self.subTest(name):
                self.assertEqual(asyncio.run(asked(body, status)), wanted)

    def test_a_page_hears_a_sign_of_life_until_the_end(self):
        import noctq_talk
        sent, closed = [], []

        async def scenario():
            async def write(part):
                sent.append(part)
            q = noctq_talk.Question()
            q.tell('load')
            page = asyncio.ensure_future(q.listen(write, lambda: bool(closed)))
            await asyncio.sleep(.5)
            self.assertGreater(len(sent), 2)
            self.assertEqual([p for p in sent if p != {'state': 'load'}], [])
            await q.send({'text': '好'})
            await asyncio.sleep(.5)
            before = sent.index({'text': '好'})  # One more sign can have come just before it.
            self.assertEqual([p for p in sent[:before] if p != {'state': 'load'}], [])
            self.assertGreater(len(sent), before + 2, 'also between two words, so that the page can tell a dead connection from a slow model')
            self.assertEqual([p for p in sent[before + 1:] if p != {'on': True}], [])
            closed.append(True)
            await asyncio.wait_for(page, 2)
            late = []

            async def again(part):
                late.append(part)
            await q.send({'text': '啊'})
            await q.send({'done': 'stop'})
            await q.listen(again, lambda: False, late=True)
            self.assertEqual(late, [{'state': 'load'}, {'text': '好啊', 'anew': True}, {'done': 'stop'}])
        with mock.patch.multiple(noctq_talk, SIGN=.1, LOOK=.02):
            asyncio.run(scenario())

    @unittest.skipUnless(os.name == 'nt', 'the table of characters comes from Windows')
    def test_simplified_characters_of_an_answer_are_put_right_at_its_end(self):
        import noctq_talk

        async def told(*pieces, **how):
            sent = []

            async def write(part):
                sent.append(part)
            q = noctq_talk.Question(**how)
            for piece in pieces:
                await q.send({'text': piece})
            await q.send({'done': 'stop'})
            await q.listen(write, lambda: False)
            return [p for p in sent if 'state' not in p]
        self.assertEqual(asyncio.run(told('兩个人', '站在門口。')), [{'text': '兩個人站在門口。', 'anew': True}, {'done': 'stop'}])
        self.assertEqual(asyncio.run(told('兩個人', '。')), [{'text': '兩個人'}, {'text': '。'}, {'done': 'stop'}], 'nothing is sent again without a reason')
        self.assertEqual(asyncio.run(told('兩个人。', simplified=True)), [{'text': '兩个人。'}, {'done': 'stop'}])


class PicturesOfAGroup(unittest.TestCase):
    def test_a_picture_is_made_for_the_model(self):
        import noctq_talk
        with tempfile.TemporaryDirectory() as folder:
            files = {name: Path(folder) / f'{name}.png' for name in ('large', 'clear', 'thin', 'broken')}
            Image.new('RGB', (3840, 2160), 'red').save(files['large'])
            Image.new('RGBA', (400, 400), (0, 0, 0, 0)).save(files['clear'])
            Image.new('RGB', (20, 3000), 'red').save(files['thin'])
            files['broken'].write_bytes(b'\x89PNG and nothing else')
            board = types.SimpleNamespace(get=lambda jid: jid if jid in files else None, result_file=lambda row: files.get(row), reference_file=lambda row, key: files.get(row))

            def made(name, tag='12', area=1600, of='result'):
                data = noctq_talk.shot(board, {'id': name, 'of': of, 'tag': tag, 'area': area})
                return data and Image.open(io.BytesIO(base64.b64decode(data)))
            large = made('large')
            self.assertAlmostEqual(large.width * large.height / 1024, 1600, delta=10)
            bar = large.height - round(large.width * 9 / 16)
            self.assertAlmostEqual(bar / large.height, 1 / 17, delta=.005)
            self.assertGreater(large.getpixel((large.width // 2, bar + 6))[0], 240, 'the picture begins right below the bar')
            self.assertNotEqual(made('large', 'B5').crop((0, 0, 200, bar)).tobytes(), large.crop((0, 0, 200, bar)).tobytes(), 'every number looks different')
            self.assertEqual(made('large', '').size, (round(3840 * (1600 * 1024 / (3840 * 2160 * 17 / 16)) ** .5), round(2160 * (1600 * 1024 / (3840 * 2160 * 17 / 16)) ** .5)), 'without a number there is no bar')
            clear = made('clear', of='reference')
            self.assertEqual((clear.size, clear.getpixel((200, 300))), ((400, 428), (255, 255, 255)), 'it is not enlarged, and what is transparent is white')
            self.assertEqual(made('thin', area=10).width, 8)
            self.assertEqual((made('broken'), made('gone')), (None, None))

    def test_an_engine_says_that_there_is_no_room(self):
        import noctq_ollama
        for words, found in (('request (40960 tokens) exceeds the available context size (32768 tokens)', {'read': 40960, 'context': 32768}), ('the input length exceeds the context length', {}), ('prompt is too long for this context', {}),
                             ('prompt (40000 tokens) leaves no room to answer in the context (32768); requests are never truncated', {'read': 40000, 'context': 32768}),
                             ('context deadline exceeded', None), ('model requires more system memory (30 GiB) than is available (9 GiB)', None), ('', None)):
            with self.subTest(words):
                self.assertEqual(noctq_basalt.too_long(words), found)
                self.assertEqual((noctq_ollama.why(words).long, noctq_basalt.told('x', {'error': {'message': words}}).long), (found, found))
                self.assertEqual(str(noctq_ollama.why(words)) == noctq_basalt.TOO_LONG, found is not None)


class Weighed(unittest.TestCase):
    def test_every_verdict_becomes_a_number(self):
        import noctq_ollama
        sure = [{'token': '對\n', 'logprob': -.22}, {'token': '錯\n', 'logprob': -1.61}]
        tokens = [{'token': '1｜'}, {'token': '對\n', 'logprob': -.22, 'top_logprobs': sure}, {'token': '2'}, {'token': '｜'}, {'token': '錯', 'logprob': -.1}]
        self.assertEqual(noctq_ollama.weighed(tokens, '錯', '對'), '1｜0.20\n2｜1.00')

    def test_a_verdict_in_a_thought_is_none(self):
        told = lambda *words: [{'token': word, 'logprob': -.1} for word in words]
        tokens = told('先', '看', '：', '錯', '，', '不', '對', '1', '｜', '對', '\n')
        self.assertEqual([t['token'] for t in ollama.behind(tokens, '1｜對\n')], ['1', '｜', '對', '\n'])
        self.assertEqual((ollama.behind(tokens, ''), ollama.behind([], '1｜對'), ollama.behind(told('1｜對'), '1｜對')), ([], [], told('1｜對')))


class Effort(unittest.TestCase):
    """How much a model can think is kept in the words of the page."""
    def setUp(self):
        self.file = Path(self.enterContext(tempfile.TemporaryDirectory())) / 'new' / 'thinking.json'
        self.enterContext(mock.patch.object(effort, 'FILE', self.file))

    def test_every_engine_says_it_in_its_own_way(self):
        for said, wanted in ((['xhigh', 'high', 'low', 'none'], ['off', 'low', 'high', 'xhigh']), ([False, True], ['off', 'on']), (['none'], []), ([False], []), ([True], []), ([], []), (['high'], []),
                             ([True, 'max', 'high', 'low'], ['low', 'high', 'max']), ([False, 'high', 'huge', 'low'], ['off', 'low', 'high', 'huge'])):
            with self.subTest(said=said):
                effort.keep('a', said)
                self.assertEqual(effort.levels('a'), wanted)
        self.assertIsNone(effort.levels('b'), 'nobody has asked yet')

    def test_an_ollama_says_it_in_two_ways(self):
        for shown, wanted in (({'capabilities': ['thinking'], 'thinking': {'values': ['low', 'high'], 'default': 'high'}}, ['low', 'high']), ({'capabilities': ['vision', 'thinking']}, ['off', 'on']), ({'capabilities': ['vision']}, []),
                              ({}, []), ({'capabilities': None, 'thinking': {'values': [False]}}, []), ({'capabilities': ['thinking'], 'thinking': {}}, ['off', 'on'])):
            with self.subTest(shown=shown):
                effort.keep_shown('a', shown)
                self.assertEqual(effort.levels('a'), wanted)

    def test_a_level_that_the_model_does_not_have_counts_for_nothing(self):
        effort.keep('a', ['none', 'low', 'high'])
        self.assertEqual([effort.usable(*ask) for ask in (('a', 'high'), ('a', 'off'), ('a', None), ('a', 'max'), ('b', 'high'), (None, 'high'))], ['high', None, None, None, None, None])

    def test_many_models_can_be_told_at_once(self):
        with ThreadPoolExecutor(8) as pool:
            list(pool.map(lambda n: effort.keep(f'{n}', ['none', 'low']), range(24)))
        self.assertEqual([effort.levels(f'{n}') for n in range(24)], [['off', 'low']] * 24)
        self.assertEqual([p.name for p in self.file.parent.iterdir()], ['thinking.json'], 'nothing half-written stays')

    def test_a_broken_file_counts_as_none_and_is_written_anew(self):
        self.file.parent.mkdir()
        for text in ('{', '[]', '{"a": 3}'):
            self.file.write_text(text)
            self.assertIsNone(effort.levels('a'))
        effort.keep('a', [True, False])
        self.assertEqual(json.loads(self.file.read_text('utf-8')), {'a': ['off', 'on']})

    def test_a_level_is_a_word_of_the_engine(self):
        self.assertEqual([ollama.how_much(level) for level in ('on', 'high', None)], [True, 'high', False])
        self.assertEqual([noctq_basalt.how_much(level) for level in ('high', None)], [{'reasoning_effort': 'high'}, {'enable_thinking': False}])


if __name__ == '__main__':
    unittest.main()
