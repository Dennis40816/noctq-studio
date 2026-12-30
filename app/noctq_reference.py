"""Edit a reference image, with or without pictures that help, or draw a new one from them. Also runs as a small local MCP server on stdin."""
import contextlib
import io
import json
import pathlib
import re
import secrets
import sys

from PIL import Image, ImageOps, PngImagePlugin

import noctq_beside as beside
import noctq_extend as extension
import noctq_names
import noctq_sizes as sizes
import noctq_stop
from noctq_comfy import api, clear_staged, execute, picture_room, upload
from noctq_config import CONFIG
from noctq_gpu import image_slot
from noctq_graph import edit_graph, posed, refine_graph, trained
from noctq_owned_png import output_uid
from noctq_quality import load
from noctq_styles import compose, compose_like, scene
from noctq_wide import CUTOUT as TRANSPARENT, view_url

INBOX = CONFIG.data_dir / 'references'
OUT = CONFIG.comfy_output
BASE = CONFIG.comfy_url
Image.MAX_IMAGE_PIXELS = sizes.MAX_PIXELS
NAME = 'reference_edit'
CROP_LIMIT = .03
CUTOUT = ('RGBA image with transparent background: cut out {} from the picture and keep it exactly as it is, same position, size, '
          'colours and light. Remove everything else. No background, no shadow, alpha channel.')
PIC = re.compile(r'(?i)(?<![a-z0-9_])pic\s*([1-9][0-9]*)(?![a-z0-9_])')


def with_numbers(text, pictures):
    """The model knows its pictures as <image1>, <image2> and so on. A number without a picture stays as it was typed."""
    return PIC.sub(lambda m: f'<image{m[1]}>' if int(m[1]) <= pictures else m[0], text)


def slot(n):
    """The place of picture n among the uploads of a job. 3 and 4 belong to the figure and the mask of a pose."""
    return n if n < 3 else n + 2


def room_for(pictures):
    """Raise when the installed ComfyUI cannot take so many. It would leave one out, or fail long after the job waited for the card."""
    if pictures > 2 and (room := picture_room()) and pictures > room:
        raise ValueError(f'這次用到 {pictures} 張圖，目前的 ComfyUI 一次最多讀 {room} 張。請拿掉 {pictures - room} 張再試。')


def transparent(image):
    """The image model writes an alpha channel that ends near 251 in a solid picture. Only lower values count."""
    if 'A' not in image.getbands() and 'transparency' not in image.info:
        return False
    return image.convert('RGBA').getchannel('A').getextrema()[0] < 240


def flatten(image):
    """Transparent pixels become white, the same as in ComfyUI's encoder. Black would tint the edit."""
    if transparent(image):
        rgba = image.convert('RGBA')
        white = Image.new('RGBA', rgba.size, 'white')
        return Image.alpha_composite(white, rgba).convert('RGB')
    return image.convert('RGB')


def _file(name):
    """Where a stored picture lies. A name never leads out of the folder."""
    if not isinstance(name, str) or not name or len(name) > 180 or pathlib.Path(name).name != name:
        raise ValueError('只能使用 references 資料夾裡的檔名。')
    path = (INBOX / name).resolve()
    if path.parent != INBOX.resolve() or not path.is_file():
        raise ValueError('找不到參考圖。')
    return path


def as_it_is(image, edge=sizes.STAGE_EDGE):
    """Whether an open file is a PNG that already shows what flatten() and thumbnail() would make of it. Packing it again takes longer than reading it."""
    return image.format == 'PNG' and image.mode == 'RGB' and max(image.size) <= edge and not transparent(image) and image.getexif().get(0x0112, 1) == 1


def packed(picture):
    """What ComfyUI gets of a picture from stored(), or of one that was made from it."""
    return getattr(picture, 'packed', None) or extension.png(picture)


