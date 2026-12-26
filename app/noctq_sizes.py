"""One table for every size and sampling choice. The page reads it through /api/options."""
import math
from contextvars import ContextVar
import re

from noctq_config import CONFIG
from noctq_graph import NEGATIVE, SHAPING, TURBO

ASPECTS = ('16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3')
# The model was trained near two megapixels and up. The ultra row lists its own native sizes.
TEXT = {
    'draft': dict(zip(ASPECTS, ((1536, 864), (864, 1536), (1152, 1152), (1344, 1024), (1024, 1344), (1408, 928), (928, 1408)))),
    'quality': dict(zip(ASPECTS, ((1920, 1088), (1088, 1920), (1440, 1440), (1664, 1248), (1248, 1664), (1760, 1184), (1184, 1760)))),
    'ultra': dict(zip(ASPECTS, ((2752, 1536), (1536, 2752), (2048, 2048), (2400, 1792), (1792, 2400), (2528, 1696), (1696, 2528)))),
}
# Only these two differ from the render: a lanczos enlargement and an 8 row crop.
OUTPUT = {('draft', '16:9'): (1920, 1080), ('quality', '16:9'): (1920, 1080)}
# A size that the person typed, such as 820x1200, stands in the place of a shape. The page can open every picture of these sides again,
# and in a longer shape the model repeats what it draws.
OWN = {'least': 256, 'most': 4096, 'shape': 3}
# reuse skips steps that would hardly change the picture. At .1 no difference is visible at full size, at .2 small objects get simpler.
# A draft edit does not use it: with 16 steps it saves about two seconds.
TEXT_SAMPLING = {
    'draft': {'steps': 25, 'cfg': 3.0, 'shaping': SHAPING, 'reuse': .2},
    'quality': {'steps': 25, 'cfg': 3.0, 'shaping': SHAPING, 'reuse': .1},
    'ultra': {'steps': 25, 'cfg': 3.0, 'shaping': SHAPING, 'reuse': .1},
}
# The encoder resizes every reference to about side x side pixels, and that is also the output size.
# The side follows the base picture between least and side, so an edit keeps its size and small ones cost no extra time.
# Pictures that help change nothing about that. pair_side is the smaller and faster size that a person can choose for such an edit:
# 24 s instead of 38 s for 1920 x 1080 with one of them. It is also the size at which the model sees the pictures for a new one.
EDIT = {
    'draft': {'least': 768, 'side': 1024, 'pair_side': 896, 'steps': 16},
    'quality': {'least': 1024, 'side': 1440, 'pair_side': 1152, 'steps': 25, 'reuse': .1},
    'ultra': {'least': 1536, 'side': 2080, 'pair_side': 1440, 'steps': 25, 'reuse': .1},
    'localfast': {'least': 896, 'side': 896, 'pair_side': 896, 'steps': 12},
}
NAMES = {
    'draft': ('草稿', '最快，用來試構圖'),
    'quality': ('高品質', '細節較多，日常使用'),
    'ultra': ('極致', '模型原生尺寸，最久'),
}
# References are stored and staged at up to this long edge, the longest native one, so nothing is lost before the encoder.
STAGE_EDGE = 2752
# With a selection only the part around it is staged, so the picture itself can be as large as one that is drawn here.
REGION_EDGE = OWN['most']
# Refining enlarges a picture to the ultra size and runs the last part of the noise schedule again. The composition stays.
REFINE = {'pixels': 2752 * 1536, 'steps': 10, 'cfg': 3.0, 'denoise': .4, 'shaping': SHAPING}
MAX_PIXELS = 100_000_000
# Prompts up to this weight may get details written for them: one per Chinese character, two per word.
SHORT = 60


def own_size(aspect):
    """(width, height) of a typed size, or None for anything else."""
    found = re.fullmatch(r'(\d{1,6})x(\d{1,6})', aspect) if isinstance(aspect, str) else None
    if not found:
        return None
    size = int(found[1]), int(found[2])
    if not OWN['least'] <= min(size) <= max(size) <= min(OWN['most'], OWN['shape'] * min(size)):
        raise ValueError(f"自訂尺寸的寬和高要在 {OWN['least']} 到 {OWN['most']} 之間，長邊不超過短邊的 {OWN['shape']} 倍。")
    return size


def own_render(preset, size):
    """What the model draws for a typed size: about as many pixels as its square, in nearly the same shape. The page knows the same rule."""
    side, ratio = TEXT[preset]['1:1'][0], size[0] / size[1]
    middle = side * math.sqrt(ratio) / 32
    near = [(32 * w, 32 * int(w / ratio + .5)) for w in range(math.ceil(middle * .95), int(middle * 1.05) + 1)]
    return min(near, key=lambda s: (max(.01, round(abs(s[0] / s[1] / ratio - 1), 6)), abs(s[0] * s[1] - side * side)) if s != tuple(size) else ())  # The typed size itself comes first. A hundredth is cut off at the edges.


def known_shape(aspect):
    return aspect in ASPECTS or own_size(aspect) is not None


def text_size(preset, aspect):
    """Return (render size, output size)."""
    if own := own_size(aspect):
        return own_render(preset, own), own
    render = TEXT[preset][aspect]
    return render, OUTPUT.get((preset, aspect), render)


