"""Hooks of Claude Code for the work on this project. See AGENTS.md for the rules, and .claude/settings.json for when this runs.

It looks at a command before it runs, and stops the few that went wrong before. The answer always says what to do instead.
It only knows the tools of an agent. The workbench itself never uses it, and nothing here limits what a person can do on the page.

- It never prints what it was guarding: neither a locked line nor a word of a closed commit.
- When it cannot tell, or breaks, the command runs, and a note says that nothing was checked.
- NOCTQ_GUARD=0 in the environment of Claude Code turns it off.

Try it: echo '{"hook_event_name":"PreToolUse","tool_name":"Bash","cwd":".","tool_input":{"command":"git stash"}}' | python tools/guard.py"""
import fnmatch
import glob
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import open_lines  # noqa: E402

MAIN = (18188, 18189, 18190, 18191, 18886)  # The ports of the workbench that is in daily use.
PORT = re.compile(r'(?<![\d.])(?:' + '|'.join(map(str, MAIN)) + r')(?![\d.]*\d)')
PLACE = re.compile(r'(?i)(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1?\])[\'"]?\s*[:,]\s*[\'"]?(?:' + '|'.join(map(str, MAIN)) + r')(?!\d)')
CLOSED = 'claude do not read'  # In the title of a commit.
WORKED_ON = ('8d0d605', 'e7fdc57')  # Two of them are below every branch. Work goes on there. What they changed themselves stays closed.
SHELLS = ('Bash', 'PowerShell', 'Monitor')
ENV = {'HOME': str(Path.home()), **{k.upper(): v for k, v in os.environ.items()}}
TALKS = re.compile(r'urlopen|urllib|requests|socket|aiohttp|fetch\s*\(|http\.client|httpx|connect')

LOOK = 'python tools/open_lines.py '
NETWORK = {'curl', 'wget', 'nc', 'ncat', 'telnet', 'iwr', 'irm', 'invoke-webrequest', 'invoke-restmethod', 'test-netconnection', 'tnc', 'start', 'explorer', 'start-process', 'saps',
           'chrome', 'brave', 'msedge', 'http', 'ollama', 'websocat', 'psping'}
CODE = {'python', 'python3', 'py', 'node', 'pythonw', 'deno', 'bun', 'npx'}
SEARCH = {'grep', 'egrep', 'fgrep', 'zgrep', 'rg', 'ag', 'findstr', 'select-string', 'sls'}
READ = SEARCH | {'cat', 'bat', 'head', 'tail', 'less', 'more', 'nl', 'tac', 'sed', 'awk', 'gawk', 'mawk', 'perl', 'cut', 'sort', 'uniq', 'strings', 'xxd', 'od', 'hexdump', 'fold', 'paste',
                 'diff', 'comm', 'type', 'get-content', 'gc', 'base64', 'column', 'tr', 'rev', 'iconv', 'format-hex'}
COUNTS = {'wc', 'sha256sum', 'sha1sum', 'md5sum', 'cksum', 'cmp', 'measure-object', 'get-filehash'}  # These tell nothing about the words.
KILL = {'taskkill', 'stop-process', 'spps', 'kill', 'pkill', 'killall', 'tskill'}
BEFORE = {'if', 'then', 'do', 'else', 'elif', 'while', 'until', '!', '{', '}', '(', ')', 'time', 'command', 'exec', 'nohup', 'env', 'sudo', 'builtin', 'eval', 'try', 'finally', 'fi', 'done', '&', '.'}
WORKED = re.compile(r'(?i)\b(?:mkdir|md|new-item|ni|clone|worktree|mktemp|unzip|tar|cp|copy-item|expand-archive|mv|move-item)\b')


class Stop(Exception):
    """The command does not run, and this is why and what to do instead."""


class Unclear(Exception):
    """Something could not be found out."""