def stored(name):
    """The picture as RGB. packed: its file, when that shows the same pixels, or None. A job can wait for the card for a long time, and another picture may have that name by then."""
    data = _file(name).read_bytes()
    with Image.open(io.BytesIO(data), formats=['PNG', 'JPEG', 'WEBP']) as source:
        if source.width * source.height > sizes.MAX_PIXELS or getattr(source, 'is_animated', False):
            raise ValueError('參考圖必須是 1 億像素以下的靜態圖。')
        image = flatten(ImageOps.exif_transpose(source))
        same = as_it_is(source)
    image.thumbnail((sizes.STAGE_EDGE, sizes.STAGE_EDGE), Image.Resampling.LANCZOS)
    image.packed = data if same else None
    return image


def to_canvas(image, wanted):
    """Crop a small difference in shape, because padding would leave thin dark lines. Pad a real one."""
    if abs(image.width * wanted[1] / (image.height * wanted[0]) - 1) <= CROP_LIMIT:
        return ImageOps.fit(image, wanted, method=Image.Resampling.LANCZOS)
    return ImageOps.pad(image, wanted, method=Image.Resampling.LANCZOS, color=(18, 18, 18))


def fit(path, wanted, alpha=False):
    """Bring the edited image to the requested canvas. The original stays as _00001_. alpha: its background is transparent, and stays so."""
    target = path.with_name(path.name.replace('_00001_.png', '_00002_.png'))
    with Image.open(path, formats=['PNG']) as image:
        meta = PngImagePlugin.PngInfo()
        for key, value in image.text.items():
            if isinstance(value, str):
                meta.add_text(key, value)
        with target.open('xb') as output:
            (ImageOps.fit(image.convert('RGBA'), wanted, method=Image.Resampling.LANCZOS) if alpha else to_canvas(image.convert('RGB'), wanted)).save(output, 'PNG', pnginfo=meta, compress_level=3)
    with Image.open(target, formats=['PNG']) as check:
        if check.size != wanted:
            raise RuntimeError('成品尺寸和設定不同，沒有採用。')
        check.verify()
    return target


def _part_of(name, box):
    """A stored figure or mask, cut to the part of the picture that the model gets."""
    with Image.open(_file(name), formats=['PNG']) as image:
        return extension.png(image.convert('RGB').crop(box) if box else image.convert('RGB'))


def gathered(a):
    """(the pictures of an edit, what the model gets of them, and for a wider one its canvas and the place of the picture on it)"""
    helpers, extend = beside.of(a), a.get('extend')
    pictures = [stored(a['reference']), *(beside.cut(stored(h['file']), h.get('box')) for h in helpers)]
    room_for(len(pictures))
    if not extend:
        return pictures, pictures, None, None
    if extend not in sizes.ASPECTS or helpers or a.get('size'):
        raise ValueError('延伸畫面只支援一張底圖。')
    canvas, box = extension.plan(pictures[0].size, extend, a.get('preset', 'draft'))
    return pictures, [extension.on_canvas(pictures[0], canvas, box)], canvas, box


@contextlib.contextmanager
def shown(a):
    """The same uploads as edit() makes, for a model that writes before it is the turn of this edit. After that they are gone."""
    staged = output_uid()
    try:
        yield [upload(packed(picture), staged, slot(n)) for n, picture in enumerate(gathered(a)[1], 1)]
    finally:
        clear_staged(staged)


def sent_edit(prompt, a, pictures, details=''):
    """The words of an edit for the image model. a: the arguments of edit(). Nothing else happens in here, so the page can show them before anything is drawn."""
    prompt = compose(prompt, a.get('style'), editing=True, details=details, part=bool(a.get('part')), kept=bool(a.get('kept')))
    if a.get('extend'):
        prompt = extension.ONLY if a.get('keep') else prompt + '\n' + extension.ALSO
    if a.get('cutout'):
        prompt = CUTOUT.format('the main subject' if a.get('keep') else prompt)
    return with_numbers(prompt, pictures)


def sent_like(prompt, style, like, alpha, pictures):
    """The same for a new picture that is drawn from others. like: the numbers of those that only say how it is drawn."""
    text = compose_like(prompt, style, like) if like else compose(prompt, style, editing=False)
    return with_numbers(TRANSPARENT.format(text) if alpha else text, pictures)


