"""Compare one drawing pass with several passes for the Japanese 2.5D style.

python tools/multi_pass.py run OUTPUT_FOLDER --refs PIC1 PIC2 [--scenes dusk ...] [--seeds 1101 ...] [--flows a b c d ...]
python tools/multi_pass.py sheet OUTPUT_FOLDER [--flows a b c d ...]

Needs NOCTQ_CONFIG with an own data_dir, so nothing reaches the history or the references of a workbench.
Only parts that the workbench already has draw the pictures: noctq_wide.run, noctq_reference.edit and noctq_reference.refine.
Every step waits for the GPU lease and checks the memory. Finished steps are kept, so an interrupted run continues.

Flows
  a   one pass: the "日式 2.5D" text with its two style pictures
  a0  one pass from words only, without style pictures. Shows what the second pass adds, apart from the pictures
  at  a in the fast mode, at the full size
  t   one fast pass from the words of the styled draft, at the full size
  b   draft, then "日式 2.5D 改畫"
  c   draft, then the helper looks at it and writes a light plan, then "日式 2.5D 改畫" with that plan
  d   c, then a weak refining pass
  e   draft, then a repaint that sees the draft and one style picture
  g   a fast draft that already has the style text and both style pictures, then the weak refining pass
  h   the draft of g, then "日式 2.5D 改畫"
  ar  a, then the weak refining pass
  r   draft, then the weak refining pass
  f60, f75  draft, then 60 or 75 % of the noise again and the style text. The draft gives the composition, not the surfaces
"""
import argparse
import json
import re
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'app'))
from PIL import Image, ImageDraw, ImageFont, ImageOps

import noctq_comfy as comfy
import noctq_expand
import noctq_extend
import noctq_reference as reference
import noctq_wide as wide
from noctq_config import CONFIG
from noctq_gpu import LEASE, image_slot, keep_warm
from noctq_graph import TURBO, refine_graph
from noctq_owned_png import output_uid
from noctq_sizes import TEXT

SCENES = json.loads((ROOT / 'tools/multi_pass_scenes.json').read_text(encoding='utf-8'))['scenes']
NEW, REDRAW = re.findall(r'```text\n(.*?)\n```', (ROOT / 'docs/STYLE-2.5D.md').read_text(encoding='utf-8'), re.S)
FLOWS = {'a': '一次畫完（附兩張參考圖）', 'at': '一次畫完（附兩張參考圖、快速檔）', 'a0': '一次畫完（只有文字）', 't': '一次畫完（只有文字、快速檔）', 'b': '草稿 → 改畫', 'c': '草稿 → 光影計畫 → 改畫',
         'd': '草稿 → 光影計畫 → 改畫 → 精修', 'e': '草稿 → 附參考圖改畫',
         'g': '2.5D 草稿（附參考圖）→ 精修', 'h': '2.5D 草稿（附參考圖）→ 改畫', 'ar': '一次畫完（附參考圖）→ 精修', 'r': '草稿 → 精修',
         'f60': '草稿 → 加回 60% 雜訊重畫', 'f75': '草稿 → 加回 75% 雜訊重畫'}
STEPS = {'a': ['a'], 'at': ['at'], 'a0': ['a0'], 't': ['t'], 'b': ['draft', 'b'], 'c': ['draft', 'c'], 'd': ['draft', 'c', 'd'], 'e': ['draft', 'e'],
         'g': ['gdraft', 'g'], 'h': ['gdraft', 'h'], 'ar': ['a', 'ar'], 'r': ['draft', 'r'], 'f60': ['draft', 'f60'], 'f75': ['draft', 'f75']}

