"""First-run setup and model check. Standard library only, read-only by default.

It never starts, stops or reconfigures a service. --write creates the settings
file, --download fetches missing models, and nothing else changes the disk.
"""
import argparse
import functools
import hashlib
import importlib.util
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / 'models.json'
HUB = 'https://huggingface.co'
TESTED_COMFY = (0, 49, 0)
TESTED_VRAM_MIB = 15000  # A 16 GB card reports slightly more or less than 16384.
SPARE_BYTES = 10 * 1024 ** 3
MAX_HEADER = 100 * 1024 * 1024
CHUNK = 4 * 1024 * 1024
OK, WARN, FAIL = 'OK', 'WARN', 'FAIL'
# ComfyUI still searches the two older folder names.
FOLDERS = {'unet': ('diffusion_models', 'unet'), 'clip': ('text_encoders', 'clip'), 'vae': ('vae',), 'helper_clip': ('text_encoders', 'clip'), 'turbo_lora': ('loras',),
           'pose_model': ('checkpoints',), 'pose_control': ('model_patches',)}
# Attention written for INT8 models, and room for the desktop. Without that room a 2K picture can push part of the card's
# memory into main memory. Every step then waits for it: 50 to 200 s instead of 13. Measured on a 16 GB card.
FAST = (('--use-ck-attention',), ('--vram-headroom', '1.5'))
OPTIONAL = ('helper_clip', 'turbo_lora', 'pose_model', 'pose_control')  # Settings of their own, outside "models". The workbench draws without them.


class SetupError(RuntimeError):
    """The message is safe to show and says what to do next."""


def _settings_module():
    """Private copy of noctq_config.

    The real module loads the settings at import time, so a missing or broken
    file would stop the very tool that repairs it. Loading a copy against an
    empty file avoids that, and leaves sys.modules alone for the test suite.
    """
    spec = importlib.util.spec_from_file_location('_noctq_setup_config', ROOT / 'app/noctq_config.py')
    module = importlib.util.module_from_spec(spec)
    before = os.environ.get('NOCTQ_CONFIG')
    with tempfile.TemporaryDirectory() as folder:
        empty = Path(folder) / 'empty.json'
        empty.write_text('{}', encoding='utf-8')
        os.environ['NOCTQ_CONFIG'] = str(empty)
        try:
            spec.loader.exec_module(module)
        finally:
            if before is None:
                os.environ.pop('NOCTQ_CONFIG', None)
            else:
                os.environ['NOCTQ_CONFIG'] = before
    return module


settings = _settings_module()


def result(name, status, title, detail, todo=''):
    return {'id': name, 'status': status, 'title': title, 'detail': detail, 'next': todo}


def gib(size):
    return f'{size / 1024 ** 3:.1f} GiB'


