"""Styles that the person trains: the pictures and their words, the settings, the running training, and the pages for all of it.

The training itself is tools/train_style.py, a process of its own. It writes what it does into one small file, so the page
shows it after a restart too, and closing the page or the workbench never ends a training of two hours.
"""
import asyncio
import functools
import glob
import hashlib
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

from aiohttp import ClientError, ClientSession, web
from PIL import Image, ImageOps, PngImagePlugin, UnidentifiedImageError

import noctq_asked
import noctq_effort
import noctq_harness
import noctq_names
import noctq_needs
import noctq_ollama
import noctq_restart
from noctq_config import CONFIG
from noctq_gpu import LEASE
from noctq_helper import BUILT_IN, HELPER_WAIT, OLLAMA, OTHER_CLIP, current, still
from noctq_lease import LeaseBusy, process_key
from noctq_reference import flatten

ROOT = Path(__file__).resolve().parents[1]
HOME, LORAS = CONFIG.data_dir / 'style-training', CONFIG.comfy_output / 'loras'
TOOL = ROOT / 'tools' / 'train_style.py'
KINDS = {'PNG': '.png', 'JPEG': '.jpg', 'WEBP': '.webp'}
SUFFIXES = {'.png', '.jpg', '.jpeg', '.webp'}
SETTINGS, TRIALS, CUTOUTS, REMOVED, LOG = '設定.json', '試畫', '去背', '移除的圖', '訓練紀錄.txt'
RECIPES = '訓練設定'  # One file for every training: the models, the settings and the words that it was made with.
TOLD = '題目.json'  # The words that every scene was drawn with, as the workbench would write them.
CHECKS = '檢查.json'  # What the check of the words found. Only the run writes it.
FIXES, POINTS = '修正.json', '必寫項目.json'  # What the model put right by itself in every description, and its list of what each of them has to tell. Only the run writes them.
LEFT = '略過.json'  # {'words': the pictures without a usable description, 'cut': those that could not be cut out}, for the training that comes next or was made last. Only the run writes it.
HALF = '沒寫完.json'  # {file: its description}, when that one reached the most that one answer holds.
DRAFTS = '初稿'  # One file for every picture whose description is made of several, until that one is there. Only the run writes it.
MERGED = '合成.json'  # {file: its description, how many it was made of, and whether they really became one}.
BONES = '骨架.json'  # {file: where the limbs are, as SDPose measured them}. Only the run writes it, and it can measure them again.
MEASURED = CONFIG.data_dir / 'measured'  # The same for all trainings, one small file for every picture, named after what is in the picture. A training that is made anew from the same pictures begins with it.
HINTS = '提示.json'  # What a person wants changed in the words of one picture, until the model has done it.
SAID = '每張的提示.json'  # {file: what the person says about that picture}. It holds for every description of it, until the person changes it. Only the workbench writes it.
FRESH = '新的訓練.json'  # What a new training begins with, when the person chose something else than the settings file.
OLDER = '舊版描述'  # One file for every picture, with the words that its description had before.
CORRECTED = ('qwen4',)  # The families of models whose correction was measured. A new training corrects by itself with these. With another one the person switches it on.
REST, RESTING = '接續.pt', '接續.json'  # Where a training that was cut off goes on. The second one is for the page. Only the newest is kept.
ONE_BY_ONE = ('describe', 'cut', 'check')  # The steps that can also be done for a single picture.
ALL = '*'  # Instead of file names: every picture, also those that have it already.
ONWARD = '+'  # Instead of file names: go on with the training that was cut off.
FORBIDDEN = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
PACE, DRAW = 4.6, 21  # Seconds for one step and one million pixels, and for one trial picture, measured on an RTX 5060 Ti. Every training here measures its own.
SWAP = 30  # Seconds to take the model that learns off the card and to bring it back, each time that a result is drawn on the way.
LATELY = 12 * 3600  # Seconds. A run that broke off longer ago is not taken up without the person.
SMALL = 512
OWN_EDGE = 768, 1440  # A smaller picture is too small for the model to draw well. 1440 squared is 1920 x 1080, and what is larger takes too much time and memory.
LOOKERS = (BUILT_IN, OTHER_CLIP, OLLAMA, *CONFIG.large)


def first_choice(config):
    """The model that writes and checks in a new training, until the person chooses another one: the one of the settings file, or else one on Basalt, which answers fastest."""
    if config.training_helper:
        return config.training_helper
    quick = [helper for helper in config.large if helper.startswith('basalt:')]
    known = [helper for helper in quick if any(family in helper.lower() for family in CORRECTED)]
    return next(iter(known or quick), OLLAMA if config.vision_model else BUILT_IN)


BEST = first_choice(CONFIG)
MODELS, THOUGHTS = ('描述模型', '檢查模型'), ('描述思考', '檢查思考')  # Who writes and who checks, and how much each of them thinks: {name of the model: level}, see noctq_effort. So every model keeps its own.


def measured(helper):
    """Whether it is known how well this model corrects without a person."""
    tag = str(CONFIG.large.get(current(helper), '')).lower()
    return any(family in tag for family in CORRECTED)


def at_first(*helpers):
    """How many descriptions a new training makes one of. Nobody tried it with the small models."""
    return 1 if {BUILT_IN, OTHER_CLIP} & {*helpers} else 3


FOCUS = {'保留內容': 1.8, '平衡': 1, '畫風更強': .55}  # How much noise the steps have. Measured: with much of it the scene stays whole, with little the look is strongest and parts of the scene go missing.
CHOICES = {'偏重': (*FOCUS,), '描述模型': LOOKERS, '檢查模型': LOOKERS, '描述長度': ('usual', 'rich'), '指示語言': ('中文', '英文', '原本')}
FOUND = 3  # Percent. A subject smaller than this was not found, and the whole picture is learned.
DEFAULTS = {
    '代號': '', '畫風說明': '日系 2.5D 厚塗插畫', '步數': 0, '每幾步存一份': 0, '圖片邊長': 0, '學習速度': 0.0001, '容量': 16, '偏重': '平衡', '去背': True, '不去背': [], '考題': [],
    '描述模型': BEST, '檢查模型': BEST, '描述長度': 'rich', '描述方向': '', '自動修正': measured(BEST), '細看': True, '寫幾份': at_first(BEST), '必寫項目': '', '補寫句數': 12, '寫完就訓練': False, '純提示': False, '指示語言': '中文', '略過的指示': [], '描述思考': {}, '檢查思考': {},
    '試畫': ['一位高中男生站在傍晚的操場邊，胸口以上的近景，黑色短髮，穿白色運動外套，害羞地看著旁邊',
             '一位年輕女性坐在咖啡店窗邊喝拿鐵，胸口以上的近景，棕色長直髮，穿米色毛衣，下午的陽光',
             '一位白髮老爺爺在院子裡替盆栽澆水，胸口以上的近景，戴眼鏡，穿灰色襯衫，微笑',
             '雨天的街道，一位男學生撐著透明雨傘，胸口以上的近景，黑色短髮，穿深藍色制服外套'],
}


changing = threading.RLock()  # Several pictures can be in work at once, see tools/train_style.py.


def questions():
    """Where the questions of the runs are, see noctq_asked. They are beside the trainings and not in them, because they are no part of a style."""
    return HOME.parent / 'training-asked'


def guarded(change):
    """One file holds something of every picture. The change reads it and writes it anew, so two at once would lose what one of them wrote."""
    @functools.wraps(change)
    def alone(*of, **more):
        with changing:
            return change(*of, **more)
    return alone


# ---------- the folder of one style ----------
def fair(name):
    """A name that is one folder and one file name, on Windows too."""
    return isinstance(name, str) and bool(name) and not FORBIDDEN.search(name) and name.strip('. ') == name


def pictures(folder):
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in SUFFIXES and p.is_file())


def taught(folder, chosen):
    """The pictures that the training learns from. The person can keep some back, to compare them with what the style draws. Those without a description are left out by the run."""
    return [p for p in pictures(folder) if p.name not in chosen['考題'] and p.name not in chosen['left']['words']]


def scenes(folder, chosen):
    """[(words, picture)]: first the words of every picture that was kept back, then the scenes that nobody has a picture of."""
    kept = [p for p in pictures(folder) if p.name in chosen['考題'] and p.name not in chosen['left']['words'] and words_of(p)]
    return [*((words_of(p), p) for p in kept), *((words, None) for words in chosen['試畫'])]


def opened(path):
    """An upright RGB picture. Transparent corners, as in a rounded screenshot, are cut off, because the style would learn them."""
    with Image.open(path, formats=list(KINDS)) as source:
        image = ImageOps.exif_transpose(source)
        image.load()
    if 'A' in image.getbands():
        alpha, (w, h) = image.getchannel('A'), image.size
        for cut in range(0, 9):
            x, y = round(w * cut / 100), round(h * cut / 100)
            if min(alpha.getpixel(p) for p in ((x, y), (w - 1 - x, y), (x, h - 1 - y), (w - 1 - x, h - 1 - y))) > 250:
                image = image.crop((x, y, w - x, h - y))
                break
    return flatten(image)


def mask_of(path):
    """(file, percent of the picture) of where the subject is, or None. Another picture under the same name needs its own."""
    mask = path.parent / CUTOUTS / (path.stem + '.png')
    try:
        with Image.open(mask, formats=['PNG']) as image:  # Only the header is read.
            return (mask, int(image.info['share'])) if image.info.get('of') == str(path.stat().st_size) else None
    except (OSError, KeyError, ValueError):
        return None


def keep_mask(path, alpha):
    about, mask = PngImagePlugin.PngInfo(), path.parent / CUTOUTS / (path.stem + '.png')
    about.add_text('of', str(path.stat().st_size))
    about.add_text('share', str(round(sum(n * v for n, v in enumerate(alpha.histogram())) / 2.55 / (alpha.width * alpha.height))))
    mask.parent.mkdir(exist_ok=True)
    half = mask.with_suffix('.tmp')
    alpha.save(half, 'PNG', pnginfo=about)
    os.replace(half, mask)


def is_cut(path, chosen):
    """Whether only the subject of this picture is to be learned."""
    return chosen['去背'] and path.name not in chosen['不去背']


