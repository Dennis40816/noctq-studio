"""The folder that the person chose for backups, what goes there and when. noctq_daily.py does the work of a daily backup.

Besides that, every style that was trained and taken into use is copied there at once, because a LoRA cannot be downloaded again.
That copy is made here first and then moved over in one piece, because the folder may belong to a cloud drive or to a disk that is
not there right now. What could not be copied waits for the next time. Pictures and descriptions of the training are not in it.

With a password nothing goes there unlocked. Such a style waits for no copy of its own then: a backup of it begins at once.

What the workbench deletes there by itself is what lies there once more, as the person chose. See Broom in noctq_daily.py. All other files go only when the person confirms it.
"""
import asyncio
import contextlib
import datetime
import hashlib
import json
import logging
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import zipfile
from pathlib import Path

from aiohttp import web

import noctq_before as before
import noctq_daily as daily
import noctq_places as places
import noctq_secret as secret
from noctq_backup import COVER, RESULTS, check, first_free, pack, plain, wanted_from
from noctq_config import CONFIG
from noctq_private import Marks, said
from noctq_training import HOME, RECIPES, got, state as last_run

PLACE = daily.PLACE  # What waits, and which folder it goes to.
STATE = PLACE / daily.CHOICES
MARK = PLACE / daily.WORK / 'restoring'  # Beside the note of the same name. An older release keeps the note but empties this folder when it starts. So without the mark nobody knows whether the restore was done there.
PRIVATE = ('圖片', '考題', '試畫的 ComfyUI 工作流')  # Parts of a recipe that hold words or file names of the person.
AGAIN = 3600  # Seconds until a backup that failed is tried once more.
OFTEN, DAYS = 3, 3  # So many failures in a row, or days without a backup, are worth a word on the page.
SMALL = ('styles', 'loras')  # What a backup looks at that begins because a style was taken into use, when there is none every day.
DEFAULTS = {
    'last': None, 'problem': '',  # Of the styles that were taken into use. left: the items without a tick, so they were not stored.
    'held': None,  # The style that a locked backup was asked for. It becomes the last one when that has ended.
    'daily': False,  # Off until the person chooses a folder on the page: an older version promised that nothing but the styles in use goes there.
    'at': '04:00', 'skip': [],  # The items that stay here.
    'private': [], 'open': [], 'owners': {}, 'made': {},  # Which names only go there with a password, and what ties others to them. See noctq_private.py.
    'old': daily.OLD[0],  # What to do with older files, see OLD in noctq_daily.py.
    'wanted': None,  # Items that were asked for and are not there yet, also after a restart.
    'asked': None,  # Another one whenever a style asks for a backup, so one that is running does not take it for done.
    'restoring': None,  # The restore that runs, until it has ended: {folder, date, wanted, typed}. typed: with a password that this computer does not keep, and it is not in here. by_hand: it was tried again and did not work, so it does not go on by itself.
    'since': 0, 'tried': 0, 'again': None, 'done': None, 'failed': None, 'lock': None, 'id': None}
log = logging.getLogger('noctq-board.backup')
_one, _writing = threading.Lock(), threading.RLock()


def kept():
    """What stands in the file. OSError when nobody can tell: without it, private things would look like all others."""
    try:
        found = json.loads(got(STATE))
    except FileNotFoundError:
        return {}
    except ValueError:
        found = None
    if not isinstance(found, dict):
        raise OSError(f'讀不到備份的設定。請刪除 {STATE}，再重新選位置，並勾好私人的畫風。')
    return found


def state():
    """The folder comes from the settings file until the person chooses one on the page."""
    return {'folder': CONFIG.backup_dir, **DEFAULTS, **kept()}


def remember(**changes):
    with _writing:
        PLACE.mkdir(parents=True, exist_ok=True)
        text, half = json.dumps({**kept(), **changes}, ensure_ascii=False, indent=2), STATE.with_suffix('.tmp')
        with half.open('w', encoding='utf-8') as file:
            file.write(text)
            file.flush()
            os.fsync(file.fileno())  # Or a power cut leaves an empty file, and with it goes what is private.
        for last in [False] * 40 + [True]:
            try:
                return os.replace(half, STATE)
            except PermissionError:  # A backup reads it right now.
                if last:
                    raise
                time.sleep(.025)