def note(text):
    """Progress goes to stderr so --json stays parseable."""
    print(text, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- settings

def read_settings(path):
    """Return (data, error). A broken file is reported, not raised."""
    if not path.is_file():
        return {}, None
    try:
        data = json.loads(path.read_text(encoding='utf-8-sig'))
        settings.Config(data, base=path.parent)
        return data, None
    except (ValueError, OSError) as exc:
        return {}, str(exc)


def apply_overrides(data, pairs):
    data = json.loads(json.dumps(data))
    for pair in pairs:
        key, mark, value = pair.partition('=')
        top, dot, inner = key.strip().partition('.')
        default = settings.DEFAULTS.get(top)
        nested = isinstance(default, dict)
        if not mark or default is None or nested != bool(dot) or (nested and default and inner not in default):
            raise SetupError(f'--set 看不懂「{pair}」。格式是 鍵=值，例如 board_port=18189 或 models.vae=檔名。')
        if not isinstance(default.get(inner, '') if nested else default, str):
            try:
                value = json.loads(value)
            except ValueError:
                raise SetupError(f'{key} 的值要寫成 JSON，例如 18189、true 或 ["--lowvram"]。') from None
        if nested:
            data.setdefault(top, {})[inner] = value
        else:
            data[top] = value
    return data


def tidy(path, base):
    """Inside the project a relative path survives moving the folder."""
    try:
        return Path(path).relative_to(base).as_posix()
    except ValueError:
        return str(path)


def fast_arguments(comfy):
    """The measured start arguments that this ComfyUI knows. An unknown one would keep it from starting."""
    try:
        known = (comfy / 'comfy/cli_args.py').read_text(encoding='utf-8', errors='replace')
    except OSError:
        return []
    return [part for flag, *value in FAST for part in (flag, *value) if f'"{flag}"' in known]


def detect(data, base):
    """Fill only missing keys, and only from fixed places. Never search the disk."""
    data = dict(data)
    if not data.get('python'):
        comfy = settings.Config(data, base=base).comfy_dir
        for item in (comfy.parent / 'python_embeded/python.exe', ROOT / 'python_embeded/python.exe'):
            if item.is_file():
                data['python'] = tidy(item, base)
                break
    if 'comfy_args' not in data:
        flags = fast_arguments(settings.Config(data, base=base).comfy_dir)
        if flags:
            data['comfy_args'] = flags
    if not data.get('ollama_exe'):
        local = os.environ.get('LOCALAPPDATA')
        found = shutil.which('ollama') or (local and Path(local) / 'Programs/Ollama/ollama.exe')
        if found and Path(found).is_file():
            data['ollama_exe'] = tidy(found, base)
    return data


def write_settings(path, data, force):
    settings.Config(data, base=path.parent)
    slim = {k: v for k, v in data.items() if k.startswith('_') or v != settings.DEFAULTS[k]}
    if path.exists() and not force:
        raise SetupError(f'{path.name} 已存在，沒有覆蓋。確定要改寫請加 --force，舊檔會先備份。')
    return replace_file(path, json.dumps(slim, ensure_ascii=False, indent=2) + '\n')


def replace_file(path, text, newline=None):
    """Write all of it or nothing. Returns where the file from before is kept."""
    path.parent.mkdir(parents=True, exist_ok=True)
    backup = None
    if path.exists():
        stamp = time.strftime('%Y%m%d-%H%M%S')
        backup = path.with_name(f'{path.name}.{stamp}.bak')
        count = 1
        while backup.exists():
            backup = path.with_name(f'{path.name}.{stamp}-{count}.bak')
            count += 1
        shutil.copy2(path, backup)
    fresh = path.with_name(path.name + f'.{os.getpid()}.tmp')
    try:
        fresh.write_text(text, encoding='utf-8', newline=newline)
        os.replace(fresh, path)
    finally:
        fresh.unlink(missing_ok=True)
    return backup


def with_key(text, key, value):
    """The same JSON object with this value for one key, or without the key when the value is None. Every other letter of the text stays."""
    between, read = re.compile(r'[\s,:]*'), json.JSONDecoder().raw_decode
    first = text.index('{') + 1
    entries, at = [], between.match(text, first).end()
    while text[at] != '}':
        name, end = read(text, at)
        _, end = read(text, between.match(text, end).end())
        entries.append((name, at, end))
        at = between.match(text, end).end()
    n = max((n for n, entry in enumerate(entries) if entry[0] == key), default=None)  # The last one counts in JSON.
    if value is None:
        if n is None:
            return text
        # Its comma goes with it.
        start, end = (entries[n - 1][2], entries[n][2]) if n else (entries[0][1], entries[1][1] if len(entries) > 1 else entries[0][2])
        return text[:start] + text[end:]
    fresh = '\n  '.join(f'{json.dumps(key)}: {json.dumps(value, ensure_ascii=False, indent=2)}'.split('\n'))
    if n is not None:
        start, end = entries[n][1:]
    elif entries:
        start = end = entries[-1][2]
        fresh = ',\n  ' + fresh
    else:
        start = end = first
        fresh = '\n  ' + fresh + '\n'
    return text[:start] + fresh.replace('\n', '\r\n' if '\r\n' in text else '\n') + text[end:]


def change_start_with(path, action, command):
    """Add a command to start_with, or take it out. Nothing else in the file changes. Returns what happened, for the person who asked."""
    try:
        text = path.read_bytes().decode('utf-8')  # With its byte order mark and its line ends, which stay.
        data = json.loads(text.removeprefix('\ufeff'))
        now = settings.Config(data, base=path.parent).start_with
    except (ValueError, OSError) as exc:
        raise SetupError(f'{path.name} 無法使用，沒有改動：{exc}') from None
    command = command.strip()
    left = [known for known in now if known.casefold() != command.casefold()]
    if action == 'add':
        if left != now:
            return f'已經有這個指令：{command}'
        left.append(command)
    elif left == now:
        raise SetupError(f'沒有這個指令：{command}\n' + ('現在有：\n' + '\n'.join(now) if now else '現在一個都沒有。'))
    backup = replace_file(path, with_key(text, 'start_with', left or None), newline='')
    return ('已加入：' if action == 'add' else '已拿掉：') + f'{command}\n下次執行 Start-NoctQ.ps1 時生效。原來的設定檔備份為 {backup.name}'


def add_basalt_model(path, file, name=None, options=()):
    """Add a model file of Basalt to basalt_models, or change its name and its own options. Nothing else in the file changes. Returns what happened, and quotes nothing that was there."""
    try:
        text = path.read_bytes().decode('utf-8')  # With its byte order mark and its line ends, which stay.
        data = json.loads(text.removeprefix('\ufeff'))
        settings.Config(data, base=path.parent)
    except (ValueError, OSError) as exc:
        raise SetupError(f'{path.name} 無法使用，沒有改動：{exc}') from None
    own = {}
    for pair in options:
        key, mark, value = pair.partition('=')
        if not mark or not key.strip():
            raise SetupError(f'--option 看不懂「{pair}」。格式是 鍵=值，例如 kv=int8 或 spec=0。')
        try:
            own[key.strip()] = json.loads(value)
        except ValueError:
            own[key.strip()] = value.strip()
    full, models = Path(os.path.abspath(path.parent / Path(file).expanduser())), dict(data.get('basalt_models') or {})
    if not full.is_file():
        raise SetupError(f'找不到模型檔，沒有改動：{full}')
    known = next((at for at in models if Path(at).name.casefold() == full.name.casefold()), None)
    before = models.get(known, '')
    before = {'name': before} if isinstance(before, str) else before
    after = {'name': before.get('name', '') if name is None else name.strip(), 'options': {**before.get('options', {}), **own}}
    models[known or str(file).replace('\\', '/')] = after if after['options'] else after['name']
    if known and models == data['basalt_models']:
        return f'已經有這個模型，設定也一樣：{full.stem}'
    try:
        settings.Config({**data, 'basalt_models': models}, base=path.parent)
    except ValueError as exc:
        raise SetupError(f'沒有改動：{exc}') from None
    backup = replace_file(path, with_key(text, 'basalt_models', models), newline='')
    return ('已更新模型：' if known else '已加入模型：') + f'{after["name"] or full.stem}\n重新啟動工作台後生效。原來的設定檔備份為 {backup.name}'


def add_ollama_model(path, tag, name=None):
    """Put a model of Ollama into the menus, or change its name there. It is not made the main one. Returns what happened, and quotes nothing that was there."""
    try:
        text = path.read_bytes().decode('utf-8')  # With its byte order mark and its line ends, which stay.
        data = json.loads(text.removeprefix('\ufeff'))
        settings.Config(data, base=path.parent)
    except (ValueError, OSError) as exc:
        raise SetupError(f'{path.name} 無法使用，沒有改動：{exc}') from None
    tag, more = tag.strip(), dict(data.get('vision_models') or {})
    was, known = more.get(tag), tag in more or tag == data.get('vision_model')
    more[tag] = (was or '') if name is None else name.strip()
    if more.get(tag) == was:
        return f'已經有這個模型，名稱也一樣：{tag}'
    try:
        settings.Config({**data, 'vision_models': more}, base=path.parent)
    except ValueError as exc:
        raise SetupError(f'沒有改動：{exc}') from None
    backup = replace_file(path, with_key(text, 'vision_models', more), newline='')
    return ('已更新模型：' if known else '已加入模型：') + f'{more[tag] or tag}\n重新啟動工作台後生效。原來的設定檔備份為 {backup.name}'


VIDEO_FILES = {'unet': ('diffusion_models', '*h3*fl2va*'), 'clip': ('text_encoders', '*minimax_h3*'), 'vae': ('vae', '*h3_video_vae*'), 'sound': ('vae', '*h3_audio_vae*'),
               'lora': ('loras', '*h3*turbo*'), 'grow': ('latent_upscale_models', '*h3*'), 'control': ('model_patches', '*controlnet_union_2.0*')}
FREE = ('heretic', 'uncensored', 'abliterated', 'unbound')


def add_video_models(path, folder):
    """Open the page /video with the files of MiniMax H3 in this folder, or close it with none. Returns what happened, and quotes nothing that was there."""
    try:
        text = path.read_bytes().decode('utf-8')  # With its byte order mark and its line ends, which stay.
        data = json.loads(text.removeprefix('\ufeff'))
        now = settings.Config(data, base=path.parent)
    except (ValueError, OSError) as exc:
        raise SetupError(f'{path.name} 無法使用，沒有改動：{exc}') from None
    found, home = {}, None
    if folder.strip().casefold() != 'none':
        home = Path(folder).absolute()
        if not (now.comfy_dir / 'comfy_extras/nodes_minimax_h3.py').is_file():
            raise SetupError('這個 ComfyUI 還不會做影片，沒有改動。請先更新 ComfyUI。')
        for key, (kind, name) in VIDEO_FILES.items():
            files = sorted(f.name for f in (home / kind).glob(name + '.safetensors'))
            free = [f for f in files if any(word in f.casefold() for word in FREE)]
            if rest := [f for f in files if f not in free]:
                found[key] = rest[0]
            if key == 'clip' and free:
                found['clip_free'] = free[0]
        if missing := [f'{VIDEO_FILES[key][0]}/{VIDEO_FILES[key][1]}' for key in ('unet', 'clip', 'vae', 'sound') if key not in found]:
            raise SetupError('資料夾裡少了這些檔案，沒有改動：' + '、'.join(missing))
        kinds = sorted({VIDEO_FILES['clip' if key == 'clip_free' else key][0] for key in found})
        (home / 'paths.yaml').write_text('noctq_video:\n  base_path: .\n' + ''.join(f'  {kind}: {kind}\n' for kind in kinds), encoding='utf-8')
    for key, value in (('video_models', found), ('video_dir', str(home) if home else '')):
        if found or key in data:
            text = with_key(text, key, value if found else None)
    try:
        settings.Config(json.loads(text.removeprefix('\ufeff')), base=path.parent)
    except ValueError as exc:
        raise SetupError(f'沒有改動：{exc}') from None
    backup = replace_file(path, text, newline='')
    return (f'已打開影片頁，找到 {len(found)} 個檔案。' if found else '已關掉影片頁。模型檔沒有刪除。') + f'\n重新啟動 ComfyUI 和工作台後生效。原來的設定檔備份為 {backup.name}'


def drop_model(path, word):
    """Take the models whose tag, file or name holds this word out of the menus. The files of the models stay. One on Basalt takes the place of what goes, or else the next one of Ollama. Returns what happened, and names only the models that it is about."""
    try:
        text = path.read_bytes().decode('utf-8')  # With its byte order mark and its line ends, which stay.
        data = json.loads(text.removeprefix('\ufeff'))
        settings.Config(data, base=path.parent)
    except (ValueError, OSError) as exc:
        raise SetupError(f'{path.name} 無法使用，沒有改動：{exc}') from None
    word = word.strip().casefold()
    if not word:
        raise SetupError('--drop-model 要寫模型名稱，或名稱裡的一段文字，例如 qwen3.6。')
    main, more, trains = data.get('vision_model', ''), dict(data.get('vision_models') or {}), data.get('training_model', '')
    files = data.get('basalt_models') or {}
    named = {Path(at).stem for at in files}
    packs = [at for at, how in files.items() if word in Path(at).stem.casefold() or word in str(how.get('name', '') if isinstance(how, dict) else how).casefold()]
    gone = [tag for tag in dict.fromkeys((main, *more, trains)) if tag and tag not in named and word in tag.casefold()]
    if not gone and not packs:
        raise SetupError(f'選單裡沒有名稱含有「{word}」的模型，沒有改動。')
    left = {tag: name for tag, name in more.items() if tag not in gone}
    new = {'vision_models': left}
    if main in gone:  # Another one of Ollama gets the short name of the main one only without Basalt. Old pictures and settings that say "ollama" would name a model that they never used.
        new['vision_model'] = '' if any(at not in packs for at in files) else next(iter(left), '')
    if trains in gone or trains in {Path(at).stem for at in packs}:
        new['training_model'] = ''
    if packs:
        new['basalt_models'] = {at: how for at, how in files.items() if at not in packs}
    for key, value in new.items():
        if key in data and data[key] != value:
            text = with_key(text, key, value)
    if new.get('vision_model') and 'vision_model' not in data:
        text = with_key(text, 'vision_model', new['vision_model'])
    checked = settings.Config(json.loads(text.removeprefix('\ufeff')), base=path.parent)
    backup = replace_file(path, text, newline='')
    heir = next(iter(checked.basalt_models), next(iter(checked.large.values()), ''))
    return ('已從選單拿掉：' + '、'.join([*gone, *(Path(at).stem for at in packs)]) + '\n' + (f'原本選它的地方改用：{heir}' if heir else '原本選它的地方改用內建模型。')
            + f'\n模型檔沒有刪除。重新啟動工作台後生效。原來的設定檔備份為 {backup.name}')


# ------------------------------------------------------------------ checks

def run(command, timeout=20):
    return subprocess.run(command, capture_output=True, text=True, encoding='utf-8', errors='replace',
                          timeout=timeout, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))


