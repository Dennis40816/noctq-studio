"""What a training asks its models before it learns, what they answer, and how long all of it takes. For whoever looks for a fault.

It is no part of a style. So it has a folder of its own beside the trainings, no backup takes it along, and only the newest runs stay.
Every run that asks something has a folder, and in it
    run.json         whose run it is
    <picture>.jsonl  one line for each question that is over. Lines are only ever added
    <picture>.now    the question that is being answered, as far as it is. It counts as long as no line has its number
    folder.jsonl     the questions that are about no single picture, and folder.now
    rule-<mark>.txt  an instruction. Most of them are the same for every picture, so each one is there once
The run writes, and the workbench reads. Nothing that goes wrong in here reaches the run. The log gets only the kind of an error, because its words can quote a question.
"""
import asyncio
import functools
import hashlib
import json
import logging
import os
import re
import shutil
import threading
import time
from collections import Counter
from contextlib import contextmanager, suppress
from contextvars import ContextVar

from noctq_basalt import Away
from noctq_gpu import GpuAdmissionError
from noctq_helper import BUILT_IN, ask, at_work, current, is_large, listens
from noctq_lease import LeaseBusy
from noctq_names import HELPERS
from noctq_stop import Stopped

RUNS = 3  # So many are kept, the newest ones.
LONG = 60  # Seconds. An answer that takes longer is worth a look.
EVERY = .5  # Seconds between two copies of an answer that grows.
FOLDER = 'folder'  # In the place of a picture. The name of a picture always has an ending.
LIST = '清單'  # The stage whose questions are about the whole folder.
WAITS = GpuAdmissionError, LeaseBusy, Away  # Nothing was sent. patient() in train_style.py asks again, and it is still the same question then.
log = logging.getLogger('noctq-board.asked')
stage = ContextVar('noctq_stage_of_a_training', default='')  # What is being done, in the words of the page.
_picture = ContextVar('noctq_course_of_a_picture', default=None)  # The Course of the picture in work.
_run, _logged = None, set()  # The Run of this process, see begin(), and the kinds of errors that the log has.


def quietly(work):
    @functools.wraps(work)
    def careful(*args, **more):
        try:
            return work(*args, **more)
        except Exception as exc:
            if (kind := type(exc).__name__) not in _logged:  # A full disk would say so twice a second.
                _logged.add(kind)
                log.warning('A question of a training was not kept: %s', kind)
    return careful


# ---------- the run ----------
class Course:
    """The questions about one picture, one after the other. Without a file: those about the whole folder."""
    def __init__(self, file=FOLDER):
        self.file, self.turn = file, 0  # turn: how often the question of this moment was asked.
        self.why = None  # The next question is the last one once more, because of this.
        self.waits = None  # A question that could not be sent yet.


class Run:
    """The questions of this process. The folder comes with the first of them, so a run that asks nothing pushes no other one out."""
    def __init__(self, home, name, key):
        self.home, self.about, self.folder = home, {'name': name, 'key': key}, None
        self.count, self.rules, self.whole, self.lock = 0, set(), Course(), threading.Lock()

    def number(self):
        with self.lock:
            if not self.folder:
                began = time.time()
                folder = self.home / str(round(began * 1000))
                folder.mkdir(parents=True)
                (folder / 'run.json').write_text(json.dumps({**self.about, 'began': began}, ensure_ascii=False), 'utf-8')
                self.folder = folder
                for old in _runs(self.home)[RUNS:]:
                    _remove(old)
            self.count += 1
            return self.count

    def rule(self, text):
        """The mark of this instruction. Whoever has it first writes it down."""
        data = text.encode('utf-8', 'replace')
        mark = hashlib.sha256(data).hexdigest()[:12]
        with self.lock:
            if mark not in self.rules:
                (self.folder / f'rule-{mark}.txt').write_bytes(data)
                self.rules.add(mark)
        return mark