def cut_off():
    """The restore that was not ended, or None. When an older release ran in between, it may be done by now. Then what the person deleted since must not come back by itself."""
    cut = state()['restoring']
    return {**cut, 'by_hand': True} if cut and not MARK.is_file() else cut


def marks():
    """What is private now. The ties that were found are kept."""
    with _writing:
        now = state()
        found = Marks(now)
        news = {key: value for key, value in found.found().items() if value != now[key]}
        if news:
            remember(**news)
        return found


def keep_private(names, owners):
    """These are private from now on, whatever was said about them before. It is on the disk when this comes back."""
    with _writing:
        now, known = state(), {name.casefold() for name in names}
        remember(private=sorted({*now['private'], *names}), open=[name for name in now['open'] if name.casefold() not in known],
                 owners={**now['owners'], **{file: sorted({*now['owners'].get(file, ()), *owner}) for file, owner in owners.items()}})


def waiting():
    return sorted(PLACE.glob('*.zip'), key=lambda p: p.stat().st_mtime)


def lost(now):
    """Whether a password was kept that nobody can read any more, such as after a new installation of Windows. Then most things are not backed up."""
    return bool(now['lock']) and not secret.revealed(PLACE / daily.PASSWORD)


def locked(now):
    """Whether a password was set. Then nothing leaves this computer without it, also while Windows cannot read it any more."""
    return bool(now['lock'] or secret.revealed(PLACE / daily.PASSWORD))


def ask_for(now):
    """What to remember, so that a style that was just taken into use is backed up: with all the others when there is a backup every day, or alone."""
    more = {*(now['wanted'] or ()), *(chosen_items(now) if now['daily'] else SMALL)}
    return {'wanted': [item for item in daily.ITEMS if item in more], 'asked': uuid.uuid4().hex}


def has_videos():
    return bool(CONFIG.video_models or daily.video_folder().is_dir())


def chosen_items(now, items=daily.ITEMS):
    return [item for item in items if item not in now['skip'] and (item != 'videos' or has_videos())]


def unlocked(now):
    """Whether selected items stay here only because there is no password yet."""
    return bool(now['folder'] and chosen_items(now, ('history', 'pictures', 'videos')) and not secret.available() and not lost(now) and not secret.revealed(PLACE / daily.PASSWORD))


def first():
    """When the oldest picture of the history was made, or None."""
    try:
        with contextlib.closing(sqlite3.connect(f'{daily.DB.as_uri()}?mode=ro', uri=True, timeout=1)) as c:
            return datetime.datetime.fromisoformat(c.execute("SELECT MIN(created) FROM jobs WHERE archived_at IS NULL AND status='done'").fetchone()[0]).timestamp()
    except (sqlite3.Error, TypeError, ValueError, OSError):
        return None


def view():
    now, moment = state(), time.time()
    videos, bare = has_videos(), unlocked(now)
    return {**{k: now[k] for k in ('folder', 'last', 'problem', 'daily', 'at', 'old', 'done', 'failed')}, 'waiting': len(waiting()) if now['folder'] else 0,
            'where': places.kind_of(now['folder']) if now['folder'] else None, 'password': bool(secret.revealed(PLACE / daily.PASSWORD)), 'lost': lost(now), 'cannot': secret.available(), 'bare': bare,
            'videos': videos, 'bareVideos': bare and videos and 'videos' not in now['skip'],
            'before': before.warning(), 'warning': None if due(now, moment, trained()) else warning(now, moment)}


def away(folder):
    try:
        return not os.path.isdir(daily.far(folder))
    except OSError:
        return True


