"""Cooperative, single-job stop. Context travels into asyncio.to_thread."""
import os
from contextvars import ContextVar
from threading import Event
import uuid

current = ContextVar('noctq_stop', default=None)


# Set once, when the workbench closes. ComfyUI keeps the job and the next start collects it.
closing = Event()


class Stopped(Exception):
    pass


class Detached(Exception):
    """The workbench is closing. The job itself was not stopped."""


def job_id():
    """The board job of this context. Standalone tools may set NOCTQ_CLIENT_ID."""
    handle = current.get()
    return handle.jid if handle is not None else os.environ.get('NOCTQ_CLIENT_ID', '')


class Generation:
    def __init__(self, jid, within=None):
        self.jid, self.within = jid, within  # within: the handle of the job that this question belongs to.
        self.requested = Event()
        self.dispatched = False
        self.too_late = False  # The stop came when a graph was over. What it made stays, but nothing else begins.
        self.problem = None

    def request(self):
        self.problem = None
        self.requested.set()

    def stopping(self):
        return self.too_late or self.requested.is_set()

    def check(self, api=None, pid=None):
        if api is None and self.stopping():
            raise Stopped()
        if not self.requested.is_set():
            return
        try:
            # pid is the id returned by our own POST /prompt, never a browser parameter.
            if not isinstance(pid, str) or str(uuid.UUID(pid)) != pid:
                raise ValueError('invalid job identifier')
            q = api('/queue')
            if not all(isinstance(q.get(k),list) for k in ('queue_running','queue_pending')):
                raise ValueError('queue unavailable')
            rows = [row for row in q['queue_running'] + q['queue_pending'] if row[1] == pid]
            if not rows:
                if self.dispatched:
                    raise Stopped()
                # A completed job may have just left the queue. Let /history decide.
                self.problem = '任務已離開佇列，正在確認結果。'
                self.too_late = True
                self.requested.clear()
                return
            if len(rows) != 1 or rows[0][3].get('client_id') != self.jid:
                raise ValueError('ownership mismatch')
            if not self.dispatched:
                reply = api('/api/jobs/' + pid + '/cancel', {})
                if not isinstance(reply, dict) or reply.get('cancelled') is not True:
                    raise ValueError('cancellation not acknowledged')
                self.dispatched = True
        except Stopped:
            raise
        except Exception:
            self.problem = '未能確認停止，請查看工作狀態。未中斷其他工作。'
            if not self.dispatched:
                self.requested.clear()


def check(api=None, pid=None):
    if closing.is_set():
        raise Detached()
    handle = current.get()
    if handle is not None:
        handle.check(api, pid)
