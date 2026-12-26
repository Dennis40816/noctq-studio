"""Short names of the models, for the line that says what the graphics card works with.

Whoever holds the card writes one of these into the note of the lease, so another workbench can show it without the
settings of this one. {'model': the name, 'use': what it does now}. Never a path, a prompt or a job id.
"""
import re

from noctq_config import CONFIG

NUMBERS = re.compile(r'[-_ ](?:step\d+|(?:int|fp|bf)\d+).*', re.I)  # NoctQ_V4_int8_convrot is shown as NoctQ V4.
BUILT_IN = 'Qwen3-VL 8B'  # The text model of the image model. It also writes and looks.
MODEL_TAG = re.compile(r'[A-Za-z0-9][A-Za-z0-9._:-]{0,159}\Z')  # The last part of a name, without its owner.


def uncensored(name):
    return re.search('abliterat|uncensor|heretic', name, re.I)


def last_part(tag):
    return re.split(r'[\\/]', str(tag))[-1]


def short(tag):
    """owner/Qwen3.6-35B-A3B-Uncensored-More:Q4_K_M is shown as Qwen3.6-35B, as in the menu of the page."""
    name = last_part(tag)[:160]
    size = re.match(r'.*?\d+B\b', name, re.I)
    return size[0] if size else name


def plain(called):
    """What the settings call a model, without the engine and in English: 去審查 Qwen4 and Qwen4 Basalt are both Qwen4."""
    return re.sub(r'\s*[（(]?\b(?:basalt|ollama|comfyui)\b[）)]?\s*$', '', re.sub(r'^\s*去審查\s*', '', called), flags=re.I).strip() or called


def engine(helper):
    return {'ollama': 'Ollama', 'basalt': 'Basalt'}.get(helper.partition(':')[0], 'ComfyUI')


def file_name(file):
    return NUMBERS.sub('', last_part(file).removesuffix('.safetensors')).replace('_', ' ')


def helpers(config=CONFIG):
    """{helper: name}, by the same rules as HELPERS in board.js: the model · the program that runs it, such as Qwen4 · Basalt."""
    found = {'builtin': f'{BUILT_IN} · ComfyUI'}
    if config.helper_clip:
        found['clip'] = (f'{BUILT_IN} Uncensored' if uncensored(config.helper_clip) else config.helper_clip.removesuffix('.safetensors')) + ' · ComfyUI'
    for helper, tag in config.large.items():
        name = f'{plain(config.large_names[helper]) or short(tag)} · {engine(helper)}'
        found[helper] = f'{last_part(tag)} · {engine(helper)}' if name in found.values() else name  # Two of the same size are told apart by their full names.
    return found


HELPERS = helpers()


def helper(name=None, look=False):
    """A model that answers with words. look: it gets pictures."""
    return {'model': HELPERS.get(name or 'builtin') or short(name.partition(':')[2]), 'use': '看圖' if look else '寫文字'}


def asked(tag):
    """The model that another program asks for. That program can write anything there, so the note gets only what looks like a name. The request itself stays as it is."""
    known = next((HELPERS[name] for name, model in CONFIG.large.items() if model == tag), None)
    return {'model': known or (short(tag) if isinstance(tag, str) and MODEL_TAG.match(last_part(tag)) else '其他模型')}


def drawing(style=None):
    """The image model, with the trained style that it uses."""
    lora = style and style.get('lora')
    return {'model': file_name(CONFIG.unet) + (f" + 畫風「{style.get('name') or file_name(lora)}」" if lora else '')}


def bones():
    return {'model': 'SDPose', 'use': '量手腳的方向'}


def training(style):
    return {'model': file_name(CONFIG.unet), 'use': f'學畫風「{style}」'}