def whole():
    """What only the settings show: the places to choose from, what there is to keep, and what is private."""
    now, found = state(), marks()
    items = {item: {'id': item, 'on': item not in now['skip'], 'files': 0, 'bytes': 0} for item in daily.ITEMS if item != 'videos' or has_videos()}
    pieces = daily.gather([kind for item in items for kind in daily.ITEMS[item] if kind != daily.MODELS], found)
    own = {name: [] for name in found.listed()}
    for piece in pieces:
        item = items[next(item for item, kinds in daily.ITEMS.items() if piece.kind in kinds)]
        item['files'] += 1
        item['bytes'] += piece.bytes
        for name in [piece.name] if piece.kind in (daily.LOOKS, daily.TRAININGS) else found.why(piece.name) if piece.kind in daily.TWIN else ():
            own.setdefault(name, []).extend([piece.kind] if piece.kind not in own.get(name, ()) else [])
    return {'places': places.places(CONFIG.data_dir, CONFIG.comfy_output), 'items': [*items.values()],
            'names': [{'name': name, 'called': daily.LOOKS in what and (said(name) or {}).get('name') or name, 'what': what, 'private': found.holds(name)} for name, what in sorted(own.items())],
            'waits': 0 if secret.revealed(PLACE / daily.PASSWORD) else sum(piece.private and piece.kind not in daily.LOCKED for piece in pieces),
            'away': bool(now['folder']) and away(now['folder']), 'exposed': daily.exposed(now['folder'], found, locked(now)) if now['folder'] else []}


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
    if wanted := chosen_items(now, now['wanted'] or ()):
        return wanted
    late = now['again'] or max(last_time(moment, now['at']), ended) > now['tried']
    if now['daily'] and late:
        return chosen_items(now) or None


def warning(now, moment):
    """{'id', 'text'}: a word for the page when something is wrong with the backups, or None. It is said once for every id."""
    done, failed = now['done'] or {}, now['failed'] or {}
    if now['folder'] and lost(now):
        return {'id': f"password {now['lock']}", 'text': '這台電腦存的備份密碼讀不出來了，所以現在沒有備份。請到設定再輸入一次。'}
    if now['folder'] and (bare := done.get('exposed')):  # An older version kept the names.
        return {'id': f"exposed {done.get('which')}", 'text': f"備份的資料夾裡有 {len(bare) if isinstance(bare, list) else bare:,} 個檔案沒有加密。"}
    if not now['folder']:
        return {'id': 'none', 'text': '畫好的圖和畫風都還沒有備份。選一個位置，之後每天會自動存。'} if (began := first()) and moment - began > DAYS * 86400 else None
    if not now['daily']:
        return switched_off(now, moment) or damage(now)
    days = int((moment - max(done.get('moment', 0), now['since'])) / 86400)
    if failed.get('count', 0) < OFTEN and days < DAYS:
        if hurt := damage(now):
            return hurt
        if done and unlocked(now):
            left = '畫好的圖、歷史紀錄和對話'
            if has_videos() and 'videos' not in now['skip']:
                left = '、'.join(name for item, name in [('pictures', '畫好的圖'), ('history', '歷史紀錄和對話'), ('videos', '影片')] if item not in now['skip'])
            return {'id': 'bare', 'text': f'備份裡還沒有{left}，因為還沒有設密碼。'}
        return None
    return {'id': 'failed ' + str(done.get('time', now['folder'])), 'text': (f'已經 {days} 天沒有備份。' if days else '備份連續失敗。') + failed.get('text', '')}


def switched_off(now, moment):
    """The same when there is a folder, but nobody makes backups. Somebody who makes them by hand hears nothing as long as they do."""
    done = now['done'] or {}
    days = int((moment - max(done.get('moment', 0), now['since'])) / 86400)
    if not now['folder'] or now['daily'] or days < DAYS:
        return None
    return {'id': 'off ' + str(done.get('time', now['folder'])),
            'text': f"每天自動備份沒有打開，{f'已經 {days} 天沒有備份' if done else '也還沒有備份過'}。到設定打開之後，每天會自動存。"}


def damage(now):
    """The same when files in the backup do not hold any more what was stored. Nothing is repaired or deleted before the person does something."""
    hurt = (now['done'] or {}).get('damaged')
    return {'id': f"damaged {now['done'].get('hurt')}", 'text': f'備份裡有 {hurt:,} 個檔案壞了，還原時會少掉裡面的內容。到備份設定按「查看壞掉的檔案」。刪掉它們，下次備份就會重存電腦上還有的內容。'} if hurt else None


def harm(folder):
    """What 'done' says about the damaged files: how many, and which, so other ones are told about once more."""
    places = sorted(daily.damaged(folder))
    return {'damaged': len(places), 'hurt': daily.digest(places) if places else ''}


