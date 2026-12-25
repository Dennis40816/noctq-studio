"""Draw a picture once more when the check found that it misses something.

The new picture has the same text, more words about the missed points only, and a new seed. Measured: a text that the
helper writes again loses other things that the first picture had. Both pictures stay in the history.

An edit is sent as it was typed. When that was not enough, the helper writes the second one out. Measured with ten edits of
photographs: three did not happen as typed, the check found all three, and all three happened when they were written out.
"""
import json

# These belong to the first picture only.
OTHER_WAYS = ('expand', 'expanded', 'refine', 'extend', 'backdrop', 'style_only')  # Written out already, or nothing to write.
FIRST = ('sent', 'asked_seed', 'write_note', 'redraw', 'redraw_of', 'again_of', 'missed', 'staged', 'line')


def missed(followed):
    """What the check did not find, in its own short words."""
    points = followed.get('points') if isinstance(followed, dict) else None
    return list(dict.fromkeys(p['want'] for p in points or [] if p.get('verdict') == 'no' and p.get('want')))


def again(row, points=None):
    """(words, options) for one more picture. Without points it is a request of its own, so it may be drawn again by itself too."""
    old = json.loads(row['options'])
    opts = {k: v for k, v in old.items() if k not in FIRST or (k == 'redraw' and points is None)}
    typed_edit = points and row['reference'] and row['prompt'].strip() and not any(old.get(k) for k in OTHER_WAYS)
    if old.get('write_note') or typed_edit:  # The helper wrote nothing the first time.
        opts['expand'] = True
    return row['prompt'], {**opts, 'again_of': row['id']} if points is None else {**opts, 'redraw_of': row['id'], 'missed': points}


def instead(row):
    """The same for a picture that failed, to draw it at its place. When it was itself drawn because another one missed something, it still is."""
    old = json.loads(row['options'])
    prompt, opts = again(row)
    # line: it was taken out of the line before it began. So all of its pictures are still to be drawn, and with the seed that was asked for.
    return prompt, {**opts, **{k: old[k] for k in ('redraw_of', 'missed', *(('line', 'asked_seed') if old.get('line') else ())) if old.get(k) is not None}}


def stressed(text, points, editing):
    """The text for the image model with the missed points once more at its end."""
    if not points:
        return text
    return text + ('\n' if text else '') + ('必須做到：' if editing else '畫面中必須清楚看到：') + '、'.join(points) + '。'
