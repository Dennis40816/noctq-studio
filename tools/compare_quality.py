"""Render the same prompts and seeds with different settings, then lay them side by side.

python tools/compare_quality.py PLAN.json OUTPUT_FOLDER [--only NAME ...]

PLAN.json: {"text": {"prompts": {name: text}, "variants": {name: settings}},
            "edit": {"cases": {name: {"image": path, "image2": path (optional), "prompt": text}}, "variants": {name: settings}},
            "seed": 51823}
Text settings: render [w,h], output [w,h], steps, cfg, shaping true/false.
Edit settings: side, steps, cfg, shaping true/false.
Every image goes through the same GPU lease and memory check as the workbench.
Finished images are kept, so an interrupted run continues where it stopped.
"""
import argparse
import io
import json
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'app'))
from PIL import Image, ImageDraw, ImageFont, ImageOps

import noctq_comfy as comfy
from noctq_config import CONFIG
from noctq_gpu import LEASE, image_slot, keep_warm
from noctq_graph import NEGATIVE, SHAPING, edit_graph, text_graph
from noctq_sizes import encoded_size


def render(graph, save_node, target):
    with image_slot(comfy.api) as (held, _):
        produced, seconds, peak, _ = comfy.execute(graph, save_node)
    source = CONFIG.comfy_output / produced['filename']
    with Image.open(source) as image:
        size = image.size
    source.replace(target)
    return {'seconds': seconds, 'peak_mib': peak, 'size': size, 'warm': held.warm}


def staged(path, side):
    with Image.open(path) as image:
        image = ImageOps.exif_transpose(image).convert('RGB')
        if side:
            image.thumbnail((side, side), Image.Resampling.LANCZOS)
        buffer = io.BytesIO()
        image.save(buffer, 'PNG')
    return comfy.upload(buffer.getvalue()), image.size


def sheet(rows, columns, cells, target, width=900):
    """One row per prompt. Each cell shows the whole picture and a 1:1 crop of its middle."""
    font = ImageFont.load_default(20)
    pad, label, crop = 8, 30, 420
    heights = []
    for row in rows:
        ratios = [cells[row, c][0].height / cells[row, c][0].width for c in columns if (row, c) in cells]
        heights.append(round(width * max(ratios, default=.5625)) + label + crop + pad)
    board = Image.new('RGB', (len(columns) * (width + pad) + pad, sum(heights) + pad), (18, 20, 26))
    pen, top = ImageDraw.Draw(board), pad
    for row, height in zip(rows, heights):
        for i, column in enumerate(columns):
            if (row, column) not in cells:
                continue
            image, note = cells[row, column]
            left = pad + i * (width + pad)
            pen.text((left, top), f'{row} / {column}  {image.width}x{image.height}  {note}', fill=(235, 238, 245), font=font)
            small = ImageOps.contain(image, (width, 4000), Image.Resampling.LANCZOS)
            board.paste(small, (left, top + label))
            x, y = (image.width - width) // 2, (image.height - crop) // 2
            board.paste(image.crop((x, y, x + width, y + crop)), (left, top + height - crop - pad))
        top += height
    board.save(target, quality=92)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('plan', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--only', nargs='*', default=[], help='variant names to run')
    args = parser.parse_args()
    plan = json.loads(args.plan.read_text(encoding='utf-8'))
    args.output.mkdir(parents=True, exist_ok=True)
    log = args.output / 'results.json'
    results = json.loads(log.read_text(encoding='utf-8')) if log.is_file() else {}
    seed = plan.get('seed', 51823)
    keep_warm.set(60)
    try:
        for kind, subjects in (('text', plan.get('text', {}).get('prompts', {})), ('edit', plan.get('edit', {}).get('cases', {}))):
            variants = {n: s for n, s in plan.get(kind, {}).get('variants', {}).items() if not args.only or n in args.only}
            for variant, s in variants.items():
                for name, subject in subjects.items():
                    key = f'{kind}-{name}-{variant}'
                    target = args.output / (key + '.png')
                    if target.is_file() and key in results:
                        continue
                    common = dict(seed=seed, steps=s['steps'], cfg=s['cfg'], prefix='NoctQ_Compare_' + uuid.uuid4().hex,
                                  shaping=(s['shaping'] if isinstance(s.get('shaping'), dict) else SHAPING) if s.get('shaping') else None,
                                  reuse=s.get('reuse'))
                    started = time.monotonic()
                    if kind == 'text':
                        size = tuple(s['render'])
                        graph = text_graph(subject, render=size, output=tuple(s.get('output', size)),
                                           negative=s.get('negative', NEGATIVE), **common)
                        done = render(graph, '9', target)
                    else:
                        uploads, shapes = zip(*[staged((args.plan.parent / subject[k]).resolve(), s.get('staged', 0)) for k in ('image', 'image2') if k in subject])
                        graph = edit_graph(s.get('wrap', '{}').replace('{}', subject['prompt']), uploads=uploads, side=s['side'],
                                           encoded=[encoded_size(size, s['side']) for size in shapes],
                                           negative=s.get('negative', ''), **common)
                        done = render(graph, '8', target)
                    results[key] = {**done, 'wall': round(time.monotonic() - started, 1)}
                    log.write_text(json.dumps(results, indent=1), encoding='utf-8')
                    print(key, json.dumps(results[key]), flush=True)
    finally:
        LEASE.cool()
    for kind, field in (('text', 'prompts'), ('edit', 'cases')):
        rows, columns = list(plan.get(kind, {}).get(field, {})), list(plan.get(kind, {}).get('variants', {}))
        cells = {}
        for row in rows:
            for column in columns:
                key = f'{kind}-{row}-{column}'
                if key in results:
                    with Image.open(args.output / (key + '.png')) as image:
                        cells[row, column] = image.convert('RGB'), f"{results[key]['seconds']}s"
        for row in rows:
            if any(r == row for r, _ in cells):
                sheet([row], columns, cells, args.output / f'sheet-{kind}-{row}.jpg')


if __name__ == '__main__':
    main()
