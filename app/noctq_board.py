"""The local workbench server: one job at a time, a line for the next ones, SQLite history, and the page itself."""
import asyncio
import base64
import binascii
import datetime
import functools
import gzip
import hashlib
import html
import io
import json
import logging
import os
import pathlib
import re
import secrets
import shutil
import socket
import sqlite3
import struct
import sys
import tempfile
import time
import uuid
from collections import OrderedDict
from contextlib import contextmanager, nullcontext

from aiohttp import ClientError, ClientSession, ClientWSTimeout, WSMsgType, web
from PIL import Image, ImageOps, UnidentifiedImageError

APP = pathlib.Path(__file__).resolve().parent
ROOT = APP.parent
sys.path.insert(0, str(APP))
from noctq_config import CONFIG
from noctq_maintenance import BUILD, Maintenance, announce_ready

maintenance = Maintenance()
import noctq_after as after
import noctq_ahead
import noctq_before as before
import noctq_beside as beside
import noctq_brothers as brothers
import noctq_comfy
import noctq_each
import noctq_effort
import noctq_gaps
import noctq_extend as extension
import noctq_family as family
import noctq_folders as folders
import noctq_followed as followed
import noctq_front
import noctq_graph
import noctq_ladder as ladder
import noctq_looks
import noctq_names
import noctq_ollama
import noctq_onward as onward
import noctq_owned_png as owned_png
import noctq_pose as posing
import noctq_proof
import noctq_record
import noctq_redraw as redraw
import noctq_shared as shared
import noctq_sizes as sizes
import noctq_steps
import noctq_stop
import noctq_styles as styles
import noctq_underway as underway
import noctq_vary
import noctq_writing
from noctq_expand import LONGEST, SHORTEST, Unchanged, expand, instruct, is_length, is_short, point_out, restyle, revise, span
from noctq_gpu import LEASE, OUTSIDE, GpuAdmissionError, image_slot, keep_warm, release_memory
import noctq_gateway
import noctq_talk
from noctq_helper import BUILT_IN, WRITER, at_work, chosen, is_large, one_text, shown_text, still_there, stoppable, thinking
from noctq_history import TrashChanged, purge_trash, read_trash_snapshot
from noctq_large_region import pick_feather, region_plan
from noctq_lease import LeaseBusy, notify
from noctq_live import Live, hears
from noctq_phone import mount_phone, phone
from noctq_start_with import mount_start_with
from noctq_prompt import MAX_INPUT as PROMPT_ASSIST_LIMIT, suggest_prompt, suggest_style
from noctq_reference import INBOX, OUT, as_it_is, draw_like, edit, fit, flatten, refine, room_for, shown, stored, transparent
from noctq_quality import DamagedPicture, inspect, load
from noctq_region_job import save_locked_region, validate_region_upload
from noctq_replay_route import mount_replay
from noctq_seed import ancestors, clear_of, embedded
from noctq_autobackup import mount_autobackup
from noctq_backup import mount_backup
from noctq_pick import mount_pick
from noctq_style_form import mount_style_form
from noctq_training import mount_training
from noctq_video import mount_video
from noctq_vision import analyze as analyze_style
from noctq_wide import run, view_url

ADDR = CONFIG.board_addr
WEB = ROOT / 'board_ui'
DB = CONFIG.data_dir / 'board-history.sqlite3'
FIG = re.compile(r'NoctQ_(?:Wide|Ref)_[a-f0-9]{32}_[0-9]+_\.png')
ID = re.compile(r'[a-f0-9]{32}')
LIMIT = 20 * 1024 * 1024
BASE64_LIMIT = (LIMIT + 2) // 3 * 4
PAGE = 100
AT_ONCE = 1000  # Records that one click may move or delete.
REFINE_TEXT = '清晰細緻的畫面，保留原圖的所有內容。'
CUTOUT_TEXT = '去掉背景，只留下主體。'
KEEP_BETWEEN = 180  # seconds the models may stay loaded between two images of one batch
active = None
generation = None
redraw_wish = None  # The last finished picture, when it may be drawn once more by itself.
redraw_next = None  # The same picture after its check found that it misses something.
redrawing = None  # That job while it runs. It makes way for whatever the user asks for.
yielding = None  # The same job from the moment it has to go.
assistant_task = None
vision_active = False
vision_state = None
batch = None
last_batch = None
line = []  # Jobs that wait for the one before them: {id, text, count}, and needs when it is a change of a picture that is not there yet. The database keeps them too.
recovering = set()  # Jobs of the last run that ComfyUI may still finish. Until that is known they count as failed in the database.
stand = None, {}  # What standing() found, and for which state of the workbench.
line_note = None  # Why the line does not move, when it is not the running job.
serving = None
live = {}
ways = OrderedDict()  # {job: its noctq_steps.Way}, while it runs and after it failed. A finished picture has its own in its result.
previews = {}  # The newest step of a running job as JPEG. Never written to disk.
changes = 0
steps = 0
placings = 0
started = secrets.token_hex(4)
tasks = set()
thumbs = OrderedDict()  # {(job, 'result', 'reference' or 'helper1' and so on, width): (file, when it was changed, WebP)}
THUMBS_MOST = 64 * 1024 * 1024
purges = 0
log = logging.getLogger('noctq-board')


# ---------- storage ----------
def bump():
    """Every visible change moves this number, so an unchanged poll costs no query."""
    global changes
    changes += 1


def placed():
    """A picture went into a folder, out of it, into the trash or for good. A page then asks where its older ones are."""
    global placings
    placings += 1
    bump()


@contextmanager
def db():
    connection = sqlite3.connect(DB)
    connection.row_factory = sqlite3.Row
    # Zero freed space, so a deleted prompt cannot be read back from the file.
    connection.execute('PRAGMA secure_delete=ON')
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def boot():
    before.keep(DB, DB.parent / 'backup')  # What follows may add to the history, and an older program would not take that back.
    with db() as c:
        c.execute('PRAGMA journal_mode=WAL')
        c.execute("""CREATE TABLE IF NOT EXISTS jobs(
        id TEXT PRIMARY KEY, created TEXT, prompt TEXT, reference TEXT,
        options TEXT, status TEXT, stage TEXT, step INTEGER DEFAULT 0, total INTEGER DEFAULT 0,
        result TEXT, error TEXT, archived_at TEXT)""")
        have = {col['name'] for col in c.execute('PRAGMA table_info(jobs)')}
        for name, kind in (('archived_at', 'TEXT'), ('starred', 'INTEGER'), ('family', 'TEXT'), *folders.COLUMNS, *brothers.COLUMNS):
            if name not in have:
                c.execute(f'ALTER TABLE jobs ADD COLUMN {name} {kind}')
        c.execute('CREATE INDEX IF NOT EXISTS jobs_shown ON jobs(created DESC, id DESC) WHERE archived_at IS NULL')
        c.execute('CREATE INDEX IF NOT EXISTS jobs_trash ON jobs(archived_at DESC) WHERE archived_at IS NOT NULL')
        c.execute('CREATE INDEX IF NOT EXISTS jobs_family ON jobs(family, archived_at)')
        family.name_families(c)
        brothers.prepare(c)
        folders.prepare(c)
        known = shared.prepare(c)
        underway.prepare(c)
        kept, unfinished = underway.read(c), underway.left_over(c)
        interrupted = [dict(r) for r in c.execute("SELECT * FROM jobs WHERE status IN ('queued','running') OR error=? AND id IN (SELECT id FROM underway) ORDER BY created", (underway.CHECKING,))]
        c.execute("UPDATE jobs SET status='failed',stage='未完成',error=? WHERE status IN ('queued','running')", (underway.CHECKING,))
    shared.tell(known[1], known[0])
    for jid in unfinished:
        go_on(kept[jid]['batch'], jid)
    for row in [row for row in interrupted if row['id'] in kept and not kept[row['id']]['sent']]:  # Nothing was sent, so there is nothing to ask ComfyUI for.
        try:
            if put_back(row, kept[row['id']]):
                interrupted.remove(row)
        except (ValueError, OSError, sqlite3.Error):
            log.exception('Could not put %s back into the line', row['id'])
    with db() as c:
        underway.tidy(c)
        waiting = [dict(r) for r in c.execute("SELECT * FROM jobs WHERE status='waiting' ORDER BY created, id")]
    line[:] = [in_line(row['id'], row['prompt'], json.loads(row['options'])) for row in waiting]
    recovering.update(row['id'] for row in interrupted)
    return interrupted


def all_jobs():
    with db() as c:
        return {row[0] for row in c.execute('SELECT id FROM jobs')}


def stamp():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def get(jid):
    with db() as c:
        row = c.execute('SELECT * FROM jobs WHERE id=?', (jid,)).fetchone()
    return dict(row) if row else None


def update(jid, **fields):
    """options: as text, or as the ones that a running job has in memory."""
    with db() as c:
        if isinstance(opts := fields.get('options'), dict):
            c.execute('BEGIN IMMEDIATE')
            fields['options'] = brothers.still_under(c, jid, opts)
        c.execute('UPDATE jobs SET ' + ','.join(k + '=?' for k in fields) + ' WHERE id=?', (*fields.values(), jid))
    if fields.get('status') in ('done', 'failed'):
        live.pop(jid, None)
        previews.pop(jid, None)
    bump()


async def settle(jid, **fields):
    """The last write of a job. A locked database must not lose a finished image."""
    for attempt in range(60):
        try:
            return await asyncio.to_thread(update, jid, **fields)
        except sqlite3.OperationalError as exc:
            log.warning('History is busy, retry %d for %s: %s', attempt + 1, jid, exc)
            await asyncio.sleep(1)
    await asyncio.to_thread(update, jid, **fields)


def progress(jid, **fields):
    """Steps change many times a second and matter only while the job runs, so they stay in memory."""
    global steps
    live.setdefault(jid, {}).update(fields)
    steps += 1


def output_path(row):
    if not row or row['status'] != 'done' or not row.get('result'):
        return None
    try:
        raw = pathlib.Path(json.loads(row['result'])['image_path'])
        return OUT / raw.name if FIG.fullmatch(raw.name) else None
    except (ValueError, KeyError, TypeError):
        return None


def result_file(row):
    """The strict check, used whenever file contents leave this process."""
    try:
        path = output_path(row)
        real = path.resolve() if path else None
        return real if real and real.parent == OUT.resolve() and real.is_file() else None
    except OSError:
        return None


SHOWN = ('size', 'render_size', 'seconds', 'image_path', 'sampled_gpu_mib', 'seed', 'steps', 'cfg', 'timing', 'warm_start',
         'recovered', 'turbo', 'fine', 'encode_side', 'reference_sizes', 'helper_sizes', 'style_sizes', 'negative', 'shaped', 'checks', 'region_colour', 'region_grown', 'retried', 'refined', 'extended', 'alpha', 'followed', 'redrawn', 'behind', 'spent', 'way')


def state(row):
    r = {k: row[k] for k in ('id', 'created', 'prompt', 'status', 'stage', 'step', 'total', 'error', 'archived_at')}
    r['starred'], r['family'] = bool(row['starred']), row['family'] or row['id']
    if row['folder']:
        r['folder'] = row['folder']
    if row['batch']:
        r['batch'], r['nth'] = row['batch'], row['nth']
    if row['picked']:
        r['picked'] = row['picked']
    if row['status'] in ('queued', 'running'):
        r.update(live.get(row['id'], {}))
    if row['status'] == 'waiting' and standing().get(row['id'], ('',))[0] == 'stuck':
        r['stage'] = after.FAILED
    if row['id'] in ways:
        r['way'] = ways[row['id']].view()
    try:
        r['options'] = json.loads(row['options'])
        if r['options'].get('under'):
            r['under'] = r['options']['under']
        if r['options'].get('previous') and not r['options'].get('style') and 'wears' not in r['options']:
            r['options']['wears'] = worn(r['options']['previous'])  # A job from before the style was kept.
        if row['reference']:
            r['reference_url'] = '/reference/' + row['id']
            r['reference_thumb_url'] = '/api/thumb/' + row['id'] + '?of=reference'
        if r['options'].get('reference2'):
            r['reference2_url'] = '/reference2/' + row['id']
        if helpers := [helper_view(row, n, h) for n, h in enumerate(beside.of(r['options']), 1) if h['file'] == beside.file_name(row['id'], n)]:
            r['helpers'] = helpers
        shown = [key for key in STYLE_FILES if r['options'].get(key)]
        if shown:
            r['style_urls'] = [f'/{key}/' + row['id'] for key in shown]
        output = json.loads(row['result']) if row['result'] else None
        if output:
            path = output_path(row)
            if path and path.is_file():
                r['result'] = {k: output[k] for k in SHOWN if k in output}
                r['result'].update(url='/image/' + row['id'], thumb_url='/api/thumb/' + row['id'])
            elif row['status'] == 'done':
                r['missing'] = True
            if output.get('unmerged'):
                r['unmerged'] = output['unmerged']
    except (ValueError, TypeError, AttributeError, KeyError):
        # One damaged row must not hide the rest of the history.
        log.warning('Unreadable history row %s', row['id'])
        r.update(options={}, missing=True, damaged=True)
    return r


def helper_view(row, n, h):
    """A picture that helped, for the page. pic: its number in the words, which counts the large picture."""
    about = {k: h[k] for k in ('job', 'role', 'what', 'box', 'typed') if k in h}
    return {'pic': n + bool(row['reference'] or json.loads(row['options']).get('needs')), 'url': f"/helper/{row['id']}/{n}", 'thumb_url': f"/api/thumb/{row['id']}?of=helper&n={n}", **about}


def reply(data, status=200, headers=None):
    return web.json_response(data, status=status, headers=headers, dumps=shared.written)


def error(status, message):
    return reply({'error': message}, status)


# ---------- reference images ----------
def validate_mask_source(source):
    with Image.open(io.BytesIO(source), formats=['PNG', 'JPEG', 'WEBP']) as original:
        edge = max(original.size)
        if edge > sizes.REGION_EDGE:
            raise ValueError(f'局部改圖的原圖長邊不能超過 {sizes.REGION_EDGE} 像素。')
        if edge > 1024:
            if getattr(original, 'is_animated', False):
                raise ValueError('請選靜態圖片，不支援動畫。')
            if transparent(original):
                raise ValueError('這張圖的背景是透明的，還不能只改一部分。可以直接寫要改什麼。')


def encode_reference(data, dest, edge=sizes.STAGE_EDGE, own=False):
    """Store an upright RGB copy. Return notes for the user about what had to change. own: a picture that was drawn here, of any file size."""
    if not data or not own and len(data) > LIMIT:
        raise ValueError('參考圖必須小於 20 MiB。')
    try:
        with Image.open(io.BytesIO(data), formats=['PNG', 'JPEG', 'WEBP']) as im:
            if im.width * im.height > sizes.MAX_PIXELS:
                raise ValueError('請選 1 億像素以下的圖片。')
            if getattr(im, 'is_animated', False):
                raise ValueError('請選靜態圖片，不支援動畫。')
            if own and as_it_is(im, edge):
                im.load()  # A damaged file fails here.
                with dest.open('xb') as dst:
                    dst.write(owned_png.without_text(data))
                return []
            notes = []
            before = im.size
            im.draft('RGB', (edge, edge))
            if transparent(im):
                notes.append('參考圖有透明區域，已補成白底。')
            img = flatten(ImageOps.exif_transpose(im))
            img.thumbnail((edge, edge), Image.Resampling.LANCZOS)
            if max(before) > edge:
                notes.append(f'參考圖已從 {before[0]}×{before[1]} 縮到長邊 {edge}。')
            with dest.open('xb') as dst:
                img.save(dst, 'PNG', compress_level=3)
            return notes
    except Image.DecompressionBombError:
        raise ValueError('請選 1 億像素以下的圖片。') from None
    except UnidentifiedImageError:
        raise ValueError('無法讀取參考圖。請用 PNG、JPG 或 WebP。') from None


# Pictures that only show how a new picture is drawn. They are no base picture, so no check compares the result with them.
STYLE_FILES = ('style_ref', 'style_ref2')


def reference_names(jid):
    return {'reference': f'board-{jid}.png', 'reference2': f'board-{jid}-2.png', 'region_mask': f'board-{jid}-mask.png',
            'pose': f'board-{jid}-pose.png', 'style_ref': f'board-{jid}-s1.png', 'style_ref2': f'board-{jid}-s2.png'}


def own_copy(name, own):
    """One more name for a stored picture. The file stays until its last name is gone."""
    try:
        os.link(INBOX / name, INBOX / own)
    except OSError:
        shutil.copyfile(INBOX / name, INBOX / own)
    return INBOX / own


def clone_references(source, target, opts, reference):
    """Give a new job its own copies, so deleting one job never breaks another."""
    made, old, new, helpers = [], reference_names(source), reference_names(target), beside.of(opts)
    try:
        for h, own in zip(helpers, beside.named(helpers, target)):
            made.append(own_copy(h['file'], own['file']))
        if opts.get('helpers'):
            opts['helpers'] = beside.named(helpers, target)
        for key in old:
            if (reference if key == 'reference' else opts.get(key)) == old[key]:
                if key != 'reference2':  # It is the first one that helps.
                    made.append(own_copy(old[key], new[key]))
                if key != 'reference':
                    opts[key] = new[key]
    except OSError:
        discard(made)
        raise ValueError('原本的參考圖已不存在，請重新選圖。') from None
    return made


def discard(paths):
    for path in paths:
        path.unlink(missing_ok=True)


# ---------- running one job ----------
class StageClock:
    """Where the seconds of one job went. Kept with the result, so slow stages are visible."""

    def __init__(self, way):
        self.started, self.way = time.monotonic(), way
        self.since = self.started
        self.name, self.spent = 'wait', {}
        self.texts, self.more = 1, 0  # How many were written in this job, and the seconds after the first one. A large model also writes for the next pictures.
        self.words = None  # Where the words of a later picture come from: the same as the one before in its batch, or ready for this one.

    def enter(self, name):
        if name == self.name:
            return
        now = time.monotonic()
        self.spent[self.name] = self.spent.get(self.name, 0) + now - self.since
        self.name, self.since = name, now
        if name in ('decode', 'save', 'composite', 'check'):
            self.way.enter('end', noctq_steps.IMAGE)

    def result(self):
        self.enter('end')
        return {**{k: round(v, 1) for k, v in self.spent.items() if v >= .05}, **({'texts': self.texts, 'more': round(self.more, 1)} if self.texts > 1 else {}),
                **({'words': self.words} if self.words else {}), 'total': round(time.monotonic() - self.started, 1)}


PREVIEW = struct.pack('>II', 1, 1)  # ComfyUI's header for a preview picture in JPEG format
LEADER = '39'  # It draws the first steps of a picture with a style of pictures.
SAMPLERS = (LEADER, '6')


async def run_events(jid, ws, clock, steps=0):
    """steps: all steps of a picture whose first ones run in a node of their own, which counts only its share."""
    node, seen, led = None, 0, 0
    async for packet in ws:
        if packet.type == WSMsgType.BINARY and node in SAMPLERS and packet.data[:8] == PREVIEW and len(packet.data) < 1024**2:
            seen += 1
            previews[jid] = packet.data[8:]
            progress(jid, preview=seen)
            continue
        if packet.type != WSMsgType.TEXT:
            continue
        try:
            message = json.loads(packet.data)
            kind, data = message.get('type'), message.get('data') or {}
            if kind == 'execution_start':
                node = None
                clock.enter('prepare')
                progress(jid, stage='載入模型與準備', step=0, total=0)
            elif kind == 'execution_cached':
                clock.way.cached(data.get('nodes') or ())
            elif kind == 'executing':
                node = data.get('node')
                if node is None:
                    noctq_comfy.over(data.get('prompt_id'))
                elif node == WRITER and noctq_steps.LOADED.writes:  # A picture in 8 steps has a node with this number too.
                    clock.enter('write')
                    clock.way.writes()
                    progress(jid, stage='補寫畫面細節', step=0, total=0)
                elif node in SAMPLERS:
                    clock.enter('sample')
                    if not led:
                        progress(jid, stage='載入生圖模型')
                elif node == '7':
                    clock.enter('decode')
                    progress(jid, stage='解碼中', step=0, total=0)
                elif node in ('8', '9'):
                    clock.enter('save')
                    progress(jid, stage='處理與儲存', step=0, total=0)
            elif (kind == 'progress' and node in SAMPLERS and data.get('node') == node and type(data.get('value')) is int
                  and type(data.get('max')) is int and 0 < data['value'] <= data['max'] <= 100):
                clock.way.step(data['value'] + (led if node != LEADER else 0))
                if node == LEADER:
                    led = data['max']
                    progress(jid, step=data['value'], total=max(steps, led), stage='取樣中')
                else:
                    progress(jid, step=led + data['value'], total=led + data['max'], stage='取樣中')
        except (ValueError, AttributeError, TypeError):
            pass


async def watch_events(jid, clock, steps=0):
    """Progress display only. The job itself never depends on this connection."""
    warned = False
    async with ClientSession() as session:
        while True:
            try:
                async with session.ws_connect(CONFIG.comfy_ws + '/ws?clientId=' + jid, timeout=ClientWSTimeout(ws_close=2)) as ws:
                    await run_events(jid, ws, clock, steps)
            except (ClientError, OSError, asyncio.TimeoutError) as exc:
                if not warned:
                    warned = True
                    log.warning('No progress from ComfyUI for %s: %s', jid, exc)
                    progress(jid, stage='生成中（暫時收不到進度）', step=0, total=0)
            await asyncio.sleep(1)


def plain_error(exc):
    """Messages written for people pass through. Anything else is logged and summarised."""
    if isinstance(exc, (GpuAdmissionError, LeaseBusy, noctq_comfy.ComfyError, ValueError)):
        log.warning('Job ended: %s', exc)
        return str(exc)[:500]
    log.error('Generation failed', exc_info=exc)
    if isinstance(exc, OSError):
        return '讀寫檔案或連線 ComfyUI 時失敗：' + str(exc)[:200]
    return '生圖沒有完成：' + (str(exc)[:300] or type(exc).__name__)


def composite(jid, reference, opts, res):
    return save_locked_region(INBOX / reference, INBOX / opts['region_mask'], res, feather=opts.get('region_feather', 0), exact=bool(opts.get('region_exact')))


def details_for(opts, prompt, pictures, number=0, again=False, check=True):
    """The longer text for these options. For a style without words it says how the things in the picture look then.

    number: which picture of a batch it is for, when each one gets a text of its own. again: the text before it was no good, or nearly that of another picture.
    check: compare it with the request at once, see noctq_proof. Only what a model wrote now: other words were compared when they were written, or the person has read them."""
    with one_text():
        with thinking(opts.get('think')), recorded(opts, prompt) as written:
            if again:
                written.about['again'] = True
            text = written.became(_details_for(opts, prompt, pictures, number))
        return proofed(opts, prompt, text, pictures) if check and written.asked else text


def proofed(opts, prompt, text, pictures):
    """A new text after the comparison with the request, when that is on for it."""
    if not noctq_proof.fits(opts, pictures):
        return text
    jid = noctq_stop.job_id()
    stage = live.get(jid, {}).get('stage')
    if stage:
        progress(jid, stage='校對描述' + ('，' + stage.removeprefix('補寫') if stage.startswith('補寫第') else ''))
    try:
        return noctq_proof.proofread(text, prompt, opts['helper'], opts.get('typed') or prompt, noctq_graph.to_avoid(opts.get('negative')), (span(opts.get('detail')) or (0, LONGEST))[1])
    finally:
        if stage:
            progress(jid, stage=stage)


