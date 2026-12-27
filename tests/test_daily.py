"""The daily backup: what goes into the folder, what never does, and that all of it comes back."""
import base64
import contextlib
import errno
import io
import json
import logging
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.parse
import zipfile
import zlib
from datetime import datetime
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_autobackup as auto
import noctq_backup as backup
import noctq_daily as daily
import noctq_looks as looks
import noctq_places as places
import noctq_private as private
import noctq_secret as secret
import noctq_shared as shared
import noctq_training as training
from lab import Environment, picture, png

WORD, SEEN = 'correct-horse 42"\\', '媽媽在廚房煮湯'
KINDS = list(daily.KINDS)


def tree(folder):
    """{path: content} of every file below, without what a backup keeps about itself."""
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in sorted(folder.rglob('*')) if p.is_file()} if folder.is_dir() else {}


def locked_in(file, password=WORD):
    """{name: content} of a locked file, as any program for zip files would show it."""
    with tempfile.TemporaryDirectory() as folder:
        goal = Path(folder) / 'inside.zip'
        if not secret.unlock(file, goal, password):
            raise AssertionError('another password')
        with zipfile.ZipFile(goal) as z:
            return {name: z.read(name) for name in z.namelist()}


class Bench(unittest.TestCase):
    """The folders of one workbench, without the workbench."""
    PASS = {}  # {'password', 'lock'} for every backup of these tests that says nothing else.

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
        config = mock.Mock(wraps=daily.CONFIG, data_dir=base, source=self.source, basalt_models={}, ollama_models=None, large={}, comfy_dir=base / 'comfy', unet='a.safetensors', clip='b.safetensors', vae='c.safetensors',
                           comfy_args=[], **dict.fromkeys(daily.OPTIONAL, ''))
        for module in (training, backup):
            self.enterContext(mock.patch.multiple(module, HOME=self.home, LORAS=self.loras))
        self.enterContext(mock.patch.multiple(private, HOME=self.home, STYLES=self.styles))
        self.enterContext(mock.patch.object(looks, 'STYLES', self.styles))
        self.enterContext(mock.patch.multiple(daily, HOME=self.home, LORAS=self.loras, STYLES=self.styles, DB=self.db, PLACE=base / 'backup', OUT=self.out, INBOX=self.inbox, CONFIG=config,
                                              FILES={daily.WEIGHTS: self.loras, daily.OTHERS: self.loras, daily.REFERENCES: self.inbox, daily.SHARED: base / 'shared', daily.PICTURES: self.out}))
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
        (folder / 'mum.png').write_bytes(base64.b64decode(png(picture((64, 64), (zlib.crc32(name.encode()) % 200, 0, 0)))))  # Every training has pictures of its own.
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
        self.moment, more = getattr(self, 'moment', 0) + 1, {**self.PASS, **more}  # Two backups of one test never have the same second.
        auto.remember(folder=str(self.there), lock=more.get('lock'), **{key: more.pop(key) for key in ('private', 'open', 'owners', 'made', 'old') if key in more})
        auto.marks()
        kept = daily.PLACE / daily.PASSWORD
        if not more.get('password'):
            kept.unlink(missing_ok=True)
        elif secret.revealed(kept) != more['password']:
            kept.write_bytes(secret.protect(more['password']))
        with mock.patch.object(daily, 'moment', lambda: f'2026-01-02 0304{self.moment:02}'):
            return daily.backup({'folder': str(self.there), 'kinds': KINDS, 'id': self.base.name, **more}, stop=stop)

    def names(self, kind=None):
        return sorted(name for name in tree(self.there) if not kind or name.startswith(kind + '/'))

    def held(self, kind='', password=WORD):
        """Every name inside the locked files, as often as it is there."""
        return sorted(name for file in self.names('私人') for name in locked_in(self.there / file, password) if name.startswith(kind) and name != daily.INDEX)

    def inside_of(self, kind, password=WORD):
        """{the file that is locked: {name: content}} of this kind."""
        found = {file: locked_in(self.there / file, password) for file in self.names('私人')}
        return {file: held for file, held in found.items() if any(name.startswith(kind) for name in held)}

    def restore(self, wanted=KINDS, date=None, **more):
        more, date = {**{k: v for k, v in self.PASS.items() if k == 'password'}, **more}, date or daily.dates(self.there)[0]
        return daily.restore({'folder': str(self.there), 'date': date, 'wanted': self.asked(wanted, date), **more}, keep=auto.keep_private)

    def asked(self, wanted, date):
        """What the page sends for these. A list does not say what most locked files are, so those are asked for by their place."""
        with contextlib.suppress(daily.Trouble):
            for password in (WORD, 'the second one', 'another one', 'new'):
                if named := daily.names_in(self.there, date, password):
                    return [*wanted, *(at for at, kind, name in named if kind in wanted or f'{kind}/{name}' in wanted)]
            return [*wanted, *(e['at'] for e in daily.list_of(self.there, date)['files'] if e.get('private') and wanted is KINDS)]
        return wanted


class BackupFiles(Bench):
    def test_only_files_in_the_backup_can_be_listed_and_removed(self):
        folder = self.there / daily.REFERENCES
        (folder / 'nested').mkdir(parents=True)
        (self.there / daily.LOOKS).mkdir()
        (self.there / 'else').mkdir()
        for at in ('else/private.png', 'notes.txt', '參考圖/nested/inside.png', '參考圖/desktop.ini'):
            (self.there / at).write_bytes(b'other')
        outside = self.there.parent / 'outside.png'
        outside.write_bytes(b'outside')
        os.link(outside, folder / 'linked.png')
        for name, when in (('a.png', 1.6e9), ('b.png', 1.7e9)):
            (folder / name).write_bytes(b'pic')
            os.utime(folder / name, (when, when))
        out = daily.inventory(self.there)
        self.assertEqual((out['files'], out['bytes'], len(out['folders'])), (3, 13, 1))
        group = out['folders'][0]
        self.assertEqual((group['kind'], group['files'], group['bytes']), ('參考圖', 3, 13))
        self.assertEqual([(x['name'], x['picture']) for x in group['rows']], [('linked.png', True), ('b.png', True), ('a.png', True)])
        before = tree(self.there)
        for at in ('../outside.png', '參考圖/../../outside.png', '..\\outside.png', str(outside),
                   'notes.txt', 'else/private.png', '參考圖/desktop.ini', '參考圖/nested', '參考圖/nested/inside.png'):
            with self.subTest(at=at), self.assertRaises((ValueError, daily.Trouble)):
                daily.removal(self.there, {'files': ['參考圖/a.png', at]})
        self.assertEqual((tree(self.there), outside.read_bytes()), (before, b'outside'))

    def test_deleting_a_file_warns_about_both_dates_and_restores_the_rest(self):
        self.style('水彩', 'blue.safetensors')
        self.back_up(kinds=[daily.WEIGHTS])
        at = 'LoRA/blue.safetensors'
        request = {'files': [at]}
        first = daily.removal(self.there, request)
        self.assertEqual(first['gone'], [], 'the original is here')
        self.style('墨線', 'ink.safetensors')
        self.back_up(kinds=[daily.WEIGHTS])
        dates = daily.dates(self.there)
        self.assertEqual(len(dates), 2)
        with self.assertRaises((ValueError, daily.Trouble)):
            daily.removal(self.there, {**request, 'confirm': first['confirm']})
        (self.loras / 'blue.safetensors').unlink()
        before = tree(self.there)
        plan = daily.removal(self.there, request)
        self.assertEqual((plan['files'], plan['bytes'], sorted(plan['dates'])), (1, len(before[at]), sorted(dates)))
        self.assertIn('blue.safetensors', ' '.join(plan['gone']))
        self.assertEqual(tree(self.there), before, 'the question changes nothing')
        daily.removal(self.there, {**request, 'confirm': plan['confirm']})
        before.pop(at)
        self.assertEqual(tree(self.there), before, 'the lists stay as they were')
        for date in dates:
            inside = daily.inside(self.there, date)
            self.assertEqual(inside['missing'], 1)
            self.assertIn('blue.safetensors', ' '.join(inside['gone']))
        self.move_to('two')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(tree(self.loras), {'ink.safetensors': before['LoRA/ink.safetensors']})

    def test_deleting_a_date_keeps_shared_files_and_the_next_backup_replaces_the_rest(self):
        self.style('水彩', 'blue.safetensors')
        self.back_up(kinds=[daily.WEIGHTS])
        self.style('墨線', 'ink.safetensors')
        self.back_up(kinds=[daily.WEIGHTS])
        latest, older = daily.dates(self.there)
        before = tree(self.there)
        removed = [f'備份清單/{latest}.zip', 'LoRA/ink.safetensors']
        plan = daily.removal(self.there, {'date': latest})
        self.assertEqual((plan['files'], plan['bytes']), (2, sum(len(before[name]) for name in removed)))
        daily.removal(self.there, {'date': latest, 'confirm': plan['confirm']})
        self.assertEqual(daily.dates(self.there), [older])
        self.assertEqual(tree(self.there), {k: v for k, v in before.items() if k not in removed})
        self.assertEqual(self.back_up(kinds=[daily.WEIGHTS])['files'], 2, 'the missing file and a new list')
        self.assertEqual(tree(self.there / daily.WEIGHTS), tree(self.loras))

    def test_a_changed_list_cannot_delete_files_beside_the_backup(self):
        self.style('水彩', 'blue.safetensors')
        self.back_up(kinds=[daily.WEIGHTS])
        date = daily.dates(self.there)[0]
        outside = self.there.parent / 'blue.safetensors'
        outside.write_bytes((self.there / 'LoRA/blue.safetensors').read_bytes())
        told = daily.list_of(self.there, date)
        told['files'].append({**told['files'][0], 'at': 'LoRA/../../blue.safetensors'})
        with zipfile.ZipFile(self.there / daily.LISTS / f'{date}.zip', 'w') as z:
            z.writestr('備份清單.json', json.dumps(told))
        plan = daily.removal(self.there, {'date': date})
        self.assertEqual(plan['files'], 2, 'only the list and the file in the backup')
        daily.removal(self.there, {'date': date, 'confirm': plan['confirm']})
        self.assertEqual(outside.read_bytes(), (self.loras / outside.name).read_bytes())
        self.assertEqual(self.names(), [daily.README])

    def test_an_unreadable_list_may_need_the_same_files(self):
        self.style('水彩', 'blue.safetensors')
        self.back_up(kinds=[daily.WEIGHTS])
        date = daily.dates(self.there)[0]
        older = '2025-12-27 040000'
        (self.there / daily.LISTS / f'{older}.zip').write_bytes(b'incomplete')
        plan = daily.removal(self.there, {'date': date})
        self.assertEqual((plan['unreadable'], plan['files']), ([older], 1))
        daily.removal(self.there, {'date': date, 'confirm': plan['confirm']})
        self.assertEqual(daily.dates(self.there), [older])
        self.assertEqual(tree(self.there / daily.WEIGHTS), tree(self.loras))

    def test_a_replacement_after_the_question_is_not_deleted(self):
        self.style('水彩', 'blue.safetensors')
        self.back_up(kinds=[daily.WEIGHTS])
        request = {'files': ['LoRA/blue.safetensors']}
        plan = daily.removal(self.there, request)
        file = self.there / request['files'][0]
        file.write_bytes(b'different')
        with self.assertRaises(daily.Trouble):
            daily.removal(self.there, {**request, 'confirm': plan['confirm']})
        self.assertEqual(file.read_bytes(), b'different')


@unittest.skipIf(secret.available(), 'needs Windows')
class Backup(Bench):
    PASS = {'password': WORD, 'lock': 'a'}

    def test_the_first_backup_and_one_without_changes(self):
        self.filled()
        out = self.back_up()
        self.assertEqual((out['problem'], out['missed'], out['waits'], out['stopped']), ('', [], 0, False))
        when = '2026-01-02 030401'
        locked = self.names('私人')
        self.assertEqual([name for name in self.names() if name not in locked], sorted(['讀我.txt', f'備份清單/{when}.zip']), 'everything is locked')
        self.assertEqual((len(locked), self.held()), (10, sorted([
            f'設定/{when}.zip', f'重新安裝清單/{when}.zip', f'畫風/水彩 {when}.zip', f'畫風/黑白 100% #1 (新) {when}.zip',
            f'訓練/水彩 {when}.zip', 'LoRA/水彩-v1-600.safetensors', f'歷史紀錄/{when}.zip', '參考圖/board-1.png', f'圖片/NoctQ_Wide_{1:032x}_00001_.png'])), 'and the index')
        self.assertEqual(out['exposed'], [])
        self.assertEqual(out['files'], 11, 'with the list, without the note')
        before = tree(self.there)
        again = self.back_up()
        self.assertEqual((tree(self.there), again['files']), (before, 0), 'nothing changed, so nothing is added, not even a list')
        with zipfile.ZipFile(io.BytesIO([*self.inside_of('重新安裝清單').values()][0][f'重新安裝清單/{when}.zip'])) as z:
            told = json.loads(z.read('重新安裝清單.json'))
        self.assertEqual(told['模型'][0], {'用途': 'unet', '檔名': 'a.safetensors', 'bytes': None})
        self.assertTrue(any(line.startswith('aiohttp==') for line in told['Python 套件']))

    def test_only_what_changed_is_stored_again_and_nothing_is_replaced(self):
        self.filled()
        self.back_up()
        before, held = tree(self.there), self.held()
        os.utime(self.home / '水彩' / 'mum.txt')  # Touched, but the same.
        self.assertEqual(self.back_up()['files'], 0)
        (self.home / '水彩' / 'mum.txt').write_text('一位老人', 'utf-8')
        self.job(2, '一隻貓')
        self.back_up()
        after = tree(self.there)
        self.assertEqual({k: after[k] for k in before}, before)
        self.assertEqual(sorted(name for name in after.keys() - before.keys() if not name.startswith('私人')), ['備份清單/2026-01-02 030403.zip'])
        self.assertEqual(self.held(), sorted([*held, '訓練/水彩 2026-01-02 030403.zip', '歷史紀錄/2026-01-02 030403.zip', f'圖片/NoctQ_Wide_{2:032x}_00001_.png']))
        (self.loras / '水彩-v1-600.safetensors').write_bytes(b'other weights')
        self.back_up()
        self.assertEqual({held['LoRA/水彩-v1-600.safetensors'] for held in self.inside_of('LoRA').values()}, {b'other weights', b'weights of ' + '水彩-v1-600.safetensors'.encode()})

    def test_an_item_that_is_switched_off_stays_here(self):
        self.filled()
        self.back_up(kinds=[kind for kind in KINDS if kind not in (daily.PICTURES, daily.HISTORY)])
        self.assertEqual({name.partition('/')[0] for name in self.held()}, {'設定', '重新安裝清單', '畫風', '訓練', 'LoRA', '參考圖'})
        date = daily.dates(self.there)[0]
        self.assertEqual({e.get('kind') for e in daily.list_of(self.there, date)['files']}, {'設定', '重新安裝清單', None, '參考圖'}, 'the list says nothing about styles, trainings and LoRA')
        self.assertEqual({kind for _, kind, _ in daily.names_in(self.there, date, WORD)}, {'設定', '重新安裝清單', '畫風', '訓練', 'LoRA', '參考圖'})

    def test_a_folder_that_was_away_or_lost_a_file(self):
        self.filled()
        (self.root / 'cloud').write_text('')
        with self.assertRaisesRegex(daily.Trouble, '連不上備份的資料夾'):
            self.back_up()
        (self.root / 'cloud').unlink()
        self.assertEqual(self.back_up()['problem'], '')
        (self.there / next(iter(self.inside_of('LoRA')))).unlink()
        self.assertEqual(self.back_up()['files'], 3, 'only the file that is gone, the list and its index')
        self.assertEqual(len(self.held('LoRA')), 1)

    def test_a_copy_that_was_cut_off_goes_on(self):
        self.filled()
        for n in range(2, 6):
            self.job(n, str(n))
        stop, real = threading.Event(), daily.carry

        def carry(source, half, tick):
            if source.name == 'locked.zip' and f'圖片/NoctQ_Wide_{4:032x}_00001_.png' in locked_in(source):
                stop.set()
            return real(source, half, tick)
        self.enterContext(mock.patch.object(daily, 'PACK', 1))  # Every picture has a package of its own.
        with mock.patch.object(daily, 'carry', carry):
            out = self.back_up(stop)
        self.assertTrue(out['stopped'])
        self.assertEqual(len(self.held('圖片')), 3, 'what was done is kept')
        self.assertFalse([name for name in self.names() if name.endswith('.part')])
        self.assertEqual(daily.list_of(self.there, daily.dates(self.there)[0])['missing'], 2)
        (self.there / f'.{self.base.name}.part').write_bytes(b'half')  # A power cut leaves this behind.
        self.assertEqual(self.back_up()['files'], 4, 'two pictures, the list and its index')
        self.assertEqual(len(self.held('圖片')), 5)
        self.assertFalse((self.there / f'.{self.base.name}.part').exists())
        self.assertEqual(daily.list_of(self.there, daily.dates(self.there)[0])['missing'], 0)

    def test_a_full_disk_keeps_what_is_done(self):
        self.filled()
        self.job(2, '2')
        real = daily.carry

        def carry(source, half, tick):
            if source.name == 'locked.zip' and any(name.startswith('圖片/') for name in locked_in(source)):
                raise OSError(errno.ENOSPC, 'No space left on device')
            return real(source, half, tick)
        with mock.patch.object(daily, 'carry', carry):
            out = self.back_up()
        self.assertEqual(out['problem'], '備份的地方空間不夠，還有 2 個沒有存。做好的部分都留著。')
        self.assertEqual((len(self.held('訓練')), len(self.held('圖片'))), (1, 0))
        self.assertEqual(self.back_up()['files'], 3, 'one package, the list and its index')
        self.assertEqual(len(self.held('圖片')), 2)

    def test_a_file_is_on_the_disk_before_it_has_its_name(self):
        """Otherwise a power cut leaves the name with nothing in it, and every later backup takes it for done."""
        self.filled()
        happened, sync, rename = [], os.fsync, os.rename

        def synced(number):
            happened.append('sync')
            sync(number)

        def renamed(a, b):
            if str(self.there) in str(b):
                happened.append('name')
            rename(a, b)
        with mock.patch.object(os, 'fsync', synced), mock.patch.object(os, 'rename', renamed):
            self.assertEqual(self.back_up()['problem'], '')
        self.assertEqual(happened.count('name'), 11)
        self.assertFalse([1 for a, b in zip([None, *happened], happened) if b == 'name' and a != 'sync'], happened)
        # A disk that is full may only say so now.
        self.job(2, '2')
        def refuse(code):  # Only the files of the backup, not the settings.
            def refused(number):
                if sys._getframe(1).f_code is daily.settle.__code__:
                    raise OSError(code, os.strerror(code))
                sync(number)
            return mock.patch.object(os, 'fsync', refused)
        with refuse(errno.ENOSPC):
            self.assertIn('空間不夠', self.back_up()['problem'])
        # And a drive that cannot do that is a place for backups all the same.
        with refuse(errno.EINVAL):
            self.assertEqual((self.back_up()['problem'], len(self.held('圖片'))), ('', 2))

    def test_a_file_that_was_cut_short_is_stored_again(self):
        self.filled()
        self.back_up()
        want, whole = tree(self.loras), self.held()
        for name in (*self.inside_of('LoRA'), *self.inside_of('圖片')):
            (self.there / name).write_bytes((self.there / name).read_bytes()[:-3])
        self.assertEqual(self.back_up()['files'], 4, 'both of them, the list and its index')
        damaged = [n for n in self.names('私人') if (self.there / n).stat().st_size and not zipfile.is_zipfile(self.there / n)]
        for name in damaged:
            (self.there / name).unlink()
        self.assertEqual(self.held(), whole)
        self.move_to('two')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((tree(self.loras), len(tree(self.out))), (want, 1))

    def test_a_drive_that_tells_the_size_too_late(self):
        self.filled()
        self.back_up()
        real = daily.listed
        with mock.patch.object(daily, 'listed', lambda folder: {name: size - 1 for name, size in real(folder).items()}):
            self.assertEqual(self.back_up()['files'], 0, 'the files themselves know better')

    def test_damage_on_the_way_is_noticed(self):
        self.filled()
        turns = []

        @contextlib.contextmanager
        def eased(file):  # Once for writing a copy, and once for reading it again.
            turns.append(1)
            if len(turns) == 6:
                (self.there / f'.{self.base.name}.part').write_bytes(b'something else')
            yield
        with mock.patch.object(daily, 'eased', eased):
            out = self.back_up()
        self.assertIn('不完整', out['problem'])
        self.assertEqual([name.partition('/')[0] for name in self.names()], ['備份清單', '私人', '私人', '私人', '讀我.txt'], 'the third copy got no name')
        self.assertEqual({name.partition('/')[0] for name in self.held()}, {'設定', '重新安裝清單'})

    @unittest.skipUnless(os.name == 'nt', 'only Windows has this')
    def test_only_a_large_file_waits_for_the_others(self):
        said, kernel = [], mock.Mock()
        kernel.SetThreadPriority.side_effect = lambda thread, mode: said.append(mode)
        for size, modes in ((daily.LARGE - 1, []), (daily.LARGE, [0x10000, 0x20000])):
            (self.home / 'a file').write_bytes(bytes(size))
            with mock.patch.object(daily, '__name__', '__main__'), mock.patch.object(daily.ctypes, 'WinDLL', lambda name: kernel), (self.home / 'a file').open('rb') as file, daily.eased(file):
                file.read()
            self.assertEqual(said, modes)

    def test_a_training_that_is_running_comes_along_later(self):
        self.filled()
        self.train('油畫')
        with mock.patch.object(daily, 'running', lambda: {'name': '油畫'}):
            out = self.back_up()
        self.assertEqual((out['busy'], [n[:5] for n in self.held('訓練')]), ('油畫', ['訓練/水彩']))
        self.assertEqual(daily.list_of(self.there, daily.dates(self.there)[0])['missing'], 1)
        self.back_up()
        self.assertEqual(len(self.held('訓練')), 2)
        (self.home / '油畫' / 'mum.txt').write_text('正在改', 'utf-8')
        with mock.patch.object(daily, 'running', lambda: {'name': '油畫'}):
            self.back_up()
        self.assertIn('油畫', [name for *_, name in daily.names_in(self.there, daily.dates(self.there)[0], WORD)], 'the list still names the older one')

    def test_one_broken_training_does_not_stop_the_others(self):
        self.filled()
        (self.train('油畫') / training.SETTINGS).write_text('{', 'utf-8')
        out = self.back_up()
        self.assertEqual((out['missed'], out['problem'], len(self.held('圖片'))), (['訓練「油畫」'], '', 1))

    def test_a_backup_does_not_begin_anew_on_another_computer(self):
        self.filled()
        self.back_up()
        before, held = self.names(), self.held()
        self.move_to('two')
        self.restore()
        out = self.back_up(lock='of this computer')
        self.assertEqual([n for n in self.names() if n not in before and not n.startswith(('備份清單', '私人'))], [], out)
        self.assertEqual([n for n in self.held() if n not in held and not n.startswith(('重新安裝清單', '設定'))], [], 'the index told what is locked already')
        self.assertLessEqual(out['files'], 4)


