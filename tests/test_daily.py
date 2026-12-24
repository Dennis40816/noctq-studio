"""The daily backup: what goes into the folder, what never does, and that all of it comes back."""
import base64
import contextlib
import errno
import io
import json
import logging
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import zipfile
from datetime import datetime
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import noctq_autobackup as auto
import noctq_backup as backup
import noctq_daily as daily
import noctq_places as places
import noctq_secret as secret
import noctq_training as training
from lab import Environment, picture, png

WORD, SEEN = 'correct-horse 42"\\', '媽媽在廚房煮湯'
KINDS = list(daily.KINDS)


def tree(folder):
    """{path: content} of every file below, without what a backup keeps about itself."""
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in sorted(folder.rglob('*')) if p.is_file()} if folder.is_dir() else {}


class Bench(unittest.TestCase):
    """The folders of one workbench, without the workbench."""

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.there = self.root / 'cloud' / 'NoctQ 備份'
        self.enterContext(contextlib.ExitStack())
        self.move_to('one')

    def move_to(self, name):
        """Another workbench. What was put into the backup folder stays."""
        base = self.base = self.root / name
        self.home, self.loras, self.styles, self.out, self.inbox, self.db = (base / x for x in ('style-training', 'loras', 'styles', 'out', 'references', 'board-history.sqlite3'))
        for folder in (self.home, self.loras, self.out, self.inbox):
            folder.mkdir(parents=True)
        self.source = base / 'noctq.local.json'
        self.source.write_text(json.dumps({'label': name}), 'utf-8')
        config = mock.Mock(wraps=daily.CONFIG, source=self.source, basalt_models={}, ollama_models=None, large={}, comfy_dir=base / 'comfy', unet='a.safetensors', clip='b.safetensors', vae='c.safetensors',
                           comfy_args=[], **dict.fromkeys(daily.OPTIONAL, ''))
        for module in (training, backup):
            self.enterContext(mock.patch.multiple(module, HOME=self.home, LORAS=self.loras))
        self.enterContext(mock.patch.multiple(daily, HOME=self.home, LORAS=self.loras, STYLES=self.styles, DB=self.db, PLACE=base / 'backup', OUT=self.out, INBOX=self.inbox, CONFIG=config,
                                              FILES={daily.WEIGHTS: self.loras, daily.REFERENCES: self.inbox, daily.PICTURES: self.out}))
        self.enterContext(mock.patch.multiple(auto, HOME=self.home, PLACE=base / 'backup', STATE=base / 'backup' / 'settings.json'))
        with contextlib.closing(sqlite3.connect(self.db)) as c:
            c.execute('PRAGMA journal_mode=WAL')
            c.execute('CREATE TABLE jobs(id TEXT PRIMARY KEY, created TEXT, prompt TEXT, options TEXT, status TEXT, error TEXT, starred INTEGER)')

    def job(self, n, prompt, status='done'):
        with contextlib.closing(sqlite3.connect(self.db)) as c, c:
            c.execute('INSERT OR REPLACE INTO jobs(id,prompt,options,status) VALUES (?,?,?,?)', (f'{n:032x}', prompt, '{}', status))
        (self.out / f'NoctQ_Wide_{n:032x}_00001_.png').write_bytes(b'picture %d' % n)

    def jobs(self):
        with contextlib.closing(sqlite3.connect(self.db)) as c:
            return dict(c.execute('SELECT prompt, status FROM jobs'))

    def train(self, name, words='一位少女'):
        folder = self.home / name
        (folder / training.TRIALS).mkdir(parents=True)
        (folder / training.RECIPES).mkdir()
        (folder / 'mum.png').write_bytes(base64.b64decode(png(picture((64, 64)))))
        (folder / 'mum.txt').write_text(words, 'utf-8')
        (folder / training.RECIPES / f'{name}-v1.json').write_text(json.dumps({'圖片': words}), 'utf-8')
        chosen = training.settings(folder)
        for trial in training.trials(folder, chosen, None):
            (folder / training.TRIALS / trial).write_bytes(b'trial')
        return folder

    def style(self, name, lora=None):
        (self.styles / name / backup.SHOTS).mkdir(parents=True)
        (self.styles / name / backup.SHOTS / '預覽.png').write_bytes(b'cover of ' + name.encode())
        (self.styles / name / backup.ABOUT).write_text(json.dumps({'name': name, 'text': f'{name}的畫法', 'lora': lora, 'loras': [{'file': lora, 'strength': 1}] if lora else []}, ensure_ascii=False), 'utf-8')
        if lora:
            (self.loras / lora).write_bytes(b'weights of ' + lora.encode())

    def filled(self):
        self.job(1, '一隻狐狸')
        (self.inbox / 'board-1.png').write_bytes(b'reference')
        self.train('水彩')
        self.style('水彩', '水彩-v1-600.safetensors')
        self.style('黑白：墨線' if os.name != 'nt' else '黑白 100% #1 (新)')
        (self.styles / '.trash' / '舊的').mkdir(parents=True)
        (self.styles / '.trash' / '舊的' / backup.ABOUT).write_text('{}')

    def back_up(self, stop=None, **more):
        self.moment = getattr(self, 'moment', 0) + 1  # Two backups of one test never have the same second.
        with mock.patch.object(daily, 'moment', lambda: f'2026-01-02 0304{self.moment:02}'):
            return daily.backup({'folder': str(self.there), 'kinds': KINDS, 'id': 'me', **more}, stop=stop)

    def names(self, kind=None):
        return sorted(name for name in tree(self.there) if not kind or name.startswith(kind + '/'))

    def restore(self, wanted=KINDS, date=None, **more):
        return daily.restore({'folder': str(self.there), 'date': date or daily.dates(self.there)[0], 'wanted': wanted, **more})


