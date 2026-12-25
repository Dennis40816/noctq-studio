"""Pictures that help: they stand beside the large picture that is changed, or alone when a new one is drawn.

The options of a job hold them as helpers, in the order of their numbers: [{'file', 'job', 'role', 'what', 'box', 'typed'}].
file: this job's own copy. So a picture that helped can be deleted for good, and what was drawn with it stays whole.
job: the finished picture that it was, or missing for a file. It is never a link of a family, see noctq_family.py.
role and what: the use that the page found or the person chose, and the name of the thing. The words for the model are in the prompt
already, so only one role means something here: see MANNER.
box: the part of it that counts, as [left, top, right, bottom] between 0 and 1. The copy stays whole and is cut when it is used.
typed: the person wrote the words about it.

The model knows them as pic2, pic3 and so on, behind the large picture. For a new picture the first one is pic1. In the code a helper alone
(options.helper) is the language model that writes.
"""
import math

MANNER = '畫風'  # This one only says how a new picture is drawn, and the words of LIKE in noctq_styles.py go along.


def of(opts):
    """The pictures that help with this job. One of an older release has at most one, in reference2. So has one that it drew again from
    newer options: it copied the first picture only."""
    helpers, only = opts.get('helpers') or [], opts.get('reference2')
    return [{**(helpers[0] if helpers else {}), 'file': only}] if only and (not helpers or helpers[0]['file'] != only) else helpers


def file_name(jid, n):
    """The copy of helper n, from 1. The first one has the name that a second picture always had."""
    return f'board-{jid}-{n + 1}.png'


def named(helpers, jid):
    """The same helpers for another job."""
    return [{**h, 'file': file_name(jid, n)} for n, h in enumerate(helpers, 1)]


def manner(helpers):
    """The numbers of those that only say how a new picture is drawn. One that the person wrote about needs no words of ours."""
    return [n for n, h in enumerate(helpers, 1) if h.get('role') == MANNER and not h.get('typed')]


def cut(image, box):
    """The part of a picture that counts."""
    if not box:
        return image
    (left, top, right, bottom), (width, height) = box, image.size
    left, top = min(int(left * width), width - 1), min(int(top * height), height - 1)
    return image.crop((left, top, max(left + 1, math.ceil(right * width)), max(top + 1, math.ceil(bottom * height))))


def asked(b):
    """The helpers of a request: [(what is stored of it, 'upload' or 'job', the picture)]. A page of an older release sends one as upload2."""
    given, rows = b.get('helpers') or [], []
    if not isinstance(given, list) or not all(isinstance(h, dict) for h in given):
        raise ValueError('加的圖格式錯誤。')
    for h in [*([{'upload': b['upload2']}] if b.get('upload2') else []), *given]:
        box = h.get('box')
        if bool(h.get('upload')) == bool(h.get('job')) or not all(isinstance(h.get(k) or '', str) for k in ('upload', 'job', 'role', 'what')):
            raise ValueError('加的圖格式錯誤。')
        if box is not None and not (isinstance(box, list) and len(box) == 4 and all(type(v) in (int, float) and 0 <= v <= 1 for v in box) and box[0] < box[2] and box[1] < box[3]):
            raise ValueError('加的圖圈起來的範圍不正確。')
        kind = 'upload' if h.get('upload') else 'job'
        rows.append(({**{k: h[k] for k in ('job', 'role', 'what', 'box') if h.get(k)}, **({'typed': True} if h.get('typed') is True else {})}, kind, h[kind]))
    return rows
