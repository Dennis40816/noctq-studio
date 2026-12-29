"""Measure the look backwards of the automatic correction, setting 「反查」. No network is needed besides the engine.

    python tools/measure_look_back.py FOLDER                        draws the test pictures into an empty folder, and that is all
    python tools/measure_look_back.py FOLDER --engine http://127.0.0.1:PORT --model TAG            a model of Ollama
    python tools/measure_look_back.py FOLDER --engine http://127.0.0.1:PORT --model-file X.basalt --basalt-exe EXE

Every picture is corrected twice from the same description, without the step and with it. Printed per picture and in total:
the things of the truth list that no phrase names, the phrases that name a thing that is not in the picture, the questions to the model, and the seconds.

FOLDER holds the pictures and truth.json:
    {"a.png": {"there": ["球|ball"], "not_there": ["時鐘|clock"], "words": "the description to begin with"}}
Each thing is one entry, with its other names behind |. Whatever another picture of the list has and this one does not, counts as not there too.
Without "words", or with --fresh, the model writes the description first, and both runs begin with it.
The counting goes by the names alone. So read the descriptions that are printed below the numbers.

It takes the graphics card in the same line as the workbench, and waits for it. It reads no settings file of the workbench and writes only into a folder that is removed at the end.
"""
import argparse
import functools
import json
import os
import re
import shutil
import socket
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
TRUTH = 'truth.json'
SKY, GRASS, WALL, FLOOR, WOOD, LINE = (150, 200, 240), (110, 170, 90), (225, 215, 195), (170, 130, 95), (140, 95, 55), (40, 35, 35)
RED, YELLOW, ORANGE, BLUE, WHITE, GREY = (205, 45, 45), (240, 200, 50), (230, 135, 45), (60, 95, 185), (250, 250, 250), (130, 130, 135)


# ---------- the test pictures ----------
def room(draw):
    draw.rectangle((0, 0, 768, 540), WALL)
    draw.rectangle((0, 540, 768, 768), FLOOR)


def outside(draw):
    draw.rectangle((0, 0, 768, 540), SKY)
    draw.rectangle((0, 540, 768, 768), GRASS)


def table(draw):
    room(draw)
    draw.rectangle((440, 70, 700, 300), SKY, LINE, 10)  # a window
    draw.line((570, 70, 570, 300), LINE, 8)
    draw.line((440, 185, 700, 185), LINE, 8)
    draw.rectangle((90, 470, 690, 515), WOOD, LINE, 5)
    for x in (130, 620):
        draw.rectangle((x, 515, x + 30, 700), WOOD, LINE, 4)
    draw.ellipse((170, 330, 310, 470), RED, LINE, 5)
    draw.rectangle((430, 370, 530, 470), YELLOW, LINE, 5)
    draw.arc((505, 385, 575, 450), -90, 90, LINE, 12)


def umbrella(draw):
    outside(draw)
    draw.ellipse((60, 50, 190, 180), YELLOW)
    draw.rectangle((590, 360, 640, 600), WOOD)
    draw.ellipse((505, 170, 725, 410), (50, 120, 60))
    draw.ellipse((290, 260, 390, 360), (235, 190, 160), LINE, 4)  # a person
    draw.rectangle((290, 360, 390, 520), BLUE, LINE, 4)
    for x in (300, 345):
        draw.rectangle((x, 520, x + 35, 670), GREY, LINE, 4)
    draw.line((390, 390, 430, 420), (235, 190, 160), 24)
    draw.line((430, 190, 430, 430), LINE, 9)
    draw.pieslice((280, 90, 580, 310), 180, 360, RED, LINE, 5)


def house(draw):
    outside(draw)
    for x, y, r in ((150, 130, 60), (220, 110, 75), (290, 135, 55)):
        draw.ellipse((x - r, y - r, x + r, y + r), WHITE)
    draw.rectangle((90, 340, 390, 590), (235, 225, 200), LINE, 5)
    draw.polygon(((60, 345), (240, 190), (420, 345)), RED, LINE)
    draw.rectangle((210, 450, 280, 590), WOOD, LINE, 4)
    for x in (120, 310):
        draw.rectangle((x, 390, x + 55, 445), BLUE, LINE, 4)
    draw.rounded_rectangle((450, 530, 730, 620), 30, BLUE, LINE, 5)  # a car
    draw.rounded_rectangle((510, 470, 660, 540), 25, BLUE, LINE, 5)
    draw.rectangle((530, 485, 580, 525), SKY)
    draw.rectangle((595, 485, 645, 525), SKY)
    for x in (500, 640):
        draw.ellipse((x, 590, x + 70, 660), LINE)
        draw.ellipse((x + 22, 612, x + 48, 638), GREY)