PROBE = ('import json,sys\nfrom importlib.metadata import version\nout={}\n'
         'for n in ("aiohttp","Pillow","numpy","torch"):\n'
         ' try: out[n]=version(n)\n except Exception: out[n]=None\n'
         'print(json.dumps([list(sys.version_info[:3]),out]))')


def check_python(cfg):
    title = 'Python 與套件'
    if not cfg.python.is_file():
        return result('python', FAIL, title, f'找不到 {cfg.python}',
                      '用 --set python=路徑 指定 ComfyUI 使用的 python.exe。')
    try:
        done = run([str(cfg.python), '-c', PROBE])
        version, found = json.loads(done.stdout.strip().splitlines()[-1])
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        return result('python', FAIL, title, f'無法執行 {cfg.python}', '確認這個 Python 可以單獨啟動。')
    text = '.'.join(map(str, version)) + '，' + '、'.join(f'{k} {v or "未安裝"}' for k, v in found.items())
    missing = [k for k in ('aiohttp', 'Pillow', 'numpy') if not found[k]]
    if missing:
        return result('python', FAIL, title, text, f'執行："{cfg.python}" -m pip install ' + ' '.join(missing))
    if version < [3, 10]:
        return result('python', FAIL, title, text, '請改用 Python 3.13。')
    if not found['torch'] or '+cpu' in found['torch']:
        return result('python', WARN, title, text, '這個 Python 沒有支援 CUDA 的 torch，ComfyUI 無法用 GPU 生圖。')
    if version[:2] != [3, 13]:
        return result('python', WARN, title, text, '只在 Python 3.13 驗證過。')
    return result('python', OK, title, text)


