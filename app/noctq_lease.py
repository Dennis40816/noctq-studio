"""One graphics card, several environments: who may load models right now.

Every environment that shares the card points gpu_lease_dir at the same folder.
The folder holds a lock file, a short note about the holder, and one ticket per
waiter. The operating system drops the lock when a process dies, so a crash never
blocks the other environment. Nothing here contains prompts, filenames or job ids,
and no environment ever calls another environment's HTTP API.

Rules
- First come, first served. A ticket that stops being refreshed loses its place.
- "warm" means the job is done but the models are still loaded for the next image.
  The holder gives them up as soon as somebody else asks.
"""
import asyncio
import contextvars
import ctypes
import json
import logging
import msvcrt
import os
import threading
import time
import uuid
from contextlib import asynccontextmanager, contextmanager
from ctypes import wintypes
from pathlib import Path

TASKS = {'image': '生圖', 'vision': '讀圖', 'prompt': '整理提示詞', 'recover': '接回先前的工作', 'look': '看圖核對', 'ahead': '先補寫', 'warm': '保留模型', 'train': '訓練畫風', 'chat': '其他程式的對話'}
SAME_MODELS = ('image', 'look', 'ahead')  # These use what the last picture left in memory.
TICKET_TTL = 5.0
POLL = .3
log = logging.getLogger('noctq-board')
# The board installs a function here, so a waiting job can explain itself in the UI.
notify = contextvars.ContextVar('noctq_lease_notify', default=lambda message: None)

_kernel = ctypes.WinDLL('kernel32', use_last_error=True)
_kernel.OpenProcess.restype = wintypes.HANDLE
_kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
_kernel.GetProcessTimes.argtypes = (wintypes.HANDLE, *[ctypes.POINTER(wintypes.FILETIME)] * 4)
_kernel.GetExitCodeProcess.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
_kernel.CloseHandle.argtypes = (wintypes.HANDLE,)


class LeaseBusy(RuntimeError):
    """Safe to show in the workbench. Nothing was sent to the graphics card."""


class Abandoned(Exception):
    pass


def process_key(pid):
    """Creation time identifies a process even after Windows reuses its number."""
    handle = _kernel.OpenProcess(0x1000, False, pid)
    if not handle:
        return None
    try:
        code = wintypes.DWORD()
        if not _kernel.GetExitCodeProcess(handle, ctypes.byref(code)) or code.value != 259:
            return None
        times = [wintypes.FILETIME() for _ in range(4)]
        if not _kernel.GetProcessTimes(handle, *(ctypes.byref(t) for t in times)):
            return None
        return (times[0].dwHighDateTime << 32) + times[0].dwLowDateTime
    finally:
        _kernel.CloseHandle(handle)


def _read(path):
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
        return value if isinstance(value, dict) else None
    except (OSError, ValueError):
        return None


def _write(path, value):
    """Readers see the old note or the new one, never half of it."""
    temporary = path.with_name(f'.{path.name}.{uuid.uuid4().hex}')
    temporary.write_text(json.dumps(value), encoding='utf-8')
    for attempt in range(8):
        try:
            os.replace(temporary, path)
            return
        except PermissionError:
            time.sleep(.01 * (attempt + 1))
    temporary.unlink(missing_ok=True)


def _remove(path):
    """Windows refuses to delete a file that somebody is reading, so try again briefly."""
    for attempt in range(8):
        try:
            path.unlink(missing_ok=True)
            return True
        except OSError:
            time.sleep(.01 * (attempt + 1))
    return False


class Held:
    def __init__(self, lease, handle, task, warm, model=None):
        self._lease, self._handle = lease, handle
        self.task, self.warm, self.model = task, warm, model  # model: what the job before named to keep().
        self._keep = 0
        self._free = self._model = None

    def keep(self, seconds, free, model=None):
        """After this job, hold the loaded models for a while. free() unloads them. model: the name of the one that stays, when there can be several."""
        self._keep, self._free, self._model = seconds, free, model


