"""Start real workbench processes against the ComfyUI stand-in, in a temporary folder."""
import base64
import io
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from contextlib import closing
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
_open = urllib.request.build_opener(urllib.request.ProxyHandler({})).open
os.environ.update({'NOCTQ_DRIVES': '', 'OneDrive': '', 'OneDriveConsumer': '', 'OneDriveCommercial': ''})  # No test looks at the disks and the cloud drives of this computer, and neither does what it starts.


claims = []
# Browsers refuse to open these ports (ERR_UNSAFE_PORT).
REFUSED = {1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, *range(6665, 6670), 6679, 6697, 10080}


def free_port():
    """A port that no other test process gets. The same UDP port stays bound as the claim until this process ends."""
    while True:
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
        if port in REFUSED:
            continue
        claim = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            claim.bind(('127.0.0.1', port))
        except OSError:
            claim.close()
            continue
        claims.append(claim)
        return port


def end_together():
    """Services end with the test process, also when it is killed. Without this they stay and hold their ports."""
    if sys.platform != 'win32':
        return
    import ctypes
    from ctypes import wintypes

    class Limits(ctypes.Structure):
        # JOBOBJECT_EXTENDED_LIMIT_INFORMATION. Only the flags matter here.
        _fields_ = [('times', ctypes.c_int64 * 2), ('flags', wintypes.DWORD), ('sizes', ctypes.c_size_t * 2),
                    ('active', wintypes.DWORD), ('affinity', ctypes.c_size_t), ('classes', wintypes.DWORD * 2),
                    ('io', ctypes.c_uint64 * 6), ('memory', ctypes.c_size_t * 4)]
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateJobObjectW.restype = kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.SetInformationJobObject.argtypes = wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD
    kernel.AssignProcessToJobObject.argtypes = wintypes.HANDLE, wintypes.HANDLE
    job, limits = kernel.CreateJobObjectW(None, None), Limits(flags=0x2000)  # KILL_ON_JOB_CLOSE
    if not (job and kernel.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits))
            and kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess())):
        raise ctypes.WinError(ctypes.get_last_error())


end_together()


def picture(size=(640, 480), color=(90, 120, 150)):
    image = Image.new('RGB', size, color)
    pen = ImageDraw.Draw(image)
    for i in range(0, size[0], 24):
        pen.line((i, 0, size[0] - i, size[1]), fill=(i % 255, 200 - i % 180, 60), width=3)
    return image


def png(image):
    buffer = io.BytesIO()
    image.save(buffer, 'PNG')
    return base64.b64encode(buffer.getvalue()).decode()


