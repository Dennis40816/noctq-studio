"""Short videos: the words first, then the video, and always a way on when the model writes something else."""
import base64
import io
import json
import math
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_config
import noctq_louder
import noctq_video as video
import noctq_act as act  # noqa: E402
import noctq_dummy as dummy
import noctq_reel as reel
from lab import Environment

MODELS = {'unet': 'h3.safetensors', 'clip': 'reader.safetensors', 'clip_free': 'free.safetensors', 'vae': 'pictures.safetensors', 'sound': 'sound.safetensors', 'lora': 'fast.safetensors', 'grow': 'grow.safetensors'}
TOLD = ('integrated_multimodal_description: [Shot 1] Watercolor style, a teapot on a table. Steam rises.\n\n'
        'overall_soundscape: Quiet bubbling.\n\nnon_diegetic_music: N/A')


def png(size=(400, 600)):
    data = io.BytesIO()
    Image.new('RGB', size, 'teal').save(data, 'PNG')
    return base64.b64encode(data.getvalue()).decode()


def item(**more):
    return {'id': 'a' * 32, 'words': '蒸氣上升', 'text': TOLD, 'picture': True, 'size': 'fast', 'seconds': 5, 'reader': 'usual', 'seed': 4, 'drawn': [544, 800], 'shown': [544, 800], **more}


def poses():
    return [{'time': 0, 'joints': [[.1 + i * .02, .2 + i * .03] for i in range(18)]},
            {'time': 2, 'joints': [[.2 + i * .02, .3 + i * .03] for i in range(18)]}]


class Dummy(unittest.TestCase):
    def test_numbers_and_times(self):
        self.assertEqual(dummy.poses(poses(), 5), poses())
        for wrong in ({}, 3, [{'time': 1, 'joints': poses()[0]['joints']}], [*poses(), poses()[1]],
                      [{**poses()[0], 'joints': [[float('nan'), 0]] * 18}], [{**poses()[0], 'joints': [[True, 0]] * 18}]):
            with self.assertRaises(ValueError):
                dummy.poses(wrong, 5)
        self.assertIn(.12, dummy.moments([poses()[0], {**poses()[1], 'time': .12}], 5))
        self.assertEqual(dummy.moments(poses(), 5)[-1], 5)

    @unittest.skipUnless(shutil.which('node'), 'Node is needed to compare the browser math')
    def test_browser_and_server_give_the_same_joints(self):
        keys, times = poses(), [-1, 0, .13, .5, 1, 1.7, 2, 5]
        code = "const P=require('./board_ui/video_pose.js');const [p,t]=JSON.parse(process.argv[1]);process.stdout.write(JSON.stringify(t.map(s=>P.between(p,s))))"
        got = subprocess.check_output(['node', '-e', code, json.dumps([keys, times])], cwd=Path(__file__).resolve().parents[1], text=True)
        for seconds, browser in zip(times, json.loads(got)):
            for a, b in zip(dummy.between(keys, seconds), browser):
                for x, y in zip(a, b):
                    self.assertAlmostEqual(x, y, places=14)

    def test_colours_strokes_and_real_video(self):
        import av
        p = [[.9, .9] for _ in range(18)]
        p[1], p[2] = [.2, .2], [.4, .2]
        im = dummy.draw(p, (480, 832))
        self.assertEqual(im.getpixel((96, 166)), dummy.COLOURS[1])
        self.assertEqual(im.getpixel((144, 166)), (153, 0, 0))
        self.assertEqual(im.getpixel((144, 160)), (0, 0, 0))
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'dummy.mp4'
            dummy.film(poses(), path, (96, 160), 12, 24)
            with av.open(str(path)) as film:
                frames = list(film.decode(video=0))
                self.assertEqual(len(frames), 12)
                self.assertEqual((frames[0].width, frames[0].height), (96, 160))
                self.assertAlmostEqual(float(frames[-1].time), 11 / 24)
                self.assertFalse(film.streams.audio)
            first = Path(folder) / 'first.png'
            Image.new('RGB', (96, 160), 'red').save(first)
            sheet = Image.open(io.BytesIO(dummy.sheet(poses(), 5, (480, 832), first)))
            self.assertEqual(sheet.getpixel((0, 0)), (255, 0, 0))
            self.assertGreater(sheet.width, sheet.height)


