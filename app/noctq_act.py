"""A sentence becomes poses of the dummy: the helper says in words where the hands and feet are, and this file works out the joints.

A model that has to give angles puts the hands in the wrong place about half of the time. Places have names, so it gets them right.
"""
import json
import math
import re
from statistics import median

SPINE, HEAD, ARM, FORE, THIGH, SHIN, WIDE = .19, .06, .115, .105, .19, .18, .062
FLOOR = .8
TALL = .64  # From the top of the head to the feet, when nothing is bigger or smaller.
HEIGHTS = {'stand': .37, 'bend': .3, 'squat': .15, 'sit': .19, 'kneel': .19, 'floor': .03, 'lie': .03}
TURNS = {'left': (-.018, 0), 'right': (.018, 0), 'down': (0, .018), 'up': (0, -.016)}
SYSTEM = """You set the poses of a dummy: a flat stick figure that shows how a person moves in a video. The poses are the keys of the movement, and the dummy moves smoothly from one key to the next.
Answer with JSON only: {"poses": [pose, pose, ...]}. The first pose is at second 0 and shows how the person starts. Use as many poses as the movement needs, usually 3 to 9. The last one is held until the end.

Every pose has all of these fields:
"t": the second.
"view": "front" when the person looks at the camera, "left" or "right" when the person is seen from the side and looks to that edge of the picture. Use one view for the whole movement unless the person turns around. Movements that go forward or down, such as bowing, sitting, squatting, walking, pushing, throwing and aiming, are clear only from the side.
"x": where the person stands, 0 is the left edge of the picture, 0.5 the middle, 1 the right edge.
"jump": how far the feet are above the ground, 0 on the ground, 0.15 a small jump, 0.3 a high jump.
"body": "stand", "bend" (knees a little bent), "squat", "sit" (on a chair), "kneel", "floor" (sits on the ground) or "lie".
"lean": degrees the upper body leans forward: 0 upright, 20 a little, 60 a bow, 90 level, negative leans back. In the front view it leans to the right edge of the picture.
"head": "straight", "down", "up", "left" or "right" (turned to that edge of the picture), "tilt left" or "tilt right" (the ear toward the shoulder).
"right_hand" and "left_hand", the person's own right and left: one of
 "down" (hangs beside the body), "hip", "knee", "foot", "ground", "belly", "chest" (both hands there touch each other, as in praying, clapping or holding something), "other shoulder", "face", "ear", "on head", "above head" (both hands there touch each other), "up" (straight up), "up out" (diagonally up, away from the body), "beside head" (elbow bent, the hand next to the head, as in waving), "out" (straight to the side), "forward" (straight ahead), "forward up", "forward down", "back".
"right_foot" and "left_foot": "ground" (below the body), "step forward", "step back", "wide" (to the side), "knee up" (the knee is lifted), "kick forward", "kick back" or "kick out".

Waving changes between "beside head" and "up out". Walking changes between right foot "step forward" with left foot "step back" and the other way round, with the opposite hand "forward down", and x moves on. Somebody who walks or runs to an edge of the picture turns to it first, so "view" is "left" or "right" on the way. Only who comes toward the camera stays "front", and then x stays too.
Shaking the head changes between "left" and "right", nodding between "down" and "straight", each about 0.4 seconds apart.
Before a jump the body bends, and after it the person lands again.
Go through the wish from beginning to end and leave no part of it out."""
SEEN = """

The attached picture is the first moment of the video. The dummy stands where the person in it stands, and begins in the pose that this person has there: choose the view, the body, the hands, the feet and "x" of the first pose accordingly.
Put one more field before the poses: {"person": {"top": number, "feet": number}, "poses": [...]}. "top" is the height of the top of the head of that person in the picture, and "feet" the height of the soles, from 0 at the upper edge to 1 at the lower edge. When the feet cannot be seen, say where they would be: a number above 1."""
CHANGE = """

There are poses already. If the person asks for a change of them, answer with all of the poses, copy those that stay as they are exactly, and change only what is asked for. If it is another movement, make new poses."""


def _bend(a, c, first, second, better):
    """The joint between a and c, on the side that `better` likes more. What is too far away is reached for."""
    dx, dy = c[0] - a[0], c[1] - a[1]
    far = math.hypot(dx, dy) or 1e-9
    d = min(max(far, abs(first - second) + 1e-6), first + second - 1e-6)
    u = (dx / far, dy / far)
    along = (first * first - second * second + d * d) / (2 * d)
    off = math.sqrt(max(0, first * first - along * along))
    ways = [(a[0] + u[0] * along + k * u[1] * off, a[1] + u[1] * along - k * u[0] * off) for k in (1, -1)]
    return max(ways, key=better), (a[0] + u[0] * d, a[1] + u[1] * d)


def _number(value, other):
    return float(value) if type(value) in (int, float) and math.isfinite(value) else other


