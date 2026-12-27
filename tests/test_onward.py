"""Changes that add up: one that waits for the picture before it, a series that goes on after a failure, a card without room, and a flat circle."""
import io
import os
import sys
import tempfile
import time
import unittest
from contextlib import contextmanager
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_gpu as gpu
import noctq_large_region as region
import noctq_onward as onward
import noctq_stop
from lab import Environment, mask, picture, png
from noctq_lease import notify


class Source(unittest.TestCase):
    def of(self, first, done, **after):
        return onward.source(first, lambda jid: {'after': after[jid]} if jid in after else {}, lambda jid: jid if jid in done else None)

    def test_the_newest_picture_on_the_way_back_counts(self):
        self.assertEqual(self.of('b', {'a', 'b'}, b='a'), ('b', False))
        self.assertEqual(self.of('b', {'a'}, b='a'), ('a', True))
        self.assertEqual(self.of('c', {'a'}, c='b', b='a'), ('a', True))
        self.assertEqual(self.of('b', set(), b='a'), (None, True))
        self.assertEqual(self.of('b', set(), b='a', a='b'), (None, True))

    def test_the_style_of_the_picture_goes_along(self):
        ink, clay = {'name': 'ink', 'text': 'ink lines'}, {'name': 'clay', 'text': 'clay'}
        for said, given, look, plain, wanted in (
                ('none was sent', {}, ink, False, {'style': ink, 'kept': True}),
                ('the kept one is another by now', {'style': clay, 'kept': True}, ink, False, {'style': ink, 'kept': True}),
                ('it was taken off by the change before', {'style': clay, 'kept': True}, None, False, {'wears': None}),
                ('this change takes it off', {}, ink, True, {'wears': None}),
                ('this change chose one', {'style': clay}, ink, False, {'style': clay}),
                ('nothing is drawn by words', {'refine': True}, ink, False, {'refine': True, 'wears': ink})):
            with self.subTest(said):
                opts = dict(given)
                onward.look_after(opts, 'x', look, plain)
                self.assertEqual(opts, wanted)


class FlatCircle(unittest.TestCase):
    def test_only_a_crop_that_the_model_cannot_take_grows(self):
        size = (2000, 1500)
        for box in ((0, 0, 400, 160), (100, 100, 900, 900), (0, 0, 128, 128), (0, 0, 400, 1000)):
            self.assertEqual(region.widened(box, size), box)
        for box in ((0, 700, 2000, 890), (900, 0, 1100, 1500), (10, 10, 60, 60), (1990, 1490, 2000, 1500), (0, 0, 2000, 181)):
            left, top, right, bottom = grown = region.widened(box, size)
            region.check_roi(grown)
            self.assertTrue(0 <= left <= box[0] and 0 <= top <= box[1] and box[2] <= right <= 2000 and box[3] <= bottom <= 1500, grown)


class NoRoomOnTheCard(unittest.TestCase):
    def test_a_picture_waits_and_other_work_does_not(self):
        used, told = [20000, 20000, 20000, 900], []

        def admit(*_, **__):
            now = used.pop(0)
            if now > 6000:
                raise gpu.NoRoom('full', now, 6000)
            return now

        @contextmanager
        def hold(*_, **__):
            yield mock.Mock(warm=False)
        with mock.patch.object(gpu.LEASE, 'hold', hold), mock.patch.multiple(gpu, admit_gpu=admit, release_memory=lambda api: None, used_vram_mib=lambda quiet=False: 900):
            with self.assertRaises(gpu.NoRoom), gpu.image_slot(None):
                pass
            tell, now = notify.set(told.append), noctq_stop.current.set(noctq_stop.Generation('a' * 32))
            try:
                with self.assertRaises(gpu.NoRoom), gpu.image_slot(None, 'look'):
                    pass
                with gpu.image_slot(None) as (_, baseline):
                    self.assertEqual(baseline, 900)
                self.assertEqual(told, ['別的程式佔用 19.5 GB 顯存，空出來就開始'])
                used[:] = [20000]
                noctq_stop.current.get().request()
                with self.assertRaises(noctq_stop.Stopped), gpu.image_slot(None):
                    pass
            finally:
                notify.reset(tell)
                noctq_stop.current.reset(now)


