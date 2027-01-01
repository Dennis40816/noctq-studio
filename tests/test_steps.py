"""What the page says about the steps of a task: which model is there, which one has to be loaded, and what it costs."""
import io
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'app')]
import alone  # noqa: E402, F401
import noctq_comfy  # noqa: E402
import noctq_steps as steps  # noqa: E402
from lab import Environment, picture, png  # noqa: E402
from noctq_config import CONFIG  # noqa: E402
from noctq_lease import Lease  # noqa: E402

BIG, FAST = 'big:35b', 'fast.basalt'
PICTURE = frozenset((CONFIG.unet, CONFIG.clip, CONFIG.vae))
LONG = '第<number>種畫面：<scene>主要顏色是褐色和米色。'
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
                      mock.patch.object(noctq_comfy, 'KEEPS_LAST', True), mock.patch.object(steps, 'TIMES', steps.Times()), mock.patch.object(steps, '_engine', lambda: True), mock.patch.object(steps.noctq_effort, 'usable', lambda *_: None)):
            patch.start()
            self.addCleanup(patch.stop)
        self.there = lambda: steps.Card('image', PICTURE, drawn=PICTURE)

    def alone(self):
        """A text names only its own model, as it was before KEEPS_LAST."""
        return mock.patch.object(noctq_comfy, 'KEEPS_LAST', False)

    def plan(self, card=None, edit=False, count=1, ready=False, **opts):
        return steps.foretell(card or self.there(), steps.picture(steps.task_of(opts, edit, count, ready)), True)

    def test_who_writes_decides_what_is_loaded(self):
        self.assertEqual(loads(self.plan()), '', 'the words as they are typed')
        self.assertEqual(loads(self.plan(steps.Card())), 'BUV', 'nothing is there')
        self.assertEqual(loads(self.plan(steps.Card(), expand=True)), 'BUV', 'the text needs the first one of them')
        self.assertEqual(loads(self.plan(expand=True)), '', 'the text names the models of the last picture too')
        self.assertEqual(loads(self.plan(expand=True, helper='ollama')), 'O BUV')
        self.assertEqual(loads(self.plan(expand=True, helper='basalt:fast')), 'Q BUV')
        self.assertEqual(loads(self.plan(expand=True, helper='clip')), 'C')
        self.assertNotIn('leaves', self.plan(expand=True, helper='clip')[0], 'nobody has to go for it')
        self.assertEqual(loads(self.plan(expand=True, helper='ollama', ready=True)), '', 'the words are ready')
        self.assertEqual(loads(self.plan(expand=True, helper='ollama', ready=True, vary=True, count=2)), '', 'also those of the second picture')

    def test_the_comparison_with_the_request_has_times_of_its_own(self):
        def takes(**more):
            return next(r['usual'] for r in self.plan(expand=True, helper='basalt:fast', **more) if r['key'] == 'write')
        self.assertEqual(takes(proof=True) - takes(), steps.PROOF)
        steps.TIMES.add(steps.written_as({'helper': 'basalt:fast'}, False), 20)
        self.assertEqual((takes(), takes(proof=True)), (20, steps.WRITING['usual'] + steps.PROOF), 'one is not learned from the other')
        steps.TIMES.add(steps.written_as({'helper': 'basalt:fast', 'proof': True}, False), 31)
        self.assertEqual((takes(), takes(proof=True), loads(self.plan(expand=True, helper='basalt:fast', proof=True))), (20, 31, 'Q BUV'), 'and nothing more is loaded')

    def test_the_time_is_that_of_the_whole_set(self):
        one, four = (sum(r['usual'] or 0 for r in steps.answer({'options': {}, 'draw': 60, 'count': n}, self.there(), [])['steps']) for n in (1, 4))
        self.assertGreater(four, one * 3, 'four pictures take about four times as long')

    def test_a_text_that_names_only_its_own_model(self):
        with self.alone():
            self.assertEqual(loads(self.plan(expand=True)), 'UV', 'ComfyUI forgets what the text does not name')
            rows = self.plan(expand=True, helper='clip')
            self.assertEqual((loads(rows), [r['leaves'] for r in rows if r['key'] == 'load']), ('C BUV', ['image', 'clip']))
            self.assertEqual(loads(self.plan(count=3, expand=True, vary=True)), 'UV UV UV')
            self.assertEqual(loads(steps.foretell(self.there(), [*steps.words('builtin'), *steps.picture(steps.task_of({}, False))], True)), 'UV')

    def test_a_text_keeps_only_what_the_last_picture_had(self):
        fast = PICTURE | {'turbo.safetensors'}
        with mock.patch.object(CONFIG, 'turbo_lora', 'turbo.safetensors'):
            self.assertEqual(loads(self.plan(steps.Card('image', fast, drawn=fast), expand=True, turbo=True)), '')
            self.assertEqual(loads(self.plan(expand=True, turbo=True)), 'L')
        # The model that draws after a figure is no loader that a text names. See LOADERS in noctq_comfy.py.
        with mock.patch.object(CONFIG, 'pose_control', 'pose-control.safetensors'):
            posed = steps.task_of({'expand': True, 'pose': 'x'}, True)
            self.assertEqual(loads(steps.foretell(self.there(), [*steps.picture(posed), *steps.picture(posed)], True)), 'K K')
        self.assertEqual(loads(self.plan(steps.Card('image', PICTURE), expand=True)), 'UV', 'its trained style has another file now, so the text names nothing of it')

    def test_an_automatic_repeat_loads_its_writer_once(self):
        rows = self.plan(edit=True, expand=True, missed=['紅色的帽子'], helper='ollama')
        self.assertEqual((loads(rows), [r['key'] for r in rows if r['key'] != 'load']), ('O BUV', ['write', 'write', 'edit', 'end']))

    def test_a_change_that_waits_for_its_picture_is_a_change(self):
        self.assertEqual([r['key'] for r in self.plan(needs='1', expand=True)], ['write', 'edit', 'end'])

    def test_a_large_model_writes_for_the_jobs_in_line(self):
        large = {'expand': True, 'helper': 'ollama'}

        def line(*wanted):
            tasks = steps.in_line([steps.task_of(*(one if isinstance(one, tuple) else (one, False))) for one in wanted])
            return [task['others'] or ('ready' if task['ready'] else '-') for task in tasks]
        self.assertEqual(line(large, large, large), [2, 'ready', 'ready'])
        self.assertEqual(line(large, (large, True), ({**large, 'vary': True}, True, 3)), [4, 'ready', 'ready'], 'an edit too, and all words of a batch')
        # Those have something to wait for first, or another writer, or nothing to write.
        self.assertEqual(line(large, {**large, 'after': '1'}, {**large, 'needs': '1'}, {**large, 'helpers': [{'file': 'a.png'}]}, {**large, 'style_ref': 'a.png'}, {**large, 'think': 'high'}, {'expand': True}, {}, large), [1, *['-'] * 7, 'ready'])
        self.assertEqual(line(({**large, 'vary': True}, False, 7), large, large, large), [3, 'ready', 'ready', 'ready'])
        self.assertEqual(line(({**large, 'vary': True}, False, 11), large, large, large), [1, 'ready', 1, 'ready'], 'twelve texts at once')
        self.assertEqual(line({'expand': True}, {'expand': True}), ['-', '-'], 'the built-in model stays anyway')
        busy = steps.task_of(large, False)
        rows = steps.answer({'options': large, 'whole': True}, steps.Card(), [busy])['steps']
        self.assertEqual((loads(rows), rows[0]['state'], rows[0]['note']), ('', 'skip', '和前面的一起寫'))
        self.assertEqual(loads(steps.answer({'options': large, 'whole': True}, steps.Card(), [busy, steps.SOMEBODY])['steps']), 'BUV', 'its words are ready all the same')
        rows = steps.tidy(steps.foretell(steps.Card(), steps.picture(steps.in_line([busy, busy, busy])[0])))
        self.assertEqual([(r['times'], r['note']) for r in rows if r['key'] == 'write'], [(3, '連排隊中的 2 件一起寫')])

    def test_pictures_that_help_have_times_of_their_own(self):
        one, two = {'helpers': [{'file': 'a.png'}], 'helper_size': 'small'}, {'helpers': [{'file': 'a.png'}, {'file': 'b.png'}], 'helper_size': 'small'}
        steps.TIMES.learn(one, True, {'timing': {'total': 30}, 'way': [{'key': 'edit', 'id': 'image', 's': 27}]})
        for opts, seconds in ((one, 27), (two, None), ({**one, 'helper_size': 'original'}, None), ({}, None)):
            self.assertEqual(self.plan(edit=True, **opts)[0]['usual'], seconds, opts)

    def test_a_memory_with_room_keeps_what_the_text_does_not_name(self):
        with mock.patch.object(CONFIG, 'comfy_args', ['--cache-ram', '6.4', '1']), mock.patch.object(steps.noctq_memory, 'sample', lambda: {'free_mib': 9000}):
            self.assertEqual(loads(self.plan(expand=True)), '')
            self.assertEqual(loads(self.plan(expand=True, helper='ollama')), 'O BUV', 'a large model needs the card for itself')

    def test_several_pictures(self):
        self.assertEqual(loads(self.plan(count=4, expand=True)), '', 'the same words are written once')
        self.assertEqual(loads(self.plan(count=3, expand=True, vary=True)), '')
        self.assertEqual(loads(self.plan(count=3, expand=True, vary=True, helper='clip')), 'C C C', 'a picture does not name the other text model')
        rows = self.plan(count=10, expand=True, vary=True, helper='ollama')
        self.assertEqual(loads(rows), 'O BUV', 'ten texts while it is there')
        self.assertEqual(loads(self.plan(count=14, expand=True, vary=True, helper='ollama')), 'O BUV O BUV', 'twelve at the most')
        short = steps.foretell(self.there(), steps.picture(steps.task_of({'expand': True, 'vary': True, 'helper': 'ollama'}, False, 14)))
        self.assertEqual([(r['key'], r.get('times')) for r in short if r['key'] != 'end'], [('load', 2), ('write', 14), ('load', 2), ('draw', 14)])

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
        def rows(**opts):
            return [(r['what'], r.get('sure')) for r in self.plan(steps.Card('image', sure=False, drawn=PICTURE), **opts) if r['key'] == 'load']
        self.assertEqual(rows(expand=True), [('B', False), ('UV', False)], 'the text only names them, and they stay when they are there')
        self.assertEqual(rows(expand=True, helper='ollama'), [('O', None), ('BUV', None)], 'whatever was there has left')
        with self.alone():
            self.assertEqual(rows(expand=True), [('B', False), ('UV', None)], 'after the first graph it is certain again')

    def test_the_table_of_all_tasks(self):
        rows = {row['key']: row for row in steps.uses({'writer': 'ollama', 'look': 'builtin', 'talk': 'ollama', 'tell': 'ollama', 'test': 'basalt:fast'})}
        self.assertEqual((rows['draw']['cost'], rows['edit']['cost']), (0, 0))
        self.assertGreaterEqual(rows['write']['cost'], 28)
        self.assertEqual((rows['write']['ids'], loads(rows['write']['way']), rows['test']['same']), (['ollama'], 'O BUV', False))
        self.assertGreater(rows['test']['cost'], 20, 'two large models take turns')
        self.assertLess({r['key']: r for r in steps.uses({'tell': 'ollama', 'test': 'ollama'})}['test']['cost'], 1)
        self.assertFalse({'tell', 'test'} & {r['key'] for r in steps.uses({'writer': 'ollama'})}, 'nobody knows yet which ones a training takes')

    def test_the_table_when_nothing_is_kept(self):
        rows = {row['key']: row for row in steps.uses({'writer': 'ollama', 'look': 'builtin', 'tell': 'builtin', 'test': 'builtin', 'keep': 0})}
        self.assertEqual((rows['draw']['cost'], rows['edit']['cost']), (7.9, 7.9), 'every picture loads its models')
        self.assertEqual(rows['write']['cost'], 32, 'only what comes on top of that')
        self.assertEqual(steps.uses({'writer': 'builtin', 'keep': 0})[2]['cost'], 0, 'the text model would be loaded for the picture too')
        for seconds in (0, 300):  # What the settings say about the models after a text.
            with self.subTest(seconds), mock.patch.object(CONFIG, 'keep_warm_seconds', seconds):
                def read(keep, writer='builtin'):
                    return next((row['gone'], row['cost'], row['back']) for row in steps.uses({'writer': writer, 'keep': keep}) if row['key'] == 'read')
                self.assertEqual(read(300), (False, 0, False), 'it leaves what it found')
                self.assertEqual(read(300, 'clip'), (False, 7, False))
                self.assertEqual(read(0), (not seconds, 0 if seconds else 4.5, True))
                with self.alone():
                    self.assertEqual((read(300), read(300, 'clip')), ((False, 3.4, True), (False, 14.9, True)))

    def test_somebody_comes_between_two_pictures(self):
        first = steps.task_of({}, False)
        self.assertEqual(loads(steps.answer({'options': {}, 'whole': True}, self.there(), [first])['steps']), '')
        self.assertEqual(loads(steps.answer({'options': {}, 'whole': True}, self.there(), [first, steps.SOMEBODY])['steps']), 'BUV')
        self.assertEqual(loads(steps.answer({'options': {}, 'whole': True}, self.there(), [first, steps.SOMEBODY, first])['steps']), '', 'the one after it has brought them back')

    def test_the_running_job_says_the_same_time_as_the_plan(self):
        """The page knows the usual time of a kind that was never drawn here, and the server alone does not."""
        opts = {'preset': 'quality', 'aspect': '1:1'}
        before = steps.answer({'options': opts, 'draw': 37}, self.there())['steps']
        self.assertEqual([r['usual'] for r in before], [34, 3])
        self.assertEqual([r['usual'] for r in self.plan(**opts)], [34, 3])
        self.assertEqual([r['usual'] for r in self.plan(**{**opts, 'preset': 'draft'})], [None, 3], 'another kind has no time')

    def test_times_come_from_the_last_pictures(self):
        opts = {'preset': 'quality', 'expand': True, 'expanded': True, 'helper': 'ollama'}
        way = [{'key': 'load', 'id': 'ollama', 'what': 'O', 'leaves': 'image', 's': 40}, {'key': 'write', 'id': 'ollama', 's': 9}, {'key': 'load', 'id': 'image', 'what': 'BUV', 'leaves': 'ollama', 's': 14}, {'key': 'draw', 'id': 'image', 's': 12}, {'key': 'end', 'id': 'image', 's': 2}]
        steps.TIMES.learn(opts, False, {'timing': {'total': 77}, 'way': way})
        self.assertEqual([r['usual'] for r in self.plan(**opts)], [40, 9, 14, 12, 2])
        steps.TIMES.learn(opts, False, {'timing': {'total': 900}, 'retried': True, 'way': [{**s, 's': 300} for s in way]})
        self.assertEqual([r['usual'] for r in self.plan(**opts)], [40, 9, 14, 12, 2], 'one that ComfyUI had to begin again tells nothing')
        steps.TIMES.learn({'preset': 'draft'}, False, {'warm_start': True, 'timing': {'prepare': 1, 'sample': 5, 'decode': .5, 'save': .5, 'total': 7}})
        self.assertEqual([r['usual'] for r in self.plan(preset='draft')], [6, 1], 'a picture from before the steps were kept')

    def loaded(self, helper, seconds, **more):
        steps.TIMES.learn({'helper': helper}, False, {'timing': {'total': 99}, 'way': [{'key': 'load', 'id': helper, 'what': steps.engine_letter(helper), 'leaves': 'image', 's': seconds, **more}]})

    def first(self, helper, card=None):
        return self.plan(card, expand=True, helper=helper)[0]['usual']

    def test_every_large_model_has_times_of_its_own(self):
        with mock.patch.object(CONFIG, 'large', {'ollama': BIG, 'ollama:small:4b': 'small:4b', 'basalt:fast': FAST}):
            self.loaded('ollama:small:4b', 6)
            self.assertEqual((self.first('ollama:small:4b'), self.first('ollama')), (6, 28), 'a small one says nothing about a large one')
            self.assertEqual(self.first('ollama:small:4b', steps.Card()), 6, 'whoever was there before')

    def test_what_came_to_nothing_tells_no_time(self):
        self.loaded('ollama', 28.4)
        for _ in range(3):
            self.loaded('ollama', .3, bad=True)
        self.assertEqual(self.first('ollama'), 28.4)

    def test_the_start_of_the_engine_is_no_part_of_the_load(self):
        self.loaded('basalt:fast', 44, start=True)
        self.assertEqual(self.first('basalt:fast'), 34)
        with mock.patch.object(steps, '_engine', lambda: False):
            self.assertEqual(self.first('basalt:fast'), 44)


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
        steps.LOADED.through({'1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': CONFIG.unet}}, '6': {'class_type': 'KSampler', 'inputs': {'model': ['1', 0]}}}, lambda graph: 'id')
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

    def test_a_model_that_cannot_be_loaded(self):
        self.at(0, 'told', 'load', 'ollama')
        self.at(.03, 'told', 'failed')  # Not even fifty milliseconds. It is said all the same.
        self.at(1, 'told', 'load', 'ollama')  # The second try is the same step.
        self.at(2, 'told', 'failed')
        self.assertEqual([(s['key'], s['from'], s['to'], s.get('bad')) for s in self.way.view()['seen']], [('load', 0, 2000, True)])
        self.at(2, 'told', 'graph', missing=PICTURE)
        self.at(14, 'told', 'draw', 'image')
        self.at(26, 'close')
        self.assertEqual([(s['key'], s.get('state'), s.get('bad'), s.get('leaves'), s.get('s')) for s in self.way.kept()],
                         [('load', None, True, 'image', 2), ('write', 'none', None, None, None), ('load', None, None, None, 12), ('draw', None, None, None, 12)], 'nobody had to leave for the picture models')

    def test_how_many_texts_of_a_batch_are_ready(self):
        self.at(0, 'told', 'write', 'ollama')
        self.at(5, 'told', 'made', made=1)
        self.assertEqual(self.way.view()['seen'][-1]['made'], 1)
        self.at(9, 'told', 'made', made=2)
        self.at(9, 'told', 'write', 'ollama', times=2)
        self.at(9, 'close')
        self.assertEqual([(s['key'], s['times'], 'made' in s) for s in self.way.kept()], [('write', 2, False)])

    def test_a_drawing_that_is_lost_with_comfyui(self):
        heard, record = [], ({'status': {'completed': True}, 'outputs': {'9': 1}}, 0)
        token = steps.told.set(lambda what, name='', **more: heard.append(what))
        self.addCleanup(steps.told.reset, token)
        with mock.patch.object(noctq_comfy, 'submit', lambda graph: 'id'), mock.patch.object(noctq_comfy, 'wait_for', mock.Mock(side_effect=[noctq_comfy.JobLost(), record])):
            self.assertTrue(noctq_comfy.finished({})[-1], 'it was sent again')
        self.assertEqual(heard, ['graph', 'failed', 'graph'])
        # Then the list has both drawings, and says of the first one that it is lost.
        self.at(0, 'told', 'draw', 'image')
        self.at(8, 'told', 'failed')
        self.at(8, 'told', 'graph', missing=PICTURE)
        self.at(20, 'step', 1)
        self.at(30, 'close')
        self.assertEqual([(s['key'], s.get('bad')) for s in self.way.kept()], [('draw', True), ('load', None), ('draw', None)])

    def test_what_comfyui_says_about_its_work(self):
        ours, other = [1, 'mine', {}, {steps.MARK: True}, []], [2, 'theirs', {}, {'client_id': 'page'}, []]

        def known(kept, newest=ours, running=()):
            loaded = steps.Loaded()
            loaded.last = 'mine'
            answers = {'/queue': {'queue_running': list(running), 'queue_pending': []}, '/history?max_items=1': {newest[1]: {'prompt': newest}} if newest else {}}
            return loaded.known(lambda route, timeout: answers[route], kept), loaded.busy
        self.assertEqual(known(True), (True, False))
        self.assertEqual(known(True, other), (False, False), 'somebody drew in its page')
        self.assertEqual(known(True, None), (False, False), 'it was started again')
        self.assertEqual(known(True, ours, [other]), (False, True), 'somebody draws in its page at this moment')
        self.assertEqual(known(True, ours, [ours]), (True, False), 'our own work is no surprise')

    def test_a_loader_that_nobody_asks_for_keeps_and_loads_nothing(self):
        def graph(*files, beside=()):
            return {**{str(n): {'class_type': 'UNETLoader', 'inputs': {'unet_name': file}} for n, file in enumerate([*files, *beside])}, '20': {'class_type': 'KSampler', 'inputs': {str(n): [str(n), 0] for n in range(len(files))}}}
        loaded, missing = steps.LOADED, []
        token = steps.told.set(lambda what, name='', **more: missing.append(sorted(more['missing'])))
        self.addCleanup(steps.told.reset, token)
        for sent, there in ((graph('a', 'b'), 'ab'), (graph('c', beside='ab'), 'abc'), (graph('c', beside='ax'), 'ac'), (graph('a'), 'a')):
            loaded.through(sent, lambda graph: 'id')
            self.assertEqual(''.join(sorted(loaded.files)), there)
        self.assertEqual((missing, loaded.missing([])), ([['a', 'b'], ['c'], [], []], {'a'}))

    def test_what_a_text_only_names_after_somebody_else_drew(self):
        text = {'2': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'b'}}, '30': {'class_type': 'TextGenerateV2', 'inputs': {'clip': ['2', 0]}}, '101': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'u'}}}
        drawing = {'1': text['101'], '2': text['2'], '6': {'class_type': 'KSampler', 'inputs': {'model': ['1', 0], 'positive': ['2', 0]}}}
        loaded, newest = steps.LOADED, ['mine']

        def api(route, timeout):
            return {newest[0]: {'prompt': [1, newest[0], {}, {}]}} if 'history' in route else {}

        def card():
            now = loaded.card()
            return ''.join(sorted(now.files)), now.sure
        loaded.through(drawing, lambda graph: 'mine', api)
        self.assertEqual(card(), ('bu', True))
        loaded.through(text, lambda graph: 'mine', api)
        self.assertEqual(card(), ('bu', True), 'our own drawing was the last')
        newest[0] = 'theirs'
        loaded.through(text, lambda graph: 'mine', api)
        self.assertEqual(card(), ('b', False), 'whatever they drew, the image model may be gone')
        newest[0] = 'mine'
        loaded.through(text, lambda graph: 'mine', api)
        self.assertEqual(card(), ('b', False), 'and another text does not bring it back')
        loaded.through(drawing, lambda graph: 'mine', api)
        self.assertEqual(card(), ('bu', True))

    def test_a_text_for_another_picture_that_comes_to_nothing(self):
        token = steps.told.set(self.way.told)
        self.addCleanup(steps.told.reset, token)
        self.at(0, 'told', 'write', 'ollama')
        with steps.for_others():
            steps.told.get()('made', made=1)
            steps.told.get()('failed')
        self.assertEqual([(s.get('bad'), s['made']) for s in self.way.view()['seen']], [(None, 1)], 'its own words are there')
        steps.told.get()('failed')
        self.assertTrue(self.way.view()['seen'][0]['bad'])

    def test_a_graph_that_is_refused_loads_nothing(self):
        loaded = steps.LOADED

        def refuse(graph):
            raise RuntimeError
        with self.assertRaises(RuntimeError):
            loaded.through({'1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'a'}}}, refuse)
        self.assertEqual(loaded.files, frozenset())


class TruthTest(unittest.TestCase):
    """The heart: before every press the workbench is asked what it will load, and then the stand-ins say what they really loaded."""
    keeps = '1'

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        with mock.patch.dict(os.environ, NOCTQ_KEEPS_LAST=cls.keeps):  # It is off as shipped, see ShippedTest.
            cls.main = Environment(cls.temporary.name, ollama=True, basalt=True, basalt_models={'models/Fast-35B-Uncensored.basalt': 'Fast'}, turbo_lora='chatrlabs-omni-turbo-8step-fp32.safetensors',
                                   vision_models={'second:35b': 'Second', 'gone:35b': 'Gone'})  # The last one is only in the settings.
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
        self.press('', expand=True)
        self.press('', previous=first, prompt='把背景改成晚上')
        self.press('O BUV', expand=True, helper='ollama')
        self.press('C', expand=True, helper='clip')
        type(self).fast = True
        self.press('Q BUV', expand=True, helper='basalt:Fast-35B-Uncensored')
        self.press('O BUV', expand=True, helper='ollama', count=3, vary=True)
        self.press('', expand=True, count=2, vary=True)
        self.press('C C', expand=True, helper='clip', count=2, vary=True)
        # The check only needs the text model, and the others stay.
        self.press('', checks='', follow='builtin')
        self.press('', checks='C', follow='clip')
        self.press('')
        # Reading, talking, and words that are only shown.
        self.main.control('ollama_url', answer=PAIR)
        photo = png(picture())
        self.shown('O', '/api/describe', 'read', 'ollama', upload=photo, bilingual=True)
        self.shown('', '/api/describe', 'read', 'ollama', upload=photo, bilingual=True)  # It waits a minute for the next one.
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
        self.assertLessEqual(self.main.call('/api/steps', {'options': {}})[1]['until'], steps.CHECK, 'nobody tells the page about that, so it asks again')
        self.assertEqual(self.main.call('/api/write-preview', {'prompt': '一碗拉麵', 'helper': 'builtin'})[0], 200)
        self.assertEqual([(r['key'], r.get('what'), r.get('sure')) for r in self.ask(options={})[:2]], [('load', 'UV', False), ('draw', None, None)], 'a text of our own only tells about its own model')
        # As long as that work runs, a press would fail. So the plan says what it has to wait for.
        self.main.control(steps_delay=.2)
        urllib.request.urlopen(urllib.request.Request(self.main.settings['comfy_url'] + '/prompt', data=json.dumps({'prompt': graph}).encode()), timeout=5).close()
        time.sleep(steps.LOOK + .5)
        out = self.main.call('/api/steps', {'options': {}})[1]
        self.assertEqual((out['steps'][0]['key'], out['steps'][0].get('note'), out['until']), ('wait', 'ComfyUI 的頁面正在跑別的工作，做完才能開始', steps.CHECK))
        self.main.control(steps_delay=.01)
        deadline = time.monotonic() + 30
        while self.ask(options={})[0]['key'] == 'wait' and time.monotonic() < deadline:
            time.sleep(.3)
        self.assertEqual(self.ask(options={})[0]['key'], 'load')

    def test_a_large_model_that_is_gone(self):
        self.main.call('/api/gpu-release', {})  # What another test left.
        time.sleep(.3)
        self.press('BUV')
        self.press('O BUV', expand=True, helper='ollama:second:35b')
        usual = self.ask(options={'expand': True, 'helper': 'ollama:second:35b'})[0]['usual']
        since = time.time()
        job = self.main.wait(self.main.submit(prompt='一碗拉麵', preset='quality', keep_warm=300, expand=True, helper='ollama:gone:35b'))
        self.assertEqual((job['status'], self.loaded(since)), ('done', 'BUV'), 'the picture comes all the same')
        way = job['result']['way']
        self.assertEqual([(s['key'], s['id'], s.get('bad'), s.get('state')) for s in way[:3]], [('load', 'ollama:gone:35b', True, None), ('write', 'ollama:gone:35b', None, 'none'), ('load', 'image', None, None)], way)
        self.assertNotIn('leaves', way[2], 'it was never there')
        told = {helper: self.ask(options={'expand': True, 'helper': helper})[0]['usual'] for helper in ('ollama:gone:35b', 'ollama:second:35b')}
        self.assertEqual(told, {'ollama:gone:35b': steps.SECONDS['O'], 'ollama:second:35b': usual}, 'the error tells no time, neither of this model nor of another one')

    def test_who_gets_the_card_before_the_next_picture(self):
        self.addCleanup(self.main.control, steps_delay=.01)
        self.main.control('ollama_url', answer='好的。')

        def talks():
            self.main.call('/api/talk', {'model': 'ollama', 'messages': [{'role': 'user', 'content': '夕陽要怎麼畫？'}]}, raw=True)

        def another():
            with Lease(self.main.settings['gpu_lease_dir'], 'other').hold('image', wait=60):
                time.sleep(.3)
        for who, task, says in ((talks, 'talk', '對話也在等'), (another, 'image', '還有別的工作在等')):
            with self.subTest(task):
                self.main.control(steps_delay=.15)
                first = self.main.submit(prompt='一碗拉麵', preset='quality', keep_warm=300)
                self.main.wait(first, ('running',), where=lambda j: j['step'] > 1)
                work = threading.Thread(target=who)
                work.start()
                deadline = time.monotonic() + 10
                while not self.main.call('/api/gpu-status')[1]['lease']['waiting'] and time.monotonic() < deadline:
                    time.sleep(.05)
                told = self.ask(options={})
                self.assertEqual((told[0]['note'], loads(told)), ('前面還有 1 張，' + says, 'BUV'))
                since = time.time()
                second = self.main.submit(prompt='一碗熱湯', preset='quality', keep_warm=300)
                after = self.ask(options={})
                self.assertEqual((after[0]['note'], loads(after)), ('前面還有 2 張，' + says, ''), 'the second one brings the models back for the third')
                self.main.control(steps_delay=.01)
                job = self.main.wait(second, seconds=60)
                work.join()
                self.assertEqual(self.loaded(since), 'O BUV' if task == 'talk' else 'BUV')
                self.assertEqual(tidy([s['what'] for s in job['result']['way'] if s['key'] == 'load']), 'BUV')

    def test_the_time_of_the_drawing_is_there_from_the_beginning(self):
        self.main.control(loading=1)
        self.addCleanup(self.main.control, loading=.15)
        self.main.call('/api/gpu-release', {})
        body = {'preset': 'ultra', 'aspect': '1:1'}
        self.main.call('/api/steps', {'options': body, 'draw': 82})
        jid = self.main.submit(prompt='一碗拉麵', keep_warm=300, **body)
        plan = self.main.wait(jid, ('running',), where=lambda j: j.get('way', {}).get('seen', [{}])[-1:] and j['way']['seen'][-1]['key'] == 'load')['way']['plan']
        self.assertEqual([(r['key'], r.get('usual')) for r in plan if r['key'] == 'draw'], [('draw', 79)])
        self.main.wait(jid)

    def test_a_batch_that_is_stopped_while_the_words_are_written(self):
        self.main.control('ollama_url', answer=LONG, delay=.8)
        self.addCleanup(self.main.control, 'ollama_url', delay=.15)
        jid = self.main.submit(prompt='一碗拉麵', preset='quality', keep_warm=300, expand=True, helper='ollama', count=4, vary=True)
        self.main.wait(jid, ('running',), where=lambda j: j['stage'].startswith('補寫第 2 份'))
        self.main.call('/api/stop', {'key': jid})
        way = self.main.wait(jid, ('failed',), where=lambda j: 'over' in j.get('way', ()))['way']
        self.assertEqual((way['seen'][-1]['key'], way['seen'][-1]['to'], way['seen'][-1].get('made')), ('write', None, 1), way)

    def test_the_built_in_model_reads_and_stays(self):
        """A workbench whose settings keep the models after a text too."""
        with mock.patch.dict(os.environ, NOCTQ_KEEPS_LAST='1'):
            self.reads_and_stays('')

    def test_the_same_when_a_text_names_only_its_own_model(self):
        self.reads_and_stays('UV')

    def reads_and_stays(self, loads_after):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder, 'keeps', keep_warm_seconds=300)
            env.start()
            try:
                env.wait(env.submit(prompt='一碗拉麵', preset='quality'))
                env.control(steps_delay=.2, writer=PAIR)
                work = threading.Thread(target=lambda: env.call('/api/describe', {'upload': png(picture()), 'bilingual': True, 'helper': 'builtin'}))
                work.start()
                deadline = time.monotonic() + 10
                while env.call('/api/gpu-status')[1]['lease']['state'] != 'busy' and time.monotonic() < deadline:
                    time.sleep(.05)
                time.sleep(.5)  # Until its graph has begun.
                rows = env.call('/api/steps', {'whole': True, 'options': {'preset': 'quality'}})[1]['steps']
                self.assertEqual((rows[0]['key'], loads(rows)), ('wait', loads_after), 'the text model is there already')
                work.join()
                since = time.time()
                env.wait(env.submit(prompt='一碗熱湯', preset='quality'))
                self.assertEqual(sorted(file for at, files in env.control()['loaded_at'] if at >= since for file in files), sorted([CONFIG.unet, CONFIG.vae] if loads_after else []))
            finally:
                env.stop()

    def test_the_words_of_the_jobs_in_line(self):
        """The large model writes for them too, so the plan of the second one says that nothing is loaded for it."""
        self.main.control('ollama_url', answer=LONG, delay=.8)
        self.addCleanup(self.main.control, 'ollama_url', delay=.15)
        self.main.call('/api/gpu-release', {})
        body, since = {'preset': 'quality', 'expand': True, 'helper': 'ollama'}, time.time()
        first = self.main.submit(prompt='一碗拉麵', keep_warm=300, **body)
        told = self.ask(options=body)
        self.assertEqual((told[0]['note'], told[1]['key'], told[1]['state'], told[1]['note'], loads(told)), ('前面還有 1 張', 'write', 'skip', '和前面的一起寫', ''))
        jobs = [first, self.main.submit(prompt='一碗熱湯', keep_warm=300, **body), self.main.submit(prompt='一杯熱茶', keep_warm=300, **body)]
        done = [self.main.wait(jid, seconds=60) for jid in jobs]
        self.assertEqual(self.loaded(since), 'O BUV')
        ways = [[(s['key'], s.get('times'), s.get('note')) for s in job['result']['way'] if s['key'] not in ('wait', 'end')] for job in done]
        self.assertEqual(ways, [[('load', None, None), ('write', 3, '連排隊中的 2 件一起寫'), ('load', None, None), ('draw', None, None)], *[[('draw', None, None)]] * 2])

    def test_a_job_that_joins_while_the_words_of_another_one_are_written(self):
        """The plan says that its words are written with the others, so they have to be. Else the large model comes once more for it."""
        self.main.control('ollama_url', answer=LONG, delay=.8)
        self.addCleanup(self.main.control, 'ollama_url', delay=.15)
        self.main.call('/api/gpu-release', {})
        body, since = {'preset': 'quality', 'expand': True, 'helper': 'ollama'}, time.time()
        first, second = (self.main.submit(prompt=words, keep_warm=300, **body) for words in ('一碗拉麵', '一碗熱湯'))
        self.main.wait(first, ('running',), where=lambda j: j['stage'].startswith('補寫第 2 件'))
        told = self.ask(options=body)
        self.assertEqual((told[1]['state'], told[1]['note'], loads(told)), ('skip', '和前面的一起寫', ''))
        third = self.main.submit(prompt='一杯熱茶', keep_warm=300, **body)
        done = [self.main.wait(jid, seconds=60) for jid in (first, second, third)]
        self.assertEqual(self.loaded(since), 'O BUV')
        self.assertEqual([[(s['key'], s.get('times')) for s in job['result']['way'] if s['key'] in ('load', 'write')] for job in done], [[('load', None), ('write', 3), ('load', None)], [], []])

    def test_comfyui_that_was_started_again_has_nothing(self):
        """Nobody tells the workbench about that. The plan before the press only says that it may be so, and the list of the picture has to say what was loaded."""
        self.main.call('/api/gpu-release', {})  # What another test left.
        time.sleep(.3)
        self.press('BUV')
        self.press('')
        self.main.comfy.kill()
        self.main.comfy.start()
        self.main.control(loading=.15)
        time.sleep(steps.LOOK)
        self.assertFalse(self.ask(options={})[0]['sure'])
        self.press('BUV')
        self.press('', expand=True)

    def test_a_large_model_that_fails_for_a_job_in_line(self):
        """The words of the first one are there, so its list says nothing of a failure."""
        self.main.control('ollama_url', answer=LONG, delay=.8)
        self.addCleanup(self.main.control, 'ollama_url', answer=LONG, delay=.15, error_line='')
        self.main.call('/api/gpu-release', {})
        body = {'preset': 'quality', 'keep_warm': 300, 'expand': True, 'helper': 'ollama'}
        first, second = self.main.submit(prompt='一碗拉麵', **body), self.main.submit(prompt='一碗熱湯', **body)
        self.main.wait(first, ('running',), where=lambda j: j['stage'].startswith('補寫第 2 件'))
        self.main.control('ollama_url', error_line='out of memory')
        way = self.main.wait(first, seconds=60)['result']['way']
        self.assertEqual([(s['key'], s.get('bad'), s.get('note')) for s in way if s['key'] in ('load', 'write')], [('load', None, None), ('write', None, None), ('load', None, None)], way)
        self.main.wait(second, seconds=60)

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


class ShippedTest(unittest.TestCase):
    """The same as the workbench is shipped: a text names only its own model, so the others of the picture are loaded once more after it."""
    keeps = ''
    setUpClass, tearDownClass = classmethod(TruthTest.setUpClass.__func__), classmethod(TruthTest.tearDownClass.__func__)
    loaded, ask, press, shown = TruthTest.loaded, TruthTest.ask, TruthTest.press, TruthTest.shown

    def test_what_is_foretold_is_what_is_loaded(self):
        self.main.control('ollama_url', answer=LONG)
        first = self.press('BUV')
        self.press('')
        self.press('UV', expand=True)
        self.press('', previous=first, prompt='把背景改成晚上')
        self.press('C BUV', expand=True, helper='clip')
        self.press('O BUV', expand=True, helper='ollama')
        self.press('UV UV', expand=True, count=2, vary=True)
        self.press('', checks='', follow='builtin')
        self.press('UV')


if __name__ == '__main__':
    unittest.main()
