"""What the page says about the steps of a task: which model is there, which one has to be loaded, and what it costs."""
import io
import json
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'app')]
import alone  # noqa: E402, F401
import noctq_steps as steps  # noqa: E402
from lab import Environment, picture, png  # noqa: E402
from noctq_config import CONFIG  # noqa: E402

BIG, FAST = 'big:35b', 'fast.basalt'
PICTURE = frozenset((CONFIG.unet, CONFIG.clip, CONFIG.vae))
LONG = '第<number>種畫面：碗放在木桌上，熱氣往上飄，旁邊有一雙筷子和一杯茶，光線從側面照來，背景是安靜的小店，主要顏色是褐色和米色。'
PAIR = json.dumps({'en': 'Soft morning light over a wide calm scene with low contrast.', 'zh': '柔和的晨光照著開闊安靜的場景，對比很低。'}, ensure_ascii=False)


def loads(rows, later=False):
    """'O BUV' for a large model and then the three of a picture."""
    return tidy([row['what'] for row in rows if row['key'] == 'load' and bool(row.get('later')) == later])


def tidy(found):
    """One word for every time that something was loaded, whatever the order of its files. A model that writes alone has a word of its own."""
    out, together = [], ''
    for what in [*found, '|']:
        if what in ('O', 'Q', 'C', '|') or set(what) & set(together):
            out.append(together)
            together = ''
        if what in ('O', 'Q', 'C'):
            out.append(what)
        elif what != '|':
            together = ''.join(sorted(together + what))
    return ' '.join(filter(None, out))


