"""Measurements that need no internet and nobody beside them. A job goes into the line, "go" does one after the other, and later somebody only reads the results.

    python tools/measure.py check FOLDER            the smallest item of every stage, with the internet cut off for it
    python tools/measure.py add FOLDER              the same check, and then the job stands in the line (--as NAME, --later: check it when its turn comes)
    python tools/measure.py go                      do the line (--away: in the background, --now: do not wait for five quiet minutes, --stay: do not end with the line)
    python tools/measure.py list                    what runs, what waits and for what, which results nobody has read
    python tools/measure.py look JOB                the numbers, the sheets and the texts of a job, and it counts as read (--key: which letter is which way)
    python tools/measure.py up JOB | down JOB       change the line, also while it runs
    python tools/measure.py stop [JOB]              stop all, or set one job aside. What is finished stays
    python tools/measure.py again JOB               put it back into the line, and try its failed items again
    python tools/measure.py drop JOB                take it out of the line. Its folder is moved to dropped/, and nothing is deleted
    python tools/measure.py clear JOB               delete the pictures of a job that was read

The line lies in cache/measure of the main folder. NOCTQ_MEASURE or --queue names another place. docs/DEVELOPMENT.md has the form of a plan."""
import argparse
import contextlib
import ctypes
import http.client
import json
import msvcrt
import os
import re
import shutil
import statistics
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / 'app'), str(HERE.parent / 'tests')]
import measure_look  # noqa: E402
import measure_offline as offline  # noqa: E402
import measure_plan  # noqa: E402
from measure_plan import NAME, ROOT, Job, PlanError, changed, get_json, gone, patiently, put_json  # noqa: E402
from measure_work import WAITS, answers, lacks, plain, sweep  # noqa: E402
from noctq_lease import Lease, process_key  # noqa: E402  It knows no settings and no port.
from programs import Together, kernel  # noqa: E402

HIDDEN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
DEFAULTS = {
    'environment': 'bench-test',  # The name in the line for the card.
    'owners': ['main', 'preview'],  # The environments in which somebody works. Everything gives way to them.
    'quiet_seconds': 300,  # So long nobody of them has used the card before it goes on.
    'gpu_lease_dir': '~/.noctq/gpu',
    'board_port': 19474,  # Nothing listens there. The program of the workbench only wants a number.
    'busy_percent': 60, 'free_gb': 12,  # A job for the processor begins only below this load and above this free memory.
    'look_again': 20,  # Seconds until a job that waits for an engine is looked at again.
    'names': {},  # Short names for models, so that a plan fits every computer.
}


class Trouble(Exception):
    """In words for the person at the keyboard."""


def reason(exc):
    """The same words every time for the same mistake, so that it is said only once."""
    if isinstance(exc, PermissionError) and exc.filename:
        return f'別的程式正開著 {exc.filename2 or exc.filename}'
    return str(exc) if isinstance(exc, (PlanError, Trouble)) else f'{type(exc).__name__}: {exc}'


def main_folder():
    """The folder of the repository itself, also from a worktree. What lies in cache/ there outlives every worktree."""
    said = ROOT / '.git'
    if said.is_file() and (found := re.match(r'gitdir: (.+)', said.read_text('utf-8'))):
        inside = (ROOT / found[1].strip()).resolve()
        if inside.parent.name == 'worktrees':
            return inside.parents[2]
    return ROOT


@contextlib.contextmanager
def locked(path, wait=10):
    """Gives False when another process holds it for longer than wait. The system lets go of it when a process ends."""
    path.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + wait
    with open(path, 'a+b') as file:
        while True:
            try:
                file.seek(0)
                msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
                break
            except OSError:
                if time.monotonic() >= deadline:
                    yield False
                    return
                time.sleep(.05)
        try:
            yield True
        finally:
            file.seek(0)
            msvcrt.locking(file.fileno(), msvcrt.LK_UNLCK, 1)


