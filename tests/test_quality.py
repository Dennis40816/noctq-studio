"""Each check finds its own fault and stays quiet on a faithful render."""
import io
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_quality as quality

SIZE = (1184, 672)


def scene(seed, size=SIZE, light=1.0):
    """Natural-looking noise with a few shapes."""
    w, h = size
    rng = np.random.default_rng(seed)
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.rfftfreq(w)[None, :]
    f = np.hypot(fx, fy)
    f[0, 0] = 1 / max(size)
    texture = np.fft.irfft2((rng.normal(size=f.shape) + 1j * rng.normal(size=f.shape)) / f ** 1.9, s=(h, w))
    texture = 118 + 34 * (texture - texture.mean()) / texture.std()
    image = Image.fromarray(np.clip(np.stack([texture + d for d in (8, 0, -10)], -1), 0, 255).astype(np.uint8))
    pen = ImageDraw.Draw(image)
    for _ in range(12):
        x, y, s = int(rng.integers(0, w)), int(rng.integers(0, h)), int(rng.integers(h // 16, h // 4))
        pen.rectangle((x, y, x + s, y + s // 2), fill=tuple(int(v) for v in rng.integers(20, 235, 3)))
    return image.point(lambda v: v * light)


def redraw(image, colour=(0, 0, 0), move=0, blur=.6):
    """A faithful render: a little softer, with JPEG-like error."""
    if move:
        image = image.transform(image.size, Image.Transform.AFFINE, (1, 0, -move, 0, 1, 0), Image.Resampling.BICUBIC)
    buffer = io.BytesIO()
    image.filter(ImageFilter.GaussianBlur(blur)).save(buffer, 'JPEG', quality=88, subsampling=0)
    with Image.open(buffer) as again:
        return quality.shift_colour(again.convert('RGB'), tuple(-c for c in colour))


def edited(image, box=(400, 200, 640, 400)):
    image = image.copy()
    ImageDraw.Draw(image).ellipse(box, fill=(200, 40, 40))
    return image


def letterbox(image):
    board = Image.new('RGB', image.size, (0, 0, 0))
    board.paste(image.resize((image.width, image.height * 3 // 4)), (0, image.height // 8))
    return board


class Checks(unittest.TestCase):
    GROUP = 2

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def path(self, name, image):
        target = Path(self.folder.name) / name
        image.save(target)
        return target

    def codes(self, image, source=None, mask=None, references=1, **result):
        seen = quality.inspect({'image_path': str(self.path('NoctQ_x_00001_.png', image)), **result},
                               source and self.path('source.png', source), mask and self.path('mask.png', mask), references)
        self.assertEqual(seen['level'], 'warn' if seen['items'] else 'ok')
        return [item['code'] for item in seen['items']]

    def test_good_pictures_pass(self):
        for seed, light in ((1, 1), (2, 1), (3, .16)):
            source = scene(seed, light=light)
            self.assertEqual(self.codes(source), [])
            self.assertEqual(self.codes(redraw(edited(source)), source), [])

    def test_a_plain_background_or_dark_sky_is_not_a_border(self):
        plain = Image.new('RGB', SIZE, (244, 244, 244))
        ImageDraw.Draw(plain).ellipse((400, 200, 700, 500), fill=(40, 90, 160))
        sky = Image.linear_gradient('L').resize(SIZE).point(lambda v: max(0, v - 90)).convert('RGB')
        self.assertEqual((self.codes(plain), self.codes(sky)), ([], []))

    def test_broken_pictures(self):
        noise = Image.fromarray(np.random.default_rng(4).integers(0, 255, (672, 1184, 3), np.uint8))
        self.assertEqual(self.codes(Image.new('RGB', SIZE, (2, 2, 3))), ['black'])
        self.assertEqual(self.codes(Image.new('RGB', SIZE, (120, 118, 119))), ['flat'])
        self.assertEqual(self.codes(noise), ['noise'])
        self.assertEqual(self.codes(letterbox(scene(5))), ['bars'])
        self.assertEqual(self.codes(letterbox(scene(5)), tile=True), [])

    def test_a_cut_out_subject_that_touches_the_edge_has_no_border(self):
        image = scene(5).convert('RGBA')
        shape = Image.new('L', SIZE, 255)
        shape.paste(0, (0, 0, SIZE[0], 90))
        shape.paste(0, (0, SIZE[1] - 90, SIZE[0], SIZE[1]))
        image.putalpha(shape)
        self.assertEqual(self.codes(image, alpha=True), [])

    def test_edits_that_went_wrong(self):
        source = scene(6)
        self.assertEqual(self.codes(redraw(source), source), ['unchanged'])
        self.assertEqual(self.codes(scene(99), source), ['replaced'])
        self.assertEqual(self.codes(redraw(edited(source), colour=(9, 1, -8)), source), ['colour'])
        self.assertEqual(self.codes(redraw(edited(source), move=5), source), ['moved'])

    def test_an_overexposed_edit_is_reported(self):
        source = scene(5)
        burnt = source.point(lambda v: (v - 118) * 2.2 + 150)
        self.assertIn('harsh', self.codes(burnt, source))
        self.assertNotIn('harsh', self.codes(scene(5, light=.6), source))

    def test_a_source_that_already_has_borders(self):
        source = letterbox(scene(7))
        self.assertEqual(self.codes(redraw(edited(source)), source), [])

    def test_selection(self):
        source, area = scene(8), Image.new('L', SIZE, 0)
        ImageDraw.Draw(area).rectangle((400, 200, 700, 450), fill=255)
        self.assertEqual(self.codes(redraw(edited(source)), source, area), [])
        self.assertEqual(self.codes(redraw(source), source, area), ['unchanged'])
        self.assertIn('soft', self.codes(redraw(edited(source), blur=4), source, area))
        cast = Image.composite(redraw(edited(source, (500, 260, 600, 380)), colour=(14, 14, 14)), source, area)
        self.assertEqual(quality.seam(cast, source, area) >= quality.SEAM, True)

    def test_the_colour_cast_is_measured_outside_the_selection(self):
        source, area = scene(9), Image.new('L', SIZE, 0)
        ImageDraw.Draw(area).rectangle((400, 200, 700, 450), fill=255)
        for cast, expected in (((7, 1, -6), (7, 1, -6)), ((0, 0, 0), (0, 0, 0)), ((30, 0, 0), (0, 0, 0))):
            found = quality.ring_offset(source, redraw(edited(source), colour=cast), area)
            self.assertLessEqual(max(abs(a - b) for a, b in zip(found, expected)), 1, (cast, found))

    def test_a_cut_file_is_refused(self):
        path = self.path('NoctQ_x_00001_.png', scene(1))
        data = path.read_bytes()
        path.write_bytes(data[:len(data) // 2] + data[-12:])
        with self.assertRaises(quality.DamagedPicture):
            quality.inspect({'image_path': str(path)})


if __name__ == '__main__':
    unittest.main()