def cat(draw):
    room(draw)
    draw.ellipse((150, 430, 370, 660), ORANGE, LINE, 5)  # a cat
    draw.ellipse((185, 300, 335, 450), ORANGE, LINE, 5)
    for points in (((195, 345), (200, 265), (260, 310)), ((260, 310), (320, 265), (325, 345))):
        draw.polygon(points, ORANGE, LINE)
    for x in (225, 275):
        draw.ellipse((x, 355, x + 22, 385), LINE)
    draw.arc((300, 470, 450, 640), -60, 120, ORANGE, 34)
    draw.line((650, 230, 650, 650), LINE, 10)  # a lamp
    draw.ellipse((600, 640, 700, 670), LINE)
    draw.polygon(((580, 250), (720, 250), (685, 140), (615, 140)), YELLOW, LINE)
    for y in (180, 300):  # a shelf with books
        draw.rectangle((60, y, 440, y + 18), WOOD, LINE, 3)
        for i, colour in enumerate((RED, BLUE, (60, 140, 90), YELLOW, GREY, RED, BLUE)):
            draw.rectangle((90 + i * 40, y - 90 + i % 3 * 8, 122 + i * 40, y), colour, LINE, 3)


SET = {  # Each description leaves out two things and names one or two that are not there.
    'table.png': (table, ['球|ball', '杯|cup|mug', '桌|table', '窗|window'], ['時鐘|掛鐘|clock', '貓|cat'],
                  '一張木桌靠著米色的牆，桌上放著一顆紅色的球，牆上掛著一個圓形時鐘，桌子旁邊趴著一隻灰色的貓'),
    'umbrella.png': (umbrella, ['人物|少年|少女|男孩|女孩|男子|女子|person|boy|girl|man|woman|figure', '傘|umbrella', '樹|tree', '太陽|sun'], ['背包|書包|backpack'],
                     '一位少年站在草地上，手裡撐著一把紅色雨傘，穿著藍色上衣，肩上背著黑色背包，天空是淺藍色'),
    'house.png': (house, ['房子|房屋|小屋|house', '門|door', '窗|window', '車|car', '雲|cloud'], ['盆栽|花盆|flowerpot|potted'],
                  '藍天下有一棟米色的房子，房子有紅色的屋頂和棕色的門，門口放著一盆綠色盆栽，前面是一片草地'),
    'cat.png': (cat, ['貓|cat', '燈|lamp', '書|book', '書架|層板|架子|shelf|shelves'], ['拖鞋|slipper'],
                '一隻橘色的貓坐在木地板上，右側有一盞黃色燈罩的立燈，地上放著一雙藍色拖鞋，牆面是米色'),
}


def make(folder):
    """Draw the test pictures and write their truth list."""
    folder.mkdir(parents=True, exist_ok=True)
    truth = {}
    for name, (draws, there, not_there, words) in SET.items():
        image = Image.new('RGB', (768, 768))
        draws(ImageDraw.Draw(image))
        image.save(folder / name)
        truth[name] = {'there': there, 'not_there': not_there, 'words': words}
    (folder / TRUTH).write_text(json.dumps(truth, ensure_ascii=False, indent=2), 'utf-8')


# ---------- the counting ----------
def named(thing, words):
    """Whether one of the names of this thing stands in these words. An English name has to be a word of its own."""
    return any(re.search(rf'\b{re.escape(name)}(?:e?s)?\b' if name.isascii() else re.escape(name), words, re.IGNORECASE) for name in thing.split('|') if name)


def counted(words, entry, truth):
    """(the things that are there and that no phrase names, the phrases that name a thing that is not there)."""
    there = entry['there']
    names = [name.casefold() for thing in there for name in thing.split('|')]
    others = [thing for other in truth.values() for thing in other['there'] if not any(a in b or b in a for a in thing.casefold().split('|') for b in names)]
    absent = dict.fromkeys([*entry.get('not_there', []), *others])
    phrases = [p.strip() for p in re.split(r'[，。；;,\n]|\.(?=\s|$)', words) if p.strip()]
    return [thing.split('|')[0] for thing in there if not named(thing, words)], [p for p in phrases if any(named(thing, p) for thing in absent)]


# ---------- the runs ----------
def free():
    with socket.socket() as one:
        one.bind(('127.0.0.1', 0))
        return one.getsockname()[1]


def settings_of(args, home):
    """A settings file of its own. Every address that is left out would be the one of the daily workbench, so each of them is named here, most of them with nothing behind."""
    basalt = bool(args.model_file)
    dead = [f'http://127.0.0.1:{free()}' for _ in range(3)]
    settings = {'environment': 'measure', 'data_dir': str(home / 'data'), 'comfy_dir': str(home / 'comfy'), 'board_port': free(), 'comfy_url': dead[0], 'other_ollama_url': '',
                'tailscale_exe': str(home / 'no-tailscale.exe'), 'ollama_autostart': False, 'ollama_url': dead[1] if basalt else args.engine, 'basalt_url': args.engine if basalt else dead[2],
                **({'basalt_exe': str(Path(args.basalt_exe).resolve()), 'basalt_models': {str(Path(args.model_file).resolve()): ''}} if basalt else {'vision_model': args.model}),
                **({'gpu_lease_dir': args.lease} if args.lease else {}), **({'gpu_admission_mib': args.admission} if args.admission is not None else {})}
    path = home / 'settings.json'
    path.write_text(json.dumps(settings), 'utf-8')
    return path


