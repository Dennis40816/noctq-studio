"""Folders of one's own: a picture that is put into one leaves the finished ones and is found there.

A folder is only a name in the history. Every row says which folder it is in, and no file is moved or gets another name. An older
release does not know that column, so it shows all pictures among the finished ones again, and the folders are back with the next one.

A folder that was deleted stays in its table, and its pictures remember it, until the next start. So a person can take that back.
"""
import asyncio
import uuid

from aiohttp import web

UNNAMED = '新資料夾'
AT_A_TIME = 500  # pictures that one answer adds to the lists of a page. The page asks for more.
LIVE = 'SELECT id FROM folders WHERE deleted_at IS NULL'
MADE = 'CREATE TABLE IF NOT EXISTS folders(id TEXT PRIMARY KEY, name TEXT, created TEXT, used TEXT, deleted_at TEXT)'
COLUMNS = (('folder', 'TEXT'), ('folder_was', 'TEXT'))  # of the table of jobs
GONE = '這個資料夾已經不在了，圖都在「成品」。'


class Gone(LookupError):
    """Somebody deleted the folder meanwhile."""


def let_go(c):
    """A picture of a folder that is not there is one of the finished ones."""
    c.execute(f'UPDATE jobs SET folder=NULL WHERE folder IS NOT NULL AND folder NOT IN ({LIVE})')


def prepare(c):
    """At the start, when the table of jobs has its columns."""
    c.execute(MADE)
    c.execute('CREATE INDEX IF NOT EXISTS jobs_folder ON jobs(folder, created DESC, id DESC) WHERE archived_at IS NULL')
    c.execute('CREATE INDEX IF NOT EXISTS jobs_places ON jobs(family, folder, status) WHERE archived_at IS NULL')
    c.execute('DELETE FROM folders WHERE deleted_at IS NOT NULL')
    c.execute('UPDATE jobs SET folder_was=NULL WHERE folder_was IS NOT NULL')
    let_go(c)


def bring_back(c):
    """The folders of a backup, which is attached as old. The rows of the jobs are there already. Returns how many folders came.

    One that was gone takes its pictures back, when they are among the finished ones now. What lies in another folder stays there."""
    tables, came = {row[0] for row in c.execute("SELECT name FROM old.sqlite_master WHERE type='table'")}, 0
    c.execute(MADE)
    if 'folders' in tables:
        gone = [fid for fid, in c.execute(f'SELECT id FROM old.folders WHERE deleted_at IS NULL AND id NOT IN ({LIVE.replace("FROM folders", "FROM main.folders")})')]
        c.execute('DELETE FROM main.folders WHERE deleted_at IS NOT NULL AND id IN (SELECT id FROM old.folders WHERE deleted_at IS NULL)')
        came = c.execute('INSERT OR IGNORE INTO main.folders(id, name, created, used) SELECT id, name, created, used FROM old.folders WHERE deleted_at IS NULL').rowcount
        if 'folder' in {row[1] for row in c.execute('PRAGMA old.table_info(jobs)')}:
            c.executemany('UPDATE main.jobs SET folder=? WHERE folder IS NULL AND id IN (SELECT id FROM old.jobs WHERE folder=?)', [(fid, fid) for fid in gone])
    let_go(c)
    return came


def listed(c, is_there):
    """Every folder, the one that got something last first. is_there(row) tells whether the picture of a row can be seen."""
    held = {place: (rows, done) for place, rows, done in c.execute(
        "SELECT folder, COUNT(*), SUM(status='done') FROM jobs WHERE archived_at IS NULL AND folder IS NOT NULL GROUP BY folder")}
    out = []
    for fid, name in c.execute('SELECT id, name FROM folders WHERE deleted_at IS NULL ORDER BY used DESC, id').fetchall():
        newest = c.execute("SELECT * FROM jobs WHERE folder=? AND archived_at IS NULL AND status='done' ORDER BY created DESC, id DESC LIMIT 5", (fid,))
        rows, done = held.get(fid, (0, 0))
        out.append({'id': fid, 'name': name, 'count': done, 'rows': rows, 'cover': next((r['id'] for r in newest if is_there(r)), None)})
    return out


