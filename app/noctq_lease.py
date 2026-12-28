"""One graphics card, several environments: who may load models right now.

Every environment that shares the card points gpu_lease_dir at the same folder.
The folder holds a lock file, a short note about the holder, and one ticket per
waiter. The operating system drops the lock when a process dies, so a crash never
blocks the other environment. The note names the model in use, see noctq_names. Nothing here
contains prompts, paths or job ids, and no environment ever calls another environment's HTTP API.

Rules
- First come, first served. A ticket that stops being refreshed loses its place.
- "warm" means the job is done but the models are still loaded for the next image.
  The holder gives them up as soon as somebody else asks.
- A ticket may name the model that it needs. When the same workbench still has that one loaded, the card is passed on with it,
  and the next job asks the engine what is there. An older version writes no model, so everything is unloaded for it.
- A training may lend the card between two steps, for the work of its own environment.
  Meanwhile no other training can take it, or a picture would cost the first one its place.
- A conversation on the page and the questions of other programs use the same kind of model, so they take turns.
"""
import asyncio
import contextvars
import ctypes
import json
import logging
import msvcrt
import os
import re
import threading
import time
import uuid
from contextlib import asynccontextmanager, contextmanager, suppress
from ctypes import wintypes
from pathlib import Path

TASKS = {'image': '生圖', 'vision': '讀圖', 'prompt': '整理提示詞', 'recover': '接回先前的工作', 'look': '看圖核對', 'ahead': '先補寫', 'warm': '保留模型', 'train': '訓練畫風', 'chat': '其他程式的對話', 'talk': '對話'}
SAME_MODELS = ('image', 'look', 'ahead')  # These use what the last picture left in memory.
LANGUAGE = ('chat', 'talk')  # These use the language model that the last question left in memory. Held.model says which one.
NO_REASON = ('chat', 'train', 'ahead')  # A training does not lend the card for these: a question may come all night, and the words that are made longer while somebody types help only after the picture that comes next.
TYPING = 120  # seconds. So long somebody who types after a picture or an answer can hold the card that a training has lent.
TICKET_TTL = 5.0
POLL = .3
log = logging.getLogger('noctq-board')
# The board installs a function here, so a waiting job can explain itself in the UI.
notify = contextvars.ContextVar('noctq_lease_notify', default=lambda message: None)
its_turn = contextvars.ContextVar('noctq_lease_its_turn', default=lambda: None)  # The other end of it. Whoever has the card and begins to work calls it.
SECONDS = re.compile('，已 [^）]*(?=）)')  # How long the holder has had the card. That would be news every second, for every page and for whoever has it read out.
queued = {}  # {key: who has the card, or ''} for the questions that have no place in /api/jobs, see queued_as().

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
    _remove(temporary)


@contextmanager
def telling(say):
    """A question inside stands in the line for the card. say() hears who has it, and '' as soon as it is its turn."""
    waits, begins = notify.set(lambda who: say(SECONDS.sub('', who))), its_turn.set(lambda: say(''))
    try:
        yield
    finally:
        its_turn.reset(begins)
        notify.reset(waits)


@contextmanager
def queued_as(key):
    """The same for a question whose page asks how it stands, with a key that the page has made up."""
    key = str(key)
    queued[key] = ''

    def say(who):
        if key in queued:  # A thread that is told to give up looks once more.
            queued[key] = who
    try:
        with telling(say):
            yield
    finally:
        queued.pop(key, None)


def _words(value):
    """A name from the note of another process, in one short line. None when it is something else."""
    return ' '.join(value[:160].split()) or None if isinstance(value, str) else None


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
    def __init__(self, lease, handle, task, warm, model=None, left=0):
        self._lease, self._handle = lease, handle
        self.task, self.warm, self.model = task, warm, model  # model: what the job before named to keep().
        self.left = left  # Seconds for which that job still wanted its models to stay.
        self._keep = 0
        self._free = self._model = self._use = None

    @property
    def owned(self):
        """False once the card was given away, for example after a stop while it was lent."""
        return self._handle is not None

    def keep(self, seconds, free, model=None, use=None):
        """After this job, hold the loaded models for a while. free() unloads them. model: the name of the one that stays, when there can be several. use: what for, in a few words for the page."""
        self._keep, self._free, self._model, self._use = seconds, free, model, use


