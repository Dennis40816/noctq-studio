"""Admission control: who may use the card, and is there enough memory right now."""
import logging
import subprocess
import time
from contextlib import ExitStack, contextmanager
from contextvars import ContextVar

import noctq_basalt
import noctq_names
import noctq_nvml
import noctq_ollama
import noctq_steps
import noctq_stop
from noctq_config import CONFIG
from noctq_lease import Lease, its_turn, notify

OUTSIDE = 'ComfyUI 的頁面正在跑別的工作，做完才能開始'
standing_by = set()  # The stop handles of the pictures and videos that only wait for ComfyUI. A restart cuts nothing off then: the next start puts them back into the line.
LIMIT_MIB = CONFIG.gpu_admission_mib
IMAGE_WAIT = 1800  # seconds in the line, for everything that somebody asked for
RELEASE_WAIT = 6  # seconds. Unloading the models normally takes about one.
RELEASE_SLACK_MIB = 800  # the desktop and CUDA itself move this much
LEASE = Lease(CONFIG.gpu_lease_dir, CONFIG.environment)
# Seconds to keep the models for the current job. None means the configured default.
keep_warm = ContextVar('noctq_keep_warm', default=None)  # A function that is asked when the picture is done.
_idle_mib = None  # memory in use before our models were loaded
log = logging.getLogger('noctq-board')


class GpuAdmissionError(RuntimeError):
    """A resource guard that is safe to show in the workbench."""


class NoRoom(GpuAdmissionError):
    """Another program holds more memory than a picture can spare."""

    def __init__(self, text, used, limit):
        super().__init__(text)
        self.used, self.limit = used, limit


class Away(GpuAdmissionError):
    """ComfyUI does not answer. nobody: nothing listens on its port, so it has nothing of ours either."""

    def __init__(self, text, nobody=False):
        super().__init__(text)
        self.nobody = nobody


class Busy(GpuAdmissionError):
    """ComfyUI works on something that this workbench does not wait for: a graph of its own page, or a video from before a restart."""


