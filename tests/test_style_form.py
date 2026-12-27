"""The common form of a style: what the model gets, and what the program finds in its answer."""
import asyncio
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
import noctq_gaps as gaps
import noctq_stop
import noctq_style_form as form

SPOKEN = '水彩插畫，[角色] 在 [場景]，柔和的 [光線]，[髮色]頭髮，筆觸要看得到，紙紋明顯。'
FORMED = '水彩插畫。筆觸看得到，柔和的 [光線]，紙紋明顯。\n[角色] 在 [場景]，[髮色]頭髮。'


def said(text, apart=(), open=()):
    return {'text': text, 'apart': list(apart), 'open': list(open)}


class Rewriting(unittest.TestCase):
    def ask(self, text, *answers, **ways):
        """The result, and every question that was asked. An error among the answers is raised in its turn."""
        asked, left = [], list(answers)

        async def ask(system, user, **how):
            asked.append({'system': system, 'user': user, **how})
            now = left.pop(0) if len(left) > 1 else left[0]
            if isinstance(now, Exception):
                raise now
            return now if isinstance(now, str) else json.dumps(now, ensure_ascii=False), True
        return asyncio.run(form.rewrite(text, ask=ask, **ways)), asked

    def test_the_text_comes_in_the_form_and_the_rest_in_a_list(self):
        got, asked = self.ask('水彩那種，淡淡的，一個銀髮的女生，高畫質', said('水彩畫。顏色淡淡的。', ['一個銀髮的女生', '高畫質'], ['質感', '線條']))
        self.assertEqual({k: got[k] for k in ('text', 'apart', 'open', 'missing', 'added', 'same')},
                         {'text': '水彩畫。顏色淡淡的。', 'apart': ['一個銀髮的女生', '高畫質'], 'open': ['線條', '質感'], 'missing': [], 'added': [], 'same': False})
        self.assertEqual((len(asked), asked[0]['user'], asked[0]['temperature'] if 'temperature' in asked[0] else .2), (1, 'Text:\n水彩那種，淡淡的，一個銀髮的女生，高畫質', .2))
        self.assertEqual(asked[0]['system'], form.SYSTEM)

    def test_every_gap_has_to_come_back(self):
        got, asked = self.ask(SPOKEN, said(FORMED))
        self.assertEqual((got['missing'], len(asked)), ([], 1))
        self.assertEqual(set(gaps.names(got['text'])), set(gaps.names(SPOKEN)))
        # One is gone: it is asked for once more, by its name.
        got, asked = self.ask(SPOKEN, said(FORMED.replace('，[髮色]頭髮', '')), said(FORMED))
        self.assertEqual((got['text'], got['missing'], len(asked)), (FORMED, [], 2))
        self.assertIn('letter by letter: [髮色]', asked[1]['user'])
        # Gone again: the person sees the text, and which gap is missing.
        got, asked = self.ask(SPOKEN, said(FORMED.replace('[髮色]', '[頭髮顏色]')))
        self.assertEqual((got['missing'], got['added'], len(asked)), (['[髮色]'], ['[頭髮顏色]'], 2))
        self.assertIn('exactly these: [角色], [場景], [光線], [髮色]', asked[1]['user'])
        # A gap among the things that were taken out is not in the text, so nobody could fill it.
        self.assertEqual(self.ask('水彩，[角色]在海邊', said('水彩。', ['[角色]在海邊']))[0]['missing'], ['[角色]'])

    def test_the_better_one_of_two_answers_counts(self):
        one = said(FORMED.replace('[髮色]', ''))
        for second in (said('水彩插畫。'), 'not finished {', RuntimeError('gone'), TimeoutError()):
            got, asked = self.ask(SPOKEN, one, second)
            self.assertEqual((got['missing'], len(asked)), (['[髮色]'], 2), second)
        with self.assertRaises(noctq_stop.Stopped):
            self.ask(SPOKEN, one, noctq_stop.Stopped())

    def test_a_gap_in_other_brackets_or_characters_is_the_same_gap(self):
        got, asked = self.ask(SPOKEN, said(FORMED.replace('[髮色]', '【发色】').replace('[場景]', '［場景］')))
        self.assertEqual((got['text'], len(asked)), (FORMED, 1))
        got, _ = self.ask('水彩，[发色]的人', said('水彩。\n[髮色]的人。'))
        self.assertEqual(got['text'], '水彩。\n[发色]的人。', 'as the person wrote it, or what was filled in finds its gap no more')

    def test_the_characters_are_those_of_the_person(self):
        self.assertEqual(self.ask('水彩，顏色很淡，線條很細', said('水彩畫。线条很细，颜色很淡。'))[0]['text'], '水彩畫。線條很細，顏色很淡。')
        self.assertEqual(self.ask('水彩，颜色很淡，线条很细', said('水彩画。线条很细，颜色很淡。'))[0]['text'], '水彩画。线条很细，颜色很淡。')

    def test_reference_pictures_and_quotations_are_kept_too(self):
        text = '和參考圖相同的畫法：線條照 pic1，顏色照 pic2，右下角有「夏」字'
        got, asked = self.ask(text, said('線條照 pic1。'), said('和參考圖相同的畫法。線條照 pic1，顏色照 pic2。', ['右下角有「夏」字']), pictures=True)
        self.assertEqual((got['missing'], len(asked)), ([], 2))
        self.assertIn('pic2, 「夏」', asked[1]['user'])
        self.assertTrue(asked[0]['system'].endswith(form.PICTURES))

    def test_the_sentence_of_a_trained_file_stays(self):
        trained, text = '日系 2.5D 厚塗插畫', '日系 2.5D 厚塗插畫，沒有描邊線，棕色短髮，整體偏暖'
        got, asked = self.ask(text, said('日系2.5D厚塗插畫。沒有描邊線，整體偏暖。', ['棕色短髮'], ['質感']), lora=True, trained=trained + '。')
        self.assertEqual((got['text'], got['open']), ('日系 2.5D 厚塗插畫。沒有描邊線，整體偏暖。', []))
        self.assertIn('trained with it: 日系 2.5D 厚塗插畫. Behind', asked[0]['system'])
        for answer, right in (('日系2.5D厚塗插畫，沒有描邊線。整體偏暖。', '日系 2.5D 厚塗插畫。沒有描邊線。整體偏暖。'), ('沒有描邊線，整體偏暖。', '日系 2.5D 厚塗插畫。沒有描邊線，整體偏暖。')):
            self.assertEqual(self.ask(text, said(answer, ['棕色短髮']), lora=True, trained=trained)[0]['text'], right)
        self.assertEqual(self.ask('NQO wash, warm', said('NQO Wash. Warm.'), lora=True, trained='NQO wash')[0]['text'], 'NQO wash. Warm.')
        # Nothing else is there: no model is needed.
        got, asked = self.ask(' 日系 2.5D 厚塗插畫。', said('x'), lora=True, trained=trained)
        self.assertEqual((got['same'], got['text'], asked), (True, '日系 2.5D 厚塗插畫。', []))
        # Somebody wrote something else for this file.
        got, asked = self.ask('厚塗，偏暖', said('厚塗插畫。偏暖。'), lora=True, trained=trained)
        self.assertEqual(got['text'], '厚塗插畫。偏暖。')
        self.assertIn('first sentence is the medium and the kind of picture', asked[0]['system'])

    def test_what_has_the_form_already_is_the_same(self):
        self.assertTrue(self.ask('水彩畫。邊緣柔軟。', said('水彩畫。邊緣柔軟'))[0]['same'])
        self.assertFalse(self.ask('水彩畫。邊緣柔軟。一隻貓', said('水彩畫。邊緣柔軟。', ['一隻貓']))[0]['same'])

    def test_the_lost_words_are_named(self):
        text = '水彩，淡淡的粉紫，紙紋明顯，線條細細的，背景糊糊的就好'
        got = self.ask(text, said('水彩畫。線條細，淡淡的粉紫，背景模糊。'))[0]
        self.assertEqual(got['lost'], ['紙紋明顯'], 'what was only said in other words is not among them')
        self.assertEqual(self.ask('Oil paint, visible brush strokes and 3 colours', said('Oil paint. Visible strokes.'))[0]['lost'], ['brush', '3', 'colours'])
        self.assertEqual(self.ask(SPOKEN, said(FORMED))[0]['lost'], [])

    def test_an_answer_of_another_shape(self):
        got = self.ask('水彩，一隻貓', {'text': ' 水彩畫。 \n\n', 'apart': '一隻貓', 'open': None, 'more': 1})[0]
        self.assertEqual((got['text'], got['apart'], got['open']), ('水彩畫。', ['一隻貓'], []))
        for wrong in ('', '[]', said(' '), {'text': 3}):
            with self.assertRaises(RuntimeError):
                self.ask('水彩', wrong)
        with self.assertRaises(ValueError):
            self.ask('  ', said('x'))

    def test_a_long_text_gets_room(self):
        _, short = self.ask('水彩', said('水彩'))
        _, long = self.ask('水彩，' * 1300, said('水彩'))
        self.assertEqual([(a[0]['tokens'], a[0]['context']) for a in (short, long)], [(600, 8192), (11700, 32768)])


if __name__ == '__main__':
    unittest.main()
