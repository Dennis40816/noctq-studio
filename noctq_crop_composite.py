"""Local-edit experimental geometry. Context and write permissions stay separate."""
from PIL import Image, ImageChops, ImageOps
from noctq_quality import ring_offset, shift_colour
from noctq_region_lock import preserve_region


def plan_roi(mask, context=64):
    """Return a bounded original-pixel crop and its normalized edit mask."""
    if mask.mode not in ('1', 'L'):
        raise ValueError('Use a grayscale mask.')
    if type(context) is not int or not 0 <= context <= 512:
        raise ValueError('Context must be an integer in [0, 512].')
    solid = mask.convert('L').point([0] * 128 + [255] * 128)
    if solid.getextrema() != (0, 255):
        raise ValueError('An edit and a protected region are both required.')
    l, t, r, b = solid.getbbox()
    return (max(0, l-context), max(0, t-context),
            min(mask.width, r+context), min(mask.height, b+context)), solid


def _opaque_canvas(base):
    if 'A' in base.getbands() or 'transparency' in base.info:
        raise ValueError('Transparent input is not yet supported by this edit path.')
    return ImageOps.exif_transpose(base).convert('RGB')


def compose_crop(base, model_crop, mask, box, feather=4, match=False):
    """The renderer must return exactly the mapped crop size, never letterboxing.

    match removes the colour cast that the render shows outside the selection."""
    clean = _opaque_canvas(base)
    if clean.size != mask.size:
        raise ValueError('Mask must match the oriented source.')
    _, solid = plan_roi(mask, 0)
    l, t, r, b = box
    ml, mt, mr, mb = solid.getbbox()
    if not (0 <= l <= ml < mr <= r <= clean.width and
            0 <= t <= mt < mb <= b <= clean.height):
        raise ValueError('Crop does not contain the approved edit region.')
    if model_crop.size != (r-l, b-t):
        raise ValueError('Rendered crop must be aligned and match crop size.')
    model_crop = model_crop.convert('RGB')
    if match:
        model_crop = shift_colour(model_crop, ring_offset(clean.crop(box), model_crop, solid.crop(box)))
    proposed = clean.copy()
    proposed.paste(model_crop, (l, t))
    return preserve_region(clean, proposed, solid, feather)


def audit_decoded_png(base, rendered, mask):
    """Reject protected-pixel changes and no-op independently after decoding."""
    clean = _opaque_canvas(base)
    if clean.size != rendered.size or clean.size != mask.size:
        raise ValueError('Cannot audit different canvas sizes.')
    _, solid = plan_roi(mask, 0)
    difference = ImageChops.difference(clean, rendered.convert('RGB'))
    channels = difference.split()
    delta = ImageChops.lighter(ImageChops.lighter(channels[0], channels[1]), channels[2])
    binary = delta.point([0] + [255] * 255)
    outside = ImageChops.multiply(binary, ImageOps.invert(solid)).histogram()[255]
    inside = ImageChops.multiply(binary, solid).histogram()[255]
    return {'protected_changed': outside, 'editable_changed': inside,
            'passed_pixel_gate': outside == 0 and inside > 0}