class Question:
    """One question, from the moment when it may have to wait for the card. Whoever asks calls all of this, so it is quick, and an error in it goes no further."""
    def __init__(self, run, course, system, request, how):
        how = {**ask.__kwdefaults__, **how}
        helper = current(how['helper']) or BUILT_IN
        self.course, self.same, self.odds, self.at = course, (system, request), bool(how['odds']), time.time()
        self.got = self.first = self.due = None  # When a model had the card for it, when the first piece came, and the next copy.
        self.said, self.thought, self.state, self.since, self.kept = [], 0, 'wait', self.at, 0
        why, course.why = course.why, None
        course.turn = course.turn + 1 if why else 1
        number = run.number()
        self.path = run.folder / f'{course.file}.now'
        first = how['first'] if how['png'] and is_large(helper) else None  # Such a model gets this line, then the picture, and then all the rest.
        self.about = {'n': number, 'stage': stage.get(), 'try': course.turn, 'why': why, 'at': self.at, 'model': HELPERS.get(helper, helper), 'tokens': how['tokens'], 'heat': how['temperature'],
                      'think': how['think'], 'picture': bool(how['png']), 'rule': run.rule(f'{first}\n\n{system}' if first else system), 'asked': request}
        self.keep()

    def words(self):
        return ''.join(self.said)

    @quietly
    def keep(self):
        """The copy for whoever looks on."""
        self.due, self.kept = None, time.monotonic()
        fresh = self.path.with_name(self.path.name + '.tmp')
        fresh.write_bytes(_packed({**self.about, 'state': self.state, 'since': self.since, 'got': self.got, 'first': self.first and round(self.first - (self.got or self.at), 1), 'thought': self.thought, 'said': self.words()}))
        for _ in range(8):
            try:
                return os.replace(fresh, self.path)
            except PermissionError:  # Somebody reads it right now.
                time.sleep(.025)

    def turns(self, state):
        if state != self.state:
            self.state, self.since = state, time.time()

    @quietly
    def works(self, there):
        """For at_work: a model has the card for this question. Until then it waits."""
        if there:
            self.got, self.due = time.time(), None
            self.turns('read')
            self.keep()

    @quietly
    def heard(self, piece='', thought=False, anew=False):
        """For listens, see Live.heard() in noctq_live.py."""
        self.first = self.first or time.time()
        if thought or anew:  # Of a thought nobody hears more than that there is one. What came before was one too, when the answer begins anew.
            self.thought += len(self.said) or 1
            self.said = []
        if not thought:
            self.said.append(piece)
        self.turns('think' if thought else 'write')
        left = self.kept + EVERY - time.monotonic()
        if left <= 0:
            self.keep()
        elif not self.due:  # So the last piece is seen as well when no other one follows for a while.
            self.due = asyncio.get_running_loop().call_later(left, self.keep)

    @quietly
    def waits(self, exc):
        """It was not sent. The next question is this one."""
        self.got, self.due, self.course.waits = None, None, self
        self.turns('engine' if isinstance(exc, Away) else 'wait')
        self.keep()

    @quietly
    def answered(self, answer, whole):
        """What the model wrote counts, and not what the program made of it: with odds there are numbers in the place of its words, and half a JSON is nothing at all."""
        words = self.words().strip()
        self.over('ok', words or answer, cut=not whole, sure=answer if self.odds and words and words != answer else None)

    @quietly
    def ended(self, exc):
        stopped = isinstance(exc, Stopped) or not isinstance(exc, Exception)  # By the person, or with the process.
        self.over('stopped' if stopped else 'failed', self.words(), wrong=None if stopped else str(exc) or type(exc).__name__)

    def over(self, end, said, **more):
        now = time.time()
        if self.due:
            self.due.cancel()
        row = {**self.about, 'waited': round((self.got or now) - self.at, 1), 'first': self.first and round(self.first - (self.got or self.at), 1), 'seconds': round(now - self.at, 1), 'end': end, 'said': said, 'thought': self.thought, 'loop': repeated(said), **more}
        with self.path.with_suffix('.jsonl').open('ab') as lines:
            lines.write(_packed({k: v for k, v in row.items() if v is not None and v is not False}) + b'\n')
        with suppress(OSError):  # Somebody may read it. Its number says that it is over.
            self.path.unlink()


def _packed(about):
    return json.dumps(about, ensure_ascii=False).encode('utf-8', 'replace')  # An answer can break off in the middle of an emoji.


def begin(home, name, key):
    """Everything that this process asks from now on is kept. key: of the run, see noctq_training.begin()."""
    global _run
    _run = Run(home, name, key)


def end():
    global _run
    _run = None


def picture(file):
    """What this context asks from now on is about this picture."""
    _picture.set(Course(file))


def during(words):
    """For a function: all that it asks belongs to this stage."""
    def wrap(work):
        @functools.wraps(work)
        def staged(*args, **more):
            token = stage.set(words)
            try:
                return work(*args, **more)
            finally:
                stage.reset(token)
        return staged
    return wrap


def _course():
    return _run.whole if stage.get() == LIST else _picture.get() or _run.whole


