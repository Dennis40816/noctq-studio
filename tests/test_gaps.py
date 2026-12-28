"""The gaps of a style, such as [髮色]: which there are, and what stands in them when the picture is drawn."""
import asyncio
import sys
import unittest
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_gaps as gaps
import noctq_stop
from noctq_comfy import ComfyUnavailable


class Gaps(unittest.TestCase):
    def fill(self, text, answer, brief='一隻貓'):
        asked = []

        async def ask(payload, helper):
            asked.append(payload)
            if isinstance(answer, Exception):
                raise answer
            return {'values': {k: answer[k] for k in payload['values']}}
        return asyncio.run(gaps.fill({'name': '卡片', 'text': text, 'soft': True}, brief, None, ask)), asked

    def test_which_there_are(self):
        self.assertEqual(gaps.names('[髮色]的人，[髮色]和[eye color]，[1]、[]、a[0]'), ['髮色', 'eye color'])

    def test_the_words_go_into_them_and_the_rest_stays(self):
        got, asked = self.fill('[髮色]頭髮，[場景]', {'髮色': '黑', '場景': '海邊'})
        self.assertEqual(got, {'name': '卡片', 'text': '黑頭髮，海邊', 'soft': True})
        self.assertEqual((len(asked), asked[0]['brief']), (1, '一隻貓'))

    def test_many_gaps_take_more_than_one_question(self):
        names = [f'空格{x}' for x in '一二三四五六七八九十甲乙丙丁戊己庚辛']
        got, asked = self.fill('，'.join(f'[{n}]' for n in names), {n: n[2:] for n in names})
        self.assertEqual((got['text'], [len(a['values']) for a in asked]), ('，'.join(n[2:] for n in names), [16, 2]))
        self.assertNotIn('[空格一]', asked[1]['template'])

    def test_when_nobody_can_be_asked_the_gap_goes(self):
        for trouble in (ComfyUnavailable('x'), TimeoutError(), OSError('gone')):
            self.assertEqual(self.fill('水彩，[顏色]，紙的紋理。[場景]', trouble)[0]['text'], '水彩，紙的紋理。', trouble)
        self.assertEqual(self.fill('[顏色]', TimeoutError())[0]['text'], '卡片')

    def test_an_answer_without_words_ends_it(self):
        for trouble in (RuntimeError('模型未完成所有空欄。'), ValueError('x')):
            with self.assertRaisesRegex(gaps.Open, '「卡片」還有空格要你自己填：顏色。'):
                self.fill('水彩，[顏色]', trouble)

    def test_a_stop_is_a_stop(self):
        with self.assertRaises(noctq_stop.Stopped):
            self.fill('水彩，[顏色]', noctq_stop.Stopped())


if __name__ == '__main__':
    unittest.main()
