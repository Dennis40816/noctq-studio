"""A history that the first release wrote must open, stay complete and accept new work."""
import json
import sqlite3
import sys
import tempfile
import time
import unittest
from contextlib import closing
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
from lab import Environment, picture

DRAWN, EDITED, LOST, RUNNING, THROWN, AGAIN, ADDED, TWICE, ORPHAN, SISTER = (f'{n:032x}' for n in range(1, 11))
GONE = 'f' * 32


def first_release(folder):
    """Write what 1c49f22 left on disk: the same table, its option names and its file names."""
    data, output = folder / 'data', folder / 'comfy/output'
    (data / 'references').mkdir(parents=True)
    output.mkdir(parents=True, exist_ok=True)

    def options(**changed):
        return json.dumps({'preset': 'quality', 'seed': 7, 'size': None, 'profile': 'native', 'previous': None, 'region_mask': None,
                           'reference2': None, **changed})

    def result(name, size, **more):
        return json.dumps({'image_url': 'http://127.0.0.1:1/view?filename=' + name, 'image_path': str(output / name), 'size': size, 'seed': 7,
                           'steps': 25, 'cfg': 3, 'seconds': 61.2, 'sampled_gpu_mib': 9000, **more})
    wide, edited = f'NoctQ_Wide_{DRAWN}_00001_.png', f'NoctQ_Ref_{EDITED}_00001_.png'
    picture((1920, 1080)).save(output / wide)
    picture((1024, 768), (20, 90, 40)).save(output / edited)
    picture((1024, 768)).save(data / f'references/board-{EDITED}.png')
    for jid in (ADDED, TWICE):  # Two edits of one file.
        picture((800, 600)).save(data / f'references/board-{jid}.png')
    rows = [
        (DRAWN, 'an old lighthouse', None, options(), 'done', result(wide, [1920, 1080], render_size=[1920, 1080], profile='native'), None),
        (EDITED, '背景換成森林', f'board-{EDITED}.png', options(size=[1024, 768], profile='wide', previous=DRAWN), 'done', result(edited, [1024, 768]), None),
        (LOST, 'its file is gone', None, options(), 'done', result(f'NoctQ_Wide_{LOST}_00001_.png', [1920, 1080]), None),
        (RUNNING, 'cut off by the update', None, options(preset='draft', profile='wide'), 'running', None, None),
        (THROWN, 'in the trash', None, options(), 'failed', None, '2026-12-02T00:00:00+00:00'),
        (AGAIN, '再畫一次', None, options(redraw_of=EDITED), 'failed', None, None),
        (ADDED, '加上雪', f'board-{ADDED}.png', options(), 'failed', None, None),
        (TWICE, '加上雨', f'board-{TWICE}.png', options(), 'failed', None, None),
        (ORPHAN, '底圖已經刪掉', None, options(previous=GONE), 'failed', None, None),
        (SISTER, '底圖已經刪掉', None, options(previous=GONE), 'failed', None, None)]
    with closing(sqlite3.connect(data / 'board-history.sqlite3')) as c, c:
        c.execute('PRAGMA journal_mode=WAL')
        c.execute('CREATE TABLE jobs(id TEXT PRIMARY KEY, created TEXT, prompt TEXT, reference TEXT, options TEXT, status TEXT, stage TEXT, '
                  'step INTEGER DEFAULT 0, total INTEGER DEFAULT 0, result TEXT, error TEXT)')
        c.execute('ALTER TABLE jobs ADD COLUMN archived_at TEXT')
        c.executemany('INSERT INTO jobs(id,created,prompt,reference,options,status,stage,result,archived_at) VALUES (?,?,?,?,?,?,?,?,?)',
                      [(jid, f'2026-12-01T00:00:{n:02}+00:00', prompt, reference, opts, status, '', found, archived)
                       for n, (jid, prompt, reference, opts, status, found, archived) in enumerate(rows)])


