"""A change that is written while its picture is still drawn: it waits for it, and nothing is lost when that picture fails."""
import io
import json
import sqlite3
import sys
import tempfile
import time
import unittest
from contextlib import closing
from pathlib import Path

from PIL import Image, ImageChops

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_after as after
from lab import Environment, mask, picture, png
from test_brothers import Workbench

GREEN, BLUE = (30, 150, 60), (40, 60, 200)


class Waiting(Workbench):
    """What the tests below ask."""

    def slow(self, delay=.15):
        self.lab.control(steps_delay=delay)

    def fast(self):
        self.lab.control(steps_delay=.01)

    def running(self, **body):
        jid = self.lab.submit(**body)
        self.lab.wait(jid, ('running',), where=lambda j: j['step'] >= 1)
        return jid

    def item(self, jid):
        return next(job for job in self.now()['line'] if job['id'] == jid)

    def stuck(self, jid):
        until = time.monotonic() + 20
        while time.monotonic() < until:
            if self.item(jid).get('stuck'):
                return self.item(jid)
            time.sleep(.05)
        self.fail('it still moves: ' + json.dumps(self.now()['line']))

    def image(self, url):
        code, data = self.lab.call(url, raw=True)
        self.assertEqual(code, 200, url)
        with Image.open(io.BytesIO(data)) as image:
            return image.convert('RGB')

    def assertBeginsWith(self, job, url):
        """The picture that this job was drawn from is that one."""
        mine, other = self.image(job['reference_url']), self.image(url)
        self.assertEqual(mine.size, other.size)
        self.assertLess(max(high for _, high in ImageChops.difference(mine, other).getextrema()), 5)

    def failed(self, **body):
        """A picture that fails, and one that waits for it."""
        self.slow()
        first = self.running(**body)
        second = self.lab.submit(prompt='再加一隻貓', previous=first)
        self.lab.call('/api/stop', {'key': first})
        self.assertEqual(self.lab.wait(first)['status'], 'failed')
        return first, second


