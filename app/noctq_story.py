"""The plan of a video: what happens in which seconds, in Chinese for the person and in English for H3.

The helper writes a plan from one short wish. The person reads it, changes a line or says in one sentence what should be different,
and only then is the video made. A plan is
{'look': English, 'steps': [{'from', 'to', 'zh', 'en'}], 'camera', 'sound', 'speech', 'music': {'zh', 'en'}}.
Every line has a name: 's0', 's1'... for the steps, and the names in LINES. A line without English was changed by the person and waits for it.
"""
import copy
import json
import re

from noctq_script import traditional

LINES = ('camera', 'sound', 'speech', 'music')
FIRST = 'The picture you see is the first frame.'
GOES_ON = ('The picture you see is the last frame of the video until now. The new video goes on from it without a cut: the movement that is there goes on, and then the wish happens. '
           'Describe the person, the clothes and the place with the same words as before.')
NOTHING = 'There is no picture, so you choose how the first moment looks: say it in "look", with the clothes, the colors, the place and the light.'
BOTH = 'The picture you see has two halves: at the left the first frame, at the right the last frame. The steps lead from the one to the other, and the last step ends exactly as the last frame shows.'
ONWARD_TO = (' At the left of the picture is that last frame, and at the right the frame with which the new video has to end. The last step ends exactly as that one shows.')
LAST = 'The picture you see is the last frame. Choose a beginning that leads to it. The last step ends exactly as the picture shows.'
MOVES = """How to tell a movement, so that it can be drawn:
- Split the {seconds} seconds into {count} steps that follow each other without a gap. The first begins at 0, the last ends at {seconds}. Give a quick movement a short step.
- In each step name: which part of the body moves (left or right, hand, elbow, hip, knee, head), from where to where, how far, how fast, and how the weight, the clothes and the hair follow. "Her right hand rises from her hip to above her head in one quick swing, the sleeve slides down to the elbow, her weight moves to the left foot" is good.
- Say what the face does: eyes, brows, mouth.
- Say what the things around do because of it: water splashes, a ball rolls and slows down, leaves lift.
- A wish of one word is a whole scene: decide on a clear beginning, a middle and an end for it.
- What the picture shows takes at most two sentences, since the model sees the picture. All the other words are about what changes.

The camera: one movement, with its size and speed, that suits the action. It holds still only when much moves.
The sound: one steady sound of the place, then the sound of each movement, recorded loudly and close.
Somebody speaks only when the wish gives the words. Then "en" is, for example: At 2.5 seconds the young woman with a soft voice (S1) says: <d>[Chinese] the words, unchanged</d>
Music only when the wish asks for it: instruments, tempo and how it changes.
Keep every detail of the wish. Write only what can be seen or heard, and never say what is absent."""
SYSTEM = """You plan a short video for the model MiniMax H3 from one short wish. {beginning} The person reads your plan in Traditional Chinese, the model reads your English.

""" + MOVES + """

Answer with this JSON and nothing else:
{"look": "the style, the framing, who is there and the place, English, at most two sentences",
 "steps": [{"from": 0, "to": 1.5, "zh": "這一步發生什麼，繁體中文，30 到 60 字", "en": "the same step in English, 35 to 60 words"}],
 "camera": {"zh": "繁體中文，一句", "en": "one sentence, for example: The camera pushes in with small amplitude at slow speed toward her face."},
 "sound": {"zh": "繁體中文，一兩句", "en": "two or three sentences"},
 "speech": {"zh": "", "en": ""},
 "music": {"zh": "", "en": ""}}"""
