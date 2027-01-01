"""What a task does step by step, which model works in every step, and whether that model has to be loaded first.

The plan before the start, the steps of a running job and those of a finished picture use the same keys. Their names and signs
stand in board_ui/steps.js. foretell() only reckons, and touches neither the card nor an engine. It goes by three things:
the files that every graph names (LOADED notes the real ones), the models that this process keeps (Lease.kept), and the steps of the
task, in the order in which noctq_board.process() takes them. tests/test_steps.py compares it with what a stand-in really loads.

With KEEPS_LAST in noctq_comfy.py a text and a check also name the loaders of the last picture. Those load nothing, but what is there stays.
"""
import copy
import math
import threading
import time
from collections import defaultdict, deque
from contextlib import contextmanager
from contextvars import ContextVar
from statistics import median

import noctq_beside
import noctq_effort
import noctq_memory
import noctq_names
from noctq_config import CONFIG
from noctq_lease import LANGUAGE, SAME_MODELS

KEYS = ('wait', 'load', 'read', 'pose', 'write', 'draw', 'edit', 'end', 'look', 'again', 'hear', 'think', 'talk', 'tell', 'test', 'cut', 'train', 'try')
IMAGE, BUILT_IN, CLIP, POSE = 'image', 'builtin', 'clip', 'pose'
AT_ONCE, WITHIN = 12, 150  # The texts that a large model writes while it is there, and the seconds after which it begins none for another job in line. To load it again, and the image model after it, takes longer than two or three texts.
# Seconds to load one file, measured on an RTX 5060 Ti with 16 GB. They count until this computer has pictures of its own to go by, see Times.
SECONDS = {'B': 4.5, 'U': 3, 'L': .2, 'S': .2, 'V': .4, 'K': 1, 'C': 7, 'P': 6, 'O': 28, 'Q': 33}
AFTER_LARGE, ENGINE, END = 4, 10, 3  # Seconds more: after a large model has left, for the start of Basalt itself, and for what comes after the drawing.
LOOK = 2  # Seconds that an answer of ComfyUI about its work stays good.
CHECK = 15  # Seconds after which the page asks again while models are kept. ComfyUI may have been started anew, or used in its own page, and nobody tells us.
MARK = 'noctq'  # In the extra data of our own graphs, so that they are told from those of the ComfyUI page.
told = ContextVar('noctq_step', default=lambda what, name='', **more: None)  # A running job hears here what it does, see Way.told().


# ---------- the files ----------
def letter(file):
    """One letter for the file of a model, short enough to be kept with every picture. S is a trained style."""
    known = {CONFIG.turbo_lora: 'L', CONFIG.helper_clip: 'C', CONFIG.pose_control: 'K', CONFIG.pose_model: 'P', CONFIG.vae: 'V', CONFIG.clip: 'B', CONFIG.unet: 'U'}
    return known.get(file) or ('P' if 'sdpose' in file.lower() else 'S')


def letters(files):
    return ''.join(sorted(map(letter, files), key='BCPULSKVOQ'.index))


def engine_letter(helper):
    """The same for a large model: O in Ollama, Q in Basalt."""
    return 'Q' if helper.startswith('basalt') else 'O'


def files_of(graph):
    """The files of the models that a graph names."""
    return frozenset(value for node in graph.values() if 'Loader' in node['class_type'] for key, value in node['inputs'].items()
                     if isinstance(value, str) and (key == 'name' or '_name' in key))


def used_in(graph):
    """The nodes of a graph that ComfyUI runs. A loader that no other node asks for only stands there, so that its model is kept."""
    used, ask = {}, [key for key, node in graph.items() if 'Loader' not in node['class_type']]
    while ask:
        if (key := ask.pop()) in graph and key not in used:
            used[key] = graph[key]
            ask += [value[0] for value in graph[key]['inputs'].values() if isinstance(value, list) and value and isinstance(value[0], str)]
    return used


def names_last():
    """Whether a text names the loaders of the last picture beside its own."""
    import noctq_comfy  # Not above: it stands behind this module.
    return noctq_comfy.KEEPS_LAST


def keeps():
    """Whether ComfyUI also keeps the models that the running graph does not name at all. By default it forgets them, see --cache-ram in its documentation."""
    at = CONFIG.comfy_args.index('--cache-ram') if '--cache-ram' in CONFIG.comfy_args else None
    try:
        return at is not None and ((noctq_memory.sample() or {}).get('free_mib') or 0) >= float(CONFIG.comfy_args[at + 2]) * 1024
    except (IndexError, ValueError):
        return False