def uncut(folder, chosen):
    """The pictures whose background is still to be found. Where a run could not do it, the training that followed learned the whole picture, until the next one tries again."""
    return [p for p in taught(folder, chosen) if is_cut(p, chosen) and p.name not in chosen['left']['cut'] and not mask_of(p)]


def words_of(path):
    words = path.with_suffix('.txt')
    return got(words).strip() if words.exists() else ''


def phrases(words):
    return [p.strip() for p in re.split(r'[，。；,;\n]+', words) if p.strip()]


def without(words, gone):
    """The description without these phrases. The others keep their commas, and the end its full stop."""
    left = ''
    for p in re.findall(r'[^，。；,;\n]+[，。；,;\n]*', words):
        if p.strip('，。；,;\n ') not in gone:
            left += p
        elif '\n' in p and left and not left.endswith('\n'):  # The end of a line stays one.
            left = left.rstrip('，；,; ') + '\n'
    left = left.strip()
    return re.sub(r'[，；,;]$', '' if left.isascii() else '。', left)


def noted(path):
    try:
        return json.loads(got(path))
    except (OSError, ValueError):
        return {}


def checks(folder):
    known = noted(folder / CHECKS)
    for file, entry in [*known.items()]:
        if new := entry.pop('new', None):  # See keep_check().
            if new['of'] == words_of(folder / file):
                known[file] = new
            elif not entry:
                del known[file]
    return known


def doubts(words, entry):
    """(checked, [(phrase, what the picture shows)]). A phrase that was changed to what the check saw needs no second check."""
    wrong = [tuple(w) for w in entry['wrong']] if entry else []
    known = {*phrases(entry['words']), *(p for _, shown in wrong for p in phrases(shown))} if entry else set()
    said = phrases(words)
    return set(said) <= known, [w for w in wrong if w[0] in said]


@guarded
def keep_check(path, words, wrong, written=None, of=None, own=()):
    """No words at all stand for a description that a model wrote and that nobody compared with the picture yet. written: that description, so that words which a person changed since are told apart.

    of: the description that is put beside the picture right after this. Until it is there, what is known about the one from before counts. So a run that is cut off in between marks no words of a person.
    own: what the program put at the beginning and the end for the wish. Another wish takes it out again."""
    known = checks(path.parent)
    was = known.get(path.name) or {}
    own = [*dict.fromkeys([*was.get('own', ()), *own])]
    entry = {'words': words, 'wrong': wrong, **({'written': written} if written else {}), **({'own': own} if own else {})}
    if of:
        entry = {**was, 'new': {**entry, 'of': of}}
    put(path.parent / CHECKS, json.dumps({**known, path.name: entry}, ensure_ascii=False, indent=1))


@guarded
def keep_plain(path, words, whole):
    """This description stays as the model gave it: no check follows by itself, and nothing in it is the work of the program."""
    if path.name in (known := checks(path.parent)):
        del known[path.name]
        put(path.parent / CHECKS, json.dumps(known, ensure_ascii=False, indent=1))
    was = noted(path.parent / HALF)
    if not whole or path.name in was:
        put(path.parent / HALF, json.dumps({**{k: v for k, v in was.items() if k != path.name}, **({} if whole else {path.name: words})}, ensure_ascii=False, indent=1))


@guarded
def keep_unclear(path, words):
    """These words are no description, such as a refusal. All of them are shown to the person as wrong, and no training begins by itself with them."""
    entry = checks(path.parent).get(path.name) or {}
    wrong = [w for w in entry.get('wrong', []) if w[0] in phrases(words)]
    wrong += [[p, ''] for p in phrases(words) if p not in [w[0] for w in wrong]]
    put(path.parent / CHECKS, json.dumps({**checks(path.parent), path.name: {'words': words, 'wrong': wrong, 'unclear': words}}, ensure_ascii=False, indent=1))


def unclear(folder):
    known = checks(folder)
    return [p.name for p in pictures(folder) if (words := words_of(p)) and (known.get(p.name) or {}).get('unclear') == words]


def older(path):
    """The words that this description had before, the newest last."""
    return noted(path.parent / OLDER / f'{path.name}.json').get('words', [])


def keep_old(path, words):
    """These words are about to be replaced. The person can bring them back, also when the page was closed meanwhile."""
    if words:
        (path.parent / OLDER).mkdir(exist_ok=True)
        put(path.parent / OLDER / f'{path.name}.json', json.dumps({'words': [*(w for w in older(path) if w != words), words]}, ensure_ascii=False, indent=1))


@guarded
def keep_fix(path, before, after, changes=(), hint='', odd=(), asked=False):
    """The model changed a description by itself, or as a hint of the person told it. changes: [[before, now], ...], with '' for nothing. The person can see them, and take them back.

    odd: what the hint says and the picture seems to show in another way. asked: these are the changes that the hint asked for."""
    put(path.parent / FIXES, json.dumps({**noted(path.parent / FIXES), path.name: {'from': before, 'to': after, 'changes': [*changes], 'hint': hint, **({'odd': [*odd]} if odd else {}), **({'asked': asked} if hint else {})}}, ensure_ascii=False, indent=1))


def drafts(path):
    """What is there already for a description that is made of several: {'for': what they were written for, 'seen': the hands, 'words': [...]}, or {}."""
    return noted(path.parent / DRAFTS / f'{path.name}.json')


def keep_drafts(path, entry):
    (path.parent / DRAFTS).mkdir(exist_ok=True)
    put(path.parent / DRAFTS / f'{path.name}.json', json.dumps(entry, ensure_ascii=False, indent=1))


def drop_drafts(path):
    """They are used, or somebody wrote other words. Where another program reads the file it stays, and nothing takes it for new: it is about other words."""
    try:
        (path.parent / DRAFTS / f'{path.name}.json').unlink(missing_ok=True)
    except OSError:
        pass


def stands(path):
    """How the file is right now. Another picture under the same name has another size or another time."""
    known = path.stat()
    return [known.st_size, known.st_mtime_ns]


def _sound(one):
    """Whether this is what keep_bones() notes. What somebody changed by hand, or a disk kept only a part of, counts as not measured."""
    if not isinstance(one, dict) or 'joints' not in one or not isinstance(one.get('size'), list) or [type(n) for n in one['size']] != [int, int]:
        return False
    joints = one['joints']
    return joints is None or isinstance(joints, dict) and all(isinstance(joints.get(part), kind) for part, kind in (('body', list), ('hands', dict), ('feet', dict))) and len(joints['body']) == 18


def _bones_in(folder):
    there = noted(folder / BONES)
    return there if isinstance(there, dict) else {}


def bones(path):
    """{'size': [width, height], 'joints': what noctq_body reads, or None when nobody is there}, or None when this picture was not measured yet."""
    one = _bones_in(path.parent).get(path.name)
    try:
        return one if _sound(one) and one.get('of') == stands(path) else None
    except OSError:  # The person took it out meanwhile.
        return None


@guarded
def _add_bones(folder, new):
    """new: {file: how it stood before anybody read it, the model that measured it, the size and the joints}. So what is noted of a picture that was replaced meanwhile never counts for the new one."""
    put(folder / BONES, json.dumps({file: one for file, one in {**_bones_in(folder), **new}.items() if (folder / file).is_file()}, ensure_ascii=False))


def _content(path):
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()[:40]


def _share_bones(content, one):
    """A full disk costs only this copy. The training has its own."""
    try:
        MEASURED.mkdir(parents=True, exist_ok=True)
        put(MEASURED / f'{content}.json', json.dumps(one, ensure_ascii=False))
    except OSError:
        pass


def keep_bones(path, of, size, joints, by=''):
    """of: how the file stood before anybody read it, see stands(). by: the model that measured it.

    Every picture is kept as soon as it is measured, so a run that stops or breaks off loses none of them."""
    one = {'by': by, 'size': size, 'joints': joints}
    _add_bones(path.parent, {path.name: {'of': of, **one}})
    try:
        content = _content(path)
        if stands(path) == of:  # Otherwise somebody put another picture there, and these are the limbs of the one before.
            _share_bones(content, one)
    except OSError:  # The person took it out meanwhile.
        pass


def recall_bones(paths, by='', until=None):
    """Take over what was measured of these very pictures before, whatever they are called and whenever their files were written. Those that nobody measured come back.

    by: the model of today, or '' for any. until: when to stop looking, by time.monotonic(), because every file is read as a whole.
    A release before this one kept them in the folder of each training alone, and did not say by which model. So those are looked through too, by the size of the file first."""
    known, elsewhere = {}, None
    fits = lambda one: _sound(one) and (not by or one.get('by') in (None, '', by))
    for path in paths:
        if until is not None and time.monotonic() >= until:
            break
        try:
            of, content = stands(path), _content(path)
            one = noted(MEASURED / f'{content}.json')
            if not fits(one):
                if elsewhere is None:
                    elsewhere = _bones_elsewhere(path.parent)
                one = next((it for other, it in elsewhere.get(of[0], ()) if fits(it) and it['of'] == stands(other) and _content(other) == content), None)
                if not one:
                    continue
                _share_bones(content, {'by': one.get('by', ''), 'size': one['size'], 'joints': one['joints']})
            known[path.name] = {'of': of, 'by': one.get('by', ''), 'size': one['size'], 'joints': one['joints']}
        except OSError:  # The person took it out meanwhile, or another program holds the file. Measuring puts it right.
            continue
    if known:
        _add_bones(paths[0].parent, known)
    return [path for path in paths if path.name not in known]


def _bones_elsewhere(but):
    """{size of the file: [(picture, what is known of it)]} in all other trainings."""
    found = {}
    for folder in HOME.iterdir():
        if folder != but and (folder / BONES).is_file():
            for file, one in _bones_in(folder).items():
                if _sound(one) and isinstance(one.get('of'), list) and one['of'] and type(one['of'][0]) is int and (folder / file).is_file():
                    found.setdefault(one['of'][0], []).append((folder / file, one))
    return found


@guarded
def keep_merged(path, words, count, whole):
    """whole: the last question put them together. Otherwise the first of them was corrected."""
    put(path.parent / MERGED, json.dumps({**noted(path.parent / MERGED), path.name: {'words': words, 'of': count, 'whole': whole}}, ensure_ascii=False, indent=1))


