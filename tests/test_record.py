"""How a picture came about: what is kept of it, that nothing waits for that, and that it goes when the picture goes.

The rules of the real writer are only compared by name, length and hash. Nothing in here prints them."""
import asyncio
import contextlib
import contextvars
import hashlib
import json
import sqlite3
import sys
import tempfile
import time
import unittest
import zipfile
import zlib
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_effort
import noctq_expand
import noctq_followed as followed
import noctq_graph as graphs
import noctq_helper as helper
import noctq_record as record
import noctq_stop
import noctq_why as why
from lab import Environment
from test_daily import KINDS, Bench
import noctq_daily as daily

ONE, TWO, THREE = ('1' * 32, '2' * 32, '3' * 32)
RULES = '只在測試裡用的規則。' * 30
MADE = '一隻紅色的狐狸坐在長滿青苔的石頭上。背景是一片安靜的松樹林。早晨的陽光從左邊照進來。'


class Kept(unittest.TestCase):
    """The module alone, with a file of its own."""

    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        self.file = self.folder / 'how-drawn.sqlite3'
        self.enterContext(mock.patch.object(record, 'FILE', self.file))
        self.addCleanup(self.fresh)
        self.fresh()

    def fresh(self):
        record.close(5)
        for table in (record._gone, record._kept, record._from):
            table.clear()

    def write(self, typed='狐狸', made=MADE, answers=None, rules=RULES, what='write'):
        with record.writing(typed, what) as box:
            for answer in answers or [made]:
                with record.question(rules, f'請寫：{typed}', 'Writer · Test', temperature=.6, seed=7) as q:
                    q.answered(answer)
            return box.became(made)

    def job(self, jid, prompt='狐狸', reference=None, batch=None, graph=None, **opts):
        """What process() does, without a picture."""
        def work():
            token = record.start(jid, opts, reference, prompt, batch)
            text = prompt
            if opts.pop('expand', None):
                text = self.write(prompt)
                opts.update(expanded=True, typed=prompt)
            record.sent(graph or graphs.text_graph(text, render=(64, 64), output=(64, 64), seed=7, steps=25, cfg=3.0, prefix='x', shaping=graphs.SHAPING))
            record.end(token)
        contextvars.copy_context().run(work)
        return record.read(jid)

    def raw(self):
        """Everything that lies in the folder, as a program that reads the disk sees it."""
        return b''.join(p.read_bytes() for p in self.folder.glob('how-drawn*'))

    def holds(self, text):
        return text.encode() in self.raw() or zlib.compress(text.encode()) in self.raw()

    def of(self, steps, kind):
        return [s for s in steps if s['kind'] == kind]

    def test_the_whole_way_in_its_order(self):
        steps = self.job(ONE, expand=True, negative='雨傘', seed=7, style={'name': '水彩', 'text': '水彩畫', 'soft': True})
        self.assertEqual([s['kind'] for s in steps], ['typed', 'words', 'choices', 'sent'])
        typed, words, picks, sent = steps
        self.assertEqual((typed['typed'], typed['avoid'], typed['style']), ('狐狸', '雨傘', {'name': '水彩', 'text': '水彩畫'}))
        asked = words['asked'][0]
        self.assertEqual((words['made'], words['taken'], words['added'], words['shared'], asked['user'], asked['answer'], asked['set'], asked['end']),
                         (MADE, [], [], 0, '請寫：狐狸', MADE, {'temperature': .6, 'seed': 7}, 'ok'))
        self.assertEqual({k: asked['system'][k] for k in ('name', 'chars')}, {'name': '給模型的規則', 'chars': len(RULES)})
        self.assertEqual((sent['text'], sent['steps'], sent['cfg'], sent['sampler'], sent['seed'], sent['size']), (MADE, 25, 3.0, 'euler', 7, [64, 64]))
        self.assertIn('送進繪圖模型，也交給補寫', [c['is'] for c in picks['list']])

    def test_the_rules_come_only_when_somebody_asks_for_them(self):
        steps = self.job(ONE, expand=True)
        self.assertNotIn(RULES[:40], json.dumps(steps, ensure_ascii=False))
        number = steps[1]['asked'][0]['system']['id']
        self.assertEqual(record.rule(ONE, number), RULES)
        self.assertIsNone(record.rule(TWO, number), 'only for a picture that uses them')

    def test_the_rules_of_the_writer_are_named(self):
        for rules, name in ((noctq_expand.SYSTEM, '寫新圖的規則'), (noctq_expand.EDIT_SYSTEM + 'x', '寫改圖的規則'), (followed.PICTURE, '核對新圖的規則'), ('other', '給模型的規則')):
            self.assertEqual(record.rule_name(rules)[0], name)

    def test_what_nobody_draws_is_never_written(self):
        with record.for_another():
            self.write()
        self.write('貓', '一隻貓')
        record.read(ONE)
        self.assertFalse(self.file.exists())

    def test_without_a_listener_nothing_is_kept(self):
        with record.question(RULES, 'x', 'y') as q:
            self.assertEqual(q.answered('an answer'), 'an answer')
        self.assertIsNone(record.sent({'broken': 1}))
        self.assertEqual(record.read(ONE), [])

    def test_words_that_were_written_before_belong_to_the_picture_that_uses_them(self):
        self.write()
        time.sleep(.1)
        words = self.of(self.job(ONE, prompt=MADE, typed='狐狸'), 'words')
        self.assertEqual([(w['made'], w.get('ahead'), len(w['asked'])) for w in words], [(MADE, True, 1)])

    def test_after_a_start_they_are_found_in_the_file(self):
        self.job(ONE, expand=True)
        self.fresh()
        words = self.of(self.job(TWO, prompt=MADE, typed='狐狸', expanded=True), 'words')
        self.assertEqual([(w['made'], w['shared'], len(w['asked'])) for w in words], [(MADE, 1, 1)])

    def test_words_that_the_person_changed(self):
        self.write()
        mine = MADE.replace('紅色', '白色')
        words = self.of(self.job(ONE, prompt=mine, typed='狐狸'), 'words')
        self.assertEqual([(w['made'], w.get('edited', False)) for w in words], [(MADE, False), (mine, True)])

    def test_nothing_is_guessed(self):
        self.assertEqual([w.get('lost') for w in self.of(self.job(ONE, prompt=MADE, typed='狐狸', expanded=True), 'words')], [True])
        self.assertEqual(self.of(self.job(TWO, prompt='狐狸\n狐狸在石頭前面。', typed='狐狸'), 'words'), [], 'lines that the page adds are no writing')
        self.assertEqual(self.of(self.job(THREE), 'words'), [], 'it was drawn as typed')

    def test_what_went_and_what_came(self):
        answer = MADE + '另一條手臂自然垂在身側。'
        self.write(answers=['短', answer], made=MADE + '畫面中必須清楚看到風箏。')
        words = self.of(self.job(ONE, prompt=MADE + '畫面中必須清楚看到風箏。', typed='狐狸'), 'words')[0]
        self.assertEqual((words['taken'], words['added'], [q['used'] for q in words['asked']]), (['另一條手臂自然垂在身側'], ['畫面中必須清楚看到風箏'], [False, True]))

    def test_a_job_that_begins_again_has_one_way(self):
        self.job(ONE, expand=True)
        steps = self.job(ONE, prompt=MADE, typed='狐狸', expanded=True)
        self.assertEqual([s['kind'] for s in steps], ['typed', 'words', 'choices', 'sent'])

    def test_errors_go_on_as_they_are(self):
        for error, end in ((noctq_stop.Stopped(), 'stopped'), (noctq_effort.TooLong(), 'failed'), (asyncio.CancelledError(), 'stopped'), (RuntimeError('secret words'), 'failed')):
            self.fresh()
            with self.subTest(type(error).__name__):
                def work():
                    token = record.start(ONE, {}, None, 'x')
                    try:
                        with record.writing('x'), record.question(RULES, 'x', 'y'):
                            raise error
                    finally:
                        record.end(token)
                with self.assertRaises(type(error)) as caught:
                    contextvars.copy_context().run(work)
                self.assertIs(caught.exception, error)
                self.assertEqual(self.of(record.read(ONE), 'words')[-1]['asked'][0]['end'], end)
                self.assertNotIn('secret words', json.dumps(record.read(ONE)))

    def test_the_helpers_are_heard_and_change_nothing(self):
        """The two doors of noctq_helper, with an engine that answers at once."""
        with mock.patch.object(helper, 'LEASE') as lease, mock.patch.object(helper, '_generate', return_value='an answer'):
            lease.using.return_value = contextlib.nullcontext()
            with record.writing('x') as box:
                self.assertEqual(helper.ask_during_job(RULES, 'x', helper='builtin', seed=1, temperature=.2, tokens=9, look=.5), 'an answer')
        self.assertEqual({k: box.asked[0][k] for k in ('model', 'system', 'user', 'answer', 'end', 'set')},
                         {'model': 'Qwen3-VL 8B · ComfyUI', 'system': RULES, 'user': 'x', 'answer': 'an answer', 'end': 'ok', 'set': {'temperature': .2, 'seed': 1, 'tokens': 9}})
        with mock.patch.object(helper, '_ask_comfy', return_value=' {"a": 1} '), record.writing('x') as box:
            self.assertEqual(asyncio.run(helper.ask(RULES, 'x', helper='builtin', schema={'required': ['a']})), ('{"a": 1}', True))
        self.assertEqual((box.asked[0]['answer'], box.asked[0]['end']), ('{"a": 1}', 'ok'))

    # ---------- it goes ----------
    def test_deleted_words_are_gone_from_the_file(self):
        secret = '這句話只在這一張裡面出現過一次，沒有別的圖用過它，所以刪掉之後哪裡都不能再找到這句話，連檔案的空白處也一樣。這裡再多寫一點，讓它夠長。'
        self.job(ONE, prompt=secret)
        self.job(TWO, prompt='短的秘密句子')
        self.assertTrue(self.holds(secret))
        self.assertTrue(self.holds('短的秘密句子'))
        self.assertTrue(record.forget([ONE, TWO]))
        self.assertFalse(self.holds(secret) or self.holds('短的秘密句子'))
        self.assertEqual((record.read(ONE), record._db.execute('SELECT count(*) FROM texts').fetchone()[0]), ([], 0))

    def test_shared_words_stay_until_the_last_picture_goes(self):
        self.job(ONE, expand=True)
        for jid in (TWO, THREE):
            self.job(jid, prompt=MADE, typed='狐狸', expanded=True)
        self.assertEqual(record._db.execute('SELECT count(*) FROM items WHERE kind=?', ('words',)).fetchone()[0], 1)
        for gone, left in ((ONE, 1), (TWO, 0)):
            self.assertTrue(record.forget([gone]))
            self.assertEqual(self.of(record.read(THREE), 'words')[0]['shared'], left)
        self.assertTrue(record.forget([THREE]))
        self.assertEqual(record._db.execute('SELECT count(*) FROM items').fetchone()[0], 0)
        self.assertEqual((len(record._kept), len(record._from)), (0, 0), 'nor in the memory')

    def test_what_comes_later_does_not_bring_it_back(self):
        self.job(ONE)
        record.forget([ONE])
        record.note(ONE, 'result', state='done')
        self.job(ONE, prompt='noch einmal')
        self.assertEqual(record.read(ONE), [])
        self.assertFalse(self.holds('noch einmal'))

    def test_after_a_start_the_pictures_that_are_gone_go_here_too(self):
        self.job(ONE)
        self.job(TWO)
        record.tidy(lambda: {TWO})
        self.assertEqual((record.read(ONE), len(record.read(TWO))), ([], 3))

    # ---------- when something is wrong ----------
    def test_a_damaged_file_begins_anew(self):
        self.job(ONE)
        self.fresh()
        for path in self.folder.glob('how-drawn*'):
            path.unlink() if path != self.file else path.write_bytes(b'no database at all' * 400)
        with self.assertLogs('noctq-board.record', 'WARNING') as told:
            steps = self.job(TWO)
        self.assertEqual(([s['kind'] for s in steps], record.read(ONE)), (['typed', 'choices', 'sent'], []))
        self.assertIn('begins anew', ' '.join(told.output))

    def test_a_file_that_breaks_later_can_still_be_deleted_from(self):
        self.job(ONE)
        self.fresh()
        data = bytearray(self.file.read_bytes())
        data[4096:] = b'\xff' * (len(data) - 4096)
        self.file.write_bytes(data)
        with self.assertLogs('noctq-board.record', 'WARNING'):
            self.assertTrue(record.forget([ONE]))
        self.assertFalse(self.holds('狐狸'))

    def test_a_full_or_locked_disk_loses_only_the_note(self):
        def refuse(*_, **__):
            raise sqlite3.OperationalError('disk is full of 狐狸')
        with mock.patch.object(record, '_put', refuse), self.assertLogs('noctq-board.record', 'WARNING') as told:
            self.assertEqual(self.job(ONE), [])
        self.assertNotIn('狐狸', ' '.join(told.output), 'no word of a person in the log')
        self.assertEqual(len(self.job(TWO)), 3)

    def test_a_deletion_that_could_not_be_done_says_so(self):
        self.job(ONE)
        with mock.patch.object(record, '_clean', side_effect=sqlite3.OperationalError('locked')), self.assertLogs('noctq-board.record', 'WARNING'):
            self.assertFalse(record.forget([ONE], 2))
        record.tidy(lambda: set())
        self.assertFalse(self.holds('狐狸'))

    def test_no_picture_waits_for_it(self):
        """A disk that takes a second for everything, and then the usual one."""
        slow = record._put
        with mock.patch.object(record, '_put', lambda *a, **k: (time.sleep(.3), slow(*a, **k))[1]):
            began = time.perf_counter()
            contextvars.copy_context().run(self.pass_through)
            self.assertLess(time.perf_counter() - began, .1)
            record.close(10)
        spent = []
        for _ in range(200):
            began = time.perf_counter()
            contextvars.copy_context().run(self.pass_through)
            spent.append((time.perf_counter() - began) * 1000)
        print(f'\nkept beside a picture: median {sorted(spent)[100]:.2f} ms', file=sys.stderr)
        self.assertLess(sorted(spent)[100], 5)

    def pass_through(self):
        token = record.start(ONE, {'negative': None, 'seed': 1}, None, '狐狸')
        self.write(answers=[MADE] * 3)
        record.sent(graphs.text_graph(MADE, render=(64, 64), output=(64, 64), seed=7, steps=25, cfg=3.0, prefix='x', shaping=graphs.SHAPING))
        record.note(ONE, 'result', state='done')
        record.end(token)


