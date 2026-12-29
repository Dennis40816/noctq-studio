"""Everything that a model is told for the descriptions of a training: in one place, so that the page can show it and the person can choose.

The first version is English with Chinese examples. The other one is Chinese all through, because the answers are."""
import re

import noctq_english

ONE_PICTURE = 'You look closely at one picture and answer questions about it in Traditional Chinese as used in Taiwan.'
SIDES = ('Left and right are always the sides of the picture as we see it, for hands and arms too: 畫面左側的手握著杯把, never 左手 or 右手. ')
# Asked how many hands there are, a model likes to tell of a second one. Asked to point at them, it finds those that are there. The other names keep paws out.
POINT = ('找出圖中人物的頭，以及每一隻看得到手掌或手指的人手。藏在口袋、頭髮、衣服或物品後面、看不到手掌和手指的手不算。動物的腳和爪子標成「動物的腳」。\n'
         '只輸出 JSON 陣列，座標是 0 到 1000 的相對座標：\n'
         '[{"label":"頭","bbox_2d":[x1,y1,x2,y2]},{"label":"手","bbox_2d":[x1,y1,x2,y2]}]')
# It points at the elbow of an arm that is held behind the back, and at the wrist above a pocket. Shown that place alone, it knows that there is no hand.
THERE = '這是從一張圖裁出來的一小塊。裡面看得到人手的手掌或手指嗎？衣服的皺摺、手臂和手肘都不算。只回答一個詞：看得到、看不到。'
# A description gave the sleeve of a hand that reached in from outside to the person, and the check found nothing wrong: the sleeve is there. Asked hand by hand, the model knows.
# The answers stand at the end of the request. With all of them in here, it took the hands of a viewer for those of the person, and it did not tell two persons apart.
WHOSE = ('圖中有幾隻手，位置在問題裡，由左到右編號，座標是 0 到 1000 的相對座標。每一隻都沿著手腕、前臂往回看，它接在誰的身上？\n'
         '每一隻回答一行：編號、｜、答案。答案只能從問題最後列出的挑一個。從畫面邊緣伸進來、沒有接到圖中人物身體的手，是別人的。')
# Two models looked at people who climb, jump and stand on one hand. They told 63 to 68 of 100 limbs right by themselves, and 81 with what SDPose had measured beside the picture.
BODY = '程式用骨架量出這個人的姿勢。左右是畫面的左右。姿勢和手腳照這些寫成自然的短句，不用每一項都寫，也不要提到程式和骨架。和圖不合的時候，以圖為準：\n'
LIMBS = '手腳：in two to six short phrases where the arms and legs that can be seen point and how elbows and knees are bent, such as 畫面左側的手臂向上舉過頭 or 畫面右側的膝蓋彎成直角\n'
OTHERS = '別人的手：from which side of the picture it comes in, and what it does, such as 別人的手從畫面左側伸進來. Its sleeve belongs to it and not to the person\n'
MIXED = ('The request holds numbered phrases from a description of this picture, and where hands of somebody else reach in from outside. '
         'Look at the picture for each phrase. Which of them give the hand, the arm, the sleeve or the movement of somebody else to the person in the picture? '
         'One that tells of such a hand, arm or sleeve and does not say whose it is counts too, such as an arm on the left in a black sleeve. '
         'Clothes that the person really wears do not count, and neither does a phrase that says itself that it is about somebody else. '
         'Answer with one line: the numbers of those phrases with ， between them. When there is none answer only 無.')
# The model in Ollama also tells of what must be there, such as a hem, a pocket or a floor. Told once more, and with those by name, it does so less, and it is done sooner.
EDGE = ('The picture ends at its edges, and things cover one another. Say nothing of what is cut off, covered or turned away, however likely it is: '
        'no hem, no pocket, no label, no floor and no second hand that is not in sight. ')
# Line by line it sees more and gets more right than in one paragraph. Shown its own old words, it only copied them, with their mistakes.
DESCRIBE = ('You look closely at one picture for the training of an image model. Answer in Traditional Chinese as used in Taiwan, with these nine lines: a label, ：, and one short phrase. '
            'The phrases are joined without their labels later, so each one must be clear by itself, such as 黑色短髮 or 棕色眼睛看著畫面左下方. Say only what can be seen. Write 無 for what is not in the picture.\n'
            '人物：who it is, such as 一位少年, 一位年輕女性 or 兩位老人, and what they are doing\n'
            '景別：how close the view is, and from which side\n'
            '頭髮：colour, length and shape\n'
            '眼睛：colour, and where they look\n'
            '表情：eyebrows, mouth and cheeks, and the mood that they show\n'
            '姿勢：how body and head are turned, and what each hand does or holds\n'
            '衣服：every piece with its colour\n'
            '背景：place, objects and colours\n'
            '光線：time of day, and where the light comes from\n'
            + SIDES + 'Never mention that it is a drawing, its style, its quality, brush work, shading or texture. No names, no age in numbers.')
RICH = ('You look closely at one picture for the training of an image model. Answer in Traditional Chinese as used in Taiwan, with the lines below: a label, ：, and four to seven short phrases with ， between them. '
        'The phrases are joined without their labels later, so each one must be clear by itself, such as 額前的黑色短髮分成幾束 or 棕色眼睛看著畫面左下方. '
        'Every phrase adds one more detail that can be seen, with its colour, shape, size or place, and none of them says the same thing twice. '
        'Write fewer when there is nothing more to see. Never guess, and never tell what is missing or hidden: no 無眼鏡, no 沒有雲 and no 看不到左手. '
        'A line with nothing to see gets the single word 無.\n%s'
        + SIDES + 'Never mention that it is a drawing, its style, its quality, brush work or shading. No names, no age in numbers.')
