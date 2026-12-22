"""Show more of the scene around a picture.

The picture goes on a larger grey canvas and the edit model paints the grey part. The model repaints
everything a little, so the original is laid back over it when nothing else was asked for.
"""
import io
import math

import numpy as np
from PIL import Image, PngImagePlugin

import noctq_sizes as sizes
from noctq_quality import MAX_OFFSET, blocks
from noctq_region_lock import preserve_region

GREY = (127, 127, 127)
STEP = 32  # The encoder rounds both sides to this, so a canvas that fits keeps every pixel in place.
SAME_SHAPE = .03
OVERLAP, FEATHER = 28, 14  # The blend lies inside the original, where both pictures show the same thing.
THIN = 5 * OVERLAP  # A narrower original would be nearly all blend, and there is nothing left to continue from.
LANCZOS = Image.Resampling.LANCZOS
ONLY = '把畫面周圍的灰色區域補成同一個場景的自然延伸。光線、景深、顏色、透視與紋理都和中間的照片連續，看不出接縫。中間的內容維持不變。'
ALSO = '同時把畫面周圍的灰色區域補成同一個場景的自然延伸，看不出接縫。'


def plan(size, aspect, preset):
    """Return the canvas size and the box of the original on it."""
    width, height = size
    want = [int(v) for v in aspect.split(':')]
    want = want[0] / want[1]
    if abs(width / height / want - 1) <= SAME_SHAPE:
        raise ValueError(f'底圖已經是 {aspect}，請選其他比例。')
    row = sizes.EDIT[preset]
    natural = math.sqrt(max(width, height * want) * max(height, width / want))
    side = min(row['side'], max(row['least'], natural))
    canvas = tuple(round(side * share / STEP) * STEP for share in (math.sqrt(want), 1 / math.sqrt(want)))
    scale = min(canvas[0] / width, canvas[1] / height)
    inner = tuple(min(edge, round(v * scale)) for v, edge in zip(size, canvas))
    if min(inner) < THIN:
        raise ValueError(f'底圖太細長，改成 {aspect} 後原圖只剩 {min(inner)} 像素寬。請先裁短，或選接近原圖的比例。')
    left, top = ((edge - v) // 2 for edge, v in zip(canvas, inner))
    return canvas, (left, top, left + inner[0], top + inner[1])


def side_of(canvas):
    """The encoder setting that keeps this canvas at its size."""
    return round(math.sqrt(canvas[0] * canvas[1]))


def on_canvas(image, canvas, box):
    sheet = Image.new('RGB', canvas, GREY)
    sheet.paste(image.convert('RGB').resize((box[2] - box[0], box[3] - box[1]), LANCZOS), box[:2])
    return sheet


def png(image):
    buffer = io.BytesIO()
    image.save(buffer, 'PNG', compress_level=1)
    return buffer.getvalue()


def _cast(sheet, render, box):
    """How much brighter or darker the model made the part it should have kept."""
    a, b = (blocks(v.crop(box)) for v in (sheet, render))
    middle = np.median((b - a).reshape(-1, 3), 0)
    return tuple(int(v) for v in np.rint(middle)) if np.abs(middle).max() <= MAX_OFFSET else (0, 0, 0)


def lay_back(path, image, canvas, box):
    """Write a copy as _00002_ that has the original's own pixels in the middle."""
    target = path.with_name(path.name.replace('_00001_.png', '_00002_.png'))
    sheet = on_canvas(image, canvas, box)
    inside = [edge + (OVERLAP if sign > 0 and edge else -OVERLAP if sign < 0 and edge < limit else 0)
              for edge, sign, limit in zip(box, (1, 1, -1, -1), (0, 0, *canvas))]
    mask = Image.new('L', canvas, 255)
    mask.paste(0, tuple(inside))
    with Image.open(path, formats=['PNG']) as source:
        render, meta = source.convert('RGB'), PngImagePlugin.PngInfo()
        for key, value in source.text.items():
            if isinstance(value, str):
                meta.add_text(key, value)
    if render.size != canvas:
        raise RuntimeError(f'成品尺寸是 {render.width}×{render.height}，應為 {canvas[0]}×{canvas[1]}，沒有採用。')
    # The new part follows the original's colours, not the other way round.
    cast = _cast(sheet, render, box)
    if any(cast):
        render = render.point([min(255, max(0, level - part)) for part in cast for level in range(256)])
    merged = preserve_region(sheet, render, mask, FEATHER)  # Before the file exists, so a failure leaves no empty one.
    with target.open('xb') as output:
        merged.save(output, 'PNG', pnginfo=meta, compress_level=3)
    return target