def sampling_of(a):
    """The sampling of an edit. a['guidance']: above 1, see noctq_ladder."""
    sampling = sizes.edit_sampling(a.get('preset', 'draft'), bool(a.get('turbo')))
    return {**sampling, 'cfg': float(a['guidance'])} if a.get('guidance') else sampling


def graph_of(a, prompt, *, uploads, sent_sizes, side, seed, prefix):
    """The graph of one edit. a: the arguments of edit(). a['lead']: the words draw the first steps alone, which only works at guidance 1."""
    sampling = sampling_of(a)
    lead = (prompt, sizes.lead_steps(sampling['steps'])) if a.get('lead') and sampling['cfg'] == 1 else None
    return edit_graph(prompt, uploads=uploads, encoded=[sizes.encoded_size(s, side) for s in sent_sizes], side=side, seed=seed, prefix=prefix,
                      alpha=bool(a.get('cutout')), lead=lead, **sampling)


def edit(a, rewrite=None, staged=None):
    """rewrite(prompt, uploads) may return a better instruction. It runs while the graphics card is ours.

    staged names the uploads. The pictures of one batch share it: ComfyUI then finds what it already encoded.
    kept: the picture is in this style already, so it is not redrawn for it.
    helpers: the pictures that help, as noctq_beside.of() gives them. helper_size: see edit_side() in noctq_sizes.py.
    """
    if set(a) - {'reference', 'reference2', 'instruction', 'preset', 'size', 'seed', 'extend', 'keep', 'cutout', 'style', 'details', 'turbo', 'part', 'pose', 'kept', 'helpers', 'helper_size', 'guidance', 'lead'}:
        raise ValueError('Unknown argument')
    prompt, preset, seed, wanted = a['instruction'], a.get('preset', 'draft'), a.get('seed'), a.get('size')
    if not isinstance(prompt, str) or len(prompt.strip()) > 4000 or not (prompt.strip() or a.get('style')):
        raise ValueError('改圖指令需為 1–4,000 字。')
    if preset not in sizes.EDIT:
        raise ValueError('不支援的畫質。')
    if seed is None:
        seed = secrets.randbelow(2**32)
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError('種子必須是 0–4294967295 的整數。')
    if wanted is not None and (not isinstance(wanted, list) or len(wanted) != 2 or any(type(x) is not int or not 256 <= x <= 2048 for x in wanted)):
        raise ValueError('輸出尺寸每邊需為 256–2048。')
    name, helpers = a['reference'], beside.of(a)
    extend = a.get('extend')
    pictures, sent, canvas, box = gathered(a)
    side = extension.side_of(canvas) if extend else sizes.edit_side(preset, [p.size for p in pictures], a.get('helper_size', 'original'))
    cutout = a.get('cutout')
    if cutout and (extend or helpers or wanted):
        raise ValueError('去背只支援一張底圖。')
    sampling = sampling_of(a)
    uid, needed = output_uid(), False
    staged = staged or uid
    try:
        with image_slot(api, uses=noctq_names.drawing(a.get('style'))) as (held, baseline):
            uploads = [upload(packed(picture), staged, slot(n)) for n, picture in enumerate(sent, 1)]
            pose = {k: upload(_part_of(a['pose'][k], a['pose'].get('box')), staged, n) for n, k in ((3, 'figure'), (4, 'mask'))} if a.get('pose') else None
            details = a.get('details') or ''
            if rewrite and prompt.strip():
                prompt = rewrite(prompt, uploads)
            elif rewrite:  # A style and no words: the writer says what the things in the picture become.
                details = rewrite('', uploads)
            prompt = sent_edit(prompt, a, len(pictures), details)
            graph = graph_of(a, prompt, uploads=uploads, sent_sizes=[p.size for p in sent], side=side, seed=seed, prefix='NoctQ_Ref_' + uid)
            if pose:
                posed(graph, base=uploads[0], **pose)
            image, seconds, peak, retried = execute(trained(graph, a.get('style')), '8')
        # The replay package of a cropped region edit contains the staged bytes. It goes when the job is deleted for good.
        needed = name.endswith('-roi.png')
    except noctq_stop.Detached:
        needed = True  # ComfyUI still works on it.
        raise
    finally:
        if not needed:
            clear_staged(staged)
    path = OUT / image['filename']
    size = rendered = load(path).size
    if wanted and tuple(wanted) != size:
        path = fit(path, tuple(wanted))
        size = tuple(wanted)
    if extend and a.get('keep'):
        path = extension.lay_back(path, pictures[0], canvas, box)
    return {**({'extended': {'box': list(box), 'kept': bool(a.get('keep'))}} if extend else {}), **({'alpha': True} if cutout else {}),
            'image_url': view_url(path.name), 'image_path': str(path), 'size': size, 'render_size': rendered, 'seed': seed,
            'steps': sampling['steps'], 'cfg': sampling['cfg'], **({'turbo': True} if a.get('turbo') else {}), 'seconds': seconds, 'sampled_gpu_mib': max(peak, baseline), 'warm_start': held.warm, 'retried': retried,
            'source': name, 'encode_side': side, 'reference_sizes': [list(p.size) for p in pictures]}