# One question for all of it gets short answers. The person comes first, and then what is worn and what is around.
LOOKS = (RICH % ('人物：who it is, such as 一位少年, 一位年輕女性 or 兩位老人, the build, and what they are doing\n'
                 '景別：how close the view is, from which side and height, and where in the picture the person is\n'
                 '頭髮：colour, length, shape, how it parts, and how the strands at the forehead, ears and neck lie\n'
                 '眼睛：colour, shape, how far they are open, and where they look\n'
                 '表情：eyebrows, mouth and cheeks, and the mood that they show\n'
                 '姿勢：how body, shoulders, neck and head are turned, and what they lean on\n'
                 '畫面左側的手：only when a hand can be seen there: what it does, touches or holds, and how the fingers lie\n'
                 '畫面右側的手：only when a hand can be seen there: what it does, touches or holds, and how the fingers lie\n'),
         RICH % ('衣服：every piece with its colour, material and pattern\n'
                 '細節：collar, buttons, seams, cuffs, prints and folds of the clothes\n'
                 '配件：glasses, jewellery, hats, bags and what else is worn\n'
                 '背景：the place, its walls, floor or sky, and their colours\n'
                 '近處：what is in front of or beside the person, with its colour and place\n'
                 '遠處：what is behind, with its colour and place\n'
                 '光線：time of day, weather, where the light comes from, and what it falls on\n'))
MORE = ('You look closely at one picture for the training of an image model. The request holds a description that is already there, in Traditional Chinese as used in Taiwan. '
                     'Answer with one line: 補充：, and then eight to twelve short phrases with ， between them. Each phrase tells one more thing that can be seen and that the description does not tell yet: '
                     'the shape of the face, ears, neck and shoulders, single strands and folds, materials, small things, what is at the edges of the picture, and where light and shadow fall. '
                     'Every phrase is clear by itself, such as 衣領的邊緣有一圈細縫線. Never repeat, never guess, and never tell what is missing or hidden. '
                     + SIDES + 'Never mention that it is a drawing, its style, its quality, brush work or shading. No names, no age in numbers.')
REVISE = ('You look closely at one picture for the training of an image model. The request holds its description in Traditional Chinese as used in Taiwan, and what a person wants changed in it. '
          'Answer with the whole description, changed that way, in one paragraph of short phrases with ， between them. '
          'What the person says about the picture is true, also when you see it in another way. A question or a doubt of the person means: look there again, and write what can really be seen. '
          'Every phrase that has nothing to do with the change stays word for word and in its place. One that no longer fits is changed too. '
          + SIDES + 'By yourself never mention that it is a drawing, its style, its quality, brush work or shading. '
          'But what the person asks for comes before all of these rules, and words that they give stand in the description just as they are. Answer with the description alone.')
WISH = ('\nThe request begins with what this person wants in every description. Follow it. Where it differs from the rules above, it comes first. ')
ANYWHERE = 'What fits none of the lines goes into one more line at the end, 補充：.'
LATER = 'What fits none of the lines is asked for in another question, so leave it out here.'
OBEY = ('The request holds the rules of a person for every description, by number, and one description of this picture. Go through the rules one by one and look in the words of the description, word for word. '
        'Answer with one line for each rule: its number, ｜, and 有 when the description does everything that the rule says, or when the rule cannot apply to this picture. A wish for the first or the last phrase, or for certain words, is only done when they stand exactly there. '
        'Otherwise write in a few words of Traditional Chinese as used in Taiwan what the description still has to say, or what has to go from it.')
# Told to say what they see before they judge, the models went past most mistakes: the built-in one found 8 of 40, the one in Ollama 2.
# Asked for one word, the built-in one finds 23. The one in Ollama is weighed by how sure it is of that word, and finds half of them.
JUDGE = ('You compare a description with its picture. The description comes in numbered phrases, and some of them are wrong. Look at the picture for each phrase. '
         'Answer with one line for each phrase: its number, ｜, and one word. 對 when the picture shows it, 錯 when the picture shows something else, '
         'or when it cannot be seen because it is cut off, covered or not there.')
INSTEAD = ('Each numbered phrase comes from a description of this picture and is probably wrong. For each of them answer with one line: its number, ｜, and what can really be seen there, '
           'in a few words of Traditional Chinese as used in Taiwan. Write 看不到 when it is cut off, covered or not there.')
# What the person said about all pictures and about this one stands at the beginning of a request then.
HEED = ('\nThe request begins with what this person says about the pictures. It is true, also when you see it in another way, and it comes before the rules above.')
COVERED = ' A point that this person does not want in the description counts as covered.'
# The same for JUDGE. It only takes doubts away. Off until its limits are measured with these words, because they were measured without them.
JUDGE_HEARS = False
JUDGE_HEED = ('\nThe request begins with what this person says about the pictures. It is true, also when you see it in another way: a phrase that says the same gets 對, and so does a name or a word that this person gave. '
              'It is no reason to call a phrase wrong that the picture shows.')
LIST = ('You prepare a checklist for people who describe pictures. The request holds the usual points, and maybe what this person wants in every description. '
        'Merge them into one line in Traditional Chinese as used in Taiwan: short points of two to eight characters with ， between them, such as 髮色，髮型，視線方向，衣服材質. '
        'What the person wants comes first, every thing on its own. What the person does not want is left out. Each point is one thing that can be seen, and none is there twice. '
        'Every line of the usual points gives one or two points and never more, so that the last lines, the background and the light, are in the list too. '
        'Never a point about the drawing style, the quality or the mood. Between 16 and 26 points. Answer with that line only.')
