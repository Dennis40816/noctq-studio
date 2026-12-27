"""n pictures of one request have n texts and n seeds, whichever way they were asked for."""
import json
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_board as board
import noctq_each as each
from lab import Environment, picture, png
from noctq_expand import Unchanged
from scenes import fill, scene
from test_brothers import Workbench

# Two texts that Qwen4 wrote for the same request, each on its own.
REQUEST = '機器人烤麵包，廚房很亂'
ONE = ('一張廣角平視的攝影照片，畫面中央偏右是一台銀灰色金屬外殼的機器人，圓柱形身軀，兩節液壓機械臂向前伸出，末端夾著兩片金黃色的吐司正放入已開啟的烤麵包機中。'
       '機器人頭部是一顆黑色球形感測器，正中央發出淡藍色的指示燈。廚房檯面上隨處散放著未收的空罐頭、倒放的馬克杯、拆開的奶油盒與幾本翻開的食譜，水槽裡堆滿盤子。'
       '背景是白色磁磚牆面和一扇透進日光的窗。日光從左側窗戶柔和地照入。')
OTHER = ('一具白色塑膠外殼的小型機器人站在木頭流理台旁，正從冒著熱氣的烤箱拿出一盤圓麵包。它的兩隻手套著紅格子隔熱手套，胸口沾著麵粉。'
         '地上有打翻的麵粉袋和幾個蛋殼，櫃門半開，鍋蓋疊得歪歪的。牆上掛著黃色的燈，暖光落在麵包的表面。整張圖是黃、紅和木頭的顏色。')
MANY = '第<number>種畫面：<scene>主要顏色是褐色和米色。'


class Measure(unittest.TestCase):
    def test_texts_of_the_same_request_are_different_and_copies_are_not(self):
        self.assertLess(each.shared(ONE, OTHER, REQUEST), .2)
        self.assertFalse(each.alike(ONE, [OTHER], REQUEST))
        near = {'one sentence of another text': ONE.replace('背景是白色磁磚牆面和一扇透進日光的窗。', '地上有打翻的麵粉袋和幾個蛋殼，櫃門半開。'),
                'other colours and sides': ONE.replace('銀灰色', '白色').replace('金黃色', '焦黃色').replace('淡藍色', '紅色').replace('左側', '右側').replace('白色磁磚', '灰色磁磚'),
                'the last sentence is gone': ONE.replace('日光從左側窗戶柔和地照入。', ''), 'the same': ONE, 'other marks': ONE.replace('，', '、')}
        for how, text in near.items():
            with self.subTest(how):
                self.assertTrue(each.alike(text, [OTHER, ONE], REQUEST), each.shared(text, ONE, REQUEST))

    def test_what_the_person_fixed_does_not_make_two_texts_the_same(self):
        """A long request stands in every text of its batch, and so do the words of a style."""
        style = '水彩，顏料在紙上暈開，邊緣看得到紙的纖維，留白很多，顏色淡而透明。'
        one, other = (ONE + style + '窗台上有一盆羅勒。桌邊靠著一把掃帚和半袋麵粉。', ONE + style + '貓蹲在冰箱上往下看。牆角立著一台舊收音機。')
        self.assertGreater(each.shared(one, other), .7)
        self.assertFalse(each.alike(one, [other], ONE + '\n' + style))
        self.assertTrue(each.alike(one, [one], one), 'word for word the same counts, although nothing is left beyond the request')
        self.assertFalse(each.alike('把帽子改成紅色', ['帽子改成紅色的'], '帽子改成紅色'), 'too little is left to tell')
        coat = '把左邊那個人的外套換成深藍色的羊毛大衣，釦子是銀色的，領子立起來，圍巾換成米白色粗針織的。'
        self.assertTrue(each.alike(coat + '其他都不變。', [coat], coat), 'a long request with a few words behind it is still the same text')
        self.assertFalse(each.alike(coat + '桌上多了一盞黃銅檯燈和兩本書。', [coat], coat), 'one that says something more is not')

    def test_no_list_of_directions_comes_back_with_another_try(self):
        import noctq_vary as vary
        for choices in (vary.CAMERA, vary.LIGHT, vary.SURROUNDINGS, vary.COLOURS, vary.VIEW, vary.MOTIFS, vary.OTHERS, vary.EDIT_WAYS):
            self.assertTrue(each.TURNS % len(choices))
        seeds = {(5 + n + turn * each.SEEDS) % 2**32 for n in range(100) for turn in range(each.TRIES + 1)}
        self.assertEqual(len(seeds), 100 * (each.TRIES + 1), 'no try writes with the seed of another picture')

    def written(self, answers, others=(), number=1):
        asked = []

        def write(seed, turn):
            asked.append((seed, turn))
            answer = answers[len(asked) - 1]
            if isinstance(answer, Exception):
                raise answer
            return answer
        try:
            return each.of_its_own(write, 5, number, others, REQUEST, Unchanged), asked
        except Unchanged as exc:
            return exc, asked

    def test_the_same_text_is_written_again_another_way(self):
        self.assertEqual(self.written([OTHER], [ONE]), ((OTHER, 0, False), [(5, 1)]))
        self.assertEqual(self.written([ONE, OTHER], [ONE]), ((OTHER, 1, False), [(5, 1), (5 + each.SEEDS, 1 + each.TURNS)]))
        done, asked = self.written([ONE, ONE, ONE], [ONE])
        self.assertEqual((done, len(asked)), ((ONE, 2, True), 3), 'and is taken after two more tries')
        self.assertEqual(self.written([ONE, Unchanged('補寫的內容不完整'), OTHER], [ONE])[0], (OTHER, 2, False))
        self.assertEqual(self.written([ONE, Unchanged('原文已經有 500 字，達到你要的字數')], [ONE])[0], (ONE, 1, True), 'a text is better than none')

    def test_only_what_another_try_can_mend_is_tried_again(self):
        def failed(why):
            exc = Unchanged('補寫失敗：' + str(why))
            exc.__cause__ = why
            return exc
        refused, slow, broken, long = Unchanged('助手不願意改寫這句'), failed(TimeoutError()), failed(RuntimeError('no text head')), Unchanged('原文已經有 500 字，達到你要的字數')
        for exc, times in ((refused, 3), (broken, 2), (slow, 1), (failed(OSError('x')), 2), (long, 1)):
            with self.subTest(str(exc)):
                got, asked = self.written([exc] * 3)
                self.assertEqual((got, len(asked), got.tries), (exc, times, times - 1))
        self.assertEqual(self.written([refused, OTHER])[0], (OTHER, 1, False))