def recorded(opts, prompt):
    """What is asked in here makes the words of one picture, see noctq_record."""
    return noctq_record.writing(prompt, said='' if opts.get('style_only') else opts.get('typed') or prompt)


def long_enough(text, detail):
    """Whether the words of the person have the length that they asked for already, so that one picture is drawn from them as they are."""
    wanted = span(detail)
    return bool(wanted) and len(text.rstrip()) >= wanted[0]


def selection(opts):
    """Whether only a selection is drawn. A writing of the page has no file for it and only says so, see noctq_writing."""
    return bool(opts.get('region_mask') or opts.get('part'))


def _details_for(opts, prompt, pictures, number):
    if number == 0 and opts.get('first'):  # The person has read it already. The other pictures of the batch get words of their own.
        return opts['first']
    seed, helper, style, more = opts['seed'], opts.get('helper'), opts.get('style'), bool(opts.get('more'))
    detail, own = opts.get('detail'), bool(opts.get('own_words'))
    typed = opts.get('request') or opts.get('typed') or ''  # What the person wrote, when prompt is another text.
    if opts.get('hint'):  # The text in the box, with what the person wants different.
        return revise(prompt, opts['hint'], seed, helper, pictures, noctq_graph.to_avoid(opts.get('negative'), bool(pictures)), typed,
                      opts.get('backdrop'), None if opts.get('kept') else style, selection(opts))
    if number and long_enough(prompt, detail):
        detail = None  # These words are long enough for one picture. Of several, every other one gets a few more of its own behind them.
    if opts.get('style_only') and not opts.get('style_details'):
        return restyle({**style, 'text': style['text'].rstrip() + '\n' + opts['wants']} if opts.get('wants') else style, pictures, seed, helper, detail, opts.get('wants') or '')
    if pictures:
        return instruct(prompt, pictures, seed, helper, None if opts.get('kept') else style, more, detail, selection(opts), own, number, noctq_graph.to_avoid(opts.get('negative'), True), typed)
    return (ahead.take(noctq_ahead.key_of(prompt, opts), seed) or [None])[0] or expand(prompt, opts['aspect'], seed, helper, opts.get('backdrop'), style, more, detail, number, noctq_graph.to_avoid(opts.get('negative')), own, typed)


def fixed_words(opts, prompt):
    """What every text of a batch has in common, because the person wrote or chose it."""
    return '\n'.join(filter(None, (prompt, opts.get('wants'), (opts.get('style') or {}).get('text'))))


def own_details(opts, prompt, pictures=(), number=0, others=(), asked=None):
    """details_for() for one of several pictures that each have words of their own: (the text, how often it was written again, whether it still says nearly the same as one of the others).

    asked: what the person wrote, when prompt is a text that was written before and is changed now. Then every try is asked the same, and only the seed is another one."""
    read, change = opts.get('first') and not number, asked is not None
    ready = None if read or change else ahead.take(noctq_ahead.key_of(prompt, opts), opts['seed'])  # It was compared when it was written. To try again now would load a large model a second time.
    if ready:
        with recorded(opts, prompt) as written:
            written.became(ready[0])
        return ready
    whole = ''  # What the try before this one gave. It was too much like another text.

    def write(seed, turn):
        nonlocal whole
        if turn != number and (live_words := hears.get()):
            live_words.anew(like=whole)
        whole = ''
        whole = details_for({**opts, 'seed': seed}, prompt, pictures, 0 if change else turn, turn != number, check=False)
        return whole
    with one_text():
        text, tries, same = noctq_each.of_its_own(write, opts['seed'], number, () if read else others, fixed_words(opts, asked if change else prompt), Unchanged)
        return text if read or change else proofed(opts, prompt, text, pictures), tries, same  # Once, and not for every try.


def shown_as(opts, prompt, number, tries, same, pictures=()):
    """What the page says below this one of several pictures, see noctq_vary.says(), or None. tries, same: as own_details() returns them. Nothing that draws reads it."""
    return None if same or pictures or opts.get('style_only') else noctq_vary.says(number + tries * noctq_each.TURNS, prompt, opts.get('backdrop'), (opts.get('style') or {}).get('text'))


def nearly_same(tries):
    return f"這份字和同一批的另一張幾乎一樣，{f'再寫 {tries} 次還是很像，' if tries else ''}所以照樣畫了。"


def put_details(opts, prompt, pictures=(), number=0, others=()):
    """Returns the text for the image model and what the job is called from now on, or None when its name stays. opts then say how it was written.

    others: the texts of the other pictures of the batch, when each one gets words of its own."""
    del opts['expand']
    for key in ('avoid_after', 'apart'):
        opts.pop(key, None)
    vary, alone, given = opts.pop('vary', None), opts.get('style_only'), None
    try:
        text, tries, same = own_details(opts, prompt, pictures, number, others) if vary else (details_for(opts, prompt, pictures, number), 0, False)
        given = opts.pop('first', None) and not number
        opts.pop('wants', None)
        if given and (more := avoids_more(opts, version_of(opts), text)):
            opts['avoid_after'] = more
        if text == prompt and (pictures or given):  # The first picture is drawn from the words as they were typed.
            return prompt, None
    except Unchanged as exc:
        tries, same, text = getattr(exc, 'tries', 0), False, opts.pop('first', None)
        opts.pop('unwritten', None)  # This note says how it ended. Why the writing before it came to nothing does not matter any more.
        opts['write_note'] = f"{str(exc).rstrip('。')}，{f'再試 {tries} 次也沒寫成，' if tries else ''}已{'用框裡的字' if text else '只照畫風' if alone else '用原句'}{'改' if pictures else '生'}圖。" + ('同一批裡沒寫成的，用的都是同一份字，只有種子不同。' if vary else '')
        if text in (None, prompt):
            return prompt, None  # Else the person has read these words and changed them. They say more than the request.
        opts.pop('wants', None)
    if same:
        opts['same_note'] = nearly_same(tries)
    if alone:  # The prompt of such a job is only its title, so it stays.
        opts.update(style_details=text, expanded=True)
        return text, None
    if opts.get('typed'):
        opts['composed'] = prompt  # The page put this together. A borrowed style is only in here.
    opts.update(expanded=True, typed=opts.get('typed') or prompt)
    version = given and version_of(opts)
    if version:
        name = vary and noctq_writing.names(version).get('0')
    else:
        name = vary and not {'hint', 'write_note'} & opts.keys() and shown_as(opts, prompt, number, tries, same, pictures)
    if name:
        opts['apart'] = name
    return text, text


def number_of(row, opts):
    """Which picture of its sentence this is, when each one gets words of its own. Its place among the brothers says it, also when a crash has cut the batch in two."""
    return (row['nth'] or 0) if opts.get('vary') else 0


def of_brothers(jid):
    """[(words, seed)] of the other pictures of the same sentence. They are kept with the pictures, so a batch that a crash has cut in two still knows them."""
    with db() as c:
        rows = c.execute('SELECT prompt, options FROM jobs WHERE id<>? AND batch=(SELECT batch FROM jobs WHERE id=?)', (jid, jid)).fetchall()
    return [(words_in({**opts, 'prompt': prompt}), opts.get('seed')) for prompt, options in rows if (opts := brothers.read(options))]


def words_in(written):
    """The text that a picture is drawn from. That of a style alone does not stand in the name of the job."""
    return written.get('style_details') or written['prompt'] if written.get('style_only') else written['prompt']


WRITTEN = 'expanded', 'typed', 'composed', 'apart', 'style_details', 'same_note', 'avoid_after'  # What put_details() says about one text that was written before its picture begins.


def write_details(jid, opts, prompt, pictures=(), clock=None):
    """Store the longer text with the job before the picture starts. A batch writes it once and keeps it, or writes another one for every picture."""
    run = batch if batch and batch['current'] == jid else None
    vary = run and opts.get('vary')
    number = number_of(get(jid), opts)
    if clock and is_large(opts.get('helper')) and not (opts.get('first') and not number) and not ahead.has(key_for(prompt, opts), [opts['seed']]):
        clock.enter('write')  # ComfyUI reports nothing about it, so it would count as the wait for the card.
        progress(jid, stage='補寫畫面細節', step=0, total=0)
    keep_note(jid, sent=True)
    fresh = {}  # {number: words} that a model wrote now. The others were read before.
    with one_text():
        if vary:
            progress(jid, stage=f"補寫第 {len(run['ids'])} 份，共 {run['total']} 份")
        given = opts.get('first') and not number
        others = [text for text, _ in of_brothers(jid)] if opts.get('vary') else []
        text, name = put_details(opts, prompt, pictures, number, [*others, *map(words_in, filter(None, (run or {}).get('words', ())))])
        if opts.get('expanded') and not given and 'write_note' not in opts:
            fresh[number] = text
        if live_words := hears.get():
            live_words.settled(text)
        changed = {'prompt': name} if name else {}
        update(jid, options=opts, **changed)
        if vary:
            if is_large(opts.get('helper')) and 'write_note' not in opts:
                noctq_steps.told.get()('made', made=1)
                began = time.monotonic()
                more = write_further(jid, run, number + 1, pictures, [*others, text])
                fresh.update(more)
                if clock:
                    clock.texts, clock.more = max(1, len(more) + (not given)), time.monotonic() - began
                if clock and still_there():  # Words that were written ahead take no time, and nobody shall learn one from them.
                    clock.way.enter('write', opts['helper'], times=clock.texts)
        elif run:  # The first one may have failed before it had any words. The others are drawn from its files all the same.
            files = {key: name for key, name in reference_names(run['id']).items() if opts.get(key)}
            if opts.get('helpers'):
                files['helpers'] = beside.named(opts['helpers'], run['id'])
            run.update({**changed, 'options': json.dumps({**opts, **files}, ensure_ascii=False)})
        if is_large(opts.get('helper')) and 'write_note' not in opts:
            quiet = hears.set(None)  # Those words are not for this picture.
            try:
                write_waiting(jid, opts, clock)
            finally:
                hears.reset(quiet)
        note_words(jid, opts, prompt, fresh, run)
    keep_note(jid, sent=False)
    return text


def note_words(jid, opts, prompt, texts, run=None):
    """The words that pictures wrote for themselves are a version of their sentence too, so that one can go back to them. texts: {number: words}. Every picture of the batch names the version that has its words."""
    if not texts or not opts.get('sheet'):
        return
    typed = opts.get('typed')
    body = {'sentence': '' if opts.get('style_only') else prompt, 'how': 'auto', **({'typed': typed} if typed and typed != prompt else {}), **{k: opts[k] for k in ('helper', 'think', 'seed', 'places') if opts.get(k) is not None},
            **({'base': base} if (base := opts.get('previous') or opts.get('copy_of')) else {}), **({'avoid': opts['negative'].strip()} if opts.get('negative') is not None else {}), **({'whole': True} if not opts.get('own_words') else {}),
            **({'style': opts['style']['name']} if opts.get('style') else {}), **({'look': True} if opts.get('style_only') else {})}
    try:
        opts['version'] = noctq_writing.filled(sys.modules[__name__], opts['sheet'], opts.get('version'), jid, texts, body)
        update(jid, options=opts)
    except sqlite3.OperationalError as exc:  # The picture matters more.
        log.warning('A version was not stored for %s: %s', jid, exc)
        return
    if run:
        run['options'] = json.dumps({**json.loads(run['options']), 'version': opts['version']}, ensure_ascii=False)


WRITTEN_AT_ONCE = noctq_steps.AT_ONCE  # Texts while a large model is there, for a batch and for the jobs in line. Loading it again takes longer than one more text.
WRITTEN_WITHIN = noctq_steps.WITHIN  # Seconds. After that the first picture waits for no other job in line. The words of its own batch are written together.


class Dropped(Exception):
    """Nobody wants the picture any more that this text is for."""


class Further:
    """The stop handle while words for later pictures are written. Stopping the job ends it, and so does dropping the rest of the batch or taking the other job out of the line."""
    def __init__(self, job, wanted):
        self._job, self._wanted, self.jid = job, wanted, job.jid if job else ''

    def check(self, api=None, pid=None):
        if self._job:
            self._job.check(api, pid)
        if not self._wanted():
            raise Dropped()


def write_further(jid, run, number, pictures=(), others=()):
    """The words for the next pictures of this batch, as long as the large model is there. number: of the first of them, see number_of(). others: the texts of those that are not among them. Returns {number: words} of the new ones."""
    ready, begun, made = run.setdefault('words', []), len(run['ids']), {}

    def wanted():
        return batch is run and (run['left'] > len(ready) or None in ready[:run['left']])
    token = noctq_stop.current.set(Further(noctq_stop.current.get(), wanted))
    try:
        while wanted() and sum(w is not None for w in ready) < WRITTEN_AT_ONCE - 1:
            at = ready.index(None) if None in ready else len(ready)  # One in the middle may have been left open, see text_list().
            opts = json.loads(run['options'])
            opts['seed'] = (opts['seed'] + begun + at) % 2**32
            progress(jid, stage=f"補寫第 {begun + at + 1} 份，共 {run['total']} 份")
            if live_words := hears.get():
                live_words.at = begun + at
            with noctq_steps.for_others(), noctq_record.for_another():
                text, name = put_details(opts, run['prompt'], pictures, number + at, [*others, *map(words_in, filter(None, ready))])
            if 'write_note' in opts:  # Something is wrong with the model. The picture tries it again when it is its turn.
                break
            if live_words:
                live_words.settled(text)
            ready[at:at + 1] = [written_words(name or run['prompt'], opts)]
            made[number + at] = text
            hold_words(jid, opts, run['prompt'], [text])
            noctq_steps.told.get()('made', made=1 + sum(w is not None for w in ready))
            bump()  # The page shows them under the pictures that still wait.
    except Dropped:
        pass
    finally:
        noctq_stop.current.reset(token)
    return made


def written_words(name, opts):
    """The words of a picture that has not begun, as following() puts them into its job."""
    return {'prompt': name, **{k: opts[k] for k in WRITTEN if k in opts}, **({'style_only': True} if opts.get('style_only') else {})}


AS_ASKED = 'expand', 'vary', 'first', 'wants', 'expanded', 'typed', 'composed', 'apart', 'avoid_after'  # What put_details() changes. The later pictures of a batch need it as it was, when there was no room for the words of all.


def seen_by(opts, reference):
    """The pictures that the writer of these words looks at. Those of an edit are there only for that time."""
    if not reference:
        return nullcontext(())
    return shown({'reference': reference, 'preset': opts['preset'], 'helpers': beside.of(opts), 'extend': opts.get('extend')})


def write_waiting(jid, opts, clock=None):
    """The words of the jobs in line that the same large model writes, as long as it is there. Each of them would load it again."""
    began, wrote, written, along = time.monotonic(), clock.texts if clock else 1, 0, 0
    until = began + WRITTEN_WITHIN - (clock.more if clock else 0)

    def waits(other):
        return any(job['id'] == other for job in line)

    def full():  # To load the model again would only make the picture of the moment late.
        return wrote + written >= WRITTEN_AT_ONCE or time.monotonic() >= until or not still_there()

    def behind():
        """The jobs in line, also one that joins while the words of another one are written."""
        seen = set()
        while other := next((job['id'] for job in line if job['id'] not in seen), None):
            seen.add(other)
            yield other
    for other in behind():
        if full():
            break
        try:
            row = get(other)
            asked = json.loads(row['options']) if row else {}
            if not noctq_steps.early(asked, bool(row and row['reference'])) or any(asked.get(k) != opts.get(k) for k in ('helper', 'think')):
                continue
            plan = asked.get('line') or {}
            begun, vary = number_of(row, asked), asked.get('vary')
            count, first, ready, fresh, fails = plan.get('count', 1) if vary else 1, None, [], {}, False
            given = not begun and asked.get('first')  # He has read this one and those that are there, so nobody writes them anew.
            there = plan.get('words') or later_words(asked.get('texts', ()), asked, row['prompt'], count - 1, version_of(asked))
            others = [*(text for text, _ in of_brothers(other)), *map(words_in, filter(None, there))] if vary else []
            token = noctq_stop.current.set(Further(noctq_stop.current.get(), lambda: waits(other)))
            try:
                with seen_by(asked, row['reference']) as pictures:
                    while (n := len(ready)) < count:
                        have = there[n - 1] if 0 < n <= len(there) else None
                        if n and (have or fails or full()):  # None: that picture gets its own when it is its turn.
                            ready.append(have)
                            continue
                        theirs = {**asked, 'seed': (asked['seed'] + n) % 2**32}
                        if n or not given:
                            noctq_steps.told.get()('made', made=wrote + written)
                            progress(jid, stage=f'補寫第 {along + 2} 件（排隊中）' + (f'，第 {n + 1} 份' if count > 1 else ''))
                        with noctq_steps.for_others(), noctq_record.for_another():
                            text, name = put_details(theirs, row['prompt'], pictures, begun + n, [*others, *map(words_in, filter(None, ready))])
                        if 'write_note' in theirs:  # Something is wrong with the model. The job tries it again when it is its turn.
                            if not ready:
                                break
                            fails = True
                            continue
                        first = first or theirs  # It may be drawn from the words as they were typed, and has no other name then.
                        ready.append(written_words(name or row['prompt'], theirs))
                        if n or not given:
                            written += 1
                            fresh[begun + n] = text
            finally:
                noctq_stop.current.reset(token)
            if not ready:
                break
            if waits(other):
                first.pop('texts', None)  # They are among the words now.
                note_words(other, first, row['prompt'], fresh)
                first['line'] = {**plan, 'written': True, **({'words': ready[1:], 'asked': {'prompt': row['prompt'], 'options': {k: asked.get(k) for k in AS_ASKED}}} if count > 1 else {})}
                update(other, prompt=ready[0]['prompt'], options=first)
                hold_words(other, first, row['prompt'], map(words_in, filter(None, ready)))
                along += 1
        except Dropped:  # It was taken out of the line.
            break
        except (noctq_stop.Stopped, noctq_stop.Detached):
            raise
        except Exception:  # Whatever is wrong with that job, it must not cost the picture of the moment.
            log.exception('No words were written for the waiting job %s', other)
            break
    if clock and written:
        clock.texts, clock.more = wrote + written, clock.more + time.monotonic() - began
    if clock and (written or still_there()):  # The plan may have counted on more or fewer of them.
        clock.way.enter('write', opts['helper'], times=clock.texts, **noctq_steps.with_others(written))


def write_missed(jid, opts, text, pictures=()):
    """The text for one more picture, with where and how the missed things show. Only when the helper wrote for the first one too."""
    points = opts.get('missed') or []
    hears.set(None)  # In a thread of its own, so this counts for what follows here.
    if points and text and opts.get('expanded') and not opts.get('style_only'):
        keep_note(jid, sent=True)
        try:
            with one_text(), thinking(opts.get('think')), noctq_record.writing(text, 'missed', opts.get('typed')) as written:
                text = written.became(point_out(text, points, opts['seed'], opts.get('helper'), pictures, opts.get('typed') or ''))
        except Unchanged as exc:  # The sentence at the end still names them.
            log.info('Nothing was written about the missed points: %s', exc)
        keep_note(jid, sent=False)
    return redraw.stressed(text, points, bool(pictures))


def keep_note(jid, sent=None):
    """Write down what a crash in this moment would lose, see noctq_underway.py. Not for what was stopped, and not for a picture that nobody asked for."""
    if jid == redrawing or generation and generation.jid == jid and generation.stopping():
        return
    try:
        with db() as c:
            underway.note(c, jid, batch if batch and batch['current'] == jid else None, sent)
    except sqlite3.OperationalError as exc:
        log.warning('What is under way was not noted for %s: %s', jid, exc)  # The picture matters more.


def drop_note(jid):
    try:
        with db() as c:
            underway.over(c, jid)
    except sqlite3.OperationalError as exc:
        log.warning('What was under way is still noted for %s: %s', jid, exc)


def note_sent(jid, opts, text):
    """Show what the image model really gets. The job's own prompt leaves out the lines that the workbench adds."""
    keep_note(jid, sent=True)
    try:
        row = get(jid)
        if row and row['prompt'] != text:
            opts['sent'] = text
            update(jid, options=opts)
    except sqlite3.OperationalError:
        log.warning('The words sent for %s were not stored', jid)  # The picture matters more.


@functools.lru_cache(maxsize=4096)
def worn(jid):
    """The style of a finished picture. Edits without a style of their own keep the one of the picture that they began with."""
    opts = stored_options(jid) or {}
    return opts.get('style') or (opts['wears'] if 'wears' in opts else worn(opts['previous']) if opts.get('previous') else None)


def still_worn(opts):
    """The style whose trained part this job uses although nobody chose it now. None when the file is gone: the picture matters more."""
    if opts.get('style'):
        return opts['style']
    look = opts.get('wears')
    try:
        return look if look and look.get('lora') and look['lora'] in noctq_comfy.api('/models/loras') else None
    except (OSError, ValueError, noctq_comfy.ComfyUnavailable):
        return None


BEGINS = '檢查顯卡與工作佇列'


def card_now(sure=True):
    """What is on the card and in ComfyUI, for the plan of a new picture. sure: False to ask ComfyUI whether somebody else used it."""
    ours = looker.busy or ahead.running
    if ahead.running and ahead.helper:
        return noctq_steps.Card('vision', large=noctq_steps.large_of(ahead.helper))
    kept = LEASE.kept() or ours and 'look' or None
    if kept in ('talk', 'chat', 'vision'):
        return noctq_steps.Card(kept, large=noctq_steps.large_of(noctq_steps.helper_of(LEASE.kept('model')), context=noctq_talk.CONTEXT if kept == 'talk' else 8192))
    return noctq_steps.LOADED.card(kept, sure or bool(ours) or noctq_steps.LOADED.known(noctq_comfy.api, kept))


def tasks_in_line():
    """What the jobs in line will do, for a plan. Those that cannot start are not among them."""
    return [noctq_steps.task_of(json.loads(row['options']), bool(row['reference']), job['count']) for job in moving() if (row := get(job['id']))]


def follow_steps(jid, opts, reference, prompt=''):
    """The steps of this job, with a plan that is reckoned again as soon as the card is ours."""
    writes = opts.get('expand') and is_large(opts.get('helper'))
    run = batch if writes and batch and batch['current'] == jid and opts.get('vary') else None
    texts = min(WRITTEN_AT_ONCE, 1 + run['left']) if run else 1
    ready = bool(writes and 'seed' in opts) and ahead.has(key_for(prompt, opts), [(opts['seed'] + n) % 2**32 for n in range(texts)])

    def plan(card):
        task = noctq_steps.task_of(opts, bool(reference), texts=texts, ready=ready)
        return noctq_steps.foretell(card, noctq_steps.picture(noctq_steps.in_line([task, *tasks_in_line()])[0] if writes else task))
    ways[jid] = way = noctq_steps.Way(plan, card_now(), bump)
    while len(ways) > 50:
        ways.popitem(last=False)
    before = ''

    def told(what, name='', **more):
        """ComfyUI says nothing about a large model, so its load gets words of its own here."""
        nonlocal before
        way.told(what, name, **more)
        stage = live.get(jid, {}).get('stage', '')
        if name in CONFIG.large and what == 'load':
            before = stage
            progress(jid, stage='載入 ' + noctq_names.HELPERS[name], step=0, total=0)
        elif name in CONFIG.large and stage.startswith('載入 '):
            progress(jid, stage=before if before.startswith(('補寫', '校對')) else '補寫畫面細節')
    return way, told


