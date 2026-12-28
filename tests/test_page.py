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

from PIL import Image, ImageDraw, ImageFont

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
            if name in ('gaps', 'came', 'came2', 'titles', 'titles2', 'proposed', 'proposed2', 'enlarged', 'badges', 'room', 'gone', 'interrupt', 'reload', 'signs', 'reach2', 'reach3', 'diagnose', 'advised', 'diagnose2', 'diagnose3', 'full', 'keyboard', 'leftTalk', 'leftSigns', 'cleared', 'styleform'):
                more = {'ollama': True, 'helper_clip': ''}
            if name in ('film', 'filmkeeps', 'filmback', 'filmlate', 'filmlines', 'filmcamera', 'dummy', 'backup', 'allofthem'):
                more = {'video_models': {'unet': 'h3', 'clip': 'reader', 'clip_free': 'free', 'vae': 'pictures', 'sound': 'sound', 'lora': 'fast', 'grow': 'grow'}}
                if name in ('filmkeeps', 'filmback', 'filmlate', 'filmlines', 'filmcamera', 'dummy'):
                    more['video_dir'] = 'video-models'
            if name.startswith('paper'):
                more = {'basalt': True}
            if name in ('settings', 'models', 'effort', 'bring', 'endings', 'places', 'asked'):
                more = {'ollama': True, 'basalt': True}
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
                if name == 'beside':
                    moving_pictures(env.folder)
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


for _name in (*PageTest.TWO, 'paperstates', 'paperbeside', 'paperversions', 'papersets', 'paperplace', 'paperaway', 'paperkept', 'papersent', 'papergone', 'papersays', 'paperbroke', 'paperturned', 'paperstays', 'paperbase', 'paperwide', 'styleform', 'leaveout', 'advised', 'choosing', 'film', 'leftTalk', 'leftStyle', 'leftPage', 'leftSigns', 'gaps', 'came', 'came2', 'recent', 'titles', 'titles2', 'enlarged', 'badges', 'room', 'sampling', 'chart', 'sheet', 'combos', 'proposed', 'proposed2', 'each', 'atonce', 'home', 'places', 'stacks', 'ways', 'signs', 'wall', 'endings', 'whole', 'wholesmall', 'wholeturned', 'number', 'outdated', 'column', 'four', 'four2', 'create', 'way', 'reach', 'reach2', 'reach3', 'reach4', 'first', 'line', 'island', 'card', 'stop', 'edit', 'base', 'chain', 'ownwords', 'homes', 'says', 'keep', 'thumb', 'keyboard', 'look', 'desk', 'midway', 'mended', 'loop', 'swipe', 'region', 'pair', 'batch', 'versions', 'groups', 'spread', 'library', 'trash', 'folders2', 'shelves', 'returned', 'beside', 'dialogs', 'windows', 'words', 'reading', 'bring', 'diagnose', 'diagnose2', 'diagnose3', 'full', 'settings', 'models', 'connect', 'away', 'gone', 'effort', 'kinds', 'followed', 'redraw', 'fix', 'cleared', 'styles', 'worn', 'looks', 'folders', 'broken', 'moved', 'steps', 'size', 'letters', 'phone', 'writing', 'training', 'several', 'asked', 'waiting', 'unfinished', 'resumed', 'addstop', 'trained', 'pick', 'import', 'backup', 'lying', 'live', 'trials', 'fingers', 'sharp', 'leaves', 'brief', 'quick', 'older', 'strokes', 'zoom', 'closer', 'tips', 'pose', 'talk', 'interrupt', 'tabs', 'reload'):
    setattr(PageTest, 'test_' + _name, lambda self, name=_name: self.flow(name))

setattr(PageTest, 'test_filmkeeps', lambda self: self.flow('filmkeeps'))
setattr(PageTest, 'test_filmback', lambda self: self.flow('filmback'))
setattr(PageTest, 'test_filmlate', lambda self: self.flow('filmlate'))
setattr(PageTest, 'test_filmlines', lambda self: self.flow('filmlines'))
setattr(PageTest, 'test_filmcamera', lambda self: self.flow('filmcamera'))
setattr(PageTest, 'test_dummy', lambda self: self.flow('dummy'))
setattr(PageTest, 'test_allofthem', lambda self: self.flow('allofthem'))

if __name__ == '__main__':
    unittest.main()
