"""Pictures of one sentence: those that were drawn at once, and every one that was drawn once more.

They are brothers. A row names them by the id of the first one (batch) and has a place of its own among them (nth, from 0). At most one
of them was chosen (picked). What was changed in a brother is a version of it and no brother: its options say below which brother it
stands (under), so that is known even when the brother is deleted for good.

These are columns, because 再來一張 copies the options, and a copied place or choice would be wrong. An older release does not know
them. It shows the same pictures, and what it draws gets its marks at the next start of this one.
"""
import json

COLUMNS = (('batch', 'TEXT'), ('nth', 'INTEGER'), ('picked', 'TEXT'))  # of the table of jobs
# Every kind of row of an older release that says for certain which other pictures were drawn from its sentence.
TOLD = ' OR '.join(f"options LIKE '%\"{key}\"%'" for key in ('staged', 'again_of', 'redraw_of'))


def read(options):
    try:
        opts = json.loads(options)
    except (TypeError, ValueError):
        return {}
    return opts if isinstance(opts, dict) else {}


def prepare(c):
    """At the start, when the table of jobs has its columns and every row its family."""
    c.execute('CREATE INDEX IF NOT EXISTS jobs_batch ON jobs(batch, nth) WHERE batch IS NOT NULL')
    mark_old(c)


# ---- one more picture
def next_place(c, batch):
    """Behind all that there are. The trash counts, so a picture that comes back from there finds its place free. So does a picture that
    is gone for good while something that was made from it is left. That would stand below the new one otherwise."""
    return c.execute("""SELECT IFNULL(MAX(place) + 1, 0) FROM (SELECT nth AS place FROM jobs WHERE batch=:batch UNION ALL
                     SELECT CASE WHEN json_valid(options) AND json_extract(options, '$.under.batch')=:batch THEN json_extract(options, '$.under.nth') END
                     FROM jobs WHERE family IN (SELECT family FROM jobs WHERE batch=:batch))""", {'batch': batch}).fetchone()[0]


def beside(c, jid):
    """(batch, nth) for one more picture of the sentence of this one. A single picture becomes the first of two."""
    row = c.execute('SELECT batch, family FROM jobs WHERE id=?', (jid,)).fetchone()
    if not row:
        return None, None
    batch, group = row
    if not batch:
        batch = jid
        c.execute('UPDATE jobs SET batch=?, nth=? WHERE id=?', (batch, next_place(c, batch), jid))
        hang(c, group)  # What was made from it before stands below a brother now.
    return batch, next_place(c, batch)


def note_under(c, opts):
    """Write into the options of a new row below which brother it stands."""
    row = c.execute('SELECT batch, nth, options FROM jobs WHERE id=?', (opts.get('previous'),)).fetchone()
    if row:  # Else its first picture is gone, and options that were copied still say it.
        opts.pop('under', None)
        if place := {'batch': row[0], 'nth': row[1]} if row[0] else read(row[2]).get('under'):
            opts['under'] = place


def hang(c, group):
    """The same for every row of a group, after one of its pictures got a brother or another place."""
    rows = {jid: (batch, nth, read(options)) for jid, batch, nth, options in c.execute('SELECT id, batch, nth, options FROM jobs WHERE family=?', (group,))}
    for jid, (_, _, opts) in rows.items():
        place, at, seen = None, opts, {jid}
        while (base := at.get('previous')) in rows and base not in seen:
            seen.add(base)
            batch, nth, at = rows[base]
            if batch:
                place = {'batch': batch, 'nth': nth}
                break
        place = place or at.get('under')
        if place and place != opts.get('under'):
            c.execute('UPDATE jobs SET options=? WHERE id=?', (json.dumps({**opts, 'under': place}, ensure_ascii=False), jid))


# ---- one place shows one picture
def take_place(c, failed, now):
    """The failed picture goes to the trash. Returns what the one that is drawn instead gets from it. A single one has a place then as well.
    One that was taken out of the line is there already. It can still be drawn as long as a change waits for it."""
    row = c.execute("""SELECT IFNULL(batch, id), IFNULL(nth, 0), picked, folder FROM jobs WHERE id=? AND status='failed' AND (archived_at IS NULL OR EXISTS
                    (SELECT 1 FROM jobs w WHERE w.status='waiting' AND CASE WHEN json_valid(w.options) THEN json_extract(w.options, '$.needs') END=jobs.id))""", (failed,)).fetchone()
    if not row:
        raise ValueError('這張已經在補畫，或已經丟掉了。')
    c.execute('UPDATE jobs SET archived_at=IFNULL(archived_at, ?), batch=?, nth=?, picked=NULL WHERE id=?', (now, row[0], row[1], failed))
    return dict(zip(('batch', 'nth', 'picked', 'folder'), row))


def give_place_back(c, jid):
    """One that was to be drawn instead was taken out of the line. The failed one stands there again. Returns its id, or None."""
    row = c.execute("""SELECT old.id FROM jobs old JOIN jobs new ON old.batch=new.batch AND old.nth=new.nth AND old.id<>new.id
                    WHERE new.id=? AND old.status='failed' AND old.archived_at IS NOT NULL ORDER BY old.archived_at DESC LIMIT 1""", (jid,)).fetchone()
    if row:
        c.execute('UPDATE jobs SET archived_at=NULL WHERE id=?', (row[0],))
    return row and row[0]


