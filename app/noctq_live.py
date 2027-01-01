"""The words of a text while a model writes them, for whoever looks on.

A writing has one Live. Its work runs in a thread of its own and tells it what it does. Every page that listens gets all of it: first what is
there already, and then every piece as it comes. The words stay in the memory. Only the end counts: what is stored and drawn is the finished text,
and never what was shown on the way to it. Whatever goes wrong in here never reaches the writer.
"""
import asyncio
import logging
import threading
import time
from contextvars import ContextVar

GATHER = .06  # Seconds in which the pieces of a text are put together. A page cannot show them faster.
SIGN = 5  # Seconds of silence until a page hears that its connection is still there.
hears = ContextVar('noctq_hears', default=None)  # The Live of the text that is written in this context.
log = logging.getLogger('noctq-board.live')


def safely(tell):
    """A listener that fails is no reason to lose a text. Its words do not go into the log."""
    def told(*args, **more):
        try:
            return tell(*args, **more)
        except Exception as exc:
            log.warning('Somebody who listened to a writing failed: %s', type(exc).__name__)
    return told


class Live:
    def __init__(self):
        self.state = {'state': 'wait'}
        self.texts = {}  # {number: [what is settled, what is being written]}
        self.at = 0  # The picture of the set whose words are written now.
        self.tries = {}  # {number: how often the model was asked for this text}
        self.round = {}  # From the second question on: which one it is, and why there is one more.
        self.turn = 0  # Grows with every change.
        self.end = None  # The last thing that a page hears.
        self.since = None  # When its turn came.
        self.fresh = 0  # When a text was begun anew, or when its comparison with the request began.
        self._like = None  # Why, until the next question: whether the one before was nearly that of another picture.
        self.whole = {}  # {number: (a whole text that was nearly another one, how often it had been written again by then)}. A stop falls back on it.
        self._lock, self._news, self._also = threading.RLock(), {}, []

    # ---------- the thread that writes ----------
    def _changed(self):
        self.turn += 1
        for loop, news in list(self._news.items()):
            try:
                loop.call_soon_threadsafe(news.set)
            except RuntimeError:  # That loop has ended.
                self._news.pop(loop, None)

    @safely
    def tell(self, state, text=None, **more):
        with self._lock:
            now = {'state': state, **({'text': text} if text else {}), **more, **self.round}
            self.since = self.since or (time.monotonic() if state != 'wait' else None)
            if state == 'proof':  # It has a time of its own, however long the text took.
                self.fresh = time.monotonic()
            if now != self.state:
                self.state = now
                self._changed()
            for other in self._also:
                other.tell(state, text, **more)

    @safely
    def settled(self, text):
        """What is there by now stands. What is written next goes behind it."""
        with self._lock:
            self.texts[self.at] = [text, '']
            self._changed()
            for other in self._also:
                other.at = self.at
                other.settled(text)

    @safely
    def anew(self, like=''):
        """What was written for this picture does not count, and the next question begins with nothing. like: the whole text, when it was only too near that of another picture of the set."""
        with self._lock:
            self.texts[self.at], self.fresh, self._like = ['', ''], time.monotonic(), like
            if like:
                self.whole[self.at] = like, self.whole[self.at][1] + 1 if self.at in self.whole else 0
            self._changed()
            for other in self._also:
                other.at = self.at
                other.anew(like)

    @safely
    def asks(self, sees):
        """A question begins. The words of one that did not serve go."""
        with self._lock:
            kept, _ = self.texts.get(self.at, ('', ''))
            self.tries[self.at] = turn = self.tries.get(self.at, 0) + 1
            self.round = {'round': turn, 'why': 'more' if kept else 'again', **({'like': True} if self._like else {})} if turn > 1 else {}  # Behind words that stand it goes on. Without any, the last answer did not serve.
            self.texts[self.at], self._like = [kept, ''], None
            self._sees = sees
            self._changed()
            for other in self._also:
                other.at = self.at
                other.asks(sees)

    @safely
    def ready(self):
        """The model is there and reads."""
        self.tell('look' if getattr(self, '_sees', False) else 'think')

    @safely
    def heard(self, piece='', thought=False, anew=False):
        """anew: what came before was only a thought, and the text begins here."""
        with self._lock:
            if thought:
                return self.tell('think')
            kept, raw = self.texts.get(self.at, ('', ''))
            self.texts[self.at] = [kept, piece if anew else (raw + piece).lstrip()]
            if self.state['state'] != 'write':
                self.state = {'state': 'write', **self.round}
            self._changed()
            for other in self._also:
                other.at = self.at
                other.heard(piece, thought, anew)

    def joins(self, other):
        """other goes on as a copy of this one: somebody asked for the very words that are on their way."""
        with self._lock:
            other.at, other.texts, other.state, other.since, other.whole = self.at, {n: [*text] for n, text in self.texts.items()}, self.state, self.since, {**self.whole}
            self._also.append(other)
            other._changed()

    def leaves(self, other):
        with self._lock:
            self._also = [one for one in self._also if one is not other]

    def close(self, **end):
        with self._lock:
            self.end = end
            self._changed()

    def shown(self):
        """{number: (text, how much of it is settled)} as a page shows it at this moment."""
        with self._lock:
            return {n: (joined(*text), len(text[0].rstrip()) if text[1] else len(text[0])) for n, text in self.texts.items()}

    # ---------- whoever listens ----------
    async def listen(self, write, gone):
        """write() gets {'state'} and more (ran: the seconds since its turn came), {'n', 'whole'} for all of a text, {'n', 'add'} for what goes behind it, and at last the end. sure: so many letters of it are settled."""
        loop, news = asyncio.get_running_loop(), asyncio.Event()
        news = self._news.setdefault(loop, news)
        turn, state, seen, spoke = -1, None, {}, time.monotonic()
        while not gone():
            with self._lock:
                fresh, now, texts, end = self.turn != turn, self.state, self.shown() if self.turn != turn else {}, self.end
                turn = self.turn
            parts = [{**now, **({'ran': round(time.monotonic() - self.since)} if self.since else {})}] if fresh and now != state else []
            state = now
            for n, (text, sure) in texts.items():
                had, was = seen.get(n, (None, 0))
                if (text, sure) != (had, was):
                    part = {} if text == had else {'add': text[len(had):]} if had and text.startswith(had) else {'whole': text}
                    parts.append({'n': n, **part, **({'sure': sure} if sure != was else {})})
                    seen[n] = text, sure
            for part in parts:
                await write(part)
                spoke = time.monotonic()
            if end is not None:
                return await write(end)
            news.clear()
            if self.turn == turn:
                try:
                    await asyncio.wait_for(news.wait(), .5)
                    await asyncio.sleep(GATHER)
                except asyncio.TimeoutError:
                    if time.monotonic() - spoke >= SIGN:
                        spoke = time.monotonic()
                        await write({'on': True})


def joined(settled, raw):
    if not settled or not raw:
        return settled or raw
    end = settled.rstrip()
    wide = '\u3400' <= raw[0] <= '\u9fff' or '\u3400' <= end[-1] <= '\u9fff' or end[-1] in '。！？」』'
    return end + ('' if end[-1] in '。！？.!?」』”"' else '。' if wide else '.') + ('' if wide else ' ') + raw


def settled(text):
    """For the writer, which works in rounds, see _more() and _full() in noctq_expand.py. It only reports."""
    if live := hears.get():
        live.settled(text)