FINE_STEPS = 40
fine = ContextVar('noctq_fine', default=False)  # Somebody asked for more steps than usual for this picture.


chosen = ContextVar('noctq_chosen', default=None)  # (sampler, schedule) that somebody chose for this picture. None or '' is the usual one.


def picked(asked):
    """The sampler and the schedule of a request, by the names that the engine has for them. It says itself when it does not know one."""
    found = {k: asked.get(k) for k in ('sampler', 'schedule') if asked.get(k)}
    if any(not isinstance(v, str) or not re.fullmatch(r'\w{1,60}', v) for v in found.values()):
        raise ValueError('取樣器或排程的名稱不對。')
    return found


def _chosen():
    return {k: v for k, v in zip(('sampler', 'schedule'), chosen.get() or ()) if v}


def text_sampling(preset, turbo=False, soft=False):
    """soft: without guidance shaping. It makes detail crisp, and painted skin and cloth hard and glossy."""
    if turbo:
        return {**TURBO, 'turbo': True, **_chosen()}
    usual = {**TEXT_SAMPLING[preset], 'shaping': None} if soft else TEXT_SAMPLING[preset]
    return {**usual, **({'steps': FINE_STEPS} if fine.get() else {}), **_chosen()}


# With no steps of its own, the text loses: the new picture repeats the person, the pose and the clothes of the style pictures.
LEAD = .12


def edit_sampling(preset, turbo=False):
    return {**(TURBO | {'turbo': True} if turbo else {'steps': FINE_STEPS if fine.get() else EDIT[preset]['steps'], 'cfg': 1.0, 'reuse': EDIT[preset].get('reuse')}), **_chosen()}


def lead_steps(steps):
    """How many first steps of a new picture its words draw alone, before the pictures of its style join in."""
    return max(1, round(steps * LEAD))


HELPED = ('original', 'small')  # The sizes of an edit with pictures that help. The first one is the usual one.


def edit_side(preset, pictures, helped='original'):
    """pictures: the (width, height) of every reference. The output follows the first one, however many help. The page knows the same rule.

    helped: one of HELPED, which only counts when pictures help. small is never larger than the usual size. None is for a job of an
    older release, where the shape came from the first one and the size from pair_side alone."""
    row, (width, height) = EDIT[preset], pictures[0]
    side = min(row['side'], max(row['least'], round(math.sqrt(width * height))))
    if len(pictures) == 1:
        return side
    if helped is None:
        return row['pair_side']
    side = min(row['side'], max(min(row['least'], row['pair_side']), round(math.sqrt(width * height))))
    return min(side, row['pair_side']) if helped == 'small' else side


def encoded_size(size, side):
    """The size TextEncodeQwenImage21 gives a reference. The edited image has the same size."""
    ratio = size[0] / size[1]
    width = round(math.sqrt(side * side * ratio) / 32) * 32
    height = round(math.sqrt(side * side / ratio) / 32) * 32
    return max(32, width), max(32, height)


def side_of(size, encoded):
    """The side that gives this picture that encoded size, or None."""
    middle = round(math.sqrt(encoded[0] * encoded[1]))
    return next((side for side in range(middle - 48, middle + 49) if encoded_size(size, side) == tuple(encoded)), None)


def refine_sampling(turbo=False):
    """The same share of the noise schedule either way. Four fast steps drew detail as clear as ten full ones, in 17 s instead of 71 s."""
    return {**TURBO, 'turbo': True, 'steps': 4, 'denoise': REFINE['denoise']} if turbo else {k: REFINE[k] for k in ('steps', 'cfg', 'denoise', 'shaping')}


def refine_size(size):
    """The ultra size in the shape of this picture."""
    ratio = size[0] / size[1]
    if not .33 <= ratio <= 3.03:  # A stored picture of 3:1 can be a pixel off.
        raise ValueError('這張圖太長，無法放大精修。')
    if size[0] * size[1] > REFINE['pixels'] * .8:
        raise ValueError('這張圖已經是最大尺寸，不需要放大精修。')
    return tuple(round(math.sqrt(REFINE['pixels'] * r) / 16) * 16 for r in (ratio, 1 / ratio))


def options():
    return {'negative_prompt': NEGATIVE, 'turbo_steps': TURBO['steps'] if CONFIG.turbo_lora else 0, 'own_size': OWN, 'limits': {'megapixels': MAX_PIXELS // 1_000_000, 'upload_mib': 20, 'prompt': 4000, 'count': 100, 'region_side': REGION_EDGE, 'short': SHORT, 'refine': REFINE['pixels']},
            'presets': {key: {'label': label, 'note': note,
                              'text': {a: list(text_size(key, a)[1]) for a in ASPECTS},
                              'render': {a: list(TEXT[key][a]) for a in ASPECTS},
                              'text_steps': TEXT_SAMPLING[key]['steps'],
                              'edit_least': EDIT[key]['least'], 'edit_side': EDIT[key]['side'],
                              'edit_pair_side': EDIT[key]['pair_side'], 'edit_steps': EDIT[key]['steps']}
                        for key, (label, note) in NAMES.items()}}
