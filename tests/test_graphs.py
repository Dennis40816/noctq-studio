"""Every size and region shape, checked without a server or a model."""
import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image, ImageChops, ImageDraw, PngImagePlugin

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_beside as beside
import noctq_comfy
import noctq_extend as extension
import noctq_graph
import noctq_helper
import noctq_large_region as region
import noctq_reference
import noctq_sizes as sizes
from lab import picture
from noctq_canvas import canvas
from noctq_graph import SHAPING, edit_graph, refine_graph, text_graph
from noctq_region_grow import grow
from noctq_workflow_receipt import _TURBO_MODELS, validate_graph

PREFIX = 'NoctQ_{}_' + 'a' * 32


class Text(unittest.TestCase):
    def test_more_steps_for_one_picture(self):
        token = sizes.fine.set(True)
        try:
            asked = [sizes.text_sampling('quality'), sizes.text_sampling('quality', soft=True), sizes.edit_sampling('draft'),
                     sizes.text_sampling('quality', True), sizes.edit_sampling('quality', True)]
        finally:
            sizes.fine.reset(token)
        self.assertEqual([x['steps'] for x in asked], [40, 40, 40, 8, 8])
        self.assertEqual([sizes.text_sampling('quality')['steps'], sizes.edit_sampling('draft')['steps']], [25, 16])

    def test_every_size_builds_a_graph_that_its_receipt_accepts(self):
        for preset in sizes.TEXT:
            for aspect in sizes.ASPECTS:
                render, output = sizes.text_size(preset, aspect)
                self.assertTrue(all(v % 16 == 0 for v in render), (preset, aspect))
                w, h = (int(v) for v in aspect.split(':'))
                self.assertAlmostEqual(output[0] / output[1] / (w / h), 1, delta=.02)
                for shaping, reuse in ((None, None), (None, .2), (SHAPING, None), (SHAPING, .1)):
                    graph = text_graph('a fox', render=render, output=output, seed=1, steps=25, cfg=3, prefix=PREFIX.format('Wide'), shaping=shaping, reuse=reuse)
                    self.assertEqual('22' in graph, bool(reuse))
                    self.assertEqual(validate_graph(graph, output)[4], list(render))

    def test_a_picture_decoded_in_tiles_can_still_be_replayed(self):
        graph = text_graph('a fox', render=(1920, 1088), output=(1920, 1080), seed=1, steps=25, cfg=3, prefix=PREFIX.format('Wide'))
        tiled = {'samples': ['6', 0], 'vae': ['3', 0], 'tile_size': 512, 'overlap': 64, 'temporal_size': 64, 'temporal_overlap': 8}
        graph['7'] = {'class_type': 'VAEDecodeTiled', 'inputs': tiled}
        del graph['25']
        graph['8']['inputs']['image'] = ['7', 0]
        self.assertEqual(validate_graph(graph, (1920, 1080))[4], [1920, 1088])
        graph['7']['inputs'] = {**tiled, 'tile_size': 64}
        with self.assertRaises(ValueError):
            validate_graph(graph, (1920, 1080))

    def test_a_receipt_with_other_shaping_values_is_refused(self):
        graph = text_graph('a fox', render=(1920, 1088), output=(1920, 1080), seed=1, steps=25, cfg=3,
                           prefix=PREFIX.format('Wide'), shaping={**SHAPING, 'eta': 9.0})
        with self.assertRaises(ValueError):
            validate_graph(graph, (1920, 1080))

    def test_a_receipt_with_too_much_reuse_is_refused(self):
        graph = text_graph('a fox', render=(1920, 1088), output=(1920, 1080), seed=1, steps=25, cfg=3, prefix=PREFIX.format('Wide'), reuse=.9)
        with self.assertRaises(ValueError):
            validate_graph(graph, (1920, 1080))


class Pose(unittest.TestCase):
    """An edit that follows the pose of a photo."""

    def graph(self, **sampling):
        real = noctq_graph.CONFIG
        config = mock.Mock(wraps=real, turbo_lora=min(_TURBO_MODELS), pose_control='control.safetensors', unet=real.unet, clip=real.clip, vae=real.vae)
        with mock.patch.object(noctq_graph, 'CONFIG', config):
            graph = edit_graph('kick', uploads=['b' * 32 + '.png'], encoded=[(1376, 768)], side=1024, seed=7, prefix=PREFIX.format('Ref'), **sampling)
            return noctq_graph.posed(graph, figure='c' * 32 + '.png', base='b' * 32 + '.png', mask='d' * 32 + '.png')

    def test_the_receipt_and_the_page_know_the_control(self):
        about = json.loads(Path(__file__).with_name('node_info.json').read_text(encoding='utf-8'))
        for sampling in (dict(steps=8, cfg=1.0, turbo=True), dict(steps=25, cfg=3.0)):
            graph = self.graph(**sampling)
            self.assertEqual(validate_graph(graph, (1376, 768))[0], 'reference')
            self.assertEqual({n['type'] for n in canvas(graph, about, Canvas.IDENT)['nodes']} & {'ModelPatchLoader', 'ZImageFunControlnet', 'LoadImageMask'},
                             {'ModelPatchLoader', 'ZImageFunControlnet', 'LoadImageMask'})

    def test_a_receipt_with_another_strength_or_file_is_refused(self):
        for key, field, value in (('65', 'strength', 2.0), ('65', 'mask', ['62', 0]), ('63', 'image', '../secret.png')):
            graph = self.graph(steps=8, cfg=1.0, turbo=True)
            graph[key]['inputs'][field] = value
            with self.assertRaises(ValueError):
                validate_graph(graph, (1376, 768))