class Backup(Bench):
    def test_the_first_backup_and_one_without_changes(self):
        self.filled()
        out = self.back_up()
        self.assertEqual((out['problem'], out['missed'], out['waits'], out['stopped']), ('', [], 0, False))
        when = '2026-01-02 030401'
        self.assertEqual(self.names(), sorted([
            '讀我.txt', f'備份清單/{when}.zip', f'設定/{when}.zip', f'重新安裝清單/{when}.zip', f'歷史紀錄/{when}.zip', f'畫風/水彩 {when}.zip', f'畫風/黑白 100% #1 (新) {when}.zip',
            f'訓練/水彩 {when}.zip', 'LoRA/水彩-v1-600.safetensors', '參考圖/board-1.png', f'圖片/NoctQ_Wide_{1:032x}_00001_.png']))
        self.assertEqual(out['files'], 10, 'with the list, without the note')
        before = tree(self.there)
        again = self.back_up()
        self.assertEqual((tree(self.there), again['files']), (before, 0), 'nothing changed, so nothing is added, not even a list')
        with zipfile.ZipFile(self.there / f'重新安裝清單/{when}.zip') as z:
            told = json.loads(z.read('重新安裝清單.json'))
        self.assertEqual(told['模型'][0], {'用途': 'unet', '檔名': 'a.safetensors', 'bytes': None})
        self.assertTrue(any(line.startswith('aiohttp==') for line in told['Python 套件']))

    def test_only_what_changed_is_stored_again_and_nothing_is_replaced(self):
        self.filled()
        self.back_up()
        before = tree(self.there)
        os.utime(self.home / '水彩' / 'mum.txt')  # Touched, but the same.
        self.assertEqual(self.back_up()['files'], 0)
        (self.home / '水彩' / 'mum.txt').write_text('一位老人', 'utf-8')
        self.job(2, '一隻貓')
        self.back_up()
        after = tree(self.there)
        self.assertEqual({k: after[k] for k in before}, before)
        self.assertEqual(sorted(after.keys() - before.keys()), sorted(['訓練/水彩 2026-01-02 030403.zip', '歷史紀錄/2026-01-02 030403.zip', '備份清單/2026-01-02 030403.zip', f'圖片/NoctQ_Wide_{2:032x}_00001_.png']))
        (self.loras / '水彩-v1-600.safetensors').write_bytes(b'other weights')
        self.back_up()
        self.assertEqual((self.there / 'LoRA/水彩-v1-600-2.safetensors').read_bytes(), b'other weights')
        self.assertEqual((self.there / 'LoRA/水彩-v1-600.safetensors').read_bytes(), before['LoRA/水彩-v1-600.safetensors'])

    def test_an_item_that_is_switched_off_stays_here(self):
        self.filled()
        self.back_up(kinds=[kind for kind in KINDS if kind not in (daily.PICTURES, daily.HISTORY)])
        self.assertEqual((self.names('圖片'), self.names('歷史紀錄')), ([], []))
        self.assertEqual({e['kind'] for e in daily.list_of(self.there, daily.dates(self.there)[0])['files']}, {'設定', '重新安裝清單', '畫風', '訓練', 'LoRA', '參考圖'})

    def test_a_folder_that_was_away_or_lost_a_file(self):
        self.filled()
        (self.root / 'cloud').write_text('')
        with self.assertRaisesRegex(daily.Trouble, '連不上備份的資料夾'):
            self.back_up()
        (self.root / 'cloud').unlink()
        self.assertEqual(self.back_up()['problem'], '')
        (self.there / 'LoRA/水彩-v1-600.safetensors').unlink()
        self.assertEqual(self.back_up()['files'], 1, 'only the file that is gone')
        self.assertEqual(len(self.names('LoRA')), 1)

    def test_a_copy_that_was_cut_off_goes_on(self):
        self.filled()
        for n in range(2, 6):
            self.job(n, str(n))
        stop, real = threading.Event(), daily.carry

        def carry(source, half, tick):
            if source.name.endswith(f'{4:032x}_00001_.png'):
                stop.set()
            return real(source, half, tick)
        with mock.patch.object(daily, 'carry', carry):
            out = self.back_up(stop)
        self.assertTrue(out['stopped'])
        self.assertEqual(len(self.names('圖片')), 3, 'what was done is kept')
        self.assertFalse([name for name in self.names() if name.endswith('.part')])
        self.assertEqual(daily.list_of(self.there, daily.dates(self.there)[0])['missing'], 2)
        (self.there / '.me.part').write_bytes(b'half')  # A power cut leaves this behind.
        self.assertEqual(self.back_up()['files'], 3, 'two pictures and the list')
        self.assertFalse((self.there / '.me.part').exists())
        self.assertEqual(daily.list_of(self.there, daily.dates(self.there)[0])['missing'], 0)

    def test_a_full_disk_keeps_what_is_done(self):
        self.filled()
        self.job(2, '2')
        real = daily.carry

        def carry(source, half, tick):
            if source.name.startswith('NoctQ_Wide'):
                raise OSError(errno.ENOSPC, 'No space left on device')
            return real(source, half, tick)
        with mock.patch.object(daily, 'carry', carry):
            out = self.back_up()
        self.assertEqual(out['problem'], '備份的地方空間不夠，還有 2 個沒有存。做好的部分都留著。')
        self.assertEqual((len(self.names('訓練')), len(self.names('圖片'))), (1, 0))
        self.assertEqual(self.back_up()['files'], 3)

    def test_damage_on_the_way_is_noticed(self):
        self.filled()
        turns = []

        @contextlib.contextmanager
        def eased():  # Once for writing a copy, and once for reading it again.
            turns.append(1)
            if len(turns) == 6:
                (self.there / '.me.part').write_bytes(b'something else')
            yield
        with mock.patch.object(daily, 'eased', eased):
            out = self.back_up()
        self.assertIn('不完整', out['problem'])
        self.assertEqual([name.partition('/')[0] for name in self.names()], ['備份清單', '設定', '讀我.txt', '重新安裝清單'], 'the third copy got no name')

    def test_a_training_that_is_running_comes_along_later(self):
        self.filled()
        self.train('油畫')
        with mock.patch.object(daily, 'running', lambda: {'name': '油畫'}):
            out = self.back_up()
        self.assertEqual((out['busy'], [n[:5] for n in self.names('訓練')]), ('油畫', ['訓練/水彩']))
        self.assertEqual(daily.list_of(self.there, daily.dates(self.there)[0])['missing'], 1)
        self.back_up()
        self.assertEqual(len(self.names('訓練')), 2)
        (self.home / '油畫' / 'mum.txt').write_text('正在改', 'utf-8')
        with mock.patch.object(daily, 'running', lambda: {'name': '油畫'}):
            self.back_up()
        self.assertIn('油畫', [e['name'] for e in daily.list_of(self.there, daily.dates(self.there)[0])['files']], 'the list still names the older one')

    def test_one_broken_training_does_not_stop_the_others(self):
        self.filled()
        (self.train('油畫') / training.SETTINGS).write_text('{', 'utf-8')
        out = self.back_up()
        self.assertEqual((out['missed'], out['problem'], len(self.names('圖片'))), (['訓練「油畫」'], '', 1))

    def test_a_backup_does_not_begin_anew_on_another_computer(self):
        self.filled()
        self.back_up()
        before = self.names()
        self.move_to('two')
        self.restore()
        out = self.back_up()
        self.assertEqual([n for n in self.names() if n not in before and not n.startswith(('備份清單', '重新安裝清單', '設定'))], [], out)


