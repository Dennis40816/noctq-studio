"""Text to image."""
import urllib.parse

import noctq_names
import noctq_sizes as sizes
from noctq_comfy import api, execute
from noctq_config import CONFIG
from noctq_gpu import image_slot
from noctq_graph import NEGATIVE, text_graph, trained
from noctq_owned_png import output_uid
from noctq_quality import load
from noctq_styles import compose


def view_url(name):
    return CONFIG.comfy_url + '/view?' + urllib.parse.urlencode({'filename': name, 'type': 'output', 'subfolder': ''})


# The model draws real transparency when the request has this form. A Chinese sentence about it gives a white background.
CUTOUT = 'RGBA image with transparent background: {} No background, no ground shadow, alpha channel.'


def sent(prompt, style, backdrop):
    """The words for the image model. Nothing else happens in here, so the page can show them before a picture is drawn."""
    text = compose(prompt, style, editing=False)
    return CUTOUT.format(text) if backdrop == 'none' else text


def run(prompt, preset, seed, aspect='16:9', negative=None, rewrite=None, backdrop=None, style=None, turbo=False):
    """rewrite(prompt) may return a better text. It runs while the graphics card is ours.

    backdrop: 'none' for a transparent background, 'tile' for a pattern that repeats without a seam.
    style: {'name', 'text'} and its ways, from noctq_styles. The prompt may then be empty.
    """
    if backdrop not in (None, 'none', 'tile'):
        raise ValueError('不支援的背景。')
    if preset not in sizes.TEXT or not sizes.known_shape(aspect):
        raise ValueError('不支援的畫質或比例。')
    if not isinstance(prompt, str) or len(prompt.strip()) > 4000 or not (prompt.strip() or style):
        raise ValueError('提示詞需為 1–4,000 字。')
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError('種子必須是 0–4294967295 的整數。')
    render, output = sizes.text_size(preset, aspect)
    if backdrop == 'tile':
        output = render  # Cropping or enlarging would break the match between opposite edges.
    sampling = sizes.text_sampling(preset, turbo, bool(style and style.get('soft')))
    negative = '' if turbo else NEGATIVE if negative is None else negative
    with image_slot(api, uses=noctq_names.drawing(style)) as (held, baseline):
        prompt = sent(rewrite(prompt) if rewrite else prompt, style, backdrop)
        graph = text_graph(prompt, render=render, output=output, seed=seed, prefix='NoctQ_Wide_' + output_uid(),
                           negative=negative, tile=backdrop == 'tile', alpha=backdrop == 'none', **sampling)
        image, seconds, peak, retried = execute(trained(graph, style), '9')
    path = CONFIG.comfy_output / image['filename']
    size = load(path).size
    if size != output:
        raise RuntimeError(f'成品尺寸是 {size[0]}×{size[1]}，應為 {output[0]}×{output[1]}，沒有採用。')
    return {'image_url': view_url(path.name), 'image_path': str(path), 'size': list(output), 'render_size': list(render),
            'steps': sampling['steps'], 'cfg': sampling['cfg'], 'shaped': bool(sampling['shaping']), 'negative': negative, **({'turbo': True} if turbo else {}),
            **({'alpha': True} if backdrop == 'none' else {'tile': True} if backdrop == 'tile' else {}), 'seed': seed, 'seconds': seconds, 'sampled_gpu_mib': max(peak, baseline), 'baseline_mib': baseline,
            'warm_start': held.warm, 'retried': retried}
