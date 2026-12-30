"""What is tried, one way after the other, when an edit came out as the picture that it began with, or broken.

The order is that of WAYS: move a line to change it. Each way changes the options of a copy of the job, and returns what the page
calls it, or None when it would change nothing. Every way starts from the job as it was sent, not from the try before it.

How often each way helps has not been measured with a real model. The script that measures it takes this same list.
"""
from noctq_config import CONFIG

GUIDANCE = 3.0  # Above 1 the model reads the words a second time and is held closer to them. The few-step file is made for 1.
DARING = {'sampler': 'er_sde', 'schedule': 'simple'}  # 敢改 on the page.


def written_out(opts, typed):
    """The writer writes the instruction out. typed: it went out as it was typed. Words that are written already stay."""
    if typed:
        opts['expand'] = True
        return '把指令寫清楚'
    return '換一個種子'


def other_sampling(opts, typed):
    """Few steps with er_sde against all steps. Without the file for few steps, the other sampler."""
    chosen = opts.pop('sampler', None)
    opts.pop('schedule', None)
    if opts.pop('turbo', None):
        return '改用完整步數'
    if CONFIG.turbo_lora:
        for key in ('fine', 'guidance'):
            opts.pop(key, None)
        opts['turbo'] = True
        return '改用加速步數'
    if opts.get('refine'):  # Making a picture larger has no choice of sampler.
        return None
    if chosen == DARING['sampler']:
        return '改用標準取樣'
    opts.update(DARING)
    return '改用敢改取樣'


def stronger(opts, typed):
    if opts.get('guidance') or opts.get('refine'):  # refine() reads neither this nor the lead.
        return None
    for key in ('turbo', 'lead'):
        opts.pop(key, None)
    opts['guidance'] = GUIDANCE
    return '加強指令'


def words_first(opts, typed):
    """The first steps see only the words, see the lead of edit_graph(). It surely differs and can lose the original picture, so it is last."""
    if opts.get('lead') or opts.get('refine'):
        return None
    opts.pop('guidance', None)  # Those first steps work at guidance 1 only.
    opts['lead'] = True
    return '前幾步只看字'


WAYS = (
    ('written', written_out),
    ('sampling', other_sampling),
    ('guidance', stronger),
    ('words_first', words_first),
)


def pick(opts, typed, used):
    """(key, the options, what the page calls it) of the first way that was not used yet, or None when none is left."""
    for key, way in WAYS:
        if key in used:
            continue
        changed = dict(opts)
        if typed:
            changed.pop('expand', None)  # Only the way that says so writes it out.
        if name := way(changed, typed):
            return key, changed, name
    return None
