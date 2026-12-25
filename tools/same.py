"""Do two folders of the program do the same, although code has moved from file to file?

    python tools/same.py OLD NEW            compares them. Prints "same" or "different" and names, never a line of code.
    python tools/same.py OLD NEW --moved    functions of board.js may also stand in another place
    python tools/same.py --imports [DIR]    only who imports whom
    python tools/same.py --where 4312 [NAME] [DIR]    the part and its line, for a line of the joined board.js

The page: board.js, board.css and index.html may be one file or a folder of parts, and the joined bytes count.
The server: every definition stands once, says the same, and each name in it leads to the same thing.
The files in LOCKED are only hashed. They are never parsed, so nothing of them can come into a message."""
import argparse
import ast
import builtins
import dis
import hashlib
import json
import re
import subprocess
import sys
import types
from collections import Counter
from pathlib import Path

LOCKED = ('noctq_prompt', 'noctq_expand')
PARTS = {'board.js': 'board', 'board.css': 'style', 'index.html': 'page'}  # The server and tests/page-files.cjs join them in the same way.
# Each may import only those before it. Modules that are not named here may stand anywhere, but never in a circle.
LAYERS = ('noctq_desk', 'noctq_web', 'noctq_jobs', 'noctq_pictures', 'noctq_work', 'noctq_board')
PROGRAM = 'noctq_board'  # It is the program that is started, so an import would make a second copy of what the workbench is doing.
VERBS = ('get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'view', 'route')
CHINESE = re.compile('[\u3400-\u9fff]')

# ---------- the page ----------


def parts(web, name):
    """The parts of a page file, in their order. A file that is not named like a part is no part."""
    folder = web / PARTS[name]
    ending = re.escape(Path(name).suffix)
    return sorted(p for p in folder.iterdir() if re.fullmatch(r'\d{3}-[a-z0-9-]+' + ending, p.name)) if folder.is_dir() else []


def page(web):
    """{name: its bytes}, with the parts joined."""
    files = {p.name: p.read_bytes() for p in web.iterdir() if p.is_file()} if web.is_dir() else {}
    for name in PARTS:
        if found := parts(web, name):
            files[name] = b''.join(p.read_bytes() for p in found)
    return files


def parts_problems(web):
    for name in PARTS:
        found = parts(web, name)
        for number, count in Counter(p.name[:3] for p in found).items():
            if count > 1:
                yield f'{PARTS[name]}/{number} stands twice'
        if found and (web / name).is_file():
            yield f'{name} stands beside its parts'


def where(web, line, name='board.js'):
    first = 1
    for part in parts(web, name) or [web / name]:
        count = part.read_bytes().count(b'\n')
        if line < first + count:
            return f'{part.relative_to(web).as_posix()}:{line - first + 1}'
        first += count
    return None


# Node brings its own reader of JavaScript. Of the script come only names and hashes, so no line of it is printed.
READER = r'''
const acorn=require('internal/deps/acorn/acorn/dist/acorn'),hash=x=>require('crypto').createHash('sha256').update(x).digest('hex');
const src=require('fs').readFileSync(0,'utf8'),functions=[],rest=[];
for(const n of acorn.parse(src,{ecmaVersion:'latest'}).body){const text=src.slice(n.start,n.end);
 if(n.type==='FunctionDeclaration')functions.push([n.id.name,hash(text)]);
 else if(n.type!=='EmptyStatement')rest.push([n.type==='VariableDeclaration'?n.kind+' '+n.declarations.map(d=>d.id.name??'...').join():'a statement of the kind '+n.type,hash(text)]);}
console.log(JSON.stringify({functions,rest}));'''


def script(source):
    done = subprocess.run(['node', '--expose-internals', '--no-warnings', '-e', READER], input=source, capture_output=True)
    if done.returncode:
        raise SystemExit('Node could not read board.js. This needs Node 22, and a script without a mistake in it.')
    return json.loads(done.stdout)


def script_differences(old, new):
    """The browser prepares the functions of a script before its first line runs, so their place does not matter. The place of everything else does."""
    old, new = script(old), script(new)
    yield from differences(Counter(map(tuple, old['functions'])), Counter(map(tuple, new['functions'])), 'function ')
    for name, count in Counter(n for n, _ in new['functions']).items():
        if count > 1:
            yield f'function {name} stands {count} times'
    if old['rest'] != new['rest']:
        a, b = (Counter(map(tuple, x['rest'])) for x in (old, new))
        yield from differences(a, b, '')
        if a == b:
            yield 'the order of the statements, first at ' + next(x[0] for x, y in zip(old['rest'], new['rest']) if x != y)


def differences(old, new, what):
    """old and new: Counter of (name, what it says)"""
    lost, came = old - new, new - old
    names = {n for n, _ in lost}, {n for n, _ in came}
    for name in sorted(names[0] | names[1]):
        if name in names[0] and name in names[1]:
            yield f'{what}{name} is another one'
        elif name in names[0]:
            yield f'{what}{name} is lost'
        else:
            yield f'{what}{name} ' + ('stands once more' if name in {n for n, _ in old} else 'is new')


# ---------- the server ----------
SCOPES = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)