def joints(pose, ratio, scale=1, floor=FLOOR):
    """The 18 points of one pose, as parts of the width and the height of the picture. y grows downwards. scale, floor: how large the dummy is, and where it stands."""
    view, body = pose.get('view'), pose.get('body')
    front = view not in ('left', 'right')
    ahead = 1 if front or view == 'right' else -1
    lean = math.radians(_number(pose.get('lean'), 0))
    if body == 'lie':
        lean = math.radians(-88)
    up = (math.sin(lean) * ahead, -math.cos(lean))
    wide = WIDE if front else .008
    stand = HEIGHTS.get(body, HEIGHTS['stand'])
    hip = (0, 0)
    at = lambda o, way, far: (o[0] + way[0] * far, o[1] + way[1] * far)
    neck = at(hip, up, SPINE)
    head = at(neck, up, HEAD)
    out, feet, legs = {0: head, 1: neck}, [], []
    for side, name in ((-1, 'right'), (1, 'left')):
        foot, forward = str(pose.get(name + '_foot')), side if front else ahead
        here = (side * wide * .62, 0)
        spread = {'step forward': .1 * (.3 if front else 1), 'step back': -.1 * (.3 if front else 1), 'wide': .12 if front else 0}.get(foot, 0)
        goal = (here[0] + forward * spread, stand)
        if body in ('sit', 'squat') and not front:
            goal = (goal[0] + ahead * (.17 if body == 'sit' else .03), goal[1])
        if body == 'kneel':
            goal = (here[0] - (0 if front else ahead * .18), stand)
        if body in ('floor', 'lie'):
            goal = (here[0] + (side * .06 if front else ahead * .36), stand if not front else .3)
        lifted = {'knee up': (.05 if front else .17, .19), 'kick forward': (.06 if front else .34, .08), 'kick back': (.02 if front else -.28, .2), 'kick out': (.3, .16)}.get(foot)
        if lifted:
            goal = (here[0] + forward * lifted[0], lifted[1])
        legs.append((here, goal, forward, bool(lifted)))
    # Feet that stand apart lower the hips, so both of them stay on the ground.
    drop = 0
    for here, goal, _, lifted in legs:
        if not lifted and body not in ('floor', 'lie', 'kneel'):
            reach = math.sqrt(max(.01, (THIGH + SHIN - .003) ** 2 - (goal[0] - here[0]) ** 2))
            drop = max(drop, goal[1] - reach)
    for (here, goal, forward, lifted), ids in zip(legs, ((8, 9, 10), (11, 12, 13))):
        if not lifted:
            goal = (goal[0], goal[1] - drop)
        knee, ankle = _bend(here, goal, THIGH, SHIN, lambda p: p[0] * forward - (p[1] if body in ('floor', 'lie') else 0))
        if body == 'kneel' and not lifted:
            knee = (here[0] + (0 if front else ahead * .02), stand)
            ankle = (goal[0], stand - (.05 if front else .01))
        if front and body == 'bend' and not lifted:
            knee = (here[0] + forward * .025, (here[1] + goal[1]) / 2)
        if front and body in ('sit', 'squat') and not lifted:  # The thighs point at the camera, so they look short.
            knee = (here[0] + forward * .05, stand * (.2 if body == 'sit' else .1))
            ankle = (here[0] + forward * .03, goal[1])
        out.update(zip(ids, (here, knee, ankle)))
        feet.append(ankle[1])
    ground = max([0.02] + ([stand - drop] if body != 'lie' else [stand]))
    for side, name, ids in ((-1, 'right', (2, 3, 4)), (1, 'left', (5, 6, 7))):
        forward = side if front else ahead
        shoulder = (neck[0] + side * wide, neck[1] + .008)
        near = lambda dx, dy: (shoulder[0] + forward * dx, shoulder[1] + dy)
        long = ARM + FORE
        knee, ankle = (out[9], out[10]) if side < 0 else (out[12], out[13])
        places = {
            'down': near(.02, long - .003), 'hip': (hip[0] + (side * (wide * .62 + .025) if front else ahead * .01), hip[1] - .02), 'knee': knee, 'foot': ankle,
            'ground': (shoulder[0] + (0 if front else ahead * .04), ground), 'belly': at(at(hip, up, .06), (ahead, 0), 0 if front else .04), 'chest': at(at(hip, up, .14), (ahead, 0), 0 if front else .05),
            'other shoulder': (neck[0] - side * wide * .9, neck[1] + .012) if front else at(neck, (ahead, 0), .035), 'face': at(head, (forward, .3), .018 if front else .03),
            'ear': at(head, (forward, .1), .03 if front else .012), 'on head': at(at(head, up, .035), (forward, 0), .012), 'above head': at(at(head, up, .115), (side, 0), .006),
            'up': near(.015, -long + .004), 'up out': near(long * .7, -long * .7), 'beside head': near(.075, -.1), 'out': near(long, 0), 'forward': near(.05, .05) if front else near(long, 0),
            'forward up': near(.05, -.1) if front else near(long * .72, -long * .68), 'forward down': near(.03, .195) if front else near(long * .55, long * .8), 'back': near(.03, .2) if front else near(-long * .6, long * .75),
        }
        goal = places.get(str(pose.get(name + '_hand')), places['down'])
        # Elbows point away from the body, or behind it when it is seen from the side, and rather down than up. A hand on the chin rests on the elbow.
        elbow, hand = _bend(shoulder, goal, ARM, FORE, (lambda p: p[1]) if pose.get(name + '_hand') == 'face' else (lambda p: p[0] * side + p[1] * .3) if front else (lambda p: -p[0] * ahead + p[1]))
        out.update(zip(ids, (shoulder, elbow, hand)))
    for side, eye, ear in ((-1, 14, 16), (1, 15, 17)):
        turn = 0 if front else ahead * .009
        out[eye] = (head[0] + (side * .0084 if front else turn + side * .002), head[1] - .0096)
        out[ear] = (head[0] + (side * .0204 if front else -turn + side * .002), head[1] - .0048)
    turned = str(pose.get('head'))
    if turned in TURNS:  # The nose goes farthest, and the ears stay almost where they are.
        dx, dy = TURNS[turned]
        for n, part in ((0, 1), (14, .7), (15, .7), (16, .15), (17, .15)):
            out[n] = (out[n][0] + (dx * part if front else 0), out[n][1] + dy * part)
    elif turned in ('tilt left', 'tilt right') and front:
        a = math.radians(-18 if turned == 'tilt left' else 18)
        for n in (0, 14, 15, 16, 17):
            px, py = out[n][0] - neck[0], out[n][1] - neck[1]
            out[n] = (neck[0] + px * math.cos(a) - py * math.sin(a), neck[1] + px * math.sin(a) + py * math.cos(a))
    low = max(max(p[1] for p in out.values()), 0)
    x, y = _number(pose.get('x'), .5), -low - _number(pose.get('jump'), 0) * .5
    return [[round(x + scale * out[n][0] / ratio, 5), round(floor + scale * (y + out[n][1]), 5)] for n in range(18)]