class Pictures(Workbench):
    LONG = '一張老照片的構圖，' + '桌上有一個白色的陶碗，碗裡盛著麵條，'.replace('白色', '青色') * 24 + '窗外正在下雨。'

    def batch(self, first):
        self.rest()
        batch = self.lab.job(first)['batch']
        return sorted((j for j in self.now()['jobs'] if j.get('batch') == batch), key=lambda j: j['nth'])

    def texts(self, jobs):
        return [j['options'].get('style_details') or j['prompt'] for j in jobs]

    def all_differ(self, jobs, count, texts=None):
        self.assertEqual([j['status'] for j in jobs], ['done'] * count, [j['error'] for j in jobs])
        self.assertEqual((len({j['options']['seed'] for j in jobs}), len({j['result']['seed'] for j in jobs})), (count, count))
        self.assertEqual(len(set(self.texts(jobs))), count if texts is None else texts, self.texts(jobs))
        self.assertFalse([j for j in jobs if {'vary', 'first', 'wants'} & set(j['options'])], 'the settings of the batch do not stay with its pictures')

    def asked(self):
        return self.lab.control()['asked']

    def test_a_new_batch(self):
        self.lab.control(writer=MANY)
        jobs = self.batch(self.lab.submit(prompt='一碗麵', expand=True, vary=True, count=4))
        self.all_differ(jobs, 4)
        self.assertEqual(self.texts(jobs), [fill(MANY, n) for n in (1, 2, 3, 4)])
        self.all_differ(self.batch(self.lab.submit(prompt='一碗麵', expand=True, count=3)), 3, texts=1)

    def test_words_that_were_changed_by_hand_are_the_first_picture_and_the_others_keep_them(self):
        """The page sends his sentence with what he changed as the request, and what stands in the box as the first text."""
        self.lab.control(writer=MANY)
        box = '一碗麵，放在石桌上。碗是青色的，熱氣往上。'
        jobs = self.batch(self.lab.submit(prompt='一碗麵。碗是青色的', first=box, given=box, expand=True, vary=True, count=3))
        self.all_differ(jobs, 3)
        self.assertEqual([j['options'].get('given') for j in jobs], [box, None, None], 'its settings bring back his words')
        self.assertEqual(self.texts(jobs)[0], box)
        self.assertTrue(all('碗是青色的' in asked for asked in self.asked()[-2:]), 'his change is part of what the others are written from')
        # Nobody knows any more what they were written from. Then all of it is his.
        jobs = self.batch(self.lab.submit(prompt=box, first=box, expand=True, vary=True, count=2))
        self.all_differ(jobs, 2)
        self.assertEqual((self.texts(jobs)[0], [bool(j['options'].get('expanded')) for j in jobs]), (box, [False, True]))

    def test_without_a_writer_the_words_in_the_box_are_drawn(self):
        """The request may say less than the box, and a style alone says nothing of what he changed."""
        self.lab.control(writer='too short')
        box = '一碗麵，放在石桌上，熱氣往上。旁邊坐著我外婆。'
        jobs = self.batch(self.lab.submit(prompt='一碗麵。旁邊坐著我外婆', first=box, given=box, expand=True, vary=True, count=3))
        self.all_differ(jobs, 3, texts=1)
        self.assertEqual(self.texts(jobs), [box] * 3)
        self.assertNotIn('write_note', jobs[0]['options'])
        for job in jobs[1:]:
            self.assertIn('已用框裡的字生圖', job['options']['write_note'])
        self.lab.control(writer=MANY)
        self.assertEqual(self.again(jobs[2]['id'])['prompt'], box, 'one more of these is drawn from the same words, like one more of the first')
        self.lab.control(writer='too short')
        read, style = '貓的毛是藍色的粗墨線，牆平塗成米白。', {'name': '墨線', 'text': '粗的墨線，平塗的顏色。'}
        jobs = self.batch(self.lab.submit(prompt='', first=read, given=read, wants='貓的毛是藍色的粗墨線', style=style, upload=png(picture()), expand=True, vary=True, count=3))
        self.all_differ(jobs, 3, texts=1)
        self.assertEqual(self.texts(jobs), [read] * 3)
        self.assertIn('已用框裡的字改圖', jobs[2]['options']['write_note'])
        self.assertEqual(self.again(jobs[2]['id'])['options']['style_details'], read)
        # The box itself was the request. Nothing else changes then.
        job = self.batch(self.lab.submit(prompt='換成藍色', first='換成藍色', upload=png(picture()), expand=True, vary=True, count=2))[1]
        self.assertEqual((job['prompt'], 'expanded' in job['options'], '已用框裡的字改圖' in job['options']['write_note']), ('換成藍色', False, True))

    def test_a_later_picture_that_failed_before_its_words_still_gets_its_own(self):
        """It carries the words of the box only for the case that nobody writes."""
        self.lab.control(writer=MANY)
        box = '一碗麵，放在石桌上，熱氣往上。'
        cut = self.batch(self.lab.submit(prompt='一碗麵', first=box, given=box, expand=True, vary=True, count=2))[1]
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, c:
            c.execute("UPDATE jobs SET status='failed', prompt='一碗麵', result=NULL, options=? WHERE id=?", (json.dumps({'preset': 'draft', 'aspect': '16:9', 'seed': 5, 'expand': True, 'vary': True, 'first': box}), cut['id']))
        again = self.again(cut['id'])
        self.assertNotEqual(again['prompt'], box)
        self.assertTrue(again['options']['expanded'])

    def test_words_that_are_long_enough_get_different_ends(self):
        """With 400 to 600 characters asked for, a sentence of that length was drawn n times as it is."""
        self.assertGreater(len(self.LONG), 400)
        self.lab.control(writer='<scene>')
        jobs = self.batch(self.lab.submit(prompt=self.LONG, expand=True, vary=True, count=3, detail='400-600'))
        self.all_differ(jobs, 3)
        texts = self.texts(jobs)
        self.assertEqual((texts[0], 'write_note' in jobs[0]['options']), (self.LONG, False))
        for text in texts[1:]:
            self.assertTrue(text.startswith(self.LONG), 'nothing that he wrote is lost')
        self.assertIn('原文已經有', self.batch(self.lab.submit(prompt=self.LONG, expand=True, detail='400-600', count=2))[0]['options']['write_note'], 'without the choice it stays as it was')

    def test_every_picture_of_a_style_alone_is_described_anew(self):
        style = {'name': '墨線', 'text': '粗的墨線，平塗的顏色。'}
        self.lab.control(writer='陶碗的邊緣換成粗的墨線，碗身平塗成灰藍色，桌面只剩兩條深色的木紋，背景留成米白。')
        first = self.lab.submit(prompt='', style=style, upload=png(picture()), expand=True, vary=True, count=2, wants='貓的毛是藍色')
        self.rest()
        self.assertTrue(all('貓的毛是藍色' in asked for asked in self.asked()[-4:]), 'what he changed by hand is part of every request')
        jobs = self.batch(first)
        self.assertEqual([bool(j['options'].get('same_note')) for j in jobs], [False, True], 'the stand-in writes the same every time, and the second one says so')
        read = '陶碗的邊緣是我改過的字，粗粗的一條墨線。'
        jobs = self.batch(self.lab.submit(prompt='', first=read, style=style, upload=png(picture()), expand=True, vary=True, count=2))
        self.all_differ(jobs, 2)
        self.assertEqual(self.texts(jobs)[0], read)

    def test_every_picture_of_a_change(self):
        self.lab.control(writer=MANY)
        first = self.lab.submit(prompt='換成藍色', first='換成藍色', upload=png(picture()), expand=True, vary=True, count=3)
        self.all_differ(self.batch(first), 3)
        wider = self.lab.submit(prompt='換成藍色', first='換成藍色', upload=png(picture()), extend='9:16', expand=True, vary=True, count=2)
        self.all_differ(self.batch(wider), 2)

    def test_a_text_like_another_one_is_written_again_and_then_drawn_with_a_note(self):
        same = '一碗麵放在木桌上，旁邊有一雙筷子和一杯茶，光線從側面照來，背景是安靜的小店，主要顏色是褐色和米色。'
        before = len(self.asked())
        self.lab.control(writer=same)
        jobs = self.batch(self.lab.submit(prompt='一碗麵', expand=True, vary=True, count=2))
        self.assertEqual([j['status'] for j in jobs], ['done', 'done'], 'nothing is refused')
        self.assertEqual(len(self.asked()) - before, 4, 'one for the first, and three for the second')
        self.assertNotIn('same_note', jobs[0]['options'])
        self.assertIn('再寫 2 次還是很像', jobs[1]['options']['same_note'])
        numbers = [asked.split('This is number ')[1].split('.')[0] for asked in self.asked()[-3:]]
        self.assertEqual(numbers, ['2', '103', '204'], 'every time another way')
        again = self.again(jobs[1]['id'])
        self.assertNotIn('same_note', again['options'], 'the note belongs to that picture')
        self.assertEqual(len({j['options']['seed'] for j in (*jobs, again)}), 3)

    def test_a_text_that_fails_is_tried_again_and_then_said(self):
        before = len(self.asked())
        self.lab.control(writer='too short')
        jobs = self.batch(self.lab.submit(prompt='一碗麵', expand=True, vary=True, count=2))
        self.assertEqual((self.texts(jobs), len(self.asked()) - before), (['一碗麵'] * 2, 6))
        for job in jobs:
            self.assertIn('再試 2 次也沒寫成，已用原句生圖。同一批裡沒寫成的，用的都是同一份字', job['options']['write_note'])
        self.assertEqual(len({j['options']['seed'] for j in jobs}), 2)
        before = len(self.asked())
        job = self.made(prompt='一碗麵', expand=True)
        self.assertEqual((len(self.asked()) - before, '再試' in job['options']['write_note']), (1, False), 'a single picture is as quick as before')

    def test_a_fixed_seed_counts_on(self):
        jobs = self.batch(self.lab.submit(prompt='一碗麵', count=4, seed=2**32 - 2))
        self.assertEqual([j['options']['seed'] for j in jobs], [2**32 - 2, 2**32 - 1, 0, 1])

    def test_a_batch_in_the_line_and_one_more_picture(self):
        self.lab.control(writer=MANY, steps_delay=.05)
        self.lab.submit(prompt='先畫的')
        first = self.lab.submit(prompt='一碗麵', expand=True, vary=True, count=3)
        self.assertEqual(self.lab.job(first)['status'], 'waiting')
        self.lab.control(steps_delay=.01)
        jobs = self.batch(first)
        self.all_differ(jobs, 3)
        self.again(jobs[0]['id'])
        self.assertEqual(len({j['options']['seed'] for j in self.batch(first)}), 4)