class Queue:
    def __init__(self, folder):
        self.folder = Path(folder).resolve()
        self.jobs = self.folder / 'jobs'
        self._read = {}

    def settings(self, begin=True):
        """settings.json beside the line. The first call writes one that can be filled in."""
        file, blank = self.folder / 'settings.json', {'comfy_url': '', 'comfy_output': '', 'comfy_input': '', 'ollama_url': '', 'basalt_url': '', 'basalt_exe': '', 'basalt_models': {}, 'turbo_lora': ''}
        if begin and not file.exists():
            put_json(file, {**DEFAULTS, **blank})
        said = get_json(file)
        if not isinstance(said, dict):
            raise Trouble(f'{file} 讀不懂，請檢查格式。')
        for key, usual in {**DEFAULTS, **blank}.items():
            form = (int, float) if isinstance(usual, (int, float)) else type(usual)
            if key in said and (not isinstance(said[key], form) or isinstance(said[key], bool)):
                raise Trouble(f'{file} 的 {key} 寫法不對，要像 {json.dumps(usual, ensure_ascii=False)}。')
        return {**DEFAULTS, **said}

    def names(self):
        """The line, first job first. A job that is there and in no line, because the computer went off in that moment, comes last."""
        there = {p.parent.name for p in self.jobs.glob('*/plan.toml')}
        line = get_json(self.folder / 'line.json')
        line = [n for n in line if n in there] if isinstance(line, list) else []
        return line + sorted(there - set(line))

    def change(self, how):
        with locked(self.folder / 'line.lock') as ours:
            if not ours:
                raise Trouble('別的指令正在改佇列，請再試一次。')
            put_json(self.folder / 'line.json', how(self.names()))

    def job(self, name):
        """The job, read again only when its plan changed."""
        file = self.jobs / name / 'plan.toml'
        if not NAME.match(name) or not file.is_file():
            raise Trouble(f'沒有叫 {name} 的工作。用 list 看有哪些。' if not file.is_file() else f'資料夾的名稱 {name} 不能用。只用英文字母、數字、- 和 _。')
        stamp = file.stat().st_mtime_ns
        if self._read.get(name, (None,))[0] != stamp:
            real = next((n for n in os.listdir(self.jobs) if n.lower() == name.lower()), name)  # As it is written there. The letters of the ways come from the name.
            self._read[name] = stamp, Job(self.jobs / real)
        return self._read[name][1]

    def running(self):
        """What the process of go wrote about itself, while it lives."""
        note = get_json(self.folder / 'running.json')
        return note if note and process_key(note['pid']) == note['key'] else None


def state(job, running):
    """(word, more) for the list and for go: runs, done, stopped, waits or line."""
    if running and job.name in running.get('jobs', []):
        return 'runs', ''
    if (job.folder / 'stopped.json').is_file():
        return 'stopped', (get_json(job.folder / 'stopped.json') or {}).get('why', '')
    done, all_, _ = job.count()
    if done == all_:
        return 'done', ''
    if wait := get_json(job.folder / 'waits.json'):
        return 'waits', wait['why']
    return 'line', ''


class Owner:
    """Whether somebody works with the card, by the names in the line for it and nothing else."""

    def __init__(self, queue, settings, patient=True):
        self.lease = Lease(Path(settings['gpu_lease_dir']).expanduser(), settings['environment'])
        self.names, self.quiet, self.given = set(settings['owners']), settings['quiet_seconds'] if patient else 0, queue.folder / 'now'
        self.last = None  # When one of them was seen last, by a clock that nobody sets.
        self.seen = self.stamp()

    def stamp(self):
        return self.given.stat().st_mtime_ns if self.given.exists() else 0

    def here(self):
        """Somebody of them has the card or stands in the line for it."""
        now = self.lease.describe()
        if now.get('environment') in self.names or any(w['environment'] in self.names for w in now['waiting']):
            self.last, self.seen = time.monotonic(), self.stamp()
            return True
        return False

    def calm(self):
        if self.here():
            return False
        return self.last is None or time.monotonic() - self.last >= self.quiet or self.stamp() not in (0, self.seen)

    def holder(self):
        return get_json(self.lease.folder / 'holder.json', {}).get('pid')


class Computer:
    """How busy the processor was since the last look, and how much memory is free."""

    def __init__(self):
        self.kernel, self.before, self.load, self.at = ctypes.WinDLL('kernel32'), self.times(), 100.0, time.monotonic()

    @staticmethod
    def times():
        idle, kernel, user = (ctypes.c_ulonglong() for _ in range(3))
        ctypes.WinDLL('kernel32').GetSystemTimes(*(ctypes.byref(v) for v in (idle, kernel, user)))
        return idle.value, kernel.value + user.value  # The time of the kernel holds the idle one.

    def look(self):
        if time.monotonic() - self.at < 2:
            return
        now = self.times()
        idle, all_ = (a - b for a, b in zip(now, self.before))
        self.load, self.before, self.at = 100 * (1 - idle / all_) if all_ else 100.0, now, time.monotonic()

    def free_gb(self):
        status = (ctypes.c_ulonglong * 8)()
        ctypes.cast(status, ctypes.POINTER(ctypes.c_uint32))[0] = ctypes.sizeof(status)
        self.kernel.GlobalMemoryStatusEx(ctypes.byref(status))
        return status[2] / 2 ** 30

    def room(self, settings):
        return self.load < settings['busy_percent'] and self.free_gb() > settings['free_gb']


def out_of_line(ids, settings):
    """Take away the places in the line for the card of programs that have ended. Each would count for five seconds more, and whoever asks for the card would stand behind it."""
    for pid in ids:
        with contextlib.suppress(OSError):
            for ticket in Path(settings['gpu_lease_dir']).expanduser().glob(f'ticket-*-{pid}-*.json'):
                gone(ticket)


