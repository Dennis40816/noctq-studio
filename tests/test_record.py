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
        for table in (record._gone, record._owed, record._kept):
            table.clear()

    def write(self, typed='狐狸', made=MADE, answers=None, rules=RULES, what='write'):
        with record.writing(typed, what) as box:
            for answer in answers or [made]:
                with record.question(rules, f'請寫：{typed}', 'Writer · Test', temperature=.6, seed=7) as q:
                    q.answered(answer)
            return box.became(made)

    def revise(self, first, last, typed='狐狸', said=None):
        """The writer made last from first."""
        with record.writing(first, said=said) as box, record.question(RULES + '改', first, 'Writer · Test') as q:
            q.answered(last)
            return box.became(last)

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

    def test_a_text_that_was_written_once_more_brings_the_first_writing_along(self):
        last = '一隻白色的狐狸在雪地裡。遠處有山。'
        for said, typed, restart in (('狐狸', '狐狸', False), (None, '狐狸', False), (None, None, False), ('狐狸', '狐狸', True)):
            self.fresh()
            with self.subTest(said=said, typed=typed, restart=restart):
                self.write()
                if restart:  # The first words are only in the file then, because a picture has used them.
                    self.job(THREE, prompt=MADE, typed='狐狸')
                    self.fresh()
                self.revise(MADE, last, said=said)
                words = self.of(self.job(ONE, prompt=last, typed=typed), 'words')
                self.assertEqual([(w['typed'], w['made'], len(w['asked'])) for w in words], [('狐狸', MADE, 1), (MADE, last, 1)])
                self.assertFalse(any('before' in w for w in words))
                words = self.of(self.job(TWO, prompt=last, typed=typed), 'words')
                self.assertEqual([w['made'] for w in words], [MADE, last], 'also for the next picture')
                record.forget([ONE, TWO, THREE])

    def test_words_from_the_box_without_the_sentence_they_came_from(self):
        """The page sends what stands in the box. When a model wrote it, the record says so all the same."""
        self.write()
        self.assertEqual([(w['made'], w['typed']) for w in self.of(self.job(ONE, prompt=MADE), 'words')], [(MADE, '狐狸')])
        steps = self.job(TWO, prompt=MADE + '\n狐狸在石頭前面。', typed=MADE)
        self.assertEqual([w['typed'] for w in self.of(steps, 'words')], ['狐狸'], 'the page puts lines of its own behind them')

    def test_two_sentences_that_got_the_same_words(self):
        secret = '只有第一張才寫過的那句話'
        self.write(secret)
        self.write('另一句話')
        self.assertEqual([w['typed'] for w in self.of(self.job(ONE, prompt=MADE, typed=secret), 'words')], [secret])
        self.assertEqual([w['typed'] for w in self.of(self.job(TWO, prompt=MADE, typed='另一句話'), 'words')], ['另一句話'])
        self.assertEqual([w.get('lost') for w in self.of(self.job(THREE, prompt=MADE, typed='第三句話', expanded=True), 'words')], [True], 'nobody knows how this one was written')
        self.assertTrue(record.forget([ONE]))
        self.assertFalse(self.holds(secret))
        self.assertEqual(len(record.read(TWO)), 4)

    def test_words_for_a_later_picture_outlive_a_restart(self):
        other = MADE + '遠處有一條河。'
        with record.for_another():
            self.write()
            self.write(made=other)
        record.hold(ONE, [MADE, other], '狐狸')
        self.assertEqual(record.read(ONE), [], 'they are not its own')
        self.fresh()
        record.hand_over([ONE], TWO)  # It goes on as another job.
        words = self.of(self.job(TWO, prompt=MADE, typed='狐狸', expanded=True), 'words')
        self.assertEqual([(w['made'], len(w['asked']), w['shared']) for w in words], [(MADE, 1, 0)], 'and nobody shares them')
        self.assertTrue(self.holds(other))
        record.let_go([TWO])
        self.assertEqual([len(record.read(jid)) for jid in (ONE, TWO)], [0, 4])
        self.assertFalse(self.holds(other), 'nobody draws them any more')
        self.assertEqual(record._db.execute("SELECT count(*) FROM told WHERE job LIKE '~%'").fetchone()[0], 0)
        self.assertEqual([len(w['asked']) for w in self.of(self.job(THREE, prompt=other, typed='狐狸', expanded=True), 'words')], [0], 'nor by another one')

    def test_what_is_held_goes_with_its_job(self):
        self.write()
        record.hold(ONE, [MADE], '狐狸')
        self.assertTrue(record.read(ONE) == [] and self.holds(MADE))
        record.tidy(lambda: {ONE})
        self.assertTrue(self.holds(MADE), 'the job still waits')
        self.assertTrue(record.forget([ONE]))
        self.assertFalse(self.holds(MADE))

    def test_a_look_that_found_nothing(self):
        def look(end):
            with contextlib.suppress(ValueError, noctq_stop.Stopped), record.looking(ONE) as box:
                with record.question(RULES, '看圖', 'Looker') as q:
                    q.answered('這不是 JSON')
                if isinstance(end, Exception):
                    raise end
                box.made_way()
        self.job(ONE)
        look(ValueError('x'))
        looked = self.of(record.read(ONE), 'looked')
        self.assertEqual([(s['failed'], [q['answer'] for q in s['asked']]) for s in looked], [(True, ['這不是 JSON'])])
        self.assertEqual(why.brief(record.read(ONE)).get('unseen'), True)
        look(None)
        look(noctq_stop.Stopped())
        self.assertEqual(len(self.of(record.read(ONE), 'looked')), 1, 'new work came first, and it is asked again')

    def test_who_was_asked_what_stands_in_front(self):
        places = [{'things': [{'name': '石頭', 'how': 'part', 'seen': ''}, {'name': '狐狸', 'how': 'part', 'seen': ''}]}]
        with record.ordering('狐狸在石頭後面') as box, record.question(RULES, '狐狸在石頭後面', 'Finder') as q:
            q.answered('{}')
            box.placed(places)
        turned = [{'things': places[0]['things'][::-1]}]
        for jid, typed, asked in ((ONE, '狐狸在石頭後面', places), (TWO, '改寫過的句子', turned)):
            steps = self.job(jid, prompt=typed + '\n一行', typed=typed, places=asked)
            self.assertEqual([(s['typed'], len(s['asked'])) for s in self.of(steps, 'places')], [('狐狸在石頭後面', 1)], typed)
        self.assertIn(('誰在前面', '狐狸 → 石頭'), [(c['name'], c['is']) for s in self.of(steps, 'choices') for c in s['list']])
        self.fresh()
        self.assertEqual(len(self.of(self.job(THREE, prompt='x', typed='狐狸在石頭後面', places=places), 'places')), 1, 'also from the file')
        self.assertEqual(self.of(self.job('4' * 32, places=[{'things': [{'name': '樹'}, {'name': '屋子'}]}]), 'places'), [], 'the person named these')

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
        self.assertEqual(box.asked[0]['system'], RULES + ' Answer with one JSON object. Its keys are exactly: a.', 'with all that the model got')

    def test_what_a_large_model_really_got(self):
        """A level that it does not have is not told, and an answer that was cut off is."""
        got = []

        async def chat(system, text, **how):
            got.append(how['think'])
            return '寫到一半', False
        with mock.patch.multiple(helper, LEASE=mock.MagicMock(), admit_gpu=mock.Mock(), release_memory=mock.Mock()), mock.patch.object(noctq_effort, 'levels', return_value=['off', 'high']), \
                mock.patch.multiple(helper.noctq_ollama, MODELS={'ollama': 'big'}, chat=chat, unload=mock.Mock(), there=mock.Mock(return_value=True)):
            helper.LEASE.using.return_value = contextlib.nullcontext()
            helper.LEASE.hold_async.return_value.__aenter__.return_value = mock.Mock(warm=False)
            with record.writing('x') as box:
                for level in ('max', 'high'):
                    with helper.thinking(level):
                        helper.ask_during_job(RULES, 'x', helper='ollama', seed=1, temperature=.2, tokens=9, look=.5)
                self.assertEqual(asyncio.run(helper.ask(RULES, 'x', helper='ollama', think='high'))[1], False)
        self.assertEqual(got, [None, 'high', 'high'])
        self.assertEqual([(q['set'].get('think'), q['end']) for q in box.asked], [(None, 'short'), ('high', 'short'), ('high', 'short')])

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
        self.assertEqual((len(record._kept), len(record._owed)), (0, 0), 'nor in the memory')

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

    def test_no_answer_is_not_the_same_as_no_record(self):
        self.job(ONE)
        with mock.patch.object(record, '_whole', side_effect=sqlite3.OperationalError('database is locked')), self.assertLogs('noctq-board.record', 'WARNING'):
            for ask in (lambda: record.read(ONE), lambda: record.briefs([ONE])):
                self.assertRaises(record.Unread, ask)
        self.assertEqual((len(record.read(ONE)), record.read(TWO)), (3, []))

    def test_a_deletion_that_nobody_waits_for_is_done_later(self):
        self.job(ONE)
        with mock.patch.object(record, '_clean', side_effect=sqlite3.OperationalError('locked')), self.assertLogs('noctq-board.record', 'WARNING'):
            began = time.perf_counter()
            record.forget_soon([ONE])
            self.assertLess(time.perf_counter() - began, .1)
            self.assertFalse(record.forget([], 2))
        self.job(TWO)
        self.assertEqual((record.read(ONE), len(record.read(TWO))), ([], 3))
        self.assertNotIn(ONE.encode(), self.raw(), 'with the next note')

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
        self.assertEqual(self.picks({'round': 0, 'broken': 'unchanged'}, True)['again'][1], '上一張看不出有改動')
        self.assertEqual(self.picks({'redraw_of': 'x', 'missed': [], 'broken': 'noise'})['again'][1], '上一張像雜訊')
        self.assertEqual(self.picks({'asked_seed': 4})['seed'][0], '4 換成 9')
        self.assertEqual(self.picks({'write_note': '模型沒有回答，已用原句生圖。'})['words'], ('沒有採用', '模型沒有回答，已用原句生圖。'))
        self.assertEqual(self.picks({}, batch=(2, 3, True))['batch'], ('第 2 張，共 3 張', '每張有自己的提示詞和種子'))
        self.assertEqual(self.picks({'wears': {'lora': 'mine', 'name': '卡片'}}).get('style'), None, 'its file was not there')

    def test_whether_a_missed_thing_was_written(self):
        text = '一輛紅色的腳踏車停在老街旁邊'
        self.assertEqual([why.stands(w, text) for w in ('老街', '紅色腳踏車', '天上的風箏', '')], ['yes', 'yes', 'no', 'no'])
        for want, text in (('紅色的狐狸', '一隻藍色的狐狸坐在樹下，旁邊有一顆紅色的蘋果'), ('右手拿著風箏', '左手拿著風箏，右手垂在身側'), ('兩隻貓', '兩隻狗和一隻貓'), ('紅色狐狸', '地上是紅色。狐狸在旁邊')):
            self.assertEqual(why.stands(want, text), 'no', want)

    def test_only_the_answers_that_the_text_is_made_of_were_used(self):
        first, second = '一隻狐狸，在雪地裡，月光很亮，左邊有一棵樹。', '一隻狐狸，在雪地裡，月光很亮，右邊有一座橋。'
        self.assertEqual(why.compared([first, second], second), ([False, True], [], []), 'the first one was replaced, and nothing was taken out of it')
        more = '遠處有山，天上有星星。'
        self.assertEqual(why.compared([first, more, '遠處有山。', first], first + more), ([True, True, False, False], [], []), 'the last two brought nothing new')
        self.assertEqual(why.compared([first, more + '地上有腳印。'], first + more), ([True, True], ['地上有腳印'], []))

    def test_the_short_form_for_the_diagnosis(self):
        steps = [{'kind': 'typed', 'typed': '狐狸', 'style': {'name': '水彩', 'text': '水彩畫，紙的紋理'}},
                 {'kind': 'words', 'made': '紅色狐狸。', 'taken': ['手垂著'], 'added': ['有風箏'], 'asked': [{'model': 'W', 'end': 'ok', 'used': True}, {'model': 'W', 'end': 'ok', 'used': False}]},
                 {'kind': 'choices', 'list': [{'what': 'steps', 'name': '步數', 'is': '完整 25 步', 'why': '平常'}, {'what': 'sampler', 'name': '畫法', 'is': 'x', 'why': ''}]},
                 {'kind': 'sent', 'text': '紅色狐狸。\n\n整張畫面的畫風：水彩畫，紙的紋理。必須做到：風箏。'},
                 {'kind': 'looked', 'points': [{'want': '風箏', 'verdict': 'no', 'written': 'yes'}, {'want': '狐狸', 'verdict': 'yes'}]}]
        self.assertEqual(why.brief(steps), {'written': {'by': 'W', 'asked': 2, 'unused': 1, 'lost': False, 'edited': False}, 'taken': ['手垂著'], 'added': ['有風箏'],
                                            'choices': ['步數：完整 25 步（平常）'], 'extra': ['必須做到：風箏'], 'missed': [['風箏', 'yes']]})
        self.assertEqual(why.brief([]), {})

    def test_the_comparison_with_the_request_is_no_try_of_the_writer(self):
        wrote = {'kind': 'words', 'for': 'write', 'made': '一艘深紅色的船，水很靜。', 'asked': [{'model': 'W', 'end': 'ok', 'used': True}]}
        unread = {'kind': 'words', 'for': 'proof', 'typed': wrote['made'], 'made': wrote['made'], 'failed': 'unread', 'asked': [{'model': 'W', 'end': 'ok', 'used': False}] * 2}
        good = {**unread, 'made': '一艘深綠色的船，水很靜。', 'used': [{'quote': '深紅色', 'why': 'x', 'instead': '深綠色'}], 'unused': [{'quote': '貓', 'because': 'y'}]}
        del good['failed']
        for check, told in ((unread, {'changed': [], 'failed': True}), (good, {'changed': [['深紅色', '深綠色']]}), ({**good, 'used': [], 'unused': []}, {'changed': []})):
            found = why.brief([wrote, check, {'kind': 'sent', 'text': check['made']}])
            self.assertEqual(found, {'written': {'by': 'W', 'asked': 1, 'unused': 0, 'lost': False, 'edited': False}, 'proofed': told})

    def test_the_own_words_of_the_person_are_nothing_that_was_added(self):
        """The writer gave no answer of use, so the sentence went out as it was typed."""
        steps = [{'kind': 'typed', 'typed': '一隻灰狐狸'}, {'kind': 'words', 'made': None, 'asked': [{'model': 'W', 'end': 'ok', 'used': False}]}, {'kind': 'sent', 'text': '一隻灰狐狸'}]
        self.assertNotIn('extra', why.brief(steps))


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
        self.assertEqual([(mine[-1]['made'], mine[-1]['shared']) for mine in words], [(j['prompt'], 0) for j in jobs])
        self.assertEqual([[bool(w.get('again')) for w in mine] for mine in words], [[False], [False, True, True], [False, True, True]], 'these texts are nearly the same, and each try is kept')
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
        # Written once more with a hint, and drawn as the page does it: with what stands in the box and nothing else.
        self.env.control(writer='一隻白色的狐狸坐在雪地裡，背景是一片安靜的松樹林，早晨的陽光從左邊照進來，牠的尾巴捲在身邊，遠處有一條小河。')
        code, again = self.env.call('/api/write-preview', {'prompt': seen['text'], 'hint': '狐狸改成白色', 'preset': 'draft'})
        self.assertEqual(code, 200, again)
        jid = self.done(self.env.submit(prompt=again['text']))
        words = [s for s in self.steps(jid) if s['kind'] == 'words']
        self.assertEqual([(w['typed'], w['made'], w['asked'][0]['system']['name']) for w in words], [('一隻紅狐狸', seen['text'], '寫新圖的規則'), (seen['text'], again['text'], '照意見改寫的規則')])

    def test_what_stands_in_front(self):
        places = {'places': [{'things': [{'name': '石頭', 'how': 'part', 'covered': '', 'seen': ''}, {'name': '狐狸', 'how': 'part', 'covered': '', 'seen': ''}]}]}
        self.env.control(writer=json.dumps(places, ensure_ascii=False))
        code, found = self.env.call('/api/places', {'text': '狐狸在石頭後面'})
        self.assertEqual((code, len(found['places'])), (200, 1))
        jid = self.done(self.env.submit(prompt='狐狸在石頭後面\n石頭在前面，狐狸在石頭後面。', typed='狐狸在石頭後面', places=found['places']))
        steps = self.steps(jid)
        self.assertEqual([(s['asked'][0]['user'], s['asked'][0]['system']['name']) for s in steps if s['kind'] == 'places'], [('狐狸在石頭後面', '找誰在前面的規則')])
        self.assertIn('石頭 → 狐狸', [c['is'] for s in steps if s['kind'] == 'choices' for c in s['list']])

    def test_a_check_without_a_usable_answer(self):
        self.env.control(seen='這不是 JSON')
        jid = self.done(self.env.submit(prompt='一隻紅狐狸', follow='builtin'))
        looked = next(s for s in self.steps(jid, ('looked',)) if s['kind'] == 'looked')
        self.assertEqual((looked['failed'], {q['answer'] for q in looked['asked']}), (True, {'這不是 JSON'}))
        self.assertGreater(len(looked['asked']), 1)

    def test_nobody_waits_while_another_program_holds_the_file(self):
        """A picture that is drawn again by itself makes way for the next one of the person, and its record goes. The file may take its time."""
        self.env.control(seen=json.dumps({'needs': [], 'points': [{'want': '風箏', 'seen': '沒有看到', 'verdict': 'no'}]}, ensure_ascii=False))
        first = self.done(self.env.submit(prompt='一隻紅狐狸和風箏', follow='builtin', redraw='all'))
        self.assertGreater(len(self.steps(first, ('looked',))), 3)
        self.env.control(steps_delay=.5)
        until = time.monotonic() + 15
        while not any(j['options'].get('redraw_of') and j['status'] == 'running' and j.get('step') for j in self.env.call('/api/jobs')[1]['jobs']):
            self.assertLess(time.monotonic(), until)
            time.sleep(.05)
        with contextlib.closing(sqlite3.connect(self.env.folder / 'data/how-drawn.sqlite3', isolation_level=None)) as c:
            c.execute('BEGIN IMMEDIATE')
            began = time.monotonic()
            jid = self.env.submit(prompt='下一張')
            self.assertLess(time.monotonic() - began, 4)
            code, said = self.env.call(f'/api/jobs/{first}/record')
            self.assertEqual((code, 'steps' in said), (503, False), 'that is not a picture without a record')
            c.execute('ROLLBACK')
        self.env.control(steps_delay=.01)
        self.done(jid)
        self.assertGreater(len(self.steps(first)), 3)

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

    def test_an_edit_that_changed_nothing_is_drawn_again_for_that_reason(self):
        self.env.control(mode='same')
        from lab import picture, png
        jid = self.done(self.env.submit(prompt='換成藍色', upload=png(picture()), mend=True))
        steps = self.steps(jid, ('redraw',))
        self.assertEqual([(s['broken'], s['missed']) for s in steps if s['kind'] == 'redraw'], [('unchanged', [])])
        again = self.steps(self.done(next(s['next'] for s in steps if s['kind'] == 'redraw')))
        self.assertIn('上一張看不出有改動', [c['why'] for s in again if s['kind'] == 'choices' for c in s['list']])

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


