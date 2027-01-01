"""The comparison of a written description with the request, before anything is drawn: what it may change, when it runs, and that nothing else changes without it."""
import asyncio
import json
import sys
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_ahead
import noctq_helper as helper
import noctq_proof as proof
import noctq_record
import noctq_stop
from lab import Environment, picture, png
from noctq_graph import NEGATIVE
from noctq_live import Live, hears
from programs import Together, own_folder
from scenes import fill
from test_writing import FAST, MANY, name

ASKED = '木架有三層，上層空著，中層放一個紅色的杯子'
TEXT = '木架立在白牆前，共有三層。上層放著一盆小植物，中層放著一個藍色的杯子，杯口朝上。下層空著。晨光從左邊照進來，木紋很清楚。'
RIGHT = [{'quote': '上層放著一盆小植物', 'why': '上層要空著', 'instead': '上層空著'}, {'quote': '藍色的杯子', 'why': '杯子是紅色', 'instead': '紅色的杯子'}]
DRAWN = TEXT.replace('上層放著一盆小植物', '上層空著').replace('藍色的杯子', '紅色的杯子')


def row(quote, instead):
    return {'quote': quote, 'why': 'x', 'instead': instead}


def said(*rows):
    return json.dumps({'problems': rows}, ensure_ascii=False)


