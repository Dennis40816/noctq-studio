"""The daily backup: what a person would miss goes to a folder on another disk or of a cloud drive, and comes back from there.

The work is done by a process of its own with low priority, so no picture and no page waits for it. It gets one job as a line on its
standard input, tells in lines how far it is, and stops when that input is closed, also because the workbench is gone.

What never changes is copied once, under its own name. What changes is kept as a dated zip when it differs from the last one. Each backup
leaves a list of its files with their SHA-256. A restore uses that list and skips files that are gone.
At its end a backup may take away what lies there once more, as the person chose. See Broom. Everything else is deleted only at their request.

With a password everything goes there locked. Without one, the history, the reference pictures, the pictures of drafts and conversations, the
finished pictures and videos and what is marked as private stay here, and the rest goes there as it is.
Many pictures share one package. A picture that is in a package already is not locked again, so every backup makes a package
of the new ones only. The list has no names of what is locked. They are in a locked file of their own, the index.
"""
import contextlib
import ctypes
import errno
import functools
import hashlib
import json
import os
import re
import shutil
import sqlite3
import stat
import struct
import sys
import threading
import time
import traceback
import uuid
import zipfile
import zlib
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # A Python with its own folder does not look beside the program.
import noctq_brothers as brothers
import noctq_secret as secret
from noctq_backup import ABOUT, AWAY, RESULTS, SHOTS, checksum, first_free, place as belongs, plain, style_of, training_parts, unpack
from noctq_config import CONFIG, VERSION
from noctq_family import name_families
from noctq_folders import bring_back
from noctq_private import STYLES, Marks, family, folders, looks, said, whose
from noctq_reference import INBOX, OUT
from noctq_setup import OPTIONAL, find_model, link
import noctq_shared as shared
from noctq_training import HOME, LORAS, RECIPES, SUFFIXES, fair, got, pictures, put, running

ROOT = Path(__file__).resolve().parents[1]
DB = CONFIG.data_dir / 'board-history.sqlite3'
PLACE = CONFIG.data_dir / 'backup'  # What this computer knows about its backups. Nothing in here is needed to bring one back.
CHOICES, BOOK, CLEARED, SEEN, WORK, PASSWORD = 'settings.json', 'stored.json', 'cleared.json', 'seen.json', 'work', 'password.bin'
OLD = ('same', 'newest', 'all')  # What to do with older files, see Broom. The first one holds until the person chooses.
# The folders in a backup, in the order in which they are filled: small and precious things first.
# The LoRA files that no style uses come last: they are the largest, and a disk that is full then lacks nothing else.
SETTINGS, MODELS, LOOKS, TRAININGS, WEIGHTS, HISTORY, REFERENCES, SHARED, PICTURES, VIDEOS, OTHERS = KINDS = (
    '設定', '重新安裝清單', '畫風', '訓練', 'LoRA', '歷史紀錄', '參考圖', '草稿和對話的圖', '圖片', '影片', '沒選用的 LoRA')
TWIN = {WEIGHTS: OTHERS, OTHERS: WEIGHTS}  # A file goes from one to the other when a style takes it into use, or lets go of it.
SEALED, LISTS, README = '私人', '備份清單', '讀我.txt'
FILES = {WEIGHTS: LORAS, OTHERS: LORAS, REFERENCES: INBOX, SHARED: shared.FOLDER, PICTURES: OUT}  # These never change.
ENDINGS = {REFERENCES: '.png', SHARED: tuple(shared.KINDS), PICTURES: '.png'}
PACKED = (*ENDINGS,)
LOCKED = (HISTORY, *PACKED, VIDEOS)  # Only with the password, whatever is marked. The words and pictures of a person are in them, and nobody can tell which are private.
SPOKEN = (SETTINGS, MODELS, *LOCKED)  # A list says of what kind these are when they are locked. That tells nothing about the person.
NEWER = (SETTINGS, MODELS, LOOKS, TRAININGS, HISTORY)  # Of these a newer version is enough. A picture or a LoRA with other content is another one.
VIDEO_FILES = ('about.json', 'video.mp4', 'first.png')
SMALL = 16 << 20  # A file up to this size may be fetched from a cloud drive only to see what is in it.
YOUNG = 2 * 86400  # Seconds that a file without a list is left alone. Another computer may be about to send the list.
PACK = 64 << 20  # Bytes of pictures in one package. A backup that is stopped loses the work on one of them.
INDEX = 'index.json'
ITEMS = {'styles': (LOOKS,), 'training': (TRAININGS,), 'loras': (WEIGHTS,), 'history': (HISTORY, REFERENCES, SHARED), 'pictures': (PICTURES,), 'videos': (VIDEOS,), 'settings': (SETTINGS, MODELS), 'results': (OTHERS,)}
DATE = re.compile(r'\d{4}-\d\d-\d\d \d{6}(-\d+)?')
HALVES = re.compile(r'\..+\.[0-9a-f]{32}\.part|\.NoctQ(-[0-9a-f]{8})?-style\.part')  # What is left when the copy of a style is cut off, see deliver() in noctq_autobackup.py. An older version gave each try another name.
PART = 1 << 20
LARGE = 1 << 18  # From here on a file is read and written only when nothing else wants the disk.
SAVE, TELL = 10, .5  # Seconds between two notes on the disk, and between two lines for the page.
ABOUT_FILES = f'''NoctQ 工作台的備份

有設密碼時，全部的內容都會加密，放在「私人」。
沒有密碼時，歷史紀錄、參考圖、草稿和對話、畫好的圖、影片和私人的畫風不會放進來。其他的會放進來，但沒有加密。

備份完成後，工作台會清掉重複的檔案：同樣的內容在這裡另外有一份完整的，才會刪。
要連舊的版本一起清掉，或全部留著，在「設定」的「備份」裡選「舊的備份」。
電腦上已經沒有、只剩這裡有的，不會自動清掉，除非你自己刪除。不是工作台放的檔案，工作台不會動。
另一個工作台也用這個資料夾時，它最近一次的備份會整份留著。

私人：加密的 .zip，檔名看不出內容。已經放過的不會重放，有變動的和新的放在新的檔案。
備份清單：每次備份有哪些檔案，以及它們的 SHA-256。加密的只寫種類、個數和大小，不寫名稱。
畫風、訓練、設定、重新安裝清單：沒有加密的 .zip，檔名後面是備份的日期和時間。
LoRA、沒選用的 LoRA：沒有加密的檔案。內容不會變，所以每個檔案只放一次。
這裡有好幾份「讀我」時，以數字最大的那份為準。

加密用的是一般的 AES-256。用 7-Zip 打開，或在這個資料夾的終端機執行 tar.exe -xf 檔名.zip，再輸入密碼。
裡面還有一個 .zip，用同一個方法解開，不用密碼。忘記密碼就救不回來。換過密碼的話，舊的檔案要用舊的密碼。

還原：打開工作台的「設定」，在「備份」選這個資料夾，再按「還原」。
也可以自己解開 .zip。重新安裝清單寫了要下載哪些模型。
'''


def tidy(work):
    """The folder around it goes too, unless the mark of a restore is in it, see noctq_autobackup.py."""
    shutil.rmtree(work, ignore_errors=True)
    with contextlib.suppress(OSError):
        work.parent.rmdir()


class Trouble(Exception):
    """The backup or the restore cannot go on. The text is for the person."""


class Halfway(Trouble):
    """A deletion ended after some files were gone already."""


class WrongPassword(Trouble):
    """Nothing was restored."""


class Unreadable(Exception):
    """One file cannot be read or locked right now. The others go on."""


class Stopped(Exception):
    pass


class Changed(Stopped):
    """The person chose something else meanwhile. What is left begins anew with that."""


class Turned(Exception):
    """This piece became private after it was looked at."""


class Held(Exception):
    """This piece is private, and there is no password for it."""


@dataclass
class Piece:
    kind: str
    name: str  # '' when there is only one of its kind.
    private: bool
    stamp: str | dict  # A video has one stamp per file.
    bytes: int
    path: Path | None = None  # A file copied as it is, or the folder of a video.
    make: object = None  # make(path) writes the zip of what does change.
    open: bool = False  # Private only because there is a password. The person did not mark it, so it is not private after a restore either.

    @property
    def key(self):
        return f'{self.kind}/{self.name}'


# ---------- small things ----------
def far(path):
    """The same path without the limit of 260 letters."""
    path = os.path.abspath(path)
    if os.name != 'nt' or path.startswith('\\\\?\\'):
        return Path(path)
    return Path('\\\\?\\UNC' + path[1:] if path.startswith('\\\\') else '\\\\?\\' + path)


def moment():
    return time.strftime('%Y-%m-%d %H%M%S')


def full(exc):
    return exc.errno == errno.ENOSPC or getattr(exc, 'winerror', 0) in (39, 112)


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False).encode()).hexdigest()


def identity(info):
    """What tells whether a file is still the same one. Reading it may change its access time."""
    return info.st_dev, info.st_ino, version(info)


def fingerprint(path):
    with path.open('rb') as file, eased(file):
        return hashlib.file_digest(file, 'sha256').hexdigest()


def version(about):
    return f'{about.st_size}-{about.st_mtime_ns}'


def known(path):
    try:
        found = json.loads(got(path))
        return found if isinstance(found, dict) else {}
    except (OSError, ValueError):
        return {}


@contextlib.contextmanager
def eased(file):
    """Large files are read and written only when nothing else wants the disk. Not inside the workbench: there the page would wait too.
    A small one is done at once. On a busy computer each of them would wait for a second or more, and a backup has many."""
    if os.name != 'nt' or __name__ != '__main__' or os.fstat(file.fileno()).st_size < LARGE:
        yield
        return
    kernel = ctypes.WinDLL('kernel32')
    kernel.GetCurrentThread.restype, kernel.SetThreadPriority.argtypes = ctypes.c_void_p, [ctypes.c_void_p, ctypes.c_int]
    kernel.SetThreadPriority(kernel.GetCurrentThread(), 0x10000)
    try:
        yield
    finally:
        kernel.SetThreadPriority(kernel.GetCurrentThread(), 0x20000)


def pieces_of(file):
    while True:
        try:
            part = file.read(PART)
        except OSError as exc:
            raise Unreadable from exc
        if not part:
            return
        yield part


def settle(file):
    """Until this is on the disk, a power cut leaves the name with nothing in it, and every later backup would take it for done."""
    file.flush()
    try:
        os.fsync(file.fileno())
    except OSError as exc:  # Not every drive can do that.
        if full(exc):
            raise


def finish(half, goal):
    """Give a finished file or folder its name. On Windows this never replaces one that is there."""
    for last in [False] * 40 + [True]:
        try:
            return os.rename(half, goal)
        except PermissionError:  # A virus scanner looks at it.
            if last:
                raise
            time.sleep(.05)


def carry(source, half, tick=lambda count: None):
    """Copy a file and read the copy again. Returns its SHA-256. The size says nothing: Google Drive tells an older one for a moment."""
    sha = hashlib.sha256()
    try:
        a = source.open('rb')
    except OSError as exc:
        raise Unreadable from exc
    with a, eased(a), half.open('wb') as b:
        for part in pieces_of(a):
            tick(len(part))
            sha.update(part)
            b.write(part)
        settle(b)
    with half.open('rb') as b, eased(b):
        back = hashlib.sha256()
        while part := b.read(PART):
            tick(0)
            back.update(part)
    if back.digest() != sha.digest():
        raise OSError('複製過去的檔案不完整')
    with contextlib.suppress(OSError):  # Some drives keep a time of their own.
        about = source.stat()
        os.utime(half, ns=(about.st_atime_ns, about.st_mtime_ns))
    return sha.hexdigest()


# ---------- what there is to keep ----------
def lying(kind, begins=''):
    """[(path, stat)] of the pictures of this kind. Windows tells both at once, so ten thousand of them take no time."""
    if not FILES[kind].is_dir():
        return []
    with os.scandir(FILES[kind]) as files:
        return sorted(((Path(file.path), file.stat()) for file in files if file.name.startswith(begins) and file.name.endswith(ENDINGS[kind]) and file.is_file()), key=lambda x: x[0].name)


def video_folder():
    return CONFIG.data_dir / 'videos'


def video_piece(folder):
    """One finished video. A video made from words alone has no first picture."""
    about = folder / 'about.json'
    try:
        before = about.stat()
        item = known(about)
        if item.get('state') != 'done' or item.get('id') != folder.name:
            return
        files = {'about.json': before, 'video.mp4': (folder / 'video.mp4').stat()}
        if item.get('picture') or 'picture' not in item and (folder / 'first.png').is_file():
            files['first.png'] = (folder / 'first.png').stat()
        if all(stat.S_ISREG(info.st_mode) for info in files.values()):
            return Piece(VIDEOS, folder.name, True, {name: version(info) for name, info in files.items()}, sum(info.st_size for info in files.values()), folder)
    except FileNotFoundError:
        pass  # A new video or one that was just deleted.
    except OSError as exc:
        return Piece(VIDEOS, folder.name, True, '?', 0, make=functools.partial(broken, exc))


def parts_of(name):
    """[(path, its place in the zip)] of a style. OSError when a part of it cannot be seen right now. rglob() would say that there is none."""
    def unseen(exc):
        raise exc

    folder = STYLES / name
    found = [(path, path.relative_to(folder).as_posix()) for path in sorted(Path(at, file) for at, _, files in os.walk(folder, onerror=unseen) for file in files)]
    return [(path, inner) for path, inner in found if all(map(fair, inner.split('/'))) and path.suffix != '.tmp']


def bundle(parts, top, goal):
    """Pictures do not get smaller, so they are stored as they are."""
    with zipfile.ZipFile(goal, 'w', zipfile.ZIP_DEFLATED, strict_timestamps=False) as z:
        for path, inner in parts:
            z.write(path, f'{top}/{inner}' if top else inner, zipfile.ZIP_STORED if path.suffix.lower() in SUFFIXES else None)


def changing(kind, name, private, parts):
    about = [(path.stat(), inner) for path, inner in parts]
    return Piece(kind, name, private, digest([(inner, x.st_size, x.st_mtime_ns) for x, inner in about]), sum(x.st_size for x, _ in about), make=functools.partial(bundle, parts, name))


def snapshot(goal):
    """All pictures of the history at one moment, while the workbench may go on writing."""
    copy = goal.with_name(DB.name)
    copy.unlink(missing_ok=True)
    with contextlib.closing(sqlite3.connect(DB, timeout=30)) as c, contextlib.closing(sqlite3.connect(copy)) as out:
        c.backup(out)
        out.execute('PRAGMA journal_mode=DELETE')  # One file that stands for itself.
    bundle([(copy, DB.name)], '', goal)
    copy.unlink()


def from_git(folder):
    """The commit and the address of a folder that came from Git. A password in the address is left out."""
    try:
        head = (folder / '.git/HEAD').read_text('utf-8').strip()
        ref = head.removeprefix('ref: ')
        if ref != head:
            own, packed = folder / '.git' / ref, folder / '.git/packed-refs'
            head = own.read_text('utf-8').strip() if own.is_file() else next(line.split()[0] for line in packed.read_text('utf-8').splitlines() if line.endswith(' ' + ref))
        url = re.search(r'^\s*url = (\S+)', (folder / '.git/config').read_text('utf-8'), re.M)
        return {'commit': head, **({'來源': re.sub(r'//[^/@]*@', '//', url[1])} if url else {})}
    except (OSError, StopIteration):
        return {}