def merged_from(words, entry, waiting):
    """What the page says about a description that is made of several, or None. waiting: the drafts that are still there."""
    if words and entry and entry['words'] == words:
        return {'of': entry['of'], 'whole': entry['whole'], 'waits': False}
    some = waiting.get('words') or []
    return {'of': len(some), 'whole': False, 'waits': True} if len(some) > 1 and some[0] == words else None


def fixes(words, entry):
    """[(what the model wrote first, what it made of it)] as far as the description still has it. Nothing stands for a phrase that was taken out, or that is new."""
    said = phrases(words)
    if not entry or not said or sum(p in {*phrases(entry['from']), *phrases(entry['to'])} for p in said) * 2 < len(said):
        return []  # These are the words of a person, or of another picture under this name.
    return [(was, now) for was, now in entry['changes'] if (now in said if now else was not in said)]


def told_by(words, entry):
    """The hint that these words follow, or ''."""
    return entry.get('hint', '') if entry and (words == entry['to'] or fixes(words, entry)) else ''


def hint(path):
    return noted(path.parent / HINTS).get(path.name, '')


@guarded
def keep_hint(path, text):
    """What the next writing of this picture has to change. '' for nothing."""
    if text != hint(path):
        put(path.parent / HINTS, json.dumps({k: v for k, v in {**noted(path.parent / HINTS), path.name: text}.items() if v}, ensure_ascii=False, indent=1))


def said_of(path, words=None):
    """What the person says about this one picture. A hint that still waits is the newest. In a training from before, it is the hint that its words follow."""
    kept = noted(path.parent / SAID).get(path.name)
    return hint(path) or (told_by(words_of(path) if words is None else words, noted(path.parent / FIXES).get(path.name)) if kept is None else kept)


@guarded
def keep_said(path, text):
    """'' is kept too: then the person took it away."""
    if text != noted(path.parent / SAID).get(path.name):
        put(path.parent / SAID, json.dumps({**noted(path.parent / SAID), path.name: text}, ensure_ascii=False, indent=1))


def say_again(path, text):
    """The person typed something else about this picture. One that waits is about the same words, so it does not wait in its old form."""
    if hint(path):
        keep_hint(path, text)
    keep_said(path, text)


@guarded
def hand_over(source, file, target, new):
    """What was said about a picture goes with it, also when it gets another name there."""
    if file in (there := noted(source / SAID)):
        put(target / SAID, json.dumps({**noted(target / SAID), new: there[file]}, ensure_ascii=False, indent=1))
        put(source / SAID, json.dumps({k: v for k, v in there.items() if k != file}, ensure_ascii=False, indent=1))


def made_for(chosen):
    """What the list of the model depends on."""
    return [chosen['描述方向'].strip(), chosen['描述長度'], *(['英文'] if chosen.get('指示語言') == '英文' else [])]


def points(folder, chosen):
    """What every description has to tell, in one line with commas. The list of the person comes first. The one of the model counts as long as it was made for the same wish. '' when there is none."""
    made = noted(folder / POINTS)
    return chosen['必寫項目'].strip() or (made.get('points', '') if made.get('for') == made_for(chosen) else '')


@guarded
def keep_points(folder, chosen, words):
    put(folder / POINTS, json.dumps({'for': made_for(chosen), 'points': words}, ensure_ascii=False, indent=1))


def only_written(folder):
    """The pictures whose words still wait for the check that follows by itself, because a run was cut off."""
    known = checks(folder)
    return [p for p in pictures(folder) if words_of(p) and p.name in known and not known[p.name]['words'] and not known[p.name]['wrong']]


def left_over(folder):
    """How to go on with the descriptions that a run left behind before it checked them. '' when there are none."""
    waits, chosen = len(only_written(folder)), settings(folder)
    if waits and noctq_harness.several(chosen) and any(drafts(p) for p in only_written(folder)):
        return f'有 {waits} 張的初稿寫好了，還沒有合成。' + ('按「開始訓練」會接著合成，然後訓練。' if chosen['寫完就訓練'] and all(map(words_of, pictures(folder))) else '按「檢查有沒有寫錯」會接著合成。')
    go = '按「開始訓練」會接著檢查，然後訓練。' if chosen['寫完就訓練'] and all(map(words_of, pictures(folder))) else '按「檢查有沒有寫錯」會接著做。'
    return f'有 {waits} 張寫好了，還沒有檢查。{go}' if waits else ''


def drop_doubts(folder):
    """Take every phrase that seems wrong out of the descriptions."""
    found = checks(folder)
    for path in pictures(folder):
        words = words_of(path)
        if wrong := doubts(words, found.get(path.name))[1]:
            keep_old(path, words)
            put(path.with_suffix('.txt'), without(words, {said for said, _ in wrong}))


def unchecked(folder):
    """The pictures with words that were not compared with the picture yet."""
    known = checks(folder)
    return [p for p in pictures(folder) for words in (words_of(p),) if words and not doubts(words, known.get(p.name))[0]]


def size_for(size, edge):
    """Its own shape, about edge x edge pixels, both sides a multiple of 32. A small picture grows at most twice: more would only teach the blur.
    A picture that keeps its size goes up to the next multiple, so nothing of it gets smaller."""
    scale = min(2.0, edge / (size[0] * size[1]) ** .5)
    whole = math.ceil if scale == 1 else round
    return tuple(max(256, whole(side * scale / 32) * 32) for side in size)


def edge_for(size, chosen):
    """The side of a square with as many pixels as this picture is learned with. By itself: what the picture has, within OWN_EDGE. A width and height count as their pixels."""
    own = chosen['圖片邊長']
    return math.prod(map(int, own.split('x'))) ** .5 if isinstance(own, str) else int(own) or min(OWN_EDGE[1], max(OWN_EDGE[0], (size[0] * size[1]) ** .5))


def version(path):
    """The file, and what tells it from another one that gets its name later. The page asks for every picture every two seconds, so what was read once is kept."""
    about = path.stat()
    return str(path), about.st_mtime_ns, about.st_size


def late(path):
    """Whether a PNG has notes behind its pixels, where its orientation may be."""
    pixels = False
    with open(path, 'rb') as file:
        file.seek(8)
        while len(head := file.read(8)) == 8:
            if pixels and head[4:] in (b'eXIf', b'tEXt', b'zTXt', b'iTXt'):
                return True
            pixels = pixels or head[4:] == b'IDAT'
            file.seek(int.from_bytes(head[:4], 'big') + 4, 1)
    return False


@functools.lru_cache(maxsize=8192)
def _shape(path, *_version):
    with Image.open(path, formats=list(KINDS)) as image:
        # A PNG decodes all of itself to look behind its pixels too. Without notes there, the header is enough, as with the other kinds.
        notes = image.getexif() if image.format != 'PNG' or late(path) else Image.Image.getexif(image)
        return image.size[::-1] if notes.get(0x0112, 1) >= 5 else image.size


def shape(path):
    """Width and height of the upright picture."""
    return _shape(*version(path))


def seen(path):
    """The same, and (1, 1) for a picture that nobody can read. The page still shows it, so that the person can take it out."""
    try:
        return shape(path)
    except (OSError, ValueError, SyntaxError):
        return 1, 1


def broken(path):
    """Whether nobody can read this picture, now or later. A file that is held or gone at this moment is another matter."""
    try:
        opened(path)
    except MemoryError:
        return False
    except Exception as exc:  # Pillow has many words for it, and none of them has the number of a system error.
        return getattr(exc, 'errno', None) is None
    return False


_settings = threading.RLock()  # The page asks and writes at once. Another process is kept out by put() and got().


def put(path, text):
    """Write a small file in one go: who reads it meanwhile gets the old one or the new one, never half of it."""
    fresh = path.with_name(f'{path.name}.{uuid.uuid4().hex[:8]}.tmp')
    try:
        fresh.write_text(text, 'utf-8')
        shift(fresh, path)
    except (OSError, ValueError):
        fresh.unlink(missing_ok=True)
        raise


def shift(source, target):
    """Rename a file. Somebody may read it at this moment, so this is tried for a second."""
    for last in [False] * 40 + [True]:
        try:
            return os.replace(source, target)
        except PermissionError:
            if last:
                raise
            time.sleep(.025)


def got(path):
    """The text of such a file. While it changes hands, or a virus scanner reads it, Windows lets nobody in for a moment."""
    for _ in range(200):
        try:
            return path.read_text('utf-8-sig')
        except PermissionError:
            time.sleep(.025)
    return path.read_text('utf-8-sig')


def fresh():
    """What a new training begins with. The choice of the person counts, as long as the settings file has that model."""
    own = noted(HOME / FRESH)
    models = [name if (name := still(own.get(key))) in LOOKERS and (name != OTHER_CLIP or CONFIG.helper_clip) and (name != OLLAMA or CONFIG.vision_model) else still(DEFAULTS[key]) for key in MODELS]
    thoughts = {key: own[key] if isinstance(own.get(key), dict) else {} for key in THOUGHTS}
    return {**dict(zip(MODELS, models)), **thoughts, **({'自動修正': measured(models[1]), '寫幾份': at_first(*models)} if own else {})}


def settings(folder):
    """The settings of a style. Zero means: work it out from the number of pictures. ValueError when the file is broken."""
    path = folder / SETTINGS
    try:
        with _settings:
            own = json.loads(got(path)) if path.exists() else fresh()
    except ValueError as exc:
        raise ValueError(f'{SETTINGS} 的格式有誤：{exc}') from None
    if path.exists():
        own = {'去背': False, '描述模型': BUILT_IN, '描述長度': 'usual', '自動修正': False, '寫幾份': 1, **own}  # A training from before these settings stays what it was.
    values = {**DEFAULTS, **own}
    if '檢查模型' not in own:
        values['檢查模型'] = values['描述模型']  # Until somebody chooses another one, the model that writes also checks.
    values |= {k: still(values[k]) for k in ('描述模型', '檢查模型')}
    values['left'] = {'words': [], 'cut': [], **noted(folder / LEFT)}
    values['代號'] = values['代號'] or 'NQ' + (re.sub(r'[^A-Za-z0-9]', '', folder.name)[:12].upper() or 'STYLE')
    if not path.exists():
        put(path, json.dumps({k: values[k] for k in DEFAULTS}, ensure_ascii=False, indent=2))
    steps = int(values['步數']) or max(600, min(2000, len(taught(folder, values)) * 100))
    return {**values, 'steps': steps, 'every': int(values['每幾步存一份']) or max(100, round(steps / 4 / 50) * 50),
            'look': f"{values['代號']}，{values['畫風說明']}"}


