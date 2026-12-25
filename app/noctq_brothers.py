"""Pictures of one sentence: those that were drawn at once, and every one that was drawn once more.

They are brothers. A row names them by the id of the first one (batch) and has a place of its own among them (nth, from 0). At most one
of them was chosen (picked). What was changed in a brother is a version of it and no brother: its options say below which brother it
stands (under: batch, nth and the id of that brother), so that is known even when the brother is deleted for good.

These are columns, because 再來一張 copies the options, and a copied place or choice would be wrong. An older release does not know
them. It shows the same pictures, and what it draws gets its marks at the next start of this one.
"""
import json

import noctq_family as family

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
    # An older release brings a picture back from the trash without a look at its place. The finished one keeps it, or the newest.
    for batch, nth in c.execute('SELECT batch, nth FROM jobs WHERE batch IS NOT NULL AND archived_at IS NULL GROUP BY batch, nth HAVING COUNT(*)>1').fetchall():
        _, *others = c.execute("SELECT id FROM jobs WHERE batch=? AND nth=? AND archived_at IS NULL ORDER BY status='done' DESC, created DESC, id DESC", (batch, nth)).fetchall()
        for jid, in others:
            own_place(c, jid)


# ---- one more picture
def made_below(c, batch='"under"'):
    """{batch: [(place, id of the brother)]} for everything that was made from one of these pictures, also when that one is gone for good. Without a name for all of them."""
    found = {}
    for options, in c.execute('SELECT options FROM jobs WHERE instr(options, ?)', (batch,)):
        if under := read(options).get('under'):
            found.setdefault(under['batch'], []).append((under['nth'], under.get('id')))
    return found


def next_place(c, batch, below=None):
    """Behind all that there are. The trash counts, so a picture that comes back from there finds its place free. So does a picture that
    is gone for good while something that was made from it is left. That would stand below the new one otherwise."""
    last = c.execute('SELECT MAX(nth) FROM jobs WHERE batch=?', (batch,)).fetchone()[0]
    return max([-1 if last is None else last, *(nth for nth, _ in (made_below(c, batch) if below is None else below).get(batch, ()))]) + 1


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


def note_under(c, opts, batch=None):
    """Write into the options of a new row below which brother it stands. batch: its own brothers, which were made from the same picture."""
    row = c.execute('SELECT batch, nth, options FROM jobs WHERE id=?', (opts.get('previous'),)).fetchone()
    if row:
        place = {'batch': row[0], 'nth': row[1], 'id': opts['previous']} if row[0] else read(row[2]).get('under')
    else:  # That picture is gone. Its brothers know the place, and options that were copied still say it.
        same = (o for o in (read(options) for options, in c.execute('SELECT options FROM jobs WHERE batch=?', (batch,))) if o.get('previous') == opts.get('previous'))
        place = next(same, opts).get('under')
    opts.pop('under', None)
    if place:
        opts['under'] = place


def still_under(c, jid, opts):
    """The options that a running job has in memory, as text for its row. Below which brother it stands comes from the row, because hang() may have changed that meanwhile."""
    row = c.execute('SELECT options FROM jobs WHERE id=?', (jid,)).fetchone()
    opts.pop('under', None)
    if row and (under := read(row[0]).get('under')):
        opts['under'] = under
    return json.dumps(opts, ensure_ascii=False)


def hang(c, group):
    """The same for every row of a group, after one of its pictures got a brother or another place."""
    rows = {jid: (batch, nth, read(options)) for jid, batch, nth, options in c.execute('SELECT id, batch, nth, options FROM jobs WHERE family=?', (group,))}
    for jid, (_, _, opts) in rows.items():
        brother, at, seen = None, opts, {jid}
        while (base := at.get('previous')) in rows and base not in seen:
            seen.add(base)
            if rows[base][0]:
                brother = base
                break
            at = rows[base][2]
        place = at.get('under')
        brother = brother or (place or {}).get('id')
        if brother in rows and rows[brother][0]:
            place = {'batch': rows[brother][0], 'nth': rows[brother][1], 'id': brother}
        if place and place != opts.get('under'):
            c.execute('UPDATE jobs SET options=? WHERE id=?', (json.dumps({**opts, 'under': place}, ensure_ascii=False), jid))


# ---- one place shows one picture
def seen_at(c, batch, nth, but):
    """Whether another picture than this one can be seen at that place."""
    return bool(c.execute('SELECT 1 FROM jobs WHERE batch=? AND nth=? AND id<>? AND archived_at IS NULL', (batch, nth, but)).fetchone())


def below_another(below, batch, nth, jid):
    """Whether something stands at that place that was made from another picture than this one."""
    return any(place == nth and brother not in (None, jid) for place, brother in below.get(batch, ()))


def own_place(c, jid, below=None):
    """When somebody else got the place of this picture, it moves to the next free one, and what was made from it goes along. A place also
    belongs to a picture that is gone for good, as long as something that was made from it is left. Returns whether it moved."""
    batch, nth, group = c.execute('SELECT batch, nth, family FROM jobs WHERE id=?', (jid,)).fetchone() or (None,) * 3
    if not batch or not (seen_at(c, batch, nth, jid) or below_another(made_below(c, batch) if below is None else below, batch, nth, jid)):
        return False
    c.execute('UPDATE jobs SET nth=? WHERE id=?', (next_place(c, batch), jid))
    hang(c, group)
    return True


