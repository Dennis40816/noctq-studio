"""Turns the finished items of a job into what a person can read: table.txt, sheets of the pictures, texts.txt, failed.txt, key.txt and result.json.

The ways stand under letters everywhere except in key.txt and result.json, so a person can judge before knowing which is which."""
import io
import random
import statistics
import time
import unicodedata

from measure_plan import put, put_json

LARGEST = 1_400_000  # Bytes of a sheet. It has to open on a phone.
ROWS = 6  # Rows of pictures on one sheet.
KINDS = {'write': '寫', 'draw': '畫', 'judge': '看圖', 'run': '執行'}


def letters(job):
    """The letter of each way. It stays the same for a job, and says nothing about the order in the plan."""
    ways = list(job.plan['ways'])
    random.Random('letters ' + job.name).shuffle(ways)
    signs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    return {way: signs[n % 26] + ('' if n < 26 else str(n // 26)) for n, way in enumerate(ways)}


def spread(values):
    return {'n': len(values), 'median': round(statistics.median(values), 2), 'low': min(values), 'high': max(values)} if values else None


def numbers(job):
    """Everything that can be counted, as result.json has it."""
    plan, signs = job.plan, letters(job)
    rows = [(item, job.record(item)) for item in job.items()]
    done = [(i, r) for i, r in rows if r and not r.get('failed')]
    expected = {case: [answer for _, answer in said.get('questions', [])] for case, said in plan['cases'].items()}  # By the plan of now. Somebody may have corrected it after the model looked.
    right = {(i['case'], i['way'], i['seed']): [a == b for a, b in zip(r['answers'], expected[i['case']])] for i, r in done if i['stage'] == 'judge' and len(r['answers']) == len(expected[i['case']])}
    ways = {}
    for way, said in plan['ways'].items():
        own, mine = [(i, r) for i, r in done if i['way'] == way], {k: v for k, v in right.items() if k[1] == way}
        pairs = {}
        for other in plan['ways']:
            both = [(sum(v), sum(right[c, other, s])) for (c, _, s), v in mine.items() if other != way and (c, other, s) in right]
            if both:
                pairs[other] = {'won': sum(a > b for a, b in both), 'lost': sum(a < b for a, b in both), 'even': sum(a == b for a, b in both)}
        texts = [r['letters'] for i, r in own if i['stage'] == 'write']
        found = {name for _, r in own for name in r.get('numbers', {})}
        ways[way] = {
            'letter': signs[way], 'title': said.get('title', way),
            'answers': sum(map(len, mine.values())), 'right': sum(map(sum, mine.values())), 'pictures': len(mine), 'all_right': sum(map(all, mine.values())),
            'pairs': pairs, 'seconds': {s: spread([r['seconds'] for i, r in own if i['stage'] == s]) for s in plan['stages'] if any(i['stage'] == s for i, _ in own)},
            'loads': sum(r.get('was_loaded') is False for i, r in own if i['stage'] == 'write'), 'cut_off': sum(r.get('whole') is False for i, r in own if i['stage'] == 'write'),
            'letters': spread(texts), 'numbers': {name: spread([r['numbers'][name] for _, r in own if name in r.get('numbers', {})]) for name in sorted(found)},
            'failed': sum(bool(r and r.get('failed')) for i, r in rows if i['way'] == way)}
    questions = [{'case': case, 'question': q, 'expected': want, 'right': {way: [sum(got), len(got)] for way in plan['ways'] if (got := [v[n] for (c, w, _), v in right.items() if (c, w) == (case, way)])}}
                 for case, said in plan['cases'].items() if right for n, (q, want) in enumerate(said['questions'])]
    return {'job': job.name, 'question': plan['question'], 'plan': job.digest(), 'made': round(time.time()), 'seeds': plan['seeds'], 'items': len(rows), 'done': len([r for _, r in rows if r]),
            'changed': [i['id'] for i, r in rows if r and r.get('made') not in (None, job.made(i))],
            'failed': [{**{k: i[k] for k in ('stage', 'case', 'way', 'seed')}, 'tries': r.get('tries', 0), 'why': r['failed']} for i, r in rows if r and r.get('failed')], 'ways': ways, 'questions': questions,
            'runs': [{'case': i['case'], 'way': i['way'], 'seed': i['seed'], 'seconds': r['seconds'], 'numbers': r.get('numbers', {})} for i, r in done if i['stage'] == 'run']}


def wide(text):
    return sum(2 if unicodedata.east_asian_width(c) in 'WF' else 1 for c in text)


def columns(rows):
    """Rows of cells as lines whose columns stand below each other, also with Chinese in them."""
    rows = [[' '.join(cell.split()) for cell in row] for row in rows]  # A question may have line breaks.
    widths = [max(wide(r[n]) for r in rows) for n in range(len(rows[0]))]
    return [('  '.join(cell + ' ' * (width - wide(cell)) for cell, width in zip(row, widths))).rstrip() for row in rows]


def told(s):
    return '–' if not s else f'{s["median"]:.15g}（{s["low"]:.15g}–{s["high"]:.15g}）' if s['n'] > 1 else f'{s["median"]:.15g}'


def table(job, got):
    """The numbers for a person, with letters for the ways."""
    ways = sorted(got['ways'].values(), key=lambda w: w['letter'])
    by = {name: w['letter'] for name, w in got['ways'].items()}
    judged, many = any(w['answers'] for w in ways), len(ways) > 1
    out = [f'{job.name}：{got["question"]}', f'{len(job.plan["cases"])} 個題目 × {len(ways)} 種做法 × {len(got["seeds"])} 個種子。完成 {got["done"]}／{got["items"]} 項，其中失敗 {len(got["failed"])} 項。', '']
    head, cells = ['做法'], [[w['letter']] for w in ways]

    def column(title, each):
        head.append(title)
        for row, way in zip(cells, ways):
            row.append(each(way))
    if judged:
        column('答對', lambda w: f'{w["right"]}/{w["answers"]}')
        column('整張全對', lambda w: f'{w["all_right"]}/{w["pictures"]}')
    for stage in job.plan['stages']:
        if any(w['seconds'].get(stage) for w in ways):
            column(f'{KINDS[stage]}（秒）', lambda w, stage=stage: told(w['seconds'].get(stage)))
    if any(w['letters'] for w in ways):
        column('字數', lambda w: told(w['letters']))
        column('載入模型', lambda w: f'{w["loads"]} 次')
    if any(w['cut_off'] for w in ways):
        column('沒寫完', lambda w: str(w['cut_off']))
    for name in sorted({n for w in ways for n in w['numbers']}):
        column(name, lambda w, name=name: told(w['numbers'].get(name)))
    column('失敗', lambda w: str(w['failed']))
    out += columns([head, *cells]) + ['', '秒數和字數是中位數，括號裡是最小到最大。']
    if judged and many:
        out += ['', '同一題、同一個種子兩兩相比：']
        for name, w in sorted(got['ways'].items(), key=lambda p: by[p[0]]):
            out += [f'  {by[name]} 對 {by[other]}：{p["won"]} 贏、{p["lost"]} 輸、{p["even"]} 平' for other, p in sorted(w['pairs'].items(), key=lambda p: by[p[0]]) if by[name] < by[other]]
        if max(w['pictures'] for w in ways) < 20:
            out.append(f'每種做法只有 {max(w["pictures"] for w in ways)} 張，差一兩題可能只是運氣。')
    if judged:
        out += ['', '每個問題答對幾次：', *('  ' + line for line in columns([['題目', '問題', '應該是', *(w['letter'] for w in ways)], *(
            [q['case'], q['question'], q['expected'], *('/'.join(map(str, q['right'][n])) if n in q['right'] else '–' for n in sorted(by, key=by.get))] for q in got['questions'])]))]
    if got['runs']:
        names = sorted({n for r in got['runs'] for n in r['numbers']})
        out += ['', '每一次執行：', *('  ' + line for line in columns([['題目', '做法', '種子', '秒', *names], *(
            [r['case'], by[r['way']], str(r['seed']), f'{r["seconds"]:g}', *(f'{r["numbers"][n]:.15g}' if n in r['numbers'] else '–' for n in names)] for r in got['runs'])]))]
    if got['changed']:
        out += ['', f'注意：有 {len(got["changed"])} 項是用別的設定做的，因為計畫後來改過。要全部重做，請用 add 加一個新的工作。']
    if got['failed']:
        out += ['', '失敗的項目寫在 failed.txt。']
    if many:
        out += ['', '每個字母是哪一種做法，寫在 key.txt。']
    return '\n'.join(out) + '\n'


def font(size):
    from PIL import ImageFont
    for name in ('msjh.ttc', 'msyh.ttc', 'arial.ttf'):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


def small(data):
    """The sheet as JPEG that is small enough. First the quality goes down, then the size."""
    image = data
    while True:
        for quality in (88, 80, 70):
            out = io.BytesIO()
            image.save(out, 'JPEG', quality=quality, optimize=True)
            if out.tell() <= LARGEST:
                return out.getvalue()
        image = image.resize((image.width * 4 // 5, image.height * 4 // 5))


def sheets(job):
    """[(name, JPEG)]: a row for each case and seed, a column for each way, and the pictures of the plan before them."""
    from PIL import Image, ImageDraw, ImageOps
    if 'draw' not in job.plan['stages']:
        return []
    signs, groups, out = letters(job), {}, []
    for case, said in job.plan['cases'].items():
        groups.setdefault(said.get('group', ''), []).extend((case, seed) for seed in job.plan['seeds'])
    ways = sorted(signs, key=signs.get)
    given = max(len(c.get('pictures', [])) for c in job.plan['cases'].values())
    cell = max(220, min(480, 2400 // (len(ways) + given)))
    title, note = font(20), font(18)
    for number, rows in enumerate(groups.values(), 1):
        for part in range(0, len(rows), ROWS):
            some, lines = rows[part:part + ROWS], []
            for case, seed in some:
                said, cells = job.plan['cases'][case], []
                for name in said.get('pictures', []) + [None] * (given - len(said.get('pictures', []))):
                    cells.append(('底圖' if name else '', job.inside(name) if name else None))
                cells += [(signs[way], job.picture({'case': case, 'way': way, 'seed': seed})) for way in ways]
                images = []
                for label, path in cells:
                    try:
                        with Image.open(path) as image:
                            images.append((label, ImageOps.contain(image.convert('RGB'), (cell, cell))))
                    except (OSError, AttributeError, SyntaxError, ValueError):  # Pillow has all of these for a broken picture.
                        images.append((label, None))
                caption = ' '.join(f'{case}・{said.get("title") or said.get("words", "")}'.split())  # Words may have line breaks, and the caption is one line.
                lines.append((f'{caption[:300]}・種子 {seed}', images, max([i.height for _, i in images if i] or [60])))
            page = Image.new('RGB', ((cell + 8) * (len(ways) + given) + 8, sum(h + 66 for *_, h in lines) + 8), '#1b1b1c')
            pen, y = ImageDraw.Draw(page), 6
            for text, images, high in lines:
                while pen.textlength(text, title) > page.width - 16:
                    text = text[:-2] + '…'
                pen.text((8, y), text, font=title, fill='#ffffff')
                for n, (label, image) in enumerate(images):
                    x = 8 + n * (cell + 8)
                    pen.text((x, y + 28), label, font=note, fill='#c8c8c8')
                    if image:
                        page.paste(image, (x, y + 54))
                    elif label:
                        pen.text((x, y + 60), '沒有圖', font=note, fill='#888888')
                y += high + 66
            out.append((f'sheet-{number}-{part // ROWS + 1}.jpg', small(page)))
    return out


def texts(job):
    """What was written, below each other for each case."""
    signs, out = letters(job), []
    for case, said in job.plan['cases'].items():
        for seed in job.plan['seeds']:
            for way in sorted(signs, key=signs.get):
                record = job.of({'case': case, 'way': way, 'seed': seed}, 'write') if job.writes(case, way) else None
                if record and record.get('text'):
                    if not out or out[-1][0] != (case, seed):
                        out.append(((case, seed), [f'===== {case}，種子 {seed}：{said["words"]}']))
                    out[-1][1].append(f'--- {signs[way]}（{record["letters"]} 字，{record["seconds"]:g} 秒）\n{record["text"]}')
    return '\n\n'.join('\n\n'.join(lines) for _, lines in out) + '\n' if out else ''


def build(job):
    """Write all of it into result/ and return the numbers. After clear the sheets that are there stay."""
    folder, got = job.at / 'result', numbers(job)
    if not job.cleared():
        for old in folder.glob('sheet*.jpg'):
            old.unlink()
        for name, data in sheets(job):
            put(folder / name, data)
    for name, text in (('texts.txt', texts(job)), ('failed.txt', '\n\n'.join(f'{f["stage"]}・{f["case"]}・{got["ways"][f["way"]]["letter"]}・種子 {f["seed"]}（試了 {f["tries"]} 次）\n{f["why"]}' for f in got['failed']))):
        if text:
            put(folder / name, text)
        else:
            (folder / name).unlink(missing_ok=True)
    put(folder / 'key.txt', '\n'.join(f'{w["letter"]} = {name}（{w["title"]}）' for name, w in sorted(got['ways'].items(), key=lambda p: p[1]['letter'])) + '\n')
    put_json(folder / 'result.json', got)
    put(folder / 'table.txt', table(job, got))
    return got