def check_gpu(cfg):
    title = 'NVIDIA GPU'
    missing = WARN if cfg.sandbox else FAIL
    try:
        done = run(['nvidia-smi', '--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'], 10)
        rows = [[v.strip() for v in line.split(',')] for line in done.stdout.splitlines() if line.strip()]
        name, memory, driver = rows[0]
        memory = int(memory)
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        return result('gpu', missing, title, 'nvidia-smi 沒有回報可用的 GPU。', '安裝或更新 NVIDIA 驅動程式。')
    text = f'{name}，VRAM {gib(memory * 1024 ** 2)}，驅動 {driver}'
    if len(rows) > 1:
        text += f'。共 {len(rows)} 張，工作臺使用第一張'
    if memory < TESTED_VRAM_MIB:
        return result('gpu', WARN, title, text, '只在 16 GB VRAM 驗證過，較小的顯卡可能很慢或記憶體不足。')
    return result('gpu', OK, title, text)


def check_comfy(cfg):
    title = 'ComfyUI'
    if not (cfg.comfy_dir / 'main.py').is_file():
        return result('comfyui', FAIL, title, f'{cfg.comfy_dir} 沒有 main.py',
                      '安裝 ComfyUI，再用 --set comfy_dir=路徑 指定含有 main.py 的資料夾。')

    def text(name):
        try:
            return (cfg.comfy_dir / name).read_text(encoding='utf-8', errors='replace')
        except OSError:
            return ''
    match = re.search(r'__version__\s*=\s*["\'](\d+)\.(\d+)\.(\d+)', text('comfyui_version.py'))
    version = tuple(map(int, match.groups())) if match else None
    shown = '版本 ' + ('.'.join(map(str, version)) if version else '不明')
    if not re.search(r'["\']--offline["\']', text('comfy/cli_args.py')):
        return result('comfyui', FAIL, title, shown + '，不支援 --offline', '更新 ComfyUI。離線模式是必要條件。')
    if version is None or version < TESTED_COMFY:
        return result('comfyui', WARN, title, shown, f'只在 {".".join(map(str, TESTED_COMFY))} 驗證過，建議更新。')
    return result('comfyui', OK, title, shown + '，支援 --offline')