SHEET = """
The attached sheet shows the movement of the person in time order. Each frame has its time in seconds. The first picture, when present, is beside these frames and gives the appearance and place.
Tell the movement shown in the frames in your own words, with the matching times, through the whole video. Refer to the person and their body movements in natural words; the coloured guide is a movement plan, not part of the scene.
Use the wish for the look, sound and other details, and the sheet for the movement of the person."""
CHANGE = """You change the plan of a short video for the model MiniMax H3. The person reads it in Traditional Chinese ("zh"), the model reads the English ("en"). Both say the same.

""" + MOVES + """

You get the plan as JSON and what the person wants. Answer with JSON and nothing else, and only with the lines that change:
{"steps": [{"n": 2, "zh": "...", "en": "..."}], "camera": {"zh": "...", "en": "..."}}
- "n" is the number of the step. Give "from" and "to" only when the times change. When there are more or fewer steps than before, answer with all of them and add "all": true.
- "look", "camera", "sound", "speech" and "music" may change as well. To take one of the last two away, make both of its texts empty.
- A line whose "en" is empty was written by the person: answer with its English, and keep its "zh" as it is.
- Leave out every line that stays the same."""


def ways(seconds):
    return '3 or 4' if seconds <= 6 else '5 or 6'


def system(seconds, picture=True, onward=False, ending=False, poses=False):
    if onward:
        begins = GOES_ON + (ONWARD_TO if ending else '')
    else:
        begins = BOTH if picture and ending else FIRST if picture else LAST if ending else NOTHING
    return (SYSTEM + (SHEET if poses else '')).replace('{beginning}', begins).replace('{seconds}', f'{seconds:g}').replace('{count}', ways(seconds))


def _json(text):
    """The object in an answer, also when there is a word or a comma too much."""
    found = re.search(r'\{.*\}', text, re.S)
    if not found:
        return None
    for ready in (found[0], re.sub(r',(\s*[}\]])', r'\1', found[0])):
        try:
            got = json.loads(ready, strict=False)
            return got if isinstance(got, dict) else None
        except ValueError:
            continue
    return None


def spoiled(text):
    """It was meant as a plan, but a bracket is missing or the end. The same question with another seed mostly gives a whole one."""
    return '"steps"' in text


def _text(value):
    return ' '.join(value.split()) if isinstance(value, str) else ''


def _line(value, request=''):
    value = value if isinstance(value, dict) else {'en': value}
    zh, en = traditional(_text(value.get('zh')), request), _text(value.get('en'))
    return {'zh': zh or en, 'en': en or zh}


def _times(steps, seconds):
    """The steps follow each other from 0 to the end, whatever numbers came."""
    def number(value):
        return float(value) if type(value) in (int, float) and 0 <= value < 1000 else None
    starts, end = [number(s.get('from')) for s in steps], number(steps[-1].get('to'))
    fair = None not in starts and end is not None and all(a < b for a, b in zip(starts, [*starts[1:], end]))
    if fair:
        first, scale = starts[0], seconds / (end - starts[0])
        marks = [round((s - first) * scale, 1) for s in starts] + [seconds]
        fair = all(b - a > .05 for a, b in zip(marks, marks[1:]))
    if not fair:
        marks = [round(seconds * n / len(steps), 1) for n in range(len(steps))] + [seconds]
    for step, begin, stop in zip(steps, marks, marks[1:]):
        step['from'], step['to'] = begin, stop
    return steps


def read(text, seconds, request=''):
    """The plan in an answer, or None when it is something else, for example that the model will not."""
    got = _json(text)
    rows = got.get('steps') if got else None
    steps = [{**_line(row, request), 'from': row.get('from'), 'to': row.get('to')} for row in rows if isinstance(row, dict)] if isinstance(rows, list) else []
    steps = [row for row in steps if row['en']]
    if not steps:
        return None
    return {'look': _text(got.get('look')), 'steps': _times(steps, seconds), **{name: _line(got.get(name), request) for name in LINES}}