class Canvas(unittest.TestCase):
    """The ComfyUI page opens a waiting or running job from this. The expected values were read from that page."""
    ABOUT = json.loads(Path(__file__).with_name('node_info.json').read_text(encoding='utf-8'))
    IDENT = '0f8fad5b-d9cb-469f-a165-70867728950e'

    def text(self, **more):
        return text_graph('a fox', render=(1920, 1088), output=(1920, 1080), seed=7, steps=25, cfg=3.0, prefix=PREFIX.format('Wide'), **more)

    def edit(self, pictures, **sampling):
        return edit_graph('make it red', uploads=[c * 32 + '.png' for c in 'bc'[:pictures]], encoded=[(1376, 768)] * pictures, side=1024,
                          seed=7, prefix=PREFIX.format('Ref'), **sampling)

    def nodes(self, graph):
        return {n['id']: n for n in canvas(graph, self.ABOUT, self.IDENT)['nodes']}

    def test_every_node_and_link_of_the_graph_is_on_the_canvas(self):
        for name, graph in {'text': self.text(shaping=SHAPING, reuse=.1), 'edit': self.edit(1, steps=25, cfg=3.0), 'pair': self.edit(2, steps=25, cfg=1.0),
                            'like': self.edit(2, steps=25, cfg=1.0, canvas=(1920, 1088), lead=('a fox', 3))}.items():
            with self.subTest(name):
                made = canvas(graph, self.ABOUT, self.IDENT)
                nodes = {n['id']: n for n in made['nodes']}
                self.assertEqual((made['id'], made['version'], {k: n['type'] for k, n in nodes.items()}),
                                 (self.IDENT, .4, {int(k): n['class_type'] for k, n in graph.items()}))
                wanted = {(int(v[0]), v[1], int(k), slot) for k, n in graph.items() for slot, v in n['inputs'].items() if isinstance(v, list)}
                found = set()
                for ident, source, output, target, slot, kind in made['links']:
                    entry, end = nodes[target]['inputs'][slot], nodes[source]['outputs'][output]
                    self.assertEqual((entry['link'], end['type'], ident in end['links']), (ident, kind, True))
                    found.add((source, output, target, entry['name']))
                self.assertEqual((found, len(made['links'])), (wanted, len(wanted)))
                self.assertEqual((made['last_node_id'], made['last_link_id']), (max(nodes), len(wanted)))

    def test_nodes_go_from_left_to_right_and_never_overlap(self):
        for graph in (self.text(shaping=SHAPING, reuse=.1), self.edit(2, steps=25, cfg=3.0)):
            made = canvas(graph, self.ABOUT, self.IDENT)
            nodes = {n['id']: n for n in made['nodes']}
            for _, source, _, target, *_ in made['links']:
                self.assertLess(nodes[source]['pos'][0] + nodes[source]['size'][0], nodes[target]['pos'][0])
            boxes = [(n['pos'][0], n['pos'][1] - 30, n['pos'][0] + n['size'][0], n['pos'][1] + n['size'][1]) for n in made['nodes']]
            for i, a in enumerate(boxes):
                for b in boxes[:i]:
                    self.assertFalse(a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3], (a, b))

    def test_values_are_in_the_order_that_the_page_reads(self):
        nodes = self.nodes(self.text())
        self.assertEqual(nodes[6]['widgets_values'], [7, 'fixed', 25, 3.0, 'euler', 'simple', 1.0])
        self.assertEqual(nodes[5]['widgets_values'], [1920, 1088, 1])
        self.assertEqual(nodes[4]['widgets_values'][0], 'a fox')

    def test_an_edit_shows_the_pictures_in_use_and_one_free_slot(self):
        for pictures in (1, 2):
            encoder = next(n for n in self.nodes(self.edit(pictures, steps=25, cfg=3.0)).values() if any(i['name'].startswith('images.') for i in n['inputs']))
            slots = [i for i in encoder['inputs'] if i['name'].startswith('images.')]
            self.assertEqual([(i['name'], i['link'] is not None) for i in slots], [(f'images.image_{n}', n <= pictures) for n in range(1, pictures + 2)])

    def test_the_fields_of_a_choice_follow_it(self):
        graph = {'1': {'class_type': 'TextGenerateV2', 'inputs': {'clip': ['2', 0], 'prompt': 'text', 'max_length': 300, 'sampling_mode': 'on',
                                                                  'sampling_mode.temperature': .7, 'sampling_mode.top_k': 20, 'sampling_mode.top_p': .8,
                                                                  'sampling_mode.min_p': .0, 'sampling_mode.repetition_penalty': 1.05,
                                                                  'sampling_mode.presence_penalty': .0, 'sampling_mode.seed': 5, 'mtp': 'off'}},
                 '2': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'a', 'type': 'qwen_image', 'device': 'default'}}}
        self.assertEqual(self.nodes(graph)[1]['widgets_values'], ['text', 300, 'on', .7, 20, .8, .0, 1.05, .0, 5, False, True, 'off'])

    def test_an_unknown_node_is_an_error_and_not_a_wrong_canvas(self):
        with self.assertRaises(KeyError):
            canvas({'1': {'class_type': 'Nothing', 'inputs': {}}}, self.ABOUT, self.IDENT)


class WithTurbo(unittest.TestCase):
    """The settings name no fast model by default."""
    def setUp(self):
        self.enterContext(mock.patch('noctq_graph.CONFIG', mock.Mock(wraps=noctq_graph.CONFIG, turbo_lora=min(_TURBO_MODELS), unet=noctq_graph.CONFIG.unet,
                                                                     clip=noctq_graph.CONFIG.clip, vae=noctq_graph.CONFIG.vae)))


