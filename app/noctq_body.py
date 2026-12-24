"""Where head, trunk, arms and legs point, in words, from the joints that SDPose reads.

A model that looks at a picture of a handstand or a jump often says which way a limb points, and gets it wrong. It wrote 63 to 68 of 100 parts right by itself, and 81 with these lines beside the picture.
The joints drawn into the picture, or the hands and feet enlarged, did next to nothing.

joints_of()  the answer of the node SDPoseKeypointExtractor as joints
segments()   the fourteen parts: start, end, and how sure
facts()      what the coordinates say, one line for each part

Only geometry: no model, no network. It cannot tell what is nearer, so an arm that points at us is only called short.
Left and right are the sides of the picture as we see it. Of two hands the one further left is 畫面左側的手, also when the arms are crossed. The descriptions say it the same way.
"""
import json
import math

# OpenPose: 0 nose, 1 neck, 2-4 right shoulder, elbow, wrist, 5-7 left, 8-10 right hip, knee, ankle, 11-13 left, 14-17 eyes and ears.
NECK, FACE = 1, (0, 14, 15, 16, 17)
ARM, LEG = {'右': (2, 3, 4), '左': (5, 6, 7)}, {'右': (8, 9, 10), '左': (11, 12, 13)}
PAIRS = ('上臂', '前臂', '手', '大腿', '小腿', '足部')
CHAINS = {'手臂': ('上臂', '前臂', '手'), '腿': ('大腿', '小腿', '足部')}
SEEN = .3  # As in noctq_pose.

CHINESE = {
    'part': '畫面{side}側的{part}：', 'whole': '{part}：', 'and': '、', '左': '左', '右': '右',
    'head': '在脖子的{where}方', 'trunk': '從脖子到腰朝{where}方，{how}', 'foot': '腳尖朝{where}方', 'limb': '從{start}朝{where}方', 'bend': '，{start}{how}',
    '上臂': '上臂', '前臂': '前臂', '手': '手', '大腿': '大腿', '小腿': '小腿', '足部': '足部', '頭': '頭', '軀幹': '軀幹',
    'from 上臂': '肩膀', 'from 前臂': '手肘', 'from 手': '手腕', 'from 大腿': '髖部', 'from 小腿': '膝蓋',
    'way': ('右', '右下', '下', '左下', '左', '左上', '上', '右上'), 'bends': ('伸直', '微彎', '彎成直角', '折起來'),
    'up': '直立', 'over': '上下顛倒，腰比頭高', 'flat': '橫著', 'leans': '傾斜', 'dives': '傾斜，而且腰比頭高',
    'high': '，比{marks}高', 'low': '，比{marks}低', 'same': '，和{marks}差不多高', 'marks': ('頭', '肩膀', '腰', '膝蓋'),
    'short': '，在畫面上很短，可能正對或背對鏡頭',
    'feet': '兩隻腳差不多高', 'foot high': '畫面{side}側的腳比較高',
    '手臂': '這幾段接在同一隻手臂上：{parts}', '腿': '這幾段接在同一條腿上：{parts}', 'name': '畫面{side}側的{part}', 'cross': '{parts}越過身體的中線，到了身體的另一側',
}
ENGLISH = {
    'part': '{part} on the {side} side of the picture: ', 'whole': '{part}: ', 'and': ', ', '左': 'left', '右': 'right',
    'head': '{where} of the neck', 'trunk': 'from the neck to the hips it points {where}, {how}', 'foot': 'the toes point {where}', 'limb': 'from the {start} it points {where}', 'bend': ', the {start} is {how}',
    '上臂': 'upper arm', '前臂': 'forearm', '手': 'hand', '大腿': 'thigh', '小腿': 'lower leg', '足部': 'foot', '頭': 'head', '軀幹': 'trunk',
    'from 上臂': 'shoulder', 'from 前臂': 'elbow', 'from 手': 'wrist', 'from 大腿': 'hip', 'from 小腿': 'knee',
    'way': ('to the right', 'down to the right', 'down', 'down to the left', 'to the left', 'up to the left', 'up', 'up to the right'), 'bends': ('straight', 'slightly bent', 'bent at a right angle', 'folded'),
    'up': 'upright', 'over': 'upside down, with the hips above the head', 'flat': 'level', 'leans': 'leaning', 'dives': 'leaning, with the hips above the head',
    'high': ', higher than the {marks}', 'low': ', lower than the {marks}', 'same': ', about as high as the {marks}', 'marks': ('head', 'shoulders', 'hips', 'knees'),
    'short': ', and it looks very short, so it may point at us or away from us',
    'feet': 'both feet are about as high', 'foot high': 'the foot on the {side} side is higher',
    '手臂': 'these belong to one arm: {parts}', '腿': 'these belong to one leg: {parts}', 'name': '{part} on the {side}', 'cross': '{parts} beyond the middle of the body, on its other side',
}


