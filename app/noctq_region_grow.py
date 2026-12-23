"""Take along what the model changed right outside the selection.

The model redraws the whole crop. When a selection misses a lock of hair, the render has that lock in
the new colour too, and pasting the selection alone would leave the old colour behind.
"""
import numpy as np
from PIL import Image, ImageFilter

CELL = 4  # Pixels on a side. All growing is done on cells, which keeps it near a tenth of a second.
CHANGED = 16  # Levels of 0 to 255. An untouched background came back within 12.
REACH = 6  # Cells that a thin strand may stick out of a changed patch.
ALIGNED = .3  # Of what lies outside. Aligned renders changed up to 14 % there, a scene that was drawn anew 42 %.


def _step(cells):
    p = np.pad(cells, 1)
    return p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]


def _wider(cells, by):
    for _ in range(by):
        cells = _step(cells)
    return cells


def _flood(start, way):
    """Everything in way that start touches, directly or through other cells of way."""
    found = start & way
    while True:
        more = _step(found) & way
        if (more == found).all():
            return found
        found = more


def _cells(pixels):
    h, w = pixels.shape
    pixels = np.pad(pixels, ((0, -h % CELL), (0, -w % CELL)), 'edge')
    return pixels.reshape(pixels.shape[0] // CELL, CELL, -1, CELL).max((1, 3))


def grow(source, render, selection, open_sides=(True, True, True, True)):
    """The selection with the connected changes around it, and how much of the outside changed.

    All three are the same crop. open_sides (left, top, right, bottom) are the sides where the picture goes on
    outside the crop. A change that runs out there would get a hard edge, so it stays out.
    """
    chosen = np.asarray(selection.convert('L')) >= 128
    a, b = (np.asarray(v.convert('RGB').filter(ImageFilter.GaussianBlur(2)), np.int16) for v in (source, render))
    changed, inside = _cells(np.abs(a - b).max(2)) > CHANGED, _cells(chosen)
    outside = ~inside
    share = float(changed[outside].mean()) if outside.any() else 0.
    same = Image.fromarray(np.where(chosen, 255, 0).astype(np.uint8))
    if not 0 < share <= ALIGNED:
        return same, share
    solid = ~_step(~changed)  # Without outlines that only moved a little: they lead from one thing to the next.
    patches = _flood(_wider(inside, 1), _step(solid) | inside) & outside
    edge = np.zeros_like(inside)
    left, top, right, bottom = open_sides
    edge[:, 0], edge[0], edge[:, -1], edge[-1] = left, top | edge[0], right | edge[:, -1], bottom | edge[-1]
    patches &= ~_flood(edge, patches)
    if not patches.any():
        return same, share
    strands = patches
    for _ in range(REACH):
        strands = _step(strands) & (changed | patches) & outside
    more = _wider(strands, 4)  # The paste fades inward. Without this margin the old edge shines through as a thin line.
    h, w = chosen.shape
    more = np.repeat(np.repeat(more, CELL, 0), CELL, 1)[:h, :w]
    return Image.fromarray(np.where(chosen | more, 255, 0).astype(np.uint8)), share


def connected(source, render, mask, box):
    """The mask of the whole picture with the connected changes, and the share that it gained. render is the aligned crop."""
    whole = mask.convert('L').point([0] * 128 + [255] * 128)
    before = whole.histogram()[255]
    sides = box[0] > 0, box[1] > 0, box[2] < source.width, box[3] < source.height
    whole.paste(grow(source.convert('RGB').crop(box), render, whole.crop(box), sides)[0], box[:2])
    gained = whole.histogram()[255] / before - 1
    return (whole, round(gained, 4)) if gained and whole.getextrema() == (0, 255) else (mask, 0)
