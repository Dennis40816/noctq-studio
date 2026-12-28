"""The common form of a style: what the model gets, and what the program finds in its answer."""
import asyncio
import json
import sys
import unittest
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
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
        # Gone again: the program puts it back. The one with another name is not from the person, and the page says so.
        got, asked = self.ask(SPOKEN, said(FORMED.replace('[髮色]', '[頭髮顏色]')))
        self.assertEqual((got['text'], got['missing'], got['added'], len(asked)), (FORMED.replace('[髮色]頭髮。', '[頭髮顏色]頭髮，[髮色]頭髮。'), [], ['[頭髮顏色]'], 2))
        self.assertIn('exactly these: [角色], [場景], [光線], [髮色]', asked[1]['user'])
        # A gap among the things that were taken out is not in the text, so nobody could fill it. It is asked for as well.
        got, asked = self.ask('水彩，[角色]在海邊', said('水彩。', ['[角色]在海邊']), said('水彩。\n[角色]在海邊。'))
        self.assertEqual((got['text'], got['apart'], len(asked)), ('水彩。\n[角色]在海邊。', [], 2))

    def test_a_gap_that_does_not_come_back_is_put_on_the_last_line(self):
        """Qwen4 counted 頭髮是[髮色] among what belongs to one picture, also when it was asked for once more."""
        text = '色鉛筆老繪本風格，線條細細的咖啡色不要黑色，然後有一隻狐狸在森林裡喝茶，頭髮是[髮色]'
        got, asked = self.ask(text, said('色鉛筆老繪本風格。線條細細的咖啡色，不要黑色。', ['有一隻狐狸在森林裡喝茶', '頭髮是[髮色]']))
        self.assertEqual({k: got[k] for k in ('text', 'apart', 'missing', 'added', 'lost', 'fresh')},
                         {'text': '色鉛筆老繪本風格。線條細細的咖啡色，不要黑色。\n頭髮是[髮色]。', 'apart': ['有一隻狐狸在森林裡喝茶'], 'missing': [], 'added': [], 'lost': [], 'fresh': []})
        self.assertEqual(len(asked), 2, 'the model is asked first')
        for text, answer, apart, wanted, left in (
                ('水彩，狐狸在喝茶，牠的毛是[毛色]，戴著帽子', '水彩畫。', ['狐狸在喝茶，牠的毛是[毛色]，戴著帽子'], '水彩畫。\n牠的毛是[毛色]。', ['狐狸在喝茶', '戴著帽子']),  # Only its own clause leaves the list.
                ('水彩，[場景]，頭髮是[髮色]', '水彩畫。\n[場景]。', [], '水彩畫。\n[場景]，頭髮是[髮色]。', []),  # The last line is there already.
                ('水彩，人物都是大眼睛，[表情]', '水彩畫。\n人物都是大眼睛。', [], '水彩畫。\n人物都是大眼睛。\n[表情]。', []),  # And this one is about all people.
                ('版畫，一個[人物]穿著[衣服]在[地點]', '版畫。\n[人物]，[地點]。', [], '版畫。\n[人物]，[地點]，穿著[衣服]。', []),  # The other gaps of the clause do not come twice.
                ('版畫，[人物]和3個[東西]', '版畫。\n[人物]。', [], '版畫。\n[人物]，和3個[東西]。', []),
                ('水彩，頭髮是[髮色]，眉毛也是[髮色]', '水彩畫。', ['頭髮是[髮色]'], '水彩畫。\n頭髮是[髮色]，眉毛也是[髮色]。', []),  # And the clause that the list forgot.
                ('水彩，頭髮是[髮色]', '水彩畫。', ['[髮色]'], '水彩畫。\n頭髮是[髮色]。', []),  # The words are those of the person, whatever the model made of them.
                ('水彩，頭髮是[髮色]', '水彩畫。', ['頭髮不是[髮色]'], '水彩畫。\n頭髮是[髮色]。', []),
                ('水彩，有3隻[動物]', '水彩畫。', ['有5隻[動物]'], '水彩畫。\n有3隻[動物]。', []),
                ('水彩，狐狸有3根尾巴，毛是[毛色]', '水彩畫。', ['狐狸的3根尾巴是[毛色]'], '水彩畫。\n毛是[毛色]。', ['狐狸的3根尾巴是[毛色]']),  # What stands nowhere else stays in the list.
                ('水彩，畫一隻狐狸頭髮是[髮色]在喝茶', '水彩畫。', ['一隻狐狸在喝茶', '頭髮是[髮色]'], '水彩畫。\n頭髮是[髮色]。', ['一隻狐狸在喝茶']),  # No comma, and the model cut it well.
                ('水彩，畫一隻狐狸頭髮是[髮色]在喝茶', '水彩畫。', ['頭髮是[髮色]'], '水彩畫。\n畫一隻狐狸頭髮是[髮色]在喝茶。', []),  # Here it lost the fox.
                ('水彩，牌子寫著「歡迎，[名字]」（大字，[顏色]），暖色', '水彩畫。暖色。', [], '水彩畫。暖色。\n牌子寫著「歡迎，[名字]」（大字，[顏色]）。', []),  # What belongs together stays together.
                ('水彩，柔和的[光線]，紙紋明顯', '水彩畫。柔和的光線，紙紋明顯。', [], '水彩畫。柔和的[光線]，紙紋明顯。', []),  # Only the brackets were gone, so the words do not come twice.
                ('水彩，[場景]，背景留白多', '水彩畫。場景留白多。', [], '水彩畫。場景留白多。\n[場景]。', []),  # But this 場景 is another word for 背景.
                ('Woodcut, a [subject] wearing [outfit], hair is [hair color], a fox', 'Woodcut.\nA [subject].', ['a fox, hair is [hair color]'], 'Woodcut.\nA [subject], wearing [outfit], hair is [hair color].', ['a fox'])):
            with self.subTest(text):
                got, _ = self.ask(text, said(answer, apart))
                self.assertEqual((got['text'], got['apart'], got['missing'], got['added']), (wanted, left, [], []))

    def test_the_better_one_of_two_answers_counts(self):
        one = said(FORMED.replace('[髮色]', ''))
        for second in (said('水彩插畫。'), 'not finished {', RuntimeError('gone'), TimeoutError()):
            got, asked = self.ask(SPOKEN, one, second)
            self.assertEqual((got['text'], got['missing'], len(asked)), (one['text'][:-1] + '，[髮色]頭髮。', [], 2), second)
        with self.assertRaises(noctq_stop.Stopped):
            self.ask(SPOKEN, one, noctq_stop.Stopped())

    def test_a_gap_in_other_brackets_or_characters_is_the_same_gap(self):
        got, asked = self.ask(SPOKEN, said(FORMED.replace('[髮色]', '【发色】').replace('[場景]', '［場景］')))
        self.assertEqual((got['text'], len(asked)), (FORMED, 1))
        # It stands where the trained sentence is put back, so it goes with it. It is asked for again, and then put back.
        text = '日系厚塗插畫，[髮色]頭髮，偏暖'
        got, asked = self.ask(text, said('[髮色]日系的厚塗插畫。偏暖。'), lora=True, trained='日系厚塗插畫')
        self.assertEqual((got['text'], got['missing'], len(asked)), ('日系厚塗插畫。偏暖。\n[髮色]頭髮。', [], 2))
        got, _ = self.ask(text, said('[髮色]日系的厚塗插畫。偏暖。'), said('日系的厚塗插畫。[髮色]頭髮，偏暖。'), lora=True, trained='日系厚塗插畫')
        self.assertEqual((got['text'], got['missing']), ('日系厚塗插畫。[髮色]頭髮，偏暖。', []))
        got, _ = self.ask('水彩，[发色]的人', said('水彩。\n[髮色]的人。'))
        self.assertEqual(got['text'], '水彩。\n[发色]的人。', 'as the person wrote it, or what was filled in finds its gap no more')

    def test_the_characters_are_those_of_the_person(self):
        self.assertEqual(self.ask('水彩，顏色很淡，線條很細', said('水彩畫。线条很细，颜色很淡。'))[0]['text'], '水彩畫。線條很細，顏色很淡。')
        self.assertEqual(self.ask('水彩，颜色很淡，线条很细', said('水彩画。线条很细，颜色很淡。'))[0]['text'], '水彩画。线条很细，颜色很淡。')

        # Most characters are the same in both. Each one that the person wrote stays, in Japanese too.
        for text in ('水彩插画，柔和光影，暖色，背景留白，古典', '水彩画風、線は細い、淡い色'):
            got = self.ask(text, said(text.replace('，', '。', 1), ['插画']))[0]
            self.assertEqual((got['text'], got['lost']), (text.replace('，', '。', 1), []))
        self.assertEqual(self.ask('水彩插畫，粗紋畫紙，一張画', said('水彩插画。粗纹画纸，一張画。'))[0]['text'], '水彩插畫。粗紋畫紙，一張畫。', 'one slip does not count')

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

    def test_a_not_that_went_is_missing(self):
        text = '水彩，沒有輪廓線，沒有陰影，不是黑色，不太亮'
        wrong, right = '水彩畫。輪廓線，沒有陰影，黑色，不太亮。', '水彩畫。沒有輪廓線、陰影，不是黑色，不太亮。'
        got, asked = self.ask(text, said(wrong), said(right))
        self.assertEqual((got['text'], got['missing'], got['lost'], len(asked)), (right, [], [], 2))
        self.assertIn('letter by letter: 沒有輪廓線, 不是黑色', asked[1]['user'])
        got, _ = self.ask(text, said(wrong))
        self.assertEqual((got['missing'], got['lost']), (['沒有輪廓線', '不是黑色'], []))
        self.assertEqual(self.ask('no outlines, not too dark, no texture', said('Outlines, dark. No texture.'))[0]['missing'], ['no outlines', 'not too dark'])
        # Said in other words it is there, and a word like 不過, 非常 or 特別 is none.
        for text, new in (('水彩，不要太多顏色，沒有輪廓線', '水彩畫。無輪廓線，顏色不多。'), ('邊邊不要太整齊', '邊緣不太整齊。'), ('Flat, no outlines', 'Flat. Without any outline.'), ('没有轮廓线', '没有轮廓线。'),
                          ('線條非常細，不過特別柔和，不同的粗細', '線條細，柔和，粗細有變化。')):
            got, asked = self.ask(text, said(new))
            self.assertEqual((got['missing'], len(asked)), ([], 1), text)
        # Gone altogether it is among the lost words, with its "not".
        self.assertEqual(self.ask('水彩，沒有輪廓線，暖色', said('水彩畫。暖色。'))[0]['lost'], ['沒有輪廓線'])

    def test_a_number_is_a_whole_number(self):
        for text, new, missing in (('只用3種顏色', '只用13種顏色。', ['3種顏色']), ('只用3種顏色，線寬13px', '只用13種顏色。線寬13px。', ['3種顏色']), ('水彩，三種顏色', '水彩畫。五種顏色。', ['三種顏色']), ('線寬2.5px', '線寬25px。', ['2.5px'])):
            got, asked = self.ask(text, said(new))
            self.assertEqual((got['missing'], len(asked)), (missing, 2), text)
        for text, new in (('只用3種顏色', '只用三種顏色。'), ('十二種顏色', '12種顏色。'), ('2 tones', 'Two tones.')):
            self.assertEqual([self.ask(text, said(new))[0][k] for k in ('missing', 'lost', 'fresh')], [[], [], []], text)

    def test_new_words_are_named(self):
        got = self.ask('水彩，淡淡的', said('水彩畫。色調淡淡的，金色長髮的少女，霓虹燈，5種顏色。', ['穿著制服']))[0]
        self.assertEqual(got['fresh'], ['金色長髮的少女', '霓虹燈', '5種顏色'], 'what belongs to the form is not among them')
        self.assertEqual(got['apart'], [], 'nobody wrote it, so it is not shown as words of the person')
        self.assertEqual(self.ask(SPOKEN, said(FORMED))[0]['fresh'], [])
        # An invented piece does not hide what is really lost. A piece that was only turned round is still one of the person.
        got = self.ask('水彩，一個女生穿紅外套，黃昏在海邊', said('水彩畫。', ['女生穿著藍色制服', '海邊、黃昏']))[0]
        self.assertEqual((got['apart'], got['lost']), (['海邊、黃昏'], ['女生穿紅外套']))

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
        text = '水彩，' * 1299 + '最後一句'
        _, long = self.ask(text, said('水彩，最後一句'))
        self.assertEqual(long[0]['user'], 'Text:\n' + text, 'all of it is sent')
        self.assertEqual([(a[0]['tokens'], a[0]['context']) for a in (short, long)], [(600, 8192), (11703, 32768)])


if __name__ == '__main__':
    unittest.main()