class Loaded:
    """The files that ComfyUI has in its memory: what its last graph loaded, and what was there and is named in it. Every graph of this process goes through here."""

    def __init__(self):
        self.files = self.named = frozenset()  # named: only those that the newest graph works with.
        self.last = None  # The id of that graph.
        self.doubt = False  # Whether what that graph only named may be gone, because somebody else used ComfyUI before it.
        self.warm = False  # Whether the work of this moment found our models on the card. Then it leaves them there, see image_slot().
        self.writes, self._loaders, self._asked = False, {}, 0
        self.busy = self._same = self._ours = self._new = False  # What ComfyUI said last, see _ask(). busy: it works for somebody else.

    def through(self, graph, send, api=None):
        """Send a graph, and note what it loads. Whoever listens hears at once which files are not there yet."""
        before, doubt, used = self.files, self.doubt, used_in(graph)
        self.named = now = files_of(used)
        kept = (before if keeps() else before & files_of(graph)) - now
        if kept and api:
            self._ask(api)
        self.doubt = bool(kept) and (doubt or bool(api) and not self._same)
        self.writes = any(n['class_type'] in ('TextGenerateV2', 'SDPoseKeypointExtractor') for n in graph.values())
        self._loaders = {key: files_of({key: n}) for key, n in used.items() if files_of({key: n})}
        self.files, self._asked = now | kept, 0
        told.get()('graph', missing=now - before)
        try:
            self.last = send(graph)
        except BaseException:  # It was refused, so nothing changed.
            self.files, self.doubt = before, doubt
            raise
        return self.last

    def missing(self, cached):
        """The files that the running graph has to load, by the nodes whose results ComfyUI says it still has."""
        return frozenset(file for key, files in self._loaders.items() if key not in cached for file in files)

    def emptied(self):
        self.files, self.doubt = frozenset(), False

    def still(self, api):
        """Before the work of a job that goes on with what was kept. A ComfyUI that knows of no work at all was started again since our last graph, so it has nothing."""
        if self.last:
            self._asked = 0
            self._ask(api)
            if self._new:
                self.emptied()

    def card(self, kept='image', sure=True):
        """What the next work finds when all of that stays."""
        import noctq_comfy
        there = () if not kept or not sure else self.named if self.doubt else self.files
        return Card(kept, there, sure=sure and not self.doubt, drawn=files_of(noctq_comfy.beside({})))

    def _ask(self, api):
        """Its last work and its work of this moment, and whether we sent them."""
        now = time.monotonic()
        if now - self._asked < LOOK:
            return
        self._asked = now
        try:
            queue = api('/queue', timeout=.3)
            newest = next(iter(api('/history?max_items=1', timeout=.3).items()), None)
            self.busy = any(MARK not in row[3] for key in ('queue_running', 'queue_pending') for row in queue.get(key) or ())
            self._new = not newest
            self._same, self._ours = bool(newest) and newest[0] == self.last, not newest or MARK in (newest[1].get('prompt') or [None] * 4)[3]
        except (OSError, ValueError, RuntimeError, AttributeError, TypeError, IndexError):
            self.busy = self._same = self._ours = self._new = False

    def known(self, api, kept):
        """False when somebody else may have worked in ComfyUI since our last graph. Then nobody can tell which models it has.

        Whoever has the card empties it before the next one gets it. So the graphs of another program of ours only count while we keep models."""
        self._ask(api)
        return not self.busy and (self._same or self._ours and not kept)


LOADED = Loaded()


# ---------- how long it takes ----------
def kind_of(opts, edit):
    """Pictures of one kind take about the same time."""
    return (edit, len(noctq_beside.of(opts)), opts.get('helper_size') or '', *(bool(opts.get(k)) for k in ('region_mask', 'pose', 'refine', 'extend', 'turbo', 'style_ref', 'style_ref2')),
            opts.get('backdrop') or '', opts.get('preset'), opts.get('aspect') or '',
            *(('fine',) if opts.get('fine') else ()), *((opts.get('sampler') or '', opts.get('schedule') or '') if opts.get('sampler') or opts.get('schedule') else ()))  # Only then, so that times learned before stay.


def written_as(opts, edit):
    return 'write', opts.get('helper') or BUILT_IN, opts.get('think') or '', opts.get('detail') or 'usual', edit, *(['proof'] if opts.get('proof') else [])  # Only then, so that times learned before stay.