def draw_like(names, prompt, style, preset, aspect, seed, turbo=False, rewrite=None, staged=None, helpers=(), backdrop=None):
    """A new picture from stored pictures. It gets the size of any other new picture.

    helpers: pictures that the person chose for this one, as noctq_beside.of() gives them. They are pic1 and so on.
    names: the pictures of an own style, which come behind them and only say how to draw. So does a helper that beside.manner() names.
    rewrite(prompt) may return a better text, as in noctq_wide.run(). It does not see the pictures.
    """
    pictures = [*(beside.cut(stored(h['file']), h.get('box')) for h in helpers), *(stored(name) for name in names)]
    room_for(len(pictures))
    like = [*beside.manner(helpers), *range(len(helpers) + 1, len(pictures) + 1)]
    sampling, alpha, tile = sizes.edit_sampling(preset, turbo), backdrop == 'none', backdrop == 'tile'
    render, output = sizes.text_size(preset, aspect)
    if tile:
        output = render  # Cropping would break the match between opposite edges.
    side = sizes.EDIT[preset]['pair_side']
    encoded = [sizes.encoded_size(p.size, side) for p in pictures]
    uid, needed = output_uid(), False
    staged = staged or uid
    try:
        with image_slot(api, uses=noctq_names.drawing(style)) as (held, baseline):
            uploads = [upload(packed(picture), staged, slot(n)) for n, picture in enumerate(pictures, 1)]
            prompt = rewrite(prompt) if rewrite and prompt.strip() else prompt
            text = sent_like(prompt, style, like, alpha, len(pictures))
            # The words alone draw the first steps only when no picture has a thing to show. A person or a dress that joins later would be too late.
            lead = (scene(prompt, style) if style else prompt, sizes.lead_steps(sampling['steps'])) if len(like) == len(pictures) else None
            graph = edit_graph(text, uploads=uploads, encoded=encoded, side=side, seed=seed, prefix='NoctQ_Wide_' + uid, canvas=render,
                               lead=lead, alpha=alpha, tile=tile, **sampling)
            image, seconds, peak, retried = execute(trained(graph, style), '8')
    except noctq_stop.Detached:
        needed = True  # ComfyUI still works on it.
        raise
    finally:
        if not needed:
            clear_staged(staged)
    path = OUT / image['filename']
    size = load(path).size
    if size != output:
        path = fit(path, output, alpha)
    seen = [list(p.size) for p in pictures]
    return {'image_url': view_url(path.name), 'image_path': str(path), 'size': list(output), 'render_size': list(size), 'seed': seed,
            'steps': sampling['steps'], 'cfg': sampling['cfg'], **({'turbo': True} if turbo else {}), 'seconds': seconds, 'sampled_gpu_mib': max(peak, baseline),
            'warm_start': held.warm, 'retried': retried, **({'alpha': True} if alpha else {'tile': True} if tile else {}),
            **({'helper_sizes': seen[:len(helpers)]} if helpers else {}), **({'style_sizes': seen[len(helpers):]} if names else {})}


