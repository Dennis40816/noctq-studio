"""Keep one service alive: start it again after a native crash, but not after a normal stop.

python noctq_supervise.py COMMAND [ARGUMENT ...]

ComfyUI can die inside the graphics driver or torch without a Python error. Windows then
reports an exit code such as 0xC0000005. The workbench submits the interrupted job again.
"""
import subprocess
import sys
import time

CRASH = 0xC0000000  # Windows NTSTATUS errors start here. A closed console is not a crash.
CLOSED = {0xC000013A}
LIMIT, WINDOW = 3, 600


def crashed(code):
    code &= 0xFFFFFFFF
    return code >= CRASH and code not in CLOSED and code != 0xFFFFFFFF


def keep(command, *, run=subprocess.call, clock=time.monotonic, sleep=time.sleep, say=print):
    """Run until the service ends by itself. Give up after LIMIT crashes within WINDOW seconds."""
    crashes = []
    while True:
        code = run(command)
        if not crashed(code):
            return code
        now = clock()
        crashes = [t for t in crashes if now - t < WINDOW] + [now]
        say(f'[supervise] {time.strftime("%Y-%m-%d %H:%M:%S")} crashed with 0x{code & 0xFFFFFFFF:08X}, '
            f'{len(crashes)} in {WINDOW // 60} minutes', file=sys.stderr, flush=True)
        if len(crashes) >= LIMIT:
            return code
        sleep(2)


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    sys.exit(keep(sys.argv[1:]))
