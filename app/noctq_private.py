"""Which styles, trainings and LoRA files are private, so that none of them leaves this computer without a password.

The person marks a name. What belongs to it is private too: a style and a training that share a LoRA or a picture, a name with the -2
that it got beside another one, a style under its new name. Such a tie can be gone tomorrow, so what was found once is kept in the settings.
When it is not certain, it is private. Only the person says that a name is not, and that counts for this name alone.
"""
import contextlib
import functools
import hashlib
import json
import os
import re
import time

from noctq_backup import ABOUT, SHOTS
from noctq_config import CONFIG
from noctq_training import HOME, RECIPES, SUFFIXES, fair

STYLES = CONFIG.data_dir / 'styles'


def folders(home):
    return sorted(p.name for p in home.iterdir() if p.is_dir() and fair(p.name)) if home.is_dir() else []


def looks():
    """The folders that are a style. One without 畫風.json is none, and the menu leaves it out too: a new one that was cut off, or something else that lies there."""
    def is_one(name):
        try:
            return bool((STYLES / name / ABOUT).stat())
        except FileNotFoundError:
            return False
        except OSError:  # It is there, and nobody can look at it right now.
            return True
    return [name for name in folders(STYLES) if is_one(name)]


@functools.lru_cache(4096)
def told_by(path, _size, _time):
    with open(path, 'rb') as file:
        return hashlib.file_digest(file, 'sha256').digest()


def shared(homes):
    """[names] for every picture that is in more than one of these: [(name, folder)]. Only those of the same size are read, and each of them once."""
    sizes, found = {}, {}
    for name, folder in homes:
        with contextlib.suppress(OSError), os.scandir(folder) as files:
            for file in files:
                if os.path.splitext(file.name)[1].lower() in SUFFIXES and file.is_file():
                    sizes.setdefault((about := file.stat()).st_size, []).append((name, file.path, about.st_mtime_ns))
    for size, files in sizes.items():
        for name, path, moment in files if len({name for name, *_ in files}) > 1 else ():
            with contextlib.suppress(OSError):
                found.setdefault(told_by(path, size, moment), set()).add(name)
    return [names for names in found.values() if len(names) > 1]


def whose(file):
    """The training that made this LoRA, by its name, or None. A copy beside another one has a number more."""
    made = re.fullmatch(r'(.+)-v\d+-\d+(-\d+)*\.safetensors', file, re.I)
    return made and made[1]


def family(name):
    """The same for a name and for what it is called beside another one."""
    return (re.sub(r'(-\d+)+$', '', name) or name).casefold()


def said(name):
    """What a style says about itself, or None when it cannot be read right now."""
    for _ in range(40):
        try:
            found = json.loads((STYLES / name / ABOUT).read_bytes())
            return found if isinstance(found, dict) else None
        except PermissionError:  # It is being replaced.
            time.sleep(.025)
        except (OSError, ValueError):
            break
    return None


class Marks:
    """now: the settings with 'private' and 'open', names that the person marked and names that are not private, 'owners': {LoRA file: names}
    and 'made': {when a style was made: its name}, which are what was found before."""

    def __init__(self, now):
        styles, trainings = {name: said(name) for name in looks()}, folders(HOME)
        self.now, self.names, self.ties, self.files, self.made = now, {}, {}, {*now.get('owners', {})}, {}
        for file, names in now.get('owners', {}).items():
            self.tie(self.lora_tie(file), whose(file), *names)
        for name, about in styles.items():
            rows, made = (about or {}).get('loras'), (about or {}).get('made')
            for file in [row['file'] for row in (rows if isinstance(rows, list) else ()) if isinstance(row, dict) and fair(row.get('file'))]:
                self.files.add(file)
                self.tie(self.lora_tie(file), name, whose(file))
            if made:  # It stays the same when the style gets another name.
                self.made[str(made)] = name
                self.tie(f'made {made}', name, now.get('made', {}).get(str(made)))
        for name in trainings:  # Somebody may have given the folder another name. What it was made with still has the first one.
            recipes = (re.fullmatch(r'(.+)-v\d+(-\d+)*', path.stem) for path in (HOME / name / RECIPES).glob('*.json'))
            self.tie(f'training {name}', name, *(made[1] for made in recipes if made))
        for n, names in enumerate(shared([*((name, STYLES / name / SHOTS) for name in styles), *((name, HOME / name) for name in trainings)]) if now.get('private') else ()):
            self.tie(f'picture {n}', *names)  # Such as a style that was saved once more under another name.
        for name in [*styles, *trainings, *now.get('private', ()), *self.names.values()]:
            self.tie(f'name {family(name)}', name)
        self.private = {name.casefold() for name in now.get('private', ())}
        self.open = {name.casefold() for name in now.get('open', ())} - self.private
        self.grow()
        self.sure, unread = {*self.private}, {name.casefold() for name, about in styles.items() if about is None} - self.open
        self.blind = bool(self.private and unread)  # Nobody can tell which LoRA belong to such a style.
        if self.blind:
            self.private |= unread
            self.grow()

    @staticmethod
    def lora_tie(file):
        return 'lora ' + family(re.sub(r'\.safetensors$', '', file, flags=re.I))

    def tie(self, what, *names):
        """These names belong together."""
        for name in filter(None, names):
            self.names.setdefault(name.casefold(), name)
            self.ties.setdefault(what, set()).add(name.casefold())

    def grow(self):
        while more := {name for tied in self.ties.values() if tied & self.private for name in tied} - self.private - self.open:
            self.private |= more

    def holds(self, name):
        """Whether this name of a style or training is private, also one that is new."""
        name = name.casefold()
        return name in self.private or name not in self.open and bool(self.ties.get(f'name {family(name)}', set()) & self.private)

    def why(self, file):
        """The private names that a LoRA file belongs to."""
        tied = {*self.ties.get(self.lora_tie(file), ()), *([whose(file).casefold()] if whose(file) else [])}
        return sorted(self.names.get(name, name) for name in tied if self.holds(name))

    def lora(self, file):
        """Whether this LoRA file is private."""
        return self.blind or bool(self.why(file))

    def listed(self):
        return sorted(self.names[name] for name in self.private)

    def found(self):
        """What to keep in the settings from now on."""
        def sure(names):
            return sorted(self.names[name] for name in names if name in self.sure)
        owners = {file: {*self.now.get('owners', {}).get(file, ()), *sure(self.ties[self.lora_tie(file)])} for file in self.files if self.ties.get(self.lora_tie(file), set()) & self.sure}
        return {'private': sure(self.sure), 'owners': {**self.now.get('owners', {}), **{file: sorted(names) for file, names in owners.items()}},
                'made': {**self.now.get('made', {}), **{made: name for made, name in self.made.items() if name.casefold() in self.sure}}}
