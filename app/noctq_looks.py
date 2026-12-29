"""The styles that the person made, as folders on this computer. styles/NAME is laid out like the file of an export: 畫風.json,
and the pictures in 畫風圖. An export only adds the LoRA files and the training.

The name in 畫風.json counts, because a folder cannot have every name. That file also lists the reference pictures. New ones come
in under numbers that are free, so a save counts from the moment 畫風.json is in its place, and until then the style is what it was.
"""
import asyncio
import base64
import binascii
import contextlib
import datetime
import hashlib
import itertools
import json
import logging
import math
import os
import shutil
import threading
import time
from pathlib import Path
from urllib.parse import quote

from aiohttp import web

from noctq_backup import ABOUT, COVER, REFERENCE, SHOTS, first_free, picture_kind, plain
from noctq_config import CONFIG
from noctq_training import SUFFIXES, fair

STYLES = CONFIG.data_dir / 'styles'
TRASH = '.trash'  # In there. Nothing is deleted for good.
CHANGED = '另一個分頁已變更範本，請重開這個視窗。'
BLANK = '\t\n\v\f\r \xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'  # What trim() takes away in the page. strip() alone does not agree with it about U+FEFF, U+0085 and U+001C.
log = logging.getLogger('noctq-board.looks')
_one = threading.Lock()


class Changed(Exception):
    """Somebody else wrote this style since the page read it."""


def told(value):
    """What a style says, in the words of style_of(). ValueError when the page could not show it. Whether it can be drawn or exported is asked then."""
    def has(where, key, kind, other):
        found = where.get(key)
        if found is not None and not isinstance(found, kind):
            raise ValueError(f'{key} 的格式錯誤。')
        return other if found is None else found

    name, text, loras = has(value, 'name', str, '').strip(BLANK), has(value, 'text', str, ''), []
    if not name or not text.strip(BLANK):
        raise ValueError('範本名稱與內容都必須填寫。')
    for row in has(value, 'loras', list, []):
        source, strength = has(row, 'source', str, ''), has(row, 'strength', (int, float), 1)
        if not has(row, 'file', str, '') or not math.isfinite(strength):
            raise ValueError('畫風的 LoRA 格式錯誤。')
        loras.append({'file': row['file'], 'strength': strength, 'text': has(row, 'text', str, ''), 'soft': has(row, 'soft', bool, False), **({'source': source} if source else {})})
    return {'name': name, 'text': text, 'soft': has(value, 'soft', bool, False), 'lora': has(value, 'lora', str, '') or None, 'loras': loras}


def inside(place):
    """The files in there. An error when they cannot be seen right now. glob() would say that there are none."""
    try:
        return sorted(place.iterdir())
    except FileNotFoundError:
        return []


def read(folder):
    """{'folder', 'about': what 畫風.json says, 'cover': a path or None, 'pictures': paths, 'version'}. The version changes with everything in it.

    The list of pictures in about stays as it was written, also when one of them is not there. What is seen at one moment never takes its place."""
    raw = (folder / ABOUT).read_bytes()
    about, found = json.loads(raw), {p.name: p for p in inside(folder / SHOTS) if p.suffix.lower() in SUFFIXES}
    cover = next((p for p in found.values() if p.stem == COVER), None)
    shown = [found[file] for file in about.get('pictures', found) if file in found and found[file] != cover]
    times = [(p.name, p.stat().st_mtime_ns, p.stat().st_size) for p in (cover, *shown) if p]
    return {'folder': folder, 'about': {**about, **told(about)}, 'cover': cover, 'pictures': shown,
            'version': hashlib.sha256(raw + repr(times).encode()).hexdigest()[:16]}


def everything(broken=None):
    """{name: style}, the oldest first. A folder that was copied by hand goes by the next free name. broken gets the names of those that cannot be read."""
    found, twice = [], []
    for folder in sorted(STYLES.iterdir()) if STYLES.is_dir() else ():
        if not fair(folder.name) or not (folder / ABOUT).is_file():
            continue
        try:
            found.append(read(folder))
        except Exception as exc:  # Whatever is wrong with one of them, the others are shown.
            log.warning('%s cannot be read: %r', folder / ABOUT, exc)
            if broken is not None:
                broken.append(folder.name)
    out = {}
    for one in sorted(found, key=lambda one: str(one['about'].get('made', ''))):
        if out.setdefault(one['about']['name'], one) is not one:
            twice.append(one)
    for one in twice:
        one['about']['name'] = first_free(one['about']['name'], lambda name: name not in out)
        out[one['about']['name']] = one
    return out


