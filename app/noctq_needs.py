"""What a training needs before it begins: ComfyUI, the files of the models, and the large models that write the descriptions.

It only tells. Nothing is started, loaded or stopped for it, and a training can begin whatever stands here."""
import os
from pathlib import Path

import noctq_comfy
from noctq_config import CONFIG
from noctq_helper import BASALT, OTHER_CLIP
from noctq_setup import find_model, header_error, load_catalog, model_folders, ollama_call, page

FILES = {'unet': '生圖模型', 'clip': '文字模型', 'vae': 'VAE', 'turbo_lora': '8 步加速（去背和試畫用）'}


def row(what, name, verdict, todo='', link=''):
    """verdict: yes, no, or unsure when only the run itself can find out."""
    return {'what': what, 'name': name, 'verdict': verdict, 'todo': todo, 'link': link}


def of_comfy():
    """The training itself takes ComfyUI from its folder. The cutouts and the trial pictures need the service."""
    if not (CONFIG.comfy_dir / 'main.py').is_file():
        return row('ComfyUI', '', 'no', f'{CONFIG.comfy_dir} 裡沒有 ComfyUI。請在設定檔的 comfy_dir 填入有 main.py 的資料夾。')
    try:
        noctq_comfy.api('/queue')
    except (OSError, ValueError, noctq_comfy.ComfyError):
        return row('ComfyUI', '', 'no', '沒有回應，去背和試畫要用到它。請雙擊 Start-NoctQ.cmd 啟動它。')
    return row('ComfyUI', '', 'yes')


def of_file(what, role, catalog):
    """A file that ComfyUI loads. One that was only half copied is found too, without reading all of it."""
    name, path, item = getattr(CONFIG, role), find_model(CONFIG, role), catalog.get(role)
    link = page(item) if item and item['name'] == name else ''
    if not path:
        return row(what, name, 'no', f'找不到這個檔案。請放進 {model_folders(CONFIG, role)[0]}', link)
    try:
        broken = header_error(path)
    except OSError:
        broken = True
    return row(what, name, 'no', f'檔案不完整。還在複製就等它做完，不然請重新下載，放回 {path.parent}', link) if broken else row(what, name, 'yes')


def kept(tag):
    """Whether Ollama has this model, while it does not run. It keeps a small file for each of them under the full name."""
    home = CONFIG.ollama_models or Path(os.environ.get('OLLAMA_MODELS') or Path.home() / '.ollama/models')
    name, _, version = tag.partition(':')
    parts = name.split('/')
    return (home / 'manifests').joinpath(*('registry.ollama.ai', 'library')[:3 - len(parts)], *parts, version or 'latest').is_file()


def of_large(what, helper):
    tag = CONFIG.large[helper]
    name = CONFIG.large_names.get(helper) or tag
    if helper.startswith(BASALT + ':'):  # It starts by itself, so only its files count.
        if not CONFIG.basalt_exe or not CONFIG.basalt_exe.is_file():
            return row(what, name, 'no', '找不到 Basalt 程式。請在設定檔的 basalt_exe 填入它的位置，或改選別的模型。')
        file = CONFIG.basalt_models[tag]
        return row(what, name, 'yes') if file.is_file() else row(what, name, 'no', f'找不到這個檔案。請放進 {file.parent}，或改選別的模型。')
    try:
        there = {m['name'].lower() for m in ollama_call(CONFIG, '/api/tags')['models']}
        if not there & {tag.lower(), tag.lower() + ':latest'}:
            return row(what, name, 'no', f'Ollama 裡沒有這個模型。請執行 ollama pull {tag}，或改選別的模型。')
        if 'vision' not in (ollama_call(CONFIG, '/api/show', {'model': tag}).get('capabilities') or ()):
            return row(what, name, 'no', '這個模型不能看圖。請改選別的模型。')
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        if not (CONFIG.ollama_autostart and CONFIG.ollama_exe and CONFIG.ollama_exe.is_file()):
            return row(what, name, 'no', 'Ollama 沒有回應。請先啟動它，或改選別的模型。')
        if not kept(tag):
            return row(what, name, 'unsure', 'Ollama 還沒啟動。寫描述時它會自己啟動，到時才知道有沒有這個模型。')
    return row(what, name, 'yes')


def look(writer=None, checker=None):
    """All of it, in the order in which it is used. writer, checker: the models that still have descriptions to do, or None.

    The built-in one is the text model of ComfyUI, which every training needs. The run also takes that one when a name is not in the settings."""
    catalog, rows = load_catalog(), []
    for helper in dict.fromkeys(filter(None, (writer, checker))):
        what = '寫描述和檢查的模型' if writer == checker else '寫描述的模型' if helper == writer else '檢查描述的模型'
        if helper in CONFIG.large:
            rows.append(of_large(what, helper))
        elif helper == OTHER_CLIP and CONFIG.helper_clip:
            rows.append(of_file(what, 'helper_clip', catalog))
    return [*rows, of_comfy(), *(of_file(what, role, catalog) for role, what in FILES.items() if getattr(CONFIG, role))]