@unittest.skipIf(secret.available(), 'needs the tar.exe of Windows')
class Private(Bench):
    def fill(self):
        self.filled()
        self.train('家人照片', SEEN)
        self.style('家人照片', '家人照片-v1-700.safetensors')
        self.style('用家人練的', '家人照片-v1-700.safetensors')

    def plain_text(self):
        """Every name and every content in the folder, also inside the zips that open."""
        for name, data in tree(self.there).items():
            yield name.encode() + data
            if name.endswith('.zip'):
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    for info in z.infolist():
                        yield info.filename.encode()
                        if not info.flag_bits & 1:
                            yield z.read(info)

    def assert_nothing_shows(self):
        for text in self.plain_text():
            for word in ('家人照片', '用家人練的', SEEN, SEEN[:4]):
                self.assertNotIn(word.encode(), text)
                self.assertNotIn(json.dumps(word)[1:-1].encode(), text)

    def test_nothing_private_goes_out_without_a_password(self):
        self.fill()
        out = self.back_up(private=['家人照片'])
        self.assertEqual((out['waits'], self.names('私人')), (4, []), 'the training, two styles and the LoRA')
        self.assert_nothing_shows()
        self.assertEqual(len(self.names('訓練')), 1, 'the others are there')

    def test_private_things_are_locked_and_come_back_with_the_password(self):
        self.fill()
        out = self.back_up(private=['家人照片'], password=WORD, lock='a')
        self.assertEqual((out['waits'], len(self.names('私人')), out['problem']), (0, 4, ''))
        self.assert_nothing_shows()
        self.assertEqual(self.back_up(private=['家人照片'], password=WORD, lock='a')['files'], 0)
        self.assertEqual(self.back_up(private=['家人照片'], password='another one', lock='b')['files'], 5, 'a new password locks all of it again, and there is a new list')
        date, wanted = daily.dates(self.there)[1], [*KINDS, *self.names('私人')]
        inside = daily.inside(self.there, daily.dates(self.there)[0])
        self.assertEqual(sorted(x['name'] for x in inside['private']), sorted(['訓練/家人照片', '畫風/家人照片', '畫風/用家人練的', 'LoRA/家人照片-v1-700.safetensors']), 'this computer knows which is which')
        want = [tree(x) for x in (self.home, self.loras, self.out, self.inbox)], {k: v for k, v in tree(self.styles).items() if not k.startswith('.trash')}
        self.move_to('two')
        self.assertEqual({x['name'] for x in daily.inside(self.there, date)['private']}, {''}, 'and another one does not')
        empty = tree(self.base / 'loras'), tree(self.home), self.jobs()
        for wrong in ('', 'wrong'):
            with self.assertRaisesRegex(daily.Trouble, '密碼不對'):
                self.restore(wanted, date, password=wrong)
        self.assertEqual((tree(self.loras), tree(self.home), self.jobs()), empty, 'a wrong password changes nothing')
        back = self.restore(wanted, date, password=WORD)
        self.assertEqual((sorted(back['private']), back['failed']), (['家人照片', '家人照片', '用家人練的'], False))
        self.assertEqual(([tree(x) for x in (self.home, self.loras, self.out, self.inbox)], tree(self.styles)), want)
        self.assertEqual(self.jobs(), {'一隻狐狸': 'done'})

    def test_what_was_there_before_the_mark_is_named(self):
        self.fill()
        self.back_up()
        names = daily.hidden(['家人照片'], daily.looks())
        self.assertEqual([x.partition(' 2026')[0] for x in daily.exposed(self.there, names, daily.looks())], ['LoRA/家人照片-v1-700.safetensors', '畫風/家人照片', '畫風/用家人練的', '訓練/家人照片'])
        self.assertEqual(daily.exposed(self.there, set(), daily.looks()), [])

    def test_a_private_style_that_is_taken_into_use_is_locked_too(self):
        self.fill()
        auto.remember(folder=str(self.there), private=['家人照片'])
        file = '家人照片-v1-700.safetensors'
        auto.prepare(backup.check({'name': '家人照片', 'text': '畫法', 'lora': file, 'loras': [{'file': file, 'strength': 1}]}, []))
        auto.deliver()
        self.assertEqual((self.names(), auto.waiting()), ([], []))
        now = auto.state()
        self.assertEqual((now['used'], auto.due(now, time.time())), ([file], ['loras']))
        self.back_up(kinds=[daily.WEIGHTS], private=now['private'], used=now['used'], password=WORD, lock='a')
        self.assertEqual(len(self.names('私人')), 1)
        self.assert_nothing_shows()

    def test_the_password_is_nowhere_to_be_read(self):
        self.fill()
        heard = io.StringIO()
        handler = logging.StreamHandler(heard)
        logging.getLogger().addHandler(handler)
        self.addCleanup(logging.getLogger().removeHandler, handler)
        auto.remember(folder=str(self.there), private=['家人照片'])
        for bad in ('', '中文密碼', None, 'two\nlines'):
            with self.assertRaises(ValueError):
                auto.keep_password(bad)
        auto.keep_password(WORD)
        lock = auto.state()['lock']
        auto.keep_password(WORD)
        self.assertEqual(auto.state()['lock'], lock, 'the same one locks nothing again')
        self.assertEqual(secret.revealed(daily.PLACE / daily.PASSWORD), WORD)
        self.back_up(private=['家人照片'], password=WORD, lock=lock)
        with mock.patch.object(secret, 'TAR', self.root / 'gone.exe'):
            (self.home / '家人照片' / 'mum.txt').write_text(SEEN + '，晚上', 'utf-8')
            out = self.back_up(private=['家人照片'], password=WORD, lock=lock)
            self.assertEqual(out['missed'], ['訓練「家人照片」'])
        for text in (heard.getvalue(), json.dumps([auto.view(), auto.whole(), out], ensure_ascii=False), *(data.decode('utf-8', 'replace') for data in tree(self.base / 'backup').values()), *(t.decode('utf-8', 'replace') for t in self.plain_text())):
            self.assertNotIn(WORD, text)
            self.assertNotIn(json.dumps(WORD)[1:-1], text)
        self.assertIs(auto.view()['password'], True)

    def test_without_the_tool_of_windows_private_things_stay_here(self):
        with mock.patch.object(secret, 'TAR', self.root / 'gone.exe'):
            self.assertIn('沒辦法加密', auto.view()['cannot'])
            with self.assertRaisesRegex(ValueError, '沒辦法加密'):
                auto.keep_password(WORD)


