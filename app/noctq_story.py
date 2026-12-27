"""The plan of a video: what happens in which seconds, in Chinese for the person and in English for H3.

The helper writes a plan from one short wish. The person reads it, changes a line or says in one sentence what should be different,
and only then is the video made. A plan is
{'look': English, 'steps': [{'from', 'to', 'zh', 'en'}], 'camera', 'sound', 'speech', 'music': {'zh', 'en'}}.
Every line has a name: 's0', 's1'... for the steps, and the names in LINES. A line without English was changed by the person and waits for it.
Plans of today also have 'who', the main subject in a few English words, 'auto', the camera line of the helper, which comes back when the person wants no movement of their own,
and 'own', the last camera line that the person wrote.
"""
import copy
import json
import re

from noctq_script import traditional

LINES = ('camera', 'sound', 'speech', 'music')
# What the camera can do, in Chinese and in English, as H3 followed it best. Each sentence has a second half that tells how a slow turn ends: without it H3 hardly moves.
CAMERAS = {
    'static': ('鏡頭不動', '', 'The camera holds a perfectly static shot', ''),
    'in': ('鏡頭往主角推近', '', 'The camera pushes in toward {who}', ''),
    'out': ('鏡頭從主角身邊拉遠', '', 'The camera pulls out, away from {who}', ''),
    'around': ('鏡頭繞著主角轉', '', 'The camera moves in an arc shot around {who}', ''),
    'left': ('鏡頭慢慢往左', '，主角移到畫面右邊，左邊多露出一些', 'The camera pans left at slow speed',
             ' until {who} is in the right third of the frame, still clearly visible, and a little more of the place at the left has come into view'),
    'right': ('鏡頭慢慢往右', '，主角移到畫面左邊，右邊多露出一些', 'The camera pans right at slow speed',
              ' until {who} is in the left third of the frame, still clearly visible, and a little more of the place at the right has come into view'),
    'up': ('鏡頭慢慢往上', '，主角移到畫面下半部，上面多露出一些', 'The camera tilts up at slow speed',
           ' until {who} is in the lower half of the frame, still clearly visible, and a little more of what is above {who} has come into view'),
    'down': ('鏡頭慢慢往下', '，主角移到畫面上半部，下面多露出一些', 'The camera tilts down at slow speed',
             ' until {who} is in the upper half of the frame, still clearly visible, and a little more of what is below, right in front of {who}, has come into view'),
}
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

The camera: {camera}
The sound: one steady sound of the place, then the sound of each movement, recorded loudly and close.
Somebody speaks only when the wish gives the words. Then "en" is, for example: At 2.5 seconds the young woman with a soft voice (S1) says: <d>[Chinese] the words, unchanged</d>
Music only when the wish asks for it: instruments, tempo and how it changes.
Keep every detail of the wish. Write only what can be seen or heard, and never say what is absent."""
SYSTEM = """You plan a short video for the model MiniMax H3 from one short wish. {beginning} The person reads your plan in Traditional Chinese, the model reads your English.

""" + MOVES + """

Answer with this JSON and nothing else:
{"look": "the style, the framing, who is there and the place, English, at most two sentences",
 "who": "the main subject in two to four English words, for example: the young woman",
 "steps": [{"from": 0, "to": 1.5, "zh": "這一步發生什麼，繁體中文，30 到 60 字", "en": "the same step in English, 35 to 60 words"}],
 "camera": {"zh": "繁體中文，一句", "en": "one sentence, for example: The camera pushes in toward the young woman."},
 "sound": {"zh": "繁體中文，一兩句", "en": "two or three sentences"},
 "speech": {"zh": "", "en": ""},
 "music": {"zh": "", "en": ""}}"""
# When the person has not chosen, the helper does. It tells a movement in the same words that the table has.
FREE = 'one movement that suits the action, in one plain sentence. When the person names a movement of the camera, its size or its speed, the sentence says exactly that. It holds still only when much moves. '
SIDES = ('A camera that goes left, right, up or down goes slowly unless the person names another speed, and the sentence says at which side of the frame the subject ends and what comes into view, for example: ',
         'A camera that goes left, right, up or down goes slowly unless the person names another speed, for example: ')
CHOSEN = 'the person has chosen its movement: {line} The workbench writes this line. Choose steps that go well with this movement.'
STAYS = 'the person has chosen its movement: {line} This line stays the same unless the person asks for another camera now. Another one is '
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
- "who" is the main subject in two to four English words. When the main subject becomes another one, answer with "who" too.
- A line whose "en" is empty was written by the person: answer with its English, and keep its "zh" as it is.
- Leave out every line that stays the same."""