def both(was, new):
    """One model does both until somebody chooses another one for the check."""
    return {**new, '檢查模型': new['描述模型']} if '描述模型' in new and '檢查模型' not in new and was['檢查模型'] == was['描述模型'] else new


def levels_in(value):
    return isinstance(value, dict) and all(tag in CONFIG.large.values() and isinstance(level, str) for tag, level in value.items())


def change_fresh(new):
    """Choose what a new training begins with. Those that exist stay as they are. ValueError when it cannot be used."""
    with _settings:
        was = fresh()
        values = {key: was[key] for key in (*MODELS, *THOUGHTS)}
        for key, value in both(was, new).items():
            if key not in values or not (levels_in(value) if key in THOUGHTS else value in CHOICES[key]):
                raise ValueError(f'「{key}」的內容不能用。')
            values[key] = {**values[key], **value} if key in THOUGHTS else value
        HOME.mkdir(parents=True, exist_ok=True)
        put(HOME / FRESH, json.dumps(values, ensure_ascii=False, indent=2))


def change(folder, new):
    """Write settings of the person. ValueError when one of them cannot be used."""
    with _settings:
        _change(folder, new)


def _change(folder, new):
    was, path = settings(folder), folder / SETTINGS
    new, values = both(was, new), json.loads(got(path))
    for key, value in new.items():
        if key not in DEFAULTS:
            raise ValueError('沒有這項設定：' + str(key))
        if key in ('考題', '不去背'):  # A picture that was removed may come back, so its name may stay.
            good = isinstance(value, list) and all(fair(v) and ((folder / v).is_file() or v in values.get(key, [])) for v in value)
        elif key in THOUGHTS:
            good = levels_in(value)
            value = {**values.get(key, {}), **value} if good else value
        elif key == '略過的指示':
            good = isinstance(value, list) and {*map(str, value)} <= {*noctq_harness.OPTIONAL}
        elif key == '試畫':
            good = isinstance(value, list) and value and all(isinstance(v, str) and v.strip() for v in value)
        elif isinstance(DEFAULTS[key], bool):
            good = isinstance(value, bool)
        elif key in CHOICES:
            good = value in CHOICES[key]
        elif key == '圖片邊長' and isinstance(value, str):
            good = re.fullmatch(r'[1-9]\d{0,4}x[1-9]\d{0,4}', value)
        elif isinstance(DEFAULTS[key], str):
            good = isinstance(value, str) and (bool(value.strip()) or key in ('描述方向', '必寫項目'))
        else:
            least = 0 if key in ('步數', '每幾步存一份', '圖片邊長') else 1e-9
            good = type(value) in (int, float) and least <= value < 1e6 and (key == '學習速度' or value == int(value))
        if not good:
            raise ValueError(f'「{key}」的內容不能用。')
        if key in ('考題', '不去背'):
            for file in set(value) ^ set(values.get(key, [])):
                if fair(file) and (folder / file).is_file():  # The older names may come from a file of somebody else.
                    os.utime(folder / file)  # The training that exists did not follow this choice, so the next step is a new one.
        values[key] = value
    put(path, json.dumps(values, ensure_ascii=False, indent=2))


@guarded
def leave(folder, **files):
    """Do without these pictures from now on. words=[file, ...], cut=[file, ...]"""
    put(folder / LEFT, json.dumps({**settings(folder)['left'], **files}, ensure_ascii=False, indent=1))


# ---------- what the training made ----------
def versions(name):
    """{training: [(steps, file name)]}. Every training has its own number, so a style that is in use never changes by itself."""
    mark, found = re.compile(re.escape(name) + r'-v(\d+)-(\d+)\.safetensors'), {}
    for path in LORAS.glob('*.safetensors') if LORAS.is_dir() else ():
        if m := mark.fullmatch(path.name):
            found.setdefault(int(m[1]), []).append((int(m[2]), path.name))
    return found


def saved(name):
    """[(steps, file name)] of the newest training, fewest steps first."""
    found = versions(name)
    return sorted(found[max(found)]) if found else []


def mark(*parts):
    return hashlib.sha256('\n'.join(parts).encode()).hexdigest()[:8]


def told(folder):
    """{mark of a scene and a style: the words that it is drawn with}. All results of a scene have the same words, or they could not be compared."""
    try:
        kept = json.loads((folder / TRIALS / TOLD).read_text('utf-8'))
        return kept if isinstance(kept, dict) else {}
    except (OSError, ValueError):
        return {}


def trials(folder, chosen, file):
    """The file names of all scenes drawn with one result. Other words are another picture.

    A scene that nobody has written out yet has the name of an older trial: small, and drawn with the short words."""
    known, look, name = told(folder), chosen['look'], Path(file).stem if file else 'none'
    return [f"{name}-{mark(known[key], look, 'full size') if (key := mark(words, look)) in known else key}.jpg" for words, _ in scenes(folder, chosen)]


def next_step(name):
    """open: needs pictures. describe, cut, train, try: what is missing next. pick: all is done."""
    folder, files = HOME / name, saved(name)
    found = pictures(folder)
    if not found:
        return 'open'
    chosen = settings(folder)
    if any(not words_of(p) and p.name not in chosen['left']['words'] for p in found):
        return 'describe'
    if uncut(folder, chosen) and not chosen['寫完就訓練']:  # Then the training makes them itself, and the person wants no stop before it.
        return 'cut'
    masks = [mask[0] for p in taught(folder, chosen) if is_cut(p, chosen) and (mask := mask_of(p))]
    newest = max(p.stat().st_mtime for p in (*found, *(q.with_suffix('.txt') for q in found if words_of(q)), *masks))
    if not files or newest > max((LORAS / f).stat().st_mtime for _, f in files):
        return 'train'
    wanted = [name for f in (None, *(f for _, f in files)) for name in trials(folder, chosen, f)]
    return 'pick' if all((folder / TRIALS / w).exists() for w in wanted) else 'try'


def mark_of(folder, chosen):
    """Another one when a picture, its words, its cutout or a setting of the training changed. Then it cannot go on."""
    learned = [[p.name, words_of(p), p.stat().st_mtime_ns, (m := is_cut(p, chosen) and mask_of(p)) and m[0].stat().st_mtime_ns] for p in taught(folder, chosen)]
    told = [CONFIG.unet, CONFIG.clip, *(chosen[k] for k in ('steps', 'look', '學習速度', '容量', '圖片邊長', '去背')), *([chosen['偏重']] if chosen['偏重'] != DEFAULTS['偏重'] else ()), learned]  # A training from before this choice can still go on.
    return hashlib.sha256(json.dumps(told, ensure_ascii=False).encode()).hexdigest()


def rest(folder, chosen):
    """The training that was cut off, or None: its last step, and whether everything is still as it was."""
    try:
        kept = json.loads(got(folder / RESTING))
        if (folder / REST).is_file():
            return {'step': kept['step'], 'steps': kept['steps'], 'same': kept['mark'] == mark_of(folder, chosen)}
    except (OSError, ValueError, KeyError):
        pass
    return None


# ---------- the running training ----------
_noted, _unsaved, _noting = {}, {}, threading.RLock()  # What this process noted last, and what of it is not in the file yet.


def state():
    for _ in range(40):
        try:
            return {**json.loads((HOME / 'run.json').read_text('utf-8')), **_unsaved}
        except PermissionError:  # It is being replaced right now. Without it the run would look as if it were gone.
            time.sleep(.01)
        except (OSError, ValueError):
            break
    return dict(_noted) if _noted.get('pid') == os.getpid() and (HOME / 'run.json').exists() else {}  # Another program holds the file. What this run noted last is as good.


def note(**fields):
    """Add to what is known about the run. A reader never sees half a file.

    A full disk, or another program that holds the file, never ends the run that notes this: the page shows what was before, and the next note brings all of it."""
    global _noted
    with _noting:
        HOME.mkdir(parents=True, exist_ok=True)
        fresh, path = HOME / f'run-{os.getpid()}.tmp', HOME / 'run.json'
        _noted = {**state(), **fields}
        mine = _noted.get('pid') == os.getpid()
        try:
            with fresh.open('w', encoding='utf-8') as file:
                json.dump(_noted, file, ensure_ascii=False)
                file.flush()
                os.fsync(file.fileno())  # Or a power cut leaves it empty, and nobody takes the training up.
            for _ in range(20):
                try:
                    os.replace(fresh, path)
                    return _unsaved.clear()
                except PermissionError:  # Somebody reads it right now.
                    time.sleep(.05)
        except OSError:
            if not mine:
                raise
        if mine:
            _unsaved.update(fields)


def keep_curve(name, number, curve):
    """The error of this training stays with what it was made with, so that it can be looked at when another one runs."""
    path = HOME / name / RECIPES / f'{name}-v{number}.json'
    try:
        put(path, json.dumps({**json.loads(got(path)), '誤差': curve}, ensure_ascii=False, indent=2))
    except (OSError, ValueError, TypeError):  # It is only there to be looked at. What stands in the file is worth more.
        pass


def curve_of(name, number):
    """[[step, error]] of this training. The run that is noted has it complete. [] for one of an older release."""
    now = state()
    if now.get('name') == name and now.get('version') == number and now.get('curve'):
        return now['curve']
    known = noted(HOME / name / RECIPES / f'{name}-v{number}.json')
    return known.get('誤差') or [] if isinstance(known, dict) else []