@unittest.skipIf(secret.available(), 'needs Windows')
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
        self.assertEqual((out['waits'], len(self.names('私人')), out['problem']), (0, 14, ''), 'these four, all the others and the index')
        self.assert_nothing_shows()
        self.assertEqual(self.back_up(private=['家人照片'], password=WORD, lock='a')['files'], 0)
        self.assertEqual(self.back_up(private=['家人照片'], password='another one', lock='b')['files'], 15, 'a new password locks all of it again, and there is a new list')
        date, wanted = daily.dates(self.there)[1], [*KINDS, *self.names('私人')]
        inside = daily.inside(self.there, daily.dates(self.there)[0])
        self.assertEqual(sorted(x['name'] for x in inside['private']), sorted(['訓練/家人照片', '畫風/家人照片', '畫風/用家人練的', 'LoRA/家人照片-v1-700.safetensors', '訓練/水彩', '畫風/水彩', '畫風/黑白 100% #1 (新)', 'LoRA/水彩-v1-600.safetensors']), 'this computer knows which is which')
        self.assertEqual([(g['kind'], g['files'], g['locked']) for g in inside['kinds']], [('設定', 1, True), ('歷史紀錄', 1, True), ('參考圖', 1, True), ('圖片', 1, True)], 'the settings have a name, and the list to install is not shown')
        want = [tree(x) for x in (self.home, self.loras, self.out, self.inbox)], {k: v for k, v in tree(self.styles).items() if not k.startswith('.trash')}
        self.move_to('two')
        self.assertEqual({x['name'] for x in daily.inside(self.there, date)['private']}, {''}, 'and another one does not')
        self.assertEqual({x['name'] for x in daily.inside(self.there, date, WORD)['private']}, {x['name'] for x in inside['private']}, 'until it has the password')
        empty = tree(self.base / 'loras'), tree(self.home), self.jobs()
        for wrong in ('', 'wrong'):
            with self.assertRaisesRegex(daily.Trouble, '密碼不對'):
                self.restore(wanted, date, password=wrong)
        self.assertEqual((tree(self.loras), tree(self.home), self.jobs()), empty, 'a wrong password changes nothing')
        back = self.restore(wanted, date, password=WORD)
        self.assertFalse(back['failed'])
        self.assertEqual(auto.state()['private'], ['家人照片', '用家人練的'], 'and they stay private here')
        self.assertEqual(([tree(x) for x in (self.home, self.loras, self.out, self.inbox)], tree(self.styles)), want)
        self.assertEqual(self.jobs(), {'一隻狐狸': 'done'})

    def test_a_style_that_cannot_be_read_is_taken_for_private(self):
        self.fill()
        (self.styles / '用家人練的' / backup.ABOUT).write_text('{"loras": [', 'utf-8')
        out = self.back_up(private=['家人照片'])
        self.assertEqual((out['waits'], self.names('LoRA')), (5, []), 'and nobody can tell which LoRA belong to it, so all of them wait')
        self.assert_nothing_shows()
        self.assertEqual(auto.state()['private'], ['家人照片'], 'that is only for now')
        self.assertFalse(private.Marks({}).private)

    def test_what_was_there_before_the_mark_is_named(self):
        self.fill()
        self.assertEqual(self.back_up(old='all')['exposed'], [])
        (self.there / '家人照片-v1-700.zip').write_bytes(b'')  # From the page of the training, when it was taken into use.
        (self.there / '水彩-v1-600.zip').write_bytes(b'')
        before = tree(self.there)
        marked = ['LoRA/家人照片-v1-700.safetensors', '家人照片-v1-700.zip', '畫風/家人照片', '畫風/用家人練的', '訓練/家人照片']
        self.assertEqual([x.partition(' 2026')[0] for x in self.back_up(private=['家人照片'])['exposed']], marked, 'without a password only what is private')
        out = self.back_up(password=WORD, lock='a')
        self.assertEqual([x.partition(' 2026')[0] for x in out['exposed']], sorted([*marked, 'LoRA/水彩-v1-600.safetensors', '水彩-v1-600.zip', '畫風/水彩', '畫風/黑白 100% #1 (新)', '訓練/水彩', '設定/2026-01-02 030401.zip', '重新安裝清單/2026-01-02 030401.zip']), 'and with one all that is not locked')
        self.assertEqual({k: v for k, v in tree(self.there).items() if k in before}, before, 'and the workbench deletes none of it')
        auto.settle(out, list(daily.ITEMS))
        self.assertIn('12 個檔案沒有加密', auto.view()['warning']['text'])
        self.assertEqual(auto.whole()['exposed'], out['exposed'])
        out = self.back_up(old='same', password=WORD, lock='a')
        self.assertEqual((out['exposed'], out['cleared'] > 9, out['unknown']), (['家人照片-v1-700.zip', '水彩-v1-600.zip'], True, 2), 'these two are no zip, so nobody knows what they are')

    def test_a_private_style_that_is_taken_into_use_is_locked_too(self):
        self.fill()
        auto.remember(folder=str(self.there), private=['家人照片'])
        file = '家人照片-v1-700.safetensors'
        auto.prepare(backup.check({'name': '家人照片', 'text': '畫法', 'lora': file, 'loras': [{'file': file, 'strength': 1}]}, []))
        auto.deliver()
        self.assertEqual((self.names(), auto.waiting()), ([], []))
        now = auto.state()
        self.assertEqual(([*now['owners']], auto.due(now, time.time())), ([file], ['loras']))
        self.back_up(kinds=[daily.WEIGHTS], password=WORD, lock='a')
        self.assertEqual(self.held(), ['LoRA/' + file, 'LoRA/水彩-v1-600.safetensors'])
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
        with mock.patch.object(secret, 'lock', side_effect=OSError('no')):
            (self.home / '家人照片' / 'mum.txt').write_text(SEEN + '，晚上', 'utf-8')
            out = self.back_up(private=['家人照片'], password=WORD, lock=lock)
            self.assertEqual(out['missed'], ['訓練「家人照片」'])
        for text in (heard.getvalue(), json.dumps([auto.view(), auto.whole(), out], ensure_ascii=False), *(data.decode('utf-8', 'replace') for data in tree(self.base / 'backup').values()), *(t.decode('utf-8', 'replace') for t in self.plain_text())):
            self.assertNotIn(WORD, text)
            self.assertNotIn(json.dumps(WORD)[1:-1], text)
        self.assertIs(auto.view()['password'], True)

    def test_a_password_that_this_computer_lost_is_told(self):
        """Windows gives it only to the account that kept it. After a new installation or a password that somebody else reset, nobody gets it."""
        self.filled()
        auto.remember(folder=str(self.there), daily=True, done={'time': 'x', 'moment': time.time(), 'exposed': 0})
        self.assertEqual((auto.view()['lost'], auto.warning(auto.state(), time.time())['id']), (False, 'bare'), 'there was none yet')
        auto.keep_password(WORD)
        self.back_up(password=WORD, lock=auto.state()['lock'])
        held = self.held()
        self.assertEqual((auto.view()['lost'], auto.warning(auto.state(), time.time())), (False, None))
        (daily.PLACE / daily.PASSWORD).write_bytes(b'kept by another account')
        told = auto.view()
        self.assertEqual((told['password'], told['lost']), (False, True))
        self.assertRegex(auto.warning(auto.state(), time.time())['text'], '密碼.*讀不出來.*再輸入一次')
        auto.keep_password(WORD)
        self.assertEqual((auto.view()['lost'], auto.warning(auto.state(), time.time())), (False, None))
        self.back_up(password=WORD, lock=auto.state()['lock'])
        self.assertEqual(self.held(), held, 'the same password, so nothing is locked twice')

    def test_a_computer_that_cannot_lock_keeps_private_things_here(self):
        with mock.patch.object(secret, 'available', lambda: '只有 Windows 能加密。'):
            self.assertIn('只有 Windows', auto.view()['cannot'])
            with self.assertRaisesRegex(ValueError, '只有 Windows'):
                auto.keep_password(WORD)

    def test_another_program_opens_what_was_locked_and_the_other_way_round(self):
        tar = Path(os.environ['SystemRoot'], 'System32/tar.exe')
        if not tar.is_file():
            self.skipTest('this Windows has no tar.exe')

        def run(*command):
            return subprocess.run([str(tar), '--passphrase', WORD, *command], cwd=self.root, capture_output=True)
        for size in (1, 16, 17, 1000, daily.PART - 1, daily.PART + 5, 3 * daily.PART):
            data = os.urandom(size)
            (self.root / secret.INNER).write_bytes(data)
            secret.lock(self.root / secret.INNER, self.root / 'ours.zip', WORD)
            self.assertNotIn(data[:16], (self.root / 'ours.zip').read_bytes() if size > 15 else b'')
            self.assertEqual(run('-xOf', 'ours.zip').stdout, data, size)
            (self.root / 'theirs.zip').unlink(missing_ok=True)
            self.assertEqual(run('-a', '-cf', 'theirs.zip', '--options', 'zip:encryption=aes256,zip:compression=store', secret.INNER).returncode, 0)
            for file in ('ours.zip', 'theirs.zip'):
                self.assertTrue(secret.unlock(self.root / file, self.root / 'back', WORD))
                self.assertEqual((self.root / 'back').read_bytes(), data)
                (self.root / 'back').unlink()
                self.assertFalse(secret.unlock(self.root / file, self.root / 'back', WORD + 'x'))
                self.assertFalse((self.root / 'back').exists())
        damaged = bytearray((self.root / 'ours.zip').read_bytes())
        damaged[500] ^= 1
        (self.root / 'ours.zip').write_bytes(damaged)
        self.assertFalse(secret.unlock(self.root / 'ours.zip', self.root / 'back', WORD))

    def test_no_other_program_sees_the_password(self):
        seen = []
        sys.addaudithook(lambda event, args: seen.append(repr(args)) if event in ('subprocess.Popen', 'os.system', 'os.startfile', 'os.putenv') else None)
        self.fill()
        auto.keep_password(WORD)
        self.assertEqual(self.back_up(private=['家人照片'], password=WORD, lock='a')['waits'], 0)
        self.restore([*KINDS, *self.names('私人')], password=WORD)
        self.assertEqual([x for x in seen if WORD[:8] in x], [])

    def test_a_restore_that_is_cut_off_leaves_nothing_that_counts_as_public(self):
        self.fill()
        self.style('爺爺', '別人給的.safetensors')  # A LoRA whose name tells nothing.
        self.train('只有照片', SEEN)  # Nothing else belongs to this one.
        self.back_up(private=['家人照片', '爺爺', '只有照片'], password=WORD, lock='a')
        wanted, count = [*KINDS, *self.names('私人')], len(self.names('私人'))
        self.assertEqual(count, 17)
        real = os.rename, os.replace
        for place in range(1, count + 3):
            with self.subTest(place):
                self.move_to(f'cut {place}')
                turns = []

                def cut(source, goal, move):
                    move(source, goal)
                    turns.append(goal)
                    if len(turns) == place and self.base in Path(goal).parents:
                        raise KeyboardInterrupt  # The process ends right after something got its place.
                # Only what comes into its place counts, not the settings that are written before.
                quiet = lambda move: lambda a, b: move(a, b) if str(self.base / 'backup') in str(b) else cut(a, b, move)
                with mock.patch.object(os, 'rename', quiet(real[0])), mock.patch.object(os, 'replace', quiet(real[1])), contextlib.suppress(KeyboardInterrupt):
                    self.restore(wanted, sorted(daily.dates(self.there))[0], password=WORD)
                self.assertTrue(turns)
                self.there = self.root / f'cloud {place}'
                if (self.loras / '別人給的.safetensors').exists():
                    self.style('新的', '別人給的.safetensors')  # The person goes on with what did come back.
                self.assertEqual(self.back_up()['problem'], '')
                self.assert_nothing_shows()
                for word in ('別人給的', '只有照片'):
                    self.assertNotIn(word.encode(), b''.join(self.plain_text()))
                self.there = self.root / 'cloud' / 'NoctQ 備份'

    def test_a_mark_counts_from_the_moment_it_is_made(self):
        """The person ticks a name while a backup runs: before it is stored, while it is copied, and when it has no password."""
        self.fill()
        for password in (None,):  # With a password nothing goes out without it, whatever is marked.
            for turn in range(1, 5):
                with self.subTest((password, turn)):
                    self.there = self.root / f'cloud {password and 1} {turn}'
                    auto.remember(private=[], open=[], owners={}, made={})
                    real, turns = daily.carry, []

                    def carry(source, half, tick):
                        turns.append(1)
                        if len(turns) == turn + 2:  # After the settings and the list to install come the styles.
                            auto.remember(**auto.new_settings({'private': {'家人照片': True}}))
                        return real(source, half, tick)
                    with mock.patch.object(daily, 'carry', carry):
                        out = self.back_up(password=password)
                    self.assertEqual(out['problem'], '')
                    if out['exposed']:
                        self.assertGreater(turn, 1, 'only what was there before the mark, and the person is told')
                        for name in out['exposed']:
                            (self.there / name).unlink()
                        for name in self.names('備份清單'):
                            self.assertNotIn('家人照片', json.dumps(daily.list_of(self.there, name[5:-4]), ensure_ascii=False))
                    self.assert_nothing_shows()

    def test_a_mark_that_is_made_while_the_copy_is_prepared(self):
        self.fill()
        real, copied, sent = daily.bundle, daily.carry, []

        def bundle(parts, top, goal):
            real(parts, top, goal)
            if top == '家人照片':
                auto.remember(**auto.new_settings({'private': {'家人照片': True}}))

        def carry(source, half, tick):
            sent.append(source.read_bytes())
            return copied(source, half, tick)
        with mock.patch.multiple(daily, bundle=bundle, carry=carry):
            self.assertEqual(self.back_up()['waits'], 4)
        self.assertFalse([data for data in sent if '家人照片'.encode() in data], 'not even for a moment, under the name of a copy that is not finished')
        self.assertEqual(len(self.names('訓練')), 1)

    def test_another_folder_or_item_ends_a_backup_that_runs(self):
        self.filled()
        real = daily.carry
        for new in ({'folder': str(self.root / 'other')}, {'skip': ['pictures', 'history', 'loras', 'results']}):
            self.there = self.root / f'cloud {len(new)} {[*new][0]}'
            turns = []

            def carry(source, half, tick):
                turns.append(source.name)
                if len(turns) == 1:
                    auto.remember(**auto.new_settings(new))
                return real(source, half, tick)
            with mock.patch.object(daily, 'carry', carry):
                out = self.back_up(password=WORD, lock='a')
            self.assertTrue(out['changed'], new)
            self.assertEqual({n.partition('/')[0] for n in self.held()} & {'圖片', 'LoRA', '歷史紀錄'}, set(), new)
        auto.settle({**out, 'folder': str(self.there)}, list(daily.ITEMS))
        self.assertEqual(auto.due(auto.state(), time.time()), ['styles', 'training', 'settings'], 'it goes on with what is left')
        auto.settle({**out, 'folder': 'elsewhere'}, list(daily.ITEMS))
        self.assertIsNone(auto.state()['wanted'])

    def test_what_belongs_together_is_private_together(self):
        self.train('家人照片')
        self.train('海邊')
        for name, lora in (('甲', '家人照片-v1-700-2.safetensors'), ('乙', '海邊-v1-300.safetensors'), ('丙', '海邊-v1-900.safetensors'), ('丁', '別的.safetensors'), ('戊', '別的-2.safetensors'), ('己', None)):
            self.style(name, lora)
        about = self.styles / '己' / backup.ABOUT
        about.write_text(json.dumps({'name': '己', 'text': 'x', 'made': '2026-01-01T00:00:00.123+00:00'}), 'utf-8')

        def marked(**now):
            auto.remember(**{'private': [], 'open': [], 'owners': {}, 'made': {}, **now})
            return auto.marks()
        self.assertEqual(marked().listed(), [])
        self.assertEqual(marked(private=['家人照片']).listed(), sorted(['家人照片', '甲']), 'a copy with -2 has the same owner')
        self.assertEqual(marked(private=['乙']).listed(), sorted(['乙', '丙', '海邊']), 'the training behind a style, and what else it made')
        self.assertEqual(marked(private=['丁']).listed(), sorted(['丁', '戊']))
        found = marked(private=['乙'], open=['丙'])
        self.assertEqual((found.listed(), found.holds('丙'), found.lora('海邊-v1-900.safetensors')), (sorted(['乙', '海邊']), False, True), 'only the person says that one is not, and that is for this name alone')
        self.assertTrue(private.Marks({'private': ['家人照片']}).holds('家人照片-3'), 'one that comes back beside the first')
        self.assertTrue(private.Marks({'private': ['ABC']}).lora('abc-v2-100-4.SAFETENSORS'))
        # The tie is gone later, and the names stay what they are.
        marked(private=['丁', '己'])
        (self.styles / '丁').rename(self.styles / '.trash-丁')
        about.parent.rename(self.styles / '海邊的回憶')
        (self.home / '海邊').rename(self.home / '旅行')
        found = auto.marks()
        self.assertTrue(found.lora('別的.safetensors') and found.holds('海邊的回憶') and found.holds('戊'))
        self.assertIn('旅行', marked(private=['乙']).listed(), 'a training folder with another name still has its first one inside')
        self.style('庚', '孤兒.safetensors')
        marked(private=['庚'])
        (self.styles / '庚').rename(self.styles / '.trash-庚')
        self.style('辛', '孤兒.safetensors')
        self.assertTrue(auto.marks().holds('辛'), 'the style that told whose LoRA it is has gone')
        # Only names that the person touched change, whatever else came along since the page was read.
        marked(private=['丁', '己'])
        auto.remember(**auto.new_settings({'private': {'戊': False}}))
        found = auto.marks()
        self.assertEqual((found.holds('戊'), found.holds('丁'), found.holds('己'), auto.state()['open']), (False, True, True, ['戊']))
        auto.keep_private(['戊'], {})
        self.assertTrue(auto.marks().holds('戊'), 'it came back from a private backup')

    def test_a_style_in_use_that_is_marked_while_it_is_copied(self):
        self.fill()
        file = '家人照片-v1-700.safetensors'
        auto.remember(folder=str(self.there))
        real = auto.shutil.copyfile

        def copy(a, b):
            real(a, b)
            auto.remember(private=['家人照片'])
        auto.prepare(backup.check({'name': '沒聽過的名字', 'text': '畫法', 'lora': file, 'loras': [{'file': file, 'strength': 1}]}, []))
        with mock.patch.object(auto.shutil, 'copyfile', copy):
            auto.deliver()
        self.assertEqual((tree(self.there), auto.waiting()), ({}, []))
        self.assertTrue(auto.marks().holds('沒聽過的名字'), 'the name it had on the page')

    def test_settings_that_cannot_be_read_stop_everything(self):
        self.fill()
        auto.remember(folder=str(self.there), private=['家人照片'])
        auto.STATE.write_bytes(b'\0' * 100)  # After a power cut.
        with self.assertRaisesRegex(daily.Trouble, '讀不到備份的設定'):
            daily.backup({'folder': str(self.there), 'kinds': KINDS})
        for act in (auto.view, auto.marks, lambda: auto.remember(at='05:00')):
            with self.assertRaisesRegex(OSError, '讀不到備份的設定'):
                act()
        self.assertEqual(tree(self.there), {})


@unittest.skipIf(secret.available(), 'needs Windows')
class Styles(Bench):
    """The styles as the workbench keeps them: folders that change while a backup reads them, under names that a folder cannot have."""
    PASS = {'password': WORD, 'lock': 'a'}
    RED, BLUE, GREEN = (png(picture((64, 48), color)) for color in ((200, 0, 0), (0, 0, 200), (0, 200, 0)))

    def mine(self):
        return {k: v for k, v in tree(self.styles).items() if not k.startswith('.')}

    def test_every_style_comes_back_as_it_was(self):
        for name in ('水彩', '日/夜: 誰?', '日夜 誰', '???', '結尾.', '{厚塗} 人物', '半\ud83d個'):
            looks.save({'name': name, 'text': name + '的\n[主題]\n', 'soft': True, 'cover': self.GREEN, 'pictures': [self.RED, self.BLUE]})
        looks.save({'name': '只有字', 'text': '墨線'})
        kept = looks.listed()['styles']
        looks.save({'name': '水彩', 'version': kept[0]['version'], 'pictures': [self.BLUE]})  # Now its first picture has another number.
        looks.throw_away({'name': '只有字', 'version': kept[-1]['version']})
        want, shown = self.mine(), [(x['name'], x['text'], looks.shots(x['name'])) for x in looks.listed()['styles']]
        self.assertEqual((self.back_up()['problem'], len(self.held('畫風'))), ('', 7))
        self.move_to('two')
        out = self.restore([daily.LOOKS])
        self.assertEqual((out['failed'], tree(self.styles)), (False, want), out['text'])
        self.assertEqual([(x['name'], x['text'], looks.shots(x['name'])) for x in looks.listed()['styles']], shown)
        self.assertNotIn('重新整理', out['text'], 'the menu reads the folders each time it opens')
        self.assertIn('沒有缺少的東西', self.restore([daily.LOOKS])['text'])
        # One that was changed meanwhile stays, and the older one stands beside it, under a name of its own in the menu. Its number is that of its folder.
        looks.save({'name': '日/夜: 誰?', 'text': '改過', 'version': next(x['version'] for x in looks.listed()['styles'] if x['name'] == '日/夜: 誰?')})
        self.restore([daily.LOOKS])
        self.assertEqual({x['name']: x['text'] for x in looks.listed()['styles'] if x['name'].startswith('日/夜')}, {'日/夜: 誰?': '改過', '日/夜: 誰?-3': '日/夜: 誰?的\n[主題]\n'})

    def test_a_style_that_cannot_be_read_for_a_moment_keeps_its_older_copy(self):
        kept = looks.save({'name': '水彩', 'text': 'a', 'cover': self.GREEN, 'pictures': [self.RED]})
        self.train('油畫')
        self.back_up()
        want = self.mine()
        looks.save({'name': '水彩', 'text': 'b', 'version': kept['version']})
        (self.home / '油畫' / training.SETTINGS).write_text('{', 'utf-8')
        real = os.scandir

        def refused(path='.'):
            if str(path).endswith(backup.SHOTS):
                raise PermissionError(13, 'in use')
            return real(path)
        with mock.patch.object(os, 'scandir', refused):
            out = self.back_up()
        self.assertEqual((sorted(out['missed']), len(self.held('畫風'))), (sorted(['畫風「水彩」', '訓練「油畫」']), 1), 'no copy without its pictures')
        told = daily.list_of(self.there, daily.dates(self.there)[0])
        self.assertEqual((told['missing'], [(kind, name) for _, kind, name in daily.names_in(self.there, daily.dates(self.there)[0], WORD) if name]), (2, [('畫風', '水彩'), ('訓練', '油畫')]), 'the newest list still names the older ones')
        self.move_to('two')
        self.assertFalse(self.restore([daily.LOOKS, daily.TRAININGS])['failed'])
        self.assertEqual(tree(self.styles), want)

    def test_a_folder_that_is_no_style_is_left_alone(self):
        looks.save({'name': '家人', 'text': 'a'})
        self.style('水彩', '水彩-v1-600.safetensors')
        (self.styles / '沒有做完' / backup.SHOTS).mkdir(parents=True)  # The workbench ended while it made a new one.
        (self.styles / '沒有做完' / backup.SHOTS / '參考圖-1.png').write_bytes(b'half')
        out = self.back_up(private=['家人'])
        self.assertEqual((out['missed'], len(self.held('畫風')), self.held('LoRA')), ([], 2, ['LoRA/水彩-v1-600.safetensors']), 'and nobody takes it for a private style that cannot be read')
        self.assertEqual(out['exposed'], [])

    def test_a_private_style_that_is_saved_under_another_name(self):
        """另存範本 makes a second one, with the same pictures and maybe other words and no LoRA."""
        looks.save({'name': '家人', 'text': SEEN, 'cover': self.GREEN, 'pictures': [self.RED, self.BLUE]})
        looks.save({'name': '溫柔', 'text': '柔和的光', 'pictures': [self.BLUE]})
        looks.save({'name': '別的', 'text': '柔和的光', 'pictures': [png(picture((65, 48)))]})
        self.train('只有照片')
        looks.save({'name': '像媽媽', 'text': '柔和的光', 'pictures': [base64.b64encode((self.home / '只有照片' / 'mum.png').read_bytes()).decode()]})
        out = self.back_up(private=['家人', '只有照片'], password=None, lock=None)
        self.assertEqual((out['waits'], [name.partition(' ')[0] for name in self.names('畫風')]), (4, ['畫風/別的']))
        self.assertEqual(auto.state()['private'], sorted(['家人', '溫柔', '只有照片', '像媽媽']))
        # The person says that this one is not.
        auto.remember(**auto.new_settings({'private': {'溫柔': False}}))
        self.back_up(password=None, lock=None)
        self.assertEqual([name.partition(' ')[0] for name in self.names('畫風')], ['畫風/別的', '畫風/溫柔'])

    def test_the_settings_show_the_name_that_the_menu_shows(self):
        looks.save({'name': '???', 'text': 'a'})
        looks.save({'name': '水彩', 'text': 'a'})
        self.assertEqual([(x['name'], x['called']) for x in auto.whole()['names']], [('style', '???'), ('水彩', '水彩')])


