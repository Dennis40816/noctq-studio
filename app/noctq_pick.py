"""Pictures for a training from a folder of the computer that runs the workbench. A phone walks through the folders, and no picture goes through the phone.

It only reads and copies. Nothing in a folder of the person is written, renamed or deleted. A path always comes in the body of
a request and never in an address, so no log of a proxy holds it. Every device that may use the workbench can look into every folder.
"""
import asyncio
import functools
import io
import os
import re
import stat
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from aiohttp import web
from PIL import Image, ImageOps

import noctq_backup as backup
import noctq_places as places
import noctq_training as training
from noctq_reference import flatten

SYSTEM = re.compile(r'\.|(desktop\.ini|thumbs\.db)$', re.I)  # What add() in board.js leaves out of a folder without a word.
EDGE = 240  # of a small picture
HIDDEN = stat.FILE_ATTRIBUTE_HIDDEN | stat.FILE_ATTRIBUTE_SYSTEM  # Such a folder is shown too, after the others.
READERS = ThreadPoolExecutor(8, 'pick')  # A network drive that is away holds a thread for a minute. The rest of the workbench must not wait for that.


def far(path):
    """The same path, written so that Windows takes more than 260 letters of it."""
    if os.name != 'nt' or path.startswith('\\\\?\\'):
        return path
    return '\\\\?\\UNC\\' + path[2:] if path.startswith('\\\\') else '\\\\?\\' + path


def whole(text):
    """The path that the page asks about. A folder may be called almost anything, so nothing is trimmed."""
    if not isinstance(text, str) or '\0' in text or not os.path.isabs(text):
        raise ValueError('找不到這個資料夾。')
    return os.path.normpath(text)


def reading(work):
    """What the disk says becomes a sentence for the person."""
    @functools.wraps(work)
    def told(path, *more):
        path = whole(path)
        try:
            return work(path, *more)
        except OSError as exc:
            raise ValueError(backup.unread(exc, Path(far(path)))) from None
    return told


def trail(path):
    """[{'name', 'path'}] from the drive down to this folder."""
    root, rest = os.path.splitdrive(path)
    steps = [{'name': root or os.sep, 'path': root + os.sep}]
    for name in filter(None, rest.split(os.sep)):
        steps.append({'name': name, 'path': os.path.join(steps[-1]['path'], name)})
    return steps


def starts():
    """The computer itself: the usual folders, and the drives."""
    folders = [{'name': name, 'path': path, 'usual': True} for name, path in places.usual()]
    for root, label in places.drives(network=True):
        folders.append({'name': f"{root.rstrip(os.sep) or root} {label or ('網路磁碟' if places.is_network(root) else '')}".strip(), 'path': root})
    return {'path': None, 'trail': [], 'folders': folders, 'pictures': [], 'words': 0, 'others': 0}


def is_picture(name):
    return os.path.splitext(name)[1].lower() in training.SUFFIXES and not SYSTEM.match(name)


@reading
def look(path):
    """What lies directly in this folder. No file is opened, so none comes down from a cloud drive.

    words: how many pictures have a description beside them. others: files that are neither."""
    folders, pictures, texts, others = [], [], set(), 0
    with os.scandir(far(path)) as found:
        for entry in found:
            try:
                about = entry.stat()  # Windows gave it along with the name.
            except OSError:  # A link that leads nowhere.
                about = None
            marks = getattr(about, 'st_file_attributes', 0)
            if about and stat.S_ISDIR(about.st_mode):
                folders.append({'name': entry.name, **({'hidden': True} if marks & HIDDEN or entry.name.startswith('.') else {})})
            elif about and is_picture(entry.name):
                pictures.append({'name': entry.name, 'size': about.st_size, **({'away': True} if marks & backup.AWAY else {})})
            elif entry.name.lower().endswith('.txt'):
                texts.add(entry.name[:-4].lower())
            elif not SYSTEM.match(entry.name):
                others += 1
    return {'path': path, 'trail': trail(path), 'folders': folders, 'pictures': pictures, 'others': others,
            'words': sum(os.path.splitext(p['name'])[0].lower() in texts for p in pictures)}


def all_below(path, stop):
    """The same, with the pictures of the folders below. Their names say where they lie: summer\\1.png. shut: folders that nobody may read.

    Folders that Windows hides stay out, as the bin of a drive does. A link to a folder is not followed, for it can lead back up. stop ends it early."""
    found, shut = look(path), 0
    rest = [f['name'] for f in reversed(found['folders']) if not f.get('hidden')]
    while rest and not stop.is_set():
        below = rest.pop()
        place = os.path.join(path, below)
        if os.path.islink(far(place)) or os.path.isjunction(far(place)):
            continue
        try:
            inside = look(place)
        except ValueError:
            shut += 1
            continue
        found['pictures'] += [{**p, 'name': os.path.join(below, p['name'])} for p in inside['pictures']]
        found['words'] += inside['words']
        found['others'] += inside['others']
        rest += [os.path.join(below, f['name']) for f in reversed(inside['folders']) if not f.get('hidden')]
    return {**found, 'shut': shut}


