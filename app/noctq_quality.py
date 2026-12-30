"""Look at the finished picture before the board calls it done. CPU only, about half a second.

These are measurements, not a verdict on whether the instruction was followed. They catch
black or broken renders, edits that changed nothing or everything, colour casts, moved
pictures, and visible borders around a selection. A warning never discards the picture.
"""
import os
import re
from pathlib import Path

# OpenBLAS reserves memory for every CPU thread when numpy loads. These checks need one.
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import numpy as np
from PIL import Image, ImageFilter, ImageOps

from noctq_region_grow import connected

BLOCK = 8
LUMA = np.array([.299, .587, .114], np.float32)
BLACK_P99, FLAT_STD, GRAIN = 16, 2.0, .9
BAR_SHARE, BAR_STEP = .015, 8
CHANGED, NOOP_CELLS = 10.0, 3
# Two changes that the blocks do not see. A small one, such as the colour of an eye, is lost in the average of a block: pixels that differ
# by more than FINE levels from everything within one pixel, SPOT of them inside one square of SPAN. A change of light or colour over the
# whole picture is taken for a cast of the model: it counts from TONE levels in a tenth of the picture.
FINE, SPOT, SPAN, TONE = 40, 24, 16, 24
REPLACED_SHARE, REPLACED_CORR = .8, .25
COLOUR, SHIFT, SEAM, SHARP = 5.0, 2.0, 6.0, .5
HARSH = 1.35
CLEAR, EMPTY, UNPAINTED, LIKE = .02, .985, .1, .9
MAX_OFFSET = 12
LANCZOS = Image.Resampling.LANCZOS


class DamagedPicture(RuntimeError):
    pass


def pixels(image):
    return np.asarray(image.convert('RGB'), np.float32)