def git(cwd, *args, seconds=4):
    try:
        done = subprocess.run(['git', '-C', str(cwd), *args], capture_output=True, timeout=seconds, stdin=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except (OSError, subprocess.SubprocessError) as exc:
        raise Unclear('git ' + args[0]) from exc
    return done.stdout.decode('utf-8', 'replace') if not done.returncode else None


# The words of a command

class Command:
    def __init__(self):
        self.words, self.follows, self.leads, self.body, self.to_file, self.sets = [], '', '', '', False, {}

    @property
    def name(self):
        return re.sub(r'\.(?:exe|cmd|bat)\Z', '', re.split(r'[\\/]', self.words[0])[-1].lower()) if self.words else ''


def split(text, powershell=False):
    """The simple commands of a line or a script, in their order. follows and leads are the signs before and after one, such as | or &&."""
    commands, now, word, quoted, waiting, i = [], Command(), None, False, [], 0
    escape = '`' if powershell else '\\'

    def end_word():
        nonlocal word, quoted
        if word is not None:
            now.words.append(word)
        word, quoted = None, False

    def end(sign):
        nonlocal now
        end_word()
        now.leads = sign
        if now.words or now.sets:
            commands.append(now)
        elif commands and sign.strip() and not commands[-1].leads.strip():
            commands[-1].leads = sign
        now = Command()
        now.follows = sign

    def inner(start):
        """The end of $( that begins there."""
        depth, at, inside = 1, start, ''
        while at < len(text) and depth:
            c = text[at]
            if inside:
                if c == escape and inside == '"':
                    at += 1
                elif c == inside:
                    inside = ''
            elif c in '\'"':
                inside = c
            elif c == escape:
                at += 1
            else:
                depth += (c == '(') - (c == ')')
            at += 1
        return at

    while i < len(text):
        c = text[i]
        if c == escape and i + 1 < len(text):
            if text[i + 1] != '\n':
                word = (word or '') + text[i + 1]
            i += 2
        elif c == "'":
            if powershell and text.startswith("@'", i - 1) and i:
                stop = text.find("\n'@", i)
                stop, step = (len(text), 0) if stop < 0 else (stop, 3)
                word, i = (word or '').removesuffix('@') + text[i + 1:stop], stop + step
                continue
            stop = text.find("'", i + 1)
            stop = len(text) if stop < 0 else stop
            word, i = (word or '') + text[i + 1:stop], stop + 1
        elif c == '"' and powershell and i and text[i - 1] == '@':
            stop = text.find('\n"@', i)
            stop, step = (len(text), 0) if stop < 0 else (stop, 3)
            word, i = (word or '').removesuffix('@') + text[i + 1:stop], stop + step
        elif c == '"':
            i, word = i + 1, word or ''
            while i < len(text) and text[i] != '"':
                if text[i] == escape and i + 1 < len(text) and (powershell or text[i + 1] in '"\\$`\n'):
                    word, i = word + text[i + 1], i + 2
                elif text.startswith('$(', i):
                    stop = inner(i + 2)
                    commands += split(text[i + 2:stop - 1], powershell)
                    word, i = word + text[i:stop], stop
                else:
                    word, i = word + text[i], i + 1
            i += 1
        elif text.startswith('$(', i) or c == '`' and not powershell:
            stop = inner(i + 2) if c == '$' else (text.find('`', i + 1) + 1 or len(text) + 1)
            commands += split(text[i + (2 if c == '$' else 1):stop - 1], powershell)
            word, i = (word or '') + text[i:stop], stop
        elif c == '#' and word is None:
            i = text.find('\n', i) if '\n' in text[i:] else len(text)
        elif c == '<' and not powershell and (m := re.compile(r'<<(-?)\s*([\'"]?)(\w+)\2').match(text, i)) and not text.startswith('<<<', i):
            end_word()
            waiting.append((now, m[3], bool(m[1])))
            i = m.end()
        elif c == '>':
            if word is not None and word.isdigit() or word == '*':
                stream, word = word, None
            else:
                stream = '1'
                end_word()
            m = re.compile(r'>{1,2}(?:&(\d|-)|\|?\s*([^\s;|&<>]*))').match(text, i)
            if stream == '1' and m[1] is None and m[2] not in ('/dev/stdout', '/dev/stderr', '/dev/tty'):
                now.to_file = True
            i = m.end()
        elif c == '\n':
            end('\n')
            i += 1
            for command, sign, tabs in waiting:
                m = re.compile(('^\t*' if tabs else '^') + re.escape(sign) + r'\s*$', re.M).search(text, i)
                command.body += text[i:m.start() if m else len(text)]
                i = m.end() + 1 if m else len(text)
            waiting = []
        elif c in ' \t\r':
            end_word()
            i += 1
        elif c in ';|&':
            sign = text[i:i + 2] if text[i:i + 2] in ('&&', '||', ';;', '|&') else c
            if sign == '&' and powershell and not now.words and word is None:
                i += 1  # The call of a program with a quoted name.
                continue
            if sign == '&' and text.startswith('&>', i):
                now.to_file, i = True, i + 2
                continue
            end('|' if sign == '|&' else sign)
            i += len(sign)
        elif c in '()' and not (powershell and word):
            end(c)
            i += 1
        elif c in '{}' and word is None and (powershell or i + 1 == len(text) or text[i + 1] in ' \t\n;'):
            end(c)
            i += 1
        else:
            word = (word or '') + c
            i += 1
    end('')
    return commands


def plain(commands):
    """Without the words that only wrap another command, and with the values of simple variables."""
    values, found = {}, []
    for command in commands:
        words = []
        for word in command.words:
            many = [word]
            for name in re.findall(r'\$\{?(\w+)\}?', word):
                if name in values:
                    many = [re.sub(r'\$\{?' + name + r'\b\}?', lambda _, value=value: value, w) for w in many for value in values[name]]
            words += many
        while words:
            if m := re.fullmatch(r'(?s)([A-Za-z_]\w*)=(.*)', words[0]):
                command.sets[m[1]] = m[2]
                words = words[1:]
            elif m := re.fullmatch(r'\$(?:env:)?(\w+)', words[0]) if len(words) > 2 and words[1] == '=' else None:
                command.sets[m[1]] = words[2]
                words = words[2:] if len(words) > 3 else []
            elif words[0].lower() in BEFORE:
                words = words[1:]
            elif words[0] in ('export', 'set', 'local', 'declare') and len(words) > 1 and '=' in words[1]:
                words = words[1:]
            elif words[0] in ('for', 'foreach') and 'in' in words:
                values[words[1].strip('$(')] = [w.strip(',)') for w in words[words.index('in') + 1:]]
                words = []
            elif words[0] in ('timeout', 'nice', 'stdbuf'):
                words = words[1:]
                while words and (words[0].startswith('-') or re.fullmatch(r'[\d.]+[smhd]?', words[0])):
                    words = words[1:]
            else:
                break
        if not words:
            values.update({k: [v] for k, v in command.sets.items() if '$' not in v})
        command.words = words
        inner = None
        if command.name in ('bash', 'sh', 'pwsh', 'powershell', 'cmd'):
            at = next((n for n, w in enumerate(words) if re.fullmatch(r'(?i)-\w*c|-command|//?c', w)), None)
            if at is not None and len(words) > at + 1:
                inner = ' '.join(words[at + 1:]) if command.name not in ('bash', 'sh') else words[at + 1]
            elif command.body:
                inner = command.body
        if inner:
            more = plain(split(inner, command.name in ('pwsh', 'powershell')))
            for one in more:
                one.sets = {**command.sets, **one.sets}
            found += more
        else:
            found.append(command)
            if command.name == 'find' and (at := next((n for n, w in enumerate(words) if w in ('-exec', '-execdir', '-ok')), 0)):
                each = Command()  # The same as a pipe into xargs.
                each.words, each.follows, each.leads = ['xargs', *[w for w in words[at + 1:] if w not in ('{}', ';', '+')]], '|', command.leads
                command.words, command.leads = words[:at], '|'
                found.append(each)
    return found


# Where a command is, and which files it means

def path_of(word, cwd):
    """An absolute path. None when it depends on something that only the shell knows."""
    word = re.sub(r'(?i)\$env:(\w+)|\$\{(\w+)\}|\$(\w+)|%(\w+)%', lambda m: ENV.get(next(g for g in m.groups() if g).upper(), m[0]), word)
    if re.search(r'\$|`', word):
        return None
    if word == '~' or word.startswith(('~/', '~\\')):
        word = str(Path.home()) + word[1:]
    word = re.sub(r'^/([A-Za-z])(?=/|\Z)', lambda m: m[1] + ':/', word) if os.name == 'nt' else word
    word = re.sub(r'^/tmp(?=/|\Z)', lambda _: tempfile.gettempdir().replace('\\', '/'), word) if os.name == 'nt' else word
    if cwd is None and not os.path.isabs(word):
        return None
    try:
        return Path(os.path.abspath(os.path.join(cwd or '.', word)))
    except ValueError:
        return None


def top_of(path):
    """The worktree that holds it, without a question to Git."""
    for folder in (path, *path.parents):
        if (folder / '.git').exists():
            return folder
    return None


def titles(cwd, *revs):
    """The commits with the closed title that these name."""
    said = git(cwd, 'log', '-i', '--grep=' + CLOSED, '--format=%H', *revs, '--')
    return None if said is None else said.split()


def closed_tree(cwd, rev='HEAD'):
    """Whether the files of this commit hold what must not be read."""
    return any(not sha.startswith(WORKED_ON) for sha in titles(cwd, rev) or ())


def tracked(top, path):
    return bool((git(top, 'ls-files', '--', str(path)) or '').strip())


def is_locked(path):
    return path.name.lower() in open_lines.FILES and path.is_file() and bool(open_lines.sections(path.read_text('utf-8', 'replace')))


def not_here(path):
    raise Stop(f'「{path.name}」屬於含有「{CLOSED}」提交的分支（例如 main），它的檔案不能讀，也不能搜尋。\n'
               '改成：到不含那個提交的工作樹讀同一個檔，例如 cd "<cache 底下你的工作樹的絕對路徑>" || exit 1。shell 的目前資料夾可能已經自動換回主資料夾。')


def open_to_read(path):
    """Raises Stop for a tracked file, or a folder with such files, of a tree that must not be read."""
    top = top_of(path)
    if top and closed_tree(top) and tracked(top, path):
        not_here(path)


def lock_note(name, more=''):
    return (f'這個指令會印出 {name} 裡 OWNER-LOCK 段落的內容，搜尋和前後文也算讀取。{more}\n'
            f'改成：{LOOK}app/{name}（加 --lines 120-180 看一段，加 --find "正規表示式" -C 3 搜尋）。它會略過鎖定段落，行號不變。\n'
            f'要搜尋整個 app/，請加 --exclude={open_lines.FILES[0]} --exclude={open_lines.FILES[1]}，再用上面的工具各搜一次。')


# Whether a reader would show a locked line

def hits(text, patterns, *, before=0, after=0, only=False):
    """Whether a search shows a locked line. Every way to read the pattern counts, because the tools differ."""
    lines, closed = text.splitlines(), open_lines.sections(text)
    tries = set()
    for pattern in patterns:
        basic = re.sub(r'\\([|+?(){}])', r'\1', pattern)
        for one in (pattern, basic, re.escape(pattern)):
            one = re.sub(r'\[\[:(\w+):\]\]', lambda m: {'space': r'\s', 'digit': r'\d', 'alpha': r'[^\W\d]', 'alnum': r'\w'}.get(m[1], '.'), one)
            try:
                tries.add(re.compile(one, re.I))
            except re.error:
                if one == pattern == basic:
                    return True
    inner = 1 if only else 0  # The sign itself may be printed, but not what stands beside it.
    for number, line in enumerate(lines, 1):
        if any(t.search(line) for t in tries):
            if any(a + inner <= n <= b - inner for a, b in closed for n in range(number - before, number + after + 1)):
                return True
    return False


def options(words, valued):
    """(the flags with their values, the other words). valued: the short flags that take a value."""
    flags, rest, at = [], [], 0
    while at < len(words):
        w = words[at]
        if w == '--':
            rest += words[at + 1:]
            break
        if w.startswith('--') and '=' in w:
            flags.append(tuple(w.split('=', 1)))
        elif w.startswith('--') and w[2:] in valued:
            flags.append((w, words[at + 1] if at + 1 < len(words) else ''))
            at += 1
        elif w.startswith('-') and len(w) > 1 and not w.startswith('--'):
            if m := re.fullmatch(r'-(\d+)', w):
                flags.append(('-C', m[1]))
            else:
                for n, c in enumerate(w[1:], 1):
                    if c in valued:
                        value = w[n + 1:]
                        if not value and at + 1 < len(words):
                            at += 1
                            value = words[at]
                        flags.append(('-' + c, value))
                        break
                    flags.append(('-' + c, ''))
        elif w.startswith('--'):
            flags.append((w, ''))
        else:
            rest.append(w)
        at += 1
    return flags, rest


def number(value, usual=0):
    return int(value) if str(value).isdigit() else usual


GREP = {*'eABCmfdD', 'include', 'exclude', 'exclude-dir', 'regexp', 'context', 'after-context', 'before-context', 'max-count'}
RG = {*'eABCmfgtTjMr', 'glob', 'iglob', 'type', 'type-not', 'regexp', 'context', 'after-context', 'before-context', 'max-count', 'sort', 'color'}


def search_of(name, words):
    """What a search command asks: {patterns, before, after, silent, only, all, include, exclude, paths, deep}."""
    if name in ('select-string', 'sls'):
        said, rest, at = {}, [], 0
        while at < len(words):
            if re.fullmatch(r'-[A-Za-z]+', words[at]):
                key = words[at][1:].lower()
                if key in ('casesensitive', 'simplematch', 'quiet', 'list', 'notmatch', 'allmatches', 'raw'):
                    said[key] = ''
                else:
                    said[key], at = words[at + 1] if at + 1 < len(words) else '', at + 1
            else:
                rest.append(words[at])
            at += 1
        paths = [p for p in re.split(r'\s*,\s*', said.get('path') or said.get('literalpath') or '') if p]
        pattern = said.get('pattern') or (rest.pop(0) if rest else '')
        around = [number(n) for n in said.get('context', '0').split(',')]
        return {'patterns': [pattern], 'before': around[0], 'after': around[-1], 'silent': 'quiet' in said, 'only': False, 'all': 'notmatch' in said, 'include': [], 'exclude': [], 'paths': paths + rest, 'deep': False}
    if name == 'findstr':
        pattern = [w for w in words if not re.match(r'//?[A-Za-z]', w)]
        named = [w[3:].lstrip(':') for w in words if re.match(r'(?i)/c:', w)]
        return {'patterns': named or pattern[:1], 'before': 0, 'after': 0, 'silent': any(w.lower() in ('/m', '//m') for w in words), 'only': False, 'all': any(w.lower() in ('/v', '//v') for w in words),
                'include': [], 'exclude': [], 'paths': pattern if named else pattern[1:], 'deep': any(w.lower() in ('/s', '//s') for w in words)}
    ripgrep = name in ('rg', 'ag')
    flags, rest = options(words, RG if ripgrep else GREP)
    said = dict(flags)
    of = lambda *names: [v for k, v in flags if k in names]  # noqa: E731
    patterns = of('-e', '--regexp')
    if not patterns and not of('-f', '--file') and rest:
        patterns = [rest.pop(0)]
    around = max([number(v) for v in of('-C', '--context')] or [0])
    globs = of('-g', '--glob', '--iglob')
    types = {'py': ['*.py'], 'js': ['*.js', '*.cjs', '*.mjs'], 'css': ['*.css'], 'md': ['*.md'], 'html': ['*.html'], 'json': ['*.json']}
    return {'patterns': patterns, 'before': max(around, *[number(v) for v in of('-B', '--before-context')], 0), 'after': max(around, *[number(v) for v in of('-A', '--after-context')], 0),
            'silent': bool({'-l', '-L', '-c', '-q', '--files-with-matches', '--files-without-match', '--count', '--quiet', '--silent', '--files'} & set(said)),
            'only': '-o' in said or '--only-matching' in said, 'all': '-v' in said or '--invert-match' in said or bool(of('-f', '--file')) or '--passthru' in said,
            'include': of('--include') + [g for g in globs if not g.startswith('!')] + [g for t in of('-t', '--type') for g in types.get(t, ['*'])],
            'exclude': of('--exclude') + [g[1:] for g in globs if g.startswith('!')] + [g for t in of('-T', '--type-not') for g in types.get(t, [])],
            'paths': rest or (['.'] if ripgrep or {'-r', '-R', '--recursive'} & set(said) else []), 'deep': ripgrep or bool({'-r', '-R', '--recursive'} & set(said))}


def leaves_out(path, include, exclude):
    match = lambda g: fnmatch.fnmatch(path.name, g.rsplit('/', 1)[-1]) or fnmatch.fnmatch(path.as_posix(), '*' + g.lstrip('/'))  # noqa: E731
    return bool(include) and not any(map(match, include)) or any(map(match, exclude))


def meant(words, cwd):
    """The files and folders that these words name."""
    for word in words:
        if len(word) > 1000 or '\n' in word or word.startswith('-'):
            continue
        path = path_of(word, cwd)
        if path is None:
            continue
        try:
            if re.search(r'[*?\[]', word):
                yield from (Path(p) for p in glob.iglob(str(path), recursive=True))
            elif path.exists():
                yield path
        except OSError:
            continue


def locked_below(folder):
    """The locked files that a search through this folder finds."""
    return [p for place in (folder, folder / 'app') for name in open_lines.FILES if is_locked(p := place / name)]


def shows(command, path, asked):
    """Whether this reader would print a locked line of this file."""
    text, name, words = path.read_text('utf-8', 'replace'), command.name, command.words[1:]
    closed = open_lines.sections(text)
    if asked:
        return not asked['silent'] and (asked['all'] or not asked['patterns'] or hits(text, asked['patterns'], before=asked['before'], after=asked['after'], only=asked['only']))
    overlaps = lambda a, b: any(a <= y and x <= b for x, y in closed)  # noqa: E731
    long = len(text.splitlines())
    if name == 'sed':
        if any(w.startswith(('-i', '--in-place')) for w in words):
            return False
        scripts = [w for w in words if re.fullmatch(r'(?:\d+(?:,(?:\d+|\$))?p[;\s]*)+', w)]
        if any(re.fullmatch(r'-\w*n\w*', w) for w in words) and scripts:
            return any(overlaps(int(a), long if b == '$' else int(b or a)) for s in scripts for a, b in re.findall(r'(\d+)(?:,(\d+|\$))?p', s))
        return True
    if name in ('head', 'tail'):
        joined = ' '.join(words)
        m = re.search(r'(?:^|\s)-n?\s*(\+?)(\d+)', joined) or re.search(r'--lines=(\+?)(\d+)', joined)
        count = int(m[2]) if m else 10
        if re.search(r'(?:^|\s)-c|--bytes', joined):
            return True
        return overlaps(1, count) if name == 'head' else overlaps(count if m and m[1] else long - count + 1, long)
    if name in ('get-content', 'gc', 'type') and (m := re.search(r'(?i)-(totalcount|head|first|tail|last)\s+(\d+)', ' '.join(words))):
        count = int(m[2])
        return overlaps(1, count) if m[1].lower() in ('totalcount', 'head', 'first') else overlaps(long - count + 1, long)
    if name in ('awk', 'gawk', 'mawk') and (m := re.search(r'NR\s*<\s*(\d+)\s*\|\|\s*NR\s*>\s*(\d+)', ' '.join(words))):
        return not all(int(m[1]) <= a and b <= int(m[2]) for a, b in closed)
    if name in ('awk', 'gawk', 'mawk') and (m := re.search(r'NR\s*>=\s*(\d+)\s*&&\s*NR\s*<=\s*(\d+)', ' '.join(words))):
        return overlaps(int(m[1]), int(m[2]))
    return True


# The rules

def ports(command, text):
    name, words = command.name, command.words
    line = ' '.join([*words, *command.sets.values()])
    if name in KILL and PORT.search(text):
        raise Stop('這個指令會結束正式版的程式。正式版不能動。只結束你自己啟動、而且記下 PID 的程式。')
    if any(re.split(r'[\\/]', w)[-1] == 'training_progress.py' for w in words):
        return  # The one way that is allowed. It gives numbers only.
    found = name in NETWORK and PORT.search(line) or name in CODE and (PLACE.search(line + '\n' + command.body) and (TALKS.search(line + command.body) or not command.body and not re.search(r'(?:^|\s)-[ce]\s', line)) or any(PORT.fullmatch(w.rsplit('=', 1)[-1]) for w in words[1:]))
    if found or name not in READ | CODE | {'git', 'echo', 'printf', 'write-output'} and PLACE.search(line):
        port_stop()


def port_stop():
    raise Stop(f'這會連到正式版的埠（{"、".join(map(str, MAIN))}），健康檢查也不行。\n'
               '改成：測試用 tests/lab.py 的 Environment，它會自己找空的埠。手動啟動時用 NOCTQ_CONFIG 指到暫存設定，並寫明 board_port、comfy_url、ollama_url、basalt_url。\n'
               '只想知道正式版的訓練進度，用 python tools/training_progress.py 18189。')


def defaults(command, cwd, text):
    """The workbench without settings of its own takes the ports and the lease of the daily one."""
    if command.name not in CODE or '-m' in command.words:
        return
    script = next((w for w in command.words[1:] if re.search(r'(?:^|[\\/])noctq_(?:board|basalt|start_with)\.py\Z', w)), None)
    if not script or 'NOCTQ_CONFIG' in text or os.environ.get('NOCTQ_CONFIG'):
        return
    path = path_of(script, cwd)
    if path and path.is_file() and not (path.parents[1] / 'noctq.local.json').exists():
        raise Stop(f'{path.name} 在這個工作樹沒有自己的設定，會用預設值，也就是正式版的埠和顯示卡排隊檔。\n'
                   '改成：先寫一份暫存設定（board_port、comfy_url、ollama_url、basalt_url、gpu_lease_dir、data_dir），再用 NOCTQ_CONFIG=<那個檔> 啟動。測試請用 tests/lab.py 的 Environment。')


def kills(command, before):
    name, words = command.name, [w.lower() for w in command.words[1:]]
    by_name = name in ('pkill', 'killall') or name == 'taskkill' and any(re.fullmatch(r'//?im|-im', w) for w in words) or name in ('stop-process', 'spps', 'kill') and any(re.fullmatch(r'-(?:name|processname|n)', w) for w in words)
    if name in ('stop-process', 'spps', 'kill') and command.follows == '|':
        line = ' '.join(' '.join(c.words) for c in before).lower()
        by_name = by_name or bool(re.search(r'\b(?:get-process|gps|ps)\s+(?:-name\s+)?[\w*]', line)) and not re.search(r'\bwhere|\?', line)
    if by_name:
        raise Stop('用名稱結束程式，會連正式版和其他工作階段的程式一起關掉。\n'
                   '改成：只結束你自己啟動的 PID。啟動時記下 PID，或用 tests/programs.py 的 Together().run()，它結束時會自己收乾淨。')


def stash(words, cwd):
    what = words[0] if words else ''
    rest = words[1:]
    if what in ('list', 'show', 'create', 'store'):
        return
    if what in ('push', 'save') and any(w in ('-m', '--message') or re.match(r'-m.|--message=', w) for w in rest) or what == 'save' and any(not w.startswith('-') for w in rest):
        return
    if what in ('apply', 'drop', 'branch') and any(re.fullmatch(r'[0-9a-f]{7,40}' + ('' if what == 'apply' else r'|stash@\{\d+\}'), w) for w in rest):
        return
    raise Stop('所有工作樹共用同一疊 stash，這樣會收走或放回別人的修改。\n'
               '改成：先提交一個暫時的 commit（git commit -m "WIP: …"）。一定要用 stash 時，用 git stash push -u -m "<自己的標記>"，'
               '用 git stash list --format="%H %gs" 記下 SHA，再用 git stash apply <SHA> 放回。')


PATCH = re.compile(r'-p|-u|--patch|-U\d*|--unified.*|-c|--cc|-m|-S.*|-G.*|--pickaxe.*|-L.*|--raw|--patch-with-.*|--stat.*|--numstat|--dirstat.*|--name-only|--name-status|--summary|--compact-summary|--full-diff|--word-diff.*|-W|--function-context')
CLOSED_SAYS = (f'這個範圍含有標題寫著「{CLOSED}」的提交。它的內容、檔名和統計都不能看。\n'
               '改成：只列編號、時間和標題，例如 git log --format="%h %ad %s"。要比較時，只用兩個都不含它的提交，例如 git diff <你的分支起點>..HEAD。')


def git_words(words, cwd):
    """(the command of Git, its words, the folder it works in)."""
    at = 1
    while at < len(words) and words[at].startswith('-'):
        if words[at] == '-C' and at + 1 < len(words):
            cwd = path_of(words[at + 1], cwd)
        at += 2 if words[at] in ('-C', '-c', '--git-dir', '--work-tree', '--namespace') else 1
    return (words[at].lower() if at < len(words) else ''), words[at + 1:], cwd


def parted(words, cwd):
    """The commits and the paths among the words of a Git command."""
    before, paths = (words[:words.index('--')], words[words.index('--') + 1:]) if '--' in words else (words, [])
    revs = []
    for w in before:
        if not w.startswith('-'):
            path = path_of(w, cwd) if not w.startswith(':') else None
            (paths if w.startswith(':') or path and path.exists() else revs).append(w)
    return revs, paths


def git_reads(command, cwd):
    sub, words, cwd = git_words(command.words, cwd)
    if sub == 'stash':
        return stash(words, cwd)
    if cwd is None or not cwd.is_dir() or sub not in ('show', 'log', 'diff', 'blame', 'annotate', 'format-patch', 'range-diff', 'cat-file', 'archive', 'grep', 'whatchanged', 'difftool', 'diff-tree', 'diff-index', 'commit', 'push') or not top_of(cwd):
        return None
    if sub == 'commit':
        return lock_kept(cwd)
    if sub == 'push':
        return scanned(words, cwd)
    revs, paths = parted(words, cwd)
    head = lambda rev: re.split(r':', rev, maxsplit=1)[0] or 'HEAD'  # noqa: E731
    if sub in ('show', 'cat-file', 'archive', 'diff'):
        for rev in revs:
            if ':' in rev and not rev.startswith(':'):
                if closed_tree(cwd, head(rev)):
                    raise Stop(CLOSED_SAYS)
                name = rev.rsplit('/', 1)[-1].rsplit(':', 1)[-1]
                if name in open_lines.FILES and sub != 'diff' and not command.to_file:
                    raise Stop(lock_note(name))
        revs = [r for r in revs if ':' not in r]
    if sub == 'grep':
        flags, rest = options(words, GREP)
        patterns = [v for k, v in flags if k in ('-e', '--regexp')] or rest[:1]
        others = rest if any(k == '-e' for k, _ in flags) else rest[1:]
        revs, paths = parted([*others, '--', *(words[words.index('--') + 1:] if '--' in words else [])], cwd)
        for rev in revs or ['HEAD']:
            if closed_tree(cwd, rev):
                raise Stop(CLOSED_SAYS)
        said, top = {k for k, _ in flags}, top_of(cwd)
        around = max([number(v) for k, v in flags if k in ('-A', '-B', '-C', '--context')] or [0])
        out = [re.sub(r'^:(?:!|\^|\(exclude\))', '', p) for p in paths if re.match(r':(?:!|\^|\(exclude\))', p)]
        only = [p for p in paths if not p.startswith(':')]
        for file in locked_below(top):
            where = file.relative_to(top).as_posix()
            covered = not only or any(fnmatch.fnmatch(where, g) or fnmatch.fnmatch(file.name, g) or (p := path_of(g, cwd)) and (p == file or p in file.parents) for g in only)
            if covered and not any(fnmatch.fnmatch(where, g) or fnmatch.fnmatch(file.name, g) for g in out) and not said & {'-l', '-L', '-c', '-q', '--files-with-matches', '--count', '--name-only'}:
                if '-v' in said or hits(file.read_text('utf-8', 'replace'), patterns, before=around, after=around, only='-o' in said):
                    raise Stop(lock_note(file.name, f'git grep 可以加 ":!app/{open_lines.FILES[0]}" ":!app/{open_lines.FILES[1]}"。'))
        return None
    said = [w for w in (words[:words.index('--')] if '--' in words else words) if w.startswith('-')]
    prints = any(PATCH.fullmatch(w) for w in said)
    if sub in ('log', 'whatchanged'):
        if not prints and sub == 'log':
            return None
        limits = [] if any(re.match(r'-[SG]', w) for w in said) else [w for w in said if re.fullmatch(r'-\d+|-n\d*|--max-count=.*|--since=.*|--until=.*|--after=.*|--before=.*|--author=.*|--grep=.*|--no-merges|--merges|--first-parent|--all|--branches.*|--reflog|--follow|-i', w)]
        if '-n' in limits:
            after = words[words.index('-n') + 1] if words.index('-n') + 1 < len(words) else '1'
            limits[limits.index('-n')], revs = '-n' + after, [r for r in revs if r != after]
        listed = git(cwd, 'log', '--format=%s', *limits, *revs, '--', *paths)
        if listed is None:
            return None  # Git will say itself what is wrong with it.
        if CLOSED in listed.lower() or any(closed_tree(cwd, r) for r in [r.split('..')[-1] or 'HEAD' for r in revs] or ['HEAD']):
            raise Stop(CLOSED_SAYS)
    elif sub == 'show':
        if any(w in ('-s', '--no-patch') for w in said):
            return None
        for rev in revs or ['HEAD']:
            if '..' in rev:
                if titles(cwd, rev):
                    raise Stop(CLOSED_SAYS)
                continue
            sha = (git(cwd, 'rev-parse', '--verify', '-q', rev + '^{commit}') or '').strip()
            found = titles(cwd, rev) if sha else []
            if sha in (found or ()) or any(not f.startswith(WORKED_ON) for f in found or ()):
                raise Stop(CLOSED_SAYS)
    elif sub in ('blame', 'annotate'):
        if titles(cwd, *(revs or ['HEAD'])):
            raise Stop('git blame 會顯示「' + CLOSED + '」提交改過的行。\n改成：git log --format="%h %ad %s" -- <檔案> 看有哪些修改，再直接讀目前的檔案。')
        return None
    elif sub == 'archive':
        if any(closed_tree(cwd, r) for r in revs):
            raise Stop(CLOSED_SAYS)
    elif sub != 'cat-file':
        if any(w in ('--quiet', '--exit-code', '--shortstat', '--no-index') for w in said) and not any(w in ('-p', '--patch') for w in said):
            return None
        ends = [e or 'HEAD' for r in revs for e in re.split(r'\.{2,3}', r)]
        if len(revs) == 1 and '...' in revs[0]:  # From where the second one began, so nothing of the first one is shown.
            seen, between = ends[1:], ends[0] + '..' + ends[1]
        else:
            ends += ['HEAD'] if len(ends) < 2 else []
            seen, between = ends, '...'.join(ends[:2]) if len(ends) > 1 else ''
        if any(closed_tree(cwd, e) for e in seen) or between and titles(cwd, between):
            raise Stop(CLOSED_SAYS)
    # A patch shows three more lines around each change, and they may be locked.
    if sub != 'archive' and not any(w in ('-U0', '--unified=0', '--stat', '--name-only', '--name-status', '--numstat', '--shortstat') for w in said) and not command.to_file:
        for p in paths:
            if p.replace('\\', '/').rsplit('/', 1)[-1] in open_lines.FILES:
                raise Stop(f'差異會多印前後三行，可能帶出 {p.rsplit("/", 1)[-1]} 的 OWNER-LOCK 段落。\n改成：同一個指令加 -U0。')
    return None


def lock_kept(cwd):
    """Before a commit: the locked sections are the ones of the last commit, or of a branch that is being merged."""
    top = top_of(cwd)
    names = ['app/' + n for n in open_lines.FILES]
    for name in (git(top, 'diff', '--name-only', 'HEAD', '--', *names) or '').split():
        path = top / name
        here = [path.read_text('utf-8', 'replace') if path.is_file() else '', git(top, 'show', ':' + name) or '']
        before = [open_lines.kept(git(top, 'show', f'{rev}:{name}') or '') for rev in ('HEAD', 'MERGE_HEAD')]
        if any(open_lines.kept(text) not in before for text in here):
            raise Stop(f'{name} 的 OWNER-LOCK 段落和上一個提交不同。這些段落必須逐 byte 不變。\n'
                       f'改成：git checkout HEAD -- {name}，再只重做段落以外的修改。如果是 owner 要改這一段，請他自己提交。')
    changed = [line[3:].strip('"') for line in (git(top, 'status', '--porcelain', '--untracked-files=all') or '').splitlines()]
    page = [n for n in changed if n.startswith('board_ui/')]
    notes = []
    if changed and (top / 'app/noctq_board.py').is_file() and (top / 'tools/check_repo.py').is_file():
        import check_repo
        found = [f'{p.where}：{p.says}' for p in check_repo.check(top) if p.file in changed]
        if found:
            notes.append(('這次修改還缺：\n' + '\n'.join(found[:12]), 'check' + hashlib.sha256(''.join(found).encode()).hexdigest()[:12]))
    if page and not any(n.startswith('docs/') for n in changed):
        notes.append((f'改了網頁（{page[0]} 等 {len(page)} 個檔），docs/ 沒有一起改。畫面、按鈕名稱或操作有變時，請更新 docs/GUIDE.md。沒有變就不用理會。', 'docs'))
    return notes


def scanned(words, cwd):
    """Before a push: tools/scan_private.py has seen exactly these files. It leaves a note, because it needs two seconds itself."""
    top = top_of(cwd)
    if not (top / 'tools/scan_private.py').is_file() or any(w in ('--delete', '-d', '--dry-run', '-n') for w in words) or 'noctq_scanned' not in (top / 'tools/scan_private.py').read_text('utf-8'):
        return None
    names = [w.lstrip('+') for w in words if not w.startswith('-')][1:]
    sources = [n.split(':')[0] for n in names if not n.startswith(':')] if names else ['HEAD']
    note = Path((git(top, 'rev-parse', '--path-format=absolute', '--git-common-dir') or '').strip()) / 'noctq_scanned'
    seen = note.read_text('ascii').split() if note.is_file() else []
    for source in sources:
        tree = (git(top, 'rev-parse', '--verify', '-q', source + '^{tree}') or '').strip()
        if tree and tree not in seen:
            raise Stop(f'{source} 的內容還沒有掃描過，或掃描後又改過。repo 是公開的。\n改成：先執行 python tools/scan_private.py --untracked --commits，命中 0 處之後再推送。')
    return None


def readers(command, before, cwd):
    """cat, grep and the others: neither a closed tree nor a locked section."""
    name, words = command.name, command.words[1:]
    asked = search_of(name, words) if name in SEARCH else None
    said = asked['paths'] if asked else words
    include, exclude, deep = (asked['include'], asked['exclude'], asked['deep']) if asked else ([], [], False)
    if command.sets.get('xargs') is not None:  # The names come from the command before it.
        came = [w for c in before[-3:] for w in c.words[1:]]
        said, deep = [*said, *came], True
        include = include or [came[n + 1] for n, w in enumerate(came[:-1]) if w in ('-name', '-iname')]
    silent = command.leads == '|' and command.after in COUNTS or command.to_file
    looked = set()
    for path in meant(said, cwd):
        if path.is_dir():
            if not deep:
                continue
            others_below(path)
        elif leaves_out(path, include, exclude):
            continue
        if (folder := path if path.is_dir() else path.parent) not in looked:
            looked.add(folder)
            open_to_read(path)
        for file in locked_below(path) if path.is_dir() else [path] if is_locked(path) else []:
            if not silent and not leaves_out(file, include, exclude) and shows(command, file, asked):
                raise Stop(lock_note(file.name))


def others_below(folder):
    """A search from above would go through the worktrees of everybody."""
    top = top_of(folder)
    common = next((p / '.git/worktrees' for p in (folder, *folder.parents) if (p / '.git/worktrees').is_dir()), None)
    if not common or top and top != common.parents[1]:
        return
    for note in common.glob('*/gitdir'):
        try:
            place = Path(note.read_text('utf-8').strip()).parent
        except OSError:
            continue
        if folder != place and folder in place.parents and not (top == folder and str(place.relative_to(folder)).startswith(('cache', '.claude'))):
            raise Stop(f'「{folder.name}」底下有其他工作樹，從上層搜尋會讀到不能讀的分支。\n改成：先 cd "<你的工作樹的絕對路徑>" || exit 1，只搜尋 app、board_ui、tests 這類資料夾。')


def folder_after(command, cwd, text, safe):
    """Where the next command runs. cd to a folder that is not there leaves the shell in the old one, and the rest reads or tests another branch."""
    words = [w for w in command.words[1:] if not re.fullmatch(r'-(?:P|L|Path|LiteralPath)', w)]
    if not words or words[0] == '-':
        return None
    there = path_of(words[0], cwd)
    if there is None or there.is_dir():
        return there
    if not safe and command.leads not in ('&&', '') and not WORKED.search(text):
        raise Stop(f'沒有「{words[0]}」這個資料夾。cd 失敗後，後面的指令會在別的工作樹繼續跑。\n改成：cd "<絕對路徑>" || exit 1，並先確認資料夾存在。')
    return there


def shell(text, cwd, powershell):
    commands, notes, safe = plain(split(text, powershell)), [], bool(re.search(r"(?m)^\s*set -\w*e|ErrorActionPreference\s*=\s*['\"]?Stop", text))
    for n, command in enumerate(commands):
        command.after = commands[n + 1].name if n + 1 < len(commands) else ''
        if command.name == 'xargs':
            command.sets['xargs'] = ''
            command.words = [w for w in command.words[1:] if not re.fullmatch(r'-(?:0|r|d.*|n\d*|P\d*|I.*|\{\})', w) and not (w.isdigit() or w == '{}')]
        before = []
        for earlier in reversed(commands[:n]):
            if (commands[commands.index(earlier) + 1]).follows != '|':
                break
            before.insert(0, earlier)
        ports(command, text)
        kills(command, before)
        if command.name in ('cd', 'pushd', 'chdir', 'set-location', 'sl', 'push-location'):
            cwd = folder_after(command, cwd, text, safe or command.leads == '||')
            continue
        defaults(command, cwd, text)
        if command.name == 'git':
            notes += git_reads(command, cwd) or []
        elif command.name in READ:
            readers(command, before, cwd)
    return notes


def read_tool(said, cwd):
    path = path_of(said.get('file_path') or '', cwd)
    if not path or not path.is_file():
        return
    open_to_read(path)
    if is_locked(path):
        first = int(said.get('offset') or 1)
        last = first + int(said.get('limit') or 10 ** 6) - 1
        closed = open_lines.sections(path.read_text('utf-8', 'replace'))
        if any(first <= b and a <= last for a, b in closed):
            raise Stop(lock_note(path.name, f'鎖定的是第 {"、".join(f"{a}–{b}" for a, b in closed)} 行，可以用 offset 和 limit 避開。'))


def grep_tool(said, cwd):
    path = path_of(said.get('path') or '.', cwd)
    if not path or not path.exists():
        return
    if path.is_dir():
        others_below(path)
    open_to_read(path)
    if said.get('output_mode') != 'content':
        return
    around = number(said.get('context') or said.get('-C') or 0)
    globs = re.split(r'[\s,]+(?![^{]*\})', said.get('glob') or '')
    kinds = {'py': None, 'python': None}
    if said.get('type') and said['type'] not in kinds:
        return
    include = [g for part in globs if part and not part.startswith('!') for g in unfold(part)]
    exclude = [g for part in globs if part.startswith('!') for g in unfold(part[1:])]
    for file in locked_below(path) if path.is_dir() else [path] if is_locked(path) else []:
        text = file.read_text('utf-8', 'replace')
        if not leaves_out(file, include, exclude) and (said.get('multiline') or hits(text, [said.get('pattern') or ''], before=max(around, number(said.get('-B'))), after=max(around, number(said.get('-A'))), only=bool(said.get('-o')))):
            raise Stop(lock_note(file.name))


def unfold(pattern):
    """*.{js,css} is two patterns."""
    m = re.search(r'\{([^{}]*)\}', pattern)
    return [pattern[:m.start()] + part + pattern[m.end():] for part in m[1].split(',')] if m else [pattern]


def edit_tool(tool, said, cwd):
    path = path_of(said.get('file_path') or '', cwd)
    if not path or not is_locked(path):
        return
    text = path.read_text('utf-8', 'replace')
    if tool == 'Write':
        after = said.get('content') or ''
    else:
        after = text.replace(said.get('old_string') or '\0', said.get('new_string') or '', -1 if said.get('replace_all') else 1)
    if open_lines.kept(after) != open_lines.kept(text):
        raise Stop(f'這會改到 {path.name} 的 OWNER-LOCK 段落。這些段落必須逐 byte 不變。\n改成：只改段落以外的行。看得到的行用 {LOOK}app/{path.name} 查。需要改段落時，寫進報告，由 owner 決定。')


# The events

def before_tool(said):
    tool, given, cwd = said.get('tool_name') or '', said.get('tool_input') or {}, Path(said.get('cwd') or '.')
    if tool in SHELLS or tool.endswith('__start_process'):
        text = given.get('command') or ''
        return shell(text, cwd, tool == 'PowerShell' or tool.endswith('__start_process') and os.name == 'nt')
    if tool == 'Read':
        read_tool(given, cwd)
    elif tool == 'Grep':
        grep_tool(given, cwd)
    elif tool in ('Edit', 'Write'):
        edit_tool(tool, given, cwd)
    elif PLACE.search(json.dumps(given)):
        port_stop()
    return []


def after_tool(said):
    """What the checks of the repository say about the file that was just changed."""
    path = path_of((said.get('tool_input') or {}).get('file_path') or '', Path(said.get('cwd') or '.'))
    top = top_of(path) if path else None
    if not top or not (top / 'app/noctq_board.py').is_file() or not (top / 'tools/check_repo.py').is_file():
        return []
    import check_repo
    return [f'{p.where}：{p.says}' for p in check_repo.about(top, path)]


def once(said, key):
    """Whether this session has not heard it yet."""
    note = Path(tempfile.gettempdir()) / 'noctq-guard' / re.sub(r'\W', '', f"{said.get('session_id')}{said.get('agent_id') or ''}{key}")
    if note.exists():
        return False
    note.parent.mkdir(exist_ok=True)
    note.touch()
    return True


def welcome():
    """What every session and every subagent has to know before the first command."""
    text = (HERE.parent / 'AGENTS.md').read_text('utf-8')
    part = text.partition('<!-- every agent -->')[2].partition('<!-- end -->')[0].strip()
    return f'{part}\n\n完整規則：{(HERE.parent / "AGENTS.md").as_posix()}' if part else ''


def answer(said):
    event = said.get('hook_event_name')
    out = {'hookEventName': event}
    if event == 'PreToolUse':
        try:
            notes = [note for note, key in before_tool(said) if once(said, key)]
        except Stop as reason:
            return {'hookSpecificOutput': {**out, 'permissionDecision': 'deny', 'permissionDecisionReason': f'Noct-Q 防呆擋下：{reason}'}}
    elif event == 'PostToolUse':
        notes = after_tool(said)
    elif event in ('SessionStart', 'SubagentStart'):
        notes = [welcome()]
    else:
        notes = []
    notes = [n for n in notes if n]
    return {'hookSpecificOutput': {**out, 'additionalContext': 'Noct-Q：' + '\n'.join(notes)}} if notes else None


def main():
    if os.environ.get('NOCTQ_GUARD') == '0':
        return
    said = {}
    try:
        said = json.loads(sys.stdin.buffer.read().decode('utf-8', 'replace'))
        reply = answer(said)
    except Exception as exc:  # A guard that is broken must not hold up the work of everybody.
        reply = {'hookSpecificOutput': {'hookEventName': said.get('hook_event_name') or 'PreToolUse', 'additionalContext': f'Noct-Q 的防呆工具沒有查成，這一次沒有檢查（{type(exc).__name__}: {str(exc)[:200]}）。請自己照 AGENTS.md 確認，並回報給維護者。'}}
    if reply:
        sys.stdout.write(json.dumps(reply, ensure_ascii=True))


if __name__ == '__main__':
    main()