class Why(unittest.TestCase):
    """What a graph says about itself, and the decisions in words."""

    def edit(self, cfg=1.0, **more):
        return graphs.edit_graph('最後的字', uploads=['a.png', 'b.png'], encoded=[(64, 64)] * 2, side=64, seed=9, steps=8, cfg=cfg, prefix='x', negative='雨傘', **more)

    def test_every_kind_of_graph(self):
        text = why.told(graphs.trained(graphs.text_graph('最後的字', render=(64, 32), output=(64, 30), seed=9, steps=25, cfg=3.0, prefix='x', negative='雨傘', shaping=graphs.SHAPING, reuse=.1), {'lora': 'mine.safetensors', 'strength': .8}))
        self.assertEqual(text, {'text': '最後的字', 'negative': '雨傘', 'steps': 25, 'cfg': 3.0, 'sampler': 'euler', 'schedule': 'simple', 'seed': 9, 'size': [64, 32], 'pictures': 0,
                                'loras': [{'file': 'mine.safetensors', 'strength': .8}], 'more': ['APG', 'FreSca', 'EasyCache']})
        edit = why.told(self.edit(turbo=True))
        self.assertEqual((edit['negative'], edit['pictures'], edit['size'], edit['sampler'], len(edit['loras'])), (None, 2, [64, 64], 'er_sde', 1))
        self.assertEqual((why.told(self.edit(cfg=3.0))['negative'], why.told(self.edit(cfg=3.0))['pictures']), ('雨傘', 2))
        led = why.told(self.edit(lead=('只有字', 2)))
        self.assertEqual((led['text'], led['lead'], led['steps'], led['seed']), ('最後的字', {'text': '只有字', 'steps': 2}, 8, 9))
        refined = why.told(graphs.refine_graph('最後的字', upload='a.png', render=(128, 64), seed=9, steps=10, cfg=3.0, denoise=.4, prefix='x'))
        self.assertEqual((refined['size'], refined['denoise']), ([128, 64], .4))
        posed = why.told(graphs.posed(self.edit(), figure='f', base='b', mask='m'))
        self.assertEqual(posed['more'], ['姿勢控制'])

    def picks(self, opts, edit=False, graph=None, **more):
        what = why.told(graph or (self.edit() if edit else graphs.text_graph('x', render=(64, 64), output=(64, 64), seed=9, steps=25, cfg=3.0, prefix='x', negative=opts.get('negative') or '')))
        return {c['what']: (c['is'], c['why']) for c in why.choices(opts, what, edit, **more)}

    def test_what_became_of_the_words_that_must_not_appear(self):
        for opts, edit, is_, reason in (
                ({'negative': '雨傘'}, False, '送進繪圖模型', '寫了'), ({'negative': '雨傘', 'expanded': True}, False, '送進繪圖模型，也交給補寫', '寫了'),
                ({'negative': '雨傘'}, True, '沒有用到', '這次也沒有補寫'), ({'negative': '雨傘', 'expanded': True}, True, '只交給補寫', '不讀這一欄'),
                ({'negative': graphs.NEGATIVE}, False, '用平常的那一串', '沒有另外寫'), ({'negative': ''}, False, '不使用', '清空')):
            got = self.picks(opts, edit)['avoid']
            self.assertEqual((got[0], reason in got[1]), (is_, True), (opts, edit, got))
        self.assertNotIn('avoid', self.picks({}, True), 'nothing was asked for and nothing is read')
        fast = why.choices({'negative': '雨傘', 'turbo': True}, why.told(graphs.text_graph('x', render=(64, 64), output=(64, 64), seed=9, steps=8, cfg=1.0, prefix='x', negative='', turbo=True)), False)
        self.assertIn(('沒有用到', '加速時，繪圖模型不讀這一欄，這次也沒有補寫'), [(c['is'], c['why']) for c in fast])

    def test_steps_seed_and_another_try(self):
        self.assertEqual(self.picks({'turbo': True}, True)['steps'], ('加速 8 步', '改圖平常就用加速'))
        self.assertEqual(self.picks({})['steps'], ('完整 25 步', '畫新圖平常就用完整步數'))
        self.assertEqual(self.picks({'fine': True})['steps'][1], '你選了比平常多的步數')
        self.assertEqual(self.picks({'missed': ['風箏']})['again'], ('特別交代漏掉的東西', '上一張沒有照做：風箏'))
        self.assertEqual(self.picks({'round': 0})['again'][1], '上一張畫壞了')
        self.assertEqual(self.picks({'asked_seed': 4})['seed'][0], '4 換成 9')
        self.assertEqual(self.picks({'write_note': '模型沒有回答，已用原句生圖。'})['words'], ('沒有採用', '模型沒有回答，已用原句生圖。'))
        self.assertEqual(self.picks({}, batch=(2, 3, True))['batch'], ('共 3 張，這張排第 2', '每張有自己的提示詞和種子'))
        self.assertEqual(self.picks({'wears': {'lora': 'mine', 'name': '卡片'}}).get('style'), None, 'its file was not there')

    def test_whether_a_missed_thing_was_written(self):
        text = '一輛紅色的腳踏車停在老街旁邊'
        self.assertEqual([why.stands(w, text) for w in ('老街', '紅色腳踏車', '天上的風箏', '')], ['yes', 'yes', 'no', 'unsure'])

    def test_the_short_form_for_the_diagnosis(self):
        steps = [{'kind': 'typed', 'typed': '狐狸', 'style': {'name': '水彩', 'text': '水彩畫，紙的紋理'}},
                 {'kind': 'words', 'made': '紅色狐狸。', 'taken': ['手垂著'], 'added': ['有風箏'], 'asked': [{'model': 'W', 'end': 'ok', 'used': True}, {'model': 'W', 'end': 'ok', 'used': False}]},
                 {'kind': 'choices', 'list': [{'what': 'steps', 'name': '步數', 'is': '完整 25 步', 'why': '平常'}, {'what': 'sampler', 'name': '畫法', 'is': 'x', 'why': ''}]},
                 {'kind': 'sent', 'text': '紅色狐狸。\n\n整張畫面的畫風：水彩畫，紙的紋理。必須做到：風箏。'},
                 {'kind': 'looked', 'points': [{'want': '風箏', 'verdict': 'no', 'written': 'yes'}, {'want': '狐狸', 'verdict': 'yes'}]}]
        self.assertEqual(why.brief(steps), {'written': {'by': 'W', 'asked': 2, 'unused': 1, 'lost': False, 'edited': False}, 'taken': ['手垂著'], 'added': ['有風箏'],
                                            'choices': ['步數：完整 25 步（平常）'], 'extra': ['必須做到：風箏'], 'missed': [['風箏', 'yes']]})
        self.assertEqual(why.brief([]), {})


