"""Same-canvas local edit with an explicit protected area; no resampling."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageFilter, ImageOps


def shrink(mask, reach):
    """The same picture as ImageFilter.MinFilter(2 * reach + 1). That one needs 8 seconds for a 2K mask and a reach of 14.

    Each side is done on its own, with windows that double in length: 1, 2, 4 ... pixels.
    """
    size, levels = 2 * reach + 1, np.asarray(mask)
    for axis in (0, 1):
        rows = np.pad(np.moveaxis(levels, axis, 0), ((reach, reach), (0, 0)), 'edge')
        done = 1
        while done < size:
            step = min(done, size - done)
            rows = np.minimum(rows[:-step], rows[step:])
            done += step
        levels = np.moveaxis(rows, 0, axis)
    return Image.fromarray(np.ascontiguousarray(levels))


def preserve_region(original, edited, mask, feather=4):
    """Mask white means edit; feathering is constrained to the selected area."""
    if original.size != edited.size or original.size != mask.size:
        raise ValueError('Original, edit and mask must have the same aligned canvas.')
    if type(feather) is not int or not 0 <= feather <= 16:
        raise ValueError('Feather must be an integer between 0 and 16.')
    solid = mask.convert('L').point([0] * 128 + [255] * 128)
    if solid.getextrema() != (0, 255):
        raise ValueError('Mask must contain both edited and protected pixels.')
    if feather:
        eroded = shrink(solid, feather)
        if eroded.getbbox() is None:
            raise ValueError('The selected region is too narrow for this feather radius.')
        alpha = ImageChops.multiply(solid, eroded.filter(ImageFilter.GaussianBlur(feather / 2)))
    else:
        alpha = solid
    return Image.composite(edited.convert('RGB'), original.convert('RGB'), alpha)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    for arg in ('original','edited','mask','output'):
        p.add_argument(arg,type=Path)
    p.add_argument('--feather',type=int,default=4)
    a=p.parse_args()
    with Image.open(a.original) as original, Image.open(a.edited) as edit, Image.open(a.mask,formats=['PNG']) as mask:
        if mask.mode not in ('1','L'):
            p.error('Use a grayscale PNG mask, white=edit, black=protected.')
        image=preserve_region(ImageOps.exif_transpose(original),ImageOps.exif_transpose(edit),mask,a.feather)
    if a.output.suffix.lower() != '.png':
        p.error('Use a PNG destination.')
    with a.output.open('xb') as file:
        image.save(file,format='PNG')

if __name__=='__main__':
    main()