class Restore(Bench):
    def test_an_empty_workbench_gets_everything_back(self):
        self.filled()
        self.train('100% 手繪 #2 (新) & more')
        self.job(2, '排隊中', 'waiting')
        kept = self.home, self.loras, self.out, self.inbox
        for path in (self.home / '水彩').iterdir():
            os.utime(path, (1.6e9, 1.6e9))
        self.back_up()
        want, times = [tree(x) for x in kept], (self.home / '水彩' / 'mum.png').stat().st_mtime
        styles = {k: v for k, v in tree(self.styles).items() if not k.startswith('.trash')}
        self.move_to('two')
        out = self.restore()
        self.assertEqual((out['failed'], [tree(x) for x in (self.home, self.loras, self.out, self.inbox)], tree(self.styles)), (False, want, styles))
        self.assertAlmostEqual((self.home / '水彩' / 'mum.png').stat().st_mtime, times, delta=2)
        self.assertEqual(self.jobs(), {'一隻狐狸': 'done', '排隊中': 'failed'})
        self.assertEqual(json.loads(self.source.read_text('utf-8')), {'label': 'two'}, 'settings are never put into use')
        beside = next(self.base.glob('noctq.local.備份 *.json'))
        self.assertEqual(json.loads(beside.read_text('utf-8')), {'label': 'one'})
        self.assertIn(str(beside), out['text'])
        self.assertTrue(training.detail('水彩')['pictures'])
        before = tree(self.base)
        self.assertIn('沒有缺少的東西', self.restore([kind for kind in KINDS if kind != daily.SETTINGS])['text'])
        self.assertEqual({k: v for k, v in tree(self.base).items() if 'sqlite' not in k}, {k: v for k, v in before.items() if 'sqlite' not in k}, 'a second time adds nothing')

    def test_what_is_there_is_never_replaced(self):
        self.filled()
        self.back_up()
        (self.home / '水彩' / 'mum.txt').write_text('我後來改的', 'utf-8')
        (self.styles / '水彩' / backup.ABOUT).write_text(json.dumps({'name': '水彩', 'text': '我後來改的'}), 'utf-8')
        (self.loras / '水彩-v1-600.safetensors').write_bytes(b'newer weights')
        self.job(1, '改過的紀錄')
        self.job(3, '新的')
        before = {k: v for k, v in tree(self.base).items() if 'sqlite' not in k and not k.startswith('backup')}
        for _ in range(2):  # The second time finds what the first one brought.
            out = self.restore([kind for kind in KINDS if kind != daily.SETTINGS])
        after = tree(self.base)
        self.assertEqual({k: after[k] for k in before}, before)
        self.assertEqual(self.jobs(), {'改過的紀錄': 'done', '新的': 'done'})
        self.assertEqual((self.home / '水彩-2' / 'mum.txt').read_text('utf-8'), '一位少女')
        self.assertEqual((self.loras / '水彩-v1-600-2.safetensors').read_bytes(), b'weights of ' + '水彩-v1-600.safetensors'.encode())
        about = json.loads((self.styles / '水彩-2' / backup.ABOUT).read_text('utf-8'))
        self.assertEqual((about['name'], about['text'], about['lora'], about['loras'][0]['file']), ('水彩-2', '水彩的畫法', '水彩-v1-600-2.safetensors', '水彩-v1-600-2.safetensors'))
        self.assertEqual((sorted(p.name for p in self.home.iterdir() if p.is_dir()), out['failed']), (['水彩', '水彩-2'], False))

    def test_one_date_and_one_name(self):
        self.filled()
        self.train('油畫')
        self.back_up()
        (self.home / '水彩' / 'mum.txt').write_text('第二天', 'utf-8')
        self.back_up()
        self.assertEqual(daily.dates(self.there), ['2026-01-02 030402', '2026-01-02 030401'])
        inside = daily.inside(self.there, '2026-01-02 030402')
        self.assertEqual(next(g['names'] for g in inside['kinds'] if g['kind'] == '訓練'), ['水彩', '油畫'])
        self.move_to('two')
        self.restore(['訓練/水彩'], '2026-01-02 030402')
        self.assertEqual(([p.name for p in self.home.iterdir()], (self.home / '水彩' / 'mum.txt').read_text('utf-8')), (['水彩'], '第二天'))
        self.assertEqual((tree(self.out), self.jobs()), ({}, {}))
        with self.assertRaisesRegex(daily.Trouble, '讀不到'):
            self.restore(date='2020-01-01 000000')

    def test_a_damaged_file_is_told_and_the_rest_comes_back(self):
        self.filled()
        self.back_up()
        (self.there / 'LoRA/水彩-v1-600.safetensors').write_bytes(b'other')
        next((self.there / '訓練').iterdir()).unlink()
        self.move_to('two')
        out = self.restore()
        self.assertTrue(out['failed'])
        self.assertIn('有 2 個沒有還原', out['text'])
        self.assertEqual((tree(self.loras), len(tree(self.out)), len(tree(self.styles))), ({}, 1, 4))

    def test_a_folder_deeper_than_windows_likes(self):
        self.there = self.there.joinpath(*['很長的資料夾名稱' * 6] * 6)
        self.assertGreater(len(str(self.there)), 300)
        self.train('長' * 90)
        self.job(1, '一隻狐狸')
        self.assertEqual(self.back_up()['problem'], '')
        want = tree(self.home), tree(self.out)
        self.move_to('two')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((tree(self.home), tree(self.out)), want)


