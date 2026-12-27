"""The copy of a style that was taken into use: what is in it, where it goes, and what happens while the folder is away."""
import base64
import json
import os
import sys
import tempfile
import time
import unittest
import zipfile
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_autobackup as auto
import noctq_backup as backup
import noctq_config as config
import noctq_training as training
from lab import picture, png


class AutoBackup(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        home, loras, place = self.root / 'style-training', self.root / 'loras', self.root / 'backup'
        for module in (training, backup):
            self.enterContext(mock.patch.multiple(module, HOME=home, LORAS=loras))
        self.enterContext(mock.patch.multiple(auto, HOME=home, PLACE=place, STATE=place / 'settings.json'))
        loras.mkdir()
        (home / '水彩' / auto.RECIPES).mkdir(parents=True)
        (home / '水彩' / auto.RECIPES / '水彩-v2.json').write_text(json.dumps({
            '畫風': '水彩', '訓練': {'步數': 900}, '圖片': [{'檔名': 'mum.png', '描述': '媽媽在廚房'}] * 3, '寫描述': {'描述模型': 'ollama', '描述方向': '寫出她的名字', '必寫項目': '她的名字，髮色'},
            '考題': ['媽媽'], '試畫的 ComfyUI 工作流': {'5': '媽媽'}, '模型': {'VAE': 1}}, ensure_ascii=False), 'utf-8')
        self.file, self.there = '水彩-v2-450.safetensors', self.root / 'cloud' / 'styles'
        (loras / self.file).write_bytes(b'weights')

    def use(self, text='用水彩畫'):
        row = {'file': self.file, 'strength': 1}
        shots = [(backup.COVER, base64.b64decode(png(picture((64, 64)))))]
        auto.prepare(backup.check({'name': '水彩', 'text': text, 'lora': self.file, 'loras': [row]}, shots))
        auto.deliver()

    def names(self):
        return sorted(p.name for p in self.there.iterdir()) if self.there.is_dir() else []

    def test_a_copy_can_be_brought_back_and_holds_nothing_private(self):
        auto.remember(folder=str(self.there))
        self.use()
        self.assertEqual((self.names(), auto.view()['waiting'], auto.view()['last']['file']), (['水彩-v2-450.zip'], 0, '水彩-v2-450.zip'))
        with zipfile.ZipFile(self.there / '水彩-v2-450.zip') as z:
            self.assertEqual(sorted(n.split('/', 1)[1] for n in z.namelist()), sorted(['畫風.json', '畫風圖/預覽.png', '畫風檔/' + self.file, '訓練設定/水彩-v2.json']))
            told = z.read('水彩/訓練設定/水彩-v2.json').decode()
        self.assertEqual(json.loads(told), {'畫風': '水彩', '訓練': {'步數': 900}, '寫描述': {'描述模型': 'ollama'}, '模型': {'VAE': 1}, '圖片張數': 3})
        self.assertNotIn('媽媽', told)
        with (self.there / '水彩-v2-450.zip').open('rb') as f:
            back = backup.unpack(f, 'x')
        self.assertEqual((back['name'], back['lora'], back['training']), ('水彩', self.file, None))

    def test_the_same_is_kept_once_and_nothing_is_replaced(self):
        auto.remember(folder=str(self.there))
        self.use()
        first = (self.there / '水彩-v2-450.zip').read_bytes()
        self.use()
        self.assertEqual(self.names(), ['水彩-v2-450.zip'])
        self.use('用厚的水彩畫')
        self.use('用厚的水彩畫')
        self.assertEqual(self.names(), ['水彩-v2-450-2.zip', '水彩-v2-450.zip'])
        self.assertEqual((self.there / '水彩-v2-450.zip').read_bytes(), first)
        self.assertEqual(auto.waiting(), [])

    def test_an_immediate_copy_can_be_removed_without_the_other_files_beside_it(self):
        auto.remember(folder=str(self.there))
        self.use()
        (self.there / 'notes.txt').write_bytes(b'mine')
        with mock.patch.multiple(auto.daily, PLACE=auto.PLACE, LORAS=training.LORAS, STYLES=self.root / 'styles', HOME=auto.HOME,
                                 FILES=dict.fromkeys(auto.daily.TWIN, training.LORAS)):
            seen = auto.daily.inventory(self.there)
            self.assertEqual([row['at'] for group in seen['folders'] for row in group['rows']], ['水彩-v2-450.zip'])
            request = {'files': ['水彩-v2-450.zip']}
            plan = auto.daily.removal(self.there, request)
            auto.daily.removal(self.there, {**request, 'confirm': plan['confirm']})
        self.assertEqual(self.names(), ['notes.txt'])
        self.assertEqual((training.LORAS / self.file).read_bytes(), b'weights')

    def test_a_folder_that_is_away_gets_its_copies_later(self):
        blocked = self.root / 'cloud'
        blocked.write_text('')  # No folder can be made in here, like on a drive that is not there.
        auto.remember(folder=str(self.there))
        with self.assertLogs(auto.log, 'WARNING'):
            self.use()
        self.assertEqual(auto.view()['waiting'], 1)
        self.assertTrue(auto.view()['problem'])
        blocked.unlink()
        auto.deliver()
        self.assertEqual((self.names(), auto.view()['waiting'], auto.view()['problem']), (['水彩-v2-450.zip'], 0, ''))

    def test_half_a_copy_never_gets_the_name(self):
        auto.remember(folder=str(self.there))
        with mock.patch.object(auto.shutil, 'copyfile', side_effect=lambda a, b: Path(b).write_bytes(Path(a).read_bytes()[:50])), self.assertLogs(auto.log, 'WARNING'):
            self.use()
        self.assertEqual((self.names(), auto.view()['waiting']), ([], 1))

    def test_a_drive_that_tells_the_size_too_late_gets_its_copy(self):
        auto.remember(folder=str(self.there))
        real = Path.stat

        def late(path, **how):
            told = real(path, **how)
            return os.stat_result([*told[:6], told.st_size - 1, *told[7:10]]) if path.suffix == '.part' else told
        with mock.patch.object(Path, 'stat', late):
            self.use()
        self.assertEqual((self.names(), auto.view()['waiting'], auto.view()['problem']), (['水彩-v2-450.zip'], 0, ''))

    def test_damage_in_the_middle_is_noticed(self):
        auto.remember(folder=str(self.there))

        def damaged(source, goal):
            data = bytearray(Path(source).read_bytes())
            data[data.index(b'weights')] ^= 1
            Path(goal).write_bytes(data)
        with mock.patch.object(auto.shutil, 'copyfile', damaged), self.assertLogs(auto.log, 'WARNING'):
            self.use()
        self.assertEqual((self.names(), auto.view()['waiting']), ([], 1))

    def test_what_to_do_with_old_files(self):
        self.assertEqual(auto.view()['old'], 'same', 'also for whoever has a backup already')
        for choice in ('newest', 'all', 'same'):
            auto.remember(**auto.new_settings({'old': choice}))
            self.assertEqual((auto.view()['old'], auto.state()['wanted']), (choice, None), 'the next backup does it, and none begins because of that')
        for wrong in ('', 'none', None, 1, ['all']):
            with self.assertRaises(ValueError):
                auto.new_settings({'old': wrong})
        self.assertNotIn('old', auto.new_settings({'at': '05:00'}))

    def test_with_a_password_the_waiting_copy_is_dropped(self):
        auto.remember(folder=str(self.there))
        with mock.patch.multiple(auto.daily, STYLES=self.root / 'styles', HOME=auto.HOME):
            for how in ({'lock': 'a'}, {'lock': None}):  # A password that Windows cannot read any more, and one from before there were locks.
                auto.remember(wanted=None, **how)
                with mock.patch.object(auto.secret, 'revealed', return_value='' if how['lock'] else 'kept'):
                    self.use()
                    self.assertEqual((self.names(), auto.waiting(), auto.state()['wanted'], auto.view()['last']), ([], [], ['styles', 'loras'], None))
            auto.remember(wanted=['pictures'], daily=True, skip=['loras', 'videos'])
            with mock.patch.object(auto.secret, 'revealed', return_value='kept'):
                self.use()
            self.assertEqual(auto.state()['wanted'], ['styles', 'training', 'history', 'pictures', 'settings', 'results'])

    def test_without_a_folder_nothing_is_copied(self):
        self.assertEqual((auto.view()['folder'], auto.view()['waiting']), ('', 0))
        auto.deliver()
        with mock.patch.object(auto, 'CONFIG', mock.Mock(backup_dir=str(self.there))):
            self.assertEqual(auto.view()['folder'], str(self.there), 'the settings file names the first one')
            self.use()
        with mock.patch.object(auto, 'CONFIG', mock.Mock(backup_dir='D:/elsewhere')):
            self.assertEqual(auto.view()['folder'], 'D:/elsewhere', 'a copy that was made does not fix the folder')
            auto.remember(folder='')
            self.assertEqual(auto.view()['folder'], '', 'and the page has the last word')

    def test_the_settings_file_can_name_a_folder(self):
        self.assertEqual(config.Config({}).backup_dir, '')
        self.assertEqual(config.Config({'backup_dir': str(self.there)}).backup_dir, str(self.there))

    def test_video_choice_and_password_reminder_follow_the_folder_and_the_models(self):
        self.enterContext(mock.patch.multiple(auto.CONFIG, data_dir=self.root, video_models={}))
        self.enterContext(mock.patch.multiple(auto.daily, PLACE=auto.PLACE, HOME=auto.HOME, DB=self.root / 'empty', LORAS=training.LORAS,
                                              FILES=dict.fromkeys(auto.daily.PACKED, self.root / 'empty')))
        self.enterContext(mock.patch.object(auto.secret, 'available', return_value=''))
        self.enterContext(mock.patch.object(auto.secret, 'revealed', return_value=''))
        auto.remember(folder=str(self.there), daily=True, done={'moment': time.time()}, skip=['history', 'pictures'])

        def choices():
            return {item['id']: item for item in auto.whole()['items']}

        self.assertNotIn('videos', choices())
        self.assertFalse(auto.view()['bare'])
        self.assertNotIn('videos', auto.due(auto.state(), time.time()))
        with mock.patch.object(auto.CONFIG, 'video_models', {'unet': 'film'}):
            self.assertTrue(choices()['videos']['on'])
            self.assertIn('videos', auto.due(auto.state(), time.time()))
            self.assertTrue(auto.view()['bareVideos'])
            self.assertIn('沒有影片', auto.warning(auto.state(), time.time())['text'])
            auto.remember(**auto.new_settings({'skip': ['history', 'pictures', 'videos']}))
            self.assertFalse(auto.view()['bare'])
            self.assertNotIn('videos', auto.due(auto.state(), time.time()))
            self.assertIsNone(auto.due({**auto.state(), 'daily': False, 'wanted': ['videos']}, time.time()))
        auto.remember(**auto.new_settings({'skip': []}))
        home = self.root / 'videos' / 'film'
        home.mkdir(parents=True)
        (home / 'about.json').write_text(json.dumps({'state': 'done', 'id': 'film'}))
        (home / 'video.mp4').write_bytes(b'movie')
        self.assertEqual(choices()['videos'], {'id': 'videos', 'on': False, 'files': 1, 'bytes': sum(p.stat().st_size for p in home.iterdir())})
        auto.remember(**auto.new_settings({'skip': []}))
        self.assertEqual(auto.due({**auto.state(), 'wanted': ['videos']}, time.time()), ['videos'])
        with mock.patch.object(auto.secret, 'revealed', return_value='kept'):
            self.assertFalse(auto.view()['bareVideos'])

    def test_a_backup_that_nobody_makes_is_told(self):
        day, now = 86400, time.time()

        def word(**more):
            return auto.switched_off({'folder': str(self.there), 'daily': False, 'since': now - 10 * day, 'done': None, **more}, now)
        self.assertIn('也還沒有備份過', word()['text'])
        self.assertIn('也還沒有備份過', word(since=0)['text'], 'the folder came from the settings file')
        self.assertIsNone(word(since=now - day), 'the choice is new')
        self.assertIsNone(word(done={'moment': now - day, 'time': 'a'}), 'made by hand yesterday')
        self.assertIsNone(word(folder=''))
        self.assertIsNone(word(daily=True), 'the page tells that already')
        late = word(done={'moment': now - 5 * day, 'time': 'a'})
        self.assertIn('每天自動備份沒有打開，已經 5 天沒有備份。', late['text'])
        self.assertNotEqual(late['id'], word(done={'moment': now - 4 * day, 'time': 'b'})['id'], 'it is told once for every backup that was the last')

    def test_damaged_files_are_told(self):
        self.assertIn('有 2 個檔案壞了', auto.damage({'done': {'damaged': 2}})['text'])
        for done in (None, {}, {'damaged': 0}):
            self.assertIsNone(auto.damage({'done': done}))

    def test_which_word_comes_first(self):
        now, day = time.time(), 86400
        done = {'moment': now, 'time': 'a', 'damaged': 2, 'hurt': 'x'}

        def word(**more):
            said = auto.warning({**auto.DEFAULTS, 'folder': str(self.there), 'daily': True, 'since': now - 10 * day, 'done': done, **more}, now)
            return said and said['id'].partition(' ')[0]
        self.assertEqual(word(), 'damaged', 'before the advice to set a password')
        self.assertEqual(word(failed={'count': 3, 'text': ''}), 'failed')
        self.assertEqual(word(done={**done, 'moment': now - 5 * day}), 'failed')
        self.assertEqual(word(done={**done, 'exposed': 1}), 'exposed')
        self.assertEqual((word(daily=False), word(daily=False, done={**done, 'moment': now - 5 * day})), ('damaged', 'off'))
        self.assertIsNone(word(daily=False, done={**done, 'damaged': 0}))

    def test_a_history_that_was_not_copied_is_told_beside_the_backups(self):
        self.assertIsNone(auto.view()['before'])
        with mock.patch.multiple(auto.before, problem='磁碟空間不夠', which='abc'):
            self.assertIn('磁碟空間不夠', auto.view()['before']['text'])


if __name__ == '__main__':
    unittest.main()
