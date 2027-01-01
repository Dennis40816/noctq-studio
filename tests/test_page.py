"""Use the page like a person would, in a real browser, against the ComfyUI stand-in."""
import contextlib
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import threading
import unittest
import zipfile
from contextlib import closing
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lab import OURS, Environment, Service, free_port, picture
from programs import Together, own_folder, place
from test_folders import fill

FLOWS = Path(__file__).resolve().parent / 'page' / 'flows.mjs'


def browser():
    if not shutil.which('node'):
        return False
    look = "import('./driver.mjs').then(m=>process.exit(m.browserPath()?0:1))"
    return subprocess.run(['node', '-e', look], cwd=FLOWS.parent).returncode == 0


def moving_pictures(folder):
    """Two tries that failed, two drawings of one request, a group of four, and four more."""
    fill(folder, 2, status='failed', result=None)
    first, second = fill(folder, 2, 3)
    fill(folder, 4, 5, family=f'{5:032x}')
    fill(folder, 4, 9)
    with closing(sqlite3.connect(folder / 'data/board-history.sqlite3')) as c, c:
        c.execute("UPDATE jobs SET result=json_set(result, '$.redrawn', ?, '$.followed', json(?)) WHERE id=?", (second, json.dumps({'points': [{'want': '風箏', 'seen': '只有一條線', 'verdict': 'no'}]}), first))
        c.execute('UPDATE jobs SET options=? WHERE id=?', (json.dumps({'redraw_of': first}), second))


def a_group(folder, number, rows):
    """One group as somebody made it, the oldest first. Each row: words, the picture, and as base the row that it was made from, or a picture. Returns the ids."""
    out, bases = folder / 'comfy/output', folder / 'data/references'
    out.mkdir(parents=True, exist_ok=True)
    bases.mkdir(parents=True, exist_ok=True)
    ids, made = [f'{number * 4096 + n:032x}' for n in range(1, len(rows) + 1)], []
    for n, row in enumerate(rows):
        jid, options, base, result = ids[n], {'typed': row['words'], **row.get('options', {})}, row.get('base'), None
        if base is not None:
            if isinstance(base, int):
                options['previous'], base = ids[base], rows[base]['image']
            base.save(bases / f'board-{jid}.png')
        if row.get('image'):
            file = out / f'NoctQ_Wide_{jid}_00001_.png'
            row['image'].save(file)
            steps = row.get('steps', 8)
            result = json.dumps({'image_path': str(file), 'size': row['image'].size, 'seed': n, 'steps': steps, 'turbo': steps == 8})
        made.append({'id': jid, 'created': f"2026-01-{row.get('day', 2):02}T{number:02}:{n // 60:02}:{n % 60:02}+00:00", 'prompt': row['words'], 'reference': f'board-{jid}.png' if base is not None else None,
                     'options': json.dumps(options, ensure_ascii=False), 'status': 'done' if result else 'failed', 'stage': '', 'result': result, 'error': row.get('error'), 'family': ids[0],
                     'starred': int(bool(row.get('star'))), 'batch': row.get('batch'), 'nth': row.get('nth'), 'archived_at': '2026-01-03T00:00:00+00:00' if row.get('gone') else None})
    with closing(sqlite3.connect(folder / 'data/board-history.sqlite3')) as c, c:
        c.executemany(f"INSERT INTO jobs({','.join(made[0])}) VALUES ({','.join('?' * len(made[0]))})", [tuple(row.values()) for row in made])
    return ids