class Corrections(unittest.TestCase):
    def one(self, text, quote, instead, request=ASKED):
        """(the text, why the correction was not used)."""
        new, used, unused = proof.corrected(text, [row(quote, instead)], request)
        self.assertEqual(len(used) + len(unused), 1)
        self.assertEqual(not used, new == text)
        return new, unused[0]['because'] if unused else ''

    def test_a_quote_has_to_stand_there_once(self):
        self.assertEqual(proof.corrected(TEXT, RIGHT, ASKED), (DRAWN, RIGHT, []))
        for quote, because in (('下層放著書', '描述裡沒有這句'), ('杯', '這句在描述裡有 2 處，分不出是哪一處'), ('', '回答裡少了要換的句子'), ('下層空著', '換了也一樣')):
            self.assertEqual(self.one(TEXT, quote, quote or 'x'), (TEXT, because))
        new, used, unused = proof.corrected(TEXT, [row('下層空著。', '下層也空著。'), row('下層空著。', '下層放書。'), row('晨光', '夕陽')], ASKED)
        self.assertEqual((new, len(used), [u['because'] for u in unused]), (TEXT.replace('下層空著', '下層也空著').replace('晨光', '夕陽'), 2, ['描述裡沒有這句']), 'each one is looked for in what the one before it left')
        for broken in (None, 'x', 3, {}, {'quote': '晨光'}, {'instead': 'x'}, {'quote': '晨光', 'instead': None}, {'quote': ['晨光'], 'instead': 'x'}):
            new, _, (unused,) = proof.corrected(TEXT, [broken], ASKED)
            self.assertEqual((new, unused['because']), (TEXT, '回答裡少了要換的句子'))
        self.assertEqual(self.one(TEXT, '，木紋很清楚', ''), (TEXT.replace('，木紋很清楚', ''), ''), 'something that was added can go')
        pattern = '牆上的花紋是紅白紅白紅，地上鋪著磚。'
        self.assertEqual(self.one(pattern, '紅白紅', '藍白藍'), (pattern, '這句在描述裡有 2 處，分不出是哪一處'), 'also where the two share a letter')

    def test_what_the_person_wrote_stays(self):
        text = ASKED + '。木架是淺色的松木，紅色的木箱在旁邊。'
        self.assertEqual(self.one(text, '中層放一個紅色的杯子', '中層放一個藍色的杯子'), (text, '這是你寫的字'))
        self.assertEqual(self.one(text, '紅色的杯子。木架是淺色的松木', '藍色的杯子。木架是鐵的'), (text, '這是你寫的字'), 'also when only its beginning is his')
        self.assertEqual(self.one(text, '紅色的木箱', '藍色的木箱')[1], '')

    def test_letters_that_the_request_asks_for_stay(self):
        asked, text = '麵包店的招牌寫著「晨光」', '麵包店的木頭招牌上寫著「晨光」，字是白色的，玻璃門上貼著「OPEN」。門口有一盆花。'
        for instead in ('招牌上寫著「星光」', '招牌上沒有字', '招牌上寫著晨光'):
            self.assertEqual(self.one(text, '招牌上寫著「晨光」', instead, asked), (text, '會改到你要寫在圖上的字'))
        self.assertEqual(self.one(text, '木頭招牌上寫著「晨光」', '綠色招牌上寫著「晨光」', asked)[1], '', 'the board around them may change')
        self.assertEqual(self.one(text, '有一盆花', '有一塊寫著「特價」的木板', asked), (text, '會多出你沒有要的字'))
        self.assertEqual(self.one(text, '有一盆花', '有一塊寫著「OPEN」的木板', asked)[1], '', 'the writer had these letters already, and no correction is blamed for them')
        self.assertEqual(self.one(text, '玻璃門上貼著「OPEN」', '玻璃門上什麼都沒有', asked)[1], '', 'nobody asked for these')
        self.assertEqual(self.one('麵包店有木頭招牌。', '木頭招牌', '寫著「晨光」的木頭招牌', asked)[1], '', 'the letters that were forgotten come back')

    def test_letters_of_every_length_and_in_every_mark_stay(self):
        menu, welcome = '早餐店今日特價：蔥抓餅加蛋四十五元、鮮奶茶三十元、蘿蔔糕二十五元、飯糰四十元，賣完為止，謝謝光臨', 'Welcome to the Grand Opening of Our New Bakery'
        for asked, text, quote, instead in (
                (f'一塊黑板，寫著「{menu}」', f'黑板上寫著「{menu}」，粉筆字很工整。', '四十五元', '五十五元'),
                (f'布條寫著「{welcome}」', f'白色布條上寫著「{welcome}」，兩邊有花。', f'寫著「{welcome}」', '沒有字'),
                ('布條寫著「早安\n晨光」', '白色布條上寫著「早安晨光」，兩邊有花。', '早安', '晚安'),
                ('封面寫著《小王子》的書', '書的封面寫著《小王子》，旁邊有一杯茶。', '小王子', '小公主'),
                ("牌子寫著'OPEN'", "門上的牌子寫著'OPEN'，旁邊有一盆花。", 'OPEN', 'CLOSED'),
                ("牌子寫著'Joe's Diner'", "門上的牌子寫著「Joe's Diner」，旁邊有一盆花。", "Joe's", "Jim's"),
                ('牌子寫著‘OPEN’', '門上的牌子寫著‘OPEN’，旁邊有一盆花。', 'OPEN', 'CLOSED')):
            self.assertEqual(self.one(text, quote, instead, asked), (text, '會改到你要寫在圖上的字'), asked)
        self.assertEqual(self.one('桌上有一本書。', '一本書', f'一本寫著「{welcome}」的書'), ('桌上有一本書。', '會多出你沒有要的字'), 'new letters may be long too')
        self.assertEqual(self.one('狗的碗在地上，旁邊有貓。', '有貓', '有狗', "the dog's bowl and the cat's toy")[1], '', 'these marks are no letters')

    def test_only_letters_that_he_does_not_want_may_go(self):
        text = '木頭招牌上寫著「晨光」，金色的字很亮。'
        for asked in ('招牌寫著「晨光」改用金色', '招牌寫「晨光」，不要漏掉「晨光」', '招牌寫著「晨光」，不要去掉', '不要去掉「晨光」', '不要霓虹燈的「晨光」招牌', '招牌上不要有「晨光」以外的字', '去掉「晨光」之外的字', 'a sign "晨光" with "OPEN" below it', '''don't remove the "晨光"''', '寫著「晨光」的字變成一群鳥', '招牌寫著「晨光」，字換成紅色'):
            self.assertEqual(self.one(text, '寫著「晨光」，金色的字很亮', '有金色的花紋', asked), (text, '會改到你要寫在圖上的字'), asked)
        for asked in ('去掉招牌上的「晨光」', '招牌上不要「晨光」', '招牌不要寫「晨光」', '把「晨光」拿掉', 'remove the "晨光" from the sign'):
            self.assertEqual(self.one(text, '寫著「晨光」，金色的字很亮', '有金色的花紋', asked)[1], '', asked)
        for asked in ('把「晨光」改成「星光」', '招牌的「晨光」換成「星光」', 'change "晨光" to "星光"'):
            self.assertEqual(self.one(text, '「晨光」', '「星光」', asked)[1], '', asked)

    def test_letters_that_he_wrote_without_marks(self):
        asked, text = '麵包店的招牌寫著晨光', '麵包店的招牌上寫著「星光」，門口有一盆花。'
        self.assertEqual(self.one(text, '寫著「星光」', '寫著「晨光」', asked)[1], '')
        self.assertEqual(self.one('麵包店有木頭招牌。', '木頭招牌', '寫著「晨光」的木頭招牌', asked)[1], '', 'also when there were none')
        self.assertEqual(self.one(text, '寫著「星光」', '寫著「月光」', asked), (text, '會多出你沒有要的字'))

    def test_only_the_new_piece_is_cleaned(self):
        self.assertEqual(self.one(TEXT, '藍色的杯子', '红色的杯子')[0], TEXT.replace('藍色', '紅色'), 'it is written as in Taiwan')
        self.assertEqual(self.one(TEXT, '藍色的杯子，', '紅色的\n杯子，')[0], TEXT.replace('藍色', '紅色'))
        for bad in ('抱歉，我無法協助', 'a\x07b'):
            self.assertEqual(self.one(TEXT, '藍色的杯子', bad), (TEXT, '換上的字不能用'))
        half = json.loads(r'"紅色\ud83d的杯子"')  # JSON lets a model write half of a character, and nobody can store that.
        self.assertEqual(self.one(TEXT, '藍色的杯子', half), (TEXT, '換上的字不能用'))
        _, used, unused = proof.corrected(TEXT, [row(half, half), {**row('藍色的杯子', '紅色的杯子'), 'why': half}], ASKED)
        self.assertEqual((used, unused), ([{**RIGHT[1], 'why': '紅色?的杯子'}], [{**row('紅色?的杯子', '紅色?的杯子'), 'because': '描述裡沒有這句'}]))
        self.assertEqual(self.one(TEXT, '藍色的杯子', '紅色的😀杯子')[1], '', 'a whole one is a letter like any other')
        _, (used,), _ = proof.corrected(TEXT, [row('藍色的杯子', '红色的\n杯子')], ASKED)
        self.assertEqual(used['instead'], '紅色的杯子', 'the record has the words that were really put in')
        with mock.patch.object(proof, '_screen', side_effect=proof.PromptRefused('x')) as screen:
            self.assertEqual(self.one(TEXT, '藍色的杯子', '紅色的杯子'), (TEXT, '換上的字不能用'))
            screen.assert_called_once_with('紅色的杯子')
        long = '木架旁有一面“老”鏡子，' + '牆上掛著畫，' * 330 + '中層放著藍色的杯子。'
        self.assertGreater(len(long), 2000)
        self.assertEqual(self.one(long, '藍色的杯子', '紅色的杯子')[0], long.replace('藍色', '紅色'), 'a long text and quotation marks of the writer are no reason')
        full = '牆' * 3990 + '中層放著藍色的杯子。'
        self.assertEqual(self.one(full, '藍色的杯子', '紅色的杯子')[1], '')
        self.assertEqual(self.one(full, '藍色的杯子', '紅色的杯子和一隻貓'), (full, '換了會超過 4,000 字'))

    def test_the_length_that_he_wants_stays(self):
        longer, same, shorter = row('藍色的杯子', '又高又大的紅色杯子'), row('藍色的杯子', '紅色的杯子'), row('，木紋很清楚', '')
        for most, rows, because in ((len(TEXT), [longer], [f'換了會超過你要的 {len(TEXT)} 字']), (len(TEXT) + 4, [longer], []), (len(TEXT), [same], []), (len(TEXT), [shorter, longer], []), (len(TEXT) - 9, [same], []), (len(TEXT) - 9, [longer], [f'換了會超過你要的 {len(TEXT) - 9} 字'])):
            _, used, unused = proof.corrected(TEXT, rows, ASKED, most)
            self.assertEqual(([u['because'] for u in unused], len(used)), (because, len(rows) - len(because)), (most, rows))

    def test_for_whom(self):
        on = {'proof': True, 'helper': FAST}
        self.assertTrue(proof.fits(on))
        for no in ({'proof': False}, {'helper': None}, {'helper': 'builtin'}, {'helper': 'ollama:big'}, {'hint': '改成夜景'}, {'more': True}, {'helpers': [{}]}, {'style_ref': 'a.png'}, {'style_only': True}, {'needs': 'x'}, {'backdrop': 'none'}):
            self.assertFalse(proof.fits({**on, **no}), no)
        self.assertFalse(proof.fits(on, ['base.png']))
        key = lambda **more: noctq_ahead.key_of('門', {'aspect': '1:1', 'helper': FAST, **more})
        self.assertNotEqual(key(proof=True), key())
        self.assertEqual(key(proof=False), key())


