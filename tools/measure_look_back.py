"""Measure the look backwards at the pictures, setting 「反查」. No network is needed besides the engine.

    python tools/measure_look_back.py FOLDER                        draws the four test pictures into an empty folder. With results there it only counts them again
    python tools/measure_look_back.py FOLDER --engine http://127.0.0.1:PORT --model TAG            a model of Ollama
    python tools/measure_look_back.py FOLDER --engine http://127.0.0.1:PORT --model-file X.basalt --basalt-exe EXE

It goes the way of a training: several drafts become one (--copies, 3). They are written once, and the same drafts are merged without the step and with it.
A question that both ways ask word for word goes to the model once, and both get that answer. So what differs comes from the step.
With --copies 1 one description is corrected instead, the one of truth.json ("words"), or one that the model writes.

FOLDER holds the pictures and truth.json:
    {"a.png": {"there": ["球|ball", "紅&杯"], "not_there": ["時鐘|clock"], "words": "the description to begin with"}}
Each thing is one entry, with its other names behind |. A name with & needs all of its parts in one phrase. Whatever another picture of the list has and this one does not,
counts as not there too, unless the entry says "others_absent": false. A person who labels generated pictures writes that, see tools/draw_look_back_pictures.py.
With --unlabelled every picture of the folder is measured, also without truth.json. Label afterwards, and run it again without --engine to count.

--out, by default FOLDER/result, gets results.json after every picture and summary.md in Traditional Chinese for the person. A run that was ended goes on behind the last
finished picture. A picture is done again when the model, the settings, the picture or the code of the descriptions changed.

A picture does not count, and no verdict comes from it, when the two ways did not run as they should: one of them did not merge, a question got no answer, the engine told no
probabilities (then nothing is ever pointed at), or the step asked nothing. summary.md says which. The next run does such a picture once more, and before a finished picture
is done again the result files are copied to a name with the time. The run ends with 1 when a picture is not measured.

The counting goes by the names alone. So read the descriptions in summary.md too. Seconds are those of the model's answers. An answer that was used twice counts in both.
It takes the graphics card in the same line as the workbench, and waits for it. It reads no settings file of the workbench.
"""
import argparse
import collections
import contextlib
import functools
import hashlib
import itertools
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
TRUTH, RESULTS, SUMMARY = 'truth.json', 'results.json', 'summary.md'
PICTURE_TYPES = {'.png', '.jpg', '.jpeg', '.webp'}
WAYS = ('off', 'on')
NAMES = {'off': '不反查', 'on': '反查'}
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
def pieces(words):
    return [p.strip() for p in re.split(r'[，。；;,\n]|\.(?=\s|$)', words) if p.strip()]


JOINS = re.compile(r'(和|與|及|跟|、|\band\b)')  # What may hold two things in one phrase.
# What says which one of several it is: a colour, a side, a number. (How a part of a name is one, and how a piece of a phrase holds one.)
ATTRIBUTES = [(re.compile(part, re.IGNORECASE), re.compile(held, re.IGNORECASE)) for part, held in (
    (r'[紅黃藍綠紫白黑灰米棕橙橘粉褐]|red|yellow|blue|green|purple|white|black|gr[ae]y|beige|brown|orange|pink',
     r'[紅黃藍綠紫白黑灰米棕橙橘粉褐]|\b(?:red|yellow|blue|green|purple|white|black|gr[ae]y|beige|brown|orange|pink)\b'),
    (r'[左右]|left|right', r'[左右]|\b(?:left|right)\b'),
    (r'[一兩二三四五六七八九十\d]|one|two|three|four|five|six', r'[一兩二三四五六七八九十\d](?=[顆支個隻本把條張件枝根])|\b(?:one|two|three|four|five|six)\b'))]