def histories(folder, note):
    """A chain with a branch, pictures of one sentence, sixty with three favourites, a hundred and fifty, upright ones, and one that began with a photo."""
    def scene(*boxes, size=(640, 480)):
        image = picture(size)
        pen = ImageDraw.Draw(image)
        for *box, colour in boxes:
            pen.rectangle(box, fill=colour)
        return image
    red, green, moon = (96, 96, 192, 192, (220, 30, 30)), (96, 96, 192, 192, (30, 200, 60)), (480, 48, 560, 128, (250, 250, 250))
    chain = a_group(folder, 1, [
        {'words': '湖邊的一艘紙船', 'image': scene(), 'steps': 25},
        {'words': '左邊放一個紅色方塊', 'image': scene(red), 'base': 0, 'steps': 25},
        {'words': '方塊換成綠色', 'image': scene(green), 'base': 1, 'options': {'negative': '人物'}},
        {'words': '船身再乾淨一點', 'image': scene(green), 'base': 2, 'options': {'negative': '人物'}},
        {'words': '丟掉的那一張', 'image': scene(red, (300, 300, 380, 380, (20, 20, 20))), 'base': 1, 'steps': 25, 'gone': True},
        {'words': '天上放一個白色的月亮', 'image': scene(red, moon), 'base': 1, 'steps': 25},
        {'words': '換成夜晚', 'base': 5, 'error': '顯示卡記憶體不夠，請把尺寸調小一點再試。'},
        {'words': '黑色方塊拿掉', 'image': scene(red), 'base': 4, 'steps': 25}])
    four = a_group(folder, 2, [{'words': '雨後的街角', 'image': scene((60 + 120 * n, 200, 160 + 120 * n, 300, (200, 60 * n, 40))), 'batch': 'f' * 32, 'nth': n, 'options': {'apart': said}}
                               for n, said in enumerate((['照原句'], ['遠景', '黃昏'], ['近景', '陰天'], ['低角度', '入夜']))])
    small = [scene((20 + n, 40, 90 + n, 110, (230, 180, 40)), size=(320, 240)) for n in range(150)]
    many = a_group(folder, 3, [{'words': f'往右一點，第 {n + 1} 次', 'image': small[n], 'base': n - 1 if n else None, 'star': n in (12, 30, 44), 'day': 4 if n < 30 else 5} for n in range(60)])
    more = a_group(folder, 4, [{'words': f'再往右，第 {n + 1} 次', 'image': small[n], 'base': n - 1 if n else None, 'day': 6} for n in range(150)])
    # Five of one sentence from before the writer was sent to different places, so they differ only by the seed.
    same = a_group(folder, 5, [{'words': '雨後的小巷，一隻貓坐在門口', 'image': scene((40 + 60 * n, 300, 140 + 60 * n, 420, (60, 40 * n, 160)), size=(480, 640))} for n in range(5)])
    plain = scene(size=(480, 640))
    r, g, b = plain.split()
    colder = Image.merge('RGB', (r.point(lambda v: max(0, v - 14)), g.point(lambda v: max(0, v - 14)), b.point(lambda v: min(255, v + 14))))
    hat = colder.copy()
    ImageDraw.Draw(hat).rectangle((180, 60, 300, 150), fill=(220, 30, 30))
    other = scene(*((x, y, x + 60, y + 60, ((x * 7 + y) % 256, (y * 3) % 256, (x + y * 5) % 256)) for x in range(0, 480, 60) for y in range(0, 640, 60)), size=(480, 640))
    tall = a_group(folder, 6, [
        {'words': '門口的一位老人', 'image': plain}, {'words': '整張調冷一點', 'image': colder, 'base': 0}, {'words': '戴一頂紅帽子', 'image': hat, 'base': 1},
        *({'words': '換成雪景', 'image': other, 'base': 2, 'batch': 'e' * 32, 'nth': n} for n in range(3)), {'words': '重新畫過', 'image': plain, 'base': 5}])
    own = a_group(folder, 7, [{'words': '左邊放一個紅色方塊', 'image': scene(red), 'base': scene()}, {'words': '方塊換成綠色', 'image': scene(green), 'base': 0}])
    note.write_text(json.dumps({'chain': chain, 'four': four, 'many': many, 'more': more, 'same': same, 'tall': tall, 'own': own}), encoding='utf-8')