class Backup(Bench):
    PASS = {}

    def test_it_is_in_no_backup(self):
        """A record with a mark in it lies in the data folder. Nothing that a backup collects holds it, and nothing comes from its file."""
        mark = 'a mark that only the record has'
        self.job(1, 'words of the history')
        with contextlib.closing(sqlite3.connect(self.base / record.FILE.name)) as c, c:
            c.execute('CREATE TABLE texts(body TEXT)')
            c.execute('INSERT INTO texts VALUES (?)', (mark,))
        (self.inbox / f'board-{1:032x}.png').write_bytes(b'reference')

        class Nothing:
            files = set()

            def holds(self, name):
                return False
            lora = holds
        pieces = daily.gather(KINDS, Nothing())
        self.assertIn(daily.HISTORY, [p.kind for p in pieces])
        for n, piece in enumerate(pieces):
            goal = self.root / f'piece{n}.zip'
            if piece.make:
                piece.make(goal)
                with zipfile.ZipFile(goal) as z:
                    self.assertFalse([name for name in z.namelist() if record.FILE.name in name or mark.encode() in z.read(name)], piece.kind)
            else:
                self.assertNotIn(record.FILE.name, piece.path.name)
                self.assertNotIn(mark.encode(), piece.path.read_bytes())
        taken = {p.path.parent.name for p in pieces if p.path}
        self.assertLessEqual(taken, {'references', 'shared', 'out', 'loras'}, 'a new kind of file in the backup: see that the record is not among them')


