"""noctq_setup checks. Synthetic files and a loopback server only, no real model or network."""
import contextlib
import hashlib
import http.server
import importlib.util
import io
import json
import os
import socket
import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'app')]
import alone  # noqa: E402, F401
import noctq_names  # noqa: E402
import noctq_setup as setup  # noqa: E402

PORTS = range(18250, 18260)


class Server(http.server.ThreadingHTTPServer):
    # On Windows, address reuse lets two processes share a port and steal each other's requests.
    allow_reuse_address = False


def weights(payload=b'x' * 64):
    header = json.dumps({'__metadata__': {'format': 'pt'},
                         'w': {'dtype': 'U8', 'shape': [len(payload)], 'data_offsets': [0, len(payload)]}}).encode()
    return len(header).to_bytes(8, 'little') + header + payload


@contextlib.contextmanager
def serve(handler):
    for port in PORTS:
        try:
            server = Server(('127.0.0.1', port), handler)
            break
        except OSError:
            continue
    else:
        raise unittest.SkipTest('no free test port')
    thread = threading.Thread(target=server.serve_forever, kwargs={'poll_interval': .02}, daemon=True)
    thread.start()
    try:
        yield f'http://127.0.0.1:{server.server_port}'
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


class Quiet(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Case(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name).resolve()
        hush = mock.patch.object(setup, 'note')
        hush.start()
        self.addCleanup(hush.stop)

    def config(self, **data):
        base = {'board_port': 18257, 'comfy_url': 'http://127.0.0.1:18258', 'ollama_url': 'http://127.0.0.1:18259'}
        return setup.settings.Config({**base, **data}, base=self.dir)

    def put(self, name, content):
        path = self.dir / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content if isinstance(content, bytes) else content.encode())
        return path

    def catalog(self, content, role='vae'):
        name = setup.settings.DEFAULTS['models'][role]
        return {role: {'role': role, 'name': name, 'subdir': role, 'bytes': len(content), 'repo': 'o/r', 'path': name,
                       'sha256': hashlib.sha256(content).hexdigest(), 'revision': 'main', 'license': 'other'}}


class OpenJobs(unittest.TestCase):
    """The small addition to ComfyUI, with rows as its queue has them: number, id, graph, extra data and outputs."""
    def test_a_job_that_waits_or_runs_has_its_workflow_too(self):
        path = ROOT / 'comfy_nodes/noctq_open_jobs/__init__.py'
        spec = importlib.util.spec_from_file_location('noctq_open_jobs', path)
        module, server = importlib.util.module_from_spec(spec), types.ModuleType('server')
        done = {'id': 'done', 'workflow': {'prompt': 'kept'}}
        server.get_job = lambda job_id, running, queued, history: done if job_id == 'done' else {'id': job_id} if job_id in 'ab' else None
        with mock.patch.dict(sys.modules, server=server):
            spec.loader.exec_module(module)
        rows = {k: [n, k, {'1': k}, {'extra_pnginfo': {'workflow': {'id': k}}}, []] for n, k in enumerate('ab')}
        look = lambda job_id: server.get_job(job_id, [rows['a']], [rows['b']], {})
        for k in 'ab':
            self.assertEqual(look(k), {'id': k, 'workflow': {'prompt': {'1': k}, 'extra_data': rows[k][3]}})
        self.assertEqual((look('done'), look('gone')), ({'id': 'done', 'workflow': {'prompt': 'kept'}}, None))


