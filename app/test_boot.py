"""Sandboxed start for a test environment. Settings decide the ports and blocked paths.

The guard is a safety net against mistakes, not a security boundary: it stops this
process from connecting anywhere except its own local services, and from opening
files under any path listed in sandbox.blocked_paths.
"""
from pathlib import Path
import os
import runpy
import sys

app = Path(__file__).resolve().parent
root = app.parent
if not Path(sys.executable).resolve().is_relative_to(root):
    raise RuntimeError('Use the private test interpreter inside this folder')
os.chdir(root)
sys.path[:] = [str(app)] + [s for s in sys.path if Path(s).resolve().is_relative_to(root)]
for key in list(os.environ):
    if key.startswith('NOCTQ_') or key.lower().endswith('_proxy'):
        os.environ.pop(key)
from noctq_config import CONFIG

if not CONFIG.sandbox:
    raise RuntimeError('sandbox.enabled must be true in noctq.local.json')
for key in ('TEMP', 'TMP', 'TORCH_HOME', 'HF_HOME', 'XDG_CACHE_HOME', 'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA'):
    loc = root / 'cache' / key
    loc.mkdir(exist_ok=True, parents=True)
    os.environ[key] = str(loc)
os.environ.update(NO_PROXY='*', HF_HUB_OFFLINE='1')
if not CONFIG.use_gpu:
    os.environ['CUDA_VISIBLE_DEVICES'] = '-1'
own = [root / 'references', root / 'board-history.sqlite3', CONFIG.comfy_input, CONFIG.comfy_output,
       *([] if CONFIG.use_gpu else [CONFIG.gpu_lease_dir]), *(CONFIG.comfy_dir / n for n in ('temp', 'user', 'models'))]
for p in own:
    if (not p.is_relative_to(root) or p.resolve() != p
            or (p.exists() and p.is_file() and p.stat().st_nlink != 1)):
        raise RuntimeError('Unexpected test path: ' + p.name)


def protect(event, args):
    if event == 'socket.connect':
        address = args[1]
        # Windows asyncio builds its internal socketpair on an ephemeral loopback port.
        import socket
        if sys._getframe(1).f_code is socket._fallback_socketpair.__code__ and address[0] in ('127.0.0.1', '::1'):
            return
        if (not isinstance(address, tuple) or address[0] not in ('127.0.0.1', '::1')
                or address[1] not in CONFIG.allowed_ports):
            raise PermissionError('Test outbound address blocked')
    if event == 'open' and isinstance(args[0], (str, bytes)):
        s = os.path.normcase(os.path.abspath(os.fsdecode(args[0])))
        if any(t in s for t in CONFIG.blocked_paths):
            mode, flags = args[1], args[2]
            reading = mode in ('r', 'rb') if mode else not flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC)
            if reading and s in CONFIG.allowed_files:
                return
            raise PermissionError('Path outside the test environment blocked')


if __name__ == '__main__':
    sys.addaudithook(protect)
    if sys.argv[1:] == ['comfy']:
        sys.argv = [str(CONFIG.comfy_dir / 'main.py'), *([] if CONFIG.use_gpu else ['--cpu']), '--disable-all-custom-nodes', '--whitelist-custom-nodes', 'noctq_open_jobs',
                    *CONFIG.comfy_command(), '--base-directory', str(CONFIG.comfy_dir)]
        runpy.run_path(sys.argv[0], run_name='__main__')
    elif sys.argv[1:] == ['board']:
        runpy.run_path(str(app / 'noctq_board.py'), run_name='__main__')
    else:
        raise SystemExit('Specify board or comfy')