ABSENT = ('The request holds a checklist and a description in numbered phrases. Go by the words of the description alone, not by the picture. Which points of the checklist does the description say nothing about? '
          'A point is covered when any phrase tells something about it, even a little. Answer with one line: the points that are not covered, written as in the checklist, with ， between them. When all are covered answer only 無.')
SUPPLY = ('You look closely at one picture for the training of an image model. For each point of the request write one line: the point, ｜, and one short phrase of five to fifteen characters in Traditional Chinese as used in Taiwan. '
          'The phrase names its subject and says what is seen, such as 棕色眼睛看著畫面左下方. Write 無 when it is not in the picture. Never guess. Never write 微微, 自然, 柔和 or 清晰. ' + EDGE + SIDES +
          'Never mention that it is a drawing, its style, its quality, brush work or shading.')
# The look backwards, see corrected() in train_style.py. A check of a sentence that the model has in front of it tends to agree. So first it tells what it sees without the description,
# and then it points at the things that a doubted phrase names, without the sentence around them.
SIGHT = ('You look closely at one picture for the training of an image model. Tell everything that can be seen in it: every person and every thing, what each of them does or holds, and what is behind. '
         'Answer in Traditional Chinese as used in Taiwan, with one short phrase in each line and nothing else. Each phrase names its subject and is clear by itself, such as 一位少年坐在長椅上 or 畫面左側有一盞路燈. '
         'Never guess, and never tell what is missing or hidden. ' + EDGE + SIDES +
         'Never mention that it is a drawing, its style, its quality, brush work or shading. No names, no age in numbers.')
NOUNS = ('The request holds numbered phrases from a description of one picture. Go by their words alone. Which things does each phrase name that one could point at in the picture, such as an object, an animal, a piece of clothing or a part of the place? '
         'Persons and parts of the body do not count, and neither do light, weather, colours, poses, looks and moods. '
         'Answer with one line for each phrase that names such a thing: its number, ｜, and the shortest name of every such thing as it stands in the phrase, with ， between them, without colour, place or what is done with it. When no phrase names one answer only 無.')
LOCATE = ('The request holds names of things by number. Find each of them in the picture. Give one box for every number whose thing can be seen, with that number as its label, and none for a thing that is not in the picture.\n'
          'Answer with JSON alone, coordinates from 0 to 1000:\n'
          '[{"label":"1","bbox_2d":[x1,y1,x2,y2]}]')
# Several descriptions of one picture become one. What is true is settled phrase by phrase, and the last question only puts it into words.
CLASH = ('The request holds numbered phrases from several descriptions of one picture. Go by their words alone. Which of them tell of the same thing, but so that only one of them can be true: '
         'another direction, side, colour, number, shape or object, such as 雙眼看著畫面左下方 and 目光看向鏡頭? '
         'Phrases that can be true together do not count, and neither do phrases that say the same in other words. '
         'Answer with one line for each case: the numbers of its phrases with ｜ between them, such as 3｜17. When there is none answer only 無.')
# The facts are compared before the last question, but what is written there and what is added after it say some things again: 目光直視前方 and 眼神平視正前方.
SAME = ('The request holds the numbered phrases of one description. Go by their words alone. Which of them only say once more what another one says already, such as 雙眼直視前方 and 目光平視正前方? '
        'Phrases about the same thing with another detail do not count: 白色長袖襯衫 and 襯衫領口敞開 tell two things. '
        'Answer with one line for each case: the numbers of its phrases with ｜ between them, such as 3｜17. When there is none answer only 無.')
FINAL = ('You look closely at one picture for the training of an image model. The request holds facts about it, by number. They come from several descriptions, and each of them was compared with the picture. '
         'Write the finished description with these facts. %s'
         'Facts that say the same become one phrase with the details of all of them. Where two facts cannot both be true, look at the picture and write the one that it shows. '
         'Keep the words of the facts where you can, and add nothing that is not in them. '
         'The phrases are joined without their labels later, so each one must be clear by itself, such as 額前的黑色短髮分成幾束 or 棕色眼睛看著畫面左下方. '
         'A line with nothing to see gets the single word 無.\n%s' + SIDES)
FORMS = {'rich': 'Answer in Traditional Chinese as used in Taiwan, with the lines below: a label, ：, and short phrases with ， between them. Every fact belongs in one of the lines, and none of its details gets lost. ',
         'usual': 'Answer in Traditional Chinese as used in Taiwan, with the lines below: a label, ：, and one or two short phrases with ， between them. Take the facts that matter most for each line. '}
LOST = ('The request holds numbered facts and a description of one picture. Go by the words alone, not by the picture. Which of the facts does the description not tell, not even in other words? '
        'Answer with one line: their numbers with ， between them. When the description tells all of them answer only 無.')


def final(chosen, brief=False):
    """The question for the finished description. Its lines are those that every description is written with. brief: the person wants it short, so it cannot hold every fact."""
    look = ''.join(LOOKS) if chosen['描述長度'] == 'rich' else DESCRIBE
    return FINAL % (FORMS['usual' if brief else chosen['描述長度']], ''.join(re.findall('(?m)^[^：\n ]{2,8}：.+\n', look)))


def finals(chosen):
    """The same for the page, with the sentence that stands there instead when the person wants it short."""
    return (final(chosen) + WISH, *([FORMS['usual']] if chosen['描述長度'] == 'rich' else []))