def blocks(image):
    w, h = image.size
    return np.asarray(image.crop((0, 0, w // BLOCK * BLOCK, h // BLOCK * BLOCK)).reduce(BLOCK), np.float32)


def _bars(luma):
    """Even strips at the four edges that end in a hard step, as a share of the short side."""
    found = {}
    for name, view in (('top', luma), ('bottom', luma[::-1]), ('left', luma.T), ('right', luma.T[::-1])):
        mean, even = view.mean(1), view.std(1) < 2
        same = even & (np.abs(mean - mean[0]) < 3)
        length = len(same) if same.all() else int(np.argmin(same))
        # Most of the next line must differ. A shape that only touches the line is not a border.
        step = 0 < length < len(same) and (np.abs(view[min(length + 1, len(same) - 1)] - mean[0]) > BAR_STEP).mean() > .6
        found[name] = length / min(luma.shape) if step else 0
    return found


def surface(image, source=None):
    luma = pixels(image.reduce(max(1, max(image.size) // 960))) @ LUMA
    middle = image.convert('L').crop((image.width // 4, image.height // 4, image.width * 3 // 4, image.height * 3 // 4))
    fine = np.asarray(middle, np.float32)
    std = float(luma.std())
    bars = _bars(luma)
    if source is not None:
        known = _bars(pixels(source.reduce(max(1, max(source.size) // 960))) @ LUMA)
        bars = {k: max(0, v - known[k]) for k, v in bars.items()}
    return {'black': float(np.percentile(luma, 99)) < BLACK_P99 and std < 4, 'flat': std < FLAT_STD,
            # Neighbours in white noise differ by 1.41 standard deviations. Photos stay far below.
            'noise': float(np.diff(fine, axis=1).std() / (fine.std() + 1e-6)) > GRAIN and fine.std() > 12,
            'bars': [k for k, v in bars.items() if v >= BAR_SHARE]}


def _shift(a, b):
    """Phase correlation. Returns how far b moved against a, and how clear the peak is."""
    window = np.hanning(a.shape[0])[:, None] * np.hanning(a.shape[1])[None, :]
    fa, fb = (np.fft.rfft2((v - v.mean()) * window) for v in (a, b))
    cross = fa.conj() * fb
    cross /= np.abs(cross) + 1e-3 * np.abs(cross).max() ** .5 + 1e-6
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None, :]
    plane = np.fft.irfft2(cross * np.exp(-(fx * fx + fy * fy) / .0288), s=a.shape)
    h, w = plane.shape
    y, x = np.unravel_index(np.argmax(plane), plane.shape)

    def fraction(before, here, after):
        curve = before - 2 * here + after
        return 0. if curve == 0 else .5 * (before - after) / curve
    dy = y + fraction(plane[y - 1, x], plane[y, x], plane[(y + 1) % h, x])
    dx = x + fraction(plane[y, x - 1], plane[y, x], plane[y, (x + 1) % w])
    return (dx - w if dx > w / 2 else dx), (dy - h if dy > h / 2 else dy), float(plane[y, x] / (plane.std() + 1e-9))


def moved(source, image):
    """How far the whole picture moved, in pixels. Zero unless undoing the move really makes both agree better."""
    factor = max(1, max(image.size) // 640)
    a, b = (v.convert('L') for v in (source, image))
    dx, dy, peak = _shift(*(np.asarray(v.reduce(factor), np.float32) for v in (a, b)))
    dx, dy = dx * factor, dy * factor
    x, y = round(dx), round(dy)
    if peak < 12 or not (x or y) or max(abs(x), abs(y)) > min(image.size) // 10:
        return [0., 0.]
    w, h = image.size
    a, b = (np.asarray(v, np.int16) for v in (a, b))
    here = b[max(0, y):h + min(0, y), max(0, x):w + min(0, x)]
    before = np.abs(here - a[max(0, y):h + min(0, y), max(0, x):w + min(0, x)]).mean()
    after = np.abs(here - a[max(0, -y):h + min(0, -y), max(0, -x):w + min(0, -x)]).mean()
    return [round(float(dx), 1), round(float(dy), 1)] if after < before * .8 else [0., 0.]


def spot(source, image, gain, offset, area=None):
    """The most pixels in one square of SPAN that clearly changed. Each pixel is compared with its neighbours too, so a picture that moved by one pixel is the same."""
    a, b = (np.asarray(v.convert('RGB').filter(ImageFilter.BoxBlur(1)), np.float32) for v in (source, image))
    a, b = np.rint(a * gain + offset).astype(np.int16), b.astype(np.int16)
    h, w = a.shape[:2]
    if min(h, w) < SPAN + 2:
        return 0
    least = None
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            apart = np.abs(b[1:-1, 1:-1] - a[1 + dy:h - 1 + dy, 1 + dx:w - 1 + dx]).max(-1)
            least = apart if least is None else np.minimum(least, apart, out=least)
    hot = least > FINE
    if area is not None:
        hot &= np.asarray(area.convert('L'))[1:-1, 1:-1] >= 250
    if not hot.any():
        return 0
    total = np.pad(hot, ((1, 0), (1, 0))).cumsum(0, dtype=np.int32).cumsum(1, dtype=np.int32)
    return int((total[SPAN:, SPAN:] - total[:-SPAN, SPAN:] - total[SPAN:, :-SPAN] + total[:-SPAN, :-SPAN]).max())


def compare(source, image, mask=None):
    """source is the picture before the edit. With a mask, only the white part may change."""
    if source.size != image.size:
        source = source.resize(image.size, LANCZOS)
    a, b = blocks(source.convert('RGB')), blocks(image.convert('RGB'))
    keep, chosen = np.ones(a.shape[:2], bool), None
    if mask is not None:
        area = blocks(mask.convert('L'))
        keep, chosen = area <= 0, area >= 250
    # Fit one gain and offset per channel on the blocks that agree, so a cast is not read as an edit.
    good, gain = keep.copy(), np.ones(3, np.float32)
    offset = np.median((b - a)[good], 0) if good.sum() > 20 else np.zeros(3, np.float32)
    for _ in range(4):
        error = np.abs(b - (a * gain + offset)).max(-1)
        good = keep & (error < (max(6., float(np.median(error[keep])) * 3) if keep.any() else 6.))
        if good.sum() < 40:
            break
        x, y = a[good], b[good]
        mx, my = x.mean(0), y.mean(0)
        spread = ((x - mx) ** 2).mean(0)
        gain = np.where(spread > 25, np.clip(((x - mx) * (y - my)).mean(0) / np.maximum(spread, 1e-6), .8, 1.25), 1.)
        offset = my - gain * mx
    hot = np.abs(b - (a * gain + offset)).max(-1) > CHANGED
    # One lone block is noise. Three in a 3x3 neighbourhood are a change.
    edge = np.pad(hot, 1).astype(np.int8)
    near = sum(edge[1 + i:edge.shape[0] - 1 + i, 1 + j:edge.shape[1] - 1 + j] for i in (-1, 0, 1) for j in (-1, 0, 1))
    zone = hot & (near >= 3)
    if chosen is not None:
        zone &= chosen
    ya, yb = a @ LUMA, b @ LUMA
    even = ya.std() < 1e-3 or yb.std() < 1e-3
    quiet, raw = zone.sum() < NOOP_CELLS, np.abs(b - a).max(-1)[keep if chosen is None else chosen]
    return {'spot': spot(source, image, gain, offset, mask) if quiet else None,  # Only asked when the blocks say that nothing happened.
            'tone': round(float(np.percentile(raw, 90)), 1) if raw.size else 0.,
            'changed_cells': int(zone.sum()), 'contrast': round(float(yb.std() / max(ya.std(), 1.)), 2),
            'changed_share': round(float(zone.sum() / max(1, zone.size if chosen is None else chosen.sum())), 4),
            'corr': 0. if even else round(float(np.corrcoef(ya.ravel(), yb.ravel())[0, 1]), 3),
            'colour': [round(float(v), 1) for v in np.median((b - a)[good], 0)] if good.sum() >= 40 else None,
            'shift': moved(source, image) if mask is None else [0., 0.]}


def ring_offset(source, render, mask):
    """The render's colour cast, measured where nothing may change. Zero when it is unclear or too large."""
    a, b = blocks(source.convert('RGB')), blocks(render.convert('RGB'))
    delta = (b - a)[blocks(mask.convert('L')) <= 0]
    if len(delta) < 40:
        return (0, 0, 0)
    middle = np.median(delta, 0)
    calm = delta[np.abs(delta - middle).max(-1) < 10]
    if len(calm) < max(40, len(delta) * .3):
        return (0, 0, 0)
    offset = np.rint(np.median(calm, 0)).astype(int)
    return tuple(int(v) for v in offset) if 1 <= np.abs(offset).max() <= MAX_OFFSET else (0, 0, 0)


def shift_colour(image, offset):
    if not any(offset):
        return image
    return image.point([min(255, max(0, level - part)) for part in offset for level in range(256)])


def seam(final, source, mask, reach=3):
    """The extra step in levels across the selection border that the source did not have."""
    solid = mask.convert('L').point([0] * 128 + [255] * 128)
    left, top, right, bottom = solid.getbbox()
    box = (max(0, left - reach - 1), max(0, top - reach - 1), min(mask.width, right + reach + 1), min(mask.height, bottom + reach + 1))
    inside = np.asarray(solid.crop(box)) > 0
    new, old = (np.asarray(v.convert('RGB').crop(box), np.int16) for v in (final, source))
    h, w = inside.shape
    steps = []
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        ys, xs = np.nonzero(inside)
        near = (ys + dy >= 0) & (ys + dy < h) & (xs + dx >= 0) & (xs + dx < w)
        ys, xs = ys[near], xs[near]
        border = ~inside[ys + dy, xs + dx]
        ys, xs = ys[border], xs[border]
        yi, xi, yo, xo = ys - dy * (reach - 1), xs - dx * (reach - 1), ys + dy * reach, xs + dx * reach
        fits = (np.minimum(yi, yo) >= 0) & (np.maximum(yi, yo) < h) & (np.minimum(xi, xo) >= 0) & (np.maximum(xi, xo) < w)
        yi, xi, yo, xo = yi[fits], xi[fits], yo[fits], xo[fits]
        fits = inside[yi, xi] & ~inside[yo, xo]
        yi, xi, yo, xo = yi[fits], xi[fits], yo[fits], xo[fits]
        steps.append((new[yi, xi] - new[yo, xo]) - (old[yi, xi] - old[yo, xo]))
    steps = np.concatenate(steps)
    return round(float(np.abs(np.median(steps, 0)).max()), 1) if len(steps) else 0.


def sharpness(render, source, mask):
    """Fine detail of the render against the source, outside the selection."""
    outside = (np.asarray(mask.convert('L')) < 128)[1:-1, 1:-1]
    if outside.sum() < 400:
        return 1.

    def detail(image):
        v = np.asarray(image.convert('L'), np.float32)
        return float((4 * v[1:-1, 1:-1] - v[:-2, 1:-1] - v[2:, 1:-1] - v[1:-1, :-2] - v[1:-1, 2:])[outside].std())
    known = detail(source)
    return round(detail(render) / known, 2) if known > 1 else 1.


def load(path):
    """verify() only reads chunk headers. load() decodes every row, so a cut file fails here."""
    try:
        with Image.open(path) as image:
            image.load()
            return ImageOps.exif_transpose(image).convert('RGB')
    except (OSError, SyntaxError) as exc:
        raise DamagedPicture('成品檔案不完整，沒有採用。請重新送出。') from exc


def inspect(result, source=None, mask=None, references=0):
    """Return {'level', 'items', ...numbers}. Raises DamagedPicture when the file is incomplete."""
    final_path = Path(result['image_path'])
    final = load(final_path)
    raw_path = final_path.with_name(re.sub(r'_0000[23]_(?=\.png$)', '_00001_', final_path.name))
    raw = load(raw_path) if raw_path != final_path and raw_path.is_file() else final
    items, numbers, extended = [], {}, result.get('extended')

    def warn(code, title, detail):
        items.append({'code': code, 'title': title, 'detail': detail})
    if result.get('alpha'):
        with Image.open(final_path) as image:
            solid = image.convert('RGBA')
        numbers['clear_share'] = round(float((np.asarray(solid.getchannel('A').reduce(4)) < 128).mean()), 3)
        final = raw = Image.alpha_composite(Image.new('RGBA', solid.size, 'white'), solid).convert('RGB')
    before = load(source) if source else None
    look = surface(raw, None if extended else before)
    if result.get('alpha') and numbers['clear_share'] > EMPTY:
        warn('empty', '幾乎整張都變透明了', '沒有留下主體。請寫清楚要留下什麼，再跑一次。')
    elif look['black']:
        warn('black', '畫面幾乎全黑', '模型可能算錯了。請換一個種子 重跑。')
    elif look['flat']:
        warn('flat', '畫面只有一片單色', '模型可能算錯了。請換一個種子 重跑。')
    elif look['noise']:
        warn('noise', '畫面像雜訊', '取樣可能沒有完成。請重跑一次。')
    if not items:
        if look['bars'] and not (extended or result.get('alpha') or result.get('tile')):  # Those may end in a plain edge.
            sides = '、'.join({'top': '上', 'bottom': '下', 'left': '左', 'right': '右'}[k] for k in look['bars'])
            warn('bars', '畫面邊緣有單色長條', f'位置：{sides}。這不是工作台補的邊。')
        if numbers.get('clear_share', 1) < CLEAR:
            warn('opaque', '背景沒有變透明', '模型畫了實心背景。請換一個種子，或寫清楚要留下的主體。')
        if result.get('alpha'):
            pass
        elif extended:
            _extended(final, raw, tuple(extended['box']), extended['kept'], warn, numbers)
        elif result.get('refined'):
            _refined(compare(before, raw), warn, numbers)
        elif before is not None and mask:
            _region(result, final, raw, before, mask, warn, numbers)
        elif before is not None:
            _whole(compare(before, raw), before, raw, references, warn, numbers)
    return {'level': 'warn' if items else 'ok', 'items': items, **numbers}


def _refined(seen, warn, numbers):
    """The same picture with finer detail. Anything else is a failure."""
    numbers['likeness'] = seen['corr']
    if seen['corr'] < LIKE:
        warn('drifted', '精修後的畫面和原圖不一樣', '請用「對照」確認，或換一個種子重跑。')
    elif seen['colour'] and max(map(abs, seen['colour'])) >= COLOUR:
        warn('colour', '精修後顏色偏了', '整體色差 R{:+.0f} G{:+.0f} B{:+.0f}（0–255）。'.format(*seen['colour']))


def _extended(final, raw, box, kept, warn, numbers):
    """Grey that is still there was never painted. A step that the render does not have is a visible border."""
    cells = blocks(raw)
    left, top, right, bottom = (v // BLOCK for v in box)
    outer = np.ones(cells.shape[:2], bool)
    outer[top:bottom + 1, left:right + 1] = False
    if outer.any():
        share = numbers['unpainted_share'] = round(float((np.abs(cells - 127) < 4).all(-1)[outer].mean()), 3)
        if share > UNPAINTED:
            return warn('unpainted', '延伸的地方沒有畫滿', '周圍還留著灰色底。請換一個種子重跑。')
    if kept:
        mask = Image.new('L', final.size, 255)
        mask.paste(0, box)
        step = numbers['seam'] = seam(final, raw, mask)
        if step >= SEAM:
            warn('seam', '原圖和新畫面的交界可能看得出來', f'交界內外差 {step:.0f} 級（0–255）。請換一個種子重跑。')


def nothing_done(seen):
    """Whether compare() found no change at all, not even a small one or one of the light."""
    return seen['changed_cells'] < NOOP_CELLS and seen['spot'] < SPOT


def only_moved(source, image, shift):
    """The same picture, a few pixels further. The model does that, and nothing was done all the same."""
    x, y = (round(v) for v in shift)
    if source.size != image.size:
        source = source.resize(image.size, LANCZOS)
    w, h = image.size
    seen = compare(source.crop((max(0, -x), max(0, -y), w - max(0, x), h - max(0, y))), image.crop((max(0, x), max(0, y), w + min(0, x), h + min(0, y))))
    return nothing_done(seen) and seen['tone'] < TONE


def _whole(seen, before, raw, references, warn, numbers):
    numbers['changed_share'] = seen['changed_share']
    still = max(map(abs, seen['shift'])) < SHIFT
    if nothing_done(seen) and seen['tone'] < TONE and still or any(round(v) for v in seen['shift']) and only_moved(before, raw, seen['shift']):
        return warn('unchanged', '看不出有改動', '成品和原圖幾乎相同。請把指令寫得更具體，或換一個種子。')
    replaced = seen['changed_share'] > REPLACED_SHARE and seen['corr'] < REPLACED_CORR
    if replaced:
        if references < 2:
            warn('replaced', '整張圖都換掉了', '成品和原圖幾乎沒有共同點。若只想改局部，請塗選區再送出。')
        return
    if seen['changed_share'] > REPLACED_SHARE and seen['contrast'] >= HARSH:
        # Good edits measured 0.87 to 1.05, overexposed ones 1.14 to 2.08.
        warn('harsh', '整張圖的對比突然變強', f"明暗差距是原圖的 {seen['contrast']:.1f} 倍，可能過曝。請換一個種子重跑。")
    if seen['colour'] and max(map(abs, seen['colour'])) >= COLOUR and seen['changed_share'] < .5:
        warn('colour', '其他地方也變色了', '整體色差 R{:+.0f} G{:+.0f} B{:+.0f}（0–255）。改季節、光線或色調時，這是正常的。只想改一小塊時，塗選區可以保住其他地方。'.format(*seen['colour']))
    if references < 2 and max(map(abs, seen['shift'])) >= SHIFT and seen['changed_share'] < .5:
        warn('moved', '畫面整體有位移', '向右 {:.0f}、向下 {:.0f} 像素。需要對齊原圖時，請塗選區。'.format(*seen['shift']))


def _region(result, final, raw, before, mask_path, warn, numbers):
    with Image.open(mask_path) as stored:
        mask = stored.convert('L')
    box = tuple(result.get('region_roi') or (0, 0, *before.size))
    crop, small = before.crop(box), mask.crop(box)
    render = raw.resize(crop.size, LANCZOS)
    seen = compare(crop, render, small)
    numbers['changed_share'] = seen['changed_share']
    if any(result.get('region_colour') or ()):
        numbers['colour_corrected'] = list(result['region_colour'])
    if nothing_done(seen):
        return warn('unchanged', '選區裡看不出有改動', '請把指令寫得更具體，或把選區畫大一點。')
    if result.get('region_grown'):  # The border that shows is the one around everything that was pasted.
        mask = connected(before, shift_colour(render.convert('RGB'), result.get('region_colour') or (0,)), mask, box)[0]
    step = numbers['seam'] = seam(final, before, mask)
    if step >= SEAM:
        warn('seam', '選區邊界可能看得出來', f'邊界內外差 {step:.0f} 級（0–255）。請把選區畫到物件邊緣，或換一個種子。')
    detail = numbers['sharpness'] = sharpness(render, crop, small)
    if detail < SHARP:
        warn('soft', '選區會比周圍模糊', f'重畫後的細節約剩 {detail:.0%}。請縮小選區，或改用較高的品質。')
