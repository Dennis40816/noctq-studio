"""What a crash, a power cut or a forced restart would lose: the picture of the moment, and what is left of its batch.

One row for the job that is drawn, in a table of its own. In the options, one more picture of the same sentence would copy it. batch: the
whole batch as the server has it in memory, or nothing. sent: a model works for this job now, or its graph is with ComfyUI. tries: how often
it was begun again after such an end. A picture that brings the computer down gets one more try and not one at every start.

An older release does not know the table and leaves it alone.
"""
import json

CHECKING = '工作台曾中斷，正在確認 ComfyUI 是否已完成這張圖。'
MORE_TRIES = 1


def prepare(c):
    c.execute('CREATE TABLE IF NOT EXISTS underway(id TEXT PRIMARY KEY, batch TEXT, sent INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0)')


def note(c, jid, batch, sent=None):
    """sent: None leaves the mark as it is."""
    c.execute('INSERT INTO underway(id, batch, sent) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET batch=excluded.batch' + (', sent=excluded.sent' if sent is not None else ''),
              (jid, json.dumps(batch, ensure_ascii=False) if batch else None, int(bool(sent))))


def over(c, jid):
    c.execute('DELETE FROM underway WHERE id=?', (jid,))


def again(c, jid, tries):
    """It stands in the line once more."""
    c.execute('UPDATE underway SET batch=NULL, sent=0, tries=? WHERE id=?', (tries, jid))


def read(c):
    """{id: {batch, sent, tries}}"""
    return {jid: {'batch': json.loads(batch) if batch else None, 'sent': bool(sent), 'tries': tries} for jid, batch, sent, tries in c.execute('SELECT id, batch, sent, tries FROM underway')}


def left_over(c):
    """The ids of finished pictures whose batch was to go on just when everything ended. Not when anything was drawn since then, perhaps by an older release."""
    return [jid for jid, in c.execute("""SELECT u.id FROM underway u CROSS JOIN jobs j WHERE j.id=u.id AND j.status='done' AND u.batch IS NOT NULL
                                      AND NOT EXISTS (SELECT 1 FROM jobs n WHERE n.created>j.created AND n.status<>'waiting')""")]


def tidy(c):
    """At the start, when everything that was cut off is known. Only what is asked about at ComfyUI, and what waits, keeps its row."""
    c.execute("DELETE FROM underway WHERE id NOT IN (SELECT id FROM jobs WHERE status='waiting' OR error=?)", (CHECKING,))