# ---------- the joints ----------
def _triples(flat, count):
    flat = [float(v) for v in flat or ()]
    return [[round(v, 3) for v in flat[i:i + 3]] if len(flat) >= i + 3 else [0., 0., 0.] for i in range(0, count * 3, 3)]


def _centre(points, seen):
    good = [p for p in points if p[2] > seen]
    return [sum(p[n] for p in good) / len(good) for n in (0, 1)] if good else None


def _whose(first, second, at, seen):
    """The two sets of points as {'左': , '右': }. first is the left one, in the order of the 133 joints, unless it plainly lies at the other joint.

    The names that the node gives to the hands cannot be trusted: the 133 joints have the left hand first, and the node calls that one the right hand."""
    right, left = at['右'], at['左']
    apart = math.dist(right[:2], left[:2])
    if min(right[2], left[2]) > seen:
        swap = 0.
        for points, sign in ((first, 1), (second, -1)):
            if spot := (points[0][:2] if len(points) == 21 and points[0][2] > seen else _centre(points, seen)):
                swap += sign * (math.dist(spot, left[:2]) - math.dist(spot, right[:2]))
        if swap > apart * .5:
            first, second = second, first
    return {'左': first, '右': second}


def joints_of(answer, seen=SEEN):
    """answer: the text of the node. Returns {'body': 18 joints, 'hands': {own: 21 joints}, 'feet': {own: big toe, small toe, heel}}, each joint as [x, y, score] in pixels, or None when nobody is there."""
    frames = json.loads(answer)
    people = (frames[0] if isinstance(frames, list) else frames).get('people') or []
    body = _triples(people[0].get('pose_keypoints_2d'), 18) if people else []
    if not any(score > seen for _, _, score in body):
        return None
    feet = _triples(people[0].get('foot_keypoints_2d'), 6)
    hands = [_triples(people[0].get(f'hand_{name}_keypoints_2d'), 21) for name in ('right', 'left')]  # This is the order of the 133 joints, whatever the names say.
    return {'body': body, 'hands': _whose(*hands, {own: body[ARM[own][2]] for own in ARM}, seen), 'feet': _whose(feet[:3], feet[3:], {own: body[LEG[own][2]] for own in LEG}, seen)}


# ---------- the parts ----------
def _mean(*points):
    return [sum(p[n] for p in points) / len(points) for n in (0, 1)]


def _part(kind, own, start, end, sure, seen):
    """A part whose joints are not sure has no place at all, so nothing later on can guess with it."""
    there = bool(start and end) and sure > seen
    return {'part': kind, 'own': own, 'side': '', 'start': start if there else None, 'end': end if there else None, 'seen': there}