def settle(out, items):
    """Keep how a backup ended."""
    now, moment = state(), time.time()
    if out.get('changed'):  # It goes on at once with what the person wants now. In another folder it waits for its time.
        return remember(wanted=now['wanted'] or items if now['folder'] == out['folder'] else None)
    if out.get('problem'):
        return remember(tried=moment, again=moment + AGAIN, failed={'text': out['problem'], 'count': (now['failed'] or {}).get('count', 0) + 1, 'time': time.strftime('%Y-%m-%d %H:%M')})
    small = {*items} <= {*SMALL} and items != chosen_items(now)  # The next one comes at its time all the same.
    news = {'wanted': now['wanted'] if out.get('asked', now['asked']) != now['asked'] else None, 'failed': None, 'again': moment + AGAIN if out.get('busy') and now['daily'] else None}  # The training that is running comes along later.
    if out.get('stopped'):
        return remember(tried=moment, **news)
    if lost(now):  # Nothing was stored, so the last one that was done stays the last one. What is wanted begins when the password is there again.
        return remember(tried=moment, again=moment + AGAIN, wanted=now['wanted'])
    if not small:
        bare = out['exposed'] or []  # There may be thousands of them, and this file is read all the time.
        news |= {'tried': moment, 'done': {'named': out.get('named'), 'bared': out.get('bare', 0), 'time': time.strftime('%Y-%m-%d %H:%M'), 'moment': moment, **{k: out[k] for k in ('files', 'bytes', 'used', 'waits', 'missed', 'busy')}, **{k: out[k] for k in (*daily.NOTHING, 'checked') if k in out}, **harm(now['folder']),
                                           'exposed': len(bare), 'which': daily.digest(bare)}}
    if now['held'] and news['wanted'] is None and not out.get('missed'):
        news |= {'last': {**now['held'], 'time': time.strftime('%Y-%m-%d %H:%M')}, 'held': None}
    elif (last := now['last']) and out.get('cleared') and last['file'].endswith('.zip') and not (Path(now['folder']) / last['file']).exists():
        news['last'] = {**last, 'file': last['file'][:-4]}  # That copy was cleared away. The style lies there locked, under no name.
    remember(**news)


# ---------- the styles that are taken into use ----------
def secret_in(copy):
    """({private names}, {its LoRA files: private names}) of a waiting copy that must not go out as it is, or None."""
    found = marks()
    with zipfile.ZipFile(copy) as z:
        inside = z.namelist()
    top, files = inside[0].partition('/')[0], [name.rpartition('/')[2] for name in inside if name.split('/')[1:2] == [RESULTS]]
    names = {name for name in found.listed() if plain(name) == top}
    if not names and not found.holds(top) and not any(map(found.lora, files)):
        return None
    names |= {top} if top.casefold() not in found.open and not names else set()
    return names, {file: names | {*found.why(file)} for file in files}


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


def hold_back(copy):
    """Whether this copy is private, as all of them are when there is a password. Then it does not go out like this, and a backup that locks the style and its LoRA is asked for."""
    private, everything = secret_in(copy), locked(state())
    if not private and not everything:
        return False
    with _writing:
        if private:
            keep_private(*private)
        now = state()
        if everything:  # The ticks say what goes there. The page says so when that leaves the style out.
            held = {'file': copy.stem, 'left': [item for item in SMALL if item in now['skip']]}
            remember(**({'last': {**held, 'time': time.strftime('%Y-%m-%d %H:%M')}, 'held': None} if len(held['left']) == len(SMALL) else {**ask_for(now), 'last': None, 'held': held}))
        else:
            remember(wanted=now['wanted'] or ['loras'])
    copy.unlink()
    return True


