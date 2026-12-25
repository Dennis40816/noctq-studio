"""tools/same.py finds a planted fault of each kind, and none where code only moved. The programs that it compares here are tiny and made up."""
import contextlib
import io
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(ROOT / 'tools')]
import alone  # noqa: E402, F401
import same  # noqa: E402

# The real words stay out of it: a locked file here is no Python at all, so reading it would be noticed at once.
LOCKED = '= = SECRET WORDS = =\n'
BOARD = '''"""The board."""
import json
import logging

from aiohttp import web

import noctq_folders as folders
from noctq_other import load

log = logging.getLogger('noctq-board')
LIMIT = 20
MORE = LIMIT + 1
started = None


def reply(data):
    log.info('%s', LIMIT)
    return web.Response(text=json.dumps(data))


def wants(name):
    return name or '請指定名稱。'


async def listing(req):
    global started
    started = 1
    return reply([load(n) for n in folders.mine() if wants(n)])


def create_app():
    app = web.Application()
    app.add_routes([web.get('/api/jobs', listing), web.post('/api/jobs', listing)])
    app.router.add_get('/api/talk', listing)
    return app


if __name__ == '__main__':
    create_app()
'''
FOLDERS = '''def mine():
    return [load(1)]


def load(n):
    return n * 2
'''
OTHER = '''def load(n):
    return n
'''
SCRIPT = "'use strict';\nconst a=1;\nfunction one(){return a;}\nlet b=one();\nfunction two(){return b;}\ntwo();\n"
# The same program with two more modules. noctq_board takes the names, so everybody else finds them where they were.
WEB = '''import json
import logging

from aiohttp import web

log = logging.getLogger('noctq-board')
LIMIT = 20
''' + BOARD[BOARD.index('\n\ndef reply'):BOARD.index('\n\ndef wants')]
CUT = {'app/noctq_web.py': WEB,
       'app/noctq_board.py': (BOARD[:BOARD.index('\n\ndef reply')] + BOARD[BOARD.index('\n\ndef wants'):]).replace('LIMIT = 20\n', '').replace('import load\n', 'import load\nfrom noctq_web import LIMIT, reply\n').replace('import json\n', ''),
       'board_ui/board.js': None, 'board_ui/board/010-state.js': SCRIPT[:SCRIPT.index('let b')], 'board_ui/board/020-two.js': SCRIPT[SCRIPT.index('let b'):]}


class SameTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.old, self.new = (Path(self.temporary.name) / n for n in ('old', 'new'))
        for folder in (self.old, self.new):
            self.write(folder, {'app/noctq_board.py': BOARD, 'app/noctq_folders.py': FOLDERS, 'app/noctq_other.py': OTHER, 'app/noctq_prompt.py': LOCKED, 'app/noctq_expand.py': LOCKED,
                                'board_ui/board.js': SCRIPT, 'board_ui/talk.js': 'talk();\n', 'board_ui/index.html': '<p>\n', 'board_ui/board.css': 'a{}\n'})

    def write(self, folder, files):
        for name, text in files.items():
            file = folder / name
            if text is None:
                file.unlink()
                continue
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding='utf-8', newline='\n')

    def change(self, name, old, new):
        file = self.new / name
        text = file.read_text(encoding='utf-8')
        self.assertEqual(text.count(old), 1, old)
        file.write_text(text.replace(old, new), encoding='utf-8', newline='\n')

    def found(self, **more):
        """{what differs: the names}, and everything that was printed holds nothing of a locked file."""
        told = io.StringIO()
        with contextlib.redirect_stdout(told):
            found = same.compare(self.old, self.new, **more)
            code = same.tell(found)
        self.assertNotIn('SECRET', told.getvalue())
        differ = {what: names for what, names in found if names}
        self.assertEqual(code, int(bool(differ)))
        self.assertEqual(len(re.findall('^different: ', told.getvalue(), re.M)), len(differ))
        return differ

    def test_two_copies_are_the_same(self):
        self.assertEqual(self.found(), {})

    def test_code_that_only_moved_is_the_same(self):
        self.write(self.new, CUT)
        self.assertEqual(self.found(), {})

    # ---------- a fault in the server ----------
    def test_a_changed_letter(self):
        self.change('app/noctq_board.py', 'name or', 'name and')
        self.assertEqual(self.found(), {'definitions of the server': ['wants is another one']})

    def test_a_lost_and_a_doubled_function(self):
        self.write(self.new, CUT)
        self.change('app/noctq_web.py', 'def reply', 'def replied')
        self.assertEqual(self.found()['definitions of the server'], ['replied is new', 'reply is lost'])
        self.change('app/noctq_web.py', 'def replied', 'def reply')
        self.write(self.new, {'app/noctq_more.py': 'LIMIT = 20\n'})
        self.assertEqual(self.found(), {'definitions of the server': ['LIMIT stands once more']})

    def test_a_name_that_leads_elsewhere(self):
        self.change('app/noctq_board.py', 'from noctq_other import load', 'from noctq_folders import load')
        self.assertEqual(self.found(), {'where the names lead': ['listing in noctq_board: load leads elsewhere']})

    def test_a_name_that_leads_nowhere(self):
        self.write(self.new, CUT)
        self.change('app/noctq_web.py', 'import json\n', '')
        self.assertEqual(self.found(), {'where the names lead': ['reply in noctq_web: json leads elsewhere']})

    def test_something_else_that_is_taken_from_a_module(self):
        self.change('app/noctq_board.py', 'import noctq_folders as folders', 'import noctq_other as folders')
        self.assertEqual(self.found(), {'where the names lead': ['listing in noctq_board: folders.mine leads elsewhere']})

    def test_two_swapped_statements(self):
        self.change('app/noctq_board.py', 'LIMIT = 20\nMORE = LIMIT + 1\n', 'MORE = LIMIT + 1\nLIMIT = 20\n')
        self.assertEqual(self.found(), {'order of what runs at the start': ['noctq_board: LIMIT runs after MORE']})

    def test_another_route_and_another_text(self):
        self.change('app/noctq_board.py', "web.post('/api/jobs'", "web.post('/api/job'")
        self.change('app/noctq_board.py', '請指定名稱。', '請指定名字。')
        differ = self.found()
        self.assertEqual((differ['routes'], differ['texts']), (['post /api/job is new', 'post /api/jobs is lost'], ['a text in wants']))

    def test_a_changed_locked_file_is_named_and_not_read(self):
        self.write(self.new, {'app/noctq_prompt.py': LOCKED + '#\n'})
        self.assertEqual(self.found(), {'locked files': ['noctq_prompt']})

    def test_a_file_that_python_cannot_read_is_named_without_its_words(self):
        self.write(self.new, {'app/noctq_other.py': 'def load(:  # SECRET\n'})
        with self.assertRaises(SystemExit) as stopped:
            same.compare(self.old, self.new)
        self.assertEqual(str(stopped.exception), 'noctq_other.py:1 cannot be read')

    # ---------- who imports whom ----------
    def test_imports_that_must_not_be(self):
        for file, line, said in (('noctq_other', 'import noctq_board\n', ['noctq_other imports noctq_board', 'a circle of imports: noctq_board -> noctq_other -> noctq_board']),
                                 ('noctq_web', 'def late():\n    from noctq_jobs import more\n', ['noctq_web imports noctq_jobs, which is not below it']),
                                 ('noctq_other', 'import noctq_folders\n', ['a circle of imports: noctq_folders -> noctq_other -> noctq_folders'])):
            with self.subTest(said=said):
                self.write(self.new, {f'app/{file}.py': line, 'app/noctq_folders.py': 'import noctq_other\n' if 'noctq_folders' in line else FOLDERS})
                self.assertEqual(list(same.imports(same.Program(self.new))), said)
                shutil.copy(self.old / 'app/noctq_other.py', self.new / 'app/noctq_other.py')
                (self.new / 'app/noctq_web.py').unlink(missing_ok=True)

    # ---------- a fault in the page ----------
    def test_the_page_files_say_every_letter(self):
        self.write(self.new, CUT)
        self.change('board_ui/board/010-state.js', 'a=1', 'a=2')
        self.change('board_ui/index.html', '<p>', '<b>')
        self.write(self.new, {'board_ui/talk.js': None, 'board_ui/new.js': 'x\n'})
        self.assertEqual(self.found(), {'page files': ['board.js', 'index.html', 'new.js', 'talk.js']})

    def test_parts_in_a_wrong_order(self):
        self.write(self.new, {**CUT, 'board_ui/board/010-state.js': CUT['board_ui/board/020-two.js'], 'board_ui/board/020-two.js': CUT['board_ui/board/010-state.js']})
        self.assertEqual(self.found(), {'page files': ['board.js']})

    def test_a_number_that_stands_twice_and_a_file_beside_its_parts(self):
        self.write(self.new, {**CUT, 'board_ui/board/020-more.js': '', 'board_ui/board/020-two - Copy.js': 'x'})
        self.assertEqual(self.found(), {'numbers of the parts': ['board/020 stands twice']})
        self.write(self.new, {'board_ui/board/020-more.js': None, 'board_ui/board.js': SCRIPT})
        self.assertEqual(self.found(), {'numbers of the parts': ['board.js stands beside its parts']})

    @unittest.skipUnless(shutil.which('node'), 'needs Node 22')
    def test_functions_of_the_script_may_move_and_nothing_else(self):
        what = 'board.js, wherever its functions stand'
        for script, said in (("'use strict';\nfunction two(){return b;}\nconst a=1;\nlet b=one();\ntwo();\nfunction one(){return a;}\n", None),
                             (SCRIPT.replace('return b', 'return a'), ['function two is another one']),
                             (SCRIPT.replace('function two(){return b;}\n', ''), ['function two is lost']),
                             (SCRIPT + 'function two(){return b;}\n', ['function two stands once more', 'function two stands 2 times']),
                             (SCRIPT.replace('const a=1;\n', '').replace('let b=one();', 'let b=one();\nconst a=1;'), ['the order of the statements, first at const a']),
                             (SCRIPT.replace('a=1', 'a=2'), ['const a is another one'])):
            with self.subTest(said=said):
                self.write(self.new, {'board_ui/board.js': script})
                self.assertEqual(self.found(moved=True), {what: said} if said else {})
                self.assertEqual(self.found(), {'page files': ['board.js']})

    def test_a_line_of_the_joined_script_leads_to_its_part(self):
        self.write(self.new, CUT)
        self.assertEqual([same.where(self.new / 'board_ui', n) for n in (1, 3, 4, 6, 7)], ['board/010-state.js:1', 'board/010-state.js:3', 'board/020-two.js:1', 'board/020-two.js:3', None])
        self.assertEqual(same.where(self.old / 'board_ui', 4), 'board.js:4')

    # ---------- as a command ----------
    def command(self, *words):
        told = io.TextIOWrapper(io.BytesIO(), encoding='utf-8')
        with mock.patch.object(sys, 'argv', ['same.py', *map(str, words)]), contextlib.redirect_stdout(told), self.assertRaises(SystemExit) as ended:
            same.main()
        told.flush()
        return ended.exception.code or 0, told.buffer.getvalue().decode().replace('\r\n', '\n')

    def test_the_command_says_it_with_its_end_too(self):
        self.assertEqual(self.command(self.old, self.new)[0], 0)
        self.change('app/noctq_board.py', 'name or', 'name and')
        code, told = self.command(self.old, self.new)
        self.assertEqual(code, 1)
        self.assertIn('different: definitions of the server: wants is another one\n', told)
        self.assertEqual(self.command('--where', 4, self.new), (0, 'board.js:4\n'))

    def test_the_imports_of_this_program_are_in_order(self):
        self.assertEqual(self.command('--imports'), (0, 'the imports are in order\n'))


if __name__ == '__main__':
    unittest.main()