def segments(joints, size, seen=SEEN):
    """The fourteen parts: 頭, 軀幹, and six on either side."""
    body = joints['body']
    face, hips = [body[n] for n in FACE if body[n][2] > seen], [body[8], body[11]]
    found = [_part('頭', '', body[NECK][:2], _centre(face, seen), min(body[NECK][2], sum(p[2] for p in face) / len(face) if face else 0), seen),
             _part('軀幹', '', body[NECK][:2], _mean(*hips), min(body[NECK][2], *(h[2] for h in hips)), seen)]
    for own in ('右', '左'):
        for (upper, lower, last), (top, bend, tip) in ((CHAINS['手臂'], ARM[own]), (CHAINS['腿'], LEG[own])):
            found += [_part(upper, own, body[top][:2], body[bend][:2], min(body[top][2], body[bend][2]), seen),
                      _part(lower, own, body[bend][:2], body[tip][:2], min(body[bend][2], body[tip][2]), seen)]
            if last == '手':  # From the wrist to the middle of the fingers, without the thumb.
                hand = joints['hands'][own]
                good, start = [p for p in hand if p[2] > seen], hand[0] if hand[0][2] > seen else body[tip]
                found.append(_part(last, own, start[:2], _centre(hand[5:], seen), min(start[2], sum(p[2] for p in good) / len(good)) if len(good) > 5 else 0, seen))
            else:
                *toes, heel = joints['feet'][own]
                start = heel if heel[2] > seen else body[tip]
                found.append(_part(last, own, start[:2], _centre(toes, seen), min(start[2], max(t[2] for t in toes)), seen))
    for kind in PAIRS:
        two = [s for s in found if s['part'] == kind]
        there = sorted((s for s in two if s['seen']), key=lambda s: _mean(s['start'], s['end'])[0])
        for s, side in zip(there, '左右' if len(there) == 2 else '左' if there and _mean(there[0]['start'], there[0]['end'])[0] < size[0] / 2 else '右'):
            s['side'] = side
    return found


def direction(start, end):
    """0 for the right, 1 for down to the right, and so on around, as in 'way'. Down is where y grows."""
    return round(math.degrees(math.atan2(end[1] - start[1], end[0] - start[0])) / 45) % 8


def angle(a, b, c):
    """The angle at b, 180 for a straight line."""
    one, two = math.atan2(a[1] - b[1], a[0] - b[0]), math.atan2(c[1] - b[1], c[0] - b[0])
    return abs((math.degrees(one - two) + 180) % 360 - 180)


def crossed(joints, found, seen=SEEN):
    """The parts of each limb whose end lies beyond the middle line of the body. Seen from the side there is no such line, and nothing is said."""
    body, trunk = joints['body'], next(s for s in found if s['part'] == '軀幹')
    if not trunk['seen']:
        return []
    (ax, ay), (bx, by), long = trunk['start'], trunk['end'], max(1., math.dist(trunk['start'], trunk['end']))

    def beside(p):
        return ((bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax)) / long ** 2
    out = []
    for limb, chain, least in (('手臂', ARM, .12), ('腿', LEG, .06)):
        for own, (top, _, _) in chain.items():
            home = beside(body[top])
            if body[top][2] > seen and abs(home) >= least:
                out.append([s for s in found if s['own'] == own and s['part'] in CHAINS[limb] and s['seen'] and beside(s['end']) * home < 0 and abs(beside(s['end'])) > .06])
    return [some for some in out if some]


def same_person(joints, head, size, seen=SEEN):
    """Whether the face of these joints lies in this head, [left, top, right, bottom] from 0 to 1000. SDPose takes the whole picture for one person, and it may have taken another one."""
    if not (face := _centre([joints['body'][n] for n in FACE], seen)):
        return False
    room = [max(20, (head[n + 2] - head[n]) * .35) for n in (0, 1)]
    return all(head[n] - room[n] <= face[n] * 1000 / size[n] <= head[n + 2] + room[n] for n in (0, 1))


