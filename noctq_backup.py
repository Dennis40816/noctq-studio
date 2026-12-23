"""A training as one file: to keep a copy somewhere else, to move it to another workbench, and to bring it back.

The backup is a plain zip: the pictures with their words, the settings, the scenes, and the result that was picked. A result
alone is its .safetensors file. It carries its own name and words, and none of the pictures.
"""
import asyncio
import json
import os
import re
import shutil
import tempfile
import time
import uuid
import zipfile
import zlib
from pathlib import Path
from urllib.parse import quote

from aiohttp import web

from noctq_training import CUTOUTS, FORBIDDEN, HOME, LORAS, SETTINGS, SUFFIXES, TRIALS, fair, pictures, saved, scenes, settings, shape, trial

RESULTS = '畫風檔'
PART = 1 << 20
HEADER = 100_000_000  # The longest header that the safetensors format allows.


def pack(name, file, out):
    folder = HOME / name
    chosen, found = settings(folder), pictures(folder)
    parts = [(p, p.name) for p in (*found, *(q.with_suffix('.txt') for q in found), folder / SETTINGS)]
    parts += [(folder / CUTOUTS / f'{p.stem}.png', f'{CUTOUTS}/{p.stem}.png') for p in found]
    for result in (None, *(f for _, f in saved(name))):  # They are small, and the comparison stays complete.
        drawn = (trial(result, words, chosen['look']) for words, _ in scenes(folder, chosen))
        parts += [(folder / TRIALS / t, f'{TRIALS}/{t}') for t in drawn]
    if file:
        parts.append((LORAS / file, f'{RESULTS}/{file}'))
    with zipfile.ZipFile(out, 'w', strict_timestamps=False) as z:  # Stored as they are: pictures do not get smaller.
        for path, inner in parts:
            if path.is_file():
                z.write(path, f'{name}/{inner}')


def checksum(stream):
    value = 0
    while part := stream.read(PART):
        value = zlib.crc32(part, value)
    return value


def holds(path, size, crc):
    """Whether this file is there with the same content."""
    if not path.is_file() or path.stat().st_size != size:
        return False
    with path.open('rb') as f:
        return checksum(f) == crc


def first_free(name, free):
    """The name itself, or the first of name-2, name-3 that nothing uses."""
    n, candidate = 2, name
    while not free(candidate):
        candidate, n = f'{name}-{n}', n + 1
    return candidate


def place(inner):
    """Where a part of the zip belongs: '', TRIALS, CUTOUTS or RESULTS. None for everything that no backup holds, such as a path that leads out."""
    if not all(fair(x) for x in inner):
        return None
    suffix = Path(inner[-1]).suffix.lower()
    if len(inner) == 1:
        return '' if inner[0] == SETTINGS or suffix in SUFFIXES or suffix == '.txt' else None
    wanted = {TRIALS: '.jpg', CUTOUTS: '.png', RESULTS: '.safetensors'}.get(inner[0])
    return inner[0] if len(inner) == 2 and suffix == wanted else None


def unpack(source, stem):
    """Bring a training back under its own name, or beside the one that has it. Nothing that exists is changed."""
    with zipfile.ZipFile(source) as z:
        entries = [i for i in z.infolist() if not i.is_dir()]
        if any(i.flag_bits & 1 for i in entries):
            raise ValueError('這個備份有密碼。先用壓縮軟體解開，重新壓成沒有密碼的 .zip 再匯入。')
        tops = {i.filename.split('/')[0] for i in entries}
        top = tops.pop() if len(tops) == 1 and all('/' in i.filename for i in entries) else ''
        parts = [(i, inner, at) for i in entries for inner in [i.filename.split('/')[1 if top else 0:]] if (at := place(inner)) is not None]
        if not any(at == '' and Path(inner[0]).suffix.lower() in SUFFIXES for _, inner, at in parts):
            raise ValueError('這個檔案裡沒有訓練用的圖片。')
        old = top if fair(top) else stem
        # A result belongs to this training only under its own name. So every file that is written gets the name that is free.
        own = re.compile(re.escape(old) + r'-v\d+-(\d+\.safetensors|\d+-[0-9a-f]{8}\.jpg)')

        def called(file, new):
            return new + file[len(old):] if own.fullmatch(file) else file

        results = [(i, inner[1]) for i, inner, at in parts if at == RESULTS and own.fullmatch(inner[1])]
        if sum(i.file_size for i, _, _ in parts) > shutil.disk_usage(HOME).free:
            raise ValueError('磁碟空間不夠，放不下這個備份。')
        name = first_free(old, lambda new: not (HOME / new).exists() and all(
            not (path := LORAS / called(file, new)).exists() or holds(path, i.file_size, i.CRC) for i, file in results))

        def write(info, path):
            with z.open(info) as a, path.open('wb') as b:
                shutil.copyfileobj(a, b, PART)
            made = time.mktime((*info.date_time, 0, 0, -1))
            os.utime(path, (made, made))  # What is newer than the result decides about the next step.

        fresh = HOME / f'.import-{uuid.uuid4().hex}'
        try:
            for part in (TRIALS, CUTOUTS):
                (fresh / part).mkdir(parents=True)
            for info, inner, at in parts:
                if at != RESULTS:
                    write(info, fresh / at / called(inner[-1], name) if at else fresh / inner[0])
            settings(fresh)
            for path in pictures(fresh):
                shape(path)
            LORAS.mkdir(parents=True, exist_ok=True)
            for info, file in results:
                if not (path := LORAS / called(file, name)).exists():
                    write(info, half := fresh / 'result.tmp')
                    shutil.move(half, path)
            os.replace(fresh, HOME / name)
        finally:
            shutil.rmtree(fresh, ignore_errors=True)
    return {'kind': 'training', 'name': name}