NOT_A_LOOK = re.compile('看(?:起來|不[到見清出]|得[到見出清]|上去)')  # 看不到右手 tells of no eyes that look right.
HIDDEN = re.compile('[^和與及、]*被[^和與及、]{0,8}[擋遮].*|(?:擋住|遮住|遮擋住?|看不[到見]|沒有)[^和與及、]{0,6}')  # 桌子擋住他的腿 does not say that legs can be seen.


def one_thing_each(phrase, held):
    """The phrase in parts that each tell of one thing: it is parted at 和 and the like when both sides say which one, as in 紅色的杯子和藍色的盤子."""
    first, *rest = JOINS.split(phrase)
    parts = [first]
    for join, bit in zip(rest[::2], rest[1::2]):
        if held.search(parts[-1]) and held.search(bit):
            parts.append(bit)
        else:
            parts[-1] += join + bit
    return parts


def naming(thing, words, rivals=(), absent=False):
    """The phrases of these words that hold one of the names of this thing. An English name has to be a word of its own.
    A name with & needs all of its parts in the same phrase: 紅&杯 is a red cup, and not a red table with a cup on it, and not a blue cup beside a red plate.
    rivals: the other things of the list. A name inside a longer one of theirs does not count there: 書架 is no 書.
    absent: the thing should not be there, so a phrase that says that it is hidden does not claim it."""
    there = lambda part, piece: re.search(rf'\b{re.escape(part)}(?:e?s)?\b' if part.isascii() else re.escape(part), piece, re.IGNORECASE)
    names = [name for name in thing.split('|') if name]
    longer = [other for rival in rivals for other in rival.split('|') if '&' not in other and not other.isascii() and other not in names]

    def holds(name, phrase):
        parts, pieces_of = name.split('&'), [NOT_A_LOOK.sub(' ', phrase)]
        if len(parts) == 1:
            for other in longer:
                if name != other and name in other:
                    pieces_of = [piece.replace(other, ' ') for piece in pieces_of]
            if absent:
                pieces_of = [HIDDEN.sub(' ', piece) for piece in pieces_of]
        else:
            for part, held in ATTRIBUTES:
                if any(part.fullmatch(p) for p in parts):
                    pieces_of = [one for piece in pieces_of for one in one_thing_each(piece, held)]
        return any(all(there(part, piece) for part in parts) for piece in pieces_of)
    return [phrase for phrase in pieces(words) if any(holds(name, phrase) for name in names)]


def named(thing, words, rivals=()):
    return bool(naming(thing, words, rivals))


def counted(words, entry, truth):
    """(the things that are there and that no phrase names, the phrases that name a thing that is not there)."""
    there = entry.get('there', [])
    names = [name.casefold() for thing in there for name in thing.split('|')]
    others = [thing for other in truth.values() for thing in other.get('there', []) if not any(a in b or b in a for a in thing.casefold().split('|') for b in names)]
    absent = dict.fromkeys([*entry.get('not_there', []), *(others if entry.get('others_absent', True) else ())])
    rivals = [*there, *absent]
    claimed = {phrase for thing in absent for phrase in naming(thing, words, rivals, absent=True)}
    return [thing.split('|')[0] for thing in there if not named(thing, words, rivals)], [p for p in pieces(words) if p in claimed]


def labelled(entry):
    return bool(entry.get('there') or entry.get('not_there'))


def faults(ways):
    """Why the two ways of this picture cannot be compared, in words for the person. Nothing when they ran as they should."""
    why = []
    if any(ways[way].get('whole') is False for way in WAYS):
        why.append('有一邊沒有合成成功，走的是單份修正')
    if silent := [kind for way in WAYS for kind in ways[way].get('unanswered', [])]:
        why.append(f'{len(silent)} 個問題沒有回答（{"、".join(dict.fromkeys(silent))}）')
    if any(ways[way].get('plain') for way in WAYS):
        why.append('引擎沒有給機率，反查的指認不會跑')
    if ways['on'].get('unread'):
        why.append('指認的回答讀不出來')
    if 'asked' in ways['on'] and not any(ways['on']['asked'].get(kind) for kind in STEP):
        why.append('反查一個問題都沒有問')
    return why


