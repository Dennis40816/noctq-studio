"""Keep a copy of every style that was trained and taken into use, in a folder that the person chose.

A LoRA cannot be downloaded again. The copy is made here first and then moved over in one piece, because the folder may
belong to a cloud drive or to a disk that is not there right now. What could not be copied waits for the next time.

Nothing in that folder is ever changed or deleted. Pictures and descriptions of the training never go there.
"""
import asyncio
import hashlib
import json
import logging
import os
import re
import shutil
import threading
import time
import uuid
import zipfile
from pathlib import Path

from aiohttp import web

from noctq_backup import COVER, check, first_free, pack, plain, wanted_from
from noctq_config import CONFIG
from noctq_training import HOME, RECIPES

PLACE = CONFIG.data_dir / 'backup'  # What waits, and which folder it goes to.
STATE = PLACE / 'settings.json'
PRIVATE = ('圖片', '考題', '試畫的 ComfyUI 工作流')  # Parts of a recipe that hold words or file names of the person.
log = logging.getLogger('noctq-board.backup')
_one = threading.Lock()


def kept():
    try:
        found = json.loads(STATE.read_text('utf-8'))
        return found if isinstance(found, dict) else {}
    except (OSError, ValueError):
        return {}


def state():
    """The folder comes from the settings file until the person chooses one on the page."""
    return {'folder': CONFIG.backup_dir, 'last': None, 'problem': '', **kept()}


def remember(**changes):
    PLACE.mkdir(parents=True, exist_ok=True)
    half = STATE.with_suffix('.tmp')
    half.write_text(json.dumps({**kept(), **changes}, ensure_ascii=False, indent=2), 'utf-8')
    os.replace(half, STATE)


def waiting():
    return sorted(PLACE.glob('*.zip'), key=lambda p: p.stat().st_mtime)


def view():
    now = state()
    return {**now, 'waiting': len(waiting()) if now['folder'] else 0}


def recipe(lora):
    """[(file name, data)]: the models and the settings of the training that made this file. Its pictures are only counted."""
    made = re.fullmatch(r'((.+)-v\d+)-\d+\.safetensors', lora)
    try:
        told = json.loads((HOME / made[2] / RECIPES / f'{made[1]}.json').read_text('utf-8')) if made else None
    except (OSError, ValueError):
        told = None
    if not isinstance(told, dict):
        return []
    pictures, writer = told.get('圖片'), told.get('寫描述')
    told = {**{k: v for k, v in told.items() if k not in PRIVATE}, '圖片張數': len(pictures) if isinstance(pictures, list) else None}
    if isinstance(writer, dict):
        told['寫描述'] = {k: v for k, v in writer.items() if k not in ('描述方向', '必寫項目')}
    return [(f'{made[1]}.json', json.dumps(told, ensure_ascii=False, indent=2))]


def contents(path):
    """What is in a zip, without the times. None when it cannot be read."""
    try:
        with zipfile.ZipFile(path) as z:
            return sorted((i.filename, i.file_size, i.CRC) for i in z.infolist())
    except (OSError, zipfile.BadZipFile):
        return None


def fingerprint(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').digest()


def name_in(folder, name, copy):
    """The name for this copy: the first that nothing uses, or the one that holds the same already."""
    return first_free(name, lambda n: not (p := folder / f'{n}.zip').exists() or contents(p) == contents(copy))


def prepare(wanted):
    """Make the whole file on this computer."""
    PLACE.mkdir(parents=True, exist_ok=True)
    half = PLACE / f'.{uuid.uuid4().hex}.tmp'
    try:
        with half.open('w+b') as out:
            pack({**wanted, 'training': None, 'recipes': [part for file in wanted['loras'] for part in recipe(file)]}, out)
        name = name_in(PLACE, plain(Path(wanted['loras'][0]).stem if wanted['loras'] else wanted['name']), half)
        if not (goal := PLACE / f'{name}.zip').exists():
            os.replace(half, goal)
    finally:
        half.unlink(missing_ok=True)


def deliver():
    """Move over what waits. It stops at the first problem and keeps the rest."""
    with _one:
        folder = state()['folder']
        if not folder or not (copies := waiting()):
            return
        folder = Path(folder)
        for copy in copies:
            try:
                folder.mkdir(parents=True, exist_ok=True)
                name = name_in(folder, copy.stem, copy)
                if not (goal := folder / f'{name}.zip').exists():
                    half = folder / f'.{name}.{uuid.uuid4().hex}.part'
                    try:
                        shutil.copyfile(copy, half)
                        if fingerprint(half) != fingerprint(copy):  # Its size says nothing: Google Drive tells an older one for a moment.
                            raise OSError('複製過去的檔案不完整')
                        os.rename(half, goal)  # On Windows this never replaces a file.
                    finally:
                        half.unlink(missing_ok=True)
                copy.unlink()
                remember(last={'file': goal.name, 'time': time.strftime('%Y-%m-%d %H:%M')}, problem='')
            except OSError as exc:
                log.warning('%s was not copied to the backup folder: %r', copy.name, exc)
                remember(problem=str(exc.strerror or exc))
                return


def mount_autobackup(app, board):
    def soon():
        board.launch(asyncio.to_thread(deliver))

    async def show(req):
        if waiting() and state()['folder']:
            soon()  # The disk may be back.
        return board.reply(view())

    async def choose(req):
        try:
            folder = str((await board.body(req)).get('folder') or '').strip().strip('"').strip()  # Explorer copies a path with quotes.
            if folder and not Path(folder).is_absolute():
                raise ValueError('請填資料夾的完整路徑，例如 D:\\備份\\NoctQ。')
            await asyncio.to_thread(remember, folder=folder, problem='')
            await asyncio.to_thread(deliver)
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc))
        except OSError as exc:
            return board.error(500, f'沒有存下設定：{exc.strerror or exc}')
        return board.reply(view())

    async def add(req):
        """The page sends a style that was just taken into use. It answers when the copy has arrived, or waits."""
        if not state()['folder']:
            return board.reply(view())
        try:
            wanted = await wanted_from(board, req, lambda b, shots: check({**b, 'training': None}, [shot for shot in shots if shot[0] == COVER]))
            await asyncio.to_thread(prepare, wanted)
            await asyncio.to_thread(deliver)
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc) or '內容不完整。')
        except OSError as exc:
            return board.error(500, f'沒有備份：{exc.strerror or exc}')
        return board.reply(view())

    async def begin(app):
        soon()

    app.on_startup.append(begin)
    app.add_routes([web.get('/api/backup', show), web.post('/api/backup', choose), web.post('/api/backup/style', add)])