def count(path):
    """How many pictures lie directly in this folder, or None when Windows does not let anybody look."""
    try:
        with os.scandir(far(whole(path))) as found:
            return sum(is_picture(entry.name) and entry.is_file() for entry in found)
    except (OSError, ValueError):
        return None


@reading
def small(path):
    """A small JPEG of this picture."""
    if not is_picture(os.path.basename(path)):
        raise ValueError('找不到這張圖。')
    out = io.BytesIO()
    try:
        with Image.open(far(path), formats=list(training.KINDS)) as source:
            source.draft('RGB', (EDGE * 2, EDGE * 2))  # A JPEG is read in a smaller size at once.
            image = ImageOps.exif_transpose(source)
        image.thumbnail((EDGE, EDGE), Image.Resampling.LANCZOS)
        flatten(image).save(out, 'JPEG', quality=80)
    except (OSError, SyntaxError, Image.DecompressionBombError) as exc:  # Pillow has many words for a picture that nobody can read, and none of them has the number of a system error.
        if getattr(exc, 'errno', None) is not None:
            raise
        raise ValueError('這張圖打不開。') from None
    return out.getvalue()


@reading
def read(path, limit):
    """(name, the picture as it is, its description). The rules are those of a picture that is sent."""
    if not is_picture(os.path.basename(path)):
        raise ValueError('請選 PNG、JPG 或 WebP 圖片。')
    source = Path(far(path))
    if not 0 < source.stat().st_size <= limit:
        raise ValueError('圖片是空白檔案或超過 20 MiB。')
    words = source.with_suffix('.txt')
    return source.name, source.read_bytes(), words.read_text('utf-8-sig', 'replace').strip() if words.is_file() else ''


def take(folder, path, limit):
    """Copy one picture into the training, and its description with it."""
    name, data, words = read(path, limit)
    file = training.add(folder, name.encode('utf-8', 'ignore').decode(), data)  # Windows allows half a letter in a name, and no answer could carry that.
    if file and words:
        (folder / file).with_suffix('.txt').write_text(words, 'utf-8')


def mount_pick(app, board):
    """Before mount_training, whose address for everything else would take the one for a copy."""
    def on_disk(work, *more):
        return asyncio.get_running_loop().run_in_executor(READERS, work, *more)

    def answers(work):
        async def answer(req):
            try:
                return await work(req, await board.body(req))
            except (ValueError, TypeError) as exc:
                return board.error(400, str(exc) or '內容不完整。')
        return answer

    async def folder(req, b):
        if b.get('path') is not None and b.get('deep') is True:
            stop = threading.Event()
            work = asyncio.ensure_future(on_disk(all_below, b['path'], stop))
            while not (await asyncio.wait({work}, timeout=.5))[0]:  # A whole drive takes long. It ends when the page does not wait any more.
                if req.transport is None or req.transport.is_closing():
                    stop.set()
            found = work.result()
        else:
            found = await (on_disk(starts) if b.get('path') is None else on_disk(look, b['path']))
        return web.json_response(found)  # Not board.reply(): a name on the disk may hold half a letter, which only goes through escaped.

    async def counts(_req, b):
        paths = b.get('paths')
        if not isinstance(paths, list):
            raise ValueError('內容不完整。')
        return board.reply({'counts': await asyncio.gather(*(on_disk(count, path) for path in paths))})

    async def preview(_req, b):
        return web.Response(body=await on_disk(small, b.get('path')), content_type='image/jpeg')

    async def copy(req, b):
        name = req.match_info['name']
        if not training.fair(name) or not (training.HOME / name).is_dir():
            return board.error(404, '找不到這個訓練。')
        try:
            await on_disk(take, training.HOME / name, b.get('path'), board.LIMIT)
            return board.reply(await asyncio.to_thread(training.detail, name))
        except OSError as exc:
            return board.error(500, f'檔案寫不進去：{exc.strerror or exc}')

    app.add_routes([web.post('/api/pick/folder', answers(folder)), web.post('/api/pick/count', answers(counts)), web.post('/api/pick/preview', answers(preview)),
                    web.post('/api/training/{name:[^/]+}/copy', answers(copy))])
