"""The password for private backups, and the files that open only with it.

Windows keeps the password for this account alone (DPAPI). A file is locked in this process with the AES of Windows (CNG), because
tar.exe takes a password only on its command line, where every program of this account can read it. What comes out is an ordinary
zip with AES-256 (WinZip AE-2), which 7-Zip and the tar.exe of Windows open on any computer.
"""
import contextlib
import ctypes
import hashlib
import hmac
import io
import os
import secrets
import struct
import time
import zipfile

INNER = 'content.zip'  # Names in a zip can be read without the password, so there is only this one.
PART = 1 << 20
SALT, CHECK, SEAL = 16, 2, 10  # Bytes before and after the data, as the format wants them.
ROUNDS = 1000  # Of the format too, as is SHA-1 below: with others no program could open the file. This is little, so only a long password is a good one.
METHOD = struct.pack('<HHH2sBH', 0x9901, 7, 2, b'AE', 3, 0)  # AE-2, 256 bits, and the content is stored as it is.
BIG = 0xFFFFFFFF


def available():
    """Why nothing can be locked on this computer, or ''."""
    return '' if os.name == 'nt' else '只有 Windows 能加密。'


class _Stream:
    """AES-256 in counter mode, with the counter of the format. Turns a part into its locked form, and back."""

    def __init__(self, key):
        self.crypt, self.aes, self.key, self.block = ctypes.WinDLL('bcrypt'), ctypes.c_void_p(), ctypes.c_void_p(), 1
        mode = 'ChainingModeECB'  # Each counter by itself, which is what makes it counter mode.
        self.crypt.BCryptOpenAlgorithmProvider.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_uint32]
        self.crypt.BCryptSetProperty.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32]
        self.crypt.BCryptGenerateSymmetricKey.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_char_p, ctypes.c_uint32, ctypes.c_uint32]
        self.crypt.BCryptEncrypt.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32]
        self.crypt.BCryptDestroyKey.argtypes, self.crypt.BCryptCloseAlgorithmProvider.argtypes = [ctypes.c_void_p], [ctypes.c_void_p, ctypes.c_uint32]
        if (self.crypt.BCryptOpenAlgorithmProvider(ctypes.byref(self.aes), 'AES', None, 0) or self.crypt.BCryptSetProperty(self.aes, 'ChainingMode', mode, 2 * len(mode) + 2, 0)
                or self.crypt.BCryptGenerateSymmetricKey(self.aes, ctypes.byref(self.key), None, 0, key, len(key), 0)):
            raise OSError('Windows 沒辦法加密')

    def turn(self, part):
        """Every part but the last one has whole blocks."""
        import numpy
        count = -(-len(part) // 16)
        counters = numpy.zeros((count, 2), '<u8')
        counters[:, 0] = numpy.arange(self.block, self.block + count, dtype='<u8')
        self.block += count
        stream, size = numpy.empty(count * 16, 'u1'), ctypes.c_uint32()
        if self.crypt.BCryptEncrypt(self.key, counters.ctypes.data, stream.size, None, None, 0, stream.ctypes.data, stream.size, ctypes.byref(size), 0) or size.value != stream.size:
            raise OSError('Windows 沒辦法加密')
        return (numpy.frombuffer(part, 'u1') ^ stream[:len(part)]).tobytes()

    def close(self):
        self.crypt.BCryptDestroyKey(self.key)
        self.crypt.BCryptCloseAlgorithmProvider(self.aes, 0)


def _keys(password, salt):
    made = hashlib.pbkdf2_hmac('sha1', password.encode(), salt, ROUNDS, 66)
    return made[:32], made[32:64], made[64:]


def _parts(file, left):
    while left:
        part = file.read(min(PART, left))
        if not part:
            raise OSError('檔案不完整')
        left -= len(part)
        yield part


def lock(source, goal, password):
    """Write this file as INNER into a new zip that opens only with the password."""
    size, salt, now = source.stat().st_size, secrets.token_bytes(SALT), time.localtime()
    whole = SALT + CHECK + size + SEAL
    key, sign, check = _keys(password, salt)
    when = struct.pack('<HH', now.tm_hour << 11 | now.tm_min << 5 | now.tm_sec // 2, max(now.tm_year - 1980, 0) << 9 | now.tm_mon << 5 | now.tm_mday)
    large = whole >= BIG
    extra = (struct.pack('<HHQQ', 1, 16, size, whole) if large else b'') + METHOD
    about = struct.pack('<HHH', 51, 1, 99) + when + struct.pack('<III', 0, *((BIG, BIG) if large else (whole, size))) + struct.pack('<HH', len(INNER), len(extra))
    stream, seal, good = _Stream(key), hmac.new(sign, digestmod='sha1'), False
    try:
        with source.open('rb') as a, goal.open('wb') as b:
            b.write(b'PK\3\4' + about + INNER.encode() + extra + salt + check)
            for part in _parts(a, size):
                locked = stream.turn(part)
                seal.update(locked)
                b.write(locked)
            b.write(seal.digest()[:SEAL])
            at = b.tell()
            b.write(b'PK\1\2' + struct.pack('<H', 51) + about + struct.pack('<HHHII', 0, 0, 0, 0, 0) + INNER.encode() + extra)
            end = b.tell()
            if large:
                b.write(b'PK\6\6' + struct.pack('<QHHIIQQQQ', 44, 51, 51, 0, 0, 1, 1, end - at, at) + b'PK\6\7' + struct.pack('<IQI', 0, end, 1))
            b.write(b'PK\5\6' + struct.pack('<HHHHIIH', 0, 0, 1, 1, end - at, BIG if large else at, 0))
        good = True
    finally:
        stream.close()
        if not good:
            goal.unlink(missing_ok=True)


def _begin(file, password):
    """Go to where the locked data begins. (its size, the two keys), or None when the password is wrong."""
    with zipfile.ZipFile(file) as z:
        info = z.infolist()[0]
    file.seek(info.header_offset + 26)
    file.seek(sum(struct.unpack('<HH', file.read(4))), 1)
    key, sign, check = _keys(password, file.read(SALT))
    return (info.compress_size - SALT - CHECK - SEAL, key, sign) if info.compress_type == 99 and hmac.compare_digest(file.read(CHECK), check) else None


def fits(source, password):
    """Whether this can be the password. It reads a few bytes only, and one wrong password in 65536 passes. unlock() knows for certain."""
    with source.open('rb') as a:
        return bool(_begin(a, password))


def unlock(source, goal, password):
    """Write what was locked to this path. False, and no file, when the password is wrong."""
    with source.open('rb') as a:
        if not (found := _begin(a, password)):
            return False
        size, key, sign = found
        stream, seal, good = _Stream(key), hmac.new(sign, digestmod='sha1'), False
        try:
            with goal.open('wb') as b:
                for part in _parts(a, size):
                    seal.update(part)
                    b.write(stream.turn(part))
            good = hmac.compare_digest(a.read(SEAL), seal.digest()[:SEAL])
        finally:
            stream.close()
            if not good:
                goal.unlink(missing_ok=True)
    return good


class _View(io.RawIOBase):
    def __init__(self, file, size, stream):
        self.file, self.start, self.size, self.stream, self.at = file, file.tell(), size, stream, 0

    def readable(self):
        return True

    seekable = readable

    def tell(self):
        return self.at

    def seek(self, to, whence=0):
        self.at = max(0, to + (0, self.at, self.size)[whence])
        return self.at

    def readinto(self, goal):
        first = self.at // 16  # Each block has a counter of its own, so one can begin anywhere.
        want = max(0, min(len(goal), self.size - self.at))
        self.file.seek(self.start + first * 16)
        part = self.file.read(self.at - first * 16 + want)
        self.stream.block = first + 1
        out = self.stream.turn(part)[self.at - first * 16:] if want else b''
        goal[:len(out)] = out
        self.at += len(out)
        return len(out)


@contextlib.contextmanager
def view(source, password):
    """What is locked, as a file that can be read from anywhere, or None when the password is wrong. The names in a large package are at its end,
    so nobody has to fetch all of it to see them. Nothing here notices a change that somebody made to the file. unlock() does.
    source: its path, or all of its bytes."""
    with io.BytesIO(source) if isinstance(source, bytes) else source.open('rb') as a:
        if not (found := _begin(a, password)):
            yield None
            return
        stream = _Stream(found[1])
        try:
            yield _View(a, found[0], stream)
        finally:
            stream.close()


def works(folder, password):
    """Whether this computer can lock something with this password and open it again."""
    said = secrets.token_bytes(100)
    (folder / 'plain').write_bytes(said)
    lock(folder / 'plain', folder / 'locked', password)
    return said not in (folder / 'locked').read_bytes() and unlock(folder / 'locked', folder / 'back', password) and (folder / 'back').read_bytes() == said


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
