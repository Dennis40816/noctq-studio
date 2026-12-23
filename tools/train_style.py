"""Train a drawing style from a folder of pictures, on the models that the workbench already uses.

    python tools/train_style.py                 asks what to do and offers the next step
    python tools/train_style.py describe NAME   check the pictures and write a description beside each one
    python tools/train_style.py train NAME      train, and save the style every few hundred steps
    python tools/train_style.py try NAME        draw the same scenes with every saved step, side by side

The pictures are in style-training/NAME. The result is a LoRA in the output/loras folder of ComfyUI, which the page
offers in the window for a style of your own. Nothing is downloaded and nothing leaves this computer.

The ComfyUI service may run with an attention that cannot be trained. So the training runs in this process, with the
library of ComfyUI and plain attention, and it waits for the graphics card like every other job.
"""
import asyncio
import gc
import hashlib
import io
import json
import math
import os
import random
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from PIL import Image, ImageDraw, ImageFont, ImageOps

import noctq_comfy as comfy_service
import noctq_sizes as sizes
from noctq_config import CONFIG
from noctq_gpu import GpuAdmissionError, image_slot, release_memory
from noctq_graph import text_graph, trained
from noctq_helper import BUILT_IN, ask
from noctq_lease import LeaseBusy
from noctq_owned_png import output_uid
from noctq_reference import flatten
from noctq_styles import compose

HOME, LORAS = CONFIG.data_dir / 'style-training', CONFIG.comfy_output / 'loras'
KINDS = {'.png', '.jpg', '.jpeg', '.webp'}
SETTINGS = '設定.json'
DEFAULTS = {
    '代號': '', '畫風說明': '日系 2.5D 厚塗插畫', '步數': 0, '每幾步存一份': 0, '圖片邊長': 768, '學習速度': 0.0001, '容量': 16,
    '試畫': ['一位高中男生站在傍晚的操場邊，胸口以上的近景，黑色短髮，穿白色運動外套，害羞地看著旁邊',
             '一位年輕女性坐在咖啡店窗邊喝拿鐵，胸口以上的近景，棕色長直髮，穿米色毛衣，下午的陽光',
             '一位白髮老爺爺在院子裡替盆栽澆水，胸口以上的近景，戴眼鏡，穿灰色襯衫，微笑',
             '雨天的街道，一位男學生撐著透明雨傘，胸口以上的近景，黑色短髮，穿深藍色制服外套'],
}
DESCRIBE = ('You describe one picture for the training of an image model. Write Traditional Chinese, 60 to 140 characters, one paragraph. '
            'Say what is in the picture: place and time of day, the person and how close the view is, expression and look, hair, eye colour, '
            'clothes, objects, background, and where the light comes from. '
            'Never mention that it is a drawing, its style, its quality, brush work, shading or texture. No names, no guesses, no headings.')


def say(*words):
    print(time.strftime('%H:%M:%S'), *words, flush=True)


# ---------- the folder ----------
def pictures(folder):
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in KINDS)


def settings(folder):
    """The settings of a style. Zero means: work it out from the number of pictures."""
    path = folder / SETTINGS
    try:
        own = json.loads(path.read_text('utf-8-sig')) if path.exists() else {}
    except ValueError as exc:
        raise SystemExit(f'{SETTINGS} 的格式有誤：{exc}') from None
    values = {**DEFAULTS, **own}
    values['代號'] = values['代號'] or 'NQ' + (re.sub(r'[^A-Za-z0-9]', '', folder.name)[:12].upper() or 'STYLE')
    if not path.exists():
        path.write_text(json.dumps(values, ensure_ascii=False, indent=2), 'utf-8')
    count = len(pictures(folder))
    steps = int(values['步數']) or max(600, min(2000, count * 100))
    return {**values, 'steps': steps, 'every': int(values['每幾步存一份']) or max(100, round(steps / 4 / 50) * 50),
            'look': f"{values['代號']}，{values['畫風說明']}"}


