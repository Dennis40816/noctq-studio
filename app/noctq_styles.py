"""Art styles. One list serves new pictures, edits and the templates that people write themselves.

A style is a name and a look. The look names the marks of the technique, because an image model
follows visible facts better than the name of a style. The words of the user stay separate, so the
style can be changed without touching them.
"""
import json
import math
import os

NAME, LOOK = 72, 4000
WAYS = {'soft', 'lora', 'strength'}  # What a style may say besides its name and its words.
STYLES = (
    ('ink', '水墨畫', '傳統水墨畫。濃淡不同的墨色在宣紙上暈染，輪廓是粗細變化的毛筆線，邊緣有乾筆的飛白，背景大片留白，只有極少的淡彩。'),
    ('watercolour', '水彩', '透明水彩畫。顏料在粗紋水彩紙上暈開，看得見水痕、疊色和留白的紙面，邊緣柔軟，細節簡化成色塊。'),
    ('oil', '油畫', '厚塗油畫。筆觸方向分明，顏料用刮刀堆出厚度，畫布的紋理透出來，色彩飽滿，形狀由相接的色塊構成。'),
    ('pencil', '鉛筆素描', '黑白鉛筆素描。只有石墨的灰階，用細密的排線畫出明暗，輪廓線清楚，看得見素描紙的顆粒，完全沒有彩色。'),
    ('picture-book', '童書繪本', '童書繪本插畫。色鉛筆與粉彩的溫暖筆觸，形狀圓潤簡化，紙張的顆粒明顯，顏色柔和。'),
    ('ukiyo-e', '浮世繪', '浮世繪木版畫。均勻的深色輪廓線，大塊平塗的顏色，天空由深到淺漸層，看得見和紙的纖維與木紋，沒有立體光影。'),
    ('manga', '黑白漫畫', '黑白漫畫稿。俐落的黑色墨線，陰影是網點和實心黑塊，背景用細線畫出，只有黑、白與網點，沒有對話框和文字。'),
    ('anime', '日系動畫', '手繪日系動畫的一格。乾淨的細輪廓線，兩階的賽璐璐陰影，明亮的顏色，背景像水粉畫，光線清透。'),
    ('cartoon-3d', '立體動畫', '立體動畫電影的一格。人物是大眼睛、圓臉的三維卡通角色，頭髮是成束的柔亮造型，物品與建築的比例圓胖誇張，材質平滑乾淨，色彩鮮明，柔和的主光與邊緣光，景深淺。'),
    ('clay', '黏土動畫', '黏土定格動畫的微縮模型。人物與物品都是彩色黏土手工捏成的公仔，表面有指紋、捏痕與凹凸的黏土質感，頭髮、布料、書本、葉子和牆面都是厚實的黏土塊，形狀圓胖簡化，打光像小型攝影棚。'),
    ('paper-cut', '紙雕', '立體紙雕模型的照片。所有東西都由一層層彩色厚卡紙剪成，紙片一層疊著一層，每層邊緣都投下清楚的陰影，臉、頭髮、衣服與背景都是平面的紙片，看得見紙的纖維與切口，沒有筆畫線條。'),
    ('pixel', '像素畫', '十六位元電玩的像素畫。整張圖像只有兩百格寬的低解析度點陣圖放大而成，每一格都是單一純色的大方塊，看得見方格，邊緣全是階梯狀，臉和手只用幾個色塊表示，顏色不超過三十二種。'),
    ('flat', '扁平插畫', '扁平向量插畫。簡單的幾何形狀，純色塊，沒有輪廓線、紋理與漸層，配色約五種，畫面乾淨。'),
    ('screen-print', '復古海報', '復古絹印海報。三到四種油墨套色，粗大的色塊，看得見網點與輕微的套色偏移，紙面帶米黃，沒有文字。'),
    ('film', '底片攝影', '三十五釐米彩色底片拍攝的真實照片。自然光，柔和的對比，細緻的銀鹽顆粒，顏色略微偏暖，真實的材質與景深。'),
)
NAMES = frozenset(name for _, name, _ in STYLES)
PICTURES = frozenset(f'style-{key}.jpg' for key in ('game-3d', *(key for key, _, _ in STYLES)))  # Small examples for the page.
REDRAW = ('把整張畫面用下面的畫風重新畫過。畫風：{}\n主體、背景和每個邊緣都用這種畫風呈現，原本的表面質感與細節全部換掉。'
          '主體的身分、姿勢、位置、取景和原本的構圖都維持不變。')