class Restart(Board):
    """Words that a large model has written for later pictures, when the workbench ends before these are drawn."""

    def setUp(self):
        self.env = Environment(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)), ollama=True)
        self.addCleanup(self.env.stop)
        self.env.start()
        self.env.control('ollama_url', answer='第<number>種畫面：碗放在木桌上，熱氣往上飄，旁邊有一雙筷子和一杯茶，光線從側面照來，背景是安靜的小店。')

    def ended(self):
        until = time.monotonic() + 40
        while (now := self.env.call('/api/jobs')[1])['active'] or now['line'] or now.get('batch'):
            self.assertLess(time.monotonic(), until)
            time.sleep(.1)
        return now['jobs']

    def held(self):
        with contextlib.closing(sqlite3.connect(self.env.folder / 'data/how-drawn.sqlite3')) as c:
            return c.execute("SELECT count(*) FROM told WHERE job LIKE '~%'").fetchone()[0]

    def check(self, jobs, count):
        self.assertEqual(len(jobs), count)
        for job in jobs:
            words = [s for s in self.steps(job['id']) if s['kind'] == 'words']
            self.assertEqual([(w['made'], w.get('lost'), len(w['asked']), w['shared']) for w in words], [(job['prompt'], None, 1, 0)])
        self.assertEqual(self.held(), 0, 'nobody waits for them any more')

    def test_the_later_pictures_of_a_batch(self):
        self.env.control(steps_delay=.15)
        self.env.submit(prompt='一碗拉麵', expand=True, helper='ollama', count=4, vary=True)
        until = time.monotonic() + 40
        while not ((now := self.env.call('/api/jobs')[1]).get('batch') and len(now['batch']['ids']) == 2 and any(j['status'] == 'running' and j.get('step') for j in now['jobs'])):
            self.assertLess(time.monotonic(), until)
            time.sleep(.05)
        self.assertGreater(self.held(), 1)
        self.env.board.kill()
        self.env.control(steps_delay=.01)
        self.env.board.start()
        self.check([j for j in self.ended() if j['options'].get('typed') == '一碗拉麵'], 4)

    def test_a_batch_that_waits_in_line(self):
        self.env.control(steps_delay=.3)
        large = {'expand': True, 'helper': 'ollama', 'vary': True}
        self.env.wait(self.env.submit(prompt='燈塔'), ('running',), where=lambda j: j['step'] >= 1)
        first, second = (self.env.submit(prompt=text, count=count, **large) for text, count in (('一碗拉麵', 1), ('一盤水餃', 3)))
        self.env.wait(second, ('waiting',), where=lambda j: j['options'].get('expanded'))
        time.sleep(.3)
        self.assertGreater(self.held(), 1)
        self.env.board.kill()
        self.env.control(steps_delay=.01)
        self.env.board.start()
        self.env.wait(first)
        self.check([j for j in self.ended() if j['options'].get('typed') == '一盤水餃'], 3)


for _name in [n for n in dir(Board) if n.startswith('test_')]:
    setattr(Restart, _name, None)  # Only its own.

if __name__ == '__main__':
    unittest.main()
