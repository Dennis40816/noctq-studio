"""A style as one file: to keep a copy somewhere else, to give it to somebody, and to bring it back.

The file is a plain zip: what the style says, its pictures, the LoRA files that were ticked, and, only when the person asks for
it, the training with all its pictures. A .safetensors file alone can come in too. It carries its own name and words.
"""
import asyncio
import base64
import errno
import io
import json
import os
import re
import shutil
import stat
import tempfile
import time
import uuid
import zipfile
import zlib
from pathlib import Path
from urllib.parse import quote

from aiohttp import web
from PIL import Image

import noctq_places as places
import noctq_styles as styles
from noctq_training import CUTOUTS, FORBIDDEN, HOME, KINDS, LORAS, POINTS, RECIPES, SAID, SETTINGS, SUFFIXES, TOLD, TRIALS, fair, pictures, saved, settings, trials

ABOUT, SHOTS, COVER, REFERENCE, RESULTS = '畫風.json', '畫風圖', '預覽', '參考圖', '畫風檔'
WAITING = 4  # Styles that were asked for and not fetched yet. Their pictures are in memory.
PART = 1 << 20
HEADER = 100_000_000  # The longest header that the safetensors format allows.
STYLES = ('.zip', '.safetensors')
REFUSED = (zipfile.BadZipFile, zlib.error, NotImplementedError, EOFError, ValueError, OSError)
AWAY = 0x1000 | 0x40000 | 0x400000  # Windows marks a file with one of these while its content lies only in the cloud.


def style_of(value):
    """{'name', 'text', 'soft', 'lora', 'loras': [{'file', 'strength', 'text', 'soft'}]}. ValueError when it is no style.

    lora is the one in use, or None. A LoRA with a text of its own is drawn with that and its own soft, instead of those of the style."""
    if not isinstance(value, dict) or not isinstance(rows := value.get('loras', []), list):
        raise ValueError('畫風格式錯誤。')
    own = {'name': value.get('name'), 'text': value.get('text')}
    look, loras = styles.checked({**own, 'soft': value.get('soft', False)}), []
    for row in rows:
        if not isinstance(row, dict) or not fair(row.get('file')) or not isinstance(row.get('text', ''), str):
            raise ValueError('畫風的 LoRA 格式錯誤。')
        one = styles.checked({**own, 'soft': row.get('soft', False), 'lora': row['file'], 'strength': row.get('strength', 1)})
        loras.append({'file': one['lora'], 'strength': one['strength'], 'text': row.get('text', '').strip(), 'soft': one.get('soft', False)})
    used = value.get('lora')
    return {'name': look['name'], 'text': look['text'], 'soft': look.get('soft', False), 'lora': used if used in [x['file'] for x in loras] else None, 'loras': loras}


def picture_kind(data):
    with Image.open(io.BytesIO(data), formats=list(KINDS)) as image:  # Only the header is read.
        return KINDS[image.format]


def training_parts(name):
    """[(path, its place in the zip)] of a training: pictures, words, settings, cutouts, scenes, and what every training was made with.

    Older words stay here. Somebody may have taken something out of them before giving the style to others."""
    folder = HOME / name
    chosen, found = settings(folder), pictures(folder)
    parts = [(p, p.name) for p in (*found, *(q.with_suffix('.txt') for q in found), folder / SETTINGS, folder / POINTS, folder / SAID)]
    parts += [(folder / CUTOUTS / f'{p.stem}.png', f'{CUTOUTS}/{p.stem}.png') for p in found]
    parts += [(p, f'{RECIPES}/{p.name}') for p in sorted((folder / RECIPES).glob('*.json'))]
    parts.append((folder / TRIALS / TOLD, f'{TRIALS}/{TOLD}'))
    for result in (None, *(f for _, f in saved(name))):  # They are small, and the comparison stays complete.
        parts += [(folder / TRIALS / t, f'{TRIALS}/{t}') for t in trials(folder, chosen, result)]
    return [(path, inner) for path, inner in parts if path.is_file()]