# ---------- the same in Chinese ----------
# The answer is Chinese, so a question that is all Chinese does not pull it into another language. Every piece stands here once, and a prompt that is put together from several is translated piece by piece.
# The signs that the program reads stay as they are: ：, ，, ｜, 無, 對, 錯 and 補充.
CHINESE = {
    ONE_PICTURE: '你會仔細看一張圖片，用台灣的繁體中文回答和它有關的問題。',
    SIDES: '左右一律指我們看到的畫面兩側，手和手臂也一樣：寫「畫面左側的手握著杯把」，不要寫「左手」或「右手」。',
    LIMBS: '手腳：看得到的手臂和腿朝哪裡，手肘和膝蓋怎麼彎，寫二到六個短句，例如「畫面左側的手臂向上舉過頭」或「畫面右側的膝蓋彎成直角」\n',
    OTHERS: '別人的手：從畫面哪一側伸進來，正在做什麼，例如「別人的手從畫面左側伸進來」。它的袖子是它的，不是人物的\n',
    'The request holds numbered phrases from a description of this picture, and where hands of somebody else reach in from outside. ': '問題裡有這張圖的編號短句，也寫了別人的手從哪裡伸進來。',
    'Look at the picture for each phrase. Which of them give the hand, the arm, the sleeve or the movement of somebody else to the person in the picture? ':
        '每一句都對照圖片看。哪些短句把別人的手、手臂、袖子或動作，寫成圖中人物的？',
    'One that tells of such a hand, arm or sleeve and does not say whose it is counts too, such as an arm on the left in a black sleeve. ': '寫到這種手、手臂或袖子，卻沒說是誰的，也算，例如「左側的手臂穿著黑色長袖」。',
    'Clothes that the person really wears do not count, and neither does a phrase that says itself that it is about somebody else. ': '人物身上真的穿著的衣服不算，已經寫明是別人的短句也不算。',
    'Answer with one line: the numbers of those phrases with ， between them. When there is none answer only 無.': '回答一行：這些短句的編號，用「，」隔開。沒有時只回答「無」。',
    EDGE: '圖片到邊緣就結束，東西也會互相遮住。被裁掉、被遮住或背對我們的部分，再怎麼可能存在也不要寫：不寫下襬、口袋、標籤、地板，也不寫看不到的另一隻手。',
    WISH: '\n問題的開頭是這個人對每一段描述的要求。請照做。和上面的規則不同時，以這個人的要求為準。',
    ANYWHERE: '放不進任何一行的內容，寫在最後多出來的一行「補充：」。',
    LATER: '放不進任何一行的內容會另外再問，這裡先不要寫。',
    # DESCRIBE and RICH
    'You look closely at one picture for the training of an image model. Answer in Traditional Chinese as used in Taiwan, with these nine lines: a label, ：, and one short phrase. ':
        '你要仔細看一張圖片，它會用來訓練生圖模型。請用台灣的繁體中文回答下面九行，每行是標籤、「：」和一句短句。',
    'You look closely at one picture for the training of an image model. Answer in Traditional Chinese as used in Taiwan, with the lines below: a label, ：, and four to seven short phrases with ， between them. ':
        '你要仔細看一張圖片，它會用來訓練生圖模型。請用台灣的繁體中文回答下面每一行，每行是標籤、「：」和四到七句短句，短句之間用「，」隔開。',
    'The phrases are joined without their labels later, so each one must be clear by itself, such as 黑色短髮 or 棕色眼睛看著畫面左下方. Say only what can be seen. Write 無 for what is not in the picture.\n':
        '之後會拿掉標籤，把短句接在一起，所以每一句單獨看都要清楚，例如「黑色短髮」或「棕色眼睛看著畫面左下方」。只寫看得到的。圖裡沒有的寫「無」。\n',
    'The phrases are joined without their labels later, so each one must be clear by itself, such as 額前的黑色短髮分成幾束 or 棕色眼睛看著畫面左下方. ':
        '之後會拿掉標籤，把短句接在一起，所以每一句單獨看都要清楚，例如「額前的黑色短髮分成幾束」或「棕色眼睛看著畫面左下方」。',
    'Every phrase adds one more detail that can be seen, with its colour, shape, size or place, and none of them says the same thing twice. ':
        '每一句都多寫一個看得到的細節，寫出顏色、形狀、大小或位置，不要重複同一件事。',
    'Write fewer when there is nothing more to see. Never guess, and never tell what is missing or hidden: no 無眼鏡, no 沒有雲 and no 看不到左手. ':
        '沒有更多可寫時就少寫幾句。不要猜，也不要寫缺少或被遮住的東西：不寫「無眼鏡」、「沒有雲」或「看不到左手」。',
    'A line with nothing to see gets the single word 無.\n': '沒有東西可寫的那一行，只寫一個字「無」。\n',
    '人物：who it is, such as 一位少年, 一位年輕女性 or 兩位老人, and what they are doing\n': '人物：是誰，例如「一位少年」、「一位年輕女性」或「兩位老人」，正在做什麼\n',
    '景別：how close the view is, and from which side\n': '景別：鏡頭多近，從哪一側看\n',
    '頭髮：colour, length and shape\n': '頭髮：顏色、長度和形狀\n',
    '眼睛：colour, and where they look\n': '眼睛：顏色，看著哪裡\n',
    '表情：eyebrows, mouth and cheeks, and the mood that they show\n': '表情：眉毛、嘴巴和臉頰，以及看起來的心情\n',
    '姿勢：how body and head are turned, and what each hand does or holds\n': '姿勢：身體和頭轉向哪裡，每隻手在做什麼或拿著什麼\n',
    '衣服：every piece with its colour\n': '衣服：每一件和它的顏色\n',
    '背景：place, objects and colours\n': '背景：地點、東西和顏色\n',
    '光線：time of day, and where the light comes from\n': '光線：什麼時段，光從哪裡來\n',
    '人物：who it is, such as 一位少年, 一位年輕女性 or 兩位老人, the build, and what they are doing\n': '人物：是誰，例如「一位少年」、「一位年輕女性」或「兩位老人」，體型，正在做什麼\n',
    '景別：how close the view is, from which side and height, and where in the picture the person is\n': '景別：鏡頭多近，從哪一側、哪個高度看，人物在畫面的哪裡\n',
    '頭髮：colour, length, shape, how it parts, and how the strands at the forehead, ears and neck lie\n': '頭髮：顏色、長度、形狀、怎麼分邊，額頭、耳邊和頸部的髮束怎麼垂\n',
    '眼睛：colour, shape, how far they are open, and where they look\n': '眼睛：顏色、形狀、睜開多少，看著哪裡\n',
    '姿勢：how body, shoulders, neck and head are turned, and what they lean on\n': '姿勢：身體、肩膀、頸部和頭轉向哪裡，靠著什麼\n',
    '的手：only when a hand can be seen there: what it does, touches or holds, and how the fingers lie\n': '的手：那一側看得到手才寫：在做什麼、碰到或拿著什麼，手指怎麼放\n',
    '衣服：every piece with its colour, material and pattern\n': '衣服：每一件的顏色、材質和花紋\n',
    '細節：collar, buttons, seams, cuffs, prints and folds of the clothes\n': '細節：衣服的領子、鈕扣、縫線、袖口、印花和皺褶\n',
    '配件：glasses, jewellery, hats, bags and what else is worn\n': '配件：眼鏡、首飾、帽子、包包和其他戴在身上的東西\n',
    '背景：the place, its walls, floor or sky, and their colours\n': '背景：地點，牆面、地板或天空，以及它們的顏色\n',
    '近處：what is in front of or beside the person, with its colour and place\n': '近處：人物前面或旁邊的東西，寫出顏色和位置\n',
    '遠處：what is behind, with its colour and place\n': '遠處：後面的東西，寫出顏色和位置\n',
    '光線：time of day, weather, where the light comes from, and what it falls on\n': '光線：時段、天氣，光從哪裡來，照在什麼上面\n',
    'Never mention that it is a drawing, its style, its quality, brush work, shading or texture. No names, no age in numbers.':
        '不要提到這是一幅畫，也不要提畫風、品質、筆觸、明暗畫法或質感。不寫名字，年齡不寫數字。',
    'Never mention that it is a drawing, its style, its quality, brush work or shading. No names, no age in numbers.':
        '不要提到這是一幅畫，也不要提畫風、品質、筆觸或明暗畫法。不寫名字，年齡不寫數字。',
    'Never mention that it is a drawing, its style, its quality, brush work or shading.': '不要提到這是一幅畫，也不要提畫風、品質、筆觸或明暗畫法。',
    # MORE
    'You look closely at one picture for the training of an image model. The request holds a description that is already there, in Traditional Chinese as used in Taiwan. ':
        '你要仔細看一張圖片，它會用來訓練生圖模型。問題裡有一段已經寫好的描述。請用台灣的繁體中文回答。',
    'Each phrase tells one more thing that can be seen and that the description does not tell yet: ': '每一句都寫一件看得到、而描述還沒寫到的事：',
    'the shape of the face, ears, neck and shoulders, single strands and folds, materials, small things, what is at the edges of the picture, and where light and shadow fall. ':
        '臉型、耳朵、頸部和肩膀的形狀、一束頭髮或一道皺褶、材質、小東西、畫面邊緣有什麼，光和影子落在哪裡。',
    'Every phrase is clear by itself, such as 衣領的邊緣有一圈細縫線. Never repeat, never guess, and never tell what is missing or hidden. ':
        '每一句單獨看都要清楚，例如「衣領的邊緣有一圈細縫線」。不要重複，不要猜，也不要寫缺少或被遮住的東西。',
    # SIGHT, NOUNS and LOCATE
    'You look closely at one picture for the training of an image model. Tell everything that can be seen in it: every person and every thing, what each of them does or holds, and what is behind. ':
        '你要仔細看一張圖片，它會用來訓練生圖模型。說出裡面看得到的一切：每一個人和每一樣東西，各自在做什麼或拿著什麼，後面有什麼。',
    'Answer in Traditional Chinese as used in Taiwan, with one short phrase in each line and nothing else. Each phrase names its subject and is clear by itself, such as 一位少年坐在長椅上 or 畫面左側有一盞路燈. ':
        '請用台灣的繁體中文回答，每行一句短句，不要寫別的。每一句都寫出主詞，單獨看也清楚，例如「一位少年坐在長椅上」或「畫面左側有一盞路燈」。',
    'Never guess, and never tell what is missing or hidden. ': '不要猜，也不要寫缺少或被遮住的東西。',
    'The request holds numbered phrases from a description of one picture. Go by their words alone. Which things does each phrase name that one could point at in the picture, such as an object, an animal, a piece of clothing or a part of the place? ':
        '問題裡是一張圖的描述裡的編號短句。只看文字。每一句提到了哪些可以在圖上指出來的東西，例如物品、動物、衣物或場景的一部分？',
    'Persons and parts of the body do not count, and neither do light, weather, colours, poses, looks and moods. ': '人物和身體部位不算，光線、天氣、顏色、姿勢、視線和心情也不算。',
    'Answer with one line for each phrase that names such a thing: its number, ｜, and the shortest name of every such thing as it stands in the phrase, with ， between them, without colour, place or what is done with it. When no phrase names one answer only 無.':
        '有提到這種東西的短句各回答一行：編號、｜、每一樣東西在短句裡的最短名稱，用「，」隔開，不寫顏色、位置和它被拿來做什麼。都沒有提到時只回答「無」。',
    'The request holds names of things by number. Find each of them in the picture. Give one box for every number whose thing can be seen, with that number as its label, and none for a thing that is not in the picture.\n':
        '問題裡是編號的東西名稱。在圖裡一樣一樣找。看得到的每個編號給一個框，label 寫那個編號；圖裡沒有的東西不要給框。\n',
    'Answer with JSON alone, coordinates from 0 to 1000:\n': '只輸出 JSON，座標是 0 到 1000：\n',
    # REVISE
    'You look closely at one picture for the training of an image model. The request holds its description in Traditional Chinese as used in Taiwan, and what a person wants changed in it. ':
        '你要仔細看一張圖片，它會用來訓練生圖模型。問題裡有它的描述，還有一個人想改的地方。請用台灣的繁體中文回答。',
    'Answer with the whole description, changed that way, in one paragraph of short phrases with ， between them. ': '回答改好的整段描述，寫成一段，短句之間用「，」隔開。',
    'What the person says about the picture is true, also when you see it in another way. A question or a doubt of the person means: look there again, and write what can really be seen. ':
        '這個人對圖片的說法是對的，就算你看到的不一樣。如果是疑問或懷疑，就再看一次那個地方，寫出真正看到的。',
    'Every phrase that has nothing to do with the change stays word for word and in its place. One that no longer fits is changed too. ': '和修改無關的短句，一字不差地留在原來的位置。因為修改而不再符合的，也要一起改。',
    'By yourself never mention that it is a drawing, its style, its quality, brush work or shading. ': '不要自己提到這是一幅畫，也不要自己提畫風、品質、筆觸或明暗畫法。',
    'But what the person asks for comes before all of these rules, and words that they give stand in the description just as they are. Answer with the description alone.':
        '不過這個人的要求優先於以上所有規則，這個人給的詞要原樣寫進描述。只回答描述本身。',
    # OBEY
    'The request holds the rules of a person for every description, by number, and one description of this picture. Go through the rules one by one and look in the words of the description, word for word. ':
        '問題裡有一個人對每段描述的要求，加上了編號，還有這張圖的一段描述。請一條一條核對，逐字看描述裡有沒有做到。',
    'Answer with one line for each rule: its number, ｜, and 有 when the description does everything that the rule says, or when the rule cannot apply to this picture. A wish for the first or the last phrase, or for certain words, is only done when they stand exactly there. ':
        '每一條回答一行：編號、「｜」，描述完全做到時寫「有」，這張圖用不到這條時也寫「有」。要求第一句、最後一句或特定的詞時，要剛好寫在那裡才算做到。',
    'Otherwise write in a few words of Traditional Chinese as used in Taiwan what the description still has to say, or what has to go from it.':
        '沒有做到時，用幾個字的台灣繁體中文寫出描述還要補什麼，或要拿掉什麼。',
    # JUDGE and INSTEAD
    'You compare a description with its picture. The description comes in numbered phrases, and some of them are wrong. Look at the picture for each phrase. ':
        '你要比對描述和圖片。描述分成有編號的短句，其中有些是錯的。每一句都要對照圖片。',
    'Answer with one line for each phrase: its number, ｜, and one word. 對 when the picture shows it, 錯 when the picture shows something else, ':
        '每一句回答一行：編號、「｜」和一個字。圖片裡就是這樣，寫「對」。圖片裡是別的樣子，寫「錯」。',
    'or when it cannot be seen because it is cut off, covered or not there.': '因為被裁掉、被遮住或根本沒有而看不到，也寫「錯」。',
    'Each numbered phrase comes from a description of this picture and is probably wrong. For each of them answer with one line: its number, ｜, and what can really be seen there, ':
        '每一句有編號的短句都來自這張圖的描述，而且很可能寫錯了。每一句回答一行：編號、「｜」，再寫出那裡真正看到的，',
    'in a few words of Traditional Chinese as used in Taiwan. Write 看不到 when it is cut off, covered or not there.': '用幾個字的台灣繁體中文。被裁掉、被遮住或根本沒有時，寫「看不到」。',
    HEED: '\n問題的開頭是這個人對圖片的說法。這些說法是對的，就算你看到的不一樣，也優先於上面的規則。',
    COVERED: '這個人不要寫進描述的項目，算是有寫到。',
    # LIST, ABSENT and SUPPLY
    'You prepare a checklist for people who describe pictures. The request holds the usual points, and maybe what this person wants in every description. ':
        '你要替描述圖片的人準備一份檢查清單。問題裡有常用的項目，可能還有這個人對每段描述的要求。',
    'Merge them into one line in Traditional Chinese as used in Taiwan: short points of two to eight characters with ， between them, such as 髮色，髮型，視線方向，衣服材質. ':
        '把它們合成一行台灣的繁體中文：每個項目二到八個字，用「，」隔開，例如「髮色，髮型，視線方向，衣服材質」。',
    'What the person wants comes first, every thing on its own. What the person does not want is left out. Each point is one thing that can be seen, and none is there twice. ':
        '這個人要的排在最前面，一件事一個項目。這個人不要的不列。每個項目都是一件看得到的事，不要重複。',
    'Every line of the usual points gives one or two points and never more, so that the last lines, the background and the light, are in the list too. ':
        '常用項目的每一行只取一到兩個，不要更多，這樣最後幾行的背景和光線也會列進去。',
    'Never a point about the drawing style, the quality or the mood. Between 16 and 26 points. Answer with that line only.': '不要列畫風、品質或氣氛。總共 16 到 26 個項目。只回答那一行。',
    'The request holds a checklist and a description in numbered phrases. Go by the words of the description alone, not by the picture. Which points of the checklist does the description say nothing about? ':
        '問題裡有一份檢查清單，和一段分成編號短句的描述。只看描述的文字，不看圖片。清單裡有哪些項目，描述完全沒有提到？',
    'A point is covered when any phrase tells something about it, even a little. Answer with one line: the points that are not covered, written as in the checklist, with ， between them. When all are covered answer only 無.':
        '只要有一句提到一點點，就算有寫到。回答一行：沒寫到的項目，照清單上的寫法，用「，」隔開。全部都寫到時，只回答「無」。',
    'You look closely at one picture for the training of an image model. For each point of the request write one line: the point, ｜, and one short phrase of five to fifteen characters in Traditional Chinese as used in Taiwan. ':
        '你要仔細看一張圖片，它會用來訓練生圖模型。問題裡的每個項目寫一行：項目、「｜」，再寫一句五到十五個字的台灣繁體中文短句。',
    'The phrase names its subject and says what is seen, such as 棕色眼睛看著畫面左下方. Write 無 when it is not in the picture. Never guess. Never write 微微, 自然, 柔和 or 清晰. ':
        '短句要說出是什麼東西、看起來怎樣，例如「棕色眼睛看著畫面左下方」。圖裡沒有時寫「無」。不要猜。不要用「微微」、「自然」、「柔和」或「清晰」。',
    # CLASH, FINAL and LOST
    'The request holds numbered phrases from several descriptions of one picture. Go by their words alone. Which of them tell of the same thing, but so that only one of them can be true: ':
        '問題裡是同一張圖的幾段描述，拆成了有編號的短句。只看文字。哪些短句寫的是同一件事，但只有一句能成立：',
    'another direction, side, colour, number, shape or object, such as 雙眼看著畫面左下方 and 目光看向鏡頭? ': '方向、左右、顏色、數量、形狀或東西不一樣，例如「雙眼看著畫面左下方」和「目光看向鏡頭」？',
    'Phrases that can be true together do not count, and neither do phrases that say the same in other words. ': '可以同時成立的不算，換個說法但意思相同的也不算。',
    'Answer with one line for each case: the numbers of its phrases with ｜ between them, such as 3｜17. When there is none answer only 無.':
        '每一組回答一行：這幾句的編號，用「｜」隔開，例如 3｜17。一組都沒有時，只回答「無」。',
    'You look closely at one picture for the training of an image model. The request holds facts about it, by number. They come from several descriptions, and each of them was compared with the picture. ':
        '你要仔細看一張圖片，它會用來訓練生圖模型。問題裡是這張圖的事實，加上了編號。它們來自幾段描述，每一條都對照過圖片。',
    'Write the finished description with these facts. ': '請用這些事實寫出定稿。',
    FORMS['rich']: '用台灣的繁體中文回答下面每一行，每行是標籤、「：」和幾句短句，短句之間用「，」隔開。每一條事實都要寫進其中一行，細節不要漏掉。',
    FORMS['usual']: '用台灣的繁體中文回答下面每一行，每行是標籤、「：」和一到兩句短句，短句之間用「，」隔開。每一行挑最重要的事實寫。',
    'Facts that say the same become one phrase with the details of all of them. Where two facts cannot both be true, look at the picture and write the one that it shows. ':
        '說同一件事的合成一句，細節都留著。兩條不可能同時成立時，看圖片，寫圖上的那一條。',
    'Keep the words of the facts where you can, and add nothing that is not in them. ': '盡量沿用事實的用詞，不要加上事實裡沒有的內容。',
    'The request holds numbered facts and a description of one picture. Go by the words alone, not by the picture. Which of the facts does the description not tell, not even in other words? ':
        '問題裡有同一張圖的編號事實和一段描述。只看文字，不看圖片。哪些事實，描述裡完全沒有寫到，換個說法也沒有？',
    'Answer with one line: their numbers with ， between them. When the description tells all of them answer only 無.': '回答一行：這些事實的編號，用「，」隔開。全部都寫到時，只回答「無」。',
    'The request holds the numbered phrases of one description. Go by their words alone. Which of them only say once more what another one says already, such as 雙眼直視前方 and 目光平視正前方? ':
        '問題裡是一段描述的編號短句。只看文字。哪些短句只是把別句說過的事再說一次，例如「雙眼直視前方」和「目光平視正前方」？',
    'Phrases about the same thing with another detail do not count: 白色長袖襯衫 and 襯衫領口敞開 tell two things. ': '講同一件東西、但多了別的細節就不算：「白色長袖襯衫」和「襯衫領口敞開」是兩件事。',
    # Parts of a request
    'The usual points:': '常用的項目：', 'What this person wants: ': '這個人的要求：', 'Checklist: ': '檢查清單：', 'Description:': '描述：',
}
_LONGEST_FIRST = sorted(CHINESE.items(), key=lambda pair: -len(pair[0]))
_ENGLISH_FIRST = sorted(noctq_english.ENGLISH.items(), key=lambda pair: -len(pair[0]))
_AMOUNT = re.compile(r'Answer with one line: 補充：, and then (\S+) to (\S+) short phrases with ， between them\. ')


