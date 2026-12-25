"""Region edits: send a crop to the model, then put back only the selected pixels.

The encoder squeezes a crop to multiples of 32, so the render has a slightly different
shape. Resizing it back to the crop undoes exactly that squeeze, which keeps every
detail aligned. The check is therefore against the size the encoder must have used.
"""
import base64
import binascii
import io
import re
from functools import partial
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from PIL import Image, ImageOps, PngImagePlugin, UnidentifiedImageError

from noctq_crop_composite import audit_decoded_png, compose_crop, plan_roi
from noctq_quality import ring_offset, shift_colour
from noctq_region_grow import connected
from noctq_region_job import validate_region_upload as small_mask
from noctq_region_lock import shrink
from noctq_sizes import REGION_EDGE, STAGE_EDGE, encoded_size

MAX_MASK = 4 * 1024**2
ROI_FEATHER = 0
CONTEXT = 90
NAME = re.compile(r"board-[a-f0-9]{32}\.png")
RENDER = re.compile(r"NoctQ_Ref_[a-f0-9]{32}_00001_\.png")


def validate_mask(payload, base, destination, *, max_side=REGION_EDGE):
    with Image.open(base) as original:
        size = original.size
    if max(size) <= 1024:
        return small_mask(payload, base, destination)
    if max(size) > max_side:
        raise ValueError(f"選區改圖支援長邊 {max_side} px 以下的底圖。")
    if not isinstance(payload, str) or len(payload) > ((MAX_MASK + 2) // 3) * 4:
        raise ValueError("遮罩須為 4 MiB 以下的灰階 PNG。")
    try:
        raw = base64.b64decode(payload, validate=True)
        if not 0 < len(raw) <= MAX_MASK:
            raise ValueError("遮罩須為 4 MiB 以下的灰階 PNG。")
        with Image.open(io.BytesIO(raw), formats=["PNG"]) as mask:
            if getattr(mask, "is_animated", False) or mask.size != size:
                raise ValueError("遮罩須與原圖同尺寸，且不可為動畫。")
            box, solid = plan_roi(mask, CONTEXT)
            if shrink(solid, 1).getbbox() is None:
                raise ValueError("選區過窄，請擴大一點。")
            check_roi(widened(box, size))
            with destination.open("xb") as stream:
                solid.save(stream, format="PNG")
    except (binascii.Error, UnidentifiedImageError, Image.DecompressionBombError) as exc:
        raise ValueError("無法讀取灰階 PNG 遮罩。") from exc


def widened(box, size):
    """A crop that is too small or too long for the model takes more of the picture around it. Only the crop grows, not what is changed.

    A crop that is fine stays exactly as it is, so older packages give the same picture."""
    (left, top, right, bottom), (width, height) = box, size

    def grow(low, high, goal, limit):
        goal = min(limit, max(high - low, goal))
        low = min(max(0, low - (goal - (high - low)) // 2), limit - goal)
        return low, low + goal
    w, h = right - left, bottom - top
    left, right = grow(left, right, max(128, -(-max(h, 128) * 2 // 5)), width)
    top, bottom = grow(top, bottom, max(128, -(-(right - left) * 2 // 5)), height)
    return left, top, right, bottom


def check_roi(box):
    w, h = box[2] - box[0], box[3] - box[1]
    if min(w, h) < 128 or not 0.40 <= w / h <= 2.50:
        raise ValueError("選區加上周圍背景後仍過窄或過長。請調整範圍。")
    return w, h


def pick_feather(mask):
    """The widest inward blend that still leaves most of the selection fully edited."""
    solid = mask.convert("L").point([0] * 128 + [255] * 128)
    area = solid.histogram()[255]
    for feather in (6, 4, 2):
        if shrink(solid, feather).histogram()[255] >= area * .6:
            return feather
    return 0


def aligned_crop(raw, dimensions, side=None):
    """Undo the encoder's squeeze. Without a side, accept only a small change of shape. A crop that was too long to be staged as it is may be a pixel off."""
    matches = bool(side) and raw.size == encoded_size(dimensions, side)
    if not side or max(dimensions) > STAGE_EDGE:
        matches = matches or abs((raw.width / raw.height) / (dimensions[0] / dimensions[1]) - 1) <= 0.032
    if not matches:
        raise ValueError(f"模型輸出 {raw.width}×{raw.height}，和選區的比例不同，沒有貼回。")
    return raw.convert("RGB").resize(dimensions, Image.Resampling.LANCZOS)


def region_plan(ref):
    """Where the crop sits and which stored file the model receives. None means no mask."""
    mask_path = ref.with_name(ref.stem + "-mask.png")
    if not mask_path.is_file():
        return None
    with Image.open(ref) as source:
        size = source.size
    if max(size) <= 1024:
        return dict(_region_roi=(0, 0, *size), _region_dimensions=size, _region_source=ref.name)
    with Image.open(mask_path) as mask:
        box = widened(plan_roi(mask, CONTEXT)[0], size)
    return dict(_region_roi=box, _region_dimensions=check_roi(box), _region_source=ref.stem + "-roi.png")


def render_region(args, inbox, runner):
    reference = args.get("reference")
    if not isinstance(reference, str) or not NAME.fullmatch(reference):
        return runner(args)
    ref = inbox / reference
    plan = region_plan(ref)
    if plan is None:
        return runner(args)
    if args.get("size"):
        raise ValueError("局部改圖不另外指定輸出尺寸。")
    if plan["_region_source"] != reference:
        with Image.open(ref) as source, (inbox / plan["_region_source"]).open("xb") as f:
            ImageOps.exif_transpose(source).convert("RGB").crop(plan["_region_roi"]).save(f, "PNG")
        if args.get("pose"):
            args = dict(args, pose=dict(args["pose"], box=plan["_region_roi"]))
    return dict(runner(dict(args, reference=plan["_region_source"])), **plan)


def finish_region(base, mask_path, result, *, feather=None, exact=False):
    feather = ROI_FEATHER if feather is None else feather
    raw_path = Path(result["image_path"])
    if not RENDER.fullmatch(raw_path.name):
        raise ValueError("找不到可合成的原生改圖輸出。")
    dest = raw_path.with_name(raw_path.name.replace("_00001_", "_00003_"))
    box = tuple(result["_region_roi"])
    with Image.open(base) as src, Image.open(mask_path) as mask, Image.open(raw_path) as raw:
        rendered = aligned_crop(raw, tuple(result["_region_dimensions"]), result.get("encode_side"))
        colour = ring_offset(src.convert("RGB").crop(box), rendered, mask.crop(box))
        rendered = shift_colour(rendered, colour)
        used, gained = (mask, 0) if exact else connected(src, rendered, mask, box)
        proposed = compose_crop(src, rendered, used, box, feather=feather)
        metadata = PngImagePlugin.PngInfo()
        for name, value in raw.text.items():
            if isinstance(value, str):
                metadata.add_text(name, value)
        metadata.add_text("region_lock", f"roi-composite; inward-feather={feather}px; crop={box}; raw={raw.size}; colour={colour}" + ("; connected" if gained else ""))
        staged = io.BytesIO()
        proposed.save(staged, "PNG", pnginfo=metadata, compress_level=3)
        staged.seek(0)
        with Image.open(staged, formats=["PNG"]) as decoded:
            audit = audit_decoded_png(src, decoded, used)
        if not audit["editable_changed"]:
            raise ValueError("選區沒有產生可見改動，未採用成品；請調整指令或遮罩後重試。")
        if not audit["passed_pixel_gate"]:
            raise ValueError("像素審核失敗，不採用成品。")
        final_size = proposed.size
    created = False
    try:
        with dest.open("xb") as f:
            created = True
            f.write(staged.getvalue())
    except BaseException:
        if created:
            dest.unlink(missing_ok=True)
        raise
    parts = urlsplit(result["image_url"])
    params = dict(parse_qsl(parts.query), filename=dest.name)
    return dict(result, image_path=str(dest), image_url=urlunsplit(parts._replace(query=urlencode(params))),
                size=final_size, region_roi=list(box), region_audit=audit, region_feather=feather, region_colour=list(colour), region_grown=gained)


def enable_large_regions(board, *, max_side=REGION_EDGE):
    original = board.edit
    board.validate_region_upload = partial(validate_mask, max_side=max_side)
    board.region_max_side = max_side
    board.edit = lambda args, *more: render_region(args, board.INBOX, lambda a: original(a, *more))
    board.save_locked_region = finish_region