class Lease:
    def __init__(self, folder, environment):
        self.folder, self.environment = Path(folder), environment
        self.board = None  # The port of the workbench that this process belongs to: its own, or that of the one whose training it is. Another program may use the same name of environment.
        self._mutex, self._cooling = threading.Lock(), threading.Lock()
        self._warm = self._said = None  # _said: our own note, while this process holds the card.
        self._key = process_key(os.getpid())

    # --- files -----------------------------------------------------------
    @property
    def _note(self):
        return self.folder / 'holder.json'

    @property
    def _lent(self):
        return self.folder / 'lent.json'

    def _try_lock(self):
        try:
            handle = (self.folder / 'gpu.lock').open('a+b')
        except PermissionError:  # Another program looks at the file, such as a virus scanner. A long job must not end for that.
            return None
        try:
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            return handle
        except OSError:
            handle.close()
            return None

    def _unlock(self, handle):
        # Clear the note while we still own the lock, or it could belong to the next holder.
        self._said = None
        note = _read(self._note)
        if (note is None or note.get('pid') == os.getpid()) and not _remove(self._note):
            _write(self._note, {})
        try:
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        finally:
            handle.close()

    def _announce(self, task, **more):
        self._said = {'environment': self.environment, 'task': task, 'pid': os.getpid(),
                      'process': self._key, 'since': time.time(), **({'board': self.board} if self.board else {}), **more}
        _write(self._note, self._said)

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

    # --- warm models -----------------------------------------------------
    def _take_warm(self):
        with self._mutex:
            state, self._warm = self._warm, None
        if state:
            state['wake'].set()
        return state

    def _resume(self, task, uses):
        """Go on with the models that this process kept. Models of another kind are unloaded."""
        state = self._take_warm()
        if not state:
            return None
        if task == state['task'] or any(task in kind and state['task'] in kind for kind in (SAME_MODELS, LANGUAGE)):
            self._announce(task, **uses)
            return Held(self, state['handle'], task, True, state['model'], max(0, state['until'] - time.monotonic()))
        self._cool(state)
        return None

    def kept(self, what='task'):
        """The task whose models this process still keeps, or None. what: 'model' for the name that was given to keep()."""
        with self._mutex:
            return self._warm and self._warm[what]

    def cool(self):
        """Unload now. Used before a different kind of model needs the memory, and on exit."""
        state = self._take_warm()
        if state:
            self._cool(state)
        with self._cooling:  # The guard may unload for somebody else at this moment. When the process ends before that is done, the models stay.
            pass

    def _cool(self, state):
        with self._cooling:
            try:
                state['free']()
            except Exception:
                # Another caller still checks the measured memory before it loads anything.
                log.exception('Could not unload the kept models')
            finally:
                if state['handle']:
                    self._unlock(state['handle'])

    def _guard_warm(self, state):
        while not state['wake'].wait(POLL):
            if time.monotonic() >= state['until'] or any(n.get('pid') != os.getpid() for _, _, n in self._tickets()):
                with self._mutex:
                    if self._warm is not state:
                        return
                    self._warm = None
                return (self._pass_on if self._wanted(state) else self._cool)(state)

    def _wanted(self, state):
        """Whether the first in line is this workbench again and needs the very model that stays."""
        first = next((n for _, _, n in self._tickets()), {})
        return bool(state['model']) and [first.get(k) for k in ('environment', 'task', 'model')] == [self.environment, state['task'], state['model']]

    def _pass_on(self, state):
        """Give the card to the first in line with the model still loaded.

        Whoever gets it may be stopped or gone before it uses the model, and then nobody looks after that. So this one watches for a moment, and unloads it after all."""
        self._unlock(state['handle'])
        until = time.monotonic() + 2 * TICKET_TTL
        while time.monotonic() < until:
            time.sleep(POLL)
            handle = None if self._wanted(state) else self._try_lock()
            if handle and self._wanted(state):  # It came to the line in this very moment.
                self._unlock(handle)
            elif handle or self.describe().get('mine') is False:
                return self._cool({**state, 'handle': handle})

    # --- public ----------------------------------------------------------
    def describe(self):
        """Who has the card and who waits. kept: the task whose models stay after a job, or None.

        mine: our environment, whose workbench a training makes way for. own: this workbench itself, or its training. who: how a person hears of it."""
        note = _read(self._note) if self.folder.is_dir() else None
        if note and (not isinstance(note.get('pid'), int) or process_key(note['pid']) != note.get('process')):
            note = None
        now = time.time()
        waiting = [{'environment': n.get('environment'), 'mine': n.get('environment') == self.environment, 'task': n.get('task'),
                    'seconds': max(0, round(now - n['order'] / 1e9))}
                   for _, _, n in (self._tickets() if self.folder.is_dir() else [])]
        if not note:
            return {'state': 'free', 'waiting': waiting}
        mine = note.get('environment') == self.environment
        own = mine and (note['pid'] == os.getpid() or (note['board'] == self.board if note.get('board') else note.get('task') == 'train'))  # A training of an older version does not say whose it is.
        return {'state': 'warm' if note.get('task') == 'warm' else 'busy', 'environment': note.get('environment'),
                'mine': mine, 'own': own, 'who': '本工作台' if own else '另一個程式' if mine else f"「{note.get('environment')}」環境", 'task': note.get('task'),
                'label': TASKS.get(note.get('task'), '使用中'), 'kept': note.get('kept'),
                'model': _words(note.get('model')), 'use': _words(note.get('use')),  # An older version writes no model.
                'seconds': max(0, round(now - note.get('since', now))), 'waiting': waiting}

    def _busy_text(self, task=None):
        holder = self.describe()
        if holder['state'] == 'free':
            return '顯卡剛釋出，正在依序取得使用權'
        then = '' if holder['task'] != 'train' else '，要等那邊訓練完' if not holder['mine'] else '，要等訓練完' if task in NO_REASON else '，做完這一步就會讓出來'
        return f"顯卡由{holder['who']}使用中（{holder['label']}，已 {holder['seconds']} 秒）{then}"

    def acquire(self, task, *, wait=0, check=lambda: None, tell=None, uses=None, model=None):
        """uses: the model, from noctq_names. The others see it as soon as the card is ours, also while it still loads.
        model: the exact one that the job needs. It may be loaded already then, see _pass_on(), so the caller asks the engine."""
        tell, uses = tell or notify.get(), uses or {}
        self.folder.mkdir(parents=True, exist_ok=True)
        if not self._tickets() and (held := self._resume(task, uses)):
            return held
        ticket = self.folder / f'ticket-{self.environment}-{os.getpid()}-{uuid.uuid4().hex[:8]}.json'

        def line_up(order):
            _write(ticket, {'order': order, 'environment': self.environment, 'task': task, 'pid': os.getpid(), **({'model': model} if model else {})})
            return order
        order, deadline, line = line_up(time.time_ns()), time.monotonic() + wait, []
        try:
            while True:
                check()
                if task == 'train' and self._lent_by_another():
                    # Out of the line, or it would stand before the picture for which the card was lent.
                    _remove(ticket)
                    order = None
                else:
                    order = order or line_up(time.time_ns())
                    line = self._tickets()
                    if not line or line[0][1] == ticket.name or line[0][0] > order:
                        if held := self._resume(task, uses):  # Another job of this process kept its models in the meantime.
                            return held
                        handle = self._try_lock()
                        if handle and task == 'train' and self._lent_by_another():
                            self._unlock(handle)  # It was lent in this very moment.
                            continue
                        if handle:
                            self._announce(task, **uses)
                            return Held(self, handle, task, False)
                now = self.describe()
                # A training holds the card for hours. A picture in line waits for its end, and a question for the end of the step.
                # An answer in the conversation can take minutes. The page waits for it too when it wants to have a picture read,
                # also for a moment in which the card goes from one question to the next.
                patient = now.get('task') == 'train' and task == 'image' or task == 'vision' and (now.get('task') in ('train', 'talk') and now['mine'] or any(
                    at < order and n.get('task') == 'talk' and n.get('environment') == self.environment for at, _, n in line))
                if time.monotonic() >= deadline and not patient:
                    raise LeaseBusy(self._busy_text(task) + '。這次沒有送出，請稍後再試。')
                if not model or now['state'] == 'busy' or not now.get('mine', True):  # What this workbench only keeps comes in a moment.
                    tell(self._busy_text(task))
                time.sleep(POLL)
                if order:
                    try:
                        os.utime(ticket)
                    except OSError:
                        line_up(order)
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
            self._announce('warm', kept=held.task, model=(self._said or {}).get('model'), **({'use': held._use} if held._use else {}))
            with self._mutex:
                self._warm = state
            threading.Thread(target=self._guard_warm, args=(state,), daemon=True, name='NoctQ warm models').start()
        else:
            self._unlock(handle)

    def _name(self, uses):
        """Change the model in our note. Returns the one before."""
        before = {k: (self._said or {}).get(k) for k in ('model', 'use')}
        if self._said and {'use': None, **uses} != before:
            self._said = {**self._said, 'use': None, **uses}
            with suppress(OSError):  # A name is not worth the job.
                _write(self._note, self._said)
        return before

    @contextmanager
    def using(self, uses):
        """A part of a job that needs another model, such as the one that writes for a picture."""
        before = self._name(uses)
        try:
            yield
        finally:
            self._name(before)

    def lent(self):
        """The note of a job that let others have the card in its middle and wants it back, or None."""
        note = _read(self._lent)
        return note if note and isinstance(note.get('pid'), int) and process_key(note['pid']) == note.get('process') else None

    def _lent_by_another(self):
        note = self.lent()
        return bool(note) and note['pid'] != os.getpid()

    def wished(self):
        """The workbench of this environment waits for the card. Another environment and other programs wait until a long job is over."""
        return any(n.get('pid') != os.getpid() and n.get('environment') == self.environment and n.get('task') not in NO_REASON for _, _, n in self._tickets())

    def _taken(self):
        """Does somebody really hold the card? The note about a job stays behind when another program reads it at the wrong moment."""
        handle = self._try_lock()
        if handle:
            self._unlock(handle)
        return not handle

    def lend(self, held, *, quiet=20, check=lambda: None, tell=None):
        """Let the workbench have the card in the middle of a long job, and stand in line again when it has not wanted it for a while.

        The caller has unloaded its own models before. When check() raises, the card is not held any more.
        Afterwards everybody who holds the lease has unloaded, but a program without one may be there: see noctq_gpu.roomy()."""
        _write(self._lent, {'environment': self.environment, 'pid': os.getpid(), 'process': self._key})  # Before the card is free.
        uses = {k: (self._said or {}).get(k) for k in ('model', 'use')}  # Whoever borrows the card names a model of its own.
        try:
            handle, held._handle = held._handle, None
            self._unlock(handle)
            asked = calm = time.monotonic()  # The last job that somebody asked for, and the last one at all.
            while time.monotonic() - calm < quiet and time.monotonic() - asked < quiet + TYPING:
                check()
                now = self.describe()
                busy = now['state'] == 'busy' and now['mine'] and now['task'] != 'chat' and self._taken()  # The work of others may never end.
                wanted = self.wished() or busy and now['task'] != 'ahead'
                if wanted or busy or now.get('mine') and now.get('kept') == 'talk':  # Somebody reads the answer and types the next question.
                    calm = time.monotonic()
                if wanted:
                    asked = calm
                time.sleep(POLL)
            again = self.acquire(held.task, wait=float('inf'), check=check, tell=tell, uses=uses)
            held._handle, again._handle = again._handle, None
        finally:
            _remove(self._lent)

    @contextmanager
    def hold(self, task, **options):
        held = self.acquire(task, **options)
        try:
            yield held
        finally:
            self.release(held)

    async def acquire_async(self, task, *, wait=0, tell=None, uses=None, model=None):
        """A cancelled request must not leave a lock behind in its worker thread."""
        gone = threading.Event()

        def check():
            if gone.is_set():
                raise Abandoned()

        work = asyncio.ensure_future(asyncio.to_thread(self.acquire, task, wait=wait, check=check, tell=tell, uses=uses, model=model))
        try:
            held = await asyncio.shield(work)
        except asyncio.CancelledError:
            gone.set()

            def discard(done):
                if not done.cancelled() and not done.exception():
                    self.release(done.result())
            work.add_done_callback(discard)
            raise
        return held

    @asynccontextmanager
    async def hold_async(self, task, **options):
        held = await self.acquire_async(task, **options)
        try:
            yield held
        finally:
            self.release(held)


