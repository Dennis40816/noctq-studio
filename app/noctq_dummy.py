"""The 18 OpenPose joints. The browser uses the same smoothstep in video_pose.js."""
import io
import math
from fractions import Fraction

from PIL import Image, ImageDraw, ImageOps

LIMBS = [(1, 2), (1, 5), (2, 3), (3, 4), (5, 6), (6, 7), (1, 8), (8, 9), (9, 10), (1, 11), (11, 12), (12, 13), (1, 0), (0, 14), (14, 16), (0, 15), (15, 17)]
COLOURS = [(255, 0, 0), (255, 85, 0), (255, 170, 0), (255, 255, 0), (170, 255, 0), (85, 255, 0), (0, 255, 0), (0, 255, 85), (0, 255, 170), (0, 255, 255), (0, 170, 255), (0, 85, 255), (0, 0, 255), (85, 0, 255), (170, 0, 255), (255, 0, 255), (255, 0, 170), (255, 0, 85)]


def poses(value, seconds):
    """Plain finite numbers. Coordinates can go off stage; time starts at zero."""
    if value is None or value == []:
        return []
    def number(n):
        return type(n) in (int, float) and math.isfinite(n)
    try:
        previous = -1
        for row in value:
            t, joints = row['time'], row['joints']
            if not number(t) or not previous < t <= seconds or len(joints) != 18:
                raise ValueError()
            for point in joints:
                if len(point) != 2 or not all(number(n) for n in point):
                    raise ValueError()
            previous = t
        if value[0]['time'] != 0:
            raise ValueError()
    except (KeyError, TypeError, IndexError, ValueError):
        raise ValueError('動作讀不出來，請再擺一次。') from None
    # What the helper said about a pose stays with it, so a later wish can change it.
    return [{'time': row['time'], 'joints': [list(p) for p in row['joints']], **({'said': row['said']} if isinstance(row.get('said'), dict) else {})} for row in value]


def between(keys, seconds):
    if seconds <= keys[0]['time']:
        return keys[0]['joints']
    for a, b in zip(keys, keys[1:]):
        if seconds <= b['time']:
            t = (seconds - a['time']) / (b['time'] - a['time'])
            t = t * t * (3 - 2 * t)
            return [[p[k] + (q[k] - p[k]) * t for k in (0, 1)] for p, q in zip(a['joints'], b['joints'])]
    return keys[-1]['joints']


def draw(points, size):
    """Match example-pose.py at 480 by 832, and scale the strokes with height."""
    w, h = size
    image = Image.new('RGB', size)
    pen, scale = ImageDraw.Draw(image), h / 832
    points = [(x * w, y * h) for x, y in points]
    for (a, b), colour in zip(LIMBS, COLOURS):
        pen.line([points[a], points[b]], fill=tuple(int(v * .6) for v in colour), width=max(1, round(9 * scale)))
    r = 5 * scale
    for (x, y), colour in zip(points, COLOURS):
        pen.ellipse([x - r, y - r, x + r, y + r], fill=colour)
    return image


def film(keys, path, size, count, rate, wait=0):
    """A silent control video. It can always be made again from about.json. wait: so many pictures stay as the first pose, while the part before still runs."""
    import av
    with av.open(str(path), 'w') as out:
        stream = out.add_stream('h264', rate=rate)
        stream.width, stream.height, stream.pix_fmt = *size, 'yuv420p'
        stream.options = {'crf': '10'}
        for n in range(count):
            frame = av.VideoFrame.from_image(draw(between(keys, (n - wait) / rate), size))
            frame.pts, frame.time_base = n, Fraction(1, rate)
            out.mux(stream.encode(frame))
        out.mux(stream.encode(None))


def moments(keys, seconds):
    times = sorted({row['time'] for row in keys} | {seconds})
    if len(times) > 6:
        return [times[round(n * (len(times) - 1) / 5)] for n in range(6)]
    while len(times) < 6:
        a, b = max(zip(times, times[1:]), key=lambda pair: pair[1] - pair[0])
        times.append((a + b) / 2)
        times.sort()
    return times


def sheet(keys, seconds, size, picture=None):
    """One picture beside six ordered moments, with seconds below each moment."""
    w = min(280, round(320 * size[0] / size[1]))
    h = round(w * size[1] / size[0])
    cell = h + 28
    offset = w if picture else 0
    image = Image.new('RGB', (w * 3 + offset, cell * 2), '#18181a')
    pen = ImageDraw.Draw(image)
    if picture:
        with Image.open(picture) as first:
            image.paste(ImageOps.contain(first.convert('RGB'), (w, cell * 2 - 28)), (0, 0))
        pen.text((8, cell * 2 - 22), 'First picture', fill='white')
    for n, t in enumerate(moments(keys, seconds)):
        x, y = offset + n % 3 * w, n // 3 * cell
        image.paste(draw(between(keys, t), (w, h)), (x, y))
        pen.text((x + 8, y + h + 6), f'{t:g} s', fill='white')
    data = io.BytesIO()
    image.save(data, 'PNG')
    return data.getvalue()