class Large(Workbench):
    """The large model writes the texts of all pictures one after the other, before the first one is drawn."""

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.lab = Environment(cls.temporary.name, together=True, ollama=True).start()

    batch = Pictures.batch

    def test_a_large_model_compares_all_that_it_writes_at_once(self):
        same = '一碗麵放在木桌上，旁邊有一雙筷子和一杯茶，光線從側面照來，背景是安靜的小店，主要顏色是褐色和米色。'
        self.lab.control('ollama_url', answer=same)
        before = self.lab.control('ollama_url')
        jobs = self.batch(self.lab.submit(prompt='一碗麵', expand=True, vary=True, count=3, helper='ollama:second:35b'))
        now = self.lab.control('ollama_url')
        self.assertEqual((now['chats'] - before['chats'], now['loads'] - before['loads']), (7, 1), 'it is loaded once for all tries')
        self.assertEqual([bool(j['options'].get('same_note')) for j in jobs], [False, True, True])


    def test_words_that_were_written_ahead_are_not_written_again(self):
        """They were compared while the model was there. To try again when the job begins would load it a second time."""
        helper, same = 'ollama:second:35b', '一鍋粥放在木桌上，旁邊有一雙筷子和一杯茶，光線從側面照來，背景是安靜的小店，主要顏色是褐色和米色。'
        self.lab.control('ollama_url', answer=same)
        before = self.lab.control('ollama_url')
        self.assertTrue(self.lab.call('/api/write-ahead', {'prompt': '一鍋粥', 'preset': 'draft', 'expand': True, 'vary': True, 'count': 2, 'helper': helper})[1]['ready'])
        there = self.lab.control('ollama_url')
        jobs = self.batch(self.lab.submit(prompt='一鍋粥', expand=True, vary=True, count=2, helper=helper))
        now = self.lab.control('ollama_url')
        self.assertEqual((there['chats'] - before['chats'], now['chats'] - there['chats'], now['loads'] - before['loads']), (4, 0, 1))
        self.assertEqual([bool(j['options'].get('same_note')) for j in jobs], [False, True], 'and the second one still says so')
        self.assertIn('再寫 2 次還是很像', jobs[1]['options']['same_note'])