class EightSteps(WithTurbo):
    def text(self, preset='quality', aspect='16:9', **more):
        render, output = sizes.text_size(preset, aspect)
        output = render if more.get('tile') else output
        return text_graph('a fox', render=render, output=output, seed=1, prefix=PREFIX.format('Wide'), **sizes.text_sampling(preset, True), **more), output, render

    def test_every_size_has_a_schedule_and_a_receipt(self):
        for preset in sizes.TEXT:
            for aspect in sizes.ASPECTS:
                for more in ({}, {'tile': True}, {'alpha': True}):
                    graph, output, render = self.text(preset, aspect, **more)
                    self.assertEqual([graph['30']['inputs'][k] for k in ('width', 'height')], list(render))
                    self.assertFalse({'20', '21', '22'} & set(graph), 'nothing shapes or skips a step here')
                    mode, settings, *_ = validate_graph(graph, output)
                    self.assertEqual((settings['steps'], settings['cfg']), (8, 1.0))

    def test_an_edit_uses_the_size_that_the_encoder_gives_it(self):
        for preset in sizes.EDIT:
            side = sizes.edit_side(preset, [(1920, 1080)])
            size = sizes.encoded_size((1920, 1080), side)
            graph = edit_graph('make it red', uploads=['b' * 32 + '.png'], encoded=[size], side=side, seed=1, prefix=PREFIX.format('Ref'), **sizes.edit_sampling(preset, True))
            self.assertEqual([graph['30']['inputs'][k] for k in ('width', 'height')], list(size))
            self.assertEqual(graph['28']['inputs']['model'], ['30', 0], 'the references stay in main memory')
            self.assertEqual(validate_graph(graph, (1920, 1080))[0], 'reference')

    def test_a_refined_picture_takes_four_steps(self):
        render = sizes.refine_size((1920, 1080))
        graph = refine_graph('a fox', upload='b' * 32 + '.png', render=render, seed=1, prefix=PREFIX.format('Ref'), **sizes.refine_sampling(True))
        mode, settings, *_ = validate_graph(graph, render)
        self.assertEqual((mode, settings['steps'], graph['6']['inputs']['denoise'], graph['6']['inputs']['sampler_name']), ('refine', 4, .4, 'er_sde'))
        self.assertEqual([graph['30']['inputs'][k] for k in ('width', 'height')], list(render))

    def test_a_changed_recipe_is_refused(self):
        good, output, _ = self.text()
        for ident, field, value in (('29', 'strength_model', .5), ('29', 'lora_name', 'other.safetensors'), ('30', 'max_shift', 1.15), ('30', 'width', 1024),
                                    ('30', 'model', ['1', 0]), ('6', 'sampler_name', 'euler; more'), ('6', 'scheduler', 7), ('6', 'model', ['1', 0])):
            bad = json.loads(json.dumps(good))
            bad[ident]['inputs'][field] = value
            with self.assertRaises(ValueError, msg=(ident, field)):
                validate_graph(bad, output)
        plain = text_graph('a fox', render=(1920, 1088), output=(1920, 1080), seed=1, steps=8, cfg=1, prefix=PREFIX.format('Wide'))
        plain['6']['inputs']['model'] = ['30', 0]
        with self.assertRaises(ValueError):
            validate_graph(plain, (1920, 1080))

    def test_a_chosen_sampler_and_schedule_reach_every_kind_of_picture(self):
        token = sizes.chosen.set(('res_multistep', 'beta'))
        try:
            asked = [sizes.text_sampling('quality'), sizes.text_sampling('quality', True), sizes.edit_sampling('quality'), sizes.edit_sampling('quality', True)]
            larger = sizes.refine_sampling(True)
        finally:
            sizes.chosen.reset(token)
        self.assertEqual([(x['sampler'], x['schedule'], x['steps']) for x in asked], [('res_multistep', 'beta', n) for n in (25, 8, 25, 8)])
        self.assertNotIn('sampler', larger, 'a picture is made larger in the usual way')
        self.assertNotIn('sampler', sizes.text_sampling('quality'))
        for turbo in (False, True):
            token = sizes.chosen.set(('er_sde', None))
            try:
                graph = text_graph('a fox', render=(1920, 1088), output=(1920, 1080), seed=1, prefix=PREFIX.format('Wide'), **sizes.text_sampling('quality', turbo))
            finally:
                sizes.chosen.reset(token)
            self.assertEqual([graph['6']['inputs'][k] for k in ('sampler_name', 'scheduler')], ['er_sde', 'simple'])
            validate_graph(graph, (1920, 1080))
        # Both of them, in the graph itself, for every kind of picture. A borrowed style has two samplers.
        both = [c * 32 + '.png' for c in 'bc']
        for turbo in (False, True):
            token = sizes.chosen.set(('heun', 'beta'))
            try:
                words, change = sizes.text_sampling('quality', turbo), sizes.edit_sampling('quality', turbo)
            finally:
                sizes.chosen.reset(token)
            edit = dict(uploads=both[:1], encoded=[(1376, 768)], side=1024, seed=1, prefix=PREFIX.format('Ref'), **change)
            for graph in (text_graph('a fox', render=(1920, 1088), output=(1920, 1080), seed=1, prefix=PREFIX.format('Wide'), **words), edit_graph('red', **edit),
                          edit_graph('red', **edit, canvas=(1920, 1088), lead=('a fox', sizes.lead_steps(change['steps'])))):
                self.assertEqual({(n['inputs']['sampler_name'], n['inputs']['scheduler']) for n in graph.values() if 'sampler_name' in n['inputs']}, {('heun', 'beta')})
                self.assertEqual('39' in graph, sum('sampler_name' in n['inputs'] for n in graph.values()) == 2)
        size = sizes.refine_size((1920, 1080))
        larger = refine_graph('a fox', upload=both[0], render=size, seed=1, prefix=PREFIX.format('Ref'), **larger)
        validate_graph(larger, size)
        for bad in ({'sampler_name': 'heun'}, {'scheduler': 'beta'}):
            changed = json.loads(json.dumps(larger))
            changed['6']['inputs'].update(bad)
            with self.assertRaises(ValueError):
                validate_graph(changed, size)
        larger['6']['inputs'] = None
        with self.assertRaises(ValueError):
            validate_graph(larger, size)
        for bad in ({'sampler': 'a b'}, {'schedule': 7}, {'sampler': '../x'}):
            with self.assertRaises(ValueError):
                sizes.picked(bad)
        self.assertEqual(sizes.picked({'sampler': '', 'schedule': 'beta'}), {'schedule': 'beta'})


