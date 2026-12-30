"""Descriptions in English. The questions are asked in English then, and so are the answers.

The rest of the program thinks in Chinese labels and full-width marks. So an answer is brought into that form when it comes in, with its words left in English,
and a description gets the marks of English when it is kept."""
import re

# The parts of the questions that hold Chinese words or ask for Chinese, and what stands there instead.
ENGLISH = {
    'You look closely at one picture and answer questions about it in Traditional Chinese as used in Taiwan.':
        'You look closely at one picture and answer questions about it in English.',
    'Left and right are always the sides of the picture as we see it, for hands and arms too: 畫面左側的手握著杯把, never 左手 or 右手. ':
        'Left and right are always the sides of the picture as we see it, for hands and arms too: the hand on the left side holds the cup by its handle, never his left hand or her right hand. ',
    '手腳：in two to six short phrases where the arms and legs that can be seen point and how elbows and knees are bent, such as 畫面左側的手臂向上舉過頭 or 畫面右側的膝蓋彎成直角\n':
        'Limbs: in two to six short phrases where the arms and legs that can be seen point and how elbows and knees are bent, such as the arm on the left side raised above the head or the knee on the right side bent at a right angle\n',
    '別人的手：from which side of the picture it comes in, and what it does, such as 別人的手從畫面左側伸進來. Its sleeve belongs to it and not to the person\n':
        "Somebody else's hand: from which side of the picture it comes in, and what it does, such as somebody else's hand reaching in from the left. Its sleeve belongs to it and not to the person\n",
    'Answer with one line: the numbers of those phrases with ， between them. When there is none answer only 無.':
        'Answer with one line: the numbers of those phrases with commas between them. When there is none answer only none.',
    'What fits none of the lines goes into one more line at the end, 補充：.':
        'What fits none of the lines goes into one more line at the end, More:.',
    'You look closely at one picture for the training of an image model. Answer in Traditional Chinese as used in Taiwan, with these nine lines: a label, ：, and one short phrase. ':
        'You look closely at one picture for the training of an image model. Answer in English only, with these nine lines: a label, a colon, and one short phrase. ',
    'You look closely at one picture for the training of an image model. Answer in Traditional Chinese as used in Taiwan, with the lines below: a label, ：, and four to seven short phrases with ， between them. ':
        'You look closely at one picture for the training of an image model. Answer in English only, with the lines below: a label, a colon, and four to seven short phrases with commas between them. ',
    'The phrases are joined without their labels later, so each one must be clear by itself, such as 黑色短髮 or 棕色眼睛看著畫面左下方. Say only what can be seen. Write 無 for what is not in the picture.\n':
        'The phrases are joined without their labels later, so each one must be clear by itself, such as short black hair or brown eyes looking to the lower left. Say only what can be seen. Write none for what is not in the picture.\n',
    'The phrases are joined without their labels later, so each one must be clear by itself, such as 額前的黑色短髮分成幾束 or 棕色眼睛看著畫面左下方. ':
        'The phrases are joined without their labels later, so each one must be clear by itself, such as short black hair parted into a few strands at the forehead or brown eyes looking to the lower left. ',
    'Write fewer when there is nothing more to see. Never guess, and never tell what is missing or hidden: no 無眼鏡, no 沒有雲 and no 看不到左手. ':
        'Write fewer when there is nothing more to see. Never guess, and never tell what is missing or hidden: no "no glasses", no "no clouds" and no "left hand not visible". ',
    'A line with nothing to see gets the single word 無.\n':
        'A line with nothing to see gets the single word none.\n',
    '人物：who it is, such as 一位少年, 一位年輕女性 or 兩位老人, and what they are doing\n':
        'Person: who it is, such as a boy, a young woman or two old men, and what they are doing\n',
    '景別：how close the view is, and from which side\n':
        'Framing: how close the view is, and from which side\n',
    '頭髮：colour, length and shape\n':
        'Hair: colour, length and shape\n',
    '眼睛：colour, and where they look\n':
        'Eyes: colour, and where they look\n',
    '表情：eyebrows, mouth and cheeks, and the mood that they show\n':
        'Expression: eyebrows, mouth and cheeks, and the mood that they show\n',
    '姿勢：how body and head are turned, and what each hand does or holds\n':
        'Pose: how body and head are turned, and what each hand does or holds\n',
    '衣服：every piece with its colour\n':
        'Clothes: every piece with its colour\n',
    '背景：place, objects and colours\n':
        'Background: place, objects and colours\n',
    '光線：time of day, and where the light comes from\n':
        'Light: time of day, and where the light comes from\n',
    '人物：who it is, such as 一位少年, 一位年輕女性 or 兩位老人, the build, and what they are doing\n':
        'Person: who it is, such as a boy, a young woman or two old men, the build, and what they are doing\n',
    '景別：how close the view is, from which side and height, and where in the picture every person is\n':
        'Framing: how close the view is, from which side and height, and where in the picture every person is\n',
    '頭髮：colour, length, shape, how it parts, and how the strands at the forehead, ears and neck lie\n':
        'Hair: colour, length, shape, how it parts, and how the strands at the forehead, ears and neck lie\n',
    '眼睛：colour, shape, how far they are open, and where they look\n':
        'Eyes: colour, shape, how far they are open, and where they look\n',
    '姿勢：how body, shoulders, neck and head of every person are turned, to which side of the picture the body faces, and what their weight rests on or what they lean on\n':
        'Pose: how body, shoulders, neck and head of every person are turned, to which side of the picture the body faces, and what their weight rests on or what they lean on\n',
    '的手：only when a hand can be seen there: what it does, touches, holds or supports, and how the fingers lie and bend\n':
        ' hand: only when a hand can be seen there: what it does, touches, holds or supports, and how the fingers lie and bend\n',
    '衣服：every piece with its colour, material and pattern\n':
        'Clothes: every piece with its colour, material and pattern\n',
    '細節：collar, buttons, seams, cuffs, prints and folds of the clothes\n':
        'Details: collar, buttons, seams, cuffs, prints and folds of the clothes\n',
    '配件：glasses, jewellery, hats, bags and what else is worn\n':
        'Accessories: glasses, jewellery, hats, bags and what else is worn\n',
    '背景：the place, its walls, floor or sky, and their colours\n':
        'Background: the place, its walls, floor or sky, and their colours\n',
    '近處：what is in front of or beside the person, with its colour and place\n':
        'Near: what is in front of or beside the person, with its colour and place\n',
    '遠處：what is behind, with its colour and place\n':
        'Far: what is behind, with its colour and place\n',
    '光線：time of day, weather, where the light comes from, and what it falls on\n':
        'Light: time of day, weather, where the light comes from, and what it falls on\n',
    'You look closely at one picture for the training of an image model. The request holds a description that is already there, in Traditional Chinese as used in Taiwan. ':
        'You look closely at one picture for the training of an image model. The request holds a description that is already there. Answer in English only. ',
    'Every phrase is clear by itself, such as 衣領的邊緣有一圈細縫線. Never repeat, never guess, and never tell what is missing or hidden. ':
        'Every phrase is clear by itself, such as a line of fine stitches along the edge of the collar. Never repeat, never guess, and never tell what is missing or hidden. ',
    'You look closely at one picture for the training of an image model. The request holds its description in Traditional Chinese as used in Taiwan, and what a person wants changed in it. ':
        'You look closely at one picture for the training of an image model. The request holds its description, and what a person wants changed in it. ',
    'Answer with the whole description, changed that way, in one paragraph of short phrases with ， between them. ':
        'Answer with the whole description, changed that way, in English only, in one paragraph of short phrases with commas between them. ',
    'Answer with one line for each rule: its number, ｜, and 有 when the description does everything that the rule says, or when the rule cannot apply to this picture. A wish for the first or the last phrase, or for certain words, is only done when they stand exactly there. ':
        'Answer with one line for each rule: its number, ｜, and yes when the description does everything that the rule says, or when the rule cannot apply to this picture. A wish for the first or the last phrase, or for certain words, is only done when they stand exactly there. ',
    'Otherwise write in a few words of Traditional Chinese as used in Taiwan what the description still has to say, or what has to go from it.':
        'Otherwise write in a few English words what the description still has to say, or what has to go from it.',
    'in a few words of Traditional Chinese as used in Taiwan. Write 看不到 when it is cut off, covered or not there.':
        'in a few English words. Write not visible when it is cut off, covered or not there.',
    'Merge them into one line in Traditional Chinese as used in Taiwan: short points of two to eight characters with ， between them, such as 髮色，髮型，視線方向，衣服材質. ':
        'Merge them into one line in English: short points of one to three words with commas between them, such as hair colour, hair style, eye direction, clothing material. ',
    'A point is covered when any phrase tells something about it, even a little. Answer with one line: the points that are not covered, written as in the checklist, with ， between them. When all are covered answer only 無.':
        'A point is covered when any phrase tells something about it, even a little. Answer with one line: the points that are not covered, written as in the checklist, with commas between them. When all are covered answer only none.',
    'You look closely at one picture for the training of an image model. For each point of the request write one line: the point, ｜, and one short phrase of five to fifteen characters in Traditional Chinese as used in Taiwan. ':
        'You look closely at one picture for the training of an image model. For each point of the request write one line: the point, ｜, and one short English phrase of three to ten words. ',
    'The phrase names its subject and says what is seen, such as 棕色眼睛看著畫面左下方. Write 無 when it is not in the picture. Never guess. Never write 微微, 自然, 柔和 or 清晰. ':
        'The phrase names its subject and says what is seen, such as brown eyes looking to the lower left. Write none when it is not in the picture. Never guess. Never write slightly, natural, soft or clear. ',
    'Which of them only say once more what another one says already, such as 雙眼直視前方 and 目光平視正前方? ':
        'Which of them only say once more what another one says already, such as eyes looking straight ahead and gazing at the viewer? ',
    'Phrases about the same thing with another detail do not count: 白色長袖襯衫 and 襯衫領口敞開 tell two things. ':
        'Phrases about the same thing with another detail do not count: a white long-sleeved shirt and an open shirt collar tell two things. ',
    'another direction, side, colour, number, shape or object, such as 雙眼看著畫面左下方 and 目光看向鏡頭? ':
        'another direction, side, colour, number, shape or object, such as eyes looking to the lower left and gazing at the viewer? ',
    'with ｜ between them, such as 3｜17. When there is none answer only 無.': 'with ｜ between them, such as 3｜17. When there is none answer only none.',
    'Answer in Traditional Chinese as used in Taiwan, with the lines below: a label, ：, and short phrases with ， between them. ':
        'Answer in English only, with the lines below: a label, a colon, and short phrases with commas between them. ',
    'Answer in Traditional Chinese as used in Taiwan, with the lines below: a label, ：, and one or two short phrases with ， between them. ':
        'Answer in English only, with the lines below: a label, a colon, and one or two short phrases with commas between them. ',
    'Answer with one line: their numbers with ， between them. When the description tells all of them answer only 無.':
        'Answer with one line: their numbers with commas between them. When the description tells all of them answer only none.',
    'A thing that you cannot name is told by the colour and shape that it seems to have, such as 深色的長條物. ':
        'A thing that you cannot name is told by the colour and shape that it seems to have, such as a long dark thing. ',
    'Answer in Traditional Chinese as used in Taiwan, with one line for each number: its number, ｜, and short phrases with ， between them about what can clearly be seen there: ':
        'Answer in English only, with one line for each number: its number, ｜, and short phrases with commas between them about what can clearly be seen there: ',
    'Every phrase is clear by itself. A phrase about a hand begins with what the request calls it, such as 畫面左側的手握著杯把. ':
        'Every phrase is clear by itself. A phrase about a hand begins with what the request calls it, such as the hand on the left side holds the cup by its handle. ',
    # What the program itself says in a request.
    '事實：\n': 'Facts:\n',
    '每一張圖的描述都要照這個要求寫：': 'Every description has to follow this wish: ',
    '已經寫好的描述：': 'The description that is already there: ',
    '現在的描述：': 'The description now: ',
    '這個人要改的：': 'What this person wants changed: ',
    '這個人對每一張圖的要求：': 'What this person wants in every description: ',
    '這個人對這張圖說過：': 'About this picture the person said: ',
    '這個人對這張圖另外說過：': 'About this picture the person also said: ',
    '這張圖原本的描述，只供參考，和圖片不同的不要照寫：': 'The description that this picture had before. It is only something to go by, so leave out what the picture does not show: ',
    '。這一句最優先，和要求不同的地方照這一句。': '. This comes first. Where the rules differ from it, follow this.',
    '這幾句一字不改：': 'Keep these phrases word for word: ',
    '要求：\n': 'Rules:\n',
    '\n描述：': '\nDescription: ',
    '\n第一句：': '\nFirst phrase: ',
    '\n最後一句：': '\nLast phrase: ',
}
AMOUNT = 'Answer with one line: More:, and then {} to {} short phrases with commas between them. '
POINT = ('Find the head of every person in the picture, and every human hand of which the palm or the fingers can be seen. A hand in a pocket, or behind hair, clothes or things, '
         'with no palm and no fingers in sight, does not count. Label the feet and paws of animals "animal paw".\nAnswer with a JSON array only, with coordinates from 0 to 1000:\n'
         '[{"label":"head","bbox_2d":[x1,y1,x2,y2]},{"label":"hand","bbox_2d":[x1,y1,x2,y2]}]')
