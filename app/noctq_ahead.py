"""Write the details of a new picture while the person still looks at the words, so that drawing can start at once.

Only the newest draft counts. Whatever was asked for goes first: any other request ends the writing, and a picture
with the same words waits for it and takes what was written. That picture also takes the seed, so the same words with the
same seed still give the same picture.
"""
import asyncio
import json
import logging
import time
import uuid

import noctq_stop
from noctq_expand import Unchanged, frame
from noctq_gpu import LEASE, image_slot, keep_warm
from noctq_lease import SAME_MODELS

STAYS = 120  # Seconds that the models stay for the picture that will probably follow.
log = logging.getLogger('noctq-board.ahead')


def key_of(prompt, opts):
    """Everything that the writer is told about a picture that begins with words, apart from the seed."""
    return json.dumps([prompt, frame(opts['aspect']), *(opts.get(k) for k in ('helper', 'backdrop', 'style', 'detail')), bool(opts.get('more'))],
                      ensure_ascii=False, sort_keys=True) if opts.get('aspect') else None


def card_is_ours():
    """Nobody waits for the card, and nothing on it belongs to anybody else."""
    now = LEASE.describe()
    return not now['waiting'] and (now['state'] == 'free' or now['state'] == 'warm' and LEASE.kept() in SAME_MODELS)


class Ahead:
    def __init__(self, api):
        self._api = api
        self._key = self._seed = self._text = self._task = self._handle = None

    @property
    def running(self):
        return self._task is not None

    def seed(self, key):
        """The seed of the words that are written or being written for this key."""
        return self._seed if key and key == self._key and (self._text or self._task) else None

    def take(self, key, seed):
        """The words, once. The next picture of the same request gets words of its own."""
        if not self._text or (key, seed) != (self._key, self._seed):
            return None
        text, self._text = self._text, None
        return text

    async def write(self, key, seed, fixed, work):
        """True when the words are there. work() returns them, in a thread that holds the card."""
        if key != self._key or fixed and seed != self._seed or not (self._text or self._task):
            if not await self.pause():
                return False
            self._key, self._seed, self._text = key, seed, None
            self._handle = noctq_stop.Generation(uuid.uuid4().hex)
            self._task = asyncio.create_task(self._run(work))
        if self._task:
            await asyncio.wait({self._task})
        return key == self._key and bool(self._text)

    async def _run(self, work):
        noctq_stop.current.set(self._handle)
        keep_warm.set(lambda: STAYS)
        try:
            await asyncio.to_thread(self._hold, work)
        except Exception as exc:  # Nobody waits for it. The picture writes its own words then.
            log.info('Nothing was written ahead: %r', exc)
        finally:
            self._task = self._handle = None

    def _hold(self, work):
        with image_slot(self._api, 'ahead'):
            try:
                self._text = work()  # Before the card is free again, so whoever waits for it finds the words.
            except (Unchanged, noctq_stop.Stopped):
                pass  # Caught in here, so the models stay loaded for what comes next.

    async def pause(self, seconds=20, key=None):
        """True when nothing is written any more, or only the words of this key."""
        until = time.monotonic() + seconds
        while self._task and not (key and key == self._key) and time.monotonic() < until:
            self._handle.request()
            await asyncio.wait({self._task}, timeout=.5)
        return self._task is None or bool(key and key == self._key)