SAID = {'poses': [{'t': 0, 'view': 'front', 'x': .5, 'jump': 0, 'body': 'stand', 'lean': 0, 'right_hand': 'down', 'left_hand': 'down', 'right_foot': 'ground', 'left_foot': 'ground'},
                  {'t': 2, 'view': 'front', 'x': .5, 'jump': 0, 'body': 'stand', 'lean': 0, 'right_hand': 'up out', 'left_hand': 'down', 'right_foot': 'ground', 'left_foot': 'ground'}]}


class Told(unittest.TestCase):
    """A sentence becomes poses: the helper names the places, and the joints are worked out."""
    RATIO = 480 / 832

    def at(self, **more):
        return act.joints({'view': 'front', 'body': 'stand', **more}, self.RATIO)

    def test_hands_and_feet_are_where_their_names_say(self):
        up, out, hip, both = (self.at(right_hand=name, left_hand=name) for name in ('up', 'out', 'hip', 'above head'))
        self.assertLess(up[4][1], up[0][1])
        self.assertLess(out[4][0], out[2][0] - .2)
        self.assertGreater(out[7][0], out[5][0] + .2)
        self.assertAlmostEqual(hip[4][1], hip[8][1], delta=.03)
        self.assertLess(abs(both[4][0] - both[7][0]), .05)
        self.assertLess(both[4][1], both[0][1])
        for view, way in (('right', 1), ('left', -1)):
            ahead = self.at(view=view, right_hand='forward', left_hand='back', body='sit')
            self.assertGreater((ahead[4][0] - ahead[2][0]) * way, .3)
            self.assertLess((ahead[7][0] - ahead[5][0]) * way, 0)
            self.assertGreater((ahead[9][0] - ahead[8][0]) * way, .2)

    def test_every_pose_stands_on_the_ground_and_keeps_its_bones(self):
        for view in ('front', 'left', 'right'):
            for body in act.HEIGHTS:
                for foot in ('ground', 'step forward', 'step back', 'wide', 'knee up', 'kick forward', 'kick back', 'kick out'):
                    points = self.at(view=view, body=body, right_foot=foot, lean=20)
                    self.assertAlmostEqual(max(p[1] for p in points), act.FLOOR, places=4)
                    for a, b, long in ((2, 3, act.ARM), (3, 4, act.FORE)):
                        self.assertAlmostEqual(math.hypot((points[a][0] - points[b][0]) * self.RATIO, points[a][1] - points[b][1]), long, places=3)
        self.assertAlmostEqual(max(p[1] for p in self.at(jump=.2)), act.FLOOR - .1, places=4)

    def test_words_that_nobody_knows_and_missing_fields_still_make_a_pose(self):
        strange = act.keys(json.dumps({'poses': [{'t': 'x', 'body': 'flying', 'right_hand': ['a'], 'lean': None}, 'no', {'t': 9}]}), 5, self.RATIO)
        self.assertEqual([row['time'] for row in strange], [0, 5.0])
        dummy.poses(strange, 5)
        for text in ('I cannot help with that.', '{"poses": []}', '{"poses": 3}', '[]', ''):
            with self.assertRaisesRegex(ValueError, '動作沒有擺出來'):
                act.keys(text, 5, self.RATIO)

    def test_the_dummy_is_as_large_as_the_person_in_the_picture(self):
        rows = act.keys(json.dumps({'person': {'top': .5, 'feet': .82}, **SAID}), 5, self.RATIO)
        points = rows[0]['joints']
        self.assertAlmostEqual(max(p[1] for p in points), .82, places=4)
        self.assertAlmostEqual(points[8][1] - points[1][1], act.SPINE / 2, places=4)

    def test_a_change_keeps_what_was_done_by_hand(self):
        rows = act.keys(json.dumps(SAID), 5, self.RATIO)
        rows = [{**row, 'joints': [[.1 + .5 * x, .2 + .5 * y] for x, y in row['joints']]} for row in rows]  # Placed with two fingers.
        rows[0]['joints'][4] = [.4, .3]  # And one hand was dragged.
        wish = {'poses': [SAID['poses'][0], {**SAID['poses'][1], 'left_hand': 'up out'}]}
        after = act.keys(json.dumps(wish), 5, self.RATIO, rows)
        self.assertEqual(after[0], rows[0])
        for n in (0, 1, 2, 3, 4, 8, 13):
            for k in (0, 1):
                self.assertAlmostEqual(after[1]['joints'][n][k], rows[1]['joints'][n][k], places=3)
        self.assertLess(after[1]['joints'][7][1], rows[1]['joints'][7][1])
        self.assertIn('The poses now', act.request('手舉高', 5, rows=rows)[1])
        self.assertNotIn('The poses now', act.request('手舉高', 5)[1])


