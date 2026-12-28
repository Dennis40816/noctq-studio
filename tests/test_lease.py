"""Two environments, one card. The other environment is a real second process."""
import asyncio
import contextlib
import json
import os
import queue
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'app')]
import alone  # noqa: E402, F401
import noctq_lease
from noctq_lease import Lease, LeaseBusy, process_key

OTHER = '''
import sys, time
sys.path.insert(0, sys.argv[1])
from noctq_lease import Lease
lease = Lease(sys.argv[2], sys.argv[3])
with lease.hold(sys.argv[5], wait=float(sys.argv[4]), model=sys.argv[6] or None) as held:
    print('held', flush=True)
    sys.stdin.readline()
    held.keep(float(sys.argv[7]), lambda: print('freed', flush=True), sys.argv[8] or None)
print('released', flush=True)
sys.stdin.readline()
'''


class LeaseTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)  # The last thing of all, after the threads that still write there have ended.
        self.folder = Path(self.temporary.name) / 'gpu'
        self.children = []

    def tearDown(self):
        for child in self.children:
            child.kill()
            child.wait()
            child.stdin.close()
            child.stdout.close()

    def other(self, name='main', wait=0, ready=True, task='image', keep=0, model='', keeps=''):
        child = subprocess.Popen([sys.executable, '-c', OTHER, str(ROOT / 'app'), str(self.folder), name, str(wait), task, model, str(keep), keeps],
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.children.append(child)
        if ready:
            self.assertEqual(child.stdout.readline().strip(), 'held')
        return child

    def finish(self, child):
        child.stdin.write('\n')
        child.stdin.flush()
        self.assertEqual(child.stdout.readline().strip(), 'released')

    def until(self, condition, seconds=8):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            if condition():
                return
            time.sleep(.05)
        self.fail('condition not reached')

    def test_the_other_environment_is_named_and_nothing_is_sent(self):
        self.other('main')
        test = Lease(self.folder, 'test')
        seen = test.describe()
        self.assertEqual((seen['state'], seen['environment'], seen['mine'], seen['label']), ('busy', 'main', False, '生圖'))
        with self.assertRaisesRegex(LeaseBusy, '「main」環境使用中（生圖'):
            test.acquire('image')

    def test_another_program_may_use_the_same_name(self):
        """Whoever reads 本工作台 looks for that work on this page."""
        here, child, file = Lease(self.folder, 'main'), self.other('main'), self.folder / 'holder.json'
        here.board = 8001
        seen = here.describe()
        self.assertEqual((seen['mine'], seen['own'], seen['who']), (True, False, '另一個程式'))
        with self.assertRaisesRegex(LeaseBusy, '^顯卡由另一個程式使用中（生圖'):
            here.acquire('image')
        note = json.loads(file.read_text('utf-8'))
        for more, who in (({'board': 8001}, '本工作台'), ({'board': 8002}, '另一個程式'), ({'task': 'train'}, '本工作台'), ({'task': 'train', 'board': 8002}, '另一個程式'), ({'environment': 'test', 'board': 8001}, '「test」環境')):
            with self.subTest(more):  # Its training is a program of its own. One of an older version does not say whose it is.
                file.write_text(json.dumps({**note, **more}), 'utf-8')
                self.assertEqual(here.describe()['who'], who)
        self.finish(child)
        with here.hold('image') as held:
            self.assertEqual((json.loads(file.read_text('utf-8'))['board'], here.describe()['who']), (8001, '本工作台'))
            held.keep(30, lambda: None)
        seen = here.describe()
        self.assertEqual((seen['state'], seen['own'], json.loads(file.read_text('utf-8'))['board']), ('warm', True, 8001))
        here.cool()

    def test_the_others_see_the_model(self):
        mine, other = Lease(self.folder, 'test'), Lease(self.folder, 'main')
        seen = lambda: tuple(other.describe().get(k) for k in ('state', 'model', 'use'))
        with mine.hold('image', uses={'model': 'Painter'}) as held:
            since = json.loads((self.folder / 'holder.json').read_text('utf-8'))['since']
            self.assertEqual(seen(), ('busy', 'Painter', None))
            with self.assertRaises(ValueError), mine.using({'model': 'Writer', 'use': '看圖'}):
                self.assertEqual(seen(), ('busy', 'Writer', '看圖'))
                raise ValueError
            self.assertEqual(seen(), ('busy', 'Painter', None), 'the picture goes on')
            self.assertEqual(json.loads((self.folder / 'holder.json').read_text('utf-8'))['since'], since, 'and so does its time')
            held.keep(30, lambda: None)
        self.assertEqual(seen(), ('warm', 'Painter', None))
        with mine.hold('image', uses={'model': 'Reader', 'use': '看圖'}) as held:
            self.assertEqual((held.warm, *seen()), (True, 'busy', 'Reader', '看圖'))
            held.keep(30, lambda: None)
        self.assertEqual(seen(), ('warm', 'Reader', None), 'it stays, and does nothing')
        mine.cool()
        with mine.using({'model': 'Nobody'}):  # Without the card there is nothing to say.
            self.assertEqual(seen(), ('free', None, None))
        self.assertFalse((self.folder / 'holder.json').exists())

    def test_an_older_version_shares_the_card(self):
        old = {'environment', 'task', 'pid', 'process', 'since'}  # What it writes, and all that it reads.
        with Lease(self.folder, 'test').hold('vision', uses={'model': 'Reader', 'use': '看圖'}):
            note = json.loads((self.folder / 'holder.json').read_text('utf-8'))
            self.assertEqual({k: type(note[k]) for k in old}, {'environment': str, 'task': str, 'pid': int, 'process': int, 'since': float})
            self.assertEqual({*note} - old, {'model', 'use'})
            (self.folder / 'holder.json').write_text(json.dumps({k: note[k] for k in old}), 'utf-8')
            seen = Lease(self.folder, 'main').describe()
            self.assertEqual((seen['state'], seen['environment'], seen['label'], seen['model'], seen['use']), ('busy', 'test', '讀圖', None, None))

    def test_a_strange_note_does_not_reach_the_page(self):
        with Lease(self.folder, 'test').hold('vision'):
            note = json.loads((self.folder / 'holder.json').read_text('utf-8'))
            for model, use, wanted in (('x' * 9000, '看\n\n\n圖', ('x' * 160, '看 圖')), (['a'], {'b': 1}, (None, None)), (7, ' \n', (None, None))):
                (self.folder / 'holder.json').write_text(json.dumps({**note, 'model': model, 'use': use}), 'utf-8')
                seen = Lease(self.folder, 'main').describe()
                self.assertEqual((seen['state'], seen['model'], seen['use']), ('busy', *wanted))

    def test_a_waiting_job_starts_when_the_other_one_finishes(self):
        child = self.other('main')
        test, told = Lease(self.folder, 'test'), []
        timer = threading.Timer(1, self.finish, (child,))
        timer.start()
        with test.hold('image', wait=10, tell=told.append) as held:
            self.assertFalse(held.warm)
            self.assertTrue(test.describe()['mine'])
        timer.join()
        self.assertTrue(any('main' in t for t in told))
        self.assertEqual(test.describe()['state'], 'free')

    def test_a_question_says_who_has_the_card_until_it_is_its_turn(self):
        child, told = self.other('main', task='talk'), []
        timer = threading.Timer(1.3, self.finish, (child,))
        timer.start()
        with noctq_lease.telling(told.append), Lease(self.folder, 'test').hold('vision', wait=10):
            noctq_lease.its_turn.get()()
        timer.join()
        told = list(dict.fromkeys(told))
        self.assertEqual((told[0], told[-1]), ('顯卡由「main」環境使用中（對話）', ''))
        self.assertNotIn('秒', ''.join(told), 'or it would be news every second')
        with noctq_lease.queued_as('mine'):
            say = noctq_lease.notify.get()
            say('顯卡由「main」環境使用中（訓練畫風，已 7200 秒），要等那邊訓練完')
            self.assertEqual(noctq_lease.queued, {'mine': '顯卡由「main」環境使用中（訓練畫風），要等那邊訓練完'})
            noctq_lease.its_turn.get()()
            self.assertEqual(noctq_lease.queued, {'mine': ''})
        say('late')
        self.assertEqual(noctq_lease.queued, {}, 'a thread that gives up looks once more')

    def test_a_crash_releases_the_card(self):
        child = self.other('main')
        child.kill()
        child.wait()
        test = Lease(self.folder, 'test')
        self.assertEqual(test.describe()['state'], 'free')
        with test.hold('image', wait=2):
            pass

    def test_waiters_are_served_in_order(self):
        first = self.other('main')
        order = []
        second, third = Lease(self.folder, 'second'), Lease(self.folder, 'third')

        def run(lease, name):
            with lease.hold('image', wait=15):
                order.append(name)
                time.sleep(.1)
        a = threading.Thread(target=run, args=(second, 'second'))
        a.start()
        self.until(lambda: len(second.describe()['waiting']) == 1)
        b = threading.Thread(target=run, args=(third, 'third'))
        b.start()
        self.until(lambda: len(second.describe()['waiting']) == 2)
        self.finish(first)
        a.join(10)
        b.join(10)
        self.assertEqual(order, ['second', 'third'])

    def test_warm_models_are_reused_by_the_same_environment(self):
        lease, freed = Lease(self.folder, 'main'), []
        with lease.hold('image') as held:
            held.keep(30, lambda: freed.append(1))
        self.assertEqual(lease.describe()['state'], 'warm')
        with lease.hold('image') as held:
            self.assertTrue(held.warm)
        self.assertEqual(freed, [])

    def test_warm_models_are_unloaded_for_another_environment(self):
        lease, freed = Lease(self.folder, 'main'), []
        with lease.hold('image') as held:
            held.keep(60, lambda: freed.append(time.monotonic()))
        started = time.monotonic()
        child = self.other('test', wait=10)
        self.assertEqual(len(freed), 1)
        self.assertLess(time.monotonic() - started, 6)
        self.finish(child)

    def test_warm_models_are_unloaded_for_reading_and_after_the_window(self):
        lease, freed = Lease(self.folder, 'main'), []
        with lease.hold('image') as held:
            held.keep(30, lambda: freed.append('vision'))
        with lease.hold('vision') as held:
            self.assertFalse(held.warm)
        self.assertEqual(freed, ['vision'])
        with lease.hold('image') as held:
            held.keep(.5, lambda: freed.append('expired'))
        self.until(lambda: freed == ['vision', 'expired'] and lease.describe()['state'] == 'free')

    def test_a_model_that_reads_stays_for_the_next_reading_only(self):
        lease, freed = Lease(self.folder, 'main'), []
        for warm in (False, True):
            with lease.hold('vision') as held:
                self.assertEqual(held.warm, warm)
                held.keep(30, lambda: freed.append('reader'))
        self.assertEqual(freed, [])
        with lease.hold('look') as held:
            self.assertFalse(held.warm)
        self.assertEqual(freed, ['reader'])

    def test_a_conversation_and_other_programs_share_the_language_model(self):
        lease, freed = Lease(self.folder, 'main'), []
        with lease.hold('chat') as held:
            held.keep(30, lambda: freed.append(1), 'big:35b')
        for task in ('talk', 'chat', 'talk'):
            with lease.hold(task) as held:
                self.assertEqual((held.warm, held.model), (True, 'big:35b'), task)
                self.assertIsNone(lease.describe()['kept'], 'it works')
                held.keep(30, lambda: freed.append(1), 'big:35b')
            seen = lease.describe()
            self.assertEqual((seen['state'], seen['kept'], lease.kept()), ('warm', task, task))
        self.assertEqual(freed, [])
        with lease.hold('vision') as held:
            self.assertFalse(held.warm, 'reading a picture takes another context length')
        self.assertEqual(freed, [1])

    def test_reading_a_picture_waits_for_an_answer_of_its_own_workbench(self):
        lease, told = Lease(self.folder, 'main'), []
        with lease.hold('talk'):
            stop = iter(range(9))

            def check():
                if next(stop) == 3:
                    raise RuntimeError('waited')
            with self.assertRaisesRegex(RuntimeError, 'waited'):
                Lease(self.folder, 'main').acquire('vision', check=check, tell=told.append)
            self.assertRegex(told[0], '本工作台使用中（對話')
            for name, task in (('test', 'vision'), ('main', 'prompt')):
                self.assertRaises(LeaseBusy, Lease(self.folder, name).acquire, task)

    def test_reading_a_picture_waits_for_the_questions_before_it_in_line(self):
        """Between two of them the card belongs to nobody for a moment, or to whatever was quicker."""
        with Lease(self.folder, 'main').hold('image'):
            for name, wanted in (('main', RuntimeError), ('test', LeaseBusy)):  # A question of another environment is no reason.
                (self.folder / 'ticket-question.json').write_text(json.dumps({'order': 1, 'environment': name, 'task': 'talk', 'pid': os.getpid()}))
                stop = iter(range(9))

                def check():
                    if next(stop) == 3:
                        raise RuntimeError('waited')
                with self.subTest(name=name), self.assertRaises(wanted) as caught:
                    Lease(self.folder, 'main').acquire('vision', check=check)
                self.assertIs(type(caught.exception), wanted)

    def test_a_model_is_passed_on_only_to_the_same_workbench_that_needs_it(self):
        lease, freed = Lease(self.folder, 'main'), []
        for name, task, model, passed in (('main', 'vision', 'big', True), ('main', 'vision', 'other', False), ('main', 'vision', '', False), ('main', 'train', '', False), ('test', 'vision', 'big', False), ('main', 'chat', 'big', False)):
            with self.subTest(name=name, task=task, model=model):
                freed.clear()
                with lease.hold('vision', wait=2) as held:
                    held.keep(60, lambda: freed.append(1), 'big', 'for the next one')
                self.assertEqual((lease.describe()['use'], lease.kept('model')), ('for the next one', 'big'))
                child = self.other(name, wait=10, task=task, model=model)
                self.assertEqual((len(freed), lease.kept()), (0 if passed else 1, None), 'an older version names no model')
                self.finish(child)
                self.until(lambda: freed == [1])  # Whoever got it is gone, and has not told that the model stays.

    def test_a_model_does_not_stay_when_the_one_who_wanted_it_is_gone(self):
        self.folder.mkdir()
        lease, freed = Lease(self.folder, 'main'), []
        with lease.hold('vision') as held:
            held.keep(60, lambda: freed.append(1), 'big')
        ticket = self.folder / 'ticket-main-1-x.json'
        ticket.write_text(json.dumps({'order': 1, 'environment': 'main', 'task': 'vision', 'pid': 1, 'model': 'big'}), 'utf-8')
        self.until(lambda: lease.describe()['state'] == 'free')
        self.assertEqual(freed, [], 'it was passed on')
        ticket.unlink()  # Stopped, before it had the card.
        self.until(lambda: freed == [1])
        self.assertEqual(lease.describe(), {'state': 'free', 'waiting': []})
        with lease.hold('image', wait=2) as held:
            self.assertFalse(held.warm)

    def test_who_takes_a_model_over_does_not_hear_that_it_waits(self):
        child = self.other('main', task='vision', keep=60, keeps='big')
        self.finish(child)
        lease, told = Lease(self.folder, 'main'), []
        self.until(lambda: lease.describe()['state'] == 'warm')
        with lease.hold('vision', wait=5, tell=told.append, model='big') as held:
            self.assertFalse(held.warm, 'so the caller asks the engine')
            self.assertEqual(told, [])
            child.stdin.write('\n')
            child.stdin.flush()
        self.assertEqual(child.stdout.read(), '', 'it was not unloaded')

    def test_a_job_of_the_same_process_that_waits_does_not_wait_for_kept_models(self):
        lease, order = Lease(self.folder, 'main'), []

        def run(task):
            with lease.hold(task, wait=8) as held:
                order.append((task, held.warm))
        with lease.hold('chat') as held:
            held.keep(60, lambda: order.append('unloaded'))
            picture = threading.Thread(target=run, args=('image',))
            picture.start()
            self.until(lambda: lease.describe()['waiting'])
            question = threading.Thread(target=run, args=('chat',))
            question.start()
            self.until(lambda: len(lease.describe()['waiting']) == 2)
        picture.join(6)
        question.join(6)
        self.assertEqual(order, ['unloaded', ('image', False), ('chat', False)], 'the picture came first')

    def test_a_long_job_lends_the_card_and_takes_it_back(self):
        lease, seen = Lease(self.folder, 'main'), []
        with lease.hold('train') as held:
            self.assertFalse(lease.wished())
            other = self.other('main', wait=10, ready=False)
            self.until(lease.wished)
            lend = threading.Thread(target=lambda: (lease.lend(held, quiet=1), seen.append(lease.describe()['task'])))
            lend.start()
            self.assertEqual(other.stdout.readline().strip(), 'held')
            time.sleep(1.5)
            self.assertEqual(seen, [], 'it waits until the picture is done')
            self.finish(other)
            lend.join(10)
            self.assertEqual(seen, ['train'])
        self.assertEqual(lease.describe()['state'], 'free')

    def test_a_job_of_another_environment_does_not_interrupt(self):
        lease = Lease(self.folder, 'main')
        with lease.hold('train'):
            other = self.other('test', wait=10, ready=False)
            self.until(lambda: lease.describe()['waiting'])
            self.assertFalse(lease.wished())
        self.assertEqual(other.stdout.readline().strip(), 'held')
        self.finish(other)

    def lending(self, held, quiet=.6):
        lend = threading.Thread(target=held._lease.lend, args=(held,), kwargs={'quiet': quiet})
        lend.start()
        self.addCleanup(lend.join, 10)
        return lend

    def test_a_lent_card_names_the_model_that_is_on_it(self):
        lease, borrower = Lease(self.folder, 'main'), Lease(self.folder, 'main')
        seen = lambda: tuple(Lease(self.folder, 'test').describe().get(k) for k in ('task', 'model', 'use'))
        with lease.hold('train', uses={'model': 'Painter', 'use': '學畫風'}) as held:
            lend = self.lending(held, quiet=1)
            with borrower.hold('image', wait=10, uses={'model': 'Painter + 畫風'}):
                self.assertEqual(seen(), ('image', 'Painter + 畫風', None))
            lend.join(10)
            self.assertEqual(seen(), ('train', 'Painter', '學畫風'), 'the training says again what it works with')

    def test_another_training_does_not_take_a_card_that_was_only_lent(self):
        lease = Lease(self.folder, 'main')
        with lease.hold('train') as held:
            second = self.other('test', wait=60, ready=False, task='train')  # In line before the picture.
            self.until(lambda: lease.describe()['waiting'])
            picture = self.other('main', wait=10, ready=False)
            self.until(lease.wished)
            lend = self.lending(held)
            self.assertEqual(picture.stdout.readline().strip(), 'held', 'the picture goes first')
            self.assertEqual(lease.lent()['environment'], 'main')
            self.assertEqual([w['task'] for w in lease.describe()['waiting']], [], 'the second training stands aside')
            self.finish(picture)
            lend.join(10)
            self.assertEqual((held.owned, lease.describe()['environment'], lease.lent()), (True, 'main', None))
            self.until(lambda: [w['task'] for w in lease.describe()['waiting']] == ['train'])
        self.assertEqual(second.stdout.readline().strip(), 'held', 'and has its turn after the first')
        self.finish(second)

    def test_steady_work_of_others_does_not_keep_a_training_away(self):
        lease = Lease(self.folder, 'main')
        for name, task in (('test', 'image'), ('main', 'chat')):
            with self.subTest(name=name, task=task), lease.hold('train') as held:
                other = self.other(name, wait=10, ready=False, task=task)
                self.until(lambda: lease.describe()['waiting'])
                self.assertFalse(lease.wished())
                lend = self.lending(held)
                self.assertEqual(other.stdout.readline().strip(), 'held')
                self.until(lambda: [w['task'] for w in lease.describe()['waiting']] == ['train'], 5)  # In line, while the other one still works.
                self.finish(other)
                lend.join(10)
                self.assertTrue(held.owned)

    def test_somebody_who_types_does_not_keep_a_training_away(self):
        lease, typing, stop = Lease(self.folder, 'main'), Lease(self.folder, 'main'), threading.Event()

        def words():  # Every pause in the typing asks for the longer words.
            while not stop.is_set():
                try:
                    with typing.hold('ahead'):
                        time.sleep(.2)
                except LeaseBusy:
                    time.sleep(.05)
        writer = threading.Thread(target=words)
        self.addCleanup(writer.join, 10)
        self.addCleanup(stop.set)
        with mock.patch.object(noctq_lease, 'TYPING', 1), lease.hold('train') as held:
            began = time.monotonic()
            lend = self.lending(held)
            writer.start()
            time.sleep(1.1)
            self.assertFalse(held.owned, 'the words come first for a while')
            lend.join(10)
            self.assertTrue(held.owned)
            self.assertLess(time.monotonic() - began, 6)

    def test_a_conversation_keeps_a_lent_card_for_the_next_question(self):
        lease = Lease(self.folder, 'main')
        with mock.patch.object(noctq_lease, 'TYPING', 1.5), lease.hold('train') as held:
            talk = self.other('main', wait=10, ready=False, task='talk', keep=60)
            self.until(lease.wished)
            lend = self.lending(held)
            self.assertEqual(talk.stdout.readline().strip(), 'held')
            self.finish(talk)
            began = time.monotonic()
            self.assertEqual(lease.describe()['kept'], 'talk')
            time.sleep(1.3)
            self.assertFalse(held.owned, 'somebody reads the answer and types')
            self.assertEqual(talk.stdout.readline().strip(), 'freed', 'but not for ever')
            lend.join(10)
            self.assertTrue(held.owned)
            self.assertLess(time.monotonic() - began, 6)

    def test_a_note_that_stayed_behind_does_not_keep_a_training_away(self):
        lease = Lease(self.folder, 'main')
        with lease.hold('train') as held, mock.patch.object(lease, '_unlock', lambda handle, real=lease._unlock: (real(handle), lease._announce('image'))[0]):
            lend = self.lending(held)
            lend.join(8)
            self.assertFalse(lend.is_alive(), 'nobody holds the card')
            self.assertTrue(held.owned)

    def test_a_program_that_looks_at_the_lock_file_does_not_end_a_job(self):
        lease, real, looks = Lease(self.folder, 'main'), Path.open, iter(range(9))

        def looked_at(path, *of, **how):
            if path.name == 'gpu.lock' and next(looks) < 2:
                raise PermissionError('somebody reads it')
            return real(path, *of, **how)
        with mock.patch.object(Path, 'open', looked_at), lease.hold('train', wait=5) as held:
            self.assertTrue(held.owned)

    def test_a_question_waits_for_the_step_of_its_own_training(self):
        lease = Lease(self.folder, 'main')
        with lease.hold('train'):
            told = []
            stop = iter(range(9))
            for name, text in (('main', '做完這一步就會讓出來'), ('test', '要等那邊訓練完')):
                with self.subTest(name=name), self.assertRaisesRegex(LeaseBusy, text):
                    Lease(self.folder, name).acquire('prompt')

            def check():
                if next(stop) == 3:
                    raise RuntimeError('waited')
            with self.assertRaisesRegex(RuntimeError, 'waited'):
                Lease(self.folder, 'main').acquire('vision', wait=0, check=check, tell=told.append)
            self.assertEqual(len(told), 3)
            self.assertRaises(LeaseBusy, Lease(self.folder, 'test').acquire, 'vision')
            with self.assertRaisesRegex(LeaseBusy, '，要等訓練完'):  # It is not lent for a question from outside.
                Lease(self.folder, 'main').acquire('chat')

    def test_a_stop_while_the_card_is_lent_holds_nothing(self):
        lease = Lease(self.folder, 'main')

        def check():
            raise RuntimeError('stop')
        with self.assertRaisesRegex(RuntimeError, 'stop'), lease.hold('train') as held:
            lease.lend(held, check=check)
        self.assertEqual((lease.describe()['state'], held.owned, lease.lent()), ('free', False, None))

    def test_stopping_while_waiting_leaves_no_ticket(self):
        self.other('main')
        test = Lease(self.folder, 'test')

        class Stop(Exception):
            pass

        calls = []

        def check():
            calls.append(1)
            if len(calls) > 2:
                raise Stop()
        with self.assertRaises(Stop):
            test.acquire('image', wait=30, check=check)
        self.assertEqual(test.describe()['waiting'], [])

    def test_a_cancelled_request_does_not_keep_the_lock(self):
        child = self.other('main')
        test = Lease(self.folder, 'test')

        async def scenario():
            async def work():
                async with test.hold_async('vision', wait=20):
                    self.fail('must not get here')
            task = asyncio.create_task(work())
            await asyncio.sleep(.6)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        asyncio.run(scenario())
        self.finish(child)
        self.until(lambda: test.describe() == {'state': 'free', 'waiting': []})
        with test.hold('image', wait=2):
            pass

    def together(self, lease, model='Fast'):
        """A question that runs in a thread of its own until it is told to end. Returns what to call, with an error for one that goes wrong."""
        ends, self.freed = queue.Queue(), getattr(self, 'freed', [])
        group = self.__dict__.setdefault('group', noctq_lease.Together(lease))

        async def question():
            async with group.hold_async('vision', wait=20, model=model, keep=60, free=lambda: self.freed.append(model), tell=self.told.append) as held:
                self.inside.append((model, held.warm))
                try:
                    if error := await asyncio.to_thread(ends.get):
                        raise error
                except BaseException:
                    group.spoil()
                    raise
                finally:
                    self.inside.remove((model, held.warm))

        def work():
            with contextlib.suppress(ValueError):
                asyncio.run(question())
        thread = threading.Thread(target=work)
        thread.start()
        self.addCleanup(lease.cool)  # The last of these three.
        self.addCleanup(thread.join, 10)
        self.addCleanup(ends.put, None)

        def end(error=None):
            ends.put(error)
            thread.join(10)
        return end

    def test_several_questions_to_one_model_share_the_card(self):
        test, self.inside, self.told = Lease(self.folder, 'test'), [], []
        first = self.together(test)
        self.until(lambda: self.inside)
        others = [self.together(test) for _ in range(3)]
        time.sleep(.5)
        self.assertEqual(self.inside, [('Fast', False)], 'the first one loads the model, and is alone until it has its answer')
        first()
        self.until(lambda: len(self.inside) == 3)
        self.assertEqual((self.inside, test.describe()['state']), ([('Fast', True)] * 3, 'busy'))
        others.pop()()
        self.assertEqual((test.describe()['state'], self.freed), ('busy', []), 'two are still at it')
        for end in others:
            end()
        self.assertEqual((test.describe()['state'], test.kept('model'), self.freed), ('warm', 'Fast', []), 'the last one leaves the model for the next question')
        test.cool()
        self.assertEqual(self.freed, ['Fast'])

    def test_who_waits_for_the_card_gets_it_after_the_questions_that_run(self):
        test, self.inside, self.told = Lease(self.folder, 'test'), [], []
        self.together(test)()
        running = [self.together(test) for _ in range(2)]
        self.until(lambda: len(self.inside) == 2)
        other = self.other('main', wait=20, ready=False)
        self.until(lambda: test.describe()['waiting'])
        late = self.together(test)
        running.pop()()
        time.sleep(.5)
        self.assertEqual(self.inside, [('Fast', True)], 'nobody comes in any more, or the other one could wait for ever')
        running.pop()()
        self.assertEqual(other.stdout.readline().strip(), 'held')
        self.assertEqual((self.inside, self.freed), ([], ['Fast']), 'and finds room')
        self.until(lambda: self.told)
        self.assertIn('main', self.told[-1])
        self.finish(other)
        self.until(lambda: self.inside)
        late()

    def test_a_question_that_goes_wrong_waits_for_the_others_before_the_model_goes(self):
        test, self.inside, self.told = Lease(self.folder, 'test'), [], []
        self.together(test)()
        good, bad = self.together(test), self.together(test)
        self.until(lambda: len(self.inside) == 2)
        bad(ValueError())
        self.assertEqual((self.inside, self.freed), ([('Fast', True)], []), 'the other one still gets its answer')
        next_one = self.together(test)
        time.sleep(.5)
        self.assertEqual(len(self.inside), 1, 'nobody comes to an engine that may be broken')
        good()
        self.until(lambda: self.inside)
        self.assertEqual((self.inside, self.freed), ([('Fast', False)], ['Fast']), 'the next one loads it anew')
        next_one()

    def test_two_models_are_never_there_at_the_same_time(self):
        test, self.inside, self.told = Lease(self.folder, 'test'), [], []
        self.together(test)()
        fast = [self.together(test) for _ in range(2)]
        self.until(lambda: len(self.inside) == 2)
        slow = self.together(test, 'Slow')
        time.sleep(.3)
        waits = self.together(test)
        fast.pop()()
        time.sleep(.5)
        self.assertEqual(self.inside, [('Fast', True)], 'the door is closed for the first model too, or the second one could wait for ever')
        fast.pop()()
        self.until(lambda: self.inside)
        self.assertEqual(len({model for model, _ in self.inside}), 1)
        for end in (slow, waits):
            threading.Thread(target=end).start()
        self.until(lambda: not self.inside and test.describe()['state'] == 'warm')

    def test_a_question_that_is_given_up_in_line_leaves_nothing(self):
        other, test = self.other('main'), Lease(self.folder, 'test')
        group = noctq_lease.Together(test)

        async def scenario():
            async def work():
                async with group.hold_async('vision', wait=20, model='Fast', keep=60, free=lambda: self.fail('nothing was loaded')):
                    self.fail('must not get here')
            tasks = [asyncio.create_task(work()) for _ in range(3)]
            await asyncio.sleep(.6)
            for task in tasks:
                task.cancel()
            self.assertEqual({type(end) for end in await asyncio.gather(*tasks, return_exceptions=True)}, {asyncio.CancelledError})
        asyncio.run(scenario())
        self.finish(other)
        self.until(lambda: test.describe() == {'state': 'free', 'waiting': []})

    def test_a_reader_cannot_leave_a_stale_note(self):
        lease = Lease(self.folder, 'main')
        held = lease.acquire('image')
        reader = (self.folder / 'holder.json').open('rb')
        timer = threading.Timer(.05, reader.close)
        timer.start()
        lease.release(held)
        timer.join()
        self.assertEqual(lease.describe()['state'], 'free')

    def test_a_reader_of_the_ticket_does_not_stop_the_job(self):
        self.folder.mkdir(parents=True)
        lease, readers = Lease(self.folder, 'main'), []

        def check():
            if not readers:
                readers.append(next(self.folder.glob('ticket-*.json')).open('rb'))
                timer = threading.Timer(.05, readers[0].close)
                timer.start()
                self.addCleanup(timer.join)
        with lease.hold('image', check=check):
            self.assertEqual(lease.describe()['state'], 'busy')
        self.assertEqual(lease.describe(), {'state': 'free', 'waiting': []})
        self.assertEqual(list(self.folder.glob('ticket-*')), [])

    def test_a_note_from_a_recycled_process_number_is_ignored(self):
        lease = Lease(self.folder, 'main')
        with lease.hold('image'):
            note = self.folder / 'holder.json'
            text = note.read_text(encoding='utf-8')
            self.assertIn(str(process_key(__import__('os').getpid())), text)
            self.assertNotRegex(text, 'prompt|image_path|file')
            note.write_text(text.replace(str(lease._key), '1'), encoding='utf-8')
            self.assertEqual(lease.describe()['state'], 'free')


if __name__ == '__main__':
    unittest.main()