class When(Bench):
    def test_the_time_of_the_day_and_what_was_missed(self):
        day = lambda *at: datetime(2026, 5, *at).timestamp()
        now = {**auto.state(), 'folder': 'D:/x', 'daily': True, 'at': '04:00', 'tried': day(1, 20)}
        every = list(daily.ITEMS)
        self.assertIsNone(auto.due(now, day(2, 3, 59)))
        self.assertEqual(auto.due(now, day(2, 4, 0)), every)
        self.assertEqual(auto.due(now, day(9, 23)), every, 'the workbench was closed for a week')
        self.assertIsNone(auto.due({**now, 'tried': day(9, 4, 1)}, day(9, 23)))
        self.assertEqual(auto.due({**now, 'tried': day(9, 4, 1)}, day(9, 23), ended=day(9, 22)), every, 'a training ended since')
        self.assertIsNone(auto.due({**now, 'daily': False}, day(9, 23)))
        self.assertIsNone(auto.due({**now, 'folder': ''}, day(9, 23)))
        self.assertEqual(auto.due({**now, 'daily': False, 'wanted': ['styles']}, day(1, 21)), ['styles'], 'asked for by hand')
        self.assertIsNone(auto.due({**now, 'again': day(9, 23)}, day(9, 22)), 'it failed, and waits')
        self.assertEqual(auto.due({**now, 'skip': ['pictures', 'history'], 'tried': day(9, 22), 'again': day(9, 23)}, day(9, 23, 1)), ['styles', 'training', 'loras', 'settings'])

    def test_a_folder_from_an_older_version_begins_nothing_by_itself(self):
        with mock.patch.object(auto, 'CONFIG', mock.Mock(backup_dir='D:/copies')):
            self.assertIsNone(auto.due(auto.state(), time.time()))
        auto.remember(folder=str(self.there), last=None)
        self.assertIsNone(auto.due(auto.state(), time.time()))
        auto.remember(**auto.new_settings({'daily': True}))
        self.assertIsNone(auto.due(auto.state(), time.time()), 'there is time to mark what is private')
        self.assertTrue(auto.due(auto.state(), time.time() + 86400))

    def test_choosing_a_folder_switches_it_on_and_problems_are_told(self):
        auto.remember(**auto.new_settings({'folder': f'"{self.there}"'}))
        self.assertEqual((auto.state()['folder'], auto.state()['daily']), (str(self.there), True))
        for wrong in ({'folder': 'copies'}, {'at': '25:00'}, {'private': 'x'}, {'skip': [1]}):
            with self.assertRaises(ValueError):
                auto.new_settings(wrong)
        moment = time.time()
        self.assertEqual(auto.warning(auto.state(), moment), '')
        for _ in range(3):
            auto.settle({'problem': '連不上備份的資料夾。'}, list(daily.ITEMS))
        self.assertEqual(auto.warning(auto.state(), moment), '備份連續失敗。連不上備份的資料夾。')
        self.assertEqual(auto.warning(auto.state(), moment + 4 * 86400), '已經 4 天沒有備份。連不上備份的資料夾。')
        self.assertIsNone(auto.due(auto.state(), moment + 60))
        self.assertTrue(auto.due(auto.state(), moment + 3700))
        auto.settle({'problem': '', **dict.fromkeys(('files', 'bytes', 'used', 'waits', 'missed', 'busy'), 0)}, list(daily.ITEMS))
        self.assertEqual((auto.warning(auto.state(), time.time()), auto.state()['failed']), ('', None))
        auto.remember(**auto.new_settings({'folder': str(self.there / 'other')}))
        self.assertIsNone(auto.state()['done'], 'that was another folder')

    def test_where_it_could_go(self):
        for folder in ('g/My Drive', 'h/我的雲端硬碟', 'd', 'e', 'one/OneDrive - 公司'):
            (self.root / 'disks' / folder).mkdir(parents=True)
        root = str(self.root / 'disks')
        drives = [(f'{root}/g/', 'somebody@example.com - Google Drive'), (f'{root}/h/', 'a.longer.name@example.com - G...'), (f'{root}/d/', '資料'), (f'{root}/e/', '')]
        keys = {'OneDrive': f'{root}/one/OneDrive - 公司', 'OneDriveCommercial': f'{root}/one/OneDrive - 公司', 'OneDriveConsumer': ''}
        with mock.patch.multiple(places, drives=lambda: drives, disk=lambda path: 1 if str(path).startswith((f'{root}/d', 'own')) else 2), mock.patch.dict(os.environ, keys), mock.patch.object(places.os, 'name', 'nt'):
            found = places.places('own')
            self.assertEqual([(x['kind'], x['name'], x['same']) for x in found][:3], [('google', 'somebody@example.com', False), ('google', 'a.longer.name@example.com', False), ('onedrive', '公司', False)])
            self.assertEqual([x['same'] for x in found[3:]], [True, False])
            self.assertTrue(all(x['path'].endswith('NoctQ 備份') for x in found))
            self.assertEqual([places.kind_of(x['path']) for x in found], ['google', 'google', 'onedrive', 'disk', 'disk'])


