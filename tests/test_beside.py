"""Pictures that help: beside the large picture of an edit, or alone for a new one. With a stand-in for ComfyUI."""
import base64
import io
import json
import sqlite3
import sys
import unittest
from contextlib import closing
from pathlib import Path

from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_beside as beside
import noctq_styles as styles
from lab import mask, picture, png
from test_brothers import Workbench

LIKE = styles.LIKE.split('{0}')[0]  # How the words for a manner begin.
RED, GREEN, BLUE = (200, 40, 40), (30, 150, 60), (40, 60, 200)


class Helping(Workbench):
    """What the tests below ask of a finished job."""

    def graph(self, job):
        with Image.open(self.lab.folder / 'comfy/output' / Path(job['result']['image_path']).name) as image:
            return json.loads(image.text['prompt'])

    def words(self, job):
        return self.graph(job)['5']['inputs']['prompt']

    def seen(self, job):
        """How many pictures the words and the model get, in this order."""
        graph = self.graph(job)
        return len([k for k in graph['5']['inputs'] if k.startswith('images.')]), len([n for n in graph.values() if n['class_type'] == 'ReferenceLatent'])

    def get(self, url):
        code, data = self.lab.call(url, raw=True)
        self.assertEqual(code, 200, url)
        with Image.open(io.BytesIO(data)) as image:
            return image.convert('RGB')

    def refused(self, **body):
        code, answer = self.lab.call('/api/jobs', {'prompt': 'x', 'preset': 'draft', **body})
        self.assertEqual(code, 400, answer)
        return answer['error']

    def files(self, jid):
        return {p.name for p in (self.lab.folder / 'data/references').glob(f'board-{jid}*')}

    def delete(self, jid):
        """For good."""
        self.lab.call('/api/archive', {'ids': [jid], 'archive': True})
        code, _ = self.lab.call('/api/trash/purge', {'mode': 'selected', 'ids': [jid], 'revision': self.now()['trash_revision'], 'confirm': True, 'delete_owned_png': True})
        self.assertEqual(code, 200)


