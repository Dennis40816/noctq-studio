"""Draw a picture once more when the check found that it misses something.

The new picture has the same text, one more sentence about the missed points, and a new seed. Measured: a text that the
helper writes again loses other things that the first picture had. Both pictures stay in the history.
"""
import json

# These belong to the first picture only.
FIRST = ('sent', 'asked_seed', 'write_note', 'redraw', 'redraw_of', 'missed')


def missed(followed):
    """What the check did not find, in its own short words."""
    points = followed.get('points') if isinstance(followed, dict) else None
    return list(dict.fromkeys(p['want'] for p in points or [] if p.get('verdict') == 'no' and p.get('want')))


def again(row, points):
    """(words, options) for one more picture."""
    old = json.loads(row['options'])
    opts = {k: v for k, v in old.items() if k not in FIRST}
    if old.get('write_note'):  # The helper wrote nothing the first time.
        opts['expand'] = True
    return row['prompt'], {**opts, 'redraw_of': row['id'], 'missed': points}


def stressed(text, points, editing):
    """The text for the image model with the missed points once more at its end."""
    if not points:
        return text
    return text + ('\n' if text else '') + ('必須做到：' if editing else '畫面中必須清楚看到：') + '、'.join(points) + '。'
