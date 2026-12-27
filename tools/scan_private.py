"""Stop private data before it reaches a public repository.

Reads what Git would publish (the index), so an unsaved cleanup cannot hide a
staged leak. Reports file, line and rule only. The matched text is never shown.

Personal words belong in .private-words.local, one per line. That file is
ignored by Git, and this script must never contain such a word.
"""
import argparse
import re
import subprocess
import sys
from pathlib import Path

WORDS = '.private-words.local'
BINARY = {
    'image-file': 'png jpg jpeg webp gif bmp tif tiff heic avif psd',
    'database-file': 'sqlite sqlite3 db sqlite-wal sqlite-shm sqlite3-wal sqlite3-shm db-wal db-shm',
    'model-file': 'safetensors gguf ckpt pt pth onnx',
    'key-file': 'pem key pfx p12 ppk',
    'log-file': 'log',
}
SUFFIX = {'.' + ext: rule for rule, group in BINARY.items() for ext in group.split()}
LOCAL = re.compile(r'(?i)(?:\A|/)(?:\.env(?:\.(?!example\Z)[^/]*)?|noctq\.local\.json[^/]*|\.private-words[^/]*|id_(?:rsa|ed25519|ecdsa))\Z')
MAGIC = ((b'\x89PNG\r\n', 'image-file'), (b'\xff\xd8\xff', 'image-file'), (b'GIF8', 'image-file'),
         (b'SQLite format 3\0', 'database-file'), (b'GGUF', 'model-file'))
# Placeholders that documentation may use as a user folder.
PLACEHOLDER = r'(?:public|default|runneradmin|you|user|username|example|name)(?=[\\/\s"\'`<>|),;:]|\Z)'
RULES = {
    'user-path': re.compile(
        r'(?i)(?:(?<![a-z0-9])[a-z]:[\\/]+|(?<![\w.])/(?:mnt/)?[a-z]/+|(?<![\w.:/])/)users[\\/]+(?!' + PLACEHOLDER
        + r')[^\\/\s"\'`<>|*?{}%$\[(]+|(?<![\w.:/])/home/(?!' + PLACEHOLDER + r')[a-z_][\w.-]*'),
    'token': re.compile(
        r'(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,}|hf_[A-Za-z0-9]{30,}|sk-[\w-]{20,}'
        r'|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,})'),
    'assigned-secret': re.compile(
        r'(?i)(?:passw(?:or)?d|secret|api[_-]?key|access[_-]?token|auth[_-]?token)["\']?\s*[:=]\s*["\']'
        r'(?=[^"\'\s]*\d)(?=[^"\'\s]*[a-z])[^"\'\s]{12,}["\']'),
    'private-key': re.compile(r'-----BEGIN (?:[A-Z]+ )*PRIVATE KEY'),
    'embedded-image': re.compile(r'data:image/(?!svg)[\w.+-]+;base64,[A-Za-z0-9+/]{400,}'),
}
EMAIL = re.compile(r'(?<![\w.%+-])([\w.%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.([A-Za-z]{2,}))(?![\w-])')
SAFE_DOMAIN = re.compile(r'(?i)(?:.*\.)?(?:example\.(?:com|org|net)|example|test|invalid|localhost|users\.noreply\.github\.com)\Z')


DRAWING = re.compile(r'(?:docs/images/|board_ui/style-)[a-z0-9-]+\.jpg\Z')
SIGNS = ('board_ui/icon-192.png', 'board_ui/icon-512.png', 'board_ui/icon-mask.png')  # What a phone shows for the page among its apps.


def bare_jpeg(blob):
    """True when the file holds a picture and nothing else: no camera data, no place, no comment, no text."""
    at = 2
    while blob[:2] == b'\xff\xd8' and blob[at:at + 1] == b'\xff' and at + 4 <= len(blob):
        kind, size = blob[at + 1], int.from_bytes(blob[at + 2:at + 4], 'big')
        if kind == 0xDA:
            return blob.endswith(b'\xff\xd9') and blob.count(b'\xff\xd9') == 1
        if kind == 0xFE or 0xE1 <= kind <= 0xEF:
            return False
        at += 2 + size
    return False