def bound(node):
    """The names that a statement gives to its module."""
    if isinstance(node, SCOPES):
        return [node.name]
    if isinstance(node, (ast.Import, ast.ImportFrom)):
        return []
    found, todo = [], [node]
    while todo:
        n = todo.pop(0)
        if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store):
            found.append(n.id)
        elif isinstance(n, SCOPES):
            found.append(n.name)
            continue
        elif isinstance(n, (ast.Lambda, ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
            continue
        todo += ast.iter_child_nodes(n)
    return found


def digest(node):
    return hashlib.sha256(ast.dump(node).encode()).hexdigest()


def globals_of(node):
    """The names that a statement takes from its module or from Python, however deep in it."""
    found, todo = set(), [compile(ast.Module([node], []), '?', 'exec', dont_inherit=True)]
    while todo:
        code = todo.pop()
        inside = {k for k in code.co_varnames + code.co_cellvars + code.co_freevars}
        for step in dis.get_instructions(code):
            if step.opname in ('LOAD_GLOBAL', 'STORE_GLOBAL', 'DELETE_GLOBAL', 'LOAD_NAME') and step.argval not in inside:
                found.add(step.argval)
        todo += [c for c in code.co_consts if isinstance(c, types.CodeType)]
    return found


class Module:
    def __init__(self, file):
        self.name = file.stem
        try:
            self.tree = ast.parse(file.read_bytes(), file.name)
        except SyntaxError as exc:
            raise SystemExit(f'{file.name}:{exc.lineno} cannot be read') from None
        self.brings, self.defines, self.items = {}, {}, []  # {name: (module, its name there or None)}, {name: [hashes]}, [(name, hash, node, runs at the start)]
        for node in ast.walk(self.tree):
            if isinstance(node, ast.Import):
                for a in node.names:
                    self.brings.setdefault(a.asname or a.name.partition('.')[0], (a.name if a.asname else a.name.partition('.')[0], None))
            elif isinstance(node, ast.ImportFrom):
                for a in node.names:
                    self.brings.setdefault(a.asname or a.name, (node.module or '.', a.name))
        for n, node in enumerate(self.tree.body):
            if isinstance(node, (ast.Import, ast.ImportFrom)) or n == 0 and isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant):
                continue
            names, says = bound(node), digest(node)
            for name in names:
                self.defines.setdefault(name, []).append(says)
            self.items.append((', '.join(dict.fromkeys(names)) or 'a statement of the kind ' + type(node).__name__, says, node, not isinstance(node, SCOPES) or bool(node.decorator_list)))

    def imports(self, start_only=False):
        for node in self.tree.body if start_only else ast.walk(self.tree):
            if isinstance(node, ast.Import):
                yield from (a.name for a in node.names)
            elif isinstance(node, ast.ImportFrom):
                yield node.module or '.'


class Program:
    def __init__(self, folder):
        files = sorted((folder / 'app').glob('*.py'))
        self.locked = {f.stem: hashlib.sha256(f.read_bytes()).hexdigest() for f in files if f.stem in LOCKED}
        self.modules = {f.stem: Module(f) for f in files if f.stem not in LOCKED}

    def leads(self, module, name, deep=0):
        """What a name in a module stands for: (what it is called there, what it says)."""
        if module in LOCKED or module not in self.modules or deep > 9:
            return f'{module}.{name}', ''
        here = self.modules[module]
        if name in here.defines:
            return name, ' '.join(here.defines[name])
        if name in here.brings:
            source, there = here.brings[name]
            if there is None:
                return 'module ' + source, ''
            return self.leads(source, there, deep + 1)
        return ('python ' + name, '') if hasattr(builtins, name) or name == '__file__' else ('nowhere', '')

    def uses(self, module, node):
        """{name as it is written: where it leads}. For a module of the program also what is taken from it: folders.mine"""
        found = {name: self.leads(module, name) for name in globals_of(node)}
        for n in ast.walk(node):
            if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name) and found.get(n.value.id, ('',))[0].startswith('module '):
                source = found[n.value.id][0][7:]
                if source in self.modules:
                    found[f'{n.value.id}.{n.attr}'] = self.leads(source, n.attr)
        # A module itself has no place of its own in the comparison: noctq_folders.mine and mine are the same function.
        return {k: v for k, v in found.items() if not (v[0].startswith('module ') and v[0][7:] in self.modules)}

    def everything(self):
        return [(name, says) for m in self.modules.values() for name, says, *_ in m.items]


