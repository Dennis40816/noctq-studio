"""Find what was forgotten beside a change: a page file that is not listed, a setting without its explanation, a dead link, a test that could reach the daily workbench.

    python tools/check_repo.py                     all checks, about half a second
    python tools/check_repo.py --syntax            also reads every script of the page with Node
    python tools/check_repo.py --locked-since REF  the OWNER-LOCK sections are still the ones of that commit

Each finding says what to do. The tests run the same checks (tests/test_check_repo.py), and so does the hook after every change of a file (tools/guard.py).
A new check belongs here when the same thing went wrong twice. Put a case into the test that it finds, and one that it leaves alone."""
import argparse
import ast
import json
import posixpath
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath
from typing import NamedTuple
from urllib.parse import unquote

sys.path.insert(0, str(Path(__file__).resolve().parent))
import open_lines  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]


class Finding(NamedTuple):
    file: str
    line: int
    says: str

    @property
    def where(self):
        return f'{self.file}:{self.line}' if self.line else self.file


def read(path):
    return path.read_text('utf-8', 'replace') if path.is_file() else ''


def of_git(root, *kinds):
    """The files that everybody else gets, with their exact names. None when this is no folder of Git."""
    if not (Path(root) / '.git').exists():
        return None
    try:
        done = subprocess.run(['git', '-C', str(root), 'ls-files', '-z', *(kinds or ('--cached', '--others')), '--exclude-standard'], capture_output=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except OSError:
        return None
    return None if done.returncode else {n for n in done.stdout.decode('utf-8', 'replace').split('\0') if n}


def line_of(text, at):
    return text.count('\n', 0, at) + 1


def named(root, file, name):
    """The texts in a tuple of a program, without running it."""
    m = re.search(rf'^{name} = (\(.*?\))$', read(root / file), re.M | re.S)
    return ast.literal_eval(m[1]) if m else ()


def page_files(root):
    """A script or a sheet is known in two places. Without the first it is not loaded, and without the second the server answers 404."""
    pages = (('board_ui/index.html', '/static/', 'app/noctq_board.py', 'ASSETS'), ('board_ui/video.html', '/video/', 'app/noctq_video.py', 'FILES'))
    here = {p.name for p in (root / 'board_ui').glob('*') if p.suffix in ('.js', '.css')}
    listed, loaded = {}, {}
    for page, way, program, name in pages:
        listed[name] = named(root, program, name)
        if not listed[name]:
            yield Finding(program, 0, f'找不到 {name} 這份清單。清單改名時，也要改 tools/check_repo.py。')
        text = read(root / page)
        found = [(m[1], line_of(text, m.start())) for m in re.finditer(r'(?:src|href)="' + way + r'([\w-]+\.(?:js|css))[?"]', text)]
        loaded[name] = {n for n, _ in found}
        for file, line in found:
            if file not in here:
                yield Finding(page, line, f'載入了不存在的 board_ui/{file}。')
            if file not in listed[name]:
                yield Finding(page, line, f'{file} 沒有登記在 {program} 的 {name}，伺服器會回答 404。')
        for file in sorted({n for n, _ in found if [f for f, _ in found].count(n) > 1}):
            yield Finding(page, 0, f'{file} 載入了兩次。')
        for file in listed[name]:
            if file not in here:
                yield Finding(program, 0, f'{name} 裡的 {file} 不在 board_ui/。')
    for file in sorted(here):
        for page, way, program, name in pages:
            if file in listed[name] and file not in loaded[name]:
                yield Finding(f'board_ui/{file}', 0, f'登記在 {name}，但 {page} 沒有載入它。')
        if not any(file in names for names in listed.values()):
            yield Finding(f'board_ui/{file}', 0, '還沒有登記。主頁的檔案要加進 board_ui/index.html 和 app/noctq_board.py 的 ASSETS。影片頁的要加進 board_ui/video.html 和 app/noctq_video.py 的 FILES。')


def headers(root):
    """Every file says at its top what it is for, so that no list in the documents has to name them all."""
    for path in sorted([*(root / 'app').glob('*.py'), *(root / 'tools').glob('*.py'), *(root / 'tests').glob('*.py')]):
        if not re.match(r'(?:#[^\n]*\n|\s)*[rR]?("""|\'\'\')', read(path)):
            yield Finding(path.relative_to(root).as_posix(), 1, '第一行要用 docstring 說明這個檔案做什麼。')
    for path in sorted([*(root / 'board_ui').glob('*'), *(root / 'tests').glob('*.cjs'), *(root / 'tests/page').glob('*.mjs')]):
        if path.suffix in ('.js', '.css', '.cjs', '.mjs') and not re.match(r"\s*(?:'use strict';\s*)?(?:/\*|//)", read(path)):
            yield Finding(path.relative_to(root).as_posix(), 1, '開頭要用註解說明這個檔案做什麼。')


def settings(root):
    """Every setting has a default, a value in the example, and a line that explains it."""
    m = re.search(r'^DEFAULTS = (\{.*?^\})', read(root / 'app/noctq_config.py'), re.M | re.S)
    example = json.loads(read(root / 'noctq.example.json') or '{}')
    keys = ast.literal_eval(m[1]) if m else {}
    explained = ' '.join(k + ' ' + str(v) for k, v in example.items() if k.startswith('_'))
    for key in keys:
        if key not in example:
            yield Finding('noctq.example.json', 0, f'少了設定 {key}。它在 app/noctq_config.py 的 DEFAULTS 裡。')
        elif '_' + key not in example and not re.search(rf'(?<![a-z_]){key}(?![a-z_])', explained):
            yield Finding('noctq.example.json', 0, f'設定 {key} 沒有說明。請加一行 "_{key}"。')
    for key in example:
        if not key.startswith('_') and key not in keys:
            yield Finding('noctq.example.json', 0, f'有 {key}，但 app/noctq_config.py 的 DEFAULTS 沒有這個設定。')


def alone(root):
    """A test that loads the program reads its settings first. Without tests/alone.py these are the ones of the daily workbench, with its ports."""
    for path in sorted((root / 'tests').glob('test_*.py')):
        text = read(path)
        first = re.search(r'''^[ \t]*(?:from|import(?:[ \w.]+,)*) +(?:noctq_\w+|train_style)\b|import_module\(['"](?:noctq_|train_style)''', text, re.M)
        safe = re.search(r'^import alone\b', text, re.M)
        if first and not (safe and safe.start() < first.start()):
            yield Finding(path.relative_to(root).as_posix(), line_of(text, first.start()), '載入程式之前要先 import alone。單獨執行這個檔時，才不會用到正式版的埠和顯示卡排隊檔。')


def twice(root):
    """Of two tests with one name in a class only the last one runs. A merge leaves both of them there."""
    for path in sorted((root / 'tests').glob('test_*.py')):
        text, seen = read(path), {}
        for m in re.finditer(r'^(?:class (\w+)|    (?:async )?def (test_\w+))', text, re.M):
            line = line_of(text, m.start())
            if m[1]:
                seen = {}
                continue
            if m[2] in seen:
                yield Finding(path.relative_to(root).as_posix(), line, f'測試 {m[2]} 在同一個類別裡有兩個，第 {seen[m[2]]} 行也是。只有後面的會執行，請合成一個。')
            seen.setdefault(m[2], line)


def slug(heading):
    return re.sub(r'[^\w\- ]', '', re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', heading).strip().lower()).replace(' ', '-')


def headings(text):
    """What a link can name. The second of two equal ones ends with -1, and a # in an example is none."""
    found = {}
    for heading in re.findall(r'^#+ (.+)$', re.sub(r'(?ms)^ *(```|~~~).*?^ *\1', '', text), re.M):
        name = slug(heading)
        found[name] = found.get(name, -1) + 1
        if found[name]:
            found.setdefault(f'{name}-{found[name]}', 0)
    return set(found)


def documents(root):
    """Links, headings and files that the documents name are there, for everybody who gets the files from Git."""
    names = {p.name for folder in ('app', 'board_ui', 'tests', 'tools', 'comfy_nodes') for p in (root / folder).rglob('*') if p.is_file()} | {p.name for p in root.glob('*')}
    shared = of_git(root)
    folders = {str(up) for n in shared or () for up in PurePosixPath(n).parents}
    for path in sorted([*root.glob('*.md'), *(root / 'docs').glob('*.md')]):
        text, file = read(path), path.relative_to(root).as_posix()
        if file == 'CLAUDE.md' or shared is not None and file not in shared:  # Private notes of this computer.
            continue
        for m in re.finditer(r'\]\(([^)\s]+)\)', text):
            target, _, place = unquote(m[1]).partition('#')
            if re.match(r'[a-z]+:', target):
                continue
            named = posixpath.normpath(posixpath.join(posixpath.dirname(file), target)) if target else file
            if named.startswith('..'):  # A page of GitHub, such as ../../issues.
                continue
            there = root / named
            if not there.exists():
                yield Finding(file, line_of(text, m.start()), f'連結的檔案不存在：{target}')
            elif shared is not None and named not in shared and named not in folders:
                yield Finding(file, line_of(text, m.start()), f'別人拿不到連結的檔案：{target}。它被 Git 忽略，或大小寫不同。')
            elif place and there.suffix == '.md' and place not in headings(read(there)):
                yield Finding(file, line_of(text, m.start()), f'連結的標題不存在：#{place}')
        for m in re.finditer(r'`((?:(?:app|board_ui|tests|tools|docs|comfy_nodes)/)?[\w./-]+\.(?:py|js|mjs|cjs|css|html|ps1))`', text):
            if m[1].endswith('.py') and not re.match(r'(?:app|tests|tools|docs|comfy_nodes)/|noctq_|test_', m[1]) or m[1].endswith('.mjs') and '/' not in m[1]:
                continue  # A file of ComfyUI, for example.
            if not (root / m[1]).exists() and ('/' in m[1] or m[1] not in names):
                yield Finding(file, line_of(text, m.start()), f'提到的檔案不存在：{m[1]}。改名或刪除時，文件要一起改。')


def model_names(root):
    """On the page a model has its English name and its engine: Qwen4 · Basalt."""
    for path in sorted((root / 'board_ui').glob('*')):
        if path.suffix in ('.js', '.html'):
            for number, line in enumerate(read(path).splitlines(), 1):
                if m := re.search(r'''(?:內建(?:的)?(?:文字)?模型|去審查 ?)\s*(?:Qwen|MiniCPM|Glimmer|\d+B)|[>"'`]內建(?:文字)?模型[<"'`]''', line):
                    yield Finding(path.relative_to(root).as_posix(), number, f'「{m[0]}」請改成英文的「模型 · 引擎」，例如 Qwen4 · Basalt。名稱由 app/noctq_names.py 和 board.js 的 HELPERS 組成。')


def flows(root):
    """A flow of the page that tests/test_page.py does not name never runs. Neither does the first one of two with the same name."""
    text, tests, seen = read(root / 'tests/page/flows.mjs'), read(root / 'tests/test_page.py'), set()
    at = text.find('const flows = {')
    if at < 0:
        return
    for m in re.finditer(r'^  (?:async )?([A-Za-z]\w*)(?:\([^)\n]*\) *\{| *:)', text[at:], re.M):
        if f"'{m[1]}'" not in tests and not re.search(rf'\bflows\.{m[1]}\b', text):  # One that another flow calls does run.
            yield Finding('tests/page/flows.mjs', line_of(text, at + m.start()), f'流程 {m[1]} 沒有登記在 tests/test_page.py，所以從來不會執行。')
        if m[1] in seen:
            yield Finding('tests/page/flows.mjs', line_of(text, at + m.start()), f'流程 {m[1]} 有兩個。只有後面的會執行，請合成一個。')
        seen.add(m[1])


def locks(root):
    """The signs of a locked section come in pairs."""
    for name in open_lines.FILES:
        signs = open_lines.SIGN.findall(read(root / 'app' / name))
        if not signs or signs != ['BEGIN', 'END'] * (len(signs) // 2):
            yield Finding(f'app/{name}', 0, 'OWNER-LOCK 的 BEGIN 和 END 沒有成對。')


CHECKS = page_files, headers, settings, alone, twice, documents, model_names, flows, locks


def check(root=ROOT, checks=CHECKS):
    return [finding for one in checks for finding in one(Path(root))]


def syntax(root, files=None):
    """files: only these, for the hook. Without them it was asked for, so it says when it could not look."""
    node = shutil.which('node')
    if not node:
        return [] if files is not None else [Finding('board_ui', 0, '找不到 Node，所以沒有檢查 JavaScript 語法。')]
    files = files if files is not None else sorted((Path(root) / 'board_ui').glob('*.js'))

    def one(file):
        done = subprocess.run([node, '--check', str(file)], capture_output=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        said = done.stderr.decode('utf-8', 'replace').splitlines()
        line = re.search(r':(\d+)$', said[0]) if said else None
        return done.returncode and Finding(file.relative_to(root).as_posix(), int(line[1]) if line else 0, '語法錯誤：' + next((x for x in said if 'Error' in x), '見 node --check'))
    with ThreadPoolExecutor(8) as pool:
        return [f for f in pool.map(one, files) if f]


def about(root, path):
    """For the hook: what is wrong with this one file, or because of it."""
    root, path = Path(root), Path(path)
    file = path.relative_to(root).as_posix()
    folder, wanted = file.split('/')[0], []
    if folder == 'board_ui' or file in ('app/noctq_board.py', 'app/noctq_video.py'):
        wanted += [page_files, headers, model_names]
    if folder in ('app', 'tools', 'tests') and path.suffix == '.py':
        wanted += [headers, alone]
        try:
            ast.parse(read(path))
        except SyntaxError as exc:
            return [Finding(file, exc.lineno or 0, f'語法錯誤：{exc.msg}')]
    if path.suffix in ('.cjs', '.mjs'):
        wanted.append(headers)
    if file in ('app/noctq_config.py', 'noctq.example.json'):
        wanted.append(settings)
    if path.suffix == '.md':
        wanted.append(documents)
    if file in ('tests/page/flows.mjs', 'tests/test_page.py'):
        wanted.append(flows)
    if path.name in open_lines.FILES:
        wanted.append(locks)
    found = [f for f in check(root, dict.fromkeys(wanted)) if f.file == file or f"{path.name} " in f.says]
    return found + (syntax(root, [path]) if path.suffix == '.js' and folder == 'board_ui' else [])


def locked_since(root, ref):
    """Compares and never shows them."""
    for name in open_lines.FILES:
        done = subprocess.run(['git', '-C', str(root), 'show', f'{ref}:app/{name}'], capture_output=True)
        if done.returncode:
            yield Finding(f'app/{name}', 0, f'在 {ref} 找不到這個檔案。')
        elif open_lines.kept(done.stdout.decode('utf-8', 'replace')) != open_lines.kept(read(root / 'app' / name)):
            yield Finding(f'app/{name}', 0, f'OWNER-LOCK 段落和 {ref} 不同。這些段落必須逐 byte 不變。')


def main(argv=None):
    sys.stdout.reconfigure(encoding='utf-8', errors='backslashreplace')
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--syntax', action='store_true')
    parser.add_argument('--locked-since', metavar='REF')
    parser.add_argument('--root', type=Path, default=ROOT, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    found = check(args.root) + (syntax(args.root) if args.syntax else []) + (list(locked_since(args.root, args.locked_since)) if args.locked_since else [])
    for one in found:
        print(f'{one.where}: {one.says}')
    if new := sorted(n for n in of_git(args.root, '--others') or () if n.split('/')[0] in ('app', 'board_ui', 'tests', 'tools', 'docs')):
        print(f'還沒有 git add：{"、".join(new[:12])}{" 等" if len(new) > 12 else ""}')
    print(f'檢查完成，{len(found)} 處要處理。')
    return 1 if found else 0


if __name__ == '__main__':
    sys.exit(main())