class FirstRelease(unittest.TestCase):
    def test_its_history_opens_and_goes_on(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
            workbench = Environment(temporary)
            first_release(workbench.folder)
            try:
                workbench.start()
                listing = workbench.call('/api/jobs')[1]
                jobs = {j['id']: j for j in listing['jobs']}
                self.assertEqual(set(jobs), {DRAWN, EDITED, LOST, RUNNING, AGAIN, ADDED, TWICE, ORPHAN, SISTER})
                # What belongs together is known at once. Edits of the same file are found a moment later, because their files are read.
                self.assertEqual({jobs[j]['family'] for j in (DRAWN, EDITED, AGAIN)}, {DRAWN})
                self.assertEqual({jobs[j]['family'] for j in (ORPHAN, SISTER)}, {GONE})
                deadline = time.monotonic() + 15
                while len(found := workbench.call('/api/jobs')[1]['families']) < 3 and time.monotonic() < deadline:
                    time.sleep(.05)
                self.assertEqual(sorted(found.values()), [2, 2, 3])
                now = {j['id']: j['family'] for j in workbench.call('/api/jobs')[1]['jobs']}
                self.assertEqual((now[ADDED], now[ADDED] == ADDED, now[LOST]), (now[TWICE], False, LOST))
                self.assertEqual({jid: (j['batch'], j['nth']) for jid, j in jobs.items() if 'batch' in j}, {EDITED: (EDITED, 0), AGAIN: (EDITED, 1)}, 'one more picture of the same sentence')
                self.assertEqual(listing['trash_count'], 1)
                self.assertEqual(jobs[DRAWN]['prompt'], 'an old lighthouse')
                self.assertEqual(jobs[DRAWN]['result']['seed'], 7)
                self.assertTrue(jobs[LOST]['missing'])
                for path in (f'/image/{DRAWN}', f'/api/thumb/{DRAWN}', f'/image/{EDITED}', f'/reference/{EDITED}'):
                    code, body = workbench.call(path, raw=True)
                    self.assertEqual(code, 200, path)
                    self.assertGreater(len(body), 1000, path)
                self.assertEqual(workbench.wait(RUNNING)['status'], 'failed')
                self.assertEqual(workbench.wait(workbench.submit())['status'], 'done')
                self.assertEqual(len(workbench.call('/api/jobs')[1]['jobs']), 10)
                self.assertEqual(workbench.call('/api/star', {'id': DRAWN, 'on': True})[0], 200)
                self.assertEqual([j['id'] for j in workbench.call('/api/jobs?starred=1')[1]['jobs']], [DRAWN])
                self.assertEqual(workbench.call('/api/star', {'id': DRAWN, 'on': 'yes'})[0], 400)
                made = workbench.call('/api/folders', {'name': '海邊', 'ids': [DRAWN]})[1]
                now = workbench.call('/api/jobs')[1]
                self.assertEqual((made['moved'], DRAWN in {j['id'] for j in now['jobs']}), ({DRAWN: None}, False))
                self.assertEqual([(f['name'], f['count'], f['cover']) for f in now['folders']], [('海邊', 1, DRAWN)])
            finally:
                workbench.stop()

    def test_an_older_release_works_with_the_history_of_this_one(self):
        """Somebody goes back a step and forward again. The older release knows none of the marks, and its rows have none."""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
            workbench = Environment(temporary)
            try:
                workbench.start()
                first = workbench.submit(count=2)
                until = time.monotonic() + 30
                while not (now := workbench.call('/api/jobs')[1])['last_batch'] and time.monotonic() < until:
                    time.sleep(.05)
                night = workbench.wait(workbench.submit(prompt='at night', previous=first))
                self.assertEqual(workbench.call(f'/api/jobs/{first}/pick', {'picked': True})[0], 200)
                want = {j['id']: {k: j.get(k) for k in ('batch', 'nth', 'picked', 'under', 'family')} for j in workbench.call('/api/jobs')[1]['jobs']}
                workbench.board.kill()
                with closing(sqlite3.connect(workbench.folder / 'data/board-history.sqlite3')) as c, c:
                    # What it does with the file at its start and with every picture.
                    for line in ('CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY)', 'CREATE INDEX IF NOT EXISTS jobs_family ON jobs(family, archived_at)', "UPDATE jobs SET status='failed' WHERE status IN ('queued','running')"):
                        c.execute(line)
                    for n, (jid, opts) in enumerate(((ADDED, {'again_of': first}), (TWICE, {'previous': night['id'], 'staged': TWICE}), (ORPHAN, {'previous': night['id'], 'staged': TWICE}), (SISTER, {}))):
                        c.execute('INSERT INTO jobs(id,created,prompt,reference,options,status,stage,family) VALUES (?,?,?,?,?,?,?,?)',
                                  (jid, f'2099-01-01T00:00:{n:02}+00:00', now['jobs'][0]['prompt'], None, json.dumps(opts), 'failed', '', SISTER if jid == SISTER else first))
                workbench.board.start()
                jobs = {j['id']: {k: j.get(k) for k in ('batch', 'nth', 'picked', 'under', 'family')} for j in workbench.call('/api/jobs')[1]['jobs']}
                self.assertEqual({jid: jobs[jid] for jid in want}, want, 'nothing of it is lost')
                self.assertEqual([(jobs[jid]['batch'], jobs[jid]['nth'], jobs[jid]['under']) for jid in (ADDED, TWICE, ORPHAN, SISTER)],
                                 [(first, 2, None), (TWICE, 0, {'batch': first, 'nth': 0}), (TWICE, 1, {'batch': first, 'nth': 0}), (None, None, None)])
            finally:
                workbench.stop()


if __name__ == '__main__':
    unittest.main()
