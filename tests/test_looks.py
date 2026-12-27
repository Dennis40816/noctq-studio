"""The styles of the person as folders: what is in one, how it changes, and that nothing gets lost when something goes wrong."""
import base64
import html
import io
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.request
import zipfile
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_backup as backup
import noctq_looks as looks
from lab import Environment, picture, png

RED, BLUE, GREEN = (png(picture((64, 48), color)) for color in ((200, 0, 0), (0, 0, 200), (0, 200, 0)))
FULL = OSError(28, 'No space left on device')


def data(text):
    return base64.b64decode(text)


class Folders(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())) / 'styles'
        self.enterContext(mock.patch.object(looks, 'STYLES', self.home))

    def files(self, folder=None):
        """Everything on the disk: {path: content}. What was thrown away has its own place."""
        top = self.home / folder if folder else self.home
        return {p.relative_to(top).as_posix(): p.read_bytes() for p in top.rglob('*') if p.is_file()}

    def names(self):
        return [x['name'] for x in looks.listed()['styles']]

    def test_a_folder_is_laid_out_like_an_export(self):
        rows = [{'file': 'a-v1-300.safetensors', 'strength': .8, 'text': 'NQA', 'soft': True, 'source': 'E:\\雲端\\a.safetensors'}]
        kept = looks.save({'name': '水彩', 'text': '透明的 [主題]\n', 'soft': True, 'lora': 'a-v1-300.safetensors', 'loras': rows, 'cover': GREEN, 'pictures': [RED, BLUE]})
        files = self.files('水彩')
        self.assertEqual(sorted(files), ['畫風.json', '畫風圖/參考圖-1.png', '畫風圖/參考圖-2.png', '畫風圖/預覽.png'])
        self.assertEqual([files[f'畫風圖/{x}.png'] for x in ('預覽', '參考圖-1', '參考圖-2')], [data(x) for x in (GREEN, RED, BLUE)])
        about = json.loads(files['畫風.json'])
        self.assertEqual({k: about[k] for k in ('name', 'text', 'soft', 'lora', 'loras', 'pictures')}, {
            'name': '水彩', 'text': '透明的 [主題]\n', 'soft': True, 'lora': 'a-v1-300.safetensors', 'loras': rows, 'pictures': ['參考圖-1.png', '參考圖-2.png']})
        self.assertEqual((kept['text'], kept['loras']), ('透明的 [主題]\n', rows), 'the page gets it as it was written')
        # A folder that is packed by hand is an export.
        packed = io.BytesIO()
        with zipfile.ZipFile(packed, 'w') as z:
            for name, content in files.items():
                z.writestr('水彩/' + name, content)
        with mock.patch.multiple(backup, HOME=self.home, LORAS=self.home):
            back = backup.unpack(packed, 'x')
        self.assertEqual((back['name'], back['cover'], back['pictures']), ('水彩', GREEN, [RED, BLUE]))

    def test_any_name_gets_a_folder_and_keeps_itself(self):
        names = ['半\ud83d個', '日/夜: 誰?', '日夜 誰', '結尾.', '結尾', 'NUL', 'CON', '???', 'Ink', 'ink', '[髮色] 風', '長' * 200]
        for name in names:
            looks.save({'name': name, 'text': 'words of ' + name, 'pictures': [RED]})
        self.assertEqual(self.names(), names, 'in the order in which they were made')
        for look in looks.listed()['styles']:
            self.assertEqual(look['text'], 'words of ' + look['name'])
            self.assertEqual(looks.shots(look['name']), [('參考圖-1', data(RED))])
        folders = sorted(p.name for p in self.home.iterdir())
        self.assertEqual(len(folders), len(names))
        self.assertLessEqual({'日夜 誰', '日夜 誰-2', '結尾', '結尾-2', 'style', 'NUL-2', 'Ink', 'ink-2', '長' * 80}, set(folders))

    def test_a_save_changes_only_what_it_brings(self):
        first = looks.save({'name': '水彩', 'text': 'a', 'cover': RED, 'pictures': [RED, BLUE]})
        second = looks.save({'name': '水彩', 'text': 'b', 'version': first['version']})
        self.assertEqual((second['text'], second['cover'], second['pictures']), ('b', first['cover'], first['pictures']), 'the same address, so the browser needs nothing new')
        third = looks.save({'name': '水彩', 'version': second['version'], 'pictures': [GREEN]})
        self.assertEqual((third['text'], third['cover'], [d for _, d in looks.shots('水彩')]), ('b', first['cover'], [data(RED), data(GREEN)]))
        jpeg = io.BytesIO()
        picture((64, 48)).save(jpeg, 'JPEG')
        fourth = looks.save({'name': '水彩', 'version': third['version'], 'cover': base64.b64encode(jpeg.getvalue()).decode()})
        self.assertNotEqual(fourth['cover'], first['cover'])
        self.assertEqual(sorted(self.files('水彩')), ['畫風.json', '畫風圖/參考圖-3.png', '畫風圖/預覽.jpg'], 'nothing of before is left')
        self.assertEqual(looks.save({'name': '水彩', 'version': fourth['version'], 'pictures': []})['pictures'], [])

    def test_the_second_of_two_changes_is_refused(self):
        first = looks.save({'name': '水彩', 'text': 'a'})
        for mine in ({'text': 'b'}, {'cover': RED}, {'pictures': [BLUE]}):
            now = looks.save({'name': '水彩', 'version': first['version'], **mine})
            before = self.files()
            for late in (looks.save, looks.throw_away):
                with self.assertRaises(looks.Changed):
                    late({'name': '水彩', 'text': 'late', 'version': first['version']})
            self.assertEqual(self.files(), before)
            first = now
        with self.assertRaises(looks.Changed):  # Both made a new one.
            looks.save({'name': '水彩', 'text': 'mine'})
        with self.assertRaises(looks.Changed):  # It is gone.
            looks.save({'name': '沒有', 'text': 'a', 'version': 'x'})
        # Only one of many at the same moment gets through.
        got = []

        def write(n):
            try:
                got.append(looks.save({'name': '水彩', 'text': f'{n}', 'version': first['version']})['text'])
            except looks.Changed:
                pass
        threads = [threading.Thread(target=write, args=(n,)) for n in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual((len(got), looks.listed()['styles'][0]['text']), (1, got[0]))

    def test_another_name_moves_the_folder(self):
        first = looks.save({'name': '水彩', 'text': 'a', 'cover': RED})
        looks.save({'name': '油畫', 'text': 'b'})
        with self.assertRaises(looks.Changed):
            looks.save({'was': '水彩', 'name': '油畫', 'version': first['version']})
        second = looks.save({'was': '水彩', 'name': '水彩/夜', 'version': first['version']})
        self.assertEqual((self.names(), second['text']), (['水彩/夜', '油畫'], 'a'), 'it stays in its place in the list')
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), ['水彩夜', '油畫'])
        third = looks.save({'was': '水彩/夜', 'name': '水彩:夜', 'version': second['version']})
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), ['水彩夜', '油畫'], 'the folder can keep its name')
        with mock.patch.object(looks.time, 'sleep'), mock.patch.object(looks, 'move', side_effect=lambda a, b: (_ for _ in ()).throw(PermissionError(13, 'in use')) if a.is_dir() else os.replace(a, b)):
            looks.save({'was': '水彩:夜', 'name': '晨', 'version': third['version']})
        self.assertEqual((self.names(), looks.shots('晨')), (['晨', '油畫'], [('預覽', data(RED))]), 'a folder that is in use keeps its old name, and the style has the new one')

    def test_deleting_moves_the_folder_to_the_trash(self):
        for text in ('a', 'b'):
            kept = looks.save({'name': '水彩', 'text': text, 'pictures': [RED]})
            whole = self.files('水彩')
            self.assertEqual(looks.throw_away({'name': '水彩', 'version': kept['version']}), {'trash': '水彩' + ('' if text == 'a' else '-2')})
            self.assertEqual(self.names(), [])
            self.assertEqual(self.files(f'{looks.TRASH}/水彩' + ('' if text == 'a' else '-2')), whole)
        # The page takes it back. Another style may have its name and its folder by now, and both are kept.
        looks.save({'name': '水彩', 'text': 'c'})
        back = looks.bring_back({'trash': '水彩-2'})
        self.assertEqual((back['name'][:2], back['text'], len(back['pictures'])), ('水彩', 'b', 1))
        self.assertEqual({x['text'] for x in looks.listed()['styles']}, {'b', 'c'})
        self.assertEqual(self.files(back['folder']), whole)
        for trash in ('水彩-2', '..', '../水彩', ''):
            with self.assertRaises(ValueError):
                looks.bring_back({'trash': trash})
        for x in looks.listed()['styles']:
            shutil.rmtree(self.home / x['folder'])
        os.rename(self.home / looks.TRASH / '水彩', self.home / '水彩')
        self.assertEqual(looks.listed()['styles'][0]['text'], 'a', 'the folder can be put back by hand')

    def test_a_write_that_fails_changes_nothing(self):
        first = looks.save({'name': '水彩', 'text': 'a', 'cover': RED, 'pictures': [RED, BLUE]})
        before, change = self.files(), {'name': '水彩', 'text': 'b', 'version': first['version'], 'cover': GREEN, 'pictures': [GREEN]}
        real = os.fsync
        for turn in range(3):  # The disk is full at the first picture, at the second, and at 畫風.json.
            left = [turn]

            def full(number):
                left[0] -= 1
                if left[0] < 0:
                    raise FULL
                real(number)
            with mock.patch.object(looks.os, 'fsync', full), self.assertRaises(OSError):
                looks.save(change)
            self.assertEqual(self.files(), before)
            with mock.patch.object(looks.os, 'fsync', full), self.assertRaises(OSError):
                looks.add({'name': '新的', 'text': 'b', 'cover': GREEN, 'pictures': [GREEN]})
            self.assertEqual((self.files(), [p.name for p in self.home.iterdir()]), (before, ['水彩']), 'and half a new style does not stay')
        # The names are changed after everything is on the disk, 畫風.json last. Until then the pictures of before are the ones that count.
        with mock.patch.object(looks, 'move', side_effect=PermissionError(13, 'in use')), self.assertRaises(PermissionError):
            looks.save(change)
        self.assertEqual(self.files(), before)
        real = os.replace

        def held(a, b):
            if Path(b).name == '畫風.json':
                raise PermissionError(13, 'in use')
            real(a, b)
        with mock.patch.object(looks.os, 'replace', held), mock.patch.object(looks.time, 'sleep'), self.assertRaises(PermissionError):
            looks.save(change)  # The new preview was in its place already.
        self.assertEqual(self.files(), before)
        jpeg = io.BytesIO()
        picture((64, 48)).save(jpeg, 'JPEG')
        with mock.patch.object(looks.os, 'replace', held), mock.patch.object(looks.time, 'sleep'), self.assertRaises(PermissionError):
            looks.save({**change, 'cover': base64.b64encode(jpeg.getvalue()).decode()})  # Under another name than the old one.
        self.assertEqual(self.files(), before)
        self.assertEqual(looks.save(change)['text'], 'b', 'the version is still the same, so the person can simply try again')

    def test_a_power_cut_leaves_the_old_style_or_the_new_one(self):
        first = looks.save({'name': '水彩', 'text': 'a', 'pictures': [RED, BLUE]})
        real, happened = os.replace, []

        class Cut(BaseException):
            pass

        def replace(a, b):
            happened.append(Path(b).name)
            if Path(b).name == '畫風.json':
                raise Cut
            real(a, b)
        with mock.patch.object(looks.os, 'replace', replace), mock.patch.object(Path, 'unlink'), self.assertRaises(Cut):
            looks.save({'name': '水彩', 'text': 'b', 'version': first['version'], 'pictures': [GREEN]})
        self.assertEqual(happened, ['參考圖-3.png', '畫風.json'])
        self.assertIn('水彩/畫風圖/參考圖-3.png', self.files(), 'the new picture is there already')
        now = looks.listed()['styles'][0]
        self.assertEqual((now, looks.shots('水彩')), (first, [('參考圖-1', data(RED)), ('參考圖-2', data(BLUE))]))
        self.assertEqual(looks.save({'name': '水彩', 'text': 'b', 'version': now['version'], 'pictures': [GREEN]})['text'], 'b')
        self.assertEqual(looks.shots('水彩'), [('參考圖-1', data(GREEN))])

    def test_pictures_that_cannot_be_seen_for_a_moment_stay_with_the_style(self):
        looks.save({'name': '水彩', 'text': 'a', 'cover': GREEN, 'pictures': [RED, BLUE]})
        listed = json.loads((self.home / '水彩' / '畫風.json').read_bytes())['pictures']
        self.assertEqual(len(listed), 2)
        shots, away = self.home / '水彩' / '畫風圖', self.home / '水彩' / 'away'

        def everything_back(text):
            about = json.loads((self.home / '水彩' / '畫風.json').read_bytes())
            self.assertEqual((about['text'], about['pictures']), (text, listed))
            self.assertEqual([d for _, d in looks.shots('水彩')], [data(GREEN), data(RED), data(BLUE)])

        # The folder of the pictures is away while only the words change.
        os.rename(shots, away)
        looks.save({'name': '水彩', 'text': 'b', 'version': looks.listed()['styles'][0]['version']})
        shutil.rmtree(shots)
        os.rename(away, shots)
        everything_back('b')
        # It is there and tells nothing: glob() has no word about that, it only finds nothing.
        with mock.patch.object(Path, 'glob', lambda *_: iter(())):
            looks.save({'name': '水彩', 'text': 'c', 'version': looks.listed()['styles'][0]['version']})
        everything_back('c')
        with mock.patch.object(Path, 'glob', lambda *_: iter(())):  # A number that seems to be free must not cost the picture that has it.
            before = looks.listed()['styles'][0]
            with mock.patch.object(looks, 'move', side_effect=FULL), self.assertRaises(OSError):
                looks.save({'name': '水彩', 'version': before['version'], 'pictures': [GREEN]})
        everything_back('c')
        # It cannot be read at all. Then nothing is written.
        real = Path.iterdir

        def refused(path):
            if path.name == '畫風圖':
                raise PermissionError(13, 'in use')
            return real(path)
        version = looks.listed()['styles'][0]['version']
        with mock.patch.object(Path, 'iterdir', refused), self.assertLogs(looks.log, 'WARNING'):
            self.assertEqual(looks.listed()['broken'], ['水彩'])
            self.assertRaises(looks.Changed, looks.save, {'name': '水彩', 'text': 'd', 'version': version})
        everything_back('c')

    def test_a_folder_without_a_list_does_not_get_an_empty_one(self):
        looks.save({'name': '水彩', 'text': 'a', 'pictures': [RED]})
        file, shots, away = (self.home / '水彩' / x for x in ('畫風.json', '畫風圖', 'away'))
        about = json.loads(file.read_bytes())
        del about['pictures']  # As in the file of an export.
        file.write_text(json.dumps(about), 'utf-8')
        os.rename(shots, away)
        looks.save({'name': '水彩', 'text': 'b', 'version': looks.listed()['styles'][0]['version']})
        shutil.rmtree(shots)
        os.rename(away, shots)
        self.assertEqual(looks.shots('水彩'), [('參考圖-1', data(RED))])

    def test_a_folder_that_seemed_to_be_free_is_not_taken(self):
        looks.save({'name': '水彩', 'text': 'a', 'pictures': [RED]})
        before = self.files()
        with mock.patch.object(looks, 'first_free', lambda name, free: name), mock.patch.object(looks, 'everything', dict), self.assertRaises(OSError):
            looks.save({'name': '水彩', 'text': 'b'})
        self.assertEqual(self.files(), before)

    def test_a_file_that_is_held_for_a_moment_is_waited_for(self):
        first = looks.save({'name': '水彩', 'text': 'a'})
        real, refused = os.replace, []

        def replace(a, b):
            if len(refused) < 3:
                refused.append(b)
                raise PermissionError(13, 'in use')
            real(a, b)
        with mock.patch.object(looks.os, 'replace', replace), mock.patch.object(looks.time, 'sleep'):
            self.assertEqual(looks.save({'name': '水彩', 'text': 'b', 'version': first['version']})['text'], 'b')

    def test_what_comes_twice_is_kept_once(self):
        mine = {'name': '水彩', 'text': 'a', 'soft': True, 'loras': [{'file': 'a.safetensors', 'strength': 1}], 'lora': 'a.safetensors', 'cover': RED, 'pictures': [BLUE]}
        first = looks.add(mine)
        before = self.files()
        self.assertEqual(looks.add(json.loads(json.dumps(mine))), first)
        self.assertEqual(self.files(), before)
        # The same name with anything else is another style, and each of them is found again.
        others = [{**mine, 'text': 'b'}, {**mine, 'soft': False}, {**mine, 'lora': None}, {**mine, 'cover': GREEN}, {**mine, 'cover': None}, {**mine, 'pictures': [RED]}, {**mine, 'pictures': [BLUE, RED]},
                  {**mine, 'loras': [{'file': 'a.safetensors', 'strength': .5}]}]
        for _ in range(2):
            self.assertEqual([looks.add(x)['name'] for x in others], [f'水彩-{n}' for n in range(2, 10)])
        self.assertEqual({k: v for k, v in self.files().items() if k in before}, before)
        self.assertEqual(len(self.names()), 9)

    def test_nothing_that_a_browser_held_is_refused(self):
        odd = {'name': '名' * 90, 'text': '長' * 5000 + '\ud83d', 'loras': [{'file': 'sub\\mine.safetensors', 'strength': 3}], 'lora': 'sub\\mine.safetensors',
               'cover': base64.b64encode(b'GIF89a no picture that Pillow knows').decode(), 'pictures': [base64.b64encode(b'\0' * 100).decode()]}
        kept = looks.add(odd)
        self.assertEqual((kept['name'], kept['text'], kept['lora']), (odd['name'], odd['text'], odd['lora']))
        self.assertEqual([d for _, d in looks.shots(kept['name'])], [data(odd['cover']), data(odd['pictures'][0])])
        self.assertEqual(looks.add(odd), kept)

    def test_blank_means_the_same_here_and_in_the_page(self):
        for blank in ('', ' ', '\ufeff', '\u3000\ufeff\n', '\u2029\xa0'):  # trim() in the page leaves nothing of these.
            for part in ({'name': blank, 'text': 'a'}, {'name': 'a', 'text': blank}):
                for write in (looks.add, looks.save):
                    self.assertRaises(ValueError, write, part)
        for sign in ('\x1c', '\x1f', '\x85'):  # It keeps these, so somebody may have such a style. strip() alone takes them for blank.
            kept = looks.add({'name': f'{sign}a\ufeff', 'text': sign})
            self.assertEqual((kept['name'], kept['text']), (f'{sign}a', sign))
            self.assertEqual(looks.add({'name': f'{sign}a', 'text': sign}), kept)

    def test_one_style_that_cannot_be_read_does_not_hide_the_others(self):
        looks.save({'name': '水彩', 'text': 'a', 'pictures': [RED]})
        good = {'name': '好的', 'text': 'b', 'soft': False, 'lora': None, 'loras': [{'file': 'a.safetensors', 'strength': 1, 'text': '', 'soft': False}]}
        bad = {'記號': {**good, 'text': '\ufeff'}, '數字名': {**good, 'name': 5}, '沒有字': {'name': 'x'}, '字串': {**good, 'loras': 'abc'}, '檔名': {**good, 'loras': [{'file': 5}]}, '列': {**good, 'loras': [5]},
               '強度': {**good, 'loras': [{'file': 'a.safetensors', 'strength': '1'}]}, '柔和': {**good, 'soft': 'yes'}, '圖': {**good, 'pictures': 5}, '圖名': {**good, 'pictures': [[]]}, '清單': [good], '空的': None}
        raw = {'斷掉': b'{"name": "a", ', '零': b'', '不是字': b'\xff\xfe\x00', '無限': json.dumps({**good, 'loras': [{'file': 'a', 'strength': float('inf')}]}).encode(), '很大': json.dumps(good).replace('"strength": 1', '"strength": 1' + '0' * 400).encode(),
               '很深': b'[' * 100000}
        for name, content in ({name: json.dumps(value, ensure_ascii=False).encode() for name, value in bad.items()} | raw | {'好的': json.dumps(good).encode()}).items():
            (self.home / name).mkdir()
            (self.home / name / '畫風.json').write_bytes(content)
        before = self.files()
        with self.assertLogs(looks.log, 'WARNING'):
            found = looks.listed()
        self.assertEqual((sorted(x['name'] for x in found['styles']), sorted(found['broken'])), (['好的', '水彩'], sorted([*bad, *raw])))
        json.loads(json.dumps(found, allow_nan=False))  # The page reads this, and one word that is no JSON would end it.
        with self.assertLogs(looks.log, 'WARNING'):
            self.assertEqual(looks.save({'name': '記號', 'text': 'new'})['folder'], '記號-2', 'a new one never takes the folder of a broken one')
            looks.throw_away({'name': '水彩', 'version': next(x['version'] for x in found['styles'] if x['name'] == '水彩')})
        self.assertLessEqual({k: v for k, v in before.items() if not k.startswith('水彩/')}.items(), self.files().items())

    def test_folders_that_somebody_put_there(self):
        looks.save({'name': '水彩', 'text': 'a', 'pictures': [RED]})
        shutil.copytree(self.home / '水彩', self.home / '水彩 - 複製')
        (self.home / '壞的').mkdir()
        (self.home / '壞的' / '畫風.json').write_text('{"name": ', 'utf-8')
        (self.home / '別的').mkdir()  # No style.
        made = self.home / '匯出'
        (made / '畫風圖').mkdir(parents=True)
        (made / '畫風.json').write_text(json.dumps({'name': '匯出', 'text': 'b', 'soft': False, 'lora': None, 'loras': []}), 'utf-8-sig')  # As an export, and saved by an old editor.
        for name, content in (('預覽.png', GREEN), ('參考圖-1.png', RED), ('參考圖-2.png', BLUE)):
            (made / '畫風圖' / name).write_bytes(data(content))
        with self.assertLogs(looks.log, 'WARNING'):
            found = looks.listed()
        self.assertEqual(([x['name'] for x in found['styles']], found['broken']), (['匯出', '水彩', '水彩-2'], ['壞的']))
        self.assertEqual([len(x['pictures']) for x in found['styles']], [2, 1, 1])
        with self.assertLogs(looks.log, 'WARNING'):
            looks.save({'name': '水彩-2', 'text': 'c', 'version': found['styles'][2]['version']})
        self.assertEqual([json.loads((self.home / x / '畫風.json').read_bytes())['text'] for x in ('水彩', '水彩 - 複製')], ['a', 'c'])


