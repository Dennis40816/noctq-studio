"""Short videos with sound from one picture and one sentence, made by MiniMax H3 in ComfyUI.

The page is /video. It is there only while video_models in the settings file names the files of the model.
A video has two steps. First the language model of the workbench looks at the picture and writes the long description
that H3 was trained on, second by second (see noctq_story.py). The person sees it, may change it, and then the video is made. The lively way leaves the first step out.

H3 itself never answers with words, so it cannot say that it refuses. Only the first step can, and then the page shows what came back.
Everything of a video lies in its own folder: videos/<id>/about.json, first.png and video.mp4.
A video can go on: the new one gets the parts before it as parts/0.mp4, 1.mp4... and "before" tells how each was made. video.mp4 is all of them in one.
A video may have to end with a picture. That one and the poses stay in about.json. The silent dummy.mp4 can be drawn again from them.
"""
import asyncio
import base64
import contextlib
import hashlib
import html
import io
import json
import logging
import os
import random
import re
import shutil
import threading
import time
import uuid
from collections import OrderedDict

from aiohttp import ClientError, ClientSession, web
from PIL import Image, ImageOps

import noctq_act
import noctq_basalt
import noctq_comfy
import noctq_dummy
import noctq_helper
import noctq_louder
import noctq_names
import noctq_reel
import noctq_stop
import noctq_story
from noctq_comfy import node
from noctq_config import CONFIG, ROOT
from noctq_gpu import IMAGE_WAIT, LEASE, OUTSIDE, RELEASE_WAIT, Away, Busy, GpuAdmissionError, image_slot, keep_warm, release_memory, require_idle, standing_by
from noctq_lease import LANGUAGE, queued_as
from noctq_reference import flatten

log = logging.getLogger('noctq-board')
WEB = ROOT / 'board_ui'
FILES = ('video.css', 'video.js', 'video_pose.js', 'video_dummy.js')
NEEDED = ('unet', 'clip', 'vae', 'sound')
LIMIT = 3600  # seconds for one video
RATE = 24  # pictures a second, as the model was trained
USES = {'model': 'MiniMax H3 · ComfyUI', 'use': '做影片'}
BUSY = ('writing', 'line', 'drawing')
GONE = 'deleted'  # An empty file in the folder of a video that was deleted while somebody still had its film open.
CUT = '工作台中途重新啟動，這支沒有做完。請再做一次。'
BACK = '接回先前的工作'
OWN = ('peak', 'back', 'before', 'asked', 'part', 'pid')  # What the page has no use for.
# The sides have to be divisible by 32. pixels: about so many, in the shape of the picture. show: what is left after the cut.
# draft: the small video that a large one begins with. With the same seed the large one moves the same way.
SIZES = {'draft': {'pixels': 1344 * 768}, 'fast': {'pixels': 864 * 480}, 'tall': {'size': (800, 1216), 'show': (800, 1200)}, 'large': {'pixels': 1344 * 768}}
SECONDS = (5, 10)
MANY = 3  # videos of one press
WAYS = ('told', 'lively')
KEEP = 120  # seconds that the models stay for the next video, unless somebody else asks for the card
PATIENCE = 60  # Seconds to try again when the card cannot be had for another reason than in patiently().
AWAY = 'ComfyUI 沒有回應，連上後會自動接著做'
PARTS = ('integrated_multimodal_description', 'overall_soundscape', 'non_diegetic_music')
FIRST = 'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.'
BOTH = 'How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot {shot}) aligns with the {at}-second mark of the target video.'
LAST = 'How the reference pictures align with the target video — <Picture 1> (from [Shot {shot}]) aligns with the {at}-second mark of the target video.'


# ---------- words ----------
def parts(text):
    """The three parts, or None when one is missing: then the model answered something else, for example that it will not."""
    text = re.sub(r'^```\w*|```$', '', text.strip(), flags=re.M)
    found = re.split(r'^\W*(' + '|'.join(PARTS) + r')\W*?:\s*', text, flags=re.M)
    got = {found[n]: ' '.join(found[n + 1].split()) for n in range(1, len(found) - 1, 2)}
    return got if all(got.get(p) for p in PARTS) else None


def joined(got):
    """The parts as the person reads and changes them."""
    said = got[PARTS[0]]
    said = said if said.startswith('[Shot 1]') else '[Shot 1] ' + said
    return '\n\n'.join([f'{PARTS[0]}: {said}', *(f'{p}: {got[p]}' for p in PARTS[1:])])


def alone(item):
    """The own sentence, for a video without a description. The movement of the camera that was chosen comes after it."""
    return ' '.join(filter(None, [item['words'], noctq_story.aim(item.get('camera'), ending=bool(item.get('ending')))['en']]))


def sent(item):
    """Exactly what H3 reads. The line about the pictures belongs to the long description only."""
    text, first = item['text'].strip(), item['picture'] and not item.get('before')
    if not (first or item.get('ending')) or not parts(text):
        return text
    line = FIRST
    if item.get('ending'):
        shot = max([1, *map(int, re.findall(r'\[Shot (\d+)\]', text))])
        line = (BOTH if first else LAST).format(shot=shot, at=f"{item['seconds'] + (noctq_reel.OVER / RATE if item.get('before') else 0):.2f}")
    return f'{line}\n\n{text}'


# What is said about one part of a video that goes on. Everything else is the same for all of them.
PART = ('words', 'text', 'plan', 'way', 'seconds', 'reader', 'seed', 'poses', 'ending', 'camera')


def each(item):
    """The item as it is for each of its parts, the first one first."""
    steps = item.get('before', [])
    bare = {k: v for k, v in item.items() if k not in PART}
    return [{**bare, **step, 'before': steps[:n]} for n, step in enumerate(steps)] + [item]


# ---------- the video ----------
def length(seconds):
    """The model counts in 17 pictures and 5 more."""
    count = max(5, round(seconds * RATE))
    return count + (5 - count % 17) % 17


def measures(size, picture=None):
    """((width, height) that is drawn, (width, height) that is kept). picture: the size of the first one."""
    wish = SIZES[size]
    if 'size' in wish:
        return wish['size'], wish['show']
    ratio = picture[0] / picture[1] if picture else 2 / 3
    ratio = min(max(ratio, 1 / 2.4), 2.4)
    width = max(256, round((wish['pixels'] * ratio) ** .5 / 32) * 32)
    drawn = width, max(256, round(width / ratio / 32) * 32)
    if size == 'draft':
        drawn = tuple(half(drawn))
    return drawn, drawn


def half(size):
    return [max(256, round(side / 64) * 32) for side in size]


def in_two(item):
    """A large video is made small first and then grows. That took 207 seconds in place of 479, and looked the same."""
    return bool(item['size'] in ('tall', 'large') and CONFIG.video_models.get('grow') and CONFIG.video_models.get('lora'))