class Board(unittest.TestCase):
    """The five ways to a picture, in the real workbench with the stand-in for ComfyUI."""

    def setUp(self):
        self.env = Environment(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        self.addCleanup(self.env.stop)
        self.env.start()

    def steps(self, jid, least=('result',)):
        until = time.monotonic() + 5
        while True:
            code, got = self.env.call(f'/api/jobs/{jid}/record')
            self.assertEqual(code, 200)
            if set(least) <= {s['kind'] for s in got['steps']} or time.monotonic() > until:
                return got['steps']
            time.sleep(.05)

    def kinds(self, jid):
        return [s['kind'] for s in self.steps(jid)]

    def done(self, jid, **more):
        self.assertEqual(self.env.wait(jid, **more)['status'], 'done')
        return jid

    def batch(self, **body):
        self.env.submit(**body)
        until = time.monotonic() + 40
        while (now := self.env.call('/api/jobs')[1]).get('batch') or now['active']:
            self.assertLess(time.monotonic(), until)
            time.sleep(.1)
        return now['jobs'][:body['count']][::-1]

    def test_new_edit_and_without_the_writer(self):
        new = self.done(self.env.submit(prompt='一隻紅狐狸', expand=True, negative='雨傘'))
        self.assertEqual(self.kinds(new), ['typed', 'words', 'choices', 'sent', 'result'])
        typed, words, _, sent, _ = self.steps(new)
        job = self.env.job(new)
        self.assertEqual((typed['typed'], words['made'], sent['text'], sent['negative'], sent['seed']), ('一隻紅狐狸', job['prompt'], job['prompt'], '雨傘', job['options']['seed']))
        rules = words['asked'][0]['system']
        whole = self.env.call(f"/api/jobs/{new}/record/text/{rules['id']}")[1]['text']
        said = self.env.run('import hashlib, noctq_expand as e; print(hashlib.sha256(e.SYSTEM.encode()).hexdigest())')
        self.assertTrue(len(whole) == rules['chars'] and hashlib.sha256(whole.encode()).hexdigest() == said, 'the rules are kept as the writer got them')
        self.assertEqual(self.env.call(f"/api/jobs/{new}/record/text/999999")[0], 404)
        self.assertEqual(self.env.call('/api/jobs/' + 'f' * 32 + '/record')[0], 404)
        self.assertEqual(self.env.call('/api/records', {'ids': ['no']})[0], 400)

        edit = self.done(self.env.submit(prompt='把狐狸換成貓', previous=new, expand=True))
        self.assertEqual([(q['system']['name'], q['pictures']) for s in self.steps(edit) if s['kind'] == 'words' for q in s['asked']][0], ('寫改圖的規則', 1))
        plain = self.done(self.env.submit(prompt='把狐狸換成狗', previous=new))
        self.assertEqual(self.kinds(plain), ['typed', 'choices', 'sent', 'result'])
        self.assertIn('改圖平常照你寫的字送出', [c['why'] for s in self.steps(plain) if s['kind'] == 'choices' for c in s['list']])
        code, short = self.env.call('/api/records', {'ids': [new, plain], 'rules': True})
        self.assertEqual((code, set(short['records']), [r['used'] for r in short['rules'] if r['name'] == '寫新圖的規則']), (200, {new, plain}, [[new]]))
        self.assertNotIn('rules', self.env.call('/api/records', {'ids': [new]})[1])

    def test_a_batch(self):
        self.env.control(writer='一隻紅色的狐狸坐在石頭上，背景是松樹林，編號<number>。早晨的陽光從左邊照進來，石頭上有青苔。')
        jobs = self.batch(prompt='一隻紅狐狸', expand=True, vary=True, count=3)
        words = [[s for s in self.steps(j['id']) if s['kind'] == 'words'] for j in jobs]
        self.assertEqual([[(w['made'], w['shared']) for w in mine] for mine in words], [[(j['prompt'], 0)] for j in jobs])
        self.assertEqual(len({j['prompt'] for j in jobs}), 3)
        jobs = self.batch(prompt='一隻白狐狸', expand=True, count=3)
        words = [[s for s in self.steps(j['id']) if s['kind'] == 'words'] for j in jobs]
        self.assertEqual([[(w['made'], w['shared'], len(w['asked'])) for w in mine] for mine in words], [[(jobs[0]['prompt'], 2, 1)]] * 3)

    def test_words_that_were_read_before_drawing(self):
        code, seen = self.env.call('/api/write-preview', {'prompt': '一隻紅狐狸', 'preset': 'draft'})
        self.assertEqual(code, 200)
        jid = self.done(self.env.submit(prompt=seen['text'], typed='一隻紅狐狸'))
        words = [s for s in self.steps(jid) if s['kind'] == 'words']
        self.assertEqual([(w['made'], w['ahead'], len(w['asked'])) for w in words], [(seen['text'], True, 1)])
        code, ready = self.env.call('/api/write-ahead', {'prompt': '一隻藍狐狸', 'preset': 'draft', 'expand': True})
        self.assertEqual((code, ready['ready']), (200, True))
        jid = self.done(self.env.submit(prompt='一隻藍狐狸', expand=True))
        self.assertEqual([(s['made'], len(s['asked'])) for s in self.steps(jid) if s['kind'] == 'words'], [(ready['text'], 1)])

    def test_a_picture_that_is_drawn_again(self):
        self.env.control(seen=json.dumps({'needs': [], 'points': [{'want': '天上的風箏', 'seen': '沒有看到', 'verdict': 'no'}]}, ensure_ascii=False), pointer='一隻紅狐狸站在草地上，天上的風箏在畫面右上角飛，線往下連到狐狸旁邊。早晨的陽光很柔和，遠處有松樹林。')
        first = self.done(self.env.submit(prompt='一隻紅狐狸和風箏', expand=True, follow='builtin', redraw=True))
        steps = self.steps(first, ('looked', 'redraw'))
        self.assertEqual([s['kind'] for s in steps][-2:], ['looked', 'redraw'])
        self.assertEqual([(p['want'], p['written']) for p in steps[-2]['points']], [('天上的風箏', 'no')])
        self.assertTrue(steps[-2]['asked'][0]['system']['name'].startswith('核對'))
        again = steps[-1]
        self.assertEqual((again['itself'], again['missed']), (True, ['天上的風箏']))
        self.done(again['next'])
        later = self.steps(again['next'])
        self.assertEqual([s['for'] for s in later if s['kind'] == 'words'], ['write', 'missed'])
        self.assertIn('上一張沒有照做：天上的風箏', [c['why'] for s in later if s['kind'] == 'choices' for c in s['list']])
        self.assertIn('必須清楚看到：天上的風箏', next(s for s in later if s['kind'] == 'sent')['text'])

    def test_a_picture_that_fails_and_one_that_is_deleted(self):
        file = self.env.folder / 'data' / 'how-drawn.sqlite3'
        self.env.control(mode='oom')
        bad = self.env.submit(prompt='一句只有這張才有的話')
        self.assertEqual(self.env.wait(bad)['status'], 'failed')
        self.assertEqual([s.get('state') for s in self.steps(bad) if s['kind'] == 'result'], ['failed'])

        def there():
            return any('一句只有這張才有的話'.encode() in p.read_bytes() for p in file.parent.glob('how-drawn*'))
        self.assertTrue(there())
        self.env.call('/api/archive', {'ids': [bad], 'archive': True})
        self.assertTrue(there(), 'the trash keeps it')
        listing = self.env.call('/api/jobs')[1]
        code, gone = self.env.call('/api/trash/purge', {'mode': 'selected', 'ids': [bad], 'revision': listing['trash_revision'], 'confirm': True})
        self.assertEqual((code, gone.get('changed'), gone.get('record_left')), (200, 1, None))
        self.assertFalse(there())


if __name__ == '__main__':
    unittest.main()
