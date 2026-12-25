"""SQLite trash operations. This module never touches media files."""
from dataclasses import dataclass
import hashlib
import json

@dataclass(frozen=True)
class TrashSnapshot:
    ids: frozenset[str]
    revision: str

    @property
    def count(self):
        return len(self.ids)

class TrashChanged(RuntimeError):
    pass

def read_trash_snapshot(connection):
    # +id sorts the few rows of the trash. With id alone SQLite would walk through the whole history, because its index has that order already.
    rows=[(job_id, archived_at) for job_id, archived_at in connection.execute(
        "SELECT id, archived_at FROM jobs WHERE archived_at IS NOT NULL AND status IN ('done','failed') ORDER BY +id"
    )]
    revision=hashlib.sha256(json.dumps(rows,separators=(',',':')).encode()).hexdigest()
    return TrashSnapshot(frozenset(job_id for job_id,_ in rows),revision)

def purge_trash(connection, expected_revision, ids=None, *, before_delete=None):
    """Caller owns commit/rollback. Lock before checking the saved snapshot."""
    connection.execute('BEGIN IMMEDIATE')
    snapshot=read_trash_snapshot(connection)
    if snapshot.revision!=expected_revision:
        raise TrashChanged()
    targets=snapshot.ids if ids is None else set(ids)
    if not targets.issubset(snapshot.ids):
        raise TrashChanged()
    if before_delete is not None:
        before_delete(connection,targets)
    cursor=connection.executemany(
        "DELETE FROM jobs WHERE id=? AND archived_at IS NOT NULL AND status IN ('done','failed')",
        ((job_id,) for job_id in targets),
    )
    return cursor.rowcount
