"""A change that is written while its picture is still drawn: it waits for it, and nothing is lost when that picture fails."""
import io
import json
import sqlite3
import sys
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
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
        self.assertEqual((second['status'], second['family'], second['under']), ('done', first['id'], {'batch': first['id'], 'nth': 0, 'id': first['id']}))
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
        self.assertEqual((second['options']['previous'], second['under'], second['family']), (new['id'], {'batch': new['batch'], 'nth': new['nth'], 'id': new['id']}, new['family']))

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

    def test_what_stands_further_below_goes_along(self):
        base = self.made(prompt='一條街道')
        brother = self.lab.wait(self.lab.call('/api/again', {'id': base['id']})[1]['id'])
        first, second = self.failed(prompt='換成夏天', previous=brother['id'])
        third = self.lab.submit(prompt='貓戴帽子', previous=second)
        self.assertEqual(self.lab.wait(self.lab.call('/api/again', {'id': first})[1]['id'])['status'], 'done', 'the failed one has a brother now')
        self.assertEqual([self.lab.job(j)['under'] for j in (second, third)], [{'batch': first, 'nth': 0, 'id': first}] * 2)
        self.slow()
        self.running(prompt='a green teapot')
        self.assertEqual(self.lab.call(f'/api/jobs/{second}/skip', {})[0], 200)
        self.assertEqual([self.lab.job(j)['under'] for j in (second, third)], [{'batch': base['id'], 'nth': 1, 'id': brother['id']}] * 2)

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
        later, place = self.lab.submit(prompt='貓戴帽子', previous=second), {'batch': first, 'nth': 0}
        self.assertEqual([self.lab.job(j).get('under') for j in (second, later)], [{**place, 'id': new['id']}] * 2)
        # Taken out again, the first one is meant once more, also by what stands further below.
        self.assertEqual(self.lab.call('/api/unqueue', {'ids': [new['id']]})[0], 200)
        self.assertEqual([self.lab.job(j).get('under') for j in (second, later)], [{**place, 'id': first}] * 2)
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


    def purge(self, *ids):
        self.lab.call('/api/archive', {'ids': ids, 'archive': True})
        code, answer = self.lab.call('/api/trash/purge', {'mode': 'selected', 'ids': ids, 'revision': self.now()['trash_revision'], 'confirm': True})
        self.assertEqual((code, answer.get('changed')), (200, len(ids)), answer)

    def row(self, *words, **body):
        """The first of them is drawn, and each of the others waits for the one before it."""
        self.slow()
        jobs = [self.running(prompt=words[0], **body)]
        for text in words[1:]:
            jobs.append(self.lab.submit(prompt=text, previous=jobs[-1]))
        return jobs

    def test_what_was_taken_out_learns_that_the_first_one_was_drawn_anew(self):
        base = self.made(prompt='一條街道')
        first, second, third = self.row('換成夏天', '再加一隻貓', '貓戴帽子', previous=base['id'])
        fourth = self.lab.submit(prompt='貓戴眼鏡', previous=second)
        self.lab.call('/api/unqueue', {'ids': [second]})
        self.lab.call('/api/stop', {'key': first})
        self.lab.wait(first)
        self.fast()
        new = self.lab.wait(self.lab.call('/api/again', {'id': first, 'instead': True})[1]['id'])
        self.assertEqual([self.stuck(j)['ways'] for j in (third, fourth)], [['again', 'before']] * 2)
        self.assertEqual(self.lab.call(f'/api/jobs/{third}/skip', {})[0], 200)
        self.assertEqual(self.lab.wait(third)['status'], 'done', 'the picture before that one is there already')
        self.assertBeginsWith(self.lab.job(third), new['result']['url'])
        code, again = self.lab.call('/api/again', {'id': second, 'instead': True})
        self.assertEqual(code, 202, again)
        self.assertEqual([self.lab.wait(j)['status'] for j in (again['id'], fourth)], ['done'] * 2)
        self.assertBeginsWith(self.lab.job(again['id']), new['result']['url'])
        self.assertBeginsWith(self.lab.job(fourth), self.lab.job(again['id'])['result']['url'])
        self.assertEqual(self.lab.call('/api/again', {'id': first, 'instead': True})[0], 404, 'nobody needs the first one any more')
        self.assertEqual([j['id'] for j in self.group(new['id']) if j.get('batch') == new['batch']], [new['id']])

    def test_the_one_that_it_needs_is_deleted_for_good(self):
        first, second, third = self.row('一條街道', '再加一隻貓', '貓戴帽子')
        self.lab.call('/api/unqueue', {'ids': [second]})
        self.purge(second)
        self.assertEqual(self.stuck(third)['ways'], ['before'], 'its words are gone, but the picture that it would have begun with is still to come')
        code, job = self.lab.call(f'/api/jobs/{third}/skip', {})
        self.assertEqual((code, job['options']['needs'], 'before' in job['options']), (200, first, False), job)
        self.fast()
        self.assertEqual(self.lab.wait(third)['status'], 'done')
        self.assertBeginsWith(self.lab.job(third), self.lab.job(first)['result']['url'])

    def test_all_before_it_are_deleted_for_good(self):
        base = self.made(prompt='一條街道', seed=77)
        for apart in (False, True):  # At once, and one after the other.
            first, second, third = self.row('換成夏天', '再加一隻貓', '貓戴帽子', previous=base['id'])
            self.lab.call('/api/unqueue', {'ids': [second]})
            self.lab.call('/api/stop', {'key': first})
            self.lab.wait(first)
            for ids in ([second], [first]) if apart else ([first, second],):
                self.purge(*ids)
            self.assertEqual(self.stuck(third)['ways'], ['before'])
            self.fast()
            self.assertEqual(self.lab.call(f'/api/jobs/{third}/skip', {})[0], 200)
            third = self.lab.wait(third)
            self.assertEqual((third['status'], third['options']['previous'], third['family']), ('done', base['id'], base['family']))
            self.assertBeginsWith(third, base['result']['url'])
            self.assertIn(77, third['options']['base_seeds'])

    def test_nothing_is_left_to_begin_with(self):
        first, second = self.failed()
        third = self.lab.submit(prompt='貓戴帽子', previous=second)
        self.purge(first)
        self.assertEqual([self.stuck(j)['ways'] for j in (second, third)], [[], []])
        self.assertIn('永久刪除', self.lab.call(f'/api/jobs/{second}/skip', {})[1]['error'])
        self.assertIn('請先處理那一件', self.lab.call(f'/api/jobs/{third}/skip', {})[1]['error'])
        self.assertEqual(self.lab.call('/api/unqueue', {'ids': [second, third]})[0], 200)
        self.assertEqual(self.now()['line'], [])

    def test_pressed_more_than_once(self):
        base = self.made(prompt='一條街道')
        for _ in range(3):
            first, second = self.failed(prompt='換成夏天', previous=base['id'])
            self.stuck(second)
            self.fast()
            with ThreadPoolExecutor(3) as pool:
                said = list(pool.map(lambda _: self.lab.call(f'/api/jobs/{second}/skip', {}), range(3)))
            self.assertEqual(sorted(code for code, _ in said), [200, 409, 409], said)
            self.assertEqual(self.lab.wait(second)['status'], 'done')
            self.assertBeginsWith(self.lab.job(second), base['result']['url'])

    def test_several_that_were_taken_out_before_they_began(self):
        self.slow()
        self.running(prompt='a green teapot')
        first = self.lab.submit(prompt='三艘船', count=3, seed=50)
        second = self.lab.submit(prompt='改成晚上', previous=first)
        self.lab.call('/api/unqueue', {'ids': [first]})
        self.stuck(second)
        new = self.lab.call('/api/again', {'id': first, 'instead': True})[1]
        self.assertEqual([(job['id'], job['count']) for job in self.now()['line']], [(second, 1), (new['id'], 3)])
        self.fast()
        self.lab.wait(new['id'], ('running', 'done'))
        while not (now := self.now())['batch'] and now['active']:
            time.sleep(.01)
        self.assertEqual([now['batch'][k] for k in ('id', 'group', 'total')], [new['id'], first, 3])
        self.rest()
        self.assertEqual([(j['nth'], j['status'], j['options']['seed']) for j in self.group(new['id']) if j.get('batch') == first], [(n, 'done', 50 + n) for n in (2, 1, 0)])
        self.assertBeginsWith(self.lab.job(second), self.lab.job(new['id'])['result']['url'])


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

    def test_the_first_one_was_finished_while_the_workbench_was_closed(self):
        """Until that is known it counts as failed, and a person may already have it drawn anew."""
        self.lab.board.kill()
        until = time.monotonic() + 30
        while not list((self.lab.folder / 'comfy/output').glob(f'*{self.first}*')) and time.monotonic() < until:
            time.sleep(.05)
        time.sleep(.3)  # The file is written completely.
        self.lab.comfy.kill()
        self.lab.board.start()
        self.assertEqual(self.lab.job(self.first)['status'], 'failed')
        code, job = self.lab.call('/api/again', {'id': self.first, 'instead': True})
        self.assertEqual((code, job['id'], job['status']), (202, self.first, 'done'), job)
        now = self.lab.call('/api/jobs')[1]
        self.assertEqual((now['trash_count'], len(now['jobs'])), (0, 3), 'nothing is drawn a second time')
        self.lab.comfy.start()
        self.assertEqual(self.lab.wait(self.third)['status'], 'done')

    def all_ends(self):
        self.lab.board.kill()
        self.lab.comfy.kill()
        self.lab.comfy.start()
        self.lab.control(steps_delay=.15)
        self.lab.board.start()

    def test_the_first_one_did_not_survive(self):
        self.all_ends()  # Once it is drawn anew by itself, see noctq_underway.py.
        self.lab.wait(self.first, ('running',), where=lambda j: j['step'] >= 1)
        self.assertEqual({jid: job.get('needs') for jid, job in self.line().items()}, {self.second: self.first, self.third: self.second})
        self.all_ends()
        self.lab.wait(self.first, ('failed',), where=lambda j: '沒有留下' in j['error'])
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