class Times:
    """The usual seconds of every step, from the last pictures of this computer."""

    def __init__(self):
        self._seen, self._lock = defaultdict(lambda: deque(maxlen=5)), threading.Lock()
        self.given = {}  # {kind: seconds} that the page goes by as long as no such picture was drawn here. The running job says the same as the plan before it.

    def add(self, key, seconds):
        with self._lock:
            self._seen[key].append(seconds)

    def of(self, *keys):
        """The first of these keys that is known, or None."""
        with self._lock:
            return next((median(self._seen[key]) for key in keys if key in self._seen), None)

    def load(self, what, leaves, name):
        """name: a large model has times of its own, because their sizes differ so much."""
        known = self.of(('load', name, leaves), ('load', name)) if what in ('O', 'Q') else self.of(('load', what, leaves))
        usual = sum(SECONDS[c] for c in what) + (AFTER_LARGE if leaves in CONFIG.large else 0) if known is None else known
        return usual + (ENGINE if what == 'Q' and not _engine() else 0)

    def learn(self, opts, edit, result):
        """What a finished picture tells. One from before the steps were kept has only the sums of its stages."""
        kind, words, spent = kind_of(opts, edit), written_as(opts, edit), result.get('timing') or {}
        if result.get('retried') or not spent:
            return
        for step in result.get('way', ()):
            key, seconds = step['key'], step.get('s')
            if seconds is None or step.get('bad'):  # What came to nothing tells no time.
                continue
            if key == 'load' and step.get('what') in ('O', 'Q'):
                seconds = max(1, seconds - ENGINE) if step.get('start') else seconds  # load() adds it again when the engine does not run.
                self.add(('load', step['id'], step.get('leaves', '')), seconds)
                self.add(('load', step['id']), seconds)
            elif key == 'load':
                self.add(('load', step.get('what', ''), step.get('leaves', '')), seconds)
            elif key == 'write':
                self.add(words, seconds / step.get('times', 1))
                self.add(words[:2], seconds / step.get('times', 1))
            elif key in ('draw', 'edit', 'end'):
                self.add(('end' if key == 'end' else 'draw', kind), seconds)
        if 'way' not in result:
            if spent.get('sample'):
                self.add(('draw', kind), spent['sample'] + (spent.get('prepare', 0) if result.get('warm_start') and not opts.get('expanded') else 0))
            self.add(('end', kind), sum(spent.get(k, 0) for k in ('decode', 'save', 'composite', 'check')))
            if spent.get('write') and opts.get('expanded') and words[1] == BUILT_IN and spent.get('texts', 1) == 1:  # Of a large model it holds the load as well.
                self.add(words, spent['write'])
                self.add(words[:2], spent['write'])
        if seconds := (result.get('followed') or {}).get('seconds'):
            self.add('look', seconds)


TIMES = Times()
PROOF = 6  # Seconds more when the same model compares the text with the request.
WRITING = {'brief': 5, 'usual': 6, 'rich': 12}  # Until there is a text of this length: seconds, as WRITING in board.js.


def _writing(task):
    known, detail = TIMES.of(task['words']), task['words'][3]
    if known is None:
        known = WRITING.get(detail) or 6 + 3 * max(0, math.ceil((int(detail.partition('-')[0]) - 180) / 100))
        known += PROOF if 'proof' in task['words'] else 0
    return known


def _engine():
    import noctq_basalt  # Not above: it stands behind this module.
    return bool(noctq_basalt.ours())


# ---------- the card ----------
def large_of(helper, think=None, context=8192):
    """(model, context) of a large helper, or None. Ollama loads the same model again for another context."""
    tag = CONFIG.large.get(helper)
    return tag and (tag, 0 if helper.startswith('basalt') else context + (noctq_effort.ROOM if noctq_effort.usable(tag, think) else 0))


def helper_of(tag):
    return next((helper for helper, model in CONFIG.large.items() if model == tag), tag or '')


def seat(name):
    """Models with the same seat are on the card together."""
    return IMAGE if name in (IMAGE, BUILT_IN, POSE) else name