def measure(args, folder, truth, home):
    os.environ['NOCTQ_CONFIG'] = str(settings_of(args, home))  # Before the program is loaded, which reads it once.
    sys.path[:0] = [str(ROOT / 'app'), str(ROOT / 'tools')]
    import noctq_gpu
    import noctq_helper
    import noctq_training as training
    import train_style as tool
    noctq_helper.admit_gpu = functools.partial(noctq_gpu.admit_gpu, needed=False)  # ComfyUI has no part in this, and nothing listens on its port here.
    helper = 'basalt:' + Path(args.model_file).stem if args.model_file else 'ollama'
    calls, ask = [0], tool.ask

    async def counting(*of, **more):
        calls[0] += 1
        return await ask(*of, **more)
    tool.ask, tool.say = counting, lambda *words: print(*words, file=sys.stderr, flush=True)

    def styled(name, on):
        """A training of its own for one of the two ways, with all the pictures."""
        style = training.HOME / name
        style.mkdir(parents=True)
        for file in truth:
            shutil.copy2(folder / file, style / file)
        training.change(style, {'描述模型': helper, '檢查模型': helper, '描述長度': args.length, '描述方向': args.wish, '自動修正': True, '反查': on, '寫幾份': 1, '去背': False})
        if args.length == 'rich':
            tool.checklist(style, tool.checker(training.settings(style)))  # Once for all pictures, and the same for both ways. It is not counted.
        return style

    ways = {'不反查': styled('without', False), '反查': styled('with', True)}
    total = {way: [0, 0, 0, 0.] for way in ('開始', *ways)}
    try:
        for file, entry in truth.items():
            words = None if args.fresh else entry.get('words')
            if not words:
                chosen, lines = training.settings(ways['不反查']), []
                words = tool.formed(tool.described(tool.shown(ways['不反查'] / file), chosen, lines=lines), lines, chosen)
            missing, wrong = counted(words, entry, truth)
            total['開始'][0] += len(missing)
            total['開始'][1] += len(wrong)
            print(f'\n{file}\n  開始    漏掉 {len(missing)}　沒有的東西 {len(wrong)} 句\n    {words}', flush=True)
            for way, style in ways.items():
                training.put((style / file).with_suffix('.txt'), words)
                calls[0], began = 0, time.monotonic()
                tool.correct(style / file)
                took, now = time.monotonic() - began, training.words_of(style / file)
                missing, wrong = counted(now, entry, truth)
                total[way] = [a + b for a, b in zip(total[way], (len(missing), len(wrong), calls[0], took))]
                print(f'  {way}　漏掉 {len(missing)}（{"、".join(missing) or "無"}）　沒有的東西 {len(wrong)} 句（{"；".join(wrong) or "無"}）　模型呼叫 {calls[0]}　{took:.1f} 秒\n    {now}', flush=True)
    finally:
        tool.LEASE.cool()
        if args.model_file:
            import noctq_basalt
            noctq_basalt.end()
    print(f'\n合計 {len(truth)} 張\n  開始    漏掉 {total["開始"][0]}　沒有的東西 {total["開始"][1]} 句')
    for way in ways:
        missing, wrong, asked, took = total[way]
        print(f'  {way}　漏掉 {missing}　沒有的東西 {wrong} 句　模型呼叫 {asked}　{took:.1f} 秒')


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--engine', help='http://127.0.0.1:PORT of Ollama, or the port that Basalt is started on')
    parser.add_argument('--model', help='the tag of a model of Ollama')
    parser.add_argument('--model-file', help='a .basalt file')
    parser.add_argument('--basalt-exe')
    parser.add_argument('--fresh', action='store_true', help='the model writes the descriptions to begin with')
    parser.add_argument('--length', choices=('usual', 'rich'), default='rich')
    parser.add_argument('--wish', default='', help='描述方向')
    parser.add_argument('--lease', help='folder of the line for the graphics card. Without it, the one of this computer')
    parser.add_argument('--admission', type=int, help='gpu_admission_mib. 0 looks at no memory')
    args = parser.parse_args(argv)
    folder = args.folder.resolve()
    if not (folder / TRUTH).is_file():
        if folder.is_dir() and any(folder.iterdir()):
            raise SystemExit(f'{folder} 裡沒有 {TRUTH}。空的資料夾會畫入測試圖。')
        make(folder)
        print(f'測試圖和 {TRUTH} 已經放進 {folder}')
    if not args.engine:
        return
    if bool(args.model) == bool(args.model_file) or bool(args.model_file) != bool(args.basalt_exe):
        raise SystemExit('用 --model（Ollama），或同時給 --model-file 和 --basalt-exe（Basalt）。')
    if args.model:  # Without this a wrong address would be waited for, for hours.
        try:
            urllib.request.build_opener(urllib.request.ProxyHandler({})).open(args.engine.rstrip('/') + '/api/version', timeout=5).close()
        except OSError as exc:
            raise SystemExit(f'{args.engine} 沒有回應：{exc}') from None
    truth = json.loads((folder / TRUTH).read_text('utf-8-sig'))
    with tempfile.TemporaryDirectory(prefix='noctq-measure-', ignore_cleanup_errors=True) as home:
        measure(args, folder, truth, Path(home))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(sys.argv[1:])