def compared(entry, truth, ways):
    """What the two ways of one picture differ in. The counts only when a person labelled it."""
    words = {way: ways[way]['words'] for way in WAYS}
    said = {way: pieces(words[way]) for way in WAYS}
    found = {'only_off': [p for p in said['off'] if p not in said['on']], 'only_on': [p for p in said['on'] if p not in said['off']], 'why': faults(ways),
             'asked': ways['on'].get('asked', {}), **{key: {way: ways[way][key] for way in WAYS} for key in ('questions', 'seconds')}}
    if labelled(entry):
        counts = {way: counted(words[way], entry, truth) for way in WAYS}
        rivals = [*entry.get('there', []), *entry.get('not_there', [])]
        lost = {thing.split('|')[0]: naming(thing, words['off'], rivals) for thing in entry.get('there', []) if named(thing, words['off'], rivals) and not named(thing, words['on'], rivals)}
        found |= {'missing': {way: counts[way][0] for way in WAYS}, 'made_up': {way: counts[way][1] for way in WAYS}, 'lost': [*lost], 'lost_said': lost}
    return found


def totals(rows):
    """rows: [compared()]. Only over those that ran as they should, and the counts only over the labelled ones of them."""
    sound = [row for row in rows if not row['why']]
    known = [row for row in sound if 'lost' in row]
    both = lambda key, some, count: {way: round(sum(count(row[key][way]) for row in some), 1) for way in WAYS}
    return {'pictures': len(rows), 'unsound': len(rows) - len(sound), 'labelled': len(known), 'questions': both('questions', sound, int), 'seconds': both('seconds', sound, float),
            'asked': {kind: sum(row['asked'].get(kind, 0) for row in sound) for kind in STEP},
            **({'missing': both('missing', known, len), 'made_up': both('made_up', known, len), 'lost': sum(len(row['lost']) for row in known)} if known else {})}


