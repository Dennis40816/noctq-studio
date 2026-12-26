"""Short videos: the words first, then the video, and always a way on when the model writes something else."""
import base64
import io
import json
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
        cls.lab = Environment(cls.enterClassContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)), video_models=MODELS)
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