def pack(wanted, out):
    """wanted: {'name', 'look': a style or None, 'loras': file names, 'training': a name or None, 'shots': [(file name, data)]}.
    'recipes' may hold [(file name, data)] of what the LoRA files were made with, for a copy without the training.

    With a training, the folder in the zip has the name of the training, because its results are known by that."""
    top = wanted['training'] or plain(wanted['name'])
    parts = [(LORAS / file, f'{RESULTS}/{file}') for file in wanted['loras']] + ([p for p in training_parts(wanted['training']) if p[1] != SAID] if wanted['training'] else [])  # What was only said to the model is not for others.
    with zipfile.ZipFile(out, 'w', strict_timestamps=False) as z:  # Stored as they are: pictures do not get smaller.
        if wanted['look']:
            z.writestr(f'{top}/{ABOUT}', json.dumps(wanted['look'], ensure_ascii=False, indent=2))
        for file, data in wanted['shots']:
            z.writestr(f'{top}/{SHOTS}/{file}', data)
        for file, data in wanted.get('recipes', ()):
            z.writestr(f'{top}/{RECIPES}/{file}', data)
        for path, inner in parts:
            z.write(path, f'{top}/{inner}')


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
    """Where a part of the zip belongs: '' for the training itself, TRIALS, CUTOUTS, RECIPES, RESULTS, SHOTS or ABOUT.

    None for everything that no style holds, such as a path that leads out."""
    if not all(fair(x) for x in inner):
        return None
    suffix = Path(inner[-1]).suffix.lower()
    if len(inner) == 1:
        return ABOUT if inner[0] == ABOUT else '' if inner[0] in (SETTINGS, POINTS, SAID) or suffix in SUFFIXES or suffix == '.txt' else None
    if inner == [TRIALS, TOLD]:
        return TRIALS
    wanted = {TRIALS: {'.jpg'}, CUTOUTS: {'.png'}, RECIPES: {'.json'}, RESULTS: {'.safetensors'}, SHOTS: SUFFIXES}.get(inner[0], ())
    return inner[0] if len(inner) == 2 and suffix in wanted else None


def unpack(source, stem):
    """Bring a style back, and its training under its own name or beside the one that has it. Nothing that exists is changed."""
    with zipfile.ZipFile(source) as z:
        entries = [i for i in z.infolist() if not i.is_dir()]
        if any(i.flag_bits & 1 for i in entries):
            raise ValueError('這個檔案有密碼。先用壓縮軟體解開，重新壓成沒有密碼的 .zip 再匯入。')
        tops = {i.filename.split('/')[0] for i in entries}
        top = tops.pop() if len(tops) == 1 and all('/' in i.filename for i in entries) else ''
        parts = [(i, inner, at) for i in entries for inner in [i.filename.split('/')[1 if top else 0:]] if (at := place(inner)) is not None]
        taught = any(at == '' and Path(inner[0]).suffix.lower() in SUFFIXES for _, inner, at in parts)
        told = next((i for i, _, at in parts if at == ABOUT), None)
        if not taught and not told:
            raise ValueError('這個檔案裡沒有畫風，也沒有訓練用的圖片。')
        if sum(i.file_size for i, _, _ in parts) > shutil.disk_usage(HOME).free:
            raise ValueError('磁碟空間不夠，放不下這個檔案。')
        try:
            look = style_of(json.loads(z.read(told))) if told else None
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ValueError(f'{ABOUT} 的格式有誤。') from None
        old = top if fair(top) else stem
        # A result belongs to this training only under its own name. So every file that is written gets the name that is free.
        own = re.compile(re.escape(old) + r'-v\d+(\.json|-\d+\.safetensors|-\d+-[0-9a-f]{8}\.jpg)')

        def called(file, new):
            return new + file[len(old):] if own.fullmatch(file) else file

        held = {inner[1]: i for i, inner, at in parts if at == RESULTS}
        results = [(i, file) for file, i in held.items() if taught and own.fullmatch(file)]
        shots = {inner[1]: z.read(i) for i, inner, at in sorted(parts, key=lambda part: part[1]) if at == SHOTS}
        for data in shots.values():
            picture_kind(data)
        name = first_free(old, lambda new: not (HOME / new).exists() and all(
            not (path := LORAS / called(file, new)).exists() or holds(path, i.file_size, i.CRC) for i, file in results))

        def write(info, path):
            with z.open(info) as a, path.open('wb') as b:
                shutil.copyfileobj(a, b, PART)
            made = time.mktime((*info.date_time, 0, 0, -1))
            os.utime(path, (made, made))  # What is newer than the result decides about the next step.

        def keep(info, path):
            write(info, half := fresh / 'result.tmp')
            shutil.move(half, path)

        fresh, there = HOME / f'.import-{uuid.uuid4().hex}', {}
        try:
            for part in (TRIALS, CUTOUTS, RECIPES):
                (fresh / part).mkdir(parents=True)
            LORAS.mkdir(parents=True, exist_ok=True)
            if taught:
                for info, inner, at in parts:
                    if at in ('', TRIALS, CUTOUTS, RECIPES):
                        write(info, fresh / at / called(inner[-1], name) if at else fresh / inner[0])
                settings(fresh)
                for path in pictures(fresh):
                    with Image.open(path, formats=list(KINDS)) as image:
                        image.getexif()  # It reads a PNG to its end, and one that was cut off would end every step of the training.
                for info, file in results:
                    if not (path := LORAS / called(file, name)).exists():
                        keep(info, path)
            # The style takes a file that is there already, under whichever of its names. So a style that comes back is the same style.
            for file in [row['file'] for row in look['loras']] if look else ():
                if info := held.get(file):
                    base = Path(called(file, name) if taught and not holds(LORAS / file, info.file_size, info.CRC) else file).stem
                    path = LORAS / (first_free(base, lambda n: not (p := LORAS / f'{n}.safetensors').exists() or holds(p, info.file_size, info.CRC)) + '.safetensors')
                    if not path.exists():
                        keep(info, path)
                    there[file] = path.name
            if taught:
                os.replace(fresh, HOME / name)
        finally:
            shutil.rmtree(fresh, ignore_errors=True)
    if not look:
        return {'kind': 'training', 'name': name}

    def sent(data):
        return base64.b64encode(data).decode()

    return {'kind': 'style', **look, 'lora': there.get(look['lora']), 'loras': [{**row, 'file': there[row['file']]} for row in look['loras'] if row['file'] in there],
            'cover': next((sent(data) for file, data in shots.items() if Path(file).stem == COVER), None),
            'pictures': [sent(data) for file, data in shots.items() if Path(file).stem != COVER], 'training': name if taught else None}