# ---------- what a person reads ----------
def summary(folder, truth, results):
    """(the text in Traditional Chinese, {file: compared()}, totals())."""
    done = {file: row for file, row in results.get('pictures', {}).items() if 'ways' in row}
    rows = {file: compared(truth.get(file, {'there': []}), truth, row['ways']) for file, row in done.items()}
    total = totals([*rows.values()])
    waiting = [file for file in [*truth, *(f for f in results.get('pictures', {}) if f not in truth)] if file not in done]
    lines = ['# 反查量測結果', '']
    if not rows:
        lines += ['**還沒有一張圖做完。**']
    elif total['unsound'] == len(rows):
        lines += [f'**不能下結論：做完的 {len(rows)} 張，兩邊都沒有照規矩跑完。**', '', *(f'- {file}：{"；".join(row["why"])}。' for file, row in rows.items())]
    elif not any('lost' in row for row in rows.values()):
        lines += ['**還沒有標註，所以沒有漏掉和寫錯的數字。**', '', f'打開 `{folder / "label.html"}` 標好，存成同一個資料夾的 `{TRUTH}`。再跑 `python tools/measure_look_back.py "{folder}"`，不用顯示卡。']
    elif not total['labelled']:
        lines += ['**不能下結論：有標註的圖都沒有照規矩跑完。**']
    else:
        aside = f'（另有 {total["unsound"]} 張不算）' if total['unsound'] else ''
        lines += [f'**反查開了以後，{"弄丟了 " + str(total["lost"]) + " 樣真的東西" if total["lost"] else "沒有弄丟清單上真的東西"}{aside}。**', '',
                  f'- 漏掉的東西：不反查 {total["missing"]["off"]}，反查 {total["missing"]["on"]}。',
                  f'- 寫了圖裡沒有的東西：不反查 {total["made_up"]["off"]} 句，反查 {total["made_up"]["on"]} 句。']
    if total['unsound'] and total['unsound'] < len(rows):
        lines += [f'- **另有 {total["unsound"]} 張沒有算進數字**：' + '；'.join(f'{file}（{"；".join(row["why"])}）' for file, row in rows.items() if row['why']) + '。']
    if total['unsound'] < len(rows):
        lines += [f'- 反查實際問了：回頭看 {total["asked"]["回頭看"]} 次、找名稱 {total["asked"]["找名稱"]} 次、指認 {total["asked"]["指認"]} 次。']
        lines += [f'- **{kind}一次都沒有跑，上面的結果看不出它的好壞。**' for kind in ('回頭看', '指認') if not total['asked'][kind]]
    if rows:
        drafting = [done[file].get('drafting', {}) for file in rows]
        if total['unsound'] < len(rows):
            lines += [f'- 問模型的次數：不反查 {total["questions"]["off"]}，反查 {total["questions"]["on"]}。',
                      f'- 模型回答的秒數：不反查 {total["seconds"]["off"]}，反查 {total["seconds"]["on"]}。']
        lines += [f'- 做完 {total["pictures"]} 張，算進數字而且有標註的 {total["labelled"]} 張。',
                  f'- 兩邊用同一批初稿（{results.get("copies")} 份）。寫初稿另外問 {sum(d.get("questions", 0) for d in drafting)} 次、{sum(d.get("seconds", 0) for d in drafting):.1f} 秒。']
    if waiting:
        lines += [f'- 還沒做完：{"、".join(waiting)}。' + ''.join(f'\n- {file} 沒有做成：{results["pictures"][file]["error"]}' for file in waiting if results.get('pictures', {}).get(file, {}).get('error'))]
    if rows:
        lines += ['', '| 圖 | 漏掉 | 沒有的東西 | 弄丟 | 問模型 | 秒 |', '|---|---|---|---|---|---|']
        for file, row in rows.items():
            arrow = lambda key, count=lambda x: x: f'{count(row[key]["off"])} → {count(row[key]["on"])}' if key in row else '未標'
            lines.append(f'| {file}{"（不算）" if row["why"] else ""} | {arrow("missing", len)} | {arrow("made_up", len)} | {len(row["lost"]) if "lost" in row else "未標"} | {arrow("questions")} | {arrow("seconds")} |')
        lines += ['', '箭頭左邊是不反查，右邊是反查。數字只比對 truth.json 寫的名稱，請也看下面的句子。']
    listed, comma = lambda some: '；'.join(some) or '無', '、'
    for file, row in rows.items():
        on = done[file]['ways']['on']
        lines += ['', f'## {file}', '']
        drafts = (done[file].get('drafting', {}).get('drafts') or {}).get('words', [])
        if 1 < len(drafts) < (results.get('copies') or 0):
            lines.append(f'- 初稿只寫成 {len(drafts)} 份。')
        if 'lost' in row:
            lost = [f'{thing}（原本寫：{comma.join(phrases)}）' for thing, phrases in row['lost_said'].items()]
            lines += [f'- 弄丟的真東西：{listed(lost)}', f'- 漏掉：不反查 {listed(row["missing"]["off"])}｜反查 {listed(row["missing"]["on"])}',
                      f'- 沒有的東西：不反查 {listed(row["made_up"]["off"])}｜反查 {listed(row["made_up"]["on"])}']
        lines += [f'- 反查指認不出的句子：{listed(f"{p}（{comma.join(names)}）" for p, names in on.get("unfound", {}).items())}',
                  f'- 反查從圖裡提出的漏寫（還要核對通過才加）：{listed(on.get("overlooked", []))}',
                  f'- 只有不反查寫了的句子：{listed(row["only_off"])}',
                  f'- 只有反查寫了的句子：{listed(row["only_on"])}']
        if row['why']:
            lines.append(f'- **這張不算**：{"；".join(row["why"])}。')
        lines += [''] + [f'{NAMES[way]}：{done[file]["ways"][way]["words"]}\n' for way in WAYS]
    return '\n'.join(lines).rstrip() + '\n', rows, total


