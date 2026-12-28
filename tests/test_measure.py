"""tools/measure.py: jobs that go on after a kill, give way to the owner, and need no internet. All engines are stand-ins."""
import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'tests'), str(ROOT / 'tools')]
import alone  # noqa: E402, F401
import lab  # noqa: E402
from PIL import Image  # noqa: E402

import measure  # noqa: E402
import measure_look  # noqa: E402
import measure_offline  # noqa: E402
import measure_work  # noqa: E402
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
                fits = right[item['case'], item['way']]
                job.keep(item, answers=[want if fit else 'unsure' for fit, (_, want) in zip(fits, job.plan['cases'][item['case']]['questions'])], seconds=1)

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
                           (['-V'], ['-V']), (['-'], ['-']), ([file, 'x.py'], [file, 'x.py']), (['-Bc', 'pass'], ['-B', file, '-c', 'pass']), (['-cpass'], [file, '-c', 'pass']), (['-Bm', 'unittest'], ['-B', file, '-m', 'unittest']),
                           (['-BX', 'utf8', 'x.py'], ['-BX', 'utf8', file, 'x.py']), (['-Bu', 'x.py'], ['-Bu', file, 'x.py'])):
            self.assertEqual(measure_offline.guarded([me, *said]), [me, *want])
        self.assertEqual(measure_offline.guarded(f'"{me}" -B "a b.py" c'), [me, '-B', file, 'a b.py', 'c'], 'also in one line')
        self.assertEqual(measure_offline.guarded(['worker', 'x.py'], me), ['worker', file, 'x.py'], 'the program that really runs counts')
        for other in (['node', 'x.js'], 'node x.js', '', []):
            self.assertEqual(measure_offline.guarded(other), other)

    def test_a_value_of_the_wrong_kind_is_told_at_once(self):
        """Each of these passed the check once, and then failed all night or ended with a traceback."""
        draw = 'question = "?"\nneeds = "card"\nstages = ["draw"]\n[cases.ball]\nwords = "a ball"\n'
        for n, (plan, word) in enumerate(((PLAN.replace('"Is the ball blue?"', '7'), 'questions'), (draw.replace('"a ball"', '5'), 'words'), (PLAN.replace('model = "judge"', 'model = 5'), 'model'),
                                          (PLAN.replace('system = "Write it out."', 'system = ["Write it out."]'), 'system'), (draw.replace('["draw"]', '[["draw"]]'), 'stages'), (draw + '[draw]\nsize = "1024x768"', 'size'),
                                          (draw + '[draw]\nsize = [1024]', 'size'), (draw + '[draw]\nturbo = "false"', 'turbo'), (draw + '[ways.none]\ndraw = false', 'draw'), (draw + 'write = false', 'write'),
                                          (draw + '[draw]\nlead = {prompt = "x"}', 'lead'), (draw + 'pictures = "dog.png"', 'pictures'), (RUN.replace('["{python}", "-B", "one.py", "{words}"]', '"one.py"'), 'command'),
                                          (draw.replace('"draw"', '"write"') + '[write]\nmodel = "writer"', '沒有要做的項目'))):
            with self.subTest(word, n=n), self.assertRaisesRegex(PlanError, word):
                self.job(plan, f'n{n}')

    def test_the_ports_of_the_daily_workbench_are_refused_in_every_form(self):
        job = self.job(PLAN)
        for end in ('/v1', '/?x', '//', '/#', ' ', '/queue/'):
            with self.subTest(end), self.assertRaisesRegex(PlanError, '正式版'):
                job.engines({'ollama_url': 'http://127.0.0.1:18190' + end})
        with self.assertRaisesRegex(PlanError, '正式版'):
            job.engines({'comfy_url': 'localhost:18188/x'})
        self.assertEqual(job.engines({'comfy_url': 'http://127.0.0.1:18222/18188'})['comfy_url'], 'http://127.0.0.1:18222/18188')

    def test_a_job_is_counted_again_only_when_something_changed(self):
        job = self.job(PLAN)
        self.fill(job)
        long_ago = time.time() - 60
        for name in ('items', 'pictures'):
            os.utime(job.folder / name, (long_ago, long_ago))
        self.assertEqual(job.count(), (10, 10, 0))
        with mock.patch.object(job, 'record', side_effect=AssertionError('the line would read it every second')):
            self.assertEqual(job.count(), (10, 10, 0))
        job.file(job.items()[0]).unlink()
        self.assertEqual(job.count(), (9, 10, 0))
        with mock.patch.object(job, 'record', return_value=None):  # The clock of the files makes steps, so a second change could look like the first one.
            self.assertEqual(job.count()[0], 0, 'what changed a moment ago is read again')

    def test_a_plan_that_was_corrected_later(self):
        job = self.job(PLAN)
        self.fill(job)
        self.assertEqual(measure_look.numbers(job)['changed'], [])

        def after(*change):
            file = job.folder / 'plan.toml'
            file.write_text(file.read_text('utf-8').replace(*change), 'utf-8')
            job.plan = job.read()
            got = measure_look.build(job)
            return got, (job.folder / 'result/table.txt').read_text('utf-8')
        got, table = after('["Is the ball blue?", "yes"]', '["Is the ball blue?", "no"]')
        self.assertEqual([got['ways'][w]['right'] for w in ('secretly-long', 'secretly-plain')], [2, 1], 'the answers are compared with the plan as it is now')
        self.assertEqual((got['changed'], '別的設定' in table), ([], False))
        got, _ = after('["Is there a person?", "no"]]', '["Is there a person?", "no"], ["Is it on a table?", "no"]]')
        self.assertEqual(got['ways']['secretly-long']['answers'], 2, 'a look with fewer questions does not count')
        self.assertEqual(sorted(got['changed']), ['judge.ball.secretly-long.11', 'judge.ball.secretly-plain.11'])
        got, table = after('steps = 6', 'steps = 12')
        self.assertEqual(len(got['changed']), 6)
        self.assertIn('有 6 項是用別的設定做的', table)

    def test_line_breaks_and_large_numbers_in_a_result(self):
        job = self.job(PLAN.replace('"a blue ball"', '"""a blue ball\non a table"""').replace('"Is the ball blue?"', '"""Is the ball\nblue?"""'))
        self.fill(job)
        measure_look.build(job)
        self.assertIn('Is the ball blue?', (job.folder / 'result/table.txt').read_text('utf-8'))
        job = self.job(RUN, 'two')
        for item in job.items():
            job.keep(item, seconds=1, numbers={'count': 14_857_000_321.0})
        measure_look.build(job)
        self.assertIn('14857000321', (job.folder / 'result/table.txt').read_text('utf-8'))

    def test_half_a_line_hides_no_address(self):
        file = self.folder / 'wanted.txt'
        file.write_text('"one.example:443"\n"two.exa\n"three.example:80"\n"one.example:443"\n', 'utf-8')
        self.assertEqual(measure_offline.wanted(file), ['one.example:443', 'three.example:80'])

    def queue(self, *names):
        queue = measure.Queue(self.folder / 'q')
        put_json(queue.folder / 'settings.json', {**measure.DEFAULTS, 'gpu_lease_dir': str(self.folder / 'lease'), 'names': {'writer': 'ollama:x', 'judge': 'ollama:x'}})
        for name in names:
            (queue.jobs / name).mkdir(parents=True)
            (queue.jobs / name / 'plan.toml').write_text(PLAN, 'utf-8')
        return queue

    def tool(self, queue, *words, code=0):
        with contextlib.redirect_stdout(io.StringIO()) as said:
            self.assertEqual(measure.main(['--queue', str(queue.folder), *map(str, words)]), code, said.getvalue())
        return said.getvalue()

    def test_a_name_in_other_letters_is_the_same_job(self):
        queue = self.queue('warm-or-cold', 'other')
        self.assertEqual(measure_look.letters(queue.job('Warm-Or-Cold')), measure_look.letters(Job(queue.jobs / 'warm-or-cold')))
        self.tool(queue, 'down', 'OTHER')
        self.assertEqual(queue.names(), ['warm-or-cold', 'other'])

    def test_a_folder_that_was_copied_by_hand(self):
        queue = self.queue('one', 'one - copy')
        said = self.tool(queue, 'list')
        self.assertIn('排隊中', said)
        self.assertIn('資料夾的名稱 one - copy 不能用', said)
        self.assertIn('都還在', self.tool(queue, 'drop', 'one - copy'))
        self.tool(queue, 'drop', 'One')
        self.assertEqual((queue.names(), len(list((queue.folder / 'dropped').glob('*/plan.toml')))), ([], 2), 'nothing is deleted')
        for name in ('one', '..', '../jobs'):
            self.assertIn('沒有叫', self.tool(queue, 'drop', name, code=1))

    def test_a_note_that_is_something_else_counts_as_not_there(self):
        queue = self.queue('one')
        for name in ('running.json', 'line.json', 'jobs/one/waits.json', 'jobs/one/now.json', 'jobs/one/about.json'):
            for wrong in ('[1, 2]', 'null', '7', '{"half": '):
                (queue.folder / name).write_text(wrong, 'utf-8')
                with self.subTest(name, wrong=wrong):
                    self.assertIn('排隊中 0／10', self.tool(queue, 'list'))
        with mock.patch.object(measure, 'state', side_effect=TypeError('whatever it is')):
            line = measure.Line(queue, say=lambda *_: None)
            line.since = 0
            line.fill()
        self.assertIn('TypeError: whatever it is', line.said['one'], 'only this job waits')

    def test_a_job_is_repeated_from_its_own_folder(self):
        source = self.folder / 'plan'
        (source / 'pictures').mkdir(parents=True)
        Image.new('RGB', (40, 40)).save(source / 'pictures/dog.png')
        (source / 'plan.toml').write_text(PLAN.replace('words = "a blue ball"', 'words = "a blue ball"\npictures = ["pictures/dog.png"]'), 'utf-8')
        queue = self.queue()
        self.tool(queue, 'add', source, '--as', 'one', '--later')
        self.fill(queue.job('one'))
        self.tool(queue, 'look', 'one')
        put_json(queue.jobs / 'one/tries/run.x.y.1.json', ['earlier'])
        self.assertIn('排進佇列', self.tool(queue, 'add', queue.jobs / 'one', '--as', 'two', '--later'))
        there = {p.relative_to(queue.jobs / 'two').as_posix() for p in (queue.jobs / 'two').rglob('*') if p.is_file()}
        self.assertEqual(there, {'plan.toml', 'pictures/dog.png', 'about.json', 'unchecked'}, 'it measures everything anew')
        self.assertEqual((queue.job('one').count()[0], queue.job('two').count()[0]), (10, 0))

    def test_two_that_add_the_same_name_at_the_same_time(self):
        queue, source = self.queue(), self.job(PLAN, 'plan').folder
        old = queue.folder / 'trials/4000000/x'  # No process has this number.
        old.mkdir(parents=True)

        def meanwhile(*_):
            (queue.jobs / 'one').mkdir(parents=True)
        with mock.patch.object(measure, 'tried', meanwhile):
            self.assertIn('剛剛有另一個指令加了叫 one 的工作', self.tool(queue, 'add', source, '--as', 'one', code=1))
        self.assertEqual(list((queue.folder / 'trials').iterdir()), [], 'nothing stays of a check, also not of one that was killed')

    def test_settings_that_somebody_is_changing(self):
        queue, said = self.queue(), []
        line = measure.Line(queue, say=said.append)
        file = queue.folder / 'settings.json'
        good = file.read_text('utf-8')
        for broken in (good[:40], '[]', good.replace('"busy_percent": 60', '"busy_percent": "60"')):
            file.write_text(broken, 'utf-8')
            line.renew()
            line.renew()
            self.assertEqual(line.settings['busy_percent'], 60)
        self.assertEqual(len(said), 2, 'each mistake is told once')
        file.unlink()
        line.renew()
        self.assertFalse(file.exists(), 'an editor may be about to write it')
        file.write_text(good.replace('"busy_percent": 60', '"busy_percent": 70'), 'utf-8')
        line.renew()
        self.assertEqual(line.settings['busy_percent'], 70)

    def test_the_quiet_time_does_not_follow_the_clock(self):
        queue = self.queue()
        owner = measure.Owner(queue, {**measure.DEFAULTS, 'gpu_lease_dir': str(self.folder / 'lease'), 'quiet_seconds': .4})
        here = {'environment': 'main', 'waiting': []}
        for jump in (0, -3600, 3600):
            with self.subTest(jump), mock.patch.object(measure.time, 'time', lambda now=time.time() + jump: now):
                with mock.patch.object(owner.lease, 'describe', return_value=here):
                    self.assertFalse(owner.calm())
                self.assertFalse(owner.calm(), 'it waits for the quiet time')
                time.sleep(.45)
                self.assertTrue(owner.calm())
        with mock.patch.object(owner.lease, 'describe', return_value=here):
            owner.here()
        self.assertFalse(owner.calm())
        (queue.folder / 'now').touch()
        self.assertTrue(owner.calm(), 'go --now ends the quiet time')

    def test_each_engine_is_asked_once_for_the_whole_line(self):
        queue = self.queue('one', 'two', 'three')
        put_json(queue.folder / 'settings.json', {**measure.DEFAULTS, 'gpu_lease_dir': str(self.folder / 'lease'), 'comfy_url': 'http://127.0.0.1:9', 'comfy_output': 'x', 'comfy_input': 'x', 'names': {'writer': 'ollama:x', 'judge': 'ollama:x'}})
        line, asked = measure.Line(queue, say=lambda *_: None), []
        line.since = 0
        with mock.patch.object(measure_work, 'answers', asked.append):
            self.assertTrue(line.fill())
        self.assertEqual(asked, ['http://127.0.0.1:9/queue'], 'an engine that says nothing takes two seconds each time')
        self.assertTrue(all((queue.jobs / n / 'waits.json').is_file() for n in ('one', 'two', 'three')))

    def test_an_answer_that_breaks_off_is_no_answer(self):
        for said in (b'HTTP/1.1 200 OK\r\nContent-Length: 500\r\n\r\n{"queue_running": [', b'hello, this is something else\r\n\r\n', b'HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n[]'):
            server = lab.socket.create_server(('127.0.0.1', 0))
            self.addCleanup(server.close)

            def serve(server=server, said=said):
                client, _ = server.accept()
                with client:
                    client.recv(1000)
                    client.sendall(said)
            threading.Thread(target=serve, daemon=True).start()
            self.assertIsNone(measure_work.answers(f'http://127.0.0.1:{server.getsockname()[1]}/queue', 5))

    def test_an_engine_that_hangs_gives_the_card_to_the_next_job(self):
        def hang(item, turn):
            raise TimeoutError
        for hangs, tries, ends in ((-1, 1, measure_work.Waits), (300, 0, None)):
            job = self.job(PLAN.replace('stages = ["write", "draw", "judge"]', 'stages = ["write"]'), f'h{tries}')
            worker = measure_work.Worker(job, {}, self.folder)
            worker.write = hang
            with mock.patch.multiple(measure_work, HANGS=hangs, lacks=lambda *_: None, say=lambda *_: None):
                if ends:
                    with self.assertRaisesRegex(ends, '引擎可能停住了'):
                        worker.all()
                    self.assertEqual((job.count()[0], job.turns(job.items()[0])), (0, 1), 'one try, and then somebody else may have the card')
                else:
                    worker.all()
                    self.assertEqual(job.count(), (2, 2, 2))
                    self.assertIn('TimeoutError: 沒有說原因', job.record(job.items()[0])['failed'])

    def test_who_works_here_does_not_wait_for_the_cleaning(self):
        """Together.end() looks at every thread of the computer first. On a busy one that takes seconds, so the worker has to be gone before it."""
        queue = self.queue('one')
        (queue.jobs / 'one/plan.toml').write_text(RUN, 'utf-8')
        job = queue.job('one')
        for file, body in (('one.py', ONE), ('pause.txt', '60')):
            (job.folder / file).write_text(body, 'utf-8')
        lease = self.folder / 'lease'
        lease.mkdir()
        settings = {**measure.DEFAULTS, 'gpu_lease_dir': str(lease)}
        child, order = measure.Child(queue, job, settings), []
        self.addCleanup(child.family.end)
        deadline = time.monotonic() + 60
        while not (job.folder / 'seen.txt').exists():
            self.assertLess(time.monotonic(), deadline)
            time.sleep(.05)
        ours, other = (lease / f'ticket-bench-test-{pid}-0123abcd.json' for pid in (child.process.pid, 4))
        for ticket in (ours, other):
            put_json(ticket, {'order': 1, 'environment': 'bench-test'})
        end = child.family.end
        child.family.end = lambda: (order.append(child.process.poll()), end())
        child.end()
        self.assertTrue(child.over())
        self.assertNotIn(None, order)
        self.assertEqual((ours.exists(), other.exists()), (False, True), 'its place in the line would count for five seconds more')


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
        self.settings = {'gpu_lease_dir': str(self.folder / 'lease'), 'gpu_admission_mib': 0, 'quiet_seconds': 1, 'busy_percent': 101, 'free_gb': 0, 'look_again': 1, 'basalt_url': f'http://127.0.0.1:{lab.free_port()}'}
        self.queue = measure.Queue(self.folder / 'queue')
        self.write()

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
                                    ('line', 'import subprocess, sys\nsys.exit(subprocess.run(f\'"{sys.executable}" -Bc "import socket; socket.create_connection((chr(120), 81))"\').returncode)', 'x:81'),
                                    ('named', 'import subprocess, sys\nsys.exit(subprocess.run(["worker", "-c", "import socket; socket.create_connection((chr(121), 82))"], executable=sys.executable).returncode)', 'y:82'),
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
        self.assertIn('one 正在做', self.tool('drop', 'one', code=1))
        self.tool('stop', 'one')
        self.until(lambda: self.queue.running()['jobs'] == [])
        self.assertIn('放在一旁', self.tool('list'))
        (self.queue.jobs / 'one/pause.txt').write_text('0')
        self.tool('again', 'one')
        self.until(lambda: self.queue.job('one').count()[0] == 3)
        self.tool('drop', 'one')
        self.assertEqual(self.queue.names(), [])
        self.assertIn('已停止', self.tool('stop'))
        self.assertEqual(process.wait(10), 0)

    def straight(self, name, text, **files):
        """Into the line as add leaves it, without the check."""
        folder = self.plan(name, text, **files)
        shutil.copytree(folder, self.queue.jobs / name)
        put_json(self.queue.jobs / name / 'about.json', {'repo': str(ROOT)})
        return self.queue.jobs / name

    def test_nothing_that_a_person_breaks_ends_the_line(self):
        """A mistake in the settings, a mistake in the plan of the job at work, a folder that is deleted, and files that another program holds open."""
        first, held, gone = (self.straight(name, RUN, one_py=ONE, pause_txt=pause) for name, pause in (('a-first', '1.2'), ('b-held', '0'), ('c-gone', '1.2')))
        self.straight('d-last', RUN, one_py=ONE, pause_txt='0')
        put_json(held / 'result/table.txt', 'an earlier result')
        put_json(held / 'waits.json', {'why': 'earlier', 'at': 1})
        settings = self.queue.folder / 'settings.json'
        good = settings.read_text('utf-8')
        with open(held / 'waits.json') as waits, open(held / 'result/table.txt') as table:  # So Windows lets nobody replace or delete them.
            process = self.go()
            self.until(lambda: self.done('a-first'))
            settings.write_text(good[:-3], 'utf-8')
            plan = first / 'plan.toml'
            plan.write_text(plan.read_text('utf-8') + '\n[cases.d]\nwords = "44\n', 'utf-8')
            self.until(lambda: len(self.done('c-gone')) == 1)
            for file in (gone / 'plan.toml', gone / 'one.py'):
                file.unlink()
            self.until(lambda: len(self.done('d-last')) == 3)
            said = self.tool('list')
            self.assertIn('settings.json 讀不懂', said)
            self.assertIn('plan.toml 讀不懂', said)
            self.assertIsNone(process.poll())
            settings.write_text(good, 'utf-8')
            waits.close()
            self.until(lambda: len(self.done('b-held')) == 3)
            time.sleep(1.5)
            table.close()
        self.assertEqual(process.wait(60), 0)
        self.assertEqual(self.go().wait(60), 0)  # The result that could not be written comes with the next go, at the latest.
        self.assertIn('d-last', (self.queue.jobs / 'd-last/result/table.txt').read_text('utf-8'))
        self.assertIn('b-held', (held / 'result/table.txt').read_text('utf-8'))
        log = (self.folder / 'go.txt').read_text('utf-8')
        self.assertLess(len(log.splitlines()), 45, 'each trouble is told once, and not every second\n' + log)

    def test_the_result_is_made_also_when_it_was_ended_before_that(self):
        folder = self.straight('one', RUN, one_py=ONE, pause_txt='0')
        self.assertEqual(self.go().wait(60), 0)
        shutil.rmtree(folder / 'result')
        self.assertEqual(self.go().wait(60), 0)
        self.assertTrue((folder / 'result/table.txt').is_file())

    def test_only_its_own_picture_is_cancelled_when_the_engine_answers_late(self):
        self.engines()
        self.control(self.comfy_url, steps_delay=.8)
        folder = self.plan('one', PLAN.replace('words = "a blue ball"', 'words = "a blue ball"\npictures = ["given.png"]').replace('steps = 6', 'steps = 12\nside = 320').replace('stages = ["write", "draw", "judge"]', 'stages = ["draw"]'))
        Image.new('RGB', (320, 256), (10, 90, 30)).save(folder / 'given.png')
        self.tool('add', folder, '--later')
        (self.queue.jobs / 'one/unchecked').unlink()
        process = self.go()
        mine = self.until(self.drawing)[0][1]
        self.assertTrue(list((self.folder / 'comfy/input').glob('*')))
        self.control(self.comfy_url, late=4)
        with measure.Lease(Path(self.settings['gpu_lease_dir']), 'main').hold('image', wait=20):
            graph = {'1': {'class_type': 'UNETLoader', 'inputs': {}}, '4': {'class_type': 'x', 'inputs': {'prompt': ''}}, '5': {'class_type': 'EmptyLatentImage', 'inputs': {'width': 64, 'height': 64}},
                     '6': {'class_type': 'KSampler', 'inputs': {'steps': 2}}, '9': {'class_type': 'SaveImage', 'inputs': {'filename_prefix': 'his'}}}
            with lab._open(urllib.request.Request(self.comfy_url + '/prompt', json.dumps({'prompt': graph, 'client_id': 'somebody', 'prompt_id': 'his'}).encode()), timeout=5):
                pass  # The picture of who works here stands behind the one that goes on.

            def ended():
                with lab._open(self.comfy_url + '/history', timeout=5) as reply:
                    return {k: v['status']['status_str'] for k, v in json.load(reply).items()}
            self.until(lambda: 'his' in ended(), 30)
            time.sleep(2)
            self.assertEqual((ended()[mine], ended()['his']), ('error', 'success'))
            self.assertEqual(list((self.folder / 'comfy/input').glob('*')), [], 'the pictures that an edit got are gone too')
        process.kill()
        process.wait()

    def test_a_check_in_the_line_gets_more_than_one_try(self):
        self.engines()
        self.control(self.ollama_url, falls=1)
        self.tool('add', self.plan('one', PLAN), '--later')
        self.tool('add', self.plan('two', RUN, one_py='import urllib.request\nurllib.request.urlopen("http://example.org/x")'), '--later')
        self.assertEqual(self.go().wait(150), 0)
        self.assertEqual(self.queue.job('one').count(), (10, 10, 0))
        self.assertIn('需要網路', self.tool('list'))
        self.assertEqual((self.folder / 'go.txt').read_text('utf-8').count('two 先試最小的一項'), 1, 'what needs the internet is not tried again')

    def test_a_size_that_does_not_exist(self):
        self.engines()
        plan = 'question = "?"\nneeds = "card"\nstages = ["draw"]\n[draw]\nsteps = 2\n[cases.a]\nwords = "a"\n[cases.long]\nwords = "the check draws the other one"\ndraw.%s\n'
        for n, (said, word) in enumerate((('aspect = "16:10"', '16:10'), ('aspect = "4000x1000"', '自訂尺寸'), ('preset = "best"', 'best'))):
            answer = self.tool('add', self.plan(f'n{n}', plan % said), code=1)
            self.assertIn('draw.long.only.1', answer)
            self.assertIn(word, answer)
        self.assertIn('排進佇列', self.tool('add', self.plan('good', plan % 'aspect = "3:2"')))

    def test_two_checks_with_a_model_at_the_same_time(self):
        self.engines(basalt=True)
        self.control(self.ollama_url, delay=.3)
        checks = [subprocess.Popen([*PYTHON, str(ROOT / 'tools/measure.py'), '--queue', str(self.queue.folder), 'add', str(self.plan(f'n{n}', PLAN))], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=HIDDEN) for n in range(3)]
        said = [c.communicate(timeout=120)[0].decode('utf-8', 'replace') for c in checks]
        self.assertEqual([c.returncode for c in checks], [0, 0, 0], said)

    def test_the_commands_of_a_job_that_holds_the_card(self):
        self.engines()
        body = 'import os\nsaid = os.environ.get("NOCTQ_CONFIG")\nprint("count", 0 if said and not os.path.exists(said) else 1)'
        self.tool('add', self.plan('one', RUN.replace('needs = "processor"', 'needs = "card"').replace('[cases.a]', 'hold = true\n[cases.a]', 1), one_py=body))
        self.assertEqual(self.go().wait(90), 0)
        job = self.queue.job('one')
        self.assertEqual(job.count(), (3, 3, 0))
        self.assertEqual([job.record(i)['numbers'] for i in job.items()], [{'count': 1.0}] * 3, 'each of them gets the surroundings of the person, and no settings that are gone')

    def test_nothing_stays_of_a_command_after_its_time(self):
        below = 'import pathlib, sys, time\nwhile True:\n    pathlib.Path(__file__).with_name(sys.argv[1]).write_text(str(time.time()))\n    time.sleep(.1)'
        body = 'import pathlib, subprocess, sys\nhere = pathlib.Path(__file__).parent\nsubprocess.run([sys.executable, "-B", str(here / "below.py"), f"alive-{len(list(here.glob(\'alive*\')))}.txt"])'
        folder = self.straight('one', 'question = "?"\nneeds = "processor"\nstages = ["run"]\ntries = 2\n[run]\ncommand = ["{python}", "-B", "one.py"]\nminutes = 0.05\n', one_py=body, below_py=below)
        process = self.go()
        self.until(lambda: (folder / 'alive-1.txt').exists())
        self.assertGreater(time.time() - (folder / 'alive-0.txt').stat().st_mtime, .3, 'the next try does not run beside the one before')
        self.assertEqual(process.wait(60), 0)
        self.assertIn('超過 0.05 分鐘', self.queue.job('one').record(self.queue.job('one').items()[0])['failed'])


if __name__ == '__main__':
    unittest.main()