# With a request of the user. The request comes first, and what stays the same leaves room for it: "raise the arm" and "the pose stays" cannot both be done.
REDRAW_TOO = ('{}\n同時把整張畫面用下面的畫風重新畫過。畫風：{}\n主體、背景和每個邊緣都用這種畫風呈現，原本的表面質感與細節全部換掉。'
              '除了前面要求的改動，主體的身分、姿勢、位置、取景和構圖都維持不變。')
# The picture is in this style already. Told to redraw it, the model would touch everything and leave little of the request.
KEEP = '{}\n改完的地方和整張圖是同一種畫風：{}。'


# For a selection. Told to redraw the whole picture, the model also moves what lies outside, and then the part does not fit back in.
PART = '{}\n新畫的部分和整張圖用同一種畫風：{}。沒有提到的東西維持原樣，光線和周圍接得上。'
PART_ONLY = '把這張圖的主體用這種畫風重新畫過：{}。人物的身分、表情、姿勢、位置和構圖不變，光線和周圍接得上。'
# For a new picture that comes with pictures of its style. Without the list of what is new, the pose of the example comes along.
LIKE = ('只把{0}當成畫風參考，畫一張全新的圖，就像同一位畫師替同一系列畫的另一張圖。畫法要完全一致，特別是皮膚與材質的光澤和陰影。'
        '人物、髮型、頭飾、衣服、姿勢、手的動作、鏡頭、物品和背景都照下面的畫面重新設計，和{0}不同。\n{1}')


def listed():
    """What the page needs for its style field."""
    return [{'id': key, 'name': name, 'text': look} for key, name, look in STYLES]


def checked(value):
    """The style of a request: {'name', 'text'} or None.

    soft: True draws it without the sharpening of detail. lora: the file of a trained style, strength: how much of it.
    """
    if value is None:
        return None
    if not isinstance(value, dict) or set(value) - WAYS != {'name', 'text'} or not all(isinstance(value[k], str) for k in ('name', 'text')) or type(value.get('soft', False)) is not bool:
        raise ValueError('畫風格式錯誤。')
    lora, strength = value.get('lora'), value.get('strength', 1)
    if lora is not None and (not isinstance(lora, str) or not lora.endswith('.safetensors')) or type(strength) not in (int, float) or not math.isfinite(strength):
        raise ValueError('訓練過的畫風格式錯誤。')
    name, text = (value[k].strip() for k in ('name', 'text'))
    if not name or not text or len(name) > NAME or len(text) > LOOK:
        raise ValueError('畫風需要名稱與內容。')
    return {'name': name, 'text': text, **({'soft': True} if value.get('soft') else {}), **({'lora': lora, 'strength': strength} if lora else {})}


def trained_styles(files, folder):
    """[{'file', 'name', 'text', 'bytes'}] for the page. A style from tools/train_style.py carries its own name and words in the file.

    bytes is None when another folder of ComfyUI holds the file: the workbench can use it, but it does not copy it."""
    rows = []
    for file in files:
        about, size = {}, None
        try:
            with (folder / file).open('rb') as f:
                size = os.fstat(f.fileno()).st_size
                about = json.loads(f.read(min(int.from_bytes(f.read(8), 'little'), 4 << 20))).get('__metadata__') or {}
        except (OSError, ValueError, AttributeError):
            pass  # Another folder of ComfyUI holds it, or another program wrote it.
        rows.append({'file': file, 'name': str(about.get('noctq_name', '')), 'text': str(about.get('noctq_look', '')), 'bytes': size})
    return rows


def scene(prompt, style):
    """The style and the content of a new picture, without a word about its style pictures."""
    return style['text'] + (f'\n畫面：{prompt}' if prompt else '')


def compose_like(prompt, style, examples):
    """The words for a new picture in the manner of the pictures with these numbers. Without a style, they alone say how it is drawn."""
    return LIKE.format(' ' + ' 和 '.join(f'pic{n}' for n in examples) + ' ', scene(prompt, style) if style else prompt)


def compose(prompt, style, editing, details='', part=False, kept=False):
    """The words for the image model. prompt may be empty: a style alone redraws a picture. details say how its things look then.

    part: only a selection of the picture is replaced. kept: the picture is in this style already."""
    if not style:
        return prompt
    if editing and part:
        look = style['text'].rstrip('。.')
        return PART.format(prompt, look) if prompt else PART_ONLY.format(look) + (f'\n畫面裡的東西重畫後的樣子：{details}' if details else '')
    if editing and prompt:
        return KEEP.format(prompt, style['text'].rstrip('。.')) if kept else REDRAW_TOO.format(prompt, style['text'])
    if editing:
        return REDRAW.format(style['text']) + (f'\n畫面裡的東西重畫後的樣子：{details}' if details else '')
    return f"{prompt}\n\n整張畫面的畫風：{style['text']}" if prompt else style['text']
