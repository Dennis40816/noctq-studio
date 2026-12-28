"""The settings for tests. Every test file imports this before the program, so that a file that runs alone never reaches what is in use on this computer:
not the ComfyUI, the Ollama or the Tailscale, and not the queue for the graphics card. It gives the same answer here and in CI."""
import atexit
import json
import os
import shutil
import tempfile
from pathlib import Path

MAIN = {18188, 18189, 18190, 18191, 18886}  # The ports of the daily workbench. No test ever talks to one of them.


def own_ports(settings):
    """Every address in the settings belongs to the test. One that is left out would be the usual one, and that is in use on this computer."""
    for key in ('board_port', 'comfy_url', 'ollama_url', 'basalt_url', 'other_ollama_url'):
        said = str(settings.get(key, 'nothing'))
        port = said.rsplit(':', 1)[-1].strip('/')
        if said and (not port.isdecimal() or int(port) in MAIN | {11434}):
            raise ValueError(f'The settings of a test need a port of their own for {key}, not {said}. See Environment in tests/lab.py.')
    return settings


def settle(folder):
    plain = Path(folder) / 'settings.json'
    plain.write_text(json.dumps(own_ports({'board_port': 18297, 'comfy_url': 'http://127.0.0.1:18298', 'ollama_url': 'http://127.0.0.1:18299', 'basalt_url': 'http://127.0.0.1:18296', 'other_ollama_url': '', 'tailscale_exe': str(Path(folder) / 'no-tailscale.exe'), 'gpu_lease_dir': str(Path(folder) / 'lease')})), 'utf-8')
    os.environ['NOCTQ_CONFIG'] = str(plain)


if not os.environ.get('NOCTQ_CONFIG'):  # run_all.py has set it for all of them.
    _folder = tempfile.mkdtemp(prefix='noctq-alone-')
    atexit.register(shutil.rmtree, _folder, ignore_errors=True)
    settle(_folder)