async def process(jid, opts, reference, prompt):
    global active, generation, redrawing, yielding
    generation = noctq_stop.Generation(jid)
    token = noctq_stop.current.set(generation)
    way, doing = follow_steps(jid, opts, reference, prompt)

    def waits(message):
        way.enter('wait', note=message)
        progress(jid, stage='等待顯卡：' + message)
    told, stepped = notify.set(waits), noctq_steps.told.set(doing)
    noctq_writing.jobs[jid] = Live()
    listened = hears.set(noctq_writing.jobs[jid])
    sent = noctq_comfy.sending.set(lambda text: note_sent(jid, opts, text))
    of = batch if batch and batch['current'] == jid else None
    noting = noctq_record.start(jid, opts, reference, prompt, (len(of['ids']), of['total'], in_batch('vary')) if of else None, before_hand(opts))
    still_to_come = bool(opts.get('expand'))
    if not of and not still_to_come:
        noctq_record.let_go([jid])  # The words that it waited with are its own now. Those of a batch are for its later pictures too, see end_batch().

    def seconds_to_keep():
        if yielding == jid:
            return followed.KEEP  # The work that pushed it aside needs the same models.
        more = moving() or batch and batch['current'] == jid and batch['left']
        if more:
            return max(opts.get('keep_warm') or 0, KEEP_BETWEEN)
        kept = opts.get('keep_warm')
        return max(CONFIG.keep_warm_seconds if kept is None else kept, followed.KEEP) if opts.get('follow') else kept
    warm = keep_warm.set(seconds_to_keep)
    clock, res, reason, drawn, refused = StageClock(way), None, None, False, False
    clock.words = live.get(jid, {}).get('words')
    if batch and batch['current'] == jid and len(batch['ids']) > 1 and opts.get('expanded') and not opts.get('expand'):
        clock.words = 'ready' if in_batch('vary') else 'same'
    try:
        await settle(jid, status='running', stage=BEGINS)
        await asyncio.to_thread(keep_note, jid, False)
        if batch and batch['current'] == jid and len(batch['ids']) > 1:
            await comfy_back(jid)
        if opts.pop('gaps', None):
            progress(jid, stage='補上畫風的空格')
            noted = at_work.set(lambda sent: keep_note(jid, sent))
            try:
                with noctq_record.writing(opts['style']['text'], 'gaps') as written:
                    opts['style'] = await stoppable(noctq_gaps.fill(opts['style'], prompt, opts.get('helper')))
                    written.became(opts['style']['text'])
            finally:
                at_work.reset(noted)
            await settle(jid, options=json.dumps(opts, ensure_ascii=False))
            await asyncio.to_thread(keep_note, jid, False)
        if writing := opts.pop('writing', None):  # It was sent while its words were being written. The card is not ours yet, or they would never come.
            found, kept, why = await noctq_writing.arrived(writing, lambda: (way.enter('wait', note='補寫寫完就畫'), progress(jid, stage='等補寫寫完')), lambda: asyncio.to_thread(written_before, writing))
            ours, news = batch if batch and batch['current'] == jid else None, {}
            if found and found['texts'][0]:
                news, texts = {'version': writing} if kept else {}, found['texts'][1:]
                opts['first'] = found['texts'][0]
                if ours:
                    ours['words'] = later_words(texts, opts, prompt, ours['left'], found)
                hold_words(jid, opts, prompt, found['texts'])
            else:  # Never without a word: why, and what this one is drawn from.
                news = {'unwritten': f"補寫沒有寫成：{why.removeprefix('補寫失敗：').rstrip('。')}。{'照先前那一版的字畫' if opts.get('first') else '這張自己再寫一次'}。"}
            opts.update(news)
            if ours and (kept or opts.get('first')):
                ours['options'] = json.dumps({**json.loads(ours['options']), **news, **({'first': opts['first']} if opts.get('first') else {})}, ensure_ascii=False)
            await asyncio.to_thread(keep_note, jid, False)  # Before the row forgets the writing. A crash in between would lose the words of the later pictures.
            await settle(jid, options=json.dumps(opts, ensure_ascii=False))
        helpers = beside.of(opts)
        sizes.fine.set(bool(opts.get('fine')))  # The threads that draw get a copy of it.
        sizes.chosen.set((opts.get('sampler'), opts.get('schedule')))
        steps = sizes.edit_sampling(opts['preset'], bool(opts.get('turbo')))['steps'] if from_pictures(opts, reference) else 0
        monitor = asyncio.create_task(watch_events(jid, clock, steps))
        try:
            seed = opts['seed']
            words = '' if opts.get('style_only') else prompt  # Then the prompt of the job is only its title.
            write = (lambda text, *a: write_details(jid, opts, text, *a, clock=clock)) if opts.get('expand') else (lambda text, *a: text or opts.get('style_details', ''))

            def better(text, *a):
                with one_text():  # A large model is loaded once for the words and for the missed points.
                    return write_missed(jid, opts, write(text, *a), *a)
            rewrite = better if opts.get('missed') or opts.get('expand') else None
            if opts.get('refine'):
                res = await asyncio.to_thread(refine, reference, prompt, seed, bool(opts.get('turbo')), style=await asyncio.to_thread(still_worn, opts))
            elif reference:
                # The sentence for a wider picture is fixed. The trained part of the style draws the new border like the rest.
                look = await asyncio.to_thread(still_worn, opts) if opts.get('extend_only') else opts.get('style')
                args = dict(reference=reference, instruction=words, preset=opts['preset'], seed=seed, style=look, details=opts.get('style_details'), kept=bool(opts.get('kept')))
                if opts['size']:
                    args['size'] = opts['size']
                if opts.get('turbo'):
                    args['turbo'] = True
                if helpers:
                    args.update(helpers=helpers, helper_size=opts.get('helper_size'))
                if opts.get('region_mask'):
                    args['part'] = True
                if opts.get('pose'):
                    args['pose'] = {'figure': opts['pose'], 'mask': opts['region_mask']}
                if opts.get('extend'):
                    args.update(extend=opts['extend'], keep=bool(opts.get('extend_only')))
                if opts.get('backdrop') == 'none':
                    args.update(cutout=True, keep=bool(opts.get('cutout_only')))
                if opts.get('guidance'):
                    args['guidance'] = opts['guidance']
                res = await asyncio.to_thread(edit, args, rewrite, opts.get('staged'))
            elif from_pictures(opts, reference):
                like = [opts[key] for key in STYLE_FILES if opts.get(key)]
                res = await asyncio.to_thread(draw_like, like, words, opts.get('style'), opts['preset'], opts['aspect'], seed, bool(opts.get('turbo')), rewrite, opts.get('staged'), helpers, opts.get('backdrop'))
            else:
                res = await asyncio.to_thread(run, words, opts['preset'], seed, opts['aspect'], opts.get('negative'), rewrite, opts.get('backdrop'), opts.get('style'), bool(opts.get('turbo')))
        finally:
            monitor.cancel()
            await asyncio.gather(monitor, return_exceptions=True)
        if opts.get('region_mask'):
            clock.enter('composite')
            progress(jid, stage='貼回選區')
            res = await asyncio.to_thread(composite, jid, reference, opts, res)
        clock.enter('check')
        progress(jid, stage='檢查成品')
        await finish(jid, res, clock, opts, reference)
        drawn = True
    except noctq_stop.Detached:
        reason = 'closing'
    except noctq_stop.Stopped:
        reason = '已依要求停止'
        way.close('halt')
        noctq_record.note(jid, 'result', state='stopped')
        if yielding == jid:  # Nobody asked for this one, so it leaves no trace.
            await asyncio.to_thread(forget, jid)
        else:
            await settle(jid, status='failed', stage='已停止', error='已依要求停止，可以帶回設定。')
    except Exception as exc:
        way.close('halt' if generation.dispatched else 'bad')
        noctq_record.note(jid, 'result', state='stopped' if generation.dispatched else 'failed')
        if generation.dispatched:
            reason = '已要求停止'
            await settle(jid, status='failed', stage='停止後待確認', error='已要求停止，尚未確認顯卡作業是否結束。')
        else:
            reason, refused = plain_error(exc), isinstance(exc, noctq_comfy.Refused)
            kept = pathlib.Path(res['image_path']) if res else None
            extra = {'result': json.dumps({'unmerged': kept.name})} if kept and kept.is_file() else {}
            await settle(jid, status='failed', stage='未完成', error=reason + ('（模型輸出的原圖仍保留）' if extra else ''), **extra)
            if opts.get('mend') and opts.get('ladder'):
                await further(jid, None, opts, reference)
    finally:
        stopped = generation.stopping() or generation.dispatched or noctq_stop.closing.is_set()
        if generation.stopping() and not reason:
            reason = '已依要求停止'
        noctq_stop.current.reset(token)
        notify.reset(told)
        noctq_steps.told.reset(stepped)
        hears.reset(listened)
        noctq_writing.jobs.pop(jid).close(done=None)
        noctq_comfy.sending.reset(sent)
        noctq_record.end(noting)
        if not of and still_to_come and not opts.get('expand'):  # One that was stopped before it had its words can be drawn again, and finds them then.
            noctq_record.let_go([jid])
        keep_warm.reset(warm)
        live.pop(jid, None)
        previews.pop(jid, None)
        generation = None
        active = None
        if redrawing == jid:
            redrawing = yielding = None
        next_in_batch(jid, reason, drawn, bool(res) and res.get('checks', {}).get('level') == 'warn', stopped, refused)
        if not noctq_stop.closing.is_set():
            launch(asyncio.to_thread(drop_note, jid))
        bump()
        serve()
        looker.start()


def from_pictures(opts, reference):
    """A new picture that is drawn from others: the ones that the person chose for it, or those of an own style."""
    return not reference and bool(beside.of(opts) or opts.get('style_ref'))


def look_at(res, opts, reference):
    try:
        return inspect(res, INBOX / reference if reference else None,
                       INBOX / opts['region_mask'] if opts.get('region_mask') else None, 1 + len(beside.of(opts)))
    except DamagedPicture:
        raise
    except Exception:
        log.exception('Picture check failed')
        return {'level': 'warn', 'items': [{'code': 'unchecked', 'title': '這張圖沒有檢查成功', 'detail': '請自己看過再使用。原因在 log。'}]}


async def finish(jid, res, clock=None, opts=None, reference=None):
    global redraw_wish
    if not result_file({'status': 'done', 'result': json.dumps(res)}):
        raise RuntimeError('找不到驗證過的輸出圖。')
    res['checks'] = await asyncio.to_thread(look_at, res, opts or {}, reference)
    ownership = await asyncio.to_thread(owned_png.proof, jid, res, OUT, DB)
    if ownership:
        res['owned_png'] = ownership
        res['owned_more'] = await asyncio.to_thread(owned_png.other_proofs, jid, res, OUT, DB)
    if clock:
        res['timing'] = clock.result()
        clock.way.close()
        res['way'] = clock.way.kept()
        if not (opts or {}).get('guidance'):  # Its steps take about twice as long, which would spoil the times of all others.
            noctq_steps.TIMES.learn(opts or {}, bool(reference), res)
    by_itself = bool(opts) and 'round' in opts
    tried = (opts or {}).get('ladder')
    # The first one was broken and this one is not, so it is the better one at once. A page that asks just now must not see it behind.
    better = bool(tried) and tried['from'] == tried['root'] and not redraw.broken(res)
    if by_itself:
        res['behind'] = not better  # Until it is known to be better than the one before, see weigh().
    await settle(jid, status='done', stage='已完成', error=None, result=json.dumps(res, ensure_ascii=False))
    noctq_record.note(jid, 'result', state='done', seconds=res.get('seconds'), again=bool(res.get('retried')))
    ways.pop(jid, None)
    await hand_on(jid)
    if opts and opts.get('redraw_of'):
        await asyncio.to_thread(add_result, opts['redraw_of'], redrawn=jid)
    if by_itself and (better or not opts.get('follow')):
        await asyncio.to_thread(weigh, jid)
    if opts and opts.get('mend') and await further(jid, res, opts, reference):
        pass  # There is nothing to compare in a broken one. Another try is in the line, or none is left.
    elif opts and opts.get('follow'):
        keep = opts.get('keep_warm')
        if opts.get('redraw'):  # The next picture may start right after the check.
            redraw_wish = jid
            keep = max(CONFIG.keep_warm_seconds if keep is None else keep, followed.KEEP)
        looker.add(jid, opts['follow'], keep)


def to_compare(jid):
    """What the local model has to look at for one finished picture, or None."""
    row = get(jid)
    path = result_file(row)
    if not path or row['archived_at']:
        return None
    opts = json.loads(row['options'])
    base, mask = reference_file(row), None
    helpers = [(file, h.get('box')) for n, h in enumerate(beside.of(opts), 1) if (file := helper_file(row, n))]
    if opts.get('region_mask'):
        mask = INBOX / reference_names(jid)['region_mask']
    return followed.question(row['prompt'], opts, path, base, helpers, mask if mask and mask.is_file() else None)


def add_result(jid, **more):
    """Add to what is known about a finished picture."""
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        row = c.execute("SELECT result FROM jobs WHERE id=? AND status='done'", (jid,)).fetchone()
        if row and row['result']:
            c.execute('UPDATE jobs SET result=? WHERE id=?', (json.dumps({**json.loads(row['result']), **more}, ensure_ascii=False), jid))
    bump()


ahead = noctq_ahead.Ahead(noctq_comfy.api)


def idle():
    return active is None and not moving() and not vision_active and not noctq_writing.busy() and not ahead.running and not noctq_talk.going() and not maintenance.draining and not noctq_stop.closing.is_set()


def tries_of(jid):
    """The first picture of a request and what was drawn again of it without being asked, the oldest first."""
    root = (stored_options(jid) or {}).get('redraw_of') or jid
    with db() as c:
        rows = c.execute("SELECT * FROM jobs WHERE id=? OR created>=(SELECT created FROM jobs WHERE id=?) AND json_extract(options,'$.redraw_of')=? AND json_extract(options,'$.round') IS NOT NULL ORDER BY created, id",
                         (root, root, root)).fetchall()
    return [row for row in map(dict, rows) if result_file(row) and not row['archived_at']]


def weigh(jid):
    """The better one of the tries stands in front. The others stay in their group behind it. Returns the row in front and all of them."""
    tries = tries_of(jid)
    if not tries:
        return None, []
    best = redraw.front([(row['id'], json.loads(row['result'])) for row in tries])
    take_place([row['id'] for row in tries], best)
    for row in tries:
        behind, known = row['id'] != best, json.loads(row['result'])
        # One that changed nothing never stands in front of one that did something.
        if ('behind' in known or behind and redraw.broken_as(known) == 'unchanged') and known.get('behind') != behind:
            add_result(row['id'], behind=behind)
    if len(tries) > 1 and best != tries[0]['id'] and json.loads(tries[0]['result']).get('redrawn') != best:
        add_result(tries[0]['id'], redrawn=best)
    return next(row for row in tries if row['id'] == best), tries


def take_place(tries, best):
    """The pictures of the batch that just ended are those that stand in front now, not the ones that they were drawn again for."""
    if last_batch and (now := [best if jid in tries else jid for jid in last_batch['ids']]) != last_batch['ids']:
        last_batch['ids'] = now
        bump()


def told(jid, found):
    global redraw_next
    weigh(jid)
    noctq_steps.TIMES.add('look', found['seconds'])
    if jid == redraw_wish:
        redraw_next = jid


def redraw_missed():
    """The checks are complete. Draw the picture again that missed something, unless the user has gone on to another one."""
    global redraw_wish, redraw_next
    jid, redraw_wish, redraw_next = redraw_next, None, None
    if not jid or not idle():
        return
    with db() as c:
        newest = c.execute('SELECT id FROM jobs ORDER BY created DESC, id DESC LIMIT 1').fetchone()
    row, tries = weigh(jid)
    if row and newest['id'] == jid and missed_in(row):
        first, done = json.loads(tries[0]['options']), sum(bool(json.loads(t['options']).get('missed')) for t in tries)
        if done < redraw.times(first.get('redraw')):
            more = {'redraw': first['redraw']} if done + 1 < redraw.times(first['redraw']) else {}
            launch(repeat(row, reserve(automatic=True), missed_in(row), by_itself={'redraw_of': tries[0]['id'], 'round': done + 1, **more}))


def set_of(jid, opts):
    """What one press asked for: the first picture of its batch, or the picture itself. A stop ends the further tries of all of it."""
    if group := (opts.get('ladder') or {}).get('set'):
        return group
    first, seen = opts.get('series') or jid, set()
    while first not in seen and (before := (stored_options(first) or {}).get('series')):  # A restart began the rest of a batch anew.
        seen.add(first)
        first = before
    return first


def called_off(jid):
    """Whether the person has ended the picture that is drawn, or everything that would come behind it."""
    return bool(generation and generation.jid == jid and generation.stopping() or batch and batch['current'] == jid and batch.get('enough'))


async def further(jid, res, opts, reference):
    """A picture that came out broken is drawn once more. An edit takes the next way of noctq_ladder, until one changes it or none is left.

    The first one stays. The try waits in the line right behind, in front of what else waits. Returns True when this picture needs no other look.
    res: None for a try that failed. A way that did not work at all says nothing about the next one."""
    code = redraw.broken_as(res) if res else opts.get('broken')
    if not code or called_off(jid):
        return False
    if not reference and 'round' in opts:  # A new picture has no other way than another seed, and that one time.
        return False
    state = opts.get('ladder') or {'from': jid, 'root': opts['redraw_of'] if 'round' in opts else jid, 'set': set_of(jid, opts), 'used': []}
    row, base = get(jid), get(state['from'])
    if not row or row['archived_at'] or not result_file(base):  # The first one may lie in the trash by now. It still has its own copies.
        return False
    drawn, used = redraw.again(base, [])[1], state['used']
    more = {'redraw_of': state['root'], 'round': 0, 'broken': code, **({'redraw': opts['redraw']} if opts.get('redraw') else {})}
    if reference:
        found = ladder.pick(drawn, redraw.typed_edit(base, json.loads(base['options'])), used)
        if not found:
            await asyncio.to_thread(spent, jid, len(used))
            return True
        key, drawn, name = found
        more.update(round=len(used) + 1, ladder={**state, 'used': [*used, key], 'way': key, 'name': name})
    else:  # It is one more try all the same, so the page follows it like the others.
        drawn.pop('mend', None)
        more.update(ladder={**state, 'used': ['seed'], 'way': 'seed', 'name': '換一個種子'})
    # The next way of one picture comes first. Those of several pictures come in the order of their pictures.
    at = 0 if used else next((n for n, job in enumerate(line) if not job.get('again')), len(line))
    try:
        await repeat(base, uuid.uuid4().hex, [], waits=True, by_itself=more, drawn=drawn, at=at, after_picture=jid)
    except (ValueError, KeyError, sqlite3.Error):
        return False  # repeat() has said why.
    if called_off(jid):  # The press came while the copies of the pictures were written, before there was anything to take out.
        drop_further(more['ladder']['set'])
    return True


def spent(jid, ways):
    """Every way was used. When nothing came of it, the picture that stands in front says so."""
    front, _ = weigh(jid)
    for one in {jid, *([front['id']] if front and redraw.broken(json.loads(front['result'])) else [])}:
        add_result(one, spent=ways)


def better_of(jid):
    """The picture that was drawn again for this one and stands in front of it, or this one."""
    row = get(jid)
    other = row and row['result'] and json.loads(row['result']).get('redrawn')
    new = get(other) if other else None
    return other if new and result_file(new) and not new['archived_at'] and not json.loads(new['result']).get('behind') else jid


def drop_further(group):
    """Take the further tries of one request out of the line. None of them has begun, so they leave nothing."""
    gone = [job['id'] for job in line if (job.get('again') or {}).get('set') == group]
    line[:] = [job for job in line if job['id'] not in gone]
    for jid in gone:
        forget(jid)


looker = followed.Looker(idle, to_compare, lambda jid, found: add_result(jid, followed=found), bump, told, redraw_missed)


async def look_now():
    """A check that a person asked for starts as soon as no question is open. One that starts by itself waits until the model of the last answer has left."""
    if looker.asked and not noctq_talk.waiting:
        if LEASE.kept() == 'talk':
            await asyncio.to_thread(LEASE.cool)
        looker.start()


def reserve(automatic=False):
    """Claim the workbench for a new job at once, so nothing slips in before its first await."""
    global active, redrawing
    active = token = uuid.uuid4().hex
    redrawing = token if automatic else None
    bump()
    return token


def missed_in(row):
    return redraw.missed(json.loads(row['result']).get('followed'))


def keep_order(jid, behind, c):
    """The line goes by the time, also after the next start. behind: the waiting jobs that are now drawn after the new job jid, in their order."""
    anchor = datetime.datetime.fromisoformat(c.execute('SELECT created FROM jobs WHERE id=?', (jid,)).fetchone()[0])
    for n, later in enumerate(behind, 1):
        c.execute('UPDATE jobs SET created=? WHERE id=?', ((anchor + datetime.timedelta(microseconds=n)).isoformat(), later))


async def repeat(row, token, points=None, waits=False, instead=False, by_itself=None, drawn=None, at=None, after_picture=None, mends=None, proofs=None):
    """One more picture for the request of an older job, with a new seed. Points that it missed get more weight. instead: it takes the place of that one, which failed. by_itself: options of one that nobody asked for.

    drawn: its options, when another way was chosen for it. at: its place in the line, else the end. after_picture: the one that it follows, for the record.
    mends: whether 壞掉的圖馬上重畫 is on now, or None to keep what the older job had. proofs: the same for 補寫後先校對."""
    global active, redrawing
    made = []
    try:
        prompt, opts = redraw.instead(row) if instead else redraw.again(row, points)
        opts = opts if drawn is None else dict(drawn)
        opts.update(by_itself or {})
        if not instead:
            opts.pop('vary', None)  # It is one picture. When it needs words, they are those of the first one.
            if row['nth']:
                opts.pop('first', None)  # This is not the one that is drawn from the words in the box.
        plan = opts.pop('line', None) or {}
        count, fixed = plan.get('count', 1), bool(plan.get('fixed'))
        if mends is not None:
            opts.pop('mend', None)
            if mends and (row['reference'] or opts.get('needs') or count == 1):  # As in check_request().
                opts['mend'] = True
        if proofs is not None:
            opts.pop('proof', None)
            if proofs and opts.get('expand') and noctq_proof.suits(opts, bool(row['reference'])):  # It may have words of its own to write.
                opts['proof'] = True
        if not fixed:
            opts['seed'] = clear_of(secrets.randbelow(2**32), {*opts.get('base_seeds', ()), opts.get('seed'), *(seed for _, seed in of_brothers(row['id']))})
        reference = row['reference'] and reference_names(token)['reference']
        made = await asyncio.to_thread(clone_references, row['id'], token, opts, row['reference'])
        share(opts, token, reference, count)
        if waits and plan:
            opts['line'] = plan
        ahead_of = None if at is None or at >= len(line) else functools.partial(keep_order, token, [job['id'] for job in line[at:]])
        await asyncio.to_thread(insert, token, prompt, reference, opts, waits, also=ahead_of, **{'instead' if instead else 'beside': row['id']})
        if instead:
            need_instead({row['id']: token})
            noctq_record.hand_over([row['id']], token)  # What was left of its batch comes along.
        elif points or by_itself:
            noctq_record.note(after_picture or row['id'], 'redraw', next=token, itself=bool(by_itself), missed=points or [], broken=opts.get('broken'))
    except (ValueError, KeyError, sqlite3.Error):
        log.exception('Could not draw %s again', row['id'])
        discard(made)
        if active == token:
            active = redrawing = None
        bump()
        raise
    if waits:
        join_line(token, prompt, opts, at)
    else:
        begin(token, prompt, reference, opts, count, fixed, get(token)['batch'], plan=plan)
        serve()


