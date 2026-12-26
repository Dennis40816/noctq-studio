"""Single source for machine-specific settings.

Code in the repository never names a personal path, port owner or model tag.
Those values live in noctq.local.json, which git ignores. noctq.example.json
documents every key. NOCTQ_CONFIG may point at another file, which is how the
test suite and side-by-side environments avoid touching each other.
"""
import copy
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
VERSION = '16.0'
DEFAULTS = {
    'environment': 'main',
    'label': '',
    'data_dir': '',
    'backup_dir': '',
    'board_port': 18189,
    'comfy_url': 'http://127.0.0.1:18188',
    'comfy_dir': 'ComfyUI',
    'comfy_output': '',
    'comfy_input': '',
    'comfy_args': [],
    'python': '',
    'start_with': [],
    'tailscale_exe': '',
    'ollama_url': 'http://127.0.0.1:18190',
    'ollama_exe': '',
    'ollama_models': '',
    'ollama_autostart': True,
    'other_ollama_url': 'http://127.0.0.1:11434',
    'basalt_url': 'http://127.0.0.1:18191',
    'basalt_exe': '',
    'basalt_models': {},
    'basalt_options': {},
    'vision_model': '',
    'vision_models': {},
    'training_model': '',
    'helper_clip': '',
    'turbo_lora': '',
    'pose_model': '',
    'pose_control': '',
    'video_models': {},
    'video_dir': '',
    'models': {
        'unet': 'NoctQ_V4_int8_convrot.safetensors',
        'clip': 'qwen3vl_8b_int8_convrot.safetensors',
        'vae': 'qwen_image_2.1_vae_bf16.safetensors',
    },
    'gpu_lease_dir': '~/.noctq/gpu',
    'gpu_admission_mib': 6000,
    'keep_warm_seconds': 0,
    'keep_model_seconds': 300,
    'pictures_at_once': 2,
    'sandbox': {'enabled': False, 'use_gpu': False, 'blocked_paths': [], 'allowed_files': [], 'extra_ports': []},
}
_NAME = re.compile(r'[a-z0-9][a-z0-9-]{0,23}\Z')
_WEIGHT = re.compile(r'[A-Za-z0-9][A-Za-z0-9._+ -]{0,159}\.safetensors\Z')
_TAG = re.compile(r'[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}\Z')


class ConfigError(ValueError):
    """The message names the key, so the fix is obvious from a startup log."""


def _local_url(key, value):
    parts = urlsplit(value) if isinstance(value, str) else None
    try:
        port = parts.port if parts else None
    except ValueError:
        port = None
    if (not parts or parts.scheme != 'http' or parts.hostname != '127.0.0.1' or not port
            or parts.path not in ('', '/') or parts.query or parts.fragment or parts.username):
        raise ConfigError(f'{key} must look like http://127.0.0.1:PORT. Remote hosts are not allowed.')
    return f'http://127.0.0.1:{port}', port