def told(plan):
    """The words as H3 was trained on them."""
    en = lambda line: line['en'] or line['zh']
    said = ' '.join(filter(None, [plan['look'], *(f"From {s['from']:g} to {s['to']:g} seconds, {en(s)}" for s in plan['steps']), en(plan['speech']), en(plan['camera'])]))
    return f"integrated_multimodal_description: [Shot 1] {said}\n\noverall_soundscape: {en(plan['sound']) or 'N/A'}\n\nnon_diegetic_music: {en(plan['music']) or 'N/A'}"


def names(plan):
    return [f's{n}' for n in range(len(plan['steps']))] + list(LINES)


def line(plan, name):
    return plan[name] if name in LINES else plan['steps'][int(name[1:])]


def waiting(plan):
    """The lines whose English is still missing."""
    return [name for name in names(plan) if line(plan, name)['zh'] and not line(plan, name)['en']]


def edited(plan, rows, seconds):
    """The plan with the lines as the person wrote them. rows: {name: Chinese}. An empty step goes away, and its time goes to the others."""
    if not isinstance(rows, dict) or not all(isinstance(v, str) for v in rows.values()) or set(rows) - set(names(plan)):
        raise ValueError('這份描述已經換過，請重新整理頁面再改。')
    after = copy.deepcopy(plan)
    for name, zh in rows.items():
        row, zh = line(after, name), zh.strip()
        if zh != row['zh']:
            row.update(zh=zh, en='')
    left = [s for s in after['steps'] if s['zh']]
    if not left:
        raise ValueError('至少要留一步。')
    if len(left) < len(after['steps']):
        for n, step in enumerate(left):  # What follows a step begins where that one ends.
            step['to'] = left[n + 1]['from'] if n + 1 < len(left) else seconds
        left[0]['from'] = 0
        after['steps'] = left
    return after


def question(plan, wish, say=''):
    """What the helper reads when lines have to change."""
    shown = {'look': plan['look'], 'steps': [{'n': n + 1, **step} for n, step in enumerate(plan['steps'])], **{name: plan[name] for name in LINES}}
    want = f'What the person wants: {say}' if say else 'Nothing else changes: only write the English that is missing.'
    return f'The wish of the video: {wish}\nThe plan now:\n{json.dumps(shown, ensure_ascii=False)}\n{want}'


def change(seconds):
    return CHANGE.replace('{seconds}', f'{seconds:g}').replace('{count}', ways(seconds))


def merged(plan, answer, seconds, own=()):
    """(the plan with the lines of the answer, the names of those that changed). own: lines whose Chinese the person wrote just now and that stay as they are. None: no plan came back."""
    got = _json(answer)
    if got is None:
        return None, []
    after, moved = copy.deepcopy(plan), False
    rows = [r for r in got['steps'] if isinstance(r, dict)] if isinstance(got.get('steps'), list) else []
    if got.get('all') is True and rows:
        fresh = read(json.dumps({'steps': rows}), seconds)
        if fresh:
            after['steps'], own = fresh['steps'], [name for name in own if name in LINES]
    else:
        for row in rows:
            n = row.get('n')
            if type(n) is not int or not 0 < n <= len(after['steps']):
                continue
            old = after['steps'][n - 1]
            if row.get('zh') or row.get('en'):
                new = _line(row)
                old.update(zh=old['zh'] if f's{n - 1}' in own else new['zh'], en=new['en'])
            for side in ('from', 'to'):
                if type(row.get(side)) in (int, float):
                    old[side], moved = row[side], True
        if moved:
            _times(after['steps'], seconds)
    for name in LINES:
        if isinstance(got.get(name), dict):
            new = _line(got[name])
            after[name] = {'zh': after[name]['zh'] if name in own else new['zh'], 'en': new['en']}
    if _text(got.get('look')):
        after['look'] = _text(got['look'])
    before = {json.dumps(s, sort_keys=True) for s in plan['steps']}
    changed = [name for name in names(after) if (after[name] != plan[name] if name in LINES else json.dumps(line(after, name), sort_keys=True) not in before)]
    return after, changed
