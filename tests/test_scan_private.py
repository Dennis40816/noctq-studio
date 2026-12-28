"""Scanner rules. Every sample is assembled at run time so this file passes its own scan."""
import contextlib
import io
import subprocess
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'tools')]
import alone  # noqa: E402, F401
import scan_private as scan  # noqa: E402

AT = '@'
USERS = 'Us' + 'ers'


def rules(text, words=()):
    return {rule for _, rule in scan.scan_text(text, [scan.flat(w) for w in words])}


class Rules(unittest.TestCase):
    def check(self, rule, bad, good):
        for text in bad:
            with self.subTest(bad=text[:40]):
                self.assertIn(rule, rules(text))
        for text in good:
            with self.subTest(good=text[:40]):
                self.assertEqual(rules(text), set())

    def test_user_paths(self):
        self.check('user-path',
                   [f'C:\\{USERS}\\someone\\x', f'"C:\\\\{USERS}\\\\someone"', f'd:/{USERS.lower()}/some.one/x',
                    f'/c/{USERS}/someone', f'/{USERS}/someone/x', '/ho' + 'me/someone/x', f'C:\\{USERS}\\username2'],
                   [f'C:\\{USERS}\\<you>\\x', f'C:/{USERS}/you/x', f'C:\\{USERS}\\%USERNAME%', f'C:\\{USERS}\\Public',
                    f'C:\\{USERS}\\$env:USERNAME', 'https://example.com/users/list', '/api/users/list'])

    def test_emails(self):
        self.check('email', [f'a.b+c{AT}mail.net', f'<first{AT}sub.company.co>', f'x{AT}notexample.com'],
                   [f'noreply{AT}anthropic.com', f'1+me{AT}users.noreply.github.com', f'a{AT}example.com',
                    f'git{AT}github.com:o/r.git', '@media (x)', 'uses: actions/checkout@v7.0.1', 'logo@2x'])

    def test_tokens_and_keys(self):
        body = 'aB3' * 14
        self.check('token', ['gh' + 'p_' + body, 'github' + '_pat_' + body, 'h' + 'f_' + body, 's' + 'k-' + body,
                             'AK' + 'IA' + 'A1B2' * 4, 'ey' + 'J' + body + '.ey' + 'J' + body + '.' + body],
                   ['task-' + 'long-name-with-many-parts', 'sha256: ' + 'ab12' * 16])
        self.check('private-key', ['-----BEGIN ' + 'PRIVATE KEY-----', '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----'],
                   ['-----BEGIN ' + 'PUBLIC KEY-----'])
        self.check('assigned-secret', ['pass' + 'word = "abcdef123456"', '"api' + '_key": "zz99zz99zz99"'],
                   ['pass' + 'word = ""', 'api' + '_key = os.environ["KEY"]', 'secret' + ': "please-set-this"'])

    def test_embedded_images(self):
        self.check('embedded-image', ['data:image' + '/png;base64,' + 'A' * 500], ['data:image' + '/png;base64,AAAA'])

    def test_private_words_ignore_case_and_slash_style(self):
        for text in ('x SeCret Place', r'D:\My\Lab', r'"D:\\My\\Lab\\a"', 'd:/my/lab'):
            with self.subTest(text):
                self.assertIn('private-word', rules(text, ['secret place', 'D:/My/Lab']))
        self.assertEqual(rules('nothing here', ['secret place']), set())