class SeveralPictures(WithTurbo):
    """What one and two pictures send stays the same to the byte. ComfyUI keeps what it encoded, and older pictures can be drawn again."""
    BEFORE = {  # The first 16 digits of the SHA-256 of each graph, from the release before a third picture was possible.
        '1 True': '0ede7df195fc987f',
        '1 True alpha': '03b94417b3978cef',
        '1 True like': '25cf087a0365e347',
        '1 True posed': '26d7d81b9a562167',
        '1 False': 'ef90d2701ca9e2ef',
        '1 False alpha': 'e76160d2edceac3f',
        '1 False like': '8a652dd5d308dbd2',
        '1 False posed': 'bb76fdf6e3ced6ed',
        '1 guided': 'fcec165e7b0101f7',
        '2 True': '65f7466dd6f94361',
        '2 True alpha': '297b459681e6a142',
        '2 True like': 'af1425a88a40003f',
        '2 True posed': '78d013d5e741c08c',
        '2 False': 'b1089023a0b3ddf1',
        '2 False alpha': 'a10cb048176f5f30',
        '2 False like': '6b2d6118230f2018',
        '2 False posed': 'e261c6a213b01ae9',
        '2 guided': 'f21f2fbf2dde35b5',
    }

    def graph(self, pictures, turbo=False, **more):
        names, seen = [f'{n:032x}.png' for n in range(1, pictures + 1)], [(1536, 864), (1152, 1152), (928, 1440), (1440, 928), (1152, 1152)]
        return edit_graph('x', seed=7, prefix=PREFIX.format('Ref'), uploads=names, encoded=seen[:pictures], side=1152, **{**sizes.edit_sampling('quality', turbo), **more})

    def test_one_and_two_pictures_send_what_they_always_sent(self):
        self.enterContext(mock.patch.object(noctq_graph, 'CONFIG', mock.Mock(unet='u.safetensors', clip='c.safetensors', vae='v.safetensors', turbo_lora='t.safetensors', pose_control='p.safetensors')))
        a, b = 'a' * 32 + '.png', 'b' * 32 + '.png'
        made = {}
        for count in (1, 2):
            both = dict(prompt='x', seed=7, prefix=PREFIX.format('Ref'), uploads=[a, b][:count], encoded=[(1536, 864), (1152, 1152)][:count], side=1152)
            for turbo in (True, False):
                some = {**both, **sizes.edit_sampling('quality', turbo)}
                made |= {f'{count} {turbo}': edit_graph(**some), f'{count} {turbo} alpha': edit_graph(**some, alpha=True),
                         f'{count} {turbo} like': edit_graph(**some, canvas=(1920, 1088), lead=('y', sizes.lead_steps(some['steps']))),
                         f'{count} {turbo} posed': noctq_graph.posed(edit_graph(**some), figure=b, base=a, mask=a)}
            made[f'{count} guided'] = edit_graph(**both, steps=25, cfg=3.0, shaping=SHAPING, reuse=.1)
        self.assertEqual({k: hashlib.sha256(json.dumps(g).encode()).hexdigest()[:16] for k, g in made.items()}, self.BEFORE)

    def test_each_further_picture_reaches_the_words_and_the_model(self):
        about = json.loads(Path(__file__).with_name('node_info.json').read_text(encoding='utf-8'))
        for turbo in (True, False):
            for pictures in (3, 4, 5):
                with self.subTest(pictures=pictures, turbo=turbo):
                    graph = self.graph(pictures, turbo)
                    chain, at = [], graph['6']['inputs']['positive'][0]
                    while graph[at]['class_type'] == 'ReferenceLatent':
                        coded = graph[at]['inputs']['latent'][0]
                        scaled = graph[coded]['inputs']['pixels'][0]
                        chain.insert(0, graph[graph[scaled]['inputs']['image'][0]]['inputs']['image'])
                        self.assertEqual(graph['5']['inputs'][f"images.image_{pictures - len(chain) + 1}"], [scaled, 0], 'the words see the same pictures in the same order')
                        at = graph[at]['inputs']['conditioning'][0]
                    self.assertEqual((at, chain), ('5', [f'{n:032x}.png' for n in range(1, pictures + 1)]))
                    self.assertEqual(graph['37']['inputs'], {'width': 1536, 'height': 864, 'batch_size': 1}, 'node 37 stays the canvas')
                    self.assertEqual({k: n for k, n in graph.items() if int(k) < 100} | {'5': 0, '6': 0}, {**self.graph(2, turbo), '5': 0, '6': 0})
                    mode, _, assets, *_ = validate_graph(graph, (1536, 864))
                    self.assertEqual((mode, len(assets)), ('reference', pictures))
                    if pictures < 5:  # The description of the node names four.
                        self.assertEqual(len(canvas(graph, about, Canvas.IDENT)['nodes']), len(graph))

    def test_a_changed_link_of_a_further_picture_is_refused(self):
        for ident, field, value in (('102', 'image', ['4', 0]), ('103', 'pixels', ['31', 0]), ('104', 'conditioning', ['5', 0]), ('104', 'latent', ['34', 0]),
                                    ('5', 'images.image_3', ['32', 0]), ('6', 'positive', ['36', 0]), ('101', 'image', '../secret.png')):
            graph = self.graph(3)
            graph[ident]['inputs'][field] = value
            with self.assertRaises(ValueError, msg=(ident, field)):
                validate_graph(graph, (1536, 864))

    def test_the_pictures_and_the_pose_have_places_of_their_own(self):
        self.assertEqual([noctq_reference.slot(n) for n in range(1, 6)], [1, 2, 5, 6, 7], '3 and 4 are the figure and the mask of a pose')
        both = noctq_graph.posed(self.graph(3), figure='c' * 32 + '.png', base=f'{1:032x}.png', mask='d' * 32 + '.png')
        self.assertEqual({n['inputs']['image'] for n in both.values() if n['class_type'] in ('LoadImage', 'LoadImageMask')}, {*(f'{n:032x}.png' for n in (1, 2, 3)), 'c' * 32 + '.png', 'd' * 32 + '.png'})

    def test_the_numbers_in_the_words(self):
        said = '把 pic1 的人放進 PIC 3，pic12 和 epic2 不是，pic2的帽子，pic4 不在'
        self.assertEqual(noctq_reference.with_numbers(said, 3), '把 <image1> 的人放進 <image3>，pic12 和 epic2 不是，<image2>的帽子，pic4 不在')

    def test_the_part_that_counts(self):
        image = picture((200, 100))
        self.assertEqual([beside.cut(image, box).size for box in (None, [0, 0, 1, 1], [.25, .5, .75, 1], [.999, .999, 1, 1], [.1, .1, .1001, .1001])],
                         [(200, 100), (200, 100), (100, 50), (1, 1), (1, 1)])