def loaded(out):
    try:
        return json.loads((out / RESULTS).read_text('utf-8'))
    except FileNotFoundError:
        return {'pictures': {}}


def written(path, text):
    """In one piece, because the run may be ended at any moment for whoever wants the card."""
    part = path.with_name(path.name + '.part')
    part.write_text(text, 'utf-8')
    os.replace(part, path)


def keep(folder, truth, out, results):
    """Write both result files. Gives back the text for the person."""
    out.mkdir(parents=True, exist_ok=True)
    text, rows, total = summary(folder, truth, results)
    written(out / RESULTS, json.dumps({**results, 'counts': {'pictures': rows, 'total': total}}, ensure_ascii=False, indent=1))
    written(out / SUMMARY, text)
    return text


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
                **({'basalt_exe': str(Path(args.basalt_exe).resolve()), 'basalt_options': json.loads(args.basalt_options),
                    'basalt_models': {str(Path(args.model_file).resolve()): {'name': '', 'options': json.loads(args.model_options)}}} if basalt else {'vision_model': args.model}),
                **({'gpu_lease_dir': args.lease} if args.lease else {}), **({'gpu_admission_mib': args.admission} if args.admission is not None else {})}
    path = home / 'settings.json'
    path.write_text(json.dumps(settings), 'utf-8')
    return path


@contextlib.contextmanager
def replaced(module, **new):
    old = {name: getattr(module, name) for name in new}
    try:
        for name, value in new.items():
            setattr(module, name, value)
        yield
    finally:
        for name, value in old.items():
            setattr(module, name, value)


KINDS = {'JUDGE': '比對', 'INSTEAD': '改寫', 'SIGHT': '回頭看', 'LOST': '漏寫核對', 'NOUNS': '找名稱', 'LOCATE': '指認'}  # The names of train_style and of the person.
STEP = '回頭看', '找名稱', '指認'  # Only 反查 asks these.


class Asking:
    """Stands in for tool.ask. It counts the questions and the seconds of one way, and a question that the other way asked word for word gets the same answer.
    The seed is no part of it: another try takes one by chance, and then the two ways would differ by chance."""
    def __init__(self, ask):
        self.ask, self.known = ask, {}
        self.begin()

    def begin(self):
        self.count, self.seconds, self.seen = 0, 0., collections.Counter()

    async def __call__(self, system, request, png=None, **how):
        key = system, request, hashlib.sha256(png).hexdigest() if png else '', repr(sorted((name, value) for name, value in how.items() if name != 'seed'))
        nth, known = self.seen[key], self.known.setdefault(key, [])
        self.count += 1
        if nth >= len(known):
            began = time.monotonic()
            answer = await self.ask(system, request, png=png, **how)
            known.append((answer, time.monotonic() - began))
        self.seen[key] += 1  # Only now: what found the card taken is asked again in the same words.
        answer, took = known[nth]
        self.seconds += took
        return answer


def styled(training, name, folder, files, chosen):
    """A training of its own, with all the pictures."""
    style = training.HOME / name
    shutil.rmtree(style, ignore_errors=True)
    style.mkdir(parents=True)
    for file in files:
        shutil.copy2(folder / file, style / file)
    training.change(style, chosen)
    return style


