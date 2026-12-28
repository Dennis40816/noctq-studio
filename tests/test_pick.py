"""Pictures for a training come from a folder of this computer, and nothing in that folder changes."""
import io
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.parse
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_pick as pick
import noctq_places as places
from lab import Environment, picture

SAME = {'NOCTQ_DRIVES': '[]', 'NOCTQ_DOWNLOADS': ''}


def as_it_is(folder):
    return {p.relative_to(folder).as_posix(): (p.stat().st_mtime_ns, p.read_bytes() if p.is_file() else b'') for p in sorted(Path(folder).rglob('*'))}


class Reading(unittest.TestCase):
    """What the server finds on a disk, without a workbench."""

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))

    def draw(self, name, size=(64, 48), **more):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        picture(size).convert('RGB').save(path, **more)
        return path

    def test_a_folder(self):
        for name in ('1.png', '2.JPG', '3.webp', '4.jpeg', '.hidden.png'):
            self.draw(name)
        for name in ('1.TXT', '3.txt', 'alone.txt', 'phone.heic', 'desktop.ini', 'Thumbs.db'):
            (self.root / name).write_bytes(b'x')
        for name in ('街景 練習', '.git', 'folder.png'):
            (self.root / name).mkdir()
        found = pick.look(str(self.root))
        self.assertEqual({f['name']: f.get('hidden', False) for f in found['folders']}, {'街景 練習': False, '.git': True, 'folder.png': False}, 'all of them are there')
        self.assertEqual({p['name']: p['size'] for p in found['pictures']}, {n: (self.root / n).stat().st_size for n in ('1.png', '2.JPG', '3.webp', '4.jpeg')})
        self.assertEqual((found['words'], found['others'], found['path']), (2, 1, str(self.root)))
        self.assertEqual(pick.count(str(self.root)), 4, 'the number beside a folder is the one inside it')
        self.assertEqual((found['trail'][-1], len(found['trail'])), ({'name': self.root.name, 'path': str(self.root)}, len(self.root.parts)))

    def test_the_folders_below_come_along_when_asked(self):
        for name in ('1.png', 'a/1.png', 'a/b/2.jpg', 'c/3.webp', '.git/4.png'):
            self.draw(name)
        (self.root / 'a' / 'b' / '2.txt').write_text('窗邊的人', 'utf-8')
        (self.root / 'c' / 'notes.pdf').write_bytes(b'x')
        if os.name == 'nt':  # It leads back up, and nobody walks in a circle.
            import _winapi
            _winapi.CreateJunction(str(self.root), str(self.root / 'c' / 'round'))
        real = pick.look
        with mock.patch.object(pick, 'look', side_effect=lambda path: (_ for _ in ()).throw(ValueError('打不開')) if path.endswith('shut') else real(path)):
            (self.root / 'shut').mkdir()
            found = pick.all_below(str(self.root), threading.Event())
        self.assertEqual(sorted(p['name'] for p in found['pictures']), sorted(os.path.join(*n.split('/')) for n in ('1.png', 'a/1.png', 'a/b/2.jpg', 'c/3.webp')))
        self.assertEqual((found['words'], found['others'], found['shut'], sorted(f['name'] for f in found['folders'])), (1, 1, 1, ['.git', 'a', 'c', 'shut']))
        ended = threading.Event()
        ended.set()
        self.assertEqual([p['name'] for p in pick.all_below(str(self.root), ended)['pictures']], ['1.png'])

    def test_a_name_may_be_almost_anything(self):
        deep = self.root
        while len(str(deep)) < 420:
            deep = deep / ('很長 的 名字 & 100% #1 [新]' * 3)
        os.makedirs(pick.far(str(deep)))
        picture((64, 48)).save(pick.far(str(deep / '圖 1.png')))
        self.assertGreater(len(str(deep)), 260)
        self.assertEqual([p['name'] for p in pick.look(str(deep))['pictures']], ['圖 1.png'])
        self.assertEqual(pick.count(str(deep)), 1)
        self.assertEqual(Image.open(io.BytesIO(pick.small(str(deep / '圖 1.png')))).size, (64, 48))
        self.assertEqual(pick.read(str(deep / '圖 1.png'), 10**6)[0], '圖 1.png')

    @unittest.skipUnless(os.name == 'nt', 'names of Windows')
    def test_the_ways_to_write_a_path(self):
        share = '\\\\nas\\photos'
        self.assertEqual(pick.far(share + '\\a'), '\\\\?\\UNC\\nas\\photos\\a')
        self.assertEqual(pick.far('Z:\\a'), '\\\\?\\Z:\\a')
        self.assertEqual(pick.far('\\\\?\\Z:\\a'), '\\\\?\\Z:\\a')
        self.assertEqual([s['path'] for s in pick.trail(share + '\\a\\b')], [share + '\\', share + '\\a', share + '\\a\\b'])
        self.assertEqual([(s['name'], s['path']) for s in pick.trail('C:\\Photos\\a')], [('C:', 'C:\\'), ('Photos', 'C:\\Photos'), ('a', 'C:\\Photos\\a')])
        (self.root / 'dot').mkdir()
        os.mkdir(pick.far(str(self.root) + '\\ends with a dot.'))
        self.assertEqual(pick.count(str(self.root) + '\\ends with a dot.'), 0)
        half = str(self.root) + '\\half \ud83d letter'
        os.mkdir(half)
        self.assertIn('half \ud83d letter', [f['name'] for f in pick.look(str(self.root))['folders']])
        self.assertEqual(pick.count(half), 0)

    def test_what_cannot_be_read(self):
        with self.assertRaisesRegex(ValueError, '找不到'):
            pick.look(str(self.root / 'gone'))
        for text in (None, 3, '', 'relative', 'a\0b'):
            with self.assertRaisesRegex(ValueError, '找不到'):
                pick.look(text)
        self.assertIsNone(pick.count(str(self.root / 'gone')))
        with mock.patch.object(pick.os, 'scandir', side_effect=PermissionError(13, 'no')):
            self.assertIsNone(pick.count(str(self.root)))
            with self.assertRaisesRegex(ValueError, '不讓工作台看'):
                pick.look(str(self.root))
        (self.root / 'broken.png').write_bytes(b'nothing')
        with self.assertRaisesRegex(ValueError, '打不開'):
            pick.small(str(self.root / 'broken.png'))
        (self.root / 'secret.txt').write_text('x')
        for ask in (pick.small, lambda path: pick.read(path, 10**6)):
            with self.assertRaises(ValueError):
                ask(str(self.root / 'secret.txt'))

    def test_a_small_picture_stands_upright(self):
        turned = Image.Exif()
        turned[274] = 6
        path = self.draw('camera.jpg', (2000, 1000), exif=turned)
        with Image.open(io.BytesIO(pick.small(str(path)))) as image:
            self.assertEqual((image.format, image.size), ('JPEG', (120, 240)))
        clear = self.root / 'clear.png'
        Image.new('RGBA', (300, 300), (0, 0, 0, 0)).save(clear)
        with Image.open(io.BytesIO(pick.small(str(clear)))) as image:
            self.assertEqual(image.getpixel((5, 5)), (255, 255, 255))

    def test_where_it_begins(self):
        with mock.patch.dict(os.environ, {**SAME, 'NOCTQ_DRIVES': json.dumps([[str(self.root) + os.sep, 'mine']]), 'NOCTQ_DOWNLOADS': str(self.root)}):
            self.assertEqual(pick.starts()['folders'], [{'name': '下載', 'path': str(self.root), 'usual': True}, {'name': f'{self.root} mine', 'path': str(self.root) + os.sep}])
        with mock.patch.dict(os.environ), mock.patch.object(places, '_known', lambda folder: str(self.root)):
            os.environ.pop('NOCTQ_DOWNLOADS', None)
            self.assertEqual([name for name, _ in places.usual()], ['圖片', '桌面', '文件', '下載'])
        with mock.patch.dict(os.environ), mock.patch.object(places, '_known', lambda folder: None):
            os.environ.pop('NOCTQ_DOWNLOADS', None)
            self.assertEqual([name for name, _ in places.usual()], ['我的資料夾'], 'a computer without them')