class Child:
    """One job at work, in a process that ends with everything that it started, also when this one is killed."""

    def __init__(self, queue, job, settings, small=False):
        self.job, self.settings, self.small = Job(job.folder, small), settings, small
        self.job.at.mkdir(exist_ok=True)
        for name in ('waits.json', 'wanted.txt'):
            gone(self.job.at / name)
        put_json(queue.folder / 'settings-now.json', settings)
        self.family, self.begun = Together(), time.monotonic()
        with open(self.job.at / 'log.txt', 'ab') as log:
            self.process = subprocess.Popen([sys.executable, '-s', '-B', '-u', str(HERE / 'measure_work.py'), str(job.folder), str(queue.folder), *(['--small'] if small else [])],
                                            stdin=subprocess.DEVNULL, stdout=log, stderr=log, creationflags=HIDDEN, env={**os.environ, 'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1'})
        try:
            self.family.add(self.process)
        except OSError:  # Nobody could end it with this process.
            self.process.kill()
            raise

    def end(self, holder=None):
        """End it now and take the card back from the engines that go on without it. holder: who has the card, by the note of the lease."""
        ids = self.family.members()
        kernel.TerminateJobObject(self.family.job, 1)  # Before anything else. Together.end() first looks at every thread of the computer, and that took up to 2.7 s on a busy one.
        self.process.wait()
        out_of_line(ids, self.settings)
        give_back(self.job, self.settings, holder in ids)
        self.tidy()

    def tidy(self):
        """After the process has ended: nothing that it started stays, and it stands in no line."""
        out_of_line([self.process.pid], self.settings)
        if self.family.members():
            self.family.end()

    def over(self):
        return self.process.poll() is not None


def give_back(job, settings, ours=False):
    """Stop what our ComfyUI still draws for this job, and unload the models. ours: the job had the card, so everything that this ComfyUI did until now was for it."""
    try:
        use, kinds = job.engines(settings), job.kinds(settings)
        models = [m.partition(':')[2] for m in job.models(settings) if m.startswith('ollama:')]
    except PlanError:
        return
    now, at = get_json(job.at / 'now.json') or {}, time.time()  # Before the next start of this job writes a new one.

    def tell(url, body):
        with contextlib.suppress(OSError, ValueError, http.client.HTTPException), plain(urllib.request.Request(url, json.dumps(body).encode(), {'Content-Type': 'application/json'}), timeout=3) as reply:
            return reply.read()

    def for_job(row):
        """Whether ComfyUI has it from this job. What came after its end belongs to whoever has the card now, or to the next start of the job."""
        if len(row) < 4:
            return False
        if now.get('uid') and now['uid'] in json.dumps(row[2]):  # The picture at work, by its own name.
            return True
        more = row[3] or {}
        when = more.get('create_time', at * 1000 if time.time() - at < 3 else float('inf'))
        return (ours or more.get('client_id') == job.mark()) and when <= at * 1000

    def comfy():
        url, said = use['comfy_url'], None
        for _ in range(6):  # It answers late while it loads a model. Nobody waits for this thread.
            if (said := answers(url + '/queue', 10)) is not None:
                break
        rows = [r for key in ('queue_running', 'queue_pending') for r in (said or {}).get(key, [])]
        mine = [r for r in rows if for_job(r)]
        for row in mine:
            tell(f'{url}/api/jobs/{row[1]}/cancel', {})
        if (ours or mine) and len(mine) == len(rows):
            tell(url + '/free', {'unload_models': True, 'free_memory': True})
        for pause in (0, 1) if now.get('uid') else ():  # Once more after a second, because it may write one of them in this moment.
            time.sleep(pause)
            sweep(use.get('comfy_output'), now['uid'])
            for name in now.get('staged', []) if use.get('comfy_input') else ():
                if re.fullmatch(r'[0-9a-f]{32}\.png', str(name)):
                    with contextlib.suppress(OSError):
                        gone(Path(use['comfy_input']) / name)
    tasks = [lambda name=name: tell(use['ollama_url'] + '/api/generate', {'model': name, 'keep_alive': 0}) for name in models if ours and use.get('ollama_url')]
    if use.get('comfy_url') and ('comfy' in kinds or ours):
        tasks.append(comfy)
    for task in tasks:  # Nobody waits for them: whoever asked for the card has it already.
        threading.Thread(target=task).start()