class Service:
    def __init__(self, port, command, env):
        self.port, self.command, self.env, self.process = port, command, env, None

    def start(self):
        self.log = tempfile.TemporaryFile()
        self.process = subprocess.Popen(self.command, env=self.env, stdout=self.log, stderr=self.log,
                                        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            with socket.socket() as s:
                s.settimeout(.2)
                if s.connect_ex(('127.0.0.1', self.port)) == 0:
                    return self
            if self.process.poll() is not None:
                break
            time.sleep(.05)
        raise RuntimeError('service did not start: ' + self.output())

    def output(self):
        self.log.seek(0)
        return self.log.read().decode(errors='replace')[-3000:]

    def kill(self):
        if self.process and self.process.poll() is None:
            self.process.kill()
        if self.process:
            self.process.wait()
            self.log.close()
            self.process = None


def stand_in(folder, **said):
    """A program that answers like tailscale.exe. It keeps everything in the folder 'tailscale' beside it."""
    home = Path(folder) / 'tailscale'
    home.mkdir()
    (home / 'says.json').write_text(json.dumps(said), encoding='utf-8')
    exe = Path(folder) / 'tailscale.cmd'
    exe.write_text(f'@"{sys.executable}" -B -X utf8 "{ROOT / "tests/fake_tailscale.py"}" "{home}" %*\n', encoding='utf-8')
    return exe


class Environment:
    """One workbench plus its own ComfyUI stand-in. Two of them may share a lease folder."""

    def __init__(self, folder, name='main', lease=None, supervised=False, ollama=False, basalt=False, tailscale=None, **settings):
        self.folder = Path(folder) / name
        self.folder.mkdir(parents=True)
        self.board_port, comfy_port, ollama_port, basalt_port = free_port(), free_port(), free_port(), free_port()
        self.settings = {'environment': name, 'board_port': self.board_port, 'comfy_url': f'http://127.0.0.1:{comfy_port}',
                         'comfy_dir': 'comfy', 'ollama_url': f'http://127.0.0.1:{ollama_port}', 'ollama_autostart': False,
                         'vision_model': 'helper:test' if ollama else '', 'vision_models': {'second:35b': 'Second'} if ollama else {},
                         'helper_clip': 'other_uncensored.safetensors' if ollama else '',
                         'other_ollama_url': '',  # Never the Ollama app of this computer.
                         'tailscale_exe': 'no-tailscale.exe',  # Nor its Tailscale.
                         'data_dir': 'data', 'gpu_lease_dir': str(lease or self.folder / 'lease'), 'gpu_admission_mib': 0,
                         **settings}
        if basalt:  # The workbench starts it by itself, as it does with the real one.
            engine = self.folder / 'basalt.cmd'
            engine.write_text(f'@"{sys.executable}" -B -X utf8 "{ROOT / "tests/fake_basalt.py"}" %*\n', encoding='utf-8')
            self.settings.update(basalt_url=f'http://127.0.0.1:{basalt_port}', basalt_exe=str(engine), basalt_models={'models/Fast-35B-Uncensored.basalt': 'Fast'})
        if tailscale is not None:  # What it says at first, see fake_tailscale.py.
            self.settings.update(tailscale_exe=str(stand_in(self.folder, **tailscale)))
        path = self.folder / 'settings.json'
        path.write_text(json.dumps(self.settings), encoding='utf-8')
        self.downloads = self.folder / 'Downloads'
        self.downloads.mkdir()
        env = {'NOCTQ_RESTART': '', **os.environ, 'NOCTQ_CONFIG': str(path), 'NOCTQ_DOWNLOADS': str(self.downloads), 'PYTHONIOENCODING': 'utf-8'}  # Whether this computer waits for a restart is no matter of a test, nor is what a person has downloaded.
        python = [sys.executable, '-B', '-X', 'utf8']
        self.supervised = supervised
        keeper = [*python, str(ROOT / 'app/noctq_supervise.py')] if supervised else []
        self.comfy = Service(comfy_port, [*keeper, *python, str(ROOT / 'tests/fake_comfy.py'), str(comfy_port), str(self.folder / 'comfy')], env)
        self.ollama = Service(ollama_port, [*python, str(ROOT / 'tests/fake_ollama.py'), str(ollama_port), 'helper:test', 'second:35b'], env) if ollama else None
        self.python, self.engine = python, ([*python, str(ROOT / 'app/noctq_basalt.py')], env)
        self.board = Service(self.board_port, [*python, str(ROOT / 'app/noctq_board.py')], env)

    def start(self):
        self.comfy.start()
        if self.ollama:
            self.ollama.start()
        self.board.start()
        self.call('/api/jobs')  # The port opens before the history is ready. The first answer comes after.
        return self

    def stop(self):
        self.board.kill()
        if self.settings.get('basalt_exe'):
            self.end_basalt()
        if self.supervised:
            self.end_comfy(0)
        self.comfy.kill()
        if self.ollama:
            self.ollama.kill()

    def end_basalt(self):
        """What Restart-NoctQ.ps1 does. Returns what it prints."""
        return subprocess.run(self.engine[0], env=self.engine[1], capture_output=True, text=True, timeout=30, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)).stdout.strip()

    def run(self, code):
        """What another program of this workbench would find. Returns what the code prints."""
        done = subprocess.run([*self.python, '-c', f'import sys; sys.path.insert(0, {str(ROOT / "app")!r})\n{code}'], env=self.engine[1], capture_output=True, text=True, timeout=60, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        return done.stdout.strip() or done.stderr[-2000:] or f'nothing was printed, ended with {done.returncode}'

    def end_comfy(self, code):
        try:
            self.control(exit=code)
        except OSError:
            pass

    def control(self, service='comfy_url', **values):
        request = urllib.request.Request(self.settings[service] + '/control', data=json.dumps(values).encode())
        with _open(request, timeout=5) as reply:
            return json.load(reply)

    def call(self, path, data=None, *, raw=False, headers=None):
        origin = f'http://127.0.0.1:{self.board_port}'
        request = urllib.request.Request(origin + path, data=None if data is None else json.dumps(data).encode(),
                                         headers={'Origin': origin, 'X-NoctQ-Board': '1', 'Content-Type': 'application/json',
                                                  **(headers or {})})
        try:
            with _open(request, timeout=20) as reply:
                body, code = reply.read(), reply.status
        except urllib.error.HTTPError as exc:
            body, code = exc.read(), exc.code
        return (code, body) if raw else (code, json.loads(body) if body else None)

    def fill_trash(self, count):
        """Rows without pictures. Several share one time, as when many are thrown away at once."""
        with closing(sqlite3.connect(self.folder / 'data/board-history.sqlite3')) as c, c:
            c.executemany('INSERT INTO jobs(id,created,prompt,options,status,stage,archived_at) VALUES (?,?,?,?,?,?,?)',
                          [(f'{n:032x}', f'2026-01-01T00:{n // 60:02}:{n % 60:02}+00:00', f'deleted {n} end', '{}', 'failed', '',
                            f'2026-01-02T00:00:{n // 8:02}+00:00') for n in range(1, count + 1)])

    def job(self, jid):
        listing = self.call('/api/jobs')[1]
        return next(j for j in listing['jobs'] if j['id'] == jid)

    def submit(self, **body):
        code, job = self.call('/api/jobs', {'prompt': 'a red fox in a forest', 'preset': 'draft', **body})
        if code != 202:
            raise AssertionError((code, job))
        return job['id']

    def wait(self, jid, states=('done', 'failed'), seconds=25, where=lambda job: True):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            job = self.job(jid)
            if job['status'] in states and where(job):
                return job
            time.sleep(.05)
        raise AssertionError('job did not reach ' + str(states) + ': ' + json.dumps(job, ensure_ascii=False)[:600])


def mask(size, box):
    image = Image.new('L', size, 0)
    ImageDraw.Draw(image).rectangle(box, fill=255)
    return png(image)