def plain(name):
    """A name that a file or folder can have. A dot in it stays, as in 2.5D."""
    return FORBIDDEN.sub('', name).encode('utf-8', 'ignore').decode()[:80].strip('. ') or 'style'


def stem_of(file):
    """A name for the copy. A browser adds (1) to a file that it saved twice."""
    return plain(re.sub(r' \(\d+\)$', '', Path(file).stem))


def bring_lora(source, stem):
    """Put a LoRA file where ComfyUI finds it, and tell which style it is. It is read once, because it may come from a cloud drive."""
    size = source.seek(0, os.SEEK_END)
    source.seek(0)
    length = int.from_bytes(source.read(8), 'little')
    try:
        head = json.loads(source.read(length)) if 0 < length < min(size, HEADER) else None
    except ValueError:
        head = None
    if not isinstance(head, dict):
        raise ValueError('這不是 LoRA（.safetensors），也不是匯出的畫風（.zip）。')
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
    return {'kind': 'lora', 'file': path.name, 'name': str(about.get('noctq_name') or name)[:60], 'text': str(about.get('noctq_look') or '')}


def bring(source, stem):
    """A file that came from anywhere: an exported style or a LoRA alone. What it holds decides, not its name."""
    HOME.mkdir(parents=True, exist_ok=True)
    source.seek(0)
    zipped = source.read(2) == b'PK'
    source.seek(0)
    return (unpack if zipped else bring_lora)(source, stem)


def path_of(text):
    """The path that a person gave."""
    text = (text or '').strip().strip('"“”').strip()  # Explorer copies a path with quotes, and a phone bends them.
    if re.match(r'https?://', text, re.I):
        raise ValueError('這是網址。請先下載檔案，或填雲端硬碟在這台電腦上的路徑。')
    path = Path(text + '\\' if re.fullmatch('[a-z]:', text, re.I) else text)
    if not path.is_absolute():
        raise ValueError('請填完整的路徑，例如 D:\\LoRA\\水彩.safetensors。')
    return path


