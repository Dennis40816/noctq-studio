"""What makes the workbench quick on another device, and what must not change by it."""
import gzip
import json
import re
import shutil
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import lab
from lab import Environment, picture, png
from test_phone import NAME

KEPT = 'private, max-age=31536000, immutable'


class Fast(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = Path(cls.enterClassContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        cls.web = folder / 'web'  # Its own copy of the page, so that a test can bring an update.
        shutil.copytree(lab.ROOT / 'board_ui', cls.web)
        cls.main = Environment(folder, tailscale={})
        cls.main.board.command = [*cls.main.python, '-c', f'import pathlib, sys; sys.path.insert(0, {str(lab.ROOT / "app")!r}); import noctq_board; noctq_board.WEB = pathlib.Path({str(cls.web)!r}); noctq_board.main()']
        cls.addClassCleanup(cls.main.stop)
        cls.main.start()
        cls.main.call('/api/phone', {'on': True})

    def get(self, path, away=True, **headers):
        """What a browser gets, on a phone or on this computer."""
        host = NAME if away else f'127.0.0.1:{self.main.board_port}'
        request = urllib.request.Request(f'http://127.0.0.1:{self.main.board_port}{path}', headers={'Host': host, 'Accept-Encoding': 'gzip, deflate, br', **headers})
        try:
            with lab._open(request, timeout=20) as answer:
                return answer.status, answer.read(), answer.headers
        except urllib.error.HTTPError as exc:
            with exc:
                return exc.code, exc.read(), exc.headers

    def tag(self, away=True):
        """The address of the scripts, as the page names it now."""
        _, page, head = self.get('/', away)
        self.assertEqual(head['Cache-Control'], 'no-store')
        return re.search(rb'/static/board\.js\?v=([0-9a-f]+)"', gzip.decompress(page) if head['Content-Encoding'] else page)[1].decode()

    # ---------- fewer bytes ----------
    def test_only_another_device_gets_it_packed(self):
        jobs = [self.main.wait(self.main.submit(prompt='a red fox ' * 40)) for _ in range(3)]
        for path in ('/api/jobs', '/', '/static/board.js', '/static/board.css'):
            (_, plain, here), (code, packed, there) = self.get(path, away=False), self.get(path)
            self.assertEqual((code, here['Content-Encoding'], there['Content-Encoding'], there['Vary']), (200, None, 'gzip', 'Accept-Encoding'), path)
            self.assertEqual(gzip.decompress(packed), plain, path)
            self.assertLess(len(packed), len(plain) * .6, path)
            self.assertEqual((here['Content-Type'], here['Cache-Control']), (there['Content-Type'], there['Cache-Control']), path)
        self.assertEqual(self.get('/api/jobs', **{'If-None-Match': self.get('/api/jobs')[2]['ETag']})[:2], (304, b''), 'a list without news is still an empty answer')
        code, data, head = self.get('/image/' + jobs[0]['id'])
        self.assertEqual((code, data[:4], head['Content-Encoding']), (200, b'\x89PNG', None), 'a picture is as small as it gets')

    def test_who_does_not_ask_for_it_gets_it_as_it_is(self):
        jid = self.main.wait(self.main.submit(prompt='a red fox ' * 300))['id']
        for path in ('/api/jobs', '/', '/static/board.js', '/static/board.css', '/static/board.js?v=' + self.tag()):
            code, data, head = self.get(path, **{'Accept-Encoding': 'identity'})
            self.assertEqual((code, head['Content-Encoding'], data), (200, None, self.get(path, away=False)[1]), path)
        self.assertEqual(json.loads(self.get('/api/jobs', **{'Accept-Encoding': 'identity'})[1])['jobs'][0]['id'], jid)

    # ---------- what stays in the browser ----------
    def test_a_file_stays_in_the_browser_only_under_its_own_address(self):
        for away in (True, False):
            tag = self.tag(away)
            for name in ('board.js', 'talk.js', 'board.css'):
                self.assertEqual(self.get(f'/static/{name}?v={tag}', away)[2]['Cache-Control'], KEPT, name)
            for other in ('/static/board.js', '/static/board.js?v=0', '/static/board.js?v=', '/static/icon.svg?v=' + tag, '/static/app.webmanifest'):
                self.assertEqual(self.get(other, away)[2]['Cache-Control'], 'no-cache', other)

    def test_after_an_update_the_page_gets_the_new_scripts_at_once(self):
        before = self.tag()
        for away in (True, False):
            self.get(f'/static/board.js?v={before}', away)
        file = self.web / 'board.js'
        old = file.read_bytes()
        self.addCleanup(file.write_bytes, old)
        file.write_bytes(old + b'\n// updated\n')
        for away in (True, False):
            now = self.tag(away)
            self.assertNotEqual(now, before)
            for tag, kept in ((now, KEPT), (before, 'no-cache')):  # A page from before the update still runs. It must not keep the new file under the old address.
                _, data, head = self.get(f'/static/board.js?v={tag}', away)
                self.assertTrue((gzip.decompress(data) if head['Content-Encoding'] else data).endswith(b'// updated\n'))
                self.assertEqual(head['Cache-Control'], kept)

    def test_no_picture_of_the_person_stays_in_the_browser(self):
        jid = self.main.wait(self.main.submit(upload=png(picture())))['id']
        for path in (f'/image/{jid}', f'/image/{jid}?clean=1', f'/reference/{jid}', f'/api/thumb/{jid}', f'/api/thumb/{jid}?w=640', f'/api/thumb/{jid}?of=reference', '/api/jobs'):
            for away in (True, False):
                code, _, head = self.get(path, away)
                self.assertEqual((code, head['Cache-Control']), (200, 'no-store'), path)


if __name__ == '__main__':
    unittest.main()
