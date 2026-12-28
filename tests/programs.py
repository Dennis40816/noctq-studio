"""What a test starts ends with it, and only a few browsers of tests run on this computer at once."""
import contextlib
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

WINDOWS = sys.platform == 'win32'
PLACES = Path(tempfile.gettempdir()) / 'noctq-test-browsers'  # The same for every worktree and every run of the tests.

if WINDOWS:
    import ctypes
    import msvcrt
    from ctypes import wintypes

    class Limits(ctypes.Structure):
        # JOBOBJECT_EXTENDED_LIMIT_INFORMATION. Only the flags matter here.
        _fields_ = [('times', ctypes.c_int64 * 2), ('flags', wintypes.DWORD), ('sizes', ctypes.c_size_t * 2),
                    ('active', wintypes.DWORD), ('affinity', ctypes.c_size_t), ('classes', wintypes.DWORD * 2),
                    ('io', ctypes.c_uint64 * 6), ('memory', ctypes.c_size_t * 4)]

    class Members(ctypes.Structure):
        # JOBOBJECT_BASIC_PROCESS_ID_LIST
        _fields_ = [('assigned', wintypes.DWORD), ('count', wintypes.DWORD), ('ids', ctypes.c_size_t * 4096)]

    class Thread(ctypes.Structure):
        # THREADENTRY32
        _fields_ = [('size', wintypes.DWORD), ('usage', wintypes.DWORD), ('id', wintypes.DWORD), ('owner', wintypes.DWORD), ('priority', wintypes.LONG), ('delta', wintypes.LONG), ('flags', wintypes.DWORD)]

    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateJobObjectW.restype = kernel.GetCurrentProcess.restype = kernel.OpenProcess.restype = kernel.OpenThread.restype = kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    kernel.SetInformationJobObject.argtypes = wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD
    kernel.QueryInformationJobObject.argtypes = wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p
    kernel.AssignProcessToJobObject.argtypes = wintypes.HANDLE, wintypes.HANDLE
    kernel.TerminateJobObject.argtypes = kernel.WaitForSingleObject.argtypes = wintypes.HANDLE, wintypes.DWORD
    kernel.OpenProcess.argtypes = kernel.OpenThread.argtypes = wintypes.DWORD, wintypes.BOOL, wintypes.DWORD
    kernel.Thread32First.argtypes = kernel.Thread32Next.argtypes = wintypes.HANDLE, ctypes.c_void_p
    kernel.SetThreadPriority.argtypes = wintypes.HANDLE, ctypes.c_int
    kernel.SetPriorityClass.argtypes = wintypes.HANDLE, wintypes.DWORD
    kernel.CloseHandle.argtypes = kernel.GetPriorityClass.argtypes = wintypes.HANDLE,

    def hurry(ids, priority=15, most=31):
        """Lets the threads of these processes run before all others. Or it gives another priority to those that have at most so much of it now. Gives their number."""
        ids, found = set(ids), 0
        snapshot, thread = kernel.CreateToolhelp32Snapshot(4, 0), Thread(ctypes.sizeof(Thread))
        more = kernel.Thread32First(snapshot, ctypes.byref(thread))
        while more:
            if thread.owner in ids and thread.priority <= most and (handle := kernel.OpenThread(0x20, False, thread.id)):  # THREAD_SET_INFORMATION
                kernel.SetThreadPriority(handle, priority)  # 15 is THREAD_PRIORITY_TIME_CRITICAL, and 0 the normal one.
                kernel.CloseHandle(handle)
                found += 1
            more = kernel.Thread32Next(snapshot, ctypes.byref(thread))
        kernel.CloseHandle(snapshot)
        return found
else:
    import fcntl
    import signal


def _runs(group):
    try:
        os.killpg(group, 0)
        return True
    except OSError:
        return False