def opened(path):
    """An upright RGB picture. Transparent corners, as in a rounded screenshot, are cut off, because the style would learn them."""
    with Image.open(path) as source:
        image = ImageOps.exif_transpose(source)
        image.load()
    if 'A' in image.getbands():
        alpha, (w, h) = image.getchannel('A'), image.size
        for cut in range(0, 9):
            x, y = round(w * cut / 100), round(h * cut / 100)
            if min(alpha.getpixel(p) for p in ((x, y), (w - 1 - x, y), (x, h - 1 - y), (w - 1 - x, h - 1 - y))) > 250:
                image = image.crop((x, y, w - x, h - y))
                break
    return flatten(image)


def fitted(image, edge):
    """Its own shape, about edge x edge pixels, both sides a multiple of 32. A small picture grows at most twice: more would only teach the blur."""
    scale = min(2.0, edge / (image.width * image.height) ** .5)
    size = tuple(max(256, round(side * scale / 32) * 32) for side in image.size)
    return ImageOps.fit(image, size, Image.Resampling.LANCZOS)


def check(folder):
    """Tell what is weak about the pictures. None of it stops the training."""
    found = pictures(folder)
    if not found:
        raise SystemExit(f'{folder} 裡還沒有圖片。')
    small = [p.name for p in found if min(opened(p).size) < 512]
    say(f'{len(found)} 張圖。', '' if len(found) >= 10 else '建議 10 到 30 張。太少時，每個人容易畫成同一張臉。')
    if small:
        say('這些圖的短邊不到 512，學到的線條和皮膚會偏糊，有大圖請換掉：', '、'.join(small))
    return found


# ---------- describe ----------
def describe(name):
    folder = HOME / name
    found = check(folder)
    settings(folder)
    for n, path in enumerate(found, 1):
        words = path.with_suffix('.txt')
        if words.exists() and words.read_text('utf-8-sig').strip():
            say(f'{n}/{len(found)}', path.name, '已有描述，保留。')
            continue
        data = io.BytesIO()
        opened(path).save(data, 'PNG')
        answer, _ = asyncio.run(ask(DESCRIBE, 'Describe this picture.', helper=BUILT_IN, png=data.getvalue(), tokens=400))
        words.write_text(' '.join(answer.split()), 'utf-8')
        say(f'{n}/{len(found)}', path.name, '→', words.read_text('utf-8'))
    say('描述寫好了。請逐一打開 .txt 檢查：只寫畫面裡有什麼，寫錯的改掉，不要寫畫風。')


# ---------- train ----------
def library():
    """ComfyUI as a library, with the same model folders as the service. Returns a function that finds a model file."""
    before, sys.argv = sys.argv, sys.argv[:1]
    sys.path.insert(0, str(CONFIG.comfy_dir))
    import folder_paths
    from utils.extra_config import load_extra_path_config
    sys.argv = before
    args = CONFIG.comfy_args
    for flag, value in zip(args, args[1:]):
        if flag == '--extra-model-paths-config':
            load_extra_path_config(str(ROOT / value))
    return folder_paths.get_full_path_or_raise


def encoded(folder, chosen, find):
    """[(latent, words)] for every picture. Both models leave the card again, because the image model needs the room."""
    import comfy.model_management as memory
    import comfy.sd
    import comfy.utils
    import numpy
    import torch
    rows, found = [], pictures(folder)
    with torch.no_grad():
        clip = comfy.sd.load_clip([find('text_encoders', CONFIG.clip)], clip_type=comfy.sd.CLIPType.QWEN_IMAGE)
        texts = []
        for path in found:
            words = path.with_suffix('.txt').read_text('utf-8-sig').strip()
            full = compose(words, {'text': chosen['look']}, editing=False)  # The same line that the workbench adds for a style.
            texts.append(clip.encode_from_tokens_scheduled(clip.tokenize(full))[0][0].cpu().clone())
        del clip
        memory.unload_all_models()
        gc.collect()
        memory.soft_empty_cache()
        vae = comfy.sd.VAE(sd=comfy.utils.load_torch_file(find('vae', CONFIG.vae)))
        for path, text in zip(found, texts, strict=True):
            image = fitted(opened(path), int(chosen['圖片邊長']))
            say(path.name, image.size)
            pixels = torch.from_numpy(numpy.array(image).astype(numpy.float32) / 255)[None]
            rows.append((vae.encode(pixels).cpu().clone(), text))
        del vae
        memory.unload_all_models()
        gc.collect()
        memory.soft_empty_cache()
    return rows


