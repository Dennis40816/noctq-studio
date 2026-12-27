"""One long video from several short ones.

A video that goes on begins with the last pictures and the last sound of the one before it: H3 gets them as they were and draws on from there.
So both parts have the same second twice. The join drops it from the later part, and hears from it how loud that part has to be.
"""
import uuid
from fractions import Fraction
from itertools import islice

import numpy as np
from PIL import Image

OVER = 22  # Pictures that both parts have. H3 takes clips of 5, 22, 39... pictures.
FADE = .08  # seconds in which one sound gives way to the other


def last(path, file, count=None):
    """The last picture of a video, or of its first count pictures, for the page and for the helper that writes."""
    for frame in islice(_pictures(path), count):
        pass
    fresh = file.with_name(f'new-{uuid.uuid4().hex}{file.suffix}')  # Somebody may ask for it at this moment.
    frame.to_image().save(fresh, compress_level=1)
    fresh.replace(file)


def before(path, file, count, rate):
    """The first count pictures of a video with their sound: what was there before its last part."""
    sound, own = _sound(path, count, rate)
    fresh = file.with_name(f'new-{uuid.uuid4().hex}{file.suffix}')
    _write(fresh, islice(_pictures(path), count), sound, own, rate, 14, _colours(path))
    fresh.replace(file)


def whole(path):
    """Whether this file is a video from its beginning to its end. A film that was cut off while it was written has no table of its pictures."""
    import av
    try:
        with av.open(str(path)) as film:
            return bool(film.streams.video)
    except (OSError, ValueError, av.FFmpegError):
        return False


def _sound(path, count, rate):
    """(samples, their rate): two channels, as long as count pictures."""
    import av
    with av.open(str(path)) as film:
        if not film.streams.audio:
            return np.zeros((2, round(count / rate * 48000)), np.float32), 48000
        turn, own = av.AudioResampler('fltp', 'stereo'), film.streams.audio[0].rate
        parts = [part.to_ndarray() for frame in film.decode(audio=0) for part in turn.resample(frame)]
    data = np.concatenate(parts, 1) if parts else np.zeros((2, 0), np.float32)
    long = round(count / rate * own)
    return np.pad(data[:, :long], ((0, 0), (0, max(0, long - data.shape[1])))), own


def _pictures(path):
    import av
    with av.open(str(path)) as film:
        yield from film.decode(video=0)


def _write(path, frames, sound, own, rate, crf, like=None):
    import av
    with av.open(str(path), 'w') as out:
        shown = made = None
        for n, frame in enumerate(frames):
            if shown is None:
                shown = out.add_stream('libx264', rate=rate)
                shown.width, shown.height, shown.pix_fmt = frame.width, frame.height, 'yuv420p'
                shown.options = {'crf': str(crf)}
                if like:  # The same numbers have to mean the same colours.
                    for name in ('color_range', 'colorspace', 'color_primaries', 'color_trc'):
                        setattr(shown.codec_context, name, getattr(like, name))
                made = out.add_stream('aac', rate=own, layout='stereo')
                made.bit_rate = 192_000
            frame.pts, frame.time_base, frame.pict_type = n, Fraction(1, rate), 0
            out.mux(shown.encode(frame))
        out.mux(shown.encode(None))
        for at in range(0, sound.shape[1], 1024):
            piece = av.AudioFrame.from_ndarray(np.ascontiguousarray(sound[:, at:at + 1024], np.float32), 'fltp', 'stereo')
            piece.sample_rate, piece.pts, piece.time_base = own, at, Fraction(1, own)
            out.mux(made.encode(piece))
        out.mux(made.encode(None))


def end(path, file, size, whole, rate):
    """The last pictures of a video with their sound, as the beginning of the next part. whole: the size that was drawn before its edges were cut; the edge goes on to fill it."""
    import av
    frames = [frame.to_ndarray(format='rgb24') for frame in _pictures(path)]
    sound, own = _sound(path, len(frames), rate)
    high, wide = frames[0].shape[:2]
    up, left = max(0, whole[1] - high), max(0, whole[0] - wide)
    ready = []
    for data in frames[-OVER:]:
        data = np.pad(data, ((up // 2, up - up // 2), (left // 2, left - left // 2), (0, 0)), 'edge')
        picture = Image.fromarray(data)
        ready.append(av.VideoFrame.from_image(picture if picture.size == tuple(size) else picture.resize(tuple(size), Image.Resampling.LANCZOS)))
    _write(file, ready, sound[:, -round(OVER / rate * own):], own, rate, 6)


def _colours(path):
    import av
    with av.open(str(path)) as film:
        shown = film.streams.video[0].codec_context
        return type('Like', (), {name: getattr(shown, name) for name in ('color_range', 'colorspace', 'color_primaries', 'color_trc')})


def join(paths, file, rate):
    """All parts one after another. Returns how many pictures there are."""
    like = _colours(paths[0])
    counts, whole, own = [], None, None
    for path in paths:
        counts.append(sum(1 for _ in _pictures(path)))
        sound, rate_here = _sound(path, counts[-1], rate)
        if whole is None:
            whole, own = sound, rate_here
            continue
        over, fade = round(OVER / rate * own), round(FADE * own)
        twice, before = sound[:, :over], whole[:, -over:]
        loud = [float(np.sqrt((part.astype(np.float64) ** 2).mean())) for part in (before, twice)]
        if min(loud) > 1e-4:
            sound = sound * (loud[0] / loud[1])
        ramp = np.linspace(0, 1, fade, dtype=np.float32)
        whole = np.concatenate([whole[:, :-fade], whole[:, -fade:] * (1 - ramp) + sound[:, over - fade:over] * ramp, sound[:, over:]], 1)
    top = float(np.abs(whole).max(initial=0))
    if top > .97:
        whole = whole * (.97 / top)

    def pictures():
        for n, path in enumerate(paths):
            for k, frame in enumerate(_pictures(path)):
                if not n or k >= OVER:
                    yield frame
    _write(file, pictures(), whole, own, rate, 14, like)
    return sum(counts) - OVER * (len(paths) - 1)
