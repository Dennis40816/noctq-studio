"""Print a program file without its OWNER-LOCK sections. The other lines keep their numbers.

    python tools/open_lines.py app/noctq_expand.py                  every open line
    python tools/open_lines.py app/noctq_expand.py --lines 330-380  only these
    python tools/open_lines.py app/noctq_expand.py --find "def _"   only the lines that match, -C 3 for more around them

Searching counts as reading, so grep, sed and cat may show a section by accident. This program cannot."""
import argparse
import re
import sys
from pathlib import Path

FILES = ('noctq_prompt.py', 'noctq_expand.py')  # The files of app/ that have such sections.
SIGN = re.compile(r'OWNER-LOCK (BEGIN|END)\b')


def sections(text):
    """The first and the last line of every section, with its two signs. One without an end goes on to the end of the file, and one without a beginning starts after the one before."""
    found, begun, lines = [], 0, text.splitlines()
    for number, line in enumerate(lines, 1):
        sign = SIGN.search(line)
        if sign and sign[1] == 'BEGIN' and not begun:
            begun = number
        elif sign and sign[1] == 'END':
            found.append((begun or (found[-1][1] + 1 if found else 1), number))
            begun = 0
    return found + ([(begun, len(lines))] if begun else [])


def kept(text):
    """What stands in the sections, to compare two versions. It is never printed."""
    lines = text.splitlines(keepends=True)
    return [''.join(lines[a - 1:b]) for a, b in sections(text)]


def shown(text, first=1, last=None, find=None, around=0):
    """(number, line) of the open lines. None in place of a line says that a section was left out there."""
    lines, closed = text.splitlines(), sections(text)
    wanted = set(range(first, min(last or len(lines), len(lines)) + 1))
    locked = {n for a, b in closed for n in range(a, b + 1)}
    if find:
        hits = [n for n in wanted - locked if find.search(lines[n - 1])]
        wanted = {n for hit in hits for n in range(max(1, hit - around), min(len(lines), hit + around) + 1)}
    for n in sorted(wanted):
        if n not in locked:
            yield n, lines[n - 1]
        elif n - 1 not in locked or n - 1 not in wanted:
            yield n, None


def main(argv=None):
    sys.stdout.reconfigure(encoding='utf-8', errors='backslashreplace')
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('file', type=Path)
    parser.add_argument('--lines', default='', help='for example 120-180, 120 or 120-')
    parser.add_argument('--find', type=re.compile, help='a regular expression of Python')
    parser.add_argument('-C', type=int, default=0, metavar='N', help='so many lines around each match')
    args = parser.parse_args(argv)
    text = args.file.read_text('utf-8')
    signs = SIGN.findall(text)
    if signs != ['BEGIN', 'END'] * (len(signs) // 2):
        print('The signs of OWNER-LOCK do not fit together here. Too much is left out rather than too little. Tell the maintainer.', file=sys.stderr)
    first, dash, last = args.lines.partition('-')
    for number, line in shown(text, int(first or 1), int(last or (0 if dash else first) or 0) or None, args.find, args.C):
        print(f'{number}: ' + ('(OWNER-LOCK section, left out)' if line is None else line))


if __name__ == '__main__':
    main()