class Loud(unittest.TestCase):
    """The sound of a finished video. A real small file is written and read."""

    def film(self, folder, volume):
        import av
        import numpy as np
        path = Path(folder) / 'video.mp4'
        with av.open(str(path), 'w') as out:
            pictures, sound = out.add_stream('h264', rate=24), out.add_stream('aac', rate=48000, layout='stereo')
            pictures.width, pictures.height, pictures.pix_fmt = 64, 64, 'yuv420p'
            for n in range(24):
                out.mux(pictures.encode(av.VideoFrame.from_ndarray(np.full((64, 64, 3), n * 9, np.uint8), 'rgb24')))
            for n in range(46):
                at = np.arange(n * 1024, (n + 1) * 1024) / 48000
                frame = av.AudioFrame.from_ndarray(np.tile(np.sin(at * 2764) * volume, (2, 1)).astype(np.float32), 'fltp', 'stereo')
                frame.sample_rate, frame.pts = 48000, n * 1024
                out.mux(sound.encode(frame))
            out.mux(pictures.encode(None))
            out.mux(sound.encode(None))
        return path

    def pictures(self, path):
        import av
        with av.open(str(path)) as film:
            return [bytes(p) for p in film.demux(video=0) if p.size]

    def test_a_quiet_one_becomes_louder_and_its_pictures_stay(self):
        with tempfile.TemporaryDirectory() as folder:
            path = self.film(folder, .01)
            before, now = self.pictures(path), noctq_louder.heard(path)
            self.assertGreater(noctq_louder.louder(path), 15)
            after = noctq_louder.heard(path)
            self.assertAlmostEqual(after[0], noctq_louder.MEAN, delta=2)
            self.assertLess(now[0], after[0])
            self.assertEqual(self.pictures(path), before)
            self.assertEqual([p.name for p in Path(folder).iterdir()], ['video.mp4'])

    def test_a_loud_one_and_one_that_cannot_be_read_stay_as_they_are(self):
        with tempfile.TemporaryDirectory() as folder:
            path = self.film(folder, .9)
            same = path.read_bytes()
            self.assertEqual((noctq_louder.louder(path), path.read_bytes()), (0, same))
            path.write_bytes(b'no video')
            with self.assertLogs('noctq-board', 'WARNING'):
                self.assertEqual(noctq_louder.louder(path), 0)
            self.assertEqual((path.read_bytes(), len(list(Path(folder).iterdir()))), (b'no video', 1))

    def test_how_much_is_added(self):
        self.assertEqual([noctq_louder.gain(*now) for now in ((-50, -30), (-60, -40), (-40, -3), (-10, -1), (-float('inf'), -float('inf')))], [30, 36, 13, 0, 0])
        import numpy as np
        out = noctq_louder.rounded(np.array([0, .5, -.5, 1, -3]))
        self.assertEqual(out[:3].tolist(), [0, .5, -.5])
        self.assertTrue(.6 < out[3] < .9 and -.9 <= out[4] < -.89)


