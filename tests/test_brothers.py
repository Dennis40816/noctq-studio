"""Pictures of one sentence belong together from the first second, and nothing that is done with one of them breaks that."""
import datetime
import json
import sqlite3
import sys
import tempfile
import time
import unittest
import uuid
from contextlib import closing
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_brothers as brothers
import noctq_family as family
from lab import Environment, picture, png
from test_folders import fill


class Workbench(unittest.TestCase):
    """One for all tests of a class."""

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.lab = Environment(cls.temporary.name, together=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.lab.stop()
        cls.temporary.cleanup()

    def setUp(self):
        self.lab.control(mode='ok', writer='', trip=0, leaves=0)
        self.addCleanup(self.rest)

    def rest(self):
        self.lab.control(steps_delay=.01)
        until = time.monotonic() + 40
        while time.monotonic() < until:
            now = self.now()
            if not now['active'] and not now['line']:
                return
            time.sleep(.05)
        self.fail('it did not end')

    def now(self, **headers):
        return self.lab.call('/api/jobs', headers={f'X-NoctQ-{k}': v for k, v in headers.items()})[1]

    def made(self, **body):
        return self.lab.wait(self.lab.submit(**body))

    def again(self, jid, **more):
        code, job = self.lab.call('/api/again', {'id': jid, **more})
        self.assertEqual(code, 202, job)
        return self.lab.wait(job['id'])

    def group(self, jid):
        """Every picture that belongs to this one, by its place in the row or as a version."""
        return self.lab.call('/api/families/' + self.lab.job(jid)['family'])[1]['jobs']

    def places(self, jid):
        """[(id, place)] of the brothers of this one, in their order."""
        batch = self.lab.job(jid)['batch']
        return sorted(((j['id'], j['nth']) for j in self.group(jid) if j.get('batch') == batch), key=lambda one: one[1])


class Marks(Workbench):
    def test_new_pictures_drawn_at_once_are_one_group_from_the_first_second(self):
        self.lab.control(steps_delay=.05)
        first = self.lab.submit(count=4)
        job = self.lab.job(first)
        self.assertEqual((job['batch'], job['nth'], job['family']), (first, 0, first))
        self.lab.control(steps_delay=.01)
        self.rest()
        now = self.now()
        drawn = now['jobs'][:4]
        self.assertEqual([(j['batch'], j['nth'], j['family'], j['status']) for j in drawn], [(first, n, first, 'done') for n in (3, 2, 1, 0)])
        self.assertEqual(now['families'][first], 4)
        covers = now['covers'][f'{first}/']  # What its tile shows: the four of them, in the order of their places.
        self.assertEqual([(c['nth'], sorted(c)) for c in covers], [(n, ['created', 'id', 'nth', 'result']) for n in (3, 2, 1, 0)])
        self.assertTrue(all(c['result']['thumb_url'] for c in covers))
        self.assertFalse([j for j in drawn if {'batch', 'nth', 'picked'} & set(j['options'])], 'they are no options, which one more picture would copy')
        one = self.made(prompt='a green teapot')
        self.assertFalse({'batch', 'nth', 'picked', 'under'} & set(one), 'a single picture has no marks')
        self.assertEqual(one['family'], one['id'])

    def test_words_of_their_own_and_the_line_change_nothing_about_that(self):
        self.lab.control(steps_delay=.05, writer='第<number>種畫面：碗放在木桌上，熱氣往上飄，旁邊有一雙筷子和一杯茶，光線從側面照來，背景是安靜的小店，主要顏色是褐色和米色。')
        self.lab.submit(prompt='先畫的')
        first = self.lab.submit(prompt='一碗蕎麥麵', expand=True, vary=True, count=3)
        self.assertEqual([self.lab.job(first).get(k) for k in ('status', 'batch', 'nth')], ['waiting', first, 0], 'also while it waits')
        self.lab.control(steps_delay=.01)
        self.rest()
        self.assertEqual([n for _, n in self.places(first)], [0, 1, 2])
        self.assertEqual(len({j['prompt'] for j in self.group(first)}), 3)

    def test_a_batch_that_an_older_release_put_into_the_line(self):
        self.lab.control(steps_delay=.05)
        self.lab.submit()
        first = self.lab.submit(prompt='three boats', count=2)
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, c:
            c.execute('UPDATE jobs SET batch=NULL, nth=NULL WHERE id=?', (first,))
        self.lab.control(steps_delay=.01)
        self.rest()
        self.assertEqual([n for _, n in self.places(first)], [0, 1])

    def test_one_more_picture_stands_behind_all_others(self):
        one = self.made()
        two = self.again(one['id'])
        self.assertEqual(self.places(one['id']), [(one['id'], 0), (two['id'], 1)], 'both of them know it now')
        three = self.again(two['id'])
        self.lab.call('/api/archive', {'ids': [three['id']], 'archive': True})
        four = self.again(one['id'])
        self.assertEqual((four['batch'], four['nth']), (one['id'], 3), 'the one in the trash keeps its place')
        self.lab.call('/api/archive', {'ids': [three['id']], 'archive': False})
        self.assertEqual(self.places(one['id']), [(j['id'], n) for n, j in enumerate((one, two, three, four))])

    def test_one_more_while_the_others_are_still_drawn(self):
        self.lab.control(steps_delay=.05)
        first = self.lab.submit(count=3)
        self.lab.wait(first)
        more = self.lab.call('/api/again', {'id': first})[1]
        self.assertEqual(more['status'], 'waiting')
        self.lab.control(steps_delay=.01)
        self.rest()
        self.assertEqual([n for _, n in self.places(first)], [0, 1, 2, 3], 'no place has two pictures')

    def test_a_change_is_a_version_and_no_brother(self):
        first = self.lab.submit(count=2)
        self.rest()
        second = next(j for j, n in self.places(first) if n)
        night = self.made(prompt='at night', previous=second)
        self.assertEqual((night.get('batch'), night['under'], night['family']), (None, {'batch': first, 'nth': 1, 'id': second}, first))
        hat = self.made(prompt='with a hat', previous=night['id'])
        self.assertEqual(hat['under'], night['under'], 'a version of a version stands below the same brother')
        other = self.made(prompt='with a scarf', reference_from=hat['id'])
        self.assertEqual(other['under'], night['under'], 'and so does another change of the same picture')
        # Three changes of one picture are brothers below it.
        snow = self.lab.submit(prompt='in the snow', previous=night['id'], count=2)
        self.rest()
        for j in self.group(first):
            if j.get('batch') == snow:
                self.assertEqual((j['under'], j['options']['previous']), (night['under'], night['id']))
        rain = self.made(prompt='in the rain', previous=snow)
        self.assertEqual(rain['under'], {'batch': snow, 'nth': 0, 'id': snow}, 'the nearest one counts')
        # The brother is deleted for good. What was made from it still knows its place, and so does the next one.
        self.lab.call('/api/archive', {'ids': [second, night['id']], 'archive': True})
        self.lab.call('/api/trash/purge', {'mode': 'all', 'revision': self.now()['trash_revision'], 'confirm': True})
        self.assertEqual(self.lab.job(hat['id'])['under'], night['under'])
        self.assertEqual(self.again(hat['id'])['under'], night['under'])
        self.assertEqual(self.made(prompt='with gloves', reference_from=hat['id'])['under'], night['under'])
        self.assertEqual(self.made(prompt='with boots', previous=hat['id'])['under'], {'batch': hat['id'], 'nth': 0, 'id': hat['id']}, 'it got a brother a moment ago')

    def test_what_was_made_from_a_picture_learns_of_its_first_brother(self):
        one = self.made()
        night = self.made(prompt='at night', previous=one['id'])
        hat = self.made(prompt='with a hat', previous=night['id'])
        self.assertEqual([j.get('under') for j in (one, night, hat)], [None] * 3)
        two = self.again(one['id'])
        self.assertEqual([self.lab.job(j['id']).get('under') for j in (one, night, hat, two)], [None, *[{'batch': one['id'], 'nth': 0, 'id': one['id']}] * 2, None])

    def test_a_version_that_is_still_being_made_learns_it_too(self):
        """Its options are in memory meanwhile, and are written into the row when its words are there, and when they are sent."""
        one = self.made()
        self.lab.control(steps_delay=.05)
        written = self.lab.submit(prompt='at night', previous=one['id'], expand=True)
        self.lab.wait(written, ('running',), where=lambda j: '補寫' in j['stage'])
        self.lab.call('/api/again', {'id': one['id']})
        under = {'batch': one['id'], 'nth': 0, 'id': one['id']}
        self.assertEqual((self.lab.job(written)['under'], 'expanded' in self.lab.job(written)['options']), (under, False), 'the row knows it before the words are there')
        self.lab.control(steps_delay=.01)
        self.rest()
        self.assertEqual((self.lab.job(written)['status'], self.lab.job(written).get('under'), 'expanded' in self.lab.job(written)['options']), ('done', under, True))
        # The last one of a batch, after its picture is gone for good.
        two = self.made(prompt='two foxes')
        self.lab.control(steps_delay=.05)
        three = self.lab.submit(prompt='in the snow', previous=two['id'], count=2)
        self.lab.wait(three, ('running',), where=lambda j: j['step'] >= 1)
        self.lab.call('/api/again', {'id': two['id']})
        self.lab.call('/api/archive', {'ids': [two['id']], 'archive': True})
        self.lab.call('/api/trash/purge', {'mode': 'all', 'revision': self.now()['trash_revision'], 'confirm': True})
        self.lab.control(steps_delay=.01)
        self.rest()
        self.assertEqual([j.get('under') for j in self.group(three) if j.get('batch') == three], [{'batch': two['id'], 'nth': 0, 'id': two['id']}] * 2)

    def test_a_picture_of_another_group_brings_nobody_in(self):
        """A dress that was borrowed from a picture ties nothing together, else one photo of a dress would make one group of half the library."""
        a, b = uuid.uuid4().hex, uuid.uuid4().hex
        self.assertEqual(family.links({'previous': a, 'helpers': [{'file': 'x.png', 'job': b, 'role': 'dress'}]}), [a])
        self.assertEqual(family.links({'helpers': [{'job': b}]}), [])
        first = self.lab.submit(count=2)
        self.rest()
        fox, tea = self.made(prompt='a fox'), self.made(prompt='a green teapot')
        night = self.made(prompt='at night', previous=fox['id'])
        self.assertEqual(({j['family'] for j in (fox, night)}, tea['family'], self.lab.job(first)['family']), ({fox['id']}, tea['id'], first))
        self.assertNotIn('batch', night)

    def test_every_kind_of_picture(self):
        """A change of a file, a part of a picture and a style with pictures all go the same way."""
        style = {'name': '厚塗', 'text': '厚塗的插畫'}
        for body in ({'prompt': 'make it blue', 'upload': png(picture())}, {'prompt': '一座風車', 'style': style, 'style_pictures': [png(picture())]}):
            first = self.lab.submit(count=2, **body)
            self.rest()
            self.assertEqual([(j['nth'], j['batch']) for j in self.group(first)], [(1, first), (0, first)])

    def test_a_group_in_a_folder(self):
        first = self.lab.submit(count=3)
        self.rest()
        ids = [jid for jid, _ in self.places(first)]
        made = self.lab.call('/api/folders', {'name': '狐狸', 'ids': ids})[1]['id']
        self.assertEqual([(j['nth'], j['folder']) for j in self.now(Folders=made)['held'][made]['jobs']], [(2, made), (1, made), (0, made)])
        # One more picture is new work, so it stands among the finished ones. The page hears of the others all the same.
        more = self.again(ids[1])
        now = self.now()
        self.assertEqual((more['nth'], 'folder' in more, now['spread'][first]), (3, False, {made: 3, '': 1}))
        self.assertEqual([(j['id'], j['folder']) for j in now['brothers']], [(jid, made) for jid in ids[::-1]])
        self.assertNotIn('also', now, 'a page of the release before would put them on its list again with every answer')

    def test_a_folder_that_is_taken_back(self):
        """The one that is drawn instead of a failed one goes back into the folder with the others."""
        self.lab.control(trip=2)
        first = self.lab.submit(count=3)
        self.rest()
        ids = [jid for jid, _ in self.places(first)]
        folder = self.lab.call('/api/folders', {'name': '狐狸', 'ids': ids})[1]['id']
        self.lab.call('/api/folders/delete', {'id': folder})
        made = self.lab.wait(self.lab.call('/api/again', {'id': ids[1], 'instead': True})[1]['id'])
        self.assertNotIn('folder', made)
        self.lab.call('/api/folders/delete', {'id': folder, 'back': True})
        self.assertEqual([(j['nth'], j['folder']) for j in self.now(Folders=folder)['held'][folder]['jobs']], [(n, folder) for n in (1, 2, 0)])

    def test_the_picture_that_they_were_made_from_goes_meanwhile(self):
        root = self.made()
        base = self.made(prompt='at night', previous=root['id'])
        self.lab.control(steps_delay=.05)
        first = self.lab.submit(prompt='with a hat', previous=base['id'], count=4)
        self.lab.wait(first)
        self.lab.call('/api/archive', {'ids': [first, base['id']], 'archive': True})
        self.lab.call('/api/trash/purge', {'mode': 'all', 'revision': self.now()['trash_revision'], 'confirm': True})
        self.lab.control(steps_delay=.01)
        self.rest()
        self.assertEqual([(j['nth'], j['family']) for j in self.now()['jobs'] if j.get('batch') == first], [(n, root['id']) for n in (3, 2, 1)], 'the others know the group')

    def test_one_of_them_is_chosen(self):
        first = self.lab.submit(count=3)
        self.rest()
        one, two, three = (jid for jid, _ in self.places(first))
        pick = lambda jid, picked=True: self.lab.call(f'/api/jobs/{jid}/pick', {'picked': picked})
        chosen = lambda: {j['id']: j['picked'] for j in self.group(first) if 'picked' in j}
        self.assertEqual(chosen(), {})
        code, said = pick(two)
        at = said['picked']
        self.assertEqual((code, said, chosen()), (200, {'id': two, 'picked': at, 'was': {}}, {two: at}))
        self.assertLess(abs(time.time() - datetime.datetime.fromisoformat(at).timestamp()), 60)
        said = pick(three)[1]
        self.assertEqual((said['was'], list(chosen())), ({two: at}, [three]), 'only one of them is')
        self.assertEqual(pick(two, at)[0], 200)
        self.assertEqual(chosen(), {two: at}, 'taken back, it is as it was, also its time')
        self.assertEqual((pick(two, False)[1], chosen()), ({'id': two, 'picked': None, 'was': {two: at}}, {}))
        self.assertEqual(len(self.group(first)), 3, 'nothing is thrown away')
        pick(two)
        self.assertNotIn('picked', self.again(two), 'one more picture is not chosen by itself')
        other = self.made(prompt='a green teapot')['id']
        pick(other)
        self.assertEqual(list(chosen()), [two], 'another group is another choice')
        for code, path, body in ((404, 'f' * 32, {'picked': True}), (400, one, {}), (400, one, {'picked': 'now'}), (400, one, {'picked': 1})):
            self.assertEqual(self.lab.call(f'/api/jobs/{path}/pick', body)[0], code, body)


class GoesOn(Workbench):
    """One picture that fails does not end the others, and neither does a ComfyUI that is away for a while."""

    def ended(self):
        until = time.monotonic() + 60
        while time.monotonic() < until:
            if last := (now := self.now())['last_batch']:
                return now, last
            time.sleep(.05)
        self.fail('the batch did not end')

    def comfy_again(self):
        self.lab.comfy.kill()
        self.lab.comfy.start()

    def away(self):
        """The picture that waits because ComfyUI is gone."""
        until = time.monotonic() + 40
        while time.monotonic() < until:
            now = self.now()
            job = next((j for j in now['jobs'] if j['id'] == now['active']), {})
            if job.get('stage', '').startswith('ComfyUI 沒有回應'):
                return now, job
            time.sleep(.05)
        self.fail('nothing waits: ' + str([(j['status'], j['stage'], j['error']) for j in now['jobs'][:4]]))

    def test_the_others_are_drawn_when_one_fails(self):
        self.lab.control(trip=3)
        first = self.lab.submit(count=4, seed=7)
        now, last = self.ended()
        self.assertEqual([(j['nth'], j['status'], j['options']['seed']) for j in now['jobs'][:4]], [(3, 'done', 10), (2, 'failed', 9), (1, 'done', 8), (0, 'done', 7)])
        self.assertEqual([last[k] for k in ('id', 'done', 'failed', 'total')], [first, 3, 1, 4])
        self.assertIn('顯存不足', last['reason'], 'the page still tells that one is missing, and why')
        # It is drawn at its place. The one that failed goes to the trash.
        failed, others = now['jobs'][1]['id'], [now['jobs'][n]['id'] for n in (3, 2, 0)]
        code, made = self.lab.call('/api/again', {'id': failed, 'instead': True})
        self.assertEqual((code, made['nth'], made['batch'], made['family']), (202, 2, first, first))
        self.assertEqual(self.places(first), [(others[0], 0), (others[1], 1), (made['id'], 2), (others[2], 3)])
        self.assertEqual((self.now()['trash'][0]['id'], self.now()['families'][first]), (failed, 4))
        self.assertEqual(self.lab.call('/api/again', {'id': failed, 'instead': True})[0], 404, 'pressed twice, it is drawn once')
        self.assertEqual(self.lab.wait(made['id'])['status'], 'done')
        # Taken back: the new one goes, the old one comes. When both are wanted, no place has two pictures.
        self.lab.call('/api/archive', {'ids': [made['id']], 'archive': True})
        self.lab.call('/api/archive', {'ids': [failed], 'archive': False})
        self.assertEqual([n for jid, n in self.places(first) if jid == failed], [2])
        night = self.made(prompt='at night', previous=made['id'])
        self.assertEqual(night['under'], {'batch': first, 'nth': 4, 'id': made['id']}, 'it does not stand below the one that failed')
        self.lab.call('/api/archive', {'ids': [made['id']], 'archive': False})
        self.assertEqual(self.places(first)[2:], [(failed, 2), (others[2], 3), (made['id'], 4)])
        self.assertEqual(self.lab.job(night['id'])['under'], night['under'])

    def test_a_failed_picture_comes_back_after_the_other_one_is_gone_for_good(self):
        """What was made from that one is left. It must not stand below the one that failed."""
        self.lab.control(trip=2)
        first = self.lab.submit(count=3)
        self.rest()
        failed = self.places(first)[1][0]
        made = self.lab.wait(self.lab.call('/api/again', {'id': failed, 'instead': True})[1]['id'])
        night = self.made(prompt='at night', previous=made['id'])
        self.lab.call('/api/archive', {'ids': [made['id']], 'archive': True})
        self.assertEqual(self.lab.call('/api/trash/purge', {'mode': 'selected', 'ids': [made['id']], 'revision': self.now()['trash_revision'], 'confirm': True})[0], 200)
        self.lab.call('/api/archive', {'ids': [failed], 'archive': False})
        self.assertEqual((self.lab.job(failed)['nth'], self.lab.job(night['id'])['under']), (3, {'batch': first, 'nth': 1, 'id': made['id']}))

    def test_without_the_model_file_the_rest_is_not_tried(self):
        """Every other picture would get the same answer at once, and a hundred failed ones would stand in the library."""
        self.lab.control(mode='missing-model')
        first = self.lab.submit(count=30)
        now, last = self.ended()
        self.assertEqual(([last[k] for k in ('done', 'failed', 'total')], len(self.group(first))), ([0, 1, 30], 1))
        self.assertIn('找不到指定的模型檔', last['reason'])

    def test_a_stop_while_the_finished_picture_is_checked(self):
        for left, said in ((2, (1, 0, '已依要求停止')), (0, (1, 0, None))):
            total = left + 1
            answer = self.lab.run(f"import noctq_board as b; b.batch = {{'id': 'a', 'group': 'a', 'ids': ['a'], 'current': 'a', 'total': {total}, 'left': {left}, 'done': 0, 'failed': 0, 'warned': 0, 'reason': None}}\n"
                                  "b.next_in_batch('a', '已依要求停止', True, False, True); import json; print(json.dumps([b.last_batch[k] for k in ('done', 'failed', 'reason')]))")
            self.assertEqual(json.loads(answer), list(said), 'the picture is there, so it counts')

    def test_a_failed_picture_that_waits_for_its_turn(self):
        self.lab.control(trip=1)
        first = self.lab.submit(prompt='make it blue', upload=png(picture()), count=2)
        self.ended()
        folder = self.lab.call('/api/folders', {'name': '藍色', 'ids': [first]})[1]['id']
        self.lab.control(steps_delay=.1)
        self.lab.submit(prompt='a green teapot')
        made = self.lab.call('/api/again', {'id': first, 'instead': True})[1]
        self.assertEqual((made['status'], made['nth'], made['folder']), ('waiting', 0, folder), 'it stands where the other one stood, also in its folder')
        self.assertEqual(self.lab.call('/api/unqueue', {'ids': [made['id']]})[0], 200)
        self.assertEqual([(j['id'], j['nth']) for j in self.now(Folders=folder)['held'][folder]['jobs']], [(first, 0)], 'without it the one that failed is there again')
        made = self.lab.call('/api/again', {'id': first, 'instead': True})[1]
        self.lab.control(steps_delay=.01)
        self.rest()
        done = next(j for j in self.now(Folders=folder)['held'][folder]['jobs'] if j['id'] == made['id'])
        self.assertEqual((done['status'], done['nth'], self.lab.call(done['reference_url'], raw=True)[0]), ('done', 0, 200))

    def test_a_single_picture_that_failed(self):
        self.lab.control(trip=1)
        failed = self.made()
        self.assertEqual(failed['status'], 'failed')
        self.lab.control(trip=1)
        made = self.lab.wait(self.lab.call('/api/again', {'id': failed['id'], 'instead': True})[1]['id'])
        self.assertEqual((made['status'], made['family'], [j['id'] for j in self.group(made['id'])]), ('failed', failed['family'], [made['id']]))
        last = self.lab.wait(self.lab.call('/api/again', {'id': made['id'], 'instead': True})[1]['id'])
        self.assertEqual((last['status'], last['nth']), ('done', 0))
        more = self.lab.wait(self.lab.call('/api/again', {'id': last['id'], 'instead': True})[1]['id'])
        self.assertEqual((more['nth'], len(self.group(last['id']))), (1, 2), 'a finished picture is never thrown away')
        # Without the wish it is as it was: the failed one stays, and the new one stands behind it.
        self.lab.control(trip=1)
        failed = self.made(prompt='two foxes')
        self.assertEqual(self.places(self.again(failed['id'])['id'])[0], (failed['id'], 0))

    def test_what_was_missed_stays_the_reason_of_the_new_one(self):
        first = self.made(prompt='小孩放風箏')
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, c:
            c.execute("UPDATE jobs SET result=json_set(result, '$.followed', json(?)) WHERE id=?", (json.dumps({'points': [{'want': '風箏', 'seen': '只有一條線', 'verdict': 'no'}]}), first['id']))
        self.lab.control(trip=1)
        failed = self.lab.wait(self.lab.call('/api/redraw', {'id': first['id']})[1]['id'])
        made = self.lab.wait(self.lab.call('/api/again', {'id': failed['id'], 'instead': True})[1]['id'])
        self.assertEqual((made['status'], made['nth'], made['options']['missed'], made['options']['redraw_of']), ('done', 1, ['風箏'], first['id']))
        self.assertEqual(self.lab.wait(first['id'], where=lambda j: 'redrawn' in j['result'])['result']['redrawn'], made['id'])

    def test_the_rest_waits_for_comfyui(self):
        self.lab.control(leaves=1)
        first = self.lab.submit(count=3)
        now, job = self.away()
        self.assertEqual([now['batch'][k] for k in ('done', 'failed', 'left', 'total')], [1, 0, 1, 3])
        self.assertEqual((job['nth'], job['status']), (1, 'running'))
        other = self.lab.submit(prompt='a green teapot')
        self.assertEqual(self.lab.job(other)['status'], 'waiting', 'what is sent now comes after it')
        self.lab.call('/api/unqueue', {'ids': [other]})  # When it begins, last_batch is gone.
        time.sleep(1.5)
        self.assertEqual(self.now()['active'], job['id'])
        self.comfy_again()
        now, last = self.ended()
        self.assertEqual([last[k] for k in ('done', 'failed', 'reason')], [3, 0, None])
        self.assertEqual([j['status'] for j in self.group(first)], ['done'] * 3)

    def test_a_stop_ends_the_wait_and_the_batch(self):
        self.lab.control(leaves=1)
        first = self.lab.submit(count=3)
        now, job = self.away()
        self.assertEqual(self.lab.call('/api/stop', {'key': job['id']})[0], 202)
        now, last = self.ended()
        self.assertEqual([last[k] for k in ('done', 'failed', 'reason')], [1, 0, '已依要求停止'])
        self.comfy_again()
        time.sleep(1)
        self.assertEqual([(j['status'], j['stage']) for j in self.group(first)], [('failed', '已停止'), ('done', '已完成')])
        self.assertIsNone(self.now()['active'])
        # While one is drawn, a stop means all of them as well.
        self.lab.control(steps_delay=.1)
        first = self.lab.submit(count=3)
        self.lab.wait(first, ('running',), where=lambda j: j['step'] >= 1)
        self.assertEqual(self.lab.call('/api/stop', {'key': first})[0], 202)
        now, last = self.ended()
        self.assertEqual([last[k] for k in ('done', 'failed', 'reason')], [0, 0, '已依要求停止'])
        time.sleep(1)
        self.assertEqual(([j['id'] for j in self.group(first)], self.now()['active']), ([first], None))

    def test_each_one_keeps_its_own_words(self):
        """The words belong to a place in the row. One that fails takes its words with it."""
        self.lab.control(trip=2, writer='第<number>種畫面：碗放在木桌上，熱氣往上飄，旁邊有一雙筷子和一杯茶，光線從側面照來，背景是安靜的小店，主要顏色是褐色和米色。')
        first = self.lab.submit(prompt='一碗蕎麥麵', expand=True, vary=True, count=3)
        now, last = self.ended()
        self.assertEqual([(j['nth'], j['status'], j['prompt'].split('\n')[-1][:3]) for j in self.group(first)], [(2, 'done', '第3種'), (1, 'failed', '第2種'), (0, 'done', '第1種')])
        self.lab.control(writer='')
        failed = self.group(first)[1]
        made = self.lab.wait(self.lab.call('/api/again', {'id': failed['id'], 'instead': True})[1]['id'])
        self.assertEqual((made['status'], made['nth'], made['prompt']), ('done', 1, failed['prompt']), 'drawn once more, it has the words of its place')

    def test_the_first_one_fails_before_it_has_any_words(self):
        """The words come from the second picture then. The files are still those of the first one."""
        self.lab.comfy.kill()
        first = self.lab.submit(prompt='換上這件衣服', upload=png(picture(color=(20, 90, 20))), upload2=png(picture((640, 480), (90, 20, 20))), expand=True, count=3)
        self.assertEqual(self.away()[1]['nth'], 1)
        self.lab.comfy.start()
        now, last = self.ended()
        self.assertEqual([last[k] for k in ('done', 'failed')], [2, 1])
        for job in self.group(first):
            self.assertEqual(job['options']['reference2'], f"board-{job['id']}-2.png")
            self.assertEqual(self.lab.call(job['reference2_url'], raw=True)[0], 200)


class FarBehind(unittest.TestCase):
    """The list goes by time. The brothers of a new picture can be older than everything that a page has."""

    def setUp(self):
        self.lab = Environment(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)), together=True)
        self.addCleanup(self.lab.stop)
        self.lab.start()

    def write(self, *lines):
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, c:
            for jid, more in lines:
                c.execute(f"UPDATE jobs SET {','.join(k + '=?' for k in more)} WHERE id=?", (*more.values(), jid))

    def test_a_page_gets_what_its_groups_need(self):
        ids = fill(self.lab.folder, 230)
        a, b, c, d = brood = ids[:4]
        self.write(*((jid, {'batch': a, 'nth': n, 'family': a}) for n, jid in enumerate(brood)))
        # Two old versions of the first one, one old version of the second, whose brother is in the trash, and a new one of the third.
        for jid, base, nth in ((ids[4], a, 0), (ids[5], ids[4], 0), (ids[6], b, 1), (ids[200], c, 2)):
            self.write((jid, {'family': a, 'options': json.dumps({'previous': base, 'under': {'batch': a, 'nth': nth}})}))
        self.write((b, {'archived_at': '2026-02-01T00:00:00+00:00'}), (d, {'prompt': 'a unicorn'}))
        now = self.lab.call('/api/jobs')[1]
        self.assertIn(ids[200], [j['id'] for j in now['jobs']])
        self.assertEqual([j['id'] for j in now['brothers']], [ids[6], ids[5], d, c, a], 'every brother that is not in the trash, and the newest version of each')
        self.assertEqual({j['id']: (j.get('nth'), j.get('under', {}).get('nth')) for j in now['brothers']}, {ids[6]: (None, 1), ids[5]: (None, 0), d: (3, None), c: (2, None), a: (0, None)})
        # An older page has nearly all of them. A search finds one of them, and is told of the others.
        self.assertEqual([j['id'] for j in self.lab.call(f'/api/jobs?before={ids[99]}')[1]['brothers']], [ids[200]])
        found = self.lab.call('/api/jobs?q=unicorn')[1]
        self.assertEqual(([j['id'] for j in found['jobs']], [j['id'] for j in found['brothers']]), ([d], [ids[200], ids[6], ids[5], c, a]))
        # Somebody goes back to the first row and chooses there. The page has to know which one, although its newest picture stands in another row.
        self.write((ids[201], {'family': a, 'batch': ids[201], 'nth': 0, 'options': json.dumps({'previous': ids[200], 'under': {'batch': a, 'nth': 2}})}),
                   (ids[202], {'family': a, 'batch': ids[201], 'nth': 1, 'options': json.dumps({'previous': ids[200], 'under': {'batch': a, 'nth': 2}})}),
                   (ids[203], {'family': a, 'options': json.dumps({'previous': ids[202], 'under': {'batch': ids[201], 'nth': 1}})}),
                   *((jid, {'created': '2025-12-31T00:00:00+00:00'}) for jid in ids[200:203]))
        self.lab.call('/api/star', {'id': d, 'on': True})  # The page hears of what was written here past the workbench.
        self.assertEqual({j['id'] for j in self.lab.call('/api/jobs')[1]['brothers']}, {ids[201], ids[202]})
        self.lab.call(f'/api/jobs/{d}/pick', {'picked': True})
        now = {j['id']: j for j in self.lab.call('/api/jobs')[1]['brothers']}
        self.assertEqual((set(now), 'picked' in now[d]), ({ids[201], ids[202], ids[5], ids[6], a, c, d}, True))