LIGHT_SYSTEM = """\
You plan the light for a painter. You see a rough draft of a picture. The painter keeps its composition and paints it again as a solid, \
three-dimensional picture without outlines. Look at the draft and decide the light once, so that every form reads as a volume.

Write in this order, each point as visible facts about the things that are really in this draft:
1. The main light: what it is, on which side of the picture and how high it stands, in front of or behind the people, its colour.
2. The lit planes: for the face, the hair, each hand, the clothes and the held object, which side catches the light.
3. The shadows: where the darkest places are, such as under the chin, inside the collar, under the arm, under the fringe, between the fingers, \
and where each person or object throws a shadow, and in which direction.
4. The rim light: which edges have a thin bright line, and its colour.
5. The order of brightness from the brightest area to the darkest one, with the background in it. The faces stay bright and easy to read.

Rules:
- Left and right are the sides of the picture.
- Never add, remove or move a thing. Do not describe clothes, hair styles or actions for their own sake.
- No lines, outlines or drawing technique. No feelings, no quality slogans.
- Answer in Traditional Chinese as used in Taiwan. One paragraph of 160 to 240 characters. No title, list or comment.
"""
PAIRED = """\
把 pic1 用 pic2 那位畫師的畫法重新畫過，畫成一張完成的插圖。
內容照 pic1：人數、每個人的位置、姿勢、表情、髮型、髮色、衣服、手上的物品、背景和取景都不變。
畫法照 pic2：五官造型、皮膚的光澤、髮束的厚度、布料的皺褶和光影層次。pic2 的人物、頭帶、衣服、溫度計、床、牆上的海報和窗簾都不要出現。
{}"""


def filled(scene):
    """The finished text for a new picture, with its blanks filled in."""
    text = NEW.replace('胸口以上的近景，臉部大而清楚，手上的動作和物品都看得見', scene['framing'])
    if scene['title'].startswith('多人'):
        text = text.replace('畫的是另一個人，', '畫的是另外三個人，').replace('臉正對鏡頭', '三張臉都朝向鏡頭')
    for blank, key in (('人物與年齡', 'who'), ('髮型與髮色', 'hair'), ('眼睛顏色', 'eyes'), ('表情', 'face'), ('動作', 'action'), ('衣服與顏色', 'clothes'),
                       ('背景景物', 'place'), ('光的來源', 'light'), ('背景最亮處的淺色', 'bright'), ('背景角落的柔和深色', 'corner')):
        assert f'[{blank}]' in text, blank
        text = text.replace(f'[{blank}]', scene[key])
    assert '[' not in text
    return text


def content(scene):
    """The same facts without any word about the style."""
    return (f"{scene['who']}，{scene['framing']}。{scene['hair']}，{scene['eyes']}的眼睛，{scene['face']}。{scene['action']}。穿著{scene['clothes']}。"
            f"背景是{scene['place']}。{scene['light']}在人物後方，背景比人物亮。")


DRAFTS = {
    'plain': '{}',
    'volume': '{}\n\n整張畫面的畫風：立體動畫電影的一格。人物是大眼睛的三維角色，形狀簡單而圓潤，光線與陰影清楚。',
    'sketch': '{}\n\n整張畫面的畫風：灰階的構圖草稿。只有大塊的明暗和簡單的形狀，沒有細節，沒有顏色。',
    'styled': '{}\n\n整張畫面的畫風：' + REDRAW,
}


def noised(name, prompt, seed, share):
    """The refining graph with more noise, at the size of the quality preset."""
    uid = output_uid()
    try:
        with image_slot(comfy.api) as (held, _):
            sent = comfy.upload(noctq_extend.png(reference.stored(name)), uid)
            graph = refine_graph(prompt, upload=sent, render=TEXT['quality']['4:3'], seed=seed, prefix='NoctQ_Ref_' + uid,
                                 **{**TURBO, 'turbo': True, 'steps': round(TURBO['steps'] * share), 'denoise': share})
            image, seconds, _, _ = comfy.execute(graph, '9')
    finally:
        comfy.clear_staged(uid)
    return {'image_path': str(CONFIG.comfy_output / image['filename']), 'seconds': seconds, 'warm_start': held.warm, 'size': TEXT['quality']['4:3'],
            'steps': round(TURBO['steps'] * share), 'seed': seed}