class Settings(Case):
    def test_import_leaves_the_shared_module_alone(self):
        self.assertNotIn('_noctq_setup_config', sys.modules)

    def test_overrides_follow_the_default_types(self):
        data = setup.apply_overrides({}, ['board_port=18250', 'comfy_dir=C:/a=b', 'models.vae=x.safetensors'])
        self.assertEqual(data, {'board_port': 18250, 'comfy_dir': 'C:/a=b', 'models': {'vae': 'x.safetensors'}})
        for bad in ('nope=1', 'board_port', 'board_port=abc', 'models=1', 'models.other=x', 'label.x=1'):
            with self.subTest(bad), self.assertRaises(setup.SetupError):
                setup.apply_overrides({}, [bad])

    def test_comfyui_gets_the_folders_that_the_workbench_reads(self):
        plain = self.config().comfy_command()
        self.assertFalse([a for a in plain if a.endswith('-directory')])
        # The small addition to ComfyUI loads from here. The test environment names it, because it turns off all others.
        extra = Path(plain[plain.index('--extra-model-paths-config') + 1])
        self.assertTrue(extra.is_file())
        for folder in (p.name for p in extra.parent.iterdir() if (p / '__init__.py').is_file()):
            self.assertIn(f"'--whitelist-custom-nodes', '{folder}'", (ROOT / 'app/test_boot.py').read_text('utf-8'))
        command = self.config(comfy_output='pictures', comfy_input='D:/in', comfy_args=['--lowvram']).comfy_command()
        self.assertEqual(command[-5:], ['--output-directory', str(self.dir / 'pictures'), '--input-directory', str(Path('D:/in').absolute()), '--lowvram'])

    def test_write_never_overwrites_without_force_and_keeps_a_backup(self):
        path = self.dir / 'noctq.local.json'
        self.assertIsNone(setup.write_settings(path, {'board_port': 18250, 'label': ''}, False))
        self.assertEqual(json.loads(path.read_text('utf-8')), {'board_port': 18250})
        first = path.read_bytes()
        with self.assertRaises(setup.SetupError):
            setup.write_settings(path, {'board_port': 18251}, False)
        self.assertEqual(path.read_bytes(), first)
        one = setup.write_settings(path, {'board_port': 18251}, True)
        two = setup.write_settings(path, {'board_port': 18252}, True)
        self.assertEqual(one.read_bytes(), first)
        self.assertNotEqual(one, two)
        self.assertEqual(sorted(p.suffix for p in self.dir.iterdir()), ['.bak', '.bak', '.json'])

    def test_the_commands_that_start_along_are_texts(self):
        self.assertEqual((self.config().launch()['start_with'], self.config(start_with=[' a.ps1 -Preview ']).launch()['start_with']), ([], ['a.ps1 -Preview']))
        config = self.config(start_with=['a.ps1'])
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(config, 'data_dir', Path(folder)):
            config.along_off().touch()
            self.assertEqual((config.launch()['start_with'], config.start_with), ([], ['a.ps1']), 'the switch leaves them out, and forgets none')
        for wrong in ('a.ps1', [''], [['a.ps1']], [{'script': 'a.ps1'}], {}):
            with self.subTest(wrong), self.assertRaisesRegex(ValueError, 'start_with'):
                self.config(start_with=wrong)

    def test_one_key_changes_and_every_other_letter_stays(self):
        for text, there, gone in (
                ('{}', '{\n  "k": [\n    "x"\n  ]\n}', '{\n  \n}'),
                ('{"a": "}, \\"k\\": 1", "b": {"k": [1, {"k": 2}]}}', '{"a": "}, \\"k\\": 1", "b": {"k": [1, {"k": 2}]},\n  "k": [\n    "x"\n  ]}', None),
                ('{"k": [], "a": 1.50}', '{"k": [\n    "x"\n  ], "a": 1.50}', '{"a": 1.50}'),
                ('{"a": 1,\n\n "k" : ["y"] ,"b":2}\n', '{"a": 1,\n\n "k": [\n    "x"\n  ] ,"b":2}\n', '{"a": 1 ,"b":2}\n'),
                ('{"k": 1}', '{"k": [\n    "x"\n  ]}', '{}')):
            with self.subTest(text):
                self.assertEqual(setup.with_key(text, 'k', ['x']), there)
                self.assertEqual(json.loads(there), {**json.loads(text), 'k': ['x']})
                self.assertEqual(setup.with_key(there, 'k', None), text if gone is None else gone)
        self.assertEqual(setup.with_key('{"a": 1}', 'k', None), '{"a": 1}')

    def test_a_model_of_basalt_is_added_without_touching_the_rest(self):
        def add(*words, code=0):
            out = io.StringIO()
            with mock.patch.dict(os.environ, {'NOCTQ_CONFIG': str(path)}), contextlib.redirect_stdout(out), mock.patch.object(setup, 'note', out.write):
                self.assertEqual(setup.main(['--basalt-model', *words]), code)
            self.assertNotIn('secret', out.getvalue(), 'nothing that stood there is shown')
            return out.getvalue()
        files = [self.put(f'models/{name}.basalt', b'') for name in ('Slow-30B', 'Fast-35B')]
        before = '\ufeff{ "_note": "secret",\r\n  "basalt_models": {"models/Fast-35B.basalt": "快"}, "label":   "secret"}\r\n'
        path = self.dir / 'noctq.local.json'
        path.write_bytes(before.encode())
        read = lambda: json.loads(path.read_bytes().decode('utf-8-sig'))
        said = add(str(files[0]), '--name', 'Glimmer', '--option', 'spec=0', '--option', 'kv=int8', '--option', 'reasoning-wrap-up=bare')
        self.assertIn('已加入模型：Glimmer', said)
        slow = files[0].as_posix()
        own = {'name': 'Glimmer', 'options': {'spec': 0, 'kv': 'int8', 'reasoning-wrap-up': 'bare'}}
        self.assertEqual(read(), {'_note': 'secret', 'basalt_models': {'models/Fast-35B.basalt': '快', slow: own}, 'label': 'secret'})
        now = path.read_bytes().decode()
        around = lambda text: (text[:text.index('"basalt_models"')], text[text.index(', "label"'):])
        self.assertEqual(around(now), around(before), 'every other letter stays')
        kept = [*self.dir.glob('*.bak')]
        self.assertEqual([k.read_bytes() for k in kept], [before.encode()])
        # The same once more writes nothing. One option more leaves the others and the name.
        self.assertIn('已經有', add(str(files[0]), '--option', 'spec=0'))
        self.assertEqual(len([*self.dir.glob('*.bak')]), 1)
        self.assertIn('已更新模型', add(str(files[0]), '--option', 'max-running=2'))
        own['options']['max-running'] = 2
        self.assertEqual(read()['basalt_models'][slow], own)
        self.assertIn('已更新模型：很快', add(str(files[1]), '--name', '很快'))
        self.assertEqual(read()['basalt_models'], {'models/Fast-35B.basalt': '很快', slow: own}, 'the way in which its file was written stays')
        kept = path.read_bytes()
        self.assertIn('找不到', add(str(self.dir / 'models/none.basalt'), code=1))
        self.assertIn('--option', add(str(files[0]), '--option', 'spec', code=1))
        self.assertIn('沒有改動', add(str(self.put('models/fine.gguf', b'')), code=1))
        self.assertEqual(path.read_bytes(), kept)
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            setup.main(['--name', 'x'])

    def test_a_model_of_ollama_leaves_the_menus(self):
        path = self.dir / 'noctq.local.json'
        old, new = 'own/Qwen3.6-35B:Q4', 'other-qwen4:32k'

        def drop(word, code=0, **data):
            path.write_text(json.dumps({'label': 'secret', **data}), encoding='utf-8')
            out = io.StringIO()
            with mock.patch.dict(os.environ, {'NOCTQ_CONFIG': str(path)}), contextlib.redirect_stdout(out), mock.patch.object(setup, 'note', out.write):
                self.assertEqual(setup.main(['--drop-model', word]), code)
            self.assertNotIn('secret', out.getvalue(), 'nothing else that stood there is shown')
            now = json.loads(path.read_text(encoding='utf-8'))
            self.assertEqual(now.pop('label'), 'secret')
            return out.getvalue(), now
        # The main one goes, and the next one takes its place.
        said, now = drop('QWEN3.6', vision_model=old, vision_models={old: '舊的', new: '新的'}, training_model=old)
        self.assertEqual(now, {'vision_model': new, 'vision_models': {new: '新的'}, 'training_model': ''})
        self.assertIn(f'改用：{new}', said)
        self.assertIn('模型檔沒有刪除', said)
        # One of the others goes, and the main one stays.
        self.assertEqual(drop('qwen3.6', vision_model=new, vision_models={old: ''})[1], {'vision_model': new, 'vision_models': {}})
        # Only one of Basalt is left.
        said, now = drop('qwen3.6', vision_model=old, basalt_models={'models/Fast-35B.basalt': '快'})
        self.assertEqual(now, {'vision_model': '', 'basalt_models': {'models/Fast-35B.basalt': '快'}})
        self.assertIn('改用：Fast-35B', said)
        # With one of Basalt, no other one of Ollama becomes the main one: old pictures would name a model that they never used.
        said, now = drop('qwen3.6', vision_model=old, vision_models={old: '', new: ''}, basalt_models={'models/Fast-35B.basalt': '快'})
        self.assertEqual(now, {'vision_model': '', 'vision_models': {new: ''}, 'basalt_models': {'models/Fast-35B.basalt': '快'}})
        self.assertIn('改用：Fast-35B', said)
        self.assertEqual(drop('5b', vision_model=old, vision_models={new: ''}, basalt_models={'models/Fast-35B.basalt': '快'})[1], {'vision_model': new, 'vision_models': {new: ''}, 'basalt_models': {}}, 'the one of Basalt goes too')
        self.assertIn('改用內建模型', drop('qwen3.6', vision_model=old)[0])
        # One of Basalt goes by its file or by the name that is shown, and training forgets it.
        packs = {'models/Fast-35B.basalt': {'name': '快', 'options': {'spec': 0}}, 'models/Slow-30B.basalt': '慢'}
        for word, left in (('fast', 'models/Slow-30B.basalt'), ('慢', 'models/Fast-35B.basalt')):
            said, now = drop(word, vision_model=new, basalt_models=packs, training_model='Fast-35B')
            self.assertEqual(now, {'vision_model': new, 'basalt_models': {left: packs[left]}, 'training_model': '' if word == 'fast' else 'Fast-35B'})
        for word in ('none', ' '):
            self.assertIn('--drop-model' if word == ' ' else '沒有改動', drop(word, code=1, vision_model=old)[0])

    def test_a_model_of_ollama_joins_the_menus(self):
        path = self.dir / 'noctq.local.json'
        path.write_text(json.dumps({'label': 'secret', 'vision_model': 'main:32k'}), encoding='utf-8')

        def add(*said, code=0):
            out = io.StringIO()
            with mock.patch.dict(os.environ, {'NOCTQ_CONFIG': str(path)}), contextlib.redirect_stdout(out), mock.patch.object(setup, 'note', out.write):
                self.assertEqual(setup.main(['--ollama-model', *said]), code)
            self.assertNotIn('secret', out.getvalue())
            return out.getvalue(), json.loads(path.read_text(encoding='utf-8'))
        said, now = add('eyes:32k', '--name', '看圖')
        self.assertEqual(now, {'label': 'secret', 'vision_model': 'main:32k', 'vision_models': {'eyes:32k': '看圖'}})
        self.assertIn('已加入模型：看圖', said)
        self.assertIn('已經有這個模型', add('eyes:32k')[0])
        self.assertIn('已更新模型', add('eyes:32k', '--name', '眼睛')[0])
        kept = path.read_bytes()
        self.assertIn('沒有改動', add('not a tag', code=1)[0])
        self.assertEqual(path.read_bytes(), kept)

    def test_the_page_of_the_videos_is_opened_and_closed(self):
        path, home, comfy = self.dir / 'noctq.local.json', self.dir / 'h3', self.dir / 'comfy'
        path.write_text(json.dumps({'label': 'secret', 'comfy_dir': str(comfy)}), encoding='utf-8')

        def use(folder, code=0):
            out = io.StringIO()
            with mock.patch.dict(os.environ, {'NOCTQ_CONFIG': str(path)}), contextlib.redirect_stdout(out), mock.patch.object(setup, 'note', out.write):
                self.assertEqual(setup.main(['--video-models', str(folder)]), code)
            self.assertNotIn('secret', out.getvalue())
            return out.getvalue(), json.loads(path.read_text(encoding='utf-8'))
        before = {'label': 'secret', 'comfy_dir': str(comfy)}
        said, now = use(home, 1)
        self.assertIn('更新 ComfyUI', said)
        (comfy / 'comfy_extras').mkdir(parents=True)
        (comfy / 'comfy_extras/nodes_minimax_h3.py').write_text('')
        names = {'unet': 'diffusion_models/minimax_h3_fl2va_a', 'vae': 'vae/minimax_h3_video_vae', 'sound': 'vae/minimax_h3_audio_vae', 'clip': 'text_encoders/qwen_minimax_h3',
                 'clip_free': 'text_encoders/qwen_heretic_minimax_h3', 'lora': 'loras/minimax_h3_fl2v_turbo', 'grow': 'latent_upscale_models/minimax_h3_up',
                 'control': 'model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot'}
        for name in (*names.values(), 'diffusion_models/minimax_h3_ref2va_a'):
            self.assertEqual(json.loads(path.read_text(encoding='utf-8')), before)
            (home / name).parent.mkdir(parents=True, exist_ok=True)
            (home / (name + '.safetensors')).write_text('')
        said, now = use(home)
        self.assertEqual(now, {**before, 'video_models': {key: name.split('/')[1] + '.safetensors' for key, name in names.items()}, 'video_dir': str(home)})
        command = setup.settings.Config(now, base=self.dir).comfy_command()
        self.assertEqual(command.count('--extra-model-paths-config'), 2)
        self.assertIn(str(home / 'paths.yaml'), command)
        self.assertIn('  latent_upscale_models: latent_upscale_models\n', (home / 'paths.yaml').read_text())
        self.assertIn('  model_patches: model_patches\n', (home / 'paths.yaml').read_text())
        (home / 'vae/minimax_h3_audio_vae.safetensors').unlink()
        self.assertIn('h3_audio_vae', use(home, 1)[0])
        self.assertEqual(use('none')[1], before)

    def test_a_broken_file_is_not_touched(self):
        path = self.put('noctq.local.json', '{"board_port": 1}')
        for action in ('add', 'remove'):
            with self.assertRaisesRegex(setup.SetupError, 'board_port'):
                setup.change_start_with(path, action, 'a.ps1')
        self.assertEqual([p.read_text() for p in self.dir.iterdir()], ['{"board_port": 1}'])

    def test_invalid_settings_are_not_written(self):
        path = self.dir / 'noctq.local.json'
        with self.assertRaises(ValueError):
            setup.write_settings(path, {'board_port': 1}, False)
        self.assertFalse(path.exists())

    def test_detect_prefers_the_portable_python_and_keeps_given_values(self):
        self.put('python_embeded/python.exe', b'')
        with mock.patch.object(setup.shutil, 'which', return_value=None), \
                mock.patch.dict(os.environ, {'LOCALAPPDATA': str(self.dir)}):
            self.assertEqual(setup.detect({}, self.dir), {'python': 'python_embeded/python.exe'})
            self.assertEqual(setup.detect({'python': 'mine.exe'}, self.dir), {'python': 'mine.exe'})
            self.put('ComfyUI/comfy/cli_args.py', 'parser.add_argument("--vram-headroom", type=float)')
            self.assertEqual(setup.detect({'python': 'mine.exe'}, self.dir)['comfy_args'], ['--vram-headroom', '1.5'])
            self.assertEqual(setup.detect({'python': 'mine.exe', 'comfy_args': []}, self.dir)['comfy_args'], [])


