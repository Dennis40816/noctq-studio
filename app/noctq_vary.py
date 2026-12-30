"""Several pictures of one request that do not look alike.

Another seed alone gives nearly the same text again: the helper takes what first comes to its mind. So every picture after the first one is told
where to go with what the request leaves open. The lists have lengths without a common divisor, so 420 pictures pass before a combination comes
back, and two pictures in a row differ in every line. Earlier texts are not shown to the helper, because a small model copies them."""
import re

CAMERA = ('far away: the main subject takes about a third of the height, and much of the place around it is seen',
          'close: the main subject is large in the frame, and two or three typical things beside and behind it still show clearly which place it is',
          'low, looking slightly up, with the main subject in the left third',
          'high, looking down at an angle, with the main subject in the right third',
          'at eye level from the side, with something large and out of focus very near to the camera')
LIGHT = ('warm low sun shortly before sunset, with long shadows',
         'the soft even light of an overcast day',
         'evening: the sky is dark blue and lamps are on',
         'bright sun around noon, with short clear shadows',
         'cool light shortly after sunrise, with thin mist far away',
         'sun that comes in patches through leaves, blinds or a window',
         'shortly after rain: everything is wet and reflects')
SURROUNDINGS = ('several things that belong to the place stand close to the main subject',
                'an open and tidy part of the place, with one large thing that is typical of it far behind',
                'three layers: something very near, something in the middle and something far away')
COLOURS = ('warm ones, such as ochre, brick red and cream', 'cool ones, such as slate blue, grey green and white',
           'quiet greys and browns, with one strong colour at a single spot', 'clear light ones, such as sky blue, mint and lemon')
# A subject that is cut out has no place around it, and a pattern has no camera.
VIEW = ('from the side', 'in a three-quarter view', 'from slightly above', 'from the front, turned a little', 'from slightly below')
MOTIFS = ('a few large motifs with space between them', 'many small motifs, close together', 'large and small motifs mixed',
          'motifs in loose diagonal rows', 'motifs that overlap a little')
OTHERS = ('what comes to mind second', 'something pretty that one does not expect first', 'the plainest kind')

# The same choices as somebody reads them below a picture, in the same order.
FIRST = '照原句'
NAMES = {CAMERA: ('遠景', '近景', '低角度', '高角度', '平視側面'),
         LIGHT: ('黃昏', '陰天', '入夜', '正午', '清晨薄霧', '斑駁陽光', '雨後'),
         SURROUNDINGS: ('周圍有東西', '開闊', '前中後三層'),
         COLOURS: ('暖色', '冷色', '灰棕加一個亮色', '明亮淺色'),
         VIEW: ('側面', '斜側面', '略為俯視', '微側的正面', '略為仰視'),
         MOTIFS: ('大圖案留白', '小圖案密集', '大小混合', '斜向排列', '圖案重疊')}

COLOURED = {None: 'The background, and clothes that the request does not describe, have', 'tile': 'The motifs and the ground have', 'none': 'Clothes that the request does not describe have'}

# What the request says about a line. Then the line is left out, whatever the helper would make of it.
SAYS = {
    'camera': re.compile(r'特寫|近景|近拍|近照|中景|遠景|遠處看|全景|全身|半身|胸像|大頭|俯|仰拍|仰視|仰角|鳥瞰|空拍|低角度|高角度|平視|廣角|長焦|微距|側面|側臉|正面|背面|背影|鏡頭|視角|構圖|置中|'
                         r'close.?up|(?:wide|long|medium|full|low|high|aerial|top|side|eye).{0,2}(?:shot|angle|view|body|level)|macro|bird.?s.eye|from (?:above|below|behind|the side)|camera|portrait|centred|centered', re.I),
    'light': re.compile(r'夜|晚|黃昏|日落|夕陽|暮|晨|早上|清早|日出|黎明|正午|中午|午後|下午|白天|陽光|日光|月|星空|燭|燈|霓虹|陰天|晴|雨|雪|霧|雷|逆光|背光|側光|光線|打光|'
                        r'night|evening|dusk|dawn|sunset|sunrise|morning|noon|midday|sunny|sunlight|moon|candle|lamp|lantern|neon|rain|snow|fog|mist|storm|overcast|backlit|lighting|golden hour', re.I),
    'surroundings': re.compile(r'背景|前景|白底|黑底|純色|空白|棚拍|攝影棚|background|foreground|backdrop|studio', re.I),
    'colours': re.compile(r'色調|色系|配色|主色|黑白|單色|水墨|素描|鉛筆|炭筆|剪影|膠片|底片|palette|monochrom|black.and.white|sepia|sketch|pencil|charcoal|silhouette|ink wash', re.I),
}
BEGIN = ('\nSeveral pictures are drawn from this request, and each one has to look clearly different. This is number {}. What the request says is fixed: '
         'its subjects and what they look like, their counts, actions, place, time, light, weather, framing, colours and medium. '
         'Only what is around the subjects and how they are seen goes this way, and each line counts only where the request leaves it open:')