def in_ollama():
    home, found = (CONFIG.ollama_models or ROOT) / 'manifests', []
    for path in sorted(home.rglob('*')) if CONFIG.ollama_models and home.is_dir() else ():
        layer = next((x for x in known(path).get('layers') or () if str(x.get('mediaType')).endswith('image.model')), None) if path.is_file() else None
        if layer:
            *model, tag = path.relative_to(home).parts
            found.append({'名稱': re.sub(r'^registry\.ollama\.ai/(library/)?', '', '/'.join(model)) + ':' + tag, 'bytes': layer.get('size'), 'sha256': str(layer.get('digest')).removeprefix('sha256:')})
    return found or [{'名稱': tag} for helper, tag in CONFIG.large.items() if helper.startswith('ollama')]


def to_install():
    """What a new computer needs besides the backup. The models are too large to be in it, but they can be downloaded again."""
    from importlib.metadata import distributions
    catalog = {m['name']: m for m in json.loads((ROOT / 'models.json').read_text('utf-8'))['models']}

    def model(role):
        file, path = getattr(CONFIG, role), find_model(CONFIG, role)
        source = catalog.get(file)
        size = path.stat().st_size if path else source and source['bytes']
        return {'用途': role, '檔名': file, 'bytes': size, **({'sha256': source['sha256'], '下載': link(source), '放在': f"ComfyUI/models/{source['subdir']}"} if source and source['bytes'] == size else {})}

    nodes, release = CONFIG.comfy_dir / 'custom_nodes', CONFIG.comfy_dir / 'comfyui_version.py'
    number = re.search(r'__version__\s*=\s*["\'](.+?)["\']', release.read_text('utf-8')) if release.is_file() else None
    return {
        'NoctQ': {'版本': VERSION, **from_git(ROOT)},
        'ComfyUI': {'版本': number and number[1], **from_git(CONFIG.comfy_dir)},
        '自訂節點': [{'名稱': p.name, **from_git(p)} for p in sorted(nodes.iterdir()) if p.name[0] not in '._' and (p.is_dir() or p.suffix == '.py')] if nodes.is_dir() else [],
        '模型': [model(role) for role in ('unet', 'clip', 'vae', *OPTIONAL) if getattr(CONFIG, role)],
        'Basalt 的模型': [{'名稱': name, '檔名': path.name, 'bytes': path.stat().st_size if path.is_file() else None} for name, path in CONFIG.basalt_models.items()],
        'Ollama 的模型': in_ollama(),
        'Python': sys.version.split()[0],
        'Python 套件': sorted({f'{d.name}=={d.version}' for d in distributions() if d.name}, key=str.lower)}


def broken(exc, _goal):
    raise Unreadable from exc


def gather(kinds, marks, everything=False):
    """[Piece]. marks: what is private. everything: there is a password, so all of it is."""
    found = []

    def add(kind, name, private, parts):
        try:
            if held := parts():
                found.append(changing(kind, name, private, held))
        except (OSError, ValueError) as exc:  # It is being changed, or its settings are broken. It stays in the list, so its older copy does too.
            found.append(Piece(kind, name, private, '?', 0, make=functools.partial(broken, exc)))

    if SETTINGS in kinds and CONFIG.source and CONFIG.source.is_file():
        add(SETTINGS, '', False, lambda: [(CONFIG.source, 'noctq.local.json')])
    if MODELS in kinds:
        text = json.dumps(to_install(), ensure_ascii=False, indent=2)

        def write(goal):
            with zipfile.ZipFile(goal, 'w', zipfile.ZIP_DEFLATED) as z:
                z.writestr(MODELS + '.json', text)
        found.append(Piece(MODELS, '', False, digest(text), len(text), make=write))
    if LOOKS in kinds:
        for name in looks():
            add(LOOKS, name, marks.holds(name), lambda: parts_of(name))
    if TRAININGS in kinds:
        for name in folders(HOME):
            add(TRAININGS, name, marks.holds(name), lambda: training_parts(name) if pictures(HOME / name) else [])
    if WEIGHTS in kinds:
        for file in sorted(marks.files):
            if (path := LORAS / file).is_file():
                found.append(Piece(WEIGHTS, file, marks.lora(file), version(about := path.stat()), about.st_size, path))
    if OTHERS in kinds and LORAS.is_dir():
        used = {file.casefold() for file in marks.files}
        with os.scandir(LORAS) as files:
            rest = sorted((file.name, file.stat()) for file in files if file.name.lower().endswith('.safetensors') and fair(file.name) and file.name.casefold() not in used and file.is_file())
        found += [Piece(OTHERS, name, marks.lora(name), version(about), about.st_size, LORAS / name) for name, about in rest]
    if HISTORY in kinds and DB.is_file():
        found.append(Piece(HISTORY, '', True, digest([version(p.stat()) for p in (DB, DB.with_name(DB.name + '-wal')) if p.is_file()]), DB.stat().st_size, make=snapshot))
    for kind in PACKED:
        found += [Piece(kind, path.name, True, version(about), about.st_size, path) for path, about in lying(kind, 'NoctQ_' if kind == PICTURES else '')] if kind in kinds else []
    if VIDEOS in kinds:
        home = video_folder()
        found += [piece for name in folders(home) if (piece := video_piece(home / name))]
    for piece in found if everything else ():
        piece.open, piece.private = not piece.private, True
    return found


def marked(marks, kind, name):
    """Whether this is private because of what the person marked, and not because of its kind or the password."""
    return kind in (LOOKS, TRAININGS) and marks.holds(name) or kind in TWIN and marks.lora(name)


def freed(marks, kind, name):
    """Whether the person said here that this is not private."""
    names = {name.casefold()} if kind not in TWIN else marks.ties.get(marks.lora_tie(name), set()) | {(whose(name) or '').casefold()}
    return not names.isdisjoint(marks.open)


class Choices:
    """What the person wants. It is looked up again before every file, because a backup takes long and they may change their mind meanwhile."""

    def __init__(self, folder, everything=False, lock=None):
        """everything: a password was set, so nothing goes out without it, also when this computer cannot read it any more. lock: of that password."""
        self.folder, self.everything, self.lock, self.read, self.now = folder, everything, lock, None, {}

    def look(self, kind=None):
        path = PLACE / CHOICES
        try:
            if (read := version(path.stat())) != self.read:
                self.now, self.read = json.loads(got(path)), read
        except (OSError, ValueError) as exc:
            raise Trouble('讀不到備份的設定，所以先不備份。') from exc  # Without it nobody knows what is private.
        if self.now.get('folder', CONFIG.backup_dir) != self.folder or self.now.get('lock') != self.lock or any(kind in ITEMS[item] for item in self.now.get('skip', ())):
            raise Changed  # Also with a new password. The list of this backup would still have open names in it.
        return self.now

    def private(self, piece):
        now = self.look(piece.kind)
        return self.everything or piece.kind in LOCKED or marked(Marks(now), piece.kind, piece.name)


# ---------- the folder with the backups ----------
def contents(path):
    """What tells one zip from another. The times in it do not count."""
    with zipfile.ZipFile(path) as z:
        return digest(sorted((i.filename, i.file_size, i.CRC) for i in z.infolist()))


def stored_name(kind, name):
    """Files directly in a backup folder, including the styles copied to its top level."""
    if not fair(name) or kind == VIDEOS:  # Videos have only ever been stored under SEALED.
        return False
    if kind == LISTS:
        return name.endswith('.zip') and DATE.fullmatch(name[:-4])
    if kind in TWIN:
        return name.lower().endswith('.safetensors')
    if kind in PACKED:
        return Path(name).suffix.lower() in SUFFIXES
    return kind in ('', *KINDS, SEALED) and name.endswith('.zip')


def plain_file(path):
    """What is known of a file, or None. The person may keep the folder behind a link, and a cloud drive may use links of its own.
    Taking a link away leaves what it points at."""
    with contextlib.suppress(FileNotFoundError, NotADirectoryError):
        info = path.stat()
        if stat.S_ISREG(info.st_mode):
            return info


def regular(folder, at):
    """A file at a place that listed knows. Check the words before asking the disk."""
    path = folder and within(folder, at)
    if not path:
        return None
    kind, _, name = at.rpartition('/')
    if stored_name(kind, name) and plain_file(path):
        return path


def stored(folder, kinds=(*KINDS, SEALED, '', LISTS)):
    """One scan for the browser and for the backup. Never descend into a subfolder."""
    for kind in kinds:
        if kind == VIDEOS or not (folder / kind).is_dir():
            continue
        with os.scandir(folder / kind) as files:
            for file in files:
                if stored_name(kind, file.name) and (info := plain_file(Path(file.path))):
                    yield f'{kind}/{file.name}' if kind else file.name, info


def listed(folder):
    """{path in small letters: size} of everything that a backup put there."""
    return {at.lower(): info.st_size for at, info in stored(folder)}


def dates(folder):
    """The backups that are there, the newest first."""
    if not far(folder).is_dir():
        raise FileNotFoundError('找不到備份的資料夾。')
    return sorted((Path(at).stem for at, _ in stored(far(folder), (LISTS,))), reverse=True)


def within(folder, at):
    """The file that a list names, or None when that is not a place in this folder. Anybody who can write to the cloud drive can change a list.

    It looks at the words alone: asking Windows about \\\\host\\share would already go there."""
    return far(folder).joinpath(*parts) if isinstance(at, str) and all(map(fair, parts := at.split('/'))) else None


def archives(entry):
    """All files in the backup needed by one entry, newest first."""
    yield entry
    if entry.get('kind') == VIDEOS:
        if entry.get('private'):  # The public list has only the places, sizes and checksums.
            yield from entry.get('more', ())
        elif 'lock' in entry:  # The local book and locked index know the members too.
            yield from entry['same'][1:]


def list_of(folder, date):
    """The list of one backup. Trouble when it cannot be read."""
    try:
        if not (path := regular(folder, f'{LISTS}/{date}.zip')):
            raise ValueError
        with zipfile.ZipFile(path) as z:
            told = json.loads(z.read(LISTS + '.json'))
        if not isinstance(told['files'], list) or not all(isinstance(e, dict) and all(isinstance(part['at'], str) for part in archives(e)) for e in told['files']):
            raise ValueError
        if 'index' in told and not isinstance(told['index']['at'], str):
            raise ValueError
        return told
    except (OSError, KeyError, TypeError, ValueError, RuntimeError, zipfile.BadZipFile) as exc:
        raise Trouble(f'讀不到 {date} 的備份清單。') from exc


def told_openly(files):
    """(its place, what it is, what tells its content, size) of every line of a list that has no lock."""
    for e in files:
        if not e.get('private') and e.get('kind') in KINDS and isinstance(name := e.get('name'), str):
            yield e['at'].lower(), (WEIGHTS if e['kind'] == OTHERS else e['kind'], name), e.get('same' if e['kind'] in NEWER else 'sha256'), e.get('size')


def told_in(index):
    """The same of an index. The files of a video are told one by one, because its words change and the movie does not."""
    for at, about in index.items():
        for kind, name, same in about['files']:
            if kind == VIDEOS:
                for part in same:
                    for file, sha in part['members'].items():
                        yield part['at'].lower(), (kind, name, file), sha, part['size']
            else:
                yield at.lower(), (WEIGHTS if kind == OTHERS else kind, name), same, about['size']


def names_of(index):
    """What tells one index from another, whatever the order in it is."""
    return digest(json.dumps([[at, about.get('open', False), sorted(about['files'], key=lambda x: (x[0], x[1]))] for at, about in sorted(index.items())], ensure_ascii=False, sort_keys=True))