def definitions(old, new):
    a, b = Counter(old.everything()), Counter(new.everything())
    # Each module makes a log of its own, and they may have one name.
    yield from differences(Counter({k: v for k, v in a.items() if k[0] != 'log'}), Counter({k: v for k, v in b.items() if k[0] != 'log'}), '')
    if {s for n, s in a if n == 'log'} != {s for n, s in b if n == 'log'}:
        yield 'log is another one'


def targets(old, new):
    """For each definition that both have: does every name in it lead to the same thing?"""
    known = set(old.everything()) & set(new.everything())
    changed = {name for name, _ in set(old.everything()) ^ set(new.everything()) for name in name.split(', ')}  # They are named already, and so is not everybody who uses them.

    def table(program):
        out = {}
        for m in program.modules.values():
            for name, says, node, _ in m.items:
                if (name, says) in known:
                    out.setdefault((name, says), []).append((m.name, {k: v for k, v in program.uses(m.name, node).items() if v[0] not in changed}))
        return out
    a, b = table(old), table(new)
    for key in sorted(known):
        left = [uses for _, uses in a[key]]
        for module, uses in b[key]:
            if uses in left:
                continue
            before = left[0] if len(left) == 1 else next((u for m, u in a[key] if m == module), left[0])
            names = [k for k in sorted(before.keys() | uses.keys()) if before.get(k) != uses.get(k)]
            if names:
                yield f'{key[0]} in {module}: ' + ', '.join(names) + ' leads elsewhere'


def order(old, new):
    """What runs while a module loads and stayed together must run in the same order."""
    places = {}
    for m in old.modules.values():
        for n, (name, says, _, runs) in enumerate(m.items):
            if runs:
                places.setdefault((name, says), []).append((m.name, n))
    for m in new.modules.values():
        last = {}
        for name, says, _, runs in m.items:
            if not runs or (name, says) not in places:
                continue
            mine = next((p for p in places[name, says] if p[0] == m.name), places[name, says][0])
            if mine[1] < last.get(mine[0], (-1,))[0]:
                yield f'{m.name}: {name} runs after {last[mine[0]][1]}'
            last[mine[0]] = max(last.get(mine[0], (-1, '')), (mine[1], name))


def routes(program):
    found = []
    for m in program.modules.values():
        for n in ast.walk(m.tree):
            if not isinstance(n, ast.Call) or not isinstance(n.func, ast.Attribute):
                continue
            verb = n.func.attr.removeprefix('add_')
            by_web = isinstance(n.func.value, ast.Name) and n.func.value.id == 'web' and n.func.attr in VERBS
            if by_web or n.func.attr.startswith('add_') and verb in VERBS and ast.unparse(n.func.value).endswith('router'):
                found.append((' '.join([verb] + [ast.unparse(a).strip("'") for a in n.args[:-1]]), ast.unparse(n.args[-1]).rpartition('.')[2]))
    return Counter(found)