def refine(name, prompt, seed, turbo=False, rewrite=None, style=None):
    """Enlarge one stored picture to the ultra size with new fine detail. style: the one that it was drawn in, for its trained part."""
    picture, sampling = stored(name), sizes.refine_sampling(turbo)
    render, uid, needed = sizes.refine_size(picture.size), output_uid(), False
    try:
        with image_slot(api, uses=noctq_names.drawing(style)) as (held, baseline):
            uploads = [upload(packed(picture), uid, 1)]
            prompt = rewrite(prompt, uploads) if rewrite else prompt
            graph = refine_graph(prompt, upload=uploads[0], render=render, seed=seed, prefix='NoctQ_Ref_' + uid, **sampling)
            image, seconds, peak, retried = execute(trained(graph, style), '9')
    except noctq_stop.Detached:
        needed = True  # ComfyUI still works on it.
        raise
    finally:
        if not needed:
            clear_staged(uid)
    path = OUT / image['filename']
    size = load(path).size
    if size != render:
        raise RuntimeError(f'成品尺寸是 {size[0]}×{size[1]}，應為 {render[0]}×{render[1]}，沒有採用。')
    return {'image_url': view_url(path.name), 'image_path': str(path), 'size': list(size), 'render_size': list(size), 'seed': seed,
            'steps': sampling['steps'], 'cfg': sampling['cfg'], 'shaped': bool(sampling['shaping']), **({'turbo': True} if turbo else {}), 'seconds': seconds, 'sampled_gpu_mib': max(peak, baseline),
            'warm_start': held.warm, 'retried': retried, 'refined': True, 'reference_sizes': [list(picture.size)]}


SCHEMA = {'type': 'object', 'required': ['reference', 'instruction'], 'additionalProperties': False, 'properties': {
    'reference': {'type': 'string', 'description': 'Exact image filename inside the references folder only. Never invent a filename.'},
    'reference2': {'type': 'string', 'description': 'Optional second image from the same folder, for its colours, material, pose or subject.'},
    'extend': {'type': 'string', 'enum': list(sizes.ASPECTS), 'description': 'Show more of the scene until the picture has this shape. One reference only.'},
    'instruction': {'type': 'string', 'description': 'Describe a requested image transformation and what to preserve.'},
    'preset': {'type': 'string', 'enum': list(sizes.EDIT)},
    'seed': {'type': 'integer', 'minimum': 0, 'maximum': 4294967295},
    'size': {'type': 'array', 'items': {'type': 'integer', 'minimum': 256, 'maximum': 2048}, 'minItems': 2, 'maxItems': 2}}}
TOOL = {'name': NAME, 'inputSchema': SCHEMA, 'description': (
    'Edit a local reference image through Noct-Q in ComfyUI. Use only an exact filename in references. '
    'For edits the user requests, return the verified image link and note any drift. No cloud.')}


def call(method, params):
    if method == 'initialize':
        return {'protocolVersion': params.get('protocolVersion', '2024-11-05'), 'capabilities': {'tools': {}},
                'serverInfo': {'name': 'noctq-reference', 'version': '0.2.0'}}
    if method == 'ping':
        return {}
    if method == 'tools/list':
        return {'tools': [TOOL]}
    if method == 'tools/call' and params.get('name') == NAME:
        try:
            return {'content': [{'type': 'text', 'text': json.dumps(edit(params.get('arguments', {})), ensure_ascii=False)}]}
        except Exception as exc:
            return {'isError': True, 'content': [{'type': 'text', 'text': str(exc)}]}
    return None


def main():
    for line in sys.stdin:
        try:
            message = json.loads(line)
            if 'id' not in message:
                continue
            value = call(message['method'], message.get('params', {}))
            body = {'result': value} if value is not None else {'error': {'code': -32601, 'message': 'Method not found'}}
            print(json.dumps({'jsonrpc': '2.0', 'id': message['id'], **body}), flush=True)
        except Exception as exc:
            print(str(exc), file=sys.stderr, flush=True)


if __name__ == '__main__':
    main()