def changed_pictures(folder, note):
    """A picture and what was changed in it: upright, wide, of another shape, cut out, refined, and one whose picture before is gone. Then small things: where the handle stands, in the upper corners, and on a very narrow picture."""
    def house(size, *, snow=False, balloon=False, soft=0, spots=()):  # spots: (x, y, colour), each a tenth of the width wide
        w, h = size
        image = Image.new('RGB', size, (150, 190, 225))
        pen = ImageDraw.Draw(image)
        for y in range(int(h * .6)):
            pen.line((0, y, w, y), fill=(110 + y * 90 // h, 160 + y * 60 // h, 215))
        pen.rectangle((0, h * .6, w, h), fill=(235, 240, 246) if snow else (96, 140, 78))
        for n in range(9):
            x = w * (n * .13 - .02)
            pen.polygon([(x, h * .64), (x + w * .06, h * .42), (x + w * .12, h * .64)], fill=(52, 92 + 6 * n, 66))
        pen.rectangle((w * .32, h * .5, w * .68, h * .76), fill=(196, 150, 104), outline=(90, 60, 40), width=max(2, w // 160))
        pen.polygon([(w * .27, h * .5), (w * .5, h * .34), (w * .73, h * .5)], fill=(250, 250, 252) if snow else (150, 62, 48))
        pen.rectangle((w * .46, h * .62, w * .55, h * .76), fill=(84, 54, 36))
        for x in (.36, .59):
            pen.rectangle((w * x, h * .55, w * (x + .06), h * .6), fill=(250, 220, 130))
        if balloon:
            pen.ellipse((w * .74, h * .12, w * .92, h * .12 + w * .2), fill=(226, 66, 58))
            pen.line((w * .83, h * .12 + w * .2, w * .83, h * .4), fill=(60, 50, 50), width=max(1, w // 300))
        for x, y, colour in spots:
            pen.ellipse((w * x, h * y, w * (x + .1), h * y + w * .1), fill=colour)
        return image.filter(ImageFilter.GaussianBlur(soft)) if soft else image
    tall, wide = (832, 1216), (1216, 832)
    cut = house(tall).convert('RGBA')
    polygon = Image.new('L', tall, 0)
    ImageDraw.Draw(polygon).polygon([(tall[0] * .27, tall[1] * .5), (tall[0] * .5, tall[1] * .34), (tall[0] * .73, tall[1] * .5), (tall[0] * .68, tall[1] * .76), (tall[0] * .32, tall[1] * .76)], fill=255)
    cut.putalpha(polygon)
    ids = a_group(folder, 1, [
        {'words': '湖邊的一間小木屋', 'image': house(tall)},
        {'words': '右上角放一顆紅氣球', 'image': house(tall, balloon=True), 'base': 0},
        {'words': '屋頂和地上都積雪', 'image': house(tall, snow=True, balloon=True), 'base': 1},
        {'words': '去背', 'image': cut, 'base': 0, 'options': {'backdrop': 'none'}}])
    lying = a_group(folder, 2, [
        {'words': '草地上的小木屋', 'image': house(wide)},
        {'words': '右上角放一顆紅氣球', 'image': house(wide, balloon=True), 'base': 0},
        {'words': '這張的底圖不見了', 'image': house(wide, snow=True), 'base': 0}])
    square = a_group(folder, 3, [{'words': '改成方形', 'image': house((960, 960), balloon=True), 'base': house(wide)}, {'words': '高一點點', 'image': house((1216, 840), balloon=True), 'base': house(wide)}])
    sharp = a_group(folder, 4, [{'words': '遠遠的小木屋', 'image': house((416, 608), soft=2)}, {'words': '放大精修', 'image': house((1664, 2432)), 'base': 0, 'options': {'refine': True}}])
    small = a_group(folder, 5, [{'words': '門前的草地', 'image': house(tall)}, {'words': '門前放一顆藍色的球', 'image': house(tall, spots=[(.45, .69, (40, 110, 200))]), 'base': 0}, {'words': '左邊放一顆紅色的球', 'image': house(tall, spots=[(.06, .69, (210, 50, 50))]), 'base': 0}])
    corner = a_group(folder, 6, [{'words': '左上角有太陽', 'image': house(tall, spots=[(.03, .02, (250, 215, 80))])}, {'words': '太陽拿掉，右上角加月亮', 'image': house(tall, spots=[(.87, .02, (240, 236, 220))]), 'base': 0}])
    strip = a_group(folder, 7, [{'words': '很高的一張', 'image': house((512, 2048))}, {'words': '右上角放一顆紅氣球', 'image': house((512, 2048), balloon=True), 'base': 0}])
    (folder / f'data/references/board-{lying[2]}.png').unlink()
    with closing(sqlite3.connect(folder / 'data/board-history.sqlite3')) as c, c:
        c.execute("UPDATE jobs SET result=json_set(result, '$.alpha', json('true')) WHERE id=?", (ids[3],))
    note.write_text(json.dumps({'tall': ids, 'wide': lying, 'other': square, 'sharp': sharp, 'small': small, 'corner': corner, 'strip': strip}), encoding='utf-8')


def backup_files(folder):
    """Two dates share a long list. The newest date alone needs the first file."""
    for kind in ('LoRA', '備份清單', '圖片'):
        (folder / kind).mkdir(parents=True)
    picture((800, 600)).save(folder / '圖片/NoctQ_雨天.png')
    entries = []
    for n in range(1, 161):
        name = f'夜景-{n:03d}-' + ('Harbour' * 8 if n > 154 else '燈塔') + '.safetensors'
        data = bytes([n]) * 3000
        file = folder / 'LoRA' / name
        file.write_bytes(data)
        stamp = 1795200000 + n * 60
        os.utime(file, (stamp, stamp))
        entries.append({'kind': 'LoRA', 'name': name, 'at': f'LoRA/{name}', 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
    for date, files in [('2026-11-21 040000', entries[1:]), ('2026-11-22 040000', entries)]:
        with zipfile.ZipFile(folder / '備份清單' / f'{date}.zip', 'w', zipfile.ZIP_DEFLATED) as z:
            z.writestr('備份清單.json', json.dumps({'date': date, 'files': files, 'missing': 0}, ensure_ascii=False))


def trial_pictures(folder):
    """What each result of a training drew of three scenes, as <steps>-<scene>.jpg. The same thing is always at the same place, and only its colours differ."""
    folder.mkdir()
    for scene, (w, h) in enumerate(((1188, 1584), (1600, 1200), (1920, 1088))):
        for n, steps in enumerate((0, 500, 700, 1000, 1500)):
            image = Image.new('RGB', (w, h), (30 + 12 * n, 44, 70 - 8 * n))
            pen = ImageDraw.Draw(image)
            for x in range(0, w, 44):
                pen.line((x, 0, w - x, h), fill=(60 + 30 * n, 90 + 10 * scene, 130), width=2)
            pen.ellipse((w * .3, h * .1, w * .7, h * .1 + w * .4), fill=(230 - 25 * n, 170 + 12 * n, 120 + 25 * n), outline='white', width=6)
            pen.text((w * .32, h * .7), f'{steps} / {scene + 1}', 'white', ImageFont.load_default(w // 8))
            image.save(folder / f'{steps}-{scene}.jpg', quality=88)


@contextlib.contextmanager
def restarts(env, folder):
    """A flow stops the workbench and starts it again with an empty file of that name, which goes away when it is done."""
    over = threading.Event()

    def look():
        while not over.wait(.05):
            for name, do in ('stop', env.board.kill), ('start', env.board.start):
                note = Path(folder) / name
                if note.exists():
                    do()
                    note.unlink()
    watch = threading.Thread(target=look, daemon=True)
    watch.start()
    try:
        yield
    finally:
        over.set()
        watch.join(40)


@unittest.skipUnless(browser(), 'needs Node 22 and Brave, Chrome or Edge')
class PageTest(unittest.TestCase):
    GROUP = 1  # one browser and one workbench per flow
    BROWSERS = {'looks': 2}  # Every other flow opens one.
    TWO = ('both', 'apart', 'chat', 'carry', 'crossed', 'copies', 'asks', 'chosen', 'line2', 'twice')  # The phone and the computer at the same time.

    def flow(self, name):
        family = Together()
        with contextlib.ExitStack() as after, place(self.BROWSERS.get(name, 1)) as waited:
            folder = after.enter_context(own_folder(family))  # It is cleared away when another browser may run already.
            if waited > 1:
                print(f'\nwaited {waited:.0f} s for a browser', file=sys.stderr)  # run_all.py takes it off again.
            more, guest = {}, None
            if name == 'talk':  # The second one stands for the Ollama of another program.
                port = free_port()
                guest = Service(port, [sys.executable, '-B', '-X', 'utf8', str(FLOWS.parents[1] / 'fake_ollama.py'), str(port), 'guest:7b'], dict(os.environ))
                more = {'ollama': True, 'helper_clip': '', 'other_ollama_url': f'http://127.0.0.1:{port}'}
            if name == 'tabs':
                more = {'ollama': True, 'basalt': True, 'helper_clip': ''}
            if name in self.TWO:
                more = {'tailscale': {}, **({'ollama': True, 'helper_clip': ''} if name in ('chat', 'carry', 'asks') else {})}
            if name in ('connect', 'away'):
                more = {'tailscale': {'state': 'NeedsLogin'} if name == 'connect' else {}}
            if name == 'way':
                more = {'ollama': True}
            if name == 'atonce':
                more = {'pictures_at_once': 2}
            if name == 'shelf':
                more = {'ollama': True, 'helper_clip': ''}
            if name in ('gaps', 'came', 'came2', 'titles', 'titles2', 'proposed', 'proposed2', 'enlarged', 'badges', 'room', 'gone', 'interrupt', 'reload', 'signs', 'reach2', 'reach3', 'diagnose', 'advised', 'diagnose2', 'diagnose3', 'full', 'keyboard', 'leftTalk', 'leftSigns', 'cleared', 'styleform'):
                more = {'ollama': True, 'helper_clip': ''}
            if name in ('film', 'films', 'filmkeeps', 'filmback', 'filmlate', 'filmlines', 'filmcamera', 'dummy', 'backup', 'allofthem'):
                more = {'video_models': {'unet': 'h3', 'clip': 'reader', 'clip_free': 'free', 'vae': 'pictures', 'sound': 'sound', 'lora': 'fast', 'grow': 'grow'}}
                if name in ('filmkeeps', 'filmback', 'filmlate', 'filmlines', 'filmcamera', 'dummy'):
                    more['video_dir'] = 'video-models'
            if name.startswith('paper'):
                more = {'basalt': True}
            if name in ('settings', 'models', 'effort', 'bring', 'endings', 'places', 'asked'):
                more = {'ollama': True, 'basalt': True}
            if name in ('called', 'once'):
                more = {'ollama': True, 'helper_clip': '', **({'basalt': True} if name == 'called' else {})}
            # As a phone sees it. By hand that is possible for every flow, and finds what only works on the computer itself. The others begin there: two turn the switch, and the rest have both at once.
            away = name == 'gone' or bool(os.environ.get('NOCTQ_PAGE_AWAY')) and name not in ('connect', 'away', *self.TWO)
            env = Environment(folder, turbo_lora='chatrlabs-omni-turbo-8step-fp32.safetensors' if name in ('steps', 'advised', 'paperstays') else '',
                              **({'pose_model': 'pose.safetensors', 'pose_control': 'control.safetensors'} if name == 'pose' else {}),
                              **({'vision_model': 'hf.co/owner/Qwen3.6-35B-A3B-Uncensored-More:Q4_K_M'} if name == 'phone' else {}),
                              **({'helper_clip': 'other_uncensored.safetensors', 'vision_model': 'hf.co/owner/Qwen3.6-35B-A3B-Uncensored-More:Q4_K_M',
                                  'training_model': 'mine-qwen4:32k',
                                  'vision_models': {'mine-qwen4:32k': '去審查 Qwen4', 'other/Qwen3.6-35B-Uncensored:Q8': ''},
                                  'basalt_models': {'models/Qwen4-35B-A3B-Uncensored-STQ-3.000bpw-16GB.basalt': ''}} if name in ('training', 'several') else more),
                              **({'tailscale': {}} if away and 'tailscale' not in more else {}))
            try:
                if name in ('filmkeeps', 'filmback', 'filmlate', 'filmlines', 'filmcamera', 'dummy'):
                    patches = env.folder / 'video-models/model_patches'
                    patches.mkdir(parents=True)
                    (patches / 'minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors').touch()
                if guest:
                    guest.start()
                env.start()
                if away or name in self.TWO:
                    self.assertEqual(env.call('/api/phone', {'on': True})[1]['state'], 'on')
                if name == 'leftPage':
                    env.fill_trash(2)
                if name in ('trash', 'shelves', 'returned', 'older'):
                    env.fill_trash(230)
                if name in ('reach', 'reach2', 'reach3', 'reach4'):
                    fill(env.folder, 260, prompt='海邊的車站，雨後的黃昏，月台上有一盞燈。' * 20)
                if name == 'recent':  # Two pages of the history, with a set, one that failed and one that was stopped among them.
                    fill(env.folder, 130, prompt='一條很長的老街，雨剛停，石板路上映著兩旁的燈籠和招牌')
                    fill(env.folder, 1, 131, prompt='山上的小屋', status='failed', stage='失敗', result=None, error='ComfyUI 在 KSampler 步驟停止。顯存不足，請先關閉其他程式。')
                    fill(env.folder, 1, 132, prompt='會停下來的一張', status='failed', stage='已停止', result=None, error='已停止。')
                    for n in range(6):
                        fill(env.folder, 1, 133 + n, family=f'{133:032x}', batch=f'{133:032x}', nth=n, prompt=f'六艘紙船，第 {n + 1} 種寫法',
                             options=json.dumps({'typed': '六艘紙船', 'negative': '人物、文字', 'preset': 'quality', 'aspect': '4:3', 'expanded': True, 'seed': 133 + n, **({'series': f'{133:032x}'} if n else {})}))
                if name == 'allofthem':
                    fill(env.folder, 230)
                if name in ('titles', 'titles2'):
                    fill(env.folder, 3, 1, prompt='雨後的港口，木棧道上有一位撐紅傘的少年，遠處的燈塔亮著。' * 9)
                    fill(env.folder, 2, 4, status='failed', result=None, error='顯示卡的記憶體不夠，請關掉其他用到顯示卡的程式再試一次。' * 3)
                    fill(env.folder, 5, 6, family=f'{6:032x}', prompt='窗邊的桌上放著一艘紙船，旁邊有一本打開的筆記本，光從左邊照進來。' * 9)
                if name == 'gaps':
                    # Different prompts keep the single picture out of the series below it.
                    for n in range(1, 9):
                        fill(env.folder, 1, n, prompt=f'黃昏的車站，第{n}月台上有一盞燈。')
                    fill(env.folder, 4, 9, family=f'{9:032x}', prompt='窗邊的一艘紙船')
                    fill(env.folder, 1, 13, family=f'{9:032x}', prompt='窗邊的兩艘紙船')
                if name == 'called':  # The wall begins with six of them.
                    for n in range(1, 7):
                        fill(env.folder, 1, n, prompt=f'黃昏的車站，第{n}月台上有一盞燈。')
                if name == 'beside':
                    moving_pictures(env.folder)
                if name in ('history', 'history2', 'order', 'shelf'):
                    histories(env.folder, Path(folder) / 'groups.json')
                if name == 'shelf':
                    env.fill_trash(2)
                    for n in range(3):
                        fill(env.folder, 1, 301 + n, prompt=f'窗台上的第 {n + 1} 盆薄荷', created=f'2026-01-10T0{n}:00:00+00:00')
                if name.startswith('curtain'):
                    changed_pictures(env.folder, Path(folder) / 'changed.json')
                if name == 'lying':
                    backup_files(Path(folder) / 'copies')
                picture((1280, 960)).save(Path(folder) / 'base.png')
                picture((800, 600)).save(Path(folder) / 'small.png')
                picture((640, 480)).save(Path(folder) / 'third.png')
                picture((900, 1200)).save(Path(folder) / 'photo.png')
                if name in ('trials', 'fingers', 'closer'):
                    trial_pictures(Path(folder) / 'trials')
                turned = Image.Exif()
                turned[274] = 6  # As a phone stores a photo that was taken upright.
                picture((4000, 3000)).save(Path(folder) / 'camera.jpg', quality=95, exif=turned)
                whole = Path(folder) / 'whole folder'
                (whole / 'more').mkdir(parents=True)
                picture((600, 1100)).save(whole / 'tall.png')
                picture((1500, 520)).save(whole / 'more' / 'tall.png')
                (whole / 'tall.txt').write_text('直的圖，旁邊有描述\n', encoding='utf-8')
                (whole / 'notes.pdf').write_bytes(b'x')
                with restarts(env, folder):
                    done = family.run(['node', str(FLOWS), name, str(env.board_port), str(env.comfy.port), folder, *[str(service.port) for service in (env.ollama, guest) if service]],
                                      timeout=240, among=OURS, stay=True, env={**os.environ, 'NOCTQ_PAGE_AWAY': '1' if away else '', 'NOCTQ_BASALT': env.settings.get('basalt_url', '').rpartition(':')[2]})
                self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
            finally:
                env.stop()
                if guest:
                    guest.kill()


for _name in (*PageTest.TWO, 'asked', 'lostpictures', 'curtain', 'curtain2', 'curtain3', 'curtain4', 'onemore', 'films', 'onemenu', 'menusheet', 'listmenu', 'brought', 'firstword', 'history', 'history2', 'paperstates', 'paperbeside', 'paperversions', 'papersets', 'paperplace', 'paperaway', 'paperkept', 'papersent', 'papergone', 'papersays', 'paperbroke', 'paperturned', 'paperstays', 'paperbase', 'paperwide', 'papertold', 'paperfits', 'paperstale', 'papercoming', 'paperseen', 'paperquick', 'paperproof', 'styleform', 'leaveout', 'advised', 'choosing', 'film', 'leftTalk', 'leftStyle', 'leftPage', 'leftSigns', 'gaps', 'came', 'came2', 'recent', 'titles', 'titles2', 'enlarged', 'badges', 'room', 'sampling', 'chart', 'sheet', 'combos', 'proposed', 'proposed2', 'each', 'atonce', 'home', 'places', 'stacks', 'ways', 'signs', 'wall', 'endings', 'whole', 'wholesmall', 'wholeturned', 'number', 'outdated', 'column', 'four', 'four2', 'create', 'way', 'reach', 'reach2', 'reach3', 'reach4', 'first', 'line', 'island', 'card', 'stop', 'edit', 'base', 'chain', 'ownwords', 'homes', 'says', 'keep', 'thumb', 'keyboard', 'look', 'desk', 'midway', 'mended', 'loop', 'swipe', 'region', 'pair', 'batch', 'versions', 'groups', 'spread', 'library', 'trash', 'folders2', 'shelves', 'returned', 'beside', 'dialogs', 'windows', 'words', 'reading', 'bring', 'diagnose', 'diagnose2', 'diagnose3', 'full', 'settings', 'models', 'connect', 'away', 'gone', 'effort', 'kinds', 'followed', 'redraw', 'fix', 'cleared', 'styles', 'worn', 'looks', 'folders', 'broken', 'moved', 'steps', 'size', 'letters', 'phone', 'writing', 'training', 'several', 'waiting', 'unfinished', 'resumed', 'addstop', 'trained', 'pick', 'import', 'backup', 'lying', 'live', 'trials', 'fingers', 'sharp', 'leaves', 'brief', 'quick', 'older', 'strokes', 'zoom', 'closer', 'tips', 'pose', 'talk', 'interrupt', 'tabs', 'reload'):
    setattr(PageTest, 'test_' + _name, lambda self, name=_name: self.flow(name))

setattr(PageTest, 'test_groupsize', lambda self: self.flow('groupsize'))
setattr(PageTest, 'test_called', lambda self: self.flow('called'))
setattr(PageTest, 'test_once', lambda self: self.flow('once'))
setattr(PageTest, 'test_filmkeeps', lambda self: self.flow('filmkeeps'))
setattr(PageTest, 'test_filmback', lambda self: self.flow('filmback'))
setattr(PageTest, 'test_filmlate', lambda self: self.flow('filmlate'))
setattr(PageTest, 'test_filmlines', lambda self: self.flow('filmlines'))
setattr(PageTest, 'test_filmcamera', lambda self: self.flow('filmcamera'))
setattr(PageTest, 'test_dummy', lambda self: self.flow('dummy'))
setattr(PageTest, 'test_allofthem', lambda self: self.flow('allofthem'))
setattr(PageTest, 'test_order', lambda self: self.flow('order'))
setattr(PageTest, 'test_nostyle', lambda self: self.flow('nostyle'))
setattr(PageTest, 'test_shelf', lambda self: self.flow('shelf'))

if __name__ == '__main__':
    unittest.main()