class OneEncoder(WithTurbo):
    """At cfg 1 the excluded words do nothing, so the model reads the words and the pictures once."""
    def edit(self, pictures=1, turbo=True, **more):
        encoded = [(1376, 768), (1024, 1024)][:pictures]
        return edit_graph('make it red', uploads=[c * 32 + '.png' for c in 'bc'[:pictures]], encoded=encoded, side=1024, seed=1, prefix=PREFIX.format('Ref'),
                          **{**sizes.edit_sampling('draft', turbo), **more})

    def test_every_picture_reaches_the_words_and_the_model_in_order(self):
        for pictures in (1, 2):
            for turbo in (True, False):
                graph = self.edit(pictures, turbo)
                kinds = [n['class_type'] for n in graph.values()]
                self.assertEqual((kinds.count('TextEncodeMingImageEdit'), kinds.count('TextEncodeQwenImage21')), (1, 0))
                self.assertEqual([graph[k]['inputs']['image'] for k in ('31', '32')[:pictures]], [['4', 0], ['10', 0]][:pictures])
                self.assertEqual(graph['6']['inputs']['positive'], [('35', '36')[pictures - 1], 0])
                self.assertEqual(graph['37']['inputs'], {'width': 1376, 'height': 768, 'batch_size': 1}, 'the new picture has the size of the first one')
                mode, _, assets, _, latent, side = validate_graph(graph, (1376, 768))
                self.assertEqual((mode, len(assets), latent, side), ('reference', pictures, [1376, 768], None))

    def test_words_alone_draw_the_first_steps_of_a_picture_in_a_style_of_pictures(self):
        for turbo, steps, turn in ((False, 25, 3), (True, 8, 1)):
            with self.subTest(turbo=turbo):
                self.assertEqual(sizes.lead_steps(steps), turn)
                made = lambda: self.edit(2, turbo, canvas=(1920, 1088), lead=('a fox', turn), **({} if turbo else {'steps': steps}))
                graph = made()
                first, rest = graph['39']['inputs'], graph['6']['inputs']
                self.assertEqual((graph['38']['inputs'], first['positive']), ({'clip': ['2', 0], 'prompt': 'a fox'}, ['38', 0]), 'no picture reaches these words')
                self.assertEqual((first['start_at_step'], first['end_at_step'], rest['start_at_step'], rest['end_at_step']), (0, turn, turn, steps))
                self.assertEqual((first['latent_image'], rest['latent_image'], rest['positive']), (['37', 0], ['39', 0], ['36', 0]))
                self.assertNotEqual(first['model'], rest['model'], 'the cache of the references cannot serve other words')
                self.assertEqual((first['noise_seed'], rest['noise_seed']), (1, 2**31 + 1), 'the second sampler adds noise of its own')
                older = made()
                older['6']['inputs']['noise_seed'] = 1
                self.assertEqual(validate_graph(older, (1920, 1080))[1]['seed'], 1, 'a picture from before that')
                mode, settings, assets, _, latent, _ = validate_graph(graph, (1920, 1080))
                self.assertEqual((mode, settings['steps'], settings['seed'], len(assets), latent), ('reference', steps, 1, 2, [1920, 1088]))
                for ident, field, value in (('39', 'end_at_step', turn + 1), ('39', 'model', rest['model']), ('6', 'noise_seed', 2), ('6', 'latent_image', ['37', 0]), ('6', 'add_noise', 'enable'),
                                            ('38', 'prompt', ''), ('37', 'width', 1888)):
                    bad = made()
                    bad[ident]['inputs'][field] = value
                    with self.subTest(ident=ident, field=field), self.assertRaises(ValueError):
                        validate_graph(bad, (1920, 1080))

    def test_a_changed_link_is_refused(self):
        for ident, field, value in (('33', 'pixels', ['4', 0]), ('32', 'upscale_method', 'nearest-exact'), ('34', 'vae', ['1', 0]), ('36', 'conditioning', ['5', 0]),
                                    ('37', 'width', 1024), ('5', 'images.image_2', ['31', 0]), ('6', 'negative', ['5', 0]), ('6', 'cfg', 3.0)):
            graph = self.edit(2)
            graph[ident]['inputs'][field] = value
            with self.assertRaises(ValueError, msg=(ident, field)):
                validate_graph(graph, (1376, 768))
        graph = self.edit(1)
        graph['32'] = graph['31']
        with self.assertRaises(ValueError):
            validate_graph(graph, (1376, 768))

    def test_guidance_still_encodes_both_texts(self):
        self.assertEqual(self.edit(1, False, cfg=3)['5']['class_type'], 'TextEncodeQwenImage21')
        self.assertEqual(self.edit(1, False, cfg=3)['6']['inputs']['negative'], ['5', 1])

    def test_the_side_is_found_again_from_the_two_sizes(self):
        for size in ((1920, 1080), (697, 511), (300, 1200), (1024, 1024), (2752, 1536)):
            for side in (768, 896, 1024, 1440, 2056):
                encoded = sizes.encoded_size(size, side)
                self.assertEqual(sizes.encoded_size(size, sizes.side_of(size, encoded)), encoded)
        self.assertIsNone(sizes.side_of((1920, 1080), (1024, 1024)))