def _integer(key, value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise ConfigError(f'{key} must be an integer from {low} to {high}.')
    return value


def _path(value, base):
    p = Path(os.path.expandvars(value)).expanduser()
    return (p if p.is_absolute() else base / p).absolute()


class Config:
    def __init__(self, data=None, *, base=ROOT, source=None):
        merged = copy.deepcopy(DEFAULTS)
        data = {} if data is None else data
        if not isinstance(data, dict):
            raise ConfigError('The settings file must contain one JSON object.')
        unknown = {k for k in data if not k.startswith('_')} - set(DEFAULTS)
        if unknown:
            raise ConfigError('Unknown settings: ' + ', '.join(sorted(unknown)))
        for key, value in data.items():
            if key.startswith('_'):
                continue
            if isinstance(DEFAULTS[key], dict):
                if not isinstance(value, dict) or DEFAULTS[key] and set(value) - set(DEFAULTS[key]):
                    raise ConfigError(f'{key} has an unknown or invalid entry.')
                merged[key].update(value)
            elif type(value) is not type(DEFAULTS[key]) and key != 'other_ollama_url':
                raise ConfigError(f'{key} must be {type(DEFAULTS[key]).__name__}.')
            else:
                merged[key] = value
        self.source = source
        self.raw = merged
        if not _NAME.fullmatch(merged['environment']):
            raise ConfigError('environment must use lowercase letters, digits and hyphens.')
        self.environment = merged['environment']
        self.label = merged['label'].strip()[:16]
        self.build = f'{self.environment}-{VERSION}'
        # History, reference copies and logs. Defaults to the program folder.
        self.data_dir = _path(merged['data_dir'], base) if merged['data_dir'] else ROOT
        self.backup_dir = str(_path(merged['backup_dir'], base)) if merged['backup_dir'].strip() else ''  # Until another folder is chosen on the page.
        self.board_port = _integer('board_port', merged['board_port'], 1024, 65535)
        self.board_addr = f'127.0.0.1:{self.board_port}'
        self.comfy_url, self.comfy_port = _local_url('comfy_url', merged['comfy_url'])
        self.comfy_ws = self.comfy_url.replace('http://', 'ws://', 1)
        self.ollama_url, self.ollama_port = _local_url('ollama_url', merged['ollama_url'])
        if len({self.board_port, self.comfy_port, self.ollama_port}) != 3:
            raise ConfigError('board_port, comfy_url and ollama_url must use three different ports.')
        self.basalt_url, self.basalt_port = _local_url('basalt_url', merged['basalt_url'])
        if merged['basalt_models'] and self.basalt_port in (self.board_port, self.comfy_port, self.ollama_port):
            raise ConfigError('basalt_url must use a port of its own.')
        # The Ollama of other programs, only to say what it has on the card. Nothing depends on it, so a wrong address counts as none.
        try:
            self.other_ollama_url, other_port = _local_url('other_ollama_url', merged['other_ollama_url'])
        except ConfigError:
            self.other_ollama_url, other_port = '', None
        if other_port in (self.board_port, self.comfy_port, self.ollama_port, *([self.basalt_port] if merged['basalt_models'] else ())):
            self.other_ollama_url, other_port = '', None
        self.comfy_dir = _path(merged['comfy_dir'], base)
        self.comfy_output = _path(merged['comfy_output'], base) if merged['comfy_output'] else self.comfy_dir / 'output'
        self.comfy_input = _path(merged['comfy_input'], base) if merged['comfy_input'] else self.comfy_dir / 'input'
        if any(not isinstance(a, str) for a in merged['comfy_args']):
            raise ConfigError('comfy_args must be a list of strings.')
        self.comfy_args = list(merged['comfy_args'])
        self.python = _path(merged['python'], base) if merged['python'] else Path(sys.executable)
        if any(not isinstance(command, str) or not command.strip() for command in merged['start_with']):
            raise ConfigError('start_with must be a list of commands, each a text as you would type it in PowerShell.')
        self.video_models = merged['video_models']
        if self.video_models and (set(self.video_models) - {'unet', 'clip', 'clip_free', 'vae', 'sound', 'lora', 'grow', 'control'} or not {'unet', 'clip', 'vae', 'sound'} <= set(self.video_models)
                                  or any(not isinstance(name, str) or not name.strip() for name in self.video_models.values())):
            raise ConfigError('video_models needs unet, clip, vae and sound, and may have lora, grow, clip_free and control. Each is the name of a file.')
        self.video_dir = _path(merged['video_dir'], base) if merged['video_dir'] else None
        self.start_with = [command.strip() for command in merged['start_with']]
        self.tailscale_exe = _path(merged['tailscale_exe'], base) if merged['tailscale_exe'] else None
        self.ollama_exe = _path(merged['ollama_exe'], base) if merged['ollama_exe'] else None
        self.ollama_models = _path(merged['ollama_models'], base) if merged['ollama_models'] else None
        self.ollama_autostart = merged['ollama_autostart']
        self.vision_model = merged['vision_model'].strip()
        if self.vision_model and not _TAG.fullmatch(self.vision_model):
            raise ConfigError('vision_model must be an Ollama model tag.')
        more = merged['vision_models']
        if any(not _TAG.fullmatch(tag) or not isinstance(name, str) for tag, name in more.items()):
            raise ConfigError('vision_models must hold Ollama model tags, each with the name to show or an empty text.')
        self.basalt_exe = _path(merged['basalt_exe'], base) if merged['basalt_exe'] else None
        self.basalt_options = merged['basalt_options']
        self.basalt_models, self.basalt_own, called = {}, {}, {}  # The name of the file without its ending is the name of the model.
        for file, said in merged['basalt_models'].items():
            path = _path(file, base)
            said = {'name': said} if isinstance(said, str) else said if isinstance(said, dict) and not set(said) - {'name', 'options'} else {'name': None}
            name, own = said.get('name', ''), said.get('options', {})
            if path.suffix != '.basalt' or not _TAG.fullmatch(path.stem) or path.stem in self.basalt_models or not isinstance(name, str) or not isinstance(own, dict):
                raise ConfigError('basalt_models must hold .basalt files, each with the name to show, an empty text, or {"name": ..., "options": {...}}.')
            self.basalt_models[path.stem], self.basalt_own[path.stem], called['basalt:' + path.stem] = path, own, name.strip()
        self.training_model = merged['training_model'].strip()
        if self.training_model and not _TAG.fullmatch(self.training_model):
            raise ConfigError('training_model must be an Ollama model tag, or the name of a file in basalt_models.')
        more = {**more, **({self.training_model: ''} if self.training_model not in ('', *more, *self.basalt_models) else {})}
        # What the page and the server call each of them. The first keeps its short name, so whatever was chosen before still counts.
        self.large = {**({'ollama': self.vision_model} if self.vision_model else {}), **{'ollama:' + tag: tag for tag in more if tag != self.vision_model}}
        self.large_names = {**{helper: more.get(tag, '').strip() for helper, tag in self.large.items()}, **called}
        self.large.update({'basalt:' + name: name for name in self.basalt_models})
        self.training_helper = next((helper for helper, tag in self.large.items() if tag == self.training_model), '')
        for role, name in merged['models'].items():
            if not isinstance(name, str) or not _WEIGHT.fullmatch(name):
                raise ConfigError(f'models.{role} must be a .safetensors filename without a folder.')
        self.helper_clip = merged['helper_clip'].strip()
        if self.helper_clip and not _WEIGHT.fullmatch(self.helper_clip):
            raise ConfigError('helper_clip must be a .safetensors filename without a folder.')
        self.turbo_lora = merged['turbo_lora'].strip()
        if self.turbo_lora and not _WEIGHT.fullmatch(self.turbo_lora):
            raise ConfigError('turbo_lora must be a .safetensors filename without a folder.')
        self.pose_model, self.pose_control = (merged[key].strip() for key in ('pose_model', 'pose_control'))
        for key in ('pose_model', 'pose_control'):
            if getattr(self, key) and not _WEIGHT.fullmatch(getattr(self, key)):
                raise ConfigError(f'{key} must be a .safetensors filename without a folder.')
        self.unet, self.clip, self.vae = (merged['models'][r] for r in ('unet', 'clip', 'vae'))
        self.gpu_lease_dir = _path(merged['gpu_lease_dir'], base)
        self.gpu_admission_mib = _integer('gpu_admission_mib', merged['gpu_admission_mib'], 0, 200000)
        self.keep_warm_seconds = _integer('keep_warm_seconds', merged['keep_warm_seconds'], 0, 3600)
        self.keep_model_seconds = _integer('keep_model_seconds', merged['keep_model_seconds'], 0, 3600)
        self.pictures_at_once = _integer('pictures_at_once', merged['pictures_at_once'], 1, 100)
        box = merged['sandbox']
        if (type(box['enabled']) is not bool or type(box['use_gpu']) is not bool
                or any(not isinstance(box[k], list) for k in ('blocked_paths', 'allowed_files', 'extra_ports'))
                or any(not isinstance(v, str) or not v.strip() for v in box['blocked_paths'] + box['allowed_files'])):
            raise ConfigError('sandbox needs enabled and use_gpu as true/false, and lists for the other keys.')
        self.sandbox = box['enabled']
        self.use_gpu = box['use_gpu'] or not self.sandbox
        # Exact files a sandbox may read below a blocked path, such as shared model weights.
        self.allowed_files = frozenset(os.path.normcase(str(_path(v, base))) for v in box['allowed_files'])
        self.blocked_paths = tuple(os.path.normcase(v) for v in box['blocked_paths'])
        self.allowed_ports = frozenset({self.board_port, self.comfy_port, self.ollama_port, other_port, *([self.basalt_port] if self.basalt_models else ())} - {None}
                                       | {_integer('sandbox.extra_ports', v, 1024, 65535) for v in box['extra_ports']})

    @property
    def title(self):
        return (f'[{self.label}] ' if self.label else '') + 'Noct-Q Studio'

    def public(self):
        """Only values the local page needs. No paths."""
        return {'title': self.title, 'label': self.label, 'environment': self.environment, 'build': self.build,
                'comfy-url': self.comfy_url, 'large-models': json.dumps([[helper, tag, self.large_names[helper]] for helper, tag in self.large.items()], ensure_ascii=False),
                'helper-clip': self.helper_clip, 'turbo-lora': self.turbo_lora, 'pictures-at-once': str(self.pictures_at_once),
                'video': '1' if self.video_models else '',
                'pose': '1' if self.pose_model and self.pose_control else '',
                'unet': self.unet, 'clip': self.clip, 'vae': self.vae}

    def along_off(self):
        """This file is there while the switch in the settings is off. The commands of start_with stay where they are."""
        return self.data_dir / 'start-with-off'

    def launch(self):
        """Values the PowerShell launchers need, so they never parse the settings twice."""
        return {'environment': self.environment, 'build': self.build, 'sandbox': self.sandbox,
                'board_port': self.board_port, 'comfy_port': self.comfy_port, 'ollama_port': self.ollama_port,
                'ollama_autostart': bool(self.ollama_autostart and self.ollama_exe),
                'python': str(self.python), 'comfy_main': str(self.comfy_dir / 'main.py'),
                'comfy_args': self.comfy_command(), 'start_with': [] if self.along_off().exists() else self.start_with, 'source': str(self.source or '')}

    def comfy_command(self):
        """--offline removes paid API nodes and stops the ComfyUI page from calling out."""
        # Both programs must use the same folders. comfy_args comes last, so it can still replace them.
        folders = [part for key, flag, path in (('comfy_output', '--output-directory', self.comfy_output),
                                                ('comfy_input', '--input-directory', self.comfy_input))
                   if self.raw[key] for part in (flag, str(path))]
        films = ['--extra-model-paths-config', str(self.video_dir / 'paths.yaml')] if self.video_dir and self.video_models else []
        return ['--offline', '--disable-auto-launch', '--listen', '127.0.0.1', '--port', str(self.comfy_port),
                '--extra-model-paths-config', str(ROOT / 'comfy_nodes/paths.yaml'), *films, *folders, *self.comfy_args]


def settings_path():
    chosen = os.environ.get('NOCTQ_CONFIG')
    return Path(chosen).absolute() if chosen else ROOT / 'noctq.local.json'


def load(path=None):
    path = settings_path() if path is None else Path(path)
    if not path.is_file():
        if os.environ.get('NOCTQ_CONFIG'):
            raise ConfigError(f'NOCTQ_CONFIG points at a missing file: {path}')
        return Config()
    try:
        data = json.loads(path.read_text(encoding='utf-8-sig'))
    except (ValueError, OSError) as exc:
        raise ConfigError(f'Cannot read {path.name}: {exc}') from exc
    return Config(data, base=path.parent, source=path)


CONFIG = load()

if __name__ == '__main__':
    print(json.dumps(CONFIG.launch(), ensure_ascii=True))