class Line:
    """The process behind go."""

    def __init__(self, queue, stay=False, say=print):
        self.queue, self.stay, self.say = queue, stay, say
        self.settings = queue.settings()
        self.owner, self.computer = Owner(queue, self.settings), Computer()
        self.places = {'card': None, 'processor': None}
        self.again, self.said, self.told, self.look = {}, {}, None, 0  # Until when a job waits, and for what.
        self.checks, self.built = {}, {}  # How often the check of a job went wrong. For which state of its items a result was made.
        self.wrong, self.unsaid = {}, False

    def note(self):
        """What the other commands may know. A file that cannot be written in this moment is written a second later."""
        me = os.getpid()
        try:
            put_json(self.queue.folder / 'running.json', {'pid': me, 'key': process_key(me), 'since': self.since, 'jobs': [c.job.name for c in self.places.values() if c], 'gives_way': self.told == 'owner'})
            self.unsaid = False
        except OSError:
            self.unsaid = True

    def once(self, what, why):
        """Say it when it is new, and not every time that it looks."""
        if why and self.wrong.get(what) != why:
            self.say(why)
        self.wrong[what] = why

    def run(self):
        self.since, measure_plan.patience = time.time(), 8
        gone(self.queue.folder / 'stop')
        self.note()
        for name in self.queue.names():
            with contextlib.suppress(PlanError, Trouble, OSError):
                job = self.queue.job(name)
                if (job.at / 'now.json').is_file():  # The last process may have been killed in the middle of a picture.
                    give_back(job, self.settings)
                job.count()  # The first time it reads every item. Nobody waits for the card yet.
        self.say('開始')
        try:
            while not (self.queue.folder / 'stop').exists():
                try:
                    if not self.step():
                        break
                    self.once('step', None)
                except Exception as exc:  # Whatever it is, the jobs that can run must go on.
                    self.once('step', f'這一步沒有做成，會再試：{reason(exc)}')
                time.sleep(.15)
            self.say('佇列裡沒有要做的工作了' if not (self.queue.folder / 'stop').exists() else '已停止')
        finally:
            for child in filter(None, self.places.values()):
                child.end(self.owner.holder())
            for name in ('stop', 'running.json', 'now'):
                with contextlib.suppress(OSError):
                    gone(self.queue.folder / name)

    def step(self):
        """One look at everything. False when nothing is left to do."""
        self.computer.look()
        here, card = self.owner.here(), self.places['card']
        if here and card:
            at = time.monotonic()
            try:
                card.end(self.owner.holder())
            finally:
                self.leave('card')
            self.say(f'{card.job.name} 讓出顯示卡，用了 {time.monotonic() - at:.1f} 秒')
        for place, child in self.places.items():
            if child and child.over():
                try:
                    self.finish(place, child)
                except Exception as exc:
                    self.later(child.job.name, exc, child.job)
                self.leave(place)
                self.look = 0
            elif child and (child.job.folder / 'stopped.json').is_file():
                try:
                    child.end(self.owner.holder())
                finally:
                    self.leave(place)
                self.say(f'{child.job.name} 已停止')
        if time.monotonic() < self.look:
            return True
        self.look = time.monotonic() + 1
        if self.unsaid:
            self.note()
        return self.fill() or self.stay

    def leave(self, place):
        self.places[place] = None
        self.note()

    def later(self, name, exc, job=None):
        """One job must not end the line for all the others. It is looked at again a moment later, as when an engine is missing. job: when list should say why."""
        why = reason(exc)
        self.again[name] = time.monotonic() + self.settings['look_again']
        with contextlib.suppress(OSError):
            if job and (job.folder / 'plan.toml').is_file():
                put_json(job.folder / 'waits.json', {'why': why, 'at': time.time()})
        if self.said.get(name) != why:
            self.said[name] = why
            self.say(f'{name} 等一下再試：{why}')

    def result(self, job):
        """Make what a person reads. What is wrong with it must not end the line."""
        items = changed(job.folder / 'items')
        try:
            with contextlib.suppress(PlanError, Trouble, OSError):
                job = self.queue.job(job.name)  # With the plan as it is now, when it can be read.
            measure_look.build(job)
            self.built[job.name] = items
        except Exception as exc:
            self.later(job.name, exc)

    def results(self, names):
        """The results that are missing, because a job was ended between its last item and its result. Not while a job has the card: a large sheet takes seconds, and whoever comes would wait for it."""
        for name in names if not self.places['card'] else ():
            with contextlib.suppress(PlanError, Trouble, OSError):
                job = self.queue.job(name)
                if state(job, None)[0] == 'done' and job.due() and self.built.get(name) != changed(job.folder / 'items') and self.again.get(name, 0) <= time.monotonic():
                    self.result(job)

    def renew(self):
        """The settings as they are now. While somebody changes the file, the last good ones count."""
        try:
            self.settings, wrong = self.queue.settings(begin=False), None
        except Trouble as exc:
            wrong = f'{exc}先用原來的設定。'
        self.once('settings', wrong)

    def fill(self):
        """Give the free places to the first jobs that can run. False when nothing is left to wait for."""
        self.renew()
        busy, names = {c.job.name for c in self.places.values() if c}, self.queue.names()
        self.results(names)
        calm, room, left, heard = self.owner.calm(), self.computer.room(self.settings), bool(busy), {}
        for name in names:
            if name in busy:
                continue
            job = None
            try:
                job = self.queue.job(name)
                if state(job, None)[0] in ('done', 'stopped'):
                    continue
                left = True
                place = 'card' if 'card' in job.plan['needs'] else 'processor'
                if self.places[place] or not (calm if place == 'card' else room) or self.again.get(name, 0) > time.monotonic():
                    continue
                if why := lacks(job, self.settings, heard):
                    self.wait(job, why)
                    continue
                unchecked = (job.folder / 'unchecked').is_file()
                if unchecked:
                    shutil.rmtree(job.folder / 'check', ignore_errors=True)
                self.places[place] = Child(self.queue, job, self.settings, small=unchecked)
            except Exception as exc:  # Somebody changes the plan by hand, or another program holds a file. The other jobs go on, and this one as soon as that is over.
                left = left or name not in self.said  # Perhaps the plan is just being saved, so it looks at least twice.
                self.later(name, exc, job)
                continue
            busy.add(name)
            self.said.pop(name, None)
            self.say(f'{name} {"先試最小的一項" if unchecked else "開始"}（{"／".join(map(str, job.count()[:2]))} 已完成）')
            self.note()
        told = 'owner' if not calm and not self.places['card'] else None
        if told != self.told:
            self.told = told
            self.note()
        return left

    def wait(self, job, why, seconds=None):
        self.again[job.name] = time.monotonic() + (seconds or self.settings['look_again'])
        put_json(job.folder / 'waits.json', {'why': why, 'at': time.time()})
        if self.said.get(job.name) != why:  # Once, and not every time that it looks.
            self.said[job.name] = why
            self.say(f'{job.name} 要等：{why}')

    def finish(self, place, child):
        """The process of a job has ended by itself."""
        child.tidy()
        job, code = child.job, child.process.returncode  # As it was when it began. Meanwhile somebody may have changed the plan.
        if not (job.folder / 'plan.toml').is_file():
            self.say(f'{job.name} 的資料夾不見了，所以不再做它。')
        elif code == WAITS:
            why = (get_json(job.at / 'waits.json') or {}).get('why', '')
            self.wait(job, why, 3 * self.settings['look_again'])
        elif child.small:
            problem, turn = verdict(child), self.checks.pop(job.name, 0) + 1
            if not problem:
                gone(job.folder / 'unchecked')
            elif turn < job.plan['tries'] and not offline.wanted(job.at / 'wanted.txt'):  # It may pass, so it gets a few tries like any other item.
                self.checks[job.name] = turn
                self.wait(job, f'最小的一項沒有做成，會再試。{problem}')
            else:
                put_json(job.folder / 'stopped.json', {'why': problem})
                self.say(f'{job.name} 沒有通過檢查，放到一旁：{problem}')
        elif code == 0:
            self.result(job)
            done, all_, failed = job.count()
            self.say(f'{job.name} 完成 {done}／{all_}，失敗 {failed}')
        else:  # It fell over, so the item that it was at has one try less.
            item, tail = get_json(job.at / 'now.json'), (job.at / 'log.txt').read_text('utf-8', 'replace').strip().splitlines()[-1:]
            why = f'程式中途結束（{code}）：{"".join(tail)[:300]}'
            if item and job.record(item) is None:
                job.failed({k: item[k] for k in ('id', 'stage', 'case', 'way', 'seed')}, why)
            else:
                self.wait(job, why)
            give_back(job, self.settings)
            self.say(job.name, why)