class BesideAText(WithTurbo):
    """A graph for a text also names the loaders of the last picture, so ComfyUI keeps the models."""
    def test_every_kind_of_picture_leaves_loaders_that_fit(self):
        text = lambda **more: text_graph('a fox', render=(1920, 1088), output=(1920, 1080), seed=1, prefix=PREFIX.format('Wide'), **more)
        edit = lambda pictures, **more: edit_graph('red', uploads=[c * 32 + '.png' for c in 'bc'[:pictures]], encoded=[(1376, 768)] * pictures, side=1024, seed=1, prefix=PREFIX.format('Ref'), **more)
        kinds = {'tile': text(tile=True, **sizes.text_sampling('quality', False))}
        for turbo in (False, True):
            kinds |= {('new', turbo): text(**sizes.text_sampling('quality', turbo)), ('edit', turbo): edit(1, **sizes.edit_sampling('quality', turbo)), ('pair', turbo): edit(2, **sizes.edit_sampling('quality', turbo)),
                      ('refine', turbo): refine_graph('a fox', upload='b' * 32 + '.png', render=(2752, 1536), seed=1, prefix=PREFIX.format('Ref'), **sizes.refine_sampling(turbo))}
        kinds |= {(*(kind if isinstance(kind, tuple) else (kind,)), 'trained'): noctq_graph.trained(json.loads(json.dumps(graph)), {'lora': 'a.safetensors', 'strength': .8}) for kind, graph in kinds.items()}
        for kind, graph in kinds.items():
            named = {n['class_type']: n['inputs'] for n in graph.values()}
            for uploads in ((), ('b' * 32 + '.png',)):
                with self.subTest(kind=kind, pictures=len(uploads)), mock.patch.object(noctq_comfy, 'KEEPS_LAST', True), mock.patch.object(noctq_comfy, '_drawn', (nodes := noctq_comfy.loaders(graph), noctq_comfy.dated(nodes))):
                    question = noctq_helper.text_graph('s', 't', 1, pictures=uploads, temperature=.2, tokens=10, look=.8)
                    both = noctq_comfy.beside(question)
                    self.assertEqual({k: both[k] for k in question}, question, 'the question stays as it is')
                    more = [n for k, n in both.items() if k not in question]
                    self.assertEqual(sorted(n['class_type'] for n in more), sorted(n['class_type'] for n in graph.values() if n['class_type'] in noctq_comfy.LOADERS and n['class_type'] != 'CLIPLoader'), 'the text model is named already')
                    for n in more:
                        links = {k: v for k, v in n['inputs'].items() if isinstance(v, list)}
                        self.assertTrue(all(v[0] in both for v in links.values()), n)
                        if not links:
                            self.assertEqual(n['inputs'], named[n['class_type']])
        question = noctq_helper.text_graph('s', 't', 1, temperature=.2, tokens=10, look=.8)
        with mock.patch.object(noctq_comfy, '_drawn', ({}, [])), mock.patch.object(noctq_comfy, 'KEEPS_LAST', True):
            self.assertEqual(noctq_comfy.beside(question), question, 'nothing was drawn yet')
        with mock.patch.object(noctq_comfy, '_drawn', ({'101': noctq_comfy.node('VAELoader', vae_name='x')}, [])):
            self.assertFalse(noctq_comfy.KEEPS_LAST, 'it is off until it was measured on a real card')
            self.assertIs(noctq_comfy.beside(question), question, 'and then nothing changes')

    def test_a_style_with_another_file_under_its_name_is_loaded_again(self):
        """ComfyUI only knows the name, so it has to forget what it loaded."""
        graph = noctq_graph.trained(text_graph('a fox', render=(1920, 1088), output=(1920, 1080), seed=1, prefix=PREFIX.format('Wide'), **sizes.text_sampling('quality', False)), {'lora': 'a.safetensors', 'strength': .8})
        question = noctq_helper.text_graph('s', 't', 1, temperature=.2, tokens=10, look=.8)
        record = {'status': {'completed': True}, 'outputs': {'9': {'images': [{'filename': 'x.png'}]}}}
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(noctq_comfy.CONFIG, 'comfy_output', Path(folder)), mock.patch.object(noctq_comfy, '_drawn', ({}, [])), mock.patch.object(noctq_comfy, 'KEEPS_LAST', True), \
                mock.patch.object(noctq_comfy, 'finished', return_value=(record, 1, 0, False)):
            file = Path(folder) / 'loras/a.safetensors'
            file.parent.mkdir()
            file.write_bytes(b'first')
            noctq_comfy.execute(graph, '9')
            self.assertIn('LoraLoaderModelOnly', [n['class_type'] for n in noctq_comfy.beside(question).values()])
            os.utime(file, (1, 1))
            self.assertEqual(noctq_comfy.beside(question), question)
            noctq_comfy.execute(graph, '9')
            self.assertNotEqual(noctq_comfy.beside(question), question, 'the new one stays like any other')