def one_way(tool, training, style, file, words, drafts, asking):
    """Merge the drafts, or correct the one description when there are none, and tell what became of it and what the look backwards did."""
    path, got = style / file, {'facts': [], 'unfound': {}, 'overlooked': [], 'asked': {}, 'unanswered': [], 'plain': 0, 'unread': 0}
    corrected, unfound, overlooked, answered = tool.corrected, tool.unfound, tool.overlooked, tool.answered

    def asked(system, picture, chosen, *more, **how):
        """One question of this way, taken where it still has the words of train_style, before it is put into the language of the person. The step only adds or takes away, so without an answer the work goes on and nobody sees it. Here it is noted."""
        kind = next((KINDS[name] for name in KINDS if system.startswith(getattr(tool, name))), '其他')
        got['asked'][kind] = got['asked'].get(kind, 0) + 1
        try:
            answer = answered(system, picture, chosen, *more, **how)
        except (tool.GpuAdmissionError, tool.LeaseBusy):
            raise
        except (RuntimeError, OSError):
            got['unanswered'].append(kind)
            raise
        if how.get('odds') and re.search('[對对錯错]', answer) and not re.search(r'[01]\.\d\d', answer):
            got['plain'] += 1
        if kind == '指認':
            try:
                json.loads(answer)
            except ValueError:
                got['unread'] += 1
        return answer

    def facts(*of, **more):
        done = corrected(*of, **more)
        got['facts'] = done[0]
        return done

    def not_found(*of, **more):
        found = unfound(*of, **more)
        got['unfound'] |= found
        return found

    def seen(*of, **more):
        found = overlooked(*of, **more)
        got['overlooked'] += found
        return found
    training.put(path.with_suffix('.txt'), words)
    asking.begin()
    with replaced(tool, corrected=facts, unfound=not_found, overlooked=seen, answered=asked):
        if drafts:
            training.keep_drafts(path, drafts)
            tool.merge(path)
        else:
            tool.correct(path)
    whole = {'whole': bool(training.noted(style / training.MERGED).get(file, {}).get('whole'))} if drafts else {}
    return {'words': training.words_of(path), 'questions': asking.count, 'seconds': round(asking.seconds, 1), **whole, **got}


def signature(args, folder, file, words):
    """What a finished picture depends on."""
    code = [(ROOT / name).read_bytes() for name in ('tools/train_style.py', 'app/noctq_harness.py', 'app/noctq_english.py')]
    said = [args.model or Path(args.model_file or '').name, args.copies, args.length, args.wish, words]
    return hashlib.sha256(b'\0'.join([json.dumps(said, ensure_ascii=False).encode(), (folder / file).read_bytes(), *code])).hexdigest()


def set_aside(out):
    """A copy of the result files as they are, under a name with the time."""
    stamp = time.strftime('%Y%m%d-%H%M%S')
    for name in (RESULTS, SUMMARY):
        if (out / name).is_file():
            stem, ending = name.split('.')
            target = next(path for n in itertools.count() if not (path := out / f'{stem}-{stamp}{f"-{n}" if n else ""}.{ending}').exists())
            shutil.copy2(out / name, target)