def bare_png(blob):
    """The same for a PNG: only its size, its picture and its end. ComfyUI writes the whole workflow into another part."""
    at, parts = 8, []
    while blob[:8] == b'\x89PNG\r\n\x1a\n' and at + 12 <= len(blob):
        parts.append(blob[at + 4:at + 8])
        at += 12 + int.from_bytes(blob[at:at + 4], 'big')
    return at == len(blob) and len(parts) > 2 and parts[0] == b'IHDR' and parts[-1] == b'IEND' and set(parts[1:-1]) == {b'IDAT'}


class ScanError(RuntimeError):
    pass


def git(root, *args, data=None):
    done = subprocess.run(['git', '-C', str(root), *args], input=data, capture_output=True)
    if done.returncode:
        raise ScanError(f'git {args[0]} 失敗：' + done.stderr.decode('utf-8', 'replace').strip())
    return done.stdout


def private_email(text):
    for user, domain, _ in EMAIL.findall(text):
        automated = user.lower() in ('noreply', 'no-reply', 'git')
        if not automated and not SAFE_DOMAIN.match(domain):
            return True
    return False


def flat(text):
    """One spelling for D:\\a, D:\\\\a and D:/a, whatever the letter case."""
    return re.sub(r'[\\/]+', '/', text).casefold()


def load_words(path):
    lines = path.read_text(encoding='utf-8-sig').splitlines()
    words = [flat(line.strip()) for line in lines if line.strip() and not line.lstrip().startswith('#')]
    if any(len(word) < 2 for word in words):
        raise ScanError(f'{path.name} 的每個字詞至少要 2 個字元。')
    return words


def words_file(root):
    """The list lies in the main folder. A worktree has none of its own, and would be scanned without it."""
    own = root / WORDS
    if own.is_file() and load_words(own):
        return own
    try:
        return common(root).parent / WORDS
    except ScanError:  # An old Git.
        return own