def verdict(child):
    """Why a job is not accepted after its small run, or None. The addresses that it wanted come first."""
    job = child.job
    wanted = offline.wanted(job.at / 'wanted.txt')
    rows = [(i, job.record(i)) for i in job.items()]
    bad = next(((i, r) for i, r in rows if not r or r.get('failed')), None)
    put_json(job.folder / 'checked.json', {'at': time.time(), 'seconds': round(time.monotonic() - child.begun, 1), 'wanted': wanted, 'items': {i['id']: (r or {}).get('failed', 'ok' if r else 'missing') for i, r in rows}})
    if not bad:
        shutil.rmtree(job.at, ignore_errors=True)
        return None
    why = (bad[1] or {}).get('failed') or f'程式中途結束（{child.process.returncode}），見 {job.at / "log.txt"}'
    if wanted:
        return f'它需要網路，想連到 {"、".join(wanted[:5])}。（{bad[0]["id"]}：{why.splitlines()[0]}）'
    return f'{bad[0]["id"]}：{why}'


def tried(queue, job, wait):
    """The small run of a job, right now. Raises Trouble when it does not pass."""
    settings = queue.settings()
    if why := lacks(job, settings):
        raise Trouble(f'現在不能檢查：{why}。要先放進佇列、輪到它時再檢查，加上 --later。')
    card, owner, deadline = 'card' in job.plan['needs'], Owner(queue, settings, patient=False), time.monotonic() + wait
    late = Trouble('等不到顯示卡，所以沒有檢查。要先放進佇列、輪到它時再檢查，加上 --later。')
    while True:
        while card and not owner.calm():
            if time.monotonic() > deadline:
                raise late
            time.sleep(.3)
        child = Child(queue, job, settings, small=True)
        try:
            while not child.over() and not (card and owner.here()) and time.monotonic() < deadline:
                time.sleep(.15)
            if child.over():
                break
            if time.monotonic() >= deadline:
                raise late if card else Trouble(f'最小的一項過了 {wait:.0f} 秒還沒做完。請在 [run] 寫 check，用小一點的指令檢查。')
        finally:
            if child.over():
                child.tidy()
            else:
                child.end(owner.holder())
    if child.process.returncode == WAITS:
        raise Trouble(f'現在不能檢查：{(get_json(child.job.at / "waits.json") or {}).get("why")}')
    if problem := verdict(child):
        raise Trouble(problem)
    return get_json(job.folder / 'checked.json')