def runs(tool, training, args, folder, truth, out, helper):
    """Every picture of the truth list, both ways. What is finished stands in results.json and is not done again."""
    results = loaded(out)
    results.update(copies=args.copies, length=args.length, wish=args.wish, model=args.model or Path(args.model_file or '').stem)
    results.pop('counts', None)
    chosen = {'描述模型': helper, '檢查模型': helper, '描述長度': args.length, '描述方向': args.wish, '自動修正': True, '反查': False, '寫幾份': args.copies, '去背': False}
    styles = {name: styled(training, name, folder, truth, {**chosen, '反查': name == 'on'}) for name in ('drafts', *WAYS)}
    asking, points, kept_aside = Asking(tool.ask), '', False
    with replaced(tool, ask=asking):
        for file, entry in truth.items():
            words = None if args.copies > 1 or args.fresh else entry.get('words')  # Drafts are always written by the model.
            key = signature(args, folder, file, words)
            row = results['pictures'].get(file)
            same = bool(row) and row.get('key') == key
            again = same and 'ways' in row and bool(faults(row['ways'])) and row.get('tries', 1) < 2  # Once more, and not for ever.
            if row and 'ways' in row and (again or not same) and not kept_aside:
                set_aside(out)
                kept_aside = True
            if not same:
                row = results['pictures'][file] = {'key': key}
            if 'ways' in row and not again:
                print(f'{file}　之前做完了，不再做', flush=True)
                continue
            if again:
                del row['ways']
                row['tries'] = row.get('tries', 1) + 1
            row.pop('error', None)
            try:
                if args.length == 'rich' and not points:  # Once for all pictures, and the same for both ways. It is not counted.
                    points = results.get('points') if results.get('points_for') == [results['model'], args.wish] else ''
                    points = points or '，'.join(tool.checklist(styles['drafts'], tool.checker(training.settings(styles['drafts']))))
                    results.update(points=points, points_for=[results['model'], args.wish])
                    for way in WAYS:
                        training.keep_points(styles[way], training.settings(styles[way]), points)
                if 'drafting' not in row:  # Written once, and kept, also when the run is ended during the merge.
                    asking.known.clear()
                    asking.begin()
                    path, drafts = styles['drafts'] / file, None
                    if args.copies > 1:
                        words = tool.drafted(path, tool.shown(path), {**training.settings(styles['drafts']), '這張的提示': ''}, '', '')
                        drafts = training.drafts(path)
                        if len(written_ones := drafts.get('words', [])) < 2:  # One draft is not merged, so this would measure another way.
                            raise RuntimeError(f'只寫成 {len(written_ones)} 份初稿，走不到合成')
                    elif not words:
                        settings, lines = training.settings(styles['drafts']), []
                        words = tool.formed(tool.described(tool.shown(path), settings, lines=lines), lines, settings)
                    row['drafting'] = {'start': words, 'drafts': drafts, 'questions': asking.count, 'seconds': round(asking.seconds, 1)}
                    keep(folder, truth, out, results)
                asking.known.clear()
                start, drafts = row['drafting']['start'], row['drafting']['drafts']
                ways = {way: one_way(tool, training, styles[way], file, start, drafts, asking) for way in WAYS}
            except (tool.GpuAdmissionError, tool.LeaseBusy):
                raise
            except Exception as exc:  # One picture must not end the others, whatever it is. The next run tries it again.
                row['error'] = f'{type(exc).__name__}: {exc}'
                print(f'{file}　沒有做成：{row["error"]}', flush=True)
                keep(folder, truth, out, results)
                continue
            row['ways'] = ways
            keep(folder, truth, out, results)
            seen = compared(entry, truth, ways)
            print(f'\n{file}', flush=True)
            for way in WAYS:
                counts = f'漏掉 {len(seen["missing"][way])}　沒有的東西 {len(seen["made_up"][way])} 句　' if 'missing' in seen else ''
                print(f'  {NAMES[way]}　{counts}模型呼叫 {ways[way]["questions"]}　{ways[way]["seconds"]} 秒\n    {ways[way]["words"]}', flush=True)
            if seen['why']:
                print(f'  這張不算：{"；".join(seen["why"])}', flush=True)
            if seen.get('lost'):
                print(f'  反查弄丟的：{"、".join(seen["lost"])}', flush=True)
    return keep(folder, truth, out, results)


def measure(args, folder, truth, out, home):
    os.environ['NOCTQ_CONFIG'] = str(settings_of(args, home))  # Before the program is loaded, which reads it once.
    sys.path[:0] = [str(ROOT / 'app'), str(ROOT / 'tools')]
    import noctq_gpu
    import noctq_helper
    import noctq_training as training
    import train_style as tool
    noctq_helper.admit_gpu = functools.partial(noctq_gpu.admit_gpu, needed=False)  # ComfyUI has no part in this, and nothing listens on its port here.
    tool.say = lambda *words: print(*words, file=sys.stderr, flush=True)
    helper = 'basalt:' + Path(args.model_file).stem if args.model_file else 'ollama'
    try:
        return runs(tool, training, args, folder, truth, out, helper)
    finally:
        tool.LEASE.cool()
        if args.model_file:
            import noctq_basalt
            noctq_basalt.end()