THERE = 'This is a small part of a picture. Can the palm or the fingers of a human hand be seen in it? Folds of clothes, arms and elbows do not count. Answer with one word: yes or no.'
WHOSE = ('The request tells where some hands are, numbered from left to right, with coordinates from 0 to 1000. Follow each of them back along the wrist and the forearm. Whose body does it belong to?\n'
         'Answer with one line for each hand: its number, ｜, and the answer. Take one of the answers at the end of the request. '
         'A hand that reaches in from the edge of the picture and belongs to nobody who is in it is somebody else\'s.')
BODY = ('A program measured the pose of this person. Left and right are the sides of the picture. Write the pose and the limbs in natural short phrases that go by these lines. '
        'Not every line has to be told, and neither the program nor the measuring is mentioned. Where they do not fit the picture, go by the picture:\n')
BOXES = {'head': '頭', 'hand': '手', 'animal paw': '動物的腳'}
ANSWERS = 'Look closely at the picture and answer everything in English.', 'Answer in English only, without a single Chinese character. Look closely at the picture and answer everything.'
CHANGED_SO = 'Look closely at the picture, change what this person wants changed, and write the whole description in English.', 'In English only, without a single Chinese character: change what this person wants changed, and write the whole description.'
ENGLISH |= {f'畫面{here}側的手：only when a hand can be seen there: what it does, touches, holds or supports, and how the fingers lie and bend': f'Hand on the {there}: only when a hand can be seen there: what it does, touches, holds or supports, and how the fingers lie and bend'
            for here, there in (('左', 'left'), ('右', 'right'))}  # The whole line, or a shorter entry changes a part of it first.