def begin(name, step, pid, again=None, phase=None, files=()):
    """again: see take_up(). For the person it is still the same run then, so what is known about it stays.

    All that take_up() needs is in this first note, because a run may be cut off before it says anything itself.
    trying: the steps of the result that is drawn right now, 0 for the model without any, or None. It needs ComfyUI then, also in the middle of a training. version: the number of the training that is being made.
    old: when all are done anew, those that still have what was there before.
    were: a mark of the words of every picture that was asked for, so that what a person types until its turn comes is told apart.
    doing: when several pictures may be in work at once, each of them with what is done with it, the oldest first. file, since and usual are those of the oldest then, and counted is when left was."""
    now, onward = running(), ONWARD in files
    if now and now['pid'] == pid:
        return  # The page wrote it already, and it may hold a wish to stop.
    if not again:
        anew()
    if all((was := state()).get(k) for k in ('curve', 'name', 'version')):
        keep_curve(was['name'], was['version'], was['curve'])
    old = pictures(HOME / name) if files == (ALL,) and not again else []
    named = [HOME / name / f for f in files if f not in (ALL, ONWARD)]
    note(name=name, step=step, pid=pid, key=process_key(pid), began=time.time(), away=0, gone=None, done=0, total=0, left=None, after=0, phase=phase, curve=[], file=None, again=again, trying=None, version=None, waiting=False, ended=False, failed=False, tells=False, text='準備中',
         whole=files in ((), (ALL,), (ONWARD,)), onward=onward,
         **({} if again else {'joined': 0, 'mark': None, 'doing': [], 'old': [p.name for p in old], 'were': {p.name: mark(words_of(p)) for p in (*old, *named)}, 'alone': step == 'describe'}),
         **({} if onward or again else {'odd': [], 'missed': {}}), **({} if (onward or again) and state().get('name') == name else {'gave_up': []}))  # What it had to do without is still true when it goes on.


def anew():
    """What was said to the run before this one does not hold any more."""
    for left in ('stop', 'asked', 'dropped'):
        (HOME / left).unlink(missing_ok=True)


def running():
    """The run that is going on, or None."""
    now = state()
    return now if now.get('key') and not now.get('ended') and process_key(now['pid']) == now['key'] else None  # Without a key it was gone before anybody could note it.


def ask_for(step, file):
    """Add one picture to the run that is going on. Lines are only ever added, so the run counts how many it has done."""
    stands = mark(words_of(HOME / state()['name'] / file))
    with (HOME / 'asked').open('a', encoding='utf-8') as line:
        line.write(json.dumps([step, file, stands], ensure_ascii=False) + '\n')


def asked():
    """[(step, file, mark of its words)] that joined the run, in their order. An older workbench writes no mark."""
    try:
        return [(*json.loads(line), None)[:3] for line in (HOME / 'asked').read_text('utf-8').splitlines()]
    except (OSError, ValueError):  # Nothing joined, or a line is half written.
        return []


def drop(places):
    """Take pictures out of the line, by their places in asked(). Nothing moves there, because the run counts how many it has done."""
    with (HOME / 'dropped').open('a', encoding='utf-8') as line:
        line.write(''.join(f'{n}\n' for n in places))


def dropped():
    """The places in asked() that a person took out."""
    try:
        return {int(n) for n in (HOME / 'dropped').read_text('utf-8').split()}
    except (OSError, ValueError):
        return set()


def in_line(now):
    """[(place, step, file)] that joined the run and still wait."""
    gone, begun = dropped(), now.get('joined') or 0
    return [(n, step, file) for n, (step, file, _) in enumerate(asked()) if n >= begun and n not in gone]


def last(name):
    """The run for the page: going on, ended, or cut off."""
    now = state()
    if now.get('name') != name:
        return None
    going = running() is not None
    if not going and not now.get('ended'):
        now = state()  # It may have ended between the two looks. That is not a run that was cut off.
    view = {k: now.get(k) for k in ('step', 'whole', 'done', 'total', 'left', 'text', 'missed', 'tells')}
    if not going and not now.get('ended'):
        again = '再按一次會接著做。'
        if trained(now):
            again = '訓練已經做完，只差試畫。按「試畫比較」會接著畫。'
        elif now.get('step') == 'train':
            kept = rest(HOME / name, settings(HOME / name))
            again = '可以從存好的地方接著練。' if kept and kept['same'] else '圖片、描述或設定改過了，請重新訓練。' if kept else '請重新訓練。'
        elif waits := not_new(now) + left_over(HOME / name):
            again = waits
        return {**view, 'going': False, 'failed': True, 'text': '上次沒有做完就中斷了。' + again}
    if going:
        view |= {'elapsed': (now.get('gone') or time.time()) - now['began'] - now.get('away', 0), **{k: now.get(k) for k in ('began', 'after', 'phase', 'curve', 'trying', 'version')}}
        waits = in_line(now)
        view |= {'waits': [file for _, _, file in waits], 'places': [[n, file] for n, _, file in waits], 'key': now['key']}
        if now.get('file'):  # One picture after the other. It takes a while, so the page shows for how long already.
            spent, usual = time.time() - now['since'], now.get('usual')
            view |= {'file': now['file'], 'spent': spent, 'usual': usual, 'left': now['left'] and now['left'] - min(spent, usual or 0)}  # With several descriptions a picture takes minutes.
            if rows := now.get('doing'):
                view['doing'] = [{'file': row['file'], 'text': row['text'], 'spent': time.time() - row['since'], 'usual': row['usual']} for row in rows]
                view['left'] = now['left'] and max(0, now['left'] - (time.time() - now['counted']))
    return {**view, 'going': going, 'failed': bool(now.get('failed')), 'stopping': going and (HOME / 'stop').exists()}


def not_new(now):
    """How many descriptions were still to be written anew, when all of them were. '' for none."""
    return f"還有 {len(now['old'])} 張是原來的描述。" if now.get('step') == 'describe' and now.get('old') else ''


def trained(now):
    """Whether this run made all steps of a training, so that only the trial pictures are left."""
    return now.get('step') == 'train' and (now.get('phase') == 'try' or now.get('phase') == 'train' and 0 < now['total'] <= now['done'])


def ended():
    """How the last run ended, for a page that waits in the background. None before the first one."""
    now = state()
    if not now.get('name') or not (HOME / now['name']).is_dir():  # A training that was deleted leaves the note of its run behind.
        return None
    at, began = (HOME / 'run.json').stat().st_mtime, now.get('began')  # Its last note was that of its end.
    failed, stopped = bool(now.get('failed')) or not now.get('ended'), str(now.get('text')).startswith('已停止')
    return {'name': now['name'], 'step': now.get('step'), 'failed': failed, 'stopped': stopped, **({'text': last(now['name'])['text']} if failed and not stopped else {}),
            'at': at, 'seconds': max(0, at - began - (now.get('away') or 0)) if began else None}


def made_at(name):
    """When the newest training of this name kept its last result. None before the first one."""
    try:
        return max((LORAS / file).stat().st_mtime for _, file in saved(name))
    except (ValueError, OSError):
        return None


def neutral(folder):
    """The settings of a training that tell nothing of what is trained, for how_far(). Each value is a number, yes or no, or a word out of a list of the program or of the settings file.

    Left out on purpose, and not even told to be there: the code, the look, the wishes, the items, the pictures that are kept back or stay whole, and the scenes."""
    if not (folder / SETTINGS).is_file():
        return None
    try:
        chosen = settings(folder)
    except ValueError:
        return None
    said = {key: chosen[key] for key in CHOICES if chosen.get(key) in CHOICES[key]}
    said |= {key: chosen[key] for key in ('寫幾份', '補寫句數', '步數', '每幾步存一份', '圖片邊長', '學習速度', '容量') if type(chosen.get(key)) in (int, float)}
    said |= {key: chosen[key] for key in ('自動修正', '純提示', '去背', '寫完就訓練') if type(chosen.get(key)) is bool}
    for model, thought in zip(MODELS, THOUGHTS):
        kept = chosen.get(thought)
        level = kept.get(CONFIG.large.get(said.get(model))) if isinstance(kept, dict) else None
        said[thought] = level if level in noctq_effort.ORDER else 'off'
    off = chosen.get('略過的指示')
    return {**said, '略過的指示': [key for key in noctq_harness.OPTIONAL if key in off] if isinstance(off, list) else []}


def how_far():
    """How far the run is, for somebody who looks after the workbench and must not see what is trained.

    Only numbers, step and phase out of a fixed list, and the settings that neutral() picks. No name, no file, no words and no message: what is not picked here never leaves."""
    now, going = state(), running() is not None
    if not now.get('name'):
        return {'going': False}
    number = lambda value: value if isinstance(value, (int, float)) and not isinstance(value, bool) else None
    curve = [[number(step), number(loss)] for step, loss in now.get('curve') or []]
    began = number(now.get('began'))
    return {
        'going': going, 'ended': bool(now.get('ended')), 'failed': bool(now.get('failed')), 'stopped': str(now.get('text')).startswith('已停止'),
        'step': now.get('step') if now.get('step') in (*ONE_BY_ONE, 'train', 'try') else None, 'phase': now.get('phase') if now.get('phase') in ('ready', 'train', 'try') else None,
        **{key: number(now.get(key)) for key in ('done', 'total', 'left', 'after')}, 'began': began,
        'elapsed': (number(now.get('gone')) or time.time()) - began - (number(now.get('away')) or 0) if going and began else None,
        'loss': curve[-1] if curve else None, 'curve': curve, 'stopping': going and (HOME / 'stop').exists(), 'settings': neutral(HOME / now['name']) if fair(now['name']) else None}


def halt():
    """Stop the run. Its process may be gone already: then the next look must not take it up."""
    (HOME / 'stop').touch()
    if LEASE.kept() == 'vision':  # The run has not come to the card yet. What an earlier one left goes too. The model of a conversation stays.
        LEASE.cool()


def steer(what):
    """Stop the run, or go on with the last one, for the same reader as how_far(). '' when that was done, or a word out of a fixed list that says why not.

    going on is what the person gets by pressing once more after a stop: what is done stays, and nothing else begins."""
    now, going = state(), running() is not None
    if what == 'stop':
        if not going and (now.get('ended') or not now.get('name')):
            return 'still'
        halt()  # Also when its process is gone, or the next look would take it up.
        return ''
    if going:
        return 'going'
    if not now.get('pid') or not now.get('whole') or 'again' not in now or not fair(now.get('name')) or not (HOME / now['name']).is_dir():
        return 'nothing'
    if now.get('ended') and not now.get('failed') and not str(now.get('text')).startswith('已停止'):
        return 'done'
    step, files, phase, why = onward(now)
    if why:
        return 'changed'
    if now.get('ended'):  # What was asked for meanwhile, and what did not work, was of that run. A press of the person begins without both of them too.
        anew()
        note(joined=0, gave_up=[])
    else:  # It broke off, so what was asked for meanwhile still waits. See take_up().
        (HOME / 'stop').unlink(missing_ok=True)
    start(now['name'], step, *files, again=[progress(HOME / now['name'], now), 0], phase=phase)
    return ''