class History(unittest.TestCase):
    """One without a workbench."""

    def setUp(self):
        self.c = sqlite3.connect(':memory:')
        self.addCleanup(self.c.close)
        self.c.execute('CREATE TABLE jobs(id TEXT PRIMARY KEY, created TEXT, prompt TEXT, options TEXT, archived_at TEXT, family TEXT, batch TEXT, nth INTEGER, picked TEXT, status TEXT, number INTEGER, folder TEXT)')
        family.prepare(self.c)
        self.time = 0

    def job(self, jid, prompt='a fox', **opts):
        self.time += 1
        self.c.execute('INSERT INTO jobs(id,created,prompt,options) VALUES (?,?,?,?)', (jid, f'2026-01-01T00:{self.time:02}', prompt, json.dumps(opts, ensure_ascii=False)))

    def start(self):
        self.enterContext(mock.patch.object(family, 'TOGETHER', True))
        family.name_families(self.c)
        brothers.prepare(self.c)
        family.number(self.c)

    def marks(self):
        return {jid: (batch, nth) for jid, batch, nth in self.c.execute('SELECT id, batch, nth FROM jobs ORDER BY created') if batch}

    def families(self):
        found = {}
        for jid, group in self.c.execute('SELECT id, family FROM jobs ORDER BY created'):
            found.setdefault(group, []).append(jid)
        return found

    def under(self):
        return {jid: (opts['under']['batch'], opts['under']['nth']) for jid, options in self.c.execute('SELECT id, options FROM jobs ORDER BY created') if 'under' in (opts := json.loads(options))}