def view(one):
    """A style for the page. The address of a picture changes with the picture, so the browser can keep it."""
    def address(path):
        return f"/api/styles/{quote(one['folder'].name)}/{quote(path.name)}?v={path.stat().st_mtime_ns:x}"

    return {**told(one['about']), 'folder': one['folder'].name, 'cover': address(one['cover']) if one['cover'] else None, 'pictures': [address(p) for p in one['pictures']], 'version': one['version']}


def listed():
    styles, broken = [], []
    with _one:
        for one in everything(broken).values():
            try:
                styles.append(view(one))
            except (OSError, ValueError):  # Such as a folder with a name that no address can hold.
                broken.append(one['folder'].name)
    return {'styles': styles, 'broken': broken}


def shots(name):
    """[(COVER or REFERENCE-n, data)] of this style, for an export."""
    with _one:
        one = everything().get(name)
        named = [(COVER, one['cover']), *((f'{REFERENCE}-{n}', p) for n, p in enumerate(one['pictures'], 1))] if one else []
        return [(file, p.read_bytes()) for file, p in named if p]


def picture(folder, file):
    if not fair(folder) or not fair(file) or Path(file).suffix.lower() not in SUFFIXES:
        raise FileNotFoundError(file)
    with _one:  # Windows does not move a file that is being read.
        return (STYLES / folder / SHOTS / file).read_bytes()


def move(source, goal):
    """Another program may hold a file for a moment, such as a virus scanner or a backup."""
    for left in range(20, -1, -1):
        try:
            return os.replace(source, goal)
        except PermissionError:
            if not left:
                raise
            time.sleep(.1)


def suffix(data):
    try:
        return picture_kind(data)
    except Exception:  # The browser may show what this program cannot read. It is kept as it came.
        return '.jpg'


def write(folder, about, was=None, cover=None, pictures=None):
    """was: the style as read() found it. cover and pictures: the data of new ones, or None to keep those that it has.

    Everything is on the disk before anything changes, and 畫風.json comes last."""
    place, was, halves, fresh, gone, old = folder / SHOTS, was or {}, [], [], [], None

    def beside(path, data):
        half = path.with_name(f'.{path.name}.tmp')
        halves.append((half, path))
        with half.open('wb') as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())  # Or a power cut leaves the new name with nothing in it.
        return half

    place.mkdir(parents=True, exist_ok=True)
    try:
        if pictures is not None:
            used = {Path(name).stem for name in (*(p.name for p in inside(place)), *about.get('pictures', ()))}
            free = (n for n in itertools.count(1) if f'{REFERENCE}-{n}' not in used)
            fresh = [place / f'{REFERENCE}-{n}{suffix(data)}' for n, data in zip(free, pictures)]
            for path, data in zip(fresh, pictures):
                beside(path, data)
            gone += was.get('pictures', ())
            about = {**about, 'pictures': [path.name for path in fresh]}
        if cover:
            new = beside(front := place / (COVER + suffix(cover)), cover)
            if front.exists():
                old = front.with_name(f'.{front.name}.old')
                shutil.copy2(front, old)
                gone.append(old)
            else:
                fresh.append(front)
                gone += [was['cover']] if was.get('cover') else []
        beside(folder / ABOUT, json.dumps(about, ensure_ascii=False, indent=2).encode('utf-8', 'surrogatepass'))  # Half an emoji is no reason to lose a style.
        for half, path in halves:
            move(half, path)
    except BaseException:
        if old and not new.exists():  # The preview keeps its name, so it is the only one that has to be put back.
            with contextlib.suppress(OSError):
                move(old, front)
        elif old:
            old.unlink(missing_ok=True)
        for path in (*(half for half, _ in halves), *fresh):
            path.unlink(missing_ok=True)
        raise
    for path in gone:
        with contextlib.suppress(OSError):  # 畫風.json does not name it any more.
            path.unlink(missing_ok=True)


def create(about, cover, pictures):
    folder = STYLES / first_free(plain(about['name']), lambda name: not (STYLES / name).exists())
    STYLES.mkdir(parents=True, exist_ok=True)
    folder.mkdir()  # An error when it is there after all. Nothing in it is touched then.
    try:
        write(folder, {**about, 'made': datetime.datetime.now(datetime.timezone.utc).isoformat()}, cover=cover, pictures=pictures or [])
    except BaseException:
        shutil.rmtree(folder, ignore_errors=True)
        raise