class WithALargePicture(Helping):
    def test_a_file_and_a_finished_picture_help_at_once(self):
        dress, place = self.made(prompt='a dress', seed=70), png(picture((500, 300), GREEN))
        job = self.made(prompt='穿上 pic2 的洋裝，背景換成 pic3 的地方', upload=png(picture((1920, 1080), RED)), preset='quality',
                        helpers=[{'job': dress['id'], 'role': '衣服', 'what': '洋裝'}, {'upload': place, 'role': '地方', 'box': [0, 0, .5, 1]}])
        self.assertEqual(job['status'], 'done', job['error'])
        self.assertEqual((self.words(job), self.seen(job)), ('穿上 <image2> 的洋裝，背景換成 <image3> 的地方', (3, 3)))
        jid = job['id']
        self.assertEqual(job['helpers'], [{'pic': 2, 'url': f'/helper/{jid}/1', 'thumb_url': f'/api/thumb/{jid}?of=helper&n=1', 'job': dress['id'], 'role': '衣服', 'what': '洋裝'},
                                          {'pic': 3, 'url': f'/helper/{jid}/2', 'thumb_url': f'/api/thumb/{jid}?of=helper&n=2', 'role': '地方', 'box': [0, 0, .5, 1]}])
        self.assertEqual((self.get(job['helpers'][0]['url']).size, self.get(job['helpers'][1]['url']).size), (tuple(dress['result']['size']), (500, 300)), 'the stored copy is whole')
        self.assertEqual(self.get(job['helpers'][1]['thumb_url']).size, (320, 192))
        self.assertEqual(job['result']['reference_sizes'][1:], [dress['result']['size'], [250, 300]], 'and the model gets the part that counts')
        self.assertEqual(job['result']['size'], [1920, 1088], 'as large as the original')
        self.assertEqual(job['options']['reference2'], f'board-{jid}-2.png', 'an older release finds the first one')
        self.assertEqual(self.get(job['reference2_url']).size, self.get(job['helpers'][0]['url']).size)
        self.assertEqual(self.lab.call(f'/helper/{jid}/3', raw=True)[0], 404)
        self.assertEqual(self.lab.call(f'/helper/{jid}/0', raw=True)[0], 404)
        self.assertEqual(list((self.lab.folder / 'comfy/input').iterdir()), [], 'nothing is left in ComfyUI')

    def test_a_page_of_the_old_release_sends_one_as_upload2(self):
        job = self.made(prompt='戴上 pic2 的帽子', upload=png(picture((1920, 1080))), upload2=png(picture((300, 300), BLUE)), preset='quality')
        self.assertEqual((self.words(job), self.seen(job)), ('戴上 <image2> 的帽子', (2, 2)))
        self.assertEqual([h['pic'] for h in job['helpers']], [2])
        self.assertEqual(self.get(job['reference2_url']).size, (300, 300))
        self.assertEqual((job['result']['size'], job['options']['helper_size']), ([1920, 1088], 'original'))

    def test_the_smaller_and_faster_size_is_a_choice(self):
        body = dict(prompt='戴上 pic2 的帽子', upload=png(picture((1920, 1080))), helpers=[{'upload': png(picture())}], preset='quality')
        job = self.made(**body, helper_size='small')
        self.assertEqual((job['result']['size'], job['options']['helper_size']), ([1536, 864], 'small'))
        self.assertEqual(self.again(job['id'])['result']['size'], [1536, 864], 'one more has the same size')
        self.assertIn('大小', self.refused(**body, helper_size='tiny'))
        alone = self.made(prompt='戴上帽子', upload=body['upload'], helper_size='small', preset='quality')
        self.assertEqual((alone['result']['size'], 'helper_size' in alone['options']), ([1920, 1088], False), 'it says nothing about an edit without them')

    def test_one_of_an_older_release_is_drawn_again_as_it_was(self):
        job = self.made(prompt='戴上 pic2 的帽子', upload=png(picture((1920, 1080))), helpers=[{'upload': png(picture((300, 300), BLUE))}], preset='quality')
        with closing(sqlite3.connect(self.lab.folder / 'data/board-history.sqlite3')) as c, c:
            opts = {k: v for k, v in job['options'].items() if k not in ('helpers', 'helper_size')}
            c.execute('UPDATE jobs SET options=? WHERE id=?', (json.dumps(opts), job['id']))
        old = self.lab.job(job['id'])
        self.assertEqual([h['pic'] for h in old['helpers']], [2], 'the page finds its picture all the same')
        more = self.again(job['id'])
        self.assertEqual((more['result']['size'], self.seen(more), self.files(more['id'])), ([1536, 864], (2, 2), {f"board-{more['id']}.png", f"board-{more['id']}-2.png"}))
        changed = self.made(prompt='換一頂 pic2 的帽子', reference_from=job['id'], preset='quality')
        self.assertEqual((changed['result']['size'], self.seen(changed)), ([1920, 1088], (2, 2)), 'new words are new work, and that has the usual size')

    def test_its_own_copy_outlives_the_picture(self):
        dress = self.made(prompt='a dress')
        job = self.made(prompt='穿上 pic2 的洋裝', upload=png(picture()), helpers=[{'job': dress['id'], 'role': '衣服', 'what': '洋裝'}])
        self.delete(dress['id'])
        self.assertEqual(self.lab.call('/image/' + dress['id'], raw=True)[0], 404)
        self.assertEqual(self.get(job['helpers'][0]['url']).size, tuple(dress['result']['size']))
        more = self.again(job['id'])
        self.assertEqual((more['status'], self.seen(more), [(h['role'], h['what'], h['job']) for h in more['helpers']]), ('done', (2, 2), [('衣服', '洋裝', dress['id'])]))
        self.assertIn('找不到', self.refused(upload=png(picture()), helpers=[{'job': dress['id']}]))

    def test_it_never_joins_two_groups(self):
        first, dress = self.made(prompt='a person'), self.made(prompt='a dress')
        change = self.made(prompt='穿上 pic2 的洋裝', previous=first['id'], helpers=[{'job': dress['id']}])
        new = self.made(prompt='穿著 pic1 的洋裝', helpers=[{'job': dress['id']}])
        self.assertEqual((change['family'], new['family']), (first['family'], new['id']))
        self.lab.call('/api/star', {'id': dress['id'], 'on': True})
        self.assertEqual([len(self.group(j['id'])) for j in (first, dress, new)], [2, 1, 1])
        self.assertEqual(self.group(self.again(change['id'])['id'])[0]['family'], first['family'])

    def test_no_picture_begins_with_the_noise_of_one_that_helps(self):
        old = self.made(prompt='a dress', seed=500)
        dress = self.made(prompt='in red', previous=old['id'], seed=501)
        for more in ({'upload': png(picture())}, {}):
            job = self.made(helpers=[{'job': dress['id']}], seed=500, **more)
            self.assertEqual((job['options']['seed'], job['options']['asked_seed']), (502, 500))
        body = base64.b64encode(self.lab.call('/image/' + dress['id'], raw=True)[1]).decode()
        self.assertEqual(self.made(helpers=[{'upload': body}], seed=501)['options']['seed'], 502, 'also when it was downloaded and added as a file')

    def test_all_pictures_of_a_batch_have_them(self):
        first = self.lab.submit(prompt='穿上 pic2 的洋裝，拿著 pic3 的杯子', upload=png(picture()), count=3, expand=True,
                                helpers=[{'upload': png(picture((400, 300), GREEN)), 'role': '衣服'}, {'upload': png(picture((300, 400), BLUE)), 'role': '東西', 'what': '杯子', 'box': [0, 0, 1, .5]}])
        self.rest()
        jobs = self.group(first)
        self.assertEqual([(j['nth'], j['status']) for j in jobs], [(2, 'done'), (1, 'done'), (0, 'done')])
        for job in jobs:
            self.assertEqual([(h['role'], h.get('what'), h.get('box')) for h in job['helpers']], [('衣服', None, None), ('東西', '杯子', [0, 0, 1, .5])])
            self.assertEqual([self.get(h['url']).size for h in job['helpers']], [(400, 300), (300, 400)])
            self.assertEqual((self.seen(job), job['options']['helpers'][1]['file']), ((3, 3), f"board-{job['id']}-3.png"))
        sent = [{n['inputs']['image'] for n in self.graph(j).values() if n['class_type'] == 'LoadImage'} for j in jobs]
        self.assertEqual((sent[0], len(sent[0])), (sent[1], 3), 'ComfyUI encodes them once')
        self.assertEqual(list((self.lab.folder / 'comfy/input').iterdir()), [])
        self.assertEqual(len([n for n in self.lab.control()['last_writer'].values() if n['class_type'] == 'LoadImage']), 3, 'and the writer saw all of them')

    def test_the_settings_of_a_job_come_back_with_or_without_them(self):
        job = self.made(prompt='穿上 pic2 的洋裝', upload=png(picture((640, 480), RED)), helpers=[{'upload': png(picture((400, 300), GREEN)), 'role': '衣服'}, {'upload': png(picture((200, 100)))}])
        same = self.made(prompt='穿上 pic2 的洋裝和帽子', reference_from=job['id'])
        self.assertEqual((self.seen(same), [h.get('role') for h in same['helpers']]), ((3, 3), ['衣服', None]))
        other = self.made(prompt='拿著 pic2 的杯子', reference_from=job['id'], helpers=[{'upload': png(picture((300, 500), BLUE)), 'role': '東西'}])
        self.assertEqual((self.seen(other), self.get(other['reference2_url']).size, self.files(other['id'])), ((2, 2), (300, 500), {f"board-{other['id']}.png", f"board-{other['id']}-2.png"}))

    def test_with_a_selection(self):
        size = (1200, 800)
        job = self.made(prompt='換成 pic2 的花瓶', upload=png(picture(size)), region_mask=mask(size, (300, 200, 800, 600)), helpers=[{'upload': png(picture((300, 300), BLUE))}, {'upload': png(picture((200, 300), GREEN))}])
        self.assertEqual((job['status'], job['result']['size'], self.seen(job)), ('done', list(size), (3, 3)), job['error'])

    def test_the_check_and_the_writer_see_them(self):
        body = dict(prompt='穿上 pic2 的洋裝', upload=png(picture()), helpers=[{'upload': png(picture((400, 200), GREEN)), 'box': [0, 0, .5, 1]}, {'upload': png(picture((300, 400), BLUE))}])
        job = self.lab.wait(self.lab.submit(**body, follow='builtin'), where=lambda j: j['result'].get('followed'))
        self.assertEqual(job['result']['followed']['level'], 'ok')
        looks = [n for n in self.lab.control()['last_writer'].values() if n['class_type'] == 'LoadImage']
        self.assertEqual(len(looks), 4, 'the original, both that helped, and the result')
        code, answer = self.lab.call('/api/write-preview', body)
        self.assertEqual((code, 'pic2' in answer['text']), (200, True), answer)
        self.assertEqual(len([n for n in self.lab.control()['last_writer'].values() if n['class_type'] == 'LoadImage']), 3)

    def test_what_cannot_be_read_is_told(self):
        good = png(picture())
        for wrong in ('x', [good], [{}], [{'upload': good, 'job': 'a' * 32}], [{'upload': good, 'role': 3}], [{'upload': '!!'}], [{'upload': good, 'box': [0, 0, 0, 1]}], [{'upload': good, 'box': [0, 0, 2, 1]}], [{'job': 'nothing'}]):
            with self.subTest(wrong=wrong if len(str(wrong)) < 99 else 'long'):
                before = self.files('')
                self.assertTrue(self.refused(upload=good, helpers=wrong))
                self.assertEqual(self.files(''), before, 'and nothing is left of it')
        self.lab.control(steps_delay=.1)
        running = self.lab.submit()
        self.assertIn('還沒畫好', self.refused(upload=good, helpers=[{'job': running}]))