class ForetellingTest(unittest.TestCase):
    """The rules alone, with a card that is made up."""

    def setUp(self):
        for patch in (mock.patch.object(CONFIG, 'large', {'ollama': BIG, 'basalt:fast': FAST}), mock.patch.object(CONFIG, 'helper_clip', 'clip.safetensors'), mock.patch.object(CONFIG, 'comfy_args', []),
                      mock.patch.object(steps, 'TIMES', steps.Times()), mock.patch.object(steps, '_engine', lambda: True), mock.patch.object(steps.noctq_effort, 'usable', lambda *_: None)):
            patch.start()
            self.addCleanup(patch.stop)
        self.there = lambda: steps.Card('image', PICTURE)

    def plan(self, card=None, edit=False, count=1, ready=False, **opts):
        return steps.foretell(card or self.there(), steps.picture(steps.task_of(opts, edit, count, ready)), True)

    def test_who_writes_decides_what_is_loaded(self):
        self.assertEqual(loads(self.plan()), '', 'the words as they are typed')
        self.assertEqual(loads(self.plan(steps.Card())), 'BUV', 'nothing is there')
        self.assertEqual(loads(self.plan(expand=True)), 'UV', 'ComfyUI forgets what the text does not name')
        self.assertEqual(loads(self.plan(expand=True, helper='ollama')), 'O BUV')
        self.assertEqual(loads(self.plan(expand=True, helper='basalt:fast')), 'Q BUV')
        self.assertEqual(loads(self.plan(expand=True, helper='clip')), 'C BUV')
        self.assertEqual(loads(self.plan(expand=True, helper='ollama', ready=True)), '', 'the words are ready')

    def test_a_memory_with_room_keeps_what_the_text_does_not_name(self):
        with mock.patch.object(CONFIG, 'comfy_args', ['--cache-ram', '6.4', '1']), mock.patch.object(steps.noctq_memory, 'sample', lambda: {'free_mib': 9000}):
            self.assertEqual(loads(self.plan(expand=True)), '')
            self.assertEqual(loads(self.plan(expand=True, helper='ollama')), 'O BUV', 'a large model needs the card for itself')

    def test_several_pictures(self):
        self.assertEqual(loads(self.plan(count=4, expand=True)), 'UV', 'the same words are written once')
        self.assertEqual(loads(self.plan(count=3, expand=True, vary=True)), 'UV UV UV')
        rows = self.plan(count=10, expand=True, vary=True, helper='ollama')
        self.assertEqual(loads(rows), 'O BUV O BUV', 'eight texts while it is there')
        short = steps.foretell(self.there(), steps.picture(steps.task_of({'expand': True, 'vary': True, 'helper': 'ollama'}, False, 10)))
        self.assertEqual([(r['key'], r.get('times')) for r in short if r['key'] != 'end'], [('load', 2), ('write', 10), ('load', 2), ('draw', 10)])

    def test_the_same_kind_of_work_goes_on_with_what_is_kept(self):
        talked = steps.Card('talk', large=steps.large_of('ollama', context=32768))
        self.assertEqual(loads(steps.foretell(talked, steps.talk('ollama'), True)), '')
        self.assertEqual(loads(self.plan(talked, expand=True, helper='ollama')), 'O BUV', 'a picture unloads even the same model first')
        self.assertEqual(loads(steps.foretell(steps.Card('vision', large=steps.large_of('ollama')), steps.words('ollama'), True)), '')

    def test_the_answer_names_what_would_save_time(self):
        out = steps.answer({'options': {'expand': True, 'helper': 'ollama'}, 'draw': 20}, self.there())
        self.assertEqual((out['instead']['helper'], out['instead']['saves'] > 25), ('builtin', True))
        self.assertNotIn('instead', steps.answer({'options': {'expand': True}}, self.there()))
        waits = steps.answer({'options': {}}, self.there(), why='前面還有 1 件')['steps']
        self.assertEqual(waits[0], {'key': 'wait', 'id': '', 'note': '前面還有 1 件'})
        for wrong in ({'count': 0}, {'count': True}, {'options': [1]}):
            with self.assertRaises(ValueError):
                steps.answer(wrong, self.there())

    def test_nobody_knows_what_comfyui_has(self):
        rows = self.plan(steps.Card('image', PICTURE, sure=False), expand=True)
        self.assertEqual([(r['what'], r.get('sure')) for r in rows if r['key'] == 'load'], [('B', False), ('UV', None)], 'after the first graph it is certain again')

    def test_the_table_of_all_tasks(self):
        rows = {row['key']: row for row in steps.uses({'writer': 'ollama', 'look': 'builtin', 'talk': 'ollama', 'tell': 'ollama', 'test': 'basalt:fast'})}
        self.assertEqual((rows['draw']['cost'], rows['edit']['cost']), (0, 0))
        self.assertGreaterEqual(rows['write']['cost'], 28)
        self.assertEqual((rows['write']['ids'], loads(rows['write']['way']), rows['test']['same']), (['ollama'], 'O BUV', False))
        self.assertGreater(rows['test']['cost'], 20, 'two large models take turns')
        self.assertLess({r['key']: r for r in steps.uses({'tell': 'ollama', 'test': 'ollama'})}['test']['cost'], 1)

    def test_times_come_from_the_last_pictures(self):
        opts = {'preset': 'quality', 'expand': True, 'expanded': True, 'helper': 'ollama'}
        way = [{'key': 'load', 'id': 'ollama', 'what': 'O', 'leaves': 'image', 's': 40}, {'key': 'write', 'id': 'ollama', 's': 9}, {'key': 'load', 'id': 'image', 'what': 'BUV', 'leaves': 'ollama', 's': 14}, {'key': 'draw', 'id': 'image', 's': 12}, {'key': 'end', 'id': 'image', 's': 2}]
        steps.TIMES.learn(opts, False, {'timing': {'total': 77}, 'way': way})
        self.assertEqual([r['usual'] for r in self.plan(**opts)], [40, 9, 14, 12, 2])
        steps.TIMES.learn(opts, False, {'timing': {'total': 900}, 'retried': True, 'way': [{**s, 's': 300} for s in way]})
        self.assertEqual([r['usual'] for r in self.plan(**opts)], [40, 9, 14, 12, 2], 'one that ComfyUI had to begin again tells nothing')
        steps.TIMES.learn({'preset': 'draft'}, False, {'warm_start': True, 'timing': {'prepare': 1, 'sample': 5, 'decode': .5, 'save': .5, 'total': 7}})
        self.assertEqual([r['usual'] for r in self.plan(preset='draft')], [6, 1], 'a picture from before the steps were kept')


