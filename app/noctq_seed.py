"""Keep an edit away from the noise that its own base picture was made from.

A seed fixes the starting noise. When an edit starts from the same noise at the same size as its
reference, the two are correlated in a way the model never saw in training: the result is
overexposed and the instruction is ignored. It happened in every measured case and in none
with another seed. So an edit never uses a seed from the history of its references.
"""
import io
import json

from PIL import Image

LIMIT = 50


def valid(seed):
    return type(seed) is int and 0 <= seed < 2**32


def embedded(data):
    """Seeds in the ComfyUI graph inside a PNG. Other files, and damaged ones, give none."""
    try:
        with Image.open(io.BytesIO(data), formats=['PNG']) as image:
            graph = json.loads(image.info.get('prompt') or '{}')
        inputs = [n.get('inputs') or {} for n in graph.values() if isinstance(n, dict)]
        return [v for i in inputs for v in (i.get('seed'), i.get('noise_seed')) if valid(v)][:LIMIT]
    except (OSError, SyntaxError, ValueError, AttributeError, RecursionError, Image.DecompressionBombError):
        return []


def ancestors(options_of, jid):
    """Seeds of a stored job and of every job it was edited from. options_of(jid) gives a dict or None."""
    seeds, seen = [], set()
    while jid and jid not in seen and len(seeds) < LIMIT:
        seen.add(jid)
        options = options_of(jid)
        if not options:
            break
        seeds.append(options.get('seed'))
        if 'base_seeds' in options:
            seeds += options['base_seeds']
            break
        jid = options.get('previous')
    return [s for s in seeds if valid(s)][:LIMIT]


def clear_of(seed, taken):
    while seed in taken:
        seed = (seed + 1) % 2**32
    return seed