class OlderRelease(History):
    """What an older release drew gets its marks, as far as they are certain."""

    def test_only_what_is_certain_gets_marks(self):
        self.job('base')
        for jid in ('e1', 'e2', 'e3'):  # Three changes of one picture.
            self.job(jid, '在晚上', previous='base', staged='e1')
        self.job('v1', '加帽子', previous='e2')
        self.job('v2', '加圍巾', previous='v1')
        for jid in ('n1', 'n2'):  # New pictures at once, and a selection: nothing ties them together.
            self.job(jid, '兩艘船')
        for jid in ('r1', 'r2'):
            self.job(jid, '換顏色', previous='n1', region_mask='x.png')
        for jid in ('s1', 's2'):  # A style with pictures. Each of them was a family of its own, and one of them has a version.
            self.job(jid, '一座風車', style_ref='x.png', staged='s1')
        self.job('sv', '晚上', previous='s2')
        self.job('p1', '一碗麵')
        self.job('p2', '一碗麵\n寫好的內容', typed='一碗麵', again_of='p1')  # Once more, and this time the helper wrote something.
        self.job('p3', '一碗飯', again_of='p1')  # Other words. That is another sentence.
        self.job('p4', '一碗飯', again_of='p3')
        self.job('q1', '小孩放風箏')
        self.job('q2', '小孩放風箏', redraw_of='q1', missed=['風箏'])
        self.job('e4', '在晚上', previous='base', again_of='e2')
        self.job('lost', '一匹馬', again_of='gone')
        self.start()
        want = {'e1': ('e1', 0), 'e2': ('e1', 1), 'e3': ('e1', 2), 's1': ('s1', 0), 's2': ('s1', 1), 'p1': ('p1', 0), 'p2': ('p1', 1), 'p3': ('p3', 0), 'p4': ('p3', 1),
                'q1': ('q1', 0), 'q2': ('q1', 1), 'e4': ('e1', 3)}
        self.assertEqual(self.marks(), want)
        self.assertEqual(self.families(), {'base': ['base', 'e1', 'e2', 'e3', 'v1', 'v2', 'e4'], 'n1': ['n1', 'r1', 'r2'], 'n2': ['n2'], 's1': ['s1', 's2', 'sv'],
                                           'p1': ['p1', 'p2', 'p3', 'p4'], 'q1': ['q1', 'q2'], 'gone': ['lost']})
        self.assertEqual(self.under(), {'v1': ('e1', 1), 'v2': ('e1', 1), 'sv': ('s1', 1)})
        # A second start changes nothing.
        before = self.c.execute('SELECT * FROM jobs ORDER BY id').fetchall()
        written = self.c.total_changes
        self.start()
        self.assertEqual((self.c.execute('SELECT * FROM jobs ORDER BY id').fetchall(), self.c.total_changes), (before, written))
        # The older release draws again for a while. What it made joins the others, and nobody changes the place.
        self.job('e5', '在晚上', previous='base', again_of='e4')
        self.job('v3', '加手套', previous='v2')
        self.job('n3', '兩艘船', again_of='n2')
        self.start()
        self.assertEqual(self.marks(), {**want, 'e5': ('e1', 4), 'n2': ('n2', 0), 'n3': ('n2', 1)})
        self.assertEqual(self.under()['v3'], ('e1', 1))

    def test_what_is_left_of_a_batch(self):
        """Some were deleted for good before anything got a mark."""
        self.job('e2', previous='base', staged='e1')
        self.job('e3', previous='base', staged='e1')
        self.job('x2', '一座橋', staged='x1')
        self.start()
        self.assertEqual(self.marks(), {'e2': ('e1', 0), 'e3': ('e1', 1)}, 'one that is alone is a single picture')

    def test_a_place_is_free_only_when_nothing_is_left_of_it(self):
        """The last one is deleted for good, and a version of it is still there. That one must not stand below the next picture."""
        for jid in ('e1', 'e2', 'e3'):
            self.job(jid, previous='base', staged='e1')
        self.job('v3', '加帽子', previous='e3')
        self.start()
        self.c.execute("DELETE FROM jobs WHERE id='e3'")
        self.assertEqual((brothers.beside(self.c, 'e1'), self.under()), (('e1', 3), {'v3': ('e1', 2)}))
        self.c.execute("DELETE FROM jobs WHERE id='v3'")
        self.assertEqual(brothers.beside(self.c, 'e1'), ('e1', 2))

    def test_a_damaged_row_stops_nothing(self):
        self.job('a', again_of='b')
        self.job('b', again_of='a')
        self.job('c', staged='c')
        self.job('d', staged='c')
        self.c.execute("INSERT INTO jobs(id,created,prompt,options) VALUES ('broken','2026-01-02','x','{\"again_of\": ')")
        self.start()
        self.assertEqual({k: v for k, v in self.marks().items() if k in 'cd'}, {'c': ('c', 0), 'd': ('c', 1)})


