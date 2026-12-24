"""The folder that the person chose for backups, what goes there and when. noctq_daily.py does the work of a daily backup.

Besides that, every style that was trained and taken into use is copied there at once, because a LoRA cannot be downloaded again.
That copy is made here first and then moved over in one piece, because the folder may belong to a cloud drive or to a disk that is
not there right now. What could not be copied waits for the next time. Pictures and descriptions of the training are not in it.

Nothing in the folder is ever changed or deleted.
"""
import asyncio
import datetime
import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import zipfile
from pathlib import Path

from aiohttp import web

import noctq_daily as daily
import noctq_places as places
import noctq_secret as secret
from noctq_backup import RESULTS, check, first_free, pack, plain, wanted_from
from noctq_config import CONFIG
from noctq_training import HOME, RECIPES, put, state as last_run

PLACE = daily.PLACE  # What waits, and which folder it goes to.
STATE = PLACE / 'settings.json'
PRIVATE = ('圖片', '考題', '試畫的 ComfyUI 工作流')  # Parts of a recipe that hold words or file names of the person.
AGAIN = 3600  # Seconds until a backup that failed is tried once more.
OFTEN, DAYS = 3, 3  # So many failures in a row, or days without a backup, are worth a word on the page.
DEFAULTS = {
    'last': None, 'problem': '',  # Of the styles that were taken into use.
    'daily': False,  # Off until the person chooses a folder on the page: pictures and history go there too, and an older version promised that they do not.
    'at': '04:00', 'skip': [], 'private': [],  # The items that stay here, and the names that only go there with a password.
    'used': [],  # The LoRA files of private styles that were taken into use. The daily backup locks them.
    'wanted': None,  # Items that were asked for and are not there yet, also after a restart.
    'since': 0, 'tried': 0, 'again': None, 'done': None, 'failed': None, 'lock': None, 'id': None}
log = logging.getLogger('noctq-board.backup')
_one, _writing = threading.Lock(), threading.RLock()


def kept():
    return daily.known(STATE)


def state():
    """The folder comes from the settings file until the person chooses one on the page."""
    return {'folder': CONFIG.backup_dir, **DEFAULTS, **kept()}


def remember(**changes):
    with _writing:
        PLACE.mkdir(parents=True, exist_ok=True)
        put(STATE, json.dumps({**kept(), **changes}, ensure_ascii=False, indent=2))


def waiting():
    return sorted(PLACE.glob('*.zip'), key=lambda p: p.stat().st_mtime)


def view():
    now, moment = state(), time.time()
    return {**{k: now[k] for k in ('folder', 'last', 'problem', 'daily', 'at', 'done', 'failed')}, 'waiting': len(waiting()) if now['folder'] else 0,
            'where': places.kind_of(now['folder']) if now['folder'] else None, 'password': bool(secret.revealed(PLACE / daily.PASSWORD)), 'cannot': secret.available(),
            'warning': '' if due(now, moment, trained()) else warning(now, moment)}


def whole():
    """What only the settings show: the places to choose from, what there is to keep, and what is private."""
    now, styles = state(), daily.looks()
    names, items = daily.hidden(now['private'], styles), {item: {'id': item, 'on': item not in now['skip'], 'files': 0, 'bytes': 0} for item in daily.ITEMS}
    pieces, _ = daily.gather([kind for kind in daily.KINDS if kind != daily.MODELS], now['private'], now['used'])
    own = {}
    for piece in pieces:
        item = items[next(item for item, kinds in daily.ITEMS.items() if piece.kind in kinds)]
        item['files'] += 1
        item['bytes'] += piece.bytes
        if piece.kind in (daily.LOOKS, daily.TRAININGS):
            own.setdefault(piece.name, []).append(piece.kind)
    return {'places': places.places(CONFIG.data_dir, CONFIG.comfy_output), 'items': [*items.values()],
            'names': [{'name': name, 'what': own.get(name, []), 'private': name in names, 'follows': name in names and name not in now['private']} for name in sorted({*own, *now['private']})],
            'waits': 0 if secret.revealed(PLACE / daily.PASSWORD) else sum(piece.private for piece in pieces),
            'exposed': daily.exposed(now['folder'], names, styles) if now['folder'] else []}


