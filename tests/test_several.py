"""One description out of several drafts, without a graphics card: what they agree on, what only one of them saw, what excludes one another, and what the last question makes of it."""
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app'), str(Path(__file__).resolve().parents[1] / 'tools')]
import alone  # noqa: E402, F401
import noctq_harness as harness
import noctq_training as training
import train_style as tool

KINDS = 'JUDGE INSTEAD OBEY REVISE LIST ABSENT SUPPLY POINT CLOSE WHOSE MIXED CLASH FINAL LOST SAME MORE'.split()  # Everything else writes a draft.


def lines(request):
    """[(number, phrase)] of a question."""
    return [(int(n), p) for n, p in re.findall(r'(?m)^(\d+)[.] (.*)$', request)]


def doubting(**likely):
    """Answers the check: a phrase with one of these words is wrong with this likelihood, and everything else is right."""
    return lambda request: ''.join(f'{n}｜{next((v for word, v in likely.items() if word in p), 0):.2f}\n' for n, p in lines(request))


def naming(*words):
    """Answers with the numbers of the phrases that hold these words, in one line for every group of words."""
    return lambda request: '\n'.join('｜'.join(str(n) for n, p in lines(request) if any(w in p for w in group)) for group in words) or '無'


class Several(unittest.TestCase):
    FIRST = '人物：一位少年，坐著\n頭髮：黑色短髮\n眼睛：棕色眼睛看著畫面左下方\n衣服：藍色外套\n背景：咖啡店'
    SAID = '一位少年，坐著，黑色短髮，棕色眼睛看著畫面左下方，藍色外套，咖啡店'

    HINT = '她叫小夜，手上是長笛，目光看向右邊'

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(mock.patch.multiple(training, HOME=self.root / 'style-training', LORAS=self.root / 'loras', CONFIG=mock.Mock(large={'ollama': 'own-qwen4:32k'}, vision_model='')))
        self.enterContext(mock.patch.object(tool, 'CONFIG', mock.Mock(large={'ollama': 'own-qwen4:32k'}, helper_clip='', keep_model_seconds=0)))
        self.enterContext(mock.patch.object(tool, 'smaller', lambda data, look: b''))
        self.enterContext(mock.patch.object(tool, 'say'))
        self.enterContext(mock.patch.object(tool.LEASE, 'cool'))
        self.enterContext(mock.patch.object(tool, 'measure'))  # It asks ComfyUI.
        self.enterContext(mock.patch.multiple(tool, LOOK_AGAIN=.01, BREATH=.01, LONGEST=.01))
        self.folder = training.HOME / '我的'
        self.folder.mkdir(parents=True)
        self.asked = []
        self.settle()

    def settle(self, **more):
        training.change(self.folder, {'去背': False, '描述模型': 'ollama', '檢查模型': 'ollama', '描述長度': 'usual', '指示語言': '原本', '自動修正': True, '寫幾份': 3, **more})

    def add(self, name='a.png', words=None):
        path = self.folder / name
        Image.new('RGB', (640, 480), (120, 90, 60)).save(path)
        if words is not None:
            path.with_suffix('.txt').write_text(words, 'utf-8')
        return path

    def model(self, **answers):
        """answers: by the kind of question, an answer, a list of them, or what makes one from the request. LIST and ABSENT find nothing unless they are given."""
        answers = {'JUDGE': doubting(), 'CLASH': '無', 'LOST': '無', 'ABSENT': '無', 'LIST': '無', 'POINT': '', 'CLOSE': '1｜無', 'WHOSE': '1｜本人\n2｜本人', 'MIXED': '無', 'SAME': '無', 'MORE': '無', 'OBEY': '1｜有', **answers}
        self.asked, self.requests = [], []

        async def ask(system, request, **how):
            kind = next((k for k in KINDS if system.startswith(harness.speak(getattr(harness, k), {'指示語言': self.language})[:150].split('%s')[0])), 'WRITE')
            self.asked.append(kind)
            self.requests.append((kind, system, request, how))
            said = answers[kind]
            said = said.pop(0) if isinstance(said, list) else said
            said = said(request) if callable(said) else said
            if isinstance(said, BaseException):
                raise said
            return said, True
        self.enterContext(mock.patch.object(tool, 'ask', ask))
        self.said = answers
        return answers

    language = '原本'

    def asks(self, kind):
        return [request for k, _, request, _ in self.requests if k == kind]

    def words(self, name='a.png'):
        return training.words_of(self.folder / name).replace('\n', '').replace('。', '，').strip('，')

    def row(self, n=0):
        return training.detail('我的')['pictures'][n]

    def test_what_the_drafts_agree_on_is_told_once(self):
        path = self.add()
        self.model(WRITE=[self.FIRST, self.FIRST.replace('黑色短髮', '短黑髮'), self.FIRST], FINAL=self.FIRST)
        tool.run('我的', 'describe')
        self.assertEqual(self.asked, ['POINT', 'WRITE', 'WRITE', 'WRITE', 'JUDGE', 'CLASH', 'FINAL'], 'the hands are looked for once, and what the facts say word for word needs no second look')
        self.assertEqual(len({how.get('seed') for k, *_, how in self.requests if k == 'WRITE'}), 3, 'every draft is another one')
        self.assertEqual([p for _, p in lines(self.asks('FINAL')[0])], self.SAID.split('，'), 'each fact once')
        self.assertEqual(training.words_of(path), '一位少年，坐著。\n黑色短髮。\n棕色眼睛看著畫面左下方。\n藍色外套。\n咖啡店。')
        row = self.row()
        self.assertEqual((row['merged'], row['fixes'], row['doubts'], row['checked']), ({'of': 3, 'whole': True, 'waits': False}, [], [], True), 'nothing is left to press')
        self.assertEqual(len(row['older']), 1, 'a draft that is the same as another one, or as the end, is there once')
        self.assertEqual(training.last('我的')['text'], tool.READY['merge'])
        self.assertFalse((self.folder / training.DRAFTS / 'a.png.json').exists())

    def test_what_only_one_draft_saw_stays_when_the_picture_shows_it(self):
        self.add()
        self.model(WRITE=[self.FIRST, self.FIRST + '\n補充：桌上有一杯拿鐵，木頭地板', self.FIRST.replace('咖啡店', '咖啡店的窗邊有盆栽')],
                   JUDGE=doubting(地板=.8), INSTEAD='7｜看不到', FINAL=lambda request: '人物：' + '，'.join(p for _, p in lines(request)))
        tool.run('我的', 'describe')
        self.assertEqual({*self.words().split('，')}, {*self.SAID.replace('咖啡店', '咖啡店的窗邊有盆栽').split('，'), '桌上有一杯拿鐵'}, 'and what tells more takes the place of what tells less')

    def test_of_what_excludes_one_another_the_most_likely_one_stays(self):
        self.add()
        right, stands = self.FIRST.replace('左下方', '右下方'), self.FIRST.replace('坐著', '站在門口')
        final = lambda request: '人物：' + '，'.join(p for _, p in lines(request))
        for likely, left, why in (({'左下方': .4, '右下方': .3, '站在': .3}, '左下方', 'two drafts count for more than a little less doubt'), ({'左下方': .5, '右下方': .1, '站在': .3}, '右下方', 'but not for more than a lot of it')):
            self.model(WRITE=[self.FIRST, right, stands], JUDGE=doubting(**likely), CLASH=naming(['坐著', '站在']), FINAL=final)
            tool.run('我的', 'describe', training.ALL)
            gone = {'左下方': '右下方', '右下方': '左下方'}[left]
            self.assertIn(left, self.words(), why)
            self.assertNotIn(gone, self.words())
            self.assertIn('坐著', self.words())
            self.assertNotIn('站在', self.words(), 'the model named these two')
            self.assertNotIn('INSTEAD', self.asked, 'the most likely one needs no other words')

    def test_no_second_way_to_look_comes_in(self):
        self.add()
        first = self.FIRST.replace('棕色眼睛看著畫面左下方', '棕色眼睛')
        self.model(WRITE=[self.FIRST, first + '\n眼睛：睫毛濃密', self.FIRST], JUDGE=doubting(睫毛=.9), INSTEAD='7｜雙眼看著鏡頭', FINAL=lambda request: '人物：' + '，'.join(p for _, p in lines(request)))
        tool.run('我的', 'describe')
        self.assertEqual(self.asked.count('INSTEAD'), 1)
        self.assertNotIn('鏡頭', self.words(), 'two drafts and the picture say something else')

    def test_the_more_drafts_agree_the_more_doubt_they_may_have(self):
        self.add()
        for drafts, stays in (([self.FIRST] * 3, True), ([self.FIRST, self.FIRST, self.FIRST.replace('藍色外套', '外套')], False)):
            self.model(WRITE=[*drafts], JUDGE=doubting(藍色外套=.45), INSTEAD=lambda request: ''.join(f'{n}｜看不到\n' for n, _ in lines(request)), FINAL=lambda request: '人物：' + '，'.join(p for _, p in lines(request)))
            tool.run('我的', 'describe', training.ALL)
            self.assertEqual('藍色外套' in self.words(), stays)

    def test_two_things_of_another_colour_may_both_be_there(self):
        self.add()
        cups = [self.FIRST + '\n補充：白色杯子', self.FIRST + '\n補充：藍色杯子']
        self.settle(寫幾份=2)
        for doubt, both in ((.05, True), (.3, False)):
            self.model(WRITE=[*cups], JUDGE=doubting(藍色杯子=doubt), FINAL=lambda request: '人物：' + '，'.join(p for _, p in lines(request)))
            tool.run('我的', 'describe', training.ALL)
            self.assertEqual(('白色杯子' in self.words(), '藍色杯子' in self.words()), (True, both))

    def test_a_line_that_names_nearly_everything_is_no_answer(self):
        self.add()
        self.model(WRITE=[self.FIRST, self.FIRST + '\n補充：桌上有一杯拿鐵', self.FIRST], CLASH='1｜2｜3｜4｜5｜6｜7', JUDGE=doubting(拿鐵=.15), FINAL=lambda request: '人物：' + '，'.join(p for _, p in lines(request)))
        tool.run('我的', 'describe')
        self.assertEqual(self.words(), self.SAID + '，桌上有一杯拿鐵')

    def test_what_the_last_question_adds_or_changes_is_looked_at(self):
        self.add()
        final = self.FIRST.replace('左下方', '右下方').replace('黑色短髮', '黑色的短髮').replace('咖啡店', '咖啡店，牆上有時鐘，窗外下著雨')
        self.model(WRITE=[self.FIRST] * 3, FINAL=final, JUDGE=doubting(時鐘=.9, 右下方=.05))
        tool.run('我的', 'describe')
        self.assertEqual(self.words(), self.SAID.replace('黑色短髮', '黑色的短髮') + '，窗外下著雨', 'a side that changed is put back by the facts, and what is not there goes')
        self.assertEqual([p for _, p in lines(self.asks('JUDGE')[1])], ['黑色的短髮', '棕色眼睛看著畫面右下方', '牆上有時鐘', '窗外下著雨'], 'only what is new is asked for')

    def test_facts_that_got_lost_come_back_in_their_place(self):
        self.add()
        self.model(WRITE=[self.FIRST, self.FIRST, self.FIRST + '\n補充：遠處有一排路燈'], FINAL='人物：一位少年，坐著\n頭髮：短髮是黑色的\n衣服：藍色外套\n背景：咖啡店', LOST=naming(['眼睛', '路燈']))
        tool.run('我的', 'describe')
        self.assertEqual(self.words(), '一位少年，坐著，短髮是黑色的，棕色眼睛看著畫面左下方，藍色外套，咖啡店', 'a short description only gets back what matters')
        self.settle(描述長度='rich', 必寫項目='髮色')
        details = '，'.join(f'畫面的角落裡看得到一件小東西{n}號' for n in range(100, 125))
        self.model(WRITE=[self.FIRST, '衣服：' + details, self.FIRST, '無', self.FIRST, '配件：遠處有一排路燈'], FINAL=self.FIRST.replace('眼睛：棕色眼睛看著畫面左下方\n', '') + '\n細節：' + details, LOST=naming(['眼睛', '路燈']))
        tool.run('我的', 'describe', training.ALL)
        self.assertEqual([w for w in self.words().split('，') if '東西' not in w], [*self.SAID.split('，')[:5], '遠處有一排路燈', '咖啡店'][:5] + [w for w in self.words().split('，') if w in ('遠處有一排路燈', '咖啡店')], 'a detailed one gets back all of it')
        self.assertIn('遠處有一排路燈', self.words())

    def test_what_the_person_wants_is_kept_by_the_program(self):
        self.add()
        self.settle(描述方向='開頭：NQ25D\n人物稱呼為小夜\n60 字以內\n不要寫老人')
        first = self.FIRST.replace('一位少年', '小夜')
        self.model(WRITE=[first, first + '\n補充：木製的桌子上面放著一杯很滿的熱拿鐵和一本打開的書', first], JUDGE=doubting(小夜=.9),
                   FINAL='人物：一位少年，坐著\n頭髮：黑色短髮\n眼睛：棕色眼睛看著畫面左下方\n衣服：藍色外套，衣服上有很多細小的摺痕\n背景：咖啡店，木製的桌子上面放著一杯很滿的熱拿鐵和一本打開的書')
        tool.run('我的', 'describe')
        said = training.words_of(self.folder / 'a.png')
        self.assertLessEqual(len(said.replace('\n', '')), 60)
        self.assertTrue(self.words().startswith('NQ25D，小夜，'), said)
        self.assertIn('棕色眼睛看著畫面左下方', said, 'what matters least goes first')
        self.assertNotIn('小夜', ''.join(self.asks('JUDGE')), 'nobody can see a name')
        self.assertTrue(self.asks('FINAL')[0].startswith('每一張圖的描述都要照這個要求寫：開頭：NQ25D'))
        system = next(s for k, s, *_ in self.requests if k == 'FINAL')
        self.assertTrue(system.endswith(tool.WISH + tool.ANYWHERE))
        self.assertIn(harness.FORMS['usual'], system)
        self.assertEqual(self.row()['doubts'], [])

    def test_a_rule_that_was_not_followed_is_put_right_without_a_list(self):
        self.add()
        self.settle(描述方向='衣服要寫材質')
        self.model(WRITE=[self.FIRST] * 3, FINAL=self.FIRST, OBEY='1｜補上外套的材質', REVISE=self.SAID.replace('藍色外套', '藍色丹寧外套') + '，外套有皮革拼接', JUDGE=doubting(皮革=.9), INSTEAD='2｜看不到')
        tool.run('我的', 'describe')
        self.assertEqual((self.words(), self.row()['doubts']), (self.SAID.replace('藍色外套', '藍色丹寧外套'), []))

    def test_english(self):
        self.add()
        self.settle(指示語言='英文', 描述方向='Start with NQ25D')
        self.language = '英文'
        first = 'Person: a boy, sitting\nHair: short black hair\nEyes: brown eyes looking to the lower left\nClothes: blue jacket\nBackground: a cafe'
        self.model(WRITE=[first, first.replace('lower left', 'lower right'), first], JUDGE=doubting(right=.3), CLASH='none', LOST='none', LIST='none', FINAL=first.replace('blue jacket', 'blue jacket, a red scarf'))
        self.said['JUDGE'] = doubting(right=.3, scarf=.9)
        tool.run('我的', 'describe')
        self.assertEqual(training.words_of(self.folder / 'a.png'), 'NQ25D, a boy, sitting\nshort black hair\nbrown eyes looking to the lower left\nblue jacket\na cafe')
        self.assertEqual(self.row()['merged'], {'of': 3, 'whole': True, 'waits': False})
        for kind, system, request, _ in self.requests:
            self.assertTrue(kind == 'JUDGE' or not re.search('[\u4e00-\u9fff]', system + request), (kind, request))

    def test_a_detailed_one_in_english(self):
        self.add()
        self.settle(指示語言='英文', 描述長度='rich', 必寫項目='hair, light')
        self.language = '英文'
        person, place = 'Person: a boy, sitting\nHair: short black hair\nHand on the left: the hand on the left side holds a cup\nClothes: blue jacket', 'Background: a cafe\nLight: light from the left side'
        self.model(POINT='{"boxes":[{"label":"hand","bbox_2d":[100,1,200,2]}]}', WRITE=[person, place] * 3, MORE='none', CLASH='none', LOST='none', ABSENT='none', CLOSE='1｜none', FINAL=person + '\n' + place)
        tool.run('我的', 'describe')
        self.assertEqual(training.words_of(self.folder / 'a.png').splitlines(), ['a boy, sitting', 'short black hair', 'the hand on the left side holds a cup', 'blue jacket', 'a cafe', 'light from the left side'])
        self.assertEqual(self.row()['merged'], {'of': 3, 'whole': True, 'waits': False})
        self.assertIn('Hands that are surely in sight: 1 on the left side of the picture.', self.asks('FINAL')[0])
        self.assertNotIn('Hand on the right:', next(s for k, s, *_ in self.requests if k == 'FINAL'), 'no hand can be seen there')
        for kind, system, request, _ in self.requests:
            self.assertTrue(kind == 'JUDGE' or not re.search('[\u4e00-\u9fff]', system + request), (kind, request))

    def test_without_a_finished_description_the_first_draft_is_corrected(self):
        wrong = self.FIRST.replace('藍色', '紅色')
        for name, final in {'a refusal': '很抱歉，我無法描述這張圖片。', 'nothing': RuntimeError('本機模型的回覆是空白的'), 'too little': '人物：少年', 'no words': '1 2 3', 'a fault of the program': KeyError('x')}.items():
            with self.subTest(name=name):
                self.add()
                (self.folder / 'a.txt').unlink(missing_ok=True)
                self.model(WRITE=[wrong, self.FIRST, self.FIRST], FINAL=[final, final], JUDGE=doubting(紅色=.9), INSTEAD=lambda request: ''.join(f'{n}｜藍色外套\n' for n, p in lines(request)))
                tool.run('我的', 'describe')
                row = self.row()
                self.assertEqual((self.words(), row['merged'], row['fixes'], row['doubts']), (self.SAID, {'of': 3, 'whole': False, 'waits': False}, [], []))
                self.assertIn('一位少年，坐著。\n黑色短髮。\n棕色眼睛看著畫面左下方。\n紅色外套。\n咖啡店。', row['older'], 'the draft is one step back')
                self.assertEqual(self.asked.count('FINAL'), 1 if isinstance(final, KeyError) else 2, 'it is asked once more')
                self.assertFalse(training.last('我的')['failed'])

    def test_one_draft_is_wanted_while_three_wait(self):
        self.add()
        self.model(WRITE=[self.FIRST] * 3, JUDGE=[tool.Stopped()])
        tool.run('我的', 'describe')
        self.assertTrue(self.row()['merged']['waits'])
        self.settle(寫幾份=1)
        self.assertIsNone(self.row()['merged'], 'nothing waits any more')
        self.model()
        tool.run('我的', 'check')
        self.settle(寫幾份=3)
        self.assertEqual((self.asked, self.words(), self.row()['merged'], self.row()['checked']), (['JUDGE'], self.SAID, None, True), 'it is corrected as a single one, and that is the end of it')

    def test_a_draft_that_does_not_work_is_done_without(self):
        self.add()
        self.model(WRITE=[self.FIRST, '很抱歉，我無法描述這張圖片。', RuntimeError('空白'), RuntimeError('空白')], FINAL=self.FIRST)
        tool.run('我的', 'describe')
        self.assertEqual((self.words(), self.row()['merged']), (self.SAID, {'of': 1, 'whole': False, 'waits': False}))
        (self.folder / 'a.txt').unlink()
        no = '很抱歉，我無法描述這張圖片。'
        self.model(WRITE=[no] * 4)
        tool.run('我的', 'describe')
        self.assertEqual((self.asked, training.unclear(self.folder)), (['POINT', *['WRITE'] * 4], ['a.png']), 'as with a single one, a person has to look')

    def test_a_stop_costs_no_draft(self):
        path = self.add()
        self.model(WRITE=[self.FIRST, self.FIRST.replace('坐著', '坐在窗邊'), tool.Stopped()])
        tool.run('我的', 'describe')
        self.assertEqual((training.words_of(path), len(training.drafts(path)['words'])), ('', 2))
        before = training.progress(self.folder, {})
        self.assertGreater(before, 0, 'a run that breaks off again and again got something done')
        self.model(WRITE=[self.FIRST], FINAL=self.FIRST, JUDGE=[tool.Stopped()])
        tool.run('我的', 'describe')
        self.assertEqual(self.asked, ['WRITE', 'JUDGE'], 'only the third one is missing, and the hands are known')
        self.assertEqual((self.words(), self.row()['merged']), (self.SAID, {'of': 3, 'whole': False, 'waits': True}), 'the first draft stands there until they are one')
        self.assertIn('有 1 張的初稿寫好了，還沒有合成', training.last('我的')['text'])
        self.model(FINAL=self.FIRST)
        tool.run('我的', 'check')
        self.assertEqual((self.asked, self.row()['merged']['whole']), (['JUDGE', 'CLASH', 'FINAL'], True), 'nothing is written again')
        self.assertIn('坐在窗邊', ''.join(training.older(path)))

    def test_drafts_for_another_wish_are_not_used(self):
        path = self.add()
        self.enterContext(mock.patch.object(tool.noctq_effort, 'levels', lambda model: ['off', 'high']))
        for change, left in (({'描述方向': '衣服要寫材質'}, 3), ({'描述思考': {'own-qwen4:32k': 'high'}}, 3), ({'檢查思考': {'own-qwen4:32k': 'high'}}, 2), ({'寫幾份': 4}, 3), ({}, 2)):
            self.model(WRITE=[self.FIRST, tool.Stopped()])
            tool.run('我的', 'describe')
            self.settle(**change)
            self.model(WRITE=[self.FIRST] * 4, FINAL=self.FIRST)
            tool.run('我的', 'describe')
            self.assertEqual(self.asked.count('WRITE'), left, change)
            training.clear(self.folder, ['a.png'])
        self.assertEqual(training.drafts(path), {})

    def test_the_drafts_think_as_the_writer_and_the_rest_as_the_checker(self):
        self.add()
        self.enterContext(mock.patch.object(tool.noctq_effort, 'levels', lambda model: ['off', 'high']))
        for who, thinks in (('描述思考', {'POINT', 'WRITE'}), ('檢查思考', {'JUDGE', 'CLASH', 'FINAL'})):
            self.settle(描述思考={'own-qwen4:32k': 'off'}, 檢查思考={'own-qwen4:32k': 'off'})
            self.settle(**{who: {'own-qwen4:32k': 'high'}})
            self.model(WRITE=[self.FIRST, self.FIRST.replace('坐著', '坐在窗邊'), self.FIRST], FINAL=self.FIRST)
            tool.run('我的', 'describe')
            self.assertEqual({kind for kind, *_, how in self.requests if how.get('think') == 'high'}, thinks)
            self.assertEqual({how.get('context') for *_, how in self.requests if 'think' not in how}, {tool.room('high')}, 'else the model is loaded again at every change')
            training.clear(self.folder, ['a.png'])

    def test_all_are_written_before_another_model_merges(self):
        self.add('a.png'), self.add('b.png')
        self.settle(描述模型='builtin')
        self.model(WRITE=[self.FIRST] * 6, FINAL=self.FIRST)
        tool.run('我的', 'describe')
        self.assertEqual(self.asked, ['WRITE'] * 6 + ['JUDGE', 'CLASH', 'FINAL'] * 2, 'so each model is loaded once')
        self.assertEqual({how['helper'] for k, *_, how in self.requests if k != 'WRITE'}, {'ollama'})
        self.assertEqual([self.row(n)['merged']['whole'] for n in (0, 1)], [True, True])

    def test_the_page_hears_which_draft_is_written(self):
        self.add()
        heard = []
        self.model(WRITE=lambda request: (heard.append(training.last('我的')['text']), self.FIRST)[1], JUDGE=lambda request: (heard.append(training.last('我的')['text']), doubting()(request))[1], FINAL=self.FIRST)
        tool.run('我的', 'describe')
        self.assertEqual(heard, [*(f'正在替 a.png 寫描述，第 {n} / 3 份' for n in (1, 2, 3)), '正在合成 a.png 的描述'])

    def test_the_time_that_is_left_goes_down_during_a_picture(self):
        self.add()
        training.begin('我的', 'describe', tool.os.getpid())
        for spent, left in ((0, 400), (60, 340), (500, 300)):
            training.note(file='a.png', since=tool.time.time() - spent, usual=100, left=400)
            self.assertAlmostEqual(training.last('我的')['left'], left, delta=2)
        training.note(left=None, usual=None)
        self.assertIsNone(training.last('我的')['left'])

    def test_words_that_somebody_types_meanwhile_stay(self):
        path = self.add()

        def typed(request):
            path.with_suffix('.txt').write_text('我寫的描述', 'utf-8')
            return self.FIRST
        self.model(WRITE=[self.FIRST, typed], FINAL=self.FIRST)
        tool.run('我的', 'describe')
        self.assertEqual((training.words_of(path), self.asked.count('WRITE'), training.drafts(path)), ('我寫的描述', 2, {}), 'no third draft for nothing')
        path.with_suffix('.txt').unlink()
        self.model(WRITE=[self.FIRST] * 3, FINAL=typed)
        tool.run('我的', 'describe')
        self.assertEqual((training.words_of(path), self.row()['merged']), ('我寫的描述', None))

    def test_words_of_the_person_and_hints_are_treated_as_before(self):
        path, own = self.add(), self.add('b.png', words='我寫的紅色外套')
        self.model(WRITE=[self.FIRST] * 3, FINAL=self.FIRST)
        tool.run('我的', 'describe')
        self.assertEqual(training.words_of(own), '我寫的紅色外套')
        training.keep_hint(path, '他站著')
        self.model(REVISE=self.SAID.replace('坐著', '站著'))
        tool.run('我的', 'describe', 'a.png')
        self.assertEqual((self.asked, self.words()), (['REVISE', 'OBEY', 'JUDGE'], self.SAID.replace('坐著', '站著')))
        self.assertEqual((self.row()['fixes'], self.row()['merged']), ([('坐著', '站著')], None), 'what a hint changed is listed as before')

    def test_what_is_said_about_a_picture_is_in_every_draft(self):
        """Before the first writing, and again when all of them are written anew."""
        path = self.add()
        first = self.FIRST.replace('一位少年', '小夜') + '\n補充：手上拿著長笛'
        training.ask_about(path, self.HINT)
        right = first.replace('左下方', '右側')
        for again in (False, True):
            self.model(WRITE=[right, first, right], FINAL=right, OBEY=lambda request: ''.join(f'{n}｜有\n' for n, _ in lines(request.split('描述：')[0])))
            tool.run('我的', 'describe', *([training.ALL] if again else []))
            self.assertEqual((self.asked.count('WRITE'), self.asked.count('FINAL'), self.asked.count('REVISE')), (3, 1, 0), 'it is made of several, like any other')
            self.assertTrue(all(self.HINT in request for request in (*self.asks('WRITE'), *self.asks('FINAL'), *self.asks('OBEY'))))
            self.assertNotIn('左下方', '，'.join(p for _, p in lines(self.asks('FINAL')[0])), 'what the person knows better is no fact')
            self.assertIn('棕色眼睛看著畫面右側', self.words())
            row = self.row()
            self.assertEqual((row['hint'], row['told'], row['said'], row['odd'], row['fixes'], row['merged']), ('', self.HINT, self.HINT, [], [], {'of': 3, 'whole': True, 'waits': False}), 'it stays in its field, and nothing is left to press')
            training.settle_hints(self.folder)

    def test_the_person_comes_first_where_the_picture_seems_to_show_something_else(self):
        path = self.add()
        training.ask_about(path, '手上是長笛')
        kept = self.FIRST + '\n補充：手上是長笛'
        self.model(WRITE=[self.FIRST] * 3, FINAL=self.FIRST, JUDGE=doubting(長笛=.9), OBEY=['1｜沒有提到長笛', '1｜有'], REVISE=self.SAID + '，手上是長笛')
        tool.run('我的', 'describe')
        self.assertIn('手上是長笛', self.words())
        self.assertEqual((self.row()['odd'], self.row()['doubts']), (['手上是長笛'], []), 'it is told, and stops nothing')
        self.assertEqual(training.last('我的')['missed'], {})
        self.model(WRITE=[kept] * 3, FINAL=kept, JUDGE=doubting(長笛=.9), INSTEAD=lambda request: ''.join(f'{n}｜看不到\n' for n, _ in lines(request)))
        tool.run('我的', 'describe', training.ALL)
        self.assertIn('手上是長笛', self.words(), 'the check does not take it away again')
        self.model(WRITE=[self.FIRST] * 3, FINAL=self.FIRST, OBEY='1｜沒有提到長笛', REVISE=self.SAID)
        tool.run('我的', 'describe', training.ALL)
        self.assertEqual(training.last('我的')['missed']['a.png'][:2], ['手上是長笛', 'part'], 'and when the model does not write it, the page says so')

    def test_words_that_came_with_a_picture_are_shown_to_the_last_draft(self):
        path = self.add(words='一位少年，手裡有一本書')
        self.model(WRITE=[self.FIRST] * 3, FINAL=self.FIRST)
        tool.run('我的', 'describe', training.ALL)
        self.assertEqual(['手裡有一本書' in request for request in self.asks('WRITE')], [False, False, True], 'the others say what they see')
        self.assertIn('一位少年，手裡有一本書', training.older(path))
        self.model(WRITE=[self.FIRST] * 3, FINAL=self.FIRST)
        tool.run('我的', 'describe', training.ALL)
        self.assertFalse(any('只供參考' in request for request in self.asks('WRITE')), 'the model does not go by its own words')

    def test_a_single_description_keeps_to_it_too(self):
        path = self.add()
        self.settle(寫幾份=1)
        training.keep_said(path, '手上是長笛')
        self.model(WRITE=self.FIRST, OBEY=['1｜沒有提到長笛', '1｜有'], REVISE=self.SAID + '，手上是長笛')
        tool.run('我的', 'describe')
        self.assertEqual((self.words(), self.row()['said'], self.row()['fixes']), (self.SAID + '，手上是長笛', '手上是長笛', [('', '手上是長笛')]))

    def test_what_is_said_goes_with_its_picture(self):
        path, other = self.add(), self.add('b.png')
        training.keep_said(path, '手上是長笛')
        training.remove(self.folder, ['a.png'])
        self.add()
        self.assertEqual(self.row()['told'], '', 'another picture under the same name begins with nothing')
        path.unlink()
        training.remove(self.folder, ['a.png'], back=True)
        self.assertEqual([p['told'] for p in training.detail('我的')['pictures']], ['手上是長笛', ''])
        training.clear(self.folder, ['a.png'])
        self.assertEqual(self.row()['told'], '手上是長笛', 'it is about the picture and not about the words')
        training.say_again(path, '')
        self.assertEqual((self.row()['told'], training.said_of(path)), ('', ''))

    def test_when_a_hint_changes_the_words_that_are_there(self):
        path = self.add(words='一位少年，坐著。')
        for text, waits in (('他站著', '他站著'), ('', '')):
            training.ask_about(path, text)
            self.assertEqual((training.hint(path), training.said_of(path)), (waits, text))
        training.keep_fix(path, '', '一位少年，坐著。', (), '他坐著')
        training.ask_about(path, '他坐著')
        self.assertEqual((training.hint(path), training.said_of(path)), ('', '他坐著'), 'they follow it already, so all of them are written anew')
        training.keep_hint(path, '他坐著')
        training.ask_about(path, '他坐著')
        self.assertEqual(training.hint(path), '他坐著', 'the last try did not do all of it')
        (self.folder / training.SAID).unlink()
        training.keep_hint(path, '')
        self.assertEqual(self.row()['told'], '他坐著', 'a training from before knows only what its words follow')
        training.settle_hints(self.folder)
        path.with_suffix('.txt').write_text('', 'utf-8')
        self.assertEqual(self.row()['told'], '他坐著', 'and keeps it when all are written anew')

    def test_what_a_hint_tells_of_the_picture(self):
        for hint, facts, names in ((self.HINT, ['手上是長笛', '目光看向右邊'], ['小夜']), ('多寫衣服的材質，再看一次手', [], []), ('她看的是右邊，不是鏡頭', ['她看的是右邊'], []), ('把毛帽刪掉，200 字以內', [], []), ('短一點。外套是藍色', ['外套是藍色'], [])):
            chosen = {**training.settings(self.folder), '這張的提示': hint}
            self.assertEqual((tool.facts_of(chosen), tool.names_of(chosen)), (facts, names), hint)

    def test_an_older_training_stays_what_it_was(self):
        self.add()
        kept = json.loads(training.got(self.folder / training.SETTINGS))
        del kept['寫幾份']
        training.put(self.folder / training.SETTINGS, json.dumps(kept))
        self.assertEqual(training.settings(self.folder)['寫幾份'], 1)
        self.model(WRITE=[self.FIRST.replace('藍色', '紅色')], JUDGE=doubting(紅色=.9), INSTEAD='5｜藍色外套')
        tool.run('我的', 'describe')
        self.assertEqual((self.asked, self.words()), (['POINT', 'WRITE', 'JUDGE', 'INSTEAD', 'JUDGE'], self.SAID))
        self.assertEqual((self.row()['fixes'], self.row()['merged']), ([('紅色外套', '藍色外套')], None))
        self.assertFalse((self.folder / training.DRAFTS).exists())

    def test_a_new_training_begins_with_what_suits_its_models(self):
        with mock.patch.object(training.CONFIG, 'vision_model', 'own-qwen4:32k'):
            for name, writer, checker, count in (('甲', 'ollama', 'ollama', 3), ('乙', 'ollama', 'builtin', 1), ('丙', 'builtin', 'ollama', 1), ('丁', 'ollama', 'ollama', 3)):
                training.change_fresh({'描述模型': writer, '檢查模型': checker})
                (training.HOME / name).mkdir()
                self.assertEqual(training.settings(training.HOME / name)['寫幾份'], count, (writer, checker))
        self.assertEqual(training.settings(self.folder)['寫幾份'], 3, 'one that is there keeps its own')

    def test_the_number_is_the_choice_of_the_person(self):
        for good in (1, 2, 7, 40):
            training.change(self.folder, {'寫幾份': good})
            self.assertEqual(harness.several(training.settings(self.folder)), good if good > 1 else 0)
        for bad in (0, -1, 1.5, '3', None, True):
            with self.assertRaises(ValueError):
                training.change(self.folder, {'寫幾份': bad})
        self.assertEqual(harness.several({**training.settings(self.folder), '純提示': True}), 0, 'the plain answer stays the plain answer')

    def test_the_steps_are_shown_as_they_are_asked(self):
        for language in ('中文', '英文', '原本'):
            for length in ('rich', 'usual'):
                self.settle(指示語言=language, 描述長度=length, 略過的指示=['找矛盾', '補回'])
                chosen = training.settings(self.folder)
                steps = {s['key']: s for s in harness.shown(chosen)}
                self.assertEqual([(steps[k]['optional'], steps[k]['on']) for k in ('找矛盾', '定稿', '補回')], [(True, False), (False, True), (True, False)])
                self.assertTrue(steps['定稿']['text'].startswith(harness.speak(harness.final(chosen), chosen)))
                self.assertNotIn('%s', steps['定稿']['text'])
                if length == 'rich':
                    self.assertTrue(steps['定稿']['text'].endswith(harness.speak(harness.FORMS['usual'], chosen).strip() + harness.HERE))
                self.assertEqual([harness.skipped(q, chosen) for q in (harness.CLASH, harness.LOST, harness.final(chosen), tool.ABSENT, tool.OBEY, tool.MORE)], [True, True, False, False, False, False])
                said = harness.speak(harness.final(chosen) + harness.WISH + harness.ANYWHERE + harness.CLASH + harness.LOST, chosen)
                self.assertEqual(re.findall('[A-Za-z]{2,}', said) if language == '中文' else re.findall('[\u4e00-\u9fff]', said) if language == '英文' else [], [])

    def test_how_phrases_are_told_apart(self):
        for a, b, want in (('棕色眼睛看著畫面左下方', '棕色眼睛看著畫面右下方', 2), ('雙眼看著畫面左下方', '目光看向鏡頭', 2), ('目光向下看', '看著左下方', 0), ('棕色眼睛看著鏡頭', '看著手中的書', 0),
                           ('陽光從左側照進來', '光線從右上方照下來', 2), ('陽光照在畫面右側的臉上', '光線從左側照入', 0), ('紅色外套', '藍色外套', 1), ('深藍色外套', '藍色外套', 0), ('棕色頭髮', '褐色頭髮', 0),
                           ('黑色外套', '白色襯衫', 0), ('黑色長髮', '黑色短髮', 1), ('杯子在桌上', '杯子在桌下', 1), ('光線柔和', '光線從左側照入', 0), ('一隻貓', '兩隻貓', 1), ('brown eyes looking to the left', 'eyes looking at the viewer', 2), ('red jacket', 'blue jacket', 1)):
            self.assertEqual((tool.exclude(a, b), tool.exclude(b, a)), (want, want), (a, b))
        for whole, part, want in (('額前的黑色短髮分成幾束', '黑色短髮', True), ('黑色短髮', '短黑髮', True), ('黑色短髮垂在外套的領口上', '黑色外套', False), ('坐在窗邊的少年', '一位少年坐在窗邊', True),
                                  ('一隻貓', '兩隻貓', False), ('桌上有一本攤開的書', '看著桌上的書', False), ('坐在椅子上', '站在椅子上', False), ('視線看向畫面左下方', '雙眼看著畫面左下方', True), ('雙眼看著畫面左下方', '雙眼看著畫面左上方', False), ('棕色眼睛看著左下方', '目光朝左下方', True), ('視線看向左下方', '棕色眼睛看著左下方', False),
                                  ('陽光從左側照入', '光線從畫面左側照進來', True), ('杯子在桌上', '杯子在桌下', False), ('eyes looking to the lower left', 'gazing towards the lower left', True), ('坐在木製椅子上', '坐在椅子上', True), ('褐色眼睛', '棕色眼睛', True), ('short black hair', 'black hair', True), ('short black hair', 'black jacket', False)):
            self.assertEqual(tool.says(whole, part), want, (whole, part))


if __name__ == '__main__':
    unittest.main()