MADE = {'result', 'check', 'out', 'log.txt', 'wanted.txt', 'unchecked', *(f'{n}.json' for n in ('about', 'checked', 'read', 'cleared', 'stopped', 'waits', 'now'))}


def fresh(source):
    """Which files copytree leaves out. In the folder of a job these are the ones that the tool wrote, because a job that is repeated measures everything anew. What a person put there stays, also under the same names."""
    job = (source / 'about.json').is_file()

    def leave_out(folder, names):
        made = MADE if Path(folder) == source else ()
        return [n for n in names if n in ('__pycache__', '.git') or job and (n in made or re.fullmatch(r'(?:write|draw|judge|run)\..+\.\d+\.(?:json|png|txt)|\..+\.[0-9a-f]{32}\.new', n))]
    return leave_out


def move(folder, to):
    to.parent.mkdir(parents=True, exist_ok=True)
    try:
        if not to.exists():
            return patiently(os.replace, folder, to)
    except PermissionError:
        if not to.exists():
            raise Trouble(f'別的程式正開著 {folder} 裡的檔案，所以搬不動。關掉它再試一次。') from None
    raise Trouble(f'剛剛有另一個指令加了叫 {to.name} 的工作。用 --as 換一個名稱。')


def add(queue, source, name=None, later=False, accept=True, wait=900):
    """Copy the folder of a plan, try it, and put it into the line."""
    source = Path(source).resolve()
    source = source.parent if source.name == 'plan.toml' else source
    name = name or re.sub(r'[^A-Za-z0-9_-]+', '-', source.name).strip('-')
    if not NAME.match(name):
        raise Trouble('這個名稱不能用。請用 --as 給一個只有英文字母、數字、- 和 _ 的名稱。')
    if accept and (queue.jobs / name).exists():
        raise Trouble(f'已經有叫 {name} 的工作。用 --as 換一個名稱。')
    Job(source)  # A mistake in the plan is told before anything is copied.
    for old in (queue.folder / 'trials').glob('*'):  # Of commands that were killed.
        if old.name.isdecimal() and not process_key(int(old.name)):
            shutil.rmtree(old, ignore_errors=True)
    trial = queue.folder / 'trials' / str(os.getpid()) / name
    shutil.rmtree(trial.parent, ignore_errors=True)
    try:
        shutil.copytree(source, trial, ignore=fresh(source))
        put_json(trial / 'about.json', {'repo': str(ROOT), 'from': str(source), 'added': time.time()})
        job = Job(trial)
        job.engines(queue.settings())  # Refuses the ports of the daily workbench.
        job.models(queue.settings())
        got = None if later else tried(queue, job, wait)
        if accept:
            if later:
                (trial / 'unchecked').touch()
            move(trial, queue.jobs / name)
            queue.change(lambda line: [n for n in line if n != name] + [name])
        return name, got, job
    finally:
        shutil.rmtree(trial.parent, ignore_errors=True)


def left(job):
    """About how many minutes the missing items take, by those that are finished."""
    spent, open_ = {}, {}
    for item in job.items():
        if record := job.record(item):
            if not record.get('failed'):
                spent.setdefault(item['stage'], []).append(record['seconds'])
        else:
            open_[item['stage']] = open_.get(item['stage'], 0) + 1
    if not open_ or set(open_) - set(spent):
        return ''
    return f'，大約還要 {max(1, round(sum(n * statistics.median(spent[s]) for s, n in open_.items()) / 60))} 分鐘'