class Blobs(unittest.TestCase):
    def names(self, name, blob=b'ok'):
        return {rule for _, rule in scan.scan_blob(name, blob)}

    def test_files_that_never_belong(self):
        for name, rule in {'a.PNG': 'image-file', 'x/h.sqlite3': 'database-file', 'h.sqlite3-wal': 'database-file',
                           'm.gguf': 'model-file', 'k.pem': 'key-file', 'r.log': 'log-file', '.env': 'local-file',
                           '.env.local': 'local-file', 'noctq.local.json': 'local-file',
                           'noctq.local.json.1.bak': 'local-file', '.private-words.local': 'local-file'}.items():
            with self.subTest(name):
                self.assertIn(rule, self.names(name))
        for name in ('a.py', '.env.example', 'noctq.example.json', 'docs/log.md'):
            with self.subTest(name):
                self.assertEqual(self.names(name), set())

    def test_renamed_binaries_are_recognised(self):
        self.assertEqual(self.names('a.txt', b'\x89PNG\r\n\x1a\n'), {'image-file'})
        self.assertEqual(self.names('a.txt', b'RIFF\0\0\0\0WEBPVP8 '), {'image-file'})

    def test_only_bare_pictures_for_the_documents_may_be_published(self):
        start, picture = b'\xff\xd8\xff\xe0\0\x04ab', b'\xff\xda\0\x02data\xff\xd9'
        self.assertEqual(self.names('docs/images/a-b.jpg', start + picture), set())
        self.assertEqual(self.names('board_ui/style-a-b.jpg', start + picture), set())
        for name, blob in (('board_ui/a.jpg', start + picture), ('board_ui/style-a.jpg', start + b'\xff\xe1\0\x04ab' + picture),
                           ('docs/a.jpg', start + picture), ('docs/images/a.png', start + picture), ('docs/images/a.jpg', start + b'\xff\xe1\0\x04ab' + picture),
                           ('docs/images/a.jpg', start + b'\xff\xfe\0\x04ab' + picture), ('docs/images/a.jpg', start + picture + b'more'),
                           ('docs/images/a.jpg', b'\x89PNG\r\n\x1a\n'), ('docs/images/a.jpg', b'\xff\xd8')):
            self.assertEqual(self.names(name, blob), {'image-file'}, (name, blob))
        self.assertEqual(self.names('a.txt', b'SQLite format 3\0'), {'database-file'})
        self.assertEqual(self.names('a.txt', b'a\0b'), {'binary-file'})

    def test_only_the_signs_of_the_page_may_be_png_and_only_when_they_hold_nothing_else(self):
        def part(kind, data=b''):
            return len(data).to_bytes(4, 'big') + kind + data + bytes(4)
        head, picture, end = b'\x89PNG\r\n\x1a\n' + part(b'IHDR', bytes(13)), part(b'IDAT', b'abc'), part(b'IEND')
        self.assertEqual(self.names('board_ui/icon-192.png', head + picture + picture + end), set())
        for name, blob in (('board_ui/icon-a.png', head + picture + end), ('docs/icon-192.png', head + picture + end),
                           ('board_ui/icon-192.png', head + part(b'tEXt', b'prompt') + picture + end), ('board_ui/icon-192.png', head + picture + end + b'more'),
                           ('board_ui/icon-192.png', head + picture), ('board_ui/icon-192.png', head + end)):
            self.assertEqual(self.names(name, blob), {'image-file'}, (name, blob))

    def test_utf16_text_is_read(self):
        self.assertEqual(self.names('a.ps1', f'x{AT}mail.net'.encode('utf-16')), {'email'})