class TheOnePlace(History):
    """One place never shows two pictures, wherever they come from."""

    def end(self, **status):
        self.c.execute("UPDATE jobs SET status='done'")
        for jid, name in status.items():
            self.c.execute('UPDATE jobs SET status=? WHERE id=?', (name, jid))

    def add_back(self, *rows):
        for row in rows:
            row = [*row, None, None][:12]  # A backup of an older release has no number and no folder.
            self.c.execute(f"INSERT INTO jobs VALUES ({','.join('?' * len(row))})", row)
        family.name_families(self.c)
        brothers.came_back(self.c, [row[0] for row in rows])

    def test_an_older_release_brought_one_back(self):
        for jid in ('e1', 'e2', 'e3'):
            self.job(jid, previous='base', staged='e1')
        self.start()
        self.job('n2', previous='base', staged='e1')
        self.job('v2', '加帽子', previous='n2')
        self.c.execute("UPDATE jobs SET batch='e1', nth=1, family='base' WHERE id='n2'")
        self.end(e2='failed')
        self.start()
        self.assertEqual((self.marks(), self.under()), ({'e1': ('e1', 0), 'n2': ('e1', 1), 'e3': ('e1', 2), 'e2': ('e1', 3)}, {'v2': ('e1', 1)}), 'the finished one keeps the place')
        written = self.c.total_changes
        self.start()
        self.assertEqual(self.c.total_changes, written)

    def test_the_first_one_comes_back_from_a_time_without_brothers(self):
        self.job('a')
        self.job('v', '晚上', previous='a')
        self.job('b', again_of='a')
        self.start()
        row = self.c.execute("SELECT * FROM jobs WHERE id='a'").fetchone()
        self.c.execute("DELETE FROM jobs WHERE id='a'")
        self.add_back([*row[:6], None, None, None, None])
        self.assertEqual((self.marks(), self.under()), ({'a': ('a', 0), 'b': ('a', 1)}, {'v': ('a', 0)}), 'it stands where it stood')
        # Its place belongs to another one by now.
        self.c.execute("DELETE FROM jobs WHERE id='a'")
        self.c.execute("UPDATE jobs SET nth=0 WHERE id='b'")
        self.add_back([*row[:6], None, None, None, None])
        self.assertEqual(self.marks()['a'], ('a', 1))
        # So does a later one that something was made from.
        self.job('w', '下雨', previous='b')
        self.start()
        row = self.c.execute("SELECT * FROM jobs WHERE id='b'").fetchone()
        self.c.execute("DELETE FROM jobs WHERE id='b'")
        self.job('c', again_of='a')
        self.start()
        self.add_back([*row[:6], None, None, None, None])
        self.assertEqual((self.marks()['b'], self.marks()['c'], self.under()['w']), (('a', 0), ('a', 2), ('a', 0)))

    def test_a_version_comes_back_after_its_picture_got_another_place(self):
        self.job('a')
        self.job('b', again_of='a')
        self.job('v', '晚上', previous='b')
        self.job('w', '下雨', previous='v')
        self.start()
        rows = [self.c.execute('SELECT * FROM jobs WHERE id=?', (jid,)).fetchone() for jid in 'vw']
        self.c.execute("DELETE FROM jobs WHERE id IN ('v', 'w')")
        self.c.execute("UPDATE jobs SET nth=4 WHERE id='b'")
        self.add_back(*rows)
        self.assertEqual(self.under(), {'v': ('a', 4), 'w': ('a', 4)})
        self.c.execute("DELETE FROM jobs WHERE id IN ('v', 'w')")
        self.add_back(rows[1])  # What stands between them is gone. It still knows from which one it comes.
        self.assertEqual(self.under(), {'w': ('a', 4)})


