"""Write the details of a new picture while the person still looks at the words, so that drawing can start at once.

Only the newest draft counts. Whatever was asked for goes first: any other request ends the writing, and a picture
with the same words waits for it and takes what was written. That picture also takes the seed, so the same words with the
same seed still give the same picture. Only one picture gets that seed, or two in a row would be the same.

A large model has to push the image model out, and comes back only after some twenty seconds. So it writes the words of every picture of
the batch while it is there, and new words wait until it has written the old ones instead of ending it.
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
from noctq_helper import shown_text
from noctq_lease import SAME_MODELS
from noctq_live import Live, hears

STAYS = 120  # Seconds that the models stay at least, for the picture that will probably follow.
MOVED_ON = 20  # Seconds that a large model stays unused. Who types words for a picture after that is done with the descriptions for a training. The page asks again for a little longer.
log = logging.getLogger('noctq-board.ahead')


def key_of(prompt, opts):
    """Everything that the writer is told about a picture that begins with words, apart from the seed."""
    return json.dumps([prompt, frame(opts['aspect']), *(opts.get(k) for k in ('helper', 'think', 'backdrop', 'style', 'detail')), bool(opts.get('more')), bool(opts.get('own_words')), bool(opts.get('proof')), to_avoid(opts.get('negative'))],
                      ensure_ascii=False, sort_keys=True) if opts.get('aspect') else None


def card_is_ours(model=None):
    """Nobody waits for the card, and nothing on it belongs to anybody else or is still needed. model: the large one that would write. When it is there already, nothing is lost."""
    now, kept = LEASE.describe(), LEASE.kept()
    return not now['waiting'] and (now['state'] == 'free' or now['state'] == 'warm' and (kept in SAME_MODELS or kept == 'vision' and (now['seconds'] >= MOVED_ON or model is not None and LEASE.kept('model') == model)))


class Ahead:
    def __init__(self, api):
        self._api = api
        self._key = self._seed = self._task = self._handle = None
        self._texts = {}  # {seed: (words, how often they were written again, whether they still are nearly those of another picture)}. The pictures of a batch have seeds that follow one another.
        self._given = False  # The seed belongs to a picture already.
        self._asked = 0
        self.wanted = 0  # Requests that are here at this moment, the ones that wait for another text included.
        self._newer = False  # Other words wait for the large model.
        self.helper = None  # The large model that writes at this moment.
        self.live = Live()  # The words on their way, see noctq_live.py.

    @property
    def running(self):
        return self._task is not None

    def seed(self, key):
        """The seed of the words that are written or being written for this key, as long as no picture has it."""
        return self._seed if key and key == self._key and not self._given and (self._seed in self._texts or self._task) else None

    def words(self, key):
        """What is written for this key and not used yet."""
        return self._texts.get(self._seed, [None])[0] if self.seed(key) is not None else None

    def there(self):
        """The words that are written and not used yet."""
        return [words for words, *_ in self._texts.values()]

    def several(self, count):
        """The words of the first pictures of a batch, None for one that has none."""
        return [self._texts.get((self._seed + n) % 2**32, [None])[0] for n in range(count)]

    def has(self, key, seeds):
        """Whether all these words are there, also when the seed belongs to a picture already."""
        return bool(key) and key == self._key and all(seed in self._texts for seed in seeds)

    def forget(self, key):
        """Whoever asks next gets other words, with another seed. What is being written goes on."""
        if key and key == self._key and not self._task:
            self._key = self._seed = None
            self._texts = {}

    def give(self, key):
        """The same, for the one picture that is drawn with it."""
        seed = self.seed(key)
        self._given = self._given or seed is not None
        return seed

    def writes(self, key):
        """Whether the words of this key are on their way."""
        return bool(key) and key == self._key and self._task is not None

    def suits(self, key, seed=None):
        """Whether a picture can use the words that are on their way. seed: the one that it must have."""
        return self.seed(key) is not None and seed in (None, self._seed)

    def take(self, key, seed):
        """The words with what was found out about them, once. The next picture of the same request gets words of its own."""
        return self._texts.pop(seed, None) if key and key == self._key else None

    async def write(self, *args, **more):
        """See _write."""
        self.wanted += 1
        try:
            return await self._write(*args, **more)
        finally:
            self.wanted -= 1

    async def _write(self, key, seed, fixed, work, free, keep=None, count=1, helper=None):
        """True when the words are there. work(seed, number) returns those of one picture, in a thread that holds the card.

        free: tells whether the workbench still has nothing else to do. keep: seconds that the person wants the models to stay.
        count: how many pictures get words of their own. helper: a large model that writes them."""
        self._asked += 1
        mine = self._asked
        if key != self._key or fixed and seed != self._seed or not self._task and (self._given or self._seed not in self._texts):
            while helper and helper == self.helper and self._task:
                self._newer = True
                await asyncio.wait({self._task})
            if mine != self._asked or not await self.pause() or mine != self._asked or not free():
                return False
            self._key, self._seed, self._texts, self._given = key, seed, {}, False
        if self._task:  # It may write fewer of them than are wanted now.
            await asyncio.wait({self._task})
        missing = [] if key != self._key or self._given else [(s, n) for n in range(count) if (s := (self._seed + n) % 2**32) not in self._texts]
        if missing and not self._task:
            if not free():
                return False
            self._handle, self.helper, self._newer = noctq_stop.Generation(uuid.uuid4().hex), helper, False
            self.live = Live()
            self._task = asyncio.create_task(self._run(lambda: self._each(work, missing), max(STAYS, keep or 0)))
        if self._task:
            await asyncio.wait({self._task})
        return key == self._key and not self._given and self.has(key, [(self._seed + n) % 2**32 for n in range(count)])

    def _each(self, work, missing):
        for seed, number in missing:
            if self._newer:
                break
            self.live.at = number
            self._texts[seed] = found = work(seed, number)  # Before the card is free again, so whoever waits for it finds the words.
            self.live.settled(found[0])

    async def _run(self, work, stays):
        noctq_stop.current.set(self._handle)
        keep_warm.set(lambda: stays)
        hears.set(self.live)
        try:
            await asyncio.to_thread(self._hold, work)
        except Exception as exc:  # Nobody waits for it. The picture writes its own words then.
            log.info('Nothing was written ahead: %r', exc)
        finally:
            self._task = self._handle = self.helper = None

    def _hold(self, work):
        with shown_text(self.helper) if self.helper else image_slot(self._api, 'ahead', noctq_names.helper()):
            try:
                work()
            except (Unchanged, noctq_stop.Stopped):
                pass  # Caught in here, so the models stay loaded for what comes next.

    async def pause(self, seconds=20, key=None):
        """True when nothing is written any more, or only the words of this key."""
        until = time.monotonic() + seconds
        while self._task and not (key and key == self._key) and time.monotonic() < until:
            self._handle.request()
            await asyncio.wait({self._task}, timeout=.5)
        return self._task is None or bool(key and key == self._key)