class Repository(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)
        self.git('init', '-q')

    def git(self, *args):
        subprocess.run(['git', '-C', str(self.dir), '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', *args],
                       check=True, capture_output=True)

    def put(self, name, text):
        (self.dir / name).write_text(text, encoding='utf-8')

    def run_scan(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = scan.main(['--root', str(self.dir), *args])
        return code, out.getvalue(), err.getvalue()

    def test_reports_the_place_but_never_the_content(self):
        leak = f'hidden.person{AT}mail.net'
        self.put('中文 檔.md', f'one\ntwo {leak}\n')
        self.put('clean.md', 'fine\n')
        self.git('add', '.')
        code, out, err = self.run_scan()
        self.assertEqual(code, 1)
        self.assertIn('中文 檔.md:2: email', out)
        self.assertNotIn('hidden', out + err)
        self.assertNotIn('clean.md', out)

    def test_staged_content_counts_even_after_a_local_cleanup(self):
        self.put('a.md', f'x{AT}mail.net')
        self.git('add', '.')
        self.put('a.md', 'clean')
        self.assertEqual(self.run_scan()[0], 1)
        self.git('add', '.')
        self.assertEqual(self.run_scan()[0], 0)

    def test_untracked_files_are_optional_and_ignored_files_stay_out(self):
        self.put('.gitignore', 'skip.md\n.private-words.local\n')
        self.git('add', '.')
        self.put('new.md', f'x{AT}mail.net')
        self.put('skip.md', f'x{AT}mail.net')
        self.assertEqual(self.run_scan()[0], 0)
        code, out, _ = self.run_scan('--untracked')
        self.assertEqual((code, out.count('email')), (1, 1))

    def test_word_list_is_local_and_can_be_required(self):
        self.put('a.md', 'project bluebird')
        self.git('add', '.')
        self.assertEqual(self.run_scan()[0], 0)
        self.assertEqual(self.run_scan('--require-words')[0], 2)
        self.put('.private-words.local', '# comment\nBlueBird\n')
        code, out, err = self.run_scan('--require-words')
        self.assertEqual(code, 1)
        self.assertIn('a.md:1: private-word', out)
        self.assertNotIn('bird', (out + err).lower())

    def commit(self):
        self.git('add', '.')
        self.git('-c', 'user.name=x', '-c', f'user.email=1+x{AT}users.noreply.github.com', 'commit', '-qm', 'm')

    def test_a_worktree_uses_the_words_of_the_main_folder(self):
        self.put('.gitignore', '.private-words.local\n/tree/\n')
        self.put('a.md', 'project bluebird')
        self.commit()
        self.git('worktree', 'add', '-q', str(self.dir / 'tree'))
        self.put('.private-words.local', 'bluebird\n')
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            self.assertEqual(scan.main(['--root', str(self.dir / 'tree'), '--require-words']), 1)
        self.assertIn('a.md:1: private-word', out.getvalue())

    def noted(self):
        notes = self.dir / '.git/noctq_scanned.d'
        return {p.name: p.read_text() for p in notes.iterdir()} if notes.is_dir() else {}

    def head(self):
        return subprocess.run(['git', '-C', str(self.dir), 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()

    def test_a_clean_scan_is_noted_for_the_push(self):
        self.put('.gitignore', '.private-words.local\n')
        self.put('a.md', 'fine')
        self.assertEqual(self.run_scan('--commits')[0], 2, 'no commit yet')
        self.commit()
        self.run_scan()
        self.assertEqual(self.noted(), {}, 'the commits were not looked at')
        self.run_scan('--commits')
        first = self.head()
        self.assertEqual(self.noted(), {first: 'no words'}, 'names of persons were not looked for')
        self.put('.private-words.local', 'bluebird\n')
        self.run_scan('--commits')
        self.assertEqual(self.noted(), {first: 'words'})
        self.git('-c', 'user.name=x', '-c', f'user.email=1+x{AT}users.noreply.github.com', 'commit', '-q', '--allow-empty', '-m', f'the same files, x{AT}mail.net')
        self.assertEqual((self.run_scan('--commits')[0], self.noted()), (1, {first: 'words'}), 'a leak in a message is not noted')
        self.git('reset', '-q', '--hard', 'HEAD~1')
        self.put('a.md', 'fine too')
        self.git('add', '.')
        (self.dir / '.git/noctq_scanned.d' / first).unlink()
        self.assertEqual((self.run_scan('--commits')[0], self.noted()), (0, {}), 'what is only in the index is in no commit')
        self.commit()
        self.run_scan('--commits')
        self.assertEqual(self.noted(), {self.head(): 'words'})

    def test_a_change_during_the_scan_is_not_noted(self):
        self.put('a.md', 'fine')
        self.commit()

        def late(root):
            self.put('a.md', f'x{AT}mail.net')
            self.git('add', '.')
            return iter(())
        with unittest.mock.patch.object(scan, 'commit_texts', late):
            self.assertEqual(self.run_scan('--commits')[0], 0)
        self.assertEqual(self.noted(), {})

    def test_an_empty_list_does_not_hide_the_one_of_the_main_folder(self):
        self.put('.gitignore', '.private-words.local\n/tree/\n')
        self.put('a.md', 'project bluebird')
        self.commit()
        self.git('worktree', 'add', '-q', str(self.dir / 'tree'))
        self.put('.private-words.local', 'bluebird\n')
        self.put('tree/.private-words.local', '# nothing\n')
        self.assertEqual(scan.words_file(self.dir / 'tree').resolve(), (self.dir / '.private-words.local').resolve())

    def test_commit_authors_are_checked(self):
        self.put('a.md', 'fine')
        self.git('add', '.')

        def commit(address):
            self.git('-c', 'user.name=x', '-c', f'user.email={address}', 'commit', '-q', '--allow-empty', '-m', 'm')
        commit(f'1+x{AT}users.noreply.github.com')
        self.assertEqual(self.run_scan('--commits')[0], 0)
        commit(f'x{AT}mail.net')
        code, out, _ = self.run_scan('--commits')
        self.assertEqual((code, out.count('commit ')), (1, 1))

    def test_only_the_account_itself_may_hold_a_private_word(self):
        for name, address, fine in (('Kestrel9', f'1+Kestrel9{AT}users.noreply.github.com', True), ('Kestrel9', f'Kestrel9{AT}users.noreply.github.com', True),
                                    ('Kestrel Smith', f'1+Kestrel9{AT}users.noreply.github.com', False), ('x', f'1+Kestrel9{AT}users.noreply.github.com', False),
                                    ('Kestrel9', f'1+Kestrel9{AT}example.com', False)):
            self.assertEqual(scan.is_account(name, address), fine, (name, address))

    def test_files_may_name_the_account_but_not_the_person(self):
        self.put('.gitignore', '.private-words.local\n')
        self.put('.private-words.local', 'kestrel\n')
        self.put('LICENSE', 'Copyright Kestrel9\nhttps://github.com/Kestrel9/noctq\n')
        self.git('add', '.')
        self.assertEqual(self.run_scan()[1].count('private-word'), 2, 'nobody has published yet')
        self.git('-c', 'user.name=Kestrel9', '-c', f'user.email=1+Kestrel9{AT}users.noreply.github.com', 'commit', '-qm', 'first')
        self.assertEqual(self.run_scan()[0], 0)
        self.put('a.md', 'Kestrel\nKestrel99\nmy-Kestrel9-folder\nKestrel9 is Kestrel\n')
        self.git('add', '.')
        self.assertEqual(self.run_scan()[1].count('a.md:'), 4)

    def test_outside_a_repository_is_an_error_not_a_pass(self):
        with tempfile.TemporaryDirectory() as folder:
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(scan.main(['--root', folder]), 2)


if __name__ == '__main__':
    unittest.main()