def _place(person):
    """(scale, floor) of the dummy for the person in the picture."""
    top, feet = (_number((person or {}).get(name), -1) for name in ('top', 'feet'))
    return ((feet - top) / TALL, feet) if feet - top > .05 and top > -1 else (1, FLOOR)


def _moved(rows, ratio):
    """(scale, floor, x) that somebody gave to the whole dummy by hand since the helper made these poses."""
    def body(points):
        hip = [(points[8][k] + points[11][k]) / 2 for k in (0, 1)]
        return math.hypot((points[1][0] - hip[0]) * ratio, points[1][1] - hip[1]), hip
    found = []
    for row in rows:
        (now, hip), (then, was) = body(row['joints']), body(joints(row['said'], ratio))
        scale = now / then
        x = _number(row['said'].get('x'), .5)
        found.append((scale, hip[1] - scale * (was[1] - FLOOR), hip[0] - scale * (was[0] - x) - x))
    return [median(values) for values in zip(*found)]


def request(words, seconds, *, picture=False, rows=()):
    """(instructions, question) for the helper. rows: the poses that are there, as keys() gave them; only those with "said" can be told."""
    said = [row['said'] for row in rows]
    text = f'The video lasts {seconds:g} seconds.'
    if said:
        text += '\nThe poses now: ' + json.dumps({'poses': said}, ensure_ascii=False)
    return SYSTEM + (CHANGE if said else SEEN if picture else ''), f'{text}\nThe {"wish now" if said else "movement"}: {words}'


def keys(text, seconds, ratio, rows=()):
    """The answer of the helper as the keys that the page and the film use, each with what was "said". Raises ValueError when there is no pose in it.

    rows: the poses before. One that the helper leaves as it was keeps what was done to it by hand, and the others stay as large and where the dummy is now."""
    try:
        answer = json.loads(re.search(r'\{.*\}', text, re.S)[0])
        said = sorted((p for p in answer['poses'] if isinstance(p, dict)), key=lambda p: _number(p.get('t'), 0))
    except (TypeError, ValueError, KeyError):
        said = []
    if not said:
        raise ValueError('動作沒有擺出來，請換個說法再試一次。')
    (scale, floor), aside = _place(answer.get('person')), 0
    if rows:
        scale, floor, aside = _moved(rows, ratio)
    done = []
    for pose in said:
        t = 0 if not done else min(float(seconds), round(_number(pose.get('t'), 0), 2))
        if done and t <= done[-1]['time']:
            continue
        pose = {**pose, 't': t}
        same = next((row['joints'] for row in rows if row['said'] == pose), None)
        done.append({'time': t, 'joints': same or joints({**pose, 'x': _number(pose.get('x'), .5) + aside}, ratio, scale, floor), 'said': pose})
    return done