def in_english(chosen):
    """Whether the descriptions are written in English too."""
    return chosen.get('指示語言') == '英文'


def speak(text, chosen):
    """The question in the language that the person chose for it."""
    if in_english(chosen) and not text.startswith(JUDGE):
        if text in (POINT, THERE, WHOSE, BODY):  # These were Chinese from the start.
            return {POINT: noctq_english.POINT, THERE: noctq_english.THERE, WHOSE: noctq_english.WHOSE, BODY: noctq_english.BODY}[text]
        text = _AMOUNT.sub(lambda m: noctq_english.AMOUNT.format(m[1], m[2]), text)
        for before, now in _ENGLISH_FIRST:
            text = text.replace(before, now)
        return text
    if chosen.get('指示語言') != '中文' or not text or text.startswith(JUDGE):  # What counts as wrong was measured with these very words. The Chinese ones wait for their own measurement.
        return text
    text = _AMOUNT.sub(lambda m: f'只回答一行：先寫「補充：」，後面接 {m[1].replace("eight", "8")} 到 {m[2].replace("twelve", "12")} 句短句，用「，」隔開。', text)
    for english, chinese in _LONGEST_FIRST:
        text = text.replace(english, chinese)
    return text


# ---------- the steps as the page shows them ----------
# (key, name, when it is asked, whether it can be left out, its questions, or what makes them)
HERE = '（你在「每張都要照做的要求」寫的話會接在這裡）'
STEPS = (
    ('找手', '找出頭和手', '先數清楚看得到幾隻手，寫的時候才不會多一隻。找到的位置比頭小很多時，把那裡放大再確認一次。只有大模型會做。', True, (POINT, THERE)),
    ('骨架', '量出手腳的方向', '寫之前先用 SDPose 量出頭、身體、手臂、腿和足部朝哪裡，連同圖片一起給模型。只有一個人、看得到手腳，而且用大模型時才做。', True, (BODY,)),
    ('認手', '認出每隻手是誰的', '找到手以後才問：是圖中人物的，還是從畫面外伸進來的。問兩次，答案不同就再問一次。圖裡有別人的手時，寫好的句子會再核對一次，把別人的手和袖子寫成人物的就拿掉。', True, (WHOSE, MIXED)),
    ('寫描述', '寫描述', '看圖寫出每一行。「詳細」分兩次問，「一般」問一次。', False, None),
    ('邊緣', '不寫看不到的東西', '接在寫描述和補細節的指示裡。只有大模型會收到。', True, (EDGE,)),
    ('補細節', '不夠長時補細節', '「詳細」不到 400 字時才問，最多兩次。', True, (MORE,)),
    ('檢查', '逐句檢查', '每一句都對照圖片，回答對或錯。這一步固定用原文，判斷的標準是用它量出來的。', False, (JUDGE,)),
    ('換句', '換掉寫錯的句子', '只問檢查時覺得寫錯的句子。你的要求和那張圖的提示會放在問題最前面。', False, (INSTEAD + HEED,)),
    ('補漏寫', '補上漏寫的項目', '自動修正或合成時，照「每張都要寫到的項目」找出沒寫到的，再看圖補上。你的要求和那張圖的提示會放在問題最前面。', True, (ABSENT + HEED + COVERED, SUPPLY)),
    ('核對要求', '核對你的要求', '一條一條看描述有沒有照「每張都要照做的要求」寫，沒做到的再改一次。', True, (OBEY,)),
    ('找矛盾', '找出互相矛盾的句子', '寫兩份以上時才問。只看文字，找出各份裡不能同時成立的句子，例如一份寫看左下方、一份寫看鏡頭。留下哪一句，由「逐句檢查」的結果決定。', True, (CLASH,)),
    ('定稿', '合成一份定稿', '寫兩份以上時才問。模型看著圖，用確認過的事實寫成一份。你的要求有字數上限，或要寫短一點時，「詳細」也只挑重要的事實，那一句的寫法列在最後。', False, finals),
    ('補回', '補回定稿漏掉的事實', '寫兩份以上，而且定稿看起來少了事實時才問。漏掉的由程式補回去。', True, (LOST,)),
    ('去重複', '拿掉重複的句子', '合成的定稿有 12 句以上時才問。只看文字，找出說同一件事的句子，由程式留下寫得最完整的一句。顏色、左右、數量或方向不同的都會留著。', True, (SAME,)),
    ('照提示改', '照你的提示改', '你在一張圖上打提示時才用，核對要求沒過時也用它改。', False, (REVISE,)),
)
OPTIONAL = tuple(key for key, _, _, optional, _ in STEPS if optional)
_FIRST = {key: tuple(q[:140] for q in questions) for key, _, _, optional, questions in STEPS if optional and key != '邊緣'}


