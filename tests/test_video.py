"""Short videos: the words first, then the video, and always a way on when the model writes something else."""
import asyncio
import base64
import contextlib
import io
import json
import math
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_comfy as comfy
import noctq_config
import noctq_gpu as gpu
import noctq_louder
import noctq_stop
import noctq_video as video
import noctq_act as act  # noqa: E402
import noctq_dummy as dummy
import noctq_reel as reel
import noctq_story as story
from lab import Environment
from noctq_lease import Lease

MODELS = {'unet': 'h3.safetensors', 'clip': 'reader.safetensors', 'clip_free': 'free.safetensors', 'vae': 'pictures.safetensors', 'sound': 'sound.safetensors', 'lora': 'fast.safetensors', 'grow': 'grow.safetensors'}
TOLD = ('integrated_multimodal_description: [Shot 1] Watercolor style, a teapot on a table. Steam rises.\n\n'
        'overall_soundscape: Quiet bubbling.\n\nnon_diegetic_music: N/A')

PLAN = {'look': 'Watercolor style, a teapot on a table.',
        'steps': [{'from': 0, 'to': 2, 'zh': '蒸气慢慢升起，鸟飞过来。', 'en': 'Steam rises slowly.'}, {'from': 2, 'to': 5, 'zh': '壺蓋抖動。', 'en': 'The lid shakes.'}],
        'camera': {'zh': '鏡頭不動。', 'en': 'The camera holds a static shot.'}, 'sound': {'zh': '水聲。', 'en': 'Bubbling, loud and close.'}, 'speech': {'zh': '', 'en': ''}, 'music': {'zh': '', 'en': ''}}
WRITTEN = '```json\n' + json.dumps(PLAN, ensure_ascii=False) + '\n```'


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

    def test_the_head_turns_and_the_body_stays(self):
        plain = self.at()
        for name, axis, way in (('left', 0, -1), ('right', 0, 1), ('up', 1, -1), ('down', 1, 1), ('tilt left', 0, -1), ('tilt right', 0, 1)):
            turned = self.at(head=name)
            self.assertGreater((turned[0][axis] - plain[0][axis]) * way, .01, name)
            self.assertEqual(turned[1:14], plain[1:14], name)
        for same in ('straight', None, ['left'], 'backwards'):
            self.assertEqual(self.at(head=same), plain)
        self.assertGreater(self.at(view='left', head='down')[0][1], self.at(view='left')[0][1])

    def test_a_hand_on_the_chin_has_its_elbow_below(self):
        for view in ('front', 'left', 'right'):
            chin = self.at(view=view, left_hand='face')
            self.assertGreater(chin[6][1], chin[7][1] + .04, view)

    def test_folded_hands_meet_before_the_chest(self):
        folded = self.at(right_hand='chest', left_hand='chest')
        self.assertLess(abs(folded[4][0] - folded[7][0]), .02)
        self.assertTrue(folded[1][1] < folded[4][1] < folded[8][1])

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