class Served(unittest.TestCase):
    """The real workbench, with the backup in its own process."""
    GROUP = 1

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        self.there, self.env = self.root / 'copies', Environment(self.root)
        self.addCleanup(lambda: self.env.stop())
        self.place = self.env.folder / 'data' / 'backup'

    def training(self, name, words='一位少女'):
        folder = self.env.folder / 'data' / 'style-training' / name
        folder.mkdir(parents=True)
        picture((64, 64)).save(folder / 'mum.png')
        (folder / 'mum.txt').write_text(words, 'utf-8')

    def until(self, what, seconds=40):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            told = self.env.call('/api/backup')[1]
            if what(told):
                return told
            time.sleep(.1)
        raise AssertionError(told)

    def rest(self):
        return self.until(lambda told: not told['running'] and (told['done'] or told['failed']))

    def test_what_was_missed_is_made_up_after_the_start(self):
        self.training('水彩')
        self.place.mkdir(parents=True)
        (self.place / 'settings.json').write_text(json.dumps({'folder': str(self.there), 'daily': True, 'tried': time.time() - 3 * 86400}), 'utf-8')
        self.env.start()
        told = self.rest()
        self.assertEqual((told['failed'], told['warning'], len(list((self.there / '訓練').iterdir()))), (None, '', 1))

    def test_by_hand_with_a_password_and_back(self):
        self.training('水彩')
        self.training('家人', SEEN)
        self.env.start()
        call, answers = self.env.call, []

        def ask(path, data=None):
            code, body = call(path, data, raw=True)
            answers.append(body.decode())
            return code, json.loads(body)
        self.assertEqual(ask('/api/backup/now', {})[0], 400, 'there is no folder yet')
        self.assertEqual(ask('/api/backup', {'folder': str(self.there), 'private': ['家人']})[1]['daily'], True)
        jid = self.env.submit()
        self.env.wait(jid)
        self.assertIsNone(ask('/api/backup')[1]['running'], 'the first one waits for its time')
        self.assertFalse(call('/health')[1]['busy'])
        self.assertEqual(ask('/api/backup/now', {})[1]['running']['do'], 'backup')
        self.assertFalse(call('/health')[1]['busy'], 'a backup never holds up a restart')
        told = self.rest()
        self.assertEqual((told['done']['waits'], told['failed'], told['password']), (1, None, False))
        self.assertEqual(ask('/api/backup/password', {'password': '密碼'})[0], 400)
        self.assertEqual(ask('/api/backup/password', {'password': WORD})[1]['password'], True)
        ask('/api/backup/now', {})
        self.rest()
        everything = ask('/api/backup?all=1')[1]
        self.assertEqual((everything['waits'], everything['exposed'], {x['name']: x['private'] for x in everything['names']}), (0, [], {'水彩': False, '家人': True}))
        self.assertEqual({x['id']: x['files'] for x in everything['items']}, {'styles': 0, 'training': 2, 'loras': 0, 'history': 1, 'pictures': 1, 'settings': 1})
        self.assertFalse([p for p in self.there.rglob('*') if '家人' in p.name])
        # All of it is lost, and comes back.
        date = ask('/api/backup/dates')[1]['dates'][0]
        inside = ask('/api/backup/dates/' + date.replace(' ', '%20'))[1]
        home, out = self.env.folder / 'data/style-training', self.env.folder / 'comfy/output'
        want = tree(home), tree(out)
        with contextlib.closing(sqlite3.connect(self.env.folder / 'data/board-history.sqlite3')) as c, c:
            c.execute('DELETE FROM jobs')
        for path in [*home.rglob('*.*'), *out.rglob('*.png')]:
            path.unlink()
        for name in ('水彩', '家人'):
            (home / name).rmdir()
        wanted = [*(g['kind'] for g in inside['kinds']), *(x['at'] for x in inside['private'])]
        ask('/api/backup/restore', {'date': date, 'wanted': wanted, 'password': 'wrong one'})
        self.assertIn('密碼不對', self.until(lambda told: told['restored'])['restored']['text'])
        self.assertEqual(tree(home), {})
        ask('/api/backup/restore', {'date': date, 'wanted': wanted})
        done = self.until(lambda told: told['restored'] and '補回了' in told['restored']['text'])
        self.assertFalse(done['restored']['failed'], done)
        self.assertEqual((tree(home), tree(out)), want)
        self.assertEqual(self.env.job(jid)['status'], 'done')
        self.env.board.log.seek(0)
        log = self.env.board.log.read().decode('utf-8', 'replace')
        for text in (*answers, log, *(p.read_text('utf-8', 'replace') for p in self.place.rglob('*') if p.is_file())):
            self.assertNotIn(WORD, text)
            self.assertNotIn(json.dumps(WORD)[1:-1], text)

    def test_it_stops_and_goes_on_and_a_picture_does_not_wait(self):
        out = self.env.folder / 'comfy' / 'output'
        out.mkdir(parents=True)
        for n in range(200):
            (out / f'NoctQ_Wide_{n:032x}_00001_.png').write_bytes(os.urandom(500_000))
        self.env.start()
        self.env.call('/api/backup', {'folder': str(self.there)})
        self.env.call('/api/backup/now', {})
        self.until(lambda told: told['running'] and told['running']['text'] == '圖片')
        self.assertEqual(self.env.wait(self.env.submit())['status'], 'done', 'a picture is made meanwhile')
        self.env.call('/api/backup/stop', {})
        self.until(lambda told: not told['running'])
        some = len(list((self.there / '圖片').iterdir()))
        self.assertGreater(some, 0)
        # The workbench ends in the middle of the next one, and the start after that goes on with it.
        self.env.call('/api/backup/now', {})
        self.until(lambda told: told['running'] and told['running']['text'] == '圖片' or told['done'])
        self.env.board.kill()
        self.env.board.start()
        self.until(lambda told: told['done'] and not told['running'])
        self.assertEqual(len(list((self.there / '圖片').iterdir())), 201)
        self.assertEqual([p.name for p in self.there.iterdir() if p.is_file()], ['讀我.txt'])


if __name__ == '__main__':
    unittest.main()
