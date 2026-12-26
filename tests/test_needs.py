"""The list that tells before a training whether everything is there. Small files stand for the models, no real service is asked."""
import http.server
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_effort
import noctq_needs
import noctq_training as training
from lab import free_port
from noctq_config import Config


class Needs(unittest.TestCase):
    """A server in this process stands for ComfyUI and Ollama."""

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(mock.patch.object(noctq_effort, 'FILE', self.root / 'thinking.json'))
        self.heard, self.answers = [], {'/queue': {}, '/api/tags': {'models': []}}
        case = self

        class Services(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or 'null')
                case.heard.append((self.path, body and body['model']))
                answer = case.answers.get(self.path, 404)
                answer = answer(body and body['model']) if callable(answer) else answer
                if isinstance(answer, bytes):  # Another program has the port, and it speaks another language.
                    return self.wfile.write(answer)
                self.send_response(answer if isinstance(answer, int) else 200)
                self.end_headers()
                self.wfile.write(json.dumps(answer).encode())
            do_POST = do_GET

            def log_message(self, *args):
                pass
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Services)
        threading.Thread(target=server.serve_forever, kwargs={'poll_interval': .02}, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.there, self.closed = (f'http://127.0.0.1:{port}' for port in (server.server_port, free_port()))
        self.set()

    def set(self, comfy=True, ollama=True, **data):
        """The settings of a workbench whose services answer, or not."""
        ports = {'board_port': free_port(), 'comfy_url': self.there if comfy else self.closed, 'ollama_url': f'http://127.0.0.1:{free_port()}'}
        config = Config({**ports, 'ollama_autostart': False, 'ollama_models': 'ollama', **data}, base=self.root)
        config.ollama_url = self.there if ollama else self.closed  # Two services on one port are no settings for a real workbench.
        self.enterContext(mock.patch.object(noctq_needs, 'CONFIG', config))
        self.enterContext(mock.patch.object(noctq_needs.noctq_comfy, 'CONFIG', config))
        return config

    def put(self, name, data=b''):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    def model(self, folder, name):
        head = json.dumps({'w': {'dtype': 'U8', 'shape': [64], 'data_offsets': [0, 64]}}).encode()
        return self.put(f'ComfyUI/models/{folder}/{name}', len(head).to_bytes(8, 'little') + head + b'x' * 64)

    def row(self, what, *helpers):
        rows = [r for r in noctq_needs.look(*helpers) if r['what'] == what]
        self.assertEqual(len(rows), 1, what)
        return rows[0]

    def test_a_file_is_missing_half_copied_or_there(self):
        config = self.set(turbo_lora='own-turbo.safetensors')
        row = self.row('VAE')
        self.assertEqual((row['name'], row['verdict'], row['link']), (config.vae, 'no', 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1'))
        self.assertIn(str(self.root / 'ComfyUI/models/vae'), row['todo'])
        path = self.model('vae', config.vae)
        whole = path.read_bytes()
        self.assertEqual(self.row('VAE'), {'what': 'VAE', 'name': config.vae, 'verdict': 'yes', 'todo': '', 'link': ''})
        for part in (whole[:-1], whole[:20], b''):
            path.write_bytes(part)
            row = self.row('VAE')
            self.assertEqual((row['verdict'], row['todo'][:6], row['link'][:8]), ('no', '檔案不完整。', 'https://'), len(part))
            self.assertIn(str(path.parent), row['todo'])
        path.write_bytes(whole)
        with mock.patch.object(noctq_needs, 'header_error', side_effect=PermissionError):  # Whoever copies it holds it.
            self.assertEqual(self.row('VAE')['verdict'], 'no')
        # The older folder of ComfyUI counts too. And only the file that the catalogue names has a page to load it from.
        self.model('unet', config.unet)
        self.assertEqual(self.row('生圖模型')['verdict'], 'yes')
        turbo = self.row(noctq_needs.FILES['turbo_lora'])
        self.assertEqual((turbo['name'], turbo['verdict'], turbo['link']), ('own-turbo.safetensors', 'no', ''))
        self.set()
        self.assertNotIn(noctq_needs.FILES['turbo_lora'], [r['what'] for r in noctq_needs.look()], 'a workbench without it does not miss it')

    def test_comfyui_is_missing_silent_or_there(self):
        self.assertIn(str(self.root / 'ComfyUI'), self.row('ComfyUI')['todo'])
        self.assertEqual((self.row('ComfyUI')['verdict'], self.heard), ('no', []))
        self.put('ComfyUI/main.py')
        self.assertEqual(self.row('ComfyUI')['verdict'], 'yes')
        self.answers['/queue'] = 500
        self.assertEqual(self.row('ComfyUI')['verdict'], 'no')
        self.answers['/queue'] = b'220 mail\r\n'
        self.assertEqual(self.row('ComfyUI')['verdict'], 'no', 'another program has the port, and the rest of the list is still there')
        self.set(comfy=False)
        self.assertRegex(self.row('ComfyUI')['todo'], '^沒有回應.*Start-NoctQ.cmd')

    def test_a_model_in_ollama_is_there_and_can_see(self):
        self.set(vision_model='eye', vision_models={'own/Text:1b': '文字'})
        self.assertEqual((self.row('寫描述的模型', 'ollama')['verdict'], self.row('寫描述的模型', 'ollama')['name']), ('no', 'eye'))
        self.assertIn('ollama pull eye', self.row('寫描述的模型', 'ollama')['todo'])
        self.answers.update({'/api/tags': {'models': [{'name': 'eye:latest'}, {'name': 'own/text:1b'}]}, '/api/show': lambda model: {'capabilities': ['completion', *['vision'] * (model == 'eye')]}})
        self.assertEqual(self.row('寫描述的模型', 'ollama'), {'what': '寫描述的模型', 'name': 'eye', 'verdict': 'yes', 'todo': '', 'link': ''})
        blind = self.row('檢查描述的模型', 'ollama', 'ollama:own/Text:1b')
        self.assertEqual((blind['name'], blind['verdict'], blind['todo'][:9]), ('文字', 'no', '這個模型不能看圖。'))
        self.assertEqual({path for path, _ in self.heard} - {'/api/tags', '/api/show'}, set(), 'nothing is loaded for a look')
        # Ollama answers, but it cannot read this one. That is neither an Ollama that is closed, nor a model that is ready.
        self.put('ollama/manifests/registry.ollama.ai/library/eye/latest')
        for auto in (False, True):
            self.set(vision_model='eye', ollama_autostart=auto, ollama_exe=str(self.put('ollama.exe')))
            for trouble, verdict in ((404, 'no'), (500, 'no'), (b'x\r\n', 'unsure')):
                with self.subTest(auto=auto, trouble=trouble):
                    self.answers['/api/show'] = trouble
                    row = self.row('寫描述的模型', 'ollama')
                    self.assertEqual((row['verdict'], 'Ollama' in row['todo'], '沒有回應' in row['todo']), (verdict, True, False))

    def test_an_ollama_that_does_not_run_may_start_by_itself(self):
        self.set(ollama=False, vision_model='eye')
        self.assertRegex(self.row('寫描述的模型', 'ollama')['todo'], '^Ollama 沒有回應。請先啟動它')
        self.enterContext(mock.patch.object(noctq_needs, 'ollama_call', side_effect=ConnectionRefusedError))  # The real port takes two seconds to say so.
        exe = {'ollama_exe': str(self.put('ollama.exe'))}
        self.set(ollama=False, vision_model='eye', **exe)
        self.assertEqual(self.row('寫描述的模型', 'ollama')['verdict'], 'no', 'nobody would start it')
        self.set(ollama=False, vision_model='eye', ollama_autostart=True)
        self.assertEqual(self.row('寫描述的模型', 'ollama')['verdict'], 'no', 'there is nothing to start')
        # The run starts it. Until then the files of Ollama tell which models it has. A newer one keeps them in a second folder.
        for tag, file in (('eye', 'manifests/registry.ollama.ai/library/eye/latest'), ('eye:8b', 'manifests/registry.ollama.ai/library/eye/8b'), ('me/eye:8b', 'manifests/registry.ollama.ai/me/eye/8b'),
                          ('hf.co/me/Eye-GGUF:Q4', 'manifests/hf.co/me/Eye-GGUF/Q4'), ('two', 'manifests-v2/ollama.com/library/two/latest'), ('hf.co/me/two:Q4', 'manifests-v2/hf.co/me/two/Q4')):
            with self.subTest(tag):
                self.set(ollama=False, vision_model=tag, ollama_autostart=True, **exe)
                row = self.row('寫描述的模型', 'ollama')
                self.assertEqual((row['verdict'], row['todo'][:12]), ('unsure', 'Ollama 還沒啟動。'))
                self.put('ollama/' + file)
                self.assertEqual(self.row('寫描述的模型', 'ollama')['verdict'], 'yes')

    def test_a_model_of_basalt_is_a_file(self):
        what, fast = '寫描述和檢查的模型', 'basalt:Fast-35B'
        self.set(basalt_models={'models/Fast-35B.basalt': '快'})
        self.assertRegex(self.row(what, fast, fast)['todo'], 'basalt_exe')
        self.set(basalt_models={'models/Fast-35B.basalt': '快'}, basalt_exe=str(self.put('basalt.exe')))
        row = self.row(what, fast, fast)
        self.assertEqual((row['name'], row['verdict'], str(self.root / 'models') in row['todo']), ('快', 'no', True))
        self.put('models/Fast-35B.basalt')
        self.assertEqual(self.row(what, fast, fast)['verdict'], 'yes')
        # A training from another workbench names a model that is not in the settings. The run takes the built-in one, and so does the list.
        for unknown in ('basalt:Gone', 'ollama:gone:1b', 'ollama', 'clip', 'builtin'):
            self.assertEqual([r['what'] for r in noctq_needs.look(unknown, unknown)], ['ComfyUI', '生圖模型', '文字模型', 'VAE'], unknown)

    def test_the_other_text_model_is_a_file_of_comfyui(self):
        self.set(helper_clip='other.safetensors')
        self.assertEqual([self.row('寫描述的模型', 'clip')[k] for k in ('name', 'verdict')], ['other.safetensors', 'no'])
        self.model('text_encoders', 'other.safetensors')
        self.assertEqual([r['verdict'] for r in noctq_needs.look('clip', 'builtin')], ['yes', 'no', 'no', 'no', 'no'])

    def test_the_page_of_the_models_gets_every_one_with_its_size(self):
        config = self.set(helper_clip='other-uncensored.safetensors', vision_model='eye', vision_models={'own/Text:1b': '文字'}, basalt_models={'models/Fast-35B.basalt': '快'}, basalt_exe=str(self.put('basalt.exe')))
        self.model('vae', config.vae)
        self.put('models/Fast-35B.basalt', b'x' * 77)
        self.answers.update({'/api/tags': {'models': [{'name': 'eye:latest', 'size': 5000}, {'name': 'own/text:1b', 'size': 10}]}, '/api/show': lambda model: {'capabilities': ['completion', *['vision'] * (model == 'eye')]}})
        rows = {row['id']: row for row in noctq_needs.every()}
        self.assertEqual([*rows], ['unet', 'vae', 'builtin', 'clip', 'ollama', 'ollama:own/Text:1b', 'basalt:Fast-35B'], 'only what the settings name')
        self.assertEqual({key: (row['verdict'], row['bytes'], row['called']) for key, row in rows.items()}, {
            'unet': ('no', 7256784368, 'NoctQ V4'), 'vae': ('yes', (self.root / 'ComfyUI/models/vae' / config.vae).stat().st_size, 'qwen image 2.1 vae'),  # A missing one has the size that it will have.
            'builtin': ('no', 9350798360, 'Qwen3-VL 8B · ComfyUI'), 'clip': ('no', None, 'Qwen3-VL 8B Uncensored · ComfyUI'), 'ollama': ('yes', 5000, 'eye · Ollama'), 'ollama:own/Text:1b': ('yes', 10, '文字 · Ollama'), 'basalt:Fast-35B': ('yes', 77, '快 · Basalt')})
        self.assertEqual((rows['ollama:own/Text:1b']['name'], rows['ollama:own/Text:1b']['todo'][:4]), ('own/Text:1b', '不能看圖'), 'it is there, and good enough to talk with')
        self.assertEqual({key: row['levels'] for key, row in rows.items() if 'levels' in row}, {'ollama': [], 'ollama:own/Text:1b': [], 'basalt:Fast-35B': None}, 'only a running Basalt tells how much its models think')
        self.assertIn('找不到這個檔案', rows['unet']['todo'])
        self.assertTrue(rows['unet']['link'])
        self.assertEqual({path for path, _ in self.heard} - {'/api/tags', '/api/show'}, set(), 'nothing is loaded for a look')
        self.answers['/api/show'] = lambda model: {'capabilities': ['vision', 'thinking'], **({'thinking': {'values': ['high', False], 'default': 'high'}} if model == 'eye' else {})}
        self.assertEqual({row['id']: row['levels'] for row in noctq_needs.every() if row.get('levels')}, {'ollama': ['off', 'high'], 'ollama:own/Text:1b': ['off', 'on']})
        # Without a running Ollama the small files that it keeps tell the size.
        self.enterContext(mock.patch.object(noctq_needs, 'ollama_call', side_effect=ConnectionRefusedError))
        for told, size in ((json.dumps({'config': {'size': 1}, 'layers': [{'size': 20}, {'size': 300}]}).encode(), 321), (b'', None), (b'{}', None)):
            self.put('ollama/manifests/registry.ollama.ai/library/eye/latest', told)
            self.assertEqual(next((row['bytes'], row['levels']) for row in noctq_needs.every() if row['id'] == 'ollama'), (size, ['off', 'high']), 'what it said about the thinking stays')

    def test_a_service_that_is_slow_holds_up_no_other(self):
        self.put('ComfyUI/main.py')
        self.set(vision_model='eye', vision_models={'other': ''})
        together = threading.Barrier(3, timeout=5)  # Broken when one of the questions waits for the answer to another.

        def slow(_):
            together.wait()
            return {'models': [{'name': 'eye:latest'}, {'name': 'other:latest'}]}
        self.answers.update({'/queue': slow, '/api/tags': slow, '/api/show': lambda model: {'capabilities': ['vision']}})
        rows = noctq_needs.look('ollama', 'ollama:other')
        self.assertEqual([(r['what'], r['verdict']) for r in rows[:3]], [('寫描述的模型', 'yes'), ('檢查描述的模型', 'yes'), ('ComfyUI', 'yes')], 'in the order in which they are used')

    def test_the_models_that_write_count_as_long_as_there_is_something_to_write(self):
        self.enterContext(mock.patch.multiple(training, HOME=self.root / 'style-training', LORAS=self.root / 'loras'))
        folder = training.HOME / '我的'
        folder.mkdir(parents=True)
        training.settings(folder)
        asked = []
        self.enterContext(mock.patch.object(noctq_needs, 'look', lambda *helpers: asked.append(helpers)))

        def needs(**settings):
            path = folder / training.SETTINGS
            path.write_text(json.dumps({**json.loads(path.read_text('utf-8')), '描述模型': 'ollama:a', '檢查模型': 'ollama:b', '純提示': False, '寫完就訓練': False, **settings}), 'utf-8')
            training.needed('我的')
            return asked.pop()
        self.assertEqual(needs(), ('ollama:a', 'ollama:b'), 'no picture is there yet')
        picture = folder / 'a.png'
        Image.new('RGB', (800, 600)).save(picture)
        self.assertEqual((needs(), needs(純提示=True)), (('ollama:a', 'ollama:b'), ('ollama:a', None)), 'only the words of the person are sent, and nothing is checked')
        picture.with_suffix('.txt').write_text('一位少年', 'utf-8')
        self.assertEqual((needs(), needs(寫完就訓練=True)), ((None, None),) * 2, 'every description is there')
        training.keep_check(picture, '', [], written='一位少年')
        self.assertEqual((needs(), needs(寫完就訓練=True), needs(寫完就訓練=True, 純提示=True)), ((None, None), (None, 'ollama:b'), (None, None)), 'the training checks first what an earlier run only wrote')


if __name__ == '__main__':
    unittest.main()