class Copying(unittest.TestCase):
    """The same through a running workbench."""

    def setUp(self):
        self.lab = Environment(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        self.addCleanup(self.lab.stop)
        self.lab.start()
        self.there = self.lab.downloads / '我的 圖'
        self.there.mkdir()

    def ask(self, address, code=200, **b):
        got = self.lab.call(address, b)
        self.assertEqual(got[0], code, got)
        return got[1]

    def test_a_folder_goes_into_a_training(self):
        name = '水彩'
        at = '/api/training/' + urllib.parse.quote(name)
        self.ask(at + '/create')
        picture((640, 480)).save(self.there / '海邊.png')
        (self.there / '海邊.txt').write_text('\ufeff傍晚的海邊\n', 'utf-8')
        picture((480, 640)).save(self.there / 'b.webp')
        (self.there / 'again.png').write_bytes((self.there / '海邊.png').read_bytes())
        (self.there / 'broken.jpg').write_bytes(b'nothing')
        (self.there / 'empty.png').write_bytes(b'')
        was = as_it_is(self.there)
        start = self.ask('/api/pick/folder')
        self.assertEqual((start['path'], start['folders']), (None, [{'name': '下載', 'path': str(self.lab.downloads), 'usual': True}]))
        self.assertEqual([f['name'] for f in self.ask('/api/pick/folder', path=start['folders'][0]['path'])['folders']], ['我的 圖'])
        found = self.ask('/api/pick/folder', path=str(self.there))
        self.assertEqual((len(found['pictures']), found['words']), (5, 1))
        self.assertEqual(self.ask('/api/pick/count', paths=[str(self.there), str(self.there / 'gone'), 5])['counts'], [5, None, None])
        code, small = self.lab.call('/api/pick/preview', {'path': str(self.there / '海邊.png')}, raw=True)
        self.assertEqual((code, Image.open(io.BytesIO(small)).size), (200, (240, 180)))
        self.assertEqual([p['file'] for p in self.ask(at + '/copy', path=str(self.there / '海邊.png'))['pictures']], ['海邊.png'])
        self.assertEqual(len(self.ask(at + '/copy', path=str(self.there / 'again.png'))['pictures']), 1, 'the same picture is not added twice')
        now = self.ask(at + '/copy', path=str(self.there / 'b.webp'))
        self.assertEqual([(p['file'], p['words']) for p in now['pictures']], [('b.webp', ''), ('海邊.png', '傍晚的海邊')])
        for file, why in (('broken.jpg', '請選 PNG'), ('empty.png', '空白檔案'), ('gone.png', '找不到')):
            self.assertIn(why, self.ask(at + '/copy', 400, path=str(self.there / file))['error'])
        self.assertEqual(self.ask('/api/training/nobody/copy', 404, path=str(self.there / 'b.webp')), {'error': '找不到這個訓練。'})
        kept = self.lab.folder / 'data/style-training' / name
        self.assertEqual((kept / '海邊.png').read_bytes(), (self.there / '海邊.png').read_bytes(), 'as it came')
        self.assertEqual(as_it_is(self.there), was, 'the folder of the person is as it was')

    def test_a_name_with_braces(self):
        at = '/api/training/' + urllib.parse.quote('線稿 {二}')
        self.ask(at + '/create')
        picture((64, 48)).save(self.there / 'a {1}.png')
        self.assertEqual([p['file'] for p in self.ask(at + '/copy', path=str(self.there / 'a {1}.png'))['pictures']], ['a {1}.png'])
        self.assertEqual(self.lab.call(at)[0], 200, 'it opens')
        code, data = self.lab.call(at + '/picture/' + urllib.parse.quote('a {1}.png') + '?whole=1', raw=True)
        self.assertEqual((code, Image.open(io.BytesIO(data)).size), (200, (64, 48)), 'and its picture is there')

    def test_another_site_learns_nothing(self):
        for path in ('/api/pick/folder', '/api/pick/count', '/api/pick/preview', '/api/training/a/copy'):
            for headers in ({'Origin': 'https://example.com'}, {'X-NoctQ-Board': ''}):
                self.assertEqual(self.lab.call(path, {'path': None}, headers=headers)[0], 403, (path, headers))
            self.assertIn(self.lab.call(path, raw=True)[0], (404, 405), 'never with an address alone')
        self.assertEqual(self.lab.call('/api/pick/folder', {}, headers={'Host': 'example.com'})[0], 400)
        for b in ({'path': 5}, {'path': 'x'}):
            self.assertEqual(self.lab.call('/api/pick/folder', b)[0], 400)
        self.assertEqual(self.lab.call('/api/pick/count', {'paths': 'x'})[0], 400)


if __name__ == '__main__':
    unittest.main()