def plain(chosen):
    """Whether the model gets the picture and the words of the person, and nothing else. Its answer stays just as it came."""
    return chosen.get('純提示') is True


def sent(chosen, hint='', before=''):
    """All that the model reads beside the picture then. before: the description that a hint is about."""
    return '\n\n'.join(filter(None, (chosen['描述方向'].strip(), before, hint.strip()))) or ('Describe this picture.' if in_english(chosen) else '描述這張圖片。')


def several(chosen):
    """How many descriptions of a picture become one, or 0 when the first one stays."""
    n = int(chosen.get('寫幾份') or 1)
    return n if n > 1 and not plain(chosen) else 0


def skipped(system, chosen):
    """Whether the person switched off the step that this question belongs to."""
    return any(system.startswith(_FIRST.get(key, ())) for key in chosen.get('略過的指示') or ())


def asked(system, chosen):
    """The question as the model gets it."""
    return speak(system.replace(EDGE, '') if '邊緣' in (chosen.get('略過的指示') or ()) else system, chosen)


def shown(chosen):
    """Every step with its words, for the page."""
    off, looks = chosen.get('略過的指示') or (), LOOKS if chosen['描述長度'] == 'rich' else (DESCRIBE,)
    return [{'key': key, 'name': name, 'note': note, 'optional': optional, 'on': key not in off,
             'text': '\n\n'.join(speak(q, chosen).strip() for q in (questions(chosen) if callable(questions) else questions or [look + WISH for look in looks])) + (HERE if questions is None or callable(questions) else '')}
            for key, name, note, optional, questions in STEPS]