class TheFirstOneArrives(Waiting):
    def test_the_second_change_starts_from_the_first(self):
        base = self.made(prompt='一條街道', seed=900)
        self.slow()
        first = self.running(prompt='換成夏天', previous=base['id'], seed=41)
        second = self.lab.submit(prompt='再加一隻貓', previous=first, seed=41)
        third = self.lab.submit(prompt='貓換成 pic2 的顏色', previous=second, helpers=[{'upload': png(picture((300, 200), GREEN)), 'role': '顏色'}], count=2)
        waits = [self.lab.job(j) for j in (second, third)]
        self.assertEqual([(j['status'], j['stage'], j['options']['needs'], 'reference_url' in j, j['family']) for j in waits],
                         [('waiting', '排隊中', first, False, base['family']), ('waiting', '排隊中', second, False, base['family'])])
        self.assertEqual(self.now()['line'], [{'id': second, 'text': '再加一隻貓', 'count': 1, 'needs': first}, {'id': third, 'text': '貓換成 pic2 的顏色', 'count': 2, 'needs': second}])
        self.assertEqual([(h['pic'], h['role']) for h in waits[1]['helpers']], [(2, '顏色')])
        self.fast()
        self.rest()
        first, second, third = (self.lab.job(j) for j in (first, second, third))
        self.assertEqual([j['status'] for j in (first, second, third)], ['done'] * 3)
        self.assertBeginsWith(second, first['result']['url'])
        self.assertBeginsWith(third, second['result']['url'])
        self.assertEqual([(j['options']['previous'], 'needs' in j['options'], 'line' in j['options']) for j in (second, third)], [(first['id'], False, False), (second['id'], False, False)])
        self.assertEqual((first['options']['seed'], second['options']['asked_seed'], second['options']['seed']), (41, 41, 42), 'it never begins with the noise of its picture')
        self.assertIn(900, second['options']['base_seeds'])
        both = [j for j in self.group(third['id']) if j.get('batch') == third['id']]
        self.assertEqual([(j['status'], j['options']['helper_size'], len(j['helpers'])) for j in both], [('done', 'original', 1)] * 2)
        self.assertBeginsWith(both[0], second['result']['url'])

    def test_a_change_of_a_new_picture_that_is_still_drawn(self):
        self.slow()
        first = self.running(count=2)
        second = self.lab.submit(prompt='改成晚上', previous=first)
        self.fast()
        self.rest()
        first, second = self.lab.job(first), self.lab.job(second)
        self.assertEqual((second['status'], second['family'], second['under']), ('done', first['id'], {'batch': first['id'], 'nth': 0}))
        self.assertBeginsWith(second, first['result']['url'])

    def test_its_picture_can_be_deleted_meanwhile(self):
        self.slow(.05)
        first = self.running()
        other = self.lab.submit(prompt='a green teapot')
        second = self.lab.submit(prompt='改成晚上', previous=first)
        self.lab.wait(first)
        self.slow()
        self.lab.wait(other, ('running',))
        self.assertEqual([self.item(second).get('needs'), 'reference_url' in self.lab.job(second)], [None, True], 'it has its own copy already')
        self.lab.call('/api/archive', {'ids': [first], 'archive': True})
        self.assertEqual(self.lab.call('/api/trash/purge', {'mode': 'selected', 'ids': [first], 'revision': self.now()['trash_revision'], 'confirm': True})[0], 200)
        self.fast()
        self.assertEqual(self.lab.wait(second)['status'], 'done')

    def test_what_needs_the_picture_to_be_there(self):
        self.slow()
        first = self.running()
        code, answer = self.lab.call('/api/jobs', {'prompt': 'x', 'previous': first, 'region_mask': mask((1920, 1080), (300, 200, 800, 600))})
        self.assertEqual((code, '圈選' in answer['error']), (400, True), answer)
        self.assertEqual(self.lab.call('/api/jobs', {'prompt': 'x', 'previous': 'f' * 32})[0], 400)
        self.assertEqual(self.now()['line'], [])
        self.fast()

    def test_a_wider_picture_and_a_cut_out_can_wait_too(self):
        self.slow()
        first = self.running()
        wide, cut = self.lab.submit(prompt='', previous=first, extend='9:16'), self.lab.submit(prompt='', previous=first, backdrop='none')
        self.fast()
        self.assertEqual([self.lab.wait(j)['status'] for j in (wide, cut)], ['done'] * 2)

    def test_one_that_was_drawn_again_by_itself_is_not_pushed_away(self):
        warn, fine = ('{"points": [{"want": "一隻貓", "seen": "沒有看到", "verdict": "%s"}]}' % v for v in ('no', 'yes'))
        self.lab.control(seen=[warn, fine])
        first = self.made(prompt='窗邊的一隻貓', follow='builtin', redraw=True)
        until = time.monotonic() + 20
        self.slow()
        while not (again := self.now()['redrawing']) and time.monotonic() < until:
            time.sleep(.02)
        self.assertTrue(again, 'it is drawn once more')
        second = self.lab.submit(prompt='改成晚上', previous=again)
        self.assertIsNone(self.now()['redrawing'], 'somebody wants it now')
        other = self.lab.submit(prompt='a green teapot')
        self.fast()
        self.assertEqual([self.lab.wait(j)['status'] for j in (again, second, other)], ['done'] * 3)
        self.assertEqual(self.lab.job(second)['family'], first['id'])


