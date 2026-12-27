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
from lab import Environment, _open, picture, png
from programs import Together, own_folder

FAST = 'basalt:Fast-35B-Uncensored'
LONG = '湖面停著一艘深綠色的小木船，船身的漆面平滑，木板的接縫筆直，兩支木槳整齊地放在座板上。前景是圓潤的鵝卵石，背景是薄霧中的杉樹林，清晨的光從右後方照來。'
NIGHT = '夜裡的湖面映著月光，深藍色的小木船靠在木棧橋旁邊，船頭掛著一盞亮著的油燈，岸上的杉樹林只剩下黑色的輪廓，水面有細細的銀色波紋。'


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
        for _ in range(200):
            time.sleep(.05)
            with_text = self.env.call('/api/jobs')[1]['writing']
            if with_text and with_text['state'] == 'write':
                break
        time.sleep(1.9)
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
        self.assertEqual(self.joined(self.hear('job:' + jid, until=lambda part: 'add' in part))[:6], LONG[:6], 'they are seen at the empty picture')
        job = self.env.wait(jid)
        done = self.words(sheet)
        self.assertEqual((job['status'], job['prompt'], job['options']['typed'], job['options']['version']), ('done', done[0]['texts'][0], '湖邊的小木船', id), job)
        self.assertEqual((len(done), self.engine()['chats'] <= chats + 1), (1, True))
        self.assertEqual(self.job_text(jid), done[0]['texts'][0])
        self.engine(fail=500)
        id, _ = self.begin(sheet)
        job = self.env.wait(self.env.submit(prompt='湖邊的小木船', expand=True, helper=FAST, writing=id, sheet=sheet, texts=['我讀過的那一版。']))
        self.assertEqual((job['status'], job['prompt']), ('done', '我讀過的那一版。'), 'the version that was shown is drawn')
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


class Alone(unittest.TestCase):
    """What needs a workbench of its own."""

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
