"""Makes the sound of a finished video loud enough to hear.

MiniMax H3 follows the description: a quiet room comes out 40 dB below a street. The pictures are copied as they are.
"""
import logging
import math

log = logging.getLogger('noctq-board')
MEAN, OVER, MOST = -20.0, 10.0, 36.0  # dB: how loud it should be, how far a short click may pass the top before it is rounded off, and the most that is added.
ROUND, TOP = .6, .9  # Above the first the curve bends, and it never passes the second.


def level(value):
    return 20 * math.log10(value) if value > 0 else -math.inf


def gain(mean, peak):
    """How many dB to add. Nothing for silence, and nothing is ever made quieter."""
    if peak == -math.inf:
        return 0.0
    return max(0.0, min(MEAN - mean, OVER - peak, MOST))


def rounded(data):
    """Short clicks would otherwise keep everything else quiet."""
    import numpy as np
    size = np.abs(data)
    return np.where(size <= ROUND, data, np.sign(data) * (ROUND + (TOP - ROUND) * np.tanh((size - ROUND) / (TOP - ROUND))))


def heard(path):
    """(mean, peak) in dB of the whole sound, or None without one."""
    import av
    import numpy as np
    total = count = top = 0
    with av.open(str(path)) as film:
        if not film.streams.audio:
            return None
        turn = av.AudioResampler('fltp')
        for frame in film.decode(audio=0):
            for part in turn.resample(frame):
                data = part.to_ndarray().astype(np.float64)
                total += float((data ** 2).sum())
                count += data.size
                top = max(top, float(np.abs(data).max(initial=0)))
    return (level(math.sqrt(total / count)), level(top)) if count else None


def louder(path):
    """The video stays as it was when anything goes wrong: a quiet sound is better than no video."""
    fresh = path.with_name('louder.mp4')
    try:
        import av
        import numpy as np
        if not (now := heard(path)) or (more := gain(*now)) < 1:
            return 0.0
        by = 10 ** (more / 20)
        with av.open(str(path)) as film, av.open(str(fresh), 'w') as out:
            pictures, sound = film.streams.video[0], film.streams.audio[0]
            kept = out.add_stream_from_template(pictures)
            made = out.add_stream('aac', rate=sound.rate, layout=sound.layout.name)
            made.bit_rate = 192_000
            turn = av.AudioResampler('fltp', sound.layout.name, sound.rate)
            for packet in film.demux(pictures, sound):
                if packet.stream is pictures:
                    if packet.dts is not None:
                        packet.stream = kept
                        out.mux(packet)
                    continue
                for frame in packet.decode():
                    for part in turn.resample(frame):
                        loud = av.AudioFrame.from_ndarray(rounded(part.to_ndarray() * by).astype(np.float32), 'fltp', part.layout.name)
                        loud.sample_rate, loud.pts, loud.time_base = part.sample_rate, part.pts, part.time_base
                        out.mux(made.encode(loud))
            out.mux(made.encode(None))
        fresh.replace(path)
        return more
    except Exception as exc:
        log.warning('The sound of a video stays as it is: %s', exc)
        fresh.unlink(missing_ok=True)
        return 0.0
