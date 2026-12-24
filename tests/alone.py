"""The settings for tests. Every test file imports this before the program, so that a file that runs alone never reaches what is in use on this computer:
not the ComfyUI, the Ollama or the Tailscale, and not the queue for the graphics card. It gives the same answer here and in CI."""
import atexit
import json
import os
import shutil
import tempfile
from pathlib import Path


def settle(folder):
    plain = Path(folder) / 'settings.json'
    plain.write_text(json.dumps({'comfy_url': 'http://127.0.0.1:18298', 'ollama_url': 'http://127.0.0.1:18299', 'other_ollama_url': '', 'tailscale_exe': str(Path(folder) / 'no-tailscale.exe'), 'gpu_lease_dir': str(Path(folder) / 'lease')}), 'utf-8')
    os.environ['NOCTQ_CONFIG'] = str(plain)


if not os.environ.get('NOCTQ_CONFIG'):  # run_all.py has set it for all of them.
    _folder = tempfile.mkdtemp(prefix='noctq-alone-')
    atexit.register(shutil.rmtree, _folder, ignore_errors=True)
    settle(_folder)