LABELS = {'limbs': '手腳', 'person': '人物', 'people': '人物', 'framing': '景別', 'hair': '頭髮', 'eyes': '眼睛', 'expression': '表情', 'pose': '姿勢', 'hand on the left': '畫面左側的手', 'hand on the right': '畫面右側的手',
          "somebody else's hand": '別人的手', 'somebody else’s hand': '別人的手', 'left hand': '畫面左側的手', 'right hand': '畫面右側的手', 'clothes': '衣服', 'clothing': '衣服', 'details': '細節', 'accessories': '配件', 'background': '背景', 'near': '近處', 'far': '遠處',
          'light': '光線', 'lighting': '光線', 'more': '補充'}
POINTS = 'person, framing, hair colour, hair style, eye colour, eye direction, expression, body pose, head direction, hands, clothing colour, clothing material, clothing details, accessories, place, background objects, background colours, time of day, light direction'
_LABEL = re.compile(r'^([\s*#>•·–—\-\d.、)）]*)(' + '|'.join(sorted(map(re.escape, LABELS), key=len, reverse=True)) + r')[\s*]*[:：][\s*]*', re.IGNORECASE)
_NUMBER = re.compile(r'^\s*\d+\s*[.、)）]*\s*(?:[｜|]\s*)?')
_HEADING = re.compile(r'^\s*(?:here is |this is )?(?:the )?(?:whole |new |changed |updated |revised )*description[^,:：]{0,30}[:：]\s*', re.IGNORECASE)
_NOTHING = re.compile(r'(?:none|nothing|n/?a|unknown|(?:it is |is |are )?(?:not|cannot be|can\'t be|can’t be) (?:visible|seen|shown|clear|in (?:the )?(?:picture|frame|view|sight)).*'
                      r'|no (?!parking|smoking|entry|exit)[\w -]+|.*\b(?:not visible|not seen|out of (?:frame|view|sight)|cannot be seen|can\'t be seen))', re.IGNORECASE)
