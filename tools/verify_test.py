"""Smoke check for the running sandbox. Only talks to the ports in noctq.local.json."""
from pathlib import Path
import json
import os
import runpy
import sys
import time
import urllib.request as http
import uuid

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'app'))
import psutil
from noctq_config import CONFIG

assert Path(sys.executable).resolve().is_relative_to(root), 'Use the private test interpreter'
assert CONFIG.sandbox, 'Only a sandbox may be verified with this script'
names = {CONFIG.board_port: 'board', CONFIG.comfy_port: 'comfy'}
ports = {c.laddr.port: c.pid for c in psutil.net_connections(kind='tcp')
         if c.status == 'LISTEN' and c.laddr.port in names}
opener = http.build_opener(http.ProxyHandler({}))


def request(port, path, data=None):
    proc = psutil.Process(ports[port])
    assert Path(proc.exe()) == Path(sys.executable) and Path(proc.cwd()) == root
    assert proc.cmdline()[-2:] == ['app/test_boot.py', names[port]]
    req = http.Request(f'http://127.0.0.1:{port}{path}', data=json.dumps(data).encode() if data else None,
                       headers={'Content-Type': 'application/json'})
    with opener.open(req, timeout=10) as response:
        return response.read()


info = json.loads(request(CONFIG.board_port, '/health'))
assert info['build'] == CONFIG.build, info
html = request(CONFIG.board_port, '/').decode()
assert CONFIG.title in html and CONFIG.comfy_url in html and '{{' not in html
assert (root / 'board-history.sqlite3').is_file()
guard = runpy.run_path(str(root / 'app/test_boot.py'))['protect']
foreign = next(p for p in range(18188, 19000) if p not in CONFIG.allowed_ports)
attempts = [('socket.connect', (None, ('127.0.0.1', foreign))), ('socket.connect', (None, ('192.0.2.1', 443)))]
attempts += [('open', (os.path.join('X:\\', term.strip('\\/'), 'dummy'), 'rb', 0)) for term in CONFIG.blocked_paths]
attempts += [('open', (name, 'wb', 0)) for name in CONFIG.allowed_files]
for event, value in attempts:
    try:
        guard(event, value)
    except PermissionError:
        continue
    raise AssertionError(f'The sandbox guard did not reject a synthetic {event}')
print('Test UI, DB, replay, guard OK')
if '--board-only' in sys.argv:
    sys.exit()
from PIL import Image

assert json.loads(request(CONFIG.comfy_port, '/system_stats'))['devices'][0]['type'] == ('cuda' if CONFIG.use_gpu else 'cpu')
prefix = 'isolated_check_' + uuid.uuid4().hex
graph = {'1': {'class_type': 'EmptyImage', 'inputs': {'width': 64, 'height': 64, 'batch_size': 1, 'color': 16711680}},
         '2': {'class_type': 'SaveImage', 'inputs': {'images': ['1', 0], 'filename_prefix': prefix}}}
assert json.loads(request(CONFIG.comfy_port, '/prompt', {'prompt': graph}))['prompt_id']
out = CONFIG.comfy_output / (prefix + '_00001_.png')
deadline = time.monotonic() + 15
while not out.is_file() and time.monotonic() < deadline:
    time.sleep(.2)
time.sleep(.2)
assert out.resolve() == out and out.is_file()
with Image.open(out) as im:
    assert im.size == (64, 64) and im.convert('RGB').getpixel((32, 32)) == (255, 0, 0)
out.unlink()
print('Isolated 64x64 PNG verified and removed')
