"""The words that a model writes for a sentence, while they come, and every version of them."""
import hashlib
import json
import sqlite3
import sys
import threading
import time
import unittest
import urllib.request
import uuid
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import alone  # noqa: E402, F401
from lab import Environment, _open, picture, png
from programs import Together, own_folder
from scenes import fill

FAST = 'basalt:Fast-35B-Uncensored'
LONG = '湖面停著一艘深綠色的小木船，船身的漆面平滑，木板的接縫筆直，兩支木槳整齊地放在座板上。前景是圓潤的鵝卵石，背景是薄霧中的杉樹林，清晨的光從右後方照來。'
NIGHT = '夜裡的湖面映著月光，深藍色的小木船靠在木棧橋旁邊，船頭掛著一盞亮著的油燈，岸上的杉樹林只剩下黑色的輪廓，水面有細細的銀色波紋。'

MANY = '第<number>種畫面：<scene>主要顏色是褐色和米色。'


def name():
    return uuid.uuid4().hex


class Writing(unittest.TestCase):
    GROUP = 5

    @classmethod
    def setUpClass(cls):
        cls.folder = own_folder(Together())
        cls.env = Environment(cls.folder.__enter__(), basalt=True, turbo_lora='turbo.safetensors').start()

    @classmethod
    def tearDownClass(cls):
        cls.env.stop()
        cls.folder.__exit__(None, None, None)

    def setUp(self):
        self.env.control(steps_delay=.01, writer=None)
        self.engine(answer=LONG, pace=.002, delay=0, thought='', fail=0, stuck=False, loading=False)

    def engine(self, **values):
        """The stand-in starts with the first question, so there may be nobody to tell yet."""
        for _ in range(2):
            try:
                return self.env.control('basalt_url', **values)
            except OSError:
                self.env.call('/api/write-preview', {'prompt': '一扇門', 'expand': True, 'helper': FAST})
        raise AssertionError('no engine')

    def begin(self, sheet=None, id=None, **body):
        id, sheet = id or name(), sheet or name()
        code, said = self.env.call('/api/writing', {'id': id, 'sheet': sheet, 'prompt': '湖邊的小木船', 'helper': FAST, **body})
        self.assertEqual((code, said), (202, {'id': id}))
        return id, sheet

    def hear(self, id, seconds=30, until=lambda part: False):
        """[(seconds since the call, part)] of one listener."""
        origin, heard, began = f'http://127.0.0.1:{self.env.board_port}', [], time.monotonic()
        with _open(urllib.request.Request(origin + '/api/writing/' + id), timeout=seconds) as reply:
            for line in reply:
                part = json.loads(line)
                heard.append((time.monotonic() - began, part))
                if until(part):
                    break
        return heard

    @staticmethod
    def joined(heard, n=0):
        text = ''
        for _, part in heard:
            if part.get('n') == n:
                text = part['whole'] if 'whole' in part else text + part.get('add', '')
        return text

    def words(self, sheet):
        return self.env.call('/api/words/' + sheet)[1]['versions']

    def job_text(self, jid):
        import io
        from PIL import Image
        graph = json.loads(Image.open(io.BytesIO(self.env.call('/image/' + jid, raw=True)[1])).info['prompt'])
        return max((n['inputs']['prompt'] for n in graph.values() if n['class_type'].startswith('TextEncode')), key=len)

    def rows(self, first, seconds=40):
        """The pictures of a batch, when all of them are there."""
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            last = self.env.call('/api/jobs')[1]['last_batch']
            if last and last['id'] == first:
                return [self.env.job(j) for j in last['ids']]
            time.sleep(.05)
        raise AssertionError('the batch does not end')

    def busy(self):
        """A picture that writes, so that whatever is sent now stands in the line behind it."""
        jid = self.env.submit(prompt='一座燈塔', expand=True, helper=FAST)
        self.env.wait(jid, states=('running',))
        time.sleep(.4)
        return jid

    def test_the_letters_come_while_it_writes_and_the_end_is_what_is_kept(self):
        self.engine(pace=.01)
        id, sheet = self.begin()
        self.assertEqual(self.begin(sheet, id), (id, sheet), 'the same id twice is the same writing')
        first = self.hear(id)
        texts = [at for at, part in first if part.get('n') == 0]
        self.assertGreater(len(texts), 8, first)
        self.assertGreater(texts[-1] - texts[0], .4, 'they do not come all at once')
        done = first[-1][1]['done']
        self.assertEqual(self.joined(first), done['texts'][0])
        self.assertEqual((done['how'], done['sentence'], done['id'], done['helper']), ('first', '湖邊的小木船', id, FAST))
        self.assertEqual([part['state'] for _, part in first if 'state' in part][-1], 'write')
        late = [part for _, part in self.hear(id)]
        self.assertEqual([part['whole'] for part in late if 'whole' in part], done['texts'], 'who comes late gets all of it once')
        self.assertEqual([v['texts'] for v in self.words(sheet)], [done['texts']])
        self.assertIn('湖面停著一艘', done['texts'][0])

    def test_versions_are_added_and_never_changed(self):
        one, sheet = self.begin()
        first = self.hear(one)[-1][1]['done']
        self.engine(answer=NIGHT)
        two, _ = self.begin(sheet, hint='改成夜景', texts=first['texts'], **{'from': one})
        second = self.hear(two)[-1][1]['done']
        self.assertEqual((second['texts'], second['how'], second['hint'], second['from']), ([NIGHT], 'hint', '改成夜景', one))
        self.assertIn('Change:', json.dumps(self.engine()['asked'], ensure_ascii=False))
        self.engine(answer='牆邊有三個空的玻璃罐，木棧橋的欄杆上搭著一條米白色的粗繩，遠處的山頂還留著一點雪。')
        three, _ = self.begin(sheet, more=True, texts=second['texts'])
        third = self.hear(three)[-1][1]['done']
        self.assertTrue(third['texts'][0].startswith(NIGHT) and len(third['texts'][0]) > len(NIGHT), third)
        hand = {'id': name(), 'texts': ['我自己寫的字。'], 'how': 'hand', 'sentence': '湖邊的小木船', 'from': three}
        self.assertEqual(self.env.call('/api/words/' + sheet, hand)[0], 200)
        self.env.call('/api/words/' + sheet, hand)  # Sent twice, because the first answer was lost.
        rows = self.words(sheet)
        self.assertEqual([(v['how'], v['id']) for v in rows], [('first', one), ('hint', two), ('more', three), ('hand', hand['id'])])
        self.assertEqual(rows[0]['texts'], first['texts'])
        self.engine(answer=LONG)
        other, _ = self.begin(sheet, other=True, seed=5)
        self.assertEqual(self.hear(other)[-1][1]['done']['how'], 'other')
        self.assertNotEqual(self.engine()['asked']['seed'], 5, 'with the same seed the same words would come')

    def test_a_change_of_the_words_knows_the_sentence_and_the_settings(self):
        settings = {'backdrop': 'none', 'style': {'name': '水彩', 'text': '透明水彩，紙紋明顯。'}}
        for typed in (None, '小木船'):
            said = {**settings, **({'typed': typed} if typed else {})}
            one, sheet = self.begin(**said)
            texts = self.hear(one)[-1][1]['done']['texts']
            for change in {'hint': '改成夜景'}, {'more': True}:
                with self.subTest(change=change, typed=typed):
                    self.hear(self.begin(sheet, texts=texts, **said, **change)[0])
                    asked = json.dumps(self.engine()['asked'], ensure_ascii=False)
                    for told in (f"Request: {typed or '湖邊的小木船'}", 'transparent background', '紙紋明顯'):
                        self.assertIn(told, asked)

    def test_a_change_of_a_selection_is_told_that_only_a_part_is_drawn(self):
        with_part = {'upload': png(picture()), 'region_mask': png(picture()), 'style': {'name': '水彩', 'text': '透明水彩，紙紋明顯。'}}
        for change in {}, {'hint': '改成紅色', 'texts': ['把杯子改成藍色。']}:
            with self.subTest(change=change):
                self.hear(self.begin(prompt='把杯子改成藍色', **with_part, **change)[0])
                asked = json.dumps(self.engine()['asked'], ensure_ascii=False)
                self.assertIn('The changed part is also drawn', asked)
                self.assertNotIn('The whole picture is also redrawn', asked)

    def test_two_devices_add_at_the_same_time(self):
        sheet, ids = name(), [name() for _ in range(6)]
        adds = [threading.Thread(target=self.env.call, args=('/api/words/' + sheet, {'id': id, 'texts': [id], 'how': 'hand', 'sentence': 'x'})) for id in ids]
        mark = self.env.call('/api/shared')[1]
        for t in adds:
            t.start()
        for t in adds:
            t.join()
        self.assertEqual({v['id'] for v in self.words(sheet)}, set(ids))
        news = self.env.call(f"/api/shared?since={mark['rev']}&store={mark['store']}")[1]
        self.assertEqual(news['words'], [sheet], 'the other page hears of it')

    def test_a_thought_is_never_shown_and_a_repeated_question_shows_nothing_twice(self):
        self.engine(thought='secret plan ' * 4, pace=.004)
        id, _ = self.begin(think='low')
        heard = self.hear(id)
        self.assertNotIn('secret', json.dumps(heard))
        self.assertIn('think', [part.get('state') for _, part in heard])
        self.engine(thought='', pace=.002, answer=LONG)
        id, sheet = self.begin(detail='rich')  # Several rounds, and the stand-in says the same in every one of them.
        heard = self.hear(id)
        self.assertEqual(self.joined(heard), self.words(sheet)[0]['texts'][0])
        self.assertEqual(self.joined(heard).count('兩支木槳'), 1)

    def test_a_stop_keeps_what_is_there(self):
        self.engine(pace=.03)
        id, sheet = self.begin()
        letters = []
        self.hear(id, until=lambda part: letters.append(part.get('whole') or part.get('add') or '') or len(''.join(letters)) >= LONG.index('。') + 8)
        self.env.call(f'/api/writing/{id}/stop', {})
        end = self.hear(id)[-1][1]['done']
        self.assertEqual((end['how'], end['texts'][0][-1]), ('half', '。'), end)
        self.assertTrue(LONG.startswith(end['texts'][0]) and len(end['texts'][0]) < len(LONG), end)
        # While the model is loaded, or before the first sentence is whole, there is nothing to keep. The versions before it stay.
        self.engine(delay=3)
        id, _ = self.begin(sheet, other=True)
        time.sleep(.5)
        self.env.call(f'/api/writing/{id}/stop', {})
        self.assertIsNone(self.hear(id)[-1][1]['done'])
        self.assertEqual(len(self.words(sheet)), 1)
        self.engine(delay=0, pace=.002)
        self.assertEqual(self.env.wait(self.env.submit(prompt='a door', expand=False))['status'], 'done', 'the card is free')

    def test_a_failure_says_why_and_leaves_the_others(self):
        self.engine(fail=500)
        id, sheet = self.begin()
        self.assertTrue(self.hear(id)[-1][1]['failed'])
        self.assertEqual(self.words(sheet), [])
        self.engine(fail=0, answer='短')
        id, _ = self.begin(sheet)
        self.assertEqual(self.hear(id)[-1][1]['failed'], '補寫的內容不完整')
        self.assertEqual(self.env.call('/api/writing/' + name())[0], 404)
        self.assertEqual(self.env.call('/api/writing', {'id': name(), 'sheet': name(), 'prompt': 'x', 'hint': '改成夜景'})[0], 400)

    def test_the_model_is_asked_the_same_whether_somebody_listens_or_not(self):
        def asked():
            said = self.engine()['asked']
            said.pop('seed', None)
            return hashlib.sha256(json.dumps(said, sort_keys=True).encode()).hexdigest()  # Never the text of it.
        self.env.call('/api/write-preview', {'prompt': '湖邊的小木船', 'expand': True, 'helper': FAST})
        before = asked()
        id, _ = self.begin()
        self.hear(id)
        self.assertEqual(asked(), before)

    def test_a_stop_in_the_line_leaves_it(self):
        self.env.control(steps_delay=.3)
        jid = self.env.submit(prompt='a blue door', expand=False)
        self.env.wait(jid, states=('running',))
        time.sleep(.6)
        id, sheet = self.begin()
        self.hear(id, until=lambda part: part.get('state') == 'wait')
        self.env.call(f'/api/writing/{id}/stop', {})
        self.assertIsNone(self.hear(id, 5)[-1][1]['done'])
        self.assertEqual((self.words(sheet), self.env.wait(jid)['status']), ([], 'done'))

    def test_somebody_who_listens_and_fails_costs_no_words(self):
        class Bad:
            def __getattr__(self, _):
                raise RuntimeError('一個秘密')
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
        from noctq_live import Live
        live = Live()
        live._also.append(Bad())
        with self.assertLogs('noctq-board.live', 'WARNING') as log:
            live.asks(False)
            live.heard('湖面')
            live.settled('湖面。')
        self.assertEqual(live.shown()[0][0], '湖面。')
        self.assertNotIn('秘密', ''.join(log.output))

    def test_it_comes_between_two_pictures_and_never_gives_up_its_place(self):
        self.env.control(steps_delay=.25)
        first = self.env.submit(prompt='a red door', expand=False, count=3)
        self.env.wait(first, states=('running',))
        time.sleep(.6)  # It is marked as running a moment before it takes its place.
        id, _ = self.begin()
        listing = self.env.call('/api/jobs')[1]
        self.assertEqual((listing['writing']['id'], listing['writing']['state'], listing['analyzing']), (id, 'wait', False))
        waits = self.hear(id, until=lambda part: part.get('text') == '這張畫完就寫')
        self.assertEqual(waits[-1][1]['state'], 'wait')
        self.assertTrue(self.hear(id)[-1][1]['done'])
        batch = self.env.call('/api/jobs')[1]['batch']
        self.assertEqual((batch['done'], batch['left']), (1, 1), 'after the first picture and before the second one is drawn')
        self.env.control(steps_delay=.01)
        for _ in range(200):
            if not self.env.call('/api/jobs')[1]['active']:
                break
            time.sleep(.05)
        self.assertEqual(self.env.call('/api/jobs')[1]['last_batch']['done'], 3)

    def test_a_picture_waits_for_the_words_it_was_sent_with(self):
        self.engine(pace=.015)
        id, sheet = self.begin()
        jid = self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, writing=id, sheet=sheet)
        chats = self.engine()['chats']
        self.env.wait(jid, states=('running',))
        seen = self.joined(self.hear('job:' + jid, until=lambda part: 'add' in part))  # How many letters come at once is a matter of time.
        self.assertEqual((len(seen) > 1, seen), (True, LONG[:len(seen)]), 'they are seen at the empty picture')
        job = self.env.wait(jid)
        done = self.words(sheet)
        self.assertEqual((job['status'], job['prompt'], job['options']['typed'], job['options']['version']), ('done', done[0]['texts'][0], '湖邊的小木船', id), job)
        self.assertEqual((len(done), self.engine()['chats'] <= chats + 1), (1, True))
        self.assertEqual(self.job_text(jid), done[0]['texts'][0])
        self.engine(fail=500)
        id, _ = self.begin(sheet)
        job = self.env.wait(self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, writing=id, sheet=sheet, texts=['我讀過的那一版。']))
        self.assertEqual((job['status'], job['prompt']), ('done', '我讀過的那一版。'), 'the version that was shown is drawn')
        self.assertRegex(job['options']['unwritten'], '^補寫沒有寫成：.+。照先前那一版的字畫。$')
        job = self.env.wait(self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, writing=id))
        self.assertEqual((job['status'], job['prompt']), ('done', '湖邊的小木船'))
        self.assertTrue(job['options']['write_note'])

    def test_the_words_that_were_read_are_drawn(self):
        asked = self.engine()['chats']
        jid = self.env.submit(prompt='一隻貓', expand=True, helper=FAST, texts=['一隻黑貓坐在窗邊，窗外下著雨。'])
        job = self.env.wait(jid)
        self.assertEqual((job['prompt'], job['options']['typed'], self.job_text(jid)), ('一隻黑貓坐在窗邊，窗外下著雨。', '一隻貓', '一隻黑貓坐在窗邊，窗外下著雨。'))
        first = self.env.submit(prompt='一隻狗', expand=True, helper=FAST, count=2, vary=True, texts=['第一隻狗在草地上。', '第二隻狗在沙灘上。'])
        self.assertEqual(self.engine()['chats'], asked, 'nobody was asked')
        self.env.wait(first)
        for _ in range(200):
            last = self.env.call('/api/jobs')[1]
            if last['last_batch'] and last['last_batch']['id'] == first:
                break
            time.sleep(.05)
        rows = [self.env.job(j) for j in last['last_batch']['ids']]
        self.assertEqual([r['prompt'] for r in rows], ['第一隻狗在草地上。', '第二隻狗在沙灘上。'])
        self.assertEqual(len({r['options']['seed'] for r in rows}), 2)
        # One without a text writes its own when it is its turn.
        first = self.env.submit(prompt='一隻鳥', expand=True, helper=FAST, count=3, vary=True, texts=['第一隻鳥。', None, '第三隻鳥。'])
        for _ in range(300):
            last = self.env.call('/api/jobs')[1]
            if last['last_batch'] and last['last_batch']['id'] == first:
                break
            time.sleep(.05)
        rows = [self.env.job(j)['prompt'] for j in last['last_batch']['ids']]
        self.assertEqual((rows[0], rows[1][:4], rows[2]), ('第一隻鳥。', LONG[:4], '第三隻鳥。'))
        edit = self.env.wait(self.env.submit(prompt='換成紅色', upload=png(picture()), expand=True, helper=FAST, texts=['把木板換成鮮紅色的木板。']))
        self.assertEqual((edit['prompt'], edit['options']['typed']), ('把木板換成鮮紅色的木板。', '換成紅色'))
        self.assertEqual(self.env.call('/api/jobs', {'prompt': 'x', 'expand': True, 'texts': ['字' * 4001]})[0], 400)

    def test_what_a_picture_writes_for_itself_is_a_version_too(self):
        self.engine(pace=.01)
        sheet = name()
        jid = self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, sheet=sheet)
        self.env.wait(jid, states=('running',))
        heard = self.hear('job:' + jid)
        job = self.env.wait(jid)
        self.assertEqual(self.joined(heard), job['prompt'])
        self.assertEqual([(v['id'], v['how'], v['texts']) for v in self.words(sheet)], [(jid, 'auto', [job['prompt']])])
        self.assertEqual(job['options']['version'], jid)

    def test_a_set_in_the_line_keeps_the_words_that_were_read(self):
        self.engine(pace=.03)
        self.busy()
        chats, read = self.engine()['chats'], ['第一隻狗在草地上。', '第二隻狗在沙灘上。', '第三隻狗在雪地上。']
        first = self.env.submit(prompt='一隻狗', expand=True, helper=FAST, count=3, vary=True, sheet=name(), texts=read)
        some = self.env.submit(prompt='一隻貓', expand=True, helper=FAST, count=3, vary=True, texts=['第一隻貓。', None, '第三隻貓。'])
        self.engine(pace=.002)
        rows = self.rows(first)
        self.assertEqual([r['prompt'] for r in rows], read)
        self.assertEqual({r['options']['typed'] for r in rows}, {'一隻狗'})
        self.assertEqual(len({r['options']['seed'] for r in rows}), 3)
        rows = [r['prompt'] for r in self.rows(some)]
        self.assertEqual((rows[0], rows[1][:4], rows[2]), ('第一隻貓。', LONG[:4], '第三隻貓。'))
        self.assertEqual(self.engine()['chats'], chats + 1, 'only the one without words was written')

    def test_a_picture_in_the_line_waits_for_the_words_it_was_sent_with(self):
        self.engine(pace=.03)
        self.busy()
        id, sheet = self.begin(prompt='一隻狗')
        jid = self.env.submit(prompt='一隻狗', expand=True, helper=FAST, sheet=sheet, writing=id)
        time.sleep(1)
        self.engine(answer=NIGHT)
        job, done = self.env.wait(jid), self.hear(id)[-1][1]['done']
        self.assertEqual((self.job_text(jid), job['options']['version']), (done['texts'][0], id))
        self.assertEqual([v['id'] for v in self.words(sheet)], [id], 'and nobody writes a second one')

    def test_every_picture_of_a_set_names_the_version_that_has_its_words(self):
        def named(rows, sheet):
            texts = {v['id']: v['texts'] for v in self.words(sheet)}
            for n, row in enumerate(rows):
                self.assertEqual(texts[row['options']['version']][n], row['prompt'], n)
            return texts
        # Nobody looked at the card: the first one writes for all of them, or each one writes its own when it is its turn.
        for helper in FAST, None:
            with self.subTest(helper=helper):
                self.env.control(writer=LONG)
                sheet = name()
                rows = self.rows(self.env.submit(prompt='一隻鳥', expand=True, count=3, vary=True, sheet=sheet, **({'helper': helper} if helper else {})))
                self.assertEqual(len(named(rows, sheet)), 1, 'they are one version')
        # One that was left open gets its words when it is its turn, and they are found there.
        sheet, id = name(), name()
        self.env.call('/api/words/' + sheet, {'id': id, 'texts': ['橋的第一份字。', None], 'how': 'first', 'sentence': '一座橋'})
        rows = self.rows(self.env.submit(prompt='一座橋', expand=True, helper=FAST, count=2, vary=True, sheet=sheet, version=id, texts=['橋的第一份字。', None]))
        self.assertEqual(list(named(rows, sheet)), [id])
        # The same open place once more: what stands there by now is not replaced.
        rows = self.rows(self.env.submit(prompt='一座橋', expand=True, helper=FAST, count=2, vary=True, sheet=sheet, version=id, texts=['橋的第一份字。', None]))
        named(rows, sheet)
        # Sent while a new set was being written, with the one before it in the card.
        old = {'id': name(), 'texts': ['舊的一。', '舊的二。', '舊的三。'], 'how': 'hand', 'sentence': '一隻鳥'}
        sheet = name()
        self.env.call('/api/words/' + sheet, old)
        self.engine(pace=.01)
        id, _ = self.begin(sheet, prompt='一隻鳥', other=True, count=3, vary=True)
        rows = self.rows(self.env.submit(prompt='一隻鳥', expand=True, helper=FAST, count=3, vary=True, sheet=sheet, writing=id, texts=old['texts'], version=old['id']))
        self.assertEqual({r['options']['version'] for r in rows}, {id})
        named(rows, sheet)

    def test_a_job_that_is_faster_than_its_writing_waits_a_moment(self):
        id, sheet = name(), name()
        jid = self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, writing=id, sheet=sheet)
        self.env.wait(jid, states=('running',))
        time.sleep(1)  # Its pictures were on their way.
        self.engine(answer=NIGHT)
        self.begin(sheet, id)
        job, done = self.env.wait(jid), self.hear(id)[-1][1]['done']
        self.assertEqual((job['prompt'], job['options']['version']), (done['texts'][0], id))
        # One that never comes does not hold it up for ever, and it says so.
        job = self.env.wait(self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, writing=name(), sheet=sheet))
        self.assertEqual((job['status'], job['prompt'], job['options']['unwritten']), ('done', NIGHT, '補寫沒有寫成：工作台沒有收到這次補寫。這張自己再寫一次。'))

    def test_a_change_of_several_texts_keeps_the_ones_it_did_not_reach(self):
        texts = ['第一段很長的字，他自己改過。', '第二段很長的字，他自己改過。', '第三段很長的字，他自己改過。']
        self.engine(answer=NIGHT, pace=.02)
        id, sheet = self.begin(hint='改成夜景', texts=texts)
        self.hear(id, until=lambda part: part.get('n') == 1)
        time.sleep(1)
        self.env.call(f'/api/writing/{id}/stop', {})
        end = self.hear(id)[-1][1]['done']
        self.assertEqual((end['how'], end['texts'][0], end['texts'][2], end['stayed'][-1]), ('half', NIGHT, texts[2], 2), end)
        self.assertTrue(all(end['texts']), end)
        self.engine(answer=NIGHT, pace=.02)
        id, _ = self.begin(sheet, hint='改成夜景', texts=texts)
        self.hear(id, until=lambda part: part.get('n') == 0)
        time.sleep(.3)
        self.engine(answer='短', pace=0)
        end = self.hear(id)[-1][1]['done']
        self.assertEqual((end['texts'], end['stayed']), ([NIGHT, *texts[1:]], [1, 2]), 'and the page can say which ones')

    def test_a_stop_keeps_one_short_sentence_and_is_never_lost(self):
        self.engine(answer='霧很濃。船只露出船頭，' + LONG, pace=.12)
        id, sheet = self.begin()
        seen = []
        self.hear(id, until=lambda part: seen.append((0, part)) or '船只' in self.joined(seen))
        self.env.call(f'/api/writing/{id}/stop', {})
        end = self.hear(id)[-1][1]['done']
        self.assertEqual((end['how'], end['texts']), ('half', ['霧很濃。']))
        # The stop comes before the writing: its pictures were still on their way.
        self.engine(pace=.002)
        id, chats = name(), self.engine()['chats']
        self.env.call(f'/api/writing/{id}/stop', {})
        self.begin(sheet, id)
        self.assertIsNone(self.hear(id, 5)[-1][1]['done'])
        self.assertEqual((self.engine()['chats'], len(self.words(sheet)), self.env.call('/api/jobs')[1]['writing']), (chats, 1, None))

    def test_the_page_hears_which_round_it_is_and_how_long_it_took(self):
        self.engine(answer=NIGHT, pace=.03)
        id, sheet = self.begin(typed='小木船')
        self.assertEqual(self.env.call('/api/jobs')[1]['writing']['typed'], '小木船', 'another page can bring the sentence back')
        done = self.hear(id)[-1][1]['done']
        self.assertEqual((done['rounds'], done['seconds'] >= 1), (1, True), done)
        id, _ = self.begin(sheet, detail='rich')
        rounds = [(part['round'], part['why']) for _, part in self.hear(id) if part.get('round')]
        self.assertIn((2, 'more'), rounds)
        self.assertGreater(self.words(sheet)[1]['rounds'], 1)

    def test_words_on_their_way_are_taken_over(self):
        self.engine(pace=.02)
        chats, draft = self.engine()['chats'], {'prompt': '一座燈塔', 'expand': True, 'helper': FAST}
        ahead = threading.Thread(target=self.env.call, args=('/api/write-ahead', draft))
        ahead.start()
        time.sleep(1)
        id, sheet = self.begin(prompt='一座燈塔')
        heard = self.hear(id)
        ahead.join(10)
        self.assertEqual((heard[-1][1]['done']['texts'], self.engine()['chats']), (self.words(sheet)[0]['texts'], chats + 1), 'the model was asked once')
        self.assertGreater(len([1 for _, part in heard if 'add' in part]), 3, 'and its words are seen')

    def test_the_final_words_are_those_that_are_drawn(self):
        style, base = {'name': '水彩', 'text': '透明水彩，紙紋明顯。'}, png(picture())
        words = ['一隻黑貓坐在 pic1 的窗邊。']
        for what, body in {'new': {}, 'style': {'style': style}, 'alone': {'backdrop': 'none'}, 'like': {'style': style, 'style_pictures': [base]}, 'edit': {'upload': base}, 'edit in a style': {'upload': base, 'style': style},
                           'wider': {'upload': base, 'extend': '1:1'}, 'two': {'upload': base, 'helpers': [{'upload': base}]}, 'from another': {'helpers': [{'upload': base}]}}.items():
            with self.subTest(what=what):
                draft = {'prompt': '一隻貓', 'expand': True, 'helper': FAST, 'preset': 'draft', 'texts': words, **body}
                code, seen = self.env.call('/api/sent', draft)
                self.assertEqual(code, 200, seen)
                jid = self.env.submit(**draft)
                self.assertEqual(self.env.wait(jid)['status'], 'done')
                self.assertEqual(seen['text'], self.job_text(jid))
                self.assertEqual(sum(len(p['text']) for p in seen['parts']) <= len(seen['text']), True)
        # Of a set it is the picture that is on the page.
        read = ['第一隻貓在窗邊。', '第二隻貓在屋頂上，天空很藍。', None]
        for n, (text, later) in enumerate([(read[0], ['其他張：輪到時才寫']), (read[1], ['其他張：輪到時才寫']), ('一隻貓', ['補寫：輪到時才寫'])]):
            seen = self.env.call('/api/sent', {'prompt': '一隻貓', 'expand': True, 'count': 3, 'vary': True, 'texts': read, 'nth': n})[1]
            self.assertEqual((seen['text'], seen['later']), (text, later))
        seen = self.env.call('/api/sent', {'prompt': '一隻貓', 'turbo': True, 'negative': '雨傘', 'expand': True, 'count': 3, 'vary': True})[1]
        self.assertEqual((seen['text'], seen['unread'], seen['later']), ('一隻貓', True, ['補寫：輪到時才寫', '其他張：輪到時才寫']))

    def test_versions_go_with_the_last_picture(self):
        sheet, secret = name(), '只有這裡才有的字串九七三'
        self.env.call('/api/words/' + sheet, {'id': name(), 'texts': [secret], 'how': 'hand', 'sentence': 'x'})
        jobs = [self.env.submit(prompt='x', expand=True, helper=FAST, texts=['y' * 40], sheet=sheet) for _ in range(2)]
        for jid in jobs:
            self.env.wait(jid)
        def drop(jid):
            self.env.call('/api/archive', {'ids': [jid], 'archive': True})
            revision = self.env.call('/api/jobs')[1]['trash_revision']
            self.assertEqual(self.env.call('/api/trash/purge', {'confirm': True, 'mode': 'selected', 'ids': [jid], 'revision': revision})[0], 200)
        drop(jobs[0])
        self.assertEqual(len(self.words(sheet)), 1, 'the other picture still names them')
        drop(jobs[1])
        self.assertEqual(self.words(sheet), [])
        data = self.env.folder / 'data'
        for file in data.glob('board-history.sqlite3*'):
            self.assertNotIn(secret.encode(), file.read_bytes(), file.name)
        # A sentence that was wiped has no picture. Nobody names its versions, and the page says when they go.
        self.env.call('/api/words/' + sheet, {'id': name(), 'texts': [secret], 'how': 'hand', 'sentence': 'x'})
        draft = {'writer': 'w' * 12, 'device': 'x', 'rows': [{'kind': 'draft', 'id': 'd' * 20, 'n': 1, 'key': 'new', 'body': {'prompt': 'x', 'settings': {'written': {'sheet': sheet}}}}]}
        self.assertEqual(self.env.call('/api/shared', draft)[0], 200)
        self.assertEqual(self.env.call('/api/words/' + sheet, {'gone': True})[1], {'gone': False}, 'an open sentence keeps them')
        draft['rows'][0].update(n=2, body=None, how='cleared')
        self.env.call('/api/shared', draft)
        self.assertEqual(self.env.call('/api/words/' + sheet, {'gone': True})[1], {'gone': True})
        self.assertEqual(self.words(sheet), [])

    # ---------- where the words on the page meet the different words of every picture and the record of how they came about ----------
    def made_of(self, jid):
        """[(the words, what a model answered for them)] in the record of a picture."""
        until, steps = time.monotonic() + 5, []
        while 'result' not in {s['kind'] for s in steps} and time.monotonic() < until:
            steps = self.env.call(f'/api/jobs/{jid}/record')[1]['steps']
            time.sleep(.05)
        return [(s['made'], [q['answer'] for q in s['asked']]) for s in steps if s['kind'] == 'words']

    def test_a_set_that_was_read_in_part_waits_in_the_line_and_keeps_its_record(self):
        self.engine(answer=MANY)
        id, sheet = self.begin(prompt='一碗麵', count=3, vary=True)
        read = self.hear(id)[-1][1]['done']['texts']
        self.assertEqual(read, [fill(MANY, n) for n in (1, 2, 3)])
        for before in ([read[0], None, read[2]], [None, read[1], None]):  # The second time a model writes for the first picture too.
            with self.subTest(before=before):
                open_one = name()
                self.env.call('/api/words/' + sheet, {'id': open_one, 'texts': before, 'how': 'hand', 'sentence': '一碗麵'})
                self.engine(answer=LONG, pace=.02)
                self.busy()
                chats = self.engine()['chats']
                first = self.env.submit(prompt='一碗麵', expand=True, helper=FAST, count=3, vary=True, sheet=sheet, version=open_one, texts=before)
                self.engine(answer='只有這幾張才有的：' + MANY, pace=0)
                rows = self.rows(first)
                texts = [r['prompt'] for r in rows]
                self.assertEqual([t for t, b in zip(texts, before) if b], [b for b in before if b], 'what he read is drawn')
                self.assertEqual((len(set(texts)), len({r['options']['seed'] for r in rows})), (3, 3))
                self.assertEqual(self.engine()['chats'], chats + before.count(None), 'and only the others are written')
                self.assertEqual([self.made_of(r['id']) for r in rows], [[(text, [text])] for text in texts], 'every picture knows the question that its own words came from')
                self.assertEqual({r['options']['version'] for r in rows}, {open_one})
                self.assertEqual(next(v['texts'] for v in self.words(sheet) if v['id'] == open_one), texts)

    def test_a_text_like_another_one_is_written_again_while_somebody_looks_on(self):
        self.engine(pace=.004)
        chats = self.engine()['chats']
        id, sheet = self.begin(count=2, vary=True)
        rows = self.rows(self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, count=2, vary=True, sheet=sheet, writing=id))
        heard, done = self.hear(id), self.words(sheet)[0]
        self.assertEqual((self.engine()['chats'] - chats, done['alike'], done['rounds']), (4, {'1': 2}, 4), 'one for the first, and three for the second')
        self.assertEqual([r['prompt'] for r in rows], done['texts'])
        self.assertEqual(self.joined(heard, 1), done['texts'][1])
        self.assertEqual([bool(r['options'].get('same_note')) for r in rows], [False, True], 'nobody has read them, so the picture says it')
        self.assertEqual([len(self.made_of(r['id'])) for r in rows], [1, 1])
        # The same without a page that wrote them before: a picture that writes for the whole set.
        jid = self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, count=2, vary=True, sheet=name())
        self.env.wait(jid, states=('running',))
        texts, rounds = {}, set()
        for _, part in self.hear('job:' + jid):
            if 'n' in part:
                texts[part['n']] = part['whole'] if 'whole' in part else texts.get(part['n'], '') + part.get('add', '')
                self.assertLessEqual(len(texts[part['n']]), len(LONG), 'a new try never stands behind the one that does not count')
            elif part.get('like'):
                rounds.add((part['round'], part['why']))
        rows = self.rows(jid)
        self.assertEqual((texts, rounds), ({n: r['prompt'] for n, r in enumerate(rows)}, {(2, 'again'), (3, 'again')}))
        self.assertEqual(self.words(rows[0]['options']['sheet'])[0]['texts'], [r['prompt'] for r in rows])

    def record(self, jid):
        """The steps of the record of a finished picture."""
        self.made_of(jid)
        return self.env.call(f'/api/jobs/{jid}/record')[1]['steps']

    def ways(self, jid):
        """[(the words, what a model answered for them, changed by hand, not kept)] of a finished picture."""
        return [(s['made'], [q.get('answer') for q in s['asked']], s.get('edited', False), s.get('lost', False)) for s in self.record(jid) if s['kind'] == 'words']

    def read(self, sentence, count=3, **body):
        """A set that was written and read: (its version, its sheet, its texts)."""
        self.engine(answer=MANY)
        id, sheet = self.begin(prompt=sentence, count=count, vary=True, **body)
        return id, sheet, self.hear(id)[-1][1]['done']['texts']

    def changed(self, sheet, version, texts, sentence, **more):
        """The version that the page makes of words that were changed by hand."""
        id = name()
        code, said = self.env.call('/api/words/' + sheet, {'id': id, 'texts': texts, 'how': 'hand', 'sentence': sentence, 'from': version, **more})
        self.assertEqual(code, 200, said)
        return said

    def test_two_texts_that_are_nearly_the_same_are_told_wherever_the_set_is_read(self):
        id, sheet = self.begin(count=2, vary=True)
        done = self.hear(id)[-1][1]['done']
        self.assertEqual(done['alike'], {'1': 2})
        draft = {'prompt': '湖邊的小木船', 'expand': True, 'helper': FAST, 'count': 2, 'vary': True, 'sheet': sheet}
        notes = lambda rows: [bool(r['options'].get('same_note')) for r in rows]
        self.assertEqual(notes(self.rows(self.env.submit(**draft, version=id, texts=done['texts']))), [False, True], 'it begins at once')
        self.engine(pace=.03)
        self.busy()
        self.assertEqual(notes(self.rows(self.env.submit(**draft, version=id, texts=done['texts']))), [False, True], 'it stood in the line')
        # He makes one of them another text. Then nothing is like it any more, and the version says so too.
        for texts, alike in ([done['texts'][0], NIGHT], None), ([done['texts'][0], done['texts'][1] + '遠處有燈。'], {'1': 2}):
            with self.subTest(alike=alike):
                hand = self.changed(sheet, id, texts, '湖邊的小木船', alike=done['alike'])
                self.assertEqual(hand.get('alike'), alike)
                self.assertEqual(notes(self.rows(self.env.submit(**draft, version=hand['id'], texts=texts))), [False, bool(alike)])

    def test_a_text_of_a_set_that_was_changed_by_hand_keeps_its_record(self):
        for at in (0, 1, 2):
            with self.subTest(at=at):
                sentence = '一碗麵' + '湯' * at
                id, sheet, texts = self.read(sentence)
                mine = [t + '碗裡多了一顆蛋。' if n == at else t for n, t in enumerate(texts)]
                hand = self.changed(sheet, id, mine, sentence)
                rows = self.rows(self.env.submit(prompt=sentence + '，碗裡多了一顆蛋', typed=sentence, expand=True, helper=FAST, count=3, vary=True, sheet=sheet, version=hand['id'], texts=mine))
                self.assertEqual([self.ways(r['id']) for r in rows],
                                 [[(t, [t], False, False), *([(m, [], True, False)] if n == at else [])] for n, (t, m) in enumerate(zip(texts, mine))])
                self.assertEqual({s['shared'] for r in rows for s in self.record(r['id']) if s['kind'] == 'words'}, {0}, 'and none has the words of another one')
                self.assertEqual([bool(r['options'].get('apart')) for r in rows], [n != at for n in range(3)], 'what was asked of a text is said below its picture, as long as the text is that one')

    def test_one_text_for_all_of_them_carries_no_name(self):
        """What stands below a picture sets it apart from the others. With the same words for each of them there is nothing to say."""
        id, sheet, texts = self.read('一碗湯麵')
        for count in (2, 3):
            rows = self.rows(self.env.submit(prompt='一碗湯麵', expand=True, helper=FAST, count=count, sheet=sheet, version=id, texts=texts[:1]))
            self.assertEqual([(r['prompt'], r['options'].get('apart')) for r in rows], [(texts[0], None)] * count)

    def test_a_text_that_is_only_taken_over_keeps_its_name(self):
        """A version that goes on from another one knows what was asked of the texts that it has from there, see heard_before()."""
        id, sheet, texts = self.read('一碗湯麵')
        was = self.words(sheet)[0]['apart']
        self.assertEqual(sorted(was), ['0', '1', '2'])
        # The set is drawn with another thing that must not appear, and one text is written then.
        rows = self.rows(self.env.submit(prompt='一碗湯麵', expand=True, helper=FAST, count=3, vary=True, sheet=sheet, version=id, texts=[texts[0], None, texts[2]], negative='雨傘'))
        last = self.words(sheet)[-1]
        self.assertEqual((last['id'], last['from'], last['older'], last['apart']), (rows[-1]['options']['version'], id, {'0': '', '2': ''}, {n: was[n] for n in ('0', '2')}))
        # A change that was stopped before it came to all of them.
        self.engine(answer=NIGHT, pace=.02)
        two, _ = self.begin(sheet, prompt='一碗湯麵', hint='改成夜景', texts=texts, **{'from': id})
        self.hear(two, until=lambda part: part.get('n') == 1)
        self.env.call(f'/api/writing/{two}/stop', {})
        done = self.hear(two)[-1][1]['done']
        self.assertEqual((done['stayed'][-1], done['apart']), (2, {str(n): was[str(n)] for n in done['stayed']}))

    def test_a_change_of_an_older_version_names_that_one(self):
        self.engine(answer=LONG)
        one, sheet = self.begin()
        first = self.hear(one)[-1][1]['done']['texts']
        self.engine(answer=LONG.replace('清晨', '夜晚'))  # Nearly the same, and newer.
        two, _ = self.begin(sheet, hint='改成夜景', texts=first, **{'from': one})
        self.hear(two)
        mine = self.changed(sheet, one, [first[0] + '船上有一盞燈。'], '湖邊的小木船')
        again = self.changed(sheet, mine['id'], [mine['texts'][0] + '岸邊有人。'], '湖邊的小木船')
        jid = self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, sheet=sheet, version=again['id'], texts=again['texts'])
        self.env.wait(jid)
        self.assertEqual(self.ways(jid), [(first[0], first, False, False), (again['texts'][0], [], True, False)])
        # When that writing is not known any more, nothing else takes its place.
        other = self.changed(sheet, one, ['完全沒有人寫過的字，湖面停著一艘深綠色的小木船。'], '湖邊的小木船')
        mine = self.changed(sheet, other['id'], ['完全沒有人寫過的字，湖面停著一艘深綠色的小木船。有燈。'], '湖邊的小木船')
        self.env.call('/api/words/' + sheet, {'id': name(), 'texts': ['x'], 'how': 'first', 'sentence': 'x'})
        jid = self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, sheet=sheet, version=mine['id'], texts=mine['texts'])
        self.env.wait(jid)
        self.assertEqual([w[2:] for w in self.ways(jid)], [(False, False), (True, False)], 'the first writing is behind it')

    def test_words_that_were_stopped_half_way_have_a_record(self):
        self.engine(pace=.03)
        id, sheet = self.begin()
        letters = []
        self.hear(id, until=lambda part: letters.append(part.get('whole') or part.get('add') or '') or len(''.join(letters)) >= LONG.index('。') + 8)
        self.env.call(f'/api/writing/{id}/stop', {})
        done = self.hear(id)[-1][1]['done']
        self.assertEqual(done['how'], 'half')
        jid = self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, sheet=sheet, version=id, texts=done['texts'])
        self.env.wait(jid)
        [step] = [s for s in self.record(jid) if s['kind'] == 'words']
        asked = step['asked'][0]
        self.assertEqual((step['made'], step.get('lost'), asked['end'], asked['used']), (done['texts'][0], None, 'stopped', True))
        self.assertTrue(asked['answer'].startswith(done['texts'][0]) and LONG.startswith(asked['answer']), asked['answer'])

    def test_a_stop_while_a_like_text_is_written_again_keeps_the_whole_one(self):
        self.engine(pace=.01)
        id, sheet = self.begin(count=2, vary=True)
        self.hear(id, until=lambda part: part.get('like'))
        self.env.call(f'/api/writing/{id}/stop', {})
        done = self.hear(id)[-1][1]['done']
        self.assertEqual((done['how'], done['texts'], done['alike']), ('half', [done['texts'][0]] * 2, {'1': 0}))
        rows = self.rows(self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, count=2, vary=True, sheet=sheet, version=id, texts=done['texts']))
        self.assertEqual(rows[1]['options']['same_note'], '這份字和同一批的另一張幾乎一樣，所以照樣畫了。')
        self.assertEqual([w[2:] for w in self.ways(rows[1]['id'])], [(False, False)])

    def test_a_set_that_breaks_off_says_why(self):
        self.engine(answer=MANY, pace=.02)
        id, sheet = self.begin(prompt='一碗麵', count=4, vary=True)
        self.hear(id, until=lambda part: part.get('n') == 1)
        self.engine(fail=500)
        done = self.hear(id)[-1][1]['done']
        self.assertEqual([bool(t) for t in done['texts']], [True, True, False, False])
        self.assertTrue(done['failed'])
        self.assertEqual(self.words(sheet)[0]['failed'], done['failed'], 'also after a reload')
        self.engine(fail=0, pace=.02)
        id, _ = self.begin(sheet, prompt='一碗麵', hint='改成夜景', texts=[LONG, NIGHT])
        self.hear(id, until=lambda part: part.get('n') == 0)
        time.sleep(.3)
        self.engine(answer='短', pace=0)
        done = self.hear(id)[-1][1]['done']
        self.assertEqual((done['stayed'], done['texts'][1], done['failed']), ([1], NIGHT, '補寫的內容不完整'))

    def test_a_change_that_makes_all_texts_the_same_is_tried_again_and_told(self):
        id, sheet, texts = self.read('一碗拉麵')
        self.engine(answer=NIGHT)
        for change in {'hint': '改成夜晚'}, {'more': True}:
            with self.subTest(change=change):
                chats = self.engine()['chats']
                if 'more' in change:
                    texts = [NIGHT, NIGHT]
                    self.engine(answer='牆邊有三個空的玻璃罐，木棧橋的欄杆上搭著一條米白色的粗繩，遠處的山頂還留著一點雪。')
                two, _ = self.begin(sheet, prompt='一碗拉麵', texts=texts, **change)
                done = self.hear(two)[-1][1]['done']
                self.assertEqual(done['alike'], {str(n): 2 for n in range(1, len(texts))}, done)
                self.assertGreaterEqual(self.engine()['chats'] - chats, 1 + 3 * (len(texts) - 1))
        # Every try is asked the same as for a text alone, and only its seed is another one.
        def asked():
            said = self.engine()['asked']
            said.pop('seed', None)
            return hashlib.sha256(json.dumps(said, sort_keys=True).encode()).hexdigest()
        for change in {'hint': '改成夜晚'}, {'more': True}:
            seen = []
            for before in ['湖面停著一艘紅色的船，天很亮。' * 3, LONG], [LONG]:
                self.hear(self.begin(sheet, prompt='一碗拉麵', texts=before, **change)[0])
                seen.append(asked())
            self.assertEqual(seen[0], seen[1], change)

    def test_what_must_not_appear_was_told_to_the_writer_or_not(self):
        self.engine(answer=MANY)
        id, sheet = self.begin(prompt='一座碼頭', count=3, vary=True, negative='雨傘')
        texts = self.hear(id)[-1][1]['done']['texts']
        self.assertIn('雨傘', json.dumps(self.engine()['asked'], ensure_ascii=False))
        said = lambda jid: next((c['is'], c['why']) for s in self.record(jid) if s['kind'] == 'choices' for c in s['list'] if c['what'] == 'avoid')
        told, late = '送進繪圖模型，也交給補寫', '只送進繪圖模型'
        for negative, read, ends in ('雨傘', texts, [told] * 3), ('雨傘，釣魚的人', [texts[0], None, texts[2]], [late, told, late]):
            with self.subTest(negative=negative):
                rows = self.rows(self.env.submit(prompt='一座碼頭', expand=True, helper=FAST, count=3, vary=True, sheet=sheet, version=id, texts=read, negative=negative))
                self.assertEqual([said(r['id'])[0] for r in rows], ends)
        self.assertEqual(said(rows[0]['id'])[1], '補寫之後才加的，補寫的模型沒有看到')
        self.assertEqual([r['options'].get('avoid_after') for r in rows], [['釣魚的人'], None, ['釣魚的人']], 'and the page can say which ones')

    def test_his_own_words_for_a_change_stay_when_only_what_must_not_appear_is_another(self):
        said = lambda jid: next((c['is'], c['why']) for s in self.record(jid) if s['kind'] == 'choices' for c in s['list'] if c['what'] == 'avoid')
        change = {'prompt': '把船改成紅色', 'upload': png(picture())}
        id, sheet = self.begin(**change, negative='杯子')
        wrote = self.hear(id)[-1][1]['done']['texts'][0]
        hand, mine = name(), wrote + '船上有一條圍巾。'
        code, _ = self.env.call('/api/words/' + sheet, {'id': hand, 'texts': [wrote, mine, None], 'how': 'hand', 'sentence': '把船改成紅色', 'avoid': '杯子', 'from': id})
        self.assertEqual(code, 200)
        # One picture: his words as they stand, and nobody is asked.
        chats = self.engine()['chats']
        jid = self.env.submit(**change, expand=True, helper=FAST, sheet=sheet, version=hand, texts=[mine], negative='文字')
        self.env.wait(jid)
        self.assertEqual((self.engine()['chats'], mine in self.job_text(jid), '文字' in self.job_text(jid)), (chats, True, False))
        self.assertEqual(said(jid), ('沒有用到', '補寫之後才加的。改圖時，繪圖模型不讀這一欄'))
        # Three pictures: his stays, and the others are written with the new ones.
        self.engine(answer=MANY)
        rows = self.rows(self.env.submit(**change, expand=True, helper=FAST, count=3, vary=True, sheet=sheet, version=hand, texts=[None, mine, None], negative='文字'))
        self.assertIn('文字', json.dumps(self.engine()['asked'], ensure_ascii=False))
        self.assertEqual([(r['prompt'] == mine, said(r['id'])[0]) for r in rows], [(False, '只交給補寫'), (True, '沒有用到'), (False, '只交給補寫')])
        # The words of all three are one version. It knows whose they are and what was said to whom, also when it is drawn from once more.
        last = self.words(sheet)[-1]
        self.assertEqual((last['texts'], last['how'], last['from'], last['sentence'], last['avoid'], last['older']), ([r['prompt'] for r in rows], 'auto', hand, '把船改成紅色', '文字', {'1': '杯子'}))
        self.assertEqual(self.words(sheet)[1]['texts'], [wrote, mine, None], 'and his version is as he left it')
        self.assertEqual(rows[-1]['options']['version'], last['id'])
        rows = self.rows(self.env.submit(**change, expand=True, helper=FAST, count=3, vary=True, sheet=sheet, version=last['id'], texts=last['texts'], negative='文字'))
        self.assertEqual([said(r['id'])[0] for r in rows], ['只交給補寫', '沒有用到', '只交給補寫'])
        self.assertTrue(any(s.get('edited') for s in self.record(rows[1]['id']) if s['kind'] == 'words'), 'the record still says that he changed them')

    def test_a_base_that_comes_as_a_file_can_still_say_which_finished_picture_it_is(self):
        change, sheet, base = {'prompt': '把船改成紅色', 'expand': True, 'helper': FAST}, name(), name()
        jid = self.env.submit(**change, upload=png(picture()), copy_of=base, sheet=sheet)
        self.env.wait(jid)
        self.assertEqual([v['base'] for v in self.words(sheet)], [base], 'the words that it wrote for itself are for that picture')
        again = self.env.submit(**change, reference_from=jid, sheet=name())
        self.env.wait(again)
        self.assertEqual([self.env.job(id)['options'].get('copy_of') for id in (jid, again)], [base, base])
        other = self.env.submit(**change, upload=png(picture()), copy_of=['x'], sheet=(sheet := name()))
        self.env.wait(other)
        self.assertEqual((self.env.job(other)['options'].get('copy_of'), 'base' in self.words(sheet)[0]), (None, False), 'a photo of his own is none')

    def test_a_set_that_waits_says_the_same_about_what_must_not_appear(self):
        """Its words are written while it stands in the line. What is true of the first one is not told of the others."""
        change = {'prompt': '把船改成紅色', 'upload': png(picture())}
        id, sheet = self.begin(**change, negative='杯子')
        wrote = self.hear(id)[-1][1]['done']['texts'][0]
        hand, mine = name(), wrote + '船上有一條圍巾。'
        self.env.call('/api/words/' + sheet, {'id': hand, 'texts': [mine, None, None], 'how': 'hand', 'sentence': '把船改成紅色', 'avoid': '杯子', 'from': id})
        self.engine(answer=MANY, pace=.01)
        self.busy()
        jid = self.env.submit(**change, expand=True, helper=FAST, count=3, vary=True, sheet=sheet, version=hand, texts=[mine, None, None], negative='文字')
        self.assertEqual(self.env.job(jid)['status'], 'waiting')
        rows = self.rows(jid)
        self.assertEqual([r['prompt'] == mine for r in rows], [True, False, False])
        self.assertEqual([r['options'].get('avoid_after') for r in rows], [['文字'], None, None])
        told = [next(c['is'] for s in self.record(r['id']) if s['kind'] == 'choices' for c in s['list'] if c['what'] == 'avoid') for r in rows]
        self.assertEqual(told, ['沒有用到', '只交給補寫', '只交給補寫'])

    def test_a_text_that_a_change_did_not_reach_keeps_what_its_writer_was_told(self):
        change = {'prompt': '把船改成紅色', 'upload': png(picture())}
        said = lambda jid: next(c['is'] for s in self.record(jid) if s['kind'] == 'choices' for c in s['list'] if c['what'] == 'avoid')
        for before, older in ({'avoid': '文字', 'older': {'1': '杯子'}}, {'1': '杯子'}), ({'avoid': '杯子'}, {'1': '杯子'}), ({}, {'1': ''}), ({'avoid': '文字'}, None):
            with self.subTest(before=before):
                sheet, mixed, his = name(), name(), LONG + '船上有一條圍巾。'
                self.env.call('/api/words/' + sheet, {'id': mixed, 'texts': [NIGHT, his], 'how': 'auto', 'sentence': '把船改成紅色', **before})
                self.engine(answer=MANY, pace=.03)
                id, _ = self.begin(sheet, **change, negative='文字', more=True, texts=[NIGHT, his], **{'from': mixed})
                self.hear(id, until=lambda part: part.get('n') == 1)
                self.env.call(f'/api/writing/{id}/stop', {})
                done = self.hear(id)[-1][1]['done']
                self.assertEqual((done['how'], done['stayed'], done['texts'][1], done['avoid'], done.get('older')), ('half', [1], his, '文字', older))
                self.engine(pace=.002)
                jid = self.env.submit(**change, expand=True, helper=FAST, sheet=sheet, version=id, texts=[his], negative='文字')
                self.env.wait(jid)
                self.assertEqual(said(jid), '沒有用到' if older else '只交給補寫')

    def test_his_own_words_stay_for_a_new_picture_too(self):
        id, sheet = self.begin(prompt='一座碼頭', negative='雨傘')
        wrote = self.hear(id)[-1][1]['done']['texts'][0]
        hand, mine = name(), wrote + '欄杆上有一條圍巾。'
        self.env.call('/api/words/' + sheet, {'id': hand, 'texts': [mine], 'how': 'hand', 'sentence': '一座碼頭', 'avoid': '雨傘', 'from': id})
        said = lambda jid: next((c['is'], c['why']) for s in self.record(jid) if s['kind'] == 'choices' for c in s['list'] if c['what'] == 'avoid')
        for more, ends in ({}, '只送進繪圖模型'), ({'turbo': True}, '沒有用到'):
            with self.subTest(more=more):
                chats = self.engine()['chats']
                jid = self.env.submit(prompt='一座碼頭', expand=True, helper=FAST, sheet=sheet, version=hand, texts=[mine], negative='釣魚的人', **more)
                self.env.wait(jid)
                self.assertEqual((self.engine()['chats'], mine in self.job_text(jid), said(jid)[0]), (chats, True, ends))

    def test_words_that_were_written_ahead_for_a_set(self):
        self.engine(answer=MANY)
        draft = {'prompt': '一鍋粥', 'expand': True, 'helper': FAST, 'count': 2, 'vary': True}
        said, chats = self.env.call('/api/write-ahead', draft)[1], self.engine()['chats']
        self.assertEqual(said['texts'], [fill(MANY, 1), fill(MANY, 2)], 'the page gets the words alone')
        id, sheet = self.begin(prompt='一鍋粥', count=3, vary=True)
        self.assertEqual((self.hear(id)[-1][1]['done']['texts'], self.engine()['chats']), ([fill(MANY, n) for n in (1, 2, 3)], chats + 1), 'only the one that is missing is written')
        said = self.env.call('/api/write-ahead', {**draft, 'prompt': '一盤餃子'})[1]
        rows = self.rows(self.env.submit(**{**draft, 'prompt': '一盤餃子'}))
        self.assertEqual([self.made_of(r['id']) for r in rows], [[(text, [text])] for text in said['texts']], 'the first one knows how its words came about too')

    def test_a_style_alone_is_a_set_too(self):
        look = '陶碗的邊緣換成粗的墨線，碗身平塗成灰藍色，桌面只剩兩條深色的木紋，背景留成米白。'
        self.engine(answer=look)
        change = {'prompt': '', 'style': {'name': '墨線', 'text': '粗的墨線，平塗的顏色。'}, 'upload': png(picture()), 'count': 3, 'vary': True}
        id, sheet = self.begin(**change)
        done = self.hear(id)[-1][1]['done']
        self.assertEqual((len(done['texts']), done['look'], done['alike']), (3, True, {'1': 2, '2': 2}), 'the stand-in writes the same every time, and that is told')
        texts = ['窗框是粗的墨線。', look, '牆面平塗成淡黃。']
        rows = self.rows(self.env.submit(**change, expand=True, helper=FAST, sheet=sheet, version=id, texts=[texts[0], None, texts[2]]))
        drawn = [r['options']['style_details'] for r in rows]
        self.assertEqual((drawn[0], drawn[2], len(set(drawn)), {r['prompt'] for r in rows}), (texts[0], texts[2], 3, {rows[0]['prompt']}))
        self.assertTrue(all(text in self.job_text(r['id']) for text, r in zip(drawn, rows)))
        self.busy()
        rows = self.rows(self.env.submit(**change, expand=True, helper=FAST, sheet=sheet, version=id, texts=texts))
        self.assertEqual([r['options']['style_details'] for r in rows], texts)

    def test_one_reason_is_enough(self):
        """The writing fails, and then what the picture writes for itself. Whoever looks at it hears once why, and the next one of the set nothing that is not about it."""
        self.engine(answer='短')
        id, sheet = self.begin(count=2, vary=True)
        rows = self.rows(self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, count=2, vary=True, sheet=sheet, writing=id))
        for row in rows:
            self.assertIn('已用原句生圖', row['options']['write_note'])
            self.assertNotIn('unwritten', row['options'])
        id, _ = self.begin(sheet, count=2, vary=True)
        rows = self.rows(self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, count=2, vary=True, sheet=sheet, writing=id, texts=[NIGHT, None]))
        self.assertEqual([r['prompt'] for r in rows], [NIGHT, NIGHT])
        self.assertEqual([[k for k in ('unwritten', 'write_note', 'same_note') if r['options'].get(k)] for r in rows], [['unwritten'], ['write_note']])
        self.assertIn('用框裡的字', rows[1]['options']['write_note'])

    def test_words_of_his_that_the_first_picture_is_drawn_from(self):
        """What is shown as sent is what is drawn, also when the box says more than the request."""
        box = '一座橋，橋上有一盞紅燈，下著雨。'
        self.engine(answer=MANY)
        draft = {'prompt': '一座橋', 'first': box, 'expand': True, 'helper': FAST, 'count': 2, 'vary': True}
        seen = [self.env.call('/api/sent', {**draft, 'nth': n})[1] for n in (0, 1)]
        self.assertEqual([(s['text'], s['later']) for s in seen], [(box, ['其他張：輪到時才寫']), ('一座橋', ['補寫：輪到時才寫', '其他張：輪到時才寫'])])
        sheet = name()
        rows = self.rows(self.env.submit(**draft, sheet=sheet))
        self.assertEqual(self.job_text(rows[0]['id']), box)
        self.assertEqual([v['texts'] for v in self.words(sheet)], [[None, rows[1]['prompt']]], 'a version has what a model wrote')


