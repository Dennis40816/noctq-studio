"""Draw a picture once more when the check found that it misses something.

The new picture has the same text, more words about the missed points only, and a new seed. Measured: a text that the
helper writes again loses other things that the first picture had. Both pictures stay in the history.

An edit is sent as it was typed. When that was not enough, the helper writes the second one out. Measured with ten edits of
photographs: three did not happen as typed, the check found all three, and all three happened when they were written out.

A picture that came out broken, or an edit that changed nothing, takes the ways of noctq_ladder one after the other.
"""
import json

# These belong to the first picture only.
OTHER_WAYS = ('expand', 'expanded', 'refine', 'extend', 'backdrop', 'style_only')  # Written out already, or nothing to write.
BROKEN = ('black', 'flat', 'noise', 'unchanged')  # What the pixel check calls a picture that came out broken.
FIRST = ('ladder', 'round', 'broken', 'sent', 'asked_seed', 'write_note', 'unwritten', 'same_note', 'redraw', 'redraw_of', 'again_of', 'missed', 'staged', 'line', 'series', 'after', 'plain', 'writing', 'texts')


def missed(followed):
    """What the check did not find, in its own short words."""
    points = followed.get('points') if isinstance(followed, dict) else None
    return list(dict.fromkeys(p['want'] for p in points or [] if p.get('verdict') == 'no' and p.get('want')))


def broken_as(result):
    """The code of what makes this picture a broken one, or None."""
    return next((item['code'] for item in ((result or {}).get('checks') or {}).get('items') or [] if item.get('code') in BROKEN), None)


def broken(result):
    return broken_as(result) is not None


def rank(result):
    """The smaller one stands in front: not broken, the fewest points that are missing, no warning about the pixels, the fewest that are hard to see."""
    points = ((result or {}).get('followed') or {}).get('points') or []
    count = lambda verdict: sum(p.get('verdict') == verdict for p in points)
    return broken(result), count('no'), ((result or {}).get('checks') or {}).get('level') == 'warn', count('unsure')


def front(tries):
    """Which of (id, result) stands in front, the oldest first. A later one has to be better, not only different."""
    return min(tries, key=lambda t: rank(t[1]))[0]


def typed_edit(row, old):
    """Whether this is an edit whose words went to the image model as they were typed, so that the helper can still write them out."""
    return bool(row['reference'] and row['prompt'].strip() and not any(old.get(k) for k in OTHER_WAYS))


def times(wish):
    """How often a picture may be drawn again by itself. wish: True as older pages send it, a number, or 'all' until nothing is missing."""
    return float('inf') if wish == 'all' else int(wish or 0)


def again(row, points=None):
    """(words, options) for one more picture. Without points it is a request of its own, so it may be drawn again by itself too.

    An empty list of points: the picture came out broken, and only the seed is new."""
    old = json.loads(row['options'])
    opts = {k: v for k, v in old.items() if k not in FIRST or (k == 'redraw' and points is None)}
    if old.get('write_note') and not old.get('expanded') or points is not None and typed_edit(row, old):  # The helper wrote nothing the first time, and nobody had read any words.
        opts['expand'] = True
    if points is None:
        return row['prompt'], {**opts, 'again_of': row['id']}
    code = None if points else broken_as(json.loads(row.get('result') or '{}'))
    return row['prompt'], {**opts, 'redraw_of': row['id'], 'missed': points, **({'broken': code} if code else {})}


def instead(row):
    """The same for a picture that failed, to draw it at its place. When it was itself drawn because another one missed something, it still is."""
    old = json.loads(row['options'])
    prompt, opts = again(row)
    # line: it was taken out of the line before it began. So all of its pictures are still to be drawn, with the seed that was asked for and the words that were read.
    return prompt, {**opts, **{k: old[k] for k in ('redraw_of', 'round', 'missed', 'broken', 'ladder', *(('line', 'asked_seed', 'writing', 'texts') if old.get('line') else ())) if old.get(k) is not None}}


def stressed(text, points, editing):
    """The text for the image model with the missed points once more at its end."""
    if not points:
        return text
    return text + ('\n' if text else '') + ('必須做到：' if editing else '畫面中必須清楚看到：') + '、'.join(points) + '。'
