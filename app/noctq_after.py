"""A change that was written while its picture is still drawn.

It waits in the line, and its options name the picture that it needs (needs). It gets its own copy of that picture as soon as it is there,
and is a job like any other from then on. When the picture fails, nothing is lost: the change stays in the line and says so, and what stands
behind it passes. A person then has the picture drawn anew at its place, or lets the change begin with the picture before that one.
"""
import json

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
    return {jid: (look(jid), ways(c, need) if look(jid) == 'stuck' and found.get(need) != 'stuck' else []) for jid, need in needs.items()}


def ways(c, need):
    """What a person can do when this picture failed. again: draw it anew at its place. before: begin with the picture that it began with."""
    row = c.execute(f"SELECT status, reference, {NEEDS} AS needs FROM jobs WHERE id=?", (need,)).fetchone()
    return [way for way, there in (('again', row and row['status'] == 'failed'), ('before', row and (row['reference'] or row['needs']))) if there]


def move(c, old, new, note_under):
    """Every change that waits for the old picture waits for the new one from now on. Returns their ids. note_under: see noctq_brothers.py."""
    rows = c.execute(f"SELECT id, options FROM jobs WHERE status='waiting' AND {NEEDS}=?", (old,)).fetchall()
    for jid, options in rows:
        opts = {**json.loads(options), 'needs': new, 'previous': new}
        note_under(c, opts)
        c.execute('UPDATE jobs SET options=? WHERE id=?', (json.dumps(opts, ensure_ascii=False), jid))
    return [jid for jid, _ in rows]