class ForANewPicture(Helping):
    def test_a_person_from_a_picture(self):
        person = png(picture((600, 800), GREEN))
        for backdrop in (None, 'none', 'tile'):
            with self.subTest(backdrop=backdrop):
                job = self.made(prompt='主角是 pic1 的人，站在海邊', aspect='3:4', preset='quality', helpers=[{'upload': person, 'role': '人'}], **({'backdrop': backdrop} if backdrop else {}))
                self.assertEqual((job['status'], job['result']['size']), ('done', [1248, 1664]), job['error'])
                said = '主角是 <image1> 的人，站在海邊'
                self.assertEqual(self.words(job), f'RGBA image with transparent background: {said} No background, no ground shadow, alpha channel.' if backdrop == 'none' else said)
                self.assertEqual((self.seen(job), '39' in self.graph(job)), ((1, 1), False), 'the picture counts from the first step on')
                self.assertEqual((job['result'].get('alpha', False), '23' in self.graph(job)), (backdrop == 'none', backdrop == 'tile'), 'node 23 lets opposite edges fit')
                self.assertEqual([h['pic'] for h in job['helpers']], [1])
                self.assertFalse({'reference_url', 'reference2_url', 'style_urls'} & set(job), 'it has no original')
                self.assertEqual((job['options']['reference2'], job['options']['aspect'], job['result']['helper_sizes']), (None, '3:4', [[600, 800]]))
                self.assertTrue(Path(job['result']['image_path']).name.startswith('NoctQ_Wide_'))

    def test_a_transparent_background_stays_transparent_at_another_size(self):
        job = self.made(prompt='pic1 的杯子', aspect='16:9', preset='quality', backdrop='none', helpers=[{'upload': png(picture())}])
        self.assertEqual(job['result']['size'], [1920, 1080])
        with Image.open(io.BytesIO(self.lab.call(job['result']['url'], raw=True)[1])) as image:
            self.assertEqual((image.mode, image.size, image.getpixel((3, 3))[3]), ('RGBA', (1920, 1080), 0))

    def test_only_the_manner_is_told_to_be_a_manner(self):
        style = {'name': '厚塗', 'text': '厚塗插畫，筆觸明顯。'}
        manner, person = {'upload': png(picture((400, 300), GREEN)), 'role': '畫風'}, {'upload': png(picture((300, 400), BLUE)), 'role': '人'}
        def said(*helpers, **more):
            job = self.made(prompt='一隻紅狐狸', helpers=[*helpers], **more)
            self.assertEqual(job['status'], 'done', job['error'])
            return self.words(job), '39' in self.graph(job), self.seen(job)[0]
        self.assertEqual(said(manner), (styles.LIKE.format(' <image1> ', '一隻紅狐狸'), True, 1))
        self.assertEqual(said(manner, person), (styles.LIKE.format(' <image1> ', '一隻紅狐狸'), False, 2), 'LIKE says that persons are drawn anew, so it never names the person')
        self.assertEqual(said(person, manner), (styles.LIKE.format(' <image2> ', '一隻紅狐狸'), False, 2))
        self.assertEqual(said(manner, manner), (styles.LIKE.format(' <image1> 和 <image2> ', '一隻紅狐狸'), True, 2))
        self.assertEqual(said({**manner, 'typed': True}), ('一隻紅狐狸', False, 1), 'the person said it in own words')
        self.assertEqual(said(manner, style=style), (styles.LIKE.format(' <image1> ', '厚塗插畫，筆觸明顯。\n畫面：一隻紅狐狸'), True, 1))
        self.assertEqual(said(person, style=style), ('一隻紅狐狸\n\n整張畫面的畫風：厚塗插畫，筆觸明顯。', False, 1))
        own = [png(picture((640, 480), RED))]
        self.assertEqual(said(person, style=style, style_pictures=own), (styles.LIKE.format(' <image2> ', '厚塗插畫，筆觸明顯。\n畫面：一隻紅狐狸'), False, 2), 'the pictures of an own style come behind')
        self.assertEqual(said(style=style, style_pictures=own), (styles.LIKE.format(' <image1> ', '厚塗插畫，筆觸明顯。\n畫面：一隻紅狐狸'), True, 1), 'and alone they do what they always did')

    def test_the_words_that_name_a_picture_survive_the_writer(self):
        said = '主角是 pic1 的人，坐在 pic2 的地方'
        helpers = [{'upload': png(picture((600, 800), GREEN)), 'role': '人'}, {'upload': png(picture((800, 600), BLUE)), 'role': '地方'}]
        job = self.made(prompt=said, helpers=helpers, expand=True)
        self.assertTrue(job['options']['expanded'])
        self.assertGreater(len(job['prompt']), len(said) + 10)
        self.assertIn('主角是 <image1> 的人，坐在 <image2> 的地方', self.words(job))
        self.lab.control(writer='一個人坐在咖啡店靠窗的位子，桌上放著一杯熱咖啡，窗外是下著雨的街道，路燈的光映在濕的路面上，室內是溫暖的黃色燈光，木頭桌面有細細的刮痕。')
        job = self.made(prompt=said, helpers=helpers, expand=True)
        self.assertIn('主角是 <image1> 的人，坐在 <image2> 的地方', self.words(job), 'also when the model leaves them out')

    def test_drawn_again_and_in_a_batch(self):
        first = self.lab.submit(prompt='pic1 的人', helpers=[{'upload': png(picture((300, 400), GREEN)), 'role': '人'}], count=2, aspect='1:1')
        self.rest()
        more = self.again(first)
        for job in self.group(first):
            self.assertEqual((job['status'], [h['role'] for h in job['helpers']], self.get(job['helpers'][0]['url']).size, self.seen(job), job['result']['size']), ('done', ['人'], (300, 400), (1, 1), [1152, 1152]))
        self.assertEqual([n for _, n in self.places(more['id'])], [0, 1, 2])

    def test_words_to_avoid_are_not_read_and_it_says_so(self):
        job = self.made(prompt='pic1 的人', negative='文字', turbo=True, helpers=[{'upload': png(picture())}])
        self.assertTrue(any('不讀排除' in note for note in job['options']['notes']))

    def test_it_is_collected_after_a_restart(self):
        self.lab.control(steps_delay=.1)
        jid = self.lab.submit(prompt='pic1 的杯子', preset='quality', backdrop='none', helpers=[{'upload': png(picture())}])
        self.lab.wait(jid, ('running',), where=lambda j: j['step'] >= 2)
        self.lab.board.kill()
        self.lab.board.start()
        job = self.lab.wait(jid, ('done',))  # It counts as failed until the workbench has asked ComfyUI.
        self.assertEqual((job['status'], job['result'].get('recovered'), job['result']['size'], job['result']['alpha']), ('done', True, [1920, 1080], True), job['error'])
        with Image.open(io.BytesIO(self.lab.call(job['result']['url'], raw=True)[1])) as image:
            self.assertEqual((image.mode, image.size), ('RGBA', (1920, 1080)))


