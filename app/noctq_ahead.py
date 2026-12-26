"""Write the details of a new picture while the person still looks at the words, so that drawing can start at once.

Only the newest draft counts. Whatever was asked for goes first: any other request ends the writing, and a picture
with the same words waits for it and takes what was written. That picture also takes the seed, so the same words with the
same seed still give the same picture. Only one picture gets that seed, or two in a row would be the same.
"""
import asyncio
import json
import logging
import time
import uuid

import noctq_names
import noctq_stop
from noctq_expand import Unchanged, frame
from noctq_gpu import LEASE, image_slot, keep_warm
from noctq_graph import to_avoid
from noctq_lease import SAME_MODELS

STAYS = 120  # Seconds that the models stay at least, for the picture that will probably follow.
MOVED_ON = 20  # Seconds that a large model stays unused. Who types words for a picture after that is done with the descriptions for a training. The page asks again for a little longer.
log = logging.getLogger('noctq-board.ahead')


def key_of(prompt, opts):
    """Everything that the writer is told about a picture that begins with words, apart from the seed."""
    return json.dumps([prompt, frame(opts['aspect']), *(opts.get(k) for k in ('helper', 'think', 'backdrop', 'style', 'detail')), bool(opts.get('more')), bool(opts.get('own_words')), to_avoid(opts.get('negative'))],
                      ensure_ascii=False, sort_keys=True) if opts.get('aspect') else None


def card_is_ours():
    """Nobody waits for the card, and nothing on it belongs to anybody else or is still needed."""
    now, kept = LEASE.describe(), LEASE.kept()
    return not now['waiting'] and (now['state'] == 'free' or now['state'] == 'warm' and (kept in SAME_MODELS or kept == 'vision' and now['seconds'] >= MOVED_ON))


class Ahead:
    def __init__(self, api):
        self._api = api
        self._key = self._seed = self._text = self._task = self._handle = None
        self._given = False  # The seed belongs to a picture already.

    @property
    def running(self):
        return self._task is not None

    def seed(self, key):
        """The seed of the words that are written or being written for this key, as long as no picture has it."""
        return self._seed if key and key == self._key and not self._given and (self._text or self._task) else None

    def words(self, key):
        """What is written for this key and not used yet."""
        return self._text if self.seed(key) is not None else None

    def forget(self, key):
        """Whoever asks next gets other words, with another seed. What is being written goes on."""
        if key and key == self._key and not self._task:
            self._key = self._seed = self._text = None

    def give(self, key):
        """The same, for the one picture that is drawn with it."""
        seed = self.seed(key)
        self._given = self._given or seed is not None
        return seed

    def suits(self, key, seed=None):
        """Whether a picture can use the words that are on their way. seed: the one that it must have."""
        return self.seed(key) is not None and seed in (None, self._seed)

    def take(self, key, seed):
        """The words, once. The next picture of the same request gets words of its own."""
        if not self._text or (key, seed) != (self._key, self._seed):
            return None
        text, self._text = self._text, None
        return text

    async def write(self, key, seed, fixed, work, free, keep=None):
        """True when the words are there. work() returns them, in a thread that holds the card.

        free: tells whether the workbench still has nothing else to do. keep: seconds that the person wants the models to stay."""
        if key != self._key or fixed and seed != self._seed or not self._task and (self._given or not self._text):
            if not await self.pause() or not free():
                return False
            self._key, self._seed, self._text, self._given = key, seed, None, False
            self._handle = noctq_stop.Generation(uuid.uuid4().hex)
            self._task = asyncio.create_task(self._run(work, max(STAYS, keep or 0)))
        if self._task:
            await asyncio.wait({self._task})
        return key == self._key and bool(self._text) and not self._given

    async def _run(self, work, stays):
        noctq_stop.current.set(self._handle)
        keep_warm.set(lambda: stays)
        try:
            await asyncio.to_thread(self._hold, work)
        except Exception as exc:  # Nobody waits for it. The picture writes its own words then.
            log.info('Nothing was written ahead: %r', exc)
        finally:
            self._task = self._handle = None

    def _hold(self, work):
        with image_slot(self._api, 'ahead', noctq_names.helper()):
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