def deliver():
    """Move over what waits. It stops at the first problem and keeps the rest."""
    with _one:
        if folder := state()['folder']:
            daily.drop_halves(folder)
        if not (copies := waiting()) or not folder:
            return
        folder = Path(folder)
        for copy in copies:
            try:
                if hold_back(copy):
                    continue
                folder.mkdir(parents=True, exist_ok=True)
                name = name_in(folder, copy.stem, copy)
                if not (goal := folder / f'{name}.zip').exists():
                    half = folder / f".{state()['id'] or 'NoctQ'}-style.part"  # Always the same name, and it tells nothing. What a power cut leaves is found again by it.
                    try:
                        shutil.copyfile(copy, half)
                        with half.open('r+b') as file:
                            daily.settle(file)
                        if fingerprint(half) != fingerprint(copy):  # Its size says nothing: Google Drive tells an older one for a moment.
                            raise OSError('複製過去的檔案不完整')
                        with _writing:  # It may have been marked while it was copied. A mark is on the disk before this, or comes after it.
                            if hold_back(copy):
                                continue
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
    """What to remember of the choices that the page sent. ValueError when one of them cannot be used.

    'private' holds only the names that the person ticked or not: {name: whether it is private}. The page may not know about every name."""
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
    if 'old' in b:
        if b['old'] not in daily.OLD:
            raise ValueError('請選舊的備份要怎麼處理。')
        new['old'] = b['old']  # It counts from the next backup on. Nothing is deleted now.
    if 'skip' in b:
        if not isinstance(b['skip'], list) or not all(isinstance(name, str) for name in b['skip']):
            raise ValueError('內容不完整。')
        new['skip'] = sorted({*b['skip']})
        if 'videos' in now['skip'] and 'videos' not in new['skip'] and not has_videos():
            new['skip'].append('videos')  # The hidden tick was not on the page.
    if 'private' in b:
        if not isinstance(b['private'], dict) or not all(isinstance(on, bool) for on in b['private'].values()):
            raise ValueError('內容不完整。')
        said = {name.casefold() for name in b['private']}
        new |= {key: sorted({*(name for name in now[key] if name.casefold() not in said), *(name for name, on in b['private'].items() if on == (key == 'private'))}) for key in ('private', 'open')}
        new['made'] = {made: name for made, name in now['made'].items() if b['private'].get(name) is not False}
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
            raise ValueError('這台電腦沒辦法用 AES-256 加密，所以沒有存下密碼。')
    if secret.revealed(path) == password:
        return
    half = path.with_suffix('.tmp')
    half.write_bytes(secret.protect(password))
    os.replace(half, path)
    # What was locked with another password is stored once more. What waited for the password, or for another try, begins now.
    remember(lock=uuid.uuid4().hex, again=now['again'] and time.time(), **(ask_for(now) if now['owners'] else {}))