class Checks(Case):
    def test_header_detects_truncation_and_garbage(self):
        good = weights()
        self.assertIsNone(setup.header_error(self.put('a', good)))
        for bad in (b'', good[:5], good[:-1], good + b'x', b'\xff' * 64, (4).to_bytes(8, 'little') + b'nope',
                    (2).to_bytes(8, 'little') + b'{}', (2).to_bytes(8, 'little') + b'[]'):
            with self.subTest(bad[:12]):
                self.assertTrue(setup.header_error(self.put('b', bad)))

    def test_model_states(self):
        content, name = weights(), setup.settings.DEFAULTS['models']['vae']
        catalog = self.catalog(content)

        def status(cfg=None, **options):
            return setup.check_model(cfg or self.config(), 'vae', catalog, **options)['status']
        self.assertEqual(status(), 'FAIL')
        self.assertEqual(status(self.config(sandbox={'enabled': True})), 'WARN')
        self.put(f'ComfyUI/models/vae/{name}', content)
        self.assertEqual(status(verify_hash=True), 'OK')
        self.put(f'ComfyUI/models/vae/{name}', weights(b'y' * 64))
        self.assertEqual(status(), 'OK')
        self.assertEqual(status(verify_hash=True), 'FAIL')
        self.put(f'ComfyUI/models/vae/{name}', weights(b'y' * 65))
        self.assertEqual(status(), 'WARN')
        self.put(f'ComfyUI/models/vae/{name}', content[:-1])
        self.assertEqual(status(), 'FAIL')

    def test_models_are_found_through_comfyui_path_options(self):
        content, name = weights(), setup.settings.DEFAULTS['models']['clip']
        self.put('ComfyUI/extra_model_paths.yaml',
                 '# note\nshared:\n    base_path: ../store\n    is_default: true\n    text_encoders: |\n'
                 '        one/\n        two/  # second\n    vae: "v"\n')
        self.assertIsNone(setup.find_model(self.config(), 'clip'))
        expected = self.put(f'store/two/{name}', content)
        self.assertTrue(setup.find_model(self.config(), 'clip').samefile(expected))
        self.assertTrue(any(p.parts[-2:] == ('store', 'v') for p in setup.model_folders(self.config(), 'vae')))
        moved = self.config(comfy_args=['--base-directory', str(self.dir / 'other'), '--lowvram'])
        self.assertEqual(setup.model_folders(moved, 'vae')[0], self.dir / 'other/models/vae')

    def test_comfyui_needs_the_offline_switch(self):
        self.assertEqual(setup.check_comfy(self.config())['status'], 'FAIL')
        self.put('ComfyUI/main.py', '')
        self.put('ComfyUI/comfyui_version.py', '__version__ = "0.49.0"')
        self.assertEqual(setup.check_comfy(self.config())['status'], 'FAIL')
        self.put('ComfyUI/comfy/cli_args.py', 'parser.add_argument("--offline")')
        self.assertEqual(setup.check_comfy(self.config())['status'], 'OK')
        self.put('ComfyUI/comfyui_version.py', '__version__ = "0.9.1"')
        self.assertEqual(setup.check_comfy(self.config())['status'], 'WARN')

    def test_gpu_states(self):
        def status(text, **data):
            with mock.patch.object(setup, 'run', return_value=mock.Mock(stdout=text)):
                return setup.check_gpu(self.config(**data))['status']
        self.assertEqual(status('Card A, 16311, 600.1\n'), 'OK')
        self.assertEqual(status('Card B, 8192, 600.1\n'), 'WARN')
        self.assertEqual(status(''), 'FAIL')
        self.assertEqual(status('', sandbox={'enabled': True}), 'WARN')
        with mock.patch.object(setup, 'run', side_effect=FileNotFoundError):
            self.assertEqual(setup.check_gpu(self.config())['status'], 'FAIL')

    def test_python_packages(self):
        python = self.put('python.exe', b'')

        def status(version, **found):
            found = {'aiohttp': '3', 'Pillow': '13', 'numpy': '2', 'torch': '2.9+cu130', **found}
            with mock.patch.object(setup, 'run', return_value=mock.Mock(stdout=json.dumps([version, found]))):
                return setup.check_python(self.config(python=str(python)))['status']
        self.assertEqual(status([3, 13, 1]), 'OK')
        self.assertEqual(status([3, 12, 1]), 'WARN')
        self.assertEqual(status([3, 9, 1]), 'FAIL')
        self.assertEqual(status([3, 13, 1], aiohttp=None), 'FAIL')
        self.assertEqual(status([3, 13, 1], torch='2.9+cpu'), 'WARN')
        self.assertEqual(setup.check_python(self.config(python='missing.exe'))['status'], 'FAIL')

    def test_real_interpreter_answers_the_probe(self):
        found = setup.check_python(self.config(python=sys.executable))
        self.assertIn('.'.join(map(str, sys.version_info[:3])), found['detail'])

    def test_disk_counts_only_missing_models(self):
        catalog = self.catalog(weights())
        catalog['vae']['bytes'] = 50 * 1024 ** 3
        with mock.patch.object(setup, 'free_space', return_value=40 * 1024 ** 3):
            self.assertEqual(setup.check_disk(self.config(), catalog)['status'], 'FAIL')
            self.put('ComfyUI/models/vae/' + catalog['vae']['name'], weights())
            self.assertEqual(setup.check_disk(self.config(), catalog)['status'], 'OK')

    def test_busy_port_is_a_warning(self):
        with socket.socket() as busy:
            for port in PORTS:
                try:
                    busy.bind(('127.0.0.1', port))
                    break
                except OSError:
                    continue
            busy.listen()
            self.assertFalse(setup.port_free(port))
            with mock.patch.object(setup, 'port_free', side_effect=lambda p: p != 18257):
                found = setup.check_ports(self.config())
        self.assertEqual(found['status'], 'WARN')
        self.assertIn('18257', found['detail'])

    def test_ollama_reports_vision_models(self):
        class Fake(Quiet):
            def reply(self, value):
                body = json.dumps(value).encode()
                self.send_response(200)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                self.reply({'models': [{'name': 'text:1b'}, {'name': 'eye:latest'}]})

            def do_POST(self):
                asked = json.loads(self.rfile.read(int(self.headers['Content-Length'])))['model']
                self.reply({'capabilities': ['completion'] + (['vision'] if asked.startswith('eye') else [])})
        exe = str(self.put('ollama.exe', b''))
        self.assertEqual(setup.check_ollama(self.config())['status'], 'OK')  # The built-in model does the work.
        self.assertIn('ollama.exe', setup.check_ollama(self.config(vision_model='eye'))['detail'])
        with serve(Fake) as url:
            port = int(url.rsplit(':', 1)[1])
            free = [p for p in PORTS if p != port]

            def check(model):
                cfg = self.config(ollama_exe=exe, ollama_url=url, vision_model=model, board_port=free[0],
                                  comfy_url=f'http://127.0.0.1:{free[1]}')
                return setup.check_ollama(cfg)
            self.assertEqual(check('eye')['status'], 'OK')
            self.assertEqual(check('text:1b')['status'], 'WARN')
            self.assertEqual(check('gone')['status'], 'WARN')
            self.assertIn('eye:latest', check('')['detail'])
            self.assertNotIn('text:1b', check('')['detail'])
            for more, status in (({'eye:latest': 'Mine'}, 'OK'), ({'text:1b': ''}, 'WARN')):
                cfg = self.config(ollama_exe=exe, ollama_url=url, vision_model='eye', vision_models=more, board_port=free[0], comfy_url=f'http://127.0.0.1:{free[1]}')
                self.assertEqual(setup.check_ollama(cfg)['status'], status, 'every one of them is looked at')

    def test_one_opener_answers_every_question(self):
        """A new one reads the certificate store, and meanwhile the workbench answers nobody."""
        setup.local_opener.cache_clear()
        self.addCleanup(setup.local_opener.cache_clear)
        with mock.patch.object(setup.urllib.request, 'build_opener') as build:
            build.return_value.open.side_effect = lambda *_, **__: io.BytesIO(b'{"models": []}')
            cfg = self.config()
            self.assertEqual([setup.ollama_call(cfg, '/api/tags') for _ in range(3)], [{'models': []}] * 3)
        self.assertEqual(build.call_count, 1)

    def test_the_models_on_the_card_have_the_names_of_the_menu(self):
        # The page flow uses the same settings, see the flow "training".
        cfg = self.config(helper_clip='other_uncensored.safetensors', vision_model='hf.co/owner/Qwen3.6-35B-A3B-Uncensored-More:Q4_K_M',
                          vision_models={'mine-qwen4:32k': '去審查 Qwen4', 'other/Qwen3.6-35B-Uncensored:Q8': ''})
        self.assertEqual([*noctq_names.helpers(cfg).values()], ['Qwen3-VL 8B · ComfyUI', 'Qwen3-VL 8B Uncensored · ComfyUI', 'Qwen3.6-35B · Ollama', 'Qwen4 · Ollama', 'Qwen3.6-35B-Uncensored:Q8 · Ollama'])
        self.assertEqual([noctq_names.file_name(f) for f in ('NoctQ_V4_int8_convrot.safetensors', 'qwen-image-2.1-step90000-FP8-comfy.safetensors', 'folder/my_own.safetensors')],
                         ['NoctQ V4', 'qwen-image-2.1', 'my own'])
        self.assertEqual(noctq_names.helpers(self.config()), {'builtin': 'Qwen3-VL 8B · ComfyUI'})
        for tag, name in (('qwen3:8b-q4_K_M', 'qwen3:8b'), ('a' * 160, 'a' * 160), ('a' * 161, '其他模型'), ('9' * 10 ** 6, '其他模型'), ('C:\\a\\b c', '其他模型'), ('', '其他模型'), (None, '其他模型'), (['x'], '其他模型')):
            self.assertEqual(noctq_names.asked(tag), {'model': name})
        self.assertEqual(len(noctq_names.short('9' * 10 ** 6)), 160)

    def test_more_large_models_get_a_name(self):
        data = setup.apply_overrides({'vision_model': 'a/Big-35B:Q4'}, ['vision_models.a/Big-35B:Q4=第一個', 'vision_models.my.other:32k='])
        cfg = self.config(**data)
        self.assertEqual(cfg.large, {'ollama': 'a/Big-35B:Q4', 'ollama:my.other:32k': 'my.other:32k'})
        self.assertEqual(cfg.large_names, {'ollama': '第一個', 'ollama:my.other:32k': ''})
        for own, large in (('my.other:32k', cfg.large), ('a/Big-35B:Q4', cfg.large), ('third:8b', {**cfg.large, 'ollama:third:8b': 'third:8b'})):
            with self.subTest(training_model=own):
                self.assertEqual(self.config(**data, training_model=own).large, large, 'it can be chosen, and it is there once')
        with self.assertRaisesRegex(ValueError, 'training_model'):
            self.config(training_model='bad tag')
        for wrong in ({'bad tag': ''}, {'fine:1b': 3}):
            with self.assertRaisesRegex(ValueError, 'vision_models'):
                self.config(vision_models=wrong)


    def test_the_models_of_basalt_are_files_with_a_name(self):
        data = setup.apply_overrides({}, ['basalt_models.models/Fast-35B-Q3.0.basalt=快', 'vision_model=a/Big-35B:Q4'])
        cfg = self.config(**data)
        name = 'Fast-35B-Q3.0'
        self.assertEqual((cfg.large, cfg.large_names), ({'ollama': 'a/Big-35B:Q4', 'basalt:' + name: name}, {'ollama': '', 'basalt:' + name: '快'}))
        self.assertEqual((cfg.basalt_models, cfg.basalt_port in cfg.allowed_ports, self.config().basalt_port in self.config().allowed_ports), ({name: self.dir / 'models/Fast-35B-Q3.0.basalt'}, True, False))
        self.assertEqual((cfg.training_helper, self.config(**data, training_model=name).training_helper, self.config(**data, training_model='a/Big-35B:Q4').training_helper), ('', 'basalt:' + name, 'ollama'))
        self.assertEqual(self.config(**data, training_model=name).large, cfg.large, 'it is no model of Ollama')
        own = self.config(basalt_models={'models/a.basalt': {'name': ' 慢 ', 'options': {'spec': 0}}, 'models/b.basalt': {}, 'models/c.basalt': '快'})
        self.assertEqual((own.large_names, own.basalt_own), ({'basalt:a': '慢', 'basalt:b': '', 'basalt:c': '快'}, {'a': {'spec': 0}, 'b': {}, 'c': {}}), 'one model can have options of its own')
        for wrong in ({'models/fine.gguf': ''}, {'models/bad name.basalt': ''}, {'a/same.basalt': '', 'b/same.basalt': ''}, {'models/fine.basalt': 3}, {'models/fine.basalt': {'spec': 0}},
                      {'models/fine.basalt': {'name': 3}}, {'models/fine.basalt': {'options': []}}):
            with self.assertRaisesRegex(ValueError, 'basalt_models'):
                self.config(basalt_models=wrong)
        with self.assertRaisesRegex(ValueError, 'basalt_url'):
            self.config(**data, basalt_url='http://127.0.0.1:18259')
        self.config(basalt_url='http://127.0.0.1:18259')  # Nobody uses it, so it does not matter.
        self.assertEqual(setup.check_basalt(self.config())['status'], 'OK')
        self.assertIn('basalt.exe', setup.check_basalt(cfg)['detail'])
        cfg = self.config(**data, basalt_exe=str(self.put('basalt.exe', 'x')))
        self.assertIn('Fast-35B-Q3.0.basalt', setup.check_basalt(cfg)['detail'])
        self.put('models/Fast-35B-Q3.0.basalt', 'x')
        self.assertEqual((setup.check_basalt(cfg)['status'], setup.check_ollama(cfg)['status']), ('OK', 'WARN'), 'and it is not looked for in Ollama')
        self.assertNotIn(name, setup.check_ollama(cfg)['detail'])