def ways(seconds):
    return '3 or 4' if seconds <= 6 else '5 or 6'


def aim(choice, who='', ending=False):
    """The line of the camera for one of CAMERAS, or an empty one. ending: a last picture says already how the video ends."""
    zh, zh_end, en, en_end = CAMERAS.get(choice, ('',) * 4)
    if not zh:
        return {'zh': '', 'en': ''}
    return {'zh': zh + ('' if ending else zh_end) + '。', 'en': (en + ('' if ending else en_end) + '.').replace('{who}', who or 'the main subject')}


def says(text, choice):
    """Whether an English text still has the movement of the choice."""
    return bool(choice) and CAMERAS[choice][2].split(' {who}')[0] in text


def _camera(choice, ending, who='', later=False):
    """What the helper is told about the camera. later: the plan is there already, and only some of it changes."""
    line = aim(choice, who, ending)['en']
    if choice and not later:
        return CHOSEN.replace('{line}', line)
    bare = ' '.join(aim(name, 'the young woman')['en'] for name in ('static', 'in', 'out', 'around'))
    return (STAYS.replace('{line}', line) if choice else '') + FREE + 'For example: ' + bare + ' ' + SIDES[ending] + aim('left', 'the young woman', ending)['en']


def system(seconds, picture=True, onward=False, ending=False, poses=False, camera=''):
    if onward:
        begins = GOES_ON + (ONWARD_TO if ending else '')
    else:
        begins = BOTH if picture and ending else FIRST if picture else LAST if ending else NOTHING
    text = re.sub(r'\n "camera": .*', '', SYSTEM) if camera else SYSTEM
    return (text + (SHEET if poses else '')).replace('{beginning}', begins).replace('{camera}', _camera(camera, bool(ending))).replace('{seconds}', f'{seconds:g}').replace('{count}', ways(seconds))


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


def _who(value):
    """The name goes into the middle of a sentence."""
    return re.sub(r'^(?:the|an?)\s+', 'the ', _text(value).rstrip('.,; '), flags=re.I)


def read(text, seconds, request='', camera='', ending=False):
    """The plan in an answer, or None when it is something else, for example that the model will not. camera: what the person has chosen of CAMERAS."""
    got = _json(text)
    rows = got.get('steps') if got else None
    steps = [{**_line(row, request), 'from': row.get('from'), 'to': row.get('to')} for row in rows if isinstance(row, dict)] if isinstance(rows, list) else []
    steps = [row for row in steps if row['en']]
    if not steps:
        return None
    plan = {'look': _text(got.get('look')), 'who': _who(got.get('who')), 'steps': _times(steps, seconds), **{name: _line(got.get(name), request) for name in LINES}}
    plan['auto'] = aim('') if camera else dict(plan['camera'])
    return aimed(plan, camera, ending) if camera else plan


def aimed(plan, choice, ending=False):
    """The plan with another movement of the camera. Nobody is asked, so it is there at once. choice: one of CAMERAS, or '' for the line that the helper wrote."""
    after = copy.deepcopy(plan)
    after.setdefault('auto', dict(plan['camera']))  # A plan from before the choices.
    if plan.get('own', {}).get('zh') == plan['camera']['zh']:
        after['own'] = dict(plan['camera'])  # Its English may have come meanwhile.
    after['camera'] = aim(choice, plan.get('who', ''), ending) if choice else dict(after['auto'])
    return after