class Asking(unittest.TestCase):
    def ask(self, *answers, text=TEXT, live=None, **more):
        """(the text, the questions, what was kept of it)."""
        asked, kept, left = [], [], list(answers)

        def answer(system, user, **how):
            asked.append((system, user, how['seed'], how['temperature'], how['schema'], helper._think.get(), hears.get()))
            now = left.pop(0)
            if isinstance(now, BaseException):
                raise now
            return now
        token = hears.set(live)
        try:
            with mock.patch.object(helper, 'ask_during_job', answer), mock.patch.object(helper.noctq_effort, 'usable', lambda model, level: level), mock.patch.object(noctq_record, '_close', kept.append):
                return proof.proofread(text, ASKED, FAST, **more), asked, kept
        finally:
            hears.reset(token)

    def test_the_question(self):
        new, asked, (box,) = self.ask(said(*RIGHT))
        self.assertEqual(new, DRAWN)
        self.assertEqual(asked, [(proof.PROOF, f'Request: {ASKED}\n\nDescription:\n{TEXT}' + helper.SHAPED.format(json.dumps(proof.PROBLEMS)), 11, 0, None, 'low', None)])
        self.assertEqual((box.kind, box.typed, box.said, box.made, box.about), ('words', TEXT, ASKED, DRAWN, {'for': 'proof', 'used': RIGHT, 'unused': []}))
        self.assertEqual((len(proof.PROOF), proof.PROOF[:29], proof.PROOF[-27:]), (1583, 'A person asked for a picture.', 'No problem: an empty list.'.rjust(27)))

    def test_what_must_not_appear_goes_along(self):
        _, ((system, *_),), _ = self.ask(said(), avoid='植物、貓')
        self.assertEqual(system, proof.PROOF + '\nThe user does not want to see this in the picture: 植物、貓\nAdd none of it. Do not mention it either, not even to say that it is missing. What the request itself asks for stays.')
        self.assertEqual(noctq_record.rule_name(system)[0], '校對描述的規則')

    def test_an_answer_that_nobody_can_read_is_asked_for_once_more(self):
        for broken in ('{"problems": [{"quote": ', '', 'all is well', '{"problems": "none"}'):
            new, asked, _ = self.ask(broken, said(RIGHT[1]))
            self.assertEqual((new, [a[2:4] for a in asked]), (TEXT.replace('藍色', '紅色'), [(11, 0), (12, .2)]))
            new, asked, (box,) = self.ask(broken, broken)
            self.assertEqual((new, len(asked), box.made, box.about), (TEXT, 2, TEXT, {'for': 'proof', 'failed': 'unread'}))
        new, asked, (box,) = self.ask(said(row('不在裡面', 'x')))
        self.assertEqual((new, len(asked), box.about['unused'][0]['because']), (TEXT, 1, '描述裡沒有這句'), 'it was read, so it is not asked again')

    def test_every_failure_leaves_the_text(self):
        for wrong in (asyncio.TimeoutError(), OSError('x'), RuntimeError('x'), helper.noctq_effort.TooLong(), ValueError('x'), KeyError('x'), TypeError('x'), Exception('x')):
            new, asked, (box,) = self.ask(wrong)
            self.assertEqual((new, len(asked), box.made, box.about['failed']), (TEXT, 1, TEXT, 'ended'), repr(wrong))

    def test_a_stop_passes_through(self):
        class Dropped(Exception):
            pass
        for stopped in (noctq_stop.Stopped(), noctq_stop.Detached()):
            with self.assertRaises(type(stopped)):
                self.ask(stopped)
        self.addCleanup(noctq_stop.current.reset, noctq_stop.current.set(mock.Mock(check=mock.Mock(side_effect=Dropped()))))
        with self.assertRaises(Dropped):
            self.ask(Dropped())

    def test_whoever_looks_on(self):
        live = Live()
        states, tell = [], live.tell
        live.tell = lambda state, *a, **more: (states.append((state, live.texts[0][0])), tell(state, *a, **more))
        self.ask(said(*RIGHT), live=live)
        self.assertEqual((states, live.texts), ([('proof', TEXT)], {0: [DRAWN, '']}), 'the whole text first, and then the corrected one')

    def test_another_language_stays(self):
        for text in ('A wooden shelf with three boards stands before a white wall. The sign reads 「晨光」.', '棚には三つの段があり、真ん中の段に赤いカップが置かれています。', '나무 선반에 세 개의 칸이 있다.', ''):
            self.assertEqual(self.ask(text=text), (text, [], []))


