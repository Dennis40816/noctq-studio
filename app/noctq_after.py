"""A change that was written while its picture is still drawn.

It waits in the line, and its options name the picture that it needs (needs). It gets its own copy of that picture as soon as it is there,
and is a job like any other from then on. When the picture fails, nothing is lost: the change stays in the line and says so, and what stands
behind it passes. A person then has the picture drawn anew at its place, or lets the change begin with the picture before that one.

When the picture that it needs is deleted for good, the options keep how to begin with the one before (before), see keep_ways().
"""
import json

from noctq_brothers import hang, read, stands_for

FAILED = '前一張沒有畫好，等你決定。'
NEEDS = "CASE WHEN json_valid(options) THEN json_extract(options, '$.needs') END"


def expected(row):
    """Whether a change can wait for this picture. One that failed counts: a person may have written the words before it did."""
    return bool(row) and (row['status'] in ('waiting', 'queued', 'running') or row['status'] == 'failed' and not row['archived_at'])


def standing(c, line, coming=()):
    """{id: (how it stands, what a person can do)} for the jobs of the line that need a picture. ready: it is there. soon: it is drawn, or
    waits itself. stuck: it failed, was taken out of the line or is gone, or it is stuck itself. Only the job right behind a failed one has
    ways out, see ways(). coming: what ComfyUI may still hold after a restart."""
    needs, found = {job['id']: job['needs'] for job in line if job.get('needs')}, {}

    def look(jid):
        if jid not in found:
            found[jid] = 'stuck'  # Two that need one another would never start.
            need = needs[jid]
            row = c.execute('SELECT status FROM jobs WHERE id=?', (need,)).fetchone()
            status = row and row[0]
            if status == 'done':
                found[jid] = 'ready'
            elif status in ('queued', 'running') or need in coming or status == 'waiting' and (need not in needs or look(need) != 'stuck'):
                found[jid] = 'soon'
        return found[jid]
    return {jid: (look(jid), ways(c, jid, need) if look(jid) == 'stuck' and found.get(need) != 'stuck' else []) for jid, need in needs.items()}


def ways(c, jid, need):
    """What a person can do when this picture failed. again: draw it anew at its place. before: begin with the picture that it began with."""
    row = c.execute('SELECT status FROM jobs WHERE id=?', (need,)).fetchone()
    return [way for way, there in (('again', row and row[0] == 'failed'), ('before', earlier(c, jid, need))) if there]


# ---- the picture before that one
def start_of(c, jid):
    """With what this job begins: its own copy of a picture (reference), or the picture that it waits for itself (needs). None for a new picture, and when all of that is gone."""
    row = c.execute('SELECT reference, options FROM jobs WHERE id=?', (jid,)).fetchone()
    opts = read(row[1]) if row else {}
    need = opts.get('needs')
    if row and (row[0] or need and c.execute('SELECT 1 FROM jobs WHERE id=?', (need,)).fetchone()):
        return {**{k: opts[k] for k in ('previous', 'base_seeds', 'under') if k in opts}, **({'reference': row[0]} if row[0] else {'needs': need})}
    return opts.get('before')


def earlier(c, jid, need):
    """The same for what this change needs, also when that is gone for good."""
    if c.execute('SELECT 1 FROM jobs WHERE id=?', (need,)).fetchone():
        return start_of(c, need)
    return read((c.execute('SELECT options FROM jobs WHERE id=?', (jid,)).fetchone() or [None])[0]).get('before')


def keep_ways(c, gone):
    """These pictures are about to be deleted for good. What needs one of them keeps how to begin with the one before. The copy of a picture that somebody added or changed stays as a file."""
    gone = set(gone)
    for jid, options in c.execute("SELECT id, options FROM jobs WHERE instr(options, '\"needs\"')").fetchall():
        opts = read(options)
        before = start_of(c, opts['needs']) if opts.get('needs') in gone else opts.get('before')
        while before and before.get('needs') in gone:
            before = start_of(c, before['needs'])
        if jid not in gone and before != opts.pop('before', None):
            c.execute('UPDATE jobs SET options=? WHERE id=?', (json.dumps({**opts, **({'before': before} if before else {})}, ensure_ascii=False), jid))


# ---- the picture is drawn by another job
def aim(c, opts):
    """For the options of a new job: the picture that it needs may have been drawn anew since the person chose it."""
    if opts.get('needs') and (now := stands_for(c, opts['needs'])) != opts['needs']:
        opts.update(needs=now, previous=now)


def move(c, old, new):
    """Everything that needs the old picture needs the new one from now on. Also what was taken out of the line: it can come back, and others may wait for it."""
    groups = set()
    for jid, options, group in c.execute(f'SELECT id, options, family FROM jobs WHERE instr(options, ?) AND {NEEDS}=?', (old, old)).fetchall():
        opts = {**json.loads(options), 'needs': new, 'previous': new}
        opts.pop('before', None)
        c.execute('UPDATE jobs SET options=? WHERE id=?', (json.dumps(opts, ensure_ascii=False), jid))
        groups.add(group)
    for group in groups:
        hang(c, group)  # What was made from those stands below the new one as well.
