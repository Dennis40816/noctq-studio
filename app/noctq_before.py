"""A copy of the history from before another version of the program opens it.

A new version may add to the history when it starts. Going back to the older program does not undo that. So the workbench copies the history
first, each time the program is another one than last time, however it was changed. The copies stay in the data folder of this workbench,
beside what it knows about its backups. They are no backup: when the disk breaks, they are gone too.
"""
import contextlib
import errno
import hashlib
import logging
import os
import sqlite3
import time
from pathlib import Path

APP = Path(__file__).resolve().parent
FOLDER, MARK = 'before-update', 'program.txt'
MOST = 3  # Copies that stay. What the person deleted for good is still in them, so there are few.
log = logging.getLogger('noctq-board.before')
problem = ''  # Why the last start made no copy although it should have. For the person.
which = ''  # The program that it was for, so the next one is told about once more.


def program():
    """What tells this program from another version. It needs no Git, because the folder may have come as a .zip."""
    sha = hashlib.sha256()
    for path in sorted(APP.glob('noctq_*.py')):
        sha.update(f'{path.name}\0'.encode() + hashlib.sha256(path.read_bytes()).digest())
    return sha.hexdigest()


def copies(folder):
    """The newest first."""
    return sorted(folder.glob('board-history *.sqlite3'), reverse=True)


def reason(exc):
    if isinstance(exc, OSError):
        return '磁碟空間不夠' if exc.errno == errno.ENOSPC or getattr(exc, 'winerror', 0) in (39, 112) else (exc.strerror or str(exc)).rstrip('。.')
    code = getattr(exc, 'sqlite_errorcode', 0) & 0xff  # The lower byte is the kind.
    return {sqlite3.SQLITE_FULL: '磁碟空間不夠', sqlite3.SQLITE_BUSY: '別的程式正在用歷史紀錄', sqlite3.SQLITE_CORRUPT: '歷史紀錄的檔案壞了',
            sqlite3.SQLITE_NOTADB: '歷史紀錄的檔案壞了', sqlite3.SQLITE_CANTOPEN: '打不開檔案'}.get(code, str(exc))


def keep(db, place):
    """Copy the history when the program is another one than last time. Returns the copy, or None when there is none.

    A copy that fails is told in the log and in problem, and tried again at the next start. The workbench starts all the same:
    whether that should stop it is for the person to decide."""
    global problem, which
    folder, problem = place / FOLDER, ''
    mark, half = folder / MARK, folder / 'copy.tmp'
    try:
        now = which = program()
        if mark.is_file() and mark.read_text('utf-8') == now:
            return None
        folder.mkdir(parents=True, exist_ok=True)
        goal = None
        if db.is_file():
            half.unlink(missing_ok=True)
            with contextlib.closing(sqlite3.connect(db, timeout=30)) as c, contextlib.closing(sqlite3.connect(half)) as out:
                c.backup(out)
                out.execute('PRAGMA journal_mode=DELETE')  # One file that stands for itself.
            with half.open('r+b') as file:
                os.fsync(file.fileno())
            goal = folder / f"board-history {time.strftime('%Y-%m-%d %H%M%S')}.sqlite3"
            os.replace(half, goal)
        mark.write_text(now, 'utf-8')
        for old in copies(folder)[MOST:]:
            with contextlib.suppress(OSError):  # Another program looks at it. It goes the next time.
                old.unlink()
        return goal
    except (OSError, sqlite3.Error) as exc:
        problem = reason(exc)
        log.exception('The history was not copied before this version opened it')
        with contextlib.suppress(OSError):
            half.unlink(missing_ok=True)
        return None


def warning():
    """{'id', 'text'}: a word for the page, or None. It is said once for every id."""
    return {'id': f'before {which[:12]} {problem}', 'text': f'程式換了版本，但更新前的歷史紀錄沒有存下來：{problem}。工作台照常使用，下次啟動會再試一次。'} if problem else None