def adapted(net, rank, dice, device):
    """Put a small trainable layer beside each large one. The large ones are int8, which cannot take a gradient."""
    import comfy.ldm.qwen_image21.model as layers
    import torch
    import torch.utils.checkpoint

    def residual(x, y, gate, prefix):  # ComfyUI writes into x, and the way back still needs it.
        return x + torch.cat([y[:, :prefix] * gate[0], y[:, prefix:] * gate[1]], dim=1)

    layers._gated_residual = residual
    net.diffusion_graphs = False  # It keeps the words between steps, which only works while nothing learns.
    pairs = {}

    def beside(path, layer):
        plain = layer.forward
        down = torch.nn.Parameter(torch.randn(rank, layer.in_features, device=device, generator=dice) / rank)
        up = torch.nn.Parameter(torch.zeros(layer.out_features, rank, device=device))
        pairs[path] = (down, up)
        layer.forward = lambda x: plain(x) + ((x.float() @ down.T) @ up.T).to(x.dtype)

    for n, block in enumerate(net.transformer_blocks):
        attn, mlp = block.attn, block.img_mlp
        parts = {'attn.to_q': attn.to_q, 'attn.to_k': attn.to_k, 'attn.to_v': attn.to_v, 'attn.to_out.0': attn.to_out[0], 'img_mlp.out': mlp.out,
                 **({'img_mlp.gate_up': mlp.gate_up} if mlp.fused else {'img_mlp.proj': mlp.proj, 'img_mlp.gate_layer': mlp.gate_layer})}
        for part, layer in parts.items():
            beside(f'diffusion_model.transformer_blocks.{n}.{part}', layer)
        plain = block.forward
        block.forward = lambda *a, plain=plain: torch.utils.checkpoint.checkpoint(plain, *a, use_reentrant=False)
    return pairs