def share(opts, token, reference, count):
    """The pictures of a batch read the same files in ComfyUI."""
    if count > 1 and (reference or opts.get('needs') or from_pictures(opts, reference)) and not opts.get('region_mask'):  # The replay package of a region needs files of its own.
        opts['staged'] = token


def forget(jid):
    """Remove a job that made no picture, with its own copies of the reference pictures."""
    with db() as c:
        gone = c.execute('DELETE FROM jobs WHERE id=? AND result IS NULL', (jid,)).rowcount
    if gone:
        discard(INBOX.glob(f'board-{jid}*.png'))
        noctq_record.forget_soon([jid])  # Nobody may wait for a disk here: the workbench still has the card.


def taken():
    """The workbench does something that the user asked for."""
    return bool(vision_active or active and active != redrawing)


async def clear_way(seconds=20, key=None):
    """True when the card is free for the user. A check waits in line. A repeat that started by itself ends.

    key: the words of this request may be on their way already. Then it waits for them."""
    global redraw_wish, redraw_next, yielding
    redraw_wish = redraw_next = None
    until = time.monotonic() + seconds
    while redrawing and active == redrawing and time.monotonic() < until:
        yielding = redrawing
        if generation and not generation.requested.is_set():
            generation.request()
        await asyncio.sleep(.1)
    return await looker.pause(seconds) and await ahead.pause(seconds, key) and not active and not vision_active


# ---------- the line of waiting jobs ----------
def in_line(jid, prompt, opts):
    tried = opts.get('ladder')
    return {'id': jid, 'text': opts.get('typed') or prompt, 'count': (opts.get('line') or {}).get('count', 1), **({'needs': opts['needs']} if opts.get('needs') else {}),
            **({'again': {'of': tried['root'], 'set': tried['set'], 'way': tried['name']}} if tried else {})}


def standing():
    """{id: (ready, soon or stuck, the ways out)} for the waiting jobs that need the picture of another one, see noctq_after.py."""
    global stand
    needs = tuple((job['id'], job['needs']) for job in line if job.get('needs'))
    if not needs:
        return {}
    if stand[0] != (now := (changes, needs, *recovering)):
        try:
            with db() as c:
                stand = now, after.standing(c, line[:], recovering)
        except sqlite3.OperationalError as exc:
            log.warning('History is busy, the line looks again: %s', exc)
    return stand[1]


def moving():
    """The jobs of the line that will be drawn without anybody's help. What cannot start blocks nothing."""
    how = standing()
    return [job for job in line if how.get(job['id'], ('',))[0] != 'stuck']


def line_view():
    how = standing()
    return [{**job, **({'stuck': True, 'ways': how[job['id']][1]} if how.get(job['id'], ('',))[0] == 'stuck' else {})} for job in line]


def need_instead(moves):
    """Another job draws the picture that some of them need. {the one until now: the new one}. The database says it already."""
    for job in line:
        if job.get('needs') in moves:
            job['needs'] = moves[job['needs']]
    bump()


def take_base(jid):
    """The picture that this change waited for is there. Write its own copy, as store_pictures() does for one that is there at once."""
    opts = stored_options(jid)
    need = opts.get('needs')
    if not need:
        return
    path = result_file(get(need))
    if path is None:
        raise ValueError('原成品找不到，請重新選圖。')
    source, base = path.read_bytes(), INBOX / reference_names(jid)['reference']
    base.unlink(missing_ok=True)  # From a try that was cut short.
    notes = encode_reference(source, base, own=True)
    check_shape(base.name, opts)
    start_from(jid, need, base.name, {*embedded(source), *ancestors(stored_options, need)}, need, notes=notes)


def start_from(jid, waited, reference, seeds, previous, under=None, needs=None, notes=()):
    """Write into a waiting change with which picture it begins. waited: the one that it needed until now. needs: the new one is not there yet either.

    Returns False when it needs another one by now."""
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        opts = json.loads(c.execute('SELECT options FROM jobs WHERE id=?', (jid,)).fetchone()[0])
        if opts.get('needs') != waited:
            return False
        # The person may have taken off the style of the picture that was meant. Then none comes back with another one.
        if 'wears' in opts and (opts['wears'] or not worn(opts['previous'])):
            opts['wears'] = worn(previous) if previous else None
        for key in ('needs', 'before'):
            opts.pop(key, None)
        if needs:
            opts['needs'] = needs
        moved = previous != opts['previous']
        if moved:
            opts.pop('under', None)
            opts.update({'under': under} if under else {}, previous=previous)
        brothers.note_under(c, opts)
        opts['base_seeds'] = sorted({*opts.get('base_seeds', ()), *seeds})
        separate_seed(opts, (opts.get('line') or {}).get('fixed'))
        if notes:
            opts['notes'] = list(dict.fromkeys([*opts.get('notes', ()), *notes]))
        c.execute('UPDATE jobs SET reference=?, options=? WHERE id=?', (reference, json.dumps(opts, ensure_ascii=False), jid))
        if moved:  # What waits for this one stands below the same picture.
            brothers.hang(c, c.execute('SELECT family FROM jobs WHERE id=?', (jid,)).fetchone()[0])
    worn.cache_clear()
    bump()
    return True


async def hand_on(jid):
    """The changes that waited for this picture get their copies of it at once. So it can be deleted, and they are drawn all the same."""
    for job in [job for job in line if job.get('needs') == jid]:
        try:
            await asyncio.to_thread(take_base, job['id'])
            job.pop('needs', None)
        except (ValueError, OSError, sqlite3.Error) as exc:  # It is tried again when it is its turn. Then the person hears why.
            log.warning('No copy yet for %s: %s', job['id'], exc)


skipping = asyncio.Lock()  # Pressed twice, the second one finds that the first has done it.
SETTLED = '這件沒有在等前一張，或已經開始畫。'


async def skip_failed(req):
    """The picture that this change waits for has failed. Let it begin with the one that the failed one began with."""
    jid = req.match_info['jid']
    async with skipping:
        job, (how, ways) = next((job for job in line if job['id'] == jid), None), standing().get(jid, ('', []))
        if not job or how != 'stuck':
            return error(409, SETTLED)
        if 'before' not in ways:
            return error(400, '再前面沒有圖可以用。可以補畫前一張，或把這件拿掉。' if ways else '這件在等的那件也還沒決定，請先處理那一件。' if any(j['id'] == job['needs'] for j in line) else
                         '前一張已經永久刪除，再前面也沒有圖可以用。請把這件拿掉，文字會留在垃圾桶裡。')
        waited = job['needs']

        def write():
            with db() as c:
                start = after.earlier(c, jid, waited)
            base = None
            if start.get('reference'):
                (INBOX / reference_names(jid)['reference']).unlink(missing_ok=True)
                base = own_copy(start['reference'], reference_names(jid)['reference']).name
                check_shape(base, stored_options(jid))
            seeds, needs = start['base_seeds'] if 'base_seeds' in start else ancestors(stored_options, start.get('previous')), start.get('needs')
            return start_from(jid, waited, base, seeds, start.get('previous'), start.get('under'), needs), needs
        try:
            changed, needs = await asyncio.to_thread(write)
        except (ValueError, OSError) as exc:
            return error(400, str(exc)[:300] if isinstance(exc, ValueError) else '再前一張的檔案找不到了，請重新選圖。')
        if not changed:  # Somebody has the failed one drawn anew at this moment.
            return error(409, SETTLED)
        job.pop('needs', None)
        job.update({'needs': needs} if needs else {})
        bump()
    serve()
    return reply(state(get(jid)))


async def free_now(key=None):
    """True when a new job may start at once. Otherwise it goes to the end of the line."""
    return not moving() and not taken() and await clear_way(key=key)


async def build_on(jid, prompt, opts, fixed=False):
    """The picture that this change was sent after is there now, or it never came. See noctq_onward.py."""
    def shows(j):
        # A further try stands for the picture that it was drawn for. The page may name a try that changed nothing.
        root = ((stored_options(j) or {}).get('ladder') or {}).get('root')
        if root and root != j:
            if (front := better_of(root)) != root:
                return front
            if (row := get(root)) and not row['archived_at'] and result_file(row):
                j = root
        newest = onward.newest_of(db, lambda i: result_file(get(i)), j, stored_options(j))
        return newest and better_of(newest)
    found, skipped = await asyncio.to_thread(onward.source, opts['after'], stored_options, shows)
    if found and found != opts.get('previous'):
        try:
            await asyncio.to_thread(begin_with, jid, prompt, opts, found, fixed)
        except (ValueError, OSError):
            log.exception('Could not go on from %s', found)
            onward.note(opts, onward.APART)
            return
    if skipped:
        onward.note(opts, onward.SKIPPED)


def begin_with(jid, prompt, opts, found, fixed):
    """Put the finished picture in the place of the base picture that was sent along."""
    names, source = reference_names(jid), result_file(get(found)).read_bytes()
    base, spare, mask = INBOX / names['reference'], INBOX / f'board-{jid}-next.png', opts.get('region_mask')
    try:
        notes = encode_reference(source, spare, sizes.REGION_EDGE if mask else sizes.STAGE_EDGE, own=True)
        if mask:
            validate_mask_source(source)
            with Image.open(spare) as new, Image.open(INBOX / mask) as drawn:
                if new.size != drawn.size:
                    raise ValueError('選區和前一張的大小不同。')
        check_shape(spare.name, opts)
        os.replace(spare, base)  # The old copy may be shared with another job.
    finally:
        spare.unlink(missing_ok=True)
    for words in notes:
        onward.note(opts, words)
    opts.update(previous=found, base_seeds=sorted({*opts.get('base_seeds', ()), *embedded(source), *ancestors(stored_options, found)}))
    onward.look_after(opts, prompt, worn(found), bool(opts.get('plain')))
    separate_seed(opts, fixed)
    with db() as c:
        c.execute('UPDATE jobs SET family=(SELECT COALESCE(family,id) FROM jobs WHERE id=?) WHERE id=?', (found, jid))


def join_line(jid, prompt, opts, at=None):
    line.insert(len(line) if at is None else at, in_line(jid, prompt, opts))
    bump()
    serve()


def serve():
    global serving
    if moving() and (serving is None or serving.done()):
        serving = launch(serve_line())


def written_before(id):
    """A version, for a job whose writing ended before a restart. None when there is none."""
    with db() as c:
        return noctq_writing.find(c, id)


def version_of(opts):
    """The version that the words of a job were read from, or None. Without an answer of the file the picture is drawn all the same, it only says less."""
    try:
        return written_before(opts['version']) if opts.get('version') else None
    except sqlite3.Error as exc:
        log.warning('A version was not read: %s', exc)


def avoids_more(opts, version, text):
    """What the person added to the things that must not appear after this text of the version was written, so whoever wrote it did not hear of it."""
    def words(negative):
        return [*filter(None, noctq_graph.to_avoid(negative, not opts.get('aspect')).split('、'))]
    told = version and words(noctq_writing.told_of(version, text))
    return [word for word in words(opts.get('negative')) if word not in told] if version else []


def before_hand(opts):
    """For the record of a job: a function that says what a text was before the person changed it, see noctq_writing.changed_from()."""
    id = opts.get('version')

    def texts(text):
        try:
            with db() as c:
                return noctq_writing.changed_from(c, id, text)
        except sqlite3.Error:
            return []
    return id and texts


def hold_words(jid, opts, prompt, texts):
    """How these words came about is kept until their pictures are drawn, also over a restart."""
    if texts := [*filter(None, texts)]:
        noctq_record.hold(jid, texts, prompt, opts.get('typed') or prompt, before=before_hand(opts))


def hold_for_line(writing, texts):
    """This writing has ended. The jobs in line that wait for it find its words after a restart too."""
    for job in line:
        row = get(job['id'])
        if row and (opts := json.loads(row['options'])).get('writing') == writing:
            hold_words(row['id'], opts, row['prompt'], texts)


def later_words(texts, opts, prompt, left, version=None):
    """Words that were there before the pictures after the first one, in the shape of written_words(). None: that picture gets its own when it is its turn. version: the one that they were read from, which knows what there is to say about them."""
    def shape(text):
        if opts.get('style_only'):
            return {'prompt': prompt, 'style_only': True, 'expanded': True, 'style_details': text}
        return {'prompt': text, 'expanded': True, 'typed': opts.get('typed') or prompt, **({'composed': prompt} if opts.get('typed') else {})}
    alike = noctq_writing.still_alike((version or {}).get('alike'), [opts.get('first'), *texts], fixed_words(opts, prompt))
    names = noctq_writing.names(version)
    return [text and {**shape(text), **({'apart': names[str(n)]} if str(n) in names else {}), **({'same_note': nearly_same(alike[str(n)])} if str(n) in alike else {}), **({'avoid_after': more} if (more := avoids_more(opts, version, text)) else {})} for n, text in enumerate(texts[:left], 1)]


def begin(token, prompt, reference, opts, count=1, fixed=False, group=None, waited=False, plan=None):
    """Draw a stored job. The workbench is already claimed for it. group: the name of its brothers, when it has not begun them itself. waited: it stood in the line. plan: what the line knows of it, see write_waiting()."""
    global batch, last_batch
    if not waited:  # From the line it begins at once, and until then no page may have heard how the batch before it ended.
        last_batch = None
    read = opts.pop('texts', [])
    if count > 1:
        batch = {'id': token, 'group': group or token, 'ids': [token], 'current': token, 'total': count, 'left': count - 1, 'done': 0, 'failed': 0, 'warned': 0, 'reason': None, 'seed': opts['seed'], 'step': fixed,
                 'prompt': prompt, 'reference': reference, 'options': json.dumps(opts)}
        if asked := (plan or {}).get('asked'):
            later = {**opts, **asked['options']}
            batch.update(prompt=asked['prompt'], options=json.dumps({k: v for k, v in later.items() if k not in AS_ASKED or v is not None}), words=[*plan['words']])
        elif read:
            batch['words'] = later_words(read, opts, prompt, count - 1, version_of(opts))
    launch(process(token, opts, reference, prompt))


AWAY = 'ComfyUI 沒有回應，連上後會自動接著畫。'


async def comfy_there():
    try:
        await asyncio.to_thread(noctq_comfy.api, '/queue')
    except (noctq_comfy.ComfyError, OSError, ValueError) as exc:
        if isinstance(getattr(exc, 'reason', exc), ConnectionRefusedError):
            noctq_steps.LOADED.emptied()  # It ended. The next one begins with nothing.
        return False
    return True


async def comfy_back(jid):
    """The same for the next picture of a batch. It is there and waits, so the person sees why and can stop it."""
    waited = False
    while not await comfy_there():
        noctq_stop.check()
        if not waited:
            waited = True
            if jid in ways:
                ways[jid].enter('wait', note=AWAY)
            progress(jid, stage=AWAY)
        await asyncio.sleep(.5)
    if waited:
        progress(jid, stage=BEGINS)


async def comfy_answers():
    """Without ComfyUI every waiting job would fail one after another, so the line stands still until it is back."""
    global line_note
    note = None if await comfy_there() else AWAY
    if note != line_note:
        line_note = note
        bump()
    return note is None


async def serve_line():
    """Start the waiting jobs one after another, each as soon as the workbench is free. One that still needs a picture lets the others pass."""
    global active, line_note
    while moving() and not noctq_stop.closing.is_set():
        if taken() or maintenance.draining:
            await asyncio.sleep(.1)
            continue
        if not await comfy_answers() or not await clear_way() or maintenance.draining:
            await asyncio.sleep(.5)
            continue
        how = standing()
        job = next((job for job in line if how.get(job['id'], ('ready',))[0] == 'ready'), None)
        if not job:
            await asyncio.sleep(.1)
            continue
        # Nothing awaits between the last check and this claim.
        place = line.index(job)
        line.remove(job)
        jid = active = job['id']
        try:
            if job.get('needs'):
                try:
                    await asyncio.to_thread(take_base, jid)
                    job.pop('needs', None)
                except (ValueError, OSError) as exc:
                    await settle(jid, status='failed', stage='未完成', error=plain_error(exc))
                    active = None
                    bump()
                    continue
            row = get(jid)
            opts = json.loads(row['options'])
            plan = opts.pop('line', None) or {}
            if opts.get('after') and not plan.get('begun'):
                await build_on(jid, row['prompt'], opts, bool(plan.get('fixed')))
            count = plan.get('count', 1)
            first = {'batch': jid, 'nth': 0} if count > 1 and not row['batch'] else {}  # An older release put it into the line.
            # The list is in the order of drawing, and the time that is left counts from here.
            await settle(jid, status='queued', stage='已送出', created=stamp(), options=opts, **first)
            if plan.get('written'):  # See write_waiting(). The page then expects less time.
                progress(jid, words='ready')
            begin(jid, row['prompt'], row['reference'], opts, count, bool(plan.get('fixed')), row['batch'], waited=True, plan=plan)
        except sqlite3.OperationalError as exc:  # Somebody else writes for longer than usual. It keeps its place, where it can be cancelled.
            log.warning('History is busy, the waiting job %s starts later: %s', jid, exc)
            line.insert(place, job)
            active = None
            bump()
            await asyncio.sleep(.5)
        except (sqlite3.Error, ValueError, TypeError) as exc:  # It would hold up all the others for ever.
            log.exception('Could not start the waiting job %s', jid)
            launch(settle(jid, status='failed', stage='未完成', error=plain_error(exc)))
            active = None
            bump()
    line_note = None
    looker.start()


async def resume(interrupted):
    """After a start: first the images that ComfyUI still holds, then the jobs that waited."""
    if interrupted:
        await recover(interrupted)
    serve()


async def leave_line(req):
    """Take waiting jobs out. They go to the trash, so their words and pictures can still be brought back."""
    try:
        ids = (await body(req)).get('ids')
        if not isinstance(ids, list) or not ids or any(not isinstance(v, str) for v in ids):
            return error(400, '請指定要取消的排隊工作。')
    except (ValueError, TypeError, AttributeError):
        return error(400, '請指定要取消的排隊工作。')
    gone = [job['id'] for job in line if job['id'] in ids]
    if not gone:
        return error(409, '這件已經開始畫，或已經取消。')
    line[:] = [job for job in line if job['id'] not in gone]
    for jid in gone:
        await settle(jid, status='failed', stage='已取消', error='已取消排隊，可以帶回設定。', archived_at=stamp())

    def give_back():
        with db() as c:
            back = {jid: failed for jid in gone if (failed := brothers.give_place_back(c, jid))}
            for jid, failed in back.items():
                after.move(c, jid, failed)
            return back
    back = await asyncio.to_thread(give_back)
    need_instead(back)
    (placed if back else bump)()
    looker.start()
    return reply({'removed': gone})


def next_in_batch(jid, reason, drawn, warned=False, stopped=False, refused=False):
    """Runs on the server, so closing or reloading the page no longer ends a batch.

    A picture that failed is counted, and the next one is drawn. A person ends it early, or a ComfyUI without the model file, because no other
    picture could be drawn either. drawn: the picture is there. A stop can come while it is checked."""
    global active
    if not batch or batch['current'] != jid:
        return
    batch['reason'] = reason or batch['reason']
    batch['done'] += drawn
    batch['warned'] += drawn and warned
    batch['failed'] += not drawn and not stopped
    if batch['left'] and not stopped and not refused:
        token, opts, prompt = following(batch)
        made = []
        try:
            reference = batch['reference'] and reference_names(token)['reference']
            made = clone_references(batch['id'], token, opts, batch['reference'])
            now = {**batch, 'current': token, 'ids': [*batch['ids'], token], 'left': batch['left'] - 1, 'seed': opts['seed']}

            def moves_on(c):
                underway.note(c, token, now)
                underway.over(c, jid)
            insert(token, prompt, reference, opts, batch=batch['group'], also=moves_on)
            batch.update(now)
            active = token
            launch(process(token, opts, reference, prompt))
            return
        except (ValueError, sqlite3.Error) as exc:
            discard(made)
            batch['reason'] = plain_error(exc)
    end_batch()


def following(batch):
    """(id, options, words) of the next picture of a batch."""
    token, opts, prompt = uuid.uuid4().hex, json.loads(batch['options']), batch['prompt']
    if batch.get('words'):  # Written while the large model was there.
        if ready := batch['words'].pop(0):
            prompt = ready.pop('prompt')
            for key in ('expand', 'vary'):
                opts.pop(key, None)
            opts.update(ready)
    # They belong to the first one. One that still has to be written falls back on `first`, and was not told yet why there are no words.
    for key in ('asked_seed', 'given', 'writing', *(('unwritten',) if 'expand' in opts else ('first', 'wants'))):
        opts.pop(key, None)
    opts['series'] = batch['id']
    # One after the other they differ by themselves. A number that is drawn by lot could come twice.
    opts['seed'] = clear_of((batch['seed'] + 1) % 2**32, opts.get('base_seeds', ())) if batch['step'] else clear_of(secrets.randbelow(2**32), {*opts.get('base_seeds', ()), batch['seed'], *(seed for _, seed in of_brothers(batch['ids'][-1]))})
    return token, opts, prompt


def end_batch(kept=None):
    """reason: why some are missing, or None. It is the last one that was told. kept: the job that has the words of the later ones in its options."""
    global batch, last_batch
    last_batch = {**{k: batch[k] for k in ('id', 'group', 'ids', 'total', 'done', 'failed', 'warned', 'reason')}, **({'reason': None} if batch['done'] == batch['total'] else {}), 'ended': stamp()}
    if kept:
        noctq_record.hand_over(batch['ids'], kept)
    noctq_record.let_go([jid for jid in batch['ids'] if jid != kept])
    batch = None


# ---------- after a crash or a forced end ----------
def plan_of(batch, opts, count):
    """What the line has to know of a batch that had begun, as in write_waiting(). opts: of its first picture that is still to be drawn, which has its words."""
    plan, asked = {'count': count, 'fixed': bool(batch['step']), 'begun': True}, json.loads(batch['options'])
    if count > 1 and asked.get('vary') and (not opts.get('vary') or any(batch.get('words', ()))):  # Of a set that he read, one in the middle may still need its words.
        plan.update(written=not opts.get('vary'), words=batch.get('words', []), asked={'prompt': batch['prompt'], 'options': {k: asked.get(k) for k in AS_ASKED}})
    return plan


def before_all(c):
    """The line goes by the time, also after the next start. So this is a time before all that wait."""
    first = c.execute("SELECT MIN(created) FROM jobs WHERE status='waiting'").fetchone()[0]
    return (datetime.datetime.fromisoformat(first) - datetime.timedelta(microseconds=1)).isoformat() if first else stamp()