class Restarted(Writing):
    """The workbench is killed at a bad moment. The words that were read are drawn, and each picture still knows how its own came about."""
    GROUP = 3

    def again(self, sentence, count, **control):
        """Kill it, start it, and wait for the pictures of this sentence, in their order."""
        self.env.board.kill()
        self.env.control(steps_delay=.01)
        self.env.board.start()
        self.env.call('/api/jobs')
        self.engine(answer='後來才寫的：' + MANY, pace=0)
        return self.all_of(sentence, count)

    def all_of(self, sentence, count):
        until = time.monotonic() + 60
        while (now := self.env.call('/api/jobs')[1])['active'] or now['line'] or now.get('batch'):
            self.assertLess(time.monotonic(), until)
            time.sleep(.1)
        rows = sorted((j for j in now['jobs'] if j['options'].get('typed') == sentence), key=lambda j: j.get('nth') or 0)
        self.assertEqual((len(rows), {r['status'] for r in rows}, len({r['options']['seed'] for r in rows})), (count, {'done'}, count))
        return rows

    def held(self):
        with closing(sqlite3.connect(self.env.folder / 'data/how-drawn.sqlite3')) as c:
            return c.execute("SELECT count(*) FROM told WHERE job LIKE '~%'").fetchone()[0]

    def right(self, rows, texts):
        self.assertEqual([r['prompt'] for r in rows], texts, 'what he read')
        self.assertEqual([self.ways(r['id']) for r in rows], [[(t, [t], False, False)] for t in texts], 'and where it comes from')
        self.assertEqual(self.held(), 0, 'nobody waits for them any more')

    def test_between_the_end_of_the_writing_and_the_card(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
        import noctq_lease
        self.engine(answer=MANY, pace=.03)
        for count in 3, 1:
            with self.subTest(count=count):
                sentence = '一碗麵' + '湯' * count
                id, sheet = self.begin(prompt=sentence, **({'count': count, 'vary': True} if count > 1 else {}))
                self.hear(id, until=lambda part: part.get('n') == 0)
                jid = self.env.submit(prompt=sentence, expand=True, helper=FAST, sheet=sheet, writing=id, **({'count': count, 'vary': True} if count > 1 else {}))
                other = noctq_lease.Lease(self.env.folder / 'lease', 'other')
                with other.hold('train', wait=30):  # It stands in the line behind the writing, and before the picture.
                    texts = self.hear(id)[-1][1]['done']['texts']
                    self.env.wait(jid, states=('running',), where=lambda j: 'writing' not in j['options'] and j['stage'].startswith('等待顯卡'))
                    self.env.board.kill()
                self.right(self.again(sentence, count), texts)
                self.assertEqual([v['texts'] for v in self.words(sheet)], [texts])
                self.engine(answer=MANY, pace=.03)

    def test_words_that_were_changed_by_hand(self):
        for at in 0, 2:
            with self.subTest(at=at):
                self.engine(answer=MANY)
                sentence = '一碗粥' + '湯' * at
                id, sheet, texts = self.read(sentence)
                mine = [t + '碗裡多了一顆蛋。' if n == at else t for n, t in enumerate(texts)]
                hand = self.changed(sheet, id, mine, sentence)
                self.env.control(steps_delay=.3)
                first = self.env.submit(prompt=sentence + '，碗裡多了一顆蛋', typed=sentence, expand=True, helper=FAST, count=3, vary=True, sheet=sheet, version=hand['id'], texts=mine)
                self.env.wait(first, states=('running',), where=lambda j: j['step'] >= 1)
                rows = self.again(sentence, 3)
                self.assertEqual([r['prompt'] for r in rows], mine)
                self.assertEqual([self.ways(r['id']) for r in rows],
                                 [[(t, [t], False, False), *([(m, [], True, False)] if n == at else [])] for n, (t, m) in enumerate(zip(texts, mine))])

    def test_what_waits_in_the_line(self):
        for how in 'texts', 'writing', 'one':
            with self.subTest(how=how):
                sentence, count = '一鍋湯' + how, 1 if how == 'one' else 3
                self.engine(answer=MANY)
                id, sheet = self.begin(prompt=sentence, **({'count': count, 'vary': True} if count > 1 else {}))
                texts = self.hear(id)[-1][1]['done']['texts']
                self.env.control(steps_delay=.4)
                self.env.wait(self.env.submit(prompt='a tower', expand=False), states=('running',), where=lambda j: j['step'] >= 1)
                self.env.submit(prompt=sentence, expand=True, helper=FAST, sheet=sheet, **({'count': count, 'vary': True} if count > 1 else {}), **({'writing': id} if how == 'writing' else {'texts': texts, 'version': id}))
                time.sleep(.5)  # The record is written beside the work.
                rows = self.again(sentence, count)
                self.right(rows, texts)


for _name in [n for n in dir(Writing) if n.startswith('test_')]:
    setattr(Restarted, _name, None)  # Only its own.


class Alone(unittest.TestCase):
    """What needs a workbench of its own."""

    def test_a_further_question_says_why_it_is_asked(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
        from noctq_live import Live
        live = Live()
        seen = lambda: (live.state.get('round'), live.state.get('why'))
        live.asks(False), live.ready()
        self.assertEqual(seen(), (None, None), 'the first one needs no word')
        live.heard('短'), live.asks(False), live.ready()
        self.assertEqual(seen(), (2, 'again'), 'the answer did not serve')
        live.settled('湖面停著一艘船。'), live.asks(False), live.ready()
        self.assertEqual(seen(), (3, 'more'), 'it goes on behind what stands')

    def test_a_set_that_left_the_line_comes_back_with_the_words_that_were_read(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
        import noctq_redraw as redraw
        opts = {'expand': True, 'vary': True, 'first': '一', 'texts': [None, '三'], 'line': {'count': 3}}
        row = {'id': 'a', 'prompt': 'x', 'reference': None, 'options': json.dumps(opts)}
        self.assertEqual(redraw.instead(row), ('x', {**opts, 'again_of': 'a'}))
        self.assertNotIn('texts', redraw.again(row)[1], 'one more picture is one of its own')

    def test_a_crash_keeps_the_words_behind_one_that_is_still_open(self):
        with own_folder(Together()) as folder:
            env = Environment(folder, basalt=True).start()
            try:
                env.control(steps_delay=.3)
                first = env.submit(prompt='一隻貓', expand=True, count=3, vary=True, texts=['第一隻貓在窗邊。', None, '第三隻貓在屋頂。'])
                env.wait(first, states=('running',), where=lambda j: j['step'] >= 1)
                env.board.kill()
                env.control(steps_delay=.01, writer=LONG)
                env.board.start()
                until = time.monotonic() + 40
                while (now := env.call('/api/jobs')[1])['active'] or now['line'] or now.get('batch'):
                    self.assertLess(time.monotonic(), until)
                    time.sleep(.1)
                rows = sorted((j for j in now['jobs'] if j['options'].get('typed') == '一隻貓'), key=lambda j: j['nth'])
                self.assertEqual([r['prompt'][:6] for r in rows], ['第一隻貓在窗', LONG[:6], '第三隻貓在屋'])
            finally:
                env.stop()

    def test_a_restart_in_the_middle_and_a_backup(self):
        with own_folder(Together()) as folder:
            env = Environment(folder, basalt=True).start()
            try:
                env.call('/api/write-preview', {'prompt': '一扇門', 'expand': True, 'helper': FAST})
                env.control('basalt_url', answer=LONG, pace=.05)
                sheet, id = name(), name()
                env.call('/api/words/' + sheet, {'id': name(), 'texts': ['第一版。'], 'how': 'hand', 'sentence': 'x'})
                self.assertEqual(env.call('/api/writing', {'id': id, 'sheet': sheet, 'prompt': '一扇門', 'helper': FAST})[0], 202)
                time.sleep(1)
                env.board.kill()
                env.board.start()
                env.call('/api/jobs')
                self.assertEqual(env.call('/api/writing/' + id)[0], 404)
                self.assertEqual([v['texts'] for v in env.call('/api/words/' + sheet)[1]['versions']], [['第一版。']])
                log = env.board.output()
                self.assertNotRegex(log, '小木船|一扇門')
                # The rows of a backup, as noctq_shared.bring_back() takes them.
                data = env.folder / 'data/board-history.sqlite3'
                with closing(sqlite3.connect(data)) as c, c:
                    c.execute('VACUUM INTO ?', (str(env.folder / 'old.sqlite3'),))
                    c.execute('DELETE FROM shared WHERE kind=?', ('words',))
                code = f"""import sqlite3, noctq_shared
c = sqlite3.connect({str(data)!r}); c.execute('ATTACH ? AS old', ({str(env.folder / 'old.sqlite3')!r},)); noctq_shared.bring_back(c); c.commit()"""
                env.run(code)
                self.assertEqual([v['texts'] for v in env.call('/api/words/' + sheet)[1]['versions']], [['第一版。']])
            finally:
                env.stop()


if __name__ == '__main__':
    unittest.main()