def spread(c):
    """{group: {folder: how many}} for every group that is at two places or more. '' stands for the finished ones."""
    found = {}
    for group, place, n in c.execute("SELECT family, folder, COUNT(*) FROM jobs WHERE archived_at IS NULL AND family IN (SELECT family FROM jobs WHERE archived_at IS NULL "
                                     "GROUP BY family HAVING MIN(IFNULL(folder,''))<>MAX(IFNULL(folder,''))) GROUP BY family, folder"):
        found.setdefault(group, {})[place or ''] = n
    return found


def groups(c, folder):
    """{group: how many} for every group of two or more in this folder."""
    return dict(c.execute('SELECT family, COUNT(*) FROM jobs WHERE archived_at IS NULL AND folder=? GROUP BY family HAVING COUNT(*)>1', (folder,)).fetchall())


def groups_of(c, rows):
    """{folder: {group: how many}} for the groups of these rows alone."""
    found = {}
    for place, group in {(r['folder'], r['family']) for r in rows if r['folder']}:
        found.setdefault(place, {})[group] = c.execute('SELECT COUNT(*) FROM jobs WHERE archived_at IS NULL AND family=? AND folder=?', (group, place)).fetchone()[0]
    return found


def lacking(c, have, folder, upto):
    """The rows of one list that a page does not have, and whether these are all of them. folder: None for the finished ones.

    upto: (created, id) of the last row that the page has loaded, or None when it went on to the end."""
    ids = [jid for jid, in c.execute(f"SELECT id FROM jobs WHERE archived_at IS NULL AND folder IS ? {'AND (created, id) >= (?, ?)' if upto else ''} ORDER BY created DESC, id DESC",
                                     (folder, *(upto or ()))) if jid not in have]
    return [c.execute('SELECT * FROM jobs WHERE id=?', (jid,)).fetchone() for jid in ids[:AT_A_TIME]], len(ids) <= AT_A_TIME


def called(c, name):
    """What a person typed, on one line. Without a name it gets the next free one."""
    name = ' '.join(name.split())
    if name:
        return name
    taken, n = {row[0] for row in c.execute('SELECT name FROM folders WHERE deleted_at IS NULL')}, 1
    while (name := UNNAMED + (f' {n}' if n > 1 else '')) in taken:
        n += 1
    return name


def move(c, places):
    """places: {job: folder or None}. Returns {job: where it was} for those that went somewhere else."""
    live, moved = {row[0] for row in c.execute(LIVE)}, {}
    for jid, place in places.items():
        place = place if place in live else None
        row = c.execute('SELECT folder FROM jobs WHERE id=?', (jid,)).fetchone()
        if row and row[0] != place:
            c.execute('UPDATE jobs SET folder=? WHERE id=?', (place, jid))  # A folder that was deleted still remembers it, see undelete().
            moved[jid] = row[0]
    return moved


def move_into(c, ids, folder, now):
    if folder is not None and not c.execute('UPDATE folders SET used=? WHERE id=? AND deleted_at IS NULL', (now, folder)).rowcount:
        raise Gone
    return move(c, dict.fromkeys(ids, folder))


def empty(c, folder):
    return not c.execute('SELECT 1 FROM jobs WHERE folder=? LIMIT 1', (folder,)).fetchone()


def delete(c, folder, now):
    """Its pictures go back among the finished ones. Returns how many of them can be seen there."""
    if not c.execute('UPDATE folders SET deleted_at=? WHERE id=? AND deleted_at IS NULL', (now, folder)).rowcount:
        raise Gone
    seen = c.execute("SELECT COUNT(*) FROM jobs WHERE folder=? AND archived_at IS NULL AND status='done'", (folder,)).fetchone()[0]
    c.execute('UPDATE jobs SET folder=NULL, folder_was=folder WHERE folder=?', (folder,))
    return seen