def learn(name, folder, chosen):
    find = library()
    import comfy.model_management as memory
    import comfy.sd
    import torch
    from safetensors.torch import save_file
    rows = encoded(folder, chosen, find)
    patcher = comfy.sd.load_diffusion_model(find('diffusion_models', CONFIG.unet))
    model, device = patcher.model, memory.get_torch_device()
    model.requires_grad_(False)
    memory.load_models_gpu([patcher], memory_required=0, force_full_load=True)
    rank, steps, rate = int(chosen['容量']), chosen['steps'], float(chosen['學習速度'])
    dice = torch.Generator(device).manual_seed(7)
    random.seed(7)
    pairs = adapted(model.diffusion_model, rank, dice, device)
    values = [p for pair in pairs.values() for p in pair]
    title = f'{name}-v{max(versions(name), default=0) + 1}'
    optimizer = torch.optim.AdamW(values, lr=rate, weight_decay=.01)
    warm, late = max(1, min(50, steps // 10)), steps * .6
    pace = torch.optim.lr_scheduler.LambdaLR(
        optimizer, lambda s: min(1, (s + 1) / warm) * (1 if s < late else .1 + .45 * (1 + math.cos(math.pi * (s - late) / (steps - late)))))

    def keep(step):
        tensors = {}
        for path, (down, up) in pairs.items():
            tensors[path + '.lora_down.weight'] = down.detach().half().cpu().contiguous()
            tensors[path + '.lora_up.weight'] = up.detach().half().cpu().contiguous()
            tensors[path + '.alpha'] = torch.tensor(float(rank))
        LORAS.mkdir(parents=True, exist_ok=True)
        # The page reads these, so choosing the file also fills in the words of the style.
        save_file(tensors, str(LORAS / f'{title}-{step}.safetensors'), metadata={'noctq_name': name, 'noctq_look': chosen['look'], 'noctq_steps': str(step)})
        say(f'已存 {title}-{step}.safetensors')

    order, recent, began, dtype = [], [], time.time(), model.get_dtype_inference()
    memory.in_training = True
    try:
        for step in range(1, steps + 1):
            order = order or random.sample(range(len(rows)), len(rows))
            latent, words = rows[order.pop()]
            clean = model.process_latent_in(latent.to(device).float())
            noise = torch.randn(clean.shape, device=device, generator=dice)
            sigma = torch.sigmoid(torch.randn((), device=device, generator=dice))  # Most steps in the middle, where the way of drawing forms.
            mixed = ((1 - sigma) * clean + sigma * noise).to(dtype)
            with torch.autocast('cuda', dtype=torch.bfloat16):
                guess = model.diffusion_model(mixed, sigma[None].float(), words.to(device, dtype), transformer_options={})
            loss = torch.nn.functional.mse_loss(guess.float(), noise - clean)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(values, 1.0)
            optimizer.step()
            pace.step()
            optimizer.zero_grad(set_to_none=True)
            recent = [*recent[-49:], loss.item()]
            if not math.isfinite(recent[-1]):
                raise SystemExit('訓練發散了。請把「學習速度」減半再試。')
            if step in (10, 30) or step % 50 == 0:
                each = (time.time() - began) / step
                say(f'第 {step}/{steps} 步，誤差 {sum(recent) / len(recent):.3f}，還要約 {each * (steps - step) / 60:.0f} 分鐘')
            if step % chosen['every'] == 0 or step == steps:
                keep(step)
    finally:
        memory.in_training = False


def train(name):
    folder = HOME / name
    found, chosen = check(folder), settings(folder)
    missing = [p.name for p in found if not p.with_suffix('.txt').exists()]
    if missing:
        raise SystemExit('這些圖還沒有描述，請先做「寫描述」：' + '、'.join(missing))
    say(f"開始訓練「{name}」，共 {chosen['steps']} 步。這段時間工作台不能生圖。")
    with image_slot(comfy_service.api):
        release_memory(comfy_service.api)
        learn(name, folder, chosen)
    say('訓練完成。下一步是試畫。')


# ---------- try ----------
def versions(name):
    """{training: [(steps, file name)]}. Every training has its own number, so a style that is in use never changes by itself."""
    mark, found = re.compile(re.escape(name) + r'-v(\d+)-(\d+)\.safetensors'), {}
    for path in LORAS.glob('*.safetensors') if LORAS.is_dir() else ():
        if m := mark.fullmatch(path.name):
            found.setdefault(int(m[1]), []).append((int(m[2]), path.name))
    return found


def saved(name):
    """[(steps, file name)] of the newest training, fewest steps first."""
    found = versions(name)
    return sorted(found[max(found)]) if found else []


def draw(prompt, look, lora, target, seed=11):
    render, output = sizes.text_size('quality', '4:3')
    graph = text_graph(compose(prompt, {'text': look}, editing=False), render=render, output=output, seed=seed, prefix='NoctQ_Style_' + output_uid(),
                       **sizes.text_sampling('quality', bool(CONFIG.turbo_lora), soft=True))
    with image_slot(comfy_service.api):
        image, *_ = comfy_service.execute(trained(graph, {'lora': lora, 'strength': 1} if lora else None), '9')
    source = CONFIG.comfy_output / image['filename']
    with Image.open(source) as picture:
        picture.convert('RGB').resize((640, 480), Image.Resampling.LANCZOS).save(target, quality=93)
    source.unlink()


def attempt(name):
    folder, files = HOME / name, saved(name)
    if not files:
        raise SystemExit('還沒有訓練結果。')
    chosen, out = settings(folder), folder / '試畫'
    out.mkdir(exist_ok=True)
    columns = [('沒有訓練', None), *((f'{steps} 步', file) for steps, file in files)]
    font = ImageFont.truetype('msjh.ttc', 24) if os.name == 'nt' else ImageFont.load_default(24)
    sheet = Image.new('RGB', (648 * len(columns), 40 + 488 * len(chosen['試畫'])), 'white')
    pen = ImageDraw.Draw(sheet)
    for x, (label, file) in enumerate(columns):
        pen.text((648 * x + 8, 4), label, 'black', font)
        for y, prompt in enumerate(chosen['試畫']):
            mark = hashlib.sha256(f"{prompt}\n{chosen['look']}".encode()).hexdigest()[:8]  # Another question is another picture.
            path = out / f'{Path(file).stem if file else "none"}-{mark}.jpg'
            if not path.exists():
                draw(prompt, chosen['look'], file, path)
                say(f'{label}，第 {y + 1} 題')
            sheet.paste(Image.open(path), (648 * x, 40 + 488 * y))
    path = folder / '比較.jpg'
    sheet.save(path, quality=90)
    say('比較圖在', path)
    return path


# ---------- menu ----------
def next_step(name):
    folder, files = HOME / name, saved(name)
    found = pictures(folder)
    if not found:
        return 'open'
    if any(not p.with_suffix('.txt').exists() for p in found):
        return 'describe'
    newest = max(p.stat().st_mtime for p in (*found, *(q.with_suffix('.txt') for q in found)))
    if not files or newest > max((LORAS / f).stat().st_mtime for _, f in files):
        return 'train'
    return 'try'


def menu():
    HOME.mkdir(exist_ok=True)
    names = sorted((p.name for p in HOME.iterdir() if p.is_dir()), key=lambda n: -(HOME / n).stat().st_mtime)
    for n, name in enumerate(names, 1):
        print(f'  {n}. {name}（{len(pictures(HOME / name))} 張圖）')
    answer = input('輸入編號，或輸入新畫風的名稱' + ('，直接按 Enter 用第 1 個' if names else '') + '：').strip()
    name = names[int(answer) - 1] if answer.isdigit() and 0 < int(answer) <= len(names) else answer or (names[0] if names else '')
    if not name or re.search(r'[<>:"/\\|?*]', name) or name.strip('. ') != name:
        raise SystemExit('名稱不能是空的，也不能有 \\ / : * ? " < > | 這些符號。')
    (HOME / name).mkdir(exist_ok=True)
    labels = {'open': '打開資料夾放圖', 'describe': '替圖寫描述', 'train': '開始訓練', 'try': '試畫比較'}
    step = next_step(name)
    keys = list(labels)
    for n, key in enumerate(keys, 1):
        print(f'  {n}. {labels[key]}' + ('  ← 下一步' if key == step else ''))
    answer = input(f'按 Enter 做「{labels[step]}」，或輸入編號：').strip()
    step = keys[int(answer) - 1] if answer.isdigit() and 0 < int(answer) <= len(keys) else step
    if step == 'open':
        settings(HOME / name)
        print('把圖片放進這個資料夾，放好後再執行一次：', HOME / name)
        os.startfile(HOME / name)
    elif step == 'describe':
        describe(name)
        os.startfile(HOME / name)
    elif step == 'train':
        train(name)
        os.startfile(attempt(name))
    else:
        os.startfile(attempt(name))


def main(args):
    known = {'describe': describe, 'train': train, 'try': attempt}
    try:
        if not args:
            menu()
        elif len(args) == 2 and args[0] in known and (HOME / args[1]).is_dir():
            known[args[0]](args[1])
        else:
            raise SystemExit(__doc__)
    except (OSError, comfy_service.ComfyError, GpuAdmissionError, LeaseBusy) as exc:
        raise SystemExit(f'沒有完成：{exc}\n請確認工作台已啟動，而且沒有別的工作占用顯示卡，再執行一次。做好的部分會保留。') from None


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(sys.argv[1:])