class Upgrade(unittest.TestCase):
    """Until the page could show them in one tile, new pictures that were drawn at once were each a group of their own."""

    def test_new_pictures_at_once_are_a_tile_each_and_come_together_later(self):
        lab = Environment(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        lab.board.env = {**lab.board.env, 'NOCTQ_TOGETHER': '0'}
        self.addCleanup(lab.stop)
        lab.start()

        def drawn(**body):
            first = lab.submit(**body)
            until = time.monotonic() + 40
            while (now := lab.call('/api/jobs')[1])['active'] and time.monotonic() < until:
                time.sleep(.05)
            return [j['id'] for j in now['jobs'] if j.get('batch') == first][::-1]
        four, two = drawn(count=4), drawn(prompt='make it blue', upload=png(picture()), count=2)
        style = drawn(prompt='一座風車', style={'name': '厚塗', 'text': '厚塗的插畫'}, style_pictures=[png(picture())], count=2)
        night = lab.wait(lab.submit(prompt='at night', previous=four[1]))
        rain = lab.wait(lab.submit(prompt='in the rain', previous=night['id']))
        now = lab.call('/api/jobs')[1]
        at = {j['id']: (j['family'], j.get('nth')) for j in now['jobs']}
        self.assertEqual([at[jid] for jid in four + style], [(jid, n) for ids in (four, style) for n, jid in enumerate(ids)], 'a group each, and the marks are there already')
        self.assertEqual((now['families'], at[two[0]][0]), ({four[1]: 3, at[two[1]][0]: 2}, at[two[1]][0]), 'only what belonged together before')
        # One of them is deleted for good. What was made from it still knows its place, and the next one gets another.
        lab.call('/api/archive', {'ids': [four[1]], 'archive': True})
        lab.call('/api/trash/purge', {'mode': 'all', 'revision': lab.call('/api/jobs')[1]['trash_revision'], 'confirm': True})
        more = lab.wait(lab.call('/api/again', {'id': four[3]})[1]['id'])
        self.assertEqual((more['nth'], more['family'], rain['under']), (4, four[3], {'batch': four[0], 'nth': 1, 'id': four[1]}))
        # The start with a page that shows them.
        lab.board.kill()
        lab.board.env = {**lab.board.env, 'NOCTQ_TOGETHER': '1'}
        lab.board.start()
        now = lab.call('/api/jobs')[1]
        self.assertEqual({j['id'] for j in now['jobs'] if j['family'] == four[0]}, {four[0], *four[2:], more['id'], night['id'], rain['id']})
        self.assertEqual(now['families'], {four[0]: 6, at[two[0]][0]: 2, style[0]: 2})


if __name__ == '__main__':
    unittest.main()