def settle(c, ids):
    """These came out of the trash or of a backup. One whose place was taken meanwhile gets the next free one, and a choice that was made meanwhile stays."""
    for jid in ids:
        c.execute('UPDATE jobs SET picked=NULL WHERE id=? AND picked IS NOT NULL AND EXISTS (SELECT 1 FROM jobs b WHERE b.batch=jobs.batch AND b.id<>jobs.id AND b.picked IS NOT NULL)', (jid,))
        row = c.execute("""SELECT batch, family FROM jobs a WHERE id=? AND batch IS NOT NULL AND EXISTS
                        (SELECT 1 FROM jobs b WHERE b.batch=a.batch AND b.nth=a.nth AND b.id<>a.id AND b.archived_at IS NULL)""", (jid,)).fetchone()
        if row:
            c.execute('UPDATE jobs SET nth=? WHERE id=?', (next_place(c, row[0]), jid))
            hang(c, row[1])


# ---- the choice
def pick(c, jid, when):
    """when: the time of the choice, or None to take it back. Returns {id: its time} of the one that had it until now, or None without such a picture."""
    row = c.execute('SELECT batch FROM jobs WHERE id=?', (jid,)).fetchone()
    if not row:
        return None
    was = {other: at for other, at in c.execute('SELECT id, picked FROM jobs WHERE picked IS NOT NULL AND (id=? OR batch=?)', (jid, when and row[0]))}
    c.executemany('UPDATE jobs SET picked=NULL WHERE id=?', [(other,) for other in was])
    c.execute('UPDATE jobs SET picked=? WHERE id=?', (when, jid))
    return was


# ---- what a page needs to show a group
def missing(c, shown):
    """The ids that belong to the tiles of these rows and are not among them, the newest first: every brother, and the newest picture that was
    made from each. A list goes by time, so the brothers of a new picture can be far behind it, or in a folder.

    shown: rows as state() in noctq_board.py gives them."""
    have, near, out = {j['id'] for j in shown}, {}, []
    for j in shown:
        near.setdefault(j['family'], set()).update(filter(None, (j.get('batch'), j.get('under', {}).get('batch'))))
    for group, wanted in near.items():
        if not wanted:
            continue
        rows = c.execute("""SELECT id, created, batch, nth, picked, archived_at, CASE WHEN json_valid(options) THEN json_extract(options, '$.under.batch') END AS above,
                         CASE WHEN json_valid(options) THEN json_extract(options, '$.under.nth') END AS above_nth FROM jobs WHERE family=? ORDER BY created, id""", (group,)).fetchall()
        seen = [r for r in rows if not r['archived_at']]
        if chosen := [r for r in seen if r['picked'] and r['batch']]:  # The row in which somebody chose last decides what the tile shows.
            wanted.add(max(chosen, key=lambda r: r['picked'])['batch'])
        upper, newest = {(r['batch'], r['nth']): (r['above'], r['above_nth']) for r in rows if r['batch']}, {}
        for r in seen:
            place, passed = (r['batch'], r['nth']) if r['batch'] else (r['above'], r['above_nth']), set()
            while place and place[0] and place not in passed:
                passed.add(place)
                newest[place] = r['id']
                place = upper.get(place)
        needed = {r['id'] for r in seen if r['batch'] in wanted} | {jid for (batch, _), jid in newest.items() if batch in wanted}
        out += [(r['created'], r['id']) for r in seen if r['id'] in needed - have]
    return [jid for _, jid in sorted(out, reverse=True)]


# ---- pictures of an older release
def mark_old(c):
    """Rows of an older release, or of a backup, have no marks yet. Only what is certain gets them. New pictures that were drawn at once by
    an older release stay single: nothing tells that they belong together, and a wrong group is worse than none."""
    known, sets = {}, {}

    def about(jid):
        if jid not in known:
            row = c.execute('SELECT id, created, batch, prompt, options FROM jobs WHERE id=?', (jid,)).fetchone()
            opts = read(row[4]) if row else {}
            known[jid] = row and {'created': row[1] or '', 'batch': row[2], 'opts': opts, 'words': opts.get('typed') or row[3]}
        return known[jid]

    def first_of(jid):
        """The name of the brothers. A picture that was drawn once more from other words begins its own."""
        passed = set()
        while jid not in passed:
            passed.add(jid)
            row, opts = known[jid], known[jid]['opts']
            if row['batch'] or opts.get('staged'):
                return row['batch'] or opts['staged']
            above = opts.get('redraw_of') or opts.get('again_of')
            if not above or not about(above) or opts.get('again_of') and known[above]['words'] != row['words']:
                return jid
            jid = above
        return min(passed)

    for jid, in c.execute(f'SELECT id FROM jobs WHERE batch IS NULL AND ({TOLD})').fetchall():
        about(jid)
        sets.setdefault(first_of(jid), set()).add(jid)
    for batch, ids in sets.items():
        if about(batch) and not known[batch]['batch']:
            ids.add(batch)
        place = next_place(c, batch)
        if len(ids) + place < 2:  # The others are gone.
            continue
        for nth, jid in enumerate(sorted(ids, key=lambda jid: (known[jid]['created'], jid)), place):
            c.execute('UPDATE jobs SET batch=?, nth=? WHERE id=?', (batch, nth, jid))
        # Several at once in a style with pictures were a family each. What was made from them comes along.
        home, *others = [group for group, in c.execute('SELECT family FROM jobs WHERE batch=? GROUP BY family ORDER BY MIN(nth)', (batch,))]
        c.executemany('UPDATE jobs SET family=? WHERE family=?', [(home, group) for group in others])
    # Their versions, and those that an older release made meanwhile.
    for group, in c.execute("""SELECT DISTINCT family FROM jobs WHERE options LIKE '%"previous": "%' AND options NOT LIKE '%"under"%'
                            AND family IN (SELECT family FROM jobs WHERE batch IS NOT NULL)""").fetchall():
        hang(c, group)