class Service(unittest.TestCase):
    """The same through the workbench."""

    def setUp(self):
        self.board = Environment(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        self.addCleanup(self.board.stop)
        self.board.start()

    def send(self, path, code=200, **body):
        got, answer = self.board.call('/api/styles' + path, body)
        self.assertEqual(got, code, answer)
        return answer

    def test_the_page_brings_the_styles_and_an_export_packs_the_folder(self):
        kept = self.send('/save', name='夜/雨', text='<b>"NQY"</b>', cover=GREEN, pictures=[RED, BLUE])
        page = self.board.call('/', raw=True)[1].decode()
        self.assertEqual(json.loads(html.unescape(re.search('data-looks="([^"]*)"', page)[1])), {'styles': [kept], 'broken': []})
        self.assertEqual(self.board.call('/api/styles')[1]['styles'], [kept])
        with urllib.request.urlopen(f'http://127.0.0.1:{self.board.board_port}{kept["cover"]}', timeout=10) as reply:
            self.assertEqual((reply.read(), reply.headers['Content-Type'], reply.headers['Cache-Control']), (data(GREEN), 'image/png', 'private, max-age=31536000, immutable'))
        for path in ('/api/styles/%E5%A4%9C%E9%9B%A8/none.png', '/api/styles/%E5%A4%9C%E9%9B%A8/..%2F%E7%95%AB%E9%A2%A8.json', '/api/styles/..%2Fstyles/a.png'):
            self.assertEqual(self.board.call(path)[0], 404, path)
        braces = self.send('/save', name='{厚塗} 人物', text='a', cover=GREEN, pictures=[RED])
        self.assertEqual([self.board.call(path, raw=True) for path in (braces['cover'], *braces['pictures'])], [(200, data(GREEN)), (200, data(RED))])
        self.send('/delete', name='{厚塗} 人物', version=braces['version'])
        # The page only names the style and what was ticked.
        code, answer = self.board.call('/api/style-pack', {'name': '夜/雨', 'text': '<b>"NQY"</b>', 'soft': False, 'lora': None, 'loras': [], 'training': None})
        self.assertEqual(code, 200, answer)
        with zipfile.ZipFile(io.BytesIO(self.board.call(answer['url'], raw=True)[1])) as z:
            self.assertEqual({n: z.read(n) for n in z.namelist() if '畫風圖' in n}, {'夜雨/畫風圖/預覽.png': data(GREEN), '夜雨/畫風圖/參考圖-1.png': data(RED), '夜雨/畫風圖/參考圖-2.png': data(BLUE)})
            self.assertEqual(json.loads(z.read('夜雨/畫風.json')), {'name': '夜/雨', 'text': '<b>"NQY"</b>', 'soft': False, 'lora': None, 'loras': []})
        self.assertEqual(self.send('/save', 409, name='夜/雨', text='late', version='x')['error'], '另一個分頁已變更範本，請重開這個視窗。')
        self.send('/save', 400, name='夜/雨', text=' ', version=kept['version'])
        self.send('/save', 400, name='沒有字')
        self.send('/save', 400, name='壞圖', text='a', cover='no base64')
        self.send('/delete', 409, name='夜/雨')
        gone = self.send('/delete', name='夜/雨', version=kept['version'])
        back = self.send('/back', **gone)
        self.assertEqual(back['name'], '夜/雨')
        self.send('/back', 400, **gone)
        self.send('/delete', name='夜/雨', version=back['version'])
        self.assertEqual(self.board.call('/api/styles')[1], {'styles': [], 'broken': []})

    def test_the_page_opens_while_nobody_can_see_the_styles(self):
        code = ('from pathlib import Path; from unittest import mock\nimport noctq_board as board, noctq_looks as looks\nlooks.STYLES.mkdir(parents=True, exist_ok=True)\n'
                'with mock.patch.object(Path, "iterdir", side_effect=PermissionError(13, "in use")): page = board.render_page()\nprint(len(page) > 1000, \'data-looks=""\' in page)')
        self.assertEqual(self.board.run(code), 'True True')

    def test_large_pictures_and_a_disk_that_cannot_be_written(self):
        big = base64.b64encode(data(RED) + os.urandom(25 << 20)).decode()  # Larger than what the page takes from the person, as a file from an export may be.
        kept = self.send('/add', name='大圖', text='a', cover=big, pictures=[big, big])
        self.assertEqual(self.board.call(kept['pictures'][1], raw=True)[1], base64.b64decode(big))
        self.send('/delete', name='大圖', version=kept['version'])
        styles = self.board.folder / 'data' / 'styles'
        os.rename(styles, styles.with_name('aside'))
        styles.write_text('')  # No folder can be made in here.
        self.assertIn('沒有變更', self.send('/add', 500, name='水彩', text='a')['error'])
        self.assertEqual(self.board.call('/', raw=True)[0], 200, 'the page opens all the same')


if __name__ == '__main__':
    unittest.main()