class Making(unittest.TestCase):
    """What is sent, without a workbench."""

    def setUp(self):
        self.enterContext(mock.patch.object(video.CONFIG, 'video_models', dict(MODELS)))

    def test_the_length_is_one_that_the_model_knows(self):
        self.assertEqual([video.length(s) for s in (5, 10)], [124, 243])
        self.assertTrue(all((video.length(s) - 5) % 17 == 0 for s in (1, 2, 5, 7, 10)))

    def test_the_sides_follow_the_picture_and_can_be_divided_by_32(self):
        for picture in ((400, 600), (1920, 1080), (1000, 1000), (3000, 500), None):
            for size in video.SIZES:
                (w, h), kept = video.measures(size, picture)
                self.assertEqual((w % 32, h % 32), (0, 0), (picture, size))
                self.assertTrue(kept[0] <= w and kept[1] <= h)
        self.assertEqual(video.measures('tall', (1920, 1080)), ((800, 1216), (800, 1200)))
        self.assertEqual(video.measures('large', (1344, 768))[0], (1344, 768))

    def test_a_draft_is_what_the_large_one_begins_with(self):
        for picture in ((400, 600), (1920, 1080), (1000, 1000)):
            small, large = video.measures('draft', picture)[0], video.measures('large', picture)[0]
            draft = video.graph(item(size='draft', drawn=small, shown=small), ['1.png'])
            grown = video.graph(item(size='large', drawn=large, shown=large), ['1.png', '2.png'])
            for name in ('start', 'noise', 'guide', 'way', 'steps', 'draw', 'image0'):
                self.assertEqual(draft[name], grown[name], (picture, name))
            self.assertNotIn('draw2', draft)
            self.assertEqual(grown['frames']['inputs']['samples'], ['draw2', 0])
            self.assertEqual(grown['heard']['inputs']['samples'], ['draw', 0])

    def test_every_wire_leads_to_a_node(self):
        for more in ({}, {'size': 'tall', 'drawn': [800, 1216], 'shown': [800, 1200]}, {'picture': False}):
            made = video.graph(item(**more), [] if more.get('picture') is False else ['1.png', '2.png'])
            for name, node in made.items():
                for value in node['inputs'].values():
                    if isinstance(value, list):
                        self.assertIn(value[0], made, name)
        self.assertEqual(video.graph(item(), ['1.png'])['clip']['inputs']['clip_name'], 'reader.safetensors')
        self.assertEqual(video.graph(item(reader='free'), ['1.png'])['clip']['inputs']['clip_name'], 'free.safetensors')
        with mock.patch.object(video.CONFIG, 'video_models', {k: MODELS[k] for k in video.NEEDED}):
            plain = video.graph(item(size='large', drawn=[1344, 768], shown=[1344, 768]), ['1.png'])
            self.assertEqual((plain['steps']['inputs']['steps'], 'lora' in plain, 'draw2' in plain), (20, False, False))

    def test_control_is_after_the_lora_and_only_in_the_first_pass(self):
        with mock.patch.object(video, 'control_model', return_value='control.safetensors'):
            for picture in (True, False):
                made = video.graph(item(picture=picture, size='large', poses=poses()), ['1.png', '2.png'] if picture else [], 'dummy.mp4')
                held = made['held']['inputs']
                self.assertEqual((held['model'], held['strength'], held['start_percent'], held['end_percent']), (['lora', 0], 1 if picture else .7, 0, 1))
                self.assertEqual(made['guide']['inputs']['model'], ['held', 0])
                self.assertEqual(made['steps']['inputs']['model'], ['held', 0])
                self.assertEqual(made['guide2']['inputs']['model'], ['lora', 0])
                self.assertEqual(made['patch']['inputs']['name'], 'control.safetensors')
                self.assertEqual(made['moves']['inputs']['video'], ['move', 0])
                self.assertEqual(held['control_video'], ['moves', 0])
                self.assertEqual('first_frame' in made['start']['inputs'], picture)
        self.assertNotIn('held', video.graph(item(poses=poses())))

    def test_the_button_needs_a_file_in_the_video_model_folder(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(video.CONFIG, 'video_dir', Path(folder)):
            self.assertEqual(video.control_model(), '')
            home = Path(folder) / 'model_patches'
            home.mkdir()
            patch = home / 'minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors'
            patch.touch()
            self.assertEqual(video.control_model(), patch.name)
            self.assertIn('data-control="1"', video.render())
            patch.unlink()
            self.assertIn('data-control=""', video.render())

    def test_the_words(self):
        self.assertEqual(video.joined(video.parts('```\n' + TOLD.replace('[Shot 1] ', '') + '\n```')), TOLD)
        self.assertIsNone(video.parts('I cannot help with that.'))
        self.assertIsNone(video.parts(TOLD.partition('non_diegetic')[0]), 'one part is missing')
        self.assertEqual(video.sent(item()), video.FIRST + '\n\n' + TOLD)
        self.assertEqual(video.sent(item(picture=False)), TOLD)
        self.assertEqual(video.sent(item(text='蒸氣上升')), '蒸氣上升', 'an own sentence goes as it is')
        self.assertNotIn('{', video.system(5) + video.system(10))
        self.assertIn('There is no picture', video.system(5, False))
        self.assertNotIn('The picture you see', video.system(5, False))

    def test_the_settings(self):
        self.assertEqual(noctq_config.Config({'video_models': MODELS}).public()['video'], '1')
        self.assertEqual(noctq_config.Config({}).public()['video'], '')
        for wrong in ({'unet': 'a'}, {**MODELS, 'other': 'a'}, {**MODELS, 'vae': ''}):
            with self.assertRaises(noctq_config.ConfigError):
                noctq_config.Config({'video_models': wrong})


class Page(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lab = Environment(cls.enterClassContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)), video_models=MODELS, video_dir='video-models')
        patches = cls.lab.folder / 'video-models/model_patches'
        patches.mkdir(parents=True)
        (patches / 'minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors').touch()
        cls.addClassCleanup(cls.lab.stop)
        cls.lab.start()

    def engine(self, **state):
        self.lab.control(**state)

    def ask(self, **more):
        code, said = self.lab.call('/api/videos', {'words': '蒸氣上升', 'picture': png(), 'way': 'told', 'size': 'draft', 'seconds': 5, **more})
        self.assertEqual(code, 200, said)
        return said['id']

    def until(self, jid, *states):
        for _ in range(400):
            found = next(v for v in self.lab.call('/api/videos')[1]['videos'] if v['id'] == jid)
            if found['state'] in states:
                return found
            time.sleep(.03)
        self.fail(found)

    def test_the_words_are_shown_first_and_then_the_video_is_made(self):
        self.engine(film=TOLD)
        jid = self.ask()
        found = self.until(jid, 'written', 'odd', 'failed')
        self.assertEqual((found['state'], found['text']), ('written', TOLD), found)
        self.assertEqual(self.lab.call(f'/api/videos/{jid}/video.mp4', raw=True)[0], 404)
        self.lab.call('/api/videos/' + jid, {'what': 'make', 'text': TOLD.replace('Steam', 'White steam')})
        found = self.until(jid, 'done', 'failed')
        self.assertEqual(found['state'], 'done', found)
        self.assertIn('White steam', found['sent'])
        self.assertEqual(self.lab.call(f'/api/videos/{jid}/video.mp4', raw=True), (200, b'film'))
        self.assertEqual(self.lab.call(f'/api/videos/{jid}/video.mp4?save=1', raw=True)[0], 200)
        code, larger = self.lab.call('/api/videos/' + jid, {'what': 'larger'})
        self.assertEqual((code, larger['size'], larger['seed'], larger['sent']), (200, 'large', found['seed'], found['sent']))
        self.assertNotEqual(larger['id'], jid, 'the draft stays')
        self.assertEqual(self.until(larger['id'], 'done', 'failed')['state'], 'done')
        code, again = self.lab.call('/api/videos/' + jid, {'what': 'again'})
        self.assertNotEqual(again['seed'], found['seed'])
        self.until(again['id'], 'done')
        self.assertEqual(self.lab.call(f'/api/videos/{jid}/delete', {})[0], 200)
        self.assertEqual(self.lab.call('/api/videos/' + jid, {'what': 'make'}, raw=True)[0], 404)
        self.assertFalse((self.lab.folder / 'data/videos' / jid).exists())

    def test_a_model_that_will_not_write_is_shown_and_there_is_a_way_on(self):
        self.engine(film='I cannot help with that.')
        jid = self.ask()
        found = self.until(jid, 'written', 'odd', 'failed')
        self.assertEqual((found['state'], found['text']), ('odd', 'I cannot help with that.'), found)
        self.lab.call('/api/videos/' + jid, {'what': 'plain'})
        found = self.until(jid, 'done', 'failed')
        self.assertEqual((found['state'], found['sent']), ('done', '蒸氣上升'), found)

    def test_an_engine_that_is_still_busy_is_waited_for(self):
        self.engine(film=TOLD, others=True)
        jid = self.ask()
        time.sleep(2.5)
        self.assertIn(self.until(jid, 'line', 'writing', 'failed', 'written')['state'], ('line', 'writing'))
        self.engine(others=False)
        self.assertEqual(self.until(jid, 'written', 'odd', 'failed')['state'], 'written')

    def test_the_lively_way_asks_nobody_and_needs_no_picture(self):
        found = self.until(self.ask(way='lively', picture=None), 'done', 'failed')
        self.assertEqual((found['state'], found['sent'], found['picture']), ('done', '蒸氣上升', False), found)

    def test_stop(self):
        self.engine(steps_delay=.3)
        self.addCleanup(self.engine, steps_delay=.01)
        one, two = self.ask(way='lively'), self.ask(way='lively')
        self.until(one, 'drawing')
        self.assertEqual(self.until(two, 'line')['state'], 'line', 'one after another')
        self.assertEqual(self.lab.call('/api/videos/' + one, {'what': 'make'})[0], 409)
        self.assertEqual(self.lab.call(f'/api/videos/{one}/delete', {})[0], 409)
        for jid in (two, one):
            self.lab.call(f'/api/videos/{jid}/stop', {})
            self.assertEqual(self.until(jid, 'stopped', 'done', 'failed')['state'], 'stopped')

    def test_poses_reach_the_writer_and_survive_large_and_restart(self):
        import av
        self.engine(film=TOLD)
        jid = self.ask(poses=poses())
        found = self.until(jid, 'written', 'failed')
        self.assertEqual((found['state'], found['poses']), ('written', poses()), found)
        writer = self.lab.control()['last_writer']
        self.assertIn('movement of the person in time order', writer['29']['inputs']['value'])
        self.assertTrue(any('images.image1' in n['inputs'] for n in writer.values()))
        self.lab.call('/api/videos/' + jid, {'what': 'make'})
        found = self.until(jid, 'done', 'failed')
        self.assertEqual(found['state'], 'done', found)
        graph = self.lab.control()['last_film']
        self.assertEqual(graph['guide']['inputs']['model'], ['held', 0])
        path = self.lab.folder / 'data/videos' / jid
        self.assertEqual(json.loads((path / 'about.json').read_text('utf-8'))['poses'], poses())
        with av.open(str(path / 'dummy.mp4')) as film:
            self.assertEqual((film.streams.video[0].width, film.streams.video[0].height), tuple(found['drawn']))
            self.assertEqual(len(list(film.decode(video=0))), video.length(5))
        code, larger = self.lab.call('/api/videos/' + jid, {'what': 'larger'})
        self.assertEqual((code, larger['poses']), (200, poses()))
        large = self.until(larger['id'], 'done', 'failed')
        self.assertEqual(large['state'], 'done', large)
        graph = self.lab.control()['last_film']
        self.assertEqual(graph['guide2']['inputs']['model'], ['lora', 0])
        with av.open(str(self.lab.folder / 'data/videos' / large['id'] / 'dummy.mp4')) as film:
            self.assertEqual((film.streams.video[0].width, film.streams.video[0].height), tuple(video.half(large['drawn'])))
        self.lab.board.kill()
        self.lab.board.start()
        self.assertEqual(self.until(jid, 'done')['poses'], poses())

    def pictures(self, jid, name='video.mp4'):
        import av
        with av.open(str(self.lab.folder / 'data/videos' / jid / name)) as film:
            return [round(float(frame.to_ndarray(format='gray').mean())) for frame in film.decode(video=0)]

    def test_a_video_goes_on(self):
        self.engine(film=TOLD, real_film=True)
        self.addCleanup(self.engine, real_film=False)
        one = self.ask(way='lively')
        self.until(one, 'done', 'failed')
        before = self.pictures(one)
        self.assertEqual(self.lab.call(f'/api/videos/{one}/end.png', raw=True)[1][:4], b'\x89PNG')
        # The second part begins with the end of the first, and the words tell what was there until now.
        two = self.ask(after=one, picture=None, words='蒸氣變大', size='large', poses=poses())
        found = self.until(two, 'written', 'failed')
        self.assertEqual((found['state'], found['size'], len(found['before'])), ('written', 'draft', 1), found)
        writer = self.lab.control()['last_writer']
        self.assertIn('last frame of the video until now', writer['29']['inputs']['value'])
        self.assertIn('蒸氣上升', json.dumps(writer, ensure_ascii=False))
        self.lab.call('/api/videos/' + two, {'what': 'make'})
        found = self.until(two, 'done', 'failed')
        self.assertEqual(found['state'], 'done', found)
        graph = self.lab.control()['last_film']
        self.assertEqual(graph['guide']['inputs']['conditioning'], ['goes0', 0])
        self.assertEqual(graph['start']['inputs']['length'], video.length(5) + 17)
        self.assertNotIn('first_frame', graph['start']['inputs'])
        self.assertNotIn(video.FIRST, graph['start']['inputs']['prompt'])
        for name in ('past0', 'move'):  # ComfyUI reads nothing outside of its input folder.
            self.assertRegex(graph[name]['inputs']['file'], r'^[0-9a-f]{32}\.mp4$')
        whole = self.pictures(two)
        self.assertEqual(len(whole), len(before) + video.length(5) + 17 - reel.OVER)
        self.assertEqual(found['lasts'], round(len(whole) / 24, 1))
        self.assertLessEqual(max(abs(a - b) for a, b in zip(whole, before)), 1)
        self.assertEqual([p.name for p in sorted((self.lab.folder / 'data/videos' / two / 'parts').iterdir())], ['0.mp4', '1.mp4'])
        self.assertEqual(list(self.lab.folder.glob('**/input/*.mp4')), [], 'nothing stays with the engine')
        # A third part, another try of it, and the whole again in large.
        three = self.until(self.ask(after=two, picture=None, way='lively', words='蒸氣散去'), 'done', 'failed')
        self.assertEqual((three['state'], len(three['before'])), ('done', 2), three)
        again = self.until(self.lab.call('/api/videos/' + three['id'], {'what': 'again'})[1]['id'], 'done', 'failed')
        self.assertEqual((again['state'], again['lasts']), ('done', three['lasts']), again)
        self.assertNotEqual(again['seed'], three['seed'])
        large = self.until(self.lab.call('/api/videos/' + three['id'], {'what': 'larger'})[1]['id'], 'done', 'failed')
        self.assertEqual((large['state'], large['lasts'], large['size']), ('done', three['lasts'], 'large'), large)
        graph = self.lab.control()['last_film']
        self.assertEqual((graph['guide']['inputs']['conditioning'], graph['guide2']['inputs']['conditioning']), (['goes0', 0], ['goes1', 0]))
        for wrong in ('x', 3, self.ask()):
            self.assertEqual(self.lab.call('/api/videos', {'words': 'a', 'after': wrong})[0], 400)

    def test_the_helper_poses_the_dummy(self):
        def pose(**more):
            return self.lab.call('/api/dummy', {'words': '揮手', 'seconds': 5, 'ratio': .577, **more})
        self.engine(dummy=json.dumps(SAID))
        code, got = pose(picture=png())
        self.assertEqual(code, 200, got)
        self.assertEqual([row['time'] for row in got['poses']], [0, 2])
        writer = self.lab.control()['last_writer']
        self.assertIn('揮手', json.dumps(writer, ensure_ascii=False))
        self.assertIn('The attached picture', writer['29']['inputs']['value'])
        self.assertEqual(pose(poses=got['poses'], picture=png())[1], got)
        self.assertIn('The poses now', json.dumps(self.lab.control()['last_writer']))
        self.engine(film=TOLD)
        found = self.until(self.ask(poses=got['poses']), 'written', 'failed')
        self.assertEqual((found['state'], found['poses']), ('written', got['poses']), found)
        self.engine(dummy='I cannot help with that.')
        self.assertEqual((pose()[0], pose()[1]['error'][:6]), (400, '動作沒有擺出'))
        for wrong in ({'words': ' '}, {'ratio': 0}, {'ratio': 'a'}, {'seconds': 7}, {'picture': 'x'}, {'poses': [{'time': 1}]}):
            self.assertEqual(pose(**wrong)[0], 400, wrong)

    def test_control_without_a_picture_uses_the_own_sentence(self):
        jid = self.ask(way='lively', picture=None, poses=poses())
        found = self.until(jid, 'done', 'failed')
        self.assertEqual((found['state'], found['sent']), ('done', '蒸氣上升'), found)
        graph = self.lab.control()['last_film']
        self.assertEqual(graph['held']['inputs']['strength'], .7)
        self.assertNotIn('first_frame', graph['start']['inputs'])

    def test_wrong_requests(self):
        for more in ({'words': ' '}, {'size': 'x'}, {'seconds': 99}, {'way': 'x'}, {'seed': -1}, {'picture': '!'}, {'picture': base64.b64encode(b'no').decode()}):
            self.assertEqual(self.lab.call('/api/videos', {'words': 'a', **more})[0], 400, more)
        code, body = self.lab.call('/video', raw=True)
        self.assertEqual(code, 200)
        self.assertNotIn(b'{{', body)
        for name in video.FILES:
            self.assertEqual(self.lab.call('/video/' + name, raw=True)[0], 200)

    def test_what_a_restart_cut_off_is_told(self):
        self.engine(film=TOLD)
        jid = self.ask()
        self.until(jid, 'written')
        about = self.lab.folder / 'data/videos' / jid / 'about.json'
        kept = json.loads(about.read_text('utf-8'))
        about.write_text(json.dumps({**kept, 'state': 'drawing'}), 'utf-8')
        self.lab.board.kill()
        self.lab.board.start()
        found = self.until(jid, 'failed')
        self.assertIn('重新啟動', found['error'])


if __name__ == '__main__':
    unittest.main()