# ---------- when ----------
def last_time(moment, at):
    """The newest moment at this time of the day, as seconds."""
    now, (hour, minute) = datetime.datetime.fromtimestamp(moment), map(int, at.split(':'))
    then = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    return (then if then <= now else then - datetime.timedelta(days=1)).timestamp()


def trained():
    """When the last training ended, or 0."""
    run = last_run()
    try:
        return (HOME / 'run.json').stat().st_mtime if run.get('step') == 'train' and run.get('ended') else 0
    except OSError:
        return 0


def due(now, moment, ended=0):
    """The items to back up now, or None. What was missed while the workbench was closed is made up for."""
    if not now['folder'] or moment < (now['again'] or 0):
        return None
    if now['wanted']:
        return now['wanted']
    late = now['again'] or max(last_time(moment, now['at']), ended) > now['tried']
    return [item for item in daily.ITEMS if item not in now['skip']] or None if now['daily'] and late else None


def warning(now, moment):
    """One sentence when the backups do not work, or ''."""
    if not now['folder'] or not now['daily']:
        return ''
    days, failed = int((moment - max((now['done'] or {}).get('moment', 0), now['since'])) / 86400), now['failed'] or {}
    if failed.get('count', 0) < OFTEN and days < DAYS:
        return ''
    return (f'已經 {days} 天沒有備份。' if days else '備份連續失敗。') + failed.get('text', '')


def settle(out, items):
    """Keep how a backup ended."""
    now, moment = state(), time.time()
    if out.get('problem'):
        return remember(tried=moment, again=moment + AGAIN, failed={'text': out['problem'], 'count': (now['failed'] or {}).get('count', 0) + 1, 'time': time.strftime('%Y-%m-%d %H:%M')})
    news = {'wanted': None, 'failed': None, 'again': moment + AGAIN if out.get('busy') and now['daily'] else None}  # The training that is running comes along later.
    if out.get('stopped'):
        return remember(tried=moment, **news)
    if items != ['loras']:
        news |= {'tried': moment, 'done': {'time': time.strftime('%Y-%m-%d %H:%M'), 'moment': moment, **{k: out[k] for k in ('files', 'bytes', 'used', 'waits', 'missed', 'busy')}}}
    remember(**news)


# ---------- the styles that are taken into use ----------
def secret_in(copy):
    """The LoRA files of a waiting copy that must not go out as it is, or None."""
    now, styles = state(), daily.looks()
    names = daily.hidden(now['private'], styles)
    with zipfile.ZipFile(copy) as z:
        inside = z.namelist()
    files = [name.rpartition('/')[2] for name in inside if name.split('/')[1:2] == [RESULTS]]
    private = inside[0].partition('/')[0] in map(plain, names) or any(daily.is_hidden(file, names, styles) for file in files)
    return files if private else None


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
                if (files := secret_in(copy)) is not None:  # The daily backup locks them with the password.
                    remember(used=sorted({*state()['used'], *files}), wanted=state()['wanted'] or ['loras'])
                    copy.unlink()
                    continue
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
            except (OSError, zipfile.BadZipFile) as exc:
                log.warning('%s was not copied to the backup folder: %r', copy.name, exc)
                remember(problem=daily.reason(exc))
                return


def new_settings(b):
    """What to remember of the choices that the page sent. ValueError when one of them cannot be used."""
    now, new, moment = state(), {}, time.time()
    if 'folder' in b:
        folder = str(b['folder'] or '').strip().strip('"').strip()  # Explorer copies a path with quotes.
        if folder and not Path(folder).is_absolute():
            raise ValueError('請填資料夾的完整路徑，例如 D:\\備份\\NoctQ。')
        new = {'folder': folder, 'problem': ''}
        if folder != now['folder']:
            new |= {'done': None, 'failed': None, 'again': None, 'wanted': None, 'since': moment, 'tried': moment}
            if folder and 'daily' not in kept():
                new['daily'] = True
    if 'daily' in b:
        new |= {'daily': b['daily'] is True, 'since': moment, 'tried': moment, 'again': None}  # The first one is made when its time comes, so there is time to mark what is private.
    if 'at' in b:
        if not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d', str(b['at'])):
            raise ValueError('請填時間，例如 04:00。')
        new['at'] = b['at']
    for key in ('skip', 'private'):
        if key in b:
            if not isinstance(b[key], list) or not all(isinstance(name, str) for name in b[key]):
                raise ValueError('內容不完整。')
            new[key] = sorted({*b[key]})
    return new