_YES = re.compile(r'(?:yes|ok|okay|done|followed|fulfilled|n/?a|not applicable)\b(?!.*\b(?:but|missing|remove|must|should|needs?|still|however)\b).*', re.IGNORECASE)
# A point ends a phrase, but not before a number and not behind a title: No. 7, Mr. Li, Mt. Fuji.
_SPLIT = re.compile(r'\s*(?:[,，;；]|(?<!\bMr)(?<!\bMrs)(?<!\bMs)(?<!\bDr)(?<!\bSt)(?<!\bMt)\.(?!\s*\d)(?=\s|$)|。)\s*')


def _marked(text):
    """The phrases with the marks that the program goes by. One that tells of nothing becomes 無."""
    return '，'.join('無' if _NOTHING.fullmatch(p) else p for p in (p.strip(' *"“”') for p in _SPLIT.split(text)) if p)


def labelled(line):
    """A line with one of the labels in English, with the label that the program goes by."""
    m = _LABEL.match(line)
    return f'{LABELS[m[2].lower()]}：{line[m.end():]}' if m else line


def taken(answer, rules=False):
    """An answer in English as the rest of the program reads it. rules: every line says yes, or what is still to be done."""
    lines = []
    for line in answer.splitlines():
        if not line.strip():
            continue
        line = _HEADING.sub('', line)
        if m := _LABEL.match(line):
            lines.append(f'{LABELS[m[2].lower()]}：{_marked(line[m.end():])}')
        elif (m := _NUMBER.match(line)) and m[0].strip():
            head, said = m[0], line[m.end():].strip()
            if rules:
                said = '有' if _YES.fullmatch(said.split('｜')[-1].strip()) else said
            else:
                said = '｜'.join(map(_marked, re.split('[｜|]', said)))
            lines.append(f'{head.strip()} {said}')
        else:
            lines.append('｜'.join(map(_marked, re.split('[｜|]', line))))
    return '\n'.join(lines)


def spelled(words):
    """A description with the marks of English."""
    return ', '.join(p.strip() for p in re.split('[，。；,;\n]+', words) if p.strip())