class HowMany(Helping):
    def setUp(self):
        super().setUp()
        self.addCleanup(self.lab.control, room=None, no_info=False)

    def helpers(self, count):
        return [{'upload': png(picture((200 + 50 * n, 200), (20 * n, 90, 60)))} for n in range(count)]

    def test_the_installed_node_says_it(self):
        self.assertEqual(self.lab.call('/api/picture-room')[1], {'pictures': 4})
        self.lab.control(room=10)
        self.assertEqual(self.lab.call('/api/picture-room')[1], {'pictures': 10})
        job = self.made(prompt='全部放在一起', upload=png(picture()), helpers=self.helpers(9))
        self.assertEqual((job['status'], self.seen(job)), ('done', (10, 10)), job['error'])
        self.assertEqual(job['result']['reference_sizes'][1:], [[200 + 50 * n, 200] for n in range(9)], 'each one in its place')

    def test_too_many_are_told_and_none_is_left_out(self):
        for body, count in ({'upload': png(picture())}, 4), ({}, 5):
            said = self.refused(**body, helpers=self.helpers(count))
            self.assertTrue('5 張' in said and '4 張' in said, said)
        self.lab.control(room=2)
        self.assertIn('2 張', self.refused(upload=png(picture()), helpers=self.helpers(2)))
        self.assertEqual(self.made(upload=png(picture()), helpers=self.helpers(1))['status'], 'done')

    def test_a_node_that_says_nothing_refuses_nothing(self):
        self.lab.control(no_info=True)
        self.assertEqual(self.lab.call('/api/picture-room')[1], {'pictures': None})
        job = self.made(upload=png(picture()), helpers=self.helpers(4))
        self.assertEqual((job['status'], self.seen(job)), ('done', (5, 5)), job['error'])


class Options(unittest.TestCase):
    def test_what_an_older_release_drew_from_newer_options_had_one_picture(self):
        copied = [{'file': 'board-old-2.png', 'role': '人'}, {'file': 'board-old-3.png'}]
        self.assertEqual(beside.of({'helpers': copied, 'reference2': 'board-new-2.png'}), [{'file': 'board-new-2.png', 'role': '人'}])
        self.assertEqual(beside.of({'helpers': copied, 'reference2': 'board-old-2.png'}), copied)
        self.assertEqual((beside.of({'helpers': copied}), beside.of({'reference2': None}), beside.of({'reference2': 'a-2.png'})), (copied, [], [{'file': 'a-2.png'}]))


if __name__ == '__main__':
    unittest.main()