def listing(queue):
    settings, running, out, unread = DEFAULTS, queue.running(), [], []
    try:
        settings = queue.settings()
    except Trouble as exc:
        out.append(f'{exc}' + ('go 先用原來的設定。' if running else ''))
    out.append(f'佇列在 {queue.folder}。' + (f'go 正在執行（PID {running["pid"]}，{time.strftime("%m-%d %H:%M", time.localtime(running["since"]))} 開始）。' if running else 'go 沒有在執行，用 go --away 開始。'))
    if running and running.get('gives_way'):
        out.append(f'有人在用顯示卡，或剛用完。顯示卡的工作先讓開，安靜 {settings["quiet_seconds"] / 60:g} 分鐘後接著做。')
    names = queue.names()
    for n, name in enumerate(names, 1):
        try:
            job = queue.job(name)
        except (PlanError, Trouble, OSError) as exc:
            out.append(f'{n:>3}. {name}　現在不能做：{exc}')
            continue
        (word, more), (done, all_, failed) = state(job, running), job.count()
        said = {'runs': '正在做', 'done': '完成', 'stopped': '放在一旁', 'waits': '等待中', 'line': '排隊中'}[word]
        unchecked = (job.folder / 'unchecked').is_file()
        if word == 'runs' and (now := get_json(job.folder / ('check/now.json' if unchecked else 'now.json'))):
            more = f'{"先試最小的一項，" if unchecked else ""}{now["id"]}，{max(0, (time.time() - now["at"]) / 60):.0f} 分鐘前開始'
        if word == 'done' and not (job.folder / 'read.json').is_file():
            unread.append(name)
        out.append(f'{n:>3}. {name}　{said} {done}／{all_}{f"，失敗 {failed}" if failed else ""}{left(job) if word in ("runs", "line") else ""}{f"（{more}）" if more else ""}'
                   + ('，還沒檢查過' if unchecked and word != 'runs' else '') + ('，圖已清掉' if job.cleared() else ''))
    out.append('還沒看的結果：' + '、'.join(unread) + '。用 look 名稱 看。' if unread else '沒有還沒看的結果。' if names else '佇列是空的。')
    return '\n'.join(out)


def clear(job):
    """Delete the pictures that the tool made for a job that was read. (number, bytes, what it left alone)"""
    if state(job, None)[0] != 'done':
        raise Trouble('這個工作還沒做完，圖先留著。')
    if not (job.folder / 'read.json').is_file():
        raise Trouble(f'還沒有人看過結果，圖先留著。先執行 look {job.name}。')
    mine, count, size = {}, 0, 0
    for item in job.items():
        if (record := get_json(job.file(item))) and record.get('bytes'):
            mine[job.picture(item)] = record['bytes']
    strange = [p.name for p in (job.folder / 'pictures').glob('*') if mine.get(p) != p.stat().st_size]
    put_json(job.folder / 'cleared.json', {'at': time.time()})  # First, or a crash now would have all of them drawn again.
    for path, bytes_ in mine.items():
        if path.is_file() and path.stat().st_size == bytes_:
            path.unlink()
            count, size = count + 1, size + bytes_
    return count, size, strange


def away(queue, words):
    """Start go apart from this window and this program, so that it goes on when they are closed."""
    command = [sys.executable, '-s', '-B', '-u', str(Path(__file__).resolve()), '--queue', str(queue.folder), 'go', *words]
    env = {**os.environ, 'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1'}
    queue.folder.mkdir(parents=True, exist_ok=True)
    with open(queue.folder / 'go.log', 'ab') as log:
        for apart in (0x01000000, 0):  # CREATE_BREAKAWAY_FROM_JOB. Some programs do not let their children go.
            try:
                process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log, stderr=log, env=env, cwd=ROOT, creationflags=apart | 0x8 | 0x200)  # DETACHED_PROCESS, CREATE_NEW_PROCESS_GROUP
            except OSError:
                continue
            deadline = time.monotonic() + 20
            while process.poll() is None and time.monotonic() < deadline:
                if (running := queue.running()) and running['pid'] == process.pid:
                    return process.pid, bool(apart)
                time.sleep(.1)
            raise Trouble(f'go 沒有開始，原因在 {queue.folder / "go.log"}。')
    raise Trouble('go 沒有開始。')