class TheFirstOneFails(Waiting):
    def test_drawn_anew_at_its_place(self):
        first, second = self.failed(prompt='一條街道')
        third = self.lab.submit(prompt='貓戴帽子', previous=second)
        self.assertEqual(self.stuck(second), {'id': second, 'text': '再加一隻貓', 'count': 1, 'needs': first, 'stuck': True, 'ways': ['again']})
        self.assertEqual(self.item(third)['ways'], [], 'only the one behind the failed picture has something to decide')
        self.assertEqual([self.lab.job(j)['stage'] for j in (second, third)], [after.FAILED] * 2)
        other = self.made(prompt='a green teapot')
        self.assertEqual((other['status'], len(self.now()['line'])), ('done', 2), 'and nobody else has to wait')
        code, new = self.lab.call('/api/again', {'id': first, 'instead': True})
        self.assertEqual(code, 202, new)
        self.assertEqual([job.get('stuck') for job in self.now()['line']], [None] * len(self.now()['line']))
        self.rest()
        new, second, third = (self.lab.job(j) for j in (new['id'], second, third))
        self.assertEqual([j['status'] for j in (new, second, third)], ['done'] * 3)
        self.assertBeginsWith(second, new['result']['url'])
        self.assertEqual((second['options']['previous'], second['under'], second['family']), (new['id'], {'batch': new['batch'], 'nth': new['nth']}, new['family']))

    def test_from_the_picture_before_it(self):
        base = self.made(prompt='一條街道', seed=77)
        first, second = self.failed(prompt='換成夏天', previous=base['id'])
        self.assertEqual(self.stuck(second)['ways'], ['again', 'before'])
        code, job = self.lab.call(f'/api/jobs/{second}/skip', {})
        self.assertEqual((code, job['id'], 'needs' in job['options']), (200, second, False), job)
        second = self.lab.wait(second)
        self.assertEqual((second['status'], second['options']['previous'], second['family']), ('done', base['id'], base['family']))
        self.assertBeginsWith(second, base['result']['url'])
        self.assertIn(77, second['options']['base_seeds'])
        self.assertEqual(self.lab.job(first)['status'], 'failed', 'the other one stays as it is')
        self.assertEqual(self.lab.call(f"/api/jobs/{second['id']}/skip", {})[0], 409)

    def test_from_a_file_that_the_failed_one_began_with(self):
        first, second = self.failed(prompt='換成夏天', upload=png(picture((800, 600), BLUE)))
        self.assertEqual(self.lab.call(f'/api/jobs/{second}/skip', {})[0], 200)
        second = self.lab.wait(second)
        self.assertEqual((second['status'], second['options']['previous'], second['family']), ('done', None, self.lab.job(first)['family']))
        self.assertBeginsWith(second, self.lab.job(first)['reference_url'])

    def test_there_is_no_picture_before_it(self):
        first, second = self.failed()
        code, answer = self.lab.call(f'/api/jobs/{second}/skip', {})
        self.assertEqual((code, '再前面沒有圖' in answer['error']), (400, True))
        self.assertEqual(self.lab.call('/api/unqueue', {'ids': [second]})[0], 200)
        self.assertEqual(self.now()['line'], [])

    def test_it_failed_before_the_words_were_sent(self):
        """The page of the person did not know it yet. The words are kept in the same way."""
        self.lab.control(trip=1)
        first = self.lab.submit()
        self.assertEqual(self.lab.wait(first)['status'], 'failed')
        second = self.lab.submit(prompt='再加一隻貓', previous=first)
        self.assertEqual(self.stuck(second)['ways'], ['again'])
        self.assertEqual(self.lab.call('/api/again', {'id': first, 'instead': True})[0], 202)
        self.assertEqual(self.lab.wait(second)['status'], 'done')

    def test_the_style_goes_with_the_picture(self):
        ink = {'name': '水墨畫', 'text': '傳統水墨畫。'}
        base = self.made(prompt='一條街道', style={'name': '水彩', 'text': '透明水彩畫。'})
        first, second = self.failed(prompt='換成夏天', previous=base['id'], style=ink)
        self.assertEqual(self.lab.job(second)['options']['wears'], ink)
        self.assertEqual(self.lab.call(f'/api/jobs/{second}/skip', {})[0], 200)
        self.assertEqual(self.lab.wait(second)['options']['wears']['name'], '水彩')

    def test_it_was_taken_out_of_the_line(self):
        base = self.made(prompt='一條街道')
        self.slow()
        self.running(prompt='a green teapot')
        first = self.lab.submit(prompt='換成夏天', previous=base['id'])
        second, other = self.lab.submit(prompt='再加一隻貓', previous=first), self.lab.submit(prompt='改成晚上', previous=first)
        self.assertEqual(self.lab.call('/api/unqueue', {'ids': [first]})[0], 200)
        self.assertEqual([self.stuck(j)['ways'] for j in (second, other)], [['again', 'before']] * 2)
        self.assertEqual(self.lab.call(f'/api/jobs/{other}/skip', {})[0], 200, 'each one goes its own way')
        code, new = self.lab.call('/api/again', {'id': first, 'instead': True})
        self.assertEqual((code, new['status']), (202, 'waiting'), new)
        # Taken out again, the first one is meant once more.
        self.assertEqual(self.lab.call('/api/unqueue', {'ids': [new['id']]})[0], 200)
        self.assertEqual((self.stuck(second)['needs'], self.lab.job(second)['options']['previous'], self.lab.job(first)['status']), (first, first, 'failed'))
        new = self.lab.call('/api/again', {'id': first, 'instead': True})[1]
        self.fast()
        self.assertEqual([self.lab.wait(j)['status'] for j in (new['id'], second, other)], ['done'] * 3)
        self.assertBeginsWith(self.lab.job(second), self.lab.job(new['id'])['result']['url'])
        self.assertBeginsWith(self.lab.job(other), base['result']['url'])

    def test_a_row_of_them_taken_apart(self):
        """The failed one never had a picture itself, because it waited too."""
        base = self.made(prompt='一條街道')
        self.slow()
        first = self.running(prompt='換成夏天', previous=base['id'])
        second = self.lab.submit(prompt='再加一隻貓', previous=first)
        third = self.lab.submit(prompt='貓戴帽子', previous=second)
        self.lab.call('/api/unqueue', {'ids': [second]})
        self.assertEqual(self.stuck(third)['ways'], ['again', 'before'])
        self.assertEqual(self.lab.call(f'/api/jobs/{third}/skip', {})[0], 200)
        self.assertEqual((self.item(third)['needs'], 'stuck' in self.item(third)), (first, False), 'it waits for the one before that now')
        code, more = self.lab.call('/api/again', {'id': second})
        self.assertEqual(code, 404, 'what is in the trash and nobody needs stays there')
        self.fast()
        self.assertEqual(self.lab.wait(third)['status'], 'done')
        self.assertBeginsWith(self.lab.job(third), self.lab.job(first)['result']['url'])