def texts(program):
    """What a person can read. Only the place of a text is told."""
    found = Counter()
    for m in program.modules.values():
        for name, _, node, _ in m.items:
            for n in ast.walk(node):
                if isinstance(n, ast.Constant) and isinstance(n.value, str) and CHINESE.search(n.value):
                    found[name, hashlib.sha256(n.value.encode()).hexdigest()] += 1
    return found


def imports(program):
    names = set(program.modules) | set(LOCKED)
    for m in program.modules.values():
        wanted = set(m.imports())
        if PROGRAM in wanted:
            yield f'{m.name} imports {PROGRAM}'
        if m.name in LAYERS:
            for source in sorted(wanted & set(LAYERS)):
                if source != PROGRAM and LAYERS.index(source) >= LAYERS.index(m.name):
                    yield f'{m.name} imports {source}, which is not below it'
    graph = {m.name: sorted(set(m.imports(start_only=True)) & names) for m in program.modules.values()}
    done, circles = set(), set()

    def walk(name, way):
        if name in way:
            circle = way[way.index(name):]
            start = circle.index(min(circle))
            circles.add(' -> '.join(circle[start:] + circle[:start] + [min(circle)]))
        elif name not in done:
            for source in graph.get(name, ()):
                walk(source, [*way, name])
            done.add(name)
    for name in graph:
        walk(name, [])
    yield from ('a circle of imports: ' + c for c in sorted(circles))


# ---------- both ----------
def compare(old, new, moved=False):
    """[(what was compared, [the names that differ])]"""
    a, b = page(old / 'board_ui'), page(new / 'board_ui')
    differ = [n for n in sorted(a.keys() | b.keys()) if a.get(n) != b.get(n)]
    found = []
    if moved and 'board.js' in differ and 'board.js' in a and 'board.js' in b:
        differ.remove('board.js')
        found.append(('board.js, wherever its functions stand', list(script_differences(a['board.js'], b['board.js']))))
    found += [('page files', differ), ('numbers of the parts', list(parts_problems(new / 'board_ui')))]
    a, b = Program(old), Program(new)
    if not a.modules or not b.modules:
        raise SystemExit('There is no program in app/.')
    say = [('definitions of the server', definitions(a, b)), ('where the names lead', targets(a, b)), ('order of what runs at the start', order(a, b)),
           ('routes', differences(routes(a), routes(b), '')), ('texts', dict.fromkeys(f'a text in {name}' for name, _ in (texts(a) - texts(b)) + (texts(b) - texts(a)))),
           ('locked files', [n for n in LOCKED if a.locked.get(n) != b.locked.get(n)]), ('imports', imports(b))]
    return found + [(what, list(names)) for what, names in say]


def tell(found):
    for what, names in found:
        print(f'same: {what}' if not names else f'different: {what}: ' + '; '.join(names))
    return int(any(names for _, names in found))


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    here = Path(__file__).resolve().parents[1]
    asked = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    asked.add_argument('folders', nargs='*')
    asked.add_argument('--moved', action='store_true')
    asked.add_argument('--imports', action='store_true')
    asked.add_argument('--where', type=int, metavar='LINE')
    given = asked.parse_args()
    if given.where:
        name = next((f for f in given.folders if f in PARTS), 'board.js')
        place = where(Path(next((f for f in given.folders if f not in PARTS), here)) / 'board_ui', given.where, name)
        sys.exit(print(place) if place else f'{name} has no line {given.where}')
    if given.imports:
        found = list(imports(Program(Path(given.folders[0]) if given.folders else here)))
        sys.exit(tell([('imports', found)]) if found else print('the imports are in order'))
    if len(given.folders) != 2:
        asked.error('two folders are needed, OLD and NEW')
    sys.exit(tell(compare(*map(Path, given.folders), moved=given.moved)))


if __name__ == '__main__':
    main()