class NewKinds(unittest.TestCase):
    def test_tiles_and_transparent_pictures_have_a_receipt(self):
        for aspect in sizes.ASPECTS:
            render, output = sizes.text_size('quality', aspect)
            tile = text_graph('leaves', render=render, output=render, seed=1, steps=25, cfg=3, prefix=PREFIX.format('Wide'), shaping=SHAPING, reuse=.1, tile=True)
            self.assertEqual(validate_graph(tile, render)[4], list(render))
            self.assertEqual(tile['22']['inputs']['model'], ['23', 0])
            clear = text_graph('a cup', render=render, output=output, seed=1, steps=25, cfg=3, prefix=PREFIX.format('Wide'), alpha=True)
            self.assertNotIn('25', clear)
            self.assertEqual(validate_graph(clear, output)[4], list(render))
        with self.assertRaises(ValueError):
            validate_graph({**tile, '23': {**tile['23'], 'inputs': {**tile['23']['inputs'], 'tile_x': False}}}, render)

    def test_a_refined_picture_keeps_its_shape_and_has_a_receipt(self):
        for size in ((1024, 1344), (1920, 1080), (1152, 1152), (928, 1408)):
            render = sizes.refine_size(size)
            self.assertEqual(sizes.refine_size((2752, 917)), sizes.refine_size((917, 2752))[::-1], 'a stored picture of 3000 x 1000')
            self.assertEqual(sizes.own_render('ultra', (2400, 1792)), (2400, 1792), 'what the model can draw is drawn as it is')
            self.assertAlmostEqual(render[0] / render[1] / (size[0] / size[1]), 1, delta=.02)
            graph = refine_graph('a fox', upload='b' * 32 + '.png', render=render, seed=1, prefix=PREFIX.format('Ref'), **sizes.refine_sampling())
            self.assertEqual(validate_graph(graph, render)[0], 'refine')
            graph['6']['inputs']['denoise'] = .9
            with self.assertRaises(ValueError):
                validate_graph(graph, render)
        for size in ((2752, 1536), (300, 2000)):
            with self.assertRaises(ValueError):
                sizes.refine_size(size)

    def test_an_extended_canvas_survives_the_encoder_and_holds_the_whole_picture(self):
        for size in ((1920, 1080), (1080, 1920), (1152, 1152), (640, 480), (2752, 1536)):
            for preset in ('draft', 'quality', 'ultra'):
                for aspect in sizes.ASPECTS:
                    try:
                        canvas, box = extension.plan(size, aspect, preset)
                    except ValueError:
                        continue
                    self.assertEqual(sizes.encoded_size(canvas, extension.side_of(canvas)), canvas, (size, preset, aspect))
                    self.assertTrue(0 <= box[0] < box[2] <= canvas[0] and 0 <= box[1] < box[3] <= canvas[1])
                    self.assertAlmostEqual((box[2] - box[0]) / (box[3] - box[1]) / (size[0] / size[1]), 1, delta=.02)
                    # The original touches two opposite edges of the canvas.
                    self.assertTrue(box[2] - box[0] == canvas[0] or box[3] - box[1] == canvas[1], (size, preset, aspect, canvas, box))
        with self.assertRaises(ValueError):
            extension.plan((1920, 1080), '16:9', 'draft')
        with self.assertRaisesRegex(ValueError, '太細長'):
            extension.plan((1080, 15000), '16:9', 'quality')


class OwnSize(unittest.TestCase):
    CASES = (((820, 1200), 'quality', (1184, 1728)), ((820, 1200), 'ultra', (1696, 2496)), ((1000, 1000), 'draft', (1152, 1152)), ((2560, 1440), 'quality', (1920, 1088)), ((3000, 1000), 'quality', (2496, 832)))

    def test_a_typed_size_is_drawn_large_and_comes_out_exact(self):
        for size, preset, render in self.CASES:
            self.assertEqual(sizes.text_size(preset, f'{size[0]}x{size[1]}'), (render, size))
        for preset in sizes.TEXT:
            for size in ((256, 768), (768, 256), (4096, 1366), (1023, 777), (640, 640), (1920, 1080), (1080, 2400), (4096, 4096)):
                render, output = sizes.text_size(preset, f'{size[0]}x{size[1]}')
                self.assertEqual(([v % 32 for v in render], output), ([0, 0], size))
                self.assertAlmostEqual(render[0] / render[1] / (size[0] / size[1]), 1, delta=.02, msg=f'{size} {render}')
                self.assertAlmostEqual(render[0] * render[1] / sizes.TEXT[preset]['1:1'][0] ** 2, 1, delta=.12, msg=f'{size} {render}')
                graph = text_graph('x', render=render, output=output, seed=1, prefix=PREFIX.format('Wide'), **sizes.text_sampling(preset))
                self.assertEqual(validate_graph(graph, output)[4], list(render), (size, preset))

    def test_a_size_that_cannot_be_drawn_says_what_can(self):
        for wrong in ('255x500', '4097x3000', '3100x1000', '0x0', '999999x5'):
            with self.assertRaisesRegex(ValueError, '256 到 4096'):
                sizes.known_shape(wrong)
        for other in ('820', '820x', 'x', '8 x 9', '5:4', None, 3, ['1:1']):
            self.assertFalse(sizes.known_shape(other), other)


class EditSize(unittest.TestCase):
    def test_an_edit_keeps_the_size_of_its_base(self):
        def output(size, preset='quality'):
            return sizes.encoded_size(size, sizes.edit_side(preset, [size]))
        self.assertEqual(output((1920, 1080)), (1920, 1088))
        self.assertEqual(output((1376, 768)), (1376, 768))
        self.assertEqual(output((1024, 1024)), (1024, 1024))
        # Small pictures grow, large ones stop at the limit of the preset.
        self.assertEqual(output((512, 512)), (1024, 1024))
        self.assertEqual(output((2048, 2048)), (1440, 1440))
        self.assertEqual(output((1920, 1080), 'draft'), (1376, 768))
        self.assertEqual(output((1920, 1080), 'ultra'), (2048, 1152))
        for native in sizes.TEXT['ultra'].values():
            self.assertEqual(output(native, 'ultra'), native)
            graph = edit_graph('x', uploads=['c' * 32 + '.png'], encoded=[native], side=sizes.edit_side('ultra', [native]), seed=1, steps=25, cfg=1, prefix=PREFIX.format('Ref'))
            validate_graph(graph, native)

    def test_pictures_that_help_change_no_size_unless_the_person_wants_it_smaller(self):
        def output(size, preset, helped, *others):
            return sizes.encoded_size(size, sizes.edit_side(preset, [size, *others], helped))
        one, more = (600, 600), [(1200, 800), (300, 900)]
        for preset in ('draft', 'quality', 'ultra'):
            for size in ((1920, 1080), (1376, 768), (1024, 1024), (2752, 1536)):
                with self.subTest(preset=preset, size=size):
                    alone, usual, small = output(size, preset, 'original'), output(size, preset, 'original', one), output(size, preset, 'small', one)
                    self.assertEqual(usual, output(size, preset, 'original', one, *more), 'however many help')
                    self.assertLessEqual(small[0] * small[1], usual[0] * usual[1])
                    if alone[0] * alone[1] <= size[0] * size[1] * 1.02:  # Nothing is enlarged.
                        self.assertEqual(usual, alone, 'the size of the same edit without them')
        self.assertEqual([output((1920, 1080), 'quality', helped, one) for helped in sizes.HELPED], [(1920, 1088), (1536, 864)])
        self.assertEqual(sizes.edit_side('quality', [(1024, 1024), one], None), sizes.EDIT['quality']['pair_side'], 'one of an older release is drawn again as it was')
        self.assertEqual(sizes.edit_side('quality', [(1920, 1080)], None), 1440)

    def test_a_long_edit_repeats_steps_and_its_receipt_accepts_that(self):
        for preset, limits in sizes.EDIT.items():
            graph = edit_graph('x', uploads=['c' * 32 + '.png'], encoded=[(1024, 1024)], side=1024, seed=1, steps=limits['steps'], cfg=1, prefix=PREFIX.format('Ref'), reuse=limits.get('reuse'))
            validate_graph(graph, (1024, 1024))
            self.assertEqual(any(n['class_type'] == 'EasyCache' for n in graph.values()), preset in ('quality', 'ultra'), preset)

    def test_an_edit_keeps_its_references_in_main_memory_and_older_receipts_still_pass(self):
        # Without the node ComfyUI 0.49 chooses the place itself and spoils large edits (its issue 18469).
        graph = edit_graph('x', uploads=['c' * 32 + '.png'], encoded=[(1024, 1024)], side=1024, seed=1, steps=25, cfg=3, prefix=PREFIX.format('Ref'), shaping=SHAPING, reuse=.1)
        self.assertEqual(graph['28']['inputs'], {'model': ['1', 0], 'device': 'cpu', 'dtype': 'int8'})
        self.assertEqual(graph['22']['inputs']['model'], ['28', 0])
        validate_graph(graph, (1024, 1024))
        graph['28']['inputs']['device'] = 'auto'
        with self.assertRaises(ValueError):
            validate_graph(graph, (1024, 1024))
        del graph['28']
        graph['22']['inputs']['model'] = ['1', 0]
        validate_graph(graph, (1024, 1024))