class AfterARestart(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True))
        self.lab = Environment(folder)
        self.addCleanup(self.lab.stop)
        self.lab.start()
        self.lab.control(steps_delay=.15)
        self.first = self.lab.submit()
        self.lab.wait(self.first, ('running',), where=lambda j: j['step'] >= 1)
        self.second = self.lab.submit(prompt='換成夏天', previous=self.first)
        self.third = self.lab.submit(prompt='再加一隻貓', previous=self.second)

    def line(self):
        return {job['id']: job for job in self.lab.call('/api/jobs')[1]['line']}

    def test_the_line_is_complete(self):
        self.lab.board.kill()
        self.lab.board.start()
        self.assertEqual({jid: (job['needs'], job.get('stuck')) for jid, job in self.line().items()}, {self.second: (self.first, None), self.third: (self.second, None)})
        self.lab.control(steps_delay=.01)
        self.assertEqual(self.lab.wait(self.third)['status'], 'done')
        self.assertTrue(self.lab.job(self.first)['result']['recovered'])
        self.assertEqual([self.lab.job(j)['options']['previous'] for j in (self.second, self.third)], [self.first, self.second])

    def test_the_first_one_did_not_survive(self):
        self.lab.board.kill()
        self.lab.comfy.kill()
        self.lab.comfy.start()
        self.lab.board.start()
        self.assertEqual(self.lab.wait(self.first)['status'], 'failed')
        until = time.monotonic() + 15
        while not self.line()[self.second].get('stuck') and time.monotonic() < until:
            time.sleep(.05)
        self.assertEqual([self.line()[j].get('ways') for j in (self.second, self.third)], [['again'], []])
        self.lab.board.kill()  # Also what is stuck survives the next one.
        self.lab.board.start()
        self.assertEqual([self.line()[j].get('ways') for j in (self.second, self.third)], [['again'], []])
        self.assertEqual(self.lab.call('/api/again', {'id': self.first, 'instead': True})[0], 202)
        self.assertEqual(self.lab.wait(self.third)['status'], 'done')
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM jobs WHERE options LIKE '%\"needs\"%'").fetchone()[0], 0)


if __name__ == '__main__':
    unittest.main()
