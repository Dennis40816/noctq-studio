"""Windows-only, same-session maintenance. No shutdown HTTP endpoint."""
import asyncio
import os
import secrets
import threading

from noctq_config import CONFIG
from noctq_gpu import standing_by
from noctq_training import running

BUILD = CONFIG.build
PREFIX = 'Local\\NoctQBoard-' + CONFIG.environment + '-'


class Maintenance:
    def __init__(self):
        self.writes = 0
        self.draining = False
        self.key = None

    def working(self, board):
        """Something that a restart would cut off. A training is a process of its own, see training()."""
        return bool(self.writes or self.draining or (board.active is not None or board.generation is not None) and board.generation not in standing_by
                    or board.vision_active or board.assistant_task is not None or getattr(board, 'videos', None) and board.videos.busy() or getattr(board, 'noctq_writing', None) and board.noctq_writing.busy())

    def unavailable(self, board):
        return self.working(board) or bool(running())

    def training(self):
        """What a training does now, or ''. Only during 'train' it needs neither ComfyUI nor a large model, so then both can be restarted beside it. Between two steps it may draw what it just kept, and that is 'try' as well."""
        now = running()
        return ('try' if now.get('trying') is not None else now.get('phase') or 'prepare') if now else ''

    async def install(self, app, board):
        if os.name != 'nt':
            yield
            return
        import _winapi as win
        from aiohttp import web
        loop = asyncio.get_running_loop()
        key = PREFIX + secrets.token_hex(16)
        request = win.CreateEventW(0, False, False, key)
        cancel = win.CreateEventW(0, True, False, None)
        self.key = key

        def exit_normally():
            raise web.GracefulExit()

        def decide():
            if not self.key or self.draining:
                return
            # Only honor a request while the local maintenance client is waiting.
            try:
                reply = win.OpenEventW(2, False, key + '-busy')
            except FileNotFoundError:
                return
            try:
                if self.unavailable(board):
                    win.SetEvent(reply)
                    return
                self.draining = True
                loop.call_soon(exit_normally)
            finally:
                win.CloseHandle(reply)

        def listen():
            # Block on kernel signals, never poll. Cancellation takes priority.
            while win.WaitForMultipleObjects([cancel, request], False) == 1:
                loop.call_soon_threadsafe(decide)

        listener = threading.Thread(target=listen, daemon=True, name='NoctQ maintenance')
        listener.start()
        try:
            yield
        finally:
            self.key = None
            win.SetEvent(cancel)
            listener.join()
            win.CloseHandle(request)
            win.CloseHandle(cancel)


def announce_ready(_message):
    """Called by aiohttp after the listening socket has been bound."""
    name = os.environ.pop('NOCTQ_START_EVENT', '')
    if name.startswith(PREFIX):
        import _winapi as win
        try:
            event = win.OpenEventW(2, False, name)
        except FileNotFoundError:
            return
        try:
            win.SetEvent(event)
        finally:
            win.CloseHandle(event)