def control_model():
    """Only the optional patch in the video model folder opens the editor."""
    home = CONFIG.video_dir or CONFIG.comfy_dir / 'models'
    found = sorted((home / 'model_patches').glob('*controlnet_union_2.0*.safetensors'))
    name = CONFIG.video_models.get('control')
    return next((p.name for p in found if p.is_file() and (not name or p.name == name)), '')


def counted(item):
    """How many pictures are drawn. A part that goes on begins with the end of the one before."""
    return length(item['seconds']) + (noctq_reel.OVER - 5 if item.get('before') else 0)


def starts(item):
    """With which picture of the whole every part begins, and how many pictures there are."""
    at = [0]
    for n, piece in enumerate(each(item)):
        at.append(at[-1] + counted(piece) - (noctq_reel.OVER if n else 0))
    return at


def graph(item, images=(), control=None, past=(), ends=()):
    """The workflow of ComfyUI for this video. images: the first picture in the input folder, in every size that is drawn. past: the end of the part before in the same way. ends: the picture with which the video ends."""
    models = CONFIG.video_models
    (width, height), show, two = item['drawn'], item['shown'], in_two(item)
    small = half(item['drawn']) if two else item['drawn']
    fast = bool(models.get('lora'))
    model = ['lora', 0] if fast else ['unet', 0]

    def beginning(size, number):
        first = {**({'first_frame': [f'image{number}', 0]} if images else {}), **({'last_frame': [f'end{number}', 0]} if ends else {})}
        return node('MiniMaxH3ImageToVideo', clip=['clip', 0], vae=['vae', 0], prompt=sent(item), width=size[0], height=size[1], length=counted(item), **first)
    made = {
        'unet': node('UNETLoader', unet_name=models['unet'], weight_dtype='default'),
        'clip': node('CLIPLoader', clip_name=models['clip_free'] if item['reader'] == 'free' else models['clip'], type='minimax', device='default'),
        'vae': node('VAELoader', vae_name=models['vae']),
        'sound': node('VAELoader', vae_name=models['sound']),
        'start': beginning(small, 0),
        'noise': node('RandomNoise', noise_seed=item['seed']),
        'guide': node('BasicGuider', model=model, conditioning=['start', 0]),
        'way': node('KSamplerSelect', sampler_name='res_multistep'),
        'steps': node('BasicScheduler', model=model, scheduler='simple', steps=8 if fast else 20, denoise=1),
        'draw': node('SamplerCustomAdvanced', noise=['noise', 0], guider=['guide', 0], sampler=['way', 0], sigmas=['steps', 0], latent_image=['start', 1]),
        'frames': node('VAEDecode', samples=['draw', 0], vae=['vae', 0]),
        'heard': node('VAEDecodeAudio', samples=['draw', 0], vae=['sound', 0]),
        'video': node('CreateVideo', images=['frames', 0], fps=RATE, audio=['heard', 0]),
        'save': node('SaveVideo', video=['video', 0], filename_prefix='noctq-video-' + item['id'], format='auto', codec='auto'),
    }
    for number, image in enumerate(images):
        made[f'image{number}'] = node('LoadImage', image=image)
    for number, image in enumerate(ends):
        made[f'end{number}'] = node('LoadImage', image=image)
    if fast:
        made['lora'] = node('LoraLoaderModelOnly', model=['unet', 0], lora_name=models['lora'], strength_model=1)
    if control:
        made.update({
            'patch': node('ModelPatchLoader', name=control_model()),
            'move': node('LoadVideo', file=control),
            'moves': node('GetVideoComponents', video=['move', 0]),
            'held': node('MiniMaxH3FunControlNetApply', model=model, model_patch=['patch', 0], vae=['vae', 0],
                         strength=1.0 if item['picture'] else .7, start_percent=0, end_percent=1, control_video=['moves', 0])})
        made['guide']['inputs']['model'] = made['steps']['inputs']['model'] = ['held', 0]
    if two:  # The sound stays that of the first pass.
        made.update({
            'grow': node('LatentUpscaleModelLoader', model_name=models['grow']),
            'start2': beginning(item['drawn'], 1),
            'grown': node('MiniMaxH3LatentUpscaleWithModel', model=['grow', 0], samples=['draw', 0], width=width, height=height),
            'guide2': node('BasicGuider', model=model, conditioning=['start2', 0]),
            'steps2': node('ManualSigmas', sigmas='0.6316, 0.3158, 0.0'),
            'noise2': node('RandomNoise', noise_seed=item['seed'] + 1),
            'draw2': node('SamplerCustomAdvanced', noise=['noise2', 0], guider=['guide2', 0], sampler=['way', 0], sigmas=['steps2', 0], latent_image=['grown', 0])})
        made['frames']['inputs']['samples'] = ['draw2', 0]
    for number, (name, begin, guide) in enumerate(zip(past, ('start', 'start2'), ('guide', 'guide2'))):  # H3 goes on from these pictures and this sound.
        made.update({
            f'past{number}': node('LoadVideo', file=name), f'pasts{number}': node('GetVideoComponents', video=[f'past{number}', 0]),
            f'goes{number}': node('MiniMaxH3AddGuide', positive=[begin, 0], latent=[begin, 1], vae=['vae', 0], audio_vae=['sound', 0], image=[f'pasts{number}', 0], audio=[f'pasts{number}', 1], frame_idx=0)})
        made[guide]['inputs']['conditioning'] = [f'goes{number}', 0]
    if tuple(show) != (width, height):  # What is too much goes away evenly.
        made['cut'] = node('ImageCrop', image=['frames', 0], width=show[0], height=show[1], x=(width - show[0]) // 2, y=(height - show[1]) // 2)
        made['video']['inputs']['images'] = ['cut', 0]
    return made


def files(outputs):
    """The videos that the last node wrote. ComfyUI has given this list several names."""
    return [row for rows in (outputs.get('save') or {}).values() if isinstance(rows, list) for row in rows if isinstance(row, dict) and str(row.get('filename', '')).endswith('.mp4')]


def where(row):
    return CONFIG.comfy_output / row.get('subfolder', '') / row['filename']


def newer(film, item):
    """Whether this file was written since the item, or its part, began to be drawn."""
    try:
        return film.stat().st_mtime >= (item.get('began') or 0)
    except OSError:
        return False


def clear(folder):
    """Delete a video that is off the list. True when nothing is left. Without the mark no folder is touched: a film that lost its note may be the only one there is."""
    if not (folder / GONE).is_file():
        return True
    for path in sorted(folder.rglob('*'), key=lambda path: -len(path.parts)):
        if path != folder / GONE:
            with contextlib.suppress(OSError):  # Somebody plays it.
                path.rmdir() if path.is_dir() else path.unlink()
    if any(path.name != GONE for path in folder.iterdir()):
        return False
    shutil.rmtree(folder, ignore_errors=True)
    return True


def settle(film, target):
    """Move a finished film. It may come from another disk, so it gets its name when it is there."""
    fresh = target.with_name('new.mp4')
    shutil.move(film, fresh)
    fresh.replace(target)


def reader(name):
    """The language model that writes: the one of the page, or a large one of Basalt when it chose none."""
    if name:
        return noctq_helper.chosen(name)
    return next((helper for helper, tag in CONFIG.large.items() if tag in noctq_basalt.MODELS), noctq_helper.BUILT_IN)


class Videos:
    def __init__(self, board):
        self.board, self.folder = board, CONFIG.data_dir / 'videos'
        self.items, self.tasks, self.handles, self.clearing = {}, {}, {}, set()
        self.after = None  # The last picture that ComfyUI drew when a video left its models there.
        self.turn = asyncio.Lock()  # One after another, in the order in which they were asked for.
        self.behind = set()  # The videos that stand in that line.
        self.gate = asyncio.Lock()  # Where they wait for ComfyUI, in their order.
        self.pen = threading.Lock()  # The page and the thread that draws both write notes.
        self.waiting, self.cut, self.over = [], set(), False  # What goes on after a restart, and of these the videos that ComfyUI may still draw. over: the workbench closes.
        self.load()

    def load(self, restored=False):
        for about in self.folder.glob('*/about.json'):
            if (about.parent / GONE).is_file():
                continue
            if restored and about.parent.name in self.items:
                continue  # A live task still owns this video.
            try:
                item = json.loads(about.read_text('utf-8'))
                if restored:
                    if item['state'] == 'done' and item['id'] == about.parent.name:
                        self.items.setdefault(item['id'], item)
                    continue
                self.items[item['id']] = item
            except (OSError, ValueError, KeyError, TypeError) as exc:
                log.warning('A video cannot be read: %s', exc)
                continue
            if item['state'] in BUSY and not self.made(item) and not self.goes_on(item):
                self.say(item, state=item.pop('back', 'failed'), error=CUT)
        first = {}  # Versions of one wish are shown together. Those from before that was so are found by the wish.
        for item in sorted(self.items.values(), key=lambda item: item['at']):
            item.setdefault('family', first.setdefault((item.get('before') or [item])[0]['words'], item['id']))

    def made(self, item):
        """The workbench ended before it could note that this video is finished. The film only gets its name when it is whole."""
        if item['state'] != 'drawing' or not newer(self.place(item) / 'video.mp4', item):
            return False
        self.say(item, state='done', note='', which='', **({'lasts': round(starts(item)[-1] / RATE, 1)} if item.get('before') else {}))
        return True

    def goes_on(self, item):
        """Whether the work that a restart cut off is done after all, see resume(). What only waited always is. What had begun gets one more try, because it may have brought everything down."""
        asked, state = item.get('asked'), item['state']
        if not asked or state == 'drawing' and asked['work'] not in ('film', 'draw') or state == 'writing' and asked.get('tried'):
            return False
        if state == 'writing':
            asked['tried'] = True
        elif state == 'drawing':
            self.cut.add(item['id'])
        item.update(note=BACK if state == 'drawing' else '', step=0, steps=0)
        self.waiting.append(item)
        return True

    def resume(self):
        """After a start: first the video that ComfyUI may still draw, then the others in their old order."""
        rows, self.waiting = sorted(self.waiting, key=lambda item: (item['id'] not in self.cut, item['asked']['at'])), []
        for item in rows:
            self.start(item)
        for mark in self.folder.glob('*/' + GONE):
            self.clear_later(mark.parent)

    async def delete(self, item):
        """Off the list at once. Windows keeps a film that somebody plays, so its folder gets a mark and goes as soon as it can. Returns whether it is gone."""
        place = self.place(item)
        with contextlib.suppress(FileNotFoundError):
            await asyncio.to_thread((place / GONE).touch)
        with self.pen:  # No note is written after this one.
            self.items.pop(item['id'], None)
        gone = await asyncio.to_thread(clear, place)
        if not gone:
            self.clear_later(place)
        return gone

    def clear_later(self, folder):
        async def run():
            while not await asyncio.to_thread(clear, folder):
                await asyncio.sleep(5)
        task = asyncio.create_task(run())
        self.clearing.add(task)
        task.add_done_callback(self.clearing.discard)

    def busy(self):
        """Whether a restart would cut something off. What only waits for ComfyUI, and what stands behind that, goes on after it."""
        return any(not task.done() and jid not in self.behind and self.handles.get(jid) not in standing_by for jid, task in self.tasks.items())

    def place(self, item):
        return self.folder / item['id']

    def say(self, item, **news):
        """Tell the page, and keep what must be there after a restart. The work does not end because the note has to wait."""
        item.update(news)
        if set(news) - {'step', 'steps', 'note'}:
            try:
                self.write_down(item)
            except OSError as exc:
                if not isinstance(exc, PermissionError) and item['state'] != 'done':
                    raise
                threading.Thread(target=self.write_later, args=(item,), daemon=True, name='NoctQ note of a video').start()

    def write_down(self, item, later=False):
        with self.pen:
            if later and self.items.get(item['id']) is not item:
                return  # It was deleted.
            place = self.place(item)
            place.mkdir(parents=True, exist_ok=True)
            fresh = place / f'about.{uuid.uuid4().hex[:8]}.new'
            try:
                fresh.write_text(re.sub('[\ud800-\udfff]', '\ufffd', json.dumps(item, ensure_ascii=False, separators=(',', ':'))), 'utf-8')  # An older version cannot send half an emoji.
                os.replace(fresh, place / 'about.json')
            except OSError:
                with contextlib.suppress(OSError):
                    fresh.unlink()
                raise

    def write_later(self, item):
        """A virus scanner or the backup reads the note at this moment, and Windows does not let it be replaced. What is written then is the newest."""
        wait = .05
        while True:
            time.sleep(wait)
            try:
                return self.write_down(item, True)
            except OSError:
                wait = min(2, wait * 1.5)

    def start(self, item, work=None, say=''):
        """The work runs beside the page. Whatever goes wrong is told in the item. work: write, revise (what say asks for), film or draw. None goes on with what was asked for before a restart."""
        if work:
            self.cut.discard(item['id'])
            item['asked'] = {'work': work, 'say': say, 'at': time.time()}
        asked = item['asked']
        work = self.draw if item['id'] in self.cut else {'write': self.write, 'revise': lambda item: self.revise(item, asked['say']), 'film': self.film, 'draw': self.draw}[asked['work']]

        async def run():
            handle = self.handles[item['id']] = noctq_stop.Generation(item['id'])
            noctq_stop.current.set(handle)
            try:
                for left in range(PATIENCE, -1, -1):
                    try:
                        await self.patiently(item, lambda: work(item))
                        break
                    except GpuAdmissionError:
                        if not left:
                            raise
                        self.say(item, state='line', note='')
                        await asyncio.sleep(1)
            except (asyncio.CancelledError, noctq_stop.Stopped):
                if not self.over and not noctq_stop.closing.is_set():
                    if item['id'] in self.cut:  # It was stopped before anybody could ask ComfyUI about it.
                        self.cut.discard(item['id'])
                        threading.Thread(target=noctq_comfy.clear_staged, args=(item['id'],), daemon=True).start()
                    self.say(item, state=item.pop('back', 'stopped'), note='')
            except noctq_stop.Detached:
                pass  # The next start goes on with it, see goes_on().
            except Exception as exc:
                self.say(item, state=item.pop('back', 'failed'), error=self.board.plain_error(exc), note='')
            finally:
                self.handles.pop(item['id'], None)
        self.tasks[item['id']] = asyncio.create_task(run())

    def hindered(self, item):
        """In a thread: why this has to wait for ComfyUI, or None. A video that it may still draw since before a restart only needs an answer. Where nothing listens, nothing is drawn."""
        cut = item['id'] in self.cut
        try:
            require_idle(noctq_comfy.api)
        except Busy:
            now = LEASE.describe()
            if cut or now['state'] == 'busy' and now['mine'] and now['task'] not in ('train', *LANGUAGE):
                return None  # Our own work, so it stands in the line of the card like everybody else.
            return '' if self.cut or self.board.recovering else OUTSIDE  # '': it still draws something of ours from before the restart.
        except Away as exc:
            return None if cut and exc.nobody else AWAY
        except noctq_comfy.ComfyUnavailable:
            return AWAY
        except (OSError, ValueError, RuntimeError):
            pass  # The work itself says what is wrong.
        return None

    async def wait(self, item):
        """Until ComfyUI is there and free, and the page shows why. The work was not begun, so a stop ends it at once and a restart costs nothing."""
        handle, cut, told = noctq_stop.current.get(), item['id'] in self.cut, None

        async def hindered():
            nonlocal told
            why = await asyncio.to_thread(self.hindered, item)
            if why is not None and why != told:
                told = why
                self.say(item, **({} if cut else {'state': 'line'}), note=why)  # The note on the disk goes on saying that ComfyUI may have it.
            return why is not None
        standing_by.add(handle)
        try:
            if await hindered():
                async with contextlib.nullcontext() if cut else self.gate:
                    while await hindered():
                        await asyncio.sleep(.5)
                self.say(item, note=BACK if cut else '')
        finally:
            standing_by.discard(handle)

    async def patiently(self, item, work):
        """Like a picture, a video waits as long as ComfyUI is away or at work for somebody else."""
        while True:
            try:
                return await work()
            except (Busy, Away):
                await self.wait(item)

    async def write(self, item):
        self.say(item, state='writing', error='', note='', miss='', fresh=[], began=time.time())
        onward, ending = bool(item.get('before')), item.get('ending')
        await asyncio.to_thread(self.mend, item)
        picture = self.place(item) / ('last.png' if onward else 'first.png') if onward or item['picture'] else None
        png = await asyncio.to_thread(noctq_helper.smaller, picture, 1) if picture else None
        wish = f"The wish: {item['words']}\nThe video lasts {item['seconds']:g} seconds."
        if onward:
            wish = 'The video until now: ' + ' Then: '.join(step['text'] or step['words'] for step in item['before']) + '\n' + wish
        if item.get('poses'):
            size = half(item['drawn']) if in_two(item) else item['drawn']
            png = await asyncio.to_thread(noctq_dummy.sheet, item['poses'], item['seconds'], size, picture)
            wish += '\nDescribe the person performing the timed movement on the sheet. The coloured skeleton, lines and dummy are not visible objects in the scene.'
        if ending:
            png = await asyncio.to_thread(beside, png, base64.b64decode(ending))
        began = time.monotonic()
        for more in ({}, {'seed': noctq_helper.SEED + 1}):
            said, whole = await noctq_helper.ask(noctq_story.system(item['seconds'], bool(picture), onward, bool(ending), bool(item.get('poses')), item.get('camera', '')), wish, helper=reader(item['helper']), png=png, tokens=3000, keep=1, **more)
            plan = noctq_story.read(said, item['seconds'], item['words'], item.get('camera', ''), bool(ending)) if whole else None
            if plan or not noctq_story.spoiled(said):
                break
        got = None if plan or not whole else parts(said)
        item.pop('plan', None)
        self.say(item, state='written' if plan or got else 'odd', **({'plan': plan} if plan else {}), text=noctq_story.told(plan) if plan else joined(got) if got else said, wrote=round(time.monotonic() - began))

    async def revise(self, item, say=''):
        """The helper changes the lines that one sentence asks for, and writes the English of those that the person wrote. Without an answer that fits, everything stays."""
        self.say(item, state='writing', back='written', error='', note='', miss='', fresh=[], began=time.time())
        plan, camera, ending = item['plan'], item.get('camera', ''), bool(item.get('ending'))
        said, whole = await noctq_helper.ask(noctq_story.change(item['seconds'], ending, camera, plan.get('who', '')), noctq_story.question(plan, item['words'], say), helper=reader(item['helper']), tokens=3000, keep=1)
        after, fresh = (None, []) if not whole else noctq_story.merged(plan, said, item['seconds'], camera, ending) if say else noctq_story.english(plan, said, noctq_story.waiting(plan))
        item.pop('back', None)
        if 'camera' in fresh and after['camera'] != noctq_story.aim(camera, after.get('who', ''), ending):  # The helper wrote another line than the one that was chosen.
            item.pop('camera', None)
        news = {'plan': after, 'text': noctq_story.told(after), 'fresh': fresh} if fresh else {'miss': said.strip()[:600]}
        self.say(item, state='written', **news)

    async def film(self, item):
        """The missing English first, then the video, and beside it as many more with other seeds as the person asked for."""
        if item.get('plan') and noctq_story.waiting(item['plan']):
            await self.revise(item)
            self.say(item, text=noctq_story.told(item['plan']), miss='', fresh=[])  # What is still missing goes as the person wrote it. H3 reads Chinese too.
        more, item['many'] = item.get('many', 1) - 1, 1
        for _ in range(more):
            other = await asyncio.to_thread(self.copy, item, seed=random.randrange(2 ** 32))
            self.items[other['id']] = other
            self.start(other, 'draw')
        await self.draw(item)

    def copy(self, old, **news):
        """The same video in a place of its own. In another size every part is made again. Otherwise only the last one is."""
        item = {**old, 'id': uuid.uuid4().hex, 'at': time.time(), 'state': 'line', 'error': '', 'note': '', 'miss': '', 'fresh': [], 'step': 0, 'steps': 0, **news}
        for name in ('took', 'peak', 'lasts', 'back', 'which', 'asked', 'part', 'pid'):
            item.pop(name, None)
        home, there, same = self.place(item), self.place(old), item['size'] == old['size']
        home.mkdir(parents=True, exist_ok=True)
        for name in (['first.png'] if item['picture'] else []) + (['last.png'] if item.get('before') else []):
            if (there / name).is_file():
                shutil.copyfile(there / name, home / name)
        if item.get('before'):
            parts = [path for number, path in self.parts(old).items() if number < len(item['before'])] if same else []
            for path in parts:
                (home / 'parts').mkdir(exist_ok=True)
                shutil.copyfile(path, home / 'parts' / path.name)
            if not (home / 'last.png').is_file() or same and not parts:  # A backup keeps only the whole film. See mend().
                film = next(there.glob('whole-*.mp4'), there / 'video.mp4')
                if film.is_file():
                    shutil.copyfile(film, home / (film.name if film.name.startswith('whole-') else f"whole-{old['size']}.mp4"))
        return item

    async def draw(self, item):
        if item['id'] not in self.cut:
            self.say(item, state='line', error='', note='', step=0, steps=0)
        self.behind.add(item['id'])
        try:
            async with self.turn:
                self.behind.discard(item['id'])
                noctq_stop.check()
                if item['id'] in self.cut:
                    await self.wait(item)
                watch = asyncio.create_task(self.watch(item))
                try:
                    await self.patiently(item, lambda: asyncio.to_thread(self.make, item))  # It keeps its turn, so the order stays.
                finally:
                    watch.cancel()
        finally:
            self.behind.discard(item['id'])
        self.say(item, state='done', note='')

    def parts(self, item):
        """The parts that are there, by their numbers."""
        return {int(path.stem): path for path in (self.place(item) / 'parts').glob('[0-9]*.mp4')}

    def mend(self, item, parts=False):
        """In a thread. This version was made from a video that has only its whole film, see copy(). The picture between the parts, and for the drawing the parts before the last one, are cut out of that film."""
        home, count = self.place(item), len(item.get('before', []))
        film = next(home.glob('whole-*.mp4'), None)
        if not film:
            return
        try:
            begins = starts(item)[count]
            if not (home / 'last.png').is_file():
                noctq_reel.last(film, home / 'last.png', begins)
            if parts and film.stem == 'whole-' + item['size'] and not any(n < count for n in self.parts(item)):
                (home / 'parts').mkdir(exist_ok=True)
                noctq_reel.before(film, home / 'parts' / f'{count - 1}.mp4', begins, RATE)
        except Exception as exc:  # Then the parts are drawn again.
            log.warning('The earlier parts of a video cannot be cut out: %s', exc)
        if parts:
            film.unlink(missing_ok=True)

    def go_on(self, old, item):
        """The new item gets the video before it: its parts, or the whole when it has none, and its last picture."""
        home, there, last = self.place(item), self.parts(old), len(old.get('before', []))
        (home / 'parts').mkdir(parents=True, exist_ok=True)
        for number, path in there.items() if last in there else [(last, self.place(old) / 'video.mp4')]:
            shutil.copyfile(path, home / 'parts' / f'{number}.mp4')
        noctq_reel.last(self.place(old) / 'video.mp4', home / 'last.png')
        if item['picture']:
            shutil.copyfile(self.place(old) / 'first.png', home / 'first.png')

    def make(self, item):
        """In a thread. One part after another, and each goes on from the one before. What is there already is not made again."""
        every, took, peak = each(item), 0, 0
        if len(every) == 1:
            row, took, peak = self.collect(item, 0) or self.part(item, None)
            settle(row, self.place(item) / 'video.mp4')
        else:
            home = self.place(item) / 'parts'
            home.mkdir(parents=True, exist_ok=True)
            self.mend(item, parts=True)
            begin = max((n for n in self.parts(item) if n < len(every) - 1), default=-1) + 1
            for number, piece in list(enumerate(every))[begin:]:
                self.say(item, which=f'第 {number + 1} 段，共 {len(every)} 段' if begin < len(every) - 1 else '')
                if item['id'] in self.cut and newer(home / f'{number}.mp4', item):
                    self.cut.discard(item['id'])  # Only the join was missing.
                    continue
                row, seconds, peak = self.collect(item, number) or self.part(piece, home / f'{number - 1}.mp4' if number else None, item, number)
                settle(row, home / f'{number}.mp4')
                took += seconds
            there = self.parts(item)
            count = noctq_reel.join([there[n] for n in sorted(there)], self.place(item) / 'video.new.mp4', RATE)
            (self.place(item) / 'video.new.mp4').replace(self.place(item) / 'video.mp4')
            self.say(item, which='', lasts=round(count / RATE, 1))
        noctq_louder.louder(self.place(item) / 'video.mp4')
        self.say(item, took=round(took), peak=peak)

    def collect(self, item, number):
        """In a thread, after a restart: the part that ComfyUI still draws or has finished, as part() returns it. None when it has to be drawn."""
        if item['id'] not in self.cut:
            return None
        later = False
        try:
            if item.get('part') != number:  # That one was finished, and nothing was sent since.
                return None
            with LEASE.hold('recover', wait=IMAGE_WAIT, check=noctq_stop.check, uses=USES):
                try:
                    found = self.left(item)
                except noctq_stop.Detached:
                    raise
                except BaseException:
                    release_memory(noctq_comfy.api)
                    raise
                release_memory(noctq_comfy.api, wait_seconds=RELEASE_WAIT if found else 0)
        except Away:
            later = True  # It is asked again, see patiently().
            raise
        finally:
            if not later and not noctq_stop.closing.is_set():
                self.cut.discard(item['id'])
                noctq_comfy.clear_staged(item['id'])
        if not found:
            if item['asked'].get('tried'):
                raise ValueError(CUT)
            item['asked']['tried'] = True
        return found

    def left(self, item):
        """(file, seconds, peak) of the graph that was sent before the restart. None when ComfyUI was started again too and no whole film is there."""
        pid, peak = item.get('pid'), 0
        try:
            queue = noctq_comfy.api('/queue')
            if not pid:  # The workbench ended before it could note the number.
                pid = next((row[1] for key in ('queue_running', 'queue_pending') for row in queue.get(key, []) if len(row) > 3 and row[3].get('client_id') == item['id']), '')
        except (OSError, ValueError, noctq_comfy.ComfyUnavailable) as exc:
            if isinstance(getattr(exc, 'reason', exc), ConnectionRefusedError):
                pid = ''  # Nothing listens there, so nothing is drawn any more.
            elif not pid:
                raise Away(str(exc)) from None
        path = None
        if pid:
            try:
                record, peak = noctq_comfy.wait_for(pid, limit=LIMIT)
                status = record.get('status') or {}
                if not status.get('completed'):
                    noctq_stop.check(noctq_comfy.api, pid)
                    raise noctq_comfy.explain_status(status)
                path = next((where(row) for row in files(record.get('outputs') or {})), None)
            except noctq_comfy.JobLost:
                pass
            except noctq_comfy.Unreachable as exc:
                raise Away(str(exc)) from None
        if not path or not path.is_file():
            path = max((film for film in CONFIG.comfy_output.glob(f"noctq-video-{item['id']}_*.mp4") if newer(film, item) and noctq_reel.whole(film)), key=lambda film: film.stat().st_mtime, default=None)
        return (path, max(0, path.stat().st_mtime - item['began']), peak) if path else None

    def part(self, item, before, owner=None, number=0):
        """The models of pictures and of videos have no room beside each other, so whatever else is loaded goes first. Returns (file, seconds, peak). owner: the video on the page when this is one part of it, with this number."""
        owner = owner or item
        kept = keep_warm.set(lambda: KEEP)
        try:
            control = None
            if item.get('poses') and control_model():
                control = self.place(item) / 'dummy.mp4'
                small = half(item['drawn']) if in_two(item) else item['drawn']
                noctq_dummy.film(item['poses'], control, tuple(small), counted(item), RATE, noctq_reel.OVER if before else 0)
                noctq_stop.check()
            with image_slot(noctq_comfy.api, 'image', USES) as (held, _):
                if not held.warm or self.after != (noctq_comfy._drawn,):
                    release_memory(noctq_comfy.api)
                self.after = None
                self.say(owner, state='drawing', note='', began=time.time(), part=number, pid='')
                images, past, ends, sizes = [], [], [], ([half(item['drawn'])] if in_two(item) else []) + [item['drawn']]
                if control:
                    control = noctq_comfy.upload(control.read_bytes(), item['id'], 9, 'mp4')
                if before:
                    for number, size in enumerate(sizes):
                        file = self.place(item) / 'end.mp4'
                        noctq_reel.end(before, file, tuple(size), item['drawn'], RATE)
                        past.append(noctq_comfy.upload(file.read_bytes(), item['id'], 10 + number, 'mp4'))
                        file.unlink()
                elif item['picture']:
                    with Image.open(self.place(item) / 'first.png') as first:
                        images = [noctq_comfy.upload(fitted(first, size), item['id'], number + 1) for number, size in enumerate(sizes)]
                if item.get('ending'):
                    with Image.open(io.BytesIO(base64.b64decode(item['ending']))) as last:
                        ends = [noctq_comfy.upload(fitted(last, size), item['id'], number + 12) for number, size in enumerate(sizes)]
                record, seconds, peak, _ = noctq_comfy.finished(graph(item, images, control, past, ends), files, limit=LIMIT, sent=lambda pid: self.say(owner, pid=pid))
                self.after = (noctq_comfy._drawn,)
            return where(files(record['outputs'])[0]), seconds, peak
        finally:
            keep_warm.reset(kept)
            if not noctq_stop.closing.is_set():  # Else ComfyUI may still have to read them, see collect().
                noctq_comfy.clear_staged(item['id'])

    async def watch(self, item):
        """How far it is. The video never depends on this."""
        async with ClientSession() as session:
            while True:
                try:
                    async with session.ws_connect(CONFIG.comfy_ws + '/ws?clientId=' + item['id']) as ws:
                        async for message in ws:
                            if isinstance(message.data, str):
                                self.heard(item, json.loads(message.data))
                except (ClientError, OSError, ValueError, asyncio.TimeoutError):
                    pass
                await asyncio.sleep(1)

    def heard(self, item, said):
        kind, data = said.get('type'), said.get('data') or {}
        if kind == 'progress' and data.get('node') in ('draw', 'draw2'):
            self.say(item, step=data['value'], steps=data['max'], note='放大後補細節' if data['node'] == 'draw2' else '')
        elif kind == 'executing' and data.get('node'):
            note = {'draw': '', 'draw2': '放大後補細節', 'grown': '正在放大', 'frames': '正在轉成畫面', 'heard': '正在做聲音', 'video': '正在存成影片', 'save': '正在存成影片'}
            self.say(item, note=note.get(data['node'], '正在載入模型、讀圖片和描述'))

    def shown(self, item):
        every, begins = each(item), starts(item)[:-1]
        return {**{k: v for k, v in item.items() if k not in OWN}, 'ending': bool(item.get('ending')), 'sent': sent(item) if item['text'] else '',
                'before': [{'words': piece['words'], 'at': round(start / RATE, 2)} for piece, start in zip(every, begins)][:-1], 'begins': round(begins[-1] / RATE, 2),
                'waits': bool(item.get('plan') and noctq_story.waiting(item['plan'])),
                'now': max(0, round(time.time() - item['began'])) if item['state'] in ('writing', 'drawing') else 0}


# ---------- the page ----------
def asked(data):
    """What the page wants, checked. Returns (item, bytes of the picture or None)."""
    words = data.get('words')
    if not isinstance(words, str) or not words.strip():
        raise ValueError('請先寫一句話，說明影片裡要發生什麼。')
    size, seconds, way, reads = data.get('size', 'draft'), data.get('seconds', 5), data.get('way', 'told'), data.get('reader', 'usual')
    if size not in SIZES or seconds not in SECONDS or way not in WAYS or reads not in ('usual', 'free') or reads == 'free' and not CONFIG.video_models.get('clip_free'):
        raise ValueError('影片的設定不完整，請重新整理頁面再試。')
    seed = data.get('seed')
    if seed is not None and (type(seed) is not int or not 0 <= seed < 2 ** 53):
        raise ValueError('種子要是 0 以上的整數。')
    picture = data.get('picture')
    try:
        raw = base64.b64decode(picture, validate=True) if picture else None
    except (ValueError, TypeError):
        raise ValueError('這張圖片讀不出來，請換一張。') from None
    camera = data.get('camera') or ''
    if camera and camera not in noctq_story.CAMERAS:
        raise ValueError('影片的設定不完整，請重新整理頁面再試。')
    many, last = data.get('many', 1), data.get('last')
    if type(many) is not int or not 0 < many <= MANY:
        raise ValueError('影片的設定不完整，請重新整理頁面再試。')
    try:
        ending = kept_ending(base64.b64decode(last, validate=True)) if last else ''
    except (ValueError, TypeError):
        raise ValueError('最後一格的圖讀不出來，請換一張。') from None
    helper = data.get('helper')
    noctq_helper.chosen(helper)
    motion = noctq_dummy.poses(data.get('poses'), seconds)
    name = uuid.uuid4().hex
    item = {'id': name, 'family': name, 'many': many, **({'ending': ending} if ending else {}), 'at': time.time(), 'words': words.strip(), 'text': '', 'way': way, **({'camera': camera} if camera else {}), 'size': size, 'seconds': seconds, 'reader': reads, **({'poses': motion} if motion else {}),
            'seed': random.randrange(2 ** 32) if seed is None else seed, 'helper': helper, 'picture': bool(raw), 'state': 'new', 'error': '', 'note': '', 'began': 0, 'step': 0, 'steps': 0}
    if way == 'lively':
        item['text'] = alone(item)
    return item, raw


def opened(raw):
    """A photo of a phone is turned as it was held."""
    try:
        with Image.open(io.BytesIO(raw), formats=['PNG', 'JPEG', 'WEBP']) as source:
            return flatten(ImageOps.exif_transpose(source))
    except (OSError, ValueError, SyntaxError) as exc:
        raise ValueError('這張圖片讀不出來，請換成 PNG、JPG 或 WebP。') from exc


def fitted(picture, size):
    data = io.BytesIO()
    ImageOps.fit(picture.convert('RGB'), tuple(size), Image.Resampling.LANCZOS).save(data, 'PNG', compress_level=1)
    return data.getvalue()


def kept_ending(raw):
    """The last picture of a video lies in about.json, so copies and backups have it by themselves."""
    picture, data = opened(raw).convert('RGB'), io.BytesIO()
    picture.thumbnail((1344, 1344), Image.Resampling.LANCZOS)
    picture.save(data, 'JPEG', quality=95)
    return base64.b64encode(data.getvalue()).decode()


def beside(left, right):
    """One picture for the helper: what it reads anyway at the left, the last picture at the right. left: None when there is nothing else."""
    rows = []
    for raw in filter(None, (left, right)):
        with Image.open(io.BytesIO(raw)) as picture:
            rows.append(ImageOps.contain(picture.convert('RGB'), (4096, 640)))
    whole, at, data = Image.new('RGB', (sum(p.width for p in rows) + 24 * (len(rows) - 1), 640), '#18181a'), 0, io.BytesIO()
    for picture in rows:
        whole.paste(picture, (at, 0))
        at += picture.width + 24
    whole.save(data, 'PNG')
    return data.getvalue()


def keep_picture(raw, place):
    """Returns its size."""
    picture = opened(raw)
    place.mkdir(parents=True, exist_ok=True)
    picture.save(place / 'first.png', compress_level=1)
    return picture.size


async def posed(data):
    """The helper poses the dummy from a sentence. data: words, seconds, ratio (width by height), and if there are any picture, helper, the poses until now and key, see queued_as()."""
    words, seconds, ratio = data.get('words'), data.get('seconds', 5), data.get('ratio')
    if not isinstance(words, str) or not words.strip():
        raise ValueError('請先說要做什麼動作。')
    if seconds not in SECONDS or type(ratio) not in (int, float) or not 0 < ratio < 100:
        raise ValueError('影片的設定不完整，請重新整理頁面再試。')
    rows = [{**row, 'said': {**row['said'], 't': row['time']}} for row in noctq_dummy.poses(data.get('poses'), seconds) if 'said' in row]
    png = None
    if data.get('picture') and not rows:
        try:
            raw = base64.b64decode(data['picture'], validate=True)
        except (ValueError, TypeError):
            raise ValueError('這張圖片讀不出來，請換一張。') from None

        def seen():  # Cut as the video cuts it, so the heights are those of the video.
            whole, out = opened(raw), io.BytesIO()
            ImageOps.fit(whole, (max(1, round(768 * min(1, ratio))), max(1, round(768 / max(1, ratio))))).save(out, 'PNG')
            return out.getvalue()
        png = await asyncio.to_thread(seen)
    system_words, wish = noctq_act.request(words.strip(), seconds, picture=bool(png), rows=rows)
    with queued_as(data.get('key')):
        said, _ = await noctq_helper.ask(system_words, wish, helper=reader(data.get('helper')), png=png, tokens=2500)
    return noctq_act.keys(said, seconds, ratio, rows)


def readers():
    """The two models that can read the description, by the names of their files. The short names when they are different."""
    files = [CONFIG.video_models[key] if CONFIG.video_models.get(key) else '' for key in ('clip', 'clip_free')]
    short = [noctq_names.file_name(file) for file in files]
    return short if short[0] != short[1] else [noctq_names.last_part(file).removesuffix('.safetensors') for file in files]


def render():
    source = (WEB / 'video.html').read_text('utf-8')
    tag = str(max(int((WEB / name).stat().st_mtime) for name in (*FILES, 'board.css', 'menu.js', 'windows.js')))
    names = readers()
    return (source.replace('{{assets}}', tag).replace('{{reader}}', html.escape(names[0])).replace('{{free-reader}}', html.escape(names[1])).replace('{{free}}', '1' if CONFIG.video_models.get('clip_free') else '')
            .replace('{{control}}', '1' if control_model() else '').replace('{{grow}}', '1' if CONFIG.video_models.get('grow') and CONFIG.video_models.get('lora') else ''))


def mount_video(app, board):
    if not CONFIG.video_models:
        return
    videos, covers = Videos(board), OrderedDict()  # {(video, picture, width): (when it was changed, WebP)}
    board.videos = videos

    def one(req):
        item = videos.items.get(req.match_info['id'])
        if item is None:
            raise web.HTTPNotFound()
        return item

    async def page(req):
        return web.Response(text=await asyncio.to_thread(render), content_type='text/html')

    async def part(req):
        return web.FileResponse(WEB / req.match_info['name'], headers={'Cache-Control': 'no-cache'})

    async def listing(req):
        said = board.reply({'videos': [videos.shown(item) for item in sorted(videos.items.values(), key=lambda item: -item['at'])]})
        said.headers['ETag'] = tag = f'"{hashlib.sha256(said.body).hexdigest()[:32]}"'
        return web.Response(status=304, headers={'ETag': tag}) if req.headers.get('If-None-Match') == tag else said

    async def add(req):
        old = None
        try:
            data = await board.body(req)
            item, raw = await asyncio.to_thread(asked, data)
            if data.get('after') is not None:  # The end of another video takes the place of the first picture.
                old = videos.items.get(data['after']) if isinstance(data['after'], str) else None
                if not old or old['state'] != 'done':
                    raise ValueError('要接的那支影片不在了，或還沒做好。')
                raw = None
                item.update({k: old[k] for k in ('size', 'drawn', 'shown', 'full', 'picture', 'family') if k in old},
                            before=[*old.get('before', []), {k: old[k] for k in PART if k in old}])
                await asyncio.to_thread(videos.go_on, old, item)
            size = await asyncio.to_thread(keep_picture, raw, videos.place(item)) if raw else None
            if item.get('ending') and not size:
                with Image.open(io.BytesIO(base64.b64decode(item['ending']))) as last:
                    size = last.size
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc))
        except OSError as exc:
            return board.error(503, board.plain_error(exc))
        if not old:
            item['drawn'], item['shown'] = map(list, measures(item['size'], size))
            item['full'] = list(measures('large', size)[0])
        videos.items[item['id']] = item
        videos.start(item, 'film' if item['way'] == 'lively' else 'write')
        await asyncio.sleep(0)
        return board.reply(videos.shown(item))

    async def pose(req):
        try:
            asking = asyncio.ensure_future(posed(await board.body(req)))
        except (ValueError, TypeError):
            return board.error(400, '內容不完整。')
        try:
            while not asking.done():
                await asyncio.wait([asking], timeout=.5)
                if req.transport is None or req.transport.is_closing():  # The page took it back, so the card is free again.
                    asking.cancel()
            return board.reply({'poses': asking.result()})
        except asyncio.CancelledError:
            asking.cancel()
            raise
        except Exception as exc:
            return board.error(400 if isinstance(exc, ValueError) else 503, str(exc) if isinstance(exc, ValueError) else board.plain_error(exc))

    async def change(req):
        """what: keep (the lines, the camera or the English as the person changed them), revise (what say asks for), write (again), make, plain (with the own sentence),
        again (another seed), larger (a draft in full size). A finished video stays, and whatever changes gets a place of its own."""
        item = one(req)
        try:
            data = await board.body(req)
        except (ValueError, TypeError):
            return board.error(400, '內容不完整。')
        if item['state'] in BUSY:
            return board.error(409, '這支影片正在做，請先停止。')
        what, words, text, say = (data.get(name) for name in ('what', 'words', 'text', 'say'))
        if what not in ('keep', 'revise', 'write', 'make', 'plain', 'again', 'larger') or any(v is not None and not isinstance(v, str) for v in (words, text, say)):
            return board.error(400, '內容不完整。')
        news, camera, plan = {'words': words.strip()} if words and words.strip() else {}, data.get('camera'), item.get('plan')
        if camera and (not isinstance(camera, str) or camera not in noctq_story.CAMERAS):
            return board.error(400, '內容不完整。')
        if what == 'keep' and camera is not None and not plan:  # The person changed the English, so there is no line to put it in. The page tells that.
            if not text and not news:
                return board.reply(videos.shown(item))
            camera = None
        try:
            if data.get('rows') and plan:
                news['plan'] = noctq_story.edited(plan, data['rows'], item['seconds'])
                if news['plan']['camera'] != plan['camera']:
                    news['camera'] = ''  # Now the line has the person's own words.
        except ValueError as exc:
            return board.error(409, str(exc))
        if camera is not None:  # '' is the line of the helper.
            news['camera'] = camera
            if plan:
                news['plan'] = noctq_story.aimed(news.get('plan', plan), camera, bool(item.get('ending')))
                if what == 'keep' and news['plan'] == plan and camera == item.get('camera', '') and not text:
                    return board.reply(videos.shown(item))  # It was like that already, so a finished video needs no other version.
        if news.get('plan') and not noctq_story.waiting(news['plan']):
            news['text'] = noctq_story.told(news['plan'])
        if what in ('keep', 'make') and text and text.strip() and text.strip() != item['text']:
            news.update(text=text.strip(), plan=None)
            if not noctq_story.says(text, news.get('camera', item.get('camera'))):
                news['camera'] = ''  # The person took that movement out.
        if what == 'plain':
            news.update(text=alone({**item, **news}), plan=None)
        if what == 'revise' and not (say and say.strip() and news.get('plan', item.get('plan'))):
            return board.error(400, '請先說要改哪裡。')
        if what in ('again', 'larger') or item['state'] == 'done':
            if what == 'again':
                news.update(seed=random.randrange(2 ** 32), many=1)
            if what == 'larger':
                news.update(size='large', drawn=item['full'], shown=item['full'], many=1)
            item = await asyncio.to_thread(videos.copy, item, **news)
            videos.items[item['id']] = item
        item.update(news)
        for name in ('plan', 'camera'):
            if not item.get(name):
                item.pop(name, None)
        if what == 'keep':
            videos.say(item, state='written', error='', miss='', fresh=['camera'] if camera is not None and item.get('plan') else [])
            return board.reply(videos.shown(item))
        videos.start(item, what if what in ('write', 'revise') else 'film', say.strip() if what == 'revise' else '')
        await asyncio.sleep(0)
        return board.reply(videos.shown(item))

    async def stop(req):
        item = one(req)
        if handle := videos.handles.get(item['id']):
            handle.request()
            if item['state'] != 'drawing' or handle in standing_by:  # Nothing of it is in ComfyUI yet, or nobody can be asked about it.
                videos.tasks[item['id']].cancel()
        return board.reply(videos.shown(item))

    async def delete(req):
        item = one(req)
        if item['state'] in BUSY:
            return board.error(409, '這支影片正在做，請先停止。')
        gone = await videos.delete(item)
        for key in [key for key in covers if key[0] == item['id']]:
            del covers[key]
        return board.reply({'ok': True, 'gone': gone})

    async def small(item, place, width):
        """A copy for the tiles and the poster, in memory only. The picture itself can have many megabytes."""
        key, changed = (item['id'], place.name, width), place.stat().st_mtime_ns
        kept = covers.get(key)
        if not kept or kept[0] != changed:
            kept = covers[key] = changed, await asyncio.to_thread(board.make_thumb, place, width)
            while sum(len(data) for _, data in covers.values()) > board.THUMBS_MOST and len(covers) > 1:
                covers.popitem(last=False)
        if key in covers:
            covers.move_to_end(key)
        return web.Response(body=kept[1], content_type='image/webp', headers={'Cache-Control': 'private, max-age=3600'})

    async def file(req):
        item, name = one(req), req.match_info['file']
        place = videos.place(item) / name
        if name == 'end.png' and not place.is_file() and item['state'] == 'done':
            await asyncio.to_thread(noctq_reel.last, videos.place(item) / 'video.mp4', place)
        if not place.is_file():
            raise web.HTTPNotFound()
        if name.endswith('.png') and req.query.get('w', '').isdecimal():
            return await small(item, place, min(2048, max(96, int(req.query['w']))))
        head = {'Content-Disposition': f"attachment; filename=\"noctq-{item['id'][:8]}.mp4\""} if req.query.get('save') == '1' else {}
        return web.FileResponse(place, headers={'Cache-Control': 'private, max-age=3600', **head})

    async def ending(req):
        item = one(req)
        if not item.get('ending'):
            raise web.HTTPNotFound()
        return web.Response(body=base64.b64decode(item['ending']), content_type='image/jpeg', headers={'Cache-Control': 'private, max-age=3600'})

    async def begin(app):
        videos.resume()

    async def end(app):
        videos.over = True
        for task in [*videos.tasks.values(), *videos.clearing]:
            task.cancel()

    app.on_startup.insert(0, begin)  # Before the pictures that wait: ComfyUI may still draw a video, and that one holds the card.
    app.on_shutdown.append(end)
    app.add_routes([web.get('/video', page), web.get('/video/{name:video(?:_pose|_dummy)?\\.(?:css|js)}', part), web.get('/api/videos', listing), web.post('/api/videos', add), web.post('/api/dummy', pose),
                    web.post('/api/videos/{id}', change), web.post('/api/videos/{id}/stop', stop), web.post('/api/videos/{id}/delete', delete),
                    web.get('/api/videos/{id}/ending.jpg', ending), web.get('/api/videos/{id}/{file:first\\.png|end\\.png|video\\.mp4}', file)])