class WayTest(unittest.TestCase):
    """What a running job writes down."""

    def setUp(self):
        self.clock, patch = 0, mock.patch.object(steps, 'LOADED', steps.Loaded())
        patch.start()
        self.addCleanup(patch.stop)
        plan = [{'key': 'load', 'id': 'ollama', 'what': 'O', 'usual': 28, 'leaves': 'image'}, {'key': 'write', 'id': 'ollama', 'usual': 6}, {'key': 'load', 'id': 'image', 'what': 'BUV', 'usual': 12, 'how': 'back', 'leaves': 'ollama'}, {'key': 'draw', 'id': 'image', 'usual': 12}]
        self.way = steps.Way(lambda card: plan, steps.Card(), clock=lambda: self.clock)

    def at(self, seconds, does, *args, **more):
        self.clock = seconds
        getattr(self.way, does)(*args, **more)

    def seen(self):
        return [(s['key'], s['from'], s['to']) for s in self.way.seen]

    def test_a_load_ends_with_the_first_step_of_the_sampler(self):
        self.at(0, 'enter', 'load', 'ollama', what='O')
        self.at(30, 'enter', 'write', 'ollama')
        self.at(35, 'enter', 'load', 'image')
        self.at(36, 'graph', PICTURE)
        self.at(50, 'step', 1)
        self.at(52, 'step', 2)  # One step takes two seconds, so the first one began at 48.
        self.at(100, 'enter', 'end', 'image')
        self.at(103, 'close')
        self.assertEqual(self.seen(), [('load', 0, 30000), ('write', 30000, 35000), ('load', 35000, 48000), ('draw', 48000, 100000), ('end', 100000, 103000)])
        self.assertEqual([s['s'] for s in self.way.kept()], [30, 5, 13, 52, 3])
        self.assertEqual((self.way.kept()[2]['what'], self.way.kept()[2]['leaves']), ('BUV', 'ollama'))

    def test_comfyui_knows_better_what_it_still_has(self):
        steps.LOADED.through({'1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': CONFIG.unet}}}, lambda graph: 'id')
        self.at(0, 'graph', frozenset({CONFIG.unet}))
        self.at(1, 'cached', ['1'])
        self.assertEqual(self.seen(), [('draw', 0, None)])

    def test_a_job_that_did_not_end_well_says_where(self):
        for over in ('halt', 'bad'):
            with self.subTest(over):
                self.setUp()
                self.at(0, 'enter', 'draw', 'image')
                self.at(7, 'close', over)
                self.clock = 90
                view = self.way.view()
                self.assertEqual((view['over'], view['now'], view['seen']), (over, 7000, [{'key': 'draw', 'id': 'image', 'from': 0, 'to': None}]))

    def test_a_graph_that_is_refused_loads_nothing(self):
        loaded = steps.LOADED

        def refuse(graph):
            raise RuntimeError
        with self.assertRaises(RuntimeError):
            loaded.through({'1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'a'}}}, refuse)
        self.assertEqual(loaded.files, frozenset())


class TruthTest(unittest.TestCase):
    """The heart: before every press the workbench is asked what it will load, and then the stand-ins say what they really loaded."""

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name, ollama=True, basalt=True, basalt_models={'models/Fast-35B-Uncensored.basalt': 'Fast'}, turbo_lora='chatrlabs-omni-turbo-8step-fp32.safetensors')
        cls.main.start()
        cls.main.control(loading=.15)  # A load of no time at all would not be noted.
        cls.main.control('ollama_url', delay=.15)
        cls.fast = False  # Whether Basalt runs. Asking a port where nobody listens takes two seconds.
        cls.letters = {cls.main.settings.get(key) or getattr(CONFIG, key): letter for key, letter in (('unet', 'U'), ('clip', 'B'), ('vae', 'V'), ('helper_clip', 'C'), ('turbo_lora', 'L'))}

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def loaded(self, since):
        """What was loaded after this moment, in its order."""
        found = [(at, ''.join(self.letters[f] for f in files)) for at, files in self.main.control()['loaded_at']]
        found += [(at, 'O') for at in self.main.control('ollama_url')['loaded_at']]
        if self.fast:
            found += [(at, 'Q') for at in self.main.control('basalt_url')['loaded_at']]
        return tidy([what for at, what in sorted(found) if at >= since])

    def ask(self, **what):
        code, out = self.main.call('/api/steps', {'whole': True, **what})
        self.assertEqual(code, 200, out)
        return out['steps']

    def press(self, expected, checks=None, count=1, pictures=None, **body):
        """Foretell, press, wait and compare. checks: what the check of the picture loads afterwards."""
        body = {'prompt': '一碗拉麵', 'preset': 'quality', 'keep_warm': 300, **body}
        keep = ('expand', 'helper', 'detail', 'vary', 'preset', 'turbo', 'follow')
        told = self.ask(reference='previous' in body or 'upload' in body, count=count, options={'aspect': '16:9', **{k: body[k] for k in keep if k in body}})
        since = time.time()
        first = self.main.submit(count=count, **body)
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            jobs = self.main.call('/api/jobs')[1]
            new = [j for j in jobs['jobs'][:count]]
            if len(new) == count and new[-1]['id'] == first and all(j['status'] in ('done', 'failed') for j in new) and not (checks is not None and not new[0]['result'].get('followed')):
                break
            time.sleep(.05)
        self.assertEqual({j['status'] for j in new}, {'done'}, new)
        really = self.loaded(since)
        self.assertEqual((loads(told), really), (expected, ' '.join(filter(None, (expected, checks)))), body)
        self.assertEqual(loads(told, True), checks or '', 'what the checks load')
        self.assertEqual(tidy([s['what'] for j in reversed(new) for s in j['result']['way'] if s['key'] == 'load']), expected, 'what the finished pictures say')
        for j in new:
            keys = [s['key'] for s in j['result']['way']]
            self.assertEqual(keys[-2:], ['edit' if 'upload' in body or 'previous' in body else 'draw', 'end'], keys)
        return first

    def shown(self, expected, path, what, helper, **body):
        """The same for something that is only shown."""
        told, since = self.ask(what=what, options={'helper': helper}), time.time()
        code, out = self.main.call(path, {**({'model': helper} if what == 'talk' else {'helper': helper}), **body}, raw=what == 'talk')
        self.assertEqual(code, 200, out)
        self.assertEqual((loads(told), self.loaded(since)), (expected, expected), (path, helper))

    def test_what_is_foretold_is_what_is_loaded(self):
        self.main.control('ollama_url', answer=LONG)
        self.main.call('/api/gpu-release', {})  # What another test left.
        time.sleep(.3)
        first = self.press('BUV')
        self.press('')
        self.press('L', turbo=True)
        self.press('UV', expand=True)
        self.press('', previous=first, prompt='把背景改成晚上')
        self.press('O BUV', expand=True, helper='ollama')
        self.press('C BUV', expand=True, helper='clip')
        type(self).fast = True
        self.press('Q BUV', expand=True, helper='basalt:Fast-35B-Uncensored')
        self.press('O BUV', expand=True, helper='ollama', count=3, vary=True)
        self.press('UV UV', expand=True, count=2, vary=True)
        # The check only needs the text model. Then the picture has to bring the others back.
        self.press('', checks='', follow='builtin')
        self.press('UV', checks='C', follow='clip')
        self.press('BUV')
        # Reading, talking, and words that are only shown.
        self.main.control('ollama_url', answer=PAIR)
        photo = png(picture())
        self.shown('O', '/api/describe', 'read', 'ollama', upload=photo, bilingual=True)
        self.shown('O', '/api/describe', 'read', 'ollama', upload=photo, bilingual=True)
        question = {'messages': [{'role': 'user', 'content': '夕陽要怎麼畫？'}]}
        self.shown('O', '/api/talk', 'talk', 'ollama', **question)
        self.shown('', '/api/talk', 'talk', 'ollama', **question)
        self.main.control('ollama_url', answer=LONG)
        self.press('O BUV', expand=True, helper='ollama')
        self.shown('O', '/api/write-preview', 'words', 'ollama', prompt='一碗拉麵')
        self.shown('', '/api/write-preview', 'words', 'ollama', prompt='一碗拉麵')
        self.press('BUV')
        self.assertEqual(self.main.call('/api/gpu-release', {})[0], 200)
        time.sleep(.3)
        self.press('BUV')
        # Somebody draws in the page of ComfyUI. Then nobody knows what it has, and the workbench says so.
        self.assertNotIn('sure', self.ask(options={})[0])
        body = self.main.call('/image/' + self.press(''), raw=True)[1]
        with Image.open(io.BytesIO(body)) as image:
            graph = json.loads(image.info['prompt'])
        urllib.request.urlopen(urllib.request.Request(self.main.settings['comfy_url'] + '/prompt', data=json.dumps({'prompt': graph}).encode()), timeout=5).close()
        time.sleep(steps.LOOK + 1)
        self.assertEqual([(r['key'], r.get('sure')) for r in self.ask(options={})[:2]], [('load', False), ('draw', None)])

    def test_the_line_and_what_waits(self):
        self.main.control(steps_delay=.1)
        self.addCleanup(self.main.control, steps_delay=.01)
        first = self.main.submit(prompt='一碗拉麵', preset='quality', keep_warm=300)
        self.main.wait(first, ('running',), where=lambda j: j['step'] > 1)
        running = self.main.job(first)
        self.assertEqual((running['way']['seen'][-1]['key'], running['way']['seen'][-1]['to'], running['way'].get('over')), ('draw', None, None), running['way'])
        told = self.main.call('/api/steps', {'options': {}})[1]['steps']
        self.assertEqual((told[0]['key'], told[0]['note'], loads(told)), ('wait', '前面還有 1 張', ''), 'the models of the first one are there')
        self.assertEqual(self.main.call('/api/stop', {'key': first})[0], 202)
        way = self.main.wait(first, ('failed',), where=lambda j: 'over' in j.get('way', ()))['way']
        self.assertEqual((way['over'], way['seen'][-1]['key'], way['seen'][-1]['to']), ('halt', 'draw', None), way)
        self.press('BUV')  # A stop empties the card.

    def test_a_question_that_makes_no_sense(self):
        for wrong in ({'count': 0}, {'count': 'x'}, {'options': 3}):
            self.assertEqual(self.main.call('/api/steps', wrong)[0], 400, wrong)
        rows = self.main.call('/api/steps', {'uses': {'writer': 'ollama', 'tell': 'nobody'}})[1]['uses']
        self.assertEqual([r['ids'] for r in rows if r['key'] in ('write', 'tell')], [['ollama'], ['builtin']], 'a model that is not there counts as the built-in one')


if __name__ == '__main__':
    unittest.main()