class Bench(unittest.TestCase):
    GROUP = 20

    @classmethod
    def begin(cls):
        pass

    @classmethod
    def setUpClass(cls):
        cls.folder = own_folder(Together())
        cls.env = Environment(cls.folder.__enter__(), basalt=True)
        cls.begin()
        cls.env.start()
        cls.env.call('/api/write-preview', {'prompt': '一扇門', 'expand': True, 'helper': FAST})  # Now the stand-in is there.

    @classmethod
    def tearDownClass(cls):
        cls.env.stop()
        cls.folder.__exit__(None, None, None)

    def setUp(self):
        self.engine(answer=TEXT, proof=said(*RIGHT), pace=0, delay=0, fail=0, texts=[])

    def engine(self, **values):
        return self.env.control('basalt_url', **values)

    def asked(self):
        """What the engine was asked since the last look: 'write' or 'proof' for each question, and the questions without what differs every time."""
        found = self.engine()['texts']
        self.engine(texts=[])
        return ['proof' if proof.PROOF[:60] in json.dumps(q) else 'write' for q in found], [{k: v for k, v in q.items() if k != 'seed'} for q in found]

    def rows(self, first):
        for _ in range(800):
            last = self.env.call('/api/jobs')[1]['last_batch']
            if last and last['id'] == first:
                return [self.env.job(j) for j in last['ids']]
            time.sleep(.05)
        raise AssertionError('the batch does not end')

    def written(self, **body):
        """What a writing of the page ends with, and all that it told."""
        from urllib.request import Request
        from lab import _open
        id, sheet = name(), body.pop('sheet', None) or name()
        self.assertEqual(self.env.call('/api/writing', {'id': id, 'sheet': sheet, 'prompt': ASKED, 'helper': FAST, **body})[0], 202)
        with _open(Request(f'http://127.0.0.1:{self.env.board_port}/api/writing/{id}'), timeout=30) as reply:
            heard = [json.loads(line) for line in reply]
        return heard[-1]['done'], heard, id, sheet

    def boxes(self, jid):
        return [s for s in self.env.call(f'/api/jobs/{jid}/record')[1]['steps'] if s['kind'] == 'words']