class Card:
    """What is on the card. A plan goes from step to step with it.

    kept: the kind of work whose models stay, see Lease.kept(). files: what ComfyUI has. large: (model, context) in an engine.
    left: who was there last. sure: False when ComfyUI may have more than that, and nobody can tell. drawn: the files of the last picture, which a text names beside its own."""

    def __init__(self, kept=None, files=(), large=None, left='', sure=True, drawn=()):
        self.kept, self.files, self.large, self.left, self.sure, self.drawn = kept, frozenset(files), large, left, sure, frozenset(drawn)
        self.first = self.files

    def who(self):
        return helper_of(self.large[0]) if self.large else CLIP if self.files and letters(self.files) == 'C' else IMAGE if self.files else self.left

    def empty(self):
        self.left, self.files, self.large, self.sure = self.who(), frozenset(), None, True  # Whatever was there, now nothing is.

    def before(self, step):
        """The row of the load that comes before this step, or None. Afterwards its model is there."""
        name, before, back, sure = step['id'], self.who(), False, True
        if step.get('large'):
            if self.large == step['large']:
                return None
            self.empty()
            what, self.large = engine_letter(name), step['large']
        else:
            if self.large:
                self.empty()
            had, sure, missing = self.files, self.sure, step['files'] - self.files
            beside = self.drawn if name != IMAGE and names_last() else frozenset()
            self.files = step['files'] | (had if keeps() else had & beside)
            self.sure = sure or beside <= step['files']  # What a graph works with is there, whatever was there before. What it only names may be there.
            if name == IMAGE:
                self.drawn = step['files'] - {CONFIG.pose_control}  # As LOADERS in noctq_comfy.py.
            if not missing:
                return None
            what, back = letters(missing), missing <= self.first
            if had and had <= self.files:  # Nobody has to go for it.
                before = ''
        leaves, self.left = before if seat(before) != seat(name) else '', ''
        return {'key': 'load', 'id': name, 'what': what, 'how': 'back' if back else 'load', 'usual': TIMES.load(what, leaves, name),
                **({'leaves': leaves} if leaves else {}), **({} if sure else {'sure': False}), **({'later': True} if step.get('later') else {})}

    def do(self, job):
        """The rows of one job: every step, and the loads between them. stays: whether its models stay afterwards. None: only when it found them there."""
        if self.kept and self.kept != job['kind'] and not any(self.kept in group and job['kind'] in group for group in (SAME_MODELS, LANGUAGE)):
            self.empty()
            self.kept = None
        rows, stays = [], bool(self.kept) if job['stays'] is None else job['stays']
        for step in job['steps']:
            if step.get('state') != 'skip' and (load := self.before(step)):
                rows.append(load)
            rows.append({k: v for k, v in step.items() if k not in ('files', 'large', 'stays')})
            if step.get('large') and not step.get('stays'):
                self.empty()
        self.kept = job['kind'] if stays else None
        if not stays:
            self.empty()
        return rows


# ---------- the tasks ----------
def _text(helper, think=None, context=8192):
    """What a step with words needs: a large model, or the files that the real graph names."""
    if large := large_of(helper, think, context):
        return {'large': large}
    from noctq_helper import text_graph
    return {'files': files_of(text_graph('', '', 0, helper=helper, temperature=0, tokens=1, look=1))}


def early(opts, edit):
    """Whether a large model may write the words of this job before its turn, together with those of another one. An edit whose picture is still to be drawn has nothing to look at yet,
    and a new picture that is drawn from others waits for its turn. One that was sent while its words were being written gets those. See write_waiting() on the board."""
    return bool(opts.get('expand')) and (edit or not noctq_beside.of(opts)) and not any(opts.get(k) for k in ('needs', 'after', 'style_ref', 'missed', 'style_only', 'writing'))


def task_of(opts, edit, count=1, ready=False, draw=None, texts=1):
    """What a plan has to know of a picture. opts: as they are kept with a job. edit: it has a base picture, or gets the one that it needs. draw: seconds to go by as long as no such picture was drawn here.
    texts: how many of them a large model writes in this one job of a batch."""
    edit = edit or bool(opts.get('needs'))
    look = opts.get('style') or (opts.get('wears') if opts.get('refine') or opts.get('extend_only') else None) or {}
    writer = opts.get('helper') or BUILT_IN
    kind = kind_of(opts, edit)
    draw = draw or TIMES.given.get(kind)
    return {'what': 'edit' if edit else 'draw', 'count': count, 'vary': bool(opts.get('vary')) and count > 1, 'ready': ready, 'texts': texts, 'others': 0, 'along': 0, 'early': early(opts, edit), 'think': opts.get('think'), 'words': written_as(opts, edit),
            'writer': writer, 'write': bool(opts.get('expand')), 'missed': bool(opts.get('missed') and (opts.get('expand') or opts.get('expanded')) and not opts.get('style_only')),
            'files': frozenset(filter(None, (CONFIG.unet, CONFIG.clip, CONFIG.vae, opts.get('turbo') and CONFIG.turbo_lora, look.get('lora'), opts.get('pose') and CONFIG.pose_control))),
            'look': opts.get('follow') or '', 'end': TIMES.of(('end', kind)) or END, 'draw': TIMES.of(('draw', kind)) or (max(1, draw - END) if draw else None)}