def mount_autobackup(app, board):
    going = {}  # The backup or restore that is running: how far it is, its task, and its process.
    said = {}  # What the last restore did, until the next one.
    catalog = {}  # One sorted snapshot. A page of rows needs no second scan of a cloud drive.

    def soon():
        board.launch(asyncio.to_thread(deliver))

    def shown():
        told = going.get('told')
        out = {**view(), 'running': told, 'restored': said.get('text') and {**said}, 'cut': None}
        if not told and (cut := cut_off()):  # The workbench ended in the middle of it.
            typed, by_hand, away = cut['typed'], cut.get('by_hand', False), not Path(cut['folder']).is_dir()
            out['cut'] = {'date': cut['date'], 'wanted': cut['wanted'], 'alone': not (typed or by_hand or away), 'id': f"cut {cut['date']} {typed} {by_hand}",
                          'text': '還原做到一半，工作台就關了。' + ('請再輸入一次密碼，按「還原勾選的」就會接著做。' if typed else '按「還原勾選的」就會接著做。' if by_hand
                                                    else '連得上備份的資料夾之後，會自動接著做。' if away else '等一下會自動接著做。')}
        return out

    async def halt():
        """End the running backup and wait for it, so that nothing goes out with the older choices any more. It goes on afterwards."""
        if going.get('told', {}).get('do') != 'backup':
            return
        going['changed'], task = True, going['task']
        going['stop'] = True
        if going.get('process'):
            going['process'].stdin.close()
        if not (await asyncio.wait({task}, timeout=10))[0]:
            going['process'].kill()
            await asyncio.wait({task})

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
                if 'keep' in told:  # The process waits for the answer before it puts any of them into its place.
                    await asyncio.to_thread(keep_private, *told['keep'])
                    if not process.stdin.is_closing():
                        process.stdin.write(b'\n')
                elif 'end' in told:
                    end = told['end']
                else:
                    going['told'] |= told
            await process.wait()
            return end
        finally:
            if process.returncode is None:
                process.kill()

    def unmark():
        with contextlib.suppress(OSError):
            MARK.unlink(missing_ok=True)
            MARK.parent.rmdir()

    def note_restore(now):
        """Without it a restore that is cut off does not go on by itself. That is no reason to stop this one."""
        try:
            if now:
                MARK.parent.mkdir(parents=True, exist_ok=True)
                MARK.touch()
            remember(restoring=now)
            if not now:
                unmark()
        except OSError as exc:
            log.warning('What is restored was not noted: %r', exc)

    async def run(do, job, after, note):
        try:
            if note:
                await asyncio.to_thread(note_restore, note)
            out = await work({'do': do, **job})
            if going.get('changed'):
                out['changed'] = True
            if not going.get('closing'):  # Otherwise it goes on after the next start.
                await asyncio.to_thread(after, out)
        except Exception:
            log.exception('The %s did not end well', do)
            if not going.get('closing'):
                await asyncio.to_thread(after, {'problem': f"{'備份' if do == 'backup' else '還原'}的程式沒有做完。"})
        finally:
            if not going.get('closing'):
                going.clear()

    def begin(do, job, after, note=None):
        going['told'] = {'do': do, 'done': 0, 'total': 0, 'text': ''}
        going['task'] = asyncio.create_task(run(do, job, after, note))

    def bring_back(folder, date, wanted, own='', typed=False):
        said.clear()
        job = {'folder': folder, 'date': date, 'wanted': wanted}
        cut = cut_off()

        def after(out):
            left = cut if out.get('problem') else None  # What was cut off before is still not done then.
            if left and not own and {**left, **job} == left:
                left = {**left, 'typed': left['typed'] or bool(out.get('wrong')), 'by_hand': True}  # The next try would end like this one.
            note_restore(left)
            if typed and not out.get('problem') and not locked(now := state()) and now['daily']:
                out['text'] += '\n這台電腦沒有存下密碼，所以之後自動備份時，畫風、訓練、LoRA 和設定會直接放過去，沒有加密。要加密的話，到「密碼與私人的內容」存下密碼。'
            if out.get('videos'):
                if getattr(board, 'videos', None):
                    board.videos.load(restored=True)
                else:
                    out['text'] += '\n這台電腦還沒開啟影片功能。開啟後，就能在影片頁看到補回的影片。'
            said.update(text=out.get('problem') or out['text'], failed=bool(out.get('problem') or out.get('failed')))
            board.placed()
            board.shared.look_again(board.db)
        begin('restore', {**job, 'password': own}, after, {**job, 'typed': typed})

    async def look():
        """Go on with a restore that was cut off, or begin a backup when it is time for one."""
        if going or board.maintenance.draining:
            return
        cut = await asyncio.to_thread(cut_off)
        if cut and not cut['typed'] and not cut.get('by_hand') and await asyncio.to_thread(os.path.isdir, cut['folder']) and not going:  # A cloud drive may come a while after the start.
            return bring_back(cut['folder'], cut['date'], cut['wanted'])
        if (await asyncio.to_thread(state))['private']:
            await asyncio.to_thread(marks)
        now, ended = await asyncio.to_thread(state), await asyncio.to_thread(trained)
        if now['folder'] and not now['id']:
            now['id'] = 'NoctQ-' + uuid.uuid4().hex[:8]
            await asyncio.to_thread(remember, id=now['id'])
        if going or not (items := due(now, time.time(), ended)):
            return
        kinds = [kind for item, kinds in daily.ITEMS.items() if item in items for kind in kinds]
        others = [kind for item in chosen_items(now) if item not in items for kind in daily.ITEMS[item]]
        begin('backup', {'items': items, 'kinds': kinds, 'others': others, **{k: now[k] for k in ('folder', 'lock', 'id')}}, lambda out: settle({**out, 'folder': now['folder'], 'asked': now['asked']}, items))

    async def show(req):
        if waiting():
            soon()  # The disk may be back.
        try:
            return board.reply({**await asyncio.to_thread(shown), **(await asyncio.to_thread(whole) if 'all' in req.query else {})})
        except OSError as exc:
            return board.error(500, daily.reason(exc))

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
            def keep():
                with _writing:
                    remember(**new_settings(b))
                    marks()
            await asyncio.to_thread(keep)
            if b.keys() & {'folder', 'skip', 'private'}:
                await halt()
            await asyncio.to_thread(deliver)  # It also waits for a copy that is on its way.
            await look()
        return await answer(req, act)

    async def now(req):
        async def act(_):
            chosen = state()
            if not chosen['folder']:
                raise ValueError('請先選備份的位置。')
            await asyncio.to_thread(remember, wanted=chosen_items(chosen) or None, again=None)
            await look()
        return await answer(req, act)

    async def stop(req):
        async def act(_):
            if not going.get('task') and state()['restoring']:  # Nothing runs, so this gives up the restore that was cut off.
                await asyncio.to_thread(remember, restoring=None)
                unmark()
            going.update({'stop': True} if going.get('task') else {})
            if going.get('process'):
                going['process'].stdin.close()
        return await answer(req, act)

    async def password(req):
        async def act(b):
            await asyncio.to_thread(keep_password, b.get('password'))
            await halt()  # It may still lock with the other password.
            await asyncio.to_thread(deliver)  # What waited without a lock does not go out any more, and a half that did goes away.
            await look()
        return await answer(req, act)

    async def dates(req):
        """The backups in the folder, or what one of them holds."""
        folder, date = state()['folder'], req.match_info.get('date')
        try:
            if not date:
                return board.reply({'dates': await asyncio.to_thread(daily.dates, folder) if folder else []})
            if daily.DATE.fullmatch(date):
                return board.reply(await asyncio.to_thread(lambda: daily.inside(folder, date, secret.revealed(PLACE / daily.PASSWORD))))
        except OSError as exc:
            return board.error(503, f'連不上備份的資料夾。{exc.strerror or exc}')
        except daily.Trouble as exc:
            return board.error(503, str(exc))
        return board.error(404, '找不到這次備份。')

    def read_files(folder):
        found = daily.inventory(folder)
        groups = {g['kind']: g for g in found['folders']}
        if folder:
            bare = set(daily.exposed(folder, Marks(now := state()), locked(now)))
            rows = [r for g in groups.values() for r in g['rows'] if r['at'] in bare]
            if rows:
                groups['bare'] = {'kind': 'bare', 'files': len(rows), 'bytes': sum(r['bytes'] for r in rows),
                                  'rows': sorted(rows, key=lambda r: -r['time'])}
            hurt = daily.damaged(folder)
            if rows := [r for kind, g in groups.items() if kind != 'bare' for r in g['rows'] if r['at'].lower() in hurt]:
                groups = {'damaged': {'kind': 'damaged', 'files': len(rows), 'bytes': sum(r['bytes'] for r in rows), 'rows': rows}, **groups}
        latest = max((r['name'][:-4] for r in groups.get(daily.LISTS, {}).get('rows', ())), default='')
        return {'folder': folder, 'groups': groups, 'version': daily.digest([folder, groups]), 'latest': latest,
                'files': found['files'], 'bytes': found['bytes']}

    def group_of(folder, b):
        if folder != catalog.get('folder') or b.get('version') != catalog.get('version') or b.get('kind') not in catalog.get('groups', {}):
            raise ValueError('備份有變動，請重新打開「備份裡的檔案」。')
        return catalog['groups'][b['kind']]

    async def files(req):
        nonlocal catalog
        try:
            folder = state()['folder']
            if 'kind' in req.query:
                rows = group_of(folder, req.query)['rows']
                start = int(req.query.get('start', 0))
                return board.reply({'rows': rows[start:start + 40]})
            catalog = await asyncio.to_thread(read_files, folder)
            return board.reply({k: catalog[k] for k in ('version', 'files', 'bytes', 'latest')} |
                               {'folders': [{k: g[k] for k in ('kind', 'files', 'bytes')} for g in catalog['groups'].values()]})
        except (ValueError, daily.Trouble, OSError) as exc:
            return board.error(503, daily.reason(exc))

    async def picture(req):
        folder, at = state()['folder'], req.query.get('at', '')
        if folder and at.partition('/')[0] in daily.PACKED:
            try:
                if path := await asyncio.to_thread(daily.regular, folder, at):
                    mime = 'image/' + path.suffix[1:].lower().replace('jpg', 'jpeg')
                    return web.Response(body=await asyncio.to_thread(path.open, 'rb'), content_type=mime,
                                        headers={'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})
            except OSError:
                pass
        return board.error(404, '找不到這張圖。')

    def remove(folder, b):
        # Share the immediate copy's lock and the workers' disk lock, even across a restart.
        with _one, daily.alone(threading.Event()), _writing:
            now = state()
            if not folder or folder != now['folder'] or b.get('folder', folder) != folder:
                raise ValueError('請重新選備份的位置。')
            anew = {'wanted': chosen_items(now) or None, 'asked': uuid.uuid4().hex, 'again': None} if 'all' in b and 'confirm' in b and b.get('again') is True else {}
            try:
                plan = daily.removal(folder, b, secret.revealed(PLACE / daily.PASSWORD))
            except daily.Halfway:  # Such as a disk that went away. What is gone comes back with the next backup.
                if anew:
                    remember(**anew)
                raise
            if 'confirm' in b:
                news = {**anew}
                if now['done']:
                    bare = daily.exposed(folder, Marks(now), locked(now))
                    named = daily.open_lists(folder, now['lock'], secret.revealed(PLACE / daily.PASSWORD)) if locked(now) else None
                    news['done'] = {**now['done'], 'used': sum(daily.listed(daily.far(folder)).values()), 'exposed': len(bare), 'named': named, 'which': daily.digest(bare), **harm(folder)}
                if 'all' in b:  # The last backup is gone, so nothing is told about it any more.
                    news |= {'done': None, 'since': time.time()}
                if now['last'] and ('all' in b or now['last']['file'] in b.get('files', ())):
                    news['last'] = None
                if news:
                    remember(**news)
            return plan

    async def delete(req):
        try:
            b = await board.body(req)
            if going:
                return board.error(409, '正在備份、還原或刪除，請等它做完。')
            folder = state()['folder']
            if 'kind' in b:
                group = group_of(folder, b)
                if not isinstance(b.get('except', []), list) or 'files' in b:
                    raise ValueError('請重新選取檔案。')
                skip = set(b.get('except', ()))
                b['files'] = [r['at'] for r in group['rows'] if r['at'] not in skip]
            going['deleting'] = True

            async def act():
                try:
                    plan = await asyncio.to_thread(remove, folder, b)
                finally:
                    going.pop('deleting', None)
                if 'all' in b and 'confirm' in b and b.get('again') is True:
                    try:
                        await look()
                    except Exception as exc:  # It is noted, so the next look begins it.
                        log.warning('The new backup did not begin at once: %r', exc)
                    plan['begun'] = 'told' in going and not lost(state())  # Without the password it runs too, and stores nothing.
                return plan
            # A phone can disconnect while a slow disk is still deleting files.
            return board.reply(await asyncio.shield(board.launch(act())))
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc) or '請選備份檔案。')
        except (daily.Trouble, OSError) as exc:
            return board.error(503, daily.reason(exc))

    async def restore(req):
        async def act(b):
            wanted, own = b.get('wanted'), b.get('password') or ''
            if not daily.DATE.fullmatch(str(b.get('date'))) or not isinstance(wanted, list) or not wanted or not all(isinstance(x, str) for x in wanted) or not isinstance(own, str):
                raise ValueError('請選日期和要還原的項目。')
            known = await asyncio.to_thread(secret.revealed, PLACE / daily.PASSWORD)
            if not own and not known and await asyncio.to_thread(daily.needs_password, state()['folder'], b['date'], wanted):
                raise ValueError('這些內容有加密，請輸入備份時的密碼。')
            if going:
                raise ValueError('正在備份、還原或刪除，請等它做完。')
            bring_back(state()['folder'], b['date'], wanted, own, bool(own) and own != known)
        return await answer(req, act)

    async def add(req):
        """The page sends a style that was just taken into use. It answers when the copy has arrived, or waits."""
        if not state()['folder']:
            return board.reply(view())
        try:
            wanted = await wanted_from(board, req, lambda b, shots: check({**b, 'training': None}, [shot for shot in shots if shot[0] == COVER]))
            await asyncio.to_thread(prepare, wanted)
            await asyncio.to_thread(deliver)
            await look()
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc) or '內容不完整。')
        except OSError as exc:
            return board.error(500, f'沒有備份：{exc.strerror or exc}')
        return board.reply(await asyncio.to_thread(view))  # It asks the disks, and one that sleeps takes seconds.

    async def watch(app):
        soon()
        for path in MARK.parent.glob('*'):  # A restore that was cut off may have left opened files.
            if path != MARK:
                with contextlib.suppress(OSError):
                    path.unlink() if path.is_file() else shutil.rmtree(path, ignore_errors=True)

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
                    web.post('/api/backup/password', password), web.get('/api/backup/dates', dates), web.get('/api/backup/dates/{date}', dates), web.post('/api/backup/restore', restore),
                    web.get('/api/backup/files', files), web.get('/api/backup/picture', picture), web.post('/api/backup/delete', delete)])
