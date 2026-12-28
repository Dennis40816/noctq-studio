"""tools/measure.py: jobs that go on after a kill, give way to the owner, and need no internet. All engines are stand-ins."""
import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'tests'), str(ROOT / 'tools')]
import alone  # noqa: E402, F401
import lab  # noqa: E402
from PIL import Image  # noqa: E402

import measure  # noqa: E402
import measure_look  # noqa: E402
import measure_offline  # noqa: E402
import run_all  # noqa: E402
from measure_plan import Job, PlanError, put_json  # noqa: E402

PYTHON = [sys.executable, '-B', '-X', 'utf8']
HIDDEN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
YES = '{"a1": "yes", "a2": "no"}'
PLAN = '''
question = "Which way is better?"
needs = "card"
stages = ["write", "draw", "judge"]
seeds = [11]
[write]
model = "writer"
system = "Write it out."
[draw]
size = [320, 256]
steps = 6
[judge]
model = "judge"
[ways.secretly-plain]
write = false
[ways.secretly-long]
[cases.ball]
words = "a blue ball"
questions = [["Is the ball blue?", "yes"], ["Is there a person?", "no"]]
[cases.house]
words = "a small house on a hill"
questions = [["Is there a house?", "yes"], ["Is it night?", "yes"]]
'''
RUN = '''
question = "How long?"
needs = "processor"
stages = ["run"]
[run]
command = ["{python}", "-B", "one.py", "{words}"]
numbers.count = 'count (\\d+)'
[cases.a]
words = "3"
[cases.b]
words = "44"
[cases.c]
words = "555"
'''
ONE = '''
import pathlib, sys, time
with open(pathlib.Path(__file__).with_name("seen.txt"), "a") as file: file.write(sys.argv[1] + " ")
time.sleep(float(pathlib.Path(__file__).with_name("pause.txt").read_text()))
print("count", len(sys.argv[1]))
'''