def sent(b):
    """The pictures that came along: (cover or None, [pictures] or None)."""
    cover, pictures = b.get('cover'), b.get('pictures')
    return base64.b64decode(cover, validate=True) if cover else None, None if pictures is None else [base64.b64decode(x, validate=True) for x in pictures]


def add(b):
    """Keep a style under its own name, or under the next one that is free and not in taken. One with the same content that is there already stays the only one."""
    about, (cover, pictures) = told(b), sent(b)
    with _one:
        found = everything()

        def same(one):
            return ({**told(one['about']), 'name': about['name']} == about
                    and [p and p.read_bytes() for p in (one['cover'], *one['pictures'])] == [cover, *(pictures or ())])

        name = first_free(about['name'], lambda name: name not in (b.get('taken') or ()) and (name not in found or same(found[name])))
        if name not in found:
            create({**about, 'name': name}, cover, pictures)
        return view(everything()[name])


def save(b):
    """Write a style as the page wants it now. version is the one that the page read, and a new style has none. was: its name until now, to rename it.

    Without a text only the name or the pictures change."""
    cover, pictures = sent(b)
    with _one:
        found = everything()
        one = found.get(b.get('was') or b['name'])
        if (one and one['version']) != b.get('version'):
            raise Changed
        about = told(b if 'text' in b else {**one['about'], 'name': b['name']})
        if found.get(about['name'], one) is not one:
            raise Changed
        if not one:
            create(about, cover, pictures)
        else:
            write(folder := one['folder'], {**one['about'], **about}, one, cover, pictures)
            if about['name'] != one['about']['name']:
                with contextlib.suppress(OSError):  # The name inside counts.
                    move(folder, STYLES / first_free(plain(about['name']), lambda name: not (path := STYLES / name).exists() or path.samefile(folder)))
        return view(everything()[about['name']])


def throw_away(b):
    with _one:
        one = everything().get(b['name'])
        if not one or one['version'] != b.get('version'):
            raise Changed
        (STYLES / TRASH).mkdir(exist_ok=True)
        lies = first_free(one['folder'].name, lambda name: not (STYLES / TRASH / name).exists())
        move(one['folder'], STYLES / TRASH / lies)
        return {'trash': lies}


def bring_back(b):
    """trash: the name of the folder in there, as throw_away() told it."""
    if not fair(b['trash']) or not (STYLES / TRASH / b['trash'] / ABOUT).is_file():
        raise ValueError('找不到這個畫風的資料夾。')
    with _one:
        lies = STYLES / TRASH / b['trash']
        folder = STYLES / first_free(plain(told(json.loads((lies / ABOUT).read_bytes()))['name']), lambda name: not (STYLES / name).exists())
        move(lies, folder)
        return view(next(one for one in everything().values() if one['folder'] == folder))


def mount_looks(app, board):
    def writes(work):
        async def answer(req):
            try:
                raw = await req.content.read()  # Not board.body(): the pictures of a style that was imported may be larger than what the page takes from the person.
                b = await asyncio.to_thread(json.loads, raw)
                return web.json_response(await asyncio.to_thread(work, b))
            except Changed:
                return board.error(409, CHANGED)
            except (binascii.Error, TypeError, KeyError, AttributeError):
                return board.error(400, '畫風格式錯誤。')
            except ValueError as exc:
                return board.error(400, str(exc))
            except OSError as exc:
                return board.error(500, f'畫風的資料夾沒有變更：{exc.strerror or exc}')
        return answer

    async def show(_req):
        return web.json_response(await asyncio.to_thread(listed))

    async def show_picture(req):
        try:
            data = await asyncio.to_thread(picture, req.match_info['folder'], req.match_info['file'])
        except OSError:
            return board.error(404, '找不到這張圖。')
        kind = {'.png': 'image/png', '.webp': 'image/webp'}.get(Path(req.match_info['file']).suffix.lower(), 'image/jpeg')
        return web.Response(body=data, content_type=kind, headers={'Cache-Control': 'private, max-age=31536000, immutable'})

    # A name may have braces, which a plain {folder} does not take.
    app.add_routes([web.get('/api/styles', show), web.get('/api/styles/{folder:[^/]+}/{file:[^/]+}', show_picture),
                    web.post('/api/styles/add', writes(add)), web.post('/api/styles/save', writes(save)), web.post('/api/styles/delete', writes(throw_away)), web.post('/api/styles/back', writes(bring_back))])
