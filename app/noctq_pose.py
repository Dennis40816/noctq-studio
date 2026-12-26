"""Give the person in a picture the pose of a photo.

SDPose reads the joints of both people. The page gets back three things: the area that has to change, the figure with the new
pose, and the pose in words. The user sees and corrects them. The figure then goes with the job as board-<id>-pose.png, and the
pose control in noctq_graph makes the image model follow it. Words alone often leave a raised arm where it was.
"""
import asyncio
import base64
import io
import json
import math
import re
import uuid

from PIL import Image, ImageDraw

import noctq_body
import noctq_names
import noctq_stop
from noctq_comfy import api, beside, clear_staged, finished, upload
from noctq_config import CONFIG
from noctq_gpu import image_slot
from noctq_graph import node
from noctq_helper import SEED, _generate

SEEN = .3  # SDPose is this sure about a joint that the picture shows.
# The order of OpenPose: 0 nose, 1 neck, 2-4 right arm, 5-7 left arm, 8-10 right leg, 11-13 left leg, 14-17 eyes and ears.
BONES = ((1, 2), (1, 5), (2, 3), (3, 4), (5, 6), (6, 7), (1, 8), (8, 9), (9, 10), (1, 11), (11, 12), (12, 13),
         (1, 0), (0, 14), (14, 16), (0, 15), (15, 17))
TRUNK = ((2, 8), (5, 11), (8, 11))
# A hand or a foot goes on past the last joint, by this share of the bone before it.
ENDS = ((3, 4, .55), (6, 7, .55), (9, 10, .25), (12, 13, .25))
# The colours are part of what the pose control learned. Each one stands for a side and a limb.
COLOURS = ((255, 0, 0), (255, 85, 0), (255, 170, 0), (255, 255, 0), (170, 255, 0), (85, 255, 0), (0, 255, 0), (0, 255, 85), (0, 255, 170),
           (0, 255, 255), (0, 170, 255), (0, 85, 255), (0, 0, 255), (85, 0, 255), (170, 0, 255), (255, 0, 255), (255, 0, 170), (255, 0, 85))
POSE = ('你只描述圖中人物的姿勢，用繁體中文，二到四句，像在教另一個人擺同樣的動作。第一句用動詞說出這是什麼動作，'
        '只說圖上看得到的，不要猜。再依序說：身體朝哪邊、左右兩隻手各舉到身體的哪個高度和手肘怎麼彎、'
        '左右兩條腿各抬到哪個高度和膝蓋怎麼彎、手裡握著什麼。沒握東西就不要提。不要寫長相、頭髮、衣服、顏色、表情、背景或旁邊的東西。看不到的部分不要寫。')
WORN = '你只列出圖中人物身上穿的衣服、褲子或裙子和鞋子，用繁體中文，一句，每件寫顏色和長短。不要寫姿勢、長相、頭髮或背景。看不到的不要寫。'
WORDS = '讓他改成這個姿勢：{}長相、髮型、衣服和背景都不變。'
KEEP = '他還是穿著{}。'
TOLD = '讓他改成這個姿勢：{}其他沒有提到的都不變。'  # The person has written what else changes, so nothing here may say that it stays.


def ready():
    return bool(CONFIG.pose_model and CONFIG.pose_control)


def _png(image):
    data = io.BytesIO()
    image.save(data, 'PNG', compress_level=3)
    return data.getvalue()


def _joints(names, boxes):
    """Eighteen [x, y, score] for each staged picture. None when it shows nobody."""
    graph = {'1': node('CheckpointLoaderSimple', ckpt_name=CONFIG.pose_model)}
    for n, (name, box) in enumerate(zip(names, boxes, strict=True), 1):
        graph[f'1{n}'] = node('LoadImage', image=name)
        graph[f'2{n}'] = node('SDPoseKeypointExtractor', model=['1', 0], vae=['1', 2], image=[f'1{n}', 0], batch_size=1)
        if box:
            graph[f'3{n}'] = node('PrimitiveBoundingBox', x=box[0], y=box[1], width=box[2] - box[0], height=box[3] - box[1])
            graph[f'2{n}']['inputs']['bboxes'] = [f'3{n}', 0]
        graph[f'4{n}'] = node('PreviewAny', source=[f'2{n}', 0])
    record, *_ = finished(beside(graph))
    people = []
    for n in range(1, len(names) + 1):
        found = json.loads(record['outputs'][f'4{n}']['text'][0])[0]['people']
        flat = found[0]['pose_keypoints_2d'] if found else []
        joints = [flat[i:i + 3] for i in range(0, 54, 3)]
        people.append(joints if len(flat) >= 54 and all(joints[i][2] > SEEN for i in (1, 2, 5)) else None)
    return people


def reader():
    """The file of SDPose: the one in the settings, or else the one that ComfyUI has. '' when there is none."""
    if CONFIG.pose_model:
        return CONFIG.pose_model
    found = [name for name in api('/models/checkpoints') if 'sdpose' in name.lower()]
    return min(found, key=lambda name: ('wholebody' not in name.lower(), name), default='')  # The other kind reads no hands and no feet.


def measured(picture, model):
    """The joints of body, hands and feet in the bytes of a picture, as noctq_body has them, or None when nobody is there. The caller has the card. model: see reader()."""
    uid = uuid.uuid4().hex
    try:
        record, *_ = finished({'1': node('CheckpointLoaderSimple', ckpt_name=model), '11': node('LoadImage', image=upload(picture, uid)),
                               '21': node('SDPoseKeypointExtractor', model=['1', 0], vae=['1', 2], image=['11', 0], batch_size=1), '41': node('PreviewAny', source=['21', 0])})
    finally:
        clear_staged(uid)
    return noctq_body.joints_of(record['outputs']['41']['text'][0])