class Quiet(unittest.TestCase):
    """What needs no engine and no process."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def job(self, plan, name='one'):
        (self.folder / name).mkdir()
        (self.folder / name / 'plan.toml').write_text(plan, 'utf-8')
        return Job(self.folder / name)

    def test_a_plan_says_what_is_wrong_with_it(self):
        for n, (change, word) in enumerate(((('model = "writer"', 'modell = "writer"'), 'modell'), (('needs = "card"', 'needs = "processor"'), 'card'), (('seeds = [11]', 'seeds = [11, 11]'), 'seeds'), (('"yes"], ["Is it', '"maybe"], ["Is it'), 'questions'),
                                            (('needs = "card"', 'needs = "moon"'), 'needs'), (('words = "a blue ball"', ''), 'words'), (('system = "Write it out."', 'system = "@../../secret.txt"'), 'secret'), (('[cases.ball]', '[cases."a b"]'), 'a b'))):
            with self.subTest(word), self.assertRaisesRegex(PlanError, word):
                self.job(PLAN.replace(*change), f'n{n}')

    def test_the_ports_of_the_daily_workbench_are_refused(self):
        job = self.job(PLAN)
        for said in ({'comfy_url': 'http://127.0.0.1:18188'}, {'ollama_url': 'http://127.0.0.1:18190/'}, {'basalt_url': 'http://127.0.0.1:18191'}):
            with self.assertRaisesRegex(PlanError, '正式版'):
                job.engines(said)
        with self.assertRaisesRegex(PlanError, '正式版'):
            self.job(PLAN + '[engines]\ncomfy_url = "http://127.0.0.1:18886"\n', 'two').engines({'comfy_url': 'http://127.0.0.1:18222'})

    def test_the_items(self):
        job = self.job(PLAN)
        ids = [i['id'] for i in job.items()]
        self.assertEqual([i for i in ids if i.startswith('write')], ['write.ball.secretly-long.11', 'write.house.secretly-long.11'])
        self.assertEqual((len(ids), len(set(ids))), (10, 10))
        self.assertEqual([i['id'] for i in Job(job.folder, small=True).items()], ['write.ball.secretly-long.11', 'draw.ball.secretly-plain.11', 'draw.ball.secretly-long.11', 'judge.ball.secretly-plain.11'])

    def test_what_is_half_there_is_made_again(self):
        job = self.job(PLAN)
        item = next(i for i in job.items() if i['stage'] == 'draw')
        job.picture(item).parent.mkdir()
        job.picture(item).write_bytes(b'12345')
        job.keep(item, bytes=5, seconds=1)
        self.assertIsNotNone(job.record(item))
        job.picture(item).write_bytes(b'123')
        self.assertIsNone(job.record(item))
        job.file(item).write_text('{"bytes": 5', 'utf-8')
        self.assertIsNone(job.record(item))

    def fill(self, job):
        """long: 3 of 4 answers, one whole picture. plain: 2 of 4, none."""
        right = {('ball', 'secretly-long'): [True, True], ('house', 'secretly-long'): [True, False], ('ball', 'secretly-plain'): [True, False], ('house', 'secretly-plain'): [False, True]}
        for n, item in enumerate(job.items()):
            if item['stage'] == 'write':
                job.keep(item, text='Words of it.', letters=12 + n, seconds=2 + n, was_loaded=bool(n), whole=True)
            elif item['stage'] == 'draw':
                data = io.BytesIO()
                Image.effect_noise((900, 700), 80).convert('RGB').save(data, 'PNG')
                job.picture(item).parent.mkdir(exist_ok=True)
                job.picture(item).write_bytes(data.getvalue())
                job.keep(item, bytes=len(data.getvalue()), seconds={'secretly-plain': 5, 'secretly-long': 7}[item['way']] + (item['case'] == 'house'))
            else:
                job.keep(item, answers=['yes', 'no'], right=right[item['case'], item['way']], seconds=1)

    def test_the_numbers_of_look(self):
        job = self.job(PLAN)
        self.fill(job)
        got = measure_look.build(job)
        long, plain = got['ways']['secretly-long'], got['ways']['secretly-plain']
        self.assertEqual([(w['right'], w['answers'], w['all_right'], w['pictures']) for w in (long, plain)], [(3, 4, 1, 2), (2, 4, 0, 2)])
        self.assertEqual((long['pairs'], plain['pairs']), ({'secretly-plain': {'won': 1, 'lost': 0, 'even': 1}}, {'secretly-long': {'won': 0, 'lost': 1, 'even': 1}}))
        self.assertEqual(plain['seconds']['draw'], {'n': 2, 'median': 5.5, 'low': 5, 'high': 6})
        self.assertEqual((long['letters']['median'], long['loads']), (12.5, 1))
        self.assertEqual(got['questions'][1], {'case': 'ball', 'question': 'Is there a person?', 'expected': 'no', 'right': {'secretly-plain': [0, 1], 'secretly-long': [1, 1]}})
        folder = job.folder / 'result'
        table = (folder / 'table.txt').read_text('utf-8')
        self.assertIn('3/4', table)
        self.assertIn('1 贏、0 輸、1 平' if long['letter'] == 'A' else '0 贏、1 輸、1 平', table)
        for name in ('table.txt', 'texts.txt'):
            self.assertNotIn('secretly', (folder / name).read_text('utf-8'), 'whoever judges must not see the way')
        self.assertIn(f'{long["letter"]} = secretly-long', (folder / 'key.txt').read_text('utf-8'))
        self.assertEqual(json.loads((folder / 'result.json').read_text('utf-8')), got)
        with Image.open(folder / 'sheet-1-1.jpg') as sheet:
            sheet.load()
        self.assertLess((folder / 'sheet-1-1.jpg').stat().st_size, 1_500_000)

    def test_a_large_sheet_is_made_small(self):
        self.assertLess(len(measure_look.small(Image.effect_noise((3000, 3000), 120).convert('RGB'))), 1_500_000)

    def test_clear_takes_only_the_pictures_of_the_tool(self):
        queue = measure.Queue(self.folder / 'q')
        queue.jobs.mkdir(parents=True)
        job = self.job(PLAN, 'q/jobs/one')
        with self.assertRaisesRegex(measure.Trouble, '沒做完'):
            measure.clear(job)
        self.fill(job)
        with self.assertRaisesRegex(measure.Trouble, '沒有人看過'):
            measure.clear(job)
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(measure.main(['--queue', str(queue.folder), 'look', 'one']), 0)
        (job.folder / 'pictures' / 'mine.png').write_bytes(b'x')
        count, _, strange = measure.clear(job)
        self.assertEqual((count, strange), (4, ['mine.png']))
        self.assertEqual([p.name for p in (job.folder / 'pictures').iterdir()], ['mine.png'])
        self.assertTrue((job.folder / 'result/sheet-1-1.jpg').is_file())
        self.assertEqual(measure.state(job, None)[0], 'done', 'a cleared job is not drawn again')

    def test_the_line_can_be_changed(self):
        queue = measure.Queue(self.folder / 'q')
        queue.jobs.mkdir(parents=True)
        for name in 'abc':
            self.job(RUN, f'q/jobs/{name}')
        with contextlib.redirect_stdout(io.StringIO()):
            for words in (['up', 'c'], ['down', 'a'], ['up', 'c']):
                measure.main(['--queue', str(queue.folder), *words])
        self.assertEqual(queue.names(), ['c', 'a', 'b'])

    def test_every_share_of_the_tests_together_is_the_whole_run(self):
        parts = [[str(n)] for n in range(23)]
        self.assertEqual(sorted(sum((run_all.shared(parts, f'{n}/6') for n in range(1, 7)), [])), sorted(parts))

    def test_which_programs_get_the_guard(self):
        me, file = sys.executable, measure_offline.FILE
        for said, want in ((['x.py', 'a'], [file, 'x.py', 'a']), (['-B', '-X', 'utf8', '-c', 'pass'], ['-B', '-X', 'utf8', file, '-c', 'pass']), (['-Wx', '-m', 'unittest'], ['-Wx', file, '-m', 'unittest']),
                           (['-V'], ['-V']), (['-'], ['-']), ([file, 'x.py'], [file, 'x.py'])):
            self.assertEqual(measure_offline.guarded([me, *said]), [me, *want])
        self.assertEqual(measure_offline.guarded(['node', 'x.js']), ['node', 'x.js'])


class Working(unittest.TestCase):
    """With the processes and the stand-ins."""
    GROUP = 1

    def setUp(self):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.family = lab.programs.Together()
        self.addCleanup(self.family.end)
        self.comfy_url = self.ollama_url = ''
        self.settings = {'gpu_lease_dir': str(self.folder / 'lease'), 'gpu_admission_mib': 0, 'quiet_seconds': 1, 'busy_percent': 101, 'free_gb': 0, 'look_again': 1, 'basalt_url': f'http://127.0.0.1:{self.pair()}'}
        self.queue = measure.Queue(self.folder / 'queue')
        self.write()

    @staticmethod
    def pair():
        """A port whose next one is free too. That one is for the check."""
        while True:
            port, claim = lab.free_port(), lab.socket.socket(lab.socket.AF_INET, lab.socket.SOCK_DGRAM)
            try:
                claim.bind(('127.0.0.1', port + 1))
                lab.claims.append(claim)
                return port
            except OSError:
                claim.close()

    def write(self, **more):
        self.settings.update(more)
        put_json(self.queue.folder / 'settings.json', self.settings)

    def engines(self, basalt=False):
        comfy, ollama = lab.free_port(), lab.free_port()
        for port, command in ((comfy, ['tests/fake_comfy.py', str(comfy), str(self.folder / 'comfy')]), (ollama, ['tests/fake_ollama.py', str(ollama), 'helper:test'])):
            service = lab.Service(port, [*PYTHON, *command], os.environ)
            service.command[3] = str(ROOT / command[0])
            service.start()
            self.addCleanup(service.kill)
        self.comfy_url, self.ollama_url = f'http://127.0.0.1:{comfy}', f'http://127.0.0.1:{ollama}'
        self.write(comfy_url=self.comfy_url, comfy_output=str(self.folder / 'comfy/output'), comfy_input=str(self.folder / 'comfy/input'), ollama_url=self.ollama_url,
                   names={'writer': 'ollama:helper:test', 'judge': 'ollama:helper:test'})
        if basalt:
            exe, model = self.folder / 'basalt.cmd', self.folder / 'Fast-35B.basalt'
            exe.write_text(f'@"{sys.executable}" -B -X utf8 "{ROOT / "tests/fake_basalt.py"}" %*\n', 'utf-8')
            model.write_bytes(b'x')
            self.write(basalt_exe=str(exe), basalt_models={str(model): ''}, names={'writer': 'basalt:Fast-35B', 'judge': 'ollama:helper:test'})
        self.control(self.ollama_url, answer=YES)

    @staticmethod
    def control(url, **values):
        with lab._open(urllib.request.Request(url + '/control', json.dumps(values).encode()), timeout=5) as reply:
            return json.load(reply)

    def plan(self, name, text, **files):
        folder = self.folder / 'plans' / name
        folder.mkdir(parents=True)
        (folder / 'plan.toml').write_text(text, 'utf-8')
        for file, body in files.items():
            (folder / file.replace('_', '.')).write_text(body, 'utf-8')
        return folder

    def tool(self, *words, code=0):
        done = subprocess.run([*PYTHON, str(ROOT / 'tools/measure.py'), '--queue', str(self.queue.folder), *map(str, words)], capture_output=True, text=True, encoding='utf-8', timeout=90, creationflags=HIDDEN)
        self.assertEqual(done.returncode, code, done.stdout + done.stderr)
        return done.stdout

    def go(self, *words):
        log = open(self.folder / 'go.txt', 'ab')
        self.addCleanup(log.close)
        process = subprocess.Popen([*PYTHON, '-u', str(ROOT / 'tools/measure.py'), '--queue', str(self.queue.folder), 'go', *words], stdout=log, stderr=log, creationflags=HIDDEN)
        self.family.add(process)
        return process

    def until(self, what, seconds=90):
        deadline = time.monotonic() + seconds
        while not (got := what()):
            if time.monotonic() > deadline:
                logs = [self.folder / 'go.txt', *self.queue.folder.glob('jobs/*/log.txt')]
                self.fail('it did not come about\n' + '\n'.join(p.read_text('utf-8', 'replace')[-1500:] for p in logs if p.exists()))
            time.sleep(.03)
        return got

    def done(self, name):
        """The numbers of the finished items, as they were stored."""
        return {p.stem: p.stat().st_mtime_ns for p in (self.queue.jobs / name / 'items').glob('[!.]*.json')}

    def free(self):
        return measure.Lease(Path(self.settings['gpu_lease_dir']), 'looks-on').describe()

    def test_goes_on_after_a_kill_in_every_stage(self):
        self.engines()
        self.tool('add', self.plan('one', PLAN))
        self.control(self.ollama_url, delay=.7)
        self.control(self.comfy_url, steps_delay=.12)
        job, seen = self.queue.job('one'), {}
        for stage, count in (('write', 1), ('draw', 4), ('judge', 8)):
            process = self.go()
            self.until(lambda count=count: len(self.done('one')) >= count)
            self.until(lambda stage=stage: (measure.get_json(job.folder / 'now.json') or {}).get('stage') == stage)
            time.sleep(.25)
            process.kill()
            process.wait()
            self.until(lambda: self.free()['state'] == 'free', 3)  # Its children are gone with it.
            now = self.done('one')
            self.assertEqual({k: now[k] for k in seen}, seen, 'nothing that was finished is made again')
            self.assertLess(len(now), 10)
            seen = now
        self.control(self.ollama_url, delay=0)
        self.assertEqual(self.go().wait(150), 0)
        now = self.done('one')
        self.assertEqual((len(now), {k: now[k] for k in seen}), (10, seen))
        self.assertEqual(job.count(), (10, 10, 0))
        self.assertIn('還沒看的結果：one', self.tool('list'))
        self.assertIn('3/4', self.tool('look', 'one'))
        self.assertIn('沒有還沒看的結果', self.tool('list'))
        self.assertEqual(list((self.folder / 'comfy/output').glob('Measure_*')), [], 'nothing of it stays with ComfyUI')
        self.assertEqual(list((self.folder / 'comfy/input').glob('*')), [])

    def test_goes_on_after_a_kill_of_a_command(self):
        folder = self.plan('two', RUN, one_py=ONE, pause_txt='0')
        self.tool('add', folder)
        job = self.queue.jobs / 'two'
        (job / 'pause.txt').write_text('1.5')
        (job / 'seen.txt').unlink()
        process = self.go()
        self.until(lambda: len(self.done('two')) == 1 and len((job / 'seen.txt').read_text().split()) == 2)
        process.kill()
        process.wait()
        (job / 'pause.txt').write_text('0')
        self.assertEqual(self.go().wait(150), 0)
        self.assertEqual((job / 'seen.txt').read_text().split(), ['3', '44', '44', '555'])
        self.assertIn('count', self.tool('look', 'two'))

    def test_gives_way_and_goes_on(self):
        self.engines()
        self.tool('add', self.plan('one', PLAN))
        self.control(self.comfy_url, steps_delay=.4)
        job = self.queue.job('one')
        process = self.go()
        self.until(lambda: len(self.done('one')) >= 3 and (measure.get_json(job.folder / 'now.json') or {}).get('uid') and self.free()['state'] == 'busy')
        time.sleep(.5)
        lease = measure.Lease(Path(self.settings['gpu_lease_dir']), 'main')
        at, before = time.monotonic(), self.control(self.comfy_url)['free']
        with lease.hold('image', wait=20):
            took = time.monotonic() - at
            self.assertLess(took, 2.5, 'who works here does not wait')  # Alone it takes about half a second. Other tests may run beside this one.
            here = self.done('one')
            self.until(lambda: self.control(self.comfy_url)['free'] > before, 5)
            self.until(lambda: not self.drawing(), 5)
            self.until(lambda: '先讓開' in self.tool('list'), 5)
            time.sleep(1.5)
            self.assertEqual(self.done('one'), here, 'nothing goes on meanwhile')
        self.control(self.comfy_url, steps_delay=.01)
        self.assertEqual(process.wait(150), 0)
        self.assertEqual(job.count(), (10, 10, 0))
        self.assertEqual({k: v for k, v in self.done('one').items() if k in here}, here)
        self.assertEqual(list((job.folder / 'tries').glob('*')) if (job.folder / 'tries').exists() else [], [], 'to give way is no failure')

    def drawing(self):
        with lab._open(self.comfy_url + '/queue', timeout=5) as reply:
            return json.load(reply)['queue_running']

    def test_a_job_that_needs_the_internet(self):
        plan = RUN.replace('needs = "processor"', 'needs = "processor"\ntries = 1')
        for name, body, address in (('direct', 'import urllib.request\nurllib.request.urlopen("http://example.org/x")', 'example.org:80'),
                                    ('below', 'import subprocess, sys\nsys.exit(subprocess.run([sys.executable, "-c", "import asyncio; asyncio.run(asyncio.open_connection(\'192.0.2.7\', 443))"]).returncode)', '192.0.2.7:443'),
                                    ('main', 'import socket\nsocket.create_connection(("127.0.0.1", 18189))', '127.0.0.1:18189')):
            said = self.tool('add', self.plan(name, plan, one_py=body), code=1)
            self.assertIn('需要網路', said)
            self.assertIn(address, said)
        self.assertEqual(self.queue.names(), [])
        self.assertIn('沒有網路也能做', self.tool('check', self.plan('local', plan, one_py='import socket\nsocket.create_server(("127.0.0.1", 0))')))
        self.assertEqual(self.queue.names(), [], 'check alone puts nothing into the line')

    @unittest.skipUnless(shutil.which('curl'), 'needs a program that is not Python')
    def test_another_program_that_needs_the_internet(self):
        plan = RUN.replace('["{python}", "-B", "one.py", "{words}"]', '["curl", "-sf", "https://example.org/x"]')
        self.assertIn('example.org:443', self.tool('add', self.plan('curl', plan), code=1))

    def test_one_line_for_two_and_a_job_that_comes_later(self):
        first = self.plan('first', RUN, one_py=ONE, pause_txt='0')
        self.tool('add', first)
        (self.queue.jobs / 'first/pause.txt').write_text('1')
        process = self.go()
        self.until(self.queue.running)
        self.assertIn('已經在執行', self.tool('go', code=1))
        self.tool('add', first, '--as', 'second', '--later')
        self.assertEqual(process.wait(150), 0)
        for name in ('first', 'second'):
            self.assertEqual(self.queue.job(name).count(), (3, 3, 0))
        self.assertFalse((self.queue.jobs / 'second/unchecked').exists())

    def test_a_model_that_is_not_there(self):
        self.engines(basalt=True)
        model = self.folder / 'Fast-35B.basalt'
        model.rename(self.folder / 'elsewhere')
        self.assertIn('找不到模型檔 Fast-35B.basalt', self.tool('add', self.plan('one', PLAN), code=1))
        self.tool('add', self.folder / 'plans/one', '--later')
        self.tool('add', self.plan('two', PLAN.replace('model = "writer"', 'model = "judge"')), '--later')
        process = self.go()
        self.until(lambda: self.queue.job('two').count() == (10, 10, 0))
        self.assertIn('（找不到模型檔 Fast-35B.basalt）', self.tool('list'))
        self.assertEqual(self.queue.job('one').count()[0], 0)
        (self.folder / 'elsewhere').rename(model)
        self.assertEqual(process.wait(150), 0)
        self.assertEqual(self.queue.job('one').count(), (10, 10, 0))
        self.assertFalse((self.queue.jobs / 'one/waits.json').exists())

    def test_the_engine_says_that_a_model_is_missing(self):
        self.engines()
        self.tool('add', self.plan('one', PLAN))
        self.control(self.comfy_url, mode='missing-model')
        process = self.go()
        self.until(lambda: 'ComfyUI 找不到指定的模型檔' in self.tool('list'))
        self.assertEqual(self.queue.job('one').count(), (2, 10, 0), 'it waits and does not count as failed')
        self.control(self.comfy_url, mode='ok')
        self.assertEqual(process.wait(150), 0)
        self.assertEqual(self.queue.job('one').count(), (10, 10, 0))

    def test_a_broken_picture(self):
        self.engines()
        self.tool('add', self.plan('one', PLAN))
        self.control(self.comfy_url, mode='cut')
        before = self.control(self.comfy_url)['prompt']
        self.assertEqual(self.go().wait(150), 0)
        job = self.queue.job('one')
        self.assertEqual(self.control(self.comfy_url)['prompt'] - before, 12, 'each of the four pictures is tried three times')
        self.assertEqual(job.count(), (10, 10, 8), 'and the rest goes on')
        self.assertIn('failed.txt', self.tool('look', 'one'))
        self.control(self.comfy_url, mode='black once')
        self.assertIn('8 個失敗', self.tool('again', 'one'))
        self.assertEqual(self.go().wait(150), 0)
        self.assertEqual(self.queue.job('one').count(), (10, 10, 0), 'one black picture is drawn again')

    def test_the_judge_is_not_told_the_way_and_an_edit_gets_its_picture(self):
        self.engines()
        folder = self.plan('edit', PLAN.replace('words = "a blue ball"', 'words = "a blue ball"\npictures = ["given.png"]').replace('steps = 6', 'steps = 6\nturbo = false\nside = 320'))
        Image.new('RGB', (320, 256), (10, 90, 30)).save(folder / 'given.png')
        self.tool('add', folder)
        self.assertEqual(self.go().wait(150), 0)
        self.assertEqual(self.queue.job('edit').count(), (10, 10, 0))
        asked = json.dumps(self.control(self.ollama_url)['asked'])
        self.assertIn('Is ', asked)
        self.assertNotIn('secretly', asked)
        with Image.open(self.queue.jobs / 'edit/pictures/draw.ball.secretly-plain.11.png') as picture:
            self.assertEqual(picture.getpixel((5, 5))[:3], (10, 90, 30))

    def test_stop_and_again(self):
        self.tool('add', self.plan('one', RUN, one_py=ONE, pause_txt='0'))
        (self.queue.jobs / 'one/pause.txt').write_text('2')
        process = self.go('--stay')
        self.until(lambda: 'one' in (self.queue.running() or {}).get('jobs', []))
        self.tool('stop', 'one')
        self.until(lambda: self.queue.running()['jobs'] == [])
        self.assertIn('放在一旁', self.tool('list'))
        (self.queue.jobs / 'one/pause.txt').write_text('0')
        self.tool('again', 'one')
        self.until(lambda: self.queue.job('one').count()[0] == 3)
        self.assertIn('已停止', self.tool('stop'))
        self.assertEqual(process.wait(10), 0)


if __name__ == '__main__':
    unittest.main()