def bring_path(text):
    """Bring in the file at this path. A copy stays here, so the style still works when the disk or the cloud drive is away."""
    path = path_of(text)
    try:
        if path.is_dir():
            raise ValueError('這是資料夾。請填檔案的完整路徑。')
        with path.open('rb') as source:
            found = bring(source, stem_of(path))
    except OSError as exc:
        raise ValueError(unread(exc, path)) from None
    return {**found, 'path': str(path)} if found['kind'] == 'lora' else found


def look_into(text):
    """What a person can pick at this path: {'path', 'up', 'files': [{'name', 'path', 'bytes', 'time', 'away'}], 'folders': [{'name', 'path'}]}.

    '' is the folder for downloads. None is the computer itself: it has no path, and lies above every drive. A path to a file gives {'file'}."""
    if text is None:
        start = places.downloads()
        disks = [{'name': f'{root.rstrip(os.sep)} {label}'.strip(), 'path': root} for root, label in places.drives(network=True)]
        return {'path': None, 'up': None, 'files': [], 'folders': [{'name': '我的資料夾' if start == Path.home() else '下載', 'path': str(start)}, *disks]}
    path, files, folders = path_of(text) if text.strip() else places.downloads(), [], []
    try:
        if not stat.S_ISDIR(path.stat().st_mode):
            return {'file': str(path)}
        with os.scandir(path) as found:
            for entry in found:
                try:
                    about = entry.stat()  # Windows gave it along with the name. No file is opened, so none comes down from a cloud drive.
                except OSError:  # A link that leads nowhere.
                    continue
                marks, one = getattr(about, 'st_file_attributes', 0), {'name': entry.name, 'path': entry.path}
                if stat.S_ISDIR(about.st_mode):
                    folders.append((bool(marks & stat.FILE_ATTRIBUTE_HIDDEN) or entry.name.startswith('.'), entry.name.lower(), one))
                elif entry.name.lower().endswith(STYLES):
                    files.append({**one, 'bytes': about.st_size, 'time': about.st_mtime, 'away': bool(marks & AWAY)})
    except OSError as exc:
        raise ValueError(unread(exc, path)) from None
    return {'path': str(path), 'up': None if path.parent == path else str(path.parent),
            'files': sorted(files, key=lambda f: -f['time']), 'folders': [one for *_, one in sorted(folders, key=lambda f: f[:2])]}  # What Windows hides comes last.


def refusal(exc):
    """Why nothing came in, and what a person can do about it."""
    if isinstance(exc, (zipfile.BadZipFile, zlib.error, NotImplementedError, EOFError)):
        return '這個檔案不完整，或不是一般的 .zip。請重新下載或匯出一次，再匯入。'
    if isinstance(exc, OSError):
        if exc.errno is None:  # Pillow, not the disk.
            return '這個檔案裡有圖片打不開。請重新匯出一次，再匯入。'
        return '磁碟空間不夠，放不下這個檔案。請先清出空間，再匯入一次。' if exc.errno == errno.ENOSPC else f'沒有匯入：{exc.strerror or exc}'
    return str(exc)


def unread(exc, path):
    """The same for a file or folder of this computer."""
    if exc.errno in (None, errno.ENOSPC):
        return refusal(exc)
    if isinstance(exc, FileNotFoundError) or getattr(exc, 'winerror', 0) in (21, 123):  # A drive with nothing in it, and a name that no file can have.
        return '找不到這個檔案或資料夾。外接或雲端硬碟請先連上，再試一次。'
    try:
        about = path.stat()
        folder, away = stat.S_ISDIR(about.st_mode), getattr(about, 'st_file_attributes', 0) & AWAY
    except OSError:
        folder = away = False
    if away:
        return '這個檔案還在雲端，現在拿不到。請確認電腦上的雲端硬碟程式開著、也連得上網路，再試一次。'
    if isinstance(exc, PermissionError):
        return 'Windows 不讓工作台看這個資料夾。請把檔案移到「下載」，或選別的資料夾。' if folder else '現在讀不到這個檔案，可能有別的程式正在用它。請等它下載完，或關掉那個程式，再試一次。'
    return f'讀不到這個{"資料夾" if folder else "檔案"}：{(exc.strerror or str(exc)).rstrip("。.")}。請換一個試試。'