class Workbench(Bench):
    def test_a_picture_is_drawn_from_the_corrected_text(self):
        self.engine(proof=said(*RIGHT, row('不在裡面', 'x')))
        job = self.env.wait(self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True))
        self.assertEqual((job['status'], job['prompt'], job['options']['typed'], 'write_note' in job['options']), ('done', DRAWN, ASKED, False))
        self.assertEqual(self.asked()[0], ['write', 'proof'])
        written, checked = self.boxes(job['id'])
        self.assertEqual((written['for'], written['made'], checked['for'], checked['typed'], checked['made'], checked['used']), ('write', TEXT, 'proof', TEXT, DRAWN, RIGHT))
        self.assertEqual(checked['unused'], [{**row('不在裡面', 'x'), 'because': '描述裡沒有這句'}])
        self.assertEqual([q['used'] for q in checked['asked']], [True])
        self.assertEqual((checked['asked'][0]['system']['name'], checked['asked'][0]['set']['think'], 'taken' in checked), ('校對描述的規則', 'low', False))
        self.assertEqual([s['key'] for s in job['result']['way']].count('write'), 1)

    def test_the_step_is_told_under_the_picture(self):
        self.engine(delay=.6)
        jid, seen = self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True, count=2, vary=True), []
        for _ in range(400):
            job = self.env.job(jid)
            if job['stage'] not in seen[-1:]:
                seen.append(job['stage'])
            if job['status'] == 'done':
                break
            time.sleep(.03)
        self.rows(jid)
        told = [s for s in seen if s in ('補寫第 1 份，共 2 份', '校對描述，第 1 份，共 2 份', '補寫第 2 份，共 2 份', '校對描述，第 2 份，共 2 份')]
        self.assertEqual([*dict.fromkeys(told)], ['補寫第 1 份，共 2 份', '校對描述，第 1 份，共 2 份', '補寫第 2 份，共 2 份', '校對描述，第 2 份，共 2 份'], seen)

    def test_without_the_field_everything_is_as_before(self):
        ways = {}
        for field in ({}, {'proof': False}, {'proof': 'yes'}, {'proof': True}):
            jobs = [self.env.wait(self.env.submit(prompt=ASKED, expand=True, helper=FAST, seed=4, **field))]
            done = self.written(seed=4, **field)[0]
            kinds, asked = self.asked()
            ways[json.dumps(field)] = asked
            self.assertEqual((kinds, jobs[0]['prompt'], done['texts'], jobs[0]['options'].get('proof')),
                             (['write', 'proof'] * 2, DRAWN, [DRAWN], True) if field.get('proof') is True else (['write'] * 2, TEXT, [TEXT], None))
        first, *others = [ways[k] for k in ways]
        self.assertEqual(others[:2], [first, first])
        self.assertEqual(others[2][::2], first, 'the writer is asked the same with it')

    def test_what_he_does_not_want_and_the_length_that_he_wants_count(self):
        ask = lambda **more: self.env.wait(self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True, **more))
        ask(negative=NEGATIVE + ", 植物"), ask(negative=NEGATIVE), ask()
        systems = [q['messages'][0]['content'] for q in self.engine()['texts'] if proof.PROOF[:60] in json.dumps(q)]
        self.assertEqual(['植物' in json.dumps(s, ensure_ascii=False) for s in systems], [True, False, False])
        self.assertEqual(systems[1:], [systems[2]] * 2, 'the usual ones are no news')
        long = said(row('上層放著一盆小植物', '上層空著，' + '左邊的木板是淺色的，' * 5 + '右邊也是'))
        self.engine(proof=long)
        job = ask(detail='50-70')
        self.assertEqual((job['prompt'], [u['because'] for u in self.boxes(job['id'])[-1]['unused']]), (TEXT, ['換了會超過你要的 70 字']))
        self.assertGreater(len(ask()['prompt']), 70, 'without a length in numbers it may')

    def test_every_picture_of_a_batch(self):
        self.engine(answer=MANY, proof=[said(row('主要顏色是褐色和米色', f'主要顏色是第 {n} 種綠色')) for n in (1, 2, 3)])
        jobs = self.rows(self.env.submit(prompt='一碗麵', expand=True, helper=FAST, proof=True, count=3, vary=True))
        self.assertEqual([j['prompt'] for j in jobs], [fill(MANY, n).replace('褐色和米色', f'第 {n} 種綠色') for n in (1, 2, 3)])
        self.assertEqual(self.asked()[0], ['write', 'proof'] * 3)
        self.assertEqual([[b['for'] for b in self.boxes(j['id'])] for j in jobs], [['write', 'proof']] * 3)
        # Texts that are alike are written again first. Only the one that stays is compared.
        self.engine(answer=TEXT, proof=said(*RIGHT))
        jobs = self.rows(self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True, count=2, vary=True))
        self.assertEqual((self.asked()[0], [j['prompt'] for j in jobs]), (['write', 'proof', *['write'] * 3, 'proof'], [DRAWN] * 2))
        # One text for all of them.
        jobs = self.rows(self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True, count=2))
        self.assertEqual((self.asked()[0], [j['prompt'] for j in jobs]), (['write', 'proof'], [DRAWN] * 2))

    def test_words_on_the_page(self):
        self.engine(delay=.4)
        done, heard, id, sheet = self.written(proof=True)
        self.assertEqual((done['texts'], done['how']), ([DRAWN], 'first'))
        states = [part['state'] for part in heard if 'state' in part]
        self.assertEqual((states[-1], [part['whole'] for part in heard if 'whole' in part][-1]), ('proof', DRAWN))
        self.assertNotIn('problems', json.dumps(heard))
        self.asked()
        job = self.env.wait(self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True, sheet=sheet, version=id, texts=[DRAWN]))
        self.assertEqual((job['prompt'], self.asked()[0], [b['for'] for b in self.boxes(job['id'])]), (DRAWN, [], ['write', 'proof']), 'it was compared when it was written')
        job = self.env.wait(self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True, sheet=sheet, version=id, texts=['我自己改過的字，杯子是藍色的。']))
        self.assertEqual((job['prompt'], self.asked()[0]), ('我自己改過的字，杯子是藍色的。', []))
        for change in {'hint': '改成夜景'}, {'more': True}:
            self.engine(answer='夜裡的木架立在牆前，月光照在木板上，三層都看得清楚，旁邊的窗戶透進深藍色的光，地上有細長的影子。')
            self.written(proof=True, sheet=sheet, texts=[DRAWN], **change)
            self.assertEqual(self.asked()[0], ['write'], change)

    def test_a_stop_while_it_compares(self):
        self.engine(delay=1.5)
        id, sheet = name(), name()
        self.env.call('/api/writing', {'id': id, 'sheet': sheet, 'prompt': ASKED, 'helper': FAST, 'proof': True})
        for _ in range(200):
            now = self.env.call('/api/jobs')[1]['writing']
            if now and now['state'] == 'proof':
                break
            time.sleep(.03)
        self.env.call(f'/api/writing/{id}/stop', {})
        version, = self.env.call('/api/words/' + sheet)[1]['versions']
        self.assertEqual((version['texts'], version['how']), ([TEXT], 'half'), 'the whole text is there')
        jid = self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True)
        self.env.wait(jid, states=('running',), where=lambda job: job['stage'] == '校對描述')
        self.assertEqual(self.env.call('/api/stop', {'key': jid})[0], 202)
        self.assertEqual(self.env.wait(jid)['stage'], '已停止')
        self.assertEqual(self.boxes(jid)[-1]['asked'][-1]['end'], 'stopped')

    def test_a_failure_costs_nothing(self):
        for broken, asked in ((['no', said()], 3), ('no', 3), ('{"problems": [', 3), (said(), 2)):
            self.engine(proof=broken)
            job = self.env.wait(self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True))
            self.assertEqual((job['status'], job['prompt'], len(self.asked()[0]), job['options'].keys() & {'write_note', 'same_note'}), ('done', TEXT, asked, set()))
            self.assertFalse(any(s.get('bad') for s in job['result']['way']))
            self.assertEqual([q['used'] for q in self.boxes(job['id'])[-1]['asked']], [False, True] if isinstance(broken, list) else [True] if asked == 2 else [False] * 2)
        for half in r'{"problems": [{"quote": "藍色的杯子", "why": "x", "instead": "紅色\ud83d的杯子"}]}', r'{"problems": [{"quote": "沒有\ud83d的字", "why": "x", "instead": "x"}]}':
            self.engine(proof=half)
            job = self.env.wait(self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True))
            self.assertEqual((job['status'], job['prompt'], [(b['for'], len(b.get('unused', ()))) for b in self.boxes(job['id'])]), ('done', TEXT, [('write', 0), ('proof', 1)]))

    def test_what_is_written_while_he_types(self):
        draft = {'prompt': ASKED, 'expand': True, 'helper': FAST, 'preset': 'draft'}
        for first, then, again in ((True, True, False), (False, True, True), (True, False, True)):
            with self.subTest(first=first, then=then):
                self.env.call('/api/write-ahead', {**draft, 'prompt': '別的句子'})
                self.asked()
                there = self.env.call('/api/write-ahead', {**draft, 'proof': first})[1]
                self.assertEqual((there['ready'], there['text'], self.asked()[0]), (True, DRAWN if first else TEXT, ['write', 'proof'] if first else ['write']))
                job = self.env.wait(self.env.submit(**draft, proof=then))
                self.assertEqual((job['prompt'], self.asked()[0]), (DRAWN if then else TEXT, (['write', 'proof'] if then else ['write']) if again else []))
        self.env.call('/api/write-ahead', {**draft, 'proof': True})
        self.asked()
        self.assertEqual((self.written(proof=True)[0]['texts'], self.asked()[0]), ([DRAWN], []), 'the page takes them too')

    def test_what_is_never_compared(self):
        shot = png(picture())
        for body in ({'upload': shot}, {'helpers': [{'upload': shot, 'role': 'thing'}]}, {'style': {'name': '水彩', 'text': '透明水彩。'}, 'style_pictures': [shot]}, {'backdrop': 'none'}, {'helper': None}):
            with self.subTest(body=[*body]):
                job = self.env.wait(self.env.submit(**{'prompt': ASKED, 'expand': True, 'helper': FAST, 'proof': True, **body}))
                self.assertEqual((job['status'], 'proof' in job['options'], 'proof' in self.asked()[0]), ('done', False, False))
        job = self.env.wait(self.env.submit(prompt=ASKED, helper=FAST, proof=True, expand=False))
        self.assertEqual((job['prompt'], 'proof' in job['options'], self.asked()[0]), (ASKED, False, []))

    def test_one_more_picture_goes_by_the_switch_of_now(self):
        self.engine(fail=500)
        job = self.env.wait(self.env.submit(prompt=ASKED, expand=True, helper=FAST))
        self.assertTrue(job['options']['write_note'])
        self.engine(fail=0)
        for now, text in ((True, DRAWN), (False, TEXT)):
            self.asked()
            new = self.env.wait(self.env.call('/api/again', {'id': job['id'], 'proof': now})[1]['id'])
            self.assertEqual((new['prompt'], new['options'].get('proof', False)), (text, now))

    def test_jobs_in_line(self):
        self.engine(delay=.3)
        first = self.env.submit(prompt='一座燈塔', expand=True, helper=FAST)
        second = self.env.submit(prompt=ASKED, expand=True, helper=FAST, proof=True)
        self.env.wait(first), self.env.wait(second)
        self.assertEqual((self.env.job(first)['prompt'], self.env.job(second)['prompt'], self.asked()[0]), (TEXT, DRAWN, ['write', 'write', 'proof']))