def _at_once(task, left):
    """How many texts a writer has ready before the next picture of this job begins."""
    return min(AT_ONCE, left) if task['vary'] and task['writer'] in CONFIG.large else task['texts']


def in_line(tasks):
    """The same tasks, one after the other. A large model also writes the words of those behind it, as long as there is room for them: see write_waiting() on the board."""
    tasks = [dict(task) for task in tasks]
    for n, task in enumerate(tasks):
        if not task.get('write') or task['ready'] or task['writer'] not in CONFIG.large:
            continue
        texts = _at_once(task, task['count'])
        spent = (texts - 1) * _writing(task)
        for other in tasks[n + 1:]:
            if texts >= AT_ONCE or spent >= WITHIN:
                break
            if other.get('early') and not other['ready'] and (other['writer'], other['think']) == (task['writer'], task['think']):
                many = min(other['count'] if other['vary'] else 1, AT_ONCE - texts)
                other.update(ready=True, note='和前面的一起寫')
                texts, spent, task['others'], task['along'] = texts + many, spent + many * _writing(other), task['others'] + many, task['along'] + 1
    return tasks


def with_others(many):
    """What the step says that also writes for the jobs in line."""
    return {'note': f'連排隊中的 {many} 件一起寫'} if many else {}


def picture(task):
    """The jobs of one press: the pictures, and then their checks. As process(), write_further() and Looker do it."""
    steps, count, large = [], task['count'], task['writer'] in CONFIG.large
    text = {'key': 'write', 'id': task['writer'], 'usual': _writing(task), **_text(task['writer'], task['think'])}
    if task['write'] and task['ready']:
        steps.append({'key': 'write', 'id': task['writer'], 'usual': 0, 'state': 'skip', **({'note': task['note']} if 'note' in task else {})})
    done = 0
    while done < count:
        now = 1 if task['vary'] else count
        there = task['ready'] and not done
        texts = _at_once(task, count - done)
        if task['write'] and large and task['vary']:
            now = texts  # Those that are ready are as many as it would write here.
        if task['write'] and (task['vary'] or not done) and not there:
            others = 0 if done else task['others']
            steps += [{**text, **with_others(others and task['along']), **({'stays': True} if n < texts + others - 1 or task['missed'] else {})} for n in range(texts + others)]
        if task['missed']:
            steps.append(text)
        for _ in range(now):
            steps += [{'key': task['what'], 'id': IMAGE, 'files': task['files'], 'usual': task['draw']}, {'key': 'end', 'id': IMAGE, 'files': task['files'], 'usual': task['end']}]
        done += now
    looks = [{'kind': 'look', 'stays': True, 'steps': [{'key': 'look', 'id': task['look'], 'usual': TIMES.of('look') or 5, 'later': True, **_text(task['look'])}]}] * count if task['look'] else []
    return [{'kind': 'image', 'stays': True, 'steps': steps}, *looks]


def words(helper, think=None, key='read'):
    """A picture that is read, or a text that is only shown. A large model waits a minute for the next question."""
    large = helper in CONFIG.large
    return [{'kind': 'vision' if large else 'image', 'stays': large or CONFIG.keep_warm_seconds > 0 or None, 'steps': [{'key': key, 'id': helper, 'usual': TIMES.of(('write', helper)) or 6, 'stays': True, **_text(helper, think)}]}]


def pose():
    return [{'kind': 'image', 'stays': CONFIG.keep_warm_seconds > 0 or None, 'steps': [{'key': 'pose', 'id': POSE, 'usual': 6, 'files': frozenset({CONFIG.pose_model or 'sdpose'})}, {'key': 'read', 'id': BUILT_IN, 'usual': 6, **_text(BUILT_IN)}]}]


SOMEBODY = {'kind': 'other', 'stays': False, 'steps': []}  # Whoever has the card between two pictures leaves it empty for the second one.


def talk(helper):
    return [{'kind': 'talk', 'stays': True, 'steps': [{'key': 'talk', 'id': helper, 'usual': None, 'stays': True, **_text(helper, context=32768)}]}]


OTHERS = {'read': words, 'words': lambda helper, think: words(helper, think, 'write'), 'pose': lambda *_: pose(), 'talk': lambda helper, think: talk(helper)}