def put_back(row, kept, tries=None):
    """A job that was cut off waits at the front of the line again, together with what was left of its batch. Returns it as the line knows it, or None when it lies in the trash by now."""
    jid, opts, rest = row['id'], json.loads(row['options']), kept['batch']
    noctq_comfy.clear_staged(opts.pop('staged', None) or jid)
    (INBOX / f'board-{jid}-roi.png').unlink(missing_ok=True)  # It is cut out anew.
    count = 1 + (rest['left'] if rest else 0)
    opts['line'] = plan_of(rest, opts, count) if rest else {'count': 1, 'begun': True}
    share(opts, jid, row['reference'], count)
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        if not c.execute("UPDATE jobs SET status='waiting', stage='排隊中', error=NULL, created=?, options=? WHERE id=? AND archived_at IS NULL", (before_all(c), brothers.still_under(c, jid, opts), jid)).rowcount:
            return None
        underway.again(c, jid, kept['tries'] if tries is None else tries)
    if rest:
        noctq_record.hand_over(rest['ids'], jid)
    return in_line(jid, row['prompt'], opts)


def thrown_away(ids):
    """Whether every one of these pictures lies in the trash. False when there are none."""
    return bool(ids) and all(not row or row['archived_at'] for row in map(get, ids))


def go_on(rest, jid):
    """This picture is settled, and its batch had ended with it. What was left waits at the front of the line, as one job. Returns it as the line knows it, or None when there is none."""
    global batch
    if rest['left']:
        try:
            return rest_to_line(rest, jid)
        except (ValueError, OSError, sqlite3.Error) as exc:
            rest['reason'] = plain_error(exc)
    batch = rest
    end_batch()


def rest_to_line(rest, jid):
    count, (token, opts, prompt) = rest['left'], following(rest)
    opts.pop('staged', None)
    opts['line'] = plan_of(rest, opts, count)
    reference, made = rest['reference'] and reference_names(token)['reference'], []
    share(opts, token, reference, count)

    def first(c):
        c.execute('UPDATE jobs SET created=? WHERE id=?', (before_all(c), token))
        underway.over(c, jid)
    try:
        made = clone_references(rest['id'], token, opts, rest['reference'])
        insert(token, prompt, reference, opts, waits=True, batch=rest['group'], also=first)
    except (ValueError, OSError, sqlite3.Error):
        discard(made)
        raise
    noctq_record.hand_over(rest['ids'], token)
    return in_line(token, prompt, opts)


def staged_in_use():
    """The pictures of a batch share their names in ComfyUI's input folder, so a deleted one may still have a sister at work."""
    row = active and get(active)
    return {batch['id'] if batch else None, row and (json.loads(row['options']).get('staged') or active)}


def in_batch(name):
    return bool(json.loads(batch['options']).get(name))


def batch_view():
    if not batch:
        return None
    # texts: how many the pictures after this one still need. The page counts their time.
    vary = in_batch('vary')
    texts = batch['left'] - sum(w is not None for w in batch.get('words', ())) if vary else 0
    return {**{k: batch[k] for k in ('id', 'group', 'ids', 'total', 'done', 'failed', 'warned', 'left', 'current')}, 'vary': vary, 'texts': texts, 'words': [w and words_in(w) or '' for w in batch.get('words', ())]}


def launch(work):
    """Keep a reference, because asyncio only holds a weak one."""
    task = asyncio.create_task(work)
    tasks.add(task)
    task.add_done_callback(tasks.discard)
    return task


async def recover(rows):
    """After a restart, collect images that ComfyUI finished or is still finishing. What it does not know is drawn once more, and the rest of a batch goes on."""
    global active, generation, batch
    with db() as c:
        noted = underway.read(c)
    for row in rows:
        jid = active = row['id']
        kept = noted.get(jid) or {}
        batch, again, lost = kept.get('batch'), False, False  # So the page shows the batch, and it can be stopped.
        generation = noctq_stop.Generation(jid)
        token = noctq_stop.current.set(generation)
        try:
            opts = json.loads(row['options'])
            try:
                res = await asyncio.to_thread(collect_result, jid, opts, row['reference'])
            except noctq_comfy.JobLost:
                res = None
            if not res:
                if generation.dispatched:  # ComfyUI may note the end of the job before the wait looks at the queue again.
                    raise noctq_stop.Stopped()
                noctq_stop.check()
                lost = not kept or kept['tries'] >= underway.MORE_TRIES
                if not lost:
                    if job := await asyncio.to_thread(put_back, row, {**kept, 'batch': batch}, kept['tries'] + 1):
                        line.insert(0, job)
                        batch, again = None, True
                        continue
                    if batch and await asyncio.to_thread(thrown_away, [other for other in batch['ids'] if other != jid]):
                        batch['left'] = 0  # The person has no use for any of them.
                raise noctq_comfy.ComfyError('工作台曾中斷，ComfyUI 沒有留下這張圖。請重新送出。')
            await finish(jid, res, None, opts, row['reference'])
            if not batch:
                noctq_record.let_go([jid])
            if not (INBOX / f'board-{jid}-roi.png').is_file():
                noctq_comfy.clear_staged(opts.get('staged') or jid)
            if batch:
                batch['done'] += 1
                if generation.stopping():
                    batch.update(left=0, reason='已依要求停止')
                if job := await asyncio.to_thread(go_on, batch, jid):
                    line.insert(0, job)
        except noctq_stop.Detached:
            return
        except noctq_stop.Stopped:
            if batch:
                batch['reason'] = '已依要求停止'
                end_batch()
            await settle(jid, status='failed', stage='已停止', error='已依要求停止，可以帶回設定。')
        except Exception as exc:
            reason, more = plain_error(exc), {}
            if batch:
                batch.update(failed=batch['failed'] + 1, reason=reason)
                if lost and batch['left']:  # This picture may bring the computer down, and the others like it. Drawn anew by hand, it brings them along, see redraw.instead().
                    more['options'] = {**opts, 'line': plan_of(batch, opts, 1 + batch['left'])}
                    end_batch(jid)
            await settle(jid, status='failed', stage='未完成', error=reason, **more)
            if batch and (job := await asyncio.to_thread(go_on, batch, jid)):
                line.insert(0, job)
        finally:
            if not again and not noctq_stop.closing.is_set():
                await asyncio.to_thread(drop_note, jid)
            noctq_stop.current.reset(token)
            active = generation = batch = None
            recovering.discard(jid)
            bump()
    looker.start()


def collect_result(jid, opts, reference=None):
    """Find our own finished image by the job id inside its filename. Wait if it is still running."""
    def mine():
        queue = noctq_comfy.api('/queue')
        return [r[1] for k in ('queue_running', 'queue_pending') for r in queue.get(k, [])
                if len(r) > 3 and isinstance(r[3], dict) and r[3].get('client_id') == jid]
    path = OUT / f"NoctQ_{'Ref' if reference else 'Wide'}_{jid}_00001_.png"
    until = time.monotonic() + noctq_comfy.UNREACHABLE_LIMIT
    while True:
        try:
            waiting = mine()
            break
        except (OSError, noctq_comfy.ComfyUnavailable) as exc:
            # Where nothing listens, nothing is drawn. One that is slow to answer may still have it.
            if isinstance(getattr(exc, 'reason', exc), ConnectionRefusedError) or path.is_file() or time.monotonic() >= until:
                waiting = []
                break
        noctq_stop.check()
        time.sleep(.5)
    if waiting:
        update(jid, status='running', stage='接回先前的工作', error=None)
        with LEASE.hold('recover', wait=60, uses=noctq_names.drawing(opts.get('style') or (opts.get('refine') or opts.get('extend_only')) and opts.get('wears') or None)):
            closing = False
            try:
                noctq_comfy.wait_for(waiting[0])
            except noctq_stop.Detached:
                closing = True
                raise
            finally:
                if not closing:
                    release_memory(noctq_comfy.api)
    else:
        # It ended while the workbench was away, and nobody has unloaded the models since.
        release_memory(noctq_comfy.api, wait_seconds=0)
    if not path.is_file():
        return None
    size = load(path).size
    res = {'image_path': str(path), 'image_url': view_url(path.name), 'size': size, 'render_size': size,
           'seed': opts.get('seed'), 'recovered': True}
    if opts.get('region_mask'):
        merged = path.with_name(path.name.replace('_00001_', '_00003_'))
        merged.unlink(missing_ok=True)
        plan = region_plan(INBOX / reference)
        res = composite(jid, reference, opts, {**res, **plan})
    elif opts.get('refine'):
        res['refined'] = True
    elif opts.get('extend'):
        picture, kept = stored(reference), bool(opts.get('extend_only'))
        canvas, box = extension.plan(picture.size, opts['extend'], opts['preset'])
        res['extended'] = {'box': list(box), 'kept': kept}
        if kept:
            path.with_name(path.name.replace('_00001_', '_00002_')).unlink(missing_ok=True)
            path = extension.lay_back(path, picture, canvas, box)
            res.update(image_path=str(path), image_url=view_url(path.name))
    else:
        if opts.get('backdrop'):
            res['alpha' if opts['backdrop'] == 'none' else 'tile'] = True
        # ComfyUI scales a new picture itself, but not one that is drawn from other pictures. A pattern keeps the size that it was drawn in.
        wanted = opts.get('size') or from_pictures(opts, reference) and opts.get('backdrop') != 'tile' and list(sizes.text_size(opts['preset'], opts['aspect'])[1])
        if wanted and list(size) != wanted:
            padded = path.with_name(path.name.replace('_00001_', '_00002_'))
            padded = padded if padded.is_file() else fit(path, tuple(wanted), bool(res.get('alpha')))
            res.update(image_path=str(padded), image_url=view_url(padded.name), size=wanted)
    return res


# ---------- HTTP ----------
@web.middleware
async def guard(req, handler):
    origin = phone.origin(req)
    if origin is None:
        if req.method == 'GET' and req.path == '/' and req.host == f'localhost:{CONFIG.board_port}':
            raise web.HTTPFound('http://' + ADDR + '/')
        return error(400, '僅限本機。請用 http://' + ADDR + '/ 開啟。')
    outside = req.path.startswith('/ollama/')  # Other programs, not pages. The gateway checks them itself.
    if req.method == 'POST' and not outside and (req.headers.get('Origin') != origin or req.headers.get('X-NoctQ-Board') != '1'):
        return error(403, '不接受從其他網站送來的任務。')
    if maintenance.draining and req.path != '/health':
        return error(503, '工作台正在升級，請保留草稿，稍後再送出。')
    writing = req.method == 'POST'
    if writing:
        maintenance.writes += 1
    try:
        res = await handler(req)
    except web.HTTPRequestEntityTooLarge:
        res = error(413, '送出的圖片太大，請先縮小再試。')
    except sqlite3.Error as exc:
        log.exception('History database failed')
        res = error(503, '歷史資料庫暫時無法使用，請稍後再試。（' + str(exc)[:120] + '）')
    finally:
        if writing:
            maintenance.writes -= 1
    if (away(req) and not outside and isinstance(res, web.Response) and isinstance(res.body, bytes) and len(res.body) > 2000
            and res.content_type in ('application/json', 'text/html')):
        res.body = await asyncio.to_thread(gzip.compress, res.body, 1)
        res.headers.update({'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding'})
    if req.method == 'GET' and req.path == '/api/jobs' and res.status in (200, 304):
        res.headers['X-NoctQ-Style-Fill'] = '1'
    if shared.HEADER in req.headers:  # A page of an older release does not say it, and hears nothing of it.
        res.headers[shared.HEADER] = shared.mark()
    # Pictures are private, so the browser never writes them to its own disk cache. Only those of a style may stay there, because the menu shows them every time.
    res.headers['Cache-Control'] = res.headers.get('Cache-Control', 'no-cache' if req.path.startswith('/static/') else 'no-store')
    res.headers['X-Content-Type-Options'] = 'nosniff'
    res.headers['Content-Security-Policy'] = ("default-src 'self'; style-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; "
                                              "base-uri 'none'; form-action 'self'")
    return res


async def body(req):
    """Large uploads are parsed off the event loop, so polling and progress keep moving."""
    raw = await req.read()
    data = await asyncio.to_thread(json.loads, raw)
    if not isinstance(data, dict):
        raise ValueError('object expected')
    return data


async def decode(text, what):
    if not isinstance(text, str) or len(text) > BASE64_LIMIT:
        raise ValueError(what + '超過 20 MiB。')
    try:
        data = await asyncio.to_thread(base64.b64decode, text, None, True)
    except binascii.Error:
        raise ValueError(what + '的資料不完整，請重新選圖。') from None
    if not data or len(data) > LIMIT:
        raise ValueError(what + '是空白檔案或超過 20 MiB。')
    return data


ASSETS = ('board.css', 'parts.css', 'settings.css', 'folders.css', 'wall.css', 'home.css', 'steps.css', 'versions.css', 'curtain.css', 'four.css', 'pick.css', 'simple.css', 'island.css', 'how.css', 'places.css', 'paper.css', 'asked.css', 'menu.js', 'again.js', 'folders.js', 'steps.js', 'wall.js', 'home.js', 'four.js', 'shared.js', 'chain.js', 'choose.js', 'apart.js', 'repair.js', 'plan.js', 'paper.js', 'take.js', 'howto.js', 'ways.js', 'places.js', 'form.js', 'films.js', 'change.js', 'curtain.js', 'board.js', 'versions.js', 'draft.js', 'drops.js', 'group.js', 'room.js', 'diagnose.js', 'talk.js', 'record.js', 'read.js', 'curve.js', 'asked.js', 'large.js', 'desk.js', 'models.js', 'backup.js', 'phone.js', 'words.js', 'windows.js', 'pick.js', 'island.js')
# Named here, because Windows can map an ending to something else in the registry. With the manifest a phone can put the page among its apps.
KINDS = {'icon.svg': 'image/svg+xml', 'icon-192.png': 'image/png', 'icon-512.png': 'image/png', 'icon-mask.png': 'image/png', 'app.webmanifest': 'application/manifest+json'}


def asset_tag():
    """Browsers reload CSS and JS only when a file really changed."""
    return hashlib.sha256(b''.join((WEB / n).read_bytes() for n in ASSETS if (WEB / n).is_file())).hexdigest()[:12]


@functools.cache
def page_tag():
    """What an open page is made of: its files, the models it offers and the settings it was given. It stays the same while this program runs."""
    given = {k: v for k, v in CONFIG.public().items() if k != 'build'}
    return hashlib.sha256(b'\0'.join((asset_tag().encode(), (WEB / 'index.html').read_bytes(), json.dumps(given, sort_keys=True).encode()))).hexdigest()[:12]


def render_page():
    source, own = (WEB / 'index.html').read_text(encoding='utf-8'), ''
    try:
        own = json.dumps(noctq_looks.listed())
    except OSError as exc:  # The page opens all the same, and its menu asks for them again.
        log.warning('The styles of the person cannot be seen: %s', exc)
    values = dict(CONFIG.public(), assets=asset_tag(), page=page_tag(), looks=own, contexts=json.dumps(noctq_talk.contexts()))
    values['large-models'] = json.dumps([[*row, noctq_effort.levels(row[1])] for row in json.loads(values['large-models'])], ensure_ascii=False)
    return re.sub(r'\{\{([a-z-]+)\}\}', lambda m: html.escape(values[m.group(1)], quote=True), source)


packed = {}  # The scripts and the style sheets, compressed once. {name: (the tag they were read under, data)}


def away(req):
    """A page on another device takes less, and waits less. On this computer packing would only cost time."""
    return req.host != ADDR and 'gzip' in req.headers.get('Accept-Encoding', '')


def pack(name, tag):
    if packed.get(name, ('',))[0] != tag:
        packed[name] = tag, gzip.compress((WEB / name).read_bytes(), 6)
    return packed[name][1]


async def page(req):
    name = req.match_info.get('name', 'index.html')
    if name not in ('index.html', *ASSETS, *KINDS) and name not in styles.PICTURES or not (WEB / name).is_file():
        raise web.HTTPNotFound()
    if name == 'index.html':
        return web.Response(text=await asyncio.to_thread(render_page), content_type='text/html')
    if name not in ASSETS:
        return web.FileResponse(WEB / name, headers={'Content-Type': KINDS[name]} if name in KINDS else None)
    tag = await asyncio.to_thread(asset_tag)
    # It stays in the browser only under the address that names what is in it now. A page from before an update must not keep the new file under the old address.
    kept = {'Cache-Control': 'private, max-age=31536000, immutable'} if req.query.get('v') == tag else {}
    if away(req):
        return web.Response(body=await asyncio.to_thread(pack, name, tag), content_type='text/css' if name.endswith('.css') else 'text/javascript',
                            headers={'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding', **kept})
    return web.FileResponse(WEB / name, headers=kept)


async def health(req):
    return reply({'service': 'noctq-board', 'version': 1, 'build': BUILD, 'pid': os.getpid(), 'maintenance': maintenance.key,
                  'busy': maintenance.unavailable(sys.modules[__name__]), 'active': active is not None,
                  'working': maintenance.working(sys.modules[__name__]), 'training': maintenance.training(),
                  'analyzing': bool(vision_active)})


async def samplers(req):
    """What the engine can draw with, for whoever wants to choose it by name. Empty while it is not there."""
    try:
        return reply(await asyncio.to_thread(noctq_comfy.samplers))
    except (OSError, ValueError, KeyError, TypeError, IndexError, noctq_comfy.ComfyError):
        return reply({'samplers': [], 'schedules': []})


async def options(req):
    return reply({**sizes.options(), 'styles': styles.listed()})


async def picture_room(req):
    """How many pictures one job can have, the large one included, or null when ComfyUI does not say. In a call of its own, because a ComfyUI that is away takes its time."""
    return reply({'pictures': await asyncio.to_thread(noctq_comfy.picture_room)})


async def trained_styles(req):
    """The LoRA files that ComfyUI can load, without the one for fewer steps."""
    try:
        files = await asyncio.to_thread(noctq_comfy.api, '/models/loras')
    except (noctq_comfy.ComfyError, OSError, ValueError):
        return error(503, 'ComfyUI 沒有回應，讀不到訓練過的畫風。')
    files = [f for f in files if f.endswith('.safetensors') and f != CONFIG.turbo_lora]
    return reply(await asyncio.to_thread(styles.trained_styles, files, CONFIG.comfy_output / 'loras'))


def stop_state():
    if generation is not None and active == generation.jid:
        return {'key': generation.jid, 'requested': generation.stopping(), 'problem': generation.problem}
    if vision_active and vision_state and assistant_task is not None and not assistant_task.done():
        return {'key': vision_state['started'], 'requested': bool(vision_state.get('stopping'))}
    return None


async def stop_work(req):
    """scope 'rest' lets the current image finish and drops only the images after it."""
    global yielding
    try:
        payload = await body(req)
    except (ValueError, TypeError):
        return error(400, '請指定要停止的任務。')
    current = stop_state()
    if not current or payload.get('key') != current['key']:
        return error(409, '目前任務已變更，沒有停止其他工作。')
    if payload.get('scope') == 'rest':
        if not batch:
            return error(409, '目前沒有等待中的批次圖片。')
        batch.update(total=batch['total'] - batch['left'], left=0, enough=True)
        drop_further(set_of(batch['id'], stored_options(batch['id']) or {}))
        bump()
        await asyncio.to_thread(keep_note, current['key'])
        return reply({'requested': True}, 202)
    if not current['requested']:
        if active and active == redrawing:
            yielding = active  # Nobody asked for this one, so it leaves no trace, and no other one follows.
        if generation is not None:
            generation.request()
            drop_further(set_of(current['key'], stored_options(current['key']) or {}))
            bump()
            await asyncio.to_thread(drop_note, current['key'])  # A crash before it has ended must not bring it back.
        else:
            vision_state['stopping'] = True
            assistant_task.cancel()
        bump()
    return reply({'requested': True}, 202)


def answering():
    """A question of the conversation has the card. A helper that waits behind it is not late."""
    now = LEASE.describe()
    return now['state'] == 'busy' and now['task'] == 'talk' and now['mine']


async def wait_assistant(work, seconds):
    """seconds: without the time that an answer of the conversation takes in front of it."""
    global assistant_task
    task = assistant_task = asyncio.create_task(work)
    try:
        while not task.done():
            if seconds <= 0:
                raise asyncio.TimeoutError
            begun = time.monotonic()
            await asyncio.wait({task}, timeout=min(1, seconds))
            if not task.done() and not await asyncio.to_thread(answering):
                seconds -= time.monotonic() - begun
        return await task
    except asyncio.CancelledError:
        if not vision_state or not vision_state.get('stopping'):
            raise
        raise noctq_stop.Stopped('已停止本次本機分析請求，原稿已保留。') from None
    finally:
        assistant_task = None
        if not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)


def output_changed():
    try:
        return OUT.stat().st_mtime_ns
    except OSError:
        return 0


def file_name(result):
    """The name only. A folder on the path must not match every row."""
    try:
        return re.split(r'[\\/]', json.loads(result)['image_path'])[-1]
    except (ValueError, TypeError, KeyError):
        return None


# What the page calls a step that needs no words, see kindName() in board.js.
STEP_NAME = """CASE WHEN json_valid(options) THEN CASE WHEN json_extract(options, '$.refine') THEN '放大精修' WHEN json_extract(options, '$.extend_only') THEN '延伸到 ' || json_extract(options, '$.extend')
    WHEN json_extract(options, '$.cutout_only') THEN '去背' END END"""