class Lease:
    def __init__(self, folder, environment):
        self.folder, self.environment = Path(folder), environment
        self._mutex = threading.Lock()
        self._warm = None
        self._key = process_key(os.getpid())

    # --- files -----------------------------------------------------------
    @property
    def _note(self):
        return self.folder / 'holder.json'

    def _try_lock(self):
        handle = (self.folder / 'gpu.lock').open('a+b')
        try:
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            return handle
        except OSError:
            handle.close()
            return None

    def _unlock(self, handle):
        # Clear the note while we still own the lock, or it could belong to the next holder.
        note = _read(self._note)
        if (note is None or note.get('pid') == os.getpid()) and not _remove(self._note):
            _write(self._note, {})
        try:
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        finally:
            handle.close()

    def _announce(self, task):
        _write(self._note, {'environment': self.environment, 'task': task, 'pid': os.getpid(),
                            'process': self._key, 'since': time.time()})

    def _tickets(self):
        now, found = time.time(), []
        for path in self.folder.glob('ticket-*.json'):
            try:
                age = now - path.stat().st_mtime
                if age > 60:
                    path.unlink(missing_ok=True)
            except OSError:
                continue
            if age > TICKET_TTL:
                continue
            note = _read(path)
            if note and isinstance(note.get('order'), int):
                found.append((note['order'], path.name, note))
        return sorted(found, key=lambda t: t[:2])

    def _foreign_waiting(self):
        return any(n.get('pid') != os.getpid() for _, _, n in self._tickets())

    # --- warm models -----------------------------------------------------
    def _take_warm(self):
        with self._mutex:
            state, self._warm = self._warm, None
        if state:
            state['wake'].set()
        return state

    def _resume(self, task):
        """Go on with the models that this process kept. Models of another kind are unloaded."""
        state = self._take_warm()
        if not state:
            return None
        if task == state['task'] or {task, state['task']} <= {*SAME_MODELS}:
            self._announce(task)
            return Held(self, state['handle'], task, True, state['model'])
        self._cool(state)
        return None

    def kept(self):
        """The task whose models this process still keeps, or None."""
        with self._mutex:
            return self._warm and self._warm['task']

    def cool(self):
        """Unload now. Used before a different kind of model needs the memory, and on exit."""
        state = self._take_warm()
        if state:
            self._cool(state)

    def _cool(self, state):
        try:
            state['free']()
        except Exception:
            # Another caller still checks the measured memory before it loads anything.
            log.exception('Could not unload the kept models')
        finally:
            self._unlock(state['handle'])

    def _guard_warm(self, state):
        while not state['wake'].wait(POLL):
            if time.monotonic() >= state['until'] or self._foreign_waiting():
                with self._mutex:
                    if self._warm is not state:
                        return
                    self._warm = None
                self._cool(state)
                return

    # --- public ----------------------------------------------------------
    def describe(self):
        note = _read(self._note) if self.folder.is_dir() else None
        if note and (not isinstance(note.get('pid'), int) or process_key(note['pid']) != note.get('process')):
            note = None
        now = time.time()
        waiting = [{'environment': n.get('environment'), 'task': n.get('task'),
                    'seconds': max(0, round(now - n['order'] / 1e9))}
                   for _, _, n in (self._tickets() if self.folder.is_dir() else [])]
        if not note:
            return {'state': 'free', 'waiting': waiting}
        return {'state': 'warm' if note.get('task') == 'warm' else 'busy', 'environment': note.get('environment'),
                'mine': note.get('environment') == self.environment, 'task': note.get('task'),
                'label': TASKS.get(note.get('task'), '使用中'),
                'seconds': max(0, round(now - note.get('since', now))), 'waiting': waiting}

    def _busy_text(self):
        holder = self.describe()
        if holder['state'] == 'free':
            return '顯卡剛釋出，正在依序取得使用權'
        who = '本環境' if holder['mine'] else f"「{holder['environment']}」環境"
        return f"顯卡由{who}使用中（{holder['label']}，已 {holder['seconds']} 秒）"

    def acquire(self, task, *, wait=0, check=lambda: None, tell=None):
        tell = tell or notify.get()
        self.folder.mkdir(parents=True, exist_ok=True)
        if not self._tickets() and (held := self._resume(task)):
            return held
        order = time.time_ns()
        ticket = self.folder / f'ticket-{self.environment}-{os.getpid()}-{uuid.uuid4().hex[:8]}.json'
        _write(ticket, {'order': order, 'environment': self.environment, 'task': task, 'pid': os.getpid()})
        deadline = time.monotonic() + wait
        try:
            while True:
                check()
                line = self._tickets()
                if not line or line[0][1] == ticket.name or line[0][0] > order:
                    if held := self._resume(task):  # Another job of this process kept its models in the meantime.
                        return held
                    handle = self._try_lock()
                    if handle:
                        self._announce(task)
                        return Held(self, handle, task, False)
                # A training holds the card for hours. A picture in line waits for its end instead of failing.
                if time.monotonic() >= deadline and not (task == 'image' and self.describe().get('task') == 'train'):
                    raise LeaseBusy(self._busy_text() + '。這次沒有送出，請稍後再試。')
                tell(self._busy_text())
                time.sleep(POLL)
                try:
                    os.utime(ticket)
                except OSError:
                    _write(ticket, {'order': order, 'environment': self.environment, 'task': task, 'pid': os.getpid()})
        finally:
            # A ticket that stays behind runs out by itself. It must never cost the card that was just won.
            _remove(ticket)

    def release(self, held):
        handle, held._handle = held._handle, None
        if handle is None:
            return
        if held._keep > 0 and held._free:
            state = {'handle': handle, 'task': held.task, 'free': held._free, 'model': held._model, 'until': time.monotonic() + held._keep,
                     'wake': threading.Event()}
            self._announce('warm')
            with self._mutex:
                self._warm = state
            threading.Thread(target=self._guard_warm, args=(state,), daemon=True, name='NoctQ warm models').start()
        else:
            self._unlock(handle)

    def wished(self):
        """Somebody of this environment waits for the card. Another environment may wait until a long job is over."""
        return any(n.get('pid') != os.getpid() and n.get('environment') == self.environment for _, _, n in self._tickets())

    def lend(self, held, *, quiet=20, check=lambda: None, tell=None):
        """Let the others have the card in the middle of a long job, and take it back when nobody has wanted it for a while.

        The caller has unloaded its own models before. Afterwards the card is empty again. When check() raises, the card is not held any more."""
        handle, held._handle = held._handle, None
        self._unlock(handle)
        calm = time.monotonic()
        while time.monotonic() - calm < quiet:
            check()
            if self.wished() or self.describe()['state'] == 'busy':
                calm = time.monotonic()
            time.sleep(POLL)
        again = self.acquire(held.task, wait=float('inf'), check=check, tell=tell)
        held._handle, again._handle = again._handle, None

    @contextmanager
    def hold(self, task, **options):
        held = self.acquire(task, **options)
        try:
            yield held
        finally:
            self.release(held)

    @asynccontextmanager
    async def hold_async(self, task, *, wait=0, tell=None):
        """A cancelled request must not leave a lock behind in its worker thread."""
        gone = threading.Event()

        def check():
            if gone.is_set():
                raise Abandoned()

        work = asyncio.ensure_future(asyncio.to_thread(self.acquire, task, wait=wait, check=check, tell=tell))
        try:
            held = await asyncio.shield(work)
        except asyncio.CancelledError:
            gone.set()

            def discard(done):
                if not done.cancelled() and not done.exception():
                    self.release(done.result())
            work.add_done_callback(discard)
            raise
        try:
            yield held
        finally:
            self.release(held)