class Together:
    """Several questions to one model at the same time, under one hold of the card. The first one in takes the card, and the last one out gives it back.

    Each of them runs in a thread and an event loop of its own. Nobody joins while somebody else stands in line for the card, or after a question that went wrong:
    those that run come to their end, and then the card goes on as it does after any job. The first question to a model that is not loaded yet is alone, because it loads the model."""
    def __init__(self, lease):
        self._lease, self._door = lease, threading.Lock()
        self._held = self._model = self._why = None  # _why: what the one says who waits for the card. The others wait for the same.
        self._inside, self._open, self._well, self._bad = 0, False, False, False

    def _join(self, model):
        """'first' for who has to take the card, 'in' for who comes in beside others, None as long as the door is closed."""
        with self._door:
            if not self._inside:
                self._inside, self._model = 1, model
                self._held = self._why = None
                self._open = self._well = self._bad = False
                return 'first'
            if self._model != model:
                self._open = False  # Or a question to another model could wait as long as there is anything to ask this one.
            elif self._open and not self._lease._tickets():
                self._inside += 1
                return 'in'

    def _leave(self, well):
        """True for the last one. It closes the door behind itself, and nobody comes in until it has given the card back."""
        with self._door:
            self._well = self._well or well
            if self._inside > 1:
                self._inside -= 1
                return False
            self._open = False
            return True

    def spoil(self):
        """A question went wrong in the middle, so nobody knows how the engine is. Others may still wait for their answers, so the last one unloads the model."""
        with self._door:
            self._bad, self._open = True, False

    @asynccontextmanager
    async def hold_async(self, task, *, model, keep, free, tell=None, **options):
        """keep, free: see Held.keep(). The model stays when keep is not 0 and none of the questions went wrong."""
        tell, well = tell or notify.get(), False

        def heard(why):
            self._why = why
            tell(why)
        while not (way := self._join(model)):
            if why := self._why:
                tell(why)
            await asyncio.sleep(POLL / 3)
        try:
            if way == 'first':
                self._held = await self._lease.acquire_async(task, model=model, tell=heard, **options)
                self._why = None
                with self._door:
                    self._open = self._held.warm and self._held.model == model
            yield self._held
            well = True
        finally:
            if self._leave(well):
                held = self._held
                try:
                    if self._bad or self._well and not keep:
                        await asyncio.to_thread(free)
                    elif self._well:
                        held.keep(keep, free, model)
                finally:
                    if held:
                        self._lease.release(held)
                    with self._door:
                        self._inside = 0