def option_values(arguments, flag):
    """argparse accepts --flag a b and --flag=a."""
    values, active = [], False
    for item in arguments:
        if item.startswith('--'):
            name, mark, value = item.partition('=')
            active = name == flag and not mark
            if name == flag and mark:
                values.append(value)
        elif active:
            values.append(item)
    return values


def extra_folders(file, wanted):
    """Read the small YAML subset used by extra_model_paths.yaml. PyYAML may not be installed."""
    try:
        lines = file.read_text(encoding='utf-8-sig').splitlines()
    except OSError:
        return []
    sections, block, depth = [], None, 0
    for raw in lines:
        line = re.sub(r'(^|\s)#.*$', '', raw).rstrip()
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip())
        if indent == 0:
            sections.append({})
            block = None
            continue
        if not sections:
            continue
        if block is not None and indent > depth:
            sections[-1][block].append(line.strip())
            continue
        key, mark, value = line.strip().partition(':')
        value = value.strip().strip('"\'')
        block = depth = None
        if mark:
            sections[-1][key] = [] if value in ('', '|', '>') else [value]
            block, depth = (key, indent) if not sections[-1][key] else (None, 0)
    found = []
    for section in sections:
        base = Path(os.path.expandvars((section.get('base_path') or [''])[0])).expanduser()
        for name in wanted:
            found += [file.parent / base / item for item in section.get(name, [])]
    return found


def model_folders(cfg, role):
    base = option_values(cfg.comfy_args, '--base-directory')
    root = (Path(base[-1]) if base else cfg.comfy_dir) / 'models'
    folders = [root / name for name in FOLDERS[role]]
    files = [cfg.comfy_dir / 'extra_model_paths.yaml']
    files += [Path(v) for v in option_values(cfg.comfy_args, '--extra-model-paths-config')]
    for file in files:
        folders += extra_folders(file, FOLDERS[role])
    return folders


def find_model(cfg, role):
    name = getattr(cfg, role)
    return next((folder / name for folder in model_folders(cfg, role) if (folder / name).is_file()), None)


def header_error(path):
    """A truncated download fails here in milliseconds, without hashing gigabytes."""
    size = path.stat().st_size
    with path.open('rb') as file:
        length = int.from_bytes(file.read(8), 'little')
        if size < 8 or not 2 <= length <= min(MAX_HEADER, size - 8):
            return '不是有效的 safetensors 檔案'
        try:
            header = json.loads(file.read(length))
            end = max(item['data_offsets'][1] for name, item in header.items() if name != '__metadata__')
        except (ValueError, KeyError, TypeError, AttributeError, IndexError):
            return 'safetensors header 無法解析'
    if 8 + length + end != size:
        return f'檔案不完整，應為 {8 + length + end} bytes，實際 {size} bytes'
    return None


def sha256(path, label=''):
    digest, done, size, shown = hashlib.sha256(), 0, path.stat().st_size, time.monotonic()
    with path.open('rb') as file:
        while chunk := file.read(CHUNK):
            digest.update(chunk)
            done += len(chunk)
            if label and time.monotonic() - shown > 5:
                shown = time.monotonic()
                note(f'  計算 {label} 的 SHA-256：{done * 100 // size}%')
    return digest.hexdigest()


def load_catalog(path=CATALOG):
    return {item['role']: item for item in json.loads(path.read_text(encoding='utf-8'))['models']}


def page(item):
    return f'{HUB}/{item["repo"]}'


def check_model(cfg, role, catalog, verify_hash=False):
    name, item = getattr(cfg, role), catalog.get(role)
    title = f'模型 {role}'
    known = item if item and item['name'] == name else None
    path = find_model(cfg, role)
    if path is None:
        where = model_folders(cfg, role)[0]
        if known:
            todo = f'從 {page(known)} 下載到 {where}，或執行 --download。請先看模型頁的授權。'
        else:
            todo = f'把檔案放進 {where}，或修正設定檔的 {role if role in OPTIONAL else "models." + role}。'
        return result(f'model-{role}', WARN if cfg.sandbox or role in OPTIONAL else FAIL, title, f'找不到 {name}', todo)
    try:
        error = header_error(path)
        size = path.stat().st_size
        if error:
            return result(f'model-{role}', FAIL, title, f'{name}：{error}', f'把 {path} 移走，再重新下載。')
        text = f'{name}，{gib(size)}'
        if not known:
            return result(f'model-{role}', OK, title, text + '。不在 models.json，無法核對版本')
        if size != known['bytes']:
            return result(f'model-{role}', WARN, title, text + '，大小和 models.json 不同',
                          '可能是其他版本。用 --verify-hash 核對，或重新下載。')
        if verify_hash:
            if sha256(path, name) != known['sha256']:
                return result(f'model-{role}', FAIL, title, text + '，SHA-256 不符', f'把 {path} 移走，再重新下載。')
            text += '，SHA-256 相符'
        return result(f'model-{role}', OK, title, text)
    except OSError as exc:
        return result(f'model-{role}', FAIL, title, f'無法讀取 {name}：{exc.strerror}', '確認檔案權限。')