def foretell(card, jobs, whole=False):
    """The rows of these jobs in their order. whole: every single load and step. Otherwise the same ones of several pictures are one row, with 'times'."""
    card.first = card.files
    rows = [row for job in jobs for row in card.do(job)]
    if whole:
        return rows
    found = {}
    for row in rows:
        same = found.setdefault((row['key'], row['id'], row.get('later')), {**row, 'usual': 0, 'times': 0})
        same['times'] += 1
        same['usual'] = None if same['usual'] is None or row.get('usual') is None else same['usual'] + row['usual']
    return [{**row, 'usual': row['usual'] if row['usual'] is None else round(row['usual'], 1), **({} if row['times'] > 1 else {'times': None})} for row in found.values()]


def tidy(rows):
    return [{k: v for k, v in row.items() if v is not None} for row in rows]


def total(rows):
    """Seconds until the pictures are there. A step without a usual time counts nothing."""
    return sum(row.get('usual') or 0 for row in rows if not row.get('later'))


def answer(ask, card, first=(), why=None, until=None):
    """What POST /api/steps says. ask: {reference, options, count, ready, draw} for a picture, options as those of a job. {what, helper} for anything else, see OTHERS.
    own: in the answer, when the drawing has a time from this computer. first: the tasks that this workbench does before. why: what it waits for. until: seconds after which this may not be true any more, so the page asks again."""
    count, given = ask.get('count', 1), ask.get('options') or {}
    if type(count) is not int or count < 1 or not isinstance(given, dict):
        raise ValueError('資料格式不正確。')
    opts = {k: v for k, v in given.items() if k != 'helper' or v in CONFIG.large or v == CLIP and CONFIG.helper_clip}
    draw = ask.get('draw') if type(ask.get('draw')) in (int, float) else None
    edit = bool(ask.get('reference') or opts.get('needs'))
    if draw:
        TIMES.given[kind_of(opts, edit)] = draw
    whole, helper = ask.get('whole') is True, opts.get('helper') or BUILT_IN

    def plan(**other):
        there, before = copy.copy(card), first
        if ask.get('what') in OTHERS:
            jobs = OTHERS[ask['what']](helper, opts.get('think'))
        else:
            *before, own = in_line([*first, task_of({**opts, **other}, edit, count, ask.get('ready') is True, draw)])
            jobs = picture(own)
        foretell(there, [task if 'steps' in task else picture(task)[0] for task in before])
        return foretell(there, jobs, whole)
    rows = plan()
    saves = round(total(rows) - total(plan(helper=None, think=None, follow=opts.get('follow') and BUILT_IN))) if opts.get('helper') in CONFIG.large and opts.get('expand') else 0
    own = TIMES.of(('draw', kind_of(opts, edit))) is not None
    return {'steps': tidy([*([{'key': 'wait', 'id': '', 'note': why}] if why else []), *rows]), **({'own': True} if own else {}), **({'instead': {'helper': BUILT_IN, 'saves': saves}} if saves > 0 else {}), **({'until': until} if until else {})}


def uses(chosen):
    """Which task takes which model, by what is chosen now, and what that costs: the seconds of the loads that it causes, those of the next picture too. back: the models of the picture leave for it and come back.

    chosen: {writer, look, talk, tell, test, keep}. The models of a training work in a program of their own, so ours leave the card for them. Without tell and test their rows are left out.
    keep: seconds that the models of a picture stay. With 0 every picture loads them, and the other tasks only cost what comes on top of that."""
    keep = chosen.get('keep') != 0
    who = {k: chosen.get(k) if chosen.get(k) in CONFIG.large or chosen.get(k) == CLIP and CONFIG.helper_clip else BUILT_IN for k in ('writer', 'look', 'tell', 'test')}
    one = task_of({'preset': 'quality'}, False)

    def start(warm=keep):
        return Card('image', one['files'], drawn=one['files']) if warm else Card()

    def loads(jobs, again=True, warm=keep):
        return [row for row in foretell(start(warm), [*jobs, *(picture(one) if again else ())], True) if row['key'] == 'load']

    def seconds(rows):
        return sum(row['usual'] for row in rows)
    usual = seconds(loads([]))

    def row(key, ids, jobs, again=True, warm=keep, **more):
        rows = loads(jobs, again, warm)
        return {'key': key, 'ids': ids, 'cost': round(max(0, seconds(rows) - usual), 1), 'back': any(load['id'] == IMAGE for load in rows), **more}

    def alone(jobs):
        return [{**job, 'kind': 'train', 'stays': False} for job in jobs]
    write = task_of({'preset': 'quality', 'expand': True, 'helper': who['writer']}, False)
    missed = {**write, 'what': 'edit', 'missed': True}
    talker = chosen.get('talk') if chosen.get('talk') in CONFIG.large else ''
    tell, test = words(who['tell'], key='tell'), words(who['test'], key='test')
    both = [{**tell[0], 'kind': 'train', 'steps': [{**tell[0]['steps'][0], 'stays': who['tell'] == who['test']}, *test[0]['steps']], 'stays': False}]
    return [
        *({'key': key, 'ids': [IMAGE], 'cost': round(usual, 1)} for key in ('draw', 'edit')),
        row('write', [who['writer']], picture(write), False, way=tidy(foretell(start(), picture(write)))),
        row('look', [who['look']], [{**job, 'stays': keep} for job in picture({**one, 'look': who['look']})[1:]], warm=True),  # It comes right after a picture.
        row('again', [who['writer'], IMAGE], picture(missed), False),
        *([row('pose', [POSE, BUILT_IN], pose())] if CONFIG.pose_control else []),
        row('read', [who['writer']], words(who['writer']), gone=not keep and not words(who['writer'])[0]['stays']),
        *([row('talk', [talker], talk(talker))] if talker else []),
        *([row('tell', [who['tell']], alone(tell))] if chosen.get('tell') else []),
        *([{**row('test', [who['test']], both), 'cost': round(seconds(loads(both)) - seconds(loads(alone(tell))), 1), 'same': who['tell'] == who['test']}] if chosen.get('tell') and chosen.get('test') else []),
        {'key': 'cut', 'ids': [IMAGE]}, {'key': 'train', 'ids': [IMAGE]}, {'key': 'try', 'ids': [IMAGE]}]


