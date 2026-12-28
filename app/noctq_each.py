"""Several pictures of one request: every one has words of its own.

noctq_vary.py sends every text another way. This module looks at what came back. A text that says nearly the same as another one of its batch is
written again with another seed and another direction, and so is one that failed in a way that another seed can mend. Nothing here refuses a
picture. After the last try it is drawn with what there is, and the job says so.
"""
import asyncio
import re

TRIES = 2  # How often a text is written again. Each time takes as long as the text itself.
SEEDS = 7919  # Another seed for every try, and none that another picture of the batch writes with.
TURNS = 101  # From one try to the next every line of the direction changes: no list in noctq_vary.py has a length that divides this.

# How much of what two texts say beyond the request may be the same. Measured with 85 texts of Qwen4 and of the built-in model for 30 requests:
# two that were written on their own share .14 of it as a rule and .30 at most. With one sentence of about six taken from the other text it is .53 to .89,
# and with every colour, side and material exchanged .71 at least.
SAME = .45
ENOUGH = 8  # Pairs of words. With fewer than that beyond the request, there is too little to compare.
LONG = 4 * ENOUGH  # Two texts of that length which both say hardly more than the request are nearly the same. A short one may differ in the one word that counts.

# These come from the text that the model happened to write. Another seed gives another one.
CHANCE = ('補寫的內容無法使用', '補寫的內容不完整', '助手不願意改寫這句', '這次沒有補出新的細節')


def _words(text):
    return re.findall(r'[㐀-鿿]|[^\W_㐀-鿿]+', text.lower())


def _pairs(text):
    words = _words(text)
    return set(zip(words, words[1:]))


def shared(one, other, fixed=''):
    """How much of what two texts say beyond the request is the same, from 0 to 1. fixed: all that the person wrote or chose. Every text of the batch has that, so it does not count."""
    if _words(one) == _words(other):
        return 1.0
    known, one, other = _pairs(fixed), _pairs(one), _pairs(other)
    more, others = one - known, other - known
    if max(len(more), len(others)) >= ENOUGH or min(len(one), len(other)) < LONG:
        one, other = more, others
        if min(len(one), len(other)) < ENOUGH:
            return 0.0
    return len(one & other) / len(one | other)


def alike(text, others, fixed=''):
    """Whether a picture from this text would be drawn from nearly the same words as another one."""
    return any(shared(text, other, fixed) >= SAME for other in others)


def another_try(exc, turn):
    """Whether it makes sense to write once more after this failure. An engine that gave an error gets one more try. One that did not answer in time would only take that time again."""
    cause = exc.__cause__
    if cause is not None:
        return not turn and not isinstance(getattr(cause, 'reason', cause), (TimeoutError, asyncio.TimeoutError))
    return str(exc).startswith(CHANCE)


def of_its_own(write, seed, number, others, fixed, failure):
    """(the text, how often it was written again, whether it still is nearly the same as another one).

    write(seed, number) writes one. failure: the exception of a text that did not come about. The last one is raised when no try gave a text."""
    text = None
    for turn in range(TRIES + 1):
        try:
            text = write((seed + turn * SEEDS) % 2**32, number + turn * TURNS)
        except failure as exc:
            if turn == TRIES or not another_try(exc, turn):
                if text is None:
                    exc.tries = turn
                    raise
                return text, turn, True
            continue
        if not alike(text, others, fixed):
            return text, turn, False
    return text, TRIES, True
