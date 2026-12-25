"""A change that was sent while the picture before it was still being drawn.

The page names that picture with `after`. The change waits in the line, and when its turn comes the picture is there, so it begins
with that one and not with the picture that was on the screen when it was sent. A change on the way that made no picture is left
out: then the one before it counts, and so on back to the first picture.
"""
import json


def source(first, options_of, shows):
    """(the picture to begin with, or None for the one that was sent along, whether something on the way made no picture).

    options_of(id) gives the options of a job or None. shows(id) gives the id of its picture, for a series the newest one, or None."""
    jid, seen, skipped = first, set(), False
    while isinstance(jid, str) and jid not in seen:
        seen.add(jid)
        found = shows(jid)
        if found:
            return found, skipped
        skipped = True
        jid = (options_of(jid) or {}).get('after')
    return None, skipped


def newest_of(db, shows, jid, options):
    """The picture of a job. When it began a series, or belongs to one, the newest picture of the series."""
    series = (options or {}).get('series') or jid
    with db() as c:
        first = c.execute('SELECT created FROM jobs WHERE id=?', (series,)).fetchone()
        rows = c.execute("SELECT id FROM jobs WHERE created>=? AND status='done' AND archived_at IS NULL AND (id=? OR json_extract(options,'$.series')=?) ORDER BY created DESC, id DESC",
                         (first[0], series, series)).fetchall() if first else []
    return next((row[0] for row in rows if shows(row[0])), None)


def look_after(opts, words, look, plain):
    """The style that the picture wears belongs to the next change too, unless the person took it off or chose another one."""
    if opts.get('style') and not opts.get('kept'):
        return
    for key in ('style', 'kept', 'wears'):
        opts.pop(key, None)
    if plain or not look:
        opts['wears'] = None
    elif any(opts.get(key) for key in ('refine', 'extend_only', 'cutout_only', 'style_only')) or len(words) + len(look['text']) > 4000:
        opts['wears'] = look
    else:
        opts.update(style=look, kept=True)


def note(opts, words):
    opts['notes'] = list(dict.fromkeys([*(opts.get('notes') or []), words]))


SKIPPED = '前一個改動沒畫成，從它之前的圖開始。'
APART = '接不上前一張，從送出時的那張圖開始。'