def told(plan):
    """The words as H3 was trained on them."""
    en = lambda line: line['en'] or line['zh']
    # Behind a full description of the action H3 follows such a movement late or hardly, so it stands in front as well. Measured on 2026-12-27.
    first = en(plan['camera']) if any(c[3] and en(plan['camera']).startswith(c[2] + ' until ') for c in CAMERAS.values()) else ''
    said = ' '.join(filter(None, [first, plan['look'], *(f"From {s['from']:g} to {s['to']:g} seconds, {en(s)}" for s in plan['steps']), en(plan['speech']), en(plan['camera'])]))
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
            mine = after.get('own') if name == 'camera' else None
            row.update(mine if mine and mine['zh'] == zh else {'zh': zh, 'en': ''})
            if name == 'camera' and zh:
                after['own'] = dict(row)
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
    shown = {'look': plan['look'], 'who': plan.get('who', ''), 'steps': [{'n': n + 1, **step} for n, step in enumerate(plan['steps'])], **{name: plan[name] for name in LINES}}
    want = f'What the person wants: {say}' if say else 'Nothing else changes: only write the English that is missing.'
    return f'The wish of the video: {wish}\nThe plan now:\n{json.dumps(shown, ensure_ascii=False)}\n{want}'


def change(seconds, ending=False, camera='', who=''):
    return CHANGE.replace('{camera}', _camera(camera, bool(ending), who, later=True)).replace('{seconds}', f'{seconds:g}').replace('{count}', ways(seconds))


def english(plan, answer, own):
    """(the plan with the English of the lines in own, the names of those that have it now). Nobody asked for more, so whatever else is in the answer is left out. None: no plan came back."""
    got = _json(answer)
    if got is None:
        return None, []
    after, count = copy.deepcopy(plan), len(plan['steps'])
    rows = [r for r in got['steps'] if isinstance(r, dict)] if isinstance(got.get('steps'), list) else []
    if got.get('all') is True and len(rows) != count:
        rows = []  # Other steps than those of the person: their numbers mean something else.
    said = {**{f"s{row['n'] - 1 if type(row.get('n')) is int else at}": row for at, row in enumerate(rows)}, **{name: got.get(name) for name in LINES}}
    for name in own:
        if isinstance(said.get(name), dict):
            line(after, name)['en'] = _text(said[name].get('en'))
    return after, [name for name in own if line(after, name)['en']]


def merged(plan, answer, seconds, camera='', ending=False):
    """(the plan with the lines of the answer, the names of those that changed). camera: what the person has chosen of CAMERAS. None: no plan came back."""
    got = _json(answer)
    if got is None:
        return None, []
    after, moved = copy.deepcopy(plan), False
    rows = [r for r in got['steps'] if isinstance(r, dict)] if isinstance(got.get('steps'), list) else []
    if got.get('all') is True and rows:
        fresh = read(json.dumps({'steps': rows}), seconds)
        if fresh:
            after['steps'] = fresh['steps']
    else:
        for row in rows:
            n = row.get('n')
            if type(n) is not int or not 0 < n <= len(after['steps']):
                continue
            old = after['steps'][n - 1]
            if row.get('zh') or row.get('en'):
                old.update(_line(row))
            for side in ('from', 'to'):
                if type(row.get(side)) in (int, float):
                    old[side], moved = row[side], True
        if moved:
            _times(after['steps'], seconds)
    if _who(got.get('who')):
        after['who'] = _who(got['who'])
    chosen = aim(camera, after.get('who', ''), ending)
    if camera and after.get('who') != plan.get('who'):
        after['camera'] = dict(chosen)  # The same movement, around somebody else.
    for name in LINES:
        if isinstance(got.get(name), dict):
            new = _line(got[name])
            if name == 'camera' and new != after[name]:
                if camera and new['en'] == chosen['en']:
                    continue  # The helper only repeats the line that was chosen.
                if after.get('own', {}).get('zh') != new['zh']:  # Else it is only the English for the person's own line.
                    after['auto'] = dict(new)
                    after.pop('own', None)
            after[name] = new
    if _text(got.get('look')):
        after['look'] = _text(got['look'])
    before = {json.dumps(s, sort_keys=True) for s in plan['steps']}
    changed = [name for name in names(after) if (after[name] != plan[name] if name in LINES else json.dumps(line(after, name), sort_keys=True) not in before)]
    return after, changed