def keep_password(password):
    """Keep it for this Windows account, after a try whether this computer can use it."""
    if not isinstance(password, str) or not password or not all(' ' <= letter <= '~' for letter in password):
        raise ValueError('密碼請只用英文字母、數字和符號，換一台電腦才打得開。')
    if why := secret.available():
        raise ValueError(why)
    PLACE.mkdir(parents=True, exist_ok=True)
    path, now = PLACE / daily.PASSWORD, state()
    with tempfile.TemporaryDirectory(dir=PLACE) as folder:
        if not secret.works(Path(folder), password):
            raise ValueError('這台電腦的 tar.exe 不能用 AES-256 加密。請先更新 Windows。')
    if secret.revealed(path) == password:
        return
    half = path.with_suffix('.tmp')
    half.write_bytes(secret.protect(password))
    os.replace(half, path)
    remember(lock=uuid.uuid4().hex, **({'wanted': now['wanted'] or ['loras']} if now['used'] else {}))  # What was locked with another password is stored once more.


def mount_autobackup(app, board):
    going = {}  # The backup or restore that is running: how far it is, its task, and its process.
    said = {}  # What the last restore did, until the next one.

    def soon():
        board.launch(asyncio.to_thread(deliver))

    def shown():
        told = going.get('told')
        return {**view(), 'running': told, 'restored': said.get('text') and {**said}}

    async def work(job):
        """One job in a process of its own. Closing its input stops it, and so does the end of this process."""
        process = going['process'] = await asyncio.create_subprocess_exec(
            sys.executable, '-X', 'utf8', daily.__file__, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, limit=1 << 24,
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0) | getattr(subprocess, 'BELOW_NORMAL_PRIORITY_CLASS', 0))
        try:
            process.stdin.write(json.dumps(job).encode() + b'\n')
            if going.get('stop'):
                process.stdin.close()
            end = {'problem': '備份的程式還沒做完就結束了。'}
            async for line in process.stdout:
                told = json.loads(line)
                end = told.get('end', end)
                if 'end' not in told:
                    going['told'] |= told
            await process.wait()
            return end
        finally:
            if process.returncode is None:
                process.kill()

    async def run(do, job, after):
        try:
            out = await work({'do': do, **job})
            if not going.get('closing'):  # Otherwise it goes on after the next start.
                await asyncio.to_thread(after, out)
        except Exception:
            log.exception('The %s did not end well', do)
            if do == 'backup' and not going.get('closing'):
                await asyncio.to_thread(settle, {'problem': '備份的程式沒辦法執行。'}, job['items'])
        finally:
            if not going.get('closing'):
                going.clear()

    def begin(do, job, after):
        going['told'] = {'do': do, 'done': 0, 'total': 0, 'text': ''}
        going['task'] = asyncio.create_task(run(do, job, after))

    async def look():
        """Begin a backup when it is time for one."""
        if going or board.maintenance.draining:
            return
        now, ended = await asyncio.to_thread(state), await asyncio.to_thread(trained)
        if now['folder'] and not now['id']:
            now['id'] = 'NoctQ-' + uuid.uuid4().hex[:8]
            await asyncio.to_thread(remember, id=now['id'])
        if going or not (items := due(now, time.time(), ended)):
            return
        kinds = [kind for item, kinds in daily.ITEMS.items() if item in items for kind in kinds]
        begin('backup', {'items': items, 'kinds': kinds, **{k: now[k] for k in ('folder', 'private', 'used', 'lock', 'id')}}, lambda out: settle(out, items))

    async def show(req):
        if waiting() and state()['folder']:
            soon()  # The disk may be back.
        told = await asyncio.to_thread(shown)
        return board.reply({**told, **(await asyncio.to_thread(whole) if 'all' in req.query else {})})

    async def answer(req, act):
        """Do what the page asked for, and tell how things are now."""
        try:
            await act(await board.body(req))
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc) or '內容不完整。')
        except daily.Trouble as exc:
            return board.error(503, str(exc))
        except OSError as exc:
            return board.error(500, f'沒有存下設定：{exc.strerror or exc}')
        return board.reply(await asyncio.to_thread(shown))

    async def choose(req):
        async def act(b):
            await asyncio.to_thread(lambda: remember(**new_settings(b)))
            await asyncio.to_thread(deliver)
        return await answer(req, act)

    async def now(req):
        async def act(_):
            chosen = state()
            if not chosen['folder']:
                raise ValueError('請先選備份的位置。')
            await asyncio.to_thread(remember, wanted=[item for item in daily.ITEMS if item not in chosen['skip']] or None, again=None)
            await look()
        return await answer(req, act)

    async def stop(req):
        async def act(_):
            going.update({'stop': True} if going else {})
            if going.get('process'):
                going['process'].stdin.close()
        return await answer(req, act)

    async def password(req):
        async def act(b):
            await asyncio.to_thread(keep_password, b.get('password'))
            await look()
        return await answer(req, act)

    async def dates(req):
        """The backups in the folder, or what one of them holds."""
        folder, date = state()['folder'], req.match_info.get('date')
        try:
            if not date:
                return board.reply({'dates': await asyncio.to_thread(daily.dates, folder) if folder else []})
            if daily.DATE.fullmatch(date):
                return board.reply(await asyncio.to_thread(daily.inside, folder, date))
        except OSError as exc:
            return board.error(503, f'連不上備份的資料夾。{exc.strerror or exc}')
        except daily.Trouble as exc:
            return board.error(503, str(exc))
        return board.error(404, '找不到這次備份。')

    async def restore(req):
        async def act(b):
            wanted, own = b.get('wanted'), b.get('password') or ''
            if not daily.DATE.fullmatch(str(b.get('date'))) or not isinstance(wanted, list) or not wanted or not all(isinstance(x, str) for x in wanted) or not isinstance(own, str):
                raise ValueError('請選日期和要還原的項目。')
            if any(x.startswith(daily.SEALED + '/') for x in wanted) and not own and not await asyncio.to_thread(secret.revealed, PLACE / daily.PASSWORD):
                raise ValueError('私人的內容要輸入密碼。')
            if going:
                raise ValueError('正在備份或還原，請等它做完。')
            said.clear()

            def after(out):
                said.update(text=out.get('problem') or out['text'], failed=bool(out.get('problem') or out.get('failed')))
                if out.get('private'):
                    remember(private=sorted({*state()['private'], *out['private']}))
                board.bump()
            begin('restore', {'folder': state()['folder'], 'date': b['date'], 'wanted': wanted, 'password': own}, after)
        return await answer(req, act)

    async def add(req):
        """The page sends a style that was just taken into use. It answers when the copy has arrived, or waits."""
        if not state()['folder']:
            return board.reply(view())
        try:
            wanted = await wanted_from(board, req, lambda b, shots: check({**b, 'training': None}, shots))
            await asyncio.to_thread(prepare, wanted)
            await asyncio.to_thread(deliver)
            await look()
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc) or '內容不完整。')
        except OSError as exc:
            return board.error(500, f'沒有備份：{exc.strerror or exc}')
        return board.reply(view())

    async def watch(app):
        soon()

        async def always():
            await asyncio.sleep(10)  # The page comes first after a start.
            while True:
                try:
                    await look()
                except Exception as exc:  # The next look may do better.
                    log.warning('Could not look whether a backup is due: %r', exc)
                await asyncio.sleep(20)
        task = asyncio.create_task(always())
        yield
        task.cancel()
        going['closing'] = True
        if going.get('process'):
            going['process'].stdin.close()
        if going.get('task') and not (await asyncio.wait({going['task']}, timeout=10))[0]:
            going['process'].kill()

    app.cleanup_ctx.append(watch)
    app.add_routes([web.get('/api/backup', show), web.post('/api/backup', choose), web.post('/api/backup/style', add), web.post('/api/backup/now', now), web.post('/api/backup/stop', stop),
                    web.post('/api/backup/password', password), web.get('/api/backup/dates', dates), web.get('/api/backup/dates/{date}', dates), web.post('/api/backup/restore', restore)])