def undelete(c, folder):
    """A picture that went into another folder meanwhile stays there."""
    if not c.execute('UPDATE folders SET deleted_at=NULL WHERE id=?', (folder,)).rowcount:
        raise Gone
    c.execute('UPDATE jobs SET folder=IFNULL(folder, folder_was), folder_was=NULL WHERE folder_was=?', (folder,))


def mount_folders(app, board):
    """Every answer says enough to take the change back."""
    def jobs(b, key='ids'):
        ids = b[key]
        if not isinstance(ids, (list, dict)) or not all(isinstance(jid, str) for jid in ids):
            raise TypeError
        return ids

    def name_of(b):
        if not isinstance(b.get('name') or '', str):
            raise TypeError
        return b.get('name') or ''

    def create(c, b):
        fid, now = uuid.uuid4().hex, board.stamp()
        name = called(c, name_of(b))
        c.execute('INSERT INTO folders(id, name, created, used) VALUES (?,?,?,?)', (fid, name, now, now))
        return {'id': fid, 'name': name, 'moved': move_into(c, jobs(b), fid, now) if b.get('ids') else {}}

    def rename(c, b):
        name = ' '.join(name_of(b).split())
        found = c.execute(f'SELECT name FROM folders WHERE id=? AND id IN ({LIVE})', (b['id'],)).fetchone()
        if not found:
            raise Gone
        if name:
            c.execute('UPDATE folders SET name=? WHERE id=?', (name, b['id']))
        return {'id': b['id'], 'name': name or found[0], 'was': found[0]}

    def put(c, b):
        """ids and to: these go into one folder, or among the finished ones. places: each one goes back to where it was.

        unless_empty: a folder that was only made for them goes with them."""
        if 'places' not in b:
            return {'moved': move_into(c, jobs(b), b.get('to') or None, board.stamp())}
        moved, made = move(c, jobs(b, 'places')), b.get('unless_empty')
        if made and empty(c, made):  # One that somebody has deleted meanwhile only looks empty, and may still come back.
            c.execute('DELETE FROM folders WHERE id=? AND deleted_at IS NULL', (made,))
        return {'moved': moved}

    def throw_away(c, b):
        if b.get('back') is True:
            undelete(c, b['id'])
            return {'id': b['id']}
        return {'id': b['id'], 'changed': delete(c, b['id'], board.stamp())}

    def where(c, b):
        """What a page has missed when something went somewhere else. ids: every picture that it knows. lists: how far it has loaded each list, see lacking().

        places: {job: its folder or None}. One that is in the trash or gone is not in it. groups: how many of theirs lie together, as in the listing."""
        rows = [r for jid in jobs(b) if (r := c.execute('SELECT id, folder, family FROM jobs WHERE id=? AND archived_at IS NULL', (jid,)).fetchone())]
        found, lists = {r['id']: r['folder'] for r in rows}, []
        for one in b.get('lists') or ():
            created, last = one.get('upto') or (None, None)
            new, whole = lacking(c, set(b['ids']), one.get('folder'), last and (created, last))
            rows += new
            lists.append({'jobs': [board.state(dict(r)) for r in new], 'whole': whole})
        return {'places': found, 'groups': groups_of(c, rows), 'lists': lists}

    def answers(work, writes=True):
        async def answer(req):
            def act(b):
                with board.db() as c:
                    c.execute('BEGIN IMMEDIATE' if writes else 'BEGIN')  # All that one answer says is of the same moment.
                    return work(c, b)
            try:
                out = await asyncio.to_thread(act, await board.body(req))
            except Gone:
                return board.error(404, GONE)
            except (ValueError, TypeError, KeyError, AttributeError):
                return board.error(400, '無法辨識資料夾的操作。')
            if writes:
                board.placed()
            return board.reply(out)
        return answer

    app.add_routes([web.post('/api/folders', answers(create)), web.post('/api/folders/name', answers(rename)), web.post('/api/folders/move', answers(put)),
                    web.post('/api/folders/delete', answers(throw_away)), web.post('/api/folders/where', answers(where, writes=False))])
