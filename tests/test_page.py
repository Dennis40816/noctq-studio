"""Use the page like a person would, in a real browser, against the ComfyUI stand-in."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from lab import Environment, Service, free_port, picture

FLOWS = Path(__file__).resolve().parent / 'page' / 'flows.mjs'


def browser():
    if not shutil.which('node'):
        return False
    look = "import('./driver.mjs').then(m=>process.exit(m.browserPath()?0:1))"
    return subprocess.run(['node', '-e', look], cwd=FLOWS.parent).returncode == 0


@unittest.skipUnless(browser(), 'needs Node 22 and Brave, Chrome or Edge')
class PageTest(unittest.TestCase):
    GROUP = 1  # one browser and one workbench per flow

    def flow(self, name):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            more, guest = {}, None
            if name == 'talk':  # The second one stands for the Ollama of another program.
                port = free_port()
                guest = Service(port, [sys.executable, '-B', '-X', 'utf8', str(FLOWS.parents[1] / 'fake_ollama.py'), str(port), 'guest:7b'], dict(os.environ))
                more = {'ollama': True, 'helper_clip': '', 'other_ollama_url': f'http://127.0.0.1:{port}'}
            if name == 'tabs':
                more = {'ollama': True, 'basalt': True, 'helper_clip': ''}
            if name in ('connect', 'away'):
                more = {'tailscale': {'state': 'NeedsLogin'} if name == 'connect' else {}}
            if name == 'gone':
                more = {'ollama': True, 'helper_clip': ''}
            if name in ('settings', 'models'):
                more = {'ollama': True, 'basalt': True}
            # As a phone sees it. By hand that is possible for every flow, and finds what only works on the computer itself. These two begin there, because they turn the switch.
            away = name == 'gone' or bool(os.environ.get('NOCTQ_PAGE_AWAY')) and name not in ('connect', 'away')
            env = Environment(folder, turbo_lora='chatrlabs-omni-turbo-8step-fp32.safetensors' if name == 'steps' else '',
                              **({'pose_model': 'pose.safetensors', 'pose_control': 'control.safetensors'} if name == 'pose' else {}),
                              **({'vision_model': 'hf.co/owner/Qwen3.6-35B-A3B-Uncensored-More:Q4_K_M'} if name == 'phone' else {}),
                              **({'helper_clip': 'other_uncensored.safetensors', 'vision_model': 'hf.co/owner/Qwen3.6-35B-A3B-Uncensored-More:Q4_K_M',
                                  'training_model': 'mine-qwen4:32k',
                                  'vision_models': {'mine-qwen4:32k': '去審查 Qwen4', 'other/Qwen3.6-35B-Uncensored:Q8': ''},
                                  'basalt_models': {'models/Qwen4-35B-A3B-Uncensored-STQ-3.000bpw-16GB.basalt': ''}} if name == 'training' else more),
                              **({'tailscale': {}} if away and 'tailscale' not in more else {}))
            try:
                if guest:
                    guest.start()
                env.start()
                if away:
                    self.assertEqual(env.call('/api/phone', {'on': True})[1]['state'], 'on')
                if name == 'trash':
                    env.fill_trash(230)
                picture((1280, 960)).save(Path(folder) / 'base.png')
                picture((800, 600)).save(Path(folder) / 'small.png')
                picture((900, 1200)).save(Path(folder) / 'photo.png')
                turned = Image.Exif()
                turned[274] = 6  # As a phone stores a photo that was taken upright.
                picture((4000, 3000)).save(Path(folder) / 'camera.jpg', quality=95, exif=turned)
                whole = Path(folder) / 'whole folder'
                (whole / 'more').mkdir(parents=True)
                picture((600, 1100)).save(whole / 'tall.png')
                picture((1500, 520)).save(whole / 'more' / 'tall.png')
                (whole / 'tall.txt').write_text('直的圖，旁邊有描述\n', encoding='utf-8')
                (whole / 'notes.pdf').write_bytes(b'x')
                done = subprocess.run(['node', str(FLOWS), name, str(env.board_port), str(env.comfy.port), folder, *[str(service.port) for service in (env.ollama, guest) if service]],
                                      capture_output=True, text=True, encoding='utf-8', timeout=100, env={**os.environ, 'NOCTQ_PAGE_AWAY': '1' if away else ''})
                self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
            finally:
                env.stop()
                if guest:
                    guest.kill()


for _name in ('create', 'line', 'stop', 'edit', 'region', 'pair', 'batch', 'versions', 'library', 'trash', 'dialogs', 'settings', 'models', 'connect', 'away', 'gone', 'kinds', 'followed', 'redraw', 'styles', 'looks', 'folders', 'broken', 'moved', 'steps', 'size', 'letters', 'phone', 'writing', 'training', 'waiting', 'trained', 'backup', 'live', 'tips', 'pose', 'talk', 'tabs'):
    setattr(PageTest, 'test_' + _name, lambda self, name=_name: self.flow(name))

if __name__ == '__main__':
    unittest.main()
