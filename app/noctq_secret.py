"""The password for private backups, and the files that open only with it.

Windows keeps the password for this account alone (DPAPI). The tar.exe that comes with Windows writes a zip with AES-256,
which 7-Zip and the same tar.exe open on any computer.
"""
import ctypes
import os
import secrets
import subprocess
from pathlib import Path

TAR = Path(os.environ.get('SystemRoot', 'C:/Windows')) / 'System32' / 'tar.exe'
INNER = 'content.zip'  # Names in a zip can be read without the password, so there is only this one.


def available():
    """Why nothing can be locked on this computer, or ''."""
    if os.name != 'nt':
        return '只有 Windows 能加密。'
    return '' if TAR.is_file() else f'找不到 Windows 內建的 {TAR.name}，沒辦法加密。'


def _tar(password, *arguments, **how):
    """The command holds the password, so it never gets into an error, and what tar says is not passed on."""
    return subprocess.run([str(TAR), '--passphrase', password, *arguments], stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0), **how).returncode == 0


def lock(folder, goal, password):
    """Lock INNER of this folder into a new file beside it."""
    if not _tar(password, '-a', '-cf', goal, '--options', 'zip:encryption=aes256,zip:compression=store', INNER, cwd=folder):
        (folder / goal).unlink(missing_ok=True)
        raise OSError('沒辦法加密')


def unlock(source, goal, password):
    """Write what was locked to this path. False when the password is wrong."""
    with goal.open('wb') as out:
        good = _tar(password, '-xOf', source.name, INNER, cwd=source.parent, stdout=out)
    return good or bool(goal.unlink())


def works(folder, password):
    """Whether this computer can lock something with this password and open it again."""
    said = secrets.token_bytes(64)
    (folder / INNER).write_bytes(said)
    lock(folder, 'try.zip', password)
    return b'AE' in (folder / 'try.zip').read_bytes()[:200] and unlock(folder / 'try.zip', folder / 'back', password) and (folder / 'back').read_bytes() == said


class _Blob(ctypes.Structure):
    _fields_ = [('size', ctypes.c_uint32), ('data', ctypes.c_void_p)]


def _dpapi(name, data):
    crypt, kernel = ctypes.WinDLL('crypt32', use_last_error=True), ctypes.WinDLL('kernel32')
    kernel.LocalFree.argtypes, kernel.LocalFree.restype = [ctypes.c_void_p], ctypes.c_void_p
    buffer = ctypes.create_string_buffer(data, len(data))
    given, made = _Blob(len(data), ctypes.addressof(buffer)), _Blob()
    if not getattr(crypt, name)(ctypes.byref(given), None, None, None, None, 1, ctypes.byref(made)):  # 1: never ask on the screen.
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return ctypes.string_at(made.data, made.size)
    finally:
        kernel.LocalFree(made.data)


def protect(password):
    """What may be written to the disk. Only this Windows account on this computer reads it back."""
    return _dpapi('CryptProtectData', password.encode())


def revealed(path):
    """The password that was kept in this file, or ''."""
    try:
        return _dpapi('CryptUnprotectData', path.read_bytes()).decode()
    except (OSError, ValueError, AttributeError):  # Nothing is kept, or another account or computer kept it.
        return ''