def _size(person):
    """How large the person is in the picture. The hips are missing in a portrait, so the shoulders can stand in."""
    hips = [person[i] for i in (8, 11) if person[i][2] > SEEN]
    if hips:
        return max(1, math.dist([sum(h[n] for h in hips) / len(hips) for n in (0, 1)], person[1][:2]))
    return max(1, math.dist(person[2][:2], person[5][:2]) * 1.4)


def onto(photo, person):
    """The pose of photo with the size and the place of person. What the photo does not show stays as it is."""
    if any(p[i][2] > SEEN for p in (photo,) for i in (8, 11)) != any(person[i][2] > SEEN for i in (8, 11)):
        scale = math.dist(person[2][:2], person[5][:2]) / max(1, math.dist(photo[2][:2], photo[5][:2]))
    else:
        scale = _size(person) / _size(photo)
    left, top = (person[1][n] - photo[1][n] * scale for n in (0, 1))
    return [[p[0] * scale + left, p[1] * scale + top, p[2]] if p[2] > SEEN else list(old) for p, old in zip(photo, person)]


def area(size, *people):
    """Everything around the old and the new body, with room for clothes and hair."""
    mask = Image.new('L', size, 0)
    draw = ImageDraw.Draw(mask)

    def dot(x, y, r):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=255)
    for person in people:
        whole = _size(person)
        wide = whole * .336
        for a, b in BONES[:12] + TRUNK:
            if min(person[a][2], person[b][2]) > SEEN:
                draw.line([tuple(person[a][:2]), tuple(person[b][:2])], fill=255, width=round(wide * 2))
        for a, b, further in ENDS:
            if min(person[a][2], person[b][2]) > SEEN:
                end = [person[b][n] + (person[b][n] - person[a][n]) * further for n in (0, 1)]
                draw.line([tuple(person[b][:2]), tuple(end)], fill=255, width=round(wide * 2))
                dot(*end, wide)
        for x, y, score in person:
            if score > SEEN:
                dot(x, y, wide)
        if person[0][2] > SEEN:
            x, y, r = *person[0][:2], whole * .75
            draw.ellipse([x - r, y - r * 1.1, x + r, y + r * .8], fill=255)
    return mask


def figure(size, person):
    """The picture that the pose control reads: coloured bones on black."""
    picture, dot = Image.new('RGB', size), round(4 * max(size) / 1024)
    for (a, b), colour in zip(BONES, COLOURS):
        (ax, ay, seen_a), (bx, by, seen_b) = person[a], person[b]
        length = math.dist((ax, ay), (bx, by))
        if min(seen_a, seen_b) <= SEEN or length < 1:
            continue
        turn = math.atan2(by - ay, bx - ax)
        ring = [(math.cos(t) * length / 2, math.sin(t) * dot) for t in (math.radians(d) for d in range(0, 360, 6))]
        shape = Image.new('L', size, 0)
        ImageDraw.Draw(shape).polygon([((ax + bx) / 2 + x * math.cos(turn) - y * math.sin(turn), (ay + by) / 2 + x * math.sin(turn) + y * math.cos(turn))
                                       for x, y in ring], fill=153)
        picture.paste(Image.new('RGB', size, colour), mask=shape)
    draw = ImageDraw.Draw(picture)
    for (x, y, score), colour in zip(person, COLOURS):
        if score > SEEN:
            draw.ellipse([x - dot, y - dot, x + dot, y + dot], fill=colour)
    return picture


def _take(base, photo, picked, told=False):
    uid = uuid.uuid4().hex
    try:
        with image_slot(api, uses=noctq_names.helper(look=True)):
            names = [upload(_png(picture), uid, n) for n, picture in enumerate((base, photo), 1)]
            person, wanted = _joints(names, (picked and picked.getbbox(), None))
            if not person:
                raise ValueError('底圖裡找不到人物，或看不到肩膀。有好幾個人時，先圈出要改的那個人。')
            if not wanted:
                raise ValueError('照片裡找不到人物，或看不到肩膀。請換一張只有一個人的照片。')

            def say(system, text, name, tokens):
                return re.sub(r'\s*\n\s*', '', _generate(system, text, SEED, pictures=[name], temperature=.2, tokens=tokens, look=1.0).strip())
            pose, worn = say(POSE, '描述這個人的姿勢。', names[1], 220), say(WORN, '這個人穿什麼？', names[0], 90).rstrip('。. ')
    finally:
        clear_staged(uid)
    goal = onto(wanted, person)
    words = TOLD.format(pose) if told else WORDS.format(pose) + (KEEP.format(worn) if worn else '')
    return {'mask': base64.b64encode(_png(area(base.size, person, goal))).decode(), 'figure': base64.b64encode(_png(figure(base.size, goal))).decode(), 'words': words}


async def from_photo(base, photo, picked=None, told=False):
    """base and photo are RGB pictures. picked: a mask around the person to change, for a picture with more than one.
    told: the person's own sentence stands before these words.

    Cancelling the call frees the card."""
    handle = noctq_stop.Generation(uuid.uuid4().hex)
    token = noctq_stop.current.set(handle)
    try:
        return await asyncio.to_thread(_take, base, photo, picked, told)
    except asyncio.CancelledError:
        handle.request()
        raise
    finally:
        noctq_stop.current.reset(token)