def used_vram_mib(quiet=False):
    used = noctq_nvml.used_mib()
    if used is not None:
        return used
    try:
        raw = subprocess.check_output(
            ['nvidia-smi', '--query-gpu=memory.used', '--format=csv,noheader,nounits'],
            timeout=5, text=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        return int(raw.splitlines()[0].strip())
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        if quiet:
            return None
        raise GpuAdmissionError('讀不到顯存用量，這次未送出。請確認 NVIDIA 驅動程式是否正常。') from None


def require_idle(api, needed=True):
    """needed: whether ComfyUI has a part in what follows. When nothing listens on its port, it holds no memory either."""
    try:
        queue = api('/queue')
    except OSError as exc:
        nobody = isinstance(getattr(exc, 'reason', exc), ConnectionRefusedError)
        if not needed and nobody:
            return False
        raise Away('連不上 ComfyUI，這次未送出。請執行 Start-NoctQ.ps1 啟動它。', nobody) from None
    if not isinstance(queue, dict) or 'queue_running' not in queue or 'queue_pending' not in queue:
        raise GpuAdmissionError('無法確認 Noct-Q 的工作佇列，這次未送出。')
    if queue['queue_running'] or queue['queue_pending']:
        raise Busy('Noct‑Q ComfyUI 已有任務在跑或排隊，請等它完成。')
    return True


def free_when_idle(api):
    require_idle(api)
    api('/free', {'unload_models': True, 'free_memory': True})
    noctq_steps.LOADED.emptied()


def release_memory(api, *, wait_seconds=RELEASE_WAIT, read_gpu=used_vram_mib, now=time.monotonic, sleep=time.sleep):
    """Unload our models and wait until the card shows it, so the next holder of the lease finds room.

    Never raises. True means measured, None means not measurable, False means it is in the log.
    """
    deadline = now() + wait_seconds
    while True:
        try:
            free_when_idle(api)
            break
        except (OSError, ValueError, RuntimeError) as exc:
            # A job that was just stopped needs a moment to leave the queue.
            if not isinstance(exc, GpuAdmissionError) or isinstance(exc.__context__, OSError) or now() >= deadline:
                log.warning('Could not ask ComfyUI to unload its models: %s', exc)
                return False
        sleep(.3)
    if not LIMIT_MIB:
        return None  # Memory checks are switched off.
    goal = LIMIT_MIB if _idle_mib is None else _idle_mib + RELEASE_SLACK_MIB
    while True:
        used = read_gpu(quiet=True)
        if used is None:
            return None
        if used <= goal:
            return True
        if now() >= deadline:
            log.warning('Memory still at %d MiB after the unload request, expected %d or less. The lease is released anyway.', used, goal)
            return False
        sleep(.2)


def admit_gpu(api, *, needed=True, measured=None, threshold=LIMIT_MIB, wait_seconds=9,
              read_gpu=used_vram_mib, now=time.monotonic, sleep=time.sleep, leftovers=noctq_ollama.clear):
    """The caller owns the GPU lease. Never unload a different server."""
    there = require_idle(api, needed)
    if not threshold:
        return used_vram_mib(quiet=True) or 0
    initial = read_gpu() if measured is None else measured
    if initial <= threshold and not noctq_basalt.loading():
        return initial
    if there:
        free_when_idle(api)
    leftovers()
    deadline = now() + wait_seconds
    used = initial
    while now() < deadline:
        sleep(min(.6, max(0, deadline - now())))
        noctq_stop.check()
        require_idle(api, needed)
        used = read_gpu()
        if used <= threshold:
            return used
    raise NoRoom(
        f'已請 Noct‑Q 卸載閒置模型，但顯存仍占 {used / 1024:.1f} GiB，'
        f'高於工作台的 {threshold / 1024:.1f} GiB 送出上限；未送出，也未關閉其他程式。', used, threshold
    )


def roomy(api):
    """Is there room for a job that had lent the card? The caller owns the lease. Another program is never touched, so False means: wait."""
    answers = True
    try:
        require_idle(api)
    except (ValueError, RuntimeError) as exc:
        if not isinstance(exc.__context__, OSError) or not isinstance(exc, GpuAdmissionError):
            return False  # A workbench that ended in the middle leaves ComfyUI drawing without a lease. Or it answers with an error just now.
        answers = False
    used = used_vram_mib(quiet=True)
    if not LIMIT_MIB or not used or used <= LIMIT_MIB and not noctq_basalt.loading():
        return True
    if not answers:
        noctq_ollama.clear()
        return (used_vram_mib(quiet=True) or 0) <= LIMIT_MIB
    try:
        admit_gpu(api, measured=used)
        return True
    except (OSError, ValueError, RuntimeError):  # One answer that did not come must not end the training of a night.
        return False


def wait_for_room(full, *, seconds=15, now=time.monotonic, sleep=time.sleep):
    """Another program fills the card. A picture of the workbench waits for it, and can be stopped meanwhile. Nothing else is touched."""
    notify.get()(f'別的程式佔用 {full.used / 1024:.1f} GB 顯存，空出來就開始')
    until = now() + seconds
    while now() < until:
        noctq_stop.check()
        if (used_vram_mib(quiet=True) or 0) <= full.limit:
            return
        sleep(.5)


def wait_for_queue(api, *, sleep=time.sleep):
    """The same for a ComfyUI that is at work for somebody else."""
    notify.get()(OUTSIDE)
    mine = noctq_stop.current.get()
    mine = getattr(mine, 'within', None) or mine
    standing_by.add(mine)
    try:
        while True:
            noctq_stop.check()
            try:
                return require_idle(api)
            except Busy:
                sleep(.5)
    finally:
        standing_by.discard(mine)


@contextmanager
def image_slot(api, task='image', uses=None, wait=IMAGE_WAIT):
    """The card for one piece of work, see one_slot. A picture that stands in the line waits until there is room and ComfyUI is free. Everything else ends with the reason."""
    with ExitStack() as held:
        while True:
            try:
                slot = held.enter_context(one_slot(api, task, uses, wait))
                break
            except NoRoom as exc:
                if task != 'image' or noctq_stop.current.get() is None:
                    raise
                full = exc
            except Busy:
                if task != 'image' or noctq_stop.current.get() is None or notify.get(None) is None:  # A video waits by itself, see patiently() in noctq_video.py.
                    raise
                full = None
            wait_for_room(full) if full else wait_for_queue(api)
        its_turn.get()()
        yield slot


@contextmanager
def one_slot(api, task='image', uses=None, wait=IMAGE_WAIT):
    """Queue for the card, check memory, and decide what happens to the models afterwards.

    Loading the models costs several seconds, so after a finished image they stay for keep_warm_seconds.
    After a stop or a failure they are unloaded.
    The lease gives them up at once when another environment or a helper model asks.
    uses: the model, from noctq_names, when it is not the image model alone.
    """
    global _idle_mib
    with LEASE.hold(task, wait=wait, check=noctq_stop.check, uses=uses or noctq_names.drawing()) as held:
        if held.warm:
            require_idle(api)
            baseline = used_vram_mib(quiet=True) or 0
            noctq_steps.LOADED.still(api)
        else:
            baseline = _idle_mib = admit_gpu(api, needed=task != 'train')
        noctq_steps.LOADED.warm = held.warm
        noctq_steps.told.get()('card', warm=held.warm)
        usable = detached = False
        try:
            yield held, baseline
            usable = True
        except noctq_stop.Detached:
            detached = True  # The workbench closes while ComfyUI still draws. Its next start collects the image.
            raise
        finally:
            asked = keep_warm.get()
            # Nobody is asked for a question in between. It leaves what the last picture left, for the time that it still had.
            seconds = asked() if asked else max(CONFIG.keep_warm_seconds, held.left) if held.warm else None
            seconds = CONFIG.keep_warm_seconds if seconds is None else seconds
            if not held.owned:
                pass  # It was lent and never came back. What is on the card belongs to somebody else.
            elif usable and seconds:
                held.keep(seconds, lambda: release_memory(api))
            elif not detached:
                release_memory(api)