class Lots(unittest.TestCase):
    """Seeds that are drawn by lot, with a lot that always gives the same."""

    def rows(self, *seeds):
        return mock.patch.object(board, 'of_brothers', lambda jid: [('', seed) for seed in seeds])

    def test_no_two_pictures_of_a_batch_get_the_same_number(self):
        batch, seeds = {'options': json.dumps({'base_seeds': [9]}), 'prompt': 'x', 'id': 'a' * 32, 'ids': ['a' * 32], 'step': False, 'seed': 7}, [7]
        with mock.patch.object(board.secrets, 'randbelow', lambda _: 7):
            for _ in range(99):
                with self.rows(*seeds):
                    _, opts, _ = board.following(batch)
                batch['seed'] = opts['seed']
                seeds.append(opts['seed'])
        self.assertEqual((len(set(seeds)), 9 in seeds), (100, False), 'and none is that of the picture that is changed')

    def test_a_fixed_seed_steps_over_that_of_the_picture_that_is_changed(self):
        batch, seeds = {'options': json.dumps({'base_seeds': [43, 44]}), 'prompt': 'x', 'id': 'a' * 32, 'ids': ['a' * 32], 'step': True, 'seed': 42}, []
        for _ in range(3):
            _, opts, _ = board.following(batch)
            batch['seed'] = opts['seed']
            seeds.append(opts['seed'])
        self.assertEqual(seeds, [45, 46, 47])


class Scenes(unittest.TestCase):
    def test_the_stand_in_writes_what_counts_as_different(self):
        self.assertFalse([(a, b) for a in range(1, 15) for b in range(1, a) if each.alike(scene(a), [scene(b)])])


if __name__ == '__main__':
    unittest.main()