# SAYS does not know every way of saying a thing, such as 天剛亮 for the time. So the writer, who reads the request, is told when a line counts.
UNLESS = ' (only where the request says nothing about {})'
# The writer gets the look of a breed wrong, and the image model knows it.
KNOWN = ('An animal, a plant or a thing that the request names is known to the image model. Call it by the name in the request, and say where it is and what it does. '
         'Do not describe its head, ears, coat, parts or colours beyond what the request says')
END = '\nWrite about this one picture only. Do not mention the others or its number.'

# The same change, asked for in another way. What an edit does not name stays as it is, so nothing is left open that could go another way.
EDIT = ('\nSeveral pictures are drawn from this edit request, each from another wording of it. This is number {}. Ask for exactly the same change as the request: '
        'nothing more, nothing less, with the same names, counts, colours, sides and places, and with everything that it wants to keep. Only the way of saying it differs: ')
EDIT_WAYS = ('say how the place looks when the change is done, as if one stood before it: what is seen there, in which position, and what it touches',
             'begin with the exact place in the picture and what is beside it. Then say what goes away from there, and what is there instead',
             'say it as an order with one short sentence for each thing that changes, the most important one first',
             'name the thing that changes first, then compare how it is now with how it is afterwards')


def _pick(choices, number):
    return choices[(number - 1) % len(choices)]


def _fixed(request, style):
    """Which of the lines the request decides itself. The words of a style can say how the light and the camera are."""
    return {name: bool(found.search(request) or style is not None and name in ('camera', 'light') and found.search(style)) for name, found in SAYS.items()}


def says(number, request, backdrop=None, style=None, most=2):
    """Short names of where direction() sends picture number, for the page. They tell what the helper was asked for, and not what the picture shows."""
    if not number:
        return [FIRST]
    fixed = _fixed(request, style)
    if backdrop == 'tile':
        lines = [MOTIFS]
    elif backdrop:
        lines = [] if fixed['camera'] else [VIEW]
    else:
        lines = [choices for name, choices in (('camera', CAMERA), ('light', LIGHT), ('surroundings', SURROUNDINGS)) if not fixed[name]]
    if style is None and not fixed['colours']:
        lines.append(COLOURS)
    return [_pick(NAMES[choices], number) for choices in lines[:most]]


def wording(number):
    """What the helper is told for picture number of an edit in several pictures, counted from 0."""
    return EDIT.format(number + 1) + _pick(EDIT_WAYS, number) + '.' + END if number else ''


def direction(number, request, backdrop=None, style=None):
    """What the helper is told for picture number of a batch, counted from 0. The first one is free, so it gets nothing.

    Every line is about what is around the subject, or about how it is seen. A line that could also mean the subject itself changes it:
    the built-in model then wrote about a grey Shiba with hanging ears.

    style: its own words can say how the light and the colours are. They count like the request."""
    if not number:
        return ''
    fixed = _fixed(request, style)
    lines = []
    if backdrop == 'tile':
        lines.append('The motifs: ' + _pick(MOTIFS, number) + UNLESS.format('their size and how they are arranged'))
    elif backdrop:
        lines += [] if fixed['camera'] else ['The main subject is seen ' + _pick(VIEW, number) + UNLESS.format('the side that it is seen from')]
    else:
        lines += [] if fixed['camera'] else ['The camera is ' + _pick(CAMERA, number) + UNLESS.format('the distance, the angle or the framing')]
        lines += [] if fixed['light'] else ['The light: ' + _pick(LIGHT, number) + UNLESS.format('the light, the time of day or the weather')]
        lines += [] if fixed['surroundings'] else ['The surroundings: ' + _pick(SURROUNDINGS, number) + UNLESS.format('the place, the background or what is around')]
    if style is None and not fixed['colours']:
        lines.append((COLOURED.get(backdrop) or COLOURED[None]) + ' these colours: ' + _pick(COLOURS, number) + UNLESS.format('their colours'))
    lines.append(('What people wear' if backdrop == 'none' else 'Small things nearby, and what people wear') + ' if the request does not say it: ' + _pick(OTHERS, number))
    if not backdrop:  # Alone on nothing, the subject is all that there is to describe.
        lines.append(KNOWN)
    return BEGIN.format(number + 1) + ''.join(f'\n- {line}.' for line in lines) + END