class BusyComfyUI(unittest.TestCase):
    def test_the_line_waits_and_says_why(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            lab = Environment(folder)
            self.addCleanup(lab.stop)
            lab.start()
            lab.control(steps_delay=.1)
            first, *others = [lab.submit(prompt=f'picture {n}') for n in range(4)]
            lab.wait(first, ('running',), where=lambda j: j['step'] >= 1)
            lab.control(others=True, steps_delay=.01)  # Somebody runs a graph on the page of ComfyUI.
            self.assertEqual(lab.wait(first)['status'], 'done')
            waiting = lab.wait(others[0], ('running', 'failed'), where=lambda j: '別的工作' in j['stage'])
            self.assertEqual((waiting['stage'], [s['note'] for s in waiting['way']['seen'] if s.get('note')]), ('等待顯卡：' + gpu.OUTSIDE, [gpu.OUTSIDE]))
            time.sleep(2)
            now = lab.call('/api/jobs')[1]
            self.assertEqual((now['active'], [j['id'] for j in now['line']]), (others[0], others[1:]), 'the others stay in the line')
            # It holds up no update. The picture waits again after the start.
            health = lab.call('/health')[1]
            self.assertEqual((health['busy'], health['working']), (False, False))
            if os.name == 'nt':
                import _winapi as win
                win.CreateEventW(0, True, False, health['maintenance'] + '-busy')  # Somebody waits for the answer, as Restart-NoctQ.ps1 does.
                win.SetEvent(win.OpenEventW(2, False, health['maintenance']))
                self.assertEqual(lab.board.process.wait(20), 0)
            lab.board.kill()
            lab.board.start()
            waiting = lab.wait(others[0], ('running', 'failed'), where=lambda j: '別的工作' in j['stage'])
            self.assertEqual((waiting['status'], [j['id'] for j in lab.call('/api/jobs')[1]['line']]), ('running', others[1:]))
            self.assertEqual(lab.call('/api/stop', {'key': others[0]})[0], 202)
            self.assertEqual(lab.wait(others[0], ('failed',))['stage'], '已停止')
            lab.wait(others[1], ('running',), where=lambda j: '別的工作' in j['stage'])
            lab.control(others=False)
            self.assertEqual([lab.wait(j)['status'] for j in others[1:]], ['done', 'done'])


class Waiting(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name, 'main', Path(cls.temporary.name) / 'lease').start()

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def setUp(self):
        self.main.control(mode='ok', steps_delay=.01)

    def done(self, jid):
        return self.main.wait(jid)

    def send(self, prompt, **more):
        code, job = self.main.call('/api/jobs', {'prompt': prompt, **more})
        self.assertEqual(code, 202, job)
        return job['id']

    def pixels(self, url):
        return Image.open(io.BytesIO(self.main.call(url, raw=True)[1])).convert('RGB')

    def test_the_second_change_begins_with_the_picture_of_the_first(self):
        first = self.done(self.send('a red fox'))
        self.main.control(steps_delay=.15)
        blue = self.send('make it blue', previous=first['id'], style={'name': '水墨', 'text': 'ink wash'})
        hat = self.send('a hat', previous=first['id'], after=blue)
        self.main.control(steps_delay=.01)
        blue, hat = self.done(blue), self.done(hat)
        self.assertEqual((hat['options']['previous'], hat['options']['after'], hat['options'].get('notes')), (blue['id'], blue['id'], None))
        self.assertEqual((hat['options']['style']['name'], hat['options']['kept']), ('水墨', True))
        self.assertEqual(hat['family'], first['family'])
        self.assertEqual(self.pixels(hat['reference_url']).tobytes(), self.pixels(blue['result']['url']).tobytes())
        again = self.main.call('/api/again', {'id': hat['id']})[1]
        self.assertNotIn('after', self.done(again['id'])['options'])

    def test_a_photo_joins_the_family_of_the_change_before(self):
        self.main.control(steps_delay=.15)
        one = self.send('blue', upload=png(picture()))
        two = self.send('a hat', reference_from=one, after=one)
        self.main.control(steps_delay=.01)
        one, two = self.done(one), self.done(two)
        self.assertEqual((two['options']['previous'], two['family']), (one['id'], one['family']))

    def test_a_change_that_failed_is_left_out(self):
        first = self.done(self.send('a red fox'))
        self.main.control(steps_delay=.15, mode='oom once')
        blue = self.send('make it blue', previous=first['id'])
        hat = self.send('a hat', previous=first['id'], after=blue)
        self.assertEqual(self.done(blue)['status'], 'failed')
        hat = self.done(hat)
        self.assertEqual((hat['options']['previous'], hat['options']['notes']), (first['id'], [onward.SKIPPED]))

    def test_it_goes_on_with_the_newest_of_a_series_and_a_circle_fits(self):
        size = (1200, 800)
        first = self.done(self.send('a red fox', upload=png(picture(size))))
        self.main.control(steps_delay=.1)
        many = self.send('make it blue', previous=first['id'], count=3)
        flat = mask(first['result']['size'], (100, 300, first['result']['size'][0] - 100, 330))
        hat = self.send('a hat', previous=first['id'], after=many, region_mask=flat)
        self.main.control(steps_delay=.01)
        hat = self.done(hat)
        self.assertEqual(hat['status'], 'done', hat['error'])
        series = self.main.call('/api/jobs')[1]['jobs'][1:4]
        self.assertEqual([j['options'].get('series') for j in series], [many, many, None])
        self.assertEqual((hat['options']['previous'], hat['options'].get('notes')), (series[0]['id'], None))

    def test_a_series_goes_on_after_one_failure(self):
        self.main.control(steps_delay=.15)
        first = self.send('a red fox', count=4)
        self.main.wait(first, ('running',), where=lambda j: j['step'] >= 1)
        self.main.control(mode='oom once', steps_delay=.01)
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline and not (now := self.main.call('/api/jobs')[1])['last_batch']:
            time.sleep(.05)
        last = now['last_batch']
        self.assertEqual((last['total'], len(last['ids']), last['done'], last['failed']), (4, 4, 3, 1), last)
        self.assertIn('顯存不足', last['reason'])

    def test_a_flat_circle_on_a_large_picture_is_drawn(self):
        size = (2000, 1500)
        job = self.done(self.send('a stripe', upload=png(picture(size)), region_mask=mask(size, (50, 700, 1950, 720))))
        self.assertEqual(job['status'], 'done', job['error'])


if __name__ == '__main__':
    unittest.main()