def main(args=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--queue', default=os.environ.get('NOCTQ_MEASURE') or main_folder() / 'cache/measure')
    commands = parser.add_subparsers(dest='command', required=True)
    for name in ('check', 'add'):
        one = commands.add_parser(name)
        one.add_argument('folder')
        one.add_argument('--wait', type=float, default=900)
        if name == 'add':
            one.add_argument('--as', dest='name')
            one.add_argument('--later', action='store_true')
    one = commands.add_parser('go')
    for flag in ('--away', '--now', '--stay'):
        one.add_argument(flag, action='store_true')
    commands.add_parser('list')
    for name in ('up', 'down', 'again', 'drop', 'clear', 'stop', 'look'):
        one = commands.add_parser(name)
        one.add_argument('job', nargs='?' if name == 'stop' else None)
        if name == 'look':
            one.add_argument('--key', action='store_true')
    said = parser.parse_args(args)
    queue = Queue(said.queue)
    try:
        return act(queue, said)
    except (Trouble, PlanError) as exc:
        print(exc)
    except PermissionError as exc:
        print(f'{reason(exc)}。關掉它再試一次。')
    return 1


def act(queue, said):
    if said.command in ('check', 'add'):
        later = getattr(said, 'later', False)
        name, got, job = add(queue, said.folder, getattr(said, 'name', None), later, said.command == 'add', said.wait)
        if got:
            print(f'{name} 沒有網路也能做，試了 {len(got["items"])} 項，{got["seconds"]:.0f} 秒。' + (f'它想連到 {"、".join(got["wanted"])}，但沒連上也做得完。' if got['wanted'] else ''))
        if said.command == 'add':
            print(f'{name} 排進佇列，共 {len(job.items())} 項。' + ('輪到它時先檢查。' if later else '') + ('' if queue.running() else 'go 沒有在執行，用 go --away 開始。'))
    elif said.command == 'go':
        if said.now:
            queue.folder.mkdir(parents=True, exist_ok=True)
            (queue.folder / 'now').touch()
        if running := queue.running():
            print(f'go 已經在執行（PID {running["pid"]}）。' + ('它不再等安靜的那幾分鐘。' if said.now else '新的工作直接 add 就會做到。'))
            return 0 if said.now else 1
        if said.away:
            pid, apart = away(queue, ['--stay'] * said.stay)
            print(f'go 在背景執行（PID {pid}），記錄在 {queue.folder / "go.log"}。' + ('' if apart else '它仍會跟著開它的程式一起結束，因為那個程式不讓它獨立。'))
            return 0
        with locked(queue.folder / 'go.lock', 0) as ours:
            if not ours:
                print('go 已經在執行。')
                return 1
            Line(queue, said.stay, lambda *words: print(time.strftime('%m-%d %H:%M:%S'), *words, flush=True)).run()
    elif said.command == 'list':
        print(listing(queue))
    elif said.command in ('up', 'down'):
        name = queue.job(said.job).name

        def moved(line):
            at = line.index(name)
            to = max(0, min(len(line) - 1, at + (-1 if said.command == 'up' else 1)))
            line.insert(to, line.pop(at))
            return line
        queue.change(moved)
        print(listing(queue))
    elif said.command == 'stop':
        if said.job:
            put_json(queue.job(said.job).folder / 'stopped.json', {'why': '由你停止'})
            print(f'{said.job} 放到一旁。做完的都留著，用 again {said.job} 接著做。')
        elif not (running := queue.running()):
            print('go 沒有在執行。')
        else:
            (queue.folder / 'stop').touch()
            deadline = time.monotonic() + 15
            while queue.running() and time.monotonic() < deadline:
                time.sleep(.1)
            print('已停止。做完的都留著，下次 go 接著做。' if not queue.running() else f'它還沒停下來（PID {running["pid"]}）。')
    elif said.command == 'again':
        job = queue.job(said.job)
        if job.cleared():
            raise Trouble('它的圖已經清掉，不能接著做。請用 add 加一個新的。')
        tried_again = [i for i in job.items() if (get_json(job.file(i)) or {}).get('failed')]
        for item in tried_again:
            job.file(item).unlink(missing_ok=True)
        for name in ('stopped.json', 'waits.json', *(['read.json'] if tried_again else [])):
            (job.folder / name).unlink(missing_ok=True)
        print(f'{said.job} 回到佇列' + (f'，{len(tried_again)} 個失敗的項目會再試。' if tried_again else '。'))
    elif said.command == 'drop':
        folder = (queue.jobs / said.job).resolve()  # Also one whose plan cannot be read any more.
        if folder.parent != queue.jobs.resolve() or not folder.is_dir():
            raise Trouble(f'沒有叫 {said.job} 的工作。用 list 看有哪些。')
        if folder.name in (queue.running() or {}).get('jobs', []):
            raise Trouble(f'{folder.name} 正在做。先執行 stop {folder.name}。')
        to = queue.folder / 'dropped' / f'{folder.name}-{time.strftime("%m%d-%H%M%S")}'
        move(folder, to)
        queue.change(lambda line: line)
        print(f'{folder.name} 不在佇列裡了。檔案都還在 {to}，不需要時可以自己刪。')
    elif said.command == 'look':
        job = queue.job(said.job)
        done, all_, _ = job.count()
        measure_look.build(job)
        folder = job.folder / 'result'
        print((folder / 'table.txt').read_text('utf-8'))
        for path in sorted(folder.glob('sheet*.jpg')) + [p for p in (folder / 'texts.txt', folder / 'failed.txt') if p.is_file()]:
            print(path)
        if said.key:
            print((folder / 'key.txt').read_text('utf-8').strip())
        if done == all_:
            put_json(job.folder / 'read.json', {'at': time.time()})
        else:
            print('還沒做完，所以不算看過。')
    elif said.command == 'clear':
        count, size, strange = clear(queue.job(said.job))
        print(f'刪掉 {count} 張圖，{size / 2 ** 20:.1f} MB。數字、文字和對照圖留著。' + (f'這些不是工具做的，沒有動：{"、".join(strange)}' if strange else ''))
    return 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.exit(main())