def stem_of(file):
    """A name for the copy. A browser adds (1) to a file that it saved twice."""
    return re.sub(r' \(\d+\)$', '', FORBIDDEN.sub('', Path(file).stem)).strip('. ')[:80] or 'style'


def bring_style(source, stem):
    """Put a result where ComfyUI finds it, and tell which style it is. It is read once, because it may come from a cloud drive."""
    size = source.seek(0, os.SEEK_END)
    source.seek(0)
    length = int.from_bytes(source.read(8), 'little')
    try:
        head = json.loads(source.read(length)) if 0 < length < min(size, HEADER) else None
    except ValueError:
        head = None
    if not isinstance(head, dict):
        raise ValueError('這不是畫風檔（.safetensors），也不是備份（.zip）。')
    about = head.get('__metadata__') or {}
    LORAS.mkdir(parents=True, exist_ok=True)
    half, crc = LORAS / f'.{uuid.uuid4().hex}.tmp', 0
    try:
        source.seek(0)
        with half.open('wb') as f:
            while part := source.read(PART):
                crc = zlib.crc32(part, crc)
                f.write(part)
        name = first_free(stem, lambda n: not (path := LORAS / f'{n}.safetensors').exists() or holds(path, size, crc))
        path = LORAS / f'{name}.safetensors'
        if not path.exists():
            os.replace(half, path)
    finally:
        half.unlink(missing_ok=True)
    return {'kind': 'style', 'file': path.name, 'name': str(about.get('noctq_name') or name)[:60], 'text': str(about.get('noctq_look') or '')}


def bring_path(text):
    """Keep a copy of the style file at this path, so the style still works when the disk or the cloud drive is away."""
    text = text.strip().strip('"').strip()  # Explorer copies a path with quotes.
    if re.match(r'https?://', text, re.I):
        raise ValueError('這是網址。請先下載檔案，或填雲端硬碟在這台電腦上的路徑。')
    path = Path(text)
    if not path.is_absolute():
        raise ValueError('請填完整的路徑，例如 D:\\LoRA\\水彩.safetensors。')
    if path.is_dir():
        raise ValueError('這是資料夾。請填檔案的完整路徑。')
    with path.open('rb') as source:
        if source.read(2) == b'PK':
            raise ValueError('這是訓練的備份。請到「畫風」→「訓練」匯入。')
        return {**bring_style(source, stem_of(path)), 'path': str(path)}


def mount_backup(app, board):
    def attached(file):
        return f"attachment; filename*=UTF-8''{quote(file, safe='')}"

    async def give(req):
        name, file = req.match_info['name'], req.query.get('of') or None
        if not fair(name) or not (HOME / name).is_dir() or (file and file not in [f for _, f in saved(name)]):
            return board.error(404, '找不到這個訓練。')
        if req.match_info['kind'] == 'style':
            return web.FileResponse(LORAS / file, headers={'Content-Disposition': attached(file)}) if file else board.error(404, '還沒有訓練好的畫風檔。')
        with tempfile.TemporaryFile(dir=HOME) as out:  # On the same disk as the pictures, and gone when it is closed.
            try:
                await asyncio.to_thread(pack, name, file, out)
            except (ValueError, OSError) as exc:
                return board.error(500, f'備份沒有完成：{exc}')
            size = out.seek(0, os.SEEK_END)
            out.seek(0)
            res = web.StreamResponse(headers={'Content-Type': 'application/zip', 'Content-Length': str(size), 'Cache-Control': 'no-store',
                                              'Content-Disposition': attached(f'{name}-{time.strftime("%Y%m%d")}.zip')})
            await res.prepare(req)
            while part := await asyncio.to_thread(out.read, PART):
                await res.write(part)
            await res.write_eof()
        return res

    async def bring(req):
        stem = stem_of(req.query.get('file', ''))
        try:
            HOME.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryFile(dir=HOME) as out:
                async for part in req.content.iter_chunked(PART):
                    await asyncio.to_thread(out.write, part)
                out.seek(0)
                kind = unpack if out.read(2) == b'PK' else bring_style
                out.seek(0)
                return board.reply(await asyncio.to_thread(kind, out, stem))
        except (zipfile.BadZipFile, zlib.error, NotImplementedError):
            return board.error(400, '這個備份不完整，或不是一般的 .zip。')
        except ValueError as exc:
            return board.error(400, str(exc))
        except OSError as exc:
            return board.error(400, f'沒有匯入：{exc.strerror or exc}')

    async def fetch(req):
        try:
            return board.reply(await asyncio.to_thread(bring_path, str((await board.body(req)).get('path', ''))))
        except ValueError as exc:
            return board.error(400, str(exc))
        except FileNotFoundError:
            return board.error(400, '找不到這個檔案。外接或雲端硬碟請先連上，再讀一次。')
        except OSError as exc:
            return board.error(400, f'讀不到這個檔案：{exc.strerror or exc}')

    app.add_routes([web.get('/api/training/{name}/{kind:backup|style}', give), web.post('/api/training-import', bring), web.post('/api/style-file', fetch)])