def arguments(argv):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--engine', help='http://127.0.0.1:PORT of Ollama, or the port that Basalt is started on')
    parser.add_argument('--model', help='the tag of a model of Ollama')
    parser.add_argument('--model-file', help='a .basalt file')
    parser.add_argument('--basalt-exe')
    parser.add_argument('--basalt-options', default='{}', help='JSON, as basalt_options in the settings of a workbench')
    parser.add_argument('--model-options', default='{}', help='JSON, the options of this model alone')
    parser.add_argument('--copies', type=int, default=3, help='寫幾份. 1 corrects one description instead of merging')
    parser.add_argument('--out', type=Path, help='folder of the results, by default FOLDER/result')
    parser.add_argument('--unlabelled', action='store_true', help='every picture of the folder, also without truth.json')
    parser.add_argument('--fresh', action='store_true', help='with --copies 1: the model writes the descriptions to begin with')
    parser.add_argument('--length', choices=('usual', 'rich'), default='rich')
    parser.add_argument('--wish', default='', help='描述方向')
    parser.add_argument('--lease', help='folder of the line for the graphics card. Without it, the one of this computer')
    parser.add_argument('--admission', type=int, help='gpu_admission_mib. 0 looks at no memory')
    args = parser.parse_args(argv)
    if args.copies < 1:
        parser.error('--copies is 1 or more')
    return args


def main(argv):
    args = arguments(argv)
    folder = args.folder.resolve()
    out = (args.out or folder / 'result').resolve()
    before = loaded(out)
    if not (folder / TRUTH).is_file() and not args.unlabelled and not before['pictures']:
        if folder.is_dir() and any(folder.iterdir()):
            raise SystemExit(f'{folder} 裡沒有 {TRUTH}。空的資料夾會畫入測試圖，還沒標註的圖加 --unlabelled。')
        make(folder)
        print(f'測試圖和 {TRUTH} 已經放進 {folder}')
    truth = json.loads((folder / TRUTH).read_text('utf-8-sig')) if (folder / TRUTH).is_file() else {}
    if args.unlabelled:
        for path in sorted(folder.iterdir()):
            if path.suffix.lower() in PICTURE_TYPES:
                truth.setdefault(path.name, {'there': [], 'not_there': []})
    if not args.engine:
        if before['pictures']:  # Count again, for a truth list that was written or changed since.
            print(keep(folder, truth, out, before))
        return
    if bool(args.model) == bool(args.model_file) or bool(args.model_file) != bool(args.basalt_exe):
        raise SystemExit('用 --model（Ollama），或同時給 --model-file 和 --basalt-exe（Basalt）。')
    if not truth:
        raise SystemExit(f'{folder} 裡沒有圖片可以量。')
    if args.model:  # Without this a wrong address would be waited for, for hours.
        try:
            urllib.request.build_opener(urllib.request.ProxyHandler({})).open(args.engine.rstrip('/') + '/api/version', timeout=5).close()
        except OSError as exc:
            raise SystemExit(f'{args.engine} 沒有回應：{exc}') from None
    with tempfile.TemporaryDirectory(prefix='noctq-measure-', ignore_cleanup_errors=True) as home:
        print('\n' + measure(args, folder, truth, out, Path(home)).split('\n## ')[0])
    print(f'結果在 {out}')
    done = loaded(out)['pictures']
    if left := [file for file in truth if 'ways' not in done.get(file, {}) or faults(done[file]['ways'])]:
        raise SystemExit(f'{len(left)} 張沒有量好：{"、".join(left)}。原因在 {out / SUMMARY}')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')
    main(sys.argv[1:])