# ---------- what really happened ----------
@contextmanager
def for_others():
    """While a job writes the words of other pictures. When one of those comes to nothing, the step of the job itself has not."""
    tell = told.get()
    token = told.set(lambda what, name='', **more: None if what == 'failed' else tell(what, name, **more))
    try:
        yield
    finally:
        told.reset(token)


class Way:
    """What one job really does, in ms from its start. A load is a step of its own.

    seen: [{key, id, from, to}], to is None while it goes on. bad: it came to nothing, and the job went on without it or once more. plan: the rows of foretell(), reckoned again when the card is ours."""

    def __init__(self, plan=lambda card: [], card=None, changed=lambda: None, clock=time.monotonic):
        self._plan, self._changed, self._clock, self._began, self._lock = plan, changed, clock, clock(), threading.RLock()
        self._sampled = None  # (the first step that was counted, when) as long as the second one is not there.
        self.seen, self.over, self.rows, self._ended = [], '', [], 0
        self._left = card.who() if card else ''
        self.ready(card or Card())

    def ready(self, card):
        """card: what is there when the work begins. Then the plan is certain."""
        try:
            self.rows = tidy(self._plan(card))
        except Exception:  # A plan that cannot be reckoned must not end a picture.
            self.rows = []

    def now(self):
        return round((self._clock() - self._began) * 1000)

    def enter(self, key, name='', at=None, **more):
        with self._lock:
            now, last = self.now() if at is None else at, self.seen[-1] if self.seen else None
            if last and last.get('bad') and key == 'load' and (last['key'], last['id']) == (key, name):  # Another try is the same step.
                last.pop('bad')
                last.update(to=None, **more)
                return self._changed()
            if last and last['to'] is None:
                if (last['key'], last['id']) == (key, name):
                    last.update(more)
                    return self._changed()  # The steps of the sampler alone do not bring the page this list again.
                last['to'] = now
                if last['key'] == key == 'load' and last['id'] == IMAGE and 'what' not in last:  # It was only announced. The next text needs the large model again.
                    now = self.seen.pop()['from']
                elif last['key'] in ('load', 'wait') and now - last['from'] < 50:
                    self.seen.pop()
            if key == 'load':
                planned = next((r for r in self.rows if r['key'] == 'load' and r['id'] == name), {})
                never = {s['id'] for s in self.seen if s.get('bad') and s['key'] == 'load'}  # Those were not there, so they do not leave either.
                more = {**{k: planned[k] for k in ('leaves', 'how') if k in planned and planned[k] not in never}, **({'what': engine_letter(name), 'start': name.startswith('basalt') and not _engine()} if name in CONFIG.large else {}), **more}
            self.seen.append({'key': key, 'id': name, 'from': now, 'to': None, **{k: v for k, v in more.items() if v}})
        self._changed()

    def told(self, what, name='', **more):
        """What a running job says, from any thread: 'card' when the card is ours, 'graph' for every graph that goes to ComfyUI, 'failed' when the step of the moment came to nothing,
        'made' for every text of several that is ready, or the key of a step."""
        if what == 'card':
            self.ready(LOADED.card() if more['warm'] else Card(left=self._left))
            with self._lock:
                if self.seen and self.seen[-1]['key'] == 'wait' and self.seen[-1]['to'] is None:
                    self.seen[-1]['to'] = self.now()
            self._changed()
        elif what == 'graph':
            self.graph(more['missing'])
        elif what in ('failed', 'made'):
            with self._lock:
                last = self.seen[-1] if self.seen else {'to': 0}
                if last['to'] is None and (what == 'failed' or last['key'] == 'write'):
                    last.update({'to': self.now(), 'bad': True} if what == 'failed' else more)
            self._changed()
        else:
            self.enter(what, name, **more)

    def graph(self, missing):
        """A graph begins. Its models are loaded first, unless ComfyUI still has all of them."""
        what = 'write' if LOADED.writes else next((r['key'] for r in self.rows if r['key'] in ('draw', 'edit')), 'draw')
        name = (CLIP if 'C' in letters(LOADED.named) else BUILT_IN) if LOADED.writes else IMAGE
        self._sampled = None
        if missing:
            self.enter('load', name, what=letters(missing))
        else:
            self.enter(what, name)

    def cached(self, nodes):
        """ComfyUI names the nodes whose results it still has. It knows better than our note."""
        missing, last = LOADED.missing(nodes), self.seen[-1] if self.seen else None
        if last and last['to'] is None and bool(missing) != (last['key'] == 'load'):
            with self._lock:
                at = self.seen.pop()['from']
                self.graph(missing)
                self.seen[-1]['from'] = at
            self._changed()

    def writes(self):
        """The text model begins to write, so it is there."""
        if self.seen and self.seen[-1]['key'] == 'load':
            self.enter('write', self.seen[-1]['id'])

    def step(self, value):
        """The sampler has done this many steps. The time of the second one tells when the first one began: until then the model was loaded."""
        now, last = self.now(), self.seen[-1] if self.seen else None
        if last and last['key'] == 'load':
            self.enter(next((r['key'] for r in self.rows if r['key'] in ('draw', 'edit')), 'draw'), IMAGE, at=now)
            self._sampled = value, now
        elif self._sampled and value > self._sampled[0]:
            (count, at), self._sampled = self._sampled, None
            with self._lock:
                if len(self.seen) > 1 and self.seen[-2]['key'] == 'load':
                    begun = max(self.seen[-2]['from'], at - (now - at) // (value - count) * count)
                    self.seen[-2]['to'] = self.seen[-1]['from'] = begun
            self._changed()

    def close(self, over='done'):
        """The job is over: done, bad or halt. The step where it did not go on stays open, so the page can tell which one it was."""
        with self._lock:
            self.over, self._ended = over, self.now()
            if self.seen and (over != 'done' or self.seen[-1]['to'] is None):
                self.seen[-1]['to'] = self._ended if over == 'done' else None
            if over == 'done' and not any(s['key'] in ('draw', 'edit') for s in self.seen):  # No step was counted, so nobody knows when the load was over.
                if load := next((s for s in reversed(self.seen) if s['key'] == 'load' and s['id'] == IMAGE), None):
                    load.update(key=next((r['key'] for r in self.rows if r['key'] in ('draw', 'edit')), 'draw'))
                    load.pop('what', None)

    def view(self):
        """For the page, while it runs and after it failed."""
        with self._lock:
            return {'now': self._ended if self.over else self.now(), 'plan': self.rows, 'seen': [dict(s) for s in self.seen], **({'over': self.over} if self.over else {})}

    def kept(self):
        """For the result of the picture: the seconds of every step, and what was planned and fell away."""
        out, names = [], noctq_names.HELPERS
        for s in self.seen:
            out.append({k: v for k, v in {**s, 's': round((s['to'] - s['from']) / 1000, 1), 'model': names.get(s['id']) if s['id'] in CONFIG.large or s['id'] == CLIP else None}.items() if v and k not in ('from', 'to', 'made') or k == 's'})
            if s.get('bad') and s['key'] == 'load' and s['id'] != IMAGE and not any(o['key'] == 'write' and o['id'] == s['id'] for o in self.seen):  # So nothing was written either.
                out.append({'key': 'write', 'id': s['id'], 'state': 'none', **({'model': out[-1]['model']} if 'model' in out[-1] else {})})
        ready = next((r for r in self.rows if r.get('state') == 'skip'), None)
        return [{'key': 'write', 'id': ready['id'], 'state': 'skip'}, *out] if ready and not any(s['key'] == 'write' for s in out) else out