class Numbers:
    """Gives each thing a number, so that a set of them is one whole number with a bit for each. 20,000 pictures of one date take 2.5 KB then, and not 4 MB."""

    def __init__(self, things=()):
        self.things = [tuple(x) if isinstance(x, list) else x for x in things]
        self.places = {thing: n for n, thing in enumerate(self.things)}

    def of(self, things):
        found = []
        for thing in things:
            if (n := self.places.setdefault(thing, len(self.things))) == len(self.things):
                self.things.append(thing)
            found.append(n)
        bits = bytearray(max(found, default=-1) // 8 + 1)
        for n in found:
            bits[n >> 3] |= 1 << (n & 7)
        return int.from_bytes(bits, 'little')

    def which(self, bits):
        for n, byte in enumerate(bits.to_bytes((bits.bit_length() + 7) // 8, 'little')):
            for k in range(8) if byte else ():
                if byte >> k & 1:
                    yield self.things[n * 8 + k]


@dataclass
class Day:
    """What one list says. 'lines' and 'words' are sets of Numbers, 'named' and 'sealed' sets of places."""
    version: str
    lines: int  # What has no lock, as told_openly tells it.
    named: int  # All files.
    sealed: int  # Those with a lock.
    index: str  # The place of its index, or ''.
    sha: str  # Of the index.
    owner: str  # The workbench that made it, or '' in a list from before a list said that.
    lent: dict  # {workbench: files that this list took over from a list of that one}
    bare: bool  # Whether it has names of styles, trainings or files that anybody can read.


def words_in(c, db='main'):
    """What a history has, as short words: the finished pictures and those that failed, the turns of the conversations, the sentences that were not sent, the folders.
    With each comes whether it is worth anything. A sentence that was sent only tells that nobody wants an older state of it, see bring_back() in noctq_shared.py.
    A turn that was erased is not in here, because the page promises that the older backups still have it."""
    tables = {row[0] for row in c.execute(f"SELECT name FROM {db}.sqlite_master WHERE type='table'")}
    yield from ((f'j {id}', True) for id, in c.execute(f"SELECT id FROM {db}.jobs WHERE status IN ('done','failed')"))
    if 'shared' in tables:
        yield from ((f't {key} {id}', True) for id, key in c.execute(f'SELECT id, key FROM {db}.shared WHERE kind=? AND body IS NOT NULL', (shared.TURN,)))
        yield from ((f'd {id}', bool(words)) for id, words in c.execute(f'SELECT id, body IS NOT NULL FROM {db}.shared WHERE kind=?', (shared.DRAFT,)))
    if 'folders' in tables:
        yield from ((f'f {id}', True) for id, in c.execute(f'SELECT id FROM {db}.folders WHERE deleted_at IS NULL'))


class Told:
    """What the lists, the indexes and the histories in the folder say. None of them ever changes and there may be hundreds, so this computer
    opens each one once and remembers it, for as long as the password is the same. Nothing is wrong when that is lost: they are opened again.

    A line is (place, what tells its content, size, *thing), see told_in."""

    def __init__(self, folder, lock, password):
        self.folder, self.password, self.about = folder, password, [1, str(folder), lock]
        kept = known(PLACE / SEEN) if lock or not password else {}  # A password without a lock is one that was only typed in.
        kept = kept if kept.get('about') == self.about else {}
        self.lines, self.places, self.words = (Numbers(kept.get(key, ())) for key in ('lines', 'places', 'words'))
        self.days, self.indexes, self.histories, self.fit, self.new = kept.get('days', {}), kept.get('indexes', {}), kept.get('histories', {}), kept.get('fit', {}), False

    def lined(self, lines):
        return self.lines.of((place, same, size, *thing) for place, thing, same, size in lines)

    def day(self, date, info):
        """None when nobody can read it right now."""
        if (kept := self.days.get(date)) and kept[0] == version(info):
            return Day(kept[0], *(int(x, 16) for x in kept[1:4]), *kept[4:7], {who: int(x, 16) for who, x in kept[7].items()}, kept[8])
        try:
            told = list_of(self.folder, date)
            lent, index = {}, told.get('index', {})
            for e in told['files']:
                if 'from' in e:
                    lent.setdefault(str(e['from']), []).extend(part['at'].lower() for part in archives(e))
            found = Day(version(info), self.lined(told_openly(told['files'])), self.places.of(part['at'].lower() for e in told['files'] for part in archives(e)),
                        self.places.of(part['at'].lower() for e in told['files'] if e.get('private') for part in archives(e)), index.get('at', '').lower(), str(index.get('sha256', '')),
                        str(told.get('from', '')), {who: self.places.of(places) for who, places in lent.items()}, any(thing[1] for _, thing, *_ in told_openly(told['files'])))
        except (Trouble, KeyError, TypeError, ValueError, AttributeError):  # Older or damaged.
            return None
        self.days[date], self.new = [found.version, *(format(x, 'x') for x in (found.lines, found.named, found.sealed)), found.index, found.sha, found.owner, {who: format(x, 'x') for who, x in found.lent.items()}, found.bare], True
        return found

    def index(self, day):
        """The lines of its index. None when nobody can tell, as with another password."""
        if not day.index:
            return 0
        if day.sha in self.indexes:
            return int(self.indexes[day.sha], 16)
        if not self.password or self.fit.get(day.sha) is False:
            return None
        with contextlib.suppress(OSError, KeyError, TypeError, ValueError, AttributeError, IndexError, struct.error, zipfile.BadZipFile, NotImplementedError):
            if source := regular(self.folder, day.index):
                data = source.read_bytes()
                if hashlib.sha256(data).hexdigest() != day.sha:
                    return None
                with secret.view(data, self.password) as file:
                    self.fit[day.sha], self.new = bool(file), True
                    if file:
                        with zipfile.ZipFile(file) as z:
                            found = self.lined(told_in(json.loads(z.read(INDEX))))
                        self.indexes[day.sha] = format(found, 'x')
                        return found

    def fits(self, day):
        """Whether the password opens what this list names, or None. A few bytes of the index tell it: all of one backup has the same password."""
        if day.sha not in self.fit and self.password and day.index:
            with contextlib.suppress(OSError, ValueError, IndexError, struct.error, zipfile.BadZipFile):
                if source := regular(self.folder, day.index):
                    self.fit[day.sha], self.new = secret.fits(source, self.password), True
        return self.fit.get(day.sha)

    def history(self, at, size, work):
        """(what is worth something in the history of this file, all that it has), see words_in(). None when nobody can look into it now."""
        if (kept := self.histories.get(key := f'{at.lower()} {size}')) is not None:
            return tuple(int(x, 16) for x in kept)
        with contextlib.suppress(OSError, IndexError, KeyError, ValueError, RuntimeError, struct.error, sqlite3.Error, zipfile.BadZipFile, zlib.error, NotImplementedError, AttributeError, TypeError):
            source = regular(self.folder, at)
            if far_away(source.stat()):
                return None
            with secret.view(source, self.password) if at.startswith(SEALED + '/') else source.open('rb') as file, zipfile.ZipFile(file) as outer:
                inner = next((name for name in outer.namelist() if name.endswith('.zip')), None)
                with outer.open(inner) if inner else file as box, zipfile.ZipFile(box) as z, z.open(DB.name) as old:
                    work.mkdir(parents=True, exist_ok=True)
                    copy = work / 'old.sqlite3'
                    with copy.open('wb') as out:
                        shutil.copyfileobj(old, out, PART)
            try:
                with contextlib.closing(sqlite3.connect(copy)) as c:
                    told = [*words_in(c)]
                    found = self.words.of(word for word, good in told if good), self.words.of(word for word, _ in told)
            finally:
                copy.unlink(missing_ok=True)
            self.histories[key], self.new = [format(x, 'x') for x in found], True
            return found

    def save(self, there):
        """there: the places in the folder. What is told about others is forgotten."""
        days = {date: kept for date, kept in self.days.items() if f'{LISTS}/{date}.zip'.lower() in there}
        wanted = {kept[5] for kept in days.values()}
        indexes, fit = ({sha: x for sha, x in kept.items() if sha in wanted} for kept in (self.indexes, self.fit))
        histories = {key: x for key, x in self.histories.items() if key.rpartition(' ')[0] in there}
        if not self.new and [len(x) for x in (days, indexes, histories, fit)] == [len(x) for x in (self.days, self.indexes, self.histories, self.fit)] or self.password and not self.about[2]:
            return
        used = 0
        for x in (*indexes.values(), *(kept[1] for kept in days.values())):
            used |= int(x, 16)
        if len(self.lines.things) > 2 * used.bit_count() + 1000:  # Most of it is about files that are gone.
            fresh = Numbers()

            def anew(x):
                return format(fresh.of(self.lines.which(int(x, 16))), 'x')
            indexes, days = {sha: anew(x) for sha, x in indexes.items()}, {date: [kept[0], anew(kept[1]), *kept[2:]] for date, kept in days.items()}
            self.lines = fresh
        self.days, self.indexes, self.histories, self.fit, self.new = days, indexes, histories, fit, False
        with contextlib.suppress(OSError):
            put(PLACE / SEEN, json.dumps({'about': self.about, 'days': days, 'indexes': indexes, 'histories': histories, 'fit': fit,
                                          'lines': self.lines.things, 'places': self.places.things, 'words': self.words.things}, ensure_ascii=False, separators=(',', ':')))


def far_away(info):
    """Large, and only in the cloud. Nobody fetches it only to look."""
    return info.st_size > SMALL and getattr(info, 'st_file_attributes', 0) & AWAY


def note_of(folder):
    """What this computer noted about files that are gone from this folder: {'places': {place: the date of the list that has it now, or ''}, 'removed': [places that the person deleted]}."""
    kept = known(PLACE / CLEARED)
    return kept if kept.get('folder') == str(folder) else {}


def cleared(folder):
    """{place: date} of what the workbench cleared away in this folder, because it lies there once more or in a newer version."""
    return note_of(folder).get('places', {})


def halves(folder):
    """What a copy of a style that was cut off left there, without a lock. It has the names and the words of the style in it."""
    with contextlib.suppress(OSError):
        with os.scandir(far(folder)) as files:
            return sorted(file.name for file in files if HALVES.fullmatch(file.name) and file.is_file())
    return []


def drop_halves(folder):
    """One that is still being written stays: Windows does not let it go."""
    for name in halves(folder):
        with contextlib.suppress(OSError):
            (far(folder) / name).unlink()


def book(folder):
    """{key: what is stored for it} for this folder. What another computer stored there is taken from its newest list."""
    kept = known(PLACE / BOOK)
    if kept.get('folder') == str(folder):
        return kept['entries']
    try:
        return {f"{e['kind']}/{e['name']}": e for e in list_of(folder, dates(folder)[0])['files'] if not e.get('private')}
    except (OSError, IndexError, KeyError, Trouble):
        return {}


def descriptions(folder):
    """The local book can name several pictures in the same file."""
    found = {}
    for entry in book(folder).values():
        for part in archives(entry):
            found.setdefault(part['at'].lower(), []).append((entry['kind'], entry['name']))
    return found


def label_of(parts):
    if not parts:
        return '加密的內容'
    kind, name = parts[0]
    if kind == VIDEOS:
        return f'影片 {len(parts):,} 支'
    if kind in PACKED:
        return f"{'畫好的圖' if kind == PICTURES else kind} {len(parts):,} 張"
    return f'{kind}「{name}」' if name else kind


def inventory(folder):
    """The physical files, once each. Opening this list never opens a locked file."""
    if not folder:
        return {'folders': [], 'files': 0, 'bytes': 0}
    if not far(folder).is_dir():
        raise Trouble('找不到備份的資料夾。')
    own, groups = descriptions(folder), {}
    for at, info in stored(far(folder)):
        kind, _, name = at.rpartition('/')
        group = groups.setdefault(kind, {'kind': kind, 'files': 0, 'bytes': 0, 'rows': []})
        group['files'] += 1
        group['bytes'] += info.st_size
        group['rows'].append({'at': at, 'name': label_of(own.get(at.lower())) if kind == SEALED else name,
                              'bytes': info.st_size, 'time': info.st_mtime, 'picture': kind in PACKED})
    for group in groups.values():
        group['rows'].sort(key=lambda row: (-row['time'], row['at']))
    return {'folders': list(groups.values()), **{key: sum(g[key] for g in groups.values()) for key in ('files', 'bytes')}}


class Here:
    """What this computer has now, as far as that can be told without reading all pictures and models once more."""

    def __init__(self):
        self.book = known(PLACE / BOOK).get('entries', {})  # Of any folder. It also tells what is in the files on this computer.

    def content(self, kind, name):
        """What contents() would say about this one."""
        parts = [(CONFIG.source, 'noctq.local.json')] if kind == SETTINGS else parts_of(name) if kind == LOOKS else training_parts(name)
        found = []
        for path, inner in parts:
            with path.open('rb') as file:
                found.append((f'{name}/{inner}' if name else inner, path.stat().st_size, checksum(file)))
        return digest(sorted(found))

    def has(self, kind, name, same=None, own=True):
        """Whether it is here, or None when nobody can tell. same: its content in the backup. own: it was stored from here, so what has its name now is a newer version of it."""
        try:
            if kind == SETTINGS:
                if not CONFIG.source:
                    return False
                CONFIG.source.stat()
            elif kind in (LOOKS, TRAININGS):
                (STYLES / name / ABOUT if kind == LOOKS else HOME / name).stat()
            elif kind == VIDEOS:
                for file in VIDEO_FILES[:2]:
                    (video_folder() / name / file).stat()
                return True
            elif kind in FILES:
                about = (path := FILES[kind] / name).stat()
                for entry in filter(None, (self.book.get(f'{k}/{name}') for k in (kind, TWIN.get(kind)))):
                    if same and entry.get('stamp') == version(about):
                        return same == entry.get('same', entry['sha256'])
                if kind not in TWIN:
                    return True  # No two pictures have the same name.
                return None if not same or about.st_size > SMALL else fingerprint(path) == same
            else:
                return True
            return own or self.content(kind, name) == same
        except FileNotFoundError:
            return False
        except (OSError, ValueError):
            return None  # A disk that cannot be read tells nothing.

    def words(self):
        """What the history of this computer covers, see words_in(). None when nobody can read it right now."""
        if not DB.is_file():
            return set()
        try:
            with contextlib.closing(sqlite3.connect(f'{DB.as_uri()}?mode=ro', uri=True, timeout=30)) as c:
                return {word for word, _ in words_in(c)}
        except sqlite3.Error:
            return None


def label_of_words(words):
    """In the words of the page."""
    talks, count = {word.split(' ')[1] for word in words if word[0] == 't'}, {letter: sum(word[0] == letter for word in words) for letter in 'jdf'}
    return [text for n, text in ((count['j'], f"歷史紀錄 {count['j']:,} 筆"), (len(talks), f'對話 {len(talks):,} 段'), (count['d'], f"沒送出的草稿 {count['d']:,} 句"), (count['f'], f"資料夾 {count['f']:,} 個")) if n]


def absent(at, parts):
    """What is no longer here, as far as names on this computer can tell. Never open a picture or a model to find out."""
    kind, _, name = at.rpartition('/')
    if not parts and not kind:  # A copy from when a style was taken into use has the name of its LoRA or of the style, and maybe a number more.
        base = Path(name).stem
        try:
            return None if any((LORAS / f'{n}.safetensors').exists() or (STYLES / n / ABOUT).exists() for n in {base, re.sub(r'-\d+$', '', base)}) else at
        except OSError:
            return None
    if not parts and kind in FILES:
        parts = [(kind, name)]
    if not parts and kind in (LOOKS, TRAININGS) and (match := re.fullmatch(rf'(.+) {DATE.pattern}\.zip', name)):
        parts = [(kind, match[1])]
    here = Here()
    missing = [(kind, name) for kind, name in parts if kind not in (HISTORY, MODELS) and (kind == SETTINGS or fair(name)) and here.has(kind, name) is False]
    if missing:
        return label_of(missing) if at.startswith(SEALED + '/') else at


def only_there(folder, there, told, password):
    """Before everything goes. there: {place: its stat}. Returns (what only the backup has, the places of the indexes, the dates that nobody can read, how many files nobody can tell about).

    Every list and every index is asked, not only what this computer remembers. What another workbench stored counts by its content, because its
    training of the same name is another one. Each thing is told once: of what changes, only the newest version of each workbench counts."""
    choices, kept, here = known(PLACE / CHOICES), known(PLACE / BOOK), Here()
    kept, names = kept if kept.get('folder') == str(folder) else {}, {at.lower(): at for at in there}
    asked, seen, clear, lost, unsure, histories, indexes, unreadable = set(), set(), set(), {}, set(), set(), set(), []

    def look(lines, owner, lent=None):
        for place, same, size, *thing in lines:
            if place not in names or there[names[place]].st_size != size:
                continue
            clear.add(place)
            kind, name, who = *thing[:2], (lent or {}).get(place, owner)
            if kind == HISTORY:
                histories.add(place)
                continue
            if kind == VIDEOS and thing[2] != 'video.mp4' or kind in NEWER and (who, kind, name) in seen:
                continue
            seen.add((who, kind, name))
            what = kind, name, None if kind == VIDEOS else same, who == 'me' or kind not in NEWER
            if what in asked or name and not fair(name):
                continue
            asked.add(what)
            if (has := here.has(*what)) is None:
                unsure.add(place)
            elif not has:
                lost.setdefault(kind, set()).add((name, same) if kind in FILES else (name, what[3]))
    for date in sorted((Path(at).stem for at in there if at.startswith(LISTS + '/')), reverse=True):
        day = told.day(date, there[f'{LISTS}/{date}.zip'])
        if not day:
            unreadable.append(date)
            continue
        index = told.index(day)
        indexes.add(day.index)
        mine = date == kept.get('list') or date in kept.get('mine', ()) or choices.get('id') and day.owner == choices['id']
        look(told.lines.which(day.lines | (index or 0)), 'me' if mine else day.owner, {place: who for who, named in day.lent.items() for place in told.places.which(named)})
    for e in kept.get('entries', {}).values():
        about = {'size': e['size'], 'files': [[e['kind'], e['name'], e.get('same')]]}
        look(((place, same, size, *thing) for place, thing, same, size in (told_in({e['at']: about}) if e['at'].startswith(SEALED + '/') else told_openly([e]))), 'me')
    gone = []
    for place in names.keys() - clear - indexes:
        kind, _, name = names[place].rpartition('/')
        if kind == SEALED:
            unsure.add(place)
        elif kind == HISTORY:
            histories.add(place)
        elif kind in FILES and (has := here.has(kind, name)) is not True:
            if has is None:
                unsure.add(place)
            else:
                lost.setdefault(kind, set()).add((name, None))
        elif kind not in FILES and kind != LISTS and (what := absent(names[place], [])):
            gone.append(what)
    words, mine = 0, here.words() if histories else set()
    for place in histories:
        found = None if mine is None else told.history(names[place], there[names[place]].st_size, PLACE / WORK / 'look')
        if found is None:
            unsure.add(place)
        else:
            words |= found[0]
    tidy(PLACE / WORK / 'look')
    for kind in KINDS:
        found = lost.get(kind, set())
        if kind in PACKED or kind == VIDEOS:
            gone += [label_of([(kind, '')] * len(found))] if found else []
        elif kind == SETTINGS:
            gone += [SETTINGS if own else '另一個工作台的設定' for own in sorted({own for _, own in found}, reverse=True)]
        else:
            gone += sorted({f"{'LoRA' if kind in TWIN else kind}「{name}」" for name, _ in found})
        gone += label_of_words({*told.words.which(words)} - mine) if kind == HISTORY and words else []
    told.save(names.keys())
    return gone, {names[place] for place in indexes if place in names}, unreadable, len(unsure)


def removal(folder, request, password=''):
    """First tell what would be lost. Rebuild the same answer before unlinking anything. request: a 'date', 'files', or 'all'."""
    chosen, date, everything = request.get('files'), request.get('date'), 'all' in request
    if not folder or sum(key in request for key in ('date', 'files', 'all')) != 1 or everything and request['all'] is not True:
        raise ValueError('請選備份檔案或日期。')
    there = dict(stored(far(folder)))
    by_name = {at.lower(): at for at in there}
    if everything:
        targets = {*there}
    elif 'date' in request:
        if not isinstance(date, str) or not DATE.fullmatch(date) or f'{LISTS}/{date}.zip' not in there:
            raise ValueError('找不到這次備份。')
        targets = {f'{LISTS}/{date}.zip'}
    else:
        if not isinstance(chosen, list) or not chosen or not all(isinstance(at, str) and at in there and within(folder, at) for at in chosen):
            raise ValueError('找不到選取的備份檔案。')
        targets = set(chosen)

    # Keep one set of paths instead of a copy of every old list. A file can occur on hundreds of dates.
    affected, told = {Path(at).stem for at in targets if at.startswith(LISTS + '/')}, Told(folder, known(PLACE / CHOICES).get('lock'), password)
    if everything:
        gone, indexes, unreadable, unsure = only_there(folder, there, told, password)
    else:
        own, shared, unreadable, indexes, specific = descriptions(folder), set(), [], set(), set()
        for when in dates(folder):
            try:
                said = list_of(folder, when)
            except Trouble:
                unreadable.append(when)
                continue
            needed = set()
            for entry in (part for e in said['files'] for part in archives(e)):
                key = entry['at'].lower()
                if (at := by_name.get(key)) and at.partition('/')[0] != LISTS:
                    needed.add(at)
                    if (date == when or at in targets) and entry.get('kind') in KINDS and (not entry.get('private') or entry['kind'] == HISTORY):
                        own.setdefault(key, [(entry['kind'], entry.get('name', ''))])
            if 'index' in said and (at := by_name.get(said['index']['at'].lower())) and at.startswith(SEALED + '/'):
                needed.add(at)
                indexes.add(at)
            if date == when:
                specific = needed
            elif date:
                shared.update(needed)
            elif not targets.isdisjoint(needed):
                affected.add(when)
        if date and not unreadable:  # A list we cannot read might still need any of these files.
            targets.update(specific - shared)
        gone = [what for at in sorted(targets) if (what := absent(at, own.get(at.lower(), [])))]
        histories = [at for at in sorted(targets) if at.startswith(HISTORY + '/') or (HISTORY, '') in own.get(at.lower(), ())]
        words = [told.history(at, there[at].st_size, PLACE / WORK / 'look') for at in histories]
        if (found := {word for x in words if x for word in told.words.which(x[0])}) and (mine := Here().words()) is not None:
            gone += label_of_words(found - mine)
        if histories:
            tidy(PLACE / WORK / 'look')
            told.save({at.lower() for at in there})
    plan = {'files': len(targets), 'bytes': sum(there[at].st_size for at in targets), 'dates': sorted(affected, reverse=True),
            'gone': gone, 'unreadable': unreadable, 'index': bool(indexes & targets), 'lists': all(at.startswith(LISTS + '/') for at in targets), **({'unknown': unsure} if everything else {})}  # unknown: files of which nobody can tell whether they are gone here.
    # Delete the list last. If the drive disappears partway through, the remaining files can still be restored.
    order = sorted(targets, key=lambda at: (at.startswith(LISTS + '/'), at in indexes, at))

    plan['confirm'] = digest([str(folder), date, plan, [(at, identity(there[at])) for at in order]])
    if 'confirm' in request:
        changed = Trouble('備份有變動，請重新確認要刪除的檔案。')
        if request['confirm'] != plan['confirm']:
            raise changed
        note = note_of(folder)  # So a list goes too when all that it still names was deleted by hand. What is only out of sight keeps it.
        with contextlib.suppress(OSError):
            PLACE.mkdir(parents=True, exist_ok=True)
            put(PLACE / CLEARED, json.dumps({'folder': str(folder), **note, 'removed': sorted({*note.get('removed', ()), *(at.lower() for at in order if not at.startswith(LISTS + '/'))})}, ensure_ascii=False))
        for n, at in enumerate(order):
            try:
                path = regular(folder, at)
                if not path or identity(path.lstat()) != identity(there[at]):
                    raise changed
                path.unlink()
            except (Trouble, OSError) as exc:
                if not n:
                    raise
                raise Halfway(f'刪掉 {n:,} 個檔案之後停下來了。{reason(exc)}') from None
        if everything:
            drop_halves(folder)
    return plan


def opened(source, entry, goal, password, tick=lambda count: None):
    """Write what is in this locked file to goal. False when the password is wrong. Unreadable when it is not what the list says."""
    locked = goal.with_suffix('.locked')
    try:
        if carry(source, locked, tick) != entry['sha256']:
            raise Unreadable('內容和清單上的不同')
        return secret.unlock(locked, goal, password)
    finally:
        locked.unlink(missing_ok=True)


def index_of(folder, told, password, work, tick=lambda count: None):
    """{its place: {'size', 'sha256', 'files': [[kind, name, what tells its content]]}} of what is locked in the backup with this list. {} with another password."""
    goal = work / 'index.zip'
    try:
        if not (source := regular(folder, told['index']['at'])):
            raise ValueError('不在備份的資料夾裡')
        if not opened(source, told['index'], goal, password, tick):
            return {}
        with zipfile.ZipFile(goal) as z:
            return json.loads(z.read(INDEX))
    except (KeyError, ValueError, zipfile.BadZipFile) as exc:
        raise Unreadable from exc
    finally:
        goal.unlink(missing_ok=True)


def names_in(folder, date, password):
    """[(place, kind, name)] of what is locked in one backup, or [] when nobody can tell. Only for the eyes of the person: the file is not checked, and nothing of it goes to the disk."""
    with contextlib.suppress(Trouble, OSError, KeyError, TypeError, ValueError, struct.error, zipfile.BadZipFile, NotImplementedError):
        if password and (source := regular(folder, list_of(folder, date)['index']['at'])):
            with secret.view(source, password) as file:
                if file:
                    with zipfile.ZipFile(file) as z:
                        return [(place, kind, name) for at, about in json.loads(z.read(INDEX)).items() for kind, name, same in about['files'] for place in ([part['at'] for part in same] if kind == VIDEOS else [at])]
    return []


def batches(pieces):
    """What is stored in one go: a package of pictures, or a single piece."""
    pack, size = [], 0
    for piece in pieces:
        if pack and (piece.kind != pack[0].kind or size + piece.bytes > PACK):
            yield pack
            pack, size = [], 0
        if piece.kind in PACKED:
            pack.append(piece)
            size += piece.bytes
        else:
            yield [piece]
    if pack:
        yield pack


class Shelf:
    """One backup on its way into the folder."""

    def __init__(self, job, say, stop):
        self.name, self.path, self.stop, self.say = job['folder'], far(job['folder']), stop, say
        self.half = self.path / f".{job.get('id') or 'NoctQ'}.part"  # Always the same name, so a backup that was cut off leaves no more than this one.
        self.lock, self.password, self.choices = job.get('lock'), job.get('password'), Choices(job['folder'], bool(job.get('lock') or job.get('password')), job.get('lock'))
        self.date, self.work, self.id = moment(), PLACE / WORK / 'now', str(job.get('id') or '')
        self.told, self.saved = 0, time.monotonic()
        self.progress = {'done': 0, 'total': 0, 'files': 0, 'bytes': 0, 'text': ''}
        try:
            self.path.mkdir(parents=True, exist_ok=True)
            self.there = listed(self.path)
        except OSError as exc:
            raise Trouble(f'連不上備份的資料夾。{exc.strerror or exc}') from exc
        with contextlib.suppress(OSError):
            self.half.unlink(missing_ok=True)  # A power cut may have left it, from before there was a password.
        drop_halves(self.name)
        shutil.rmtree(self.work, ignore_errors=True)
        self.work.mkdir(parents=True)
        self.entries, kept = book(self.name), known(PLACE / BOOK)
        kept = kept if kept.get('folder') == str(self.name) else {}
        self.index = kept.get('index')  # [its place, what is in it] of the newest index, so nobody has to open it to see that nothing changed.
        self.list = kept.get('list')  # The date of the last list from here. The newest one there may be from another workbench, or from a day when the clock was wrong.
        self.mine = kept['mine'] if 'mine' in kept else self.own_before() if kept else []  # The dates of the lists from here that do not say so.
        self.loose = kept.get('loose', {})  # {place: [its path, size, SHA-256]} of what this workbench put there, and no list names yet. A backup that ended before its list leaves it.
        if self.password and not any(e.get('lock') == self.lock and e['at'].startswith(SEALED + '/') for e in self.entries.values()):
            self.entries = {**self.entries, **self.locked_before()}  # The ones of another password give way, and those without any.
        self.known = {e['at'].lower(): e['sha256'] for e in self.entries.values() if self.whole(e)}

    def tick(self, count=0, **news):
        if self.stop.is_set():
            raise Stopped
        self.progress.update(news)
        self.progress['bytes'] += count
        if time.monotonic() - self.told > TELL:
            self.told = time.monotonic()
            self.say(self.progress)

    def own_before(self):
        """Which lists come from here, among those of a version that did not write it down. Two workbenches never share their settings or their history,
        so a list is from here when it has one of these files in common with what this computer noted, or with a later list from here."""
        ties, mine = {e['at'].lower() for kind in (SETTINGS, HISTORY) if (e := self.entries.get(f'{kind}/')) and e.get('stamp')}, []
        for date in dates(self.name):
            with contextlib.suppress(Trouble):
                told = list_of(self.name, date)
                spots = {e['at'].lower() for e in told['files'] if e.get('kind') in (SETTINGS, HISTORY)}
                if 'from' not in told and spots & ties:
                    mine.append(date)
                    ties |= spots
        return mine

    def from_here(self, told, date):
        return bool(date) and (date == self.list or date in self.mine or bool(self.id) and told.get('from') == self.id)

    def last(self, others):
        """(the last list from here, its date), or ({}, ''). With others the list of another workbench is better than none."""
        found = sorted((Path(at).stem for at in self.there if at.startswith(LISTS + '/')), reverse=True)
        foreign = {}, ''
        for date in [*([self.list] if self.list in found else []), *found]:
            with contextlib.suppress(Trouble):
                told = list_of(self.name, date)
                if self.from_here(told, date):
                    return told, date
                foreign = foreign if foreign[1] else (told, date)
        return foreign if others else ({}, '')

    def locked_before(self):
        """{key: entry} of the newest backup that this password opens. Another computer made it, or this one before it was set up anew."""
        for date in dates(self.name):
            try:
                told = list_of(self.name, date)
                if 'index' in told and (source := regular(self.name, told['index']['at'])) and secret.fits(source, self.password):
                    return {f'{kind}/{name}': {'kind': kind, 'name': name, 'same': same, 'stamp': '', 'at': at, 'size': about['size'], 'sha256': about['sha256'], 'lock': self.lock}
                            for at, about in index_of(self.name, told, self.password, self.work).items() for kind, name, same in about['files']}
            except (Trouble, Unreadable, OSError, KeyError, ValueError, zipfile.BadZipFile):  # An older one may be whole.
                continue
        return {}

    def whole(self, entry):
        """Whether its file is still there, and as long as it was. Google Drive tells an older size for a moment, so the file itself is asked before that counts."""
        at = entry['at'].lower()
        if self.there.get(at, entry['size']) != entry['size']:
            with contextlib.suppress(OSError):
                if source := regular(self.name, entry['at']):
                    self.there[at] = source.stat().st_size
        return self.there.get(at) == entry['size']

    def kept(self, piece, key=None):
        """What is stored for this piece and still there, or None. What was locked with another password does not count."""
        entry = self.entries.get(key or piece.key)
        return entry if (entry and entry['at'].startswith(SEALED + '/') == piece.private and entry.get('lock') == (self.lock if piece.private else None)
                         and all(self.whole(part) for part in archives(entry))) else None

    def sure(self, piece):
        """Stop here when this file may not go out as it is any more."""
        private = self.choices.private(piece)
        if private and not piece.private:
            raise Turned
        if piece.private and not self.password:
            raise Held

    def put(self, copy, at, sure=lambda: None):
        """Copy a file into the folder, unless the same lies there under its name. Returns what the list says about it."""
        if at.lower() in self.there:
            mine, (base, suffix) = fingerprint(copy), os.path.splitext(at)

            def free(name):
                there = (name + suffix).lower()
                return there not in self.there or (self.known.get(there) or fingerprint(self.path / (name + suffix))) == mine
            at = first_free(base, free) + suffix
            if at.lower() in self.there:
                return {'at': at, 'size': copy.stat().st_size, 'sha256': mine}
        sure()
        try:
            sha = carry(copy, self.half, self.tick)
            (self.path / at).parent.mkdir(exist_ok=True)
            sure()
            finish(self.half, self.path / at)
        finally:
            self.half.unlink(missing_ok=True)
        size = copy.stat().st_size
        self.there[at.lower()], self.known[at.lower()] = size, sha
        self.loose[at.lower()] = [at, size, sha]
        self.progress['files'] += 1
        return {'at': at, 'size': size, 'sha256': sha}

    def seal(self, fill):
        """Lock the zip that fill(zip) writes, when it returns something. The locked file, or None."""
        try:
            with zipfile.ZipFile(self.work / secret.INNER, 'w', strict_timestamps=False) as z:
                held = fill(z)
            if not held:
                return None
            secret.lock(self.work / secret.INNER, self.work / 'locked.zip', self.password)
            return self.work / 'locked.zip'
        except OSError as exc:
            if full(exc):
                raise Trouble('這台電腦的磁碟空間不夠，沒辦法準備要備份的檔案。') from exc
            raise Unreadable from exc
        finally:
            (self.work / secret.INNER).unlink(missing_ok=True)

    def store_pack(self, pieces, done):
        """Lock these pictures into one package, without those that are in another one already. Returns the ones that could not be read."""
        self.sure(pieces[0])
        fresh, lost = {}, []

        def fill(z):
            for n, piece in enumerate(pieces):
                self.tick(text=piece.kind, done=done + n)
                try:
                    with piece.path.open('rb') as file, eased(file):
                        info, data = zipfile.ZipInfo.from_file(piece.path, piece.key, strict_timestamps=False), file.read()
                except OSError:
                    lost.append(piece)
                    continue
                same, last = hashlib.sha256(data).hexdigest(), self.kept(piece)
                if last and last.get('same') == same:  # Only its time is another one.
                    self.entries[piece.key] = {**last, 'stamp': piece.stamp}
                    continue
                z.writestr(info, data)
                fresh[piece.key] = {'kind': piece.kind, 'name': piece.name, 'stamp': piece.stamp, 'same': same, 'lock': self.lock}
            return fresh
        if copy := self.seal(fill):
            place = self.put(copy, f'{SEALED}/{uuid.uuid4().hex}.zip', functools.partial(self.sure, pieces[0]))
            self.entries |= {key: {**entry, **place} for key, entry in fresh.items()}
            self.save()  # Or a power cut makes this package once more.
        return lost

    def store_video(self, piece):
        """Keep one package per video. If only the words change, reuse the package with the movie.
        The locked index says which members of each package still belong to this date."""
        last = self.entries.get(piece.key, {})
        old, fresh = [], {}
        if last.get('lock') == self.lock and last.get('at', '').startswith(SEALED + '/'):
            stamps = last['stamp'] or {}  # A locked index from another computer has no local times.
            for part in last['same']:
                if not self.whole(part):
                    continue
                keep = {}
                for name, sha in part['members'].items():
                    try:
                        if name in piece.stamp and (stamps.get(name) == piece.stamp[name] or fingerprint(piece.path / name) == sha):
                            keep[name] = sha
                    except OSError as exc:
                        raise Unreadable from exc
                if keep:
                    old.append({**part, 'members': keep})
        kept = {name for part in old for name in part['members']}

        def fill(z):
            for name in piece.stamp:
                if name in kept:
                    continue
                path, sha = piece.path / name, hashlib.sha256()
                info = zipfile.ZipInfo.from_file(path, f'{piece.key}/{name}', strict_timestamps=False)
                with path.open('rb') as file, eased(file), z.open(info, 'w') as out:
                    for data in pieces_of(file):
                        self.tick()
                        sha.update(data)
                        out.write(data)
                fresh[name] = sha.hexdigest()
            if any(version((piece.path / name).stat()) != stamp for name, stamp in piece.stamp.items()):
                raise Unreadable('影片正在變動')
            return fresh

        if copy := self.seal(fill):
            place = self.put(copy, f'{SEALED}/{uuid.uuid4().hex}.zip', functools.partial(self.sure, piece))
            old.insert(0, {**place, 'members': fresh})
        return {'kind': VIDEOS, 'name': piece.name, 'stamp': piece.stamp, 'same': old, 'lock': self.lock,
                **{k: old[0][k] for k in ('at', 'size', 'sha256')}}

    def store(self, piece):
        try:
            return self.store_as_it_is(piece)
        except Turned:
            piece.private = True
            return self.store_as_it_is(piece)

    def store_as_it_is(self, piece):
        self.sure(piece)
        if piece.kind == VIDEOS and piece.path:
            return self.store_video(piece)
        if piece.kind in TWIN and (twin := self.kept(piece, f'{TWIN[piece.kind]}/{piece.name}')) and twin.get('stamp') == piece.stamp:
            return {**twin, 'kind': piece.kind}  # It lies there already.
        entry = {'kind': piece.kind, 'name': piece.name, 'stamp': piece.stamp}
        copy, file = piece.path, piece.name
        if copy:
            entry['made'] = copy.stat().st_mtime
            if piece.private:  # The names in the folder tell nothing, so this is how a file that is there already is known.
                try:
                    entry['same'] = fingerprint(copy)
                except OSError as exc:
                    raise Unreadable from exc
        else:
            copy, file = self.work / 'new.zip', f'{plain(piece.name)} {self.date}.zip' if piece.name else f'{self.date}.zip'
            try:
                piece.make(copy)
            except OSError as exc:
                if full(exc):
                    raise Trouble('這台電腦的磁碟空間不夠，沒辦法準備要備份的檔案。') from exc
                raise Unreadable from exc
            entry['same'] = contents(copy)
        if 'same' in entry and (last := self.kept(piece)) and last.get('same') == entry['same']:
            return {**last, 'stamp': piece.stamp}
        self.tick()
        at = f'{piece.kind}/{file}'
        if piece.private:
            copy, at, entry['lock'] = self.seal(lambda z: z.write(copy, at) or True), f'{SEALED}/{uuid.uuid4().hex}.zip', self.lock
        return {**entry, **self.put(copy, at, functools.partial(self.sure, piece))}

    def save(self):
        put(PLACE / BOOK, json.dumps({'folder': self.name, 'entries': self.entries, 'index': self.index, 'list': self.list, 'mine': self.mine, 'loose': {place: about for place, about in self.loose.items() if place in self.there}}, ensure_ascii=False))
        self.saved = time.monotonic()

    def index_of(self, told):
        """What the index of this list says, or {}."""
        with contextlib.suppress(Unreadable, OSError, IndexError, struct.error, NotImplementedError):
            return index_of(self.name, told, self.password, self.work) if self.password and 'index' in told else {}
        return {}

    def go_on(self, last, date, marks, others, files, index):
        """Take over what the last list says about these kinds. Returns how many of them are missing in the new one.
        What comes from another workbench goes on belonging to that one, see Broom."""
        owner = {} if self.from_here(last, date) else {'from': str(last.get('from', ''))}
        before, names, used, lost = len(files), self.index_of(last), {part['at'].lower() for e in files for part in archives(e)}, 0
        if 'index' in last and not names:  # Such as after a new password. The older list still brings them back, and this one says that it lacks them.
            lost = sum(e.get('files') or 1 for e in last['files'] if e.get('private') and e.get('kind') in others)
        for e in last.get('files', ()):
            with contextlib.suppress(KeyError, IndexError, TypeError):
                about = names[e['at']] if e.get('private') else None
                kind, name = about['files'][0][:2] if about else (e['kind'], e['name'])
                if kind in others and (about or not marked(marks, kind, name)) and all(part['at'].lower() not in used and self.whole(part) for part in archives(e)):
                    files.append({**owner, **e})
                    if about:  # Another computer may have marked it. That holds until the person takes the mark away here.
                        free = kind not in LOCKED and not marked(marks, kind, name) and ('open' in about or freed(marks, kind, name))
                        index[e['at']] = {**{k: v for k, v in about.items() if k != 'open'}, **({'open': True} if free else {})}
        return lost + (last['missing'] if len(files) > before else 0)

    def close(self, pieces, left, others=()):
        """The list of this backup, when it is not the same as the last one. What is locked has no name in it. The index has the names.
        Returns {'at', 'files', 'index'} of the list that holds now, or None when there is nothing to tell.

        others: kinds that the person wants too, but this backup was not asked to look at. The list goes on with what the last one says about them.
        Otherwise the newest list, which is the first that a restore shows, would lack nearly everything."""
        files, index, lines = [], {}, {}
        for kind in {*(p.kind for p in pieces), *others}:
            self.choices.look(kind)
        marks = Marks(self.choices.look())
        for p in pieces:
            p.open = p.kind not in LOCKED and not marked(marks, p.kind, p.name)
            p.private = p.private or self.choices.everything or not p.open
            if not (e := self.kept(p)):
                continue
            if not p.private:
                files.append({k: v for k, v in e.items() if k not in ('stamp', 'lock')})
                continue
            if (at := e['at']) not in index:
                index[at] = {'size': e['size'], 'sha256': e['sha256'], 'files': [], **({'open': True} if p.open else {})}
                files.append({'private': True, **({'kind': p.kind, 'files': 0} if p.kind in SPOKEN else {}), **{k: e[k] for k in ('at', 'size', 'sha256')}})
                lines[at] = files[-1]
                if p.kind == VIDEOS and len(e['same']) > 1:
                    lines[at]['more'] = [{k: part[k] for k in ('at', 'size', 'sha256')} for part in e['same'][1:]]
            index[at]['files'].append([p.kind, p.name, e.get('same')])
            if p.kind in SPOKEN:
                lines[at]['files'] += 1
        last, date = self.last(others)
        if others and last:
            left = max(left, self.go_on(last, date, marks, others, files, index))
        if not self.from_here(last, date):
            last = {}  # Each workbench has lists of its own, so nobody takes the things of the one for older versions of the other.
        if not files:
            return None

        def lines_of(told):
            return told.get('missing'), sorted(told.get('files', ()), key=lambda e: e['at'])
        now, at, words = {'missing': left, 'files': files}, last.get('index', {}).get('at', ''), names_of(index)
        fresh = lines_of(last) != lines_of(now) or bool(index) and at.lower() not in self.there
        if not fresh and index and self.index != [at, words]:
            fresh = names_of(self.index_of(last)) != words  # Such as a mark that was made or taken away.
        if fresh:
            self.stop = threading.Event()  # It is small, and without it the files that did get there cannot be restored.
            if index:
                names = json.dumps(index, ensure_ascii=False, separators=(',', ':'))
                now['index'] = self.put(self.seal(lambda z: z.writestr(INDEX, names, zipfile.ZIP_DEFLATED) or True), f'{SEALED}/{uuid.uuid4().hex}.zip')
                at = now['index']['at']
            text = json.dumps({'date': self.date, 'NoctQ': VERSION, 'from': self.id, **now}, ensure_ascii=False, separators=(',', ':'))
            with zipfile.ZipFile(self.work / 'list.zip', 'w', zipfile.ZIP_DEFLATED) as z:
                z.writestr(LISTS + '.json', text)
        place = self.put(self.work / 'list.zip', f'{LISTS}/{self.date}.zip')['at'] if fresh else f'{LISTS}/{date}.zip'
        if index and self.index != [at, words] or self.list != Path(place).stem:
            self.index, self.list = [at, words] if index else self.index, Path(place).stem
            for spot in (place.lower(), at.lower(), *(part['at'].lower() for e in files for part in archives(e))):
                self.loose.pop(spot, None)
            self.save()
        return {'at': place, 'index_at': at if index else '', 'files': files, 'index': index}


NOTHING = {'cleared': 0, 'freed': 0, 'unknown': 0}


class Broom:
    """After a backup that went well, this takes away the files whose content lies in the folder once more. The person chooses how far it goes, see OLD:

    same: only what has the same content. That is what was there before there was a password.
    newest: also the older versions of what changes, see NEWER.
    all: nothing.

    A file goes only when everything in it is known, and each single thing in it is in the list that was just made, in a file that is whole, and
    locked when there is a password. So what the person deleted on the computer, or does not back up any more, stays. So does the newest list
    that names it, because nothing comes back without a list. When in doubt, a file stays.

    Several workbenches may use one folder. A newer version counts only against what lists from here alone name: the training of another one has
    the same name and is another training. And all that the newest list of another one names stays as it is. Otherwise each of them would take
    away the copy of the other, in turn or at the same moment.

    A file that was found damaged, see read_again(), stays too: the person was told about it and decides. It never counts as the copy that makes another one needless.

    A history goes by what is in it, whoever made it: when every picture, conversation and sentence in it is in the history of today or in a newer one that stays.

    A place is a path in the folder in small letters. A thing is (kind, name), or (kind, name, file) for one file of a video. A line says what lies where, see Told."""

    def __init__(self, shelf, pieces, new, looked, stop):
        """looked: the kinds that this backup looked at. Of the others it only repeats what an older list says, so nothing there is a newer version."""
        self.shelf, self.pieces, self.new, self.looked, self.stop = shelf, {p.key: p for p in pieces}, new, looked, stop
        self.mode, self.out, self.sums = shelf.choices.now.get('old', OLD[0]), {**NOTHING, 'bare': 0}, {}
        self.locked, self.told = shelf.choices.everything, Told(shelf.name, shelf.lock, shelf.password)
        self.note, self.hurt = note_of(shelf.name), {*damaged(shelf.name)}
        self.swept, self.removed, self.late, self.asked = {**self.note.get('places', {})}, {*self.note.get('removed', ())}, False, {}

    def tick(self, **news):
        """The person may stop it, choose something else or change the password at any time."""
        now = self.shelf.choices.look()
        if self.stop.is_set() or now.get('old', OLD[0]) != self.mode:
            raise Stopped
        self.shelf.tick(**news)

    def run(self):
        if self.mode not in OLD[:2]:  # A newer version may know a choice that this one does not. Then nothing goes either.
            return
        self.shelf.progress.update(done=0, total=0, text='整理舊的檔案')
        self.tick()
        self.shelf.say(self.shelf.progress)
        self.files = {at.lower(): (at, info) for at, info in stored(self.shelf.path)}
        self.shelf.there = {place: info.st_size for place, (_, info) in self.files.items()}
        if self.note.get('seen') == self.seen():
            self.out['unknown'] = self.note.get('unknown', 0)
            return  # Nothing is different since the last time.
        try:
            self.read()
            self.judge()
            self.histories()
            self.walk()
            self.sweep()
        finally:
            self.told.save(self.files.keys())

    def seen(self):
        late = sorted(key for key in self.pieces if not self.current(key))
        return digest([self.mode, self.shelf.lock, self.new['at'], sorted(self.looked), late, sorted((place, version(info)) for place, (_, info) in self.files.items())])

    # ---------- what is known ----------
    def read(self):
        """What the new backup has, and what the lists, the indexes and the book of this computer say about all other files."""
        new, parts, told = self.new, [part for e in self.new['files'] for part in archives(e)], self.told
        whole = {part['at'].lower() for part in parts if self.shelf.whole(part)} - self.hurt
        self.kept = {new['at'].lower(), new['index_at'].lower(), *(part['at'].lower() for part in parts)}
        self.have, self.facts, self.days, self.masks = {}, {}, {}, {}  # have: {thing: {content: {places}}}
        self.newest = [*(told_in(new['index']) if self.locked else told_openly(new['files']))]
        for place, thing, same, _ in self.newest:
            if place in whole and same:
                self.have.setdefault(thing, {}).setdefault(same, set()).add(place)
        self.held, by, latest = told.lined([*told_openly(new['files']), *told_in(new['index'])]), {}, {}
        lines, self.other = self.held, 0
        self.lists = sorted((Path(at).stem for at, _ in self.files.values() if at.startswith(LISTS + '/')), reverse=True)
        for n, date in enumerate(self.lists):
            self.tick(done=n, total=len(self.lists))
            self.days[date] = day = told.day(date, self.files[f'{LISTS}/{date}.zip'.lower()][1])
            if not day:  # Nobody knows what it wants to keep, so it stays.
                continue
            index = told.index(day) if self.locked and self.mode == 'newest' else None if day.index else 0
            if index is None and day.sealed and (self.mode == 'same' or not self.locked) and (told.fits(day) is False or not self.locked):
                self.other |= day.sealed | told.places.of([day.index])
            self.masks[date] = None if index is None else day.lines | index
            lines |= day.lines | (index or 0)
            who, own = self.shelf.id if date == self.shelf.list or date in self.shelf.mine else day.owner, day.named
            for owner, named in day.lent.items():
                own &= ~named
                by[owner] = by.get(owner, 0) | named
            by[who] = by.get(who, 0) | own
            if who != self.shelf.id or not who:
                latest.setdefault(who, date)
        self.shelf.progress.update(done=0, total=0)
        self.latest = {*latest.values()}  # The newest list of each other workbench. Those that do not say whose they are count as one.
        self.here = {*told.places.which(by.get(self.shelf.id, 0) if self.shelf.id else 0)}
        self.foreign = {place for who, named in by.items() if who != self.shelf.id or not who for place in told.places.which(named)}
        self.theirs = {place for date in self.latest for place in told.places.which(self.days[date].named)}
        self.learn((place, thing, same, size) for place, same, size, *thing in told.lines.which(lines))
        for at, size, sha in self.shelf.loose.values():
            kind, _, name = at.rpartition('/')
            if kind in FILES:  # Nobody reads a whole LoRA only to know what it is.
                self.learn(told_openly([{'kind': kind, 'name': name, 'at': at, 'size': size, 'sha256': sha}]))
        for e in self.shelf.entries.values():
            if not e['at'].startswith(SEALED + '/'):
                self.learn(told_openly([e]))
            elif self.locked and e.get('lock') == self.shelf.lock:
                self.learn(told_in({e['at']: {'size': e['size'], 'files': [[e['kind'], e['name'], e.get('same')]]}}))

    def learn(self, lines):
        for place, thing, same, size in lines:
            if place in self.files and self.files[place][1].st_size == size:  # Otherwise something else lies there now, or half of it.
                self.facts.setdefault(place, {}).setdefault(tuple(thing), set()).add(same)

    def newer(self, thing, place):
        """Whether the new backup has a newer version of what lies here, and that is enough."""
        return (self.mode == 'newest' and thing in self.have and thing[0] in self.looked and place in self.here and place not in self.foreign
                and thing[0] != HISTORY and (thing[0] in NEWER or thing[2:] == VIDEO_FILES[:1]))

    def twice(self, thing, same, place):
        return same in self.have.get(thing, ()) or self.newer(thing, place)

    def young(self, info):
        """A file that no list names may belong to a backup that is still on its way, from another workbench or through a cloud drive."""
        if time.time() - info.st_mtime < YOUNG:
            self.late = True  # So the next backup looks once more, though nothing is different then.
            return True

    # ---------- which files can go ----------
    def judge(self):
        aside = self.kept | self.hurt | {day.index for day in self.days.values() if day}
        named = self.here | self.foreign | {e['at'].lower() for e in self.shelf.entries.values()}
        self.gone, self.strays, self.words = set(), [], set()
        for place, (at, info) in self.files.items():
            kind = at.rpartition('/')[0]
            if kind == LISTS or place in aside or kind == SEALED and self.mode == 'same':
                continue
            self.tick()
            listed = place in named or not kind  # A copy of a style in use is in no list.
            if kind == SEALED and not listed and place not in self.facts:
                self.strays.append(place)
                continue
            if self.mode == 'newest' and (kind == HISTORY or {thing[0] for thing in self.facts.get(place, ())} == {HISTORY}):
                self.words.add(place)
                continue
            verdict = self.verdict(at, info)
            if verdict is None:
                self.out['unknown'] += 1
            elif verdict and place not in self.theirs and (listed or place in self.shelf.loose or not self.young(info)):
                self.gone.add(place)
        if self.mode == 'same':
            fits = {place for date, day in self.days.items() if day and self.told.fits(day) for place in self.told.places.which(day.sealed)}
            self.out['unknown'] += len({*self.told.places.which(self.other)} & self.files.keys() - fits - self.kept)

    def verdict(self, at, info):
        """Whether everything in this file is in the new backup. None when nobody knows what is in it."""
        kind, facts = at.rpartition('/')[0], self.facts.get(at.lower(), {})
        if not kind:
            return self.used(at, info)
        if kind != SEALED and (not facts or any(None in same for same in facts.values())):
            facts = self.opened(at, info) or facts
        if not facts:
            return None
        if not all(self.twice(thing, one, at.lower()) for thing, same in facts.items() for one in same):
            return False
        return True if kind != SEALED or self.complete(at, info, facts) else None

    def opened(self, at, info):
        """The same as facts of a small zip that is not locked and that no list knows. Only its name tells that a backup put it there."""
        kind, _, file = at.rpartition('/')
        dated = re.fullmatch(rf'(.* )?{DATE.pattern}\.zip', file)
        with contextlib.suppress(OSError, IndexError, ValueError, zipfile.BadZipFile):
            if dated and kind in NEWER and info.st_size <= SMALL and (path := regular(self.shelf.name, at)):
                with zipfile.ZipFile(path) as z:
                    name = z.namelist()[0].partition('/')[0] if kind in (LOOKS, TRAININGS) else ''
                if (dated[1] or '') != (plain(name) + ' ' if name else ''):
                    return None
                found = {(kind, name): {contents(path)}}
                self.facts[at.lower()] = found
                return found

    def complete(self, at, info, facts):
        """Whether these are all that is in a locked file. An index names only what was still there at its date, so a package may hold more."""
        if not any(thing[0] in (*PACKED, VIDEOS) for thing in facts):
            return len(facts) == 1  # Everything else is locked alone.
        if far_away(info):
            return False
        with contextlib.suppress(OSError, ValueError, struct.error, zipfile.BadZipFile, NotImplementedError):
            with secret.view(regular(self.shelf.name, at), self.shelf.password) as file:
                if file:
                    with zipfile.ZipFile(file) as z:
                        return {tuple(name.split('/')) for name in z.namelist()} <= facts.keys()
        return False

    def used(self, at, info):
        """The same for a copy that was made when a style was taken into use. Its style and every LoRA in it have to be there."""
        if far_away(info):
            return None
        try:
            with zipfile.ZipFile(regular(self.shelf.name, at)) as z:
                parts = [(i, i.filename.split('/')[1:]) for i in z.infolist()]
                if len({i.filename.partition('/')[0] for i, _ in parts}) != 1 or not {belongs(inner) for _, inner in parts} <= {ABOUT, SHOTS, RECIPES, RESULTS}:
                    return None
                about = json.loads(z.read(next(i for i, inner in parts if inner == [ABOUT])))
                recipes = {inner[1]: json.loads(z.read(i)) for i, inner in parts if inner[0] == RECIPES}
        except (AttributeError, IndexError, StopIteration, OSError, ValueError, RuntimeError, NotImplementedError, zipfile.BadZipFile, zlib.error):
            return None
        styles = [name for name in (thing[1] for thing in self.have if thing[0] == LOOKS) if name == parts[0][0].filename.partition('/')[0] or (said(name) or {}).get('name') == about.get('name')]
        if self.mode == 'same' or self.foreign or LOOKS not in self.looked:  # Nobody can tell which workbench such a copy is from.
            shots = {(i.file_size, i.CRC) for i, inner in parts if inner[0] == SHOTS}
            styles = [name for name in styles if self.alike(name, about, shots)] if all(self.learned(*x) for x in recipes.items()) else []
        return bool(styles) and all(self.weighs(inner[1], i.file_size, i.CRC) for i, inner in parts if inner[0] == RESULTS)

    def current(self, key):
        """The piece on this computer that was stored as it is now, or None."""
        piece, entry = self.pieces.get(key), self.shelf.entries.get(key)
        return piece if piece and entry and entry.get('stamp') == piece.stamp else None

    def weighs(self, file, size, crc):
        """Whether the new backup has this LoRA. The zip knows only its CRC, so the file on this computer is read once more. The one in the backup is the same."""
        piece = self.current(f'{WEIGHTS}/{file}') or self.current(f'{OTHERS}/{file}')
        if not piece or not piece.path or piece.bytes != size or (WEIGHTS, file) not in self.have:
            return False
        try:
            if file not in self.sums:
                self.tick()
                with piece.path.open('rb') as f, eased(f):
                    self.sums[file] = checksum(f) if version(os.fstat(f.fileno())) == piece.stamp else None
        except OSError:
            return False
        return self.sums[file] == crc

    def alike(self, name, about, shots):
        """Whether the style on this computer says the same and has these pictures, and is in the new backup like that."""
        try:
            parts = parts_of(name)
            if not (piece := self.current(f'{LOOKS}/{name}')) or changing(LOOKS, name, True, parts).stamp != piece.stamp or style_of(said(name)) != style_of(about):
                return False
            mine = set()
            for path, inner in parts:
                if inner.startswith(SHOTS + '/'):
                    with path.open('rb') as f:
                        mine.add((path.stat().st_size, checksum(f)))
            return shots <= mine
        except (OSError, TypeError, ValueError):
            return False

    def learned(self, file, told):
        """Whether the training that this recipe belongs to is in the new backup, and still says all of it. See recipe() in noctq_autobackup.py."""
        name = re.sub(r'-v\d+\.json$', '', file)
        if not self.current(f'{TRAININGS}/{name}') or (TRAININGS, name) not in self.have:
            return False
        mine, writer = known(HOME / name / RECIPES / file), '寫描述'
        return (isinstance(told, dict) and all(mine.get(k) == v for k, v in told.items() if k not in ('圖片張數', writer))
                and (writer not in told or isinstance(mine.get(writer), dict) and told[writer].items() <= mine[writer].items()))

    def histories(self):
        """Which histories can go. The size, the date and the names of the pictures tell nothing about the words in one, so each is opened once, see Told.history()."""
        self.keepers = {next(iter(places)) for places in self.have.get((HISTORY, ''), {}).values()}
        held, order = 0, dict.fromkeys(place for date in self.lists for place in self.told.places.which(self.days[date].named if self.days[date] else 0) if self.words and place in self.words)
        for place in self.keepers if self.words else ():
            words = self.look_into(place)
            if words is None:  # Then nobody knows what the others have more.
                self.out['unknown'] += len(self.words)
                return
            held |= words[1]
        for place in [*order, *(place for place in self.words if place not in order)]:
            self.tick()
            words = self.look_into(place)
            if words is None:
                self.out['unknown'] += 1
                continue
            if words[0] & ~held or not self.keepers or place in self.theirs or place not in order and self.young(self.files[place][1]):
                held |= words[1]
                self.keepers.add(place)
            else:
                self.gone.add(place)

    def look_into(self, place):
        at, info = self.files[place]
        return self.told.history(at, info.st_size, self.shelf.work)

    # ---------- which lists can go ----------
    def walk(self):
        """From the newest list to the oldest: one stays when it names something that is in no newer list that stays. What it names may be out of sight
        for a moment, as on a cloud drive. It only counts for gone when the workbench took it away, or the person did.

        same: only the lists that lost a file are looked at. The others still bring back their day as it was."""
        told, self.old_lists, self.old_indexes = self.told, set(), set()
        gone = self.gone | (self.swept.keys() | self.removed) - self.files.keys()
        out = told.lines.of(line for line in [*told.lines.things] if line[0] in gone or line[3] == VIDEOS and self.newer(line[3:], line[0]))
        lost, named, indexes = told.places.of(gone), told.places.of(part['at'].lower() for e in self.new['files'] for part in archives(e)), set()
        for date in self.lists:
            place, day = f'{LISTS}/{date}.zip'.lower(), self.days[date]
            if place in self.kept:
                continue
            if day is None:
                self.out['unknown'] += 1
                continue
            lines = self.masks[date]
            own, hidden = (day.lines if lines is None else lines) & ~out, day.sealed & ~lost if lines is None else 0
            if lines is None and day.index not in self.files and day.index in self.swept:  # This very list was on its way out when something ended it.
                hidden &= ~named
            if own & ~self.held or hidden or date in self.latest or self.mode == 'same' and not day.named & lost:
                self.held |= own
                named |= day.named
                indexes.add(day.index)
                self.out['unknown'] += lines is None and self.mode == 'newest' and day.index in self.files
                continue
            self.old_lists.add(place)
            self.old_indexes |= {day.index} & self.files.keys()
        self.old_indexes -= self.kept | indexes | self.hurt
        for place in self.strays:  # Locked files that no list knows. A backup that a power cut ended leaves an index without its list.
            if place not in self.shelf.loose and self.young(self.files[place][1]):
                continue
            index = self.stray(place)
            if index is None:
                self.out['unknown'] += 1
            elif None not in self.days.values() and not told.lined(line for line in told_in(index) if line[0] not in gone) & ~self.held:
                self.old_indexes.add(place)

    def stray(self, place):
        """What this file says when it is an index, or None."""
        at, info = self.files[place]
        with contextlib.suppress(OSError, ValueError, KeyError, struct.error, zipfile.BadZipFile, NotImplementedError):
            if self.locked and not far_away(info):
                with secret.view(regular(self.shelf.name, at), self.shelf.password) as file:
                    if file:
                        with zipfile.ZipFile(file) as z:
                            return json.loads(z.read(INDEX)) if z.namelist() == [INDEX] else None

    # ---------- and off they go ----------
    def remember(self, places, **more):
        """Which places the workbench cleared away, so an older date does not say that files are missing."""
        put(PLACE / CLEARED, json.dumps({'folder': self.shelf.name, 'places': places, 'removed': sorted(self.removed), **more}, ensure_ascii=False))

    def still(self, place):
        """Whether this file is there with all of its bytes. The disk itself is asked, and once a second is enough."""
        moment = time.monotonic()
        if place not in self.asked or moment - self.asked[place][0] > 1:
            at, info = self.files[place]
            path = regular(self.shelf.name, at)
            self.asked[place] = moment, bool(path) and path.stat().st_size == info.st_size
        return self.asked[place][1]

    def covered(self, place):
        """Right before a file goes: whether each thing in it is still there once more. Another program may have worked in this folder meanwhile."""
        if place in self.words:
            return all(map(self.still, self.keepers))
        for thing, sames in self.facts.get(place, {}).items():
            have = self.have.get(thing, {})
            for same in sames:
                if not any(map(self.still, have.get(same) or {spot for spots in have.values() for spot in spots})):
                    return False
        return True

    def sweep(self):
        """The contents first, then the indexes, then the lists. So whatever ends it, all that is left can still be restored."""
        turns, there, date = (self.gone, self.old_indexes, self.old_lists), True, Path(self.new['at']).stem
        going = set().union(*turns)
        if going:
            if {Path(at).stem for at, _ in stored(self.shelf.path, (LISTS,))} != {*self.lists}:  # Another workbench ended a backup meanwhile, and may count on any of these.
                raise Stopped
            fresh = {place: '' if place in self.words else date for place in going}
            self.remember({**self.swept, **fresh})  # Before the first one goes.
        for places in turns:
            for place in sorted(places):
                self.tick()
                at, info = self.files[place]
                try:
                    if (path := regular(self.shelf.name, at)) and identity(path.lstat()) == identity(info) and (places is not self.gone or self.covered(place)):
                        path.unlink()
                        del self.files[place], self.shelf.there[place]
                        self.out['cleared'] += 1
                        self.out['freed'] += info.st_size
                        self.out['bare'] += not at.startswith(SEALED + '/')
                        continue
                except OSError:
                    if not self.shelf.path.is_dir():
                        raise
                there = False  # Another program holds it, or it is another file now.
            if not there:
                return  # A list stays as long as something that only it names may be there.
        left = [day for date, day in self.days.items() if day and f'{LISTS}/{date}.zip'.lower() in self.files]
        named, all_read = {place for day in left for place in (*self.told.places.which(day.named), day.index)}, None not in self.days.values()
        places = {place: when for place, when in {**self.swept, **(fresh if going else {})}.items() if place not in self.files and (place in named or not all_read)}
        self.removed = {place for place in self.removed if place not in self.files and (place in named or not all_read)}
        self.remember(places, seen=None if self.late else self.seen(), unknown=self.out['unknown'])


def backup(job, say=lambda told: None, stop=None):
    """job: {'folder', 'kinds', 'password', 'lock', 'id', 'others'}. What is private stands in the settings. Returns what the page shows about it.

    lock: another one for every password, so that a new password locks everything once more. Then one password opens all of a backup.
    Without a password, nothing that has to be locked is copied. 'waits' counts the marked ones among them.
    A lock without a password means that this computer cannot read it any more. Then nothing is copied until the person types it again.
    others: see close()."""
    shelf = Shelf(job, say, stop or threading.Event())
    try:
        now = shelf.choices.look()
    except Stopped:
        return {'stopped': True, 'changed': True}
    pieces, missed = gather(job['kinds'], Marks(now), shelf.choices.everything), []
    waits, pieces = [p for p in pieces if p.private and not p.open and p.kind not in LOCKED and not shelf.password], [p for p in pieces if not p.private or shelf.password]
    todo = [p for p in pieces if (shelf.kept(p) or {}).get('stamp') != p.stamp]
    problem, halted, changed, busy, left, count = '', False, False, None, len(todo), 0
    stop, new, broom = shelf.stop, None, None

    def why(exc):
        return f'備份的地方空間不夠，還有 {left} 個沒有存。做好的部分都留著。' if isinstance(exc, OSError) and full(exc) else str(getattr(exc, 'strerror', '') or exc)

    try:
        # The one of an older version stays, and tells something else.
        about = first_free(README[:-4], lambda n: not (path := shelf.path / f'{n}.txt').exists() or path.read_text('utf-8-sig', 'replace') == ABOUT_FILES)
        if not (shelf.path / f'{about}.txt').exists():
            (shelf.path / f'{about}.txt').write_text(ABOUT_FILES, 'utf-8-sig')
        for batch in batches(todo):
            piece, done, count = batch[0], count, count + len(batch)
            shelf.tick(text=piece.kind, done=done, total=len(todo))
            if piece.kind == TRAININGS and (running() or {}).get('name') == piece.name:  # A run is working on it. It comes along afterwards.
                busy = piece.name
                continue
            try:
                if piece.kind in PACKED:
                    lost = shelf.store_pack(batch, done)
                    missed += [f'{p.kind}「{p.name}」' for p in lost]
                    left -= len(batch) - len(lost)
                    continue
                shelf.entries[piece.key] = shelf.store(piece)
                left -= 1
            except Held:
                waits.append(piece)
            except (Unreadable, FileNotFoundError, sqlite3.Error, ValueError):
                if not shelf.path.is_dir():
                    raise OSError('備份的資料夾不見了') from None
                missed += [VIDEOS if p.kind == VIDEOS else f'{p.kind}「{p.name}」' for p in batch]
            if time.monotonic() - shelf.saved > SAVE:
                shelf.save()
    except Stopped as exc:
        halted, changed = True, isinstance(exc, Changed)
    except (OSError, Trouble) as exc:
        problem = why(exc)
    try:
        shelf.save()
        if shelf.password or not shelf.choices.everything:  # Otherwise nothing could be looked at, and a list would only tell less than the last one.
            new = shelf.close(pieces, left, job.get('others', ()))
    except Stopped:  # The list of a backup with other choices is written by the next one.
        halted = changed = True
    except (OSError, Trouble) as exc:
        problem = problem or why(exc)
    except Unreadable as exc:
        problem = problem or f'備份清單沒有存成。{reason(exc)}'
    try:
        if new and not (problem or halted or changed or stop.is_set()):
            broom = Broom(shelf, pieces, new, {*job['kinds']}, stop)
            broom.run()
    except (Stopped, OSError, Trouble):  # The backup is done. What could not be cleared away now is looked at again after the next one.
        pass
    except Exception:
        traceback.print_exc()
    finally:
        tidy(shelf.work)

    def going_on(**news):
        if stop.is_set():
            raise Stopped
        shelf.tick(**news)
    looked = {}
    try:
        if new and not (problem or halted or changed or job.get('others')):  # Not after a small one: a person waits for it, and the page does not tell how it went.
            looked = read_again(shelf.name, going_on)
    except (OSError, Trouble):  # The backup is done all the same. The next one tries it again.
        pass
    except Exception:
        traceback.print_exc()
    named = None
    with contextlib.suppress(OSError):
        named = open_lists(shelf.name, shelf.lock, shelf.password) if shelf.choices.everything else None
    return {**(broom.out if broom else NOTHING), **looked, 'named': named, 'files': shelf.progress['files'], 'bytes': shelf.progress['bytes'], 'used': sum(shelf.there.values()), 'waits': len(waits), 'busy': busy,
            'missed': missed, 'problem': problem, 'stopped': halted, 'changed': changed, 'exposed': exposed(shelf.name, Marks(shelf.choices.now), shelf.choices.everything)}


# ---------- older files are read again ----------
# A copy is read when it is made. A disk or a cloud drive can damage it later, and otherwise only a restore would find out.
# Nothing here changes or deletes a file of the backup. The person is told, and decides.
CHECKED = 'checked.json'
CHECK, REREAD = 256 << 20, 30 * 86400  # Bytes that are read again after one backup, and the seconds until it is the turn of the same file.


def checks(folder):
    """What is known from reading again: {'lists': the dates whose files are in it, 'files': {place: {'at', 'sha256', 'size', 'when', 'seen', 'bad'}}}.

    when: it was read or stored then. seen: which file it was, by its size and time. bad: it does not hold what its list says."""
    kept = known(PLACE / CHECKED)
    return kept if kept.get('folder') == str(folder) else {'folder': str(folder), 'lists': [], 'files': {}}


def damaged(folder):
    """{place: how it is written} of the files that do not hold what their list says. One that was deleted or replaced since does not count."""
    found = {}
    for place, about in checks(folder)['files'].items():
        with contextlib.suppress(OSError):
            if about.get('bad') and (path := regular(folder, about['at'])) and version(path.stat()) == about['seen']:
                found[place] = about['at']
    return found


def learned(folder, there):
    """checks() with the files of every list that is new since. there: {place: stat}. Only a list tells what a file has to hold.
    So a copy of a style that lies directly in the folder is not looked at."""
    kept = checks(folder)
    files, lists, now = kept['files'], {*kept['lists']}, {*dates(folder)}
    for date in sorted(now - lists):
        with contextlib.suppress(Trouble, KeyError, TypeError, AttributeError, ValueError):
            told, made = list_of(folder, date), time.mktime(time.strptime(date[:17], '%Y-%m-%d %H%M%S'))
            for part in (*(part for e in told['files'] for part in archives(e)), *([told['index']] if 'index' in told else [])):
                if files.get(part['at'].lower(), {}).get('sha256') != part['sha256']:  # Or something new has this name now.
                    files[part['at'].lower()] = {'at': part['at'], 'sha256': part['sha256'], 'size': part['size'], 'when': made}
            lists.add(date)
    kept['lists'] = sorted(lists & now)
    for place, about in [*files.items()]:
        if place not in there:  # A cloud drive may not show it for a moment, and its list is not read again.
            if time.time() - about.setdefault('gone', time.time()) > REREAD:
                del files[place]
            continue
        about.pop('gone', None)
        if about.get('seen', version(there[place])) != version(there[place]):  # Somebody replaced it.
            about.update(when=0)
            about.pop('bad', None)
            about.pop('seen')
    return kept


def holds_its_own(folder, about, tick):
    """Whether this file holds what its list says, or None when nobody can tell now. It is damaged only when a second look says so too."""
    for _ in range(2):
        try:
            if not (source := regular(folder, about['at'])):
                return None
            sha = hashlib.sha256()
            with source.open('rb') as file, eased(file):
                for part in pieces_of(file):
                    tick()
                    sha.update(part)
        except (OSError, Unreadable):
            return None
        if sha.hexdigest() == about['sha256']:
            return True
    return False


def read_again(folder, tick=lambda **news: None):
    """Read some of the older files again, first those that nobody read for the longest time. Returns {'checked', 'damaged'}: how many each.

    tick(text=, done=, total=) may raise Stopped. What was read until then counts."""
    there = {at.lower(): info for at, info in stored(far(folder))}
    kept, now, count, read = learned(folder, there), time.time(), 0, 0
    files = {place: about for place, about in kept['files'].items() if place in there}
    odd = {place for place, about in files.items() if about['size'] != there[place].st_size and not about.get('bad')}  # Most likely cut off.
    turn = sorted((place not in odd, about['when'], place) for place, about in files.items() if place in odd or now - about['when'] > REREAD)
    try:
        for n, (*_, place) in enumerate(turn):
            if n and read + there[place].st_size > CHECK:
                break
            tick(text='抽查舊的檔案', done=n, total=len(turn))
            read += there[place].st_size
            if (whole := holds_its_own(folder, files[place], tick)) is None:  # It keeps its turn.
                continue
            kept['files'][place] = {**{k: files[place][k] for k in ('at', 'sha256', 'size')}, 'when': now, 'seen': version(there[place]), **({} if whole else {'bad': True})}
            count += 1
    except Stopped:
        pass
    PLACE.mkdir(parents=True, exist_ok=True)
    put(PLACE / CHECKED, json.dumps(kept, ensure_ascii=False))
    return {'checked': count, 'damaged': len(damaged(folder))}


# ---------- the way back ----------
def reason(exc):
    exc = exc.__cause__ or exc
    return getattr(exc, 'strerror', None) or str(exc) or '讀不到'


def later(dates_of, there):
    """The date to restore from, when what was cleared away is all in one list that is still there, or ''."""
    found = {*dates_of}
    return date if len(found) == 1 and f'{LISTS}/{(date := found.pop())}.zip'.lower() in there else ''


def said_date(date):
    return re.sub(r' (\d\d)(\d\d)(\d\d)', r' \1:\2:\3', date)


def missing_name(entry, own):
    """Describe the lost contents without showing a random zip name."""
    kind = entry.get('kind')
    if not entry.get('private'):
        return f"{kind}「{entry['name']}」" if entry.get('name') else kind
    if kind in PACKED:
        return f"{'畫好的圖' if kind == PICTURES else kind} {entry['files']:,} 張"
    if kind == VIDEOS:
        return '影片 1 支'
    return kind or own.get(entry['at'], '加密的內容')


def inside(folder, date, password=''):
    """What one backup holds, for the page. What is locked has a name only on a computer that put it there or knows the password.
    'cleared' counts what the workbench took away itself, because a later backup has it too or a newer version of it. 'later' is the date of that one."""
    told, kinds, private, gone, newer = list_of(folder, date), {}, [], [], []
    there, kept, swept = listed(far(folder)), known(PLACE / BOOK), cleared(folder)
    own = {e['at']: key for key, e in kept['entries'].items()} if kept.get('folder') == str(folder) else {}
    if password and any(e.get('private') and 'kind' not in e and e['at'] not in own for e in told['files']):
        own |= {at: f'{kind}/{name}' for at, kind, name in names_in(folder, date, password)}
    if 'index' in told and (at := told['index']['at'].lower()) not in there and at not in swept:
        gone.append('加密的目錄')
    for e in told['files']:
        if lost := [at for part in archives(e) if (at := part['at'].lower()) not in there]:
            if swept.keys() >= {*lost}:
                newer.append({swept[at] for at in lost})
            else:
                gone.append(missing_name(e, own))
            continue
        if e.get('kind') == MODELS:
            continue
        if e.get('private') and 'kind' in e:
            group = kinds.setdefault(e['kind'], {'kind': e['kind'], 'files': 0, 'bytes': 0, 'names': [], 'locked': True})
            group['files'] += e['files']
            group['bytes'] += sum(part['size'] for part in archives(e))
        elif e.get('private'):
            private.append({'at': e['at'], 'name': own.get(e['at'], ''), 'bytes': e['size']})
        else:
            group = kinds.setdefault(e['kind'], {'kind': e['kind'], 'files': 0, 'bytes': 0, 'names': []})
            group['files'] += 1
            group['bytes'] += e['size']
            if e['kind'] in (LOOKS, TRAININGS):
                group['names'].append(e['name'])
    return {'date': date, 'missing': told['missing'] + len(gone), 'gone': gone, 'cleared': len(newer), 'later': later((x for found in newer for x in found), there), 'kinds': [kinds[kind] for kind in KINDS if kind in kinds], 'private': private}


def open_lists(folder, lock, password):
    """How many lists still say the names of styles, trainings or files without a lock. They are older than the password."""
    told, there = Told(folder, lock, password), dict(stored(far(folder), (*KINDS, SEALED, '', LISTS)))
    count = sum(bool(day and day.bare) for at, info in there.items() if at.startswith(LISTS + '/') for day in [told.day(Path(at).stem, info)])
    told.save({at.lower() for at in there})
    return count


def exposed(folder, marks, everything=False):
    """What lies in the folder without a password although it is private now, or is of a kind that an older version did not lock.
    everything: there is a password, so that is every file but the lists."""
    if everything:
        with contextlib.suppress(OSError):
            return sorted([*(at for at, _ in stored(far(folder), (*KINDS, ''))), *halves(folder)])
        return []
    names, found = {family(plain(name)) for name in marks.listed()}, []
    for kind in LOCKED:
        with contextlib.suppress(OSError):
            found += [at for at, _ in stored(far(folder), (kind,))]

    def own(base):
        return base.casefold() not in marks.open and family(base) in names
    for kind in ('', LOOKS, TRAININGS, *TWIN) if names else ():
        with contextlib.suppress(OSError):
            for at, _ in stored(far(folder), (kind,)):
                name = at.rpartition('/')[2]
                base, suffix = os.path.splitext(name)
                dated = re.fullmatch(rf'(.+) {DATE.pattern}', base)
                if (marks.lora(name) if kind in TWIN else suffix == '.zip' and (own(dated[1]) if kind and dated else own(base) or bool(marks.why(base + '.safetensors')))):
                    found.append(f'{kind}/{name}'.lstrip('/'))
    return sorted(found)


def picked(entry, wanted):
    """wanted: whole kinds, single names as 'kind/name', and single private files by their place."""
    return entry['at'] in wanted or entry.get('kind') in wanted or f"{entry.get('kind')}/{entry.get('name')}" in wanted


def needs_password(folder, date, wanted):
    there = listed(far(folder))
    return any(e.get('private') and picked(e, wanted) and all(part['at'].lower() in there for part in archives(e)) for e in list_of(folder, date)['files'])


def sums(parts):
    """What tells one training from another, whatever its files are called."""
    found = []
    for path, _ in parts:
        with path.open('rb') as file:
            found.append((path.stat().st_size, checksum(file)))
    return sorted(found)


class Return:
    """One restore. Nothing that exists is changed."""

    def __init__(self, say, stop, keep):
        self.say, self.stop, self.keep, self.told, self.work = say, stop, keep, 0, PLACE / WORK / 'now'
        self.added, self.same, self.lines, self.called, self.places, self.drafts, self.talks = dict.fromkeys(KINDS, 0), 0, [], {}, 0, 0, 0
        self.mine = {key: (e.get('stamp'), e.get('same') if e['at'].startswith(SEALED + '/') else e['sha256']) for key, e in known(PLACE / BOOK).get('entries', {}).items()}

    def tick(self, count=0):
        if self.stop.is_set():
            raise Stopped

    def fetch(self, source, goal, sha):
        try:
            if carry(source, goal, self.tick) != sha:
                raise Unreadable('內容和清單上的不同')
        except Unreadable:
            goal.unlink(missing_ok=True)
            raise

    def sha_here(self, kind, path):
        """The SHA-256 of a file of the workbench. A backup worked it out already, unless the file is another one now."""
        stamp, sha = self.mine.get(f'{kind}/{path.name}', ('', None))
        return sha if sha and stamp == version(path.stat()) else fingerprint(path)

    def file(self, kind, name, source, sha, made, private):
        """Bring back a file that never changes, under its own name or beside another one that has it."""
        home, (stem, suffix) = FILES[kind], os.path.splitext(name)
        home.mkdir(parents=True, exist_ok=True)
        goal = home / (first_free(stem, lambda n: not (path := home / (n + suffix)).exists() or self.sha_here(kind, path) == sha) + suffix)
        if private:  # Before the file is there.
            owner = whose(goal.name) or goal.stem
            self.keep([owner], {goal.name: [owner]})
        if goal.name != name:
            self.called[name] = goal.name
            self.lines.append(f'{kind}「{name}」已經有不同的同名檔案，所以存成「{goal.name}」。')
        if goal.exists():
            self.same += 1
            return
        half = home / f'.{uuid.uuid4().hex}.tmp'
        try:
            self.fetch(source, half, sha)
            if made:
                os.utime(half, (made, made))
            finish(half, goal)
        finally:
            half.unlink(missing_ok=True)
        self.added[kind] += 1

    def renamed(self, kind, name, now):
        self.added[kind] += 1
        if now != name:
            self.lines.append(f'{kind}「{name}」和現在的不同，所以存成「{now}」。')

    def video(self, entry, places, password, index):
        """Read newest parts first. Nothing appears on the video page until the whole folder is ready."""
        fresh, inside = self.work / 'video', self.work / 'video.zip'
        name, members = None, {}
        if index and entry['at'] in index:
            (kind, name, parts), = index[entry['at']]['files']
            if kind != VIDEOS or not fair(name):
                raise Unreadable('影片的內容不完整')
            if (video_folder() / name).exists():
                self.same += 1
                return  # No need to download a large movie.
            members = {part['at']: part['members'] for part in parts}
        fresh.mkdir()
        try:
            for part in archives(entry):
                if not opened(places[part['at']], part, inside, password, self.tick):
                    raise Unreadable('打不開')
                with zipfile.ZipFile(inside) as z:
                    for info in z.infolist():
                        kind, _, rest = info.filename.partition('/')
                        owner, _, file = rest.partition('/')
                        if kind != VIDEOS or not fair(owner) or file not in VIDEO_FILES or name and name != owner:
                            raise Unreadable('影片的內容不完整')
                        if members and file not in members[part['at']]:
                            continue
                        if not name:
                            name = owner
                            if (video_folder() / name).exists():
                                self.same += 1
                                return
                        if (fresh / file).exists():
                            continue
                        with z.open(info) as source, (fresh / file).open('xb') as out:
                            for data in pieces_of(source):
                                self.tick()
                                out.write(data)
                            settle(out)
            item = known(fresh / 'about.json')
            if not name or item.get('id') != name or item.get('state') != 'done' or not (fresh / 'video.mp4').is_file():
                raise Unreadable('影片的內容不完整')
            if item.get('picture') and not (fresh / 'first.png').is_file():
                raise Unreadable('影片的內容不完整')
            if not members and item.get('picture') is False:  # Without the index an old first picture can come along.
                (fresh / 'first.png').unlink(missing_ok=True)
            video_folder().mkdir(parents=True, exist_ok=True)
            finish(fresh, video_folder() / name)
            self.added[VIDEOS] += 1
        finally:
            inside.unlink(missing_ok=True)
            shutil.rmtree(fresh, ignore_errors=True)

    def training(self, path, name, private):
        with zipfile.ZipFile(path) as z:
            held = sorted((i.file_size, i.CRC) for i in z.infolist())
        HOME.mkdir(parents=True, exist_ok=True)
        now = first_free(name, lambda n: not (HOME / n).exists() or sums(training_parts(n)) == held)
        if private:
            self.keep([now], {})
        if (HOME / now).exists():
            self.same += 1
        else:
            with path.open('rb') as file:
                now = unpack(file, name)['name']
            self.renamed(TRAININGS, name, now)

    def style(self, path, name, private):
        with zipfile.ZipFile(path) as z:
            held = {i.filename.partition('/')[2]: z.read(i) for i in z.infolist()}
        if ABOUT not in held or not all(fair(part) for inner in held for part in inner.split('/')):
            raise Unreadable('裡面沒有畫風')
        about, raw = json.loads(held[ABOUT]), held.pop(ABOUT)
        for row in about.get('loras') or ():
            row['file'] = self.called.get(row['file'], row['file'])
        about['lora'] = self.called.get(about.get('lora'), about.get('lora'))

        def there(n):
            return {**(said(n) or {}), 'name': ''} == {**about, 'name': ''} and {inner: p.read_bytes() for p, inner in parts_of(n) if inner != ABOUT} == held
        now = first_free(name, lambda n: not (STYLES / n).exists() or there(n))
        if private:
            self.keep([now], {})
        if (STYLES / now).exists():
            self.same += 1
            return
        if now != name:  # The name in the file may have letters that a folder cannot have.
            about['name'] = f"{about.get('name') or name}{now[len(name):]}"
        if about != json.loads(raw):
            raw = json.dumps(about, ensure_ascii=False, indent=2).encode('utf-8', 'surrogatepass')
        fresh = STYLES / f'.import-{uuid.uuid4().hex}'
        try:
            for inner, data in {**held, ABOUT: raw}.items():
                (fresh / inner).parent.mkdir(parents=True, exist_ok=True)
                (fresh / inner).write_bytes(data)
            finish(fresh, STYLES / now)
        finally:
            shutil.rmtree(fresh, ignore_errors=True)
        self.renamed(LOOKS, name, now)

    def history(self, path, *_):
        """Add the records that are not there. One that still waited then has no picture, so it comes back as not finished."""
        with zipfile.ZipFile(path) as z:
            z.extract(DB.name, self.work)
        with contextlib.closing(sqlite3.connect(DB, timeout=30)) as c:
            c.execute('ATTACH ? AS old', (str(self.work / DB.name),))
            has = [{row[1] for row in c.execute(f'PRAGMA {db}.table_info(jobs)')} for db in ('main', 'old')]
            names = sorted(has[0] & has[1])
            ended = "status IN ('done','failed')"
            values = [{'status': f"CASE WHEN {ended} THEN status ELSE 'failed' END", 'error': f"CASE WHEN {ended} THEN error ELSE '備份的時候還沒畫完。' END"}.get(n, n) for n in names]
            with c:
                new = [jid for jid, in c.execute('SELECT id FROM old.jobs WHERE id NOT IN (SELECT id FROM main.jobs)')]
                self.added[HISTORY] += c.execute(f"INSERT OR IGNORE INTO main.jobs({','.join(names)}) SELECT {','.join(values)} FROM old.jobs").rowcount
                if 'family' in has[0]:
                    name_families(c)  # An older backup does not say which pictures belong together.
                if 'batch' in has[0]:
                    brothers.came_back(c, new)  # Nor which were drawn from the same sentence.
                if 'folder' in has[0]:
                    self.places += bring_back(c)
                self.drafts, self.talks = shared.bring_back(c)

    def settings(self, path, _name, _private, date):
        """Settings belong to one computer. So they are laid beside the ones that are in use."""
        own = CONFIG.source or ROOT / 'noctq.local.json'
        with zipfile.ZipFile(path) as z:
            data = z.read('noctq.local.json')
        if own.is_file() and own.read_bytes() == data:
            self.same += 1
            return
        goal = own.with_name(f'{own.stem}.備份 {date}.json')
        if not goal.exists():
            goal.write_bytes(data)
        self.added[SETTINGS] += 1
        self.lines.append(f'設定沒有套用，放在 {goal}。要用的話，請自己改名成 {own.name}。')


def restore(job, say=lambda told: None, stop=None, keep=lambda names, owners: None):
    """job: {'folder', 'date', 'wanted', 'password'}. Returns {'text', 'failed'}.

    keep(names, owners) writes down that these are private. It comes back when that is on the disk, and only then is anything of them put into its place."""
    back, told, password = Return(say, stop or threading.Event(), keep), list_of(job['folder'], job['date']), job.get('password') or ''
    chosen = [e for e in told['files'] if picked(e, job['wanted']) and e.get('kind') != MODELS]
    there, swept = listed(far(job['folder'])), cleared(job['folder'])
    gone, newer, places, files, broken = 0, [], {}, [], []
    for entry in chosen:
        for part in archives(entry):
            at = part['at']
            if within(job['folder'], at) and at.lower() not in there:
                if at.lower() in swept:
                    newer.append(swept[at.lower()])
                else:
                    gone += 1
                break
            if not (source := regular(job['folder'], at)):
                broken.append('清單上的位置不在備份的資料夾裡')
                break
            places[at] = source
        else:
            files.append(entry)
    shutil.rmtree(back.work, ignore_errors=True)
    back.work.mkdir(parents=True)
    halted, ready = False, []

    def progress(n, total, text):
        back.tick()
        if time.monotonic() - back.told > TELL:
            back.told = time.monotonic()
            say({'done': n, 'total': total, 'text': text})

    def missed(what, exc):
        """One that cannot be brought back does not keep the others away. Only a disk that is full ends it."""
        if isinstance(exc, OSError) and full(exc):
            raise exc
        broken.append(f'{what}：{reason(exc)}')

    wrong = WrongPassword('密碼不對，沒有還原任何東西。換過密碼的話，舊的備份要用那時候的密碼。')

    def look(entry):
        """Try the password before anything is changed. What is missing or damaged is told later."""
        with contextlib.suppress(OSError, ValueError, IndexError, struct.error, zipfile.BadZipFile):
            if not secret.fits(places[entry['at']], password) and fingerprint(places[entry['at']]) == entry['sha256']:
                raise wrong

    def single(entry, n):
        """(kind, name, file, when it was made) of a file that is locked alone."""
        inside = back.work / f'{n}-inside.zip'
        if not opened(places[entry['at']], entry, inside, password, back.tick):
            raise wrong
        with zipfile.ZipFile(inside) as z:
            kind, _, file = (info := z.infolist()[0]).filename.partition('/')
            if kind not in KINDS or not fair(file):
                raise Unreadable('裡面不是備份')
            info.filename = f'{n}'
            z.extract(info, back.work)
        inside.unlink()
        return kind, file, back.work / f'{n}', time.mktime((*info.date_time, 0, 0, -1))

    def unpacked(entry, names, n, total):
        """Bring back the pictures of one package. names: those that were there at this date, or None when nobody can tell."""
        inside = back.work / 'pack.zip'
        if not opened(places[entry['at']], entry, inside, password, back.tick):
            raise Unreadable('打不開')
        with zipfile.ZipFile(inside) as z:
            for info in z.infolist():
                kind, _, name = info.filename.partition('/')
                if kind != entry['kind'] or not fair(name) or names is not None and name not in names:
                    continue
                progress(n, total, kind)
                n += 1
                data, copy = z.read(info), back.work / 'picture'
                copy.write_bytes(data)
                try:
                    back.file(kind, name, copy, hashlib.sha256(data).hexdigest(), time.mktime((*info.date_time, 0, 0, -1)), False)
                except (Unreadable, OSError) as exc:
                    missed(kind, exc)  # Without its name, like everything that is locked.
        inside.unlink()

    try:
        locked, index = [e for e in files if e.get('private')], None
        for n, entry in enumerate(locked):
            progress(n, len(locked), '加密的內容')
            for part in archives(entry):
                look(part)
        videos, locked = [e for e in locked if e.get('kind') == VIDEOS], [e for e in locked if e.get('kind') != VIDEOS]
        packs, locked = [e for e in locked if e.get('kind') in PACKED], [e for e in locked if e.get('kind') not in PACKED]
        if packs or videos or locked:
            at = told.get('index', {}).get('at')
            lost_index = within(job['folder'], at) and at.lower() not in there
            if not lost_index:
                with contextlib.suppress(Unreadable, OSError):
                    index = index_of(job['folder'], told, password, back.work, back.tick) or None
            if packs and not index:
                warnings = back.lines if lost_index else broken
                warnings.append('加密的目錄讀不到，所以後來刪掉的圖也可能一起回來。')
        for n, entry in enumerate(locked):
            progress(n, len(locked), '加密的內容')
            try:
                kind, file, copy, made = single(entry, n)
                if kind != MODELS:  # What it says about its kind is not in the list of every version.
                    ready.append((KINDS.index(kind), kind, file, copy, fingerprint(copy), made, True, not (index or {}).get(entry['at'], {}).get('open')))
            except (Unreadable, OSError) as exc:
                missed(entry['at'], exc)
        ready += [(KINDS.index(e['kind']), e['kind'], e['name'], places[e['at']], e['sha256'], e.get('made'), False, False) for e in files if not e.get('private') and e['kind'] in KINDS]
        ready.sort(key=lambda x: (x[1] not in TWIN, x[0]))  # A style that comes later may have to name its LoRA anew.
        total = len(ready) + sum(e['files'] for e in packs) + len(videos)
        for n, (_, kind, name, source, sha, made, sealed, private) in enumerate(ready):
            progress(n, total, kind)
            try:
                if kind in FILES:
                    if fair(name):
                        back.file(kind, name, source, sha, made, private)
                    continue
                if not sealed:
                    copy = back.work / 'copy.zip'
                    back.fetch(source, copy, sha)
                    source = copy
                elif kind in (LOOKS, TRAININGS):
                    with zipfile.ZipFile(source) as z:  # The folder in it has the whole name.
                        name = z.namelist()[0].partition('/')[0]
                if name and not fair(name):
                    raise Unreadable('名稱不能用')
                {LOOKS: back.style, TRAININGS: back.training, HISTORY: back.history, SETTINGS: functools.partial(back.settings, date=job['date'])}[kind](source, name, private)
            except (Unreadable, OSError, ValueError, KeyError, sqlite3.Error, zipfile.BadZipFile) as exc:
                missed(f"{kind}{f'「{name}」' if name and not (sealed and kind in SPOKEN) else ''}", exc)
        n = len(ready)
        for entry in packs:
            try:
                unpacked(entry, index and {name for _, name, _ in index.get(entry['at'], {'files': ()})['files']}, n, total)
            except (Unreadable, OSError, ValueError, zipfile.BadZipFile) as exc:
                missed(f"{entry['kind']} {entry['files']:,} 個", exc)
            n += entry['files']
        for entry in videos:
            progress(n, total, VIDEOS)
            try:
                back.video(entry, places, password, index)
            except (Unreadable, OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
                missed(VIDEOS, exc)
            n += 1
    except Stopped:
        halted = True
    except OSError as exc:
        broken.append('這台電腦的磁碟空間不夠，後面的沒有還原。' if full(exc) else reason(exc))
    finally:
        tidy(back.work)
    units = {LOOKS: '個', TRAININGS: '個', HISTORY: '筆', SETTINGS: '份', VIDEOS: '支', '沒送出的草稿': '句', '對話': '段'}
    came = '、'.join(f'{kind} {n:,} {units.get(kind, "個")}' for kind, n in [*back.added.items(), ('資料夾', back.places), ('沒送出的草稿', back.drafts), ('對話', back.talks)] if n)
    text = [('已停止。' if halted else '') + (f'補回了{came}。' if came else '沒有缺少的東西，所以沒有加任何檔案。' if not broken and not gone and not newer and not halted else '')]
    text += back.lines
    if newer:
        when = later(newer, there)
        text.append(f"有 {len(newer)} 個已經清掉，因為別的日期有同樣的或較新的。請從{f' {said_date(when)} 那次' if when else '較新的日期'}還原。")
    if gone:
        text.append(f'備份裡少了 {gone} 個檔案，已略過。')
    if broken:
        text.append(f'有 {len(broken) + gone} 個沒有還原：' + '；'.join(broken[:5]))
    out = {'text': '\n'.join(filter(None, text)), 'failed': bool(broken)}
    if back.added[VIDEOS]:
        out['videos'] = back.added[VIDEOS]
    return out


@contextlib.contextmanager
def alone(stop):
    """One backup or restore at a time. A workbench that ends at once leaves its own behind for a while, and that one still tidies up the files that the next one uses."""
    PLACE.mkdir(parents=True, exist_ok=True)
    with (PLACE / 'busy').open('a+b') as file:  # The system lets go of it when the process ends, however it ends.
        while True:
            file.seek(0)
            try:
                if os.name == 'nt':
                    import msvcrt
                    msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if stop.wait(.2):
                    raise Stopped from None
        yield


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    job, stop = json.loads(sys.stdin.readline()), threading.Event()

    kept = threading.Semaphore(0)

    def wait():
        while os.read(0, 1):  # One for every keep() that is on the disk.
            kept.release()
        stop.set()  # The page asked for it, or the workbench is gone.

    def say(told):
        with contextlib.suppress(OSError):
            print(json.dumps(told), flush=True)
    def keep(names, owners):
        say({'keep': [names, owners]})
        while not kept.acquire(timeout=.1):
            if stop.is_set():
                raise Stopped
    threading.Thread(target=wait, daemon=True).start()
    try:
        job['password'] = job.get('password') or secret.revealed(PLACE / PASSWORD)
        with alone(stop):
            out = restore(job, say, stop, keep) if job['do'] == 'restore' else backup(job, say, stop)
    except Stopped:
        out = {'text': '已停止。', 'stopped': True, 'changed': True}
    except Trouble as exc:
        out = {'problem': str(exc), 'wrong': isinstance(exc, WrongPassword)}
    except Exception as exc:
        traceback.print_exc()  # Into the log of the workbench.
        out = {'problem': f'沒有做完：{type(exc).__name__}'}
    say({'end': out})


if __name__ == '__main__':
    main()
