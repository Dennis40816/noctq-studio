"""Which pictures belong together: one picture, everything that was made from it, and everything that was made from that.

Every row of the history names its family in a column of its own. So a group stays whole when one of its pictures is deleted for
good, and its size is known without reading its rows. A family has the id of its first picture as its name. When the first one is a
picture that somebody added, the name is the key of that file, and every edit of the same file belongs to it.
"""
import hashlib
import json

# The first try of a repeat, the picture that was drawn once more, the base picture, and the first one that was drawn from the same sentence.
# A picture that only helped with a change (options.helpers) is no link. One photo of a dress would tie half of the library together.
LINKS = ('redraw_of', 'again_of', 'previous', 'batch')


def key_of(data):
    return hashlib.sha256(data).hexdigest()[:32]


def links(opts, batch=None):
    """batch: from the column of the row, see noctq_brothers.py. The others are options."""
    found = {**opts, 'batch': batch}
    return [found[k] for k in LINKS if isinstance(found.get(k), str)]


def family_of(c, jid, opts, batch=None):
    """The family of a new row. The caller holds the write lock, or the row it comes from could change its family meanwhile."""
    made_from = links(opts, batch)
    for link in made_from:
        row = c.execute('SELECT family FROM jobs WHERE id=?', (link,)).fetchone()
        if row:
            return row[0] or link
    return opts.get('base_key') or next(iter(made_from), jid)


def name_families(c):
    """Rows of an older release, or of a backup, have no family yet. Returns how many got one."""
    new = {}
    for jid, options in c.execute('SELECT id, options FROM jobs WHERE family IS NULL').fetchall():
        try:
            opts = json.loads(options)
        except (TypeError, ValueError):
            opts = None
        new[jid] = opts if isinstance(opts, dict) else {}
    if not new:
        return 0
    settled = dict(c.execute('SELECT id, family FROM jobs WHERE family IS NOT NULL').fetchall())

    def root(jid):
        seen = []
        while jid in new:
            if jid in seen:
                return min(seen)
            seen.append(jid)
            made_from = links(new[jid])
            above = next((link for link in made_from if link in new or link in settled), None)
            if above is None:
                return new[jid].get('base_key') or next(iter(made_from), jid)  # A picture that is gone still ties what was made from it.
            jid = above
        return settled[jid]
    c.executemany('UPDATE jobs SET family=? WHERE id=?', [(root(jid), jid) for jid in new])
    return len(new)


def gather_added(db, folder, stop=lambda: False):
    """Older rows kept no key of the picture that somebody added. The stored copies tell which ones started from the same file.

    It reads every such copy once, so it runs beside the work. A row that got its name is not read again."""
    with db() as c:
        rows = c.execute("SELECT id, reference FROM jobs WHERE family=id AND reference<>''").fetchall()
    changed = 0
    for jid, name in rows:
        if stop():
            break
        try:
            key = key_of((folder / name).read_bytes())
        except OSError:
            continue
        with db() as c:
            changed += c.execute('UPDATE jobs SET family=? WHERE family=?', (key, jid)).rowcount
    return changed


def sizes(c):
    """{family: how many} for every group of two or more. What is in the trash or in a folder does not count, see noctq_folders.py."""
    return dict(c.execute('SELECT family, COUNT(*) FROM jobs INDEXED BY jobs_places WHERE archived_at IS NULL AND folder IS NULL AND family IS NOT NULL GROUP BY family HAVING COUNT(*) > 1').fetchall())