@unittest.skipIf(secret.available(), 'needs Windows')
class Videos(Bench):
    PASS = {'password': WORD, 'lock': 'a', 'kinds': [daily.VIDEOS]}

    def film(self, name, state='done', picture=True):
        folder = self.base / 'videos' / name
        folder.mkdir(parents=True)
        (folder / 'about.json').write_text(json.dumps({'id': name, 'state': state, 'words': SEEN, 'picture': picture}, ensure_ascii=False), 'utf-8')
        (folder / 'video.mp4').write_bytes(b'private movie')
        if picture:
            (folder / 'first.png').write_bytes(b'private picture')
        return folder

    def test_only_finished_videos_go_and_only_with_a_password(self):
        film = self.film('my-film')
        (film / 'about.new').write_bytes(b'not done')
        self.film('text-only', picture=False)
        for state in ('writing', 'written', 'line', 'drawing', 'failed', 'stopped'):
            self.film(state, state)
        (self.film('broken') / 'about.json').write_text('{')
        (self.film('incomplete') / 'video.mp4').unlink()
        self.assertEqual(self.back_up(password='', lock=None)['waits'], 0)
        self.assertEqual(self.names(), [daily.README])
        self.assertEqual(self.back_up(kinds=[daily.PICTURES])['files'], 0)
        self.assertEqual(self.back_up()['missed'], [])
        members = ['影片/my-film/' + name for name in daily.VIDEO_FILES] + ['影片/text-only/about.json', '影片/text-only/video.mp4']
        self.assertEqual(self.held(), sorted(members))
        date = daily.dates(self.there)[0]
        self.assertTrue(daily.needs_password(self.there, date, [daily.VIDEOS]))
        group, = daily.inside(self.there, date)['kinds']
        self.assertEqual((group['kind'], group['files'], group['names'], group['locked']), ('影片', 2, [], True))
        public = json.dumps(daily.list_of(self.there, date), ensure_ascii=False).encode()
        for word in ('my-film', 'text-only', SEEN, 'private movie', 'private picture', *daily.VIDEO_FILES):
            self.assertNotIn(word.encode(), public)
            for data in tree(self.there).values():
                self.assertNotIn(word.encode(), data)
        self.move_to('empty')
        with self.assertRaisesRegex(daily.Trouble, '密碼不對'):
            self.restore(password='another')
        self.assertFalse((self.base / 'videos').exists())
        self.assertIn('影片 2 支', self.restore()['text'])
        self.assertEqual(sorted(tree(self.base / 'videos')), sorted(path.split('/', 1)[1] for path in members))
        self.assertEqual(self.back_up()['files'], 2, 'its own list and index. What is in the encrypted index is not stored again on a new computer')
        self.assertEqual(self.back_up()['files'], 0)

    def test_an_edit_reuses_the_movie_and_each_date_recovers_its_own_files(self):
        film = self.film('a')
        original = tree(film)
        self.back_up()
        first, = daily.dates(self.there)
        os.utime(film / 'video.mp4', (1.6e9, 1.6e9))
        self.assertEqual(self.back_up()['files'], 0)
        (film / 'about.json').write_text(json.dumps({'id': 'a', 'state': 'done', 'words': 'new', 'picture': False}))
        (film / 'first.png').unlink()
        changed = tree(film)
        self.assertEqual(self.back_up()['problem'], '')
        last, _ = daily.dates(self.there)
        self.assertEqual(self.held(), ['影片/a/about.json', '影片/a/about.json', '影片/a/first.png', '影片/a/video.mp4'])
        self.assertEqual(daily.inside(self.there, last)['kinds'][0]['files'], 1)
        shutil.rmtree(film)
        self.assertFalse(self.restore(date=first)['failed'])
        self.assertEqual(tree(film), original)
        with mock.patch.object(daily, 'opened', wraps=daily.opened) as opened:
            self.assertFalse(self.restore(date=last)['failed'])
            self.assertEqual(opened.call_count, 1, 'only the index needs to be copied')
        self.assertEqual(tree(film), original, 'even an older local copy stays as it is')
        plan = daily.removal(self.there, {'date': first})
        self.assertEqual(plan['files'], 2, 'only the old list and index')
        daily.removal(self.there, {'date': first, 'confirm': plan['confirm']})
        shutil.rmtree(film)
        self.assertFalse(self.restore(date=last)['failed'])
        self.assertEqual(tree(film), changed)
        index = daily.list_of(self.there, last)['index']['at']
        (self.there / index).unlink()
        shutil.rmtree(film)
        self.assertFalse(self.restore(date=last)['failed'])
        self.assertEqual(tree(film), changed, 'the parts still work without the index')

    def test_changing_the_password_makes_an_independent_copy(self):
        film = self.film('movie')
        self.back_up()
        (film / 'about.json').write_text(json.dumps({'id': 'movie', 'state': 'done', 'words': 'changed', 'picture': True}))
        self.back_up()
        want = tree(film)
        self.back_up(password='new', lock='b')
        new, old, _ = daily.dates(self.there)
        entry, = daily.list_of(self.there, new)['files']
        self.assertNotIn('more', entry)
        self.assertEqual(len(locked_in(self.there / entry['at'], 'new')), 3)
        shutil.rmtree(film)
        with self.assertRaisesRegex(daily.Trouble, '密碼不對'):
            self.restore(date=new)
        self.assertFalse(self.restore(date=old)['failed'])
        self.assertEqual(tree(film), want)
        shutil.rmtree(film)
        self.assertFalse(self.restore(date=new, password='new')['failed'])
        self.assertEqual(tree(film), want)

    def test_inventory_and_removal_count_videos_without_their_names(self):
        film = self.film('private-name')
        self.back_up()
        self.film('second')
        self.back_up()
        dates = daily.dates(self.there)
        at = daily.list_of(self.there, dates[-1])['files'][0]['at']
        found = daily.inventory(self.there)
        rows = [row for group in found['folders'] for row in group['rows']]
        self.assertEqual((found['files'], found['bytes']), (len(rows), sum(row['bytes'] for row in rows)))
        self.assertEqual([row['name'] for row in rows if row['at'] == at], ['影片 1 支'])
        self.assertNotIn('private-name', str(rows))
        shutil.rmtree(film)
        plan = daily.removal(self.there, {'files': [at]})
        self.assertEqual((plan['files'], plan['dates'], plan['gone']), (1, dates, ['影片 1 支']))
        daily.removal(self.there, {'files': [at], 'confirm': plan['confirm']})
        self.assertEqual(daily.inside(self.there, dates[0])['gone'], ['影片 1 支'])
        self.move_to('new')
        self.assertIn('影片 1 支', self.restore()['text'])
        self.assertEqual([p.name for p in (self.base / 'videos').iterdir()], ['second'])

    def test_the_movie_is_streamed_in_both_directions(self):
        film = self.film('big')
        movie = film / 'video.mp4'
        movie.write_bytes(b'abcdefgh' * (daily.PART // 2 + 1))
        sha, read = daily.fingerprint(movie), daily.pieces_of
        counts = []

        def watch(file):
            if str(file.name).endswith('video.mp4'):
                counts.append(0)
                for data in read(file):
                    self.assertLessEqual(len(data), daily.PART)
                    counts[-1] += 1
                    yield data
            else:
                yield from read(file)
        with mock.patch.object(daily, 'pieces_of', watch):
            self.assertEqual(self.back_up()['problem'], '')
            shutil.rmtree(film)
            self.assertFalse(self.restore()['failed'])
        self.assertEqual((counts, daily.fingerprint(movie)), ([5, 5], sha))

    def test_a_stopped_restore_leaves_no_half_video(self):
        film = self.film('a')
        want = tree(film)
        self.back_up()
        shutil.rmtree(film)
        stop, read = threading.Event(), daily.pieces_of

        def interrupt(file):
            if str(file.name).endswith('video.mp4'):
                stop.set()
            yield from read(file)
        with mock.patch.object(daily, 'pieces_of', interrupt):
            out = daily.restore({'folder': str(self.there), 'date': daily.dates(self.there)[0], 'wanted': ['影片'], 'password': WORD}, stop=stop)
        self.assertIn('已停止', out['text'])
        self.assertFalse(film.exists())
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(tree(film), want)


@unittest.skipIf(secret.available(), 'needs Windows')
class Locked(Bench):
    """The history, the reference pictures and the finished pictures: never without a password, whatever is marked."""
    PASS = {'password': WORD, 'lock': 'a'}

    def picture(self, n):
        return self.out / f'NoctQ_Wide_{n:032x}_00001_.png'

    def test_deleting_a_package_distinguishes_known_and_unknown_contents(self):
        for n in (1, 2):
            self.job(n, str(n))
        self.back_up(kinds=[daily.PICTURES])
        date = daily.dates(self.there)[0]
        at = daily.list_of(self.there, date)['files'][0]['at']

        def label():
            return next(row['name'] for group in daily.inventory(self.there)['folders'] for row in group['rows'] if row['at'] == at)
        self.assertEqual(label(), '畫好的圖 2 張')
        self.picture(1).unlink()
        plan = daily.removal(self.there, {'files': [at]})
        self.assertTrue(plan['gone'], 'one of the two pictures has no original')
        daily.removal(self.there, {'files': [at], 'confirm': plan['confirm']})
        self.assertFalse(daily.needs_password(self.there, date, [daily.PICTURES]))
        self.assertFalse(self.restore(password='')['failed'])
        self.back_up(kinds=[daily.PICTURES])
        self.assertEqual(self.held('圖片'), [f'圖片/{self.picture(2).name}'])
        at = daily.list_of(self.there, daily.dates(self.there)[0])['files'][0]['at']
        self.move_to('two')
        self.assertEqual(label(), '加密的內容')

    def test_removing_the_index_keeps_the_package_and_a_new_backup_rebuilds_the_index(self):
        self.job(1, '1')
        self.back_up(kinds=[daily.PICTURES])
        date = daily.dates(self.there)[0]
        at = daily.list_of(self.there, date)['index']['at']
        plan = daily.removal(self.there, {'files': [at]})
        self.assertEqual(plan['dates'], [date])
        daily.removal(self.there, {'files': [at], 'confirm': plan['confirm']})
        self.assertIn('加密的目錄', daily.inside(self.there, date)['gone'])
        self.picture(1).unlink()
        out = self.restore()
        self.assertFalse(out['failed'])
        self.assertIn('加密的目錄讀不到', out['text'])
        self.assertEqual(self.picture(1).read_bytes(), b'picture 1')
        self.assertEqual(self.back_up(kinds=[daily.PICTURES])['files'], 2, 'a new index and list')
        self.assertEqual(daily.inside(self.there, daily.dates(self.there)[0])['gone'], [])

    def everything(self):
        return tree(self.out), tree(self.inbox), self.jobs()

    def packs(self, before=()):
        """[names] of every package of pictures that was not there before."""
        inside = [[*locked_in(self.there / file)] for file in self.names('私人') if file not in before]
        return [names for names in inside if names[0].startswith('圖片/')]

    def test_nothing_of_them_can_be_read_in_the_folder(self):
        self.filled()
        self.job(2, SEEN)
        (self.inbox / 'board-媽媽.png').write_bytes(b'face of mum')
        self.assertEqual(self.back_up()['problem'], '')
        for name in self.names('私人'):
            self.assertRegex(name, r'^私人/[0-9a-f]{32}\.zip$')
        for name, data in tree(self.there).items():
            texts = [name.encode(), data]
            if name.endswith('.zip'):
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    texts += [part for info in z.infolist() for part in (info.filename.encode(), b'' if info.flag_bits & 1 else z.read(info))]
            for word in (SEEN, SEEN[:4], '一隻狐狸', 'NoctQ_Wide', 'board-', '媽媽', 'picture 1', 'reference', 'face of mum'):
                for text in texts:
                    self.assertNotIn(word.encode(), text, name)
                    self.assertNotIn(json.dumps(word)[1:-1].encode(), text, name)
        told = daily.inside(self.there, daily.dates(self.there)[0])
        self.assertEqual([(g['kind'], g['files'], g['names']) for g in told['kinds'] if g.get('locked')], [('設定', 1, []), ('歷史紀錄', 1, []), ('參考圖', 2, []), ('圖片', 2, [])])

    def test_without_a_password_they_stay_here_and_the_rest_goes(self):
        self.filled()
        out = self.back_up(password=None, lock=None)
        self.assertEqual((out['problem'], out['missed'], out['waits']), ('', [], 0))
        self.assertEqual({name.partition('/')[0] for name in self.names()}, {'讀我.txt', '備份清單', '設定', '重新安裝清單', '畫風', '訓練', 'LoRA'})
        self.assertEqual(self.back_up(password=None, lock=None)['files'], 0)
        before = tree(self.there)
        self.back_up(old='all')
        self.assertEqual({k: v for k, v in tree(self.there).items() if k in before}, before)
        self.assertEqual({name.partition('/')[0] for name in self.held()}, {'歷史紀錄', '參考圖', '圖片', '設定', '重新安裝清單', '畫風', '訓練', 'LoRA'}, 'and come along as soon as there is one')

    def test_a_picture_is_locked_only_once(self):
        self.filled()
        self.job(2, '2')
        self.back_up()
        seen = tree(self.there)
        for day in range(3, 6):
            self.job(day, str(day))
            for file in self.out.iterdir():
                os.utime(file, (1.6e9 + day, 1.6e9 + day))  # Another time, but the same picture.
            older = self.names('私人')
            self.back_up()
            now = tree(self.there)
            self.assertEqual({k: now[k] for k in seen}, seen, 'nothing in the folder is changed or gone')
            self.assertEqual(self.packs(older), [[f'圖片/{self.picture(day).name}']], 'a package of the new one alone')
            seen = now
        self.assertEqual(self.back_up()['files'], 0)
        self.assertEqual(len(self.held('圖片')), 5)
        self.picture(1).write_bytes(b'drawn over')
        self.back_up()
        self.assertEqual(self.held('圖片').count(f'圖片/{self.picture(1).name}'), 2, 'the older one stays')
        (self.there / next(file for file in self.names('私人') if f'圖片/{self.picture(4).name}' in locked_in(self.there / file))).unlink()
        self.back_up()
        self.assertEqual(self.held('圖片').count(f'圖片/{self.picture(4).name}'), 1, 'somebody deleted its package, so it is locked again')

    def test_large_packages_are_split_and_all_of_them_come_back(self):
        self.filled()
        for n in range(2, 12):
            self.job(n, str(n))
        with mock.patch.object(daily, 'PACK', 30):
            self.back_up()
        packs = [*map(len, self.packs())]
        self.assertEqual((sum(packs), max(packs), len(packs)), (11, 3, 4))
        self.job(12, '12')
        self.back_up()
        want = self.everything()
        self.move_to('two')
        out = self.restore()
        self.assertFalse(out['failed'], out)
        self.assertEqual(self.everything(), want)
        self.assertIn('圖片 12 個', out['text'])

    def table(self, *writes, look=lambda c: None):
        """Write (id, n, body or None, key) as a page does, and read something."""
        with contextlib.closing(sqlite3.connect(self.db)) as c, c:
            c.row_factory = sqlite3.Row
            shared.prepare(c)
            for id, n, body, key in writes:
                shared.take(c, 'turn' if key == 'talk' else 'draft', id, 'phone', n, 0, body, key)
            return look(c)

    def words(self):
        return self.table(look=lambda c: {row['id']: json.loads(row['body']) if row['body'] else row['how'] for row in c.execute("SELECT * FROM shared WHERE kind<>'store'")})

    def test_drafts_and_conversations(self):
        self.enterContext(mock.patch.object(shared, 'FOLDER', self.root / 'note'))  # Only the workbench writes there.
        photos, folder = {'a' * 64 + '.png': b'one photo', 'b' * 64 + '.jpg': b'two photos', 'c' * 64 + '.webp': b'three photos'}, self.base / 'shared'
        self.filled()
        folder.mkdir()
        for name, data in {**photos, shared.NOTE: b'x', '.half.tmp': b'y'}.items():
            (folder / name).write_bytes(data)
        self.table(('draft', 1, {'prompt': SEEN, 'pictures': [*photos]}, 'new'), ('sent later', 1, {'prompt': '會送出'}, 'new'), ('turn', 1, {'question': SEEN + '？'}, 'talk'))
        # Nothing of them goes out without a password.
        out = self.back_up(password=None, lock=None)
        self.assertEqual((out['problem'], [name for name in self.names() if name.startswith(('私人', daily.SHARED))]), ('', []))
        self.assertEqual(self.back_up()['missed'], [])
        self.assertEqual(self.held(daily.SHARED), sorted(f'{daily.SHARED}/{name}' for name in photos), 'and no half')
        for name, data in tree(self.there).items():
            self.assertFalse([word for word in (*photos, *photos.values(), SEEN) if (word if isinstance(word, bytes) else word.encode()) in name.encode() + data], name)
        self.assertIn((daily.SHARED, 3), [(g['kind'], g['files']) for g in daily.inside(self.there, daily.dates(self.there)[0])['kinds']])
        self.assertEqual(daily.exposed(self.there, private.Marks(auto.state())), [])
        # Meanwhile one is sent, one is changed, and one photo and the conversation are lost.
        self.table(('sent later', 2, None, 'new'), ('draft', 2, {'prompt': '現在的'}, 'new'))
        self.table(look=lambda c: c.execute("DELETE FROM shared WHERE kind='turn'"))
        (folder / ('b' * 64 + '.jpg')).unlink()
        want = daily.ITEMS['history']
        text = self.restore(want)
        self.assertEqual(text, {'text': '補回了草稿和對話的圖 1 個、對話 1 段。', 'failed': False})
        self.assertEqual(self.words(), {'draft': {'prompt': '現在的'}, 'sent later': 'cleared', 'turn': {'question': SEEN + '？'}})
        # On a new computer, whose workbench has made its own table, and on one whose release had none.
        for place in ('two', 'three'):
            self.move_to(place)
            if place == 'two':
                self.table(('own', 1, {'prompt': '新電腦上的'}, 'new'))
            out = self.restore()
            self.assertEqual((out['failed'], '沒送出的草稿 2 句、對話 1 段' in out['text']), (False, True), out['text'])
            self.assertEqual({name: data for name, data in tree(self.base / 'shared').items()}, photos)
            self.assertEqual({id: words.get('prompt') for id, words in self.words().items() if id != 'turn'}, {'draft': SEEN, 'sent later': '會送出', **({'own': '新電腦上的'} if place == 'two' else {})})
            self.assertEqual(self.table(look=lambda c: c.execute("SELECT COUNT(*) FROM shared WHERE kind='store'").fetchone()[0]), 1, 'the table has the name of this computer')
            self.assertIn('沒有缺少的東西', self.restore(want)['text'])

    def test_a_backup_from_before_there_were_drafts(self):
        self.enterContext(mock.patch.object(shared, 'FOLDER', self.root / 'note'))
        self.filled()
        self.back_up()
        self.move_to('two')
        self.table(('draft', 1, {'prompt': 'x'}, 'new'))
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((self.words(), self.jobs()), ({'draft': {'prompt': 'x'}}, {'一隻狐狸': 'done'}))

    def test_a_date_brings_back_what_was_there_then(self):
        self.filled()
        for n in (2, 3):
            self.job(n, str(n))
        self.back_up()
        first = self.everything()
        self.picture(2).unlink()  # Deleted for good. It shares its package with the others.
        self.picture(3).write_bytes(b'drawn over')
        self.back_up()
        second = self.everything()
        for date, want in zip(reversed(daily.dates(self.there)), (first, second)):
            self.move_to('of ' + date)
            self.assertFalse(self.restore(date=date)['failed'])
            self.assertEqual(self.everything(), want)

    def test_a_new_password_and_the_older_packages(self):
        self.filled()
        self.back_up()
        first = self.everything()
        self.job(2, '2')
        before = tree(self.there)
        self.back_up(password='the second one', lock='b')
        self.assertEqual({k: v for k, v in tree(self.there).items() if k in before}, before)
        second, (new, old) = self.everything(), daily.dates(self.there)
        self.move_to('two')
        empty = self.everything()
        for date, wrong in ((new, WORD), (old, 'the second one'), (new, 'neither'), (old, '')):
            with self.assertRaisesRegex(daily.Trouble, '^密碼不對，沒有還原任何東西。換過密碼的話，舊的備份要用那時候的密碼。$'):
                self.restore(date=date, password=wrong)
        self.assertEqual((self.everything(), tree(self.home), tree(self.styles)), (empty, {}, {}))
        self.assertFalse(self.restore(date=old)['failed'])
        self.assertEqual(self.everything(), first)
        self.assertFalse(self.restore(date=new, password='the second one')['failed'])
        self.assertEqual(self.everything(), second)
        for what in (['圖片'], ['設定'], self.asked(['訓練/水彩'], new)):
            self.assertTrue(daily.needs_password(self.there, new, what), what)

    def test_a_new_password_that_was_cut_off(self):
        """The newest list names only what the new password opens."""
        self.filled()
        for n in range(2, 5):
            self.job(n, str(n))
        self.back_up()
        stop, real = threading.Event(), daily.carry

        def carry(source, half, tick):
            if source.name == 'locked.zip' and f'圖片/{self.picture(3).name}' in locked_in(source, 'the second one'):
                stop.set()
            return real(source, half, tick)
        self.enterContext(mock.patch.object(daily, 'PACK', 1))
        with mock.patch.object(daily, 'carry', carry):
            self.assertTrue(self.back_up(stop, password='the second one', lock='b')['stopped'])
        self.assertEqual(daily.list_of(self.there, daily.dates(self.there)[0])['missing'], 2)
        self.back_up(password='the second one', lock='b')
        want = self.everything()
        self.move_to('two')
        self.assertFalse(self.restore(password='the second one')['failed'])
        self.assertEqual(self.everything(), want)

    def test_a_restore_that_was_cut_off_goes_on(self):
        self.filled()
        for n in range(2, 9):
            self.job(n, str(n))
        with mock.patch.object(daily, 'PACK', 30):
            self.back_up()
        want, real = self.everything(), daily.Return.file
        self.move_to('two')
        for end in (Exception('the process is gone'), 'stop'):
            stop, turns = threading.Event(), []

            def file(back, *args):
                turns.append(1)
                if len(turns) == 6:
                    if end == 'stop':
                        stop.set()
                    else:
                        raise end
                return real(back, *args)
            with mock.patch.object(daily.Return, 'file', file), contextlib.suppress(Exception):
                self.assertIn('已停止', daily.restore({'folder': str(self.there), 'date': daily.dates(self.there)[0], 'wanted': KINDS, 'password': WORD}, stop=stop)['text'])
            self.assertLess(0, len(tree(self.out)))
            self.assertLess(len(tree(self.out)), 8)
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(self.everything(), want, 'all of them, and none of them twice')
        self.assertFalse((daily.PLACE / daily.WORK).exists(), 'no opened picture is left behind')

    def test_a_package_that_is_damaged_or_gone_is_told(self):
        self.filled()
        self.job(2, '2')
        with mock.patch.object(daily, 'PACK', 1):
            self.back_up()
        find = lambda name: next(self.there / file for file in self.names('私人') if name in locked_in(self.there / file))
        index, damaged = find(daily.INDEX), find('參考圖/board-1.png')  # Before one of them cannot be opened any more. Their names are random, and so is their order.
        find(f'圖片/{self.picture(1).name}').unlink()
        damaged.write_bytes(damaged.read_bytes()[:-60] + b'x' * 60)
        self.move_to('two')
        out = self.restore()
        self.assertTrue(out['failed'])
        self.assertIn('有 2 個沒有還原', out['text'])
        self.assertEqual(([*tree(self.out)], tree(self.inbox), self.jobs()), ([self.picture(2).name], {}, {'一隻狐狸': 'done', '2': 'done'}))
        # Without the index, nobody can tell which pictures were deleted later. So all of them come.
        index.unlink()
        self.move_to('three')
        out = self.restore(['圖片'])
        self.assertIn('加密的目錄讀不到', out['text'])
        self.assertEqual([*tree(self.out)], [self.picture(2).name])

    def test_a_list_that_names_files_outside_of_the_folder(self):
        self.filled()
        self.back_up()
        good, held = daily.dates(self.there)[0], self.held()
        told, want = daily.list_of(self.there, good), self.everything()
        index, single = told['index']['at'], next(e['at'] for e in told['files'] if e.get('kind') == '歷史紀錄')
        pack, (lora, *_) = next(e['at'] for e in told['files'] if e.get('kind') == '圖片'), self.inside_of('LoRA')
        (self.root / 'outside').mkdir()
        opened = []
        sys.addaudithook(lambda event, args: opened.append(str(args[0])) if event in ('open', 'os.scandir', 'os.listdir') and args else None)
        for n, lead in enumerate(('../../outside/', '私人/../../../outside/', str(self.root / 'outside') + os.sep, '..\\..\\outside\\', '\\\\host.invalid\\share\\', '//host.invalid/share/')):
            with self.subTest(lead):
                # The files out there are real ones with the right password, so only their place can be the reason.
                bad = json.loads(json.dumps(told))
                for entry in (bad['index'], *bad['files']):
                    name = entry['at'].rpartition('/')[2]
                    if entry['at'] in (index, single, pack, lora):
                        shutil.copyfile(self.there / entry['at'], self.root / 'outside' / name)
                        entry['at'] = lead + name
                date = f'2026-01-03 00000{n}'  # The newest of them, so it is looked at first.
                with zipfile.ZipFile(self.there / '備份清單' / f'{date}.zip', 'w') as z:
                    z.writestr('備份清單.json', json.dumps(bad))
                self.move_to(f'bad {n}')
                opened.clear()
                out = self.restore(date=date)
                self.assertIn('有 4 個沒有還原：清單上的位置不在備份的資料夾裡', out['text'], 'these three and the index')
                self.assertEqual((tree(self.out), tree(self.loras), self.jobs(), len(tree(self.inbox))), ({}, {}, {}, 1), 'the rest comes back')
                self.assertEqual(daily.dates(self.there)[0], date)
                self.assertTrue(daily.inside(self.there, date)['kinds'])
                self.assertFalse(self.restore(date=good)['failed'], 'and so does all of a backup that is whole')
                self.assertEqual(self.everything(), want)
                (daily.PLACE / daily.BOOK).unlink(missing_ok=True)
                self.assertEqual(self.back_up()['problem'], '')
                self.assertEqual([name for name in self.held() if not name.startswith('設定')], [name for name in held if not name.startswith('設定')], 'the older index was found behind it')
                self.assertEqual([path for path in opened if 'outside' in path or 'host.invalid' in path], [])
                for path in self.names('備份清單'):
                    if path != f'備份清單/{good}.zip':
                        (self.there / path).unlink()

    def test_what_an_older_version_left_there_without_a_password(self):
        self.filled()
        date, files = '2026-01-01 040000', []
        for kind, name, data in (('圖片', self.picture(1).name, self.picture(1).read_bytes()), ('參考圖', 'board-1.png', b'reference')):
            (self.there / kind).mkdir(parents=True)
            (self.there / kind / name).write_bytes(data)
            (self.there / kind / 'desktop.ini').write_bytes(b'')  # A cloud drive puts it there.
            files.append({'kind': kind, 'name': name, 'at': f'{kind}/{name}', 'size': len(data), 'sha256': daily.hashlib.sha256(data).hexdigest(), 'made': 1.6e9})
        for folder in ('歷史紀錄', '備份清單'):
            (self.there / folder).mkdir()
        daily.snapshot(self.there / '歷史紀錄' / f'{date}.zip')
        files.append({'kind': '歷史紀錄', 'name': '', 'at': f'歷史紀錄/{date}.zip', 'size': 1, 'sha256': daily.fingerprint(self.there / '歷史紀錄' / f'{date}.zip')})
        with zipfile.ZipFile(self.there / '備份清單' / f'{date}.zip', 'w') as z:
            z.writestr('備份清單.json', json.dumps({'missing': 0, 'files': files}))
        (self.there / '讀我.txt').write_text('舊版的說明', 'utf-8')
        before, bare = tree(self.there), sorted(['參考圖/board-1.png', f'圖片/{self.picture(1).name}', f'歷史紀錄/{date}.zip'])
        self.assertEqual(self.back_up(password=None, lock=None, old='all', kinds=[*daily.LOCKED])['exposed'], bare)
        out = self.back_up()
        self.assertEqual((out['exposed'], auto.whole()['exposed']), (bare, bare), 'nothing is marked, and still they are named')
        self.assertEqual({k: v for k, v in tree(self.there).items() if k in before}, before, 'the workbench deletes none of it, and changes none of it')
        self.assertIn('AES-256', (self.there / '讀我-2.txt').read_text('utf-8-sig'))
        self.assertEqual(len([n for n in self.held() if n.startswith(('圖片', '參考圖', '歷史紀錄'))]), 3, 'all of them are there with a password now')
        auto.settle(out, list(daily.ITEMS))
        self.assertIn('3 個檔案沒有加密', auto.view()['warning']['text'])
        self.assertNotIn('board-1', auto.STATE.read_text('utf-8'))
        auto.remember(done={**auto.state()['done'], 'exposed': bare})
        self.assertIn('3 個檔案沒有加密', auto.view()['warning']['text'], 'as an older version kept it')
        want = self.everything()
        self.move_to('two')
        self.assertFalse(self.restore(date=date, password='')['failed'], 'the older backup still opens')
        self.assertEqual(self.everything(), want)


@unittest.skipIf(secret.available(), 'needs Windows')
class Clearing(Bench):
    """What the workbench takes away by itself, and above all what it never does."""
    PASS = {'password': WORD, 'lock': 'a'}
    OPEN = {'password': None, 'lock': None}

    def picture(self, n):
        return self.out / f'NoctQ_Wide_{n:032x}_00001_.png'

    def lesson(self, words, name='水彩'):
        (self.home / name / 'mum.txt').write_text(words, 'utf-8')

    def purge(self, n):
        """A picture is deleted for good on the computer, with its words."""
        self.picture(n).unlink()
        with contextlib.closing(sqlite3.connect(self.db)) as c, c:
            c.execute('DELETE FROM jobs WHERE id=?', (f'{n:032x}',))

    def told(self, out):
        return tuple(out[key] for key in ('cleared', 'unknown'))

    # ---------- a new password ----------
    def test_what_was_unlocked_goes_once_it_lies_there_locked(self):
        self.filled()
        self.back_up(**self.OPEN)
        self.lesson('第二天')
        self.back_up(**self.OPEN)
        old, first = tree(self.there), daily.dates(self.there)[-1]
        self.assertEqual(len([name for name in old if name.startswith('訓練')]), 2)
        out = self.back_up()
        self.assertEqual((out['problem'], out['unknown'], out['missed']), ('', 0, []))
        left = [name for name in self.names() if not name.startswith(('私人', '備份清單', '讀我'))]
        self.assertEqual(left, [f'訓練/水彩 {first}.zip'], 'only the older training is nowhere else')
        self.assertEqual(out['exposed'], left)
        went = {name: data for name, data in old.items() if name not in self.names()}
        self.assertEqual((out['cleared'], out['freed']), (len(went), sum(map(len, went.values()))))
        self.assertEqual(len(daily.dates(self.there)), 2, 'the list of the second day names nothing any more that the others do not')
        # The older day says what happened, and still brings back what only it has.
        inside = daily.inside(self.there, first)
        self.assertEqual((inside['gone'], inside['missing'], inside['cleared']), ([], 0, 5))
        want = tree(self.home), tree(self.loras), {k: v for k, v in tree(self.styles).items() if not k.startswith('.')}
        self.assertIn('有 4 個已經清掉，因為別的日期有同樣的或較新的。請從 2026-01-02 03:04:03 那次還原。', self.restore(date=first, password='')['text'], 'the list to install is never restored')
        self.move_to('two')
        self.assertFalse(self.restore(date=first, password='')['failed'])
        self.assertEqual((self.home / '水彩' / 'mum.txt').read_text('utf-8'), '一位少女')
        self.move_to('three')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((tree(self.home), tree(self.loras), tree(self.styles)), want)
        self.assertEqual((auto.state()['private'], auto.state()['owners']), ([], {}), 'and nothing is private only because it was locked')
        self.assertEqual(self.told(self.back_up(old='same')), (0, 0))

    def test_only_the_newest_version_stays(self):
        self.filled()
        self.back_up(**self.OPEN)
        for day in range(2):
            self.lesson(f'第 {day} 天')
            self.job(5 + day, str(day))
            self.back_up(old='same')
        self.assertEqual((len(self.held('訓練')), len(self.held('歷史紀錄')), len(daily.dates(self.there))), (2, 2, 3))
        out = self.back_up(old='newest')
        self.assertEqual((out['files'], out['unknown'], out['exposed']), (0, 0, []))
        self.assertEqual((len(self.held('訓練')), len(self.held('歷史紀錄')), len(self.held('圖片')), len(daily.dates(self.there))), (1, 1, 3, 1))
        self.assertEqual(self.names(), sorted([daily.README, f'備份清單/{daily.dates(self.there)[0]}.zip', *self.names('私人')]))
        self.assertEqual(self.told(self.back_up()), (0, 0), 'once is enough')
        want = tree(self.home), tree(self.out), self.jobs()
        self.move_to('two')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((tree(self.home), tree(self.out), self.jobs()), want)

    def test_every_version_can_stay_and_an_unknown_choice_deletes_nothing(self):
        self.filled()
        self.back_up(**self.OPEN)
        for choice in ('all', 'of a newer version'):
            self.lesson(choice)
            before = tree(self.there)
            out = self.back_up(old=choice)
            self.assertEqual((self.told(out), {k: v for k, v in tree(self.there).items() if k in before}), ((0, 0), before))
        self.assertTrue(out['exposed'])

    def test_without_a_password_the_newest_is_kept_too(self):
        self.filled()
        self.back_up(**self.OPEN)
        self.lesson('第二天')
        self.assertEqual(self.told(self.back_up(**self.OPEN)), (0, 0), 'no file is there twice')
        self.assertEqual(len(daily.dates(self.there)), 2)
        out = self.back_up(**self.OPEN, old='newest')
        self.assertEqual((self.told(out), len(self.names('訓練')), len(daily.dates(self.there))), ((2, 0), 1, 1))
        want = tree(self.home)
        self.move_to('two')
        self.assertFalse(self.restore(password='')['failed'])
        self.assertEqual(tree(self.home), want)

    def test_what_another_password_locks_stays_and_is_counted(self):
        self.filled()
        self.back_up()
        old, older = self.names('私人'), daily.dates(self.there)[0]
        want = tree(self.home), tree(self.loras), tree(self.out), self.jobs()
        for choice, unknown in (('same', len(old)), ('newest', len(old))):
            out = self.back_up(password='the second one', lock='b', old=choice)
            self.assertEqual((self.told(out), out['problem']), ((0, unknown), ''))
            self.assertLessEqual({*old}, {*self.names('私人')})
        self.assertEqual(self.back_up(password='the second one', lock='b')['unknown'], len(old), 'also when nothing is different')
        self.move_to('two')
        self.assertFalse(self.restore(date=older)['failed'])
        self.assertEqual((tree(self.home), tree(self.loras), tree(self.out), self.jobs()), want)
        # The first password once more: what it locked is known again, and what the second one locked is not.
        self.move_to('three')
        self.assertFalse(self.restore(date=older)['failed'])
        out = self.back_up(lock='c', old='newest')
        self.assertGreater(out['unknown'], 5)
        self.assertEqual(self.held_by(WORD, '圖片'), 1)

    def held_by(self, password, kind):
        return sum(secret.fits(self.there / file, password) and any(name.startswith(kind) for name in locked_in(self.there / file, password)) for file in self.names('私人'))

    # ---------- what only the backup has ----------
    def test_a_picture_that_was_deleted_can_still_be_restored(self):
        self.filled()
        for n in (2, 3):
            self.job(n, f'句子 {n}')
        self.back_up(old='newest')  # The three pictures share a package.
        want = {self.picture(n).name: self.picture(n).read_bytes() for n in (1, 2, 3)}
        self.purge(2)
        self.job(4, '句子 4')
        self.assertEqual(self.back_up()['problem'], '')
        self.job(5, '句子 5')
        self.lesson('第三天')
        self.back_up()
        new, old = daily.dates(self.there)
        self.assertEqual((len(self.held('圖片')), len(self.held('訓練'))), (5, 1))
        self.assertEqual(len(self.held('歷史紀錄')), 2, 'the words of the deleted picture are only in the older one')
        names = {name for *_, name in daily.names_in(self.there, new, WORD)}
        self.assertNotIn(self.picture(2).name, names)
        self.move_to('two')
        out = self.restore(['圖片', '歷史紀錄'], old)
        self.assertFalse(out['failed'], out)
        self.assertEqual((tree(self.out), self.jobs()['句子 2']), (want, 'done'))
        self.move_to('three')
        self.assertFalse(self.restore()['failed'])
        self.assertNotIn(self.picture(2).name, tree(self.out), 'the newest day does not bring it back')

    def test_a_package_with_one_picture_that_is_nowhere_else(self):
        """The index of a day names only what was there that day, so a package can hold more than any list says."""
        for n in (1, 2):
            self.job(n, str(n))
        kinds = [daily.PICTURES]
        self.back_up(kinds=kinds)
        pack, = self.inside_of('圖片')
        # The book is lost and the package is made once more, without the second picture.
        self.purge(2)
        (daily.PLACE / daily.BOOK).unlink()
        with mock.patch.object(daily.Shelf, 'locked_before', return_value={}):
            self.back_up(kinds=kinds, old='newest')
        self.assertIn(pack, self.names(), 'the second picture is only in here')
        self.assertEqual(len(daily.dates(self.there)), 2)
        # Nobody names the second one any more. The package itself still tells.
        (self.there / f'備份清單/{daily.dates(self.there)[1]}.zip').unlink()
        entries = json.loads((daily.PLACE / daily.BOOK).read_text('utf-8'))
        entries['entries']['圖片/old'] = {**entries['entries'][f'圖片/{self.picture(1).name}'], 'at': pack, 'size': (self.there / pack).stat().st_size, 'name': self.picture(1).name}
        (daily.PLACE / daily.BOOK).write_text(json.dumps(entries), 'utf-8')
        out = self.back_up(kinds=kinds)
        self.assertEqual((pack in self.names(), out['unknown']), (True, 1))
        # With only pictures that lie elsewhere too, it goes.
        self.job(2, '2')
        self.assertFalse(self.restore()['failed'])
        entries['entries']['圖片/older'] = {**entries['entries']['圖片/old'], 'name': self.picture(2).name, 'same': daily.fingerprint(self.picture(2))}
        kept = json.loads((daily.PLACE / daily.BOOK).read_text('utf-8'))
        kept['entries'] |= {key: entries['entries'][key] for key in ('圖片/old', '圖片/older')}
        (daily.PLACE / daily.BOOK).write_text(json.dumps(kept), 'utf-8')
        out = self.back_up(kinds=kinds)
        self.assertNotIn(pack, self.names())
        self.assertEqual({name for name in self.held('圖片')}, {f'圖片/{self.picture(n).name}' for n in (1, 2)})

    def test_what_the_person_deleted_or_no_longer_backs_up_stays(self):
        self.filled()
        self.train('油畫')
        self.style('沙灘', '沙灘-v1-100.safetensors')
        self.back_up(old='newest')
        shutil.rmtree(self.home / '油畫')
        shutil.rmtree(self.styles / '沙灘')
        (self.loras / '沙灘-v1-100.safetensors').unlink()
        self.lesson('第二天')
        rest = [kind for kind in KINDS if kind not in (daily.PICTURES, daily.HISTORY)]
        for _ in range(2):
            self.back_up(kinds=rest)
        new, old = daily.dates(self.there)
        self.assertEqual({name.partition(' 2026')[0] for name in self.held('訓練')}, {'訓練/水彩', '訓練/油畫'})
        self.assertEqual((len(self.held('圖片')), len(self.held('歷史紀錄')), len(self.held('LoRA'))), (1, 1, 2))
        self.move_to('two')
        out = self.restore(['訓練/油畫', '畫風/沙灘', '圖片', 'LoRA'], old)
        self.assertFalse(out['failed'], out)
        self.assertEqual(([p.name for p in self.home.iterdir()], [p.name for p in self.styles.iterdir()], len(tree(self.out)), len(tree(self.loras))), (['油畫'], ['沙灘'], 1, 2))

    def test_a_lora_with_the_same_name_and_other_content_is_another_one(self):
        self.style('水彩', 'blue.safetensors')
        older = (self.loras / 'blue.safetensors').read_bytes()
        self.back_up(**self.OPEN)
        self.back_up(old='newest')
        self.assertEqual((self.names('LoRA'), len(self.held('LoRA'))), ([], 1))
        (self.loras / 'blue.safetensors').write_bytes(b'trained once more')
        self.back_up(old='newest')
        self.assertEqual(len(self.held('LoRA')), 2)
        self.move_to('two')
        self.assertFalse(self.restore(['LoRA'], daily.dates(self.there)[-1])['failed'])
        self.assertEqual(tree(self.loras), {'blue.safetensors': older})
        # The same for one that lies there unlocked.
        self.move_to('three')
        self.there = self.root / 'other cloud'
        self.style('水彩', 'blue.safetensors')
        self.back_up(**self.OPEN)
        (self.loras / 'blue.safetensors').write_bytes(b'trained once more')
        out = self.back_up(old='newest')
        self.assertEqual((self.names('LoRA'), out['exposed'], out['unknown']), (['LoRA/blue.safetensors'], ['LoRA/blue.safetensors'], 0))

    def test_an_empty_history_never_takes_the_place_of_a_full_one(self):
        """The disk of the computer broke, and the new one makes a backup before anybody restored anything."""
        self.filled()
        self.job(2, '二')
        self.back_up(old='newest')
        want, old = self.jobs(), daily.dates(self.there)[0]
        self.move_to('two')
        self.job(9, '新電腦的第一張')
        self.train('水彩', '別的')
        self.assertEqual(self.back_up(old='newest')['problem'], '')
        self.assertEqual(len(self.held('歷史紀錄')), 2)
        self.assertFalse(self.restore([daily.HISTORY], old)['failed'])
        self.assertEqual(self.jobs(), {**want, '新電腦的第一張': 'done'})
        self.assertEqual(self.back_up()['problem'], '')
        self.assertEqual(len(self.held('歷史紀錄')), 2, 'the history of today has them all, but the last backup of the other computer stays whole')
        # Nobody can read the history right now, so nobody knows.
        self.job(10, 'x')
        with mock.patch.object(daily.Told, 'history', return_value=None):
            self.back_up(old='newest')
        self.assertEqual(len(self.held('歷史紀錄')), 3)

    def test_another_computer_uses_a_lora_that_was_not_in_use(self):
        """What this one knows comes from the list alone, without the times of its own files."""
        (self.loras / 'blue.safetensors').write_bytes(b'weights')
        self.back_up(**self.OPEN)
        self.move_to('two')
        self.style('水彩', 'blue.safetensors')
        (self.loras / 'blue.safetensors').write_bytes(b'weights')
        out = self.back_up(**self.OPEN)
        self.assertEqual((out['problem'], out['missed']), ('', []))
        self.back_up(**self.OPEN, old='newest')
        self.move_to('three')
        self.assertFalse(self.restore(password='')['failed'])
        self.assertEqual(tree(self.loras), {'blue.safetensors': b'weights'})

    def test_an_empty_history_when_no_picture_tells(self):
        """The same for a person who does not back up the pictures."""
        self.filled()
        for n in range(2, 40):
            self.job(n, f'{n} ' + os.urandom(300).hex())
        kinds = [kind for kind in KINDS if kind != daily.PICTURES]
        for words in ('two', 'three'):
            self.lesson(words)
            self.back_up(kinds=kinds, old='all')
        self.job(40, '40')
        self.back_up(kinds=kinds, old='newest')
        want = self.jobs()
        self.assertEqual(len(self.held('歷史紀錄')), 1, 'the same history with one more is enough')
        self.move_to('two')
        self.job(99, '新電腦的第一張')
        for words in (1, 2):
            self.job(99 + words, str(words))
            self.back_up(kinds=kinds, old='newest')
        self.assertEqual(len(self.held('歷史紀錄')), 2, 'the full one, and the newest of the new computer')
        self.assertFalse(self.restore([daily.HISTORY], daily.dates(self.there)[-1])['failed'])
        self.assertLessEqual({*want}, {*self.jobs()})
        self.back_up(kinds=kinds)
        self.assertEqual(len(self.held('歷史紀錄')), 2, 'they are all in one now, but the last backup of the other computer stays whole')

    def test_the_words_of_a_video_are_replaced_and_its_movie_is_not(self):
        folder = self.base / 'videos' / 'a'
        folder.mkdir(parents=True)

        def write(words, picture=True):
            (folder / 'about.json').write_text(json.dumps({'id': 'a', 'state': 'done', 'words': words, 'picture': picture}), 'utf-8')
        write('one')
        (folder / 'video.mp4').write_bytes(b'movie')
        (folder / 'first.png').write_bytes(b'picture')
        kinds = [daily.VIDEOS]
        self.back_up(kinds=kinds)
        for words in ('two', 'three'):
            write(words)
            self.back_up(kinds=kinds, old='newest')
        self.assertEqual(self.held(), ['影片/a/about.json', '影片/a/about.json', '影片/a/first.png', '影片/a/video.mp4'], 'the first words share a package with the movie')
        self.assertEqual(len(daily.dates(self.there)), 1)
        want = tree(folder)
        shutil.rmtree(folder)
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(tree(folder), want)
        # Another movie under the same name stays beside the first one, with a list that finds it.
        (folder / 'video.mp4').write_bytes(b'another')
        self.back_up(kinds=kinds)
        self.assertEqual(len(daily.dates(self.there)), 2)
        shutil.rmtree(folder)
        self.assertFalse(self.restore(date=daily.dates(self.there)[1])['failed'])
        self.assertEqual((folder / 'video.mp4').read_bytes(), b'movie')

    # ---------- nothing goes when something is not right ----------
    def test_a_backup_that_did_not_end_well_clears_nothing(self):
        self.filled()
        real, ends = daily.carry, {'stopped': lambda: stop.set(), 'changed': lambda: auto.remember(folder='elsewhere'), 'problem': lambda: (_ for _ in ()).throw(OSError(errno.ENOSPC, 'full'))}
        for key, end in ends.items():
            with self.subTest(key):
                self.there = self.root / key
                self.back_up(**self.OPEN, old='same')
                before, stop, turns = tree(self.there), threading.Event(), []

                def carry(source, half, tick):
                    turns.append(1)
                    if len(turns) == 6:
                        end()
                    return real(source, half, tick)
                with mock.patch.object(daily, 'carry', carry):
                    out = self.back_up(stop, old='newest')
                self.assertTrue(out[key])
                self.assertEqual((self.told(out), {k: v for k, v in tree(self.there).items() if k in before}), ((0, 0), before))
                out = self.back_up()
                self.assertGreaterEqual(out['cleared'], 7, 'the next one does, with the list')
                self.assertEqual((out['exposed'], len(daily.dates(self.there))), ([], 1))

    def test_a_choice_that_is_made_meanwhile_counts(self):
        self.filled()
        self.back_up(**self.OPEN)
        before, real = tree(self.there), daily.Broom.judge
        for news in ({'old': 'all'}, {'lock': 'another'}):
            def judge(broom):
                real(broom)
                auto.remember(**news)
            with mock.patch.object(daily.Broom, 'judge', judge):
                out = self.back_up(old='newest')
            self.assertEqual((out['cleared'], out['problem'], {k: v for k, v in tree(self.there).items() if k in before}), (0, '', before), news)

    def test_a_disk_that_goes_away_in_the_middle(self):
        self.filled()
        self.back_up(**self.OPEN)
        self.job(2, '二')
        self.lesson('第二天')
        self.back_up(old='all')
        self.lesson('第三天')
        first, second = sorted(daily.dates(self.there))
        real, seen = Path.unlink, []
        count = None
        for turn in range(1, 40):
            away, copy = self.root / 'away', self.root / f'copy {turn}'
            shutil.copytree(self.there, copy)
            shutil.copytree(daily.PLACE, self.root / f'place {turn}')
            turns = []

            def unlink(path, missing_ok=False):
                if self.there in (path, *path.parents) or str(self.there) in str(path):
                    if not path.name.endswith('.part'):
                        turns.append(path)
                        if len(turns) == turn:
                            self.there.rename(away)
                return real(path, missing_ok=missing_ok)
            with mock.patch.object(Path, 'unlink', unlink):
                out = self.back_up(old='newest')
            self.assertEqual(out['problem'], '')
            if not away.exists():
                count = turn
                break
            self.assertEqual(out['cleared'], turn - 1)
            shutil.rmtree(self.there, ignore_errors=True)
            away.rename(self.there)
            # Every list that is left still brings back all that it says it has.
            for date in daily.dates(self.there):
                inside = daily.inside(self.there, date, WORD)
                self.assertEqual((inside['gone'], inside['missing']), ([], 0), (turn, date))
            here = self.base
            self.move_to(f'after {turn}')
            self.assertFalse(self.restore()['failed'])
            self.assertEqual((self.home / '水彩' / 'mum.txt').read_text('utf-8'), '第三天')
            self.assertEqual(len(tree(self.out)), 2)
            self.stay_at(here)
            seen.append(turn)
            if turn % 2:  # The next one goes on where this one ended, or from the beginning.
                shutil.rmtree(self.there)
                shutil.copytree(copy, self.there)
                shutil.rmtree(daily.PLACE)
                shutil.copytree(self.root / f'place {turn}', daily.PLACE)
        self.assertGreater(len(seen), 5)
        self.assertEqual((len(daily.dates(self.there)), self.back_up()['cleared'], count is not None), (1, 0, True))

    def stay_at(self, base):
        """Back to a workbench that is there already."""
        paths = dict(HOME=base / 'style-training', LORAS=base / 'loras')
        self.base, self.home, self.loras, self.styles, self.out, self.inbox, self.db = base, paths['HOME'], paths['LORAS'], base / 'styles', base / 'out', base / 'references', base / 'board-history.sqlite3'
        for module in (training, backup):
            self.enterContext(mock.patch.multiple(module, **paths))
        self.enterContext(mock.patch.multiple(private, HOME=self.home, STYLES=self.styles))
        self.source = base / 'noctq.local.json'
        daily.CONFIG.data_dir, daily.CONFIG.source = base, self.source
        self.enterContext(mock.patch.multiple(daily, HOME=self.home, LORAS=self.loras, STYLES=self.styles, DB=self.db, PLACE=base / 'backup', OUT=self.out, INBOX=self.inbox,
                                              FILES={daily.WEIGHTS: self.loras, daily.OTHERS: self.loras, daily.REFERENCES: self.inbox, daily.SHARED: base / 'shared', daily.PICTURES: self.out}))
        self.enterContext(mock.patch.multiple(auto, HOME=self.home, PLACE=base / 'backup', STATE=base / 'backup' / 'settings.json'))

    def test_the_other_copy_has_to_be_whole(self):
        self.filled()
        self.back_up(**self.OPEN)
        self.back_up(old='all')
        lora, = self.inside_of('LoRA')
        real = daily.Broom.read

        def read(broom):
            """The copy that would be left was cut short right after it was stored."""
            (self.there / lora).write_bytes((self.there / lora).read_bytes()[:-9])
            broom.shelf.there[lora] -= 9
            real(broom)
        with mock.patch.object(daily.Broom, 'read', read):
            out = self.back_up(old='newest')
        self.assertEqual(out['cleared'], 5)
        self.assertEqual(self.names('LoRA'), ['LoRA/水彩-v1-600.safetensors'])

    def test_a_file_that_changed_since_it_was_judged_stays(self):
        self.filled()
        self.back_up(**self.OPEN)
        file, real = self.there / 'LoRA/水彩-v1-600.safetensors', daily.Broom.sweep

        def sweep(broom):
            file.write_bytes(b'from another computer')
            real(broom)
        lists = len(daily.dates(self.there))
        with mock.patch.object(daily.Broom, 'sweep', sweep):
            self.back_up(old='newest')
        self.assertEqual((file.read_bytes(), len(daily.dates(self.there))), (b'from another computer', lists + 1), 'and with it every list')
        out = self.back_up()
        self.assertEqual((file.is_file(), out['unknown'], out['damaged']), (True, 0, 1), 'it does not hold what a list says, and the person is told that')

    def test_files_that_the_workbench_did_not_put_there_and_lists_that_nobody_can_read(self):
        self.filled()
        self.back_up(**self.OPEN)
        mine = {'筆記.txt': b'mine', '訓練/筆記.txt': b'mine', '圖片/假期/海.png': b'mine', '別的資料夾/x.zip': b'mine', '畫風/我的.zip': b'no zip', 'LoRA/來路不明.safetensors': b'x', '備份清單/2020-01-01 000000.zip': b'broken'}
        with io.BytesIO() as box:  # A style of the same name that the person exported and put there by hand.
            with zipfile.ZipFile(box, 'w') as z:
                z.writestr('水彩/畫風.json', '{}')
            mine['畫風/從別人那裡拿的.zip'] = box.getvalue()
        for name, data in mine.items():
            (self.there / name).parent.mkdir(parents=True, exist_ok=True)
            (self.there / name).write_bytes(data)
        out = self.back_up(old='newest')
        self.assertEqual({name: tree(self.there).get(name) for name in mine}, mine)
        self.assertEqual(out['unknown'], 4, 'the styles, the LoRA and the list')
        self.assertGreater(out['cleared'], 5)

    def test_dated_files_whose_list_is_gone(self):
        self.filled()
        self.back_up(**self.OPEN)
        for name in self.names('備份清單'):
            (self.there / name).unlink()
        (daily.PLACE / daily.BOOK).unlink()
        (self.there / '歷史紀錄').mkdir()
        daily.snapshot(self.there / '歷史紀錄' / '2026-01-01 040000.zip')
        self.job(2, '二')
        out = self.back_up(old='newest')
        self.assertEqual(out['cleared'], 0, 'they may belong to a backup of another workbench that is still on its way')
        self.age()
        out = self.back_up()
        self.assertEqual(self.names()[:2], ['LoRA/水彩-v1-600.safetensors', f'備份清單/{daily.dates(self.there)[0]}.zip'], 'nobody reads a whole LoRA only to know what it is')
        self.assertEqual((out['exposed'], out['unknown']), (['LoRA/水彩-v1-600.safetensors'], 1), 'the small ones tell it themselves')

    def test_an_index_that_a_power_cut_left_without_its_list(self):
        self.filled()
        self.back_up(old='newest')
        shelf_put = daily.Shelf.put

        def put(shelf, copy, at, *more):
            if at.startswith('備份清單/'):
                raise KeyboardInterrupt
            return shelf_put(shelf, copy, at, *more)
        self.job(2, '二')
        with mock.patch.object(daily.Shelf, 'put', put), contextlib.suppress(KeyboardInterrupt):
            self.back_up()
        stray = [name for name in self.names('私人') if [*locked_in(self.there / name)] == [daily.INDEX]]
        self.assertEqual(len(stray), 2)
        out = self.back_up()
        self.assertEqual((out['cleared'], out['unknown'], len(daily.dates(self.there))), (3, 0, 1), 'the older history, its list and its index')
        self.age()
        self.assertEqual(self.back_up()['cleared'], 1)
        self.assertEqual(len([name for name in self.names('私人') if [*locked_in(self.there / name)] == [daily.INDEX]]), 1)

    def age(self):
        """Three days later."""
        for path in self.there.rglob('*'):
            if path.is_file():
                os.utime(path, (time.time() - 3 * 86400,) * 2)

    # ---------- the copies of styles that were taken into use ----------
    def use(self, name, text=None):
        """The copy that goes out at once, without a password as it is."""
        auto.remember(folder=str(self.there), lock=None)
        (daily.PLACE / daily.PASSWORD).unlink(missing_ok=True)
        about = json.loads((self.styles / name / backup.ABOUT).read_text('utf-8'))
        auto.prepare(backup.check({**about, 'text': text or about['text']}, []))
        auto.deliver()

    def test_a_copy_from_when_a_style_was_taken_into_use(self):
        file = '水彩-v1-600.safetensors'
        self.filled()
        about = self.home / '水彩' / training.RECIPES / '水彩-v1.json'
        about.write_text(json.dumps({'畫風': '水彩', '圖片': [1], '寫描述': {'描述模型': 'x', '描述方向': 'y'}}), 'utf-8')
        self.use('水彩')
        self.use('水彩', '以前的畫法')
        self.assertEqual(self.names(), ['水彩-v1-600-2.zip', '水彩-v1-600.zip'])
        old, new = '水彩-v1-600-2.zip', '水彩-v1-600.zip'
        out = self.back_up()
        self.assertEqual((old in self.names(), new in self.names(), out['unknown'], out['exposed']), (True, False, 0, [old]), 'the same words, the same LoRA and the same recipe')
        # The LoRA in it is another one now.
        kept = (self.loras / file).read_bytes()
        (self.loras / file).write_bytes(kept[::-1])
        self.assertIn(old, (self.back_up(old='newest'), self.names())[1])
        (self.loras / file).write_bytes(kept)
        self.back_up()
        self.assertNotIn(old, self.names(), 'a newer version of the style and the same LoRA are there')
        # A style that is gone from the computer is in this copy alone.
        self.style('沙灘', '沙灘-v1-100.safetensors')
        self.use('沙灘')
        shutil.rmtree(self.styles / '沙灘')
        self.assertEqual((self.back_up()['unknown'], '沙灘-v1-100.zip' in self.names()), (0, True))
        (self.loras / '沙灘-v1-100.safetensors').unlink()
        plan = daily.removal(self.there, {'files': ['沙灘-v1-100.zip']})
        self.assertEqual(plan['gone'], ['沙灘-v1-100.zip'])

    def test_with_a_password_no_copy_goes_out_unlocked(self):
        self.filled()
        file = '水彩-v1-600.safetensors'
        self.use('水彩')
        self.assertEqual(self.names(), ['水彩-v1-600.zip'])
        (self.there / '水彩-v1-600.zip').unlink()
        auto.keep_password(WORD)
        lock = auto.state()['lock']
        for every, items in ((False, ['styles', 'loras']), (True, [item for item in daily.ITEMS if item != 'videos'])):
            auto.remember(daily=every, wanted=None)
            asked = auto.state()['asked']
            auto.prepare(backup.check(json.loads((self.styles / '水彩' / backup.ABOUT).read_text('utf-8')), []))
            auto.deliver()
            now = auto.state()
            self.assertEqual((self.names(), auto.waiting(), now['wanted'], auto.due(now, time.time())), ([], [], items, items))
            self.assertNotEqual(now['asked'], asked)
        self.assertEqual(now['private'], [], 'and it is not marked because of that')
        # A small one among full ones: the newest list goes on with what the others said.
        full = self.back_up(password=WORD, lock=lock, old='newest')
        self.style('沙灘', '沙灘-v1-100.safetensors')
        self.job(2, '二')
        kinds, others = [daily.LOOKS, daily.WEIGHTS], [kind for kind in KINDS if kind not in (daily.LOOKS, daily.WEIGHTS)]
        self.assertEqual(self.back_up(password=WORD, lock=lock, kinds=kinds, others=others)['problem'], '')
        inside = daily.inside(self.there, daily.dates(self.there)[0])
        self.assertEqual(([g['kind'] for g in inside['kinds']], inside['missing'], len(daily.dates(self.there))), (['設定', '歷史紀錄', '參考圖', '圖片'], 0, 1))
        self.assertIn('畫風/沙灘', [x['name'] for x in inside['private']])
        self.assertIn('訓練/水彩', [x['name'] for x in inside['private']])
        self.assertEqual(self.back_up(password=WORD, lock=lock, kinds=kinds, others=others)['files'], 0)
        self.train('家人')
        self.back_up(password=WORD, lock=lock)
        self.assertEqual(self.back_up(password=WORD, lock=lock, kinds=kinds, others=others, private=['家人'])['files'], 2, 'a mark counts for what it takes over too')
        want = tree(self.home), tree(self.loras), full['problem']
        self.move_to('two')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((tree(self.home), tree(self.loras), len(tree(self.out)), auto.state()['private']), (*want[:2], 2, ['家人']))

    def test_a_small_backup_after_a_new_password_says_what_it_lacks(self):
        self.filled()
        self.back_up()
        kinds, others = [daily.LOOKS, daily.WEIGHTS], [kind for kind in KINDS if kind not in (daily.LOOKS, daily.WEIGHTS)]
        old = daily.dates(self.there)[0]
        self.assertEqual(self.back_up(password='the second one', lock='b', kinds=kinds, others=others, old='newest')['cleared'], 0)
        new = daily.dates(self.there)[0]
        self.assertEqual([daily.inside(self.there, date)['missing'] for date in (old, new)], [0, 5], 'the settings, the list to install, the history and two pictures are only in the older one')
        self.back_up(password='the second one', lock='b')
        self.assertEqual(daily.inside(self.there, daily.dates(self.there)[0])['missing'], 0)

    def test_a_small_backup_without_the_password_makes_no_list(self):
        self.filled()
        self.back_up(**self.OPEN)
        before = tree(self.there)
        kinds, others = [daily.LOOKS, daily.WEIGHTS], [kind for kind in KINDS if kind not in (daily.LOOKS, daily.WEIGHTS)]
        self.assertEqual(self.back_up(password=None, lock='a', kinds=kinds, others=others, old='newest')['files'], 0)
        self.assertEqual(tree(self.there), before, 'the newest list still names the styles')

    def test_what_waited_for_the_password_begins_with_it(self):
        done = {'problem': '', 'folder': str(self.there), 'exposed': [], **dict.fromkeys(('files', 'bytes', 'used', 'waits', 'missed', 'busy'), 0), **daily.NOTHING}
        auto.keep_password(WORD)
        auto.remember(folder=str(self.there), daily=True, done={'time': 'then', 'moment': 5}, wanted=['styles', 'loras'])
        kept = daily.PLACE / daily.PASSWORD
        kept.write_bytes(b'kept by another account')
        auto.settle(done, ['styles', 'loras'])
        auto.settle(done, list(daily.ITEMS))
        now = auto.state()
        self.assertEqual((now['done']['time'], now['wanted'], auto.due(now, time.time())), ('then', ['styles', 'loras'], None), 'nothing was backed up, and it is not tried all the time')
        auto.keep_password(WORD)
        self.assertEqual(auto.due(auto.state(), time.time() + 1), ['styles', 'loras'])
        auto.remember(wanted=None)
        self.assertIn('history', auto.due(auto.state(), time.time() + 1), 'the daily one too')

    def test_a_small_backup_is_no_daily_one(self):
        done = {'problem': '', 'folder': '', 'exposed': [], **dict.fromkeys(('files', 'bytes', 'used', 'waits', 'missed', 'busy'), 0), 'cleared': 3, 'freed': 9, 'unknown': 1}
        auto.remember(folder=str(self.there), daily=True, wanted=['styles', 'loras'], asked='x', tried=5)
        auto.settle({**done, 'asked': 'x'}, ['styles', 'loras'])
        self.assertEqual([auto.state()[key] for key in ('wanted', 'done', 'tried')], [None, None, 5])
        auto.remember(wanted=['styles', 'loras'], asked='y')  # Another style was taken into use while that one ran.
        auto.settle({**done, 'asked': 'x'}, ['styles', 'loras'])
        self.assertEqual(auto.state()['wanted'], ['styles', 'loras'])
        auto.settle({**done, 'asked': 'y'}, [item for item in daily.ITEMS if item != 'videos'])
        self.assertEqual((auto.state()['wanted'], {key: auto.state()['done'][key] for key in daily.NOTHING}), (None, {'cleared': 3, 'freed': 9, 'unknown': 1}))
        auto.remember(skip=[item for item in daily.ITEMS if item not in ('styles', 'loras')], tried=5)
        auto.settle({**done, 'asked': 'y'}, ['styles', 'loras'])
        self.assertGreater(auto.state()['tried'], 5, 'all that the person chose is a whole one')

    # ---------- what is private ----------
    def test_only_what_was_marked_is_private_after_a_restore(self):
        self.filled()
        self.style('家人', '家人-v1-100.safetensors')
        self.back_up(private=['家人'])
        self.move_to('two')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((auto.state()['private'], [*auto.state()['owners']]), (['家人'], ['家人-v1-100.safetensors']))
        # A mark that is made later goes into a new list, though no file is new. So does one that is taken away.
        self.assertEqual(self.back_up()['problem'], '')
        for private_now, files in ((['家人', '水彩'], 2), (['家人', '水彩'], 0), ([], 2)):
            self.assertEqual(self.back_up(private=private_now, owners={})['files'], files)
            where = self.base
            self.move_to(f'with {len(private_now)} {files}')
            self.assertFalse(self.restore()['failed'])
            self.assertEqual(auto.state()['private'], private_now)
            self.stay_at(where)
        # Without the index nobody knows, so all of them are.
        (self.there / daily.list_of(self.there, daily.dates(self.there)[0])['index']['at']).unlink()
        self.move_to('three')
        self.assertFalse(self.restore()['failed'])
        self.assertLessEqual({'家人', '水彩'}, {*auto.state()['private']})

    def test_without_the_password_that_was_set_nothing_new_goes_out(self):
        self.filled()
        self.back_up()
        before = tree(self.there)
        self.lesson('第二天')
        self.train('油畫')
        out = self.back_up(password='', lock='a', old='newest')
        self.assertEqual((tree(self.there), self.told(out), out['problem'], out['waits']), (before, (0, 0), '', 0))
        self.assertGreater(self.back_up()['files'], 2)

    def test_a_list_to_install_from_another_version_is_skipped(self):
        """One whose line does not say what it is."""
        self.filled()
        self.back_up()
        date = daily.dates(self.there)[0]
        told = daily.list_of(self.there, date)
        for e in told['files']:
            if e.get('kind') in (daily.MODELS, daily.SETTINGS):
                del e['kind'], e['files']
        with zipfile.ZipFile(self.there / f'備份清單/{date}.zip', 'w') as z:
            z.writestr('備份清單.json', json.dumps(told))
        self.move_to('two')
        out = self.restore()
        self.assertFalse(out['failed'], out)
        self.assertNotIn(daily.MODELS, out['text'])
        self.assertIn('設定 1 份', out['text'])

    # ---------- all of it ----------
    def test_delete_all_of_it(self):
        self.filled()
        self.back_up(**self.OPEN)
        self.job(2, '二')
        self.back_up(old='all')
        self.purge(2)
        self.back_up()
        extra = {'筆記.txt': b'mine', '圖片/海/a.png': b'mine'}
        for name, data in extra.items():
            (self.there / name).parent.mkdir(parents=True, exist_ok=True)
            (self.there / name).write_bytes(data)
        before = tree(self.there)
        for bad in ({'all': False}, {'all': True, 'files': []}, {'all': True, 'date': daily.dates(self.there)[0]}):
            with self.assertRaises(ValueError):
                daily.removal(self.there, bad)
        plan = daily.removal(self.there, {'all': True}, WORD)
        self.assertEqual(tree(self.there), before)
        known = {k: v for k, v in before.items() if k not in extra and k != daily.README}
        self.assertEqual((plan['files'], plan['bytes'], plan['dates'], plan['gone'], plan['unknown']), (len(known), sum(map(len, known.values())), daily.dates(self.there), ['歷史紀錄 1 筆', '畫好的圖 1 張'], 0))
        # A computer that did not make them can tell too, with the password. Without it, it says how many nobody can look into.
        here = self.base
        self.move_to('two')
        self.assertEqual(daily.removal(self.there, {'all': True})['unknown'], len(self.names('私人')) - 2)
        plan2 = daily.removal(self.there, {'all': True}, WORD)
        self.assertEqual(plan2['unknown'], 0)
        self.assertGreater(len(plan2['gone']), len(plan['gone']))
        self.stay_at(here)
        with self.assertRaises(daily.Trouble):
            daily.removal(self.there, {'all': True, 'confirm': 'no'}, WORD)
        # Another program holds one of the files. What is left can still be restored, and the caller knows that some are gone.
        whole, real, turns = self.root / 'whole', Path.unlink, []
        shutil.copytree(self.there, whole)

        def unlink(path, missing_ok=False):
            turns.append(path)
            if len(turns) == fails:
                raise PermissionError(13, 'in use')
            return real(path, missing_ok=missing_ok)
        for fails, kind in ((1, PermissionError), (4, daily.Halfway)):
            with mock.patch.object(Path, 'unlink', unlink), self.assertRaises(kind) as told:
                daily.removal(self.there, {'all': True, 'confirm': plan['confirm']}, WORD)
            self.assertEqual((len(tree(whole)) - len(tree(self.there)), len(daily.dates(self.there))), (fails - 1, len(plan['dates'])))
            turns.clear()
        self.assertIn('刪掉 3 個檔案之後停下來了', daily.reason(told.exception))
        plan = daily.removal(self.there, {'all': True}, WORD)
        daily.removal(self.there, {'all': True, 'confirm': plan['confirm']}, WORD)
        self.assertEqual(tree(self.there), {**extra, daily.README: before[daily.README]})
        out = self.back_up()
        self.assertEqual((out['problem'], out['missed'], out['exposed'], out['unknown'], len(self.held('圖片'))), ('', [], [], 0, 1))
        want = tree(self.home), tree(self.loras), tree(self.out), self.jobs()
        self.move_to('three')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((tree(self.home), tree(self.loras), tree(self.out), self.jobs()), want)

    # ---------- several workbenches, clouds and clocks ----------
    def back(self, *kinds):
        """What all dates of this folder bring back together: {the words of the trainings}, {the settings}, {the sentences}, {the pictures}."""
        words, laid, said, drawn, here, self.looks = set(), set(), set(), set(), self.base, getattr(self, 'looks', 0) + 1
        for n, date in enumerate(daily.dates(self.there)):
            self.move_to(f'look {self.looks} {n}')
            self.restore(kinds or KINDS, date, password=self.PASS['password'])
            words |= {path.read_text('utf-8') for path in self.home.glob('*/mum.txt')}
            laid |= {json.loads(path.read_text('utf-8'))['label'] for path in self.base.glob('noctq.local.備份*.json')}
            said |= {*self.jobs()}
            drawn |= {*tree(self.out).values()}
        self.stay_at(here)
        return types.SimpleNamespace(words=words, laid=laid, said=said, drawn=drawn)

    def forget(self):
        """The history is empty again, such as after a new installation beside the pictures that stayed."""
        with contextlib.closing(sqlite3.connect(self.db)) as c, c:
            c.execute('DELETE FROM jobs')

    def test_a_new_history_beside_the_pictures_that_stayed(self):
        """Its list names the old pictures, but it does not have their words."""
        for n in (1, 2, 3):
            self.job(n, f'句子 {n}')
        self.back_up(old='newest')
        self.forget()
        for n in (4, 5, 6):
            self.back_up()
            self.job(n, f'句子 {n}')
        self.back_up()
        self.assertEqual(self.back().said, {f'句子 {n}' for n in range(1, 7)})
        self.assertEqual(len(self.held('歷史紀錄')), 2, 'the full one, and the one of today')

    def test_a_larger_history_does_not_stand_for_a_smaller_one(self):
        kinds = [kind for kind in KINDS if kind != daily.PICTURES]
        self.job(1, '舊電腦唯一的句子')
        self.back_up(kinds=kinds, old='newest')
        self.move_to('two')
        for n in range(10, 40):
            self.job(n, f'{n} ' + os.urandom(300).hex())
        self.back_up(kinds=kinds, old='newest')
        self.job(40, '40')
        self.back_up(kinds=kinds)
        self.assertIn('舊電腦唯一的句子', self.back().said)
        self.assertEqual(len(self.held('歷史紀錄')), 2, 'and what the one of today has goes')

    def test_what_was_deleted_for_good_stays_in_the_older_history(self):
        def ask(what):
            with contextlib.closing(sqlite3.connect(self.db)) as c, c:
                return what(c)
        ask(shared.prepare)
        for n in (1, 2):
            self.job(n, f'句子 {n}')
            ask(lambda c: shared.take(c, shared.TURN, f'turn {n}', 'w', 1, body={'question': f'問題 {n}', 'answer': '答案'}, key=f'talk {n}'))
        self.back_up(old='newest')
        ask(lambda c: shared.erase(c, 'talk 1'))
        ask(lambda c: c.execute("DELETE FROM jobs WHERE prompt='句子 1'"))  # Its picture is still there.
        self.back_up()
        self.job(3, '句子 3')
        self.back_up()
        self.assertEqual((len(self.held('歷史紀錄')), len(daily.dates(self.there))), (2, 2))
        self.assertEqual(daily.removal(self.there, {'all': True}, WORD)['gone'], ['歷史紀錄 1 筆', '對話 1 段'])
        self.assertIn('對話 1 段', self.restore([daily.HISTORY], daily.dates(self.there)[-1])['text'])
        self.back_up()
        self.assertEqual((len(self.held('歷史紀錄')), len(daily.dates(self.there))), (1, 1), 'here is all of it once more, so one is enough')

    def test_two_workbenches_use_one_folder(self):
        """The settings always have the same name, and a training may have it. Neither is an older version of the other one."""
        for self.PASS in ({'password': WORD, 'lock': 'a'}, self.OPEN):
            with self.subTest(self.PASS):
                self.there = self.root / f"cloud {self.PASS['lock']}"
                name = f"{self.PASS['lock']} %s".__mod__
                self.move_to(name('A'))
                self.train('貓', 'A 的訓練')
                self.back_up(old='newest')
                a = self.base
                self.move_to(name('B'))
                self.train('貓', 'B 的訓練')
                self.back_up(old='newest')
                for n in range(2):
                    self.stay_at(a)
                    self.lesson(f'A {n}', '貓')
                    self.back_up()
                    self.stay_at(self.root / name('B'))
                    self.lesson(f'B {n}', '貓')
                    self.back_up()
                got = self.back()
                self.assertEqual((got.words, got.laid), ({'A 1', 'B 1'}, {name('A'), name('B')}), 'the newest of each, and none that is older')

    def test_two_that_clear_at_the_same_moment(self):
        """Each has judged that the copy of the other one is enough."""
        kinds = [daily.WEIGHTS]
        self.style('水彩', 'blue.safetensors')
        a = self.base
        self.back_up(kinds=kinds, old='all')
        self.move_to('two')
        self.style('水彩', 'blue.safetensors')
        with mock.patch.object(daily.Shelf, 'locked_before', return_value={}):  # As it is while the first list is not there yet.
            self.back_up(kinds=kinds, old='all')
        self.assertEqual(len(self.held('LoRA')), 2)
        real, turns = daily.Broom.sweep, []

        def sweep(broom):
            if not turns:
                turns.append(1)
                self.stay_at(self.root / 'two')
                self.back_up(kinds=kinds, old='newest')
                self.stay_at(a)
            return real(broom)
        self.stay_at(a)
        with mock.patch.object(daily.Broom, 'sweep', sweep):
            self.back_up(kinds=kinds, old='newest')
        self.assertTrue(self.held('LoRA'))
        self.assertTrue(turns)

    def test_the_copy_that_counts_is_asked_for_right_before_the_other_one_goes(self):
        self.style('水彩', 'blue.safetensors')
        self.back_up(kinds=[daily.WEIGHTS], **self.OPEN)
        real = daily.Broom.sweep

        def sweep(broom):
            for name in self.names('私人'):  # Another program took them away.
                (self.there / name).unlink()
            return real(broom)
        with mock.patch.object(daily.Broom, 'sweep', sweep):
            self.assertEqual(self.back_up(kinds=[daily.WEIGHTS])['cleared'], 0)
        self.assertEqual(self.names('LoRA'), ['LoRA/blue.safetensors'])
        self.assertEqual(self.back_up(kinds=[daily.WEIGHTS])['cleared'], 2, 'the next one stores it once more, and then the file and its list go')

    def test_a_file_that_the_drive_does_not_show_for_a_moment(self):
        for mode in ('newest', 'same'):
            with self.subTest(mode):
                self.there = self.root / f'cloud {mode}'
                self.move_to(mode)
                kinds = [daily.PICTURES, daily.WEIGHTS]
                self.job(1, '1')
                self.job(2, '2')
                self.style('油畫', 'gone.safetensors')
                self.back_up(kinds=kinds, **self.OPEN, old='all')  # Only the LoRA goes there, and it is not locked.
                self.back_up(kinds=[daily.PICTURES])
                want = self.picture(1).read_bytes(), (self.loras / 'gone.safetensors').read_bytes()
                self.purge(1)
                shutil.rmtree(self.styles / '油畫')
                (self.loras / 'gone.safetensors').unlink()
                self.back_up(kinds=kinds, old=mode)
                away, hidden = self.root / f'away {mode}', [*self.inside_of('圖片'), *self.names('LoRA')]
                self.assertEqual(len(hidden), 2)
                away.mkdir()
                for n, name in enumerate(hidden):
                    shutil.move(self.there / name, away / str(n))
                self.job(3, '3')
                self.back_up(kinds=kinds)
                for n, name in enumerate(hidden):
                    (self.there / name).parent.mkdir(exist_ok=True)
                    shutil.move(away / str(n), self.there / name)
                for n in (4, 5):
                    self.job(n, str(n))
                    self.back_up(kinds=kinds)
                got, here = set(), self.base
                for n, date in enumerate(daily.dates(self.there)):
                    self.move_to(f'look {mode} {n}')
                    self.restore(kinds, date)
                    got |= {*tree(self.out).values(), *tree(self.loras).values()}
                self.stay_at(here)
                self.assertLessEqual({*want}, got)

    def test_the_lists_of_another_computer_arrive_before_its_files(self):
        self.filled()
        self.back_up(old='newest')
        want, words, away = tree(self.out), self.jobs(), self.root / 'away'
        late = [name for name in self.names('私人') if name != daily.list_of(self.there, daily.dates(self.there)[0])['index']['at']]
        away.mkdir()
        for name in late:
            shutil.move(self.there / name, away / Path(name).name)
        self.move_to('two')
        self.job(9, 'here')
        self.back_up(old='newest')
        for name in late:
            shutil.move(away / Path(name).name, self.there / name)
        got = self.back()
        self.assertLessEqual({*want.values()}, got.drawn)
        self.assertLessEqual({*words}, got.said)

    def test_the_index_of_another_one_stays_until_its_list_is_there(self):
        self.job(1, '1')
        self.job(2, '2')
        kinds = [daily.PICTURES]
        self.back_up(kinds=kinds, old='newest')
        a, real, turns = self.base, daily.Shelf.put, []
        self.move_to('two')
        self.job(1, '1')

        def put(shelf, copy, at, *more):
            if at.startswith(daily.LISTS) and not turns:
                turns.append(1)
                self.stay_at(a)
                self.job(3, '3')
                self.moment += 20
                self.back_up(kinds=kinds, old='newest')
                self.stay_at(self.root / 'two')
            return real(shelf, copy, at, *more)
        with mock.patch.object(daily.Shelf, 'put', put):
            self.back_up(kinds=kinds, old='same')
        self.assertEqual(len(daily.dates(self.there)), 2)
        for date in daily.dates(self.there):
            self.assertTrue((self.there / daily.list_of(self.there, date)['index']['at']).is_file())

    def test_a_small_backup_goes_on_with_the_last_list_from_here(self):
        """The clock was ahead once, so the newest list is not the last one."""
        self.style('水彩', 'blue.safetensors')
        self.train('貓', '第一版')
        self.moment = 50
        self.back_up()
        self.moment = 1
        self.lesson('第二版', '貓')
        self.back_up()
        shutil.rmtree(self.home / '貓')
        small = [daily.LOOKS, daily.WEIGHTS]
        self.style('海')
        self.back_up(kinds=small, others=[kind for kind in KINDS if kind not in small], old='newest')
        self.assertIn('第二版', self.back(daily.TRAININGS).words)

    def test_a_small_backup_does_not_take_the_things_of_another_one_for_newer_ones(self):
        self.style('海')
        self.train('貓', 'A 的訓練')
        self.back_up()
        a = self.base
        self.move_to('two')
        self.train('貓', 'B 的訓練')
        self.back_up()
        self.stay_at(a)
        shutil.rmtree(self.home / '貓')
        small = [daily.LOOKS, daily.WEIGHTS]
        self.style('山')
        self.back_up(kinds=small, others=[kind for kind in KINDS if kind not in small], old='newest')
        self.assertEqual(self.back(daily.TRAININGS).words, {'A 的訓練', 'B 的訓練'})

    def test_one_with_a_password_and_one_without(self):
        """They have the same things. The newest backup of the one without a password stays as it is."""
        self.style('水彩', 'blue.safetensors')
        self.train('貓', 'x')
        self.back_up(**self.OPEN)
        a, date, before = self.base, daily.dates(self.there)[0], {name for name in self.names() if name != daily.README}
        for mode in ('same', 'newest'):
            b = self.root / f'b {mode}'
            self.move_to(b.name)
            for part in ('styles', 'loras', 'style-training'):
                shutil.copytree(a / part, b / part, dirs_exist_ok=True)
            out = self.back_up(old=mode)
            self.assertEqual((out['cleared'], out['named']), (0, 1))
            self.assertLessEqual(before, {*self.names()})
            self.assertEqual({*out['exposed']}, {name for name in before if not name.startswith(daily.LISTS)}, 'and the page says that they lie there')
        self.stay_at(a)
        self.assertEqual(daily.inside(self.there, date)['gone'], [])

    def test_lists_of_a_version_that_did_not_say_whose_they_are(self):
        """They are from here when they have the settings or the history in common with what this computer noted."""
        self.filled()
        for words in ('一', '二', '三'):
            self.lesson(words)
            self.back_up(old='all')
        for name in self.names(daily.LISTS):
            told = daily.list_of(self.there, Path(name).stem)
            del told['from']
            with zipfile.ZipFile(self.there / name, 'w') as z:
                z.writestr(daily.LISTS + '.json', json.dumps(told))
        path = daily.PLACE / daily.BOOK
        path.write_text(json.dumps({key: value for key, value in json.loads(path.read_text('utf-8')).items() if key not in ('list', 'mine')}), 'utf-8')
        self.lesson('四')
        out = self.back_up(old='newest')
        self.assertEqual((len(daily.dates(self.there)), len(self.held('訓練')), out['unknown']), (1, 1, 0))
        self.assertEqual(self.back(daily.TRAININGS).words, {'四'})

    # ---------- how much work it is ----------
    def test_what_an_old_list_says_is_read_once(self):
        self.filled()
        for n in range(2, 7):
            self.job(n, str(n))
            self.back_up(old='all')
            self.purge(n)  # So every date stays, because only it has this picture.
        self.back_up(old='newest')
        self.assertGreater(len(daily.dates(self.there)), 5)
        for way in ('as it is', 'after the notes were lost', 'as it is again'):
            if way == 'after the notes were lost':
                (daily.PLACE / daily.SEEN).write_text('{', 'utf-8')
            self.lesson(way)
            opened, real, before = [], secret.view, tree(self.there)
            with mock.patch.object(secret, 'view', lambda *x: opened.append(1) or real(*x)):
                out = self.back_up()
            self.assertEqual((out['problem'], out['unknown']), ('', 0))
            (self.assertGreater if 'lost' in way else self.assertLess)(len(opened), 4, way)
            self.assertTrue({*before} - {*tree(self.there)}, 'the older training went')
        self.assertEqual(self.back(daily.PICTURES).drawn, {b'picture %d' % n for n in range(1, 7)})

    def test_what_the_page_is_told_meanwhile(self):
        self.filled()
        self.back_up()
        self.job(2, '2')
        self.back_up()
        told = []
        auto.remember(old='newest')
        with mock.patch.object(daily, 'TELL', 0), mock.patch.object(daily, 'moment', lambda: '2026-01-03 040000'):
            daily.backup({'folder': str(self.there), 'kinds': KINDS, 'id': self.base.name, **self.PASS}, say=lambda x: told.append(dict(x)))
        told = [(x['text'], x['done'], x['total']) for x in told if x['text']]
        self.assertEqual({text for text, *_ in told}, {'整理舊的檔案'}, 'nothing was new')
        self.assertIn(('整理舊的檔案', 1, 2), told, 'how many lists it has looked at')

    # ---------- what is still readable ----------
    def test_older_lists_that_name_things(self):
        self.filled()
        self.back_up(**self.OPEN)
        self.lesson('二')
        self.back_up(**self.OPEN)
        out = self.back_up()
        self.assertEqual((out['exposed'], out['named'], out['bare']), ([f"訓練/水彩 {daily.dates(self.there)[-1]}.zip"], 1, out['cleared']), 'the list of the older training still names it')
        auto.settle(out, list(daily.ITEMS))
        self.assertEqual((auto.view()['done']['named'], auto.view()['done']['bared']), (1, out['bare']))
        daily.removal(self.there, {'files': out['exposed'], 'confirm': daily.removal(self.there, {'files': out['exposed']}, WORD)['confirm']}, WORD)
        out = self.back_up()
        self.assertEqual((out['exposed'], out['named'], len(daily.dates(self.there))), ([], 0, 1), 'nothing is left that it could bring back, so it goes too')

    def test_a_half_copy_that_a_power_cut_left(self):
        self.filled()
        auto.remember(folder=str(self.there), id='NoctQ-0123abcd')
        halves = ['.水彩-v1-600.' + '0123456789abcdef' * 2 + '.part', '.NoctQ-0123abcd-style.part']  # The first is from a version that kept its name in it.
        other = ['.other.part', '筆記.part', '水彩.' + '0' * 32 + '.part']
        self.there.mkdir(parents=True)
        for name in (*halves, *other):
            (self.there / name).write_bytes(b'weights')
        auto.keep_password(WORD)
        self.assertEqual(auto.whole()['exposed'], sorted(halves), 'the page tells it')
        plan = daily.removal(self.there, {'all': True}, WORD)
        daily.removal(self.there, {'all': True, 'confirm': plan['confirm']}, WORD)
        self.assertEqual({*self.names()}, {*other}, 'all of it means these too')
        for step in (auto.deliver, self.back_up):
            for name in halves:
                (self.there / name).write_bytes(b'weights')
            step()
            self.assertEqual({name for name in self.names() if name.endswith('.part')}, {*other})

    def test_a_password_that_is_set_meanwhile(self):
        """The list has names in it when there is no password, so the running backup writes none any more."""
        self.filled()
        (self.loras / 'spare.safetensors').write_bytes(b'not in use')  # It comes last.
        real = daily.carry

        def carry(*x):
            if x[0].name == 'spare.safetensors':
                auto.remember(lock='new')
            return real(*x)
        with mock.patch.object(daily, 'carry', carry):
            out = self.back_up(**self.OPEN)
        self.assertEqual((out['changed'], self.names(daily.LISTS)), (True, []))
        self.assertTrue(daily.exposed(self.there, auto.marks(), True), 'some of them were there already')
        self.assertEqual(self.names('LoRA'), ['LoRA/水彩-v1-600.safetensors'])
        out = self.back_up()
        self.assertEqual((out['exposed'], out['named'], out['problem']), ([], 0, ''), 'this workbench knows that it is its own, so it does not wait')

    def test_a_mark_of_another_computer_holds(self):
        self.train('家人')
        self.train('風景')
        self.back_up(private=['家人'])
        self.move_to('two')
        self.style('沙灘')
        small = [daily.LOOKS, daily.WEIGHTS]
        others = [kind for kind in KINDS if kind not in small]
        self.back_up(kinds=small, others=others)
        self.move_to('three')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(auto.state()['private'], ['家人'])
        # The person takes it away here, so it is not private any more.
        self.stay_at(self.root / 'two')
        self.style('山')
        self.back_up(kinds=small, others=others, open=['家人'])
        self.move_to('four')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(auto.state()['private'], [])

    # ---------- what is only there ----------
    def test_which_date_has_what_was_cleared(self):
        self.style('甲')
        self.style('乙')
        self.back_up(**self.OPEN)
        shutil.rmtree(self.styles / '乙')  # So the first date stays.
        self.back_up()
        shutil.rmtree(self.styles / '甲')
        self.back_up()
        newest, between, first = daily.dates(self.there)
        inside = daily.inside(self.there, first)
        self.assertEqual((inside['cleared'], inside['later'], inside['gone']), (3, between, []))
        self.assertIn(f'請從 {daily.said_date(between)} 那次還原', self.restore(date=first, password='')['text'])
        self.assertIn('畫風 1 個', self.restore(date=between)['text'])

    def test_the_question_names_each_thing_once(self):
        self.style('甲')
        for n in range(3):
            self.job(n, 'x')
            (self.styles / '甲' / backup.ABOUT).write_text(json.dumps({'name': '甲', 'text': str(n), 'loras': []}), 'utf-8')
            self.back_up()
        shutil.rmtree(self.styles / '甲')
        for n in range(3):
            self.picture(n).unlink()
        self.back_up()
        plan = daily.removal(self.there, {'all': True}, WORD)
        self.assertEqual((sorted(plan['gone']), plan['unknown']), (['畫好的圖 3 張', '畫風「甲」'], 0))

    def test_the_question_looks_at_the_content_and_not_only_at_the_name(self):
        self.job(1, '1')
        self.job(2, '2')
        self.style('水彩', 'blue.safetensors')
        self.train('貓', 'x')
        self.back_up()
        plan = daily.removal(self.there, {'all': True}, WORD)
        self.assertEqual((plan['gone'], plan['unknown']), ([], 0))
        self.purge(1)
        self.back_up()
        cloud, self.there = self.there, self.root / 'usb'  # The book of this computer now tells about another folder.
        self.back_up()
        self.there = cloud
        self.back_up()
        plan = daily.removal(self.there, {'all': True}, WORD)
        self.assertEqual((sorted(plan['gone']), plan['unknown']), (['歷史紀錄 1 筆', '畫好的圖 1 張'], 0))
        self.forget()
        (self.loras / 'blue.safetensors').write_bytes(b'another one')
        self.lesson('y', '貓')
        plan = daily.removal(self.there, {'all': True}, WORD)
        self.assertEqual((sorted(plan['gone']), plan['unknown']), (['LoRA「blue.safetensors」', '歷史紀錄 2 筆', '畫好的圖 1 張', '訓練「貓」'], 0))
        self.move_to('empty')
        self.assertIn('另一個工作台的設定', daily.removal(self.there, {'all': True}, WORD)['gone'])

    def test_what_the_person_deleted_by_hand_does_not_keep_its_list(self):
        self.style('甲', 'blue.safetensors')
        self.back_up(**self.OPEN)
        shutil.rmtree(self.styles / '甲')
        (self.loras / 'blue.safetensors').unlink()
        self.style('乙')
        out = self.back_up(old='newest')
        left = out['exposed']
        self.assertEqual((len(left), len(daily.dates(self.there))), (2, 2), 'only the backup has them')
        daily.removal(self.there, {'files': left, 'confirm': daily.removal(self.there, {'files': left}, WORD)['confirm']}, WORD)
        out = self.back_up()
        self.assertEqual((out['exposed'], out['named'], len(daily.dates(self.there))), ([], 0, 1))

    def test_the_end_of_a_locked_file_can_be_read_alone(self):
        data = os.urandom(3 * daily.PART + 7)
        (self.root / 'a').write_bytes(data)
        secret.lock(self.root / 'a', self.root / 'b', WORD)
        with secret.view(self.root / 'b', WORD) as file:
            for at, count in ((0, 5), (17, 100), (16, 16), (daily.PART - 3, 40), (len(data) - 5, 50)):
                file.seek(at)
                self.assertEqual(file.read(count), data[at:at + count])
            file.seek(-20, 2)
            self.assertEqual((file.read(), file.read(1)), (data[-20:], b''))
        with secret.view(self.root / 'b', 'other') as file:
            self.assertIsNone(file)


@unittest.skipIf(secret.available(), 'needs Windows')
class Restore(Bench):
    PASS = {'password': WORD, 'lock': 'a'}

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

    def test_a_backup_of_an_older_release_says_which_pictures_belong_together(self):
        self.filled()
        self.job(2, '從它改的')
        with contextlib.closing(sqlite3.connect(self.db)) as c, c:
            c.execute('UPDATE jobs SET options=? WHERE id=?', (json.dumps({'previous': f'{1:032x}'}), f'{2:032x}'))
        self.back_up()
        self.move_to('two')
        with contextlib.closing(sqlite3.connect(self.db)) as c, c:
            c.execute('ALTER TABLE jobs ADD COLUMN family TEXT')
        self.assertFalse(self.restore()['failed'])
        with contextlib.closing(sqlite3.connect(self.db)) as c:
            self.assertEqual(c.execute('SELECT DISTINCT family FROM jobs').fetchall(), [(f'{1:032x}',)])

    def test_nor_which_were_drawn_from_one_sentence(self):
        self.filled()
        for n in (2, 3):
            self.job(n, '換成晚上')
        marks = [f'ALTER TABLE jobs ADD COLUMN {name}' for name in ('archived_at TEXT', 'family TEXT', 'folder TEXT', 'batch TEXT', 'nth INTEGER', 'picked TEXT')]

        def ask(*lines):
            with contextlib.closing(sqlite3.connect(self.db)) as c, c:
                return [c.execute(line).fetchall() for line in lines][-1]
        ask(f"UPDATE jobs SET options='{json.dumps({'staged': f'{2:032x}'})}' WHERE prompt='換成晚上'")
        self.back_up()
        self.move_to('two')
        ask(*marks)
        self.assertFalse(self.restore()['failed'])
        one, two = (f'{n:032x}' for n in (1, 2))  # The two of one sentence are one group.
        self.assertEqual(ask('SELECT family, batch, nth FROM jobs ORDER BY id'), [(one, None, None), (two, two, 0), (two, two, 1)])
        # A backup of this release has the marks, and brings them along.
        ask("UPDATE jobs SET picked='2026-12-25T00:00:00+00:00' WHERE nth=1")
        self.back_up()
        self.move_to('three')
        ask(*marks)
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(ask('SELECT batch, nth, picked FROM jobs WHERE batch IS NOT NULL ORDER BY id'), [(two, 0, None), (two, 1, '2026-12-25T00:00:00+00:00')])
        # The chosen one was deleted for good, and another one was drawn and chosen. The backup brings the old one back, behind the new one.
        ask(f"DELETE FROM jobs WHERE id='{3:032x}'")
        self.job(4, '換成晚上')
        ask(f"UPDATE jobs SET family='{two}', batch='{two}', nth=1, picked='2026-12-26T00:00:00+00:00' WHERE id='{4:032x}'")
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(ask('SELECT nth, picked FROM jobs WHERE batch IS NOT NULL ORDER BY id'), [(0, None), (2, None), (1, '2026-12-26T00:00:00+00:00')])

    def test_a_result_that_no_style_uses_comes_back_too(self):
        self.filled()
        spare, private_one = '水彩-v1-300.safetensors', '家人-v2-900.safetensors'
        for name in (spare, private_one, 'half.tmp'):
            (self.loras / name).write_bytes(b'weights of ' + name.encode())
        self.back_up(private=['家人'])
        self.assertFalse([name for name in [*self.names(), *self.held()] if 'half' in name])
        self.assertEqual(self.held(daily.OTHERS), sorted([f'{daily.OTHERS}/{private_one}', f'{daily.OTHERS}/{spare}']))
        want, count = {k: v for k, v in tree(self.loras).items() if k != 'half.tmp'}, len(self.names())
        # A style takes it into use, and lets go of the other one. Both lie there already.
        about = self.styles / '水彩' / backup.ABOUT
        about.write_text(json.dumps({'name': '水彩', 'text': '水彩的畫法', 'lora': spare, 'loras': [{'file': spare, 'strength': 1}]}, ensure_ascii=False), 'utf-8')
        self.back_up(private=['家人'])
        self.assertEqual([name for name in self.held() if name.endswith('.safetensors')], sorted([f'{daily.OTHERS}/{private_one}', f'{daily.OTHERS}/{spare}', f'{daily.WEIGHTS}/水彩-v1-600.safetensors']))
        self.assertGreater(len(self.names()), count, 'the style and the list are new')
        self.move_to('two')
        self.assertFalse(self.restore([*KINDS, *self.names('私人')])['failed'])
        self.assertEqual(tree(self.loras), want)

    def test_the_pictures_go_back_into_a_folder_that_was_deleted(self):
        def ask(*lines):
            with contextlib.closing(sqlite3.connect(self.db)) as c, c:
                return [c.execute(line).fetchall() for line in lines][-1]
        self.filled()
        for n in (2, 3, 4):
            self.job(n, str(n))
        ask('CREATE TABLE folders(id TEXT PRIMARY KEY, name TEXT, created TEXT, used TEXT, deleted_at TEXT)', 'ALTER TABLE jobs ADD COLUMN folder TEXT',
            "INSERT INTO folders VALUES ('a','風景','','1',NULL),('b','人物','','2',NULL)", "UPDATE jobs SET folder='a' WHERE prompt IN ('2','3')", "UPDATE jobs SET folder='b' WHERE prompt='4'")
        self.back_up()
        # One folder was deleted, and one of its pictures was put into the other one since. A picture that was taken out of a folder that is there stays out.
        ask("DELETE FROM folders WHERE id='a'", "UPDATE jobs SET folder=NULL WHERE prompt IN ('2','4')", "UPDATE jobs SET folder='b' WHERE prompt='3'")
        self.assertFalse(self.restore([daily.HISTORY])['failed'])
        self.assertEqual(dict(ask('SELECT prompt, folder FROM jobs')), {'一隻狐狸': None, '2': 'a', '3': 'b', '4': None})

    def test_a_picture_comes_back_into_its_folder(self):
        def ask(*lines):
            with contextlib.closing(sqlite3.connect(self.db)) as c, c:
                return [c.execute(*line).fetchall() for line in lines][-1]
        both, places = ['CREATE TABLE folders(id TEXT PRIMARY KEY, name TEXT, created TEXT, used TEXT, deleted_at TEXT)'], ['ALTER TABLE jobs ADD COLUMN folder TEXT']
        self.filled()
        for n in range(2, 6):
            self.job(n, str(n))
        ask(both, places, ["INSERT INTO folders VALUES ('a','風景','','1',NULL),('b','人物','','2',NULL),('c','空的','','3',NULL),('d','刪掉的','','4','now')"],
            ["UPDATE jobs SET folder=CASE prompt WHEN '2' THEN 'a' WHEN '3' THEN 'a' WHEN '4' THEN 'b' WHEN '5' THEN 'd' END"])
        self.back_up()
        # On the same computer: the second picture was taken out meanwhile, and the third is lost. One folder has another name now, and one was just deleted.
        ask(["UPDATE jobs SET folder=NULL WHERE prompt IN ('2','4')"], ["DELETE FROM jobs WHERE prompt IN ('3','4')"], ["UPDATE folders SET name='山' WHERE id='a'"], ["UPDATE folders SET deleted_at='now' WHERE id='b'"])
        out = self.restore()
        self.assertEqual((out['failed'], '資料夾 1 個' in out['text']), (False, True), out['text'])
        self.assertEqual((dict(ask(['SELECT prompt, folder FROM jobs'])), ask(['SELECT id, name FROM folders WHERE deleted_at IS NULL ORDER BY id'])),
                         ({'一隻狐狸': None, '2': None, '3': 'a', '4': 'b', '5': None}, [('a', '山'), ('b', '人物'), ('c', '空的')]))
        # On a new one, and on one whose release knows no folders.
        self.move_to('two')
        ask(places)
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((dict(ask(['SELECT prompt, folder FROM jobs'])), len(ask(['SELECT * FROM folders']))), ({'一隻狐狸': None, '2': 'a', '3': 'a', '4': 'b', '5': None}, 3))
        # Only the folders are gone. They come back, and it says so.
        ask(['DELETE FROM folders'], ['UPDATE jobs SET folder=NULL'])
        self.assertIn('補回了資料夾 3 個。', self.restore([daily.HISTORY])['text'])
        self.assertIn('沒有缺少的東西', self.restore([daily.HISTORY])['text'])
        self.move_to('three')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual(len(self.jobs()), 5)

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
        self.assertEqual([x['name'] for x in inside['private'] if x['name'].startswith('訓練')], ['訓練/水彩', '訓練/油畫'])
        self.move_to('two')
        self.restore(['訓練/水彩'], '2026-01-02 030402')
        self.assertEqual(([p.name for p in self.home.iterdir()], (self.home / '水彩' / 'mum.txt').read_text('utf-8')), (['水彩'], '第二天'))
        self.assertEqual((tree(self.out), self.jobs()), ({}, {}))
        with self.assertRaisesRegex(daily.Trouble, '讀不到'):
            self.restore(date='2020-01-01 000000')

    def test_a_damaged_file_is_told_and_the_rest_comes_back(self):
        self.filled()
        self.back_up()
        (lora,), (lesson,) = self.inside_of('LoRA'), self.inside_of('訓練')
        (self.there / lora).write_bytes(b'other')
        (self.there / lesson).unlink()
        self.move_to('two')
        out = self.restore()
        self.assertTrue(out['failed'])
        self.assertIn('有 2 個沒有還原', out['text'])
        self.assertEqual((tree(self.loras), len(tree(self.out)), len(tree(self.styles))), ({}, 1, 4))

    def test_one_file_that_cannot_be_written_does_not_end_the_restore(self):
        self.filled()
        self.job(2, '2')
        self.back_up()
        want = tree(self.home), tree(self.styles / '水彩'), tree(self.inbox)
        self.move_to('two')
        real, refused = os.rename, []

        def rename(a, b):
            if Path(b).name in ('水彩-v1-600.safetensors', f'NoctQ_Wide_{1:032x}_00001_.png'):  # Another program holds it.
                refused.append(b)
                raise PermissionError(13, 'Permission denied')
            real(a, b)
        with mock.patch.object(os, 'rename', rename), mock.patch.object(daily.time, 'sleep'):
            out = self.restore()
        self.assertTrue(out['failed'])
        self.assertRegex(out['text'], r'有 2 個沒有還原：LoRA「水彩-v1-600.safetensors」：Permission denied；圖片：Permission denied')
        self.assertEqual((tree(self.home), tree(self.styles / '水彩'), tree(self.inbox)), want)
        self.assertEqual(([*tree(self.out)], self.jobs()), ([f'NoctQ_Wide_{2:032x}_00001_.png'], {'一隻狐狸': 'done', '2': 'done'}))
        self.assertFalse(self.restore()['failed'], 'the next try brings what is left')
        self.assertEqual((len(tree(self.out)), len(tree(self.loras))), (2, 1))

    def test_a_file_that_is_held_for_a_moment_is_waited_for(self):
        self.filled()
        self.back_up()
        self.move_to('two')
        real, refused = os.rename, set()

        def rename(a, b):
            if b not in refused:  # A virus scanner looks at everything that is new.
                refused.add(b)
                raise PermissionError(13, 'Permission denied')
            real(a, b)
        with mock.patch.object(os, 'rename', rename), mock.patch.object(daily.time, 'sleep'):
            self.assertFalse(self.restore()['failed'])
        self.assertGreater(len(refused), 3)

    def test_a_full_disk_ends_the_restore_and_is_told(self):
        self.filled()
        self.back_up()
        self.move_to('two')
        with mock.patch.object(daily.Return, 'style', side_effect=OSError(errno.ENOSPC, 'No space left on device')):
            out = self.restore()
        self.assertIn('這台電腦的磁碟空間不夠，後面的沒有還原。', out['text'])
        self.assertEqual((len(tree(self.loras)), tree(self.home)), (1, {}))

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
        every = [item for item in daily.ITEMS if item != 'videos']
        self.assertIsNone(auto.due(now, day(2, 3, 59)))
        self.assertEqual(auto.due(now, day(2, 4, 0)), every)
        self.assertEqual(auto.due(now, day(9, 23)), every, 'the workbench was closed for a week')
        self.assertIsNone(auto.due({**now, 'tried': day(9, 4, 1)}, day(9, 23)))
        self.assertEqual(auto.due({**now, 'tried': day(9, 4, 1)}, day(9, 23), ended=day(9, 22)), every, 'a training ended since')
        self.assertIsNone(auto.due({**now, 'daily': False}, day(9, 23)))
        self.assertIsNone(auto.due({**now, 'folder': ''}, day(9, 23)))
        self.assertEqual(auto.due({**now, 'daily': False, 'wanted': ['styles']}, day(1, 21)), ['styles'], 'asked for by hand')
        self.assertIsNone(auto.due({**now, 'again': day(9, 23)}, day(9, 22)), 'it failed, and waits')
        self.assertEqual(auto.due({**now, 'skip': ['pictures', 'history'], 'tried': day(9, 22), 'again': day(9, 23)}, day(9, 23, 1)), ['styles', 'training', 'loras', 'settings', 'results'])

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
        for wrong in ({'folder': 'copies'}, {'at': '25:00'}, {'private': ['x']}, {'private': {'x': 1}}, {'skip': [1]}):
            with self.assertRaises(ValueError):
                auto.new_settings(wrong)
        moment = time.time()
        self.assertIsNone(auto.warning(auto.state(), moment))
        for _ in range(3):
            auto.settle({'problem': '連不上備份的資料夾。'}, list(daily.ITEMS))
        self.assertEqual(auto.warning(auto.state(), moment)['text'], '備份連續失敗。連不上備份的資料夾。')
        self.assertEqual(auto.warning(auto.state(), moment + 4 * 86400)['text'], '已經 4 天沒有備份。連不上備份的資料夾。')
        self.assertIsNone(auto.due(auto.state(), moment + 60))
        self.assertTrue(auto.due(auto.state(), moment + 3700))
        auto.settle({'problem': '', **dict.fromkeys(('files', 'bytes', 'used', 'waits', 'missed', 'busy', 'exposed'), 0)}, list(daily.ITEMS))
        self.assertEqual((auto.warning(auto.state(), time.time())['id'], auto.state()['failed']), ('bare', None))
        auto.remember(**auto.new_settings({'folder': str(self.there / 'other')}))
        self.assertIsNone(auto.state()['done'], 'that was another folder')

    @unittest.skipIf(secret.available(), 'needs Windows')
    def test_pictures_that_are_nowhere_else_are_told_once(self):
        def drawn(days):
            with contextlib.closing(sqlite3.connect(self.db)) as c, c:
                c.execute('ALTER TABLE jobs ADD COLUMN archived_at TEXT') if days == 1 else None
                c.execute('INSERT OR REPLACE INTO jobs(id,prompt,options,status,created) VALUES (?,?,?,?,?)', ('1' * 32, 'x', '{}', 'done', datetime.fromtimestamp(time.time() - days * 86400).astimezone().isoformat()))
            return auto.warning(auto.state(), time.time())
        with mock.patch.object(auto, 'CONFIG', mock.Mock(backup_dir='')):
            self.assertIsNone(drawn(1))
            self.assertIn('都還沒有備份', drawn(4)['text'])
        auto.remember(**auto.new_settings({'folder': str(self.there)}))
        self.assertEqual((auto.view()['bare'], auto.warning(auto.state(), time.time())), (True, None), 'it has not begun')
        done = {'problem': '', **dict.fromkeys(('files', 'bytes', 'used', 'waits', 'missed', 'busy', 'exposed'), 0)}
        auto.settle(done, list(daily.ITEMS))
        self.assertIn('還沒有設密碼', auto.warning(auto.state(), time.time())['text'])
        auto.remember(skip=['history', 'pictures'])
        self.assertEqual((auto.view()['bare'], auto.warning(auto.state(), time.time())), (False, None), 'nobody wants them there')
        auto.remember(skip=[])
        auto.keep_password(WORD)
        self.assertEqual((auto.view()['bare'], auto.warning(auto.state(), time.time())), (False, None))

    def test_no_test_looks_at_the_disks_of_this_computer(self):
        with mock.patch.object(places, '_kernel', side_effect=AssertionError):
            self.assertEqual((places.places(), places.kind_of(str(self.there))), ([], 'disk'))
            with mock.patch.dict(os.environ, {places.STAND_IN: json.dumps([[str(self.root) + os.sep, 'mine']])}):
                self.assertEqual(places.drives(), [(str(self.root) + os.sep, 'mine')])

    def test_where_a_person_looks_for_a_file(self):
        with mock.patch.dict(os.environ, {places.STAND_IN_DOWNLOADS: str(self.root)}):
            self.assertEqual(places.downloads(), self.root)
        with mock.patch.dict(os.environ, {places.STAND_IN_DOWNLOADS: str(self.root / 'none')}):
            self.assertEqual(places.downloads(), Path.home(), 'a folder that is gone')
        kinds = {'C:\\': 3, 'E:\\': 2, 'Z:\\': 4}  # A disk, a card reader without a card, and a network drive.
        kernel = types.SimpleNamespace(GetLogicalDrives=lambda: sum(1 << ord(root[0]) - 65 for root in kinds), GetDriveTypeW=kinds.get,
                                       GetVolumeInformationW=lambda root, label, *_: root == 'C:\\' and not setattr(label, 'value', '系統'))
        with mock.patch.object(places, '_kernel', return_value=kernel), mock.patch.dict(os.environ):
            del os.environ[places.STAND_IN]
            self.assertEqual(places.drives(), [('C:\\', '系統')])
            self.assertEqual(places.drives(network=True), [('C:\\', '系統'), ('Z:\\', '')], 'which is only named, and not asked')
            with mock.patch.dict(os.environ, {places.STAND_IN_DOWNLOADS: str(self.root)}):
                self.assertEqual(backup.look_into(None)['folders'], [{'name': '下載', 'path': str(self.root)}, {'name': 'C: 系統', 'path': 'C:\\'}, {'name': 'Z:', 'path': 'Z:\\'}])

    @unittest.skipUnless(os.name == 'nt' and (Path.home() / 'Downloads').is_dir(), 'asks Windows')
    def test_windows_knows_the_folder_for_downloads(self):
        with mock.patch.dict(os.environ):
            os.environ.pop(places.STAND_IN_DOWNLOADS, None)
            self.assertTrue(places.downloads().is_absolute())
            self.assertNotEqual(places.downloads(), Path.home())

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
        picture((64, 64), (zlib.crc32(name.encode()) % 200, 0, 0)).save(folder / 'mum.png')
        (folder / 'mum.txt').write_text(words, 'utf-8')

    def until(self, what, seconds=150):  # A backup gives way to everything else, so on a busy computer it takes long.
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            told = self.env.call('/api/backup')[1]
            if what(told):
                return told
            time.sleep(.1)
        raise AssertionError(told)

    def rest(self):
        return self.until(lambda told: not told['running'] and (told['done'] or told['failed']))

    def test_preview_a_picture_and_delete_only_when_idle(self):
        at = '參考圖/100% #1.png'
        file = self.there / at
        file.parent.mkdir(parents=True)
        picture((64, 64)).save(file)
        self.env.start()
        call = self.env.call
        call('/api/backup', {'folder': str(self.there), 'daily': False})
        self.assertEqual(call('/api/backup/files')[1]['files'], 1)
        url = '/api/backup/picture?at='
        self.assertEqual(call(url + urllib.parse.quote(at), raw=True), (200, file.read_bytes()))
        self.assertIn(call(url + '../outside.png', raw=True)[0], (400, 404))
        request = {'files': [at]}
        path = '/api/backup/delete'
        self.assertEqual(call(path, {**request, 'folder': str(self.root / 'old')})[0], 400)
        request['confirm'] = call(path, request)[1]['confirm']
        with mock.patch.object(daily, 'PLACE', self.place), daily.alone(threading.Event()):  # Hold the worker until the request arrives.
            self.assertEqual(call('/api/backup/now', {})[1]['running']['do'], 'backup')
            self.assertEqual(call(path, request)[0], 409)
            self.assertTrue(file.is_file())
        self.rest()
        date = call('/api/backup/dates')[1]['dates'][0]
        with mock.patch.object(daily, 'PLACE', self.place), daily.alone(threading.Event()):
            self.assertEqual(call('/api/backup/restore', {'date': date, 'wanted': [daily.SETTINGS]})[1]['running']['do'], 'restore')
            self.assertEqual(call(path, request)[0], 409)
        self.until(lambda now: now['restored'] and not now['running'])
        plan = call(path, {'files': [at]})[1]
        self.assertEqual(call(path, {'files': [at], 'confirm': plan['confirm']})[0], 200)
        self.assertFalse(file.exists())
        self.assertEqual(call('/api/backup?all=1')[1]['exposed'], [])

    @unittest.skipIf(secret.available(), 'needs Windows')
    def test_old_files_go_and_all_of_it_can_begin_anew(self):
        self.training('水彩')
        self.env.start()
        call, path = self.env.call, '/api/backup/delete'
        self.assertEqual(call('/api/backup', {'folder': str(self.there), 'daily': False})[1]['old'], 'same')
        for wrong in ('oldest', None, ['same'], True):
            self.assertEqual(call('/api/backup', {'old': wrong})[0], 400)
        call('/api/backup/now', {})
        self.assertEqual(self.rest()['done']['cleared'], 0)
        before = tree(self.there)
        self.assertEqual(call('/api/backup', {'old': 'newest'})[1]['old'], 'newest')
        self.assertEqual(tree(self.there), before, 'the choice itself deletes nothing')
        call('/api/backup/password', {'password': WORD})
        everything = call('/api/backup?all=1')[1]
        self.assertEqual((everything['password'], everything['exposed']), (True, sorted(name for name in before if not name.startswith(('備份清單', '讀我')))))
        call('/api/backup/now', {})
        told = self.rest()
        self.assertEqual((told['done']['cleared'], told['done']['freed'], told['done']['unknown'], told['done']['exposed']),
                         (len(before) - 1, sum(len(data) for name, data in before.items() if name != daily.README), 0, 0))
        self.assertEqual({name.partition('/')[0] for name in tree(self.there)}, {'備份清單', '私人', daily.README})
        # Another training is deleted on the computer, so only the backup has it.
        self.training('油畫')
        call('/api/backup/now', {})
        self.rest()
        shutil.rmtree(self.env.folder / 'data/style-training/油畫')
        call('/api/backup/now', {})
        self.assertEqual(self.rest()['done']['cleared'], 0)
        date, _ = call('/api/backup/dates')[1]['dates']
        self.assertEqual(call('/api/backup/dates/' + date.replace(' ', '%20'))[1]['cleared'], 0)
        there = tree(self.there)
        plan = call(path, {'all': True})[1]
        self.assertEqual((plan['files'], plan['bytes'], plan['gone'], len(plan['dates'])), (len(there) - 1, sum(len(data) for name, data in there.items() if name != daily.README), ['訓練「油畫」'], 2))
        self.assertEqual(call(path, {'all': True, 'again': True, 'confirm': 'x'})[0], 503)
        self.assertEqual((tree(self.there), call('/api/backup')[1]['running']), (there, None))
        with mock.patch.object(daily, 'PLACE', self.place), daily.alone(threading.Event()):  # One that still reads the folder.
            waiting = threading.Thread(target=lambda: answers.append(call(path, {'all': True, 'again': True, 'confirm': plan['confirm']})))
            answers = []
            waiting.start()
            time.sleep(1)
            self.assertEqual((call(path, {'all': True})[0], tree(self.there)), (409, there), 'one at a time')
        waiting.join(60)
        self.assertEqual((answers[0][0], answers[0][1]['files']), (200, plan['files']))
        now = self.rest()
        self.assertEqual((now['done']['exposed'], now['failed'], now['last']), (0, None, None))
        self.assertEqual({*tree(self.there)} & {*there}, {daily.README}, 'all of it is new')
        self.assertEqual(len(call('/api/backup/dates')[1]['dates']), 1)
        self.assertEqual(call(path, {'all': True})[1]['gone'], [])

    @unittest.skipIf(secret.available(), 'needs Windows')
    def test_a_damaged_file_is_shown_until_the_person_deletes_it(self):
        self.training('水彩')
        self.env.start()
        call = self.env.call
        call('/api/backup', {'folder': str(self.there)})
        call('/api/backup/password', {'password': WORD})
        call('/api/backup/now', {})
        self.rest()
        with zipfile.ZipFile(next((self.there / '備份清單').iterdir())) as z:
            files = json.loads(z.read('備份清單.json'))['files']
        hurt = self.there / next(e['at'] for e in files if 'kind' not in e)  # The training.
        hurt.write_bytes(hurt.read_bytes()[:-1] + b'?')
        with mock.patch.object(daily, 'PLACE', self.place), mock.patch.object(daily, 'REREAD', -1e12):
            self.assertEqual(daily.read_again(str(self.there))['damaged'], 1)
        call('/api/backup/now', {})
        told = self.rest()
        self.assertEqual((told['done']['damaged'], told['done']['files'], told['before']), (1, 0, None))
        self.assertIn('備份裡有 1 個檔案壞了', told['warning']['text'])
        shown = call('/api/backup/files')[1]
        self.assertEqual((shown['folders'][0]['kind'], shown['folders'][0]['files']), ('damaged', 1))
        self.assertEqual(sum(g['files'] for g in shown['folders'][1:]), shown['files'], 'it is counted once')
        rows = call(f"/api/backup/files?kind=damaged&version={shown['version']}")[1]['rows']
        self.assertEqual([row['at'] for row in rows], [f'私人/{hurt.name}'])
        wanted = {'kind': 'damaged', 'version': shown['version']}
        plan = call('/api/backup/delete', wanted)[1]
        self.assertEqual((plan['files'], plan['gone'], hurt.is_file()), (1, [], True))
        self.assertEqual(call('/api/backup/delete', {**wanted, 'confirm': plan['confirm']})[0], 200)
        now = call('/api/backup')[1]
        self.assertEqual((now['done']['damaged'], now['warning'], hurt.exists()), (0, None, False))
        call('/api/backup/now', {})
        self.assertEqual(self.rest()['done']['files'], 3, 'the training once more, with a new index and list')

    @unittest.skipIf(secret.available(), 'needs Windows')
    def test_a_style_taken_into_use_goes_out_locked_at_once(self):
        file = '水彩-v1-100.safetensors'
        self.env.start()
        call, style = self.env.call, {'name': '水彩', 'text': '用水彩畫', 'lora': file, 'loras': [{'file': file, 'strength': 1}]}
        loras = self.env.folder / 'comfy' / 'output' / 'loras'
        loras.mkdir(parents=True, exist_ok=True)
        (loras / file).write_bytes(b'weights')
        call('/api/backup', {'folder': str(self.there), 'daily': False})
        code, told = call('/api/backup/style', style)
        self.assertEqual((code, [p.name for p in self.there.glob('*.zip')]), (200, ['水彩-v1-100.zip']), told)
        call('/api/backup/password', {'password': WORD})
        (self.there / '水彩-v1-100.zip').unlink()
        self.assertEqual(call('/api/styles/save', style)[0], 200)
        self.assertEqual(call('/api/backup/style', style)[0], 200)
        self.until(lambda told: not told['running'] and [*(self.there / '備份清單').glob('*')])
        self.assertEqual([p.name for p in self.there.glob('*.zip')], [])
        held = [name for path in (self.there / '私人').iterdir() for name in locked_in(path)]
        self.assertIn('LoRA/' + file, held)
        self.assertTrue(any(name.startswith('畫風/水彩') for name in held), held)
        self.assertIsNone(call('/api/backup')[1]['done'], 'that was only a small one')

    @unittest.skipIf(secret.available(), 'needs Windows')
    def test_what_the_page_can_say_about_the_style_in_use_and_about_an_empty_choice(self):
        self.env.start()
        call, path = self.env.call, '/api/backup/delete'
        loras = self.env.folder / 'comfy' / 'output' / 'loras'
        loras.mkdir(parents=True, exist_ok=True)

        def use(name):
            file = f'{name}-v1-100.safetensors'
            (loras / file).write_bytes(b'weights of ' + name.encode())
            style = {'name': name, 'text': '畫法', 'lora': file, 'loras': [{'file': file, 'strength': 1}]}
            self.assertEqual((call('/api/styles/save', style)[0], call('/api/backup/style', style)[0]), (200, 200))
        call('/api/backup', {'folder': str(self.there), 'daily': False})
        use('甲')
        self.assertEqual(call('/api/backup')[1]['last']['file'], '甲-v1-100.zip')
        call('/api/backup/password', {'password': WORD})
        call('/api/backup/now', {})
        now = self.rest()
        self.assertEqual(((self.there / '甲-v1-100.zip').exists(), now['last']['file']), (False, '甲-v1-100'), 'it names no file that is gone')
        use('乙')
        last = self.until(lambda told: not told['running'] and told['last'] and told['last']['file'].startswith('乙'))['last']
        self.assertEqual((last['file'], last['left']), ('乙-v1-100', []), 'told when it lies there locked')
        # The ticks say what goes there. The page says when that leaves the style out.
        call('/api/backup', {'skip': ['loras']})
        use('丙')
        self.assertEqual(self.until(lambda told: not told['running'] and told['last'] and told['last']['file'].startswith('丙'))['last']['left'], ['loras'])
        call('/api/backup', {'skip': ['loras', 'styles']})
        before = tree(self.there)
        use('丁')
        now = call('/api/backup')[1]
        self.assertEqual((now['last']['file'], now['last']['left'], now['running'], tree(self.there)), ('丁-v1-100', ['styles', 'loras'], None, before))
        # Nothing is ticked, so nothing begins after all is deleted.
        call('/api/backup', {'skip': list(daily.ITEMS)})
        plan = call(path, {'all': True})[1]
        out = call(path, {'all': True, 'again': True, 'confirm': plan['confirm']})[1]
        now = call('/api/backup')[1]
        self.assertEqual((out['begun'], now['running'], now['done'], now['last'], {*tree(self.there)} - {daily.README}), (False, None, None, None, set()))
        call('/api/backup', {'skip': []})
        call('/api/backup/now', {})
        self.rest()
        plan = call(path, {'all': True})[1]
        self.assertTrue(call(path, {'all': True, 'again': True, 'confirm': plan['confirm']})[1]['begun'])
        done = self.rest()['done']
        self.assertEqual((done['named'], done['bared'], done['exposed']), (0, 0, 0))
        shutil.move(self.there, self.root / 'away')
        self.assertEqual(call('/api/backup?all=1')[1]['away'], True)
        shutil.move(self.root / 'away', self.there)
        self.assertEqual(call('/api/backup?all=1')[1]['away'], False)
        # A new computer. The password that is typed for a restore is not kept, so what comes back would go out without a lock tomorrow. It says so.
        self.env.stop()
        date = daily.dates(self.there)[0]
        self.env = Environment(self.root, 'two')
        self.env.start()
        call = self.env.call
        self.assertTrue(call('/api/backup', {'folder': str(self.there)})[1]['daily'])
        inside = call('/api/backup/dates/' + date.replace(' ', '%20'))[1]
        wanted = {'date': date, 'wanted': [*(g['kind'] for g in inside['kinds']), *(x['at'] for x in inside['private'])], 'password': WORD}
        call('/api/backup/restore', wanted)
        restored = self.until(lambda told: told['restored'] and not told['running'])['restored']
        self.assertFalse(restored['failed'], restored)
        self.assertIn('沒有存下密碼，所以之後自動備份時，畫風、訓練、LoRA 和設定會直接放過去，沒有加密', restored['text'])
        call('/api/backup/password', {'password': WORD})
        self.until(lambda told: not told['running'])
        call('/api/backup/restore', wanted)
        self.assertNotIn('沒有存下密碼', self.until(lambda told: told['restored'] and not told['running'])['restored']['text'])

    def test_what_was_missed_is_made_up_after_the_start(self):
        self.training('水彩')
        self.place.mkdir(parents=True)
        (self.place / 'settings.json').write_text(json.dumps({'folder': str(self.there), 'daily': True, 'tried': time.time() - 3 * 86400}), 'utf-8')
        self.env.start()
        told = self.rest()
        self.assertEqual((told['failed'], told['warning']['id'], len(list((self.there / '訓練').iterdir()))), (None, 'bare', 1))

    @unittest.skipIf(secret.available(), 'needs Windows')
    def test_the_daily_backup_includes_videos_even_after_the_models_were_removed(self):
        film = self.place.parent / 'videos' / 'sea'
        film.mkdir(parents=True)
        (film / 'about.json').write_text(json.dumps({'id': 'sea', 'state': 'done', 'picture': False}))
        (film / 'video.mp4').write_bytes(b'film')
        with mock.patch.multiple(auto, PLACE=self.place, STATE=self.place / daily.CHOICES):
            auto.remember(folder=str(self.there), daily=True, skip=[name for name in daily.ITEMS if name != 'videos'])
            auto.keep_password(WORD)
        self.env.start()
        self.assertIsNone(self.rest()['failed'])
        date, = daily.dates(self.there)
        entry, = daily.list_of(self.there, date)['files']
        self.assertEqual((entry['kind'], entry['private'], entry['files']), ('影片', True, 1))
        self.assertEqual(locked_in(self.there / entry['at'])['影片/sea/video.mp4'], b'film')
        shutil.rmtree(film.parent)
        self.assertNotIn('videos', [item['id'] for item in self.env.call('/api/backup?all=1')[1]['items']])
        self.assertEqual(self.env.call('/api/backup/restore', {'date': date, 'wanted': ['影片']})[0], 200)
        restored = self.until(lambda told: told['restored'] and not told['running'])['restored']
        self.assertIn('還沒開啟影片功能', restored['text'])
        self.assertEqual((film / 'video.mp4').read_bytes(), b'film')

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
        self.assertEqual(ask('/api/backup', {'folder': str(self.there), 'private': {'家人': True}})[1]['daily'], True)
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
        self.assertEqual({x['id']: x['files'] for x in everything['items']}, {'styles': 0, 'training': 2, 'loras': 0, 'history': 1, 'pictures': 1, 'settings': 1, 'results': 0})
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

    def test_the_workbench_ends_right_after_something_private_came_back(self):
        self.training('家人', SEEN)
        self.env.start()
        call, home = self.env.call, self.env.folder / 'data' / 'style-training' / '家人'
        call('/api/backup', {'folder': str(self.there), 'private': {'家人': True}})
        call('/api/backup/password', {'password': WORD})
        call('/api/backup/now', {})
        self.assertEqual(self.rest()['done']['waits'], 0)
        # Another computer, that knows nothing of it.
        self.env.board.kill()
        shutil.rmtree(home)
        shutil.rmtree(self.place)
        self.env.board.start()
        call('/api/backup', {'folder': str(self.there)})
        date = call('/api/backup/dates')[1]['dates'][0]
        wanted = [x['at'] for x in call('/api/backup/dates/' + date.replace(' ', '%20'))[1]['private']]
        self.assertEqual(call('/api/backup/restore', {'date': date, 'wanted': wanted, 'password': WORD})[0], 200)
        end = time.monotonic() + 100
        while not home.is_dir() and time.monotonic() < end:
            time.sleep(.002)
        self.env.board.kill()
        self.assertTrue(home.is_dir())
        self.env.board.start()
        self.assertEqual({x['name']: x['private'] for x in call('/api/backup?all=1')[1]['names']}, {'家人': True})
        call('/api/backup/now', {})
        self.assertEqual(self.rest()['done']['waits'], 1, 'and there is no password on this one')
        for name, data in tree(self.there).items():
            self.assertNotIn('家人', name)
            self.assertNotIn(SEEN.encode(), data)

    def cut_off(self, password=''):
        """A restore of two trainings, and the workbench ends in the middle of it. Returns (what was chosen, where they were)."""
        home, call = self.env.folder / 'data/style-training', self.env.call
        date = call('/api/backup/dates')[1]['dates'][0]
        wanted = [x['at'] for x in call('/api/backup/dates/' + date.replace(' ', '%20'))[1]['private']] + ['訓練/水彩']
        for name in ('水彩', '家人'):
            shutil.rmtree(home / name)
        with mock.patch.object(daily, 'PLACE', self.place), daily.alone(threading.Event()):  # It waits here, however fast this computer is.
            self.assertEqual(call('/api/backup/restore', {'date': date, 'wanted': wanted, 'password': password})[1]['running']['do'], 'restore')
            end, said = time.monotonic() + 10, ''
            while '"restoring": {' not in said and time.monotonic() < end:
                time.sleep(.02)
                with contextlib.suppress(PermissionError):  # It is written right now.
                    said = (self.place / 'settings.json').read_text('utf-8')
            self.assertIsNone(self.env.call('/api/backup')[1]['cut'], 'it runs')
            self.env.board.kill()
        return {'date': date, 'wanted': wanted}, home

    def two_backed_up(self):
        """Two trainings, and one of them is locked."""
        self.training('水彩')
        self.training('家人', SEEN)
        self.env.start()
        call = self.env.call
        call('/api/backup', {'folder': str(self.there), 'daily': False, 'private': {'家人': True}})
        call('/api/backup/password', {'password': WORD})
        call('/api/backup/now', {})
        self.rest()
        return call

    def cut(self):
        """(date and items, whether it goes on by itself, what the page says)"""
        told = self.env.call('/api/backup')[1]['cut']
        return told and ({k: told[k] for k in ('date', 'wanted')}, told['alone'], told['text'])

    @unittest.skipIf(secret.available(), 'needs Windows')
    def test_a_restore_that_the_workbench_cut_off(self):
        call = self.two_backed_up()
        was = tree(self.env.folder / 'data/style-training')
        # The password is kept on this computer, so it goes on by itself.
        chosen, home = self.cut_off()
        self.env.board.start()
        self.assertEqual(self.cut()[:2], (chosen, True))
        done = self.until(lambda told: told['restored'])
        self.assertEqual((done['cut'], done['restored']['failed'], tree(home)), (None, False, was), done)
        # The folder is not there, such as a cloud drive that comes later.
        self.cut_off()
        self.there.rename(away := self.there.with_name('away'))
        self.env.board.start()
        time.sleep(12)
        self.assertEqual(self.cut()[:2], (chosen, False))
        self.assertIn('連得上', self.cut()[2])
        away.rename(self.there)
        self.assertEqual((self.until(lambda told: told['restored'])['restored']['failed'], tree(home)), (False, was))
        # One that was typed is never kept. So the page has to ask for it.
        (self.place / daily.PASSWORD).unlink()
        self.cut_off(WORD)
        for path in self.place.rglob('*'):
            self.assertFalse(path.is_file() and WORD in path.read_text('utf-8', 'replace'), path)
        self.env.board.start()
        time.sleep(12)
        told = call('/api/backup')[1]
        self.assertEqual((self.cut()[:2], told['running'], told['restored']), ((chosen, False), None, None))
        self.assertIn('再輸入一次密碼', self.cut()[2])
        # A wrong one restores nothing, so what was chosen stays there.
        call('/api/backup/restore', {**chosen, 'password': 'not this one'})
        self.assertIn('密碼不對', self.until(lambda told: told['restored'])['restored']['text'])
        self.assertEqual((self.cut()[:2], '再輸入一次密碼' in self.cut()[2], tree(home)), ((chosen, False), True, {}))
        self.assertFalse(call('/health')[1]['busy'], 'it holds up no restart')
        self.assertEqual(call('/api/backup/restore', {**chosen, 'password': WORD})[0], 200)
        done = self.until(lambda told: told['restored'])
        self.assertEqual((done['cut'], done['restored']['failed'], tree(home)), (None, False, was), done)

    @unittest.skipIf(secret.available(), 'needs Windows')
    def test_a_restore_that_an_older_release_may_have_done_does_not_run_by_itself(self):
        call = self.two_backed_up()
        chosen, home = self.cut_off()
        with mock.patch.object(daily, 'PLACE', self.place), daily.alone(threading.Event()):  # The process that restored has ended too.
            pass
        shutil.rmtree(self.place / daily.WORK, ignore_errors=True)  # So does an older release when it starts, and it leaves the note as it is.
        self.env.board.start()
        time.sleep(15)
        self.assertEqual((self.cut()[:2], call('/api/backup')[1]['restored'], tree(home)), ((chosen, False), None, {}), 'nothing that was deleted since then comes back')
        self.assertIn('按「還原勾選的」', self.cut()[2])
        self.assertEqual(call('/api/backup/restore', {**chosen})[0], 200)
        self.until(lambda told: told['restored'])
        self.assertEqual((self.cut(), sorted(p.name for p in home.iterdir()), (self.place / daily.WORK).exists()), (None, ['家人', '水彩'], False))

    @unittest.skipIf(secret.available(), 'needs Windows')
    def test_a_restore_that_was_cut_off_can_be_given_up(self):
        call = self.two_backed_up()
        chosen, _ = self.cut_off()
        (self.there / daily.LISTS / f"{chosen['date']}.zip").unlink()
        settings = self.place / 'settings.json'
        now = json.loads(settings.read_text('utf-8'))
        old = time.time() - 30 * 86400
        settings.write_text(json.dumps({**now, 'daily': True, 'since': old, 'tried': time.time(), 'done': {**now['done'], 'moment': old}, 'failed': {'count': 9, 'text': '連不上。', 'time': '12-01'},
                                        'again': time.time() + 9e6}), 'utf-8')
        self.env.board.start()
        self.assertIn('30 天沒有備份', call('/api/backup')[1]['warning']['text'], 'it hides no other warning')
        # It cannot work any more. It says so once, and does not try for ever.
        self.assertTrue(self.until(lambda told: told['restored'])['restored']['failed'])
        self.assertEqual(self.cut()[:2], (chosen, False))
        self.assertIn('按「還原勾選的」', self.cut()[2])
        time.sleep(22)
        self.assertEqual((self.cut()[1], call('/api/backup')[1]['running']), (False, None))
        self.assertEqual((call('/api/backup/stop', {})[0], self.cut()), (200, None))
        self.assertIn('30 天沒有備份', call('/api/backup')[1]['warning']['text'])
        self.env.board.kill()
        self.env.board.start()
        self.assertIsNone(self.cut())

    def test_the_next_one_waits_for_the_one_that_a_workbench_left_behind(self):
        order, stop = [], threading.Event()
        def second():
            with daily.alone(stop):
                order.append('second')
        with daily.alone(threading.Event()):
            follower = threading.Thread(target=second)
            follower.start()
            time.sleep(.6)
            order.append('first')
        follower.join(10)
        self.assertEqual(order, ['first', 'second'])
        with daily.alone(threading.Event()):  # A press on stop ends the waiting too.
            stop.set()
            with self.assertRaises(daily.Stopped), daily.alone(stop):
                pass

    def test_it_stops_and_goes_on_and_a_picture_does_not_wait(self):
        out = self.env.folder / 'comfy' / 'output'
        out.mkdir(parents=True)
        for n in range(260):
            (out / f'NoctQ_Wide_{n:032x}_00001_.png').write_bytes(os.urandom(500_000))
        def held():
            return [name for file in (self.there / '私人').iterdir() for name in locked_in(file) if name.startswith('圖片/')]
        self.env.start()
        self.env.call('/api/backup', {'folder': str(self.there)})
        self.env.call('/api/backup/password', {'password': WORD})
        self.env.call('/api/backup/now', {})
        jid, end, file = self.env.submit(), time.monotonic() + 400, None
        while not file:  # The settings, the list to install, the history and the first package are there, and the second one is on its way. A file that is being read gets no other name on Windows, so the backup waits there, however fast this computer is.
            self.assertLess(time.monotonic(), end)
            with contextlib.suppress(OSError):
                for half in self.there.glob('.*.part') if len([*(self.there / '私人').glob('*')]) > 3 else ():
                    file = half.open('rb')
                    if os.fstat(file.fileno()).st_size < 1_000_000:
                        file = file.close()
        self.env.call('/api/backup/stop', {})
        file.close()
        self.until(lambda told: not told['running'])
        self.assertEqual(self.env.wait(jid)['status'], 'done', 'a picture is made meanwhile')
        some = held()
        self.assertTrue(0 < len(some) < 260, len(some))
        self.assertEqual(len(some), len({*some}))
        # The workbench ends in the middle of the next one, and the start after that goes on with it.
        self.env.call('/api/backup/now', {})
        self.until(lambda told: told['running'] and told['running']['text'] == '圖片' or told['done'])
        self.env.board.kill()
        self.env.board.start()
        self.until(lambda told: told['done'] and not told['running'])
        self.assertEqual((len({*held()}), (self.there / '圖片').exists()), (261, False))
        self.assertEqual([p.name for p in self.there.iterdir() if p.is_file()], ['讀我.txt'])



class Checking(Bench):
    """Older files are read again, because a disk or a cloud drive can damage them after they were stored. Nothing in the backup changes by that."""
    PASS = {'password': WORD, 'lock': 'a'}

    def setUp(self):
        super().setUp()
        self.enterContext(mock.patch.object(daily, 'REREAD', -1e12))  # Every file has its turn every time.

    def look(self, tick=lambda **news: None):
        before = tree(self.there)
        out = daily.read_again(str(self.there), tick)
        self.assertEqual(tree(self.there), before, 'the backup is as it was')
        return out['checked'], out['damaged']

    def damage(self, path):
        """Another byte in the middle. Its size and its time say nothing."""
        about, data = path.stat(), bytearray(path.read_bytes())
        data[len(data) // 2] ^= 255
        path.write_bytes(data)
        os.utime(path, ns=(about.st_atime_ns, about.st_mtime_ns))
        return f'{path.parent.name}/{path.name}'

    def pack(self):
        return self.there / next(iter(self.inside_of('圖片')))

    def test_damage_is_told_until_the_file_is_gone_and_then_a_backup_stores_it_anew(self):
        self.job(1, '一隻狐狸')
        self.back_up()
        many, hurt = self.look()
        self.assertEqual((many, hurt), (len([name for name in self.names() if not name.startswith(('備份清單', '讀我'))]), 0))
        pack = self.pack()
        at = self.damage(pack)
        for _ in range(2):
            self.assertEqual(self.look(), (many, 1))
            self.assertEqual(daily.damaged(str(self.there)), {at.lower(): at})
        pack.unlink()  # As the person does it on the page.
        self.assertEqual(daily.damaged(str(self.there)), {})
        self.back_up()
        self.assertEqual(self.look()[1], 0)
        self.move_to('two')
        self.assertFalse(self.restore()['failed'])
        self.assertEqual((self.out / f'NoctQ_Wide_{1:032x}_00001_.png').read_bytes(), b'picture 1')

    def test_a_file_without_a_password_and_the_same_name_once_more(self):
        self.style('水彩', 'a.safetensors')
        self.back_up(password=None, lock=None)
        lora = self.there / daily.WEIGHTS / 'a.safetensors'
        self.damage(lora)
        self.assertEqual(self.look()[1], 1)
        lora.unlink()
        self.back_up(password=None, lock=None)
        os.utime(lora, ns=(1, 1))  # Another file, whatever the time of the source was.
        self.assertEqual(daily.damaged(str(self.there)), {}, 'the new one is not taken for the damaged one')
        self.assertEqual(self.look()[1], 0)

    def test_an_index_and_an_older_date_count_too(self):
        self.job(1, '一隻狐狸')
        self.back_up()
        self.damage(self.there / daily.list_of(self.there, daily.dates(self.there)[0])['index']['at'])
        self.job(2, '一隻貓')
        self.back_up(old='all')
        self.assertEqual(self.look()[1], 1)

    def test_every_file_has_its_turn(self):
        self.filled()
        with mock.patch.object(daily, 'REREAD', 1e12):  # The backup itself looks at nothing.
            self.back_up()
        week = time.mktime((2026, 1, 9, 0, 0, 0, 0, 0, -1))
        with mock.patch.object(daily, 'REREAD', 30 * 86400):
            with mock.patch.object(daily.time, 'time', return_value=week):
                self.assertEqual(self.look()[0], 0, 'they were read when they were stored')
            with mock.patch.object(daily, 'CHECK', 1), mock.patch.object(daily.time, 'time', return_value=week + 30 * 86400):
                files = len(daily.learned(str(self.there), {at.lower(): info for at, info in daily.stored(self.there)})['files'])
                self.assertGreater(files, 3)
                self.assertEqual([self.look()[0] for _ in range(files + 1)], [1] * files + [0], 'also one that is larger than all that may be read')

    def test_a_file_that_was_cut_off_comes_first(self):
        self.filled()
        self.back_up()
        pack = self.pack()
        pack.write_bytes(pack.read_bytes()[:-9])
        with mock.patch.multiple(daily, CHECK=1, REREAD=1e12):
            self.assertEqual(self.look(), (1, 1))

    def test_one_wrong_look_is_no_damage(self):
        self.job(1, '一隻狐狸')
        self.back_up()
        real, seen = daily.pieces_of, []

        def once(file):
            seen.append(file.name)
            return iter([b'something else']) if seen.count(file.name) == 1 else real(file)
        with mock.patch.object(daily, 'pieces_of', once):
            self.assertEqual(self.look()[1], 0)

    def test_one_that_cannot_be_read_keeps_its_turn(self):
        self.job(1, '一隻狐狸')
        self.back_up()

        def away(file):
            raise daily.Unreadable
        with mock.patch.object(daily, 'pieces_of', away):
            self.assertEqual(self.look(), (0, 0))
        self.assertGreater(self.look()[0], 0)

    def test_a_stop_keeps_what_was_read(self):
        self.filled()
        with mock.patch.object(daily, 'REREAD', 1e12):  # The backup itself looks at nothing.
            self.back_up()
        turns = []

        def tick(**news):
            if news:
                turns.append(news['done'])
            if len(turns) == 3:
                raise daily.Stopped
        self.assertEqual(self.look(tick), (2, 0))
        self.assertEqual(sum('seen' in about for about in daily.checks(str(self.there))['files'].values()), 2)

    def test_a_file_that_is_out_of_sight_for_a_moment_is_not_forgotten(self):
        self.job(1, '一隻狐狸')
        self.back_up()
        pack, away = self.pack(), self.root / 'away.zip'
        at = self.damage(pack)
        pack.rename(away)
        with mock.patch.object(daily, 'REREAD', 30 * 86400):
            self.assertEqual(self.look(), (0, 0))
        away.rename(pack)
        self.assertEqual(self.look()[1], 1)
        self.assertEqual({*daily.damaged(str(self.there))}, {at.lower()})
        pack.unlink()
        self.look()
        self.assertNotIn(at.lower(), daily.checks(str(self.there))['files'], 'but not for ever')

    def test_a_backup_looks_at_older_files_when_it_is_done(self):
        self.filled()
        out = self.back_up()
        self.assertEqual((out['checked'], out['damaged']), (len([name for name in self.names() if not name.startswith(('備份清單', '讀我'))]), 0))
        at = self.damage(self.pack())
        before = tree(self.there)
        for _ in range(2):  # It is told each time, and nothing is stored, mended or deleted.
            out = self.back_up()
            self.assertEqual((out['problem'], out['damaged'], out['files'], out['cleared']), ('', 1, 0, 0))
            self.assertEqual(tree(self.there), before)
        self.assertEqual({*daily.damaged(str(self.there))}, {at.lower()})
        self.assertNotIn('checked', self.back_up(kinds=[daily.LOOKS], others=[daily.HISTORY]), 'somebody waits for a small one')

    def test_a_backup_that_is_stopped_while_it_looks_is_done(self):
        self.filled()
        stop, real = threading.Event(), daily.holds_its_own

        def look(*x):
            stop.set()
            return real(*x)
        with mock.patch.object(daily, 'holds_its_own', look):
            out = self.back_up(stop)
        self.assertEqual((out['stopped'], out['problem'], out['checked']), (False, '', 0))
        self.assertEqual(len(daily.dates(self.there)), 1)
        with mock.patch.object(daily, 'holds_its_own', side_effect=OSError('gone')):
            self.assertEqual(self.back_up()['problem'], '')

    def twice(self):
        """A LoRA that lies there without a lock, and locked once more."""
        self.style('水彩', 'a.safetensors')
        self.back_up(password=None, lock=None, old='all')
        self.back_up(old='all')
        return self.there / daily.WEIGHTS / 'a.safetensors', self.there / next(iter(self.inside_of(daily.WEIGHTS)))

    def test_a_damaged_file_is_no_reason_to_clear_away_the_other_copy(self):
        for old in daily.OLD[:2]:
            with self.subTest(old):
                self.move_to(f'{old} here')
                self.there = self.root / f'{old} there'
                plain, locked = self.twice()
                at = self.damage(locked)
                self.assertEqual(self.look()[1], 1)
                self.back_up(old=old)
                self.assertTrue(plain.is_file(), 'the only whole copy')
                self.assertTrue(locked.is_file(), 'only the person deletes it')
                locked.unlink()
                self.back_up(old=old)
                self.assertFalse(plain.exists(), 'now it lies there locked once more')
                self.assertNotEqual({f'私人/{locked.name}'}, {*self.inside_of(daily.WEIGHTS)})
                self.assertNotIn(at, self.names())

    def test_the_damaged_one_of_two_stays_until_the_person_deletes_it(self):
        for old in daily.OLD[:2]:
            with self.subTest(old):
                self.move_to(f'{old} here')
                self.there = self.root / f'{old} there'
                plain, _ = self.twice()
                self.damage(plain)
                self.assertEqual(self.look()[1], 1)
                self.back_up(old=old)
                self.assertTrue(plain.is_file())

    def test_an_index_that_is_damaged_stays_too(self):
        self.job(1, '一隻狐狸')
        self.back_up()
        index = self.there / daily.list_of(self.there, daily.dates(self.there)[0])['index']['at']
        self.damage(index)
        self.assertEqual(self.look()[1], 1)
        self.job(2, '一隻貓')
        self.back_up(old='newest')
        self.assertTrue(index.is_file())

    def test_another_folder_begins_anew(self):
        self.job(1, '一隻狐狸')
        self.back_up()
        self.damage(self.pack())
        self.assertEqual(self.look()[1], 1)
        self.assertEqual(daily.damaged(str(self.root / 'other')), {})


if __name__ == '__main__':
    unittest.main()