def read_jobs(before, query, trash=False, starred=False, folder='', held=(), also=()):
    """One page of the history or of the trash. Search runs over every row, not only the newest page.

    The history is what no folder has. folder: only this one, 'any' of them, or 'all' for every row wherever it lies, alone. The first page also brings the newest pictures of the
    folders in held, and the jobs in also wherever they are. Every page but that of the trash brings in brothers what the groups on it need besides."""
    key, side = ('archived_at', 'archived_at IS NOT NULL') if trash else ('created', 'archived_at IS NULL')
    where, values = [side, *(['starred = 1'] if starred else [])], []
    if not trash and folder != 'all':
        where.append('folder IS NULL' if not folder else 'folder IS NOT NULL' if folder == 'any' else 'folder = ?')
        values += [folder] if folder not in ('', 'any') else []
    with db() as c:
        c.create_function('file_name', 1, file_name, deterministic=True)
        c.execute('BEGIN')
        if before:
            row = c.execute(f'SELECT {key} FROM jobs WHERE id=?', (before,)).fetchone()  # It may have gone somewhere else meanwhile.
            if row and row[key]:
                where.append(f'({key}, id) < (?, ?)')
                values += [row[key], before]
        for word in query.split()[:8]:
            # A completed prompt is also found by the words the user typed, and a step without words by its name.
            fields = ['prompt', "CASE WHEN json_valid(options) THEN json_extract(options, '$.typed') END",
                      "CASE WHEN json_valid(options) THEN json_extract(options, '$.style.name') END", STEP_NAME]
            if re.search(r'[\d_.]', word):
                # Every name holds "wide" or "ref", so a plain word is not looked up there.
                fields.append('file_name(result)')
            where.append('(' + ' OR '.join(f + " LIKE ? ESCAPE '!'" for f in fields) + ')')
            values += ['%' + re.sub('([!%_])', r'!\1', word) + '%'] * len(fields)
        rows = [dict(r) for r in c.execute('SELECT * FROM jobs WHERE ' + ' AND '.join(where) + f' ORDER BY {key} DESC, id DESC LIMIT ?',
                                           (*values, PAGE + 1))]
        page, more = [state(r) for r in rows[:PAGE]], len(rows) > PAGE
        if trash:
            return {'trash': page, 'trash_more': more}
        found = {'jobs': page, 'has_more': more}
        if folder == 'all':
            return found

        def beside(shown):
            """Not in also: a page of an older release puts every row from there on its list once more with each answer."""
            others = [state(dict(c.execute('SELECT * FROM jobs WHERE id=?', (jid,)).fetchone())) for jid in brothers.missing(c, shown)]
            covers = {key: [{k: one[k] for k in ('id', 'created', 'nth', 'result') if k in one} for one in (state(dict(r)) for r in found)]
                      for key, found in family.covers(c, ((j['family'], j.get('folder')) for j in shown)).items()}
            return {**({'brothers': others} if others else {}), **({'covers': covers} if covers else {})}
        if before or query or starred or folder:
            return {**found, **beside(page), **({'groups': folders.groups_of(c, rows)} if folder else {})}
        history = read_trash_snapshot(c)
        gone = [dict(r) for r in c.execute('SELECT * FROM jobs WHERE archived_at IS NOT NULL ORDER BY archived_at DESC, id DESC LIMIT ?', (PAGE + 1,))]
        count, pictures = c.execute("SELECT COUNT(*), COUNT(CASE WHEN status='done' THEN 1 END) FROM jobs INDEXED BY jobs_places WHERE archived_at IS NULL AND folder IS NULL").fetchone()
        around = {'families': family.sizes(c), 'folders': (own := folders.listed(c, lambda r: result_file(dict(r)))), 'spread': folders.spread(c) if own else {}}
        for fid in held:
            rows = [dict(r) for r in c.execute('SELECT * FROM jobs WHERE archived_at IS NULL AND folder=? ORDER BY created DESC, id DESC LIMIT ?', (fid, PAGE + 1))]
            around.setdefault('held', {})[fid] = {'jobs': [state(r) for r in rows[:PAGE]], 'has_more': len(rows) > PAGE, 'groups': folders.groups(c, fid)}
        have = {r['id'] for r in page}
        for jid in also:
            row = c.execute('SELECT * FROM jobs WHERE id=? AND archived_at IS NULL', (jid,)).fetchone()
            if row and jid not in have:
                around.setdefault('also', []).append(state(dict(row)))
        around |= beside([*page, *(j for one in around.get('held', {}).values() for j in one['jobs']), *around.get('also', ())])
    return {**found, **around, 'count': count, 'pictures': pictures, 'trash': [state(r) for r in gone[:PAGE]], 'trash_more': len(gone) > PAGE, 'trash_count': history.count, 'trash_revision': history.revision}


TRASH = 'X-NoctQ-Trash'  # The mark of the first rows of the trash that a page has. They seldom change and can be half of an answer.


def spare_trash(found, have):
    """Leave out the first rows of the trash when the page has them already. Returns their mark. It is made of the rows themselves, because a file can go missing without a word in the history."""
    mark = hashlib.sha256(json.dumps(found['trash']).encode()).hexdigest()[:24]
    if have == mark:
        del found['trash']
    return mark


def held(req):
    """How many seconds a page lets its question for news wait."""
    try:
        seconds = float(req.headers.get('X-NoctQ-Wait', 0))
    except ValueError:
        return 0
    return min(seconds, 3) if seconds > 0 else 0


async def listing(req):
    before, query, trash = req.query.get('before', ''), req.query.get('q', '').strip()[:200], req.query.get('trash') == '1'
    starred, folder = req.query.get('starred') == '1', req.query.get('folder', '')
    # What a page shows besides the newest finished pictures: the folders that are open on it, and pictures that it came back to.
    opened, also = (list(dict.fromkeys(ID.findall(req.headers.get(f'X-NoctQ-{name}', '')))) for name in ('Folders', 'Also'))
    if before and not ID.fullmatch(before):
        return error(400, '找不到這一頁。')
    if folder and folder not in ('any', 'all') and not ID.fullmatch(folder):
        return error(400, '找不到這個資料夾。')

    def around():
        return {'active': active, 'analyzing': vision_active, 'vision': vision_state, 'stop': stop_state(), 'batch': batch_view(),
                'last_batch': last_batch, 'line': line_view(), 'line_note': line_note, 'looking': looker.view(), 'writing': noctq_writing.view(), 'redrawing': redrawing if active == redrawing else None}

    def mark(now):
        seen = json.dumps([started, changes, output_changed(), now, before, query, trash, starred, folder, opened, also], sort_keys=True)
        return f'"{hashlib.sha256(seen.encode()).hexdigest()[:24]}-{steps}"'

    # A page that already has this answer may wait here for the next change, so it shows at once.
    until = time.monotonic() + held(req)
    while req.headers.get('If-None-Match') == (tag := mark(now := around())):
        if time.monotonic() >= until or req.headers.get(shared.HEADER, shared.mark()) != shared.mark():  # Another device wrote something. The page asks for it at /api/shared.
            return web.Response(status=304, headers={'ETag': tag})
        await asyncio.sleep(.05)
    # Two parts: everything else, and the steps. A page that has everything else gets only what the running picture says of itself.
    if req.headers.get('X-NoctQ-Steps') == '1' and req.headers.get('If-None-Match', '').partition('-')[0] == tag.partition('-')[0]:
        return reply({'steps': live}, headers={'ETag': tag})
    turn = f'{started}-{placings}'
    found = await asyncio.to_thread(read_jobs, before, query, trash, starred, folder, opened, also)
    more = {TRASH: await asyncio.to_thread(spare_trash, found, req.headers[TRASH])} if TRASH in req.headers and 'trash_revision' in found else {}  # An older page does not say it and gets all of them.
    return reply({**now, **found, 'placed': turn, 'page': page_tag(), 'owned_png_purge': True}, headers={'ETag': tag, **more})


async def relatives(req):
    """Every picture of one group, newest first. The page may have loaded only some of them."""
    def read():
        with db() as c:
            return [dict(r) for r in c.execute('SELECT * FROM jobs WHERE family=? AND archived_at IS NULL ORDER BY created DESC, id DESC', (req.match_info['id'],))]
    return reply({'jobs': [state(row) for row in await asyncio.to_thread(read)]})


async def archive(req):
    try:
        b = await body(req)
        ids, hide = b.get('ids'), b.get('archive')
        if type(hide) is not bool or not isinstance(ids, list) or not ids or any(not isinstance(v, str) or not ID.fullmatch(v) for v in ids):
            return error(400, '請選擇有效的任務。')
        if len(ids) > AT_ONCE:
            return error(400, f'一次最多處理 {AT_ONCE:,} 筆，這次選了 {len(ids):,} 筆。')
    except (ValueError, TypeError):
        return error(400, '無法辨識批次操作。')

    def write():
        with db() as c:
            moved = [jid for jid in dict.fromkeys(ids) if c.execute("UPDATE jobs SET archived_at=? WHERE id=? AND status IN ('done','failed') AND (archived_at IS NULL) = ?",
                                                                    (stamp() if hide else None, jid, 1 if hide else 0)).rowcount]
            if not hide:
                brothers.settle(c, moved)
            return moved
    moved = await asyncio.to_thread(write)
    placed()
    return reply({'changed': len(moved), 'ids': moved})


async def star(req):
    """Keep pictures among the favourites, or take them out: one by its id, or several by their ids."""
    try:
        b = await body(req)
        ids, on = b.get('ids', [b.get('id')]), b.get('on')
    except (ValueError, TypeError, AttributeError):
        return error(400, '無法辨識要收藏的圖。')
    if type(on) is not bool or not isinstance(ids, list) or not ids or any(not isinstance(v, str) or not ID.fullmatch(v) for v in ids):
        return error(400, '無法辨識要收藏的圖。')

    def write():
        with db() as c:
            return sum(c.execute('UPDATE jobs SET starred=? WHERE id=?', (int(on), jid)).rowcount for jid in dict.fromkeys(ids))
    changed = await asyncio.to_thread(write)
    if not changed:
        return error(404, '找不到這張圖。')
    bump()
    return reply({'changed': changed, 'starred': on} if 'ids' in b else {'id': ids[0], 'starred': on})


async def pick(req):
    """Choose one of the pictures of a sentence, or take that back. Nothing is deleted. The one that was chosen before loses its mark.

    picked: true, false, or the time of an older choice from was in an earlier answer, which brings that one back as it was."""
    jid = req.match_info['jid']
    try:
        wish = (await body(req)).get('picked')
        when = stamp() if wish is True else None if wish is False else datetime.datetime.fromisoformat(wish).isoformat()
    except (ValueError, TypeError, AttributeError):
        return error(400, '無法辨識要選的圖。')

    def write():
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            return brothers.pick(c, jid, when)
    was = await asyncio.to_thread(write)
    if was is None:
        return error(404, '找不到這張圖。')
    bump()
    return reply({'id': jid, 'picked': when, 'was': was})


async def purge(req):
    global purges
    try:
        payload = await body(req)
        if payload.get('confirm') is not True:
            return error(400, '必須再次確認永久刪除。')
        mode, revision, ids = payload.get('mode'), payload.get('revision'), payload.get('ids')
        if mode not in ('selected', 'all') or not isinstance(revision, str) or not re.fullmatch(r'[a-f0-9]{64}', revision):
            return error(400, '清單資訊不正確，請重新整理。')
        if mode == 'selected' and (not isinstance(ids, list) or not ids or any(not isinstance(i, str) or not ID.fullmatch(i) for i in ids)):
            return error(400, '請先選取要刪除的垃圾桶記錄。')
        if mode == 'selected' and len(ids) > AT_ONCE:
            return error(400, f'一次最多刪除 {AT_ONCE:,} 筆，這次選了 {len(ids):,} 筆。')
        delete_outputs = payload.get('delete_owned_png') is True
        if delete_outputs and (active or vision_active):
            return error(409, '請等目前工作完成再永久刪除。')

        def commit_then_remove():
            files, names, gone, staged, sheets = [], set(), (), set(), ()

            def capture(conn, targets):
                nonlocal files, gone, sheets
                gone = tuple(targets)
                sheets = noctq_writing.of_jobs(conn, gone)
                after.keep_ways(conn, gone)
                for jid in gone:
                    row = conn.execute('SELECT options, result FROM jobs WHERE id=?', (jid,)).fetchone()
                    staged.add(row and json.loads(row['options']).get('staged') or jid)
                    names.update(FIG.findall(row and row['result'] or ''))
                if delete_outputs:
                    files = owned_png.collect(conn, targets)
            with db() as c:
                changed = purge_trash(c, revision, None if mode == 'all' else ids, before_delete=capture)
                noctq_writing.erase(c, sheets)
            with db() as c:
                c.execute('PRAGMA wal_checkpoint(TRUNCATE)')
            if (now := batch) and now['current'] not in gone:
                noctq_record.hand_over([jid for jid in now['ids'] if jid in gone], now['current'])  # Its later pictures still need their words.
            told = noctq_record.forget(gone)
            removed = owned_png.remove_confirmed(files, OUT, DB)
            # These stay in the folder: still in use, without a proof, or put there again by somebody. One that was gone before is not among them.
            kept = sum((OUT / name).is_file() for name in names)
            # The crop was derived for the model. The uploaded picture and mask stay, as the page promises.
            discard([INBOX / f'board-{jid}-roi.png' for jid in gone])
            for name in staged - staged_in_use():
                noctq_comfy.clear_staged(name)
            return {'changed': changed, 'removed_png': removed, 'kept_png': kept, **({} if told else {'record_left': True})}
        try:
            done = await asyncio.to_thread(commit_then_remove)
        finally:  # Nothing that was deleted for good stays in memory.
            purges += 1
            thumbs.clear()
            making.clear()
        placed()
        return reply(done)
    except TrashChanged:
        return error(409, '垃圾桶有變動，請確認更新後的清單再刪除。')
    except (ValueError, TypeError):
        return error(400, '無法辨識刪除操作。')
    except sqlite3.Error:
        log.exception('Could not purge trash records')
        return error(503, '無法刪除記錄，沒有更動原始圖片。')


async def how_drawn(req):
    """How this picture came about, see noctq_record.py. The rules that a writer got are only named. The page asks for the text of one when somebody opens it."""
    jid, number = req.match_info['jid'], req.match_info.get('text')
    if not ID.fullmatch(jid) or not await asyncio.to_thread(get, jid):
        return error(404, '找不到這張圖。')
    try:
        if number is None:
            return reply({'steps': await asyncio.to_thread(noctq_record.read, jid)})
        text = await asyncio.to_thread(noctq_record.rule, jid, int(number))
    except noctq_record.Unread:
        return error(503, '過程紀錄現在讀不到，請再試一次。')
    return error(404, '這段文字已經不在了。') if text is None else reply({'text': text})


async def how_several(req):
    """The short form of several, for the diagnosis."""
    try:
        b = await body(req)
        ids = b.get('ids')
        if not isinstance(ids, list) or not all(isinstance(i, str) and ID.fullmatch(i) for i in ids):
            raise ValueError
    except (ValueError, TypeError, AttributeError):
        return error(400, '無法辨識要查的圖。')
    try:
        found, rules = await asyncio.to_thread(noctq_record.briefs, list(dict.fromkeys(ids)), b.get('rules') is True)
    except noctq_record.Unread:
        return error(503, '過程紀錄現在讀不到，請再試一次。')
    return reply({'records': found, **({'rules': rules} if b.get('rules') is True else {})})


def reference_file(row, key='reference'):
    if not row:
        return None
    name = reference_names(row['id'])[key]
    try:
        stored = row['reference'] if key == 'reference' else json.loads(row['options']).get(key)
    except (ValueError, AttributeError):
        return None
    path = INBOX / name
    return path if stored == name and path.is_file() else None


def helper_file(row, n):
    """This job's own copy of the picture that helped as number n, from 1."""
    try:
        helpers = beside.of(json.loads(row['options'])) if row else []
    except (ValueError, AttributeError):
        return None
    name = beside.file_name(row['id'], n) if 0 < n <= len(helpers) else None
    return INBOX / name if name and helpers[n - 1]['file'] == name and (INBOX / name).is_file() else None


async def show_file(req):
    jid = req.match_info['id']
    row = await asyncio.to_thread(get, jid) if ID.fullmatch(jid) else None
    if req.path.startswith('/image/'):
        path = result_file(row)
    elif req.path.startswith('/helper/'):
        path = helper_file(row, int(req.match_info['n']))
    else:
        path = reference_file(row, key=req.path.split('/')[1])
    if not path:
        raise web.HTTPNotFound()
    if req.path.startswith('/image/') and req.query.get('clean') == '1':
        try:
            data = await asyncio.to_thread(lambda: owned_png.without_text(path.read_bytes()))
        except (OSError, ValueError):
            log.exception('Could not make a clean copy')
            return error(500, '無法產生不含提示詞的圖片，原圖沒有變更。')
        return web.Response(body=data, content_type='image/png')
    return web.FileResponse(path, headers={'Content-Type': 'image/png'})


def make_thumb(path, width):
    with Image.open(path) as im:
        image = im.convert('RGBA' if transparent(im) else 'RGB')
    image.thumbnail((width, width * 2), Image.Resampling.LANCZOS, reducing_gap=2)
    buffer = io.BytesIO()
    image.save(buffer, 'WEBP', quality=82 if width <= 640 else 90, method=2)  # A large one is looked at, not only recognised.
    return buffer.getvalue()


making = {}  # Small pictures on their way. Whoever asks for the same one meanwhile waits for it.


def small_copy(jid, which, width):
    row = get(jid) if ID.fullmatch(jid) else None
    path = result_file(row) if which == 'result' else helper_file(row, int(which[6:])) if which.startswith('helper') else reference_file(row, which)
    if not path:
        return None
    changed = path.stat().st_mtime_ns
    return path, changed, make_thumb(path, width)


def unchanged(kept):
    """Somebody may have replaced the file or taken it away. One look at the disk, and none at the history."""
    try:
        return kept[0].stat().st_mtime_ns == kept[1]
    except OSError:
        return False


async def new_thumb(key):
    before = purges
    made = await asyncio.to_thread(small_copy, *key)
    thumbs.pop(key, None)
    if made and before == purges:  # Something was deleted for good meanwhile: maybe this one, so it is not kept.
        thumbs[key] = made
        while len(thumbs) > 1 and sum(len(kept[2]) for kept in thumbs.values()) > THUMBS_MOST:
            thumbs.popitem(last=False)
    return made


def being_made(key):
    """The one task that makes this small picture. Whoever wants it meanwhile waits for the same one."""
    task = making.get(key)
    if task is None:
        task = making[key] = launch(new_thumb(key))
        task.add_done_callback(lambda _: making.pop(key, None))
    return task


HOME_PLACES, WALL_AHEAD = 8, 64  # The squares of home, see home.js, and about the pictures on the first screen of the wall on a large monitor. Only what is made ahead: the page asks for the others as before.


def first_screen():
    """The keys of the small pictures that home and then the wall ask for first: those of the newest groups, up to four of each, as cutCover() on the page shows them.
    Home asks for them 320 wide and the wall 640."""
    home, wall, groups = [], [], {}
    with db() as c:
        for row in c.execute("SELECT id, family FROM jobs WHERE archived_at IS NULL AND folder IS NULL AND status='done' ORDER BY created DESC, id DESC LIMIT ?", (PAGE,)):
            groups.setdefault(row['family'] or row['id'], row['id'])
        for n, (group, newest) in enumerate(groups.items()):
            if n >= HOME_PLACES and len(wall) >= WALL_AHEAD:
                break
            shown = [row['id'] for row in family.covers(c, [(group, None)]).get(group + '/', ())] or [newest]
            home += shown if n < HOME_PLACES else []
            wall += shown if len(wall) < WALL_AHEAD else []
    return [(jid, 'result', 320) for jid in home] + [(jid, 'result', 640) for jid in wall]


async def prepare_first_screen():
    """A start has no small pictures, and the first look at home or at the wall waited until all of them were made. Here they are made one at a time before
    that, and only while nothing draws, writes or looks at a picture. They stay in memory like all others."""
    for key in await asyncio.to_thread(first_screen):
        while not idle() or looker.busy or (videos := globals().get('videos')) and videos.busy():  # videos: only where the settings name models for them.
            await asyncio.sleep(1)
        if key not in thumbs:
            try:
                await asyncio.shield(being_made(key))
            except Exception as exc:  # One broken file. The page hears of it when it asks.
                log.warning('Could not make a small picture ahead: %s', type(exc).__name__)


async def thumb(req):
    """Small previews live in memory only. A 3 MB PNG becomes about 15 KB, and about 150 KB when it fills the screen of a phone."""
    jid, which = req.match_info['id'], req.query.get('of', 'result')
    try:
        width, n = min(2048, max(96, int(req.query.get('w', '320')))), int(req.query.get('n', '1'))
    except ValueError:
        return error(400, '縮圖寬度不正確。')
    key = (jid, f'helper{n}' if which == 'helper' else which if which in ('result', 'reference2', 'style_ref', 'style_ref2') else 'reference', width)
    kept = thumbs.get(key)
    if not kept or not unchanged(kept):
        kept = await asyncio.shield(being_made(key))
        if not kept:
            raise web.HTTPNotFound()
    if key in thumbs:
        thumbs.move_to_end(key)
    return web.Response(body=kept[2], content_type='image/webp')


async def preview(req):
    picture = previews.get(req.match_info['id'])
    if picture is None:
        return web.Response(status=204)  # The picture finished between two polls. That is not an error.
    return web.Response(body=picture, content_type='image/jpeg')


async def running_graph(req):
    """The ComfyUI graph of a job that has no PNG yet. ComfyUI keeps it until the picture is done."""
    jid = req.match_info['jid']
    try:
        graph = await asyncio.to_thread(noctq_comfy.drawing, jid) if ID.fullmatch(jid) else None
    except (OSError, ValueError, noctq_comfy.ComfyError):
        return error(503, '連不上 ComfyUI，讀不到執行中的工作流。請稍後再開。')
    return web.json_response(graph) if graph else error(404, 'ComfyUI 的佇列裡沒有這張圖，可能還沒送出，或剛剛畫完。請稍後再開。')


async def gpu_status(req):
    if req.remote != '127.0.0.1' or req.headers.get('Sec-Fetch-Site', 'same-origin') != 'same-origin':
        return error(403, '只允許本機工作台。')
    from noctq_live_status import snapshot
    return reply({**await snapshot(), 'lease': await asyncio.to_thread(LEASE.describe)})


async def release_gpu(req):
    """Unload models that were only kept for the next image. A running job is never touched.

    outside: ask the Ollama of another program to give the card back instead. talk: only the model of the conversation, whose panel was closed."""
    try:
        b = await body(req)
    except (ValueError, TypeError):
        b = {}
    if b.get('talk') is True:
        gone = await noctq_talk.let_go()
        looker.start()
        return reply({'released': gone})
    if b.get('outside') is True:
        import noctq_live_status
        gone = bool(CONFIG.other_ollama_url) and await noctq_ollama.leave(CONFIG.other_ollama_url)
        noctq_live_status.forget()
        return reply({'released': gone})
    await ahead.pause()
    await asyncio.to_thread(LEASE.cool)
    now = await asyncio.to_thread(LEASE.describe)
    await look_now()
    return reply({'lease': now})


def thinks(b, helper):
    """How much the large model shall think first, or None. A name that it does not know counts for nothing, see noctq_effort."""
    level = b.get('think')
    return level if isinstance(level, str) and level and is_large(helper) else None


async def assist(work, seconds, first_stage, late, helper=None, think=None):
    """Run one local helper model request, and always clear the busy state. A large model gets time to load, and to think."""
    global vision_active, vision_state
    vision_active = True
    vision_state = {**first_stage, 'started': stamp()}
    bump()
    try:
        with thinking(think):
            return reply(await wait_assistant(work, seconds + (240 if is_large(helper) else 0) + (noctq_effort.TIME if think else 0)))
    except noctq_stop.Stopped as exc:
        return error(409, str(exc))
    except UnidentifiedImageError:
        return error(400, '請使用可讀取的 PNG、JPG 或 WebP。')
    except json.JSONDecodeError:
        log.exception('Helper returned invalid JSON')
        return error(503, '本機模型的回覆不完整，你的提示詞沒有變更。')
    except ValueError as exc:
        return error(400, str(exc) or '這張圖或這段文字無法處理。')
    except asyncio.TimeoutError:
        return error(503, late)
    except (RuntimeError, LeaseBusy) as exc:
        return error(503, str(exc) or late)
    except Exception:
        log.exception('Helper request failed')
        return error(503, '本機模型服務沒有回應，你的提示詞沒有變更。')
    finally:
        vision_active = False
        vision_state = None
        bump()
        looker.start()


BUSY = '目前已有生圖或分析任務，請等它完成。你的文字會保留。'


async def describe(req):
    if taken():
        return error(409, BUSY)
    try:
        b = await body(req)
        upload, previous, focus = b.get('upload'), b.get('previous'), b.get('focus', '')
        original, helper = req.path == '/api/describe-original', chosen(b.get('helper'))
        if not isinstance(focus, str) or len(focus) > 300:
            return error(400, '分析重點最多 300 字。')
        if bool(upload) == bool(previous):
            return error(400, '請選一張要分析的圖。')
        if upload:
            raw = await decode(upload, '圖片')
        else:
            path = result_file(get(previous)) if isinstance(previous, str) and ID.fullmatch(previous) else None
            if not path:
                return error(404, '找不到這張成品。')
            raw = await asyncio.to_thread(path.read_bytes)
    except json.JSONDecodeError:
        return error(400, '資料格式不正確。')
    except ValueError as exc:
        return error(400, str(exc))
    if not await clear_way():
        return error(409, BUSY)

    def stage(name):
        if vision_state:
            vision_state['stage'] = name
            bump()
    return await assist(analyze_style(raw, stage, focus.strip(), bilingual=original or b.get('bilingual') is True, original=original, helper=helper),
                        520 if original else 180, {'stage': 'prepare'}, '讀圖逾時，你的提示詞沒有變更。', helper, thinks(b, helper))