def free_space(path):
    while not path.exists() and path != path.parent:
        path = path.parent
    return shutil.disk_usage(path).free


def missing_models(cfg, catalog):
    return [item for role, item in catalog.items()
            if item['name'] == getattr(cfg, role) and find_model(cfg, role) is None]


def check_disk(cfg, catalog):
    title = '磁碟空間'
    need = {}
    for item in missing_models(cfg, catalog):
        folder = model_folders(cfg, item['role'])[0]
        need.setdefault(folder.anchor.lower(), [folder, 0])[1] += item['bytes']
    need.setdefault(cfg.comfy_output.anchor.lower(), [cfg.comfy_output, 0])
    status, parts = OK, []
    try:
        for drive, (folder, wanted) in need.items():
            free = free_space(folder)
            parts.append(f'{drive.upper()} 剩 {gib(free)}' + (f'，待下載模型需要 {gib(wanted)}' if wanted else ''))
            if free < wanted:
                status = FAIL
            elif free < wanted + SPARE_BYTES and status == OK:
                status = WARN
    except OSError:
        return result('disk', FAIL, title, '無法讀取磁碟空間。', '確認設定檔中的磁碟代號存在。')
    todo = '' if status == OK else f'請清出空間，建議下載後仍保留 {gib(SPARE_BYTES)}。'
    return result('disk', status, title, '。'.join(parts), todo)


