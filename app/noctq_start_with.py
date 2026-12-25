"""Run the commands in start_with of noctq.local.json, each as if somebody typed it in PowerShell. Start-NoctQ.ps1 starts this and does not wait.

The switch in the settings of the page can leave them out: see Config.along_off.
All of them begin at once and without a window. What one prints is added to logs/start-with-1.log, start-with-2.log and so on.
"""
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # A Python with its own folder does not look beside the program.
from noctq_config import CONFIG, ROOT  # noqa: E402

LOGS = ROOT / 'logs'
QUIET = 2  # Seconds for the last words of a command that has ended.


def run(number, command):
    with (LOGS / f'start-with-{number}.log').open('ab', buffering=0) as log:
        def say(text):
            log.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")} {text}\n'.encode())

        def copy():
            while part := os.read(said.fileno(), 65536):
                log.write(part)
        say(command)
        shell = shutil.which('pwsh') or 'powershell'
        env = {**{key: value for key, value in os.environ.items() if not key.startswith('NOCTQ_')}, 'NO_COLOR': '1'}  # Another folder has settings of its own, and a log needs no colours.
        try:
            process = subprocess.Popen([shell, '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', f'[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); {command}'],
                                       env=env, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, bufsize=0, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        except OSError as exc:
            return say(f'did not start: {exc}')
        said = process.stdout
        # A pipe and not the log itself: services that the command starts keep whatever they got, and would hold the log for as long as they run.
        reader = threading.Thread(target=copy, daemon=True)
        reader.start()
        code = process.wait()
        reader.join(QUIET)
        say(f'ended with {code}')


def view():
    """What the page shows. test: one of the commands starts the test page for the phone."""
    return {'there': bool(CONFIG.start_with), 'on': not CONFIG.along_off().exists(), 'test': any('-preview' in command.lower() for command in CONFIG.start_with)}


def mount_start_with(app, board):
    from aiohttp import web

    async def show(req):
        return board.reply(view())

    async def switch(req):
        try:
            on = (await board.body(req)).get('on')
        except (ValueError, TypeError, AttributeError):
            on = None
        if type(on) is not bool:
            return board.error(400, '內容不完整。')
        try:
            if on:
                CONFIG.along_off().unlink(missing_ok=True)
            else:
                CONFIG.along_off().touch()
        except OSError as exc:
            return board.error(500, f'沒有存下設定：{exc.strerror or exc}')
        return board.reply(view())

    app.add_routes([web.get('/api/start-with', show), web.post('/api/start-with', switch)])


if __name__ == '__main__':
    LOGS.mkdir(exist_ok=True)
    for thread in [threading.Thread(target=run, args=item) for item in enumerate(CONFIG.start_with, 1)]:
        thread.start()