async def prompt_preview(req):
    if taken():
        return error(409, BUSY)
    try:
        payload = await body(req)
    except (ValueError, TypeError):
        return error(400, '無法讀取提示詞。')
    text, style, helper = payload.get('text'), req.path == '/api/style-preview', payload.pop('helper', None)
    think = thinks({'think': payload.pop('think', None)}, helper)
    if not style and (not isinstance(text, str) or not 1 <= len(text.strip()) <= PROMPT_ASSIST_LIMIT):
        return error(400, '中英對照支援 1–500 字；原文直送仍是 4,000 字。')
    if not await clear_way():
        return error(409, BUSY)
    return await assist(suggest_style(payload, helper) if style else suggest_prompt(text, helper), 105,
                        {'stage': 'prompt', 'task': 'style' if style else 'translate'}, '本機助手逾時，原文沒有變更。', helper, think)


async def find_places(req):
    """Where the things of a request overlap. The page shows them, and the person puts them in order."""
    if taken():
        return error(409, BUSY)
    try:
        b = await body(req)
    except (ValueError, TypeError):
        return error(400, '無法讀取提示詞。')
    helper, think = chosen(b.get('helper')), thinks(b, b.get('helper'))
    if not await clear_way():
        return error(409, BUSY)

    async def find():
        with noctq_record.ordering(b.get('text')) as asked:
            found = await noctq_front.find(b.get('text'), helper)
            asked.placed(found['places'])
            return found
    return await assist(find(), 105, {'stage': 'prompt', 'task': 'places'}, '沒有找完，請再試一次。', helper, think)


async def read_helpers(b):
    """The pictures that help, as a request names them: [(what is stored of it, the picture, whether it was drawn here)]."""
    rows = []
    for about, kind, value in beside.asked(b):
        if kind == 'upload':
            rows.append((about, await decode(value, '參考圖'), False))
            continue
        row = get(value) if ID.fullmatch(value) else None
        path = result_file(row)
        if path is None:
            raise ValueError('加的那張圖還沒畫好，請等它完成。' if row and row['status'] in ('waiting', 'queued', 'running') else '加的那張圖找不到了，請重新選圖。')
        rows.append((about, await asyncio.to_thread(path.read_bytes), True))
    return rows


async def draft_pictures(b):
    """The pictures of a draft, before any job owns a copy of them. Returns functions that open them. The writer of a new picture sees none."""
    again, previous, helpers = b.get('reference_from'), b.get('previous'), await read_helpers(b)
    own = [lambda data=data, box=about.get('box'): beside.cut(load_small(data), box) for about, data, _ in helpers]
    if again:
        row = get(again) if isinstance(again, str) and ID.fullmatch(again) else None
        if not row or not row['reference']:
            raise ValueError('找不到要沿用參考圖的那筆工作。')
        old = [] if own else [lambda h=h: beside.cut(stored(h['file']), h.get('box')) for h in beside.of(json.loads(row['options']))]
        return [lambda: stored(row['reference']), *old, *own]
    if previous:
        row = get(previous) if isinstance(previous, str) and ID.fullmatch(previous) else None
        path = result_file(row)
        if path is None:
            raise ValueError('前一張還沒畫好，所以還不能先看補寫。可以直接送出，它會等前一張。' if after.expected(row) else '原成品找不到，請重新選圖。')
        large = await asyncio.to_thread(path.read_bytes)
    elif b.get('upload'):
        large = await decode(b['upload'], '底圖')
    else:
        return []
    return [lambda: load_small(large), *own]


def load_small(data):
    with Image.open(io.BytesIO(data), formats=['PNG', 'JPEG', 'WEBP']) as source:
        if source.width * source.height > sizes.MAX_PIXELS:
            raise ValueError('圖片必須是 1 億像素以下。')
        return ImageOps.exif_transpose(source)


async def write_draft(opts, prompt, sources):
    """The same writing as in a job, without the picture."""
    def work():
        uid = uuid.uuid4().hex
        try:
            with shown_text(opts['helper']) if is_large(opts.get('helper')) else image_slot(noctq_comfy.api, uses=noctq_names.helper(opts.get('helper'))):
                names = [noctq_comfy.upload(extension.png(flatten(source())), uid, n) for n, source in enumerate(sources, 1)]
                return {'text': details_for(opts, prompt, names)}
        finally:
            noctq_comfy.clear_staged(uid)
    handle = noctq_stop.Generation(uuid.uuid4().hex)
    token = noctq_stop.current.set(handle)
    try:
        return await asyncio.to_thread(work)
    except asyncio.CancelledError:
        handle.request()
        raise
    finally:
        noctq_stop.current.reset(token)


async def write_preview(req):
    """Write the details of a draft and show them. It takes the body of a job and draws nothing."""
    if taken():
        return error(409, BUSY)
    try:
        b = await body(req)
        prompt, _, fixed, opts = check_request({**b, 'expand': 'now', 'count': 1})
        if 'expand' not in opts:
            raise ValueError('這個做法不需要文字，沒有可以補寫的內容。')
        opts['more'] = b.get('more') is True
        hint = b.get('hint')
        if isinstance(hint, str) and hint.strip():
            opts['hint'] = hint.strip()
        key = None if opts.get('hint') else written_key(prompt, opts, fixed)  # A text that was written ahead does not know the hint.
        sources = await draft_pictures(b)
    except json.JSONDecodeError:
        return error(400, '資料格式不正確。')
    except ValueError as exc:
        return error(400, str(exc))
    if not await clear_way(key=key):
        return error(409, BUSY)
    take_seed(key, opts, fixed)
    return await assist(write_draft(opts, opts.get('style_details') or prompt, sources), 150 + (noctq_effort.TIME if opts.get('proof') else 0), {'stage': 'prompt', 'task': 'write'}, '補寫逾時，你的提示詞沒有變更。', opts.get('helper'), opts.get('think'))


def key_for(prompt, opts):
    return noctq_ahead.key_of(prompt, opts) if opts.get('expand') and not opts.get('style_only') else None


def written_key(prompt, opts, fixed):
    """The key of a request that is worth a wait: its words are on their way, with a seed that it can take."""
    key = key_for(prompt, opts)
    return key if ahead.suits(key, opts['seed'] if fixed else None) else None


def take_seed(key, opts, fixed):
    """The picture gets the seed that its words were written with. Nobody else gets it."""
    if not key:
        return
    seed = ahead.give(key)
    if not fixed and seed is not None:
        opts['seed'] = seed


def ahead_text(opts, prompt, number):
    """One text of a draft, as own_details() returns it. It is compared with those that are there already, while the model is there too."""
    return own_details(opts, prompt, (), number, ahead.there()) if opts.get('vary') else (details_for(opts, prompt, (), number), 0, False)


async def write_ahead(req):
    """Write the details of a draft that was not sent yet. It takes the body of a job, and only the time of an idle workbench.

    live: true, the page wants to see the words while they come. It gets them as noctq_live.py sends them, and the answer as the last line."""
    try:
        b = await body(req)
        live = b.pop('live', None) is True
        prompt, _, fixed, opts = check_request(b)
    except (ValueError, AttributeError, TypeError) as exc:
        return error(400, str(exc) or '資料格式不正確。')
    key = key_for(prompt, opts)
    if b.get('other') is True and not fixed:  # The person wants to see other words for the same sentence.
        ahead.forget(key)
    if not fixed and (seed := ahead.seed(key)) is not None:
        opts['seed'] = seed
    # An edit has a picture to look at first. The second text model of ComfyUI would push the image model out for a text that is written in seconds.
    helper = opts.get('helper')
    large = helper if is_large(helper) else None
    ours = functools.partial(noctq_ahead.card_is_ours, noctq_ollama.MODELS.get(large))
    ready = bool(key and (large or not helper) and active is None and not moving() and (ahead.running or idle() and not looker.busy and await asyncio.to_thread(ours)))
    count = min(WRITTEN_AT_ONCE, b['count']) if large and opts.get('vary') else 1

    async def write():
        done = ready and await ahead.write(key, opts['seed'], fixed, lambda seed, number: ahead_text({**opts, 'seed': seed}, prompt, number), lambda: idle() and ours(),
                                           CONFIG.keep_warm_seconds if opts.get('keep_warm') is None else opts['keep_warm'], count, large)
        if ready and not ahead.wanted:  # Newer words come first. Whoever looks at pictures would take the card from the model that writes them.
            looker.start()
        return {'ready': bool(done), **({'text': ahead.words(key), 'texts': ahead.several(count)} if done else {})}
    if live and ready:
        return await noctq_writing.ahead_live(req, ahead, key, write)
    return reply(await write())


def times_before():
    """How long the last pictures took, once after the start."""
    with db() as c:
        rows = c.execute("SELECT options, reference, result FROM jobs WHERE status='done' ORDER BY created DESC LIMIT 200").fetchall()
    for row in reversed(rows):
        try:
            noctq_steps.TIMES.learn(json.loads(row['options']), bool(row['reference']), json.loads(row['result']))
        except (ValueError, TypeError, AttributeError, KeyError):
            continue  # One damaged row must not hide the others.


def comes_between(now):
    """Who gets the card after the work of this moment and before the next picture, in a few words, or ''. Whoever it is needs other models."""
    waits, asked = now['waiting'], noctq_talk.waiting - (now['state'] == 'busy' and now['mine'] and now['task'] == 'talk')
    ours = ('image', 'vision') if vision_active else ('image',)
    own = next((n for n, t in enumerate(waits) if t['mine'] and t['task'] in ours), -1)  # This work may stand in line itself. Whoever is before it does not count.
    asked -= sum(t['mine'] and t['task'] == 'talk' for t in waits[:own + 1])
    if asked > 0:  # Some of them are not in line yet, but they will be before the picture ends.
        return '對話也在等'
    return '還有別的工作在等' if any(not t['mine'] or t['task'] not in noctq_steps.SAME_MODELS for t in waits[own + 1:]) else ''


def next_card():
    """What a new picture finds: (the card, the tasks that come before it, why it waits). Whatever this workbench does by itself makes way."""
    drawn = taken() and active
    rest = batch['left'] if drawn and batch and batch['current'] == drawn else 0
    own = get(drawn) if drawn else None
    first = [*([noctq_steps.task_of(json.loads(own['options']), bool(own['reference']), 1 + rest)] if own else []), *tasks_in_line()]
    now = LEASE.describe()
    if first or vision_active:
        many, between = sum(task['count'] for task in first), comes_between(now)
        if between:  # A question stood in line before the next picture did. Those that are left of a batch come after it too.
            first[1:1] = [noctq_steps.SOMEBODY, *(first[:1] if rest else [])]
        ours, card = now['state'] == 'busy' and now['mine'], noctq_steps.Card()
        if active or ours and now['task'] == 'image' and (CONFIG.keep_warm_seconds or noctq_steps.LOADED.warm):  # A model in ComfyUI reads. It leaves what it found, or the settings keep it.
            card = noctq_steps.LOADED.card()
        elif ours and now['task'] == 'vision':
            card = noctq_steps.Card(left=next((helper for helper, name in noctq_names.HELPERS.items() if helper in CONFIG.large and name == now['model']), ''))
        return card, first, (f'前面還有 {many} 張' if first else '等正在讀的圖或文字做完') + (between and '，' + between)
    if active:
        return noctq_steps.Card(), [], None  # A repeat that started by itself. It is stopped, and a stop empties the card.
    if noctq_talk.waiting:
        return noctq_steps.Card(), [], '等對話答完'
    if noctq_writing.busy():
        return noctq_steps.Card(), [], '等補寫寫完'
    if now['state'] == 'busy' and not (looker.busy or ahead.running):  # Whoever it is empties the card before the next one gets it.
        who = '這裡' if now['mine'] else f"「{now['environment']}」"
        return noctq_steps.Card(), [], (who + '在訓練，' + ('做完這一步就讓出來' if now['mine'] else '要等它練完') if now['task'] == 'train' else f"{who}正在用顯示卡（{now['label']}）")
    card = card_now(sure=False)
    return card, [], OUTSIDE if noctq_steps.LOADED.busy and not card.sure else None


async def plan_steps(req):
    """What a new picture would do, step by step, and which models have to be loaded for it. Nothing is started. With 'uses' the same for every task, by the models that are chosen."""
    def work():
        if isinstance(b.get('uses'), dict):
            return {'uses': noctq_steps.uses(b['uses']), 'on': card_now(sure=False).who()}
        card, jobs, why = next_card()
        until = LEASE.kept('until') if not why else None
        left = noctq_steps.CHECK if why == OUTSIDE else until and max(0, min(noctq_steps.CHECK, round(until - time.monotonic(), 1)))
        return noctq_steps.answer(b, card, jobs, why, left)
    try:
        b = await body(req)
        return reply(await asyncio.to_thread(work))
    except (ValueError, TypeError, AttributeError, KeyError) as exc:
        return error(400, str(exc) or '資料格式不正確。')


def insert(token, prompt, reference, opts, waits=False, batch=None, beside=None, instead=None, draft=None, also=None):
    """also: what else is written in the same step. draft: the sentence that this job was made from. It ends together with this, so whatever happens to the answer, it does not wait any more on another device.
    batch: the first picture of this sentence. beside: one of its pictures, which gets one more. instead: one that failed, whose place this one takes. See noctq_brothers.py."""
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        if instead:
            place = brothers.take_place(c, instead, stamp())
        else:
            place = dict(zip(('batch', 'nth'), (batch, brothers.next_place(c, batch)) if batch else brothers.beside(c, beside) if beside else ()))
        after.aim(c, opts)
        brothers.own_place(c, opts.get('previous'))  # It can be in the trash, while another picture stands at its place.
        brothers.note_under(c, opts, place.get('batch'))
        row = {'id': token, 'created': stamp(), 'prompt': prompt, 'reference': reference, 'options': json.dumps(opts, ensure_ascii=False),
               **dict(zip(('status', 'stage'), ('waiting', '排隊中') if waits else ('queued', '已送出'))), 'family': family.family_of(c, token, opts, place.get('batch')), **place}
        c.execute(f"INSERT INTO jobs({','.join(row)}) VALUES ({','.join('?' * len(row))})", (*row.values(),))
        if instead:
            after.move(c, instead, token)
        if also:
            also(c)
        rev = shared.end(c, draft) if draft else 0
    shared.tell(rev)
    (placed if instead else bump)()


def came_along(words, negative):
    """The words to avoid that belong to this one sentence. They stand in the list that goes out, and whoever takes the settings back takes them out of his own list again. See withGuests() in howto.js."""
    return [word.strip() for word in words if isinstance(word, str) and word.strip() and word.strip() in negative] if isinstance(words, list) and negative else []


def check_request(b):
    """Everything that can be refused without touching a file. Returns the clean options."""
    prompt = b.get('prompt', '')
    prompt = prompt.strip() if isinstance(prompt, str) else ''
    refining, extend, backdrop = b.get('refine') is True, b.get('extend') or None, b.get('backdrop') or None
    style, helpers = styles.checked(b.get('style')), beside.asked(b)
    given_pictures = b.get('style_pictures')
    if given_pictures is not None and (not isinstance(given_pictures, list) or len(given_pictures) > len(STYLE_FILES) or not all(isinstance(x, str) for x in given_pictures)):
        raise ValueError('一個畫風最多附兩張參考圖。')
    if extend is not None and extend not in sizes.ASPECTS:
        raise ValueError('不支援的畫面比例。')
    # These work without a word from the user.
    has_base = any(b.get(k) for k in ('upload', 'previous', 'reference_from'))
    # The user has read what the writer said about a style without words. It is no request to change something.
    look = prompt if b.get('look') is True and style and has_base else ''
    if len(look) + len(style['text'] if style else '') > 4000:
        raise ValueError('提示詞和畫風合計最多 4,000 字。')
    prompt = '' if look else prompt
    kept = b.get('kept') is True and bool(style) and has_base  # The picture is in this style already.
    style_only = bool(style) and not prompt and not kept
    extend_only = bool(extend) and not prompt and (not style or kept)
    cutout_only = backdrop == 'none' and not prompt and (not style or kept) and has_base
    if cutout_only:
        style = None  # Nothing is drawn anew.
    if refining or extend_only or cutout_only or style_only:
        prompt = prompt or (REFINE_TEXT if refining else CUTOUT_TEXT if cutout_only else ('改成' if has_base else '') + style['name'] if style_only else f'把畫面自然延伸到 {extend}。')
    if not 1 <= len(prompt) <= 4000:
        raise ValueError('提示詞需為 1–4,000 字。')
    if style and len(prompt) + len(style['text']) > 4000:
        raise ValueError('提示詞和畫風合計最多 4,000 字。')
    if style and refining:
        raise ValueError('畫風會重畫整張圖，不能和放大精修一起用。')
    typed, negative = b.get('typed'), b.get('negative')
    if typed is not None and (not isinstance(typed, str) or len(typed) > 4000):
        raise ValueError('原句最多 4,000 字。')
    if negative is not None and (not isinstance(negative, str) or len(negative) > 1000):
        raise ValueError('反向提示詞最多 1,000 字。')
    first = b.get('first')  # What stands in the box, for the first picture of a batch whose pictures each get words of their own.
    if first is not None and (not isinstance(first, str) or not 1 <= len(first := first.strip()) <= 4000 or style and len(first) + len(style['text']) > 4000):
        raise ValueError('提示詞需為 1–4,000 字，和畫風合計也是。')
    texts = noctq_writing.text_list(b['texts']) if b.get('texts') is not None else []  # The words that were read for every picture, or None for one that gets its own.
    if any(t and len(t) + len(style['text'] if style else '') > 4000 for t in texts):
        raise ValueError('提示詞需為 1–4,000 字，和畫風合計也是。')
    preset, aspect, size = b.get('preset', 'quality'), b.get('aspect') or '16:9', b.get('size') or None
    if preset not in sizes.EDIT:
        raise ValueError('不支援的畫質。')
    if not sizes.known_shape(aspect):
        raise ValueError('不支援的畫面比例。')
    if size not in (None, '1920x1080', '1280x720', '1024x1024'):
        raise ValueError('不支援的輸出尺寸。')
    seed, keep, count, helper = b.get('seed'), b.get('keep_warm'), b.get('count', 1), chosen(b.get('helper'))
    if seed is not None and (type(seed) is not int or not 0 <= seed < 2**32):
        raise ValueError('種子必須是 0–4294967295 的整數。')
    if keep is not None and (type(keep) is not int or not 0 <= keep <= 600):
        raise ValueError('保留模型的秒數必須是 0–600。')
    detail = b.get('detail') or 'usual'
    if not is_length(detail):
        raise ValueError(f'補寫字數要是 {SHORTEST} 到 {LONGEST:,} 之間的範圍，例如 800-1000。')
    follow = checker(b['follow']) if b.get('follow') else None
    wish = b.get('redraw') if b.get('redraw') in (True, 2, 'all') else None
    if type(count) is not int or not 1 <= count <= 100:
        raise ValueError('張數必須是 1–100。')
    sources = [bool(b.get(k)) for k in ('upload', 'previous', 'reference_from')]
    if sum(sources) > 1:
        raise ValueError('請只用一張底圖。')
    has_first, has_mask = any(sources), b.get('region_mask') is not None
    mends = b.get('mend') is True and (has_first or count == 1)  # Every change is looked at. A new picture only when it is one.
    if not has_first and size not in (None, '1920x1080'):
        raise ValueError('這個尺寸僅供參考圖模式使用。')
    if preset == 'localfast' and not b.get('reference_from') and (not has_mask or helpers or not has_first):
        raise ValueError('快速局部改色需要一張底圖和選區。')
    if b.get('pose') and not has_mask:
        raise ValueError('照片的姿勢要和選區一起送出。')
    if has_mask and (not has_first or size):
        raise ValueError('選區改圖需要底圖，且不能另外指定輸出尺寸。')
    if refining and (not has_first or has_mask or helpers or size or extend):
        raise ValueError('放大精修只需要一張底圖。')
    if extend and (not has_first or has_mask or helpers or size):
        raise ValueError('延伸畫面需要一張底圖，不能和選區、第二張圖或輸出尺寸一起用。')
    if backdrop not in (None, 'none', 'tile') or (backdrop == 'tile' and has_first):
        raise ValueError('無縫圖樣只支援文字生圖。')
    if backdrop and has_first and (has_mask or helpers or size or extend or refining):
        raise ValueError('去背只需要一張底圖，不能和其他改圖方式一起用。')
    helper_size = b.get('helper_size') or sizes.HELPED[0]
    if helper_size not in sizes.HELPED:
        raise ValueError('不支援的成品大小。')
    if style_only:
        writes = has_first and not extend and not backdrop and (not look or b.get('expand') == 'now')
    else:
        writes = not (refining or extend_only or (backdrop and has_first))
    expands = b.get('expand') in (True, 'now') and writes
    read = texts[:count] if expands else []
    each = b.get('vary') is True and count > 1 and b.get('expand') is True and writes
    # The eight step model has no second pass that could avoid something. Own words to avoid still reach whoever writes the details.
    # No way of editing has that pass, so there only the writer reads them.
    turbo = b.get('turbo') is True and bool(CONFIG.turbo_lora)
    first = read and read[0] or first
    given = b.get('given') if first and isinstance(b.get('given'), str) else None  # The words in the box that the first picture is drawn from. Its settings bring them back.
    first = first or (prompt if writes and not style_only and long_enough(prompt, detail) and not is_short(prompt, bool(helpers)) else None)  # See _details_for(): the others get a few more words of their own.
    negative = negative if not has_first else (negative or '').strip() or None if writes and not style_only else None
    came = came_along(b.get('negative_guests'), negative)
    return prompt, count, seed is not None, {
        'preset': preset, 'aspect': None if has_first else aspect, 'seed': secrets.randbelow(2**32) if seed is None else seed,
        'size': [int(v) for v in size.split('x')] if size and has_first else None, 'keep_warm': keep,
        'previous': b.get('previous') if has_first else None, 'negative': negative, **({'negative_guests': came} if came else {}), **({'places': places} if not has_first and (places := noctq_front.clean(b.get('places'))) else {}),
        **({'expand': True, **({'helper': helper} if helper != BUILT_IN else {}), **({'think': think} if (think := thinks(b, helper)) else {}), **({'detail': detail} if detail != 'usual' else {})} if b.get('expand') in (True, 'now') and writes else {}),
        # Sent as typed. The one who writes it out for a second picture, if the check asks for one, is the one that was chosen.
        **({**({'helper': helper} if helper != BUILT_IN else {}), **({'think': think} if (think := thinks(b, helper)) else {}), **({'detail': detail} if detail != 'usual' else {})}
           if has_first and writes and b.get('expand') not in (True, 'now') and (follow and wish and count == 1 or mends) else {}),
        **({'own_words': True} if b.get('own_words') is True and (writes or wish) else {}),
        # The writer compares its text with the request before anything is drawn. Without the field nothing of that is asked.
        **({'proof': True} if b.get('proof') is True and expands and noctq_proof.suits({'helper': helper, 'helpers': helpers or given_pictures, 'style_only': style_only, 'backdrop': backdrop}, has_first) else {}),
        # Every picture of an edit shows the same change, each from another wording of it. With a style alone each one gets another description of how things look in it.
        **({'vary': True, **({'given': given} if given else {}), **({'wants': wants.strip()} if style_only and isinstance(wants := b.get('wants'), str) and wants.strip() else {})} if each else {}),
        **({'first': first} if first and (each or read and read[0]) else {}), **({'texts': read[1:]} if any(read[1:]) else {}),
        **({'writing': b['writing']} if expands and isinstance(b.get('writing'), str) and ID.fullmatch(b['writing']) else {}), **{k: b[k] for k in ('sheet', 'version', 'copy_of') if isinstance(b.get(k), str) and ID.fullmatch(b[k])}, **({'style_details': look} if look else {}),
        **({'refine': True} if refining else {}), **({'extend': extend, 'extend_only': extend_only} if extend else {}),
        **({'turbo': True} if turbo else {'fine': True} if b.get('fine') is True else {}), **({} if refining else sizes.picked(b)), **({'backdrop': backdrop} if backdrop else {}), **({'cutout_only': True} if cutout_only else {}),
        **({'after': b['after'], **({'plain': True} if b.get('plain') is True else {})} if has_first and isinstance(b.get('after'), str) and ID.fullmatch(b['after']) else {}),
        **({'follow': follow} if follow else {}), **({'redraw': wish} if follow and wish and count == 1 else {}), **({'mend': True} if mends else {}), **({'style': style} if style else {}), **({'gaps': True} if style and b.get('style_gaps') is True and noctq_gaps.names(style['text']) else {}), **({'style_only': True} if style_only else {}), **({'kept': True} if kept and style else {}),
        **({'helper_size': helper_size} if has_first else {}),  # It goes again when nothing helps, see store_references().
        'typed': typed if typed and typed.strip() != prompt else None, 'region_mask': None, 'reference2': None}