def check(b, shots):
    """What pack() needs, from what the page sent. ValueError when something is missing."""
    look, training = style_of(b) if b.get('text') else None, b.get('training')
    if training is not None and not (fair(training) and (HOME / training).is_dir()):
        raise ValueError('找不到這個訓練。')
    if not look and not training:
        raise ValueError('沒有可以匯出的內容。')
    loras = [row['file'] for row in look['loras']] if look else []
    if away := [file for file in loras if not (LORAS / file).is_file()]:
        raise ValueError('找不到這些 LoRA 的檔案：' + '、'.join(away))
    HOME.mkdir(parents=True, exist_ok=True)
    size = sum(path.stat().st_size for path in (*(LORAS / file for file in loras), *(path for path, _ in (training_parts(training) if training else ()))))
    if size > shutil.disk_usage(HOME).free:
        raise ValueError('磁碟空間不夠，沒辦法準備這個檔案。')
    return {'name': look['name'] if look else training, 'look': look, 'loras': loras, 'training': training, 'shots': [(file + picture_kind(data), data) for file, data in shots]}


async def wanted_from(board, req, checked=check):
    from noctq_looks import shots as kept  # It builds on this file.
    b = await board.body(req)
    shots = [(COVER, b['cover'])] if b.get('cover') else []
    shots += [(f'{REFERENCE}-{n}', data) for n, data in enumerate(b.get('pictures') or [], 1)]
    shots = [(file, await board.decode(data, '圖片')) for file, data in shots]  # Only a page that was open since before the styles had folders sends them.
    return await asyncio.to_thread(lambda: checked(b, shots or kept(b.get('name'))))


def mount_backup(app, board):
    def attached(file):
        return f"attachment; filename*=UTF-8''{quote(file, safe='')}"

    waiting = {}

    async def ask(req):
        """The page sends what is to be in the file, and gets the address to download it from."""
        try:
            wanted = await wanted_from(board, req)
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc) or '內容不完整。')
        except OSError as exc:
            return board.error(400, f'沒有匯出：{exc.strerror or exc}')
        key = uuid.uuid4().hex
        waiting[key] = wanted
        while len(waiting) > WAITING:
            waiting.pop(next(iter(waiting)))
        return board.reply({'url': '/api/style-pack/' + key})

    async def give(req):
        wanted = waiting.get(req.match_info['key'])
        if not wanted:
            return board.error(404, '這個下載已經過期，請再按一次「匯出」。')
        with tempfile.TemporaryFile(dir=HOME) as out:  # On the same disk as the pictures, and gone when it is closed.
            try:
                await asyncio.to_thread(pack, wanted, out)
            except (ValueError, OSError) as exc:
                return board.error(500, f'匯出沒有完成：{exc}')
            size = out.seek(0, os.SEEK_END)
            out.seek(0)
            res = web.StreamResponse(headers={'Content-Type': 'application/zip', 'Content-Length': str(size), 'Cache-Control': 'no-store',
                                              'Content-Disposition': attached(f'{plain(wanted["name"])}-{time.strftime("%Y%m%d")}.zip')})
            await res.prepare(req)
            while part := await asyncio.to_thread(out.read, PART):
                await res.write(part)
            await res.write_eof()
        return res

    async def upload(req):
        try:
            HOME.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryFile(dir=HOME) as out:
                async for part in req.content.iter_chunked(PART):
                    await asyncio.to_thread(out.write, part)
                return board.reply(await asyncio.to_thread(bring, out, stem_of(req.query.get('file', ''))))
        except REFUSED as exc:
            return board.error(400, refusal(exc))

    def on_this_computer(work):
        async def answer(req):
            try:
                text = (await board.body(req)).get('path', '')
                return board.reply(await asyncio.to_thread(work, text and str(text)))
            except REFUSED as exc:
                return board.error(400, refusal(exc))
        return answer

    app.add_routes([web.post('/api/style-pack', ask), web.get('/api/style-pack/{key}', give), web.post('/api/style-import', upload),
                    web.post('/api/style-file', on_this_computer(bring_path)), web.post('/api/style-folder', on_this_computer(look_into))])