# The real workbench with short limits: the writer has 8 s, and 6 s for one question. One question of the comparison has 11 s, and all of it has 13 s on the page.
SHORT = '''import runpy, sys
sys.path.insert(0, {app!r})
import noctq_effort, noctq_ollama, noctq_writing
noctq_effort.TIME, noctq_writing.SECONDS, noctq_writing.LOADS, noctq_ollama.PATIENCE = 5, 4, 4, 6
noctq_ollama.chat.__kwdefaults__['timeout'] = 6
sys.argv[0] = {app!r} + '/noctq_board.py'
runpy.run_path(sys.argv[0], run_name='__main__')
'''


class Late(Bench):
    """A comparison without an end costs the page no text. The writer has taken most of its own time by then."""

    @classmethod
    def begin(cls):
        wrapper = Path(cls.env.folder) / 'short.py'
        wrapper.write_text(SHORT.format(app=str(Path(proof.__file__).parent)), encoding='utf-8')
        cls.env.board.command = [*cls.env.python, str(wrapper)]

    def test_its_time_counts_from_its_own_start(self):
        endless = 'x' * 6000
        for answers, states in (([endless], 1), (['x' * 60, endless], 2)):
            with self.subTest(tries=states):
                self.engine(pace=.07, proof=answers)
                done, heard, id, sheet = self.written(proof=True)
                self.assertEqual((done['texts'], done['how'], done.get('failed')), ([TEXT], 'first', None))
                self.assertEqual([part['state'] for part in heard if 'state' in part][-1], 'proof')
                self.assertEqual(self.env.call('/api/words/' + sheet)[1]['versions'][0]['texts'], [TEXT])
                self.assertEqual(self.asked()[0], ['write'] + ['proof'] * states)


if __name__ == '__main__':
    unittest.main()