class Together:
    """Programs that end together. Windows ends them also when this process is killed, because that closes the job."""

    def __init__(self):
        if not WINDOWS:
            self.groups = []
            return
        self.job, limits = kernel.CreateJobObjectW(None, None), Limits(flags=0x2000)  # KILL_ON_JOB_CLOSE
        if not (self.job and kernel.SetInformationJobObject(self.job, 9, ctypes.byref(limits), ctypes.sizeof(limits))):
            raise ctypes.WinError(ctypes.get_last_error())

    def add(self, process=None):
        """A program that was just started, or this one. Whatever it starts from now on belongs to it."""
        if WINDOWS:
            if not kernel.AssignProcessToJobObject(self.job, int(process._handle) if process else kernel.GetCurrentProcess()) and not (process and process.poll() is not None):
                raise ctypes.WinError(ctypes.get_last_error())
        elif process:
            self.groups.append(process.pid)

    def members(self):
        """The numbers of the processes that still run. Only Windows knows them."""
        found = Members()
        if not kernel.QueryInformationJobObject(self.job, 3, ctypes.byref(found), ctypes.sizeof(found), None):
            raise ctypes.WinError(ctypes.get_last_error())
        return list(found.ids[:found.count])

    def end(self, seconds=3):
        """Ends all of them. Nothing of them runs afterwards, and it waits a moment until Windows has cleared them away too."""
        if not WINDOWS:
            for group in self.groups:
                with contextlib.suppress(OSError):
                    os.killpg(group, signal.SIGKILL)
            self.groups.clear()
            return
        ids = self.members()
        handles = [handle for pid in ids if (handle := kernel.OpenProcess(0x100000, False, pid))]  # SYNCHRONIZE
        hurry(ids)  # A browser has threads of the lowest priority, and each must run once more to end. On a busy computer hundreds of ended browsers stood in line for that, some for minutes.
        kernel.TerminateJobObject(self.job, 1)
        deadline = time.monotonic() + seconds
        for handle in handles:
            kernel.WaitForSingleObject(handle, max(0, int((deadline - time.monotonic()) * 1000)))
            kernel.CloseHandle(handle)

    def even(self):
        """Gives the slow ones among them the priority of this test. A browser has threads that run only when nothing else wants to, and a backup is a program of that kind.
        On a busy computer such a thread stood still for up to 25 seconds, and ended browsers did not go away meanwhile. A small backup took more than 90 seconds."""
        if not WINDOWS:
            return
        ids, own = self.members(), kernel.GetPriorityClass(kernel.GetCurrentProcess())
        for pid in ids:
            if handle := kernel.OpenProcess(0x1200, False, pid):  # PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION
                if kernel.GetPriorityClass(handle) in (0x40, 0x4000):  # IDLE_PRIORITY_CLASS, BELOW_NORMAL_PRIORITY_CLASS
                    kernel.SetPriorityClass(handle, own)
                kernel.CloseHandle(handle)
        hurry(ids, 0, 4)

    def leave(self, seconds):
        """Gives them time to end by themselves, and ends what is left then."""
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline and (self.members() if WINDOWS else any(map(_runs, self.groups))):
            time.sleep(.1)
        self.end()

    def run(self, command, timeout=None, among=None, stay=False, **options):
        """Like subprocess.run with its output, and nothing that the program started stays, however it ends. among: the programs that must not stand still meanwhile, when it is more than this one. stay: what still runs when it ended well is left to leave()."""
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8', errors='replace', start_new_session=not WINDOWS, **options) as process:
            try:
                self.add(process)
                started = time.monotonic()
                while True:
                    left = 1e9 if timeout is None else timeout - (time.monotonic() - started)
                    try:
                        out, error = process.communicate(timeout=max(0, min(3, left)))
                        break
                    except subprocess.TimeoutExpired:
                        if left <= 3:
                            raise
                        (among or self).even()
            except subprocess.TimeoutExpired:
                self.end()
                out, error = process.communicate()
                error += f'\nIt was ended after {timeout} s.'
                stay = False
            finally:
                process.kill()
                if not stay:
                    self.end()
            return subprocess.CompletedProcess(command, process.returncode, out, error)


@contextlib.contextmanager
def own_folder(family, patience=120, seconds=10):
    """A folder for one run, and nothing of it stays. The browser of the family is closing and gives its files back. So this waits for it, and then tries until the folder is gone."""
    folder = tempfile.TemporaryDirectory(prefix='noctq-flow-', ignore_cleanup_errors=True)
    try:
        yield folder.name
    finally:
        family.leave(patience)
        deadline = time.monotonic() + seconds
        while folder.cleanup() or os.path.exists(folder.name):  # What can go goes at once, also when something else is still held.
            if time.monotonic() > deadline:
                print(f'\n{folder.name} stays, because a program still holds it.', file=sys.stderr)
                break
            time.sleep(.25)


def room(folder=PLACES):
    """How many browsers may run at once. A flow keeps nearly one core busy, and the computer has other work too. The file "room" changes it for everyone, also for those who wait already."""
    said = os.environ.get('NOCTQ_TEST_BROWSERS')
    with contextlib.suppress(OSError):
        said = said or (folder / 'room').read_text('ascii').strip()
    return max(1, int(said) if (said or '').isdecimal() else max(4, (os.cpu_count() or 4) // 4))


def _lock(path):
    """The open file when nobody else holds it. The system lets go of it when the process ends."""
    file = open(path, 'a+b')
    try:
        file.seek(0)
        msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1) if WINDOWS else fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return file
    except OSError:
        file.close()
        return None


@contextlib.contextmanager
def place(browsers=1, folder=PLACES, stopped=lambda: False):
    """Waits until so many more browsers may run, and keeps their places. Gives the seconds that it waited."""
    if os.environ.get('NOCTQ_TEST_PLACED'):  # Whoever started this test keeps its place already.
        yield 0
        return
    started, held, turn = time.monotonic(), {}, None
    folder.mkdir(parents=True, exist_ok=True)
    try:
        while len(held) < min(browsers, count := room(folder)):
            # One at a time collects places. So two that need more than one never wait for each other.
            turn = turn or _lock(folder / 'turn')
            for n in range(count) if turn else ():
                if n not in held and len(held) < browsers and (file := _lock(folder / str(n))):
                    held[n] = file
            if len(held) < min(browsers, count):
                if stopped():  # Whoever wanted the browser does not want it any more.
                    raise InterruptedError('no browser is wanted any more')
                time.sleep(.1)
        if turn:
            turn.close()
        yield time.monotonic() - started
    finally:
        for file in (turn, *held.values()):
            if file:
                file.close()