def common(root):
    return Path(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir').decode('utf-8').strip())


def state(root):
    """(the last commit, whether the index holds the same files). None without a commit."""
    try:
        commit, tree = git(root, 'rev-parse', 'HEAD', 'HEAD^{tree}').decode('ascii').split()
        return commit, git(root, 'write-tree').decode('ascii').strip() == tree
    except ScanError:
        return None


def remember(root, commit, worded):
    """Notes in the folder of Git which commit was found clean, with its files, message and author. tools/guard.py asks for it before a push. Each has a file of its own, because many worktrees scan at once."""
    try:
        notes = common(root) / 'noctq_scanned.d'
        notes.mkdir(exist_ok=True)
        (notes / commit).write_text('words' if worded else 'no words', 'ascii')
        for old in sorted(notes.iterdir(), key=lambda p: p.stat().st_mtime)[:-200]:
            old.unlink(missing_ok=True)
    except (ScanError, OSError, UnicodeError):
        pass  # The scan itself is what counts.


def scan_text(text, words=(), login=None):
    """Yield (line, rule). login: the account that publishes. Only its whole name may hold a private word."""
    public = re.compile(rf'(?<![\w-]){re.escape(login)}(?![\w-])') if login else None
    for number, line in enumerate(text.splitlines(), 1):
        for rule, pattern in RULES.items():
            if pattern.search(line):
                yield number, rule
        if private_email(line):
            yield number, 'email'
        if words:
            plain = flat(public.sub('', line) if public else line)
            if any(word in plain for word in words):
                yield number, 'private-word'


def scan_blob(name, blob, words=(), login=None):
    hits = [(0, rule) for _, rule in scan_text(name, words)]
    if LOCAL.search(name):
        hits.append((0, 'local-file'))
    lower = name.lower()
    kind = next((rule for ext, rule in SUFFIX.items() if lower.endswith(ext)), None) \
        or next((rule for magic, rule in MAGIC if blob.startswith(magic)), None) \
        or ('image-file' if blob[:4] == b'RIFF' and blob[8:12] == b'WEBP' else None)
    if kind == 'image-file' and (DRAWING.match(name) and bare_jpeg(blob) or name in SIGNS and bare_png(blob)):
        return hits  # Pictures for the documents. A person has to look at them before they are added.
    if kind:
        return hits + [(0, kind)]
    if blob.startswith((b'\xff\xfe', b'\xfe\xff')):
        text = blob.decode('utf-16', 'replace')
    elif b'\0' in blob:
        return hits + [(0, 'binary-file')]
    else:
        text = blob.decode('utf-8-sig', 'replace')
    return hits + list(scan_text(text, words, login))


def index_blobs(root):
    """Staged content, read in one git process."""
    entries = []
    for item in git(root, 'ls-files', '-s', '-z').split(b'\0'):
        if item:
            meta, name = item.split(b'\t', 1)
            mode, oid, _ = meta.split()
            if mode != b'160000':  # A submodule has no blob here.
                entries.append((oid, name.decode('utf-8', 'surrogateescape')))
    if not entries:
        return
    out = git(root, 'cat-file', '--batch', data=b''.join(oid + b'\n' for oid, _ in entries))
    at = 0
    for oid, name in entries:
        end = out.index(b'\n', at)
        head = out[at:end].split()
        if len(head) != 3 or head[0] != oid:
            raise ScanError(f'讀不到 {name}')
        size = int(head[2])
        yield name, out[end + 1:end + 1 + size]
        at = end + size + 2


def new_blobs(root):
    for item in git(root, 'ls-files', '--others', '--exclude-standard', '-z').split(b'\0'):
        if item:
            name = item.decode('utf-8', 'surrogateescape')
            yield name, (Path(root) / name).read_bytes()


def is_account(name, address):
    """True for a GitHub login with its anonymous address. The web address of the repository shows the same login."""
    user, _, domain = address.partition('@')
    return domain == 'users.noreply.github.com' and user.rpartition('+')[2] == name


def publisher(root):
    """The GitHub login of the newest commit, or None. Every visitor of the repository sees it anyway."""
    try:
        name, address = git(root, 'log', '-1', '--format=%an%x1f%ae').decode('utf-8', 'replace').strip().split('\x1f')
    except (ScanError, ValueError):
        return None
    return name if is_account(name, address) else None


def commit_texts(root):
    """Names and addresses in commits are public too, and are hard to take back."""
    raw = git(root, 'log', '--format=%h%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%B%x1e').decode('utf-8', 'replace')
    for record in raw.split('\x1e'):
        if record.strip():
            short, author, address, committer, other, body = record.strip('\n').split('\x1f', 5)
            people = [v for pair in ((author, address), (committer, other)) if not is_account(*pair) for v in pair]
            yield short, '\n'.join([*people, body])


def scan(root, words=(), *, untracked=False, commits=False):
    hits, count, login = [], 0, publisher(root)
    sources = [index_blobs(root)] + ([new_blobs(root)] if untracked else [])
    for source in sources:
        for name, blob in source:
            count += 1
            hits += [(name, line, rule) for line, rule in scan_blob(name, blob, words, login)]
    if commits:
        for short, text in commit_texts(root):
            hits += [(f'commit {short}', 0, rule) for rule in sorted({r for _, r in scan_text(text, words)})]
    return hits, count


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, 'reconfigure'):
            stream.reconfigure(encoding='utf-8', errors='backslashreplace')
    parser = argparse.ArgumentParser(description='掃描 Git 即將公開的內容。只列出檔名、行號與規則，不顯示內容。')
    parser.add_argument('--untracked', action='store_true', help='也掃描尚未加入 Git、但沒有被忽略的檔案')
    parser.add_argument('--commits', action='store_true', help='也檢查提交的作者、信箱與訊息')
    parser.add_argument('--require-words', action='store_true', help=f'沒有 {WORDS} 就視為失敗。第一次公開前請使用')
    parser.add_argument('--root', default=Path(__file__).resolve().parents[1], type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    try:
        root = Path(git(args.root, 'rev-parse', '--show-toplevel').decode('utf-8').strip())
        file = words_file(root)
        words = load_words(file) if file.is_file() else []
        if not words:
            print(f'注意：沒有可用的 {WORDS}，這次沒有檢查個人字詞。', file=sys.stderr)
            if args.require_words:
                return 2
        before = state(root)
        hits, count = scan(root, words, untracked=args.untracked, commits=args.commits)
    except (ScanError, OSError) as exc:
        print(f'掃描沒有完成：{exc}', file=sys.stderr)
        return 2
    for name, line, rule in hits:
        print(f'{name}:{line}: {rule}' if line else f'{name}: {rule}')
    print(f'掃描 {count} 個檔案，命中 {len(hits)} 處。')
    if not hits and args.commits and before and before[1] and state(root) == before:  # What was scanned is what the last commit holds.
        remember(root, before[0], bool(words))
    return 1 if hits else 0


if __name__ == '__main__':
    sys.exit(main())