def at_hand(joints, box, size, seen=SEEN):
    """Whose own side the hand has that these joints put into this box, from 0 to 1000: '左', '右', or None."""
    middle, near = [(box[n] + box[n + 2]) / 2000 * size[n] for n in (0, 1)], []
    reach = max((box[n + 2] - box[n]) / 1000 * size[n] for n in (0, 1))
    for own, (_, _, wrist) in ARM.items():
        if spot := _centre([*joints['hands'][own], joints['body'][wrist]], seen):
            near.append((math.dist(spot, middle), own))
    return min(near)[1] if near and min(near)[0] < reach * 1.1 else None


# ---------- the words ----------
def facts(joints, size, english=False, without=(), seen=SEEN):
    """What the coordinates say, one line for each part that is there. What is not sure is left out, and nothing is guessed. without: {(part, own side)}, which others know better."""
    body, found, words = joints['body'], [s for s in segments(joints, size, seen) if s['seen'] and (s['part'], s['own']) not in without], ENGLISH if english else CHINESE
    by, lines = {(s['part'], s['own']): s for s in found}, []
    trunk, head = by.get(('軀幹', '')), by.get(('頭', ''))
    unit = max(1., math.dist(trunk['start'], trunk['end'])) if trunk else size[1] / 4  # The measure for near and far.
    marks = [[head['end'][1]] if head else [], *([body[n][1] for n in two if body[n][2] > seen] for two in ((2, 5), (8, 11), (9, 12)))]

    def name(s):
        return words['name'].format(side=words[s['side']], part=words[s['part']])
    for s in sorted(found, key=lambda s: ((s['part'] in PAIRS) + (s['part'] in CHAINS['腿']), s['side'] == '右', ('頭', '軀幹', *PAIRS).index(s['part']))):
        way, kind = direction(s['start'], s['end']), s['part']
        where, start = words['way'][way], words.get(f'from {kind}')
        if kind == '頭':
            told = words['head'].format(where=where)
        elif kind == '軀幹':
            told = words['trunk'].format(where=where, how=words[{0: 'flat', 4: 'flat', 2: 'up', 6: 'over', 1: 'leans', 3: 'leans'}.get(way, 'dives')])
        else:
            told = words['foot' if kind == '足部' else 'limb'].format(where=where, start=start)
        if kind in ('前臂', '小腿'):
            top, middle, tip = (ARM if kind == '前臂' else LEG)[s['own']]
            if body[top][2] > seen:
                turn = angle(body[top], body[middle], body[tip])
                told += words['bend'].format(start=start, how=words['bends'][(turn < 155) + (turn < 115) + (turn < 65)])
        if kind == '手':
            y, levels = _mean(s['start'], s['end'])[1], {}
            for mark, others in zip(words['marks'], marks):
                if others:
                    levels.setdefault('high' if y < min(others) - unit * .12 else 'low' if y > max(others) + unit * .12 else 'same', []).append(mark)
            told += ''.join(words[level].format(marks=words['and'].join(some)) for level, some in levels.items())
        if kind in ('上臂', '前臂', '大腿', '小腿') and math.dist(s['start'], s['end']) < unit * .3:
            told += words['short']
        lines.append(words['part' if s['side'] else 'whole'].format(side=words.get(s['side']), part=words[kind]) + told)
    feet = sorted((s for s in found if s['part'] == '足部'), key=lambda s: _mean(s['start'], s['end'])[1])
    if len(feet) == 2:
        high, low = (_mean(s['start'], s['end'])[1] for s in feet)
        lines.append(words['feet'] if low - high < unit * .12 else words['foot high'].format(side=words[feet[0]['side']]))
    for limb, chain in CHAINS.items():
        for own in '右左':
            parts = [by[kind, own] for kind in chain if (kind, own) in by]
            if len({s['side'] for s in parts}) > 1:  # The names change along the limb, so say what belongs together.
                lines.append(words[limb].format(parts=words['and'].join(map(name, parts))))
    lines += [words['cross'].format(parts=words['and'].join(map(name, some))) for some in crossed(joints, found, seen)] if trunk else []
    return lines