def port_free(port):
    """Bind only. Never talks to whatever is listening."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            probe.bind(('127.0.0.1', port))
            return True
        except OSError:
            return False


def check_ports(cfg):
    ports = {'工作臺': cfg.board_port, 'ComfyUI': cfg.comfy_port, 'Ollama': cfg.ollama_port, **({'Basalt': cfg.basalt_port} if cfg.basalt_models else {})}
    used = [f'{name} {port}' for name, port in ports.items() if not port_free(port)]
    if used:
        return result('ports', WARN, '本機埠', '使用中：' + '、'.join(used),
                      '如果 Noct-Q 已經啟動，這是正常的。否則請關閉占用的程式，或換一個埠。')
    return result('ports', OK, '本機埠', '、'.join(f'{name} {port}' for name, port in ports.items()) + ' 都可用')


@functools.cache
def local_opener():
    """One for every question to this computer. Making one reads the certificate store of Windows, which took about 30 ms in which the workbench answered nobody."""
    return urllib.request.build_opener(urllib.request.ProxyHandler({}))


def ollama_call(cfg, path, body=None):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(cfg.ollama_url + path, data=data, headers={'Content-Type': 'application/json'})
    with local_opener().open(request, timeout=5) as reply:
        value = json.loads(reply.read(16 * 1024 * 1024))
    if not isinstance(value, dict):
        raise ValueError('unexpected reply')
    return value


def has_vision(cfg, name):
    try:
        return 'vision' in ollama_call(cfg, '/api/show', {'model': name}).get('capabilities', [])
    except (OSError, ValueError, TypeError):
        return False


def check_basalt(cfg):
    """Another engine for large models. Nothing here blocks anything either."""
    title = 'Basalt 助手'
    if not cfg.basalt_models:
        return result('basalt', OK, title, '沒有設定，也不需要。')
    if not cfg.basalt_exe or not cfg.basalt_exe.is_file():
        return result('basalt', WARN, title, '設定了模型，但找不到 basalt.exe。別的模型不受影響。', '下載 Basalt，再用 --set basalt_exe=路徑 指定。')
    gone = [str(path) for path in cfg.basalt_models.values() if not path.is_file()]
    if gone:
        return result('basalt', WARN, title, '找不到模型檔：' + '、'.join(gone), '改正 basalt_models 裡的路徑。')
    return result('basalt', OK, title, '可以使用：' + '、'.join(cfg.basalt_models))


def check_ollama(cfg):
    """The built-in model does the same work, so nothing here blocks anything."""
    title = 'Ollama 助手'
    models = [tag for tag in cfg.large.values() if tag not in cfg.basalt_models]
    wanted = '、'.join(models)
    if not wanted and (not cfg.ollama_exe or not cfg.ollama_exe.is_file()):
        return result('ollama', OK, title, '沒有安裝，也不需要。寫描述與看圖由內建模型負責。')
    if not cfg.ollama_exe or not cfg.ollama_exe.is_file():
        return result('ollama', WARN, title, f'設定了 {wanted}，但找不到 ollama.exe。內建模型不受影響。',
                      '安裝 Ollama，或用 --set ollama_exe=路徑 指定。')
    try:
        names = [m['name'] for m in ollama_call(cfg, '/api/tags')['models']]
    except (OSError, ValueError, KeyError, TypeError):
        return result('ollama', WARN, title, f'已安裝，但 {cfg.ollama_url} 沒有回應，無法確認模型。內建模型不受影響。',
                      '啟動 Ollama 後再檢查一次。')
    for name in models:
        if name not in names and name + ':latest' not in names:
            return result('ollama', WARN, title, f'找不到模型 {name}', f'執行：ollama pull {name}')
        if not has_vision(cfg, name):
            return result('ollama', WARN, title, f'{name} 沒有讀圖能力', '改用有 vision 能力的模型。')
    if wanted:
        return result('ollama', OK, title, f'{wanted} 可以讀圖')
    able = [name for name in names if has_vision(cfg, name)]
    if able:
        return result('ollama', OK, title, '目前使用內建模型。也可以改用：' + '、'.join(able),
                      f'想改用時，執行 --set vision_model={able[0]}，再到工作台設定切換。')
    return result('ollama', OK, title, '目前使用內建模型。Ollama 裡沒有能看圖的模型。')


# ---------------------------------------------------------------- download

def fetch(url, target, size, digest, *, tries=4, pause=2.0):
    """Resume into .part, verify, then rename. The final name never holds unverified bytes."""
    if target.exists():
        raise SetupError(f'{target.name} 已存在，沒有覆蓋。')
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(target.name + '.part')
    failures = 0
    while True:
        have = part.stat().st_size if part.exists() else 0
        if have > size:
            part.unlink()
            have = 0
        if have == size:
            break
        try:
            _receive(url, part, have, size, target.name)
        except (OSError, urllib.error.URLError) as exc:
            code = getattr(exc, 'code', None)
            if code in (401, 403, 404):
                raise SetupError(f'下載 {target.name} 被拒絕（HTTP {code}）。請到模型頁確認授權與檔案。') from None
            note(f'  連線中斷：{exc}')
        now = part.stat().st_size if part.exists() else 0
        # Progress resets the counter, so a slow line can still finish a large file.
        failures = 0 if now > have else failures + 1
        if failures >= tries:
            raise SetupError(f'下載 {target.name} 失敗。已保留 {gib(now)}，再執行一次會從這裡繼續。')
        if now < size:
            time.sleep(pause)
    note(f'  核對 {target.name}')
    if sha256(part, target.name) != digest:
        part.unlink()
        raise SetupError(f'{target.name} 的 SHA-256 不符，已刪除下載內容。請重試，或確認模型頁是否更新。')
    if target.exists():
        raise SetupError(f'{target.name} 已存在，沒有覆蓋。')
    os.rename(part, target)


def _receive(url, part, have, size, label):
    headers = {'User-Agent': 'noctq-setup', 'Accept-Encoding': 'identity'}
    if have:
        headers['Range'] = f'bytes={have}-'
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as reply:
        if have and reply.status == 206:
            if not (reply.headers.get('Content-Range') or '').startswith(f'bytes {have}-'):
                raise OSError('伺服器回傳的續傳位置不對')
        else:
            have = 0  # The server ignored Range and is sending the whole file.
        shown = time.monotonic()
        with part.open('ab' if have else 'wb') as file:
            while have < size and (chunk := reply.read(min(CHUNK, size - have))):
                file.write(chunk)
                have += len(chunk)
                if time.monotonic() - shown > 5:
                    shown = time.monotonic()
                    note(f'  下載 {label}：{have * 100 // size}%（{gib(have)}／{gib(size)}）')


def link(item, hub=HUB):
    """Where a model of the catalog can be downloaded."""
    return f'{hub}/{item["repo"]}/resolve/{item["revision"]}/{item["path"]}'


def download_missing(cfg, catalog, hub=HUB, **options):
    if cfg.sandbox:
        raise SetupError('這是隔離測試環境，不下載模型。')
    items = missing_models(cfg, catalog)
    disk = check_disk(cfg, catalog)
    if items and disk['status'] == FAIL:
        raise SetupError(disk['detail'] + '。空間不足，沒有開始下載。')
    for item in items:
        note(f'下載 {item["name"]}，{gib(item["bytes"])}。授權請見 {page(item)}')
        url = link(item, hub)
        fetch(url, model_folders(cfg, item['role'])[0] / item['name'], item['bytes'], item['sha256'], **options)
    return [item['name'] for item in items]


# -------------------------------------------------------------------- main

def check_settings(path, existed, error, written, backup):
    title = '設定檔'
    if written:
        text = f'已寫入 {path.name}' + (f'，舊檔備份為 {backup.name}' if backup else '')
        return result('settings', OK, title, text)
    if error:
        return result('settings', FAIL, title, f'{path.name} 無法使用：{error}',
                      '修正這一項，或用 --write --force 重建。舊檔會先備份。')
    if not existed:
        return result('settings', WARN, title, f'尚未建立 {path.name}，以下使用預設值與偵測結果。',
                      '確認下列項目後，加上 --write 建立設定檔。')
    return result('settings', OK, title, f'{path.name} 格式正確')


def parse(argv):
    parser = argparse.ArgumentParser(prog='Setup-NoctQ', description='Noct-Q 初次環境設定與模型檢查。預設只檢查，不改任何東西。')
    parser.add_argument('--json', action='store_true', help='輸出 JSON。內容含本機路徑，請勿公開貼出')
    parser.add_argument('--set', action='append', default=[], metavar='鍵=值', help='指定設定值，可重複使用')
    parser.add_argument('--write', action='store_true', help='寫出 noctq.local.json')
    parser.add_argument('--force', action='store_true', help='搭配 --write，備份後改寫現有設定檔')
    parser.add_argument('--verify-hash', action='store_true', help='核對模型的 SHA-256，需要較長時間')
    parser.add_argument('--download', action='store_true', help='下載缺少的模型，可續傳')
    parser.add_argument('--start-with', choices=('add', 'remove'), help='給 Start-NoctQ.ps1 的 -With 和 -Without 用。指令放在環境變數 NOCTQ_COMMAND')
    parser.add_argument('--basalt-model', metavar='檔案', help='把一個 .basalt 模型檔加進設定檔，或改它的名字和設定。別的設定不變，舊檔會先備份')
    parser.add_argument('--ollama-model', metavar='名稱', help='把 Ollama 裡的一個模型加進選單，或改它顯示的名字。別的設定不變，舊檔會先備份')
    parser.add_argument('--drop-model', metavar='名稱', help='把名稱含有這段文字的模型從選單拿掉，Ollama 和 Basalt 都算。模型檔不會刪除，舊的設定檔會先備份')
    parser.add_argument('--video-models', metavar='資料夾', help='用這個資料夾裡的 MiniMax H3 檔案打開影片頁。寫 none 就關掉。別的設定不變，舊檔會先備份')
    parser.add_argument('--name', help='搭配 --basalt-model 或 --ollama-model，選單上顯示的名字')
    parser.add_argument('--option', action='append', default=[], metavar='鍵=值', help='搭配 --basalt-model，只給這個模型的 Basalt 設定，可重複使用')
    args = parser.parse_args(argv)
    if args.force and not args.write:
        parser.error('--force 要和 --write 一起使用')
    if args.option and not args.basalt_model or args.name is not None and not (args.basalt_model or args.ollama_model):
        parser.error('--option 要和 --basalt-model 一起使用，--name 要和 --basalt-model 或 --ollama-model 一起使用')
    return args


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, 'reconfigure'):
            stream.reconfigure(encoding='utf-8', errors='replace')
    args = parse(argv)
    path = settings.settings_path()
    if args.start_with or args.basalt_model or args.ollama_model or args.video_models or args.drop_model is not None:
        try:
            print(change_start_with(path, args.start_with, os.environ['NOCTQ_COMMAND']) if args.start_with
                  else add_video_models(path, args.video_models) if args.video_models
                  else drop_model(path, args.drop_model) if args.drop_model is not None else add_ollama_model(path, args.ollama_model, args.name) if args.ollama_model else add_basalt_model(path, args.basalt_model, args.name, args.option))
        except (SetupError, OSError) as exc:
            note(str(exc))
            return 1
        return 0
    existed = path.is_file()
    checks, written, backup = [], False, None
    try:
        data, error = read_settings(path)
        data = detect(apply_overrides(data, args.set), path.parent)
        cfg = settings.Config(data, base=path.parent)
    except (SetupError, ValueError) as exc:
        checks.append(result('settings', FAIL, '設定檔', str(exc), '修正後再執行一次。'))
        return report(checks, args.json)
    if args.write:
        try:
            backup = write_settings(path, data, args.force)
            written = True
        except (SetupError, OSError) as exc:
            checks.append(result('write', FAIL, '寫入設定', str(exc)))
    checks.append(check_settings(path, existed, error, written, backup))
    catalog = load_catalog()
    if args.download:
        try:
            names = download_missing(cfg, catalog)
            checks.append(result('download', OK, '下載模型', '已下載：' + '、'.join(names) if names else '沒有缺少的模型'))
        except (SetupError, OSError) as exc:
            checks.append(result('download', FAIL, '下載模型', str(exc)))
    checks += [check_python(cfg), check_gpu(cfg), check_comfy(cfg)]
    checks += [check_model(cfg, role, catalog, args.verify_hash) for role in FOLDERS if getattr(cfg, role)]
    checks += [check_disk(cfg, catalog), check_ports(cfg), check_ollama(cfg), check_basalt(cfg)]
    return report(checks, args.json)


def report(checks, as_json):
    count = {name: sum(c['status'] == name for c in checks) for name in (OK, WARN, FAIL)}
    if as_json:
        print(json.dumps({'ok': not count[FAIL], 'summary': count, 'checks': checks}, ensure_ascii=False, indent=2))
    else:
        for item in checks:
            print(f'[{item["status"]:<4}] {item["title"]}：{item["detail"]}')
            if item['next']:
                print(f'       下一步：{item["next"]}')
        print(f'\nOK {count[OK]}，WARN {count[WARN]}，FAIL {count[FAIL]}')
        print('有 FAIL 的項目要先處理。' if count[FAIL] else '沒有 FAIL，可以啟動。WARN 是提醒，請看各項說明。')
    return 1 if count[FAIL] else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        note('已中止。下載到一半的檔案會保留，下次可續傳。')
        sys.exit(130)