class Download(Case):
    def handler(self, content, *, ranges=True, cut=0, seen=None, code=None):
        state = {'cut': cut}

        class Files(Quiet):
            def do_GET(self):
                asked = self.headers.get('Range')
                if seen is not None:
                    seen.append(asked)
                if code:
                    return self.send_error(code)
                start = int(asked[6:-1]) if asked and ranges else 0
                body = content[start:]
                self.send_response(206 if asked and ranges else 200)
                if asked and ranges:
                    self.send_header('Content-Range', f'bytes {start}-{len(content) - 1}/{len(content)}')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                if state['cut']:
                    state['cut'] -= 1
                    body = body[:len(body) // 2]
                self.wfile.write(body)
        return Files

    def get(self, content, **options):
        target = self.dir / 'm.safetensors'
        with serve(self.handler(content, **options)) as url:
            setup.fetch(url + '/f', target, len(content), hashlib.sha256(content).hexdigest(), tries=2, pause=0)
        return target

    def test_resumes_after_a_dropped_connection(self):
        content, seen = os.urandom(200_000), []
        self.assertEqual(self.get(content, cut=1, seen=seen).read_bytes(), content)
        self.assertEqual(seen, [None, 'bytes=100000-'])
        self.assertFalse((self.dir / 'm.safetensors.part').exists())

    def test_continues_a_partial_file_from_an_earlier_run(self):
        content, seen = os.urandom(5000), []
        self.put('m.safetensors.part', content[:1234])
        self.assertEqual(self.get(content, seen=seen).read_bytes(), content)
        self.assertEqual(seen, ['bytes=1234-'])

    def test_restarts_when_the_server_ignores_range(self):
        content = os.urandom(5000)
        self.put('m.safetensors.part', b'stale')
        self.assertEqual(self.get(content, ranges=False).read_bytes(), content)

    def test_wrong_hash_never_reaches_the_final_name(self):
        content = os.urandom(5000)
        self.put('m.safetensors.part', b'bad' + content[3:4000])
        with self.assertRaises(setup.SetupError):
            self.get(content)
        self.assertEqual(list(self.dir.iterdir()), [])

    def test_gives_up_but_keeps_the_partial_file(self):
        self.put('m.safetensors.part', b'keep')
        with self.assertRaises(setup.SetupError):
            self.get(os.urandom(5000), code=503)
        self.assertEqual((self.dir / 'm.safetensors.part').read_bytes(), b'keep')

    def test_refusal_stops_at_once(self):
        seen = []
        with self.assertRaises(setup.SetupError):
            self.get(b'x' * 50, code=403, seen=seen)
        self.assertEqual(len(seen), 1)

    def test_existing_file_is_never_replaced(self):
        self.put('m.safetensors', b'mine')
        with self.assertRaises(setup.SetupError):
            self.get(b'x' * 50)
        self.assertEqual((self.dir / 'm.safetensors').read_bytes(), b'mine')

    def test_only_missing_models_are_fetched_into_place(self):
        content = weights()
        catalog = self.catalog(content)
        with serve(self.handler(content)) as url:
            self.assertEqual(setup.download_missing(self.config(), catalog, url), [catalog['vae']['name']])
            self.assertEqual(setup.download_missing(self.config(), catalog, url), [])
        self.assertEqual(setup.check_model(self.config(), 'vae', catalog, True)['status'], 'OK')

    def test_sandbox_never_downloads(self):
        with self.assertRaises(setup.SetupError):
            setup.download_missing(self.config(sandbox={'enabled': True}), self.catalog(weights()), 'http://127.0.0.1:1')


class Main(Case):
    def call(self, *argv, file=None):
        path = self.dir / 'noctq.local.json'
        if file is not None:
            path.write_text(json.dumps(file), encoding='utf-8')
        out = io.StringIO()
        with mock.patch.dict(os.environ, {'NOCTQ_CONFIG': str(path), 'LOCALAPPDATA': str(self.dir)}), \
                mock.patch.object(setup, 'port_free', return_value=True), \
                mock.patch.object(setup.shutil, 'which', return_value=None), \
                mock.patch.object(setup, 'check_python', return_value=setup.result('python', 'OK', 'p', '')), \
                mock.patch.object(setup, 'check_gpu', return_value=setup.result('gpu', 'OK', 'g', '')), \
                contextlib.redirect_stdout(out):
            code = setup.main(['--json', *argv])
        report = json.loads(out.getvalue())
        return code, report, {c['id']: c for c in report['checks']}

    def test_default_run_is_read_only(self):
        code, report, checks = self.call()
        self.assertEqual((code, report['ok']), (1, False))
        self.assertEqual(checks['settings']['status'], 'WARN')
        self.assertEqual(checks['comfyui']['status'], 'FAIL')
        self.assertEqual(list(self.dir.iterdir()), [])

    def test_sandbox_without_models_passes(self):
        self.put('ComfyUI/main.py', '')
        self.put('ComfyUI/comfyui_version.py', '__version__ = "0.49.0"')
        self.put('ComfyUI/comfy/cli_args.py', '"--offline"')
        with mock.patch.object(setup, 'free_space', return_value=1024 ** 4):
            code, report, _ = self.call(file={'sandbox': {'enabled': True}})
        self.assertEqual((code, report['summary']['FAIL']), (0, 0))

    def test_write_then_refuse_then_force(self):
        self.call('--write', '--set', 'label=ONE')
        path = self.dir / 'noctq.local.json'
        self.assertEqual(json.loads(path.read_text('utf-8'))['label'], 'ONE')
        code, _, checks = self.call('--write', '--set', 'label=TWO')
        self.assertEqual((code, checks['write']['status']), (1, 'FAIL'))
        self.assertEqual(json.loads(path.read_text('utf-8'))['label'], 'ONE')
        self.call('--write', '--force', '--set', 'board_port=18251')
        self.assertEqual({k: v for k, v in json.loads(path.read_text('utf-8')).items() if k != 'python'},
                         {'label': 'ONE', 'board_port': 18251})

    def test_broken_settings_are_reported_and_can_be_rebuilt(self):
        path = self.put('noctq.local.json', '{broken')
        _, _, checks = self.call()
        self.assertEqual(checks['settings']['status'], 'FAIL')
        self.assertEqual(path.read_text(), '{broken')
        _, _, checks = self.call('--write', '--force')
        self.assertEqual(checks['settings']['status'], 'OK')
        self.assertEqual([p.read_text() for p in self.dir.glob('*.bak')], ['{broken'])


class Files(unittest.TestCase):
    def test_catalog_matches_the_default_names(self):
        catalog = setup.load_catalog()
        names = {role: item['name'] for role, item in catalog.items()}
        self.assertIn('abliterated', names.pop('helper_clip'))  # offered, never required
        self.assertIn('turbo', names.pop('turbo_lora'))
        self.assertEqual(['sdpose' in names.pop('pose_model'), 'controlnet' in names.pop('pose_control')], [True, True])
        self.assertEqual(names, setup.settings.DEFAULTS['models'])
        for role, item in catalog.items():
            self.assertRegex(item['sha256'], r'\A[0-9a-f]{64}\Z')
            self.assertEqual(item['subdir'], setup.FOLDERS[role][0])
            self.assertTrue(item['path'].endswith(item['name']))

    def test_launcher_keeps_the_bom_windows_powershell_needs(self):
        self.assertTrue((ROOT / 'Setup-NoctQ.ps1').read_bytes().startswith(b'\xef\xbb\xbf'))


if __name__ == '__main__':
    unittest.main()
