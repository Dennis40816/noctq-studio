"""Which pictures belong together: one picture, everything that was made from it, and everything that was made from that.

Every row of the history names its family in a column of its own. So a group stays whole when one of its pictures is deleted for
good, and its size is known without reading its rows. A family has the id of its first picture as its name. When the first one is a
picture that somebody added, the name is the key of that file, and every edit of the same file belongs to it.

Every picture has a number in its group (number). It gets it when it joins, and keeps it: also when others go, in the trash, and in a
backup. The table numbers knows the highest one that each group ever gave, so none is given twice, whatever was deleted for good. An
older release knows neither. What it draws gets its numbers at the next start of this one.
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


COLUMNS = (('number', 'INTEGER'),)  # of the table of jobs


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
            gather(c, min(groups, key=lambda g: (began[g], g)), groups)


def gather(c, home, groups):
    """These groups are one from now on, with this name. The one that gave the most numbers keeps them. What comes to it gets new ones from number(). Returns how many rows got another name."""
    if not c.execute("SELECT 1 FROM main.sqlite_master WHERE type='table' AND name='numbers'").fetchone():  # A backup comes back into the history of an older release. The next start gives the numbers.
        return c.executemany('UPDATE jobs SET family=? WHERE family=?', [(home, g) for g in groups if g != home]).rowcount
    given = {g: last_number(c, g) for g in {home, *groups}}
    keeps = max(given, key=lambda g: (given[g], g == home, g))
    c.executemany('UPDATE jobs SET number=NULL WHERE family=? AND number IS NOT NULL', [(g,) for g in given if g != keeps])
    moved = c.executemany('UPDATE jobs SET family=? WHERE family=?', [(home, g) for g in given if g != home]).rowcount
    gave(c, home, given[keeps])
    return moved


# ---- the number of a picture in its group
def prepare(c):
    """At the start, when the table of jobs has its columns."""
    c.execute('CREATE TABLE IF NOT EXISTS numbers(family TEXT PRIMARY KEY, last INTEGER)')
    c.execute('CREATE INDEX IF NOT EXISTS jobs_number ON jobs(family, number)')


def last_number(c, group):
    """The highest number that this group ever gave, or 0."""
    return c.execute('SELECT MAX(IFNULL((SELECT last FROM numbers WHERE family=?), 0), IFNULL((SELECT MAX(number) FROM jobs WHERE family=?), 0))', (group, group)).fetchone()[0]


def gave(c, group, last):
    c.execute('INSERT INTO numbers(family, last) VALUES (?, ?) ON CONFLICT(family) DO UPDATE SET last=MAX(last, excluded.last)', (group, last))


def upcoming(c, jid):
    """The number that the next picture gets which joins the group of this one, or None when this one is gone."""
    row = c.execute('SELECT family FROM jobs WHERE id=?', (jid,)).fetchone()
    return last_number(c, row[0]) + 1 if row else None


def take_back(c, group, n):
    """A repeat that nobody asked for goes without a trace, and its row with it. So its number is free again, unless a later one was given already."""
    c.execute('UPDATE numbers SET last=last-1 WHERE family=? AND last=?', (group, n))


def number(c, group=None):
    """Every row of this group that has no number yet gets the next one. The caller holds the write lock, so two never get the same.

    Without a group: all of them, at the start and after a backup. Rows of an older release have none. They get them in the order in which
    the page showed them, so what could be seen keeps the number that it had there. What lies in a folder, where the page counted anew, comes behind, and then the trash."""
    if group is None:
        for name, n in c.execute('SELECT family, number FROM jobs WHERE number IS NOT NULL GROUP BY family, number HAVING COUNT(*) > 1').fetchall():  # An older release put two groups together.
            _, *others = c.execute('SELECT id FROM jobs WHERE family=? AND number=? ORDER BY created, id', (name, n)).fetchall()
            c.executemany('UPDATE jobs SET number=NULL WHERE id=?', others)
    for name in [group] if group else [name for name, in c.execute('SELECT DISTINCT family FROM jobs WHERE number IS NULL AND family IS NOT NULL').fetchall()]:
        rows = c.execute('SELECT id FROM jobs WHERE family=? AND number IS NULL ORDER BY archived_at IS NOT NULL, folder IS NOT NULL, created, id', (name,)).fetchall()
        last = last_number(c, name)
        c.executemany('UPDATE jobs SET number=? WHERE id=?', [(n, jid) for n, (jid,) in enumerate(rows, last + 1)])
        gave(c, name, last + len(rows))


def bring_numbers(c, new):
    """The rows of a backup, which is attached as old, are there. They have the numbers of that time. Where another picture has the same one by now, it stays with that, and number() gives the next. new: the ids that came."""
    c.executemany('UPDATE main.jobs SET number=NULL WHERE id=? AND EXISTS (SELECT 1 FROM main.jobs b WHERE b.family=jobs.family AND b.number=jobs.number AND b.id<>jobs.id)', [(jid,) for jid in new])
    if c.execute("SELECT 1 FROM old.sqlite_master WHERE type='table' AND name='numbers'").fetchone():
        for group, last in c.execute('SELECT family, last FROM old.numbers').fetchall():
            gave(c, group, last)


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
            c.execute('BEGIN IMMEDIATE')
            if moved := gather(c, key, [jid]):
                number(c, key)
                changed += moved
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