SHAPES = (((1024, 1024), (300, 300, 700, 700)), ((1000, 700), (250, 200, 750, 500)), ((641, 479), (200, 150, 420, 330)),
          ((1920, 1080), (500, 300, 1100, 800)), ((1333, 777), (100, 100, 640, 420)), ((900, 1900), (300, 900, 700, 1500)))


class Region(unittest.TestCase):
    """Unselected pixels stay identical for every shape and preset. One test per pair, so they run in parallel."""
    GROUP = 2

    def edit(self, folder, size, box, preset):
        jid = 'b' * 32
        base = folder / f'board-{jid}.png'
        source, mask = picture(size), Image.new('L', size, 0)
        ImageDraw.Draw(mask).rectangle(box, fill=255)
        source.save(base)
        mask.save(folder / f'board-{jid}-mask.png')

        def model(args):
            with Image.open(folder / args['reference']) as crop:
                side = sizes.edit_side(preset, [crop.size])
                image = crop.convert('RGB').resize(sizes.encoded_size(crop.size, side), Image.Resampling.LANCZOS)
            graph = edit_graph('x', uploads=['c' * 32 + '.png'], encoded=[image.size], side=side, seed=1, steps=4, cfg=1, prefix=PREFIX.format('Ref'))
            validate_graph(graph, image.size)
            meta = PngImagePlugin.PngInfo()
            meta.add_text('prompt', json.dumps(graph))
            path = folder / f'NoctQ_Ref_{jid}_00001_.png'
            ImageChops.invert(image).save(path, pnginfo=meta)
            return {'image_path': str(path), 'image_url': 'http://127.0.0.1:1/view?filename=x', 'encode_side': side}
        done = region.render_region({'reference': base.name}, folder, model)
        done = region.finish_region(base, folder / f'board-{jid}-mask.png', done, feather=region.pick_feather(mask))
        with Image.open(done['image_path']) as final:
            changed = ImageChops.difference(final.convert('RGB'), source).getbbox()
        self.assertEqual(done['region_audit']['protected_changed'], 0)
        self.assertTrue(changed[0] >= box[0] and changed[1] >= box[1] and changed[2] <= box[2] + 1 and changed[3] <= box[3] + 1)

    def test_only_connected_changes_come_along(self):
        size, chosen = (400, 300), (100, 100, 200, 200)
        source, selection = picture(size), Image.new('L', size, 0)
        ImageDraw.Draw(selection).rectangle(chosen, fill=255)

        def grown(*boxes, sides=(True,) * 4):
            render = source.copy()
            for box in boxes:
                ImageDraw.Draw(render).rectangle(box, fill=(230, 40, 60))
            return grow(source, render, selection, sides)[0]
        inside, missed, apart, away = (110, 110, 190, 190), (180, 120, 260, 180), (300, 40, 340, 80), (120, 180, 180, 299)
        self.assertEqual(grown(inside).getbbox(), (100, 100, 201, 201))
        with_missed = grown(inside, missed, apart)
        self.assertTrue(all(with_missed.getpixel(at) for at in ((105, 105), (230, 150), (260, 180))))
        self.assertFalse(any(with_missed.getpixel(at) for at in ((320, 60), (290, 150), (150, 60))))
        # What runs out of the crop would end in a hard edge there, unless the picture ends there too.
        self.assertFalse(grown(inside, away).getpixel((150, 280)))
        self.assertTrue(grown(inside, away, sides=(True, True, True, False)).getpixel((150, 280)))
        # A scene that was drawn anew does not line up, so nothing of it is added.
        self.assertEqual(grown((0, 0, 399, 299)).getbbox(), (100, 100, 201, 201))

    def test_a_wrong_render_size_is_refused(self):
        with self.assertRaises(ValueError):
            region.aligned_crop(Image.new('RGB', (1024, 512)), (1000, 1000), 896)


def pair(size, box, preset):
    def test(self):
        with tempfile.TemporaryDirectory() as folder:
            self.edit(Path(folder), size, box, preset)
    return test


for size, box in SHAPES:
    for preset in sizes.EDIT:
        setattr(Region, f'test_{size[0]}x{size[1]}_{preset}', pair(size, box, preset))


if __name__ == '__main__':
    unittest.main()