def start(name, step, *files, **more):
    folder = HOME / name
    command = [sys.executable, '-X', 'utf8', str(TOOL), step, name, *files]
    with (folder / LOG).open('ab') as log:
        made = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log, stderr=log, cwd=ROOT,
                                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0) | getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0))
    begin(name, step, made.pid, files=files, **more)
    return made


def progress(folder, now):
    """A number that is another one as soon as a run got anything done. So a fault that comes back every time is told from one that comes now and then."""
    known, made = checks(folder), (*(folder / CUTOUTS).glob('*.png'), *(folder / TRIALS).glob('*.jpg'))
    return sum(bool(words_of(p)) + bool((known.get(p.name) or {}).get('words')) + len(drafts(p).get('words') or ()) / 1000 for p in pictures(folder)) + len(made) - len(now.get('old') or ()) + noted(folder / RESTING).get('step', 0)


def onward(now):
    """(the step, its files, its phase, why not) for whoever goes on with this run from where it was."""
    folder, step, phase, why = HOME / now['name'], now['step'], None, ''
    files = [ALL] if now.get('old') and step in ONE_BY_ONE else []
    if trained(now):
        step = 'try'
    elif step == 'train' and now.get('alone') and not now.get('phase'):
        step = 'describe'  # It was between the words and the training. That way it finds what is still missing.
    elif step == 'train' and (now.get('phase') or now.get('onward')):
        chosen, phase = settings(folder), now.get('phase') and 'ready'
        kept = rest(folder, chosen)  # It may be of an older training, which learned something else. Then this one begins anew.
        files = [ONWARD] if kept and kept['same'] else []
        if now.get('mark') != mark_of(folder, chosen) if phase else not files:  # Without a phase it broke off before it noted any.
            why = '訓練中斷了。圖片、描述或設定改過了，所以沒有自己接著練，請重新訓練。'
    return step, files, phase, why


def take_up(here=False):
    """Go on with a run that broke off, in a new process: after a crash, a power cut or a restart of Windows. True when one began.

    The workbench looks for a run whose process is gone. One that fails during its training calls this itself, because its process may have lost the card. That is here.
    What was done is kept, so it goes on from there. Three times without anything new are enough. After a stop or a change it is left to the person."""
    now = state()
    if not now.get('pid') or now.get('ended') or not now.get('whole') or 'again' not in now or (HOME / 'stop').exists() or not (HOME / now['name']).is_dir():
        return False
    if not here and (running() or time.time() - (HOME / 'run.json').stat().st_mtime > LATELY):
        return False
    step, files, phase, why = onward(now)
    done = progress(HOME / now['name'], now)
    at, tries = now['again'] or (None, 0)
    tries = tries + 1 if done == at else 1
    if tries > 3:
        why = f'同一個地方中斷了 3 次，所以停下來。原因在這個訓練的「{LOG}」。做好的部分都留著。'
    if why:
        if not here:  # Otherwise the run tells itself what went wrong.
            note(ended=True, failed=True, text=why)
        return False
    start(now['name'], step, *files, again=[done, tries], phase=phase)
    return True


def adopt(model):
    """Keep the large model of a run that has just ended, for the next press. True when it stays.

    The process of the run does not stay for that, because it holds the log in the folder of the training. It passes the card on as soon as this stands first in line."""
    if not CONFIG.keep_model_seconds or model not in CONFIG.large.values():
        return False

    def check():  # The model is gone when the card is with anybody else. To wait would only cost them what they have loaded, and the line would make a training lend the card.
        now = LEASE.describe()
        if LEASE.kept() or now['state'] != 'free' and (now['state'], now['mine'], now['kept']) != ('warm', True, 'vision'):
            raise LeaseBusy()
    try:
        check()
        with LEASE.hold('vision', wait=5, check=check, uses=noctq_names.asked(model), model=model) as held:
            if (HOME / 'stop').exists() or not noctq_ollama.there(model):  # The stop came in the last moment of the run.
                noctq_ollama.unload(held.model or model)
                return False
            held.keep(CONFIG.keep_model_seconds, lambda: noctq_ollama.unload(model), model, '留給訓練圖的描述')
            return True
    except LeaseBusy:  # Somebody else was first, and the run has unloaded it for them.
        return False


# ---------- for the page ----------
def pixels(folder, chosen):
    """Millions of pixels in one step, on average."""
    sizes = [size_for(size, edge_for(size, chosen)) for size in map(seen, taught(folder, chosen)) if size != (1, 1)]
    return sum(w * h for w, h in sizes) / max(1, len(sizes)) / 1e6