class Bench:
    def __init__(self, folder, refs, draft, light):
        self.folder, self.refs, self.draft, self.light = folder, refs, draft, light
        folder.mkdir(parents=True, exist_ok=True)
        reference.INBOX.mkdir(parents=True, exist_ok=True)
        self.log = folder / 'results.json'
        self.results = json.loads(self.log.read_text(encoding='utf-8')) if self.log.is_file() else {}
        self.waited = 0
        acquire = LEASE.acquire

        def timed(*args, **options):
            started = time.monotonic()
            try:
                return acquire(*args, **options)
            finally:
                self.waited += time.monotonic() - started
        LEASE.acquire = timed

    def path(self, key):
        return self.folder / f'{key}.png'

    def inbox(self, source):
        name = source.name
        shutil.copyfile(source, reference.INBOX / name)
        return name

    def step(self, scene, seed, name):
        key = f'{scene}-{seed}-{name}'
        if key in self.results and self.path(key).is_file():
            return
        facts, extra = SCENES[scene], {}
        style = {'name': '日式 2.5D 改畫', 'text': REDRAW}
        base = f'{scene}-{seed}-draft'
        self.waited, started = 0, time.monotonic()

        def plan(_, uploads):
            began = time.monotonic()
            text = noctq_expand._write(f"{facts['light']}，{facts['place']}", LIGHT_SYSTEM, f"The light of this scene: {facts['light']}。", seed, noctq_expand.BUILT_IN,
                                       pictures=uploads, temperature=.3, quoted=False)
            extra.update(light_plan=text, plan_seconds=round(time.monotonic() - began, 1))
            return '光影照這個計畫畫，和上面的光影不同時以這裡為準：' + text

        # An edit must not start from the noise of its base picture, so every pass has its own seed.
        if name == 'draft':
            made = wide.run(DRAFTS[self.draft].format(content(facts)), 'draft', seed, aspect='4:3', turbo=True)
        elif name == 't':
            made = wide.run(DRAFTS['styled'].format(content(facts)), 'quality', seed, aspect='4:3', turbo=True)
        elif name == 'a0':
            made = wide.run(content(facts), 'quality', seed, aspect='4:3', style={'name': '日式 2.5D', 'text': REDRAW})
        elif name == 'a':
            made = reference.edit({'reference': self.inbox(self.refs[0]), 'reference2': self.inbox(self.refs[1]), 'instruction': filled(facts), 'preset': 'ultra', 'seed': seed})
        elif name in ('gdraft', 'at'):
            made = reference.edit({'reference': self.inbox(self.refs[0]), 'reference2': self.inbox(self.refs[1]), 'instruction': filled(facts), 'preset': 'draft' if name == 'gdraft' else 'ultra', 'turbo': True, 'seed': seed})
        elif name in ('b', 'h'):
            base = base if name == 'b' else f'{scene}-{seed}-gdraft'
            made = reference.edit({'reference': self.inbox(self.path(base)), 'instruction': '', 'style': style, 'preset': 'ultra', 'seed': seed + 1})
        elif name == 'c':
            if self.light == 'replace':
                before, after = '光影是重點：', '皮膚光滑水潤'
                start, end = REDRAW.index(before), REDRAW.index(after)
                style['text'] = REDRAW[:start] + '光影是重點，照後面的光影計畫畫。' + REDRAW[end:]
            made = reference.edit({'reference': self.inbox(self.path(base)), 'instruction': '', 'style': style, 'preset': 'ultra', 'seed': seed + 1}, rewrite=plan)
        elif name in ('d', 'g', 'ar', 'r'):
            made = reference.refine(self.inbox(self.path(f'{scene}-{seed}-' + {'d': 'c', 'g': 'gdraft', 'ar': 'a', 'r': 'draft'}[name])), content(facts) + '\n\n' + REDRAW, seed + 2, turbo=True)
        elif name == 'e':
            light = REDRAW[REDRAW.index('整張圖沒有描邊線'):REDRAW.index('表情、年齡')]
            made = reference.edit({'reference': self.inbox(self.path(base)), 'reference2': self.inbox(self.refs[1]), 'instruction': PAIRED.format(light), 'preset': 'ultra', 'seed': seed + 1})
        elif name[0] == 'f':
            made = noised(self.inbox(self.path(base)), content(facts) + '\n\n整張畫面的畫風：' + REDRAW, seed + 1, int(name[1:]) / 100)
        total = time.monotonic() - started - self.waited
        source = Path(made['image_path'])
        source.replace(self.path(key))
        self.results[key] = {'seconds': round(total, 1), 'drawing': made['seconds'], 'waited': round(self.waited, 1), 'warm': made['warm_start'], 'size': list(made['size']),
                             'steps': made['steps'], 'seed': made['seed'], **extra}
        self.log.write_text(json.dumps(self.results, ensure_ascii=False, indent=1), encoding='utf-8')
        print(time.strftime('%H:%M:%S'), key, {k: v for k, v in self.results[key].items() if k != 'light_plan'}, flush=True)