def checker(name):
    """The model that compares a picture with the request. A larger model in Ollama does not do this."""
    if name not in followed.HELPERS:
        raise ValueError('不支援用這個模型看圖核對。')
    return chosen(name)


async def compare(req):
    """Look at an older picture, or look again. New pictures still go first."""
    try:
        b = await body(req)
        jid, helper = b.get('id'), checker(b.get('helper') or BUILT_IN)
    except (ValueError, TypeError) as exc:
        return error(400, str(exc) or '無法辨識要核對的圖。')
    row = get(jid) if isinstance(jid, str) and ID.fullmatch(jid) else None
    if not result_file(row) or row['archived_at']:
        return error(404, '找不到這張成品。')
    if not followed.wanted(row['prompt'], stored_options(jid) or {}):
        return error(400, '這張圖沒有可以核對的文字要求。')
    looker.add(jid, helper, asked=True)
    await look_now()
    return reply({'looking': looker.view()}, 202)


async def draw_again(req):
    """One more picture for an older request: /api/redraw puts weight on what it missed, or draws one anew that the check warns about. /api/again only takes a new seed.

    instead: true draws one that failed anew at its place. One that is finished meanwhile keeps its place, and gets a brother."""
    missing = req.path == '/api/redraw'
    try:
        b = await body(req)
        jid, instead = b.get('id'), b.get('instead') is True
        mends, proofs = (b[k] if isinstance(b.get(k), bool) else None for k in ('mend', 'proof'))
    except (ValueError, TypeError, AttributeError):
        return error(400, '無法辨識要再畫的圖。')
    row = get(jid) if isinstance(jid, str) and ID.fullmatch(jid) else None
    if instead and row and jid in recovering:  # ComfyUI may have finished it while the workbench was closed. Then nothing has to be drawn.
        while jid in recovering and row['status'] == 'failed':
            await asyncio.sleep(.1)
            row = get(jid) or row
        if row['status'] != 'failed':
            return reply(state(row), 202)
    needed = instead and any(job.get('needs') == jid for job in line)  # Taken out of the line, but a change still waits for it.
    if not row or row['archived_at'] and not needed or (not result_file(row) if missing else row['status'] not in ('done', 'failed')):
        return error(404, '找不到這張成品。')
    points = missed_in(row) if missing else None
    if missing and not points and ((json.loads(row['result']).get('checks') or {}).get('level') != 'warn'):  # With a warning about the pixels only, there are no points, and the seed is new.
        return error(400, '這張圖沒有要修正的地方。')
    waits = bool((stored_options(jid) or {}).get('needs')) or not await free_now()
    token = uuid.uuid4().hex if waits else reserve()
    try:
        await repeat(row, token, points, waits, instead and row['status'] == 'failed', mends=mends, proofs=proofs)
    except (ValueError, KeyError) as exc:
        return error(400, str(exc)[:300])
    return reply(state(get(token)), 202)


def stored_options(jid):
    row = get(jid) if isinstance(jid, str) and ID.fullmatch(jid) else None
    try:
        return json.loads(row['options']) if row else None
    except ValueError:
        return None


def separate_seed(opts, fixed):
    """Change the seed when the base picture came from the same one. Remember what the user asked for."""
    seed = clear_of(opts['seed'], opts.get('base_seeds', ()))
    if seed != opts['seed']:
        opts.update({'asked_seed': opts.get('asked_seed', opts['seed'])} if fixed else {}, seed=seed)  # It can move twice, when the base picture came later.


def check_shape(name, opts):
    """Refuse a size that cannot work now, not after the job waited for the graphics card."""
    if opts.get('extend') or opts.get('refine'):
        with Image.open(INBOX / name) as base:
            extension.plan(base.size, opts['extend'], opts['preset']) if opts.get('extend') else sizes.refine_size(base.size)


def note_worn(b, opts, previous):
    """Remember the style of the base picture for a job without one. plain: the person took the style off."""
    if previous and not opts.get('style'):
        opts['wears'] = None if b.get('plain') is True else worn(previous)


def store_helpers(helpers, token, opts, made):
    """Write the job's own copies of the pictures that help. Returns notes for the person. helpers come from read_helpers()."""
    notes, kept = [], []
    for n, (about, data, drawn) in enumerate(helpers, 1):
        name = beside.file_name(token, n)
        made.append(INBOX / name)
        notes += encode_reference(data, INBOX / name, own=drawn)
        kept.append({'file': name, **about})
    if kept:
        opts['helpers'] = kept
    return notes


def seeds_of(helpers):
    """No picture starts from the noise of one that it is drawn from."""
    return {seed for about, data, _ in helpers for seed in (*embedded(data), *ancestors(stored_options, about.get('job')))}


async def store_references(b, token, opts, made):
    """Write this job's own copies. Every created file is listed in made, so a failure leaves nothing."""
    name = await store_pictures(b, token, opts, made)
    if (name or opts.get('needs')) and beside.of(opts):
        # An older release knows one of them, by this name. Without a large picture it would take it for one.
        opts['reference2'] = beside.file_name(token, 1)
    else:
        opts.pop('helper_size', None)
    return name


async def store_pictures(b, token, opts, made):
    again, previous, helpers = b.get('reference_from'), b.get('previous'), await read_helpers(b)
    names = reference_names(token)
    if again:
        row = get(again) if isinstance(again, str) and ID.fullmatch(again) else None
        if not row or not row['reference']:
            raise ValueError('找不到要沿用參考圖的那筆工作。')
        old = json.loads(row['options'])
        kept = ('region_mask', 'region_feather', 'region_exact', 'pose', 'notes', 'previous', 'copy_of', 'under', *(() if helpers else ('reference2', 'helpers')))
        opts.update({k: old.get(k) for k in kept if old.get(k)})
        opts['base_seeds'] = sorted({*(old['base_seeds'] if 'base_seeds' in old else ancestors(stored_options, old.get('previous'))), *seeds_of(helpers)})
        opts['base_key'] = row['family'] or row['id']
        note_worn(b, opts, old.get('previous'))
        made += await asyncio.to_thread(clone_references, again, token, opts, row['reference'])
        notes = await asyncio.to_thread(store_helpers, helpers, token, opts, made)
        if notes:
            opts['notes'] = list(dict.fromkeys([*opts.get('notes', ()), *notes]))
        if opts['region_mask'] and opts['size']:
            raise ValueError('選區改圖不能另外指定輸出尺寸。')
        if any(opts.get(k) for k in ('extend', 'refine', 'backdrop')) and (opts['region_mask'] or beside.of(opts)):
            raise ValueError('延伸畫面、去背與放大精修不能和選區或第二張圖一起用。')
        await asyncio.to_thread(check_shape, names['reference'], opts)
        if opts['preset'] == 'localfast' and (not opts['region_mask'] or beside.of(opts)):
            raise ValueError('快速局部改色需要一張底圖和選區。')
        return names['reference']
    if b.get('upload'):
        source = await decode(b['upload'], '底圖')
        opts['base_key'] = family.key_of(source)
    elif previous:
        path = result_file(get(previous)) if isinstance(previous, str) and ID.fullmatch(previous) else None
        if path is None:
            if not still_drawn(previous):
                raise ValueError('原成品找不到，請重新選圖。')
            if b.get('region_mask') is not None or b.get('pose'):
                raise ValueError('前一張畫好之後才能圈選。')
            opts.update(needs=previous, base_seeds=sorted(seeds_of(helpers)))
            note_worn(b, opts, previous)
            if notes := await asyncio.to_thread(store_helpers, helpers, token, opts, made):
                opts['notes'] = list(dict.fromkeys(notes))
            return None  # take_base() does the rest.
        source = await asyncio.to_thread(path.read_bytes)
    else:
        await store_new(b, token, opts, made, helpers)
        return None
    opts['base_seeds'] = sorted({*embedded(source), *seeds_of(helpers), *ancestors(stored_options, previous)})
    note_worn(b, opts, previous)
    mask, figure = b.get('region_mask'), await decode(b['pose'], '姿勢圖') if b.get('pose') else None

    def write():
        notes, base = [], INBOX / names['reference']
        try:
            if mask is not None:
                validate_mask_source(source)
        except UnidentifiedImageError:
            raise ValueError('無法讀取參考圖。請用 PNG、JPG 或 WebP。') from None
        made.append(base)
        # Only the part around a selection goes to the model, so the rest can stay as large as it is.
        notes += encode_reference(source, base, sizes.STAGE_EDGE if mask is None else sizes.REGION_EDGE, own=not b.get('upload'))
        check_shape(base.name, opts)
        if mask is not None:
            opts['region_mask'] = names['region_mask']
            made.append(INBOX / names['region_mask'])
            validate_region_upload(mask, base, INBOX / names['region_mask'])
            with Image.open(INBOX / names['region_mask']) as stored:
                opts['region_feather'] = pick_feather(stored)
        if figure:
            opts['pose'] = names['pose']
            made.append(INBOX / names['pose'])
            store_figure(figure, base, INBOX / names['pose'])
        notes += store_helpers(helpers, token, opts, made)
        if notes:
            opts['notes'] = list(dict.fromkeys(notes))
    await asyncio.to_thread(write)
    return names['reference']


async def store_new(b, token, opts, made, helpers):
    """The pictures that a new one is drawn from: those that help, and the ones that go with a style. A style has them only when the
    picture has its own background, and its words do the rest."""
    given, notes = b.get('style_pictures') if opts.get('style') else None, []
    if given and opts.get('backdrop'):
        notes.append('透明背景和無縫圖樣只用畫風的文字，沒有附上畫風的參考圖。')
        given = None
    names, seeds = reference_names(token), seeds_of(helpers)
    sources = [await decode(text, '畫風的參考圖') for text in given or ()]

    def write():
        nonlocal notes
        notes += store_helpers(helpers, token, opts, made)
        for key, source in zip(STYLE_FILES, sources):
            made.append(INBOX / names[key])
            notes += encode_reference(source, INBOX / names[key])
            opts[key] = names[key]
            seeds.update(embedded(source))
        if (helpers or sources) and (opts.get('negative') or '').strip():
            notes.append('附上畫風參考圖時，模型不讀排除的內容。' if not helpers else '從別的圖畫新圖時，模型不讀排除的內容。')
        if notes:
            opts['notes'] = list(dict.fromkeys(notes))
    await asyncio.to_thread(write)
    if seeds:
        opts['base_seeds'] = sorted(seeds)


def still_drawn(jid):
    """Whether a change can wait for this picture. One that started by itself and already makes way will never be there."""
    row = get(jid) if isinstance(jid, str) and ID.fullmatch(jid) else None
    return after.expected(row) and jid != yielding


async def add(req):
    global active, redrawing
    token, made = uuid.uuid4().hex, []
    try:
        b = await body(req)
        prompt, count, fixed, opts = check_request(b)
        draft = shared.end_of(b)
        if not OUT.is_dir():
            return error(503, f'找不到 ComfyUI 的輸出資料夾：{OUT}。請檢查設定檔的 comfy_dir 或 comfy_output。')
        key = written_key(prompt, opts, fixed)
        needs = still_drawn(b.get('previous'))
        if needs and b['previous'] == redrawing:
            redrawing = None  # Somebody wants it now, so nothing pushes it away any more.
        waits = needs or not await free_now(key)
        take_seed(key, opts, fixed)
        if not waits:
            active = token
            bump()
        reference = await store_references(b, token, opts, made)
        await asyncio.to_thread(room_for, bool(reference or opts.get('needs')) + len(beside.of(opts)) + sum(bool(opts.get(key)) for key in STYLE_FILES))
        if opts['region_mask'] and isinstance(b.get('region_exact'), bool):
            opts['region_exact'] = b['region_exact']
        separate_seed(opts, fixed)
        share(opts, token, reference, count)
        if waits:
            opts['line'] = {'count': count, 'fixed': fixed}
        await asyncio.to_thread(insert, token, prompt, reference, opts, waits, token if count > 1 else None, draft=draft)
        made = []
        if opts.get('after') and not waits:  # The picture became ready on the way.
            await build_on(token, prompt, opts, fixed)
            await settle(token, options=json.dumps(opts, ensure_ascii=False))
        # Answer before the first await inside process() can change the row.
        answer = reply(state(get(token)), 202)
        hold_words(token, opts, prompt, [opts.get('first'), *opts.get('texts', ())])
        if waits:
            join_line(token, prompt, opts)
            hold_words(token, opts, prompt, (version_of({'version': opts.get('writing')}) or {}).get('texts', ()))  # If it goes on, see hold_for_line().
        else:
            begin(token, prompt, reference, opts, count, fixed)
        return answer
    except Exception as exc:
        discard(made)
        if active == token:
            active = None
            bump()
            looker.start()
        if isinstance(exc, (json.JSONDecodeError, AttributeError, TypeError)):
            return error(400, '資料格式不正確。')
        if isinstance(exc, ValueError):
            return error(400, str(exc)[:500])
        if isinstance(exc, (web.HTTPException, sqlite3.Error)):
            raise
        log.exception('Could not store the job')
        return error(500, '無法保存本機任務：' + str(exc)[:200])


def store_figure(data, base, dest):
    """Keep the figure of a pose. It has the size of the base picture, so both are cut in the same place."""
    with Image.open(base) as picture:
        size = picture.size
    try:
        with Image.open(io.BytesIO(data), formats=['PNG']) as image:
            if image.size != size:
                raise ValueError('姿勢圖和底圖的大小不同，請重新選照片。')
            image = image.convert('RGB')
    except (UnidentifiedImageError, Image.DecompressionBombError):
        raise ValueError('無法讀取姿勢圖，請重新選照片。') from None
    with dest.open('xb') as f:
        image.save(f, 'PNG', compress_level=3)


async def pose_from_photo(req):
    """The area to change, the figure and the words for the pose of a photo. It draws nothing."""
    if not posing.ready():
        return error(404, '還沒有設定姿勢模型。請在 noctq.local.json 填入 pose_model 與 pose_control。')
    if taken():
        return error(409, BUSY)
    try:
        b = await body(req)
        previous = b.get('previous')
        if b.get('upload'):
            source = await decode(b['upload'], '底圖')
        else:
            path = result_file(get(previous)) if isinstance(previous, str) and ID.fullmatch(previous) else None
            if not path:
                return error(400, '請先選底圖。')
            source = await asyncio.to_thread(path.read_bytes)
        photo = await decode(b.get('photo'), '照片')
        picked = await decode(b['region_mask'], '選區') if b.get('region_mask') else None
    except (ValueError, TypeError) as exc:
        return error(400, str(exc) or '無法讀取圖片。')
    if not await clear_way():
        return error(409, BUSY)

    def prepare():
        validate_mask_source(source)
        with tempfile.TemporaryDirectory(dir=INBOX) as folder:
            pictures = []
            for n, data in enumerate((source, photo)):
                encode_reference(data, pathlib.Path(folder) / f'{n}.png', sizes.REGION_EDGE, own=not n)
                with Image.open(pathlib.Path(folder) / f'{n}.png') as image:
                    pictures.append(image.convert('RGB'))
        pictures[1].thumbnail((1536, 1536), Image.Resampling.LANCZOS)
        mask = Image.open(io.BytesIO(picked), formats=['PNG']).convert('L').point([0] * 128 + [255] * 128) if picked else None
        if mask and mask.size != pictures[0].size:
            raise ValueError('選區和底圖的大小不同，請重新圈選。')
        return *pictures, mask

    async def work():
        return await posing.from_photo(*await asyncio.to_thread(prepare), told=b.get('told') is True)
    return await assist(work(), 180, {'stage': 'analyze'}, '讀取姿勢逾時，你的提示詞沒有變更。')


async def show_region_mask(req):
    """The mask of a region job, or the figure that its person followed."""
    if (req.remote != '127.0.0.1' or req.headers.get('Sec-Fetch-Site') != 'same-origin'
            or req.headers.get('Origin') not in (None, phone.origin(req))):
        return error(403, '僅允許本機工作台同源請求。')
    jid = req.match_info['jid']
    job = get(jid) if ID.fullmatch(jid) else None
    if (not job or job.get('archived_at') or job.get('status') not in ('done', 'failed')
            or job.get('reference') != 'board-' + jid + '.png' or (job.get('status') == 'done' and not result_file(job))):
        return error(404, '找不到可用的遮罩。')
    try:
        key = 'pose' if req.path.endswith('/pose') else 'region_mask'
        name = reference_names(jid)[key]
        if json.loads(job['options']).get(key) != name:
            return error(404, '找不到可用的遮罩。')
        path = (INBOX / name).resolve(strict=True)
        if path.parent != INBOX.resolve(strict=True) or not path.is_file():
            return error(404, '找不到可用的遮罩。')
        return web.FileResponse(path, headers={'Content-Type': 'image/png'})
    except (ValueError, OSError, TypeError, KeyError):
        return error(404, '找不到可用的遮罩。')


_roi_installed = False


def create_app():
    global _roi_installed
    if not _roi_installed:
        from noctq_large_region import enable_large_regions
        enable_large_regions(sys.modules[__name__])
        _roi_installed = True
    INBOX.mkdir(parents=True, exist_ok=True)
    interrupted = boot()
    app = web.Application(client_max_size=16 * BASE64_LIMIT, middlewares=[guard])  # Several pictures can help at once, each as large as the first.
    app.cleanup_ctx.append(lambda app: maintenance.install(app, sys.modules[__name__]))

    async def put_together():
        if await asyncio.to_thread(family.gather_added, db, INBOX, noctq_stop.closing.is_set):
            bump()

    async def lifetime(app):
        if interrupted or line:
            launch(resume(interrupted))
        launch(put_together())
        launch(asyncio.to_thread(times_before))
        launch(asyncio.to_thread(shared.tidy, db))
        launch(asyncio.to_thread(noctq_record.tidy, all_jobs))
        preparing = launch(prepare_first_screen())
        yield
        preparing.cancel()
        await looker.pause(8)
        await ahead.pause(8)
        # Let go of a running job instead of waiting for it. The next start collects the image.
        noctq_stop.closing.set()
        if tasks:
            await asyncio.wait(set(tasks), timeout=15)
        await asyncio.to_thread(LEASE.cool)
        await asyncio.to_thread(noctq_record.close)
    app.cleanup_ctx.append(lifetime)
    app.add_routes([
        web.get('/', page), web.get('/static/{name}', page), web.get('/health', health), web.get('/api/options', options), web.get('/api/samplers', samplers), web.get('/api/picture-room', picture_room), web.get('/api/trained-styles', trained_styles),
        web.get('/api/jobs', listing), web.post('/api/jobs', add), web.get('/api/families/{id}', relatives), web.post('/api/stop', stop_work), web.post('/api/compare', compare),
        web.post('/api/redraw', draw_again), web.post('/api/again', draw_again), web.post('/api/unqueue', leave_line),
        web.get('/api/gpu-status', gpu_status), web.post('/api/gpu-release', release_gpu),
        web.post('/api/describe-original', describe), web.post('/api/describe', describe), web.post('/api/pose', pose_from_photo),
        web.post('/api/places', find_places), web.post('/api/prompt-preview', prompt_preview), web.post('/api/style-preview', prompt_preview), web.post('/api/write-preview', write_preview), web.post('/api/write-ahead', write_ahead), web.post('/api/steps', plan_steps),
        web.post('/api/archive', archive), web.post('/api/star', star), web.post('/api/jobs/{jid}/pick', pick), web.post('/api/jobs/{jid}/skip', skip_failed), web.post('/api/trash/purge', purge),
        web.get('/reference/{id}', show_file), web.get('/reference2/{id}', show_file), web.get('/helper/{id}/{n:[0-9]{1,3}}', show_file), *(web.get(f'/{key}/{{id}}', show_file) for key in STYLE_FILES), web.get('/image/{id}', show_file),
        web.get('/api/thumb/{id}', thumb), web.get('/api/preview/{id}', preview), web.get('/api/jobs/{jid}/mask', show_region_mask), web.get('/api/jobs/{jid}/pose', show_region_mask),
        web.get('/api/jobs/{jid}/graph', running_graph), web.get('/api/jobs/{jid}/record', how_drawn), web.get('/api/jobs/{jid}/record/text/{text:[0-9]{1,12}}', how_drawn), web.post('/api/records', how_several), *noctq_gateway.routes])
    mount_replay(app, sys.modules[__name__], CONFIG.comfy_input)
    mount_pick(app, sys.modules[__name__])
    mount_style_form(app, sys.modules[__name__])
    mount_training(app, sys.modules[__name__])
    mount_backup(app, sys.modules[__name__])
    mount_autobackup(app, sys.modules[__name__])
    mount_phone(app, sys.modules[__name__])
    mount_start_with(app, sys.modules[__name__])
    mount_video(app, sys.modules[__name__])
    noctq_talk.mount_talk(app, sys.modules[__name__])
    noctq_writing.mount_writing(app, sys.modules[__name__])
    noctq_looks.mount_looks(app, sys.modules[__name__])
    folders.mount_folders(app, sys.modules[__name__])
    shared.mount_shared(app, sys.modules[__name__])
    return app


def main():
    logging.basicConfig(level=logging.WARNING, format='%(asctime)s %(levelname)s %(name)s: %(message)s')
    # Take the port first. A second copy must fail here, before it can touch the running copy's history.
    try:
        listener = socket.create_server(('127.0.0.1', CONFIG.board_port))
    except OSError:
        raise SystemExit(f'連接埠 {CONFIG.board_port} 已被使用。工作台可能已經開著：http://{ADDR}/') from None
    web.run_app(create_app(), sock=listener, print=announce_ready)


if __name__ == '__main__':
    main()