def again(why):
    """The next question is the last one once more. why: failed, or script for an answer with characters that do not belong there."""
    if _run:
        _course().why = why


@quietly
def _next(system, request, how):
    if not _run:
        return None
    course = _course()
    waited, course.waits = course.waits, None
    return waited if waited and waited.same == (system, request) else Question(_run, course, system, request, how)


@contextmanager
def question(system, request, how):
    """Around one question of the run. What it yields gets (answer, whether it is whole). how: see noctq_helper.ask()."""
    asked = _next(system, request, how)
    if not asked:
        yield lambda answer, whole: None
        return
    card, pieces = at_work.set(asked.works), listens.set(asked.heard)
    try:
        yield asked.answered
    except WAITS as exc:
        asked.waits(exc)
        raise
    except BaseException as exc:
        asked.ended(exc)
        raise
    finally:
        listens.reset(pieces)
        at_work.reset(card)


# ---------- an answer that runs in circles ----------
WORD, BREAK = re.compile(r'[\u3400-\u9fff]|[^\W\d_\u3400-\u9fff]+'), re.compile(r'[\n，,。；;：:！!？?、｜|]+|\.(?!\d)')


def repeated(text):
    """[the words that come again and again, how often], or None. Only arithmetic. It is a mark for somebody who looks, and nothing is done because of it.

    Either the end goes round: the very same letters, four times or more. Or a phrase of five words or more is there five times, whatever number stands in it.
    Set words such as 對 behind their numbers are neither, and boxes in different places are neither."""
    end = text.rstrip()
    for size in range(1, len(end) // 4 + 1):
        if end[-1] != end[-1 - size]:
            continue
        unit, at, times = end[-size:], len(end), 0
        while at >= size and end[at - size:at] == unit:
            at, times = at - size, times + 1
        if times >= 4 and times * len(re.findall(r'\w', unit)) >= 12:
            head, mark, rest = unit.partition(cut[0]) if (cut := BREAK.search(unit)) else (unit, '', '')  # It may have been cut off anywhere. It is shown from the beginning of a phrase.
            return [(rest + head if rest else head).strip(' \n，,。；;、')[:60] or unit.strip()[:60], times]
    phrases = Counter(p for part in BREAK.split(re.sub(r'\d+', '', text)) if len(WORD.findall(p := part.strip(' \t.-*•()（）'))) >= 5)
    phrase, times = max(phrases.items(), key=lambda one: one[1], default=('', 0))
    return [phrase[:60], times] if times >= 5 else None


# ---------- the workbench ----------
_sums, _adding = {}, threading.Lock()  # {file of a picture: (how far it was read, what its lines come to)}


def _runs(home):
    """The folders of the runs, the newest first."""
    try:
        return sorted((p for p in home.iterdir() if p.name.isdigit()), key=lambda p: int(p.name), reverse=True)
    except OSError:
        return []


def _remove(folder):
    """Somebody may still read in it. What is left then goes with one of the next runs."""
    for _ in range(20):
        shutil.rmtree(folder, ignore_errors=True)
        if not folder.exists():
            return
        time.sleep(.05)


def _read(path):
    for _ in range(20):
        try:
            return json.loads(path.read_bytes())
        except PermissionError:  # It is being replaced right now.
            time.sleep(.01)
        except (OSError, ValueError):
            break
    return {}


def _of(home, name):
    """[(folder, what its small file says)] of the runs of this training, the newest first."""
    return [(folder, about) for folder in _runs(home) if (about := _read(folder / 'run.json')).get('name') == name]


def _pictures(folder):
    """The names in the folder of a run: every picture that something was asked about."""
    try:
        return {p.stem for p in folder.iterdir() if p.suffix in ('.jsonl', '.now')}
    except OSError:
        return set()


def _parsed(data):
    """The lines that are whole. The last one may be on its way."""
    rows = []
    for line in data[:data.rfind(b'\n') + 1].splitlines():
        with suppress(ValueError):
            rows.append(json.loads(line))
    return rows


def _sum(path):
    """What the lines of one picture come to. They are only ever added, so each of them is read once."""
    with _adding:
        at, sums = _sums.get(path, (0, dict.fromkeys(('n', 'count', 'seconds', 'at', 'slow', 'failed', 'again', 'cut', 'loop'), 0) | {'stage': '', 'end': ''}))
        try:
            with path.open('rb') as lines:
                lines.seek(at)
                data = lines.read()
        except OSError:
            return sums
        sums = {**sums}
        for row in _parsed(data):
            sums |= {'n': row['n'], 'stage': row['stage'], 'end': row['end'], 'at': row['at'] + row['seconds'], 'count': sums['count'] + 1, 'seconds': round(sums['seconds'] + row['seconds'], 1)}
            for mark, there in {'slow': row['seconds'] - row.get('waited', 0) > LONG, 'failed': row['end'] == 'failed', 'again': row['try'] > 1, 'cut': row.get('cut'), 'loop': row.get('loop')}.items():
                sums[mark] += bool(there)
        _sums[path] = at + data.rfind(b'\n') + 1, sums
        return sums


def _now(folder, file, last, going):
    """The question that is being answered, or the one that a run broke off at. last: the number of the last one that is over."""
    path = folder / f'{file}.now'
    now = _read(path)
    if now.get('n', 0) <= last:
        return None
    try:
        end = time.time() if going else path.stat().st_mtime
    except OSError:
        return None
    return {**now, 'seconds': round(max(0, end - now['at']), 1), 'waited': round(max(0, (now['got'] or end) - now['at']), 1), 'over': not going, 'loop': repeated(now['said'])}


def files(home, name):
    """The names of all pictures of this training that something is kept of, and FOLDER."""
    return sorted(set().union(*(_pictures(folder) for folder, _ in _of(home, name))))


def listed(home, name, key=None):
    """Every picture with what was asked about it last: those in work first, then the newest. old: that was in a run before the newest one. key: of the run that goes on, or None."""
    found, runs = {}, _of(home, name)
    for folder, about in runs:
        going = key is not None and about.get('key') == key
        for file in _pictures(folder) - {*found}:
            sums = _sum(folder / f'{file}.jsonl')
            now = _now(folder, file, sums['n'], going)
            if now:
                sums = {**sums, 'stage': now['stage'], 'at': now['at'] + now['seconds'], 'count': sums['count'] + 1, 'seconds': round(sums['seconds'] + now['seconds'], 1), 'slow': sums['slow'] + (now['seconds'] - now['waited'] > LONG),
                        'again': sums['again'] + (now['try'] > 1), 'loop': sums['loop'] + bool(now['loop'])}
            found[file] = {'file': file, **sums, 'now': {k: now[k] for k in ('state', 'seconds', 'waited')} if now and going else None, 'halt': bool(now) and not going or not now and sums['end'] == 'stopped', 'old': folder != runs[0][0]}
    with _adding:
        for path in [p for p in _sums if p.parent.parent == home and not p.parent.is_dir()]:
            del _sums[path]
    whole = found.pop(FOLDER, None)
    return {'pictures': sorted(found.values(), key=lambda row: (not row['now'], -row['at'])), 'folder': whole}


def course(home, name, file, since=0, run=None, key=None, work=False):
    """One picture, question by question: the lines from this place on, the instructions that they name for the first time, and the question that is being answered.

    run: where the first lines came from. When a newer run has asked about this picture, all of it comes anew.
    work: the run that goes on has this picture in work, so what an older run asked is not it, also when no question was asked yet.
    folder: the question about the whole folder that is being answered. Every picture waits for the list that comes of it."""
    for folder, about in _of(home, name):
        going = key is not None and about.get('key') == key
        try:
            rows = _parsed((folder / f'{file}.jsonl').read_bytes())
        except OSError:
            rows = []
        now = _now(folder, file, rows[-1]['n'] if rows else 0, going)
        if rows or now or work and going:
            break
    else:
        return {'run': None, 'from': 0, 'rows': [], 'rules': {}, 'now': None, 'work': work, 'folder': None}
    since = min(max(0, since), len(rows)) if run in (None, folder.name) else 0
    known, rules = {row['rule'] for row in rows[:since]}, {}
    for mark in dict.fromkeys(row['rule'] for row in (*rows[since:], *([now] if now else ()))):
        if mark not in known:
            with suppress(OSError):
                rules[mark] = (folder / f'rule-{mark}.txt').read_text('utf-8')
    whole = _now(folder, FOLDER, _sum(folder / f'{FOLDER}.jsonl')['n'], going) if going and file != FOLDER else None
    return {'run': folder.name, 'from': since, 'rows': rows[since:], 'rules': rules, 'now': now, 'work': work, 'folder': whole and {k: whole[k] for k in ('state', 'seconds', 'waited')}}


def forget(home, name):
    """The training is deleted, and all that was asked for it goes too."""
    for folder, _ in _of(home, name):
        _remove(folder)