def take_place(c, failed, now):
    """The failed picture goes to the trash. Returns what the one that is drawn instead gets from it. A single one has a place then as well.
    One that was taken out of the line is there already. It can still be drawn as long as a change waits for it."""
    row = c.execute("""SELECT IFNULL(batch, id), IFNULL(nth, 0), picked, folder, folder_was FROM jobs WHERE id=? AND status='failed' AND (archived_at IS NULL OR EXISTS
                    (SELECT 1 FROM jobs w WHERE w.status='waiting' AND CASE WHEN json_valid(w.options) THEN json_extract(w.options, '$.needs') END=jobs.id))""", (failed,)).fetchone()
    if not row:
        raise ValueError('這張已經在補畫，或已經丟掉了。')
    c.execute('UPDATE jobs SET archived_at=IFNULL(archived_at, ?), batch=?, nth=?, picked=NULL WHERE id=?', (now, row[0], row[1], failed))
    place = dict(zip(('batch', 'nth', 'picked', 'folder', 'folder_was'), row))
    return {**place, 'nth': next_place(c, row[0])} if seen_at(c, row[0], row[1], failed) else place


def stands_for(c, jid):
    """The picture that is meant by this one: itself, or the one that is drawn instead of it since it failed."""
    row = c.execute("""SELECT new.id FROM jobs old JOIN jobs new ON new.batch=old.batch AND new.nth=old.nth AND new.id<>old.id AND new.archived_at IS NULL
                    WHERE old.id=? AND old.status='failed' AND old.archived_at IS NOT NULL""", (jid,)).fetchone()
    return row[0] if row else jid


def give_place_back(c, jid):
    """One that was to be drawn instead was taken out of the line. The failed one stands there again. Returns its id, or None."""
    row = c.execute("""SELECT old.id FROM jobs old JOIN jobs new ON old.batch=new.batch AND old.nth=new.nth AND old.id<>new.id
                    WHERE new.id=? AND old.status='failed' AND old.archived_at IS NOT NULL ORDER BY old.archived_at DESC LIMIT 1""", (jid,)).fetchone()
    if row:
        c.execute('UPDATE jobs SET archived_at=NULL WHERE id=?', (row[0],))
    return row and row[0]


def settle(c, ids):
    """These came out of the trash or of a backup. One whose place was taken meanwhile gets the next free one, and a choice that was made meanwhile stays."""
    below = None
    for jid in ids:
        c.execute('UPDATE jobs SET picked=NULL WHERE id=? AND picked IS NOT NULL AND EXISTS (SELECT 1 FROM jobs b WHERE b.batch=jobs.batch AND b.id<>jobs.id AND b.picked IS NOT NULL)', (jid,))
        below = made_below(c) if below is None else below  # Read once for all of them.
        if own_place(c, jid, below):
            below = None


def came_back(c, ids):
    """The rows of a backup. They say where everything stood then."""
    mark_old(c)
    settle(c, [jid for jid in ids if c.execute('SELECT 1 FROM jobs WHERE id=? AND archived_at IS NULL', (jid,)).fetchone()])
    for group in {c.execute('SELECT family FROM jobs WHERE id=?', (jid,)).fetchone()[0] for jid in ids}:
        if c.execute('SELECT 1 FROM jobs WHERE family=? AND batch IS NOT NULL', (group,)).fetchone():
            hang(c, group)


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

    # The first one came back from a backup of a time when it had no brothers yet. They still name it.
    named = {jid for jid, in c.execute('SELECT id FROM jobs WHERE batch IS NULL AND id IN (SELECT batch FROM jobs WHERE batch IS NOT NULL)').fetchall()}
    for jid in named | {jid for jid, in c.execute(f'SELECT id FROM jobs WHERE batch IS NULL AND ({TOLD})').fetchall()}:
        about(jid)
        sets.setdefault(jid if jid in named else first_of(jid), set()).add(jid)
    below = made_below(c) if sets else {}
    for batch, ids in sets.items():
        if about(batch) and not known[batch]['batch']:
            ids.add(batch)
        free = next_place(c, batch, below)
        if len(ids) + free < 2:  # The others are gone.
            continue
        for jid in sorted(ids, key=lambda jid: (jid != batch, known[jid]['created'], jid)):
            # What was made from it still says where it stood, and the first one had the first place. Somebody else may be there by now.
            nth = 0 if jid == batch else next((place for place, brother in below.get(batch, ()) if brother == jid), free)
            if c.execute('SELECT 1 FROM jobs WHERE batch=? AND nth=?', (batch, nth)).fetchone() or below_another(below, batch, nth, jid):
                nth = free
            free = max(free, nth + 1)
            c.execute('UPDATE jobs SET batch=?, nth=? WHERE id=?', (batch, nth, jid))
    # Several at once in a style with pictures were a family each, and so are new pictures as long as the page cannot show them side by side.
    if family.TOGETHER:
        made = [(group, (read(options).get('under') or {}).get('batch')) for group, options in c.execute("SELECT family, options FROM jobs WHERE instr(options, '\"under\"')")]
        family.join(c, [*c.execute('SELECT DISTINCT family, batch FROM jobs WHERE batch IS NOT NULL'), *(pair for pair in made if pair[1])])
    # Their versions, and those that an older release made meanwhile.
    for group, in c.execute("""SELECT DISTINCT family FROM jobs WHERE options LIKE '%"previous": "%' AND options NOT LIKE '%"under"%'
                            AND family IN (SELECT family FROM jobs WHERE batch IS NOT NULL)""").fetchall():
        hang(c, group)
