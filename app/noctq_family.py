"""Which pictures belong together: one picture, everything that was made from it, and everything that was made from that.

Every row of the history names its family in a column of its own. So a group stays whole when one of its pictures is deleted for
good, and its size is known without reading its rows. A family has the id of its first picture as its name. When the first one is a
picture that somebody added, the name is the key of that file, and every edit of the same file belongs to it.
"""
import hashlib
import json
import os

# The first try of a repeat, the picture that was drawn once more, and the base picture.
# A picture that only helped with a change (options.helpers) is no link. One photo of a dress would tie half of the library together.
LINKS = ('redraw_of', 'again_of', 'previous')
# New pictures that were drawn at once are one group: they are one sentence, see noctq_brothers.py. The page gives a group one tile that
# shows up to four of its pictures. At the first start, join() brings the older ones together. NOCTQ_TOGETHER=0 is the earlier behaviour,
# which the tests of the upgrade start from.
TOGETHER = os.environ.get('NOCTQ_TOGETHER') != '0'


def key_of(data):
    return hashlib.sha256(data).hexdigest()[:32]


def links(opts):
    return [opts[k] for k in LINKS if isinstance(opts.get(k), str)]


def family_of(c, jid, opts, batch=None):
    """The family of a new row. The caller holds the write lock, or the row it comes from could change its family meanwhile.

    batch: from the column of the row. The others of its sentence know the group too, also when what they were made from is gone."""
    made_from = links(opts)
    for link in made_from:
        row = c.execute('SELECT family FROM jobs WHERE id=?', (link,)).fetchone()
        if row:
            return row[0] or link
    if batch and (TOGETHER or made_from):
        row = c.execute('SELECT family FROM jobs WHERE batch=? AND family IS NOT NULL ORDER BY nth LIMIT 1', (batch,)).fetchone()
        if row:
            return row[0]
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


def join(c, pairs):
    """Make one family of all that share a batch. pairs: (family, batch) of the rows. The one whose first picture is the oldest gives its name.

    What was made from such a picture comes along, because it has the same family."""
    above = {}

    def top(group):
        while group in above:
            group = above[group]
        return group
    first, sets = {}, {}
    for group, batch in pairs:
        if batch in first and top(group) != top(first[batch]):
            above[top(group)] = top(first[batch])
        first.setdefault(batch, group)
    for group in {group for group, _ in pairs}:
        sets.setdefault(top(group), []).append(group)
    for groups in sets.values():
        if len(groups) > 1:
            began = {g: c.execute('SELECT MIN(created) FROM jobs WHERE family=?', (g,)).fetchone()[0] or '' for g in groups}
            home = min(groups, key=lambda g: (began[g], g))
            c.executemany('UPDATE jobs SET family=? WHERE family=?', [(home, g) for g in groups if g != home])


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


def covers(c, tiles):
    """{'family/folder': rows} for the tiles that show more than one picture: the newest four that are drawn there.

    tiles: (family, folder) of the rows that a page is given. The folder is None for the finished ones."""
    out = {}
    for group, folder in set(tiles):  # By itself SQLite takes the index of the folders and walks through all finished pictures for every group.
        rows = c.execute("SELECT * FROM jobs INDEXED BY jobs_places WHERE family=? AND folder IS ? AND archived_at IS NULL AND status='done' ORDER BY created DESC, id DESC LIMIT 4",
                         (group, folder)).fetchall()
        if len(rows) > 1:
            out[f'{group}/{folder or ""}'] = rows
    return out