def expected(folder, chosen, done=0):
    """Seconds for the steps that are left, and for the trial pictures that are not there yet: each result is drawn when it is kept, and the last one at the end. Loading the models comes on top."""
    known, coming = state(), -(-chosen['steps'] // chosen['every']) - done // chosen['every'] if done < chosen['steps'] else 0
    there = [None, *(file for _, file in saved(folder.name) if done)]  # Those of an earlier training have nothing to do with a new one.
    missing = sum(not (folder / TRIALS / t).exists() for file in there for t in trials(folder, chosen, file)) + coming * len(scenes(folder, chosen))
    return (chosen['steps'] - done) * known.get('pace', PACE) * pixels(folder, chosen), missing * known.get('draw', DRAW) + max(0, coming - 1) * SWAP


def minutes(folder, chosen, done=0):
    return round(sum(expected(folder, chosen, done)) / 60) + 2


def listed():
    HOME.mkdir(parents=True, exist_ok=True)
    folders = sorted((p for p in HOME.iterdir() if p.is_dir() and fair(p.name)), key=lambda p: -p.stat().st_mtime)
    now = running()
    found = {p.name: pictures(p) for p in folders}
    return {'styles': [{'name': name, 'pictures': len(files), 'bytes': sum(f.stat().st_size for f in files), 'made': made_at(name)} for name, files in found.items()], 'running': now and now['name'],
            **({'run': {**{k: now.get(k) for k in ('name', 'step', 'file', 'text', 'done', 'total')}, 'key': now['key'], 'stopping': (HOME / 'stop').exists(),
                            'waits': [{'place': n, 'step': step, 'file': file} for n, step, file in in_line(now)]}} if now else {}),
            'last': None if now else ended()}


def lately(folder, run, columns):
    """[(trial picture, steps, number of its scene)], the newest first, for the page of a run that draws them. Until a new training has kept something, the results are of an earlier one."""
    if not run or not run['going'] or run.get('step') not in ('train', 'try') or run['phase'] != 'try' and run['version'] != max(versions(folder.name), default=0):
        return []
    found = [(p, c['steps'], n) for c in columns for n, p in enumerate(c['pictures']) if p]
    return sorted(found, key=lambda one: (folder / TRIALS / one[0]).stat().st_mtime_ns, reverse=True)


def detail(name):
    # Read the run first. When it says that it has ended, everything that it wrote is in what is read after it.
    run = last(name)
    folder, files = HOME / name, saved(name)
    chosen, known, asked, better, half = settings(folder), checks(folder), told(folder), noted(folder / FIXES), noted(folder / HALF)
    made, waiting, asks, says = noted(folder / MERGED), {p.stem for p in (folder / DRAFTS).glob('*.json')}, noted(folder / HINTS), noted(folder / SAID)
    rows = []
    for path in pictures(folder):
        size = seen(path)
        mask = mask_of(path) if is_cut(path, chosen) else None
        words = words_of(path)
        checked, wrong = doubts(words, known.get(path.name))
        rows.append({'file': path.name, 'words': words, 'checked': checked, 'doubts': wrong, 'fixes': fixes(words, better.get(path.name)), 'merged': merged_from(words, made.get(path.name), drafts(path) if path.name in waiting and not checked and noctq_harness.several(chosen) else {}), 'older': older(path), 'half': bool(words) and half.get(path.name) == words, 'hint': (waits := asks.get(path.name, '')), 'said': (follows := told_by(words, better.get(path.name))), 'told': waits or says.get(path.name, follows),
                     'odd': better[path.name].get('odd', []) if follows else [], 'asked': bool(follows and better[path.name].get('asked', True)), 'size': size, 'small': min(size) < SMALL, 'learned': size_for(size, edge_for(size, chosen)), 'made': path.stat().st_mtime_ns,
                     'cut': mask and {'found': mask[1] >= FOUND, 'made': str(mask[0].stat().st_mtime_ns)}})
    columns = [{'file': file, 'steps': steps, 'pictures': [p if (folder / TRIALS / p).exists() else None for p in
                                                           trials(folder, chosen, file)]}
               for steps, file in ((0, None), *files)]
    if run:
        run['trials'] = lately(folder, run, columns)
    other, kept = running(), rest(folder, chosen)
    if kept:
        kept['minutes'] = minutes(folder, chosen, min(kept['step'], chosen['steps']))
    return {'name': name, 'rest': kept, 'points': points(folder, chosen), 'harness': noctq_harness.shown(chosen), 'sent': noctq_harness.sent(chosen), 'measured': measured(chosen['檢查模型']), 'pictures': rows, 'settings': {k: chosen[k] for k in DEFAULTS}, 'uncut': [p.name for p in uncut(folder, chosen)], 'steps': chosen['steps'], 'look': chosen['look'],
            'scenes': [{'words': words, 'text': asked.get(mark(words, chosen['look'])), 'file': path and path.name} for words, path in scenes(folder, chosen)], 'minutes': minutes(folder, chosen), 'next': next_step(name), 'run': run, 'results': columns if files else [], 'curve': curve_of(name, max(versions(name))) if files else [],
            'elsewhere': other['name'] if other and other['name'] != name else None, 'asked': noctq_asked.files(questions(), name)}


def needed(name):
    """What this training needs from here to its end, see noctq_needs. The models for the descriptions count only as long as there are some to do."""
    folder = HOME / name
    chosen, writes = settings(folder), next_step(name) in ('open', 'describe')
    checks_too = not noctq_harness.plain(chosen) and (writes or chosen['寫完就訓練'] and only_written(folder))
    return noctq_needs.look(chosen['描述模型'] if writes else None, chosen['檢查模型'] if checks_too else None)


def chosen_models():
    """What the page of the models shows: each of them, what every training has chosen, the newest first, and what a new training begins with."""
    def choice(own):
        return {'writer': own['描述模型'], 'checker': own['檢查模型'], 'writer_thinks': own['描述思考'], 'checker_thinks': own['檢查思考']}
    trainings = []
    for folder in sorted((p for p in HOME.iterdir() if p.is_dir() and fair(p.name)) if HOME.is_dir() else (), key=lambda p: -p.stat().st_mtime):
        try:
            own = settings(folder) if (folder / SETTINGS).exists() else fresh()
        except (ValueError, OSError):
            continue  # The window of the training says what is wrong with its settings.
        trainings.append({'name': folder.name, **choice(own)})
    return {'models': noctq_needs.every(), 'trainings': trainings, 'fresh': choice(fresh())}


async def ask_levels(model):
    """Ask an engine which levels of thinking one of its models has. The engine starts for it when it is closed. No model is loaded."""
    async with ClientSession() as session:
        if model not in CONFIG.basalt_models:
            return await noctq_ollama.learn(session, model)
        async with LEASE.hold_async('vision', wait=HELPER_WAIT, uses=noctq_names.asked(model)) as held:  # Else two could start it at once, or this one could end it while somebody uses it.
            if held.model:  # The question before left it for a while. It still leaves then, and nobody else looks after it.
                held.keep(max(1, held.left), lambda: noctq_ollama.unload(held.model), held.model)
            await noctq_ollama.learn(session, model)


def add(folder, file, data):
    """Keep the picture as it came. The same picture is not added twice."""
    try:
        with Image.open(io.BytesIO(data), formats=list(KINDS)) as image:
            kind = KINDS.get(image.format)
            image.load()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        kind = None
    if not kind:
        raise ValueError('請選 PNG、JPG 或 WebP 圖片。')
    if any(p.stat().st_size == len(data) and p.read_bytes() == data for p in pictures(folder)):
        return None
    stem = FORBIDDEN.sub('', Path(str(file)).stem).strip('. ')[:80] or 'picture'
    target = free_stem(folder, stem)
    (folder / (target + kind)).write_bytes(data)
    return target + kind


def free_stem(folder, stem):
    """The words have the same stem as their picture, so no two pictures may share one."""
    taken, target, n = {p.stem.lower() for p in folder.iterdir()}, stem, 2
    while target.lower() in taken:
        target, n = f'{stem}-{n}', n + 1
    return target


def namesakes(folder, file):
    """The other pictures here that have their words in the same file: a.jpg beside a.png."""
    return [p.name for p in folder.glob(glob.escape(Path(file).stem) + '.*') if p.suffix.lower() in SUFFIXES and p.name.lower() != file.lower() and p.stem.lower() == Path(file).stem.lower()]


def room_for(aside, file, folder):
    """Another picture was removed under this name before, or under this name with another ending. It gets a name of its own, so that neither loses its words."""
    stem = Path(file).stem
    words, there = stem + '.txt', aside / file
    same = noted_text(aside / words) == noted_text(folder / words)
    others = namesakes(aside, file)
    if same and (not there.exists() or there.read_bytes() == (folder / file).read_bytes()) or not there.exists() and not others:
        return
    n = next(n for n in range(2, 10_000) if not any(aside.glob(f'{glob.escape(stem)} ({n}).*')))
    for name in (words, *(kept for f in (file, *others) for kept in (f, f'{OLDER}/{f}.json'))):
        if (aside / name).exists():
            shift(aside / name, aside / name.replace(Path(name).name, f'{stem} ({n})' + Path(name).name[len(stem):]))


def noted_text(path):
    return path.read_text('utf-8', errors='replace').strip() if path.exists() else ''


def move(folder, file, back=False):
    """Take a picture and its words out of the training, or bring them back. Nothing is deleted. While the picture is in use it stays, and its words stay with it."""
    aside = folder / REMOVED
    source, target = (aside, folder) if back else (folder, aside)
    (aside / OLDER).mkdir(parents=True, exist_ok=True)
    if back and (folder / file).exists():
        return  # A picture that came meanwhile has this name now.
    if not (source / file).exists():
        return
    words, new = Path(file).stem + '.txt', file
    if not back:
        room_for(aside, file, folder)
    elif namesakes(folder, file) and noted_text(folder / words) != noted_text(aside / words):  # The words of a.jpg, which came meanwhile, stay. So a.png comes back as a-2.png.
        new = free_stem(folder, Path(file).stem) + Path(file).suffix
    said, older_said = Path(new).stem + '.txt', (f'{OLDER}/{file}.json', f'{OLDER}/{new}.json')
    was = {p: p.read_bytes() if p.exists() else None for p in (source / words, target / said, source / older_said[0], target / older_said[1])}
    try:
        if (source / words).exists():
            if namesakes(source, file):  # They are the words of the picture that stays, too.
                put(target / said, got(source / words))
            else:
                shift(source / words, target / said)
        for name, now in (older_said, (file, new)):  # The picture goes last: until then all of it can be asked for once more.
            if (source / name).exists():
                shift(source / name, target / now)
    except OSError:
        for path, data in was.items():
            if data is None:
                path.unlink(missing_ok=True)
            elif not path.exists() or path.read_bytes() != data:
                path.write_bytes(data)
        raise
    keep_hint(folder / file, '')
    hand_over(source, file, target, new)


def remove(folder, files, back=False):
    """Take these pictures out, or bring them back. Where one of them cannot leave, all of them stay: the page then offers no way back."""
    gone = {}
    for file in files:
        there, asked = (folder / file).exists(), hint(folder / file)
        try:
            move(folder, file, back)
        except OSError:
            for other, text in reversed(gone.items()):
                move(folder, other, True)
                keep_hint(folder / other, text)
            raise
        if there and not back:
            gone[file] = asked


def clear(folder, files, back=False):
    """Empty these descriptions and what they were before, so that they can be written from the beginning. Until something new is kept, back brings all of it. New words stay, and the old ones go behind them.

    Where one of them cannot be emptied, none is: the page then offers no way back."""
    emptied, asked = [], {file: hint(folder / file) for file in files}
    for file in files:
        path = folder / file
        words, before = words_of(path), older(path)
        kept = path.parent / OLDER / f'{path.name}.json'
        if back and (was := noted(kept).get('undo')):
            old = [*was['before'], *([was['now']] if words and was['now'] else [])]
            if not words:  # First of all. While another program holds the file, this fails, and the words must still be there for the next try.
                put(path.with_suffix('.txt'), was['now'])
            put(kept, json.dumps({'words': [w for w in old if w != words]}, ensure_ascii=False, indent=1))
        elif not back:
            keep_hint(path, '')
            drop_drafts(path)
            if words or before:
                kept.parent.mkdir(exist_ok=True)
                put(kept, json.dumps({'words': [], 'undo': {'before': before, 'now': words}}, ensure_ascii=False, indent=1))
                try:
                    put(path.with_suffix('.txt'), '')
                except OSError:  # Nothing was emptied. Emptied once more, the older versions would be gone for good.
                    put(kept, json.dumps({'words': before}, ensure_ascii=False, indent=1))
                    clear(folder, emptied, True)
                    for name in (*emptied, file):
                        keep_hint(folder / name, asked[name])
                    raise
                emptied.append(file)


def ask_about(path, text, given=True):
    """The next writing of this picture comes with these words of the person. given: they stand in its field now, and what stood there before does not count any more.

    A hint that the words follow already changes nothing in them. Then all of them are written anew, with that hint."""
    waits, words = hint(path), words_of(path)
    keep_hint(path, '' if words and text != waits and text == told_by(words, noted(path.parent / FIXES).get(path.name)) else text)
    if given:
        keep_said(path, text)


def settle_hints(folder):
    """Every picture is written anew. So nothing waits to be changed in the old words, and what was said holds for the new ones."""
    for file, text in noted(folder / HINTS).items():
        keep_said(folder / file, text)
    for path in pictures(folder):
        if path.name not in noted(folder / SAID) and (text := said_of(path)):  # From before it was kept.
            keep_said(path, text)
    (folder / HINTS).unlink(missing_ok=True)


def forget(folder):
    """Delete all of a training or nothing. A run that just ended holds its log for a moment longer."""
    aside, patience = HOME / f'.removed-{uuid.uuid4().hex}', time.monotonic() + 15
    for kept in (_cards, _large):
        kept.cache_clear()
    while True:
        try:
            os.replace(folder, aside)
            break
        except PermissionError:
            if time.monotonic() > patience:
                raise
            time.sleep(.2)
    try:
        shutil.rmtree(aside)
    except OSError:
        os.replace(aside, folder)
        raise
    noctq_asked.forget(questions(), folder.name)


def drawn(picture, mask, edge):
    out, image = io.BytesIO(), opened(Path(picture[0]))
    if mask:
        with Image.open(mask[0]) as alpha:
            image.putalpha(alpha.convert('L').resize(image.size, Image.Resampling.BICUBIC))
    image.thumbnail((edge, edge), Image.Resampling.LANCZOS)
    image.save(out, 'WEBP' if mask else 'JPEG', quality=88)
    return out.getvalue(), 'image/webp' if mask else 'image/jpeg'


_cards, _large = functools.lru_cache(maxsize=1024)(drawn), functools.lru_cache(maxsize=8)(drawn)  # Only in memory. About 50 KB for a card, 1 MB for a large one.


def view(path, cut=False, edge=480):
    """The picture as the training sees it, or only its subject. No edge: with all its pixels, which can be many megabytes, so nothing is kept."""
    mask = mask_of(path) if cut else None
    return (drawn if not edge else _cards if edge <= 480 else _large)(version(path), mask and version(mask[0]), edge or 16383)  # More does not fit into a WebP.


def mount_training(app, board):
    async def answer(name):
        return board.reply(await asyncio.to_thread(detail, name))

    def known(req):
        name = req.match_info['name']
        return name if fair(name) and (HOME / name).is_dir() else None

    async def show_list(_req):
        restart = await asyncio.to_thread(noctq_restart.note)  # The window asks for this list when it opens.
        return board.reply({**await asyncio.to_thread(listed), **({'restart': restart} if restart else {})})

    async def show_how_far(_req):
        return board.reply(await asyncio.to_thread(how_far))

    async def steer_it(req):
        try:
            what = (await board.body(req)).get('do')
        except (ValueError, TypeError, AttributeError):
            what = None
        if what not in ('stop', 'go'):
            return board.error(400, '只能停止，或接著做。')
        try:
            why = await asyncio.to_thread(steer, what)
        except (OSError, ValueError) as exc:  # Its message may name a file.
            board.log.warning('Could not %s the training: %s', what, type(exc).__name__)
            why = 'failed'
        return board.reply({**await asyncio.to_thread(how_far), 'did': not why, 'why': why or None})

    async def show(req):
        name = known(req)
        if not name:
            return board.error(404, '找不到這個訓練。')
        try:
            return await answer(name)
        except (ValueError, OSError) as exc:
            return board.error(400, str(exc))

    async def needs(req):
        name = known(req)
        if not name:
            return board.error(404, '找不到這個訓練。')
        try:
            return board.reply({'needs': await asyncio.to_thread(needed, name)})
        except (ValueError, OSError) as exc:
            return board.error(400, str(exc))

    async def models(_req):
        return board.reply(await asyncio.to_thread(chosen_models))

    async def choose(req):
        """The models of a new training, or with "ask" the levels of one model."""
        try:
            b = await board.body(req)
            if 'ask' in b:
                if b['ask'] not in CONFIG.large.values():
                    raise ValueError('設定裡沒有這個模型。')
                await ask_levels(b['ask'])
            else:
                await asyncio.to_thread(change_fresh, b)
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc) or '內容不完整。')
        except (RuntimeError, ClientError, asyncio.TimeoutError) as exc:
            return board.error(503, str(exc) or '沒有回應，請再試一次。')
        except OSError as exc:
            return board.error(500, f'檔案寫不進去：{exc.strerror or exc}')
        return await models(req)

    async def picture(req):
        name, file = known(req), req.match_info['file']
        if not name or not fair(file):
            return board.error(404, '找不到這張圖。')
        path = HOME / name / TRIALS / file if req.query.get('of') == 'trial' else HOME / name / file
        if path.suffix.lower() not in SUFFIXES or not path.is_file():
            return board.error(404, '找不到這張圖。')
        if req.query.get('of') == 'trial':
            return web.Response(body=await asyncio.to_thread(path.read_bytes), content_type='image/jpeg')
        body, kind = await asyncio.to_thread(view, path, req.query.get('of') == 'cutout', None if 'whole' in req.query else 2048 if 'large' in req.query else 480)
        return web.Response(body=body, content_type=kind)

    def going(name):
        """The key of the run of this training, or None."""
        now = running()
        return now['key'] if now and now['name'] == name else None

    def in_work(name, file):
        now = running()
        return bool(now and now['name'] == name and file in (now.get('file'), *(row['file'] for row in now.get('doing') or ())))

    async def asked_about(req):
        """What the models were asked about every picture, see noctq_asked."""
        name = known(req)
        if not name:
            return board.error(404, '找不到這個訓練。')
        return board.reply(await asyncio.to_thread(lambda: noctq_asked.listed(questions(), name, going(name))))

    async def asked_of(req):
        """All the questions about one picture, or with ALL in its place those about the whole folder. from: so many are known already, and run is where they came from."""
        name, file, since = known(req), req.match_info['file'], req.query.get('from', '')
        if not name or file != ALL and not fair(file):
            return board.error(404, '找不到這張圖。')
        return board.reply(await asyncio.to_thread(lambda: noctq_asked.course(questions(), name, noctq_asked.FOLDER if file == ALL else file, int(since) if since.isdecimal() else 0, req.query.get('run'), going(name), in_work(name, file))))

    def picked(folder, file, gone=False):
        """The file name of a picture in this training."""
        if not fair(file) or Path(file).suffix.lower() not in SUFFIXES or not (gone or (folder / file).is_file()):
            raise ValueError('找不到這張圖。')
        return file

    def act(name, what, b, data):
        folder = HOME / name
        if what == 'settings':
            change(folder, b)
        elif what == 'picture':
            add(folder, b.get('file'), data)
        elif what == 'remove':
            remove(folder, [picked(folder, file, gone=True) for file in (b['files'] if isinstance(b.get('files'), list) else [b.get('file')])], b.get('back') is True)
        elif what == 'words':
            file = picked(folder, b.get('file'))
            if not isinstance(b.get('words'), str):
                raise ValueError('請寫描述。')
            if b.get('keep') is True:  # The page shows another version of the words. The one that it leaves may have been changed by hand.
                keep_old(folder / file, words_of(folder / file))
            put((folder / file).with_suffix('.txt'), b['words'].encode('utf-8', 'ignore').decode().strip())  # Half an emoji is no reason to lose the words.
        elif what == 'tell':
            if not isinstance(b.get('text'), str):
                raise ValueError('請寫提示。')
            say_again(folder / picked(folder, b.get('file')), b['text'].strip())
        elif what == 'drop':
            drop_doubts(folder)
        elif what == 'clear':
            files = b['files'] if isinstance(b.get('files'), list) else [p.name for p in pictures(folder)]
            clear(folder, [picked(folder, file) for file in files], b.get('back') is True)

    async def write(req):
        name, what = req.match_info['name'], req.match_info['what']
        if what not in ('create', 'settings', 'picture', 'words', 'tell', 'drop', 'clear', 'remove', 'run', 'unqueue', 'stop', 'forget', 'keep'):
            return board.error(404, '沒有這個功能。')
        if not fair(name):
            return board.error(400, '名稱不能是空的，也不能有 \\ / : * ? " < > | 這些符號。')
        try:
            b = await board.body(req)
            if what == 'create':
                await asyncio.to_thread(os.makedirs, HOME / name, exist_ok=True)
            elif not (HOME / name).is_dir():
                return board.error(404, '找不到這個訓練。')
            elif what == 'stop':
                now = state()
                if now.get('name') == name and not now.get('ended'):  # Also when its process is gone, or the next look would take it up.
                    await asyncio.to_thread(halt)
            elif what == 'keep':  # Only a run asks for this, when it ends.
                return board.reply({'kept': await asyncio.to_thread(adopt, b.get('model'))})
            elif what == 'unqueue':
                now, places = running(), b.get('places')
                if not isinstance(places, list) or not places or any(type(n) is not int for n in places):
                    return board.error(400, '請指定要取消的圖片。')
                there = {n for n, _, _ in in_line(now)} if now and now['name'] == name and b.get('key') == now['key'] else set()  # The places of an earlier run mean other pictures.
                if not (gone := sorted(there & set(places))):
                    return board.error(409, '這張已經開始做，或已經取消。')
                await asyncio.to_thread(drop, gone)
            elif what == 'forget':
                now = running()
                if now and now['name'] == name:
                    return board.error(409, '這個訓練正在處理，停止之後才能刪除。')
                await asyncio.to_thread(forget, HOME / name)
                return board.reply(await asyncio.to_thread(listed))
            elif what == 'run':
                step, now = b.get('step'), running()
                if step not in (*ONE_BY_ONE, 'train', 'try'):
                    return board.error(400, '沒有這個步驟。')
                whole = step in ONE_BY_ONE and b.get('all') is True
                files = [ALL] if whole else [picked(HOME / name, b['file'])] if step in ONE_BY_ONE and 'file' in b else [ONWARD] if step == 'train' and b.get('onward') is True else []
                if now and not (files and not whole and now['name'] == name and now['step'] in ONE_BY_ONE):
                    return board.error(409, f"「{now['name']}」正在處理，請等它做完。")
                if step == 'describe' and files and not whole:
                    hint = b['hint'].strip() if isinstance(b.get('hint'), str) else ''
                    waits = now and (step, files[0]) in [(kind, file) for _, kind, file in in_line(now)]
                    if hint or not waits and not (now and files[0] in (now.get('file'), *(row['file'] for row in now.get('doing') or ()))):  # Asked for twice, the picture still waits with its hint.
                        await asyncio.to_thread(ask_about, HOME / name / files[0], hint, 'hint' in b)
                    if waits:  # Once is enough. A second time would write it anew, without the hint.
                        return await answer(name)
                elif step == 'describe' and whole:
                    await asyncio.to_thread(settle_hints, HOME / name)
                await asyncio.to_thread(ask_for if now else functools.partial(start, name), step, *files)
            else:
                data = await board.decode(b.get('data'), '圖片') if what == 'picture' else None
                await asyncio.to_thread(act, name, what, b, data)
            return await answer(name)
        except (ValueError, TypeError) as exc:
            return board.error(400, str(exc) or '內容不完整。')
        except OSError as exc:
            return board.error(500, f'檔案寫不進去：{exc.strerror or exc}')

    async def watch(_app):
        async def look():
            while True:
                try:
                    if not board.maintenance.draining:
                        await asyncio.to_thread(take_up)
                except Exception as exc:  # The next look may do better.
                    board.log.warning('Could not go on with a run that was cut off: %r', exc)
                await asyncio.sleep(20)
        task = asyncio.create_task(look())
        yield
        task.cancel()

    app.cleanup_ctx.append(watch)
    app.add_routes([web.get('/api/models', models), web.post('/api/models', choose), web.get('/api/training', show_list), web.get('/api/training-progress', show_how_far), web.post('/api/training-progress', steer_it), web.get('/api/training/{name:[^/]+}', show), web.get('/api/training/{name:[^/]+}/needs', needs),
                    web.get('/api/training/{name:[^/]+}/asked', asked_about), web.get('/api/training/{name:[^/]+}/asked/{file:[^/]+}', asked_of),
                    web.get('/api/training/{name:[^/]+}/picture/{file:[^/]+}', picture), web.post('/api/training/{name:[^/]+}/{what}', write)])