class Story(unittest.TestCase):
    """The plan of a video, line by line."""

    def test_an_answer_becomes_a_plan_and_the_words_of_h3(self):
        plan = story.read(WRITTEN, 5)
        self.assertEqual(plan['steps'][0]['zh'], '蒸氣慢慢升起，鳥飛過來。', 'always in traditional Chinese')
        self.assertEqual(story.told(plan), 'integrated_multimodal_description: [Shot 1] Watercolor style, a teapot on a table. From 0 to 2 seconds, Steam rises slowly. From 2 to 5 seconds, The lid shakes. The camera holds a static shot.\n\noverall_soundscape: Bubbling, loud and close.\n\nnon_diegetic_music: N/A')
        self.assertTrue(video.parts(story.told(plan)))
        self.assertEqual(story.read(WRITTEN.replace('}]', '},]'), 5), plan, 'a comma too much')
        for text in ('I cannot help with that.', '{}', '{"steps": []}', '{"steps": 3}', '{"steps": [{"from": 0}]}', '[1]', '{"steps": [{', ''):
            self.assertIsNone(story.read(text, 5), text)

    def test_the_steps_fill_the_time(self):
        def marks(*rows, seconds=5):
            plan = story.read(json.dumps({'steps': [{'from': a, 'to': b, 'en': 'x'} for a, b in rows]}), seconds)
            return [(s['from'], s['to']) for s in plan['steps']]
        self.assertEqual(marks((0, 2), (2, 5)), [(0, 2), (2, 5)])
        self.assertEqual(marks((0, 2), (2.5, 5)), [(0, 2.5), (2.5, 5)], 'no gap')
        self.assertEqual(marks((0, 2), (2, 4), seconds=10), [(0, 5), (5, 10)], 'too short')
        self.assertEqual(marks((0, 2), (1, None)), [(0, 2.5), (2.5, 5)], 'no numbers')
        self.assertEqual(marks((3, 2), (1, 0)), [(0, 2.5), (2.5, 5)], 'not in order')

    def test_a_line_that_the_person_wrote(self):
        plan = story.read(WRITTEN, 5)
        after = story.edited(plan, {'s1': '壺蓋跳起來。', 'camera': '鏡頭不動。', 'speech': '她說：「好了。」'}, 5)
        self.assertEqual(story.waiting(after), ['s1', 'speech'])
        self.assertEqual(story.waiting(plan), [], 'the plan before stays')
        self.assertIn('壺蓋跳起來。', story.told(after), 'without English it goes as it is')
        less = story.edited(plan, {'s0': ' '}, 5)
        self.assertEqual([(s['from'], s['to'], s['zh']) for s in less['steps']], [(0, 5, '壺蓋抖動。')])
        for wrong in ({'s0': '', 's1': ''}, {'s9': 'a'}, {'look': 'a'}, {'s0': 3}, []):
            with self.assertRaises(ValueError):
                story.edited(plan, wrong, 5)

    def test_only_what_the_answer_names_changes(self):
        plan = story.read(WRITTEN, 5)
        after, fresh = story.merged(plan, '{"steps": [{"n": 2, "zh": "壺蓋飛起。", "en": "The lid flies up."}, {"n": 7, "zh": "x"}]}', 5)
        self.assertEqual((fresh, after['steps'][1]['en'], after['steps'][0]), (['s1'], 'The lid flies up.', plan['steps'][0]))
        after, fresh = story.merged(plan, '{"camera": {"zh": "推近。", "en": "The camera pushes in."}}', 5)
        self.assertEqual((fresh, after['steps']), (['camera'], plan['steps']))
        mine = story.edited(plan, {'s1': '壺蓋跳起來。'}, 5)
        after, fresh = story.english(mine, '{"steps": [{"n": 2, "zh": "別的字", "en": "The lid jumps."}]}', ['s1'])
        self.assertEqual((after['steps'][1]['zh'], after['steps'][1]['en'], story.waiting(after), fresh), ('壺蓋跳起來。', 'The lid jumps.', [], ['s1']))
        three = [{'from': n, 'to': n + 1, 'zh': '步', 'en': f'step {n}'} for n in range(3)]
        after, fresh = story.merged(plan, json.dumps({'all': True, 'steps': three}), 5)
        self.assertEqual((fresh, after['steps'][-1]['to']), (['s0', 's1', 's2'], 5))
        after, fresh = story.merged(plan, '{"steps": [{"n": 2, "from": 4}]}', 5)
        self.assertEqual([(s['from'], s['to']) for s in after['steps']], [(0, 4), (4, 5)])
        self.assertEqual(story.merged(plan, 'I cannot help with that.', 5), (None, []))
        self.assertEqual(story.merged(plan, '{}', 5), (plan, []))

    def test_missing_english_changes_nothing_else(self):
        plan = story.edited(story.read(WRITTEN, 5), {'s1': '壺蓋跳起來。'}, 5)
        more = {'camera': {'zh': '推近。', 'en': 'The camera pushes in.'}, 'look': 'Oil.', 'who': 'the lid', 'music': {'zh': '鼓', 'en': 'Drums.'}}
        rows = [{'n': 1, 'zh': '別的', 'en': 'Something else.', 'from': 0, 'to': 4}, {'n': 2, 'zh': '別的', 'en': 'The lid jumps.', 'from': 4, 'to': 5}]
        for answer in ({**more, 'steps': rows}, {**more, 'steps': [{k: v for k, v in row.items() if k != 'n'} for row in rows], 'all': True}):
            after, fresh = story.english(plan, json.dumps(answer), ['s1'])
            self.assertEqual(fresh, ['s1'])
            self.assertEqual(after, {**plan, 'steps': [plan['steps'][0], {**plan['steps'][1], 'en': 'The lid jumps.'}]})
        for answer in ({**more, 'steps': [*rows, rows[0]], 'all': True}, more, {'steps': [{'n': 2, 'zh': '別的'}]}, {'steps': 3}):
            self.assertEqual(story.english(plan, json.dumps(answer), ['s1']), (plan, []), 'it goes as the person wrote it')
        self.assertEqual(story.english(plan, 'I cannot help with that.', ['s1']), (None, []))

    def test_what_the_helper_is_told(self):
        for more in ({}, {'picture': False}, {'ending': True}, {'picture': False, 'ending': True}, {'onward': True}, {'onward': True, 'ending': True}, {'poses': True, 'ending': True}):
            text = story.system(5, **more)
            self.assertNotRegex(text, r'\{(?:seconds|count|beginning)\}')
            self.assertEqual(text.count('last frame') > 0, bool(more.get('ending') or more.get('onward')), more)
        self.assertIn('There is no picture', story.system(5, False))
        self.assertIn('5 or 6 steps', story.system(10))
        self.assertNotRegex(story.change(10), r'\{(?:seconds|count)\}')
        self.assertIn('慢一點', story.question(story.read(WRITTEN, 5), '蒸氣上升', '慢一點'))

    def test_the_helper_and_the_movement_of_the_camera(self):
        free, free_end = story.system(5), story.system(5, ending=True)
        self.assertIn('until the young woman is in the right third', free)
        self.assertIn('pans left at slow speed.', free_end)
        for text in (free_end, story.change(5, True)):
            self.assertNotIn(' until the young woman', text, 'the last picture says how it ends')
        for text in (free, story.change(5)):
            self.assertNotIn('amplitude', text)
            self.assertIn('"camera"', text)
        for name in story.CAMERAS:
            text = story.system(5, camera=name)
            self.assertIn(story.aim(name)['en'], text)
            self.assertNotIn('"camera"', text, 'the workbench writes that line')
            self.assertNotRegex(text, r'\{(?:camera|line|who)\}')
            self.assertEqual(text.count('"who"'), 1)

    def test_the_line_of_the_camera(self):
        answer = json.dumps({**PLAN, 'who': 'A small teapot.'})
        plan = story.read(answer, 5, camera='left')
        self.assertEqual(plan['camera']['en'], 'The camera pans left at slow speed until the small teapot is in the right third of the frame, still clearly visible, and a little more of the place at the left has come into view.')
        self.assertIn('往左', plan['camera']['zh'])
        self.assertEqual(story.waiting(plan), [])
        self.assertEqual(story.read(answer, 5, camera='left', ending=True)['camera'], {'zh': '鏡頭慢慢往左。', 'en': 'The camera pans left at slow speed.'})
        self.assertEqual(story.read(WRITTEN, 5, camera='in')['camera']['en'], 'The camera pushes in toward the main subject.', 'the helper named nobody')
        # The other choices, and the way back to what the helper wrote.
        free = story.read(answer, 5)
        self.assertEqual(free['camera'], PLAN['camera'])
        turned = story.aimed(free, 'around')
        self.assertEqual((turned['camera']['en'], free['camera']), ('The camera moves in an arc shot around the small teapot.', PLAN['camera']))
        self.assertEqual(story.aimed(story.aimed(turned, 'up'), '')['camera'], PLAN['camera'])
        self.assertEqual(story.aimed(plan, '')['camera'], {'zh': '', 'en': ''}, 'the helper wrote none')
        self.assertNotIn('The camera', story.told(story.aimed(plan, '')))
        for way, times in (('left', 2), ('right', 2), ('up', 2), ('down', 2), ('static', 1), ('in', 1), ('out', 1), ('around', 1)):
            aimed = story.aimed(plan, way)
            self.assertEqual(story.told(aimed).count(aimed['camera']['en']), times, way)
        self.assertIn('[Shot 1] The camera pans left', story.told(story.aimed(plan, 'left')), 'a slow movement to one side is told first and last')
        self.assertEqual(story.told(story.aimed(plan, 'left', True)).count('The camera'), 1, 'the last picture tells the end')
        asked, fresh = story.merged(turned, '{"camera": {"zh": "跟著它。", "en": "The camera follows it."}}', 5)
        self.assertEqual((fresh, story.aimed(story.aimed(asked, 'in'), '')['camera']['en']), (['camera'], 'The camera follows it.'))
        # The helper repeats the line that was chosen: the choice stays, and the way back too. Another main subject has its name in it.
        again, fresh = story.merged(turned, json.dumps({'camera': {'zh': '繞一圈。', 'en': turned['camera']['en']}}), 5, 'around')
        self.assertEqual((again, fresh), (turned, []))
        other, fresh = story.merged(turned, '{"look": "A brown dog in a room.", "who": "The brown dog."}', 5, 'around')
        self.assertEqual((other['who'], other['camera']['en'], fresh, other['auto']), ('the brown dog', 'The camera moves in an arc shot around the brown dog.', ['camera'], PLAN['camera']))
        self.assertEqual(story.aimed(other, 'in')['camera']['en'], 'The camera pushes in toward the brown dog.')
        self.assertEqual(story.merged(free, '{"who": "the dog"}', 5)[0]['camera'], PLAN['camera'], 'nothing was chosen, so the line of the helper stays')
        self.assertIn('"who": "the small teapot"', story.question(free, 'x'))
        told = story.change(5, False, 'around', 'the small teapot')
        self.assertIn('arc shot around the small teapot. This line stays the same unless', told)
        self.assertIn('pushes in toward', told, 'the person can still ask for another one')
        self.assertNotIn('has chosen', story.change(5))
        # The own words, while a choice has their place.
        own = story.edited(free, {'camera': '鏡頭飛過屋頂。'}, 5)
        own, _ = story.english(own, '{"camera": {"zh": "x", "en": "The camera flies over the roof."}}', ['camera'])
        away = story.aimed(story.aimed(own, 'in'), 'out')
        self.assertEqual((away['own'], away['auto']), (own['camera'], PLAN['camera']))
        self.assertEqual(story.waiting(story.edited(away, {'camera': '鏡頭飛過屋頂。'}, 5)), [], 'they come back with their English')
        helped, _ = story.merged(story.edited(free, {'camera': '鏡頭飛過屋頂。'}, 5), '{"camera": {"zh": "鏡頭飛過屋頂。", "en": "The camera flies over the roof."}}', 5)
        self.assertEqual((helped['camera']['en'], helped['auto']), ('The camera flies over the roof.', PLAN['camera']), 'only the English came')
        self.assertNotIn('own', story.merged(away, '{"camera": {"zh": "跟著它。", "en": "The camera follows it."}}', 5, 'out')[0], 'the last wish is the newer one')
        for name in story.CAMERAS:
            self.assertTrue(all(story.says('It runs. ' + story.aim(name, 'the dog', end)['en'], name) for end in (False, True)))
            self.assertFalse(story.says('It runs. The camera follows it.', name))
        self.assertFalse(story.says('It runs.', ''))
        # A plan from before the choices.
        old = {k: v for k, v in free.items() if k not in ('who', 'auto')}
        self.assertEqual(story.aimed(old, 'out')['camera']['en'], 'The camera pulls out, away from the main subject.')
        self.assertEqual(story.aimed(story.aimed(old, 'out'), '')['camera'], PLAN['camera'])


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
            self.assertIn('>reader<', video.render(), 'a model goes by the name of its file')
            with mock.patch.dict(video.CONFIG.video_models, clip='h3_reader_fp8.safetensors', clip_free='h3_reader_int8.safetensors'):
                self.assertEqual(video.readers(), ['h3_reader_fp8', 'h3_reader_int8'], 'whole names when the short ones are the same')
            patch.unlink()
            self.assertIn('data-control=""', video.render())

    def test_the_words(self):
        self.assertEqual(video.joined(video.parts('```\n' + TOLD.replace('[Shot 1] ', '') + '\n```')), TOLD)
        self.assertIsNone(video.parts('I cannot help with that.'))
        self.assertIsNone(video.parts(TOLD.partition('non_diegetic')[0]), 'one part is missing')
        self.assertEqual(video.sent(item()), video.FIRST + '\n\n' + TOLD)
        self.assertEqual(video.sent(item(picture=False)), TOLD)
        self.assertEqual(video.sent(item(text='蒸氣上升')), '蒸氣上升', 'an own sentence goes as it is')

    def test_a_video_that_ends_with_a_picture(self):
        both, last = item(ending='x'), item(ending='x', picture=False)
        self.assertTrue(video.sent(both).startswith('How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the 5.00-second mark of the target video.\n\nint'))
        self.assertTrue(video.sent(last).startswith('How the reference pictures align with the target video — <Picture 1> (from [Shot 1]) aligns with the 5.00-second mark of the target video.\n\nint'))
        self.assertIn('(from Shot 2)', video.sent({**both, 'text': TOLD.replace('Steam', '[Shot 2] At 00:03.000, steam')}))
        self.assertIn('<Picture 1> (from [Shot 1]) aligns with the 5.92', video.sent({**both, 'before': [{}]}), 'a part that goes on has its beginning from the part before')
        for picture, images in ((True, ['1.png', '2.png']), (False, [])):
            made = video.graph(item(picture=picture, size='large', ending='x'), images, ends=['e.png', 'f.png'])
            self.assertEqual((made['start']['inputs']['last_frame'], made['start2']['inputs']['last_frame'], made['end1']['inputs']['image']), (['end0', 0], ['end1', 0], 'f.png'))
            self.assertEqual('first_frame' in made['start']['inputs'], picture)

    def test_a_workbench_that_closes_stops_nothing(self):
        async def close(over):
            videos = video.Videos(mock.Mock())
            jid = 'b' * 32
            videos.items[jid] = {**item(id=jid, state='new', way='lively', at=1, began=0), 'family': jid}
            videos.start(videos.items[jid], 'film')
            while videos.items[jid]['state'] != 'line':
                await asyncio.sleep(.01)
            videos.over = over
            videos.tasks[jid].cancel()
            await videos.tasks[jid]
            return json.loads((videos.place(videos.items[jid]) / 'about.json').read_text('utf-8'))['state']
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(video.CONFIG, 'data_dir', Path(folder)), mock.patch.object(video.Videos, 'make', lambda *_: time.sleep(.2)):
            self.assertEqual([asyncio.run(close(over)) for over in (False, True)], ['stopped', 'line'])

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
        self.assertEqual(larger['family'], jid, 'they are versions of one wish')
        self.assertEqual(self.until(larger['id'], 'done', 'failed')['state'], 'done')
        code, again = self.lab.call('/api/videos/' + jid, {'what': 'again'})
        self.assertNotEqual(again['seed'], found['seed'])
        self.until(again['id'], 'done')
        self.assertEqual(self.lab.call(f'/api/videos/{jid}/delete', {})[0], 200)
        self.assertEqual(self.lab.call('/api/videos/' + jid, {'what': 'make'}, raw=True)[0], 404)
        self.assertFalse((self.lab.folder / 'data/videos' / jid).exists())

    def test_a_plan_with_a_bracket_too_few_is_asked_for_again(self):
        self.engine(film=[WRITTEN.replace('}]', '}'), WRITTEN])
        found = self.until(self.ask(), 'written', 'odd', 'failed')
        self.assertEqual((found['state'], len(found['plan']['steps'])), ('written', 2), found)

    def test_a_model_that_will_not_write_is_shown_and_there_is_a_way_on(self):
        self.engine(film='I cannot help with that.')
        jid = self.ask()
        found = self.until(jid, 'written', 'odd', 'failed')
        self.assertEqual((found['state'], found['text']), ('odd', 'I cannot help with that.'), found)
        self.lab.call('/api/videos/' + jid, {'what': 'plain'})
        found = self.until(jid, 'done', 'failed')
        self.assertEqual((found['state'], found['sent']), ('done', '蒸氣上升'), found)

    def test_a_plan_is_read_changed_and_made(self):
        self.engine(film=WRITTEN, plan='{"steps": [{"n": 1, "zh": "蒸氣很快升起。", "en": "Steam shoots up."}]}')
        jid = self.ask()
        found = self.until(jid, 'written', 'odd', 'failed')
        self.assertEqual((found['state'], len(found['plan']['steps']), found['waits']), ('written', 2, False), found)
        self.assertIn('From 0 to 2 seconds, Steam rises slowly.', found['sent'])
        self.assertIn('3 or 4 steps', self.lab.control()['last_writer']['29']['inputs']['value'])
        # One sentence changes one line, and the page can show which.
        self.assertEqual(self.lab.call('/api/videos/' + jid, {'what': 'revise', 'say': ' '})[0], 400)
        self.lab.call('/api/videos/' + jid, {'what': 'revise', 'say': '快一點'})
        found = self.until(jid, 'written', 'failed')
        self.assertEqual((found['fresh'], found['plan']['steps'][0]['en'], found['plan']['steps'][1]['en']), (['s0'], 'Steam shoots up.', 'The lid shakes.'), found)
        self.assertIn('快一點', json.dumps(self.lab.control()['last_writer'], ensure_ascii=False))
        # An answer that is no plan changes nothing, and is shown.
        self.engine(plan='I cannot help with that.')
        self.lab.call('/api/videos/' + jid, {'what': 'revise', 'say': '慢一點'})
        after = self.until(jid, 'written', 'failed')
        self.assertEqual((after['plan'], after['miss'], after['fresh']), (found['plan'], 'I cannot help with that.', []))
        # What the person wrote gets its English before the video is made, or goes as it is.
        code, kept = self.lab.call('/api/videos/' + jid, {'what': 'keep', 'rows': {'s1': '壺蓋跳起來。'}})
        self.assertEqual((code, kept['waits'], kept['state']), (200, True, 'written'))
        self.assertEqual(self.lab.call('/api/videos/' + jid, {'what': 'keep', 'rows': {'s9': 'x'}})[0], 409)
        self.lab.call('/api/videos/' + jid, {'what': 'make'})
        done = self.until(jid, 'done', 'failed')
        self.assertIn('壺蓋跳起來。', done['sent'])
        self.assertFalse(done['miss'])
        self.engine(plan='{"steps": [{"n": 2, "zh": "x", "en": "The lid jumps."}]}')
        code, other = self.lab.call('/api/videos/' + jid, {'what': 'make', 'rows': {'s1': '壺蓋跳很高。'}})
        self.assertNotEqual(other['id'], jid, 'the finished one stays')
        other = self.until(other['id'], 'done', 'failed')
        self.assertEqual((other['family'], other['plan']['steps'][1]['zh'], other['plan']['steps'][1]['en']), (jid, '壺蓋跳很高。', 'The lid jumps.'))
        self.assertIn('The lid jumps.', other['sent'])
        # The English can be changed too. Then it alone counts.
        code, plain = self.lab.call('/api/videos/' + jid, {'what': 'keep', 'text': TOLD})
        self.assertEqual((plain['state'], plain['text'], 'plan' in plain), ('written', TOLD, False))

    def test_the_camera_that_was_chosen(self):
        self.engine(film=json.dumps({**PLAN, 'who': 'the teapot'}), plan='{}')
        jid = self.ask(camera='left')
        found = self.until(jid, 'written', 'odd', 'failed')
        self.assertEqual((found['state'], found['camera']), ('written', 'left'), found)
        self.assertIn('pans left at slow speed until the teapot is in the right third', found['sent'])
        self.assertIn('The camera pans left', self.lab.control()['last_writer']['29']['inputs']['value'])

        def keep(jid=jid, **more):
            code, said = self.lab.call('/api/videos/' + jid, {'what': 'keep', **more})
            self.assertEqual(code, 200, said)
            return said
        # Another one changes the line at once, and nobody is asked.
        asked = len(self.lab.control()['asked'])
        turned = keep(camera='down')
        self.assertEqual((turned['state'], turned['camera'], turned['waits'], turned['fresh']), ('written', 'down', False, ['camera']))
        self.assertIn('tilts down', turned['sent'])
        free = keep(camera='')
        self.assertNotIn('camera', free)
        self.assertNotIn('The camera', free['sent'])
        # Own words are none of the choices, and a sentence to the helper can change the line as before.
        keep(camera='in')
        own = keep(rows={'camera': '鏡頭跟著它。'})
        self.assertEqual(('camera' in own, own['waits'], own['plan']['camera']['zh']), (False, True, '鏡頭跟著它。'))
        both = keep(rows={'s1': '壺蓋跳起來。'}, camera='static')
        self.assertEqual((both['camera'], both['plan']['camera']['zh'], both['waits']), ('static', '鏡頭不動。', True))
        self.assertEqual(len(self.lab.control()['asked']), asked)
        self.engine(plan=json.dumps({'camera': {'zh': '鏡頭跟著它。', 'en': 'The camera follows it.'}}))
        self.lab.call('/api/videos/' + jid, {'what': 'revise', 'say': '鏡頭跟著它'})
        said = self.until(jid, 'written', 'failed')
        self.assertEqual(('camera' in said, said['plan']['camera']['en']), (False, 'The camera follows it.'))
        # It is kept with the video and with every other version. The helper is asked for missing English only, so another camera in its answer does not count.
        self.engine(plan=json.dumps({'steps': [{'n': 2, 'zh': '別的', 'en': 'The lid trembles.'}], 'camera': {'zh': '鏡頭向左平移。', 'en': 'The camera pans left.'}}))
        keep(rows={'s1': '壺蓋抖動。'}, camera='around')
        self.lab.call('/api/videos/' + jid, {'what': 'make'})
        done = self.until(jid, 'done', 'failed')
        self.assertEqual((done['camera'], done['plan']['steps'][1]['zh'], 'The lid trembles.' in done['sent'], 'pans left' in done['sent']), ('around', '壺蓋抖動。', True, False))
        self.engine(plan='{}')
        self.assertIn('moves in an arc shot around the teapot.', done['sent'])
        self.assertEqual(keep(camera='around')['id'], jid, 'nothing changed, so there is no other version')
        for what in ('again', 'larger'):
            other = self.until(self.lab.call('/api/videos/' + jid, {'what': what})[1]['id'], 'done', 'failed')
            self.assertEqual((other['state'], other['camera'], other['sent']), ('done', 'around', done['sent']))
        other = keep(camera='out')
        self.assertNotEqual(other['id'], jid, 'the finished one stays')
        self.assertEqual(self.until(jid, 'done')['sent'], done['sent'])
        # Written again, the choice is still there.
        self.lab.call('/api/videos/' + other['id'], {'what': 'write'})
        self.assertIn('pulls out, away from the teapot', self.until(other['id'], 'written', 'failed')['sent'])
        # Another main subject in one sentence: the movement stays the chosen one.
        self.engine(plan=json.dumps({'look': 'A brown dog.', 'who': 'the brown dog'}))
        self.lab.call('/api/videos/' + other['id'], {'what': 'revise', 'say': '主角改成小狗'})
        dog = self.until(other['id'], 'written', 'failed')
        self.assertEqual((dog['camera'], dog['fresh'], 'away from the brown dog' in dog['sent']), ('out', ['camera'], True))
        # The person changed the English, so there is no line for a choice. Nothing is stored that the video would not have.
        text = dog['text'].replace('A brown dog.', 'A black dog.')
        self.assertEqual((keep(other['id'], text=text)['camera'], keep(other['id'], camera='static')['camera']), ('out', 'out'))
        count = len(self.lab.call('/api/videos')[1]['videos'])
        self.lab.call('/api/videos/' + other['id'], {'what': 'make'})
        self.assertEqual(self.until(other['id'], 'done', 'failed')['camera'], 'out')
        self.assertEqual(keep(other['id'], camera='static')['id'], other['id'])
        self.assertEqual(len(self.lab.call('/api/videos')[1]['videos']), count, 'no other version with the same text')
        self.assertNotIn('camera', keep(other['id'], text='A black dog runs.'), 'that text has no such movement')
        for wrong in ('zoom', 3, ['in']):
            self.assertEqual(self.lab.call('/api/videos', {'words': 'a', 'camera': wrong})[0], 400)
            self.assertEqual(self.lab.call('/api/videos/' + other['id'], {'what': 'keep', 'camera': wrong})[0], 400)

    def test_the_camera_without_a_description(self):
        alone = self.until(self.ask(way='lively', camera='in'), 'done', 'failed')
        self.assertEqual((alone['words'], alone['sent']), ('蒸氣上升', '蒸氣上升 The camera pushes in toward the main subject.'))
        self.assertEqual(self.until(self.ask(way='lively', camera='right', last=png()), 'done', 'failed')['sent'], '蒸氣上升 The camera pans right at slow speed.', 'the last picture tells the end')
        self.engine(film='I cannot help with that.')
        jid = self.ask(camera='static')
        self.until(jid, 'odd', 'failed')
        self.lab.call('/api/videos/' + jid, {'what': 'plain'})
        self.assertEqual(self.until(jid, 'done', 'failed')['sent'], '蒸氣上升 The camera holds a perfectly static shot.')

    def test_a_video_from_before_the_choices(self):
        self.engine(film=WRITTEN, plan='{}')
        jid = self.ask(way='lively')
        self.until(jid, 'done', 'failed')
        about = self.lab.folder / 'data/videos' / jid / 'about.json'
        self.lab.board.kill()
        about.write_text(json.dumps({**json.loads(about.read_text('utf-8')), 'way': 'told', 'plan': PLAN, 'text': story.told(PLAN)}, ensure_ascii=False), 'utf-8')
        self.lab.board.start()
        self.assertNotIn('camera', self.until(jid, 'done'))
        new = self.lab.call('/api/videos/' + jid, {'what': 'keep', 'camera': 'up'})[1]
        self.assertIn('tilts up at slow speed until the main subject', new['sent'])
        back = self.lab.call('/api/videos/' + new['id'], {'what': 'keep', 'camera': ''})[1]
        self.assertEqual((back['id'], back['plan']['camera']), (new['id'], PLAN['camera']))

    def test_every_part_of_a_long_video_has_its_own_camera(self):
        first = item(way='lively', camera='left', text='a')
        step = {k: first[k] for k in video.PART if k in first}
        one, two = video.each({**item(text='b'), 'before': [step]})
        self.assertEqual((one['camera'], 'camera' in two), ('left', False))
        one, two = video.each({**item(text='b', camera='up'), 'before': [{k: v for k, v in step.items() if k != 'camera'}]})
        self.assertEqual(('camera' in one, two['camera']), (False, 'up'))

    def test_several_at_once_have_the_same_words_and_other_seeds(self):
        self.engine(film=WRITTEN)
        self.addCleanup(self.engine, steps_delay=.01)
        jid = self.ask(many=3)
        self.until(jid, 'written')
        self.engine(steps_delay=.05)
        self.lab.call('/api/videos/' + jid, {'what': 'make'})
        self.until(jid, 'done', 'failed')
        rows = [v for v in self.lab.call('/api/videos')[1]['videos'] if v['family'] == jid]
        self.assertEqual((len(rows), len({v['seed'] for v in rows}), len({v['sent'] for v in rows})), (3, 3, 1))
        for v in rows:
            self.assertEqual(self.until(v['id'], 'done', 'failed')['state'], 'done')
        lively = self.ask(way='lively', many=2)
        self.until(lively, 'done', 'failed')
        self.assertEqual(sum(v['family'] == lively for v in self.lab.call('/api/videos')[1]['videos']), 2)

    def test_the_last_picture(self):
        self.engine(film=WRITTEN)
        jid = self.ask(last=png((600, 400)), seconds=10)
        found = self.until(jid, 'written', 'failed')
        self.assertEqual((found['state'], found['ending'], found['plan']['steps'][-1]['to']), ('written', True, 10), found)
        self.assertIn('two halves', self.lab.control()['last_writer']['29']['inputs']['value'])
        code, data = self.lab.call(f'/api/videos/{jid}/ending.jpg', raw=True)
        self.assertEqual((code, Image.open(io.BytesIO(data)).size), (200, (600, 400)))
        self.lab.call('/api/videos/' + jid, {'what': 'make'})
        self.assertEqual(self.until(jid, 'done', 'failed')['state'], 'done')
        graph = self.lab.control()['last_film']
        self.assertEqual((graph['start']['inputs']['last_frame'], graph['start']['inputs']['length']), (['end0', 0], 243))
        self.assertIn('10.00-second mark', graph['start']['inputs']['prompt'])
        large = self.until(self.lab.call('/api/videos/' + jid, {'what': 'larger'})[1]['id'], 'done', 'failed')
        self.assertEqual(large['state'], 'done', large)
        self.assertIn('last_frame', self.lab.control()['last_film']['start2']['inputs'])
        alone = self.until(self.ask(picture=None, last=png((600, 400)), way='lively'), 'done', 'failed')
        self.assertGreater(alone['drawn'][0], alone['drawn'][1], 'its shape is that of the last picture')
        self.assertEqual(self.lab.call(f"/api/videos/{self.ask(way='lively')}/ending.jpg", raw=True)[0], 404)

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

    def test_a_video_that_somebody_plays_is_deleted_as_soon_as_that_ends(self):
        def wait(folder):
            for _ in range(300):
                if not folder.exists():
                    return True
                time.sleep(.03)
        home, one, two, lost = self.lab.folder / 'data/videos', *(self.ask(way='lively') for _ in range(3))
        for jid in (one, two, lost):
            self.until(jid, 'done')
        with (home / one / 'video.mp4').open('rb'):
            self.assertEqual(self.lab.call(f'/api/videos/{one}/delete', {}), (200, {'ok': True, 'gone': False}))
            self.assertEqual(self.lab.call(f'/api/videos/{one}/video.mp4', raw=True)[0], 404, 'it is off the list at once')
            self.assertEqual({p.name for p in (home / one).iterdir()}, {'video.mp4', video.GONE})
        self.assertTrue(wait(home / one), 'the film goes later')
        with (home / two / 'video.mp4').open('rb'), (home / two / 'about.json').open('rb'):
            self.lab.call(f'/api/videos/{two}/delete', {})
            self.lab.board.kill()
        (home / lost / 'about.json').unlink()
        self.lab.board.start()
        self.assertNotIn(two, [v['id'] for v in self.lab.call('/api/videos')[1]['videos']])
        self.assertTrue(wait(home / two), 'the next start does it too')
        self.assertTrue((home / lost / 'video.mp4').is_file(), 'a film that only lost its note stays')

    def test_the_covers_are_small_copies(self):
        jid = self.ask(way='lively', picture=png((1920, 1440)))
        self.until(jid, 'done')

        def cover(more=''):
            code, data = self.lab.call(f'/api/videos/{jid}/first.png{more}', raw=True)
            self.assertEqual(code, 200)
            picture = Image.open(io.BytesIO(data))
            return picture.format, picture.size, len(data)
        self.assertEqual([cover(more)[:2] for more in ('', '?w=640', '?w=1280')], [('PNG', (1920, 1440)), ('WEBP', (640, 480)), ('WEBP', (1280, 960))])
        self.assertLess(cover('?w=640')[2], cover()[2])
        self.lab.call(f'/api/videos/{jid}/delete', {})
        self.assertEqual(self.lab.call(f'/api/videos/{jid}/first.png?w=640', raw=True)[0], 404)

    def test_the_list_comes_only_when_it_has_changed(self):
        self.until(self.ask(way='lively'), 'done')

        def look(tag=''):
            request = urllib.request.Request(f'http://127.0.0.1:{self.lab.board_port}/api/videos', headers={'If-None-Match': tag})
            try:
                with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=20) as reply:
                    return reply.status, reply.headers['ETag'], len(reply.read())
            except urllib.error.HTTPError as exc:
                return exc.code, exc.headers['ETag'], len(exc.read())
        code, tag, size = look()
        self.assertEqual((code, size > 100), (200, True))
        self.assertEqual(look(tag), (304, tag, 0))
        self.until(self.ask(way='lively'), 'done')
        code, other, _ = look(tag)
        self.assertEqual((code, other != tag), (200, True))

    def test_half_an_emoji_does_not_take_the_page_away(self):
        jid = self.ask(way='lively', picture=None, words='貓 \ud83d')
        found = self.until(jid, 'done', 'failed')
        self.assertEqual((found['state'], found['words']), ('done', '貓 \ud83d'), found)
        self.assertEqual(self.kept(jid)['words'], '貓 \ufffd', 'an older version can send what lies on the disk')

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
        self.assertEqual((found['state'], found['size'], len(found['before']), found['family']), ('written', 'draft', 1, one), found)
        self.assertEqual((found['before'], found['begins']), ([{'words': '蒸氣上升', 'at': 0}], round(video.length(5) / 24, 2)))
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

    def test_a_long_video_from_a_backup_can_be_changed(self):
        """A backup has neither the parts nor the picture between them, see VIDEO_FILES in noctq_daily.py."""
        self.engine(film=TOLD, real_film=True)
        self.addCleanup(self.engine, real_film=False)
        one = self.ask(way='lively')
        self.until(one, 'done', 'failed')
        two = self.until(self.ask(after=one, picture=None, words='蒸氣變大', way='lively'), 'done', 'failed')
        home = self.lab.folder / 'data/videos' / two['id']
        between, whole = (home / 'last.png').read_bytes(), self.pictures(two['id'])

        def restored():
            (home / 'last.png').unlink(missing_ok=True)
            shutil.rmtree(home / 'parts', ignore_errors=True)

        def change(what):
            restored()
            before = self.lab.control()['prompt']
            code, said = self.lab.call('/api/videos/' + two['id'], {'what': what})
            self.assertEqual(code, 200, said)
            found = self.until(said['id'], 'written', 'done', 'odd', 'failed')
            return found, self.lab.control()['prompt'] - before
        written, _ = change('write')
        self.assertEqual((written['state'], written['error']), ('written', ''))
        self.assertEqual((home.with_name(written['id']) / 'last.png').read_bytes(), between, 'the very picture')
        self.lab.call('/api/videos/' + written['id'], {'what': 'make'})
        self.assertEqual(self.until(written['id'], 'done', 'failed')['state'], 'done')
        self.assertEqual({p.name for p in home.iterdir()}, {'about.json', 'video.mp4', 'first.png'}, 'nothing is cut while the page waits')
        again, films = change('again')
        self.assertEqual((again['state'], again['lasts'], films), ('done', two['lasts'], 1), 'only the last part is drawn')
        self.assertEqual(self.lab.control()['last_film']['start']['inputs']['prompt'], '蒸氣變大')
        after = self.pictures(again['id'])
        self.assertEqual(len(after), len(whole))
        self.assertLessEqual(max(abs(a - b) for a, b in zip(after, whole)), 2)
        larger, films = change('larger')
        self.assertEqual((larger['state'], larger['lasts'], films), ('done', two['lasts'], 2), 'in another size both parts are drawn')
        for made in (written, again, larger):
            self.assertEqual(list(home.with_name(made['id']).glob('whole-*')), [])
        restored()
        three = self.until(self.ask(after=two['id'], picture=None, way='lively', words='蒸氣散去'), 'done', 'failed')
        self.assertEqual((three['state'], len(three['before']), len(self.pictures(three['id']))), ('done', 2, len(whole) + video.length(5) + 17 - reel.OVER))
        # When the film itself cannot be read, the parts are drawn again.
        (home / 'video.mp4').write_bytes(b'no film')
        again, films = change('again')
        self.assertEqual((again['state'], again['lasts'], films), ('done', two['lasts'], 2))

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

    def test_who_poses_the_dummy_waits_its_turn_and_hears_for_whom(self):
        self.engine(dummy=json.dumps(SAID))
        got, key, other = [], 'a' * 32, Lease(self.lab.settings['gpu_lease_dir'], 'other')
        with other.hold('image', wait=10):
            asking = threading.Thread(target=lambda: got.append(self.lab.call('/api/dummy', {'words': '揮手', 'seconds': 5, 'ratio': .577, 'key': key})))
            asking.start()
            end = time.monotonic() + 10
            while not (waits := self.lab.call('/api/turn/' + key)[1]['waits']) and time.monotonic() < end:
                time.sleep(.05)
            self.assertEqual((waits, got), ('顯卡由「other」環境使用中（生圖）', []))
        asking.join(20)
        self.assertEqual((got[0][0], self.lab.call('/api/turn/' + key)), (200, (200, {'waits': ''})), got)

    def test_control_without_a_picture_uses_the_own_sentence(self):
        jid = self.ask(way='lively', picture=None, poses=poses())
        found = self.until(jid, 'done', 'failed')
        self.assertEqual((found['state'], found['sent']), ('done', '蒸氣上升'), found)
        graph = self.lab.control()['last_film']
        self.assertEqual(graph['held']['inputs']['strength'], .7)
        self.assertNotIn('first_frame', graph['start']['inputs'])

    def test_wrong_requests(self):
        for more in ({'words': ' '}, {'size': 'x'}, {'seconds': 99}, {'way': 'x'}, {'seed': -1}, {'many': 0}, {'many': 4}, {'last': '!'}, {'picture': '!'}, {'picture': base64.b64encode(b'no').decode()}):
            self.assertEqual(self.lab.call('/api/videos', {'words': 'a', **more})[0], 400, more)
        code, body = self.lab.call('/video', raw=True)
        self.assertEqual(code, 200)
        self.assertNotIn(b'{{', body)
        for name in video.FILES:
            self.assertEqual(self.lab.call('/video/' + name, raw=True)[0], 200)

    def kept(self, jid):
        """What the disk says about a video."""
        return json.loads((self.lab.folder / 'data/videos' / jid / 'about.json').read_text('utf-8'))

    def drawn_while_somebody_reads(self):
        """A video that became ready while another program had its about.json open. Returns (its id, that file)."""
        self.engine(steps_delay=.1)
        self.addCleanup(self.engine, steps_delay=.01)
        jid = self.ask(way='lively')
        self.until(jid, 'drawing')
        for _ in range(100):
            if self.kept(jid)['state'] == 'drawing':
                break
            time.sleep(.01)
        reader = (self.lab.folder / 'data/videos' / jid / 'about.json').open('rb')
        self.addCleanup(reader.close)
        found = self.until(jid, 'done', 'failed')
        self.assertEqual((found['state'], found['error']), ('done', ''))
        return jid, reader

    def test_a_finished_video_stays_finished_while_somebody_reads_its_note(self):
        jid, reader = self.drawn_while_somebody_reads()
        time.sleep(1.5)
        self.assertEqual((self.until(jid, 'done', 'failed')['state'], self.kept(jid)['state']), ('done', 'drawing'))
        reader.close()
        for _ in range(100):
            if self.kept(jid)['state'] == 'done':
                break
            time.sleep(.05)
        self.assertEqual(self.kept(jid)['state'], 'done', 'it is written down later')
        self.assertEqual([p.name for p in (self.lab.folder / 'data/videos' / jid).glob('*.new')], [])

    def test_a_finished_video_without_its_note_is_found_after_a_restart(self):
        jid, reader = self.drawn_while_somebody_reads()
        self.lab.board.kill()
        reader.close()
        self.assertEqual(self.kept(jid)['state'], 'drawing')
        self.lab.board.start()
        self.assertEqual((self.until(jid, 'done', 'failed')['state'], self.kept(jid)['state']), ('done', 'done'))

    def again(self, engine=False):
        """The workbench is killed and starts again. engine: ComfyUI as well, which then knows nothing any more."""
        self.lab.board.kill()
        if engine:
            self.lab.comfy.kill()
            self.lab.comfy.start()
            self.engine(steps_delay=.1, film=TOLD)
        self.lab.board.start()

    def test_what_waits_and_what_is_drawn_goes_on_after_a_restart(self):
        self.engine(steps_delay=.4)
        self.addCleanup(self.engine, steps_delay=.01)
        before = self.lab.control()['prompt']
        ids = [self.ask(way='lively', words=f'第 {n} 支') for n in range(3)]
        self.until(ids[0], 'drawing')
        time.sleep(.5)
        picture = [self.lab.submit(prompt=f'a boat {n}') for n in range(2)]
        self.again()
        self.assertEqual([self.until(jid, 'drawing', 'line', 'failed')['state'] for jid in ids], ['drawing', 'line', 'line'])
        self.until(ids[0], 'done', 'failed')
        self.engine(steps_delay=.01)
        for jid in ids:
            found = self.until(jid, 'done', 'failed')
            self.assertEqual((found['state'], found['error']), ('done', ''))
            self.assertEqual(self.lab.call(f'/api/videos/{jid}/video.mp4', raw=True), (200, b'film'))
        self.assertEqual(self.lab.wait(picture[1])['status'], 'done', 'a picture waits for the video that ComfyUI still draws')
        films = self.lab.control()['prompt'] - before - sum(self.lab.job(jid)['status'] == 'done' for jid in picture)
        self.assertEqual(films, 3, 'nothing is drawn twice')
        self.assertEqual(self.lab.call('/api/videos')[1]['videos'][0].keys() & {'asked', 'part', 'pid'}, set(), 'the page has no use for them')

    def test_a_video_that_was_finished_while_the_workbench_was_away_is_taken(self):
        self.engine(steps_delay=.1)
        self.addCleanup(self.engine, steps_delay=.01)
        jid = self.ask(way='lively')
        self.until(jid, 'drawing')
        time.sleep(.3)
        self.lab.board.kill()
        time.sleep(1.5)
        self.assertEqual(len(list(self.lab.folder.glob(f'comfy/output/noctq-video-{jid}_*.mp4'))), 1)
        before = self.lab.control()['prompt']
        self.lab.board.start()
        self.assertEqual((self.until(jid, 'done', 'failed')['state'], self.lab.control()['prompt']), ('done', before))

    def test_a_video_that_nobody_knows_any_more_gets_one_more_try(self):
        self.engine(steps_delay=.4)
        self.addCleanup(self.engine, steps_delay=.01)
        jid = self.ask(way='lively')
        self.until(jid, 'drawing')
        time.sleep(.3)
        self.again(engine=True)
        self.engine(steps_delay=.4)
        before = self.lab.control()['prompt']
        for _ in range(600):
            if self.lab.control()['prompt'] > before:
                break
            time.sleep(.03)
        time.sleep(.3)
        self.assertEqual(self.until(jid, 'drawing', 'failed')['state'], 'drawing')
        self.again(engine=True)
        found = self.until(jid, 'done', 'failed')
        self.assertEqual(found['state'], 'failed')
        self.assertIn('重新啟動', found['error'])
        self.lab.call('/api/videos/' + jid, {'what': 'make'})
        self.assertEqual(self.until(jid, 'done', 'failed')['state'], 'done')
        self.assertNotIn('tried', self.kept(jid)['asked'], 'a press begins anew')

    def shows(self, jid, note, *states):
        """It waits, says why, and holds up no update."""
        for _ in range(500):
            found = next(v for v in self.lab.call('/api/videos')[1]['videos'] if v['id'] == jid)
            if found['note'] == note or found['state'] == 'failed':
                break
            time.sleep(.03)
        self.assertEqual((found['note'], found['state'] in states), (note, True), found)
        for _ in range(100):  # The other videos have only just begun to wait.
            health = self.lab.call('/health')[1]
            if not health['busy']:
                break
            time.sleep(.03)
        self.assertEqual((health['busy'], health['working']), (False, False))

    def stopped_at_once(self, jid):
        self.lab.call(f'/api/videos/{jid}/stop', {})
        time.sleep(1)
        self.assertEqual(self.until(jid, 'line', 'writing', 'drawing', 'stopped', 'failed')['state'], 'stopped')

    def test_videos_wait_for_the_work_of_somebody_else_in_their_order(self):
        self.engine(film=TOLD, others=True)
        self.addCleanup(self.engine, others=False)
        ids = [self.ask(way='lively', words=f'第 {n} 支') for n in range(4)]
        words = self.ask()
        for _ in range(2):
            self.shows(ids[0], gpu.OUTSIDE, 'line')
            self.shows(words, gpu.OUTSIDE, 'line')
            self.again()
        self.shows(ids[0], gpu.OUTSIDE, 'line')
        self.stopped_at_once(ids[1])
        self.stopped_at_once(ids[0])
        self.shows(ids[2], gpu.OUTSIDE, 'line')
        self.engine(others=False)
        self.assertEqual([self.until(jid, 'done', 'failed')['state'] for jid in ids[2:]], ['done', 'done'])
        self.assertLess(self.kept(ids[2])['began'], self.kept(ids[3])['began'])
        self.assertEqual(self.until(words, 'written', 'odd', 'failed')['state'], 'written')

    def test_a_video_behind_a_picture_from_before_the_restart_keeps_its_place(self):
        """ComfyUI still draws that picture. This is our own work, so the video stands in the line of the card and blames nobody else."""
        self.engine(steps_delay=.3)
        self.addCleanup(self.engine, steps_delay=.01)
        first = self.lab.submit(prompt='a boat')
        self.lab.wait(first, ('running',), where=lambda job: job['step'])
        jid = self.ask(way='lively')
        later = [self.lab.submit(prompt=f'a boat {n}') for n in range(3)]
        self.again()
        notes = set()
        for _ in range(600):
            found = next(v for v in self.lab.call('/api/videos')[1]['videos'] if v['id'] == jid)
            if found['state'] != 'line':
                break
            notes.add(found['note'])
            time.sleep(.03)
        self.assertNotIn(gpu.OUTSIDE, notes)
        self.assertNotEqual(self.lab.job(later[1])['status'], 'done', 'the video had its turn')
        self.engine(steps_delay=.01)
        self.assertEqual(self.until(jid, 'done', 'failed')['state'], 'done')
        self.assertEqual([self.lab.wait(p)['status'] for p in (first, *later)], ['done'] * 4)

    def cut(self, jid, deaf=False):
        """Both programs ended while this one was drawn, and only the workbench is back. deaf: ComfyUI is up too, but does not answer yet."""
        self.until(jid, 'drawing')
        time.sleep(.3)
        self.lab.board.kill()
        self.lab.comfy.kill()
        self.addCleanup(lambda: self.lab.comfy.process or self.lab.comfy.start())
        if deaf:
            deaf = socket.create_server(('127.0.0.1', self.lab.comfy.port))
            self.addCleanup(deaf.close)
        self.lab.board.start()
        return deaf

    def test_a_video_waits_for_a_comfyui_that_is_not_there_yet(self):
        self.engine(steps_delay=.4)
        first, second = self.ask(way='lively'), self.ask(way='lively', words='第二支')
        self.cut(first)
        self.shows(first, video.AWAY, 'line')
        self.again()  # That costs no try.
        self.shows(first, video.AWAY, 'line')
        self.lab.comfy.start()
        self.assertEqual([self.until(jid, 'done', 'failed')['state'] for jid in (first, second)], ['done', 'done'])
        self.assertEqual(self.lab.control()['prompt'], 2)

    def test_a_video_waits_for_a_comfyui_that_does_not_answer_yet(self):
        self.engine(steps_delay=.4)
        jid = self.ask(way='lively')
        deaf = self.cut(jid, deaf=True)
        self.shows(jid, video.AWAY, 'drawing')
        self.assertEqual((self.kept(jid)['state'], 'tried' in self.kept(jid)['asked']), ('drawing', False), 'ComfyUI may still have it')
        self.stopped_at_once(jid)
        deaf.close()
        self.lab.comfy.start()
        self.engine(steps_delay=.4)
        jid = self.ask(way='lively')
        deaf = self.cut(jid, deaf=True)
        self.shows(jid, video.AWAY, 'drawing')
        deaf.close()
        self.lab.comfy.start()
        self.assertEqual((self.until(jid, 'done', 'failed')['state'], self.lab.control()['prompt']), ('done', 1), 'the one more try')

    def test_a_film_that_is_on_the_disk_needs_no_comfyui(self):
        self.engine(real_film=True, steps_delay=.1)
        jid = self.ask(way='lively')
        self.until(jid, 'drawing')
        time.sleep(.3)
        self.lab.board.kill()
        until = time.monotonic() + 20
        while not (films := list(self.lab.folder.glob(f'comfy/output/noctq-video-{jid}_*.mp4'))) and time.monotonic() < until:
            time.sleep(.05)
        time.sleep(.5)
        self.assertTrue(films)
        self.lab.comfy.kill()
        self.addCleanup(self.lab.comfy.start)
        self.lab.board.start()
        self.assertEqual(self.until(jid, 'done', 'failed', 'line')['state'], 'done')

    def test_a_comfyui_that_falls_silent_while_it_is_asked_keeps_the_video(self):
        """It answered once and then not for UNREACHABLE_LIMIT. The film that it still draws is collected afterwards."""
        videos = video.Videos.__new__(video.Videos)
        videos.cut, videos.gate, told = {'a'}, asyncio.Lock(), []
        videos.say = lambda item, **news: (item.update(news), told.append(news))
        item, asked = {'id': 'a', 'state': 'drawing', 'note': '', 'began': 0, 'pid': 'p', 'part': 0, 'asked': {'work': 'draw'}}, []

        def wait_for(pid, limit):
            asked.append(pid)
            if len(asked) == 1:
                raise comfy.Unreachable('silent')
            return {'status': {'completed': True}, 'outputs': {'save': {'images': [{'filename': 'x.mp4'}]}}}, 0
        silent = [gpu.Away('silent'), None]

        def idle(api):
            if problem := silent.pop(0) if silent else None:
                raise problem

        async def run():
            noctq_stop.current.set(noctq_stop.Generation('a'))
            return await videos.patiently(item, lambda: asyncio.to_thread(videos.collect, item, 0))
        self.enterContext(mock.patch.multiple(video, where=lambda row: Path(folder) / 'x.mp4', require_idle=idle, release_memory=lambda *_, **__: None))
        self.enterContext(mock.patch.multiple(comfy, wait_for=wait_for, api=lambda *_: {}, clear_staged=lambda uid: None))
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(video.LEASE, 'hold', lambda *_, **__: contextlib.nullcontext()):
            (Path(folder) / 'x.mp4').write_bytes(b'film')
            found = asyncio.run(run())
        self.assertEqual((found[0].name, asked, item['state'], 'tried' in item['asked'], [n['note'] for n in told]), ('x.mp4', ['p', 'p'], 'drawing', False, [video.AWAY, video.BACK]))

    def test_words_that_waited_for_the_engine_are_written_after_a_restart(self):
        self.engine(film=TOLD, others=True)
        self.addCleanup(self.engine, others=False)
        jid = self.ask()
        self.until(jid, 'line')
        self.again()
        self.engine(others=False)
        found = self.until(jid, 'written', 'done', 'odd', 'failed')
        self.assertEqual((found['state'], found['text']), ('written', TOLD))

    def test_a_long_video_goes_on_with_the_part_that_was_drawn(self):
        self.engine(real_film=True, steps_delay=.01)
        self.addCleanup(self.engine, real_film=False, steps_delay=.01)
        one = self.ask(way='lively')
        self.until(one, 'done')
        two = self.until(self.ask(after=one, picture=None, way='lively', words='蒸氣變大'), 'done', 'failed')
        self.engine(steps_delay=.3)
        before = self.lab.control()['prompt']
        jid = self.lab.call('/api/videos/' + two['id'], {'what': 'larger'})[1]['id']
        for part in (0, 1):  # Once in every part.
            for _ in range(900):
                if self.lab.control()['prompt'] == before + part + 1 and self.kept(jid).get('part') == part and self.kept(jid)['pid']:
                    break
                time.sleep(.03)
            else:
                self.fail(self.kept(jid))
            self.again()
        found = self.until(jid, 'done', 'failed')
        self.assertEqual((found['state'], found['lasts'], self.lab.control()['prompt'] - before), ('done', two['lasts'], 2), found)
        self.assertEqual(self.pictures(jid)[:100], self.pictures(jid, 'parts/0.mp4')[:100])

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