def font(size):
    for name in ('msjh.ttc', 'msyh.ttc'):
        try:
            return ImageFont.truetype('C:/Windows/Fonts/' + name, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


def sheet(folder, scenes, seeds, flows, width=620):
    """One picture per scene: a row for each seed, a column for each flow."""
    results = json.loads((folder / 'results.json').read_text(encoding='utf-8'))
    made = []
    for scene in scenes:
        rows = [s for s in seeds if any(f'{scene}-{s}-{f}' in results for f in flows)]
        if not rows:
            continue
        tall, head, pad = round(width * .82), 70, 10
        board = Image.new('RGB', (len(flows) * (width + pad) + pad, len(rows) * (tall + pad) + head), 'white')
        pen = ImageDraw.Draw(board)
        for x, flow in enumerate(flows):
            left = pad + x * (width + pad)
            pen.text((left, 6), {'draft': '草稿', 'gdraft': '2.5D 草稿（附參考圖）'}.get(flow) or FLOWS[flow], fill='black', font=font(26))
            for y, seed in enumerate(rows):
                key = f'{scene}-{seed}-{flow}'
                if key not in results:
                    continue
                spent = sum(results[f'{scene}-{seed}-{s}']['seconds'] for s in STEPS.get(flow, [flow]))
                with Image.open(folder / f'{key}.png') as image:
                    board.paste(ImageOps.contain(image.convert('RGB'), (width, tall), Image.Resampling.LANCZOS), (left, head + y * (tall + pad)))
                pen.text((left + 6, head + y * (tall + pad) + 4), f'{spent:.0f} 秒', fill='white', font=font(24), stroke_width=3, stroke_fill='black')
        target = folder / f'sheet-{scene}.jpg'
        board.save(target, quality=90)
        made.append(target)
    return made


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('action', choices=('run', 'sheet'))
    parser.add_argument('folder', type=Path)
    parser.add_argument('--refs', nargs=2, type=Path)
    parser.add_argument('--scenes', nargs='*', default=list(SCENES), choices=list(SCENES))
    parser.add_argument('--seeds', nargs='*', type=int, default=[1101, 2202])
    parser.add_argument('--flows', nargs='*', default=['a', 'b', 'c', 'd'])
    parser.add_argument('--draft', default='plain', choices=list(DRAFTS))
    parser.add_argument('--light', default='add', choices=('add', 'replace'))
    args = parser.parse_args()
    if args.action == 'sheet':
        for path in sheet(args.folder, args.scenes, args.seeds, args.flows):
            print(path)
        return
    if CONFIG.data_dir == ROOT:
        raise SystemExit('Set NOCTQ_CONFIG to a settings file with its own data_dir.')
    bench = Bench(args.folder, args.refs, args.draft, args.light)
    keep_warm.set(lambda: 20)
    try:
        for seed in args.seeds:
            for scene in args.scenes:
                for name in dict.fromkeys(s for f in args.flows for s in STEPS[f]):
                    for left in range(8, -1, -1):
                        try:
                            bench.step(scene, seed, name)
                            break
                        except (OSError, RuntimeError) as problem:  # ComfyUI may restart between two steps. Up to four minutes.
                            print(time.strftime('%H:%M:%S'), scene, seed, name, repr(problem)[:200], flush=True)
                            if not left:
                                raise
                            time.sleep(30)
    finally:
        LEASE.cool()  # Unload now. Nobody else knows that these models are still there.


if __name__ == '__main__':
    main()
