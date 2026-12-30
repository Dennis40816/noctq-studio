"""Train a drawing style from a folder of pictures, on the models that the workbench already uses.

    python tools/train_style.py                 asks what to do and offers the next step
    python tools/train_style.py describe NAME   check the pictures and write a description beside each one. When the page says so, it trains right after that
    python tools/train_style.py cut NAME        find the subject of every picture, so that only this is learned
    python tools/train_style.py check NAME      compare every description with its picture, and tell what may be wrong
    python tools/train_style.py train NAME      train, save the style every few hundred steps, and draw the scenes with each of them
    python tools/train_style.py try NAME        draw the same scenes with every saved step, side by side. Only what is not there yet

After describe, cut or check NAME a file name may follow. Then only this picture is done, also when it was done before.
A * does all of them again.

The page does the same under 畫風 > 訓練, and it starts this program for it. The pictures are in style-training/NAME.
The result is a LoRA in the output/loras folder of ComfyUI. Nothing is downloaded and nothing leaves this computer.

The ComfyUI service may run with an attention that cannot be trained. So the training runs in this process, with the
library of ComfyUI and plain attention, and it waits for the graphics card like every other job.
"""
import asyncio
import contextvars
import difflib
import functools
import gc
import io
import itertools
import json
import math
import os
import random
import re
import sys
import threading
import time
import traceback
import urllib.parse
import urllib.request
import uuid
from contextlib import contextmanager, suppress
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'app'))
from PIL import Image, ImageDraw, ImageFont, ImageOps

import noctq_asked
import noctq_body
import noctq_comfy as comfy_service
import noctq_effort
import noctq_names
import noctq_pose
import noctq_sizes as sizes
import noctq_stop
import noctq_training as training
from noctq_config import CONFIG
from noctq_gpu import LEASE, LIMIT_MIB, GpuAdmissionError, admit_gpu, image_slot, keep_warm, release_memory, require_idle, roomy, used_vram_mib
import noctq_english
import noctq_harness
from noctq_harness import ABSENT, ANYWHERE, BODY, CLASH, CLOSE, DESCRIBE, EDGE, INSTEAD, JUDGE, LATER, LIMBS, LIST, LOOKS, LOST, MIXED, MORE, OBEY, ONE_PICTURE, OTHERS, POINT, REVISE, SAME, SIDES, SUPPLY, THERE, WHOSE, WISH
from noctq_expand import Unchanged, expand
from noctq_graph import text_graph, trained
from noctq_traditional import traditional
from noctq_basalt import granted
from noctq_helper import BUILT_IN, OTHER_CLIP, ask, at_once, current, is_large, room, smaller, stoppable
from noctq_lease import LeaseBusy, notify
from noctq_ollama import Away
from noctq_owned_png import output_uid
from noctq_reference import INBOX, edit
from noctq_setup import link
from noctq_styles import compose
from noctq_training import (ALL, FOUND, ONE_BY_ONE, RECIPES, SMALL, TRIALS, edge_for, fair, is_cut, keep_check, keep_mask, mask_of, next_step, opened, phrases, pictures, saved,
                            scenes, settings, size_for, taught, unchecked, uncut, versions, words_of)

# Asked for the person's own left hand, the models mix the two up, and they invent a second hand. They do better with the side of the picture.
HOLD = 300  # Seconds. A training that is cut off loses no more than this.
LOOK_AGAIN = 15  # Seconds until a card or a service that was not there is asked for again.
PATIENCE = 8 * 3600  # Seconds that a run waits for them. Whoever holds the card gives it back in the end, so that wait has no limit.
GONE = 300  # Seconds without ComfyUI. Then the training begins without it.
WAITS = '等顯示卡空下來，會自己接著做。'
TURN, GRACE = 300, 5  # Seconds for one trial picture between two steps, and for ComfyUI to end it after a stop. The training never waits longer for it.
BREATH, LONGEST = 10, 160  # Seconds after a picture that did not work, twice as many after each further one, and never more than this.
UNREAD = '這張圖讀不出來'
TRIED = '試畫好了。挑畫法像、而且每個人還是不同人的那一份。'
# Left to itself it forgets the label of a box now and then, and a hand is lost.
BOXES = {'type': 'object', 'required': ['boxes'], 'properties': {'boxes': {'type': 'array', 'items': {'type': 'object', 'required': ['label', 'bbox_2d'], 'properties': {
    'label': {'type': 'string', 'enum': ['頭', '手', '動物的腳']}, 'bbox_2d': {'type': 'array', 'items': {'type': 'integer'}, 'minItems': 4, 'maxItems': 4}}}}}}
BOTH = re.compile('[雙双兩两][隻只]?手')
NOTHING = re.compile('沒有(?:其他|任何|明顯|[戴穿配拿])|^除了.*外$')
CHAIN = re.compile('[^、，]{6}、[^、，]{6}')
BOX = re.compile(r'"label"\s*:\s*"([^"]*)"|"bbox_2d"\s*:\s*\[([^\]]*)\]')
ENOUGH = 400  # Characters of a detailed description.
ENOUGH_ENGLISH = 1000  # The same in English, about 170 words.
LABEL = '(?:[別别]人的手|手[腳脚]|人物|景別|景别|頭髮|头发|眼睛|表情|姿勢|姿势|(?:[畫画]面[左右][側侧]的)?[左右雙双]?手|衣服|細節|细节|配件|背景|近處|近处|遠處|远处|光線|光线|補充|补充)'
PART = re.compile(rf'[\s*#>•·–—\-\d.、)）]*(?:【\s*{LABEL}\s*】[\s*]*[：:]?|{LABEL}[\s*]*[：:])[\s*]*(.*?)[\s*]*')  # Some models put signs of a list or of bold print around it.
OWN_PART = re.compile(r'[\s*#>•·–—\-\d.、)）]*【?\s*([^\s：:，。、【】*]{2,8}?)\s*】?[\s*]*[：:][\s*]*(.+?)[\s*]*')  # What a person wants gets a line and a label of its own.
KEPT = re.compile('(?:描述)?(?:都|皆|均|已經|已)?(?:有|符合|做到|遵守)(?:要求|規則)?|對|是|不適用|無|沒有違反|沒有提到|未提及背景')
STILL = re.compile('但|不過|缺|漏|需|應|改|刪|移|拿掉|補')
REMARK = re.compile('^(?:以下|以上|好的|注意|備註|說明|註|提醒|根據|依照|依據|這是|標籤)|要求|描述如下')  # The model speaks of its work.
ORDER = re.compile('寫|格式|稱呼|描述|要求|不要|必須|一律|固定|開頭|結尾|每一?[張句]')  # A part of the wish that tells what to do. The model repeats it now and then.
# Only three kinds of words are put there by the program: those in quotation marks, a code such as NQ25D, and a name that is given as one. All the rest of such a sentence tells
# what to write, and that is for the model. A miss costs little, because the model knows the rule too. A wrong word spoils every picture.
FRONT, BACK = re.compile('[開开][頭头始]|最前面?|第一(?:句|個詞)|格式'), re.compile('最後|[結结]尾|結束|末尾|收尾')
NAMED = re.compile('(?:稱呼[：:]|(?:每一?張圖?|[把將]|主角的?|人物|角色|[他她它]|一律|都|固定|統一|要|請)*(?:[稱称]呼(?:主角|人物|角色|[他她它]|一律|都|固定|統一)*(?:[為为作做是叫用]|(?=[「『"“]))|[稱称][為为作做]|叫)做?)(.+)')
WHO = re.compile(r'^(?:主角|人物|角色|[他她它]|的|名[字稱為]|一律|固定|統一|請|使?用|叫做?|稱為|是|為|[：:=＝\s])+')
LEAD = re.compile(r'(?:[：:\s]|一律|固定|必須|一定|統一|每一?張|一句(?!話)|觸發詞|代號|這個|這些|的|(?:[都要請先就]*(?:寫上?|使?用|加[上入]?|放[上在]?|是|為)|[都要請先]+有)(?![實真生字心力餐學]))*')  # 用心 is one word.
ABOUT = re.compile('風景|標題|主體|年代|故事|食物|總評|人物|主角|角色|動作|姿勢|髮型|髮色|頭髮|眼睛|視線|表情|衣服|服裝|衣著|穿著|鞋子|配件|背景|場景|環境|光線|光影|顏色|材質|景別|鏡頭|視角|構圖|畫面|細節|名|特徵|外觀|方向|圖中|圖裡|整體|[他她它]'
                   '|地點|位置|時間|時段|天氣|季節|年齡|性別|人數|數量|身[分份]|職業|身材|臉部|五官|雙手|手勢|[站坐]姿|姿態|神情|情緒|心情|氣氛|氛圍|色調|陰影|服飾|飾品|打扮|物品|道具|景物|內容|重點|主題')
TELLS = re.compile('(?<![特分個各差區性類])別|(?<!特)[寫写]|[請勿或接句詞用是要應改換刪掉叫稱如：:=＝＋+→|/「」『』"“”]|不(?!夜)|先(?!生)|再|然後|而[是非]?|一[樣致點些律]|固定|開頭|結尾|最前|總結|說明|描述|介紹|簡[短述]|什麼|哪|怎|只|直接|包含|出現|保持|自由'
                   '|隨[意便]|照[舊抄原]|依[序次照]|按[順照]|避免|禁止')  # It tells what to do.
QUOTED = re.compile('[「『"“]([^「」『』"“”]+)[」』"”]')
ASIDE = re.compile('[（(][^（）()]*[)）]?')
AND_SO_ON = re.compile('^任何|(?<=..)(?:等|之類|這[些類個]|的[字詞]|字眼|兩個字|就好|即可).*$')
BANNED = re.compile('(?:不要?|(?<![特分個各差區性類])別|勿|禁止)再?(?:寫|提|出現|說)[到出]?([^，。；,;：:]+)')
OPENS = re.compile(r'\b(?:(?:start|begin|open)(?:s|ing)?\s+(?:with|by)|(?:first|opening)\s+(?:word|phrase|line|sentence|tag)s?(?:\s+(?:must|should|has\s+to))?(?:\s+(?:be|is|are))?|at\s+the\s+(?:start|beginning|front))\b(\s*[:：]?)\s*([^\n。；;]+)', re.IGNORECASE)
CLOSES = re.compile(r'\b(?:(?:end|close|finish)(?:e?s|ing)?\s+with|(?:last|closing|final)\s+(?:word|phrase|line|sentence|tag)s?(?:\s+(?:must|should|has\s+to))?(?:\s+(?:be|is|are))?|at\s+the\s+end)\b(\s*[:：]?)\s*([^\n。；;]+)', re.IGNORECASE)
# Behind such an opening an English sentence often goes on with what to do, or names what to write of. That is for the model: Begin with: describe the pose. Start with: pose, clothes.
DEEDS = re.compile(r"(?:describe|write|mention|say|tell|use|keep|list|name|include|add|put|give|make|show|explain|state|specify|note|avoid|focus|introduce|identify|summari[sz]e|repeat|follow|provide|ensure|leave|call|refer|answer|output"
                   r"|do|don't|never|always|please|(?:start|begin|open|end|close|finish)(?:ing)? (?:with|by))(?![\w'-])", re.IGNORECASE)
GOES_ON = re.compile(r"(?:no|not|without|only|just|then|and|after|before|followed|first|next|finally|the|what|how|who|where|which|if|when|each|every)(?![\w'-])", re.IGNORECASE)
TOPICS = re.compile(r"(?:(?:in|a|an|of|and|or|with|one|short|brief|simple|plain|capital|uppercase|lowercase|\d+|main|subjects?|persons?|people|characters?|poses?|actions?|hair|hairstyle|eyes?|face|gaze|expressions?|clothes|clothing|outfit|accessories|background"
                    r"|setting|place|scene|lights?|lighting|camera|framing|angle|composition|colou?rs?|mood|style|details?|summary|sentences?|words?|letters?|phrases?|paragraphs?|text|descriptions?|english|chinese)(?:\s+|$))+", re.IGNORECASE)
GIVES = re.compile(r'(?:(?:always|only|just|please|use|write|put|add|(?:start|begin|open|end|close|finish) with|(?:the |this |a )?(?:trigger |fixed )?(?:code|word|tag|token|phrase|name))[\s:：]+)+', re.IGNORECASE)  # Start with the trigger word NQ25D.
AND_DO = re.compile(rf'\s+(?:then\s|and\s+(?=then\b|the\b|{DEEDS.pattern}))|[:：]\s', re.IGNORECASE)  # NQ25D and describe the pose.
CODE = re.compile(r'(?=[\w.+-]*(?:\d|_|[A-Z][\w.+-]*[A-Z]))[\w.+-]*\w')  # NQ25D, 1boy and my_char are words to copy. In: start with the pose, pose is not.
COLOUR = re.compile('[淺深亮暗淡鮮]?(?:黑|白|灰|棕|褐|紅|藍|綠|黃|金|銀|橙|橘|紫|粉|米|咖啡|琥珀|青|茶)+色?[的系]?')
ENGLISH_COLOUR = re.compile(r'(?:(?:light|dark|deep|pale|bright|warm|soft)[ -])*(?:(?:black|white|gr[ae]y|brown|red|blue|green|yellow|gold(?:en)?|silver|orange|purple|pink|amber|hazel|blond|blonde|teal|auburn|chestnut)(?:ish)?[ -]?)+', re.IGNORECASE)
HEADING = re.compile('(?:以下是?|這是)?(?:畫面|圖片|圖像)?的?(?:描述|內容|畫面)(?:如下|為)?[：:]*')  # Told to write the picture behind the fixed words, the model writes a heading there.
SHORTER = re.compile('[短少]一?[點些]|[簡縮變寫]短|(?:^|描述|寫得?)太長|(?<!至)少寫|寫少|減少|精簡|簡單一?[點些]|濃縮|只留|只寫(?!了)|只要寫|(?:全部|整段|整個)重新?寫|簡潔一[點些]|(?:不要|不用|別|太|有[點些])寫?得?[太這那]?麼?囉嗦|字數太多'
                     # What also tells of the picture counts only at the beginning of a clause or behind 描述: 不要太長, but not 睫毛不要太長, 房間很簡潔 or 招牌上的字太多.
                     r'|(?:(?<![^，。；;、,\s])(?:[每這]一?張圖?|整[段體篇])?|(?<=描述)|(?<=文字)|(?<=內容))(?:請|要|都|再|更|可以|盡量|寫得?)*'
                     r'(?:簡潔(?!的)|(?:不要|不用|別)寫?[得的]?(?:[太這那]麼?(?:長|多字|詳細))|字太多|刪掉?一(?:半(?!的)|[些點](?![^，。；;、,\s字句吧了])))'
                     r'|(?i:\bshort(?:er|en)\b(?! hair)|\bless detail|\bconcise|\bbrief)')  # 短髮, 少女, 頭髮太長 and 重寫手的部分 want no shorter text.
LESS = re.compile('刪|去掉|拿掉|移除|不要|(?i:\\b(?:remove|delete|drop|without|do not|don.t)\\b)')
INTO = re.compile(LESS.pattern + '|改成|改為|換成')
FULL = .8  # So much of a long description comes back when only a few phrases change. Less is asked for once more.
# A clause that limits the whole description, such as 描述控制在 200 字以內. With any other word in it, it is about a part: 背景 50 字以內, 一句 20 字以內.
OF_A_PART = re.compile('^(?!.*(?:都|其他|其餘|以外|後面|從頭|全|整|為主|照舊描述)).*(?:背景|人物|衣|服裝|裙|褲|袖|鞋|配件|頭|髮|瀏海|眼|臉|表情|笑|手|姿勢|光線|[每一]一?[句項])')  # 背景簡單一點 takes nothing from the rest.
AMOUNT = re.compile(r'(?:(?:[每這單]?一?張圖?(?!(?:的?描述)?不到)|圖片|整體|文字(?!內容)|敘述|盡量|儘量|最好|希望|麻煩|幫我|但|保持|維持|[縮減刪]成|[縮減刪]到|縮短[到成]|差不多|只要|只寫|頂多|最高|不要寫超過|不要寫?超出|勿超過|整[段篇份個]|全部|全文|描述|總共|總?字數|長度|篇幅|內容|的|請|要|都|就|寫|用|控制在|限制在?|限|上限|大約|大概|約|最多|至多|不要?超過|別超過|不得超過|不可超過|不能超過|少於|小於|低於|不到|在|是|為|到|[：:~～\-–至])|\s'
                    r'|(?<!\d)\d{2,4}(?!\d)|[一二兩三四五六七八九]百(?:[一二三四五六七八九]十)?|個|中文|字|以[內内]|之[內内]|以下|為限|上下|左右|[內内]|之間|好|可以|即可|(?<=[字就])夠|(?<=[字好夠可以內])了|[喔哦啦吧]|[（）()！!？?.…])+')
DIGITS = {d: n for n, ds in enumerate(('', '一', '二兩', '三', '四', '五', '六', '七', '八', '九')) for d in ds}
UNFIX = re.compile('代號|名字|名稱|稱呼|觸發詞|格式|開頭|第一句|最前|最後|結尾')
SURE = re.compile(r'\s*(\d+)\s*[.、｜|]?.*?([01]\.\d\d|對|对|錯|错)\s*(?:[。.，,、；;：:（(｜|\s].*)?')  # Some models copy the phrase before the word, or say why after it.
VERDICT = re.compile('[對对錯错]')
LINE = re.compile(r'\s*(\d+)\s*[.、]*\s*[｜|]?\s*(.+?)\s*')
DOUBT = .2  # Above this likelihood a phrase is shown to the person. Lower finds more mistakes, and more that are none.
DOUBTS = {'qwen4': .55}  # The same for the models of a family that is less sure of everything. It is a part of their tag.
UNSEEN = re.compile('(?:(?:因|由於|因為|被).*|(?:眼睛|雙眼|嘴巴|嘴唇|臉頰|眉毛|瞳孔|五官|表情|神情|和|與|及|、|均|皆|都|也|完全|全部)*)(?:不可見|看不[見到清].*|[無没沒]法看[見到清].*|遮[擋住蓋].*|擋住)')  # 因面向牆壁而無法看見 told of no eyes at all.
MISSING = re.compile('(?:無|沒有|未|看不[到見])(?!袖|框|領|邊|表情).*')  # It says so against the rule, and an image model draws what is named.
# The correction works without a person, so it looks at more phrases than the page shows. A mistake about a thing, a hand, the eyes or the light does the most harm.
# What a phrase says about how much, how it feels or how it is framed is doubted often and is hardly ever a real mistake.
FIRM, SOFT = .2, .55
REPEATS, MOST_ALIKE, FEW_ALIKE = 12, 8, 3  # With more than three the model has mixed up things that belong together.
WORSE = .2  # So much more doubt about what stands in for a phrase speaks for the phrase itself. 18 drafts: 13 right ones came back, and 2 wrong ones.
THINGS = re.compile('目光|視線|望向|注視|看向|看著|光線|陽光|夕陽|照射|照亮|斜照|受光|握|抓|扣|捧|抱|夾|按|壓|托|搭|觸|舉|左側的手|右側的手|(?i:\\b(?:look|gaz|star|light|sun|lit\\b|hold|grip|grasp|hand|finger|touch|press|rais))')
VAGUE = re.compile('微微|輕微|略|微[前側蹙彎翹捲張下]|稍|自然|放鬆|輕鬆|細微|細緻|細膩|淡淡|柔和|明顯|清晰|很大|隱約|模糊|體型|身形|身材|臉型|小巧|飽滿|勻稱|纖細|瘦削|緊繃|'
                   '中景|近景|特寫|視角|平視|角度|構圖|畫面中央|棉質|質地|材質|紋理|木紋|光澤|磨損|皺|褶|縫線|(?i:\\b(?:slight|soft|relaxed|natural|smooth|subtle|gentle|faint|slim|slender|medium shot|close-up|eye level|angle|centred|centered|cotton|texture|glossy|worn|fold|wrinkle|crease|stitch))')
FOREIGN = re.compile('(?<![A-Za-z])(?<![Tt][- ])(?!(?:polo|logo|oversized?|tshirt|bob|cosplay|lolita)(?![A-Za-z]))[a-z]{3,}(?![A-Za-z])')  # Qwen4 lets an English word slip in, such as various 書籍. Capitals may be a print that is really there.
PRINTED = re.compile('印(?![花象度表])|寫[著有了]|字樣|字母|文字|招牌|標[誌語示]|商標|(?i:logo)|排成(?=[A-Za-z ])|[「『“"]')  # The phrase tells of letters in the picture, such as 胸前印有adidas字樣.
AGREED = re.compile('(?:正確|對|没錯|沒錯|無誤|相符|符合|一致)的?')  # Asked what can be seen instead, it says that the phrase is right.
OPENING = re.compile('^(?:應該是|應為|實際上?是|看到的是|是|為)(?=.)')
ABSENCE = re.compile('沒有(?!袖|框|領|邊|表情)|看不[到見]|無法|[沒未][戴穿拿背配見看]')  # Such as 少年沒有戴眼鏡. An image model draws what is named.
DENIED = re.compile('不算|並非|並不|不是|而非|沒有')  # What is not there teaches nothing: 肩膀線條柔和，不算纖薄.
REFUSED = re.compile("^(?:[^：]{1,7}：)?(?:很|非常)?(?:抱歉|對不起|对不起)$|我[^，。]{0,4}(?:[無无]法|不能|沒辦法|没办法)|[無无]法(?:描述|協助|协助|提供|分析|回答|處理|处理)|I(?:'m| am) sorry|I can(?:not|'t|’t)|unable to")  # One phrase of a refusal. 眼睛無法看到 tells of a picture.
BLIND = re.compile("我[^，。：]{0,4}(?:[無无]法|不能|沒辦法|没办法)[^，。：]{0,3}(?:看|辨|確認|确认|確定|确定|判斷|判断|讀|读|得知|描述|說明|说明|協助|协助|提供|分析|回答|處理|处理)"
                   "|(?:can(?:not|'t|’t)|unable to) (?:read|see|make out|tell|identify|recogni[sz]e|describe|help)")  # The model cannot see something. 我不能停 may be a print.
MORE_HANDS = re.compile('有[一兩]?[雙双隻只].*手$')  # Told like a thing of its own, a hand that was described already becomes one more hand.
HAND, SIDE = re.compile('(?<![扶把選歌助水洗鼓射])手(?![錶表機套環提鍊鏈鐲帕杖腕臂肘推帳冊札電工寫稿繪])'), re.compile('([左右])[側邊手上下方]')
HAN = re.compile('[\u4e00-\u9fff]{2}')
WRITTEN = re.compile('[\u4e00-\u9fff]{2}|[A-Za-z]{3}')
COPIED = re.compile('「([｜|：:，]|補充：)」')  # The Chinese questions name the marks like this, and the models copy that: 2.、「｜」藍色外套.
SUPPLIED = re.compile(r'[^｜|]*[｜|]\s*(.+?)\s*')
AT_ONCE, OLLAMA_AT_ONCE = 25, 120  # Phrases in one question of the check. In a longer list more mistakes go by, but not with the model in Ollama, and reading the picture takes it most of the time.


BEHIND = .1  # How much the background counts when only the subject is learned. With nothing at all it would forget how to draw one.
SHIFT = float(os.environ.get('NOCTQ_TRAIN_SHIFT', 0))  # Only for comparing: how much noise the steps of a training have, instead of what 「偏重」 says.
SEED = int(os.environ.get('NOCTQ_TRAIN_SEED', 7))  # Only for comparing too: the same settings trained twice show how much is luck.


Stopped = noctq_stop.Stopped


class Wish(noctq_stop.Generation):
    """The stop button of the page only leaves a file. Whatever takes long asks here a few times a second: the line for the card, the answer of a model, a picture in ComfyUI."""
    def __init__(self):
        super().__init__('training-' + uuid.uuid4().hex)

    def check(self, api=None, pid=None):
        if wanted():
            self.request()
        super().check(api, pid)


class TooLong(RuntimeError):
    """ComfyUI did not come to an end with one trial picture between two steps."""


class Turn(Wish):
    """One trial picture between two steps, or the words for it. It has an end of its own, and a stop does not wait for a ComfyUI that hears nothing."""
    def __init__(self, seconds):
        super().__init__()
        self.until, self.asked = time.monotonic() + seconds, None

    def check(self, api=None, pid=None):
        if not wanted() and time.monotonic() < self.until:
            return
        end = Stopped() if wanted() else TooLong('ComfyUI 太久沒有畫好。')
        self.asked = self.asked or time.monotonic()
        self.request()
        try:
            noctq_stop.Generation.check(self, api, pid)
        except Stopped:
            raise end from None
        if time.monotonic() - self.asked > GRACE:
            raise end


def in_turn(work, *of):
    token = noctq_stop.current.set(Turn(max(TURN, 6 * training.state().get('draw', training.DRAW))))
    try:
        return work(*of)
    finally:
        noctq_stop.current.reset(token)


class Unclear(Exception):
    """The answer is no description, such as a refusal. Its text is the message."""


in_work = contextvars.ContextVar('noctq_picture_in_work', default=None)  # The Work of this thread, or None outside of prepare(). It travels into asyncio.to_thread.


def beside():
    """The Work of this thread when other pictures are in work at the same time, or None."""
    work = in_work.get()
    return work if work and work.desk else None


def say(*words):
    line = ' '.join(map(str, words))
    if (work := beside()) and work.file not in line:
        line = f'{work.file}：{line}'
    print(f'{time.strftime("%H:%M:%S")} {line}\n', end='', flush=True)  # In one piece, or the lines of two pictures get into each other.


def show(work=None, **new):
    """What the page says, text or waiting: about this one picture when others are in work beside it, or about the whole run."""
    if work := work or beside():
        work.desk.show(work, **new)
    else:
        training.note(**new)


def showing(work=None):
    return work.text if work or (work := beside()) else training.state().get('text')


def unsteady():
    """The time of a picture that waited for the card, or that was begun before, tells nothing about the next one."""
    if work := in_work.get():
        work.steady = False


def tell(done, total, text, left=None, **more):
    """Progress for the page and for the window. This is also where a wish to stop is heard."""
    training.note(done=done, total=total, text=text, left=left, **more)
    say(f'{done}/{total}', text)
    listen()


def wanted():
    return (training.HOME / 'stop').exists() or bool((work := beside()) and work.desk.over.is_set())


def listen():
    if wanted():
        raise Stopped()


def halted(name):
    return '已停止。做好的部分都留著。' + training.not_new(training.state()) + training.left_over(training.HOME / name)


@contextmanager
def nothing_to_lose(name):
    """Nobody can interrupt a model that is being loaded, and until then there is nothing to keep. So a stop ends this process, and Windows takes the card back."""
    over = threading.Event()

    def watch():
        while not over.wait(.25):
            if wanted():
                training.note(ended=True, text=halted(name))
                say(halted(name))
                os._exit(0)
    threading.Thread(target=watch, daemon=True).start()
    try:
        yield
    finally:
        over.set()


def pause(seconds):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        listen()
        time.sleep(min(.5, seconds))


@contextmanager
def explained(before):
    """While others use the card, the page says so. As soon as it is free, the page says again what is being done."""
    told, back, work = 0, None, beside()  # A timer does not know whose it is.

    def over():  # The run may have told something newer by now.
        show(work, waiting=False, **({'text': before} if str(showing(work)).startswith(WAITS) else {}))

    def tell_why(why):
        nonlocal told, back
        if back:
            back.cancel()
        if time.monotonic() - told > 1:  # The line for the card looks three times a second.
            show(work, text=WAITS + why, waiting=True)
            unsteady()
            told = time.monotonic()
        back = threading.Timer(1.5, over)
        back.daemon = True
        back.start()
    token = notify.set(tell_why)
    try:
        yield
    finally:
        notify.reset(token)
        if back:
            back.cancel()
            back.join()
            over()


def patient(work, *of):
    """Do this, and do it again while somebody else has the card, or while ComfyUI or Ollama is away. Nothing was sent then, so nothing is done twice.

    Nobody may be there to press the button once more, so it waits for hours, says why, and hears a stop. It goes around one question, one picture or one training, and never around itself.
    waiting in the state of the run tells others that it does not use the card meanwhile."""
    before, until = showing(), None
    while True:
        try:
            with explained(before):
                return work(*of)
        except (GpuAdmissionError, LeaseBusy, Away) as exc:
            until = time.monotonic() + PATIENCE if until is None or isinstance(exc, LeaseBusy) else until
            if time.monotonic() >= until:
                raise GpuAdmissionError(str(exc)) from exc  # Another try would wait as long, so this ends the run.
            why = str(exc).replace('這次沒有送出，請稍後再試。', '')
            unsteady()
            show(text=WAITS + why, waiting=True)
            say(f'等 {LOOK_AGAIN} 秒再試：{why}')
        pause(LOOK_AGAIN)
        show(text=before, waiting=False)


# ---------- the pictures ----------
def fitted(image, edge):
    return ImageOps.fit(image, size_for(image.size, edge), Image.Resampling.LANCZOS)


def check(folder):
    """Tell what is weak about the pictures. None of it stops the training."""
    found = pictures(folder)
    if not found:
        raise SystemExit(f'{folder} 裡還沒有圖片。')
    small = [p.name for p in found if min(training.seen(p)) < SMALL]
    say(f'{len(found)} 張圖。', '' if len(found) >= 10 else '建議 10 到 30 張。太少時，每個人容易畫成同一張臉。')
    if small:
        say('這些圖的短邊不到 512，學到的線條和皮膚會偏糊，有大圖請換掉：', '、'.join(small))
    return found


# ---------- describe, and find the subject ----------
def helper_of(chosen):
    """The model that looks at the pictures. A training from another workbench may name one that is not here."""
    here = {OTHER_CLIP: CONFIG.helper_clip, **CONFIG.large}
    name = current(chosen['描述模型'])
    return name if here.get(name) else BUILT_IN


def checker(chosen):
    """The same settings for the check, which may have a model of its own."""
    return {**chosen, '描述模型': chosen['檢查模型'], '描述思考': chosen.get('檢查思考', {}), '檢查思考': chosen.get('描述思考', {})}


def effort(chosen):
    """How much this model thinks first, for a question to it. The other job of the same model may think and this one not.
    Then both ask with the same context, or Ollama would load the model again at every change."""
    tag = CONFIG.large.get(helper_of(chosen))
    own, other = (noctq_effort.usable(tag, chosen.get(key, {}).get(tag)) for key in training.THOUGHTS)
    return {'think': own} if own else {'context': room(other)} if other else {}


def advised(path, words, chosen):
    """The settings with what the person said about this one picture: a hint that still waits, or the one that these words follow."""
    return {**chosen, '這張的提示': training.said_of(path, words)}


ONLY_A_CODE = re.compile(r'(?:開頭|最前面|第一句|結尾|最後面|最後|最後一句)\s*[：:]?\s*[A-Za-z0-9_-]+\s*[。.]?|(?:(?:always )?(?:start|begin|end) with)\s+[A-Z0-9_-]+[.]?', re.IGNORECASE)


def advice(chosen):
    """What the person said, for the beginning of a request, or ''. A rule that is only a code at the beginning or the end is left out:
    the program puts that one there, and models that were told of it answered with the code instead of an answer."""
    rules = '\n'.join(line for line in chosen['描述方向'].strip().splitlines() if line.strip() and not ONLY_A_CODE.fullmatch(line.strip()))
    return ''.join(f'{label}{said}\n' for label, said in (('這個人對每一張圖的要求：', rules), ('這個人對這張圖說過：', chosen.get('這張的提示', '').strip())) if said)


NOT_THERE = re.compile(r"[不別沒無非]|錯|拿掉|刪|\b(?:no|not|never|without|wrong|remove)\b|n't\b", re.IGNORECASE)


def own_words(chosen):
    """A name or a word of the person cannot be seen in a picture. It is not doubted. What a hint says is not there gets no such trust."""
    return '\n'.join([chosen['描述方向'], *parts_of(chosen)])


def parts_of(chosen):
    """What a hint says of its picture, part by part, without those that take something away."""
    return [p for part in re.split('[，,。；;\n]', chosen.get('這張的提示', '')) if (p := part.strip()) and not NOT_THERE.search(p)]


TO_DO = re.compile(r'^(?:請|再|多|少|先|換|改|重新|補)|[寫写]|描述|詳細|簡[短單]|格式|代號|觸發詞|看一次')  # It tells what to do, and not what the picture shows.


def facts_of(chosen):
    """Those parts that tell what the picture shows: 手上是長笛, but not 她叫小夜 or 多寫衣服的材質."""
    return [p for p in parts_of(chosen) if not (names_in(p) or TO_DO.search(p) or ORDER.search(p) or is_task(p) or longest(p) or shorter(p))]


def names_of(chosen):
    """What the main person is called, by the wish for every picture and by what was said about this one."""
    return [n for rule in (*rules_of(chosen['描述方向']), *parts_of(chosen)) for n in names_in(rule)]


def doubt_of(chosen):
    """How likely a mistake has to be before the person sees it. It is another number for every model."""
    tag = str(CONFIG.large.get(helper_of(chosen), '')).lower()
    return next((limit for family, limit in DOUBTS.items() if family in tag), DOUBT)


SIMPLIFIED = re.compile('[簡简][體体]')
THINK = re.compile('</?think>')  # Qwen4 lets this mark slip in, and what follows it is a line of its own.
ANSWERS = '請用台灣的繁體中文，仔細看圖，逐項回答。', '請只用繁體中文，不要用簡體字，仔細看圖，逐項回答。'
CHANGED_SO = '請仔細看圖，照這個人要改的去改，用台灣的繁體中文寫出改好的整段描述。', '請只用繁體中文，不要用簡體字，照這個人要改的去改，寫出改好的整段描述。'  # What stands last counts most.


PLAIN = JUDGE, POINT, THERE, WHOSE  # Their answers are numbers and set words.


class Shown(bytes):
    """A whole picture as PNG. Some fifty questions look at it, and all of them at the same smaller copy. For a photo of 24 million pixels each copy takes two seconds."""
    @functools.cached_property
    def small(self):
        return smaller(io.BytesIO(self), 1.5)


def small(picture):
    """As a large model sees it. A part that is cut out for one question is no Shown."""
    return picture.small if isinstance(picture, Shown) else smaller(io.BytesIO(picture), 1.5)


def answered(system, picture, chosen, before='', requests=ANSWERS, **how):
    """The model that the person chose looks at a picture.

    It slips into simplified characters now and then, and those are not in the Big5 code page. The program turns them into traditional ones, unless the person wants them.
    When something is left that it does not know, the model is asked once more."""
    helper, english, kind = helper_of(chosen), noctq_harness.in_english(chosen), system
    system, before = noctq_harness.asked(system, chosen), noctq_harness.speak(before, chosen)
    if english:
        requests = noctq_english.CHANGED_SO if requests is CHANGED_SO else noctq_english.ANSWERS
    if is_large(helper):  # It is larger than the card, so loading it takes a while, and it stays until the run is over.
        picture, how = picture and small(picture), {**how, 'keep': 60, 'timeout': 600, 'first': noctq_harness.speak(ONE_PICTURE, chosen), **effort(chosen)}
    for request in requests:
        if request is not requests[0]:
            noctq_asked.again('script')
        answer = COPIED.sub(r'\1', THINK.sub('\n', question(system, before + request, helper=helper, png=picture, **how)))
        if not english and kind not in PLAIN and not SIMPLIFIED.search(own_words(chosen)):
            answer = traditional(answer)
        if kind in PLAIN or (not HAN.search(answer) if english else answer == answer.encode('cp950', 'ignore').decode('cp950')):
            break
    return noctq_english.taken(answer, kind == OBEY) if english and kind not in PLAIN else answer


def unbroken(answer):
    """An answer that was cut off at its length, without the phrase that it broke off in, or without that line when the lines have numbers. A single phrase stays."""
    before, _, last = answer.rpartition('\n')
    if before and re.match(r'\s*\d+\s*(?:[.、](?!\d)|[｜|]|$)', last):
        return before
    left = re.sub(r'[，。；,;\n]?[^，。；,;\n]+$', '。', answer)
    return left if re.search(r'\w', left) else answer


def question(system, request, raw=False, **how):
    """One question. Beside others it is asked from the seat of its picture. After a blank answer or a broken connection it is asked once more in another way, or one bad moment would end the work of a night."""
    if work := beside():
        how['seat'] = work.seat

    def asked():
        with noctq_asked.question(system, request, how) as over:
            answer, whole = asyncio.run(stoppable(ask(system, request, **how)))
            over(answer, whole)
        return (answer, whole) if raw else answer if whole or how.get('schema') else unbroken(answer)

    try:
        return patient(asked)
    except (GpuAdmissionError, LeaseBusy):
        raise  # It has waited long enough.
    except (RuntimeError, OSError) as exc:
        say(f'再問一次：{exc or type(exc).__name__}')
    listen()
    how |= {'seed': random.randrange(1 << 32), 'temperature': max(.5, how.get('temperature', 0))}
    noctq_asked.again('failed')
    return patient(asked)


def extra(system, picture, chosen, *more, **how):
    """A question that only adds to words that are there already. Without an answer nothing is added, and the work goes on."""
    if noctq_harness.skipped(system, chosen):
        return ''
    try:
        return answered(system, picture, chosen, *more, **how)
    except (GpuAdmissionError, LeaseBusy):
        raise
    except (RuntimeError, OSError) as exc:
        say(f'這一題沒有回答，先略過：{exc or type(exc).__name__}')
        return ''


@noctq_asked.during('找手')
def hands(picture, chosen, bones=None, found=None):
    """How many hands can be seen on either side of the picture, as {'左': 1, '右': 0}. None when the model did not point at anything.

    With '別人' it also holds how many of somebody else reach in from outside, and with '不明' those that nobody can tell whose they are. Neither of them is in the first two numbers.
    With '誰' it holds [side, which person] for every hand when there are several persons, and with '身體' where the limbs of a single person point. bones: what training.bones() has.
    What is not there has no key. found: a dict that gets where the heads and the hands are, for a closer look."""
    boxes, half = [], ()
    english = noctq_harness.in_english(chosen)
    names = noctq_english.BOXES if english else {}
    schema = json.loads(functools.reduce(lambda text, name: text.replace(f'"{names[name]}"', f'"{name}"'), names, json.dumps(BOXES, ensure_ascii=False)))
    for part in BOX.findall(extra(POINT, picture, chosen, tokens=400, temperature=.01, schema=schema)):  # A brace is missing now and then, and either half may come first.
        boxes, half = ([*boxes, (part[0] or half[0], part[1] or half[1])], ()) if half and bool(half[0]) != bool(part[0]) else (boxes, part)
    if not boxes:
        return None
    named = [(names.get(name, name), edges) for name, box in boxes if len(edges := [float(x) for x in re.findall(r'[\d.]+', box)]) == 4]
    heads, there = (sorted((edges for name, edges in named if word in name), key=middle) for word in ('頭', '手'))
    there = [box for box in there if real(picture, heads, box, chosen)]
    seen = {'左': 0, '右': 0}
    told = [*zip(there, owners(picture, heads, there, chosen))]
    if found is not None:
        found.update(heads=heads, hands=told)
    for box, whose in told:
        side = '左' if middle(box)[0] < 500 else '右'
        if whose in ('別人', '不明'):
            seen.setdefault(whose, {'左': 0, '右': 0})[side] += 1
        elif whose is not None:
            seen[side] += 1
            if len(heads) > 1:
                seen['人數'] = len(heads)
                if isinstance(whose, int):  # '本人' when nobody was asked, or nothing came back.
                    seen.setdefault('誰', []).append([side, whose])
    if bones and len(heads) == 1 and (lines := pointing(bones, heads[0], told, english)):
        seen['身體'] = lines
    return seen


def real(picture, heads, box, chosen):
    """Whether there is a hand in this box. A hand is about as long as a face, so only a place that is much smaller than the nearest head is looked at by itself."""
    if not heads:
        return True
    image = Image.open(io.BytesIO(picture))
    size = lambda b: max((b[2] - b[0]) * image.width, (b[3] - b[1]) * image.height) / 1000
    if size(box) >= TINY * size(min(heads, key=lambda head: math.dist(middle(head), middle(box)))):
        return True
    part = io.BytesIO()
    around(image.convert('RGB'), box, max(size(box) * 1.6, 40), 448).save(part, 'PNG')
    listen()
    return not re.search(r'看不|\bno\b', answered(THERE, part.getvalue(), chosen, tokens=8, temperature=.01).lower())


TINY = .17  # Of a head. An elbow behind the back was .12, and the part of a hand that shows above a pocket or a bandage .21.


def around(image, box, half, edge):
    """The square around the middle of this box, 2 * half pixels wide, enlarged or made smaller to edge pixels."""
    x, y = (v * side / 1000 for v, side in zip(middle(box), image.size))
    half = min(half, image.width / 2, image.height / 2)
    x, y = (min(max(v, half), side - half) for v, side in zip((x, y), image.size))  # No black edge beside the picture.
    return image.crop([round(v) for v in (x - half, y - half, x + half, y + half)]).resize((edge, edge), Image.Resampling.LANCZOS)


# ---------- a closer look at what is small ----------
SMALL_PART = .2  # Of the longer side of the picture. A head or a hand that is shorter than this is looked at enlarged.
TILE, AT_A_SHEET = 512, 6  # Pixels of every enlarged place, and how many of them share one question. With more they would be made smaller again on the way to the model.

# A phrase about a place with a hand is about the hand when it begins with a part of it or with what a hand does. 杯子是白色陶瓷 and the eyes of a face in the same place are not.
ADVERB = '(?:正在|正|輕輕地?|輕|微微|微|稍微?|緊緊地?|緊|半|自然地?)*'
A_PART = '(?:[一二兩三四五幾各]根)?(?:(?:[大小]?拇|食|中|無名|小)?指(?![示標針揮南])|掌(?![聲機])|拳(?!擊)|虎口|關節)'
A_DEED = ('握(?!把(?!手))|拿(?!鐵)|持(?!續)|執|捏|攥|捧|抱(?!枕)|扶(?![手梯])|按(?!鈕)|壓(?![紋花克])|托(?!盤)|撐|支(?=撐)|抓|搭|碰|觸(?!控)|摸|撫|夾(?!克|子)|勾|扣(?!子|環)|提(?![袋包琴])|拎|舉|端(?=著|起)|拉(?![鍊鏈花麵環桿])|推(?!車)|插(?=[著入在進])|'
          '下?垂|伸|放(?=在|著|開|鬆|到)|靠(?![墊背枕])|貼(?![紙布])|張開|攤|彎(?![道路])|比(?=出|著|讚)|抵|繞|環(?=繞|抱|住)|交(?=握|疊|叉|纏)|纏|揮|敲|敷|摀|遮(?!陽)|蓋住|[朝向](?=[上下內外前後左右])|做出|'
          '用(?=[^，]{0,3}[指掌])')
OF_THE_PLACE = re.compile(f'{ADVERB}(?:{A_PART}|{A_DEED}|戴[著着有上]?[^，]{{0,8}}(?:戒|手套|手錶|錶|手環|手鍊|手鐲|護腕))')
WORN_ON_A_HAND = re.compile('的?(?:指(?![示標針揮南])|掌|手套|戒|手錶|手環|手鍊|手鐲|護腕)')  # Behind a colour: 黑色指甲油.
# 手機, 手套 and 手帕 are things, and no hand.
NO_HAND = '(?![機錶套帕提杖寫工稿繪札冊電推帳])'
OF_WHOM = '(?:(?:左邊的人|右邊的人|左起第.個人|人物|[他她])的?)?'
ITS_NAME = re.compile(f'^{OF_WHOM}(?:(?:畫面)?[左右][側侧]?的?|這[隻只]|該|一[隻只])(?=手{NO_HAND})|^{OF_WHOM}(?=手{NO_HAND})(?<=的)')

HAND_AS_SUBJECT = re.compile(r"^(?:(?:the|this|a|one|her|his|their) )?(?:(?:left|right) )?hand(?: on the (?:left|right)(?: side)?(?: of the picture)?)?(?: of (?:the person on the (?:left|right)|person \d+ from the left))?(?= |$)", re.IGNORECASE)
PART_AS_SUBJECT = re.compile(r"^(?:(?:the|her|his|its|their|with|this) )?(?:(?:(?:left|right) )?hand['’]s )?"
                             r"((?:(?:one|two|three|four|five|all|and|slightly|gently|bent|curled|slender|extended|raised|index|middle|ring|little|pinky) )*(?:fingers?|fingertips?|fingernails?|thumbs?|palm|knuckles?|wrist|nails?))\b"
                             r"(?!-| (?:watch|watches|polish|art|rings?|strap|band|guard|brace|tattoo|puppet|trees?)\b)", re.IGNORECASE)
DOES_A_HAND = re.compile(r'^(?!(?:playing cards?|wrapping paper)\b)(?:(?:is|gently|lightly|loosely|firmly|slightly|softly|tightly) )*'
                         r'(?:(?:hold|grip|grasp|rest|touch|support|wrap|clutch|pinch|press|reach|lift|pull|push|clasp|clench|hang|extend|tuck|squeez|strok|rais|plac|bend)(?:e?s|p?ing)|carr(?:ies|ying)|'
                         r'(?:curl|point|cover|hook|spread|lean|cupp|gestur|mak|wear|ly|brac|dangl|pick|hover|balanc|play|wav)ing|'
                         r'(?:placed|tucked|raised|held|lifted|rested|pressed|curled|wrapped|clenched|folded) (?=on|in|against|under|over|to|near|around|behind|beside|at|up|down))\b', re.IGNORECASE)


def of_the_hand(phrase, name, english=False):
    """A phrase about a place with a hand, with the hand that it is about. The program knows which one that is, the model saw only the place.

    A phrase that is about something else in that place stays as it is, and so does one about both hands or about the hand of somebody else."""
    if english:
        if m := HAND_AS_SUBJECT.match(phrase):
            return name + phrase[m.end():]
        if m := PART_AS_SUBJECT.match(phrase):
            return f'the {m[1]} of {name}{phrase[m.end():]}'
        return f'{name} {phrase}' if DOES_A_HAND.match(phrase) else phrase
    rest = ITS_NAME.sub('', phrase)  # Whatever the model calls the hand, the program knows which one it is.
    if re.match(f'手{NO_HAND}', rest):
        if re.match('手[指掌臂腕背肘勢心]', rest):  # 手指彎曲
            return name[:-1] + rest
        return name + rest[1:].removeprefix('的')
    if OF_THE_PLACE.match(rest):
        return name + rest
    if (colour := COLOUR.match(rest)) and WORN_ON_A_HAND.match(rest, colour.end()):
        return f'{name}的{rest}'
    return phrase


# Behind the name of a person, a part of the face or a thing with a colour takes 的, and what the person does or wears follows at once: 左邊的人戴著眼鏡.
OF_A_FACE = re.compile('[雙双兩两左右]?[隻只]?(?:眼|眉|耳|臉|頰|瞳|睫)|嘴|唇|頭|[長短直捲卷]?髮|瀏海|鼻|額|下巴|脖|頸|表情|神情|目光|視線|' + COLOUR.pattern)


@noctq_asked.during('細看')
def closer(picture, heads, there, chosen):
    """What can be seen in the heads and hands that are small in the picture, as phrases for the description. heads, there: the boxes as hands() found them, there as [(box, whose)].

    They are cut out, enlarged and put side by side, so one question is enough for them. What it tells goes where every other phrase goes, so the check looks at it too."""
    image = Image.open(io.BytesIO(picture)).convert('RGB')
    english = noctq_harness.in_english(chosen)
    wish = '\n'.join(filter(None, (chosen['描述方向'].strip(), chosen.get('這張的提示', '').strip())))  # The same as the questions of the whole picture get.
    wished, own = f'每一張圖的描述都要照這個要求寫：{wish}\n' if wish else '', sum(fixed(chosen['描述方向']), [])

    def longer(box):
        return max((box[2] - box[0]) * image.width, (box[3] - box[1]) * image.height) / 1000

    def person(n, english):
        return titles(len(heads), english)[n] if n is not None and len(heads) > 1 else ''

    def called(n, hand, english):
        """What the request calls a place. n: the person, or None. hand: None for a head, else '別人' or the side."""
        who = person(n, english)
        if hand is None:
            return (f'the head of {who}' if who else 'the head') if english else (f'{who}的頭' if who else '頭')
        if hand == '別人':
            return "somebody else's hand" if english else '別人的手'
        if english:
            return f'the hand on the {"left" if hand == "左" else "right"} side of the picture' + (f' of {who}' if who else '')
        return f'{who}畫面{hand}側的手'

    places = [(box, n, None) for n, box in enumerate(heads)]  # (box, which person, which hand)
    places += [(box, whose if isinstance(whose, int) else None, '別人' if whose == '別人' else '左' if middle(box)[0] < 500 else '右') for box, whose in there if whose is not None]
    places = [place for place in places if longer(place[0]) < SMALL_PART * max(image.size)]
    found = []
    for start in range(0, len(places), AT_A_SHEET):
        some = places[start:start + AT_A_SHEET]
        listen()
        answer = extra(CLOSE + (WISH if wish else ''), sheet(image, [(box, longer(box)) for box, *_ in some]), chosen,
                       wished + listed((n, called(who, hand, english)) for n, (_, who, hand) in enumerate(some, 1)), tokens=60 + 120 * len(some), temperature=.01)
        for m in filter(None, map(LINE.fullmatch, answer.splitlines())):
            if not 0 < int(m[1]) <= len(some):
                continue
            _, n, hand = some[int(m[1]) - 1]
            for phrase in phrases('，'.join(re.split('[｜|]', m[2]))):
                said_english = english or not re.search('[\u4e00-\u9fff]', phrase)  # A wish may ask for English while the instructions are Chinese.
                if hand is None:  # 頭：短髮. Without its colon the label would run into the phrase.
                    phrase = re.sub(rf'^(?:{re.escape(called(n, hand, said_english))}|頭部?|(?:the )?head)\s*[：:]', '', phrase, flags=re.IGNORECASE)
                phrase = re.sub(r'\s*[：:]\s*', ' ' if said_english else '', phrase).strip(' 。')
                if (not re.search(r'\w', phrase) or phrase.lower() in (called(n, hand, english).lower(), '頭', '手', '無', 'none') or ABSENCE.search(phrase)
                        or DENIED.match(phrase) or refused(phrase)
                        or bare(phrase) in own or phrase in wish and ORDER.search(phrase)):  # A copy of the wish. The program puts the fixed words there itself.
                    continue
                who = person(n, said_english)
                if hand is not None:
                    phrase = of_the_hand(phrase, called(n, hand, said_english), said_english)
                if MISSING.match(phrase) or UNSEEN.fullmatch(phrase):  # Behind the name of the hand: 無名指戴著戒指 and 遮住嘴巴 are things that it does.
                    continue
                if hand is None and who and who not in phrase:
                    phrase = f'{who}: {phrase}' if said_english else who + ('的' if OF_A_FACE.match(phrase) else '') + phrase
                found.append(phrase)
    return [*dict.fromkeys(found)]


def sheet(image, places):
    """These places of the picture side by side, each enlarged and with its number above it, as PNG. places: [(box, its longer side in pixels)]."""
    across = math.ceil(math.sqrt(len(places)))
    bar, gap = 40, 8
    board = Image.new('RGB', (across * (TILE + gap) + gap, math.ceil(len(places) / across) * (TILE + bar + gap) + gap), 'white')
    pen, font = ImageDraw.Draw(board), ImageFont.load_default(32)
    for n, (box, longer) in enumerate(places):
        x, y = gap + n % across * (TILE + gap), gap + n // across * (TILE + bar + gap)
        pen.text((x + 4, y), str(n + 1), fill='black', font=font)
        board.paste(around(image, box, max(longer, 40), TILE), (x, y + bar))
    data = io.BytesIO()
    board.save(data, 'PNG', compress_level=1)
    return data.getvalue()


def looked(picture, chosen, bones=None):
    """hands(), and under '細看' what a closer look at the small heads and hands shows.

    Not when the person wants the description short, for every picture or for this one. A detailed description with a limit below its usual length has no room for more either."""
    found = {}
    seen = hands(picture, chosen, bones, found)
    wish, hint = chosen['描述方向'], chosen.get('這張的提示', '')
    limit = longest('\n'.join((wish, hint)))
    full = chosen['描述長度'] == 'rich' and limit is not None and limit < enough(chosen)
    if found and chosen.get('細看') and not (shorter(wish) or shorter(hint) or full) and (more := closer(picture, found['heads'], found['hands'], chosen)):
        seen['細看'] = more
    return seen


def pointing(bones, head, hands, english=False):
    """Where the limbs of a single person point, in lines, or none of them when the joints are those of somebody else or hardly a limb can be seen. hands: [(box, whose)].

    SDPose guesses a hand behind the back too, and it takes the hand of somebody else for one of this person. So a hand is told of only where the model saw one of the person."""
    joints, size = bones['joints'], bones['size']
    if not joints or not noctq_body.same_person(joints, head, size):
        return []
    whose = {}
    for box, one in hands:
        if (own := noctq_body.at_hand(joints, box, size)) and whose.get(own) != '本人':
            whose[own] = one
    without = {('手', own) for own in '左右' if whose.get(own) != '本人'} | {('前臂', own) for own, one in whose.items() if one in ('別人', '不明')}
    limbs = [s for s in noctq_body.segments(joints, size) if s['seen'] and s['part'] in ('前臂', '大腿', '小腿') and (s['part'], s['own']) not in without]
    return noctq_body.facts(joints, size, english, without) if len(limbs) > 1 else []


def posture(seen, chosen):
    """The same as something to read, for the questions that ask how the person stands."""
    return noctq_harness.speak(BODY, chosen) + '\n'.join(seen['身體']) + '\n' if seen and seen.get('身體') else ''




def middle(box):
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


OWNERS = {'本人': '本人（圖中這個人自己的手）', '別人': '別人（手臂從畫面邊緣伸進來，沒有接到圖中任何人的身體）', '不明': '分不清'}
OWNERS_ENGLISH = {'本人': 'own (a hand of the person in the picture)', '別人': 'other (its arm reaches in from the edge of the picture and belongs to nobody who is in it)', '不明': 'unclear'}


def titles(count, english=False):
    """What several persons are called, from left to right."""
    if count == 2:
        return ['the person on the left', 'the person on the right'] if english else ['左邊的人', '右邊的人']
    return [f'person {n + 1} from the left' if english else f'左起第{"一二三四五六七八九十"[min(n, 9)]}個人' for n in range(count)]


def owners(picture, heads, there, chosen):
    """Whose every one of these hands is: '本人' or the number of a person, '別人' when it reaches in from outside, or '不明'. Two answers have to say the same, or two of three."""
    ours = ['本人'] * len(there)
    if not there or not heads or noctq_harness.skipped(WHOSE, chosen):  # Hands alone in a picture are what it is about.
        return ours
    english = noctq_harness.in_english(chosen)
    persons, words = titles(len(heads), english) if len(heads) > 1 else [], OWNERS_ENGLISH if english else OWNERS
    answers = {re.sub('[（( ].*', '', words[one]) if one != '不明' else words[one]: one for one in ([] if persons else ['本人']) + ['別人', '不明']} | {name: n for n, name in enumerate(persons)}

    def place(box):
        return 'bbox_2d ' + json.dumps([round(v) for v in box])
    if english:
        said = (f'There are {len(heads)} persons in the picture. ' + ' '.join(f'The head of {name} is at {place(box)}.' for name, box in zip(persons, heads)) if persons else 'There is one main person in the picture.') + '\nHands:\n'
    else:
        said = (f'圖中有 {len(heads)} 個人。' + ''.join(f'{name}：頭在 {place(box)}。' for name, box in zip(persons, heads)) if persons else '圖中主要的人物只有一位。') + '\n手的位置：\n'
    said += ''.join(f'{n}. {place(box)}\n' for n, box in enumerate(there, 1))
    said += ('The only answers are: {}.\n' if english else '答案只能是其中一個：{}\n').format((', ' if english else '、').join([*(persons or [words['本人']]), words['別人'], words['不明']]))

    def ask_whose(**how):
        listen()
        found = {}
        for m in re.finditer(r'(?m)^\s*(\d+)\s*[.、)）]*\s*[｜|:：]*(.*)$', extra(WHOSE, picture, chosen, said, tokens=30 + 20 * len(there), **how)):
            told = m[2].lower().replace('别', '別')
            told = [(told.index(word), one) for word, one in answers.items() if word in told]
            if told:
                found.setdefault(int(m[1]), min(told, key=lambda t: t[0])[1])
        return [found.get(n) for n in range(1, len(there) + 1)]
    first = ask_whose(temperature=.01)
    if not any(one is not None for one in first):  # No answer to this question.
        return ours
    second = ask_whose(temperature=.7, seed=random.randrange(1 << 32))
    if first == second and None not in first:
        return first
    third = ask_whose(temperature=.7, seed=random.randrange(1 << 32))
    return [next((one for one in three if one is not None and three.count(one) > 1), '不明') for three in zip(first, second, third)]


def ours(seen):
    """How many hands there are on either side that a description may tell of as those of the person."""
    return {side: seen[side] + seen.get('不明', {}).get(side, 0) for side in '左右'} if seen else {}


def lines_for(look, seen):
    """The question with the lines for the hands that are there: none for a side without one, and one more for those of somebody else."""
    for side, n in ours(seen).items():
        look = look if n else re.sub(f'畫面{side}側的手：.*\n', '', look)
    more = (LIMBS if seen and seen.get('身體') else '') + (OTHERS if seen and seen.get('別人') else '')
    if more:
        look = re.sub('(姿勢：.*\n(?:畫面[左右]側的手：.*\n)*)', lambda m: m[1] + more, look)
    return look


def known(seen, english=False):
    """The same in words, for the questions that follow."""
    if not seen:
        return ''
    single, lent, dim, whose = sum(ours(seen).values()) == 1, seen.get('別人'), seen.get('不明'), seen.get('誰', ())
    people = seen.get('人數', max((n for _, n in whose), default=0) + 1)

    def there(some):
        if english:
            return ', '.join(f'{n} on the {"left" if side == "左" else "right"} side of the picture' for side in '左右' if (n := some[side])) or 'none'
        return '，'.join(f'畫面{side}側{"一二三四五六七八九"[min(n, 9) - 1]}隻' for side in '左右' if (n := some[side])) or '沒有'

    def person(n):
        return titles(people, english)[n]
    if english:
        said = f'Hands that are surely in sight: {there(seen)}. '
        if people > 1:
            said += ''.join(f'One on the {"left" if side == "左" else "right"} side belongs to {person(n)}. ' for side, n in whose)
        if dim:
            said += f'Nobody can tell whose these are: {there(dim)}. Write what they do, and not whose they are. '
        if lent:
            said += (f'Hands of somebody else that reach in from outside the picture: {there(lent)}. These hands, their arms and their sleeves do not belong to the person in the picture. '
                     "Never write of them as hands, clothes or movements of that person. When you write of them, say that it is somebody else's hand. ")
        return said + ('Only this one. Do not write of both hands.' if single and not lent else 'There is no other hand.') + '\n'
    said = f'已經確認看得到的手：{there(seen)}。'
    if people > 1:
        said += ''.join(f'畫面{side}側有一隻是{person(n)}的。' for side, n in whose)
    if dim:
        said += f'分不清是誰的手：{there(dim)}。寫它在做什麼就好，不要說是誰的。'
    if lent:
        said += f'從畫面外伸進來的別人的手：{there(lent)}。這些手、手臂和袖子不是圖中人物的，不要寫成人物的手、衣服或動作。要寫的時候，寫明是「別人的手」。'
    return said + ('只有這一隻，不要寫成雙手。' if single and not lent else '沒有別的手。') + '\n'


NOT_OURS = re.compile(r"[別别]人|他人|另一[個位]人|畫面外|somebody else|someone else|another person|other person|stranger", re.IGNORECASE)


def mixed(picture, said, seen, chosen):
    """Those of these phrases that give the hand, the sleeve or the movement of somebody else to the person. Asked only when there is such a hand."""
    if not said or not (seen and seen.get('別人')):
        return set()
    listen()
    answer = extra(MIXED, picture, chosen, known(seen, noctq_harness.in_english(chosen)) + listed(enumerate(said, 1)), tokens=120, temperature=.01)
    found = {said[n - 1] for n in map(int, re.findall(r'(?<!\d)\d+(?!\d)', answer)) if 0 < n <= len(said)}
    found = {p for p in found if not NOT_OURS.search(p) and p not in own_words(chosen)}
    return found if 2 * len(found) <= len(said) else set()  # A model that names nearly all of them did not look.


def unmixed(picture, words, seen, chosen):
    """The description without those phrases."""
    if gone := mixed(picture, phrases(words), seen, chosen):
        say('別人的手被寫成人物的，拿掉：' + '；'.join(p for p in phrases(words) if p in gone))
        return '，'.join(p for p in phrases(words) if p not in gone) + '。'
    return words


def flat(words):
    """The description in one line, as the questions have it."""
    if '\n' not in words:
        return words
    return '，'.join(phrases(words)) + '。' if HAN.search(words) else ', '.join(phrases(words))


GIVEN = re.compile('^(?:[別别]人|[畫画]面[左右][側侧])的')


def laid(words, lines):
    """The finished description with the line breaks of these lines: those that the model wrote, or those that were there before.

    A phrase that stands for another one takes its place. What is new at the end gets a line of its own, and anything else stays with the phrase before it."""
    lines = [line for line in lines if line.strip()]
    if len(lines) < 2:
        return words
    read = [told(line) for line in lines]  # A line as the description has it: 畫面左側的手向前伸 for 畫面左側的手：向前伸. None without a label.
    rows = [{*phrases(re.sub('^[^：，]{1,7}：', '', line)), *phrases(line), *some} for line, some in zip(lines, read)]
    stands = {now: was for was, now in differences('\n'.join(lines), words) if was and now}

    def row(p):
        bare = GIVEN.sub('', p)  # attached() puts the hand in front of a phrase that no line tells it of.
        bare = bare if PART_OF_A_HAND.match(bare) else p  # Only there: the 樹 of 畫面左側的樹 is in many lines.
        for q in (p, bare):
            if found := [i for i, some in enumerate(rows) if q in some]:
                return next((i for i in found if p[:len(p) - len(q)] in lines[i]), found[0])
        return next((i for q in (p, bare) for i, line in enumerate(lines) if q in line), None)
    parts = [p for p in re.findall(r'[^，。；,;\n]+[，。；,;\n]*', words) if p.strip('，。；,;\n ')]
    found = [row(p) if (p := part.strip('，。；,;\n ')) not in stands or row(p) is not None else row(stands[p]) for part in parts]
    known = [i for i, r in enumerate(found) if r is not None]
    if not known:
        return words
    out, now = '', found[known[0]]
    for i, part in enumerate(parts):
        r = found[i] if found[i] is not None else len(lines) if i > known[-1] else now
        if r != now:
            out = out.rstrip('，。；,; \n') + ('。' if HAN.search(out) else '') + '\n'
        now = r
        out += part.lstrip() if out.endswith('\n') else part
    return out.strip()


def enlarged(seen, said=()):
    """The phrases of the closer look as they join these ones, behind them."""
    close = (seen or {}).get('細看')
    return told('補充：' + '，'.join(close), said, seen)[len(said):] if close else []


def described(picture, chosen, again=False, hint='', lines=None, seen=..., more=True, aside='', alone=True):
    """What is in a picture, in one line. Asked again it is another answer every time, so that the person can choose. Unclear when it is no description.

    lines: a list that gets the lines of the model, for laid(). seen: the answer of looked(), when it was asked before. more: whether a short one is asked for more details.
    aside: something to read beside the wish. alone: this is the whole description, and no draft that is merged with others afterwards."""
    lines = [] if lines is None else lines
    lines.clear()
    how, wish = {'seed': random.randrange(1 << 32), 'temperature': .7} if again else {}, '\n'.join(filter(None, (chosen['描述方向'].strip(), hint)))
    wished = f'每一張圖的描述都要照這個要求寫：{wish}\n' if wish else ''
    looks, answer = LOOKS if chosen['描述長度'] == 'rich' else (DESCRIBE,), ''
    large = is_large(helper_of(chosen))
    seen, strict = (looked(picture, chosen) if large else None) if seen is ... else seen, lambda look: look.replace(SIDES, EDGE + SIDES) if large else look
    for last, look in ((look is looks[-1], look) for look in looks):
        listen()
        answer += answered(strict(lines_for(look, seen)) + (WISH + (ANYWHERE if last else LATER) if wish else ''), picture, chosen,
                           wished + aside + (posture(seen, chosen) if '姿勢：' in look else '') + known(seen, noctq_harness.in_english(chosen)), tokens=1100 if len(looks) > 1 else 600, **how) + '\n'
    said = told(answer, seen=seen, wish=wish)
    close = enlarged(seen, said)
    if gone := mixed(picture, [*said, *close], seen, chosen):  # One question for both.
        said, close = ([p for p in some if p not in gone] for some in (said, close))
    words = ' '.join(answer.split())
    lines += answer.splitlines()
    if len(said) < 3 and any(map(refused, phrases(words))) or not (WRITTEN if noctq_harness.in_english(chosen) or re.search('英文|english', wish, re.IGNORECASE) else HAN).search(words):
        if again:
            raise Unclear(words)
        return described(picture, chosen, True, hint, lines, seen, more, aside, alone)
    if not said:
        return '，'.join(placed(phrases(words), chosen['描述方向'])) + '。' if any(fixed(chosen['描述方向'])) else words  # Some models write one paragraph without the labels. It does as well.
    (look, most), limit = details(chosen), longest(wish)
    for _ in range(2 if len(looks) > 1 and more and not (limit and chosen['自動修正'] and not hint) else 0):  # A plain picture may stay shorter. Below a limit, the correction asks for what has to be there first.
        if len(words := '，'.join(said)) >= min(enough(chosen), limit or enough(chosen)):
            break
        listen()
        new = told(extra(strict(look) + (WISH if wish else ''), picture, chosen, f'{wished}{known(seen, noctq_harness.in_english(chosen))}已經寫好的描述：{words}\n', tokens=max(700, 30 * most), **how), said, seen)[len(said):]
        said += (more := fitting(said, new[:most], limit))
        lines.append('，'.join(more))
    # What the closer look found comes last, and only what is not told yet. In a draft that is merged later, the merge decides between phrases that cannot both be true.
    if came := fitting(said, [p for p in close if not any(tells(q, p) or alone and of_whom(p) == of_whom(q) and exclude(p, q) > 1 for q in said)], limit):
        if alone:  # It may tell once more in other words what stands there already.
            lead = max(2, len(told(next(filter(str.strip, lines), ''), seen=seen)))
            left = phrases(unrepeated(picture, '，'.join([*said, *came]) + '。', chosen, lead))
            said, came = ([p for p in some if p in left] for some in (said, came))
        said += came
        lines.append('，'.join(came))
    return '，'.join(placed(said, chosen['描述方向'])) + '。'  # The words of a hint are the business of the model: 開頭的代號拿掉 gives no opening.


def plainly(picture, chosen, again=False, hint='', before=''):
    """(the answer of the model to the words of the person alone, whether it came to its end)."""
    helper, how = helper_of(chosen), {'seed': random.randrange(1 << 32), 'temperature': .7} if again else {}
    if is_large(helper):
        picture, how = small(picture), {**how, 'keep': 60, 'timeout': 600, **effort(chosen)}
    answer, whole = question('', noctq_harness.sent(chosen, hint, before), raw=True, helper=helper, png=picture, tokens=2048, **how)
    return THINK.sub('', answer).strip(), whole


def longest(wish):
    """The most characters that the person wants in one description, or None: 200 字以內, 最多兩百字, 約 150 到 200 字. Not from 400 字以上, and not from what is about one phrase."""
    found = []
    for clause in re.split('[，。；;、,\n]', wish):
        if AMOUNT.fullmatch(clause.strip()) and (given := re.findall(r'(\d{2,4}|[一二兩三四五六七八九]百(?:[一二三四五六七八九]十)?)\s*(?=個|中文|字)', clause)):
            n = given[-1]
            found.append(int(n) if n.isdigit() else DIGITS[n[0]] * 100 + (DIGITS[n[2]] * 10 if len(n) > 2 else 0))
    return min((n for n in found if n >= 50), default=None)  # 每一句都要短，20 字以內 is about a phrase.


def enough(chosen):
    return ENOUGH_ENGLISH if noctq_harness.in_english(chosen) else ENOUGH


def shorter(said):
    """Whether all of the description is to be shorter, and not a part of it: 寫短一點, but not 背景簡單一點."""
    return any('只' in m[0] or not OF_A_PART.search(re.split('[，。；;、,\n]|所以|因此|但是?|不過', said[:m.end()])[-1]) for m in SHORTER.finditer(said))


def details(chosen):
    """(the question for more details, how many phrases of one answer are taken). The person sets the number."""
    most = int(chosen.get('補寫句數') or training.DEFAULTS['補寫句數'])
    return MORE if most == 12 else MORE.replace('eight to twelve', f'{-(-most * 2 // 3)} to {most}'), most


def fitting(said, new, limit):
    """Those of the new phrases that still fit into the length that the person wants."""
    if limit is None:
        return [*new]
    left, fit = limit - len('，'.join(said)), []
    for p in new:
        if len(p) + 1 <= left:
            fit.append(p)
            left -= len(p) + 1
    return fit


def filled(picture, words, before, chosen, hint='', check=False, never=()):
    """The words after a change, with more details when the change made a detailed description too short. One that was short before only gets back what it lost.

    Never when the person wants it short, and never what the change took away. never: what an earlier change took away."""
    wish = '\n'.join(filter(None, (chosen['描述方向'].strip(), hint)))
    if words == before or chosen['描述長度'] != 'rich' or shorter(chosen['描述方向']) or SHORTER.search(hint) or longest(wish):
        return words
    was = len('，'.join(phrases(before)))
    goal = enough(chosen) if was >= enough(chosen) else .9 * was
    now, gone, large = phrases(words), {*phrases(before), *never} - {*phrases(words)}, is_large(helper_of(chosen))
    look, most = details(chosen)
    for _ in range(2):
        if len('，'.join(now)) >= goal:
            break
        listen()
        new = told(extra(look + (EDGE if large else '') + (WISH if wish else ''), picture, chosen, (f'每一張圖的描述都要照這個要求寫：{wish}\n' if wish else '') + f'已經寫好的描述：{"，".join(now)}\n',
                         tokens=max(700, 30 * most), temperature=.01), now)[len(now):]
        new = [p for p in new if not any(p in g for g in gone) and not ABSENCE.search(p) and not foreign(p, wish) and not any(w in p for rule in rules_of(wish) for w in forbidden(rule))][:most]
        new = fitting(now, new, was if was < enough(chosen) else None)
        gone.update(new)
        if check:
            good, _ = confirmed(picture, new, chosen)
            new = [p for p in new if p in good]
        now[len(now) - bool(BACK.search(wish)):len(now) - bool(BACK.search(wish))] = new  # What the person wants last stays last.
    return words if now == phrases(words) else '，'.join(now if hint else placed(now, chosen['描述方向'])) + '。'  # A hint may have taken the opening away. kept() knows.


def revised(picture, words, hint, chosen, said=None):
    """The same description with what a person wants changed. The other phrases stay, so nothing that was right gets lost. Unclear when it is no description, or the same one.

    said: the words of the person alone, when the hint holds more."""
    said = hint if said is None else said
    most, best = longest(said), ''
    # Now and then only the phrase that changes comes back. Told to stay below 200, the models wrote 112 and more.
    least = min(.3 * most / len(words), .6) if most and words else .05 if shorter(said) else .3 if LESS.search(said) or SHORTER.search(said) else .6
    full = 0 if most or SHORTER.search(said) or LESS.search(said) or len(words) < enough(chosen) else FULL
    for how in ({}, {'seed': random.randrange(1 << 32), 'temperature': .7}):  # Once more when nothing changed, or when it said something else.
        listen()
        answer = answered(REVISE, picture, chosen, f'現在的描述：{words}\n這個人要改的：{hint}\n', CHANGED_SO, tokens=1500, **how)
        lines = [line.strip() for line in answer.splitlines() if line.strip()]
        new = '，'.join(told(answer)) + '。' if len(lines) > 2 and all(map(PART.fullmatch, lines)) else '，'.join(line.strip('，。 ') for line in lines) + '。' if len(lines) > 1 else ''.join(lines)
        new = re.sub(r'^[^，。：:]{0,8}描述[：:]\s*', '', new)
        whole = len(new) > least * len(words)
        if (WRITTEN if noctq_harness.in_english(chosen) else HAN).search(new) and phrases(new) != phrases(words) and whole and not any(map(refused, phrases(new))):
            if len(new) >= full * len(words):
                return new
            best = max(best, new, key=len)  # It dropped more than what had to change.
    if best:
        return best
    raise Unclear(new)


def followed(answer):
    """Whether the model says that the description does what a rule wants: 有, 有（目光直視前方）, but not 有提到背景，要拿掉."""
    first, *rest = re.split('[（(，。,；;]', answer.strip(' 。：:「」[]*'), maxsplit=1)
    return bool(KEPT.fullmatch(first.strip(' 」'))) and not (rest and STILL.search(rest[0]))


def rules_of(wish):
    return [r.strip() for r in re.split('[\n。；;]', wish) if r.strip()]


def names_in(rule):
    """What the main person is called by a rule. Any one of the names will do. 貓一律稱呼為小黑 names nobody."""
    first, *others = phrases(ASIDE.sub('', rule)) or ['']
    m = NAMED.match(first)
    names = [WHO.sub('', AND_SO_ON.sub('', n.strip())).strip(' 「」『』"“”') for n in re.split('、|或', m[1])] if m else []
    if any(not n or '的' in n or TELLS.search(n) or ABOUT.search(n) for n in names) or others and not (TELLS.search(others[0]) or ABOUT.match(others[0])):  # 小夜，阿哲 tells of two.
        return []
    return names


def bare(text):
    """The code behind the words that only tell to write it: always NQ25D. Anything else stays as it is."""
    word = GIVES.sub('', text, count=1) if GIVES.match(text) else text
    return word if CODE.fullmatch(word) else text


def is_task(text):
    """Whether these English words tell what to do or what to write of. Such words are not copied into a description."""
    return bool(DEEDS.match(text) or GOES_ON.match(text) or TOPICS.fullmatch(text) or AND_DO.search(text))


def given(text, names, signed):
    """[(word, whether that is certain)] when a part of an opening gives words just as they stand, or None. A short word behind a sign may be a name: 開頭：小夜."""
    word = AND_SO_ON.sub('', text.strip())
    if re.fullmatch(rf'(?:{QUOTED.pattern}\s*)+', word):
        return [(w.strip(), True) for quoted in QUOTED.findall(word) for w in re.split('[，,、]', quoted) if w.strip()]
    word = word.strip(' 「」『』"“”[]［］【】{}<>')
    code = re.match('[ -~]*[A-Za-z][ -~]*', word)
    rest = word[code.end():] if code else word
    if not rest:
        word = bare(word)
        return None if word and is_task(word) else [(word, True)] * bool(word)
    if rest in names:
        return [(word, True)]
    return [(word, False)] if signed and len(rest) < 5 and '的' not in rest and not TELLS.search(rest) and not ABOUT.search(rest) else None


def standing(wish):
    """[(rule, the words that open every description by it, those that close it, what else it says)]. 先寫人物，再寫動作 has no such words, and 下一刻的動作 behind a code is no word either."""
    names, where, signed, loose, rules = [n for rule in rules_of(wish) for n in names_in(rule)], None, False, {}, []
    for rule in rules_of(wish):
        found, others = {FRONT: [], BACK: []}, []
        for part in re.split('[，,、](?![^「『“]*[」』”])', ASIDE.sub('', rule)):
            text, frame = part, False
            if marks := sorted(((m.start(), m.end(), kind) for kind in found for m in kind.finditer(part)), key=lambda mark: mark[0]):
                (first, first_end, _), (last, last_end, where) = marks[0], marks[-1]
                lead = LEAD.match(part, last_end)
                text, frame, sign = part[lead.end():], last_end == len(part), part[first_end:lead.end()]
                firm = re.search('固定|一律|觸發詞', sign) and not re.search('[用放加]', sign)
                signed = bool(firm or re.search('[：:]', sign) and not re.search('[寫用放加是為有]', lead[0]))
                loose[where] = not firm and not re.search('[頭头尾]|第一|最前', part[first:last_end])  # 格式：純文字 is about all of it.
                if frame:  # 都以小夜開頭, or 把 NQ25D 放在最前面.
                    text = re.sub('(?:[都要請]*[放在]+|當作?|作為?|做為?|為)$', '', part[first_end if len(marks) > 1 else 0:last].strip())
                    text, signed = LEAD.sub('', re.split('[以把]', text)[-1], count=1), '以' in text
                if re.search('[不別勿]|禁止|避免', part[:first]):
                    where = None
            words = given(text, names, signed) if where else None
            if words:
                found[where] += words
                where = None if frame else where
            elif words is None:
                others.append(part.strip())
                if where and not marks and not longest(part) and not re.search('^(?:然後|接著|再|才)|[不別]', part):  # NQ25D，下一刻，人物 lists what to write of.
                    found[where] = [w for w in found[where] if w[1]]
                where = where if frame else None
            if frame:  # The words may come next: 每張都這樣開頭, and then NQ25D.
                signed = False
        found = {kind: [] if loose.get(kind) and not any(sure for _, sure in some) else some for kind, some in found.items()}
        rules.append((rule, [w for w, _ in found[FRONT]], [w for w, _ in found[BACK]], [p for p in others if not re.match('然後|接著|再|才', p)]))
        where = where if where and not found[where] else None  # The words may stand in the line below: 格式：, and then NQ25D，小夜.
    return rules


def fixed(wish):
    """([words that open every description], [words that close it]), when the wish gives them as they stand: 用這個格式開頭：NQ25D，小夜，然後才寫畫面.

    The model leaves them out now and then, and asked whether they are there it says yes. So they are put there without it."""
    rules = standing(wish)
    return [*dict.fromkeys([*(w for _, front, _, _ in rules for w in front), *copied(OPENS, wish)])], [*dict.fromkeys([*(w for _, _, back, _ in rules for w in back), *copied(CLOSES, wish)])]


def copied(order, wish):
    """The words to copy from an order in English: Start with NQ25D, 1boy. What it only tells about, as in: start with the pose, is no such word."""
    found = []
    for m in order.finditer(wish):
        if re.search(r"\b(?:not|never|don't|without|avoid)\b[^.\n]*$", wish[:m.start()], re.IGNORECASE):
            continue
        if words := re.match(rf'(?:{QUOTED.pattern}[\s,，]*)+', m[2]):
            found += [w.strip() for quoted in QUOTED.findall(words[0]) for w in re.split('[，,、]', quoted) if w.strip()]
            continue
        for i, part in enumerate(re.split('[，,、]', re.split(r'\.(?:\s|$)', m[2])[0])):
            part = part.strip(' \'"[]{}<>')
            first, *more = AND_DO.split(part, maxsplit=1)
            if CODE.fullmatch(word := bare(first)):  # Start with NQ25D and describe the pose.
                found.append(word)
                if more:
                    break
                continue
            if not part or is_task(part) or re.match('an?\\b', part, re.IGNORECASE) or not (CODE.fullmatch(part) or m[1].strip() and len(part.split()) < 5 or found and i and len(part.split()) == 1):
                break
            found.append(part)
    return found


def forbidden(wish):
    """The words that must not stand in any description: 不寫少年、少女或老人."""
    return [w for m in BANNED.finditer(wish) for w in (re.sub('^任何|等.*$|這些字$|的字$|字眼$', '', w).strip(' 「」') for w in re.split('[、或和與及/]', m[1])) if 1 < len(w) < 7]


def placed(said, wish):
    """Words that the person wants at the beginning or at the end stand there. What is added later would come behind them."""
    front, back = fixed(wish)
    said = [p for p in said if not (DEEDS.match(p) and p.lower() in wish.lower())]  # The model copies what it was told to do.
    if own := '|'.join(map(re.escape, sorted([*front, *back], key=len, reverse=True))):  # The model copies the rule too: 開頭NQ25D.
        said = [p for p in said if bare(p) not in (*front, *back)]
        said = [q for p in said if (q := re.sub(rf'^(?:{ORDER.pattern}|是|為|[：:\s])+(?=[「『"“]?(?:{own}))', '', p)) not in (*front, *back) and re.sub(rf'{own}|{ORDER.pattern}', '', q).strip(' 、：:「」『』"“”')]
    return [*front, *said, *back]


def renewed(path, words, wish):
    """The words without what the program put at the beginning or the end of them for an earlier wish."""
    gone = {*(training.checks(path.parent).get(path.name) or {}).get('own', ())} - {*sum(fixed(wish), [])}
    return '，'.join(p for p in phrases(words) if p not in gone) + '。' if gone & {*phrases(words)} else words


def kept(words, hint, wish):
    """The words after a hint, with the fixed ones that the change may have cost. Not those that the hint takes away: 名字改成小花, 不要寫小夜."""
    if not (own := sum(fixed(wish), [])):
        return words
    said, gone = phrases(words), [p for p in own if re.search(rf'(?:不是|不叫|不要寫?|刪掉?|去掉|拿掉|移除)\s*「?{re.escape(p)}|{re.escape(p)}\s*」?(?:{INTO.pattern})', hint)]
    if INTO.search(hint) and UNFIX.search(hint):
        name, code = re.search('名字|名稱|稱呼', hint), re.search('代號|觸發詞', hint)  # 小夜 is a name, and NQ25D is a code.
        gone += [p for p in own if p in hint] or [p for p in own if bool(name) == bool(code) or p.isascii() == bool(code)]
    return '，'.join(p for p in placed(said, wish) if p in said or p not in gone) + '。'


def lacking(picture, words, chosen, hint='', stays=()):
    """[(rule of the person, what is still to be done)] for the words of one picture. hint, stays: what comes before the rules, and the phrases that it made."""
    wish = chosen['描述方向']
    own, some = [*sum(fixed(wish), []), *stays], phrases(words)
    lacks = [(rule, f'「{p}」裡的「{w}」要照這個要求換掉') for rule in rules_of(wish) for w in forbidden(rule) for p in some if w in p and p not in own and w not in hint]  # The model says that they are not there.
    if not (rules := [rule for rule, front, back, others in standing(wish) if others or not (front or back)]):  # The program has seen to those.
        return lacks
    return lacks + unmet(picture, words, rules, chosen, hint)


def unmet(picture, words, rules, chosen, hint=''):
    """[(rule, what is still to be done)] in the eyes of the model. hint: what comes before the rules."""
    some = phrases(words)
    listen()
    # A rule may be about the first or the last phrase, and in a long description the model does not find them.
    answer = extra(OBEY, picture, chosen, f'{FIRST.format(hint) if hint else ""}要求：\n{listed(enumerate(rules, 1))}\n描述：{words}\n第一句：{some[0]}\n最後一句：{some[-1]}\n', tokens=60 + 50 * len(rules), temperature=.01)
    said = {int(m[1]): re.split('[｜|]', m[2])[-1].strip(' 。') for m in map(LINE.fullmatch, answer.splitlines()) if m}
    return [(rule, said[n]) for n, rule in enumerate(rules, 1) if said.get(n) and not followed(said[n])]


def obeyed(picture, words, chosen):
    """(the words with everything that the person wants in every description, the new phrases that the picture may not show).

    A name or a word that the person wants cannot be seen in a picture, so the check takes it for a mistake. That is why this comes last, and why its phrases stay."""
    if any(fixed(chosen['描述方向'])):  # The words may be older than the wish.
        words = '，'.join(placed(phrases(words), chosen['描述方向'])) + '。'
    if not (lacks := lacking(picture, words, chosen, chosen.get('這張的提示', '').strip())):
        return words, []
    say('沒有照要求寫：' + '；'.join(f'{rule} → {what}' for rule, what in lacks))
    try:
        new = revised(picture, words, still(lacks), chosen, '；'.join(rule for rule, _ in lacks))
    except Unclear:
        return words, []
    new = '，'.join(placed(phrases(new), chosen['描述方向'])) + '。'
    fresh = [p for p in phrases(new) if p not in phrases(words)]
    return new, compared(picture, '，'.join(fresh), chosen)[0] if fresh else []


FIRST = '這個人對這張圖另外說過：{}。這一句最優先，和要求不同的地方照這一句。\n'


def wished(picture, words, first, hint, chosen, sure):
    """The words after a hint, put right once by the wish for every picture. The hint comes before it: what it changed stays, and what it took away does not come back.

    first: the words before the hint. sure: whether they follow the hint now, so that they have to do so afterwards."""
    said, stays = phrases(words), [p for p in phrases(words) if p not in phrases(first)]
    if not (lacks := lacking(picture, words, chosen, hint, stays)):
        return words
    say('沒有照要求寫：' + still(lacks))
    try:
        now = phrases(revised(picture, words, f'{still(lacks)}。{FIRST.format(hint)}' + (f'這幾句一字不改：{"，".join(stays)}' if stays else ''), chosen, '；'.join(rule for rule, _ in lacks)))
    except Unclear:
        return words
    new = []
    for tag, i, j, k, m in difflib.SequenceMatcher(None, said, now, autojunk=False).get_opcodes():
        lost, other = [p for p in said[i:j] if p in stays and tag != 'equal'], now[k:m]
        for p in lost:  # It comes back in the place of what stands for it now: 看著鏡頭 for 看著右邊.
            other = [q for q in other if q not in difflib.get_close_matches(p, other, 1, .4)]
        new += lost + other
    new = '，'.join(p for p in dict.fromkeys(new) if p in said or p not in phrases(first)) + '。'
    longer = len(new) > len(words) and (SHORTER.search(hint) or longest(hint))
    return words if longer or phrases(new) == said or sure and unmet(picture, new, rules_of(hint), chosen) else new


def still(lacks):
    return '；'.join(f'{rule}（{what}）' for rule, what in lacks)


def heeded(picture, words, hint, chosen):
    """(the words, what of the hint they still do not say). A hint is about one picture, once. So its words are left to the model: 開頭的代號拿掉 gives no opening."""
    for more in (True, False):
        if not (lacks := unmet(picture, words, rules_of(hint), chosen)) or not more:
            return words, lacks
        say('沒有照提示改：' + still(lacks))
        try:
            words = revised(picture, words, still(lacks), chosen, hint)
        except Unclear:
            return words, lacks


def minded(picture, words, chosen):
    """(the words with what the person said about this picture, what they still do not say, what the picture seems to show in another way). The person comes first, and learns of it."""
    if not (said := chosen.get('這張的提示', '').strip()):
        return words, [], []
    after, lacks = heeded(picture, words, said, chosen)
    facts = facts_of(chosen)
    doubt = weighed(picture, facts, chosen) if facts else {}
    return kept(after, said, chosen['描述方向']) if after != words else words, lacks, [p for p in facts if doubt.get(p, 0) > SOFT]


def refused(phrase):
    """Whether the model speaks of itself instead of the picture: 我無法辨識背包上的logo. A phrase that only tells of letters does not: 衣服上印著我不能停."""
    return bool(REFUSED.search(phrase) and (not PRINTED.search(phrase) or BLIND.search(phrase)))


def handed(label, line):
    """The line about a hand with the hand that it is about. 畫面左側的手：向左下方伸展 would leave a phrase about nothing."""
    m, first = re.search('((?:[別别]人|[畫画]面([左右])[側侧])的)手', label), next(iter(phrases(line)), '')
    if not m or not first or NOTHING.search(first) or MISSING.fullmatch(first) or refused(first):
        return line
    if first.isascii():
        return line if HAND_IN_ENGLISH.search(first) else (f'the hand on the {"left" if m[2] == "左" else "right"} side of the picture ' if m[2] else "somebody else's hand ") + line
    if not m[2]:  # Every phrase of it: 手臂穿著黑色長袖 behind the first one would be the arm of the person again.
        line = '，'.join(re.sub('^(?=手|袖|前臂|指|拇指|食指)', m[1], p) if '別人' not in p else p for p in phrases(line))
        first = next(iter(phrases(line)))
        return line if '別人' in first else re.sub('(?=手)', m[1], line, count=1) if '手' in first else m[1] + '手' + line
    if PART_OF_A_HAND.match(line):
        return m[1] + line
    does = re.sub('(?:握|捏|攥)[^手臂]{0,8}拳頭?', '', first)  # 握成拳頭 does not say which hand.
    if HOLDS_A_HANDLE.match(does):
        does = does.replace('手柄', '')
    return line if OF_A_HAND.search(does) else m[1] + '手' + line


def titled(label, line):
    """The line with what it is about, where only the label told it: 光線：來自上方."""
    first = next(iter(phrases(line)), '')
    if not first or first.isascii() or NOTHING.search(first) or MISSING.fullmatch(first) or refused(first):
        return line
    if re.search('光[線线]', label) and not re.search('光|影|照|天|日|夜|燈|室', first):
        return '光線' + line
    return re.sub('^是(?!否)', '', line) if re.search('背景|近[處处]|[遠远][處处]', label) else line


def lent(phrase, seen):
    """The phrase with the words that a hand is somebody else's, where the person has none that it could be: 畫面左側的手握著杯子 with only the hand of the viewer on that side."""
    others, own = (seen or {}).get('別人'), ours(seen)
    if not others or not any(others.values()) or re.search("別人|他人|旁人|觀看者|else's", phrase):
        return phrase
    for side, there in others.items():
        if there and not own[side]:
            phrase = re.sub(f'畫面{side}側的手(?![臂肘腕])', f'畫面{side}側別人的手', phrase)
            phrase = re.sub(rf'\b(?:the|a|one) hand on the {"left" if side == "左" else "right"} side', f'somebody else\'s hand on the {"left" if side == "左" else "right"} side', phrase, flags=re.IGNORECASE)
    if not any(own.values()) and not re.search('口袋|褲袋|衣袋|背後|身後|背在|交疊|抱胸', phrase):  # Those are where the person hides the own ones.
        phrase = re.sub('(?<=[一二兩三四幾][隻雙])手(?![臂肘腕])', '別人的手', phrase, count=1)
    return phrase


OF_A_HAND = re.compile('(?<![把扶])手(?![把機提錶表套環鍊鏈帕杖槍])|臂|指|掌|拳')
# 高舉握住雨傘的長手柄 begins with what a hand does: the handle is no word of that hand. 手柄為黑色木質 is about the handle, and a hand put in front of it breaks the sentence.
HOLDS_A_HANDLE = re.compile('^[^，的被所把]{0,4}?(?:握(?![把柄])|抓(?!痕)|持|攥|捏|舉|举|(?:提|拿|拎|扶|按|推|拉|撐|撑|托|扛)(?:[住著着起]|(?=手柄))).*手柄')
PART_OF_A_HAND = re.compile('手[臂掌指腕背肘]|[五四三兩]指|拇指|大拇指|食指|指尖|掌心|前臂')
HAND_IN_ENGLISH = re.compile(r'\b(?:hands?|palms?|fingers?|fists?|arms?|wrists?|thumbs?)\b', re.IGNORECASE)


def told(answer, said=(), seen=None, wish=''):
    """The phrases of an answer behind those that are there already, each of them once.

    wish: what the person wants in every description. The model does it in lines of its own: words before the first label or behind the last one,
    or a label that nobody asked for. That label stays, because 白色 alone does not tell that it is about 鞋子."""
    said, single, lines = [*said], seen and sum(ours(seen).values()) == 1, []
    given = [noctq_english.labelled(line) for line in answer.splitlines() if line.strip()]  # Asked in Chinese for English words, it writes some of the labels in English too.
    asked = [i for i, line in enumerate(given) if PART.fullmatch(line)]
    for i, line in enumerate(given if asked else ()):
        if m := PART.fullmatch(line):
            line, label = m[1].strip(' 。'), re.search('(頭髮|头发|眼睛)[^：:】]*[：:】]', given[i][:given[i].find(m[1])] if m[1] else '')
            colour = COLOUR.match(line)
            if label and colour and re.match('[，,、。；;]|$', line[colour.end():]):  # 頭髮：深褐色，短髮. Without its label 深褐色 is about nothing.
                line = colour[0].rstrip('的系') + label[1] + line[colour.end():]
            elif label and (colour := ENGLISH_COLOUR.match(line)) and re.match('[，,、。；;]|$', line[colour.end():]):
                line = f"{colour[0].strip()} {'eyes' if label[1] == '眼睛' else 'hair'}{line[colour.end():]}"
            label = given[i][:given[i].find(m[1])] if m[1] else ''
            lines.append(handed(label, titled(label, line)))
        elif not wish or REMARK.search(line) and not any(p in wish for p in phrases(line)):
            continue
        elif (m := OWN_PART.fullmatch(line)) and not re.search(r'\d\s*[：:]\s*\d', line):
            lines.append((m[2] if m[1] in m[2] or FRONT.match(m[1]) or BACK.match(m[1]) or m[1] == '格式' or MISSING.fullmatch(m[2].strip(' 。')) else m[1] + ' ' * m[2].isascii() + m[2]).strip(' 。'))
        elif not asked[0] < i < asked[-1]:  # Between them it is the opening of the next answer once more.
            lines.append('，'.join(p for p in phrases(line.strip(' #*>-')) if not (p in wish and ORDER.search(p))))
    for line in lines:
        said_no = '沒有' in line  # 除了衣領有白色滾邊外，全身都是黑色 tells what is there.
        if gone := [p for p in phrases(line) if NOTHING.search(p) and (said_no if p.startswith('除了') else '、' in p)]:  # 沒有項鍊、耳環或帽子 would leave 耳環或帽子 behind.
            line = '，'.join(p for p in phrases(line) if p not in gone)
        if CHAIN.search(line):  # Whole phrases in a chain. One by one they can be checked and taken out.
            line = line.replace('、', '，')
        for phrase in [lent(p, seen) for p in phrases(line)]:
            if not re.search(r'\w', phrase) or HEADING.fullmatch(phrase) or MISSING.fullmatch(phrase) or UNSEEN.fullmatch(phrase) or phrase in said or refused(phrase) or single and BOTH.search(phrase) and not NOT_OURS.search(phrase):
                continue
            if sum(p.endswith(' '.join(phrase.split()[-3:]) if phrase.isascii() else phrase[-4:]) for p in said) < 3:  # Out of things to tell, it says the same of everything: 杯身右側較暗, 手指右側較暗 and on.
                said.append(phrase)
    return said


def listed(some):
    return ''.join(f'{n}. {p}\n' for n, p in some)


def uncopied(line, some):
    """The line without the phrase that it repeats. A phrase such as 雙腿交錯 holds a verdict of its own, and Ollama may have put a number there."""
    phrase = dict(some).get(int(m[1])) if (m := re.match(r'\s*(\d+)', line)) else None
    if not phrase or not VERDICT.search(phrase):
        return line
    return line[:m.end()] + re.sub(''.join(r'(?:[對对錯错]|[01]\.\d\d)' if c in '對对錯错' else re.escape(c) for c in phrase), '', line[m.end():], count=1)


def judged(picture, said, chosen):
    """For every part of a long list: [(number, phrase)], {number: how likely it is wrong}, and the phrases that got no answer in the end."""
    size = OLLAMA_AT_ONCE if is_large(helper_of(chosen)) else AT_ONCE
    parts = [(said[start:start + size], True) for start in range(0, len(said), size)]
    heard = advice(chosen) if noctq_harness.JUDGE_HEARS else ''
    while parts:
        listen()
        asked, first = parts.pop(0)
        some = [*enumerate(asked, 1)]
        answer = answered(JUDGE + (noctq_harness.JUDGE_HEED if heard else ''), picture, chosen, heard + listed(some), tokens=100 + 40 * len(some), temperature=.01, odds=('錯', '對'))
        likely = {int(m[1]): {'對': 0, '对': 0, '錯': 1, '错': 1}.get(m[2]) if m[2] in '對对錯错' else float(m[2]) for m in (SURE.fullmatch(uncopied(line, some)) for line in answer.splitlines()) if m}
        quiet = [p for n, p in some if n not in likely]  # An answer that was cut short. It is no proof that these are right.
        if quiet and first:
            parts.insert(0, (quiet, False))
        yield some, likely, [] if first else quiet


def joined(phrase, said, other):
    """One phrase out of an answer in parts. 藍色眼睛，看著畫面左下方 for 棕色眼睛看著畫面左下方: one part is new, and the old one stays with it.

    The new part stands where the old words are gone that are most like it, or else where the answer has it, or else where most of them are gone."""
    kept = sorted({q for q in said if q in phrase and not any(q != r and q in r for r in said if r in phrase)}, key=phrase.find)
    ends = [0, *(phrase.find(q) + len(q) for q in kept)]
    gone = [phrase[end:start] for end, start in zip(ends, [*map(phrase.find, kept), len(phrase)])]
    like = [len({*words} & {*other}) for words in gone]  # 右手抱書 and 雙手抱書 have three. One that is the same proves nothing.
    told, ordered = sum(q in kept for q in said[:said.index(other)]), [q for q in said if q in kept] == kept
    at = max(range(len(gone)), key=lambda i: (like[i] if max(like) > 1 else 0, ordered and i == told and gone[i] != '', len(gone[i]), i == told))
    return (' ' if other.isascii() else '').join([*kept[:at], other, *kept[at:]])


def instead(picture, doubts, chosen):
    """{number: the phrases for what the picture shows}. None of them when it cannot be seen, and None when there was no answer."""
    listen()
    said_so = advice(chosen)
    answer = answered(INSTEAD + (noctq_harness.HEED if said_so else ''), picture, chosen, said_so + listed(doubts), tokens=60 + 40 * len(doubts))
    seen = {int(m[1]): re.split('[｜|]', m[2])[-1].strip(' 。') for m in map(LINE.fullmatch, answer.splitlines()) if m}

    def shows(n, p):
        said = [OPENING.sub('', q) for q in phrases(seen[n])]
        if said and AGREED.fullmatch(said[0]):
            return [p]
        said = [q for q in said if not (MISSING.match(q) or DENIED.match(q) or ABSENCE.search(q))]
        if (other := next((q for q in said if q not in p), None)) and any(q in p for q in said) and not any(p in q for q in said):
            return [joined(p, said, other)]
        return said
    return {n: shows(n, p) if n in seen else None for n, p in doubts}


def compared(picture, words, chosen):
    """[(phrase, what the picture shows)] for the phrases that seem wrong, and the phrases that got no answer. Nothing stands for what cannot be seen."""
    wrong, missed = [], []
    for some, likely, quiet in judged(picture, phrases(words), chosen):
        missed += quiet
        if doubts := [(n, p) for n, p in some if likely.get(n, 0) > doubt_of(chosen) and p not in own_words(chosen)]:  # A name that the person gave cannot be seen.
            seen = {n: '，'.join(found or ()) for n, found in instead(picture, doubts, chosen).items()}
            wrong += [(p, '' if seen[n] in p else seen[n]) for n, p in doubts]
    return wrong, missed


def foreign(phrase, wish, english=False):
    """Whether an English word slipped in. What the person asked for did not slip in, and what is printed in the picture did not either."""
    return not english and not re.search('英文|english', wish, re.IGNORECASE) and not PRINTED.search(phrase) and any(word not in wish.lower() for word in FOREIGN.findall(phrase))


def unsure(phrase, likely, wish='', english=False):
    return phrase not in wish and (foreign(phrase, wish, english) or likely > (SOFT if VAGUE.search(phrase) and not THINGS.search(phrase) else FIRM))


def confirmed(picture, new, chosen):
    """Those of the new phrases that the picture shows, and {phrase: how likely it is wrong}. One without an answer is not kept: nobody would see it."""
    if not new:
        return set(), {}
    listen()
    found = {p: likely[n] for some, likely, _ in judged(picture, new, chosen) for n, p in some if n in likely}
    return {p for p in found if not unsure(p, found[p], own_words(chosen), noctq_harness.in_english(chosen))}, found


listing = threading.Lock()


def checklist(folder, chosen):
    """See listed_once(). Of several pictures that need the list at the same time, one asks for it and the others wait."""
    while not listing.acquire(timeout=.3):
        listen()
    try:
        return listed_once(folder, chosen)
    finally:
        listing.release()


@noctq_asked.during(noctq_asked.LIST)
def listed_once(folder, chosen):
    """What every description tells of. The model makes it from the usual points and from what the person wants, once for all pictures, and the person may change it."""
    if not (line := training.points(folder, chosen)):
        wish = chosen['描述方向'].strip()
        usual = [m[0] for look in LOOKS for m in re.finditer('(?m)^[^：\n ]{2,8}：.+$', look)]
        answer = extra(LIST, None, chosen, 'The usual points:\n' + '\n'.join(usual) + '\n' + (f'What this person wants: {wish}\n' if wish else ''), tokens=300, temperature=.01)
        points = [*dict.fromkeys(p for p in (p.strip(' 。') for p in re.split('[，,、\n]', answer)) if 0 < len(p) <= (40 if noctq_harness.in_english(chosen) else 12))]
        if len(points) < 8:  # No list. The names of the usual points do as well.
            points = noctq_english.POINTS.split(', ') if noctq_harness.in_english(chosen) else [line.split('：')[0] for line in usual]
        line = '，'.join(points)
        training.keep_points(folder, chosen, line)
    return [p for p in (p.strip(' 。') for p in re.split('[，,、；;\n]', line)) if p]


def left_out(picture, said, points, chosen, room=True):
    """New phrases for the points that nothing is said about, and for more details when the description is too short. room: only as many as the person wants in one description."""
    wish = chosen['描述方向'].strip()
    if (limit := longest(wish)) and room and len('，'.join(said)) + 5 > limit:  # No phrase has room.
        return []
    wished, rule = (f'每一張圖的描述都要照這個要求寫：{wish}\n', WISH) if wish else ('', '')
    listen()
    said_so = advice(chosen)
    answer = extra(ABSENT + (noctq_harness.HEED + noctq_harness.COVERED if said_so else ''), picture, chosen, f'{said_so}Checklist: {"，".join(points)}\n\nDescription:\n{listed(enumerate(said, 1))}', tokens=200, temperature=.01)
    absent, new = [p for p in dict.fromkeys(p.strip(' 。') for p in re.split('[，,、\n]', answer)) if p in points], []
    if absent:
        listen()
        answer = extra(SUPPLY + rule, picture, chosen, wished + '\n'.join(absent) + '\n', tokens=60 + 40 * len(absent), temperature=.01)
        cells = [[c.strip(' 。') for c in re.split('[｜|]', line.strip(' ｜|'))] for line in answer.splitlines() if SUPPLIED.fullmatch(line)]
        new = [p for row in cells for c in (row[1:] if len(row) < 3 else row) if c not in points for p in phrases(c)]  # Now and then all of it stands in one line: 左手｜放在腦後｜配件無.
        new = [p for p in dict.fromkeys(new) if p not in said and not MISSING.match(p) and not re.fullmatch('.{0,8}無', p)]
    look, most = details(chosen)
    if len('，'.join([*said, *new])) < min(enough(chosen) + 40, limit or math.inf):  # Some of it may go again.
        listen()
        new += told(extra(look + EDGE + rule, picture, chosen, f'{wished}已經寫好的描述：{"，".join([*said, *new])}\n', tokens=max(700, 30 * most), temperature=.01), [*said, *new])[len(said) + len(new):][:most]
    return fitting(said, [p for p in new if not ABSENCE.search(p)], limit if room else None)


def corrected(picture, words, chosen, points=(), known=None, agreed=None):
    """(the phrases, [[before, now], ...], the phrases without an answer). It ends after two rounds, and no person looks at it in between.

    In the first round a doubted phrase becomes what can be seen there, or it goes. In the second one only the new phrases are checked, and a doubted one goes.
    When it is doubted much more than the phrase that it stands for, that one comes back. Then what is left out comes in, checked as well.
    points: what the description has to tell of. Without them nothing is added.
    known: the answers of judged(), when these phrases were compared before. agreed: {phrase: how much doubt it may have without a change}.
    Six pictures by Qwen4, 283 phrases: 12.4 % were wrong before and 6.9 % after, and 10 serious mistakes became 2."""
    said, new, missed, wish, own, before = [*dict.fromkeys(phrases(words))], {}, [], chosen['描述方向'], own_words(chosen), {}
    english = noctq_harness.in_english(chosen)
    for some, likely, quiet in known or judged(picture, said, chosen):
        missed += quiet
        doubts = [(n, p) for n, p in some if unsure(p, likely.get(n, 0), own, english) and not (likely.get(n, 0) <= (agreed or {}).get(p, 0) and not foreign(p, own, english))]
        for n, other in (instead(picture, doubts, chosen) if doubts else {}).items():
            p = dict(some)[n]
            before[p] = likely.get(n, 0)
            if other is None or any(q in p or p in q for q in other):  # It was told that this is probably wrong, and says the same again. No answer is no better.
                if likely.get(n, 0) <= SOFT and not foreign(p, own, english):
                    continue
                other = []
            new[p] = next((q for q in other if q not in said and q not in new.values()), '')  # One phrase becomes one that is not there yet.
    stand_ins = [*dict.fromkeys(q for q in new.values() if q)]
    tried = {*stand_ins}
    good, after = confirmed(picture, stand_ins, chosen)
    for p in [p for p, q in new.items() if q in after and q not in good and before[p] <= SOFT and round(after[q] - before[p], 2) >= WORSE and not foreign(p, own, english)]:
        del new[p]
    now = [q for q in (new.get(p, p) for p in said) if q in said or q in good]
    for p in [p for p in now if p in said and MORE_HANDS.search(p)]:
        side = SIDE.search(p)
        if any(HAND.search(q) and not (side and (other := SIDE.search(q)) and other[1] != side[1]) for q in now if q != p):
            new[p] = ''
            now.remove(p)
    for _ in range(2 if points else 0):  # What is left out is asked for when everything else is settled. Once more only when it is still too short.
        added = [p for p in dict.fromkeys(left_out(picture, now, points, chosen, not known)) if p not in new and p not in tried]  # What just went does not come back.
        good, _ = confirmed(picture, added, chosen)
        now += [p for p in added if p in good]
        tried.update(added)
        if len('，'.join(now)) >= min(enough(chosen), longest(wish) or enough(chosen)):
            break
    changes = [[p, new[p] if new[p] in now else ''] for p in said if p in new]
    return now, changes + [['', p] for p in now if p not in said and p not in new.values()], missed


# ---------- one description out of several ----------
# The model writes a picture a few times, and no draft knows of the others. What they say becomes a list of facts: every phrase is compared with the picture, and of those that exclude one another
# the most likely one stays. Then the model writes these facts as one description, and the facts put right what that one changed, added or left out. None of the numbers here is measured yet.
VOTE = .15  # Every further draft that says the same counts like so much less doubt.
CERTAIN = .1  # With less doubt about both of them, they only sound as if they did: two cups, one white and one blue.
AT_A_TIME = 60  # Phrases in one question of the check. Nobody tried it with more.
LEAST = .5  # A finished description with less than this of what can be expected is none.
ALIKE, PAIRS = .75, .6  # So many of the characters of a phrase, or of its pairs of characters, are in another one that tells the same.
EMPTY = re.compile(r'畫面|一(?=[個位隻張本件條顆排扇盞朵棵把支杯])|[的了著在有是位個色與和及並而呈為得穿\W_]')  # What says little by itself.
SMALL_WORDS = {'a', 'an', 'the', 'of', 'with', 'and', 'is', 'are', 'in', 'on', 'at', 'to', 'his', 'her', 'their', 'its', 'has', 'have', 'wearing'}
HUE = re.compile(r'[淺深亮暗淡鮮]?(咖啡|琥珀|[黑白灰棕褐紅藍綠黃金銀橙橘紫粉米青茶])(?![屬年天昏杯板])色?|\b(black|white|gr[ae]y|brown|red|blue|green|yellow|gold|silver|orange|purple|pink|beige|blonde?)\b', re.IGNORECASE)
SAME_HUE = {'咖啡': '棕', '褐': '棕', '茶': '棕', '琥珀': '棕', '橙': '橘', 'gray': 'grey', 'blond': 'blonde'}
EITHER = re.compile(r'[左右]|\b(?:left|right)\b', re.IGNORECASE)
HOW_MANY = re.compile(r'(?:[一兩二三四五六七八九十]|\d+)(?=[個位隻張本件條顆排扇盞朵棵把支杯])|\b(?:one|two|three|four|five|six)\b', re.IGNORECASE)
GAZES = re.compile(r'目光|視線|眼神|[看望][向著]|注視|凝視|直視|盯|\b(?:look|gaz|star)(?:e|s|es|ing|ed)?\b', re.IGNORECASE)
LIGHTS = re.compile(r'光|照|\b(?:sun)?light', re.IGNORECASE)
POSES = re.compile(r'[坐站躺跪趴蹲跑跳]|\b(?:sit|stand|lying|kneel|crouch|run|jump)', re.IGNORECASE)
COMES = re.compile(r'(?:[從自由]|\bfrom\b)([^，。,;]{0,24})', re.IGNORECASE)  # What it falls on is another matter.
TOWARDS = re.compile(r'目光|視線|眼神|[雙兩]?眼睛?|[看望]|注視|凝視|直視|盯|鏡頭|[陽日夕燈窗月]?光線?|[照射灑落進入來]|[從自由往朝向]|[左右上下前後方側]|'
                     r'\b(?:eyes?|gaz\w+|look\w*|star(?:e|es|ing)|(?:sun)?light|com(?:es?|ing)|falls?|falling|shin\w+|from|towards?|left|right|upper|lower|up|down|side|viewer|camera)\b', re.IGNORECASE)  # Without these nothing is left of a phrase that only tells where somebody looks, or where the light comes from.
OPPOSITE = [*'上下 前後 內外 長短 高低 大小 深淺 開閉 直捲'.split(), ('long', 'short'), ('upper', 'lower'), ('open', 'closed'), ('large', 'small'), ('straight', 'curly')]
AIMS = {'左': r'左|\bleft\b', '右': r'右|\bright\b', '前': r'鏡頭|前方|正面|觀[者眾]|直視|\b(?:viewer|camera|ahead|forward|front)\b', '後': r'後|背|\b(?:behind|back)\b',
        '上': r'上[方側]|[左右]上|抬|仰|\b(?:up|upper|upwards?|above|top)\b', '下': r'下[方側]|[左右]下|低[頭垂]|垂[眼下]|[朝向]下|\b(?:down|lower|downwards?|below)\b'}


@functools.lru_cache(maxsize=4096)
def marks(phrase):
    """What a phrase is known by: its characters in Chinese and its words in English, without those that say little."""
    if re.search('[\u4e00-\u9fff]', phrase):
        return [*EMPTY.sub('', HUE.sub(lambda m: m[0].replace(m[1], SAME_HUE.get(m[1], m[1])) if m[1] else m[0], phrase))]
    return [w.rstrip('s') for w in re.findall('[a-z0-9]+', phrase.lower()) if w not in SMALL_WORDS]


@functools.lru_cache(maxsize=4096)
def kinds(phrase):
    """Its colours, its sides and its numbers."""
    hues = {(m[1] or m[2]).lower() for m in HUE.finditer(phrase)}
    return {SAME_HUE.get(c, c) for c in hues}, {s.lower() for s in EITHER.findall(phrase)}, {n.lower().replace('二', '兩') for n in HOW_MANY.findall(phrase)}


def aims(text):
    return {side for side, word in AIMS.items() if re.search(word, text, re.IGNORECASE)}


def comes(phrase):
    """The sides from which the light comes."""
    return aims(' '.join(COMES.findall(phrase)))


def opposed(a, b):
    """[(a word of the one phrase, its opposite in the other one)]."""
    return [(x, y) for pair in OPPOSITE for x, y in (pair, pair[::-1]) if x in a and y in b and x not in b and y not in a]


IN_THE_AIR = re.compile('懸空|懸浮|離地|騰空|[未沒][有]?[碰觸著]到?[地及]')
ON_THE_GROUND = re.compile('(?:貼|撐|按|壓|觸|踩|碰)[^未沒]{0,8}(?:地|墊)|支撐|[著着]地')
LIMB = re.compile('[畫画]面([左右])[側侧方上下]*的?(?:一[隻只條])?(手|腿|腳|膝)')


def exclude(a, b):
    """2 when the eyes look another way in these two phrases, the light comes from another side, or the same hand is in the air and on the ground. 1 when they are the same but for a colour, a side, a number or the opposite of a word. 0 when both may be true."""
    def apart(x, y, *lines):
        return any(x & line and y & line and not x & y & line for line in lines)
    if GAZES.search(a) and GAZES.search(b) and apart(aims(a), aims(b), {'左', '右', '前'}, {'上', '下'}):
        return 2
    if LIGHTS.search(a) and LIGHTS.search(b) and apart(comes(a), comes(b), {'左', '右'}, {'上', '下'}, {'前', '後'}):
        return 2
    if (one := LIMB.search(a)) and (other := LIMB.search(b)) and one.groups() == other.groups():
        for x, y in ((a, b), (b, a)):
            if IN_THE_AIR.search(x) and ON_THE_GROUND.search(y) and not IN_THE_AIR.search(y):
                return 2
    if (other_way := opposed(a, b)) or any(x and y and not x & y for x, y in zip(kinds(a), kinds(b))):
        for x, y in other_way:
            a, b = a.replace(x, ''), b.replace(y, '')
        one, other = (marks(HOW_MANY.sub('', EITHER.sub('', HUE.sub('', p)))) for p in (a, b))
        return int(bool(one and other) and difflib.SequenceMatcher(None, one, other, autojunk=False).ratio() >= ALIKE)
    return 0


A_PERSON = re.compile(r'^(?:左邊的人|右邊的人|左起第.個人)的?|^(?:the person on the (?:left|right)|person \d+ from the left)(?![\w]):? *', re.IGNORECASE)


def of_whom(phrase):
    """The person that a phrase begins with, or ''."""
    return m[0].rstrip('的: ').lower() if (m := A_PERSON.match(phrase)) else ''


def tells(q, p):
    """says() for phrases that both begin with the same person. That name is no likeness: 左邊的人戴著帽子 does not tell of 左邊的人戴著眼鏡."""
    return says(A_PERSON.sub('', q), A_PERSON.sub('', p)) if of_whom(p) and of_whom(p) == of_whom(q) else says(q, p)


def says(whole, part):
    """Whether one phrase tells all that the other one does, as far as the words show it."""
    a, b = marks(part), marks(whole)
    (hues, sides, count), (others, both, number) = kinds(part), kinds(whole)
    if not (hues <= others and sides <= both and (count <= number or count <= {'一', 'one'} and not number)):  # One boy is a boy.
        return False
    if opposed(whole, part) or not {m.lower() for m in POSES.findall(part)} <= {m.lower() for m in POSES.findall(whole)}:
        return False
    for rule, where in ((GAZES, aims), (LIGHTS, comes)):
        if rule.search(part):
            if not rule.search(whole) or not where(part) <= where(whole):
                return False  # Somebody looks at the book on the table, and a book lies on the table.
            if where(part) and not marks(TOWARDS.sub('', HUE.sub('', part))):  # 目光朝左下方 and 雙眼看著畫面左下方.
                return True
    if not a or len(b) <= 2 * len(a) and sum(x in b for x in a) >= ALIKE * len(a):
        return True
    pairs, there = [*zip(a, a[1:])], {*zip(b, b[1:])}  # In a long phrase nearly every character is there somewhere.
    return bool(pairs) and sum(p in there for p in pairs) >= PAIRS * len(pairs)


def unnamed(phrase, chosen):
    """Nobody can see in a picture what somebody is called. So the check and the comparison get the phrase without it."""
    for name in sorted(names_of(chosen), key=len, reverse=True):
        phrase = phrase.replace(name, '人物' if HAN.search(phrase) else 'the person')
    return phrase


def weighed(picture, said, chosen):
    """{phrase: how likely it is wrong}. One that got no answer is not in it."""
    found, plain = {}, {p: unnamed(p, chosen) for p in said}
    asked = [*dict.fromkeys(plain.values())]
    for start in range(0, len(asked), AT_A_TIME):
        for some, likely, _ in judged(picture, asked[start:start + AT_A_TIME], chosen):
            found |= {p: likely[n] for n, p in some if n in likely}
    return {p: found[q] for p, q in plain.items() if q in found}


def gathered(drafts, own):
    """([what each draft says], [every phrase once, in the order of the pictures], {phrase: how many drafts tell it}). own: the words that the program puts there."""
    first, place, lists = {}, {}, []
    for draft in drafts:
        some = [first.setdefault(''.join(marks(p)) or p, p) for p in phrases(draft) if p not in own]
        lists.append([*dict.fromkeys(some)])
        for n, p in enumerate(lists[-1]):
            place.setdefault(p, n / len(lists[-1]))
    said = sorted(place, key=place.get)
    return lists, said, {p: sum(any(q == p or says(q, p) for q in some) for some in lists) for p in said}


def named_apart(picture, said, chosen, most):
    """The pairs of phrases that cannot both be true, as the model reads them. most: a longer line is no answer."""
    listen()
    answer, pairs = extra(CLASH, picture, chosen, listed(enumerate(said, 1)), tokens=400, temperature=.01), set()
    for line in answer.splitlines():
        group = sorted({n for n in map(int, re.findall(r'(?<!\d)\d+(?!\d)', line)) if 0 < n <= len(said)})
        if 1 < len(group) <= most:
            pairs |= {frozenset((said[a - 1], said[b - 1])) for a, b in itertools.combinations(group, 2)}
    return pairs


@noctq_asked.during('合成 · 對照圖片')
def settled(picture, drafts, chosen, points, note, close=()):
    """(the facts that these drafts give, {fact: how many of them tell it}). No facts when the check had too little to say. close: the phrases of the closer look.

    What only one draft tells is not dropped for that: it is right as often as the check finds it right. Between phrases that exclude one another it goes by the likelihood and by how many drafts say so."""
    lists, said, votes = gathered(drafts, sum(fixed(chosen['描述方向']), []))
    doubt = weighed(picture, said, chosen)
    if len(doubt) * 2 < len(said):
        return [], votes
    said = [p for p in said if p in doubt or votes[p] > 1]  # Nobody looked at the others.
    pairs = named_apart(picture, said, chosen, max(4, 2 * len(drafts)))
    trust, english = own_words(chosen), noctq_harness.in_english(chosen)
    # The closer look was a question of its own. What a draft holds of it was not seen together with the rest of that draft.
    small_parts = {''.join(marks(p)) for p in close}
    together = [[p for p in some if (''.join(marks(p)) in small_parts) == part] for some in lists for part in (True, False)]

    def apart(p, q):
        if any(p in some and q in some for some in together):  # One answer that tells both saw both.
            return False
        if of_whom(p) != of_whom(q) and small_parts & {''.join(marks(p)), ''.join(marks(q))}:  # The closer look at one person is no word against the other.
            return False
        sure = exclude(p, q)
        return sure > 1 or (sure or frozenset((p, q)) in pairs) and max(doubt.get(p, 1), doubt.get(q, 1)) > CERTAIN
    likely, gone, firm = [], {}, facts_of(chosen)
    for p in sorted(said, key=lambda p: doubt.get(p, SOFT) - VOTE * (votes[p] - 1)):
        if other := next((f for f in firm if exclude(p, f)), None):  # The person knows better than any draft.
            gone[p] = other
        elif (other := next((q for q in likely if apart(p, q)), None)) is None:
            likely.append(p)
        else:
            gone[p] = other
    agreed = {p: min(SOFT, FIRM + VOTE * (votes[p] - 1)) for p in likely if votes[p] > 1} | {p: SOFT for p in gone.values()}  # The most likely one of several stays, also when nobody is quite sure.
    held = [p for p in likely if not unsure(p, doubt.get(p, 0), trust, english) or doubt.get(p, 0) <= agreed.get(p, 0) and not foreign(p, trust, english)]

    def told_by(q, p):  # Another one tells all of it. One that the picture shows goes only when every word of it is there, or when both tell the same.
        if q == p or not says(q, p):
            return False
        more = (len(marks(q)), -said.index(q)) > (len(marks(p)), -said.index(p))  # Of two that tell the same, one has to stay.
        return p not in held or more and ({*marks(p)} <= {*marks(q)} or says(p, q))
    known = [p for p in said if p in likely and not any(told_by(q, p) for q in held)]
    facts, changes, _ = corrected(picture, '，'.join(known), chosen, points, [([*enumerate(known, 1)], {n: doubt[p] for n, p in enumerate(known, 1) if p in doubt}, [])], agreed)
    for fact in [f for f in facts if f not in known]:  # What took the place of another phrase may look another way than the one that stays.
        if any(exclude(fact, f) > 1 for f in facts if f != fact):
            facts.remove(fact)
    votes |= {now: 2 for was, now in changes if not was}  # It was missing from what every description has to tell.
    note.update(said=[[p, votes[p], doubt.get(p)] for p in said], excluded=[[p, q] for p, q in gone.items()], changes=changes, facts=facts)
    return facts, votes


@noctq_asked.during('合成 · 重寫成一份')
def composed(picture, facts, chosen, seen, note):
    """(the phrases of the finished description, the lines of the answer). Unclear when it is none: a refusal, no words, or much too few."""
    wish, english, limit = chosen['描述方向'].strip(), noctq_harness.in_english(chosen), longest(chosen['描述方向'])
    hint = chosen.get('這張的提示', '').strip()
    look, had = noctq_harness.final(chosen, bool(limit or shorter(wish))), '，'.join(facts)
    look = lines_for(look, seen)
    least = 0 if shorter(wish) else min(LEAST * min(len(had), enough(chosen) * (1 if chosen['描述長度'] == 'rich' else .3)), .3 * (limit or math.inf))
    request = (f'每一張圖的描述都要照這個要求寫：{wish}\n' if wish else '') + (FIRST.format(hint) if hint else '') + posture(seen, chosen) + known(seen, english) + '事實：\n' + listed(enumerate(facts, 1))
    for how in ({}, {'seed': random.randrange(1 << 32), 'temperature': .7}):
        listen()
        answer = answered(look + (WISH + ANYWHERE if wish or hint else ''), picture, chosen, request, tokens=300 + 2 * len(had), **how)
        note.setdefault('answers', []).append(answer)
        said, plain = told(answer, seen=seen, wish='\n'.join(filter(None, (wish, hint)))), re.sub(r'^[^，。：:]{0,8}(?:描述|定稿)[：:]\s*', '', ' '.join(answer.split()))
        if not said and not any(map(refused, phrases(plain))):  # One paragraph does as well.
            said = told('補充：' + plain, seen=seen)
        if (WRITTEN if english or re.search('英文|english', wish, re.IGNORECASE) else HAN).search('，'.join(said)) and len('，'.join(said)) >= least:
            return said, answer.splitlines()
    raise Unclear(' '.join(answer.split()))


def its_place(out, names, rows, sections, plain):
    """Where a lost fact goes in these phrases: into the part of the description that tells what stood around it in a line of a draft. None when too little shows which part that is.

    names: the fact, and the phrase that it took the place of. rows: the lines of the drafts. sections: the phrases in each line of the rewritten description.
    A neighbour counts for more the nearer it stood, and it takes more than one next to the fact: a line of a draft may hold odds and ends."""
    part_of = {p: n for n, some in reversed([*enumerate(sections)]) for p in some}
    place, most = None, 1
    for row, i in ((row, i) for row in rows for i, p in enumerate(row) if p in names and len(sections) > 1):
        score, behind = {}, {}
        for j, neighbour in enumerate(row):
            if j == i or not marks(neighbour):
                continue
            there = [n for n, p in enumerate(out) if p in part_of and plain.get(p, p) == neighbour] or [n for n, p in enumerate(out) if p in part_of and says(plain.get(p, p), neighbour)]
            if there:
                part = part_of[out[there[0]]]
                score[part] = score.get(part, 0) + 1 / abs(j - i)
                if j < i:
                    behind[part] = there[0]
        if score and score[part := max(score, key=score.get)] > most:
            most = score[part]
            place = behind[part] + 1 if part in behind else max(n for n, p in enumerate(out) if part_of.get(p) == part) + 1
            while place < len(out) and LEANS.match(out[place]):
                place += 1
    return place


@noctq_asked.during('合成 · 核對')
def proven(picture, said, facts, votes, chosen, note, drafts=()):
    """The phrases of the finished description, held against the facts. What is new in it is compared with the picture, and where that fails the facts take its place. Facts that got lost come back.

    drafts: as they were written, line by line. They show where a fact that comes back belongs."""
    wish, trust, english = chosen['描述方向'], own_words(chosen), noctq_harness.in_english(chosen)
    own, plain = sum(fixed(wish), []), {p: unnamed(p, chosen) for p in said}
    fresh, firm = [p for p in said if p not in facts and p not in own], facts_of(chosen)
    doubt = weighed(picture, fresh, chosen)

    def near(p, f):  # Half of either one is in the other.
        a, b = {*marks(plain.get(p, p))}, {*marks(f)}
        return len(a & b) * 2 >= max(1, min(len(a), len(b)))

    def stands(p):
        if p not in fresh:
            return True
        q = plain[p]
        held = any(says(f, q) for f in (*firm, *facts))
        if not held and any(exclude(q, f) for f in (*firm, *facts)):  # A side or a colour changed on the way.
            return False
        held = held or says('，'.join(f for f in facts if near(p, f)), q)
        if any(says(f, q) for f in firm):
            return True
        return held if p not in doubt else not foreign(p, trust, english) and doubt[p] <= SOFT if held else not unsure(p, doubt[p], trust, english)
    good, out = [p for p in said if stands(p)], []
    for p in said:
        if p in good:
            out.append(p)
        else:
            instead_of = [f for f in facts if near(p, f) and f not in out and not any(says(plain[q], f) for q in good)]
            out += instead_of
            note.setdefault('swapped', []).append([p, instead_of])

    def told_in(f):
        there = [plain.get(p, p) for p in out]
        return any(says(p, f) for p in (*there, *map('，'.join, zip(there, there[1:]))))
    limit = longest(wish)
    lost = [f for f in facts if not told_in(f) and not any(w in f for rule in rules_of(wish) for w in forbidden(rule))]
    if limit or chosen['描述長度'] != 'rich' or shorter(wish):  # It cannot hold everything. These matter most.
        lost = [f for f in lost if matters(f, votes)]
    if noctq_harness.skipped(LOST, chosen):
        lost = []
    if lost:
        listen()
        answer = extra(LOST, picture, chosen, '事實：\n' + listed(enumerate(lost, 1)) + f'\n描述：{"，".join(out)}\n', tokens=60 + 5 * len(lost), temperature=.01)
        named = {*map(int, re.findall(r'(?<!\d)\d+(?!\d)', answer))}
        lost = [f for n, f in enumerate(lost, 1) if n in named] if answer else [f for f in lost if matters(f, votes)]
    lost = note['restored'] = fitting(out, lost, limit)
    rows = [phrases(line) for draft in drafts for line in draft.split('\n')]
    sections = [some for line in (note.get('answers') or [''])[-1].splitlines() if (some := told(line))]
    for f in lost:  # The phrase that it replaced stands for it only where both are about the same: 短鬍鬚 that replaced 棕色短髮 is not to go to the hair.
        at = its_place(out, {f, *(was for was, now in note.get('changes', ()) if was and now == f and near(was, f))}, rows, sections, plain)
        if at is None:  # Behind the one that comes before it among the facts.
            before = facts[:facts.index(f)]
            at = next((n for g in reversed(before) for n in reversed(range(len(out))) if out[n] == g or says(plain.get(out[n], out[n]), g)), -1) + 1
        out.insert(at, f)
    return out


def matters(fact, votes):
    """More than one draft tells it, or it is about a thing, a hand, the eyes or the light."""
    return votes.get(fact, 0) > 1 or bool(THINGS.search(fact))


def undoubted(picture, words, wrong, chosen):
    """The words where every phrase that still seems wrong became what the picture shows, or went. Nobody is asked about it."""
    if not wrong:
        return words
    good, _ = confirmed(picture, [*dict.fromkeys(q for _, shows in wrong for q in phrases(shows))], chosen)
    now = {p: [q for q in phrases(shows) if q in good] for p, shows in wrong}
    left = [*dict.fromkeys(q for p in phrases(words) for q in now.get(p, [p]))]
    return '，'.join(left) + '。' if left else words


def addressed(said, drafts, chosen):
    """The phrases with the name that the person gave, when the drafts have it and it got lost."""
    names = names_of(chosen)
    if any(n in p for n in names for p in said) or not (name := next((n for n in names if any(n in d for d in drafts)), None)):
        return said
    return placed([name, *said], chosen['描述方向'])


def within(said, votes, chosen):
    """The phrases that fit into the length that the person wants. What matters least goes first, and never the words that the person gave."""
    wish = chosen['描述方向']
    limit, keep, firm = longest(wish), [*sum(fixed(wish), []), *names_of(chosen)], facts_of(chosen)
    said = [*said]
    while limit and len('，'.join(said)) + 1 > limit and (rest := [p for p in said if not any(k in p for k in keep) and not any(says(p, f) for f in firm)]):
        said.remove(min(reversed(rest), key=lambda p: (bool(THINGS.search(p)), votes.get(p, 0))))
    return said


def adds(p, q):
    """Whether a phrase has a colour, a side, a number, a bearing or a direction that the other one does not have."""
    return any(x - y for x, y in zip(kinds(p), kinds(q))) or bool({*POSES.findall(p)} - {*POSES.findall(q)}) or bool(aims(p) - aims(q)) or bool(opposed(p, q))


def plain_ground(phrase):
    """'wall' or 'light' for a phrase that only tells once more of a plain ground or of even light: 人物後方是大面積的米白色牆面. None for any other."""
    left = re.sub(r'\W', '', HUE.sub('', phrase))
    for kind, about, little in (('wall', '牆|壁|背景|後方|背後|身後|空間|平面|區域', PLAIN_WALL), ('light', '光|照亮', PLAIN_LIGHT)):
        if re.search(about, phrase) and not little.sub('', left):
            return kind


SAYS_LITTLE = '畫面|圖片|人物|主體|整個|整體|整面|全部|呈現|顯得|看起來|非常|十分|[的了著在有是位個與和及並而呈為得一之於且至到都皆]'
PLAIN_WALL = re.compile('牆壁|牆面|牆|壁|背景|後方|背後|身後|周圍|四周|空間|空白|平面|表面|區域|邊緣|大面積|大片|大部分|大部|佔據|占據|佔滿|填滿|充滿|環繞|延伸|平整|平坦|平滑|單一|單色|單調|純色|純淨|純|均勻|乾淨|整齊|簡潔|素雅|色調|色彩|顏色|'
                        '沒有任何|沒有|無任何|任何|無|雜物|景物|物品|裝飾|紋理|花紋|其他|其餘|明顯|上方|兩側|遠處|依然|只有|僅|寬闊|空曠|米|奶油|象牙|色|' + SAYS_LITTLE)
PLAIN_LIGHT = re.compile('光線|光照|光源|光影|光|照明|環境|柔和|均勻|明亮|充足|清晰|平穩|溫和|照亮|照射|籠罩|全身|空間|分佈|分布|散射|漫射|感|' + SAYS_LITTLE)


def once_bare(said, stays):
    """The phrases with one plain wall and one even light. In a description of 60 phrases seven told of the same wall, and the model that looks for repetitions saw only some of them."""
    for kind in ('wall', 'light'):
        alike = [p for p in dict.fromkeys(said) if p not in stays and plain_ground(p) == kind]
        hues = [kinds(p)[0] for p in alike]
        if len(alike) > 1:
            fullest = lambda some: max(some, key=lambda p: (hues.count(kinds(p)[0]) if kinds(p)[0] else 0, '牆' in p, len({*marks(p)})))
            keep = {best := fullest(alike)}
            if '牆' not in best and (walls := [p for p in alike if '牆' in p]):  # 米白色的背景 does not tell that it is a wall.
                keep.add(fullest(walls))
            said = [p for p in said if p in keep or p not in alike]
    return said


# What such a phrase is about stands in the one before it.
LEANS = re.compile('佔據|占據|佔滿|占滿|構成|環繞|籠罩|照亮|突顯|位於|位在|是(?!否)|為(?!了)|屬於|延伸|連接|並|且|以及|而|也|還|像是|似乎|(?:and|is|are|which|that|covering|extending|occupying|filling|located|reaching)\\b', re.IGNORECASE)


OWNER = re.compile('[別别]人|[畫画]面[左右][側侧]')


def attached(words, sources, stays):
    """The description with every phrase that leans on another one behind that one, or behind one like it. 大片米白色的牆面 goes because another phrase tells it,
    and 佔據了畫面上方 would then be about the shirt. Without anything like it such a phrase goes too."""
    said, heads, owners = phrases(words), {}, {}
    for sentence in (s for text in sources for s in re.split('[。\n]', text)):
        m = PART.fullmatch(sentence)
        head, whose = None, OWNER.search(sentence[:sentence.find(m[1])]) if m and m[1] else None
        for p in phrases(m[1] if m else sentence):
            whose = OWNER.search(p) or whose
            if whose and PART_OF_A_HAND.match(p):
                owners.setdefault(p, whose[0])
            if not LEANS.match(p):
                head = p
            elif head:
                heads.setdefault(p, []).append(head)

    def akin(head, q):  # 木地板 is not what 地板上有影子 tells.
        return len({*marks(head)} & {*marks(q)}) / max(1, len({*marks(head)}))
    out, loose = [], []
    for p in said:
        head = next((q for q in reversed(out) if not LEANS.match(q)), None)
        (loose if p in heads and p not in stays and head and not any(akin(h, head) > .5 for h in heads[p]) else out).append(p)
    whose = None
    for n, p in enumerate(out):  # 手肘向內彎曲 behind the other hand is about the wrong one.
        if PART_OF_A_HAND.match(p) and p in owners and p not in stays and whose != owners[p]:
            out[n], whose = f'{owners[p]}的{p}', owners[p]
        elif not PART_OF_A_HAND.match(p):
            whose = m[0] if (m := OWNER.search(p)) and OF_A_HAND.search(p) else None
    gone = []
    for p in loose:
        near, at = max(((max(akin(h, q) for h in heads[p]), n) for n, q in enumerate(out) if not LEANS.match(q)), key=lambda pair: (pair[0], -pair[1]), default=(0, 0))
        if near <= .5:
            gone.append(p)
            continue
        while at + 1 < len(out) and LEANS.match(out[at + 1]):
            at += 1
        out.insert(at + 1, p)
    if gone:
        say('看不出在說什麼的短句，拿掉：' + '；'.join(gone))
    return '，'.join(out) + '。' if out != said else words


def unrepeated(picture, words, chosen, lead=0):
    """The description without what it says twice. The model finds those phrases, and of each group the fullest one stays. One that has a detail of its own stays too, whatever the model says.

    lead: so many phrases at the beginning tell who it is and what the person does. The model once took 一位女性, 正在做單手倒立 and 一隻手支撐全身重量 for the same."""
    said, own = phrases(words), own_words(chosen)
    if len(said) < REPEATS or noctq_harness.skipped(SAME, chosen):
        return words
    listen()
    gone, stays = set(), {*sum(fixed(chosen['描述方向']), [])}

    def inside(p, q):  # 是柔軟布料 behind 綠色的長袖上衣是柔軟布料. 手指彎曲 may be about the other hand.
        return p != q and (f' {p} ' in f' {q} ' if p.isascii() else p in q) and not (OF_A_HAND.search(p) and re.search('[左右][側侧]', q) and not re.search('[左右][側侧]', p))
    if len(once := [p for n, p in enumerate(said) if n < lead or p in stays or p in own or not any(inside(p, q) for q in said)]) < len(said):
        said, words = once, '，'.join(once) + '。'
    if len(once := once_bare(said, stays | {*own})) < len(said):
        say('重複的背景和光線，拿掉：' + '；'.join(p for p in said if p not in once))
        said, words = once, '，'.join(once) + '。'
    first = {*[p for p in said if p not in stays][:lead]}
    for line in extra(SAME, picture, chosen, listed(enumerate(said, 1)), tokens=400, temperature=.01).splitlines():
        group = [*dict.fromkeys(said[n - 1] for n in map(int, re.findall(r'(?<!\d)\d+(?!\d)', line)) if 0 < n <= len(said))]
        group = [p for p in group if p not in gone]
        if 1 < len(group) <= MOST_ALIKE:
            best = max(group, key=lambda p: (p in stays or p in own, len({*marks(p)})))
            alike = lambda p: len({*marks(p)} & {*marks(best)}) * 2 >= len({*marks(p)})
            gone |= {p for p in group if p != best and p not in stays and p not in own and not adds(p, best) and (alike(p) or len(group) <= FEW_ALIKE and p not in first)}
    if gone:
        say('重複的句子，拿掉：' + '；'.join(p for p in said if p in gone))
    return '，'.join(p for p in said if p not in gone) + '。' if gone else words


@noctq_asked.during('合成 · 照你的要求')  # What comes after its three steps, which have names of their own.
def merged(picture, drafts, chosen, points=(), seen=None, note=None):
    """(one description out of these, its lines). Unclear when the model wrote none. drafts: as they were written, line by line.

    note: a dict that gets what happened on the way: the phrases with their votes and doubts, the facts, the answers, and the seconds of every step."""
    note, since, wish = {} if note is None else note, [time.monotonic()], chosen['描述方向']
    written, drafts = drafts, [*map(flat, drafts)]

    def done(step):
        note.setdefault('took', {})[step] = round(time.monotonic() - since[0], 1)
        since[0] = time.monotonic()
    facts, votes = settled(picture, drafts, chosen, points, note, enlarged(seen))
    done('facts')
    if not facts:
        raise Unclear('沒有足夠的句子對照過圖片')
    said, lines = composed(picture, facts, chosen, seen, note)
    done('compose')
    words = '，'.join(placed(proven(picture, said, facts, votes, chosen, note, written), wish)) + '。'
    done('prove')
    after, wrong = obeyed(picture, words, chosen)
    after = undoubted(picture, after, wrong, chosen)
    if after != words:
        after = filled(picture, after, words, chosen, check=True)
    after, note['lacks'], note['odd'] = minded(picture, after, chosen)
    after = unmixed(picture, '，'.join(lent(p, seen) for p in phrases(after)) + '。', seen, chosen)
    lead = max(2, len(told(next(filter(str.strip, lines), ''), seen=seen)))
    there = [n for n, p in enumerate(phrases(after), 1) if p not in note.get('restored', ())]  # A fact that came back among the first ones takes no other one's place there.
    after = unrepeated(picture, after, chosen, there[lead - 1] if len(there) >= lead else lead)
    after = attached(after, [*drafts, *lines], {*sum(fixed(wish), [])})
    done('wish')
    return '，'.join(within(addressed(phrases(after), drafts, chosen), votes, chosen)) + '。', lines


def formed(words, lines, chosen):
    """The description as it stands in the file, with the marks of its language and the line breaks of the model."""
    return laid(noctq_english.spelled(words) if noctq_harness.in_english(chosen) else words, lines)


def theirs(path, words):
    """The words of a person, or that came with the picture, or ''. Whatever the model writes is noted with its corrections."""
    model = training.noted(path.parent / training.FIXES).get(path.name)
    return '' if model and model['to'] == words or path.name in training.unclear(path.parent) else flat(words)


def drafted(path, picture, chosen, before, hint=''):
    """The first of the drafts. All of them are kept as they are written, so after a stop only those that are missing are written.

    hint: what the person said about this picture. Every draft gets it. Words of a person that stood there before are shown to the last one alone, so that the others still say what they see.
    A draft that did not work is done without, as long as there is another one. Unclear when none of them is a description."""
    count, large, why = noctq_harness.several(chosen), is_large(helper_of(chosen)), None
    mark = training.mark(json.dumps([path.stat().st_size, before, *([hint] if hint else []), helper_of(chosen), effort(chosen).get('think'), *(chosen[k] for k in ('描述方向', '描述長度', '指示語言', '補寫句數', '略過的指示')), *([] if chosen['細看'] else ['不細看'])], ensure_ascii=False))
    kept = training.drafts(path)
    if kept.get('for') == mark and kept['words']:
        unsteady()  # This one takes less time than the others.
    else:
        kept = {'for': mark, 'seen': looked(picture, chosen, training.bones(path)) if large else None, 'words': []}
    mine = theirs(path, before) if before else ''
    for n in range(len(kept['words']), count):
        if words_of(path) != before or not path.is_file():
            return (kept['words'] or [''])[0]
        text, lines = DOING['describe'].format(path.name) + f'，第 {n + 1} / {count} 份', []
        noctq_asked.stage.set(f'第 {n + 1} 份')
        show(text=text)
        say(text)
        listen()
        try:  # The first one is what a single description would be. The others are only there for what it got wrong or did not see.
            seen = kept['seen']
            if seen and kept['words']:  # One draft tells what the closer look found. In every one of them it would count as seen that often.
                seen = {key: value for key, value in seen.items() if key != '細看'}
            words = described(picture, chosen, bool(before or n), hint, lines, seen, not kept['words'] and not longest(chosen['描述方向']), BESIDE.format(mine) if mine and n == count - 1 else '', False)
        except Unclear as exc:
            why = why or str(exc)
            say(path.name, f'第 {n + 1} 份不是描述：{exc}')
            continue
        except (GpuAdmissionError, LeaseBusy):
            raise
        except (RuntimeError, OSError) as exc:
            if not kept['words']:
                raise
            say(path.name, f'第 {n + 1} 份沒有寫成，先略過：{exc or type(exc).__name__}')
            continue
        kept['words'].append(formed(words, lines, chosen))
        training.keep_drafts(path, kept)
    if not kept['words']:
        raise Unclear(why)
    return kept['words'][0]


BESIDE = '這張圖原本的描述，只供參考，和圖片不同的不要照寫：{}\n'


def merge(path):
    """One description out of the drafts. Each of them stays one step back, and nothing is left for the person to press."""
    stood, folder, note, made = words_of(path), path.parent, {}, None
    chosen, kept = settings(folder), training.drafts(path)
    look, picture, drafts = checker(advised(path, stood, chosen)), shown(path), kept['words'][:noctq_harness.several(chosen)]
    try:
        if len(drafts) > 1:
            made, lines = merged(picture, drafts, look, checklist(folder, look) if chosen['描述長度'] == 'rich' else (), kept.get('seen'), note)
    except (Stopped, GpuAdmissionError, LeaseBusy):
        raise
    except Exception as exc:  # Whatever it is, the first draft is still there.
        say(path.name, f'這次沒有合成，改用第 1 份修正：{exc or type(exc).__name__}')
    if words_of(path) != stood:  # Somebody typed meanwhile. Those words stay.
        return training.drop_drafts(path)
    words, own = formed(made, lines, chosen) if made else '', sum(fixed(chosen['描述方向']), [])
    for draft in drafts:
        if draft != (words or stood):  # correct() keeps the first one itself, when it changes it.
            training.keep_old(path, draft)
    if not words:
        if correct(path, quiet=True):
            training.keep_merged(path, words_of(path), len(drafts), False)
        return training.drop_drafts(path)
    checked = '，'.join(phrases(words))
    keep_check(path, checked, [], of=words, own=own)  # Before the words themselves, see write_out().
    training.keep_merged(path, words, len(drafts), True)
    training.put(path.with_suffix('.txt'), words)
    training.keep_fix(path, words, words, (), look['這張的提示'], note['odd'])
    keep_check(path, checked, [], own=own)
    training.drop_drafts(path)
    used(path, look['這張的提示'], *(('part', still(note['lacks'])) if note['lacks'] else ()))
    say(path.name, f'由 {len(drafts)} 份合成，{len(note["facts"])} 項事實，{len(note["excluded"])} 句互相矛盾的沒有留下：{words}')


def cut_out(path):
    """Let the image model take the background away, and keep where the subject is. The picture itself stays as it is."""
    INBOX.mkdir(parents=True, exist_ok=True)
    image, given = opened(path), INBOX / f'{output_uid()}-train.png'
    try:
        fitted(image, 1024).save(given)
        made = patient(edit, {'reference': given.name, 'instruction': '去掉背景，只留下主體。', 'cutout': True, 'keep': True, 'preset': 'draft', 'turbo': bool(CONFIG.turbo_lora)})
    finally:
        given.unlink(missing_ok=True)
    source = Path(made['image_path'])
    with Image.open(source) as clear:
        if path.is_file():  # It may have been removed meanwhile.
            keep_mask(path, clear.convert('RGBA').getchannel('A').resize(image.size, Image.Resampling.LANCZOS))
    source.unlink()


def shown(path):
    data = io.BytesIO()
    opened(path).save(data, 'PNG', compress_level=1)  # It never gets to a disk, and the usual level takes twice as long.
    return Shown(data.getvalue())


@noctq_asked.during('檢查')
def compare(path):
    if words := words_of(path):
        wrong, missed = compared(shown(path), words, checker(advised(path, words, settings(path.parent))))
        keep_check(path, '，'.join(p for p in phrases(words) if p not in missed), wrong)  # What got no answer still counts as not checked.
        say(path.name, '可能寫錯：' + '；'.join(f'{a} → {b or "看不到"}' for a, b in wrong) if wrong else '沒有找到寫錯的地方', *([f'有 {len(missed)} 句沒有檢查到'] if missed else []))


@noctq_asked.during('修正')
def correct(path, quiet=False):
    """Check what the model wrote just now, and put it right without a person. The words from before are kept. True when it came to its end.

    quiet: nothing is listed for the person. What still seems wrong in the end becomes what the picture shows, or it goes."""
    if not (stood := words_of(path)):
        return
    words, folder, chosen = flat(stood), path.parent, settings(path.parent)
    look, picture, first = checker(advised(path, stood, chosen)), shown(path), renewed(path, words, chosen['描述方向'])
    now, changes, missed = corrected(picture, first, look, checklist(folder, chosen) if chosen['描述長度'] == 'rich' else ())
    if words_of(path) != stood:  # Somebody typed meanwhile. Those words stay, and they are not checked yet.
        return
    if not now:  # A picture without words teaches the wrong thing, so a person decides.
        compare(path)
        return training.keep_unclear(path, stood)
    done = '，'.join(placed(now, chosen['描述方向'])) + '。' if changes else first  # Without any the words stay just as they are.
    after, wrong = obeyed(picture, done, look)
    if quiet:
        after, wrong = undoubted(picture, after, wrong, look), []
    if after != done:
        after = filled(picture, after, done, look, check=True)
    after, lacks, odd = minded(picture, after, look)
    if noctq_harness.in_english(chosen):
        after, done, first = map(noctq_english.spelled, (after, done, first))
    if words_of(path) != stood:
        return
    if after != done or first != words:
        changes, now = differences(words, after), phrases(after)
    if changes:
        after = laid(after, stood.splitlines())
        training.keep_old(path, stood)
        training.put(path.with_suffix('.txt'), after)
        training.keep_fix(path, stood, after, () if quiet else changes, **({'hint': look['這張的提示'], 'odd': odd} if look['這張的提示'] else {}))
    elif look['這張的提示']:
        training.keep_fix(path, stood, stood, (), look['這張的提示'], odd)
    used(path, look['這張的提示'], *(('part', still(lacks)) if lacks else ()))
    keep_check(path, '，'.join(p for p in now if p not in missed), wrong, own=sum(fixed(chosen['描述方向']), []))
    say(path.name, '自動修正：' + '；'.join(f'{a or "（漏寫）"} → {b or "拿掉"}' for a, b in changes) if changes else '沒有要修正的地方', *([f'有 {len(missed)} 句沒有檢查到'] if missed else []))
    return True


def follow_up(path):
    """What comes after the writing: the drafts become one, or the correction, or only the check. Words of a person are never corrected, also when they only changed what the model wrote.

    A run may be cut off in between. Then the next check of the person goes on with it."""
    own = training.checks(path.parent).get(path.name, {}).get('written') == words_of(path)
    chosen = settings(path.parent)
    if own and noctq_harness.several(chosen) and (training.drafts(path).get('words') or [''])[0] == words_of(path):
        return 'merge'
    return 'correct' if own and chosen['自動修正'] and not noctq_harness.plain(chosen) else 'check'


def differences(before, after):
    """[(phrase before, phrase now)] with '' for nothing, as the corrections are kept."""
    a, b = phrases(before), phrases(after)
    changes = []
    for kind, i, j, k, m in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if kind != 'equal':
            changes += itertools.zip_longest(a[i:j], b[k:m], fillvalue='')
    return [list(c) for c in changes]


@training.guarded
def used(path, hint, why='', what=''):
    """The hint was followed, or why it was not: then it stays, and the page says so. Another one may have come meanwhile, for the next time. After a stop it stays too."""
    if not hint:
        return
    missed = training.state().get('missed') or {}
    training.note(missed={**{k: v for k, v in missed.items() if k != path.name}, **({path.name: [hint, why, what]} if why else {})})
    if not why and training.hint(path) == hint:
        training.keep_hint(path, '')


@training.guarded
def unwritten(path, on=True):
    """The end of the run names the pictures that did not get the words they were to get."""
    odd = [name for name in training.state().get('odd') or [] if name != path.name]
    training.note(odd=[*odd, *([path.name] if on else [])])


def write_plainly(path, before, chosen, hint, picture):
    """The answer stands in the file as it came. A refusal does too, with its mark, and the old words are one step back. Without a hint that waits, what was said about the picture goes along all the same."""
    said = training.said_of(path, before)
    words, whole = plainly(picture, chosen, bool(before), said, before if hint else '')
    clear = not any(map(refused, phrases(words)[:2]))
    if words_of(path) != before:
        return used(path, hint, 'late')
    if hint and words == before:
        unwritten(path)
        return used(path, hint, 'same')
    used(path, hint, *(() if clear else ('same',)))
    unwritten(path, not clear)
    training.keep_old(path, before)
    training.keep_plain(path, words, whole)
    if not clear:
        training.keep_unclear(path, words)
    training.put(path.with_suffix('.txt'), words)
    training.keep_fix(path, before if hint and before else words, words, differences(before, words) if hint and before else (), said, asked=bool(hint and before))
    say(path.name, words if clear else '這不是描述：' + words, *([] if whole else ['（寫到上限就停了）']))


@noctq_asked.during('寫描述')
def write_out(path):
    """Whether new words were kept that can be checked."""
    before, clear, chosen, hint, picture = words_of(path), True, settings(path.parent), training.hint(path), shown(path)  # It may be removed meanwhile.
    if noctq_harness.plain(chosen):
        return write_plainly(path, before, chosen, hint, picture)
    lacks, own, lines, old = [], sum(fixed(chosen['描述方向']), []), [], flat(before)
    said = training.said_of(path, before)
    change = hint and before  # What a person wants changed is changed in the words that are there. Anything else that was said about the picture holds for whatever is written.
    waits = hint and not (noctq_harness.several(chosen) and not change)  # Then the words are checked, and never corrected without the person.
    several, chosen = noctq_harness.several(chosen) and not change, {**chosen, '這張的提示': said}
    if not several:
        training.drop_drafts(path)
    try:
        if change:
            words = revised(picture, renewed(path, old, chosen['描述方向']), hint, chosen)
            lines = before.splitlines()
        elif several:
            words = drafted(path, picture, chosen, before, said)
        else:
            words = described(picture, chosen, bool(before), said, lines, **({'seen': looked(picture, chosen, training.bones(path))} if is_large(helper_of(chosen)) else {}))
            if hint or not chosen['自動修正']:  # Otherwise the correction looks after it, when it has put the rest right.
                words = filled(picture, obeyed(picture, words, chosen)[0], words, chosen, said)
        if not several and (hint or said and not chosen['自動修正']):
            hint = said
            first = old if change else words
            asked = filled(picture, words, first, chosen, hint)  # Before anybody looks whether the hint was followed. What comes in may go against it.
            came = [p for p in phrases(asked) if p not in phrases(words)]
            words, lacks = heeded(picture, asked, hint, chosen)
            if words != first:
                words = wished(picture, words, '，'.join([*phrases(first), *came]), hint, chosen, not lacks)  # The details that came in are not what the hint changed.
            gone = {*phrases(first)} - {*phrases(words)}  # Such as a code at the beginning. More details bring it back.
            words = kept(training.without(filled(picture, words, asked, chosen, hint, never=phrases(first)), gone), hint, chosen['描述方向'])
            if change and phrases(words) == phrases(before):
                raise Unclear(words)
    except Unclear as exc:
        words, clear = str(exc), False
        unwritten(path)
        if before:  # The old words are better than none, and the hint stays for the next try.
            say(path.name, '沒有重寫成功：' + words)
            used(path, hint, 'same')
            return None
    if clear and not several:
        words = formed(words, lines, chosen)
    if words_of(path) != before:  # Words that somebody typed or chose meanwhile stay.
        used(path, hint, 'late')
        training.drop_drafts(path)
        return None
    if words:
        used(path, said, *(('part', still(lacks)) if lacks else () if clear else ('same',)))
        unwritten(path, not clear)
        training.keep_old(path, before)
        if clear:  # Before the words themselves. A run that is cut off in between would leave words that nobody knows to be unchecked.
            keep_check(path, '', [], None if waits else words, words, own)  # What a person asked for is checked, and never corrected without them.
        else:
            training.keep_unclear(path, words)  # There were none before.
        training.put(path.with_suffix('.txt'), words)
        # What was put right in the words before is not in these. After a hint the person sees what it changed.
        training.keep_fix(path, before if change else words, words, differences(before, words) if change else (), said, asked=bool(change))
        if not clear:
            say(path.name, '這不是描述：' + words)
            return None
        keep_check(path, '', [], None if waits else words, own=own)  # What a person asked for is checked, and never corrected without them.
        say(path.name, words)
        return True


@training.guarded
def gave_up(kind, file, why=''):
    """Remember what did not work, not the second time either. Without a reason: it did work after all."""
    before = training.state().get('gave_up') or []
    others = [g for g in before if tuple(g[:2]) != (kind, file)]
    if why or len(others) < len(before):
        training.note(gave_up=[*others, *([[kind, file, why]] if why else [])])


DOING = {'cut': '正在替 {} 去背', 'describe': '正在替 {} 寫描述', 'check': '正在檢查 {} 的描述', 'correct': '正在修正 {} 的描述', 'merge': '正在合成 {} 的描述'}


def measure(folder, files=()):
    """Where the limbs are in these pictures, before the first question, so that ComfyUI and the language model take the card only once each. files: () for those without words, (ALL,) for every one.

    What was measured in another training, or before a stop, is taken from there. The others in the folder come along for a moment, because a person often asks for them next.
    Whatever goes wrong here costs only these lines."""
    chosen = settings(folder)
    if not is_large(helper_of(chosen)) or noctq_harness.plain(chosen) or noctq_harness.skipped(BODY, chosen):
        return

    def one(path, model):
        if training.bones(path) is None:  # After it had to wait for the card, some of them are done.
            try:
                of, seen = training.stands(path), shown(path)
            except FileNotFoundError:  # The person took it out meanwhile.
                return
            training.keep_bones(path, of, Image.open(io.BytesIO(seen)).size, noctq_pose.measured(seen, model), model)

    def work():
        comfy_there()
        if not (model := noctq_pose.reader()):
            return
        with image_slot(comfy_service.api, uses=noctq_names.bones()):
            for n, path in enumerate(now, 1):
                listen()
                training.note(text=f'正在量手腳的方向，第 {n} / {len(now)} 張', file=None)
                one(path, model)
            until = time.monotonic() + ALONG
            for path in training.recall_bones(others, CONFIG.pose_model, until):
                if time.monotonic() >= until:
                    break
                listen()
                one(path, model)
    try:
        left = [p for p in pictures(folder) if training.bones(p) is None and training.seen(p) != (1, 1)]
        if not (now := [p for p in left if p.name in files or files == (ALL,) or not files and not words_of(p)]):
            return
        others = [p for p in left if p not in now]
        training.note(text='正在找以前量過的手腳', file=None)
        known, now = len(now), training.recall_bones(now, CONFIG.pose_model)
        if known > len(now):
            say(f'{known - len(now)} 張的手腳以前量過，直接用。')
        if now:
            patient(work)
    except (Stopped, GpuAdmissionError, LeaseBusy):
        raise
    except Exception as exc:
        say(f'這次沒有量手腳的方向，直接看圖寫：{exc or type(exc).__name__}')


ALONG = 15  # Seconds for the pictures that nobody asked for yet.
COMING = 20  # Seconds for a ComfyUI that just starts.


def comfy_there():
    """The language model does not need ComfyUI, so nobody waits for hours until it is back. See patient()."""
    until = time.monotonic() + COMING
    while True:
        try:
            return comfy_service.api('/queue')
        except OSError:
            if time.monotonic() >= until:
                raise RuntimeError('ComfyUI 沒有開。') from None
        training.note(text='正在等 ComfyUI 啟動，要用它量手腳的方向', file=None)
        pause(1)


class Work:
    """One picture in work, with everything that is only about this one. Its questions come one after the other."""
    def __init__(self, what, file, act, model, apart, wish=None):
        self.what, self.file, self.act, self.model, self.apart, self.wish = what, file, act, model, apart, wish  # apart: another model checks it later. wish: [kind, file, mark of its words] when the person asked for it during the run.
        self.text, self.since, self.usual, self.took = DOING[act].format(file), time.time(), None, 0
        self.waiting, self.steady, self.kept, self.ended, self.error = False, True, False, False, None  # kept: new words are there. steady: see unsteady().
        self.desk = self.seat = self.thread = None  # Only when others may be in work beside it.

    def tell(self, text):
        show(self, text=text)
        say(text)
        listen()


class Desk:
    """The pictures that are in work at the same time. Every one of them has a thread, a Work and a seat at the engine of its own, and every question brings all of its words and its picture along.
    So nothing of one picture can get into another. Only prepare() starts them, and looks what became of them."""
    def __init__(self):
        self.works, self.whole, self.seats, self.behind = [], {}, 1, None  # whole: what the page shows about all of them, such as done and total. behind: seconds of work that nobody has begun, or None.
        self.over, self.turn = threading.Event(), threading.Condition()

    def start(self, work, does):
        def go():
            in_work.set(work)
            noctq_stop.current.set(Wish())
            try:
                does(work)
            except BaseException as exc:
                work.error = exc
            finally:
                with self.turn:
                    work.took, work.ended = time.time() - work.since, True
                    self.turn.notify_all()
        listen()
        work.desk, work.seat = self, next(n for n in itertools.count(1) if n not in [w.seat for w in self.works])
        work.thread = threading.Thread(target=contextvars.copy_context().run, args=(go,), daemon=True, name=f'NoctQ picture {work.seat}')
        with self.turn:
            self.works.append(work)
            self.note()
        work.thread.start()

    def ended(self):
        return [work for work in self.works if work.ended]

    def wait(self, seconds):
        """Until one of them has come to its end, but no longer than this. It hears a stop."""
        until = time.monotonic() + seconds
        while not self.ended() and (left := until - time.monotonic()) > 0:
            listen()
            with self.turn:
                self.turn.wait_for(self.ended, min(.3, left))

    def leave(self, work):
        with self.turn:
            self.works.remove(work)
            self.note()

    def close(self):
        """End all that are still in work, and wait until they have given back what they hold."""
        self.over.set()
        for work in self.works:
            while work.thread.is_alive():
                work.thread.join(.3)
        if self.works:
            self.works = []
            training.note(doing=[], waiting=False)

    def has(self, file):
        """Whether this picture is in work, or another one whose words are in the same file."""
        return Path(file).stem.lower() in [Path(work.file).stem.lower() for work in self.works]

    def show(self, work, **new):
        with self.turn:
            for name, value in new.items():
                setattr(work, name, value)
            self.note()

    def tell(self, behind, **whole):
        with self.turn:
            if behind != self.behind or whole.items() - self.whole.items():
                self.behind = behind
                self.whole |= whole
                self.note()

    def left(self):
        """Seconds until all of it is done. The last one alone is not done any sooner because there are other seats."""
        rest = [max(0, (work.usual or 0) - (time.time() - work.since)) for work in self.works]
        return None if self.behind is None else max((self.behind + sum(rest)) / self.seats, *rest, 0)

    def note(self):
        works, waits = self.works, bool(self.works) and all(work.waiting for work in self.works)
        about = {'text': works[0].text if len(works) == 1 or waits else f'正在同時處理 {len(works)} 張圖', 'since': works[0].since, 'usual': works[0].usual} if works else {}
        training.note(**self.whole, **about, left=self.left(), counted=time.time(), waiting=waits, file=works[0].file if works else None, doing=[{name: getattr(work, name) for name in ('file', 'text', 'since', 'usual', 'wish')} for work in works])


def seats(model):
    """How many pictures may be in work at the same time with this model. The first one is alone until the model is loaded. Then the engine says for how many it found room: with more, they would push each other out of its memory."""
    return min(most, granted() or 1) if (most := at_once(model)) > 1 else 1


def prepare(folder, step, files=(), joined=0, calm=False):
    """Do a step for these pictures, or for every one that still needs it. Pictures that the person asks for meanwhile come first.

    What the model wrote is checked once at once. With another model for the check everything is written first, so that each of them is loaded once.
    A picture that does not work comes once more when the others are done. After many in a row it waits longer, because the service may come back. Only when not a single one worked the run ends.
    One that nobody can read is left out at once.
    With Basalt several pictures are in work at the same time, see Desk. They begin in the same order. All of them need the same model, so there are never two large ones.
    joined: how many of the pictures that were asked for meanwhile are done. The new number comes back.
    calm: others were done before, so nothing here ends the run because no picture worked."""
    whole = files == (ALL,)
    if whole:  # Those that still have what was there before. Without this list a run that is cut off could not tell them from the new ones, and would train with them.
        files = old = training.state().get('old') or [p.name for p in pictures(folder)]
        training.note(old=old)
    if step == 'cut' and not files and settings(folder)['left']['cut']:
        training.leave(folder, cut=[])  # They get another chance.
    for path in pictures(folder):
        if (not files or path.name in files) and training.seen(path) == (1, 1):
            gave_up(step, path.name, UNREAD)
    if step == 'describe':
        measure(folder, (ALL,) if whole else files)
    done, tried, took = 0, {(kind, f) for kind, f, _ in training.state().get('gave_up') or []}, {}
    first = [(step, f) for f in files if (step, f) not in tried]
    late, failed, row, worked = [], set(), 0, calm
    had = {**(training.state().get('were') or {})}  # {file: a mark of its words when the person asked for it, or when it was tried last}. Whoever writes them by hand meanwhile keeps them.
    spans = training.state().get('spans', {})
    written = [p.name for p in training.only_written(folder) if ('check', p.name) not in tried and not (whole and p.name in old)] if step == 'describe' and (whole or not files) else []
    desk, quiet, trouble = Desk(), 0, 0  # Until when no other picture begins, and when the last one went wrong. Alone it just waits.
    if left := training.state().get('doing'):  # The run was cut off in the middle of these. Those that the person asked for are not in the line any more.
        for kind, file, mark in filter(None, (row['wish'] for row in left)):
            first, had[file] = [*first, *([(kind, file)] if (kind, file) not in first else [])], mark
        training.note(doing=[])

    def way(kind):
        """The kind with everything that changes how long it takes."""
        return kind if kind == 'cut' else ' '.join(map(str, (kind, helper_of(chosen), helper_of(checker(chosen)), chosen['描述長度'], chosen['自動修正'], *(['plain'] if noctq_harness.plain(chosen) else []), *([f'x{n}'] if (n := noctq_harness.several(chosen)) else []), *(f'{who} thinks {level}' for who, one in (('writer', chosen), ('checker', checker(chosen))) if (level := effort(one).get('think'))),
                                                            *([f'{n} at once'] if (n := at_once(helper_of(checker(chosen) if kind == 'check' else chosen))) > 1 else []))))

    def pace():
        """Seconds for one of each kind. The first may have loaded a model, so it counts only as long as it is alone. Before it is done, an earlier run tells."""
        return {kind: spans[way(kind)] for kind in DOING if way(kind) in spans} | {kind: sum(some) / len(some) for kind, times in took.items() for some in (times[1:] or times,)}

    def soon(kinds):
        """Seconds for all of these."""
        known = pace()
        return sum(known.get(kind, sum(known.values()) / len(known)) for kind in kinds) if known else None

    def is_new(file):
        nonlocal old
        with training.changing:
            if whole and file in old:
                old = [f for f in old if f != file]
                training.note(old=old)

    def go(work):
        """All that is done with one picture. Beside others this runs in a thread of its own, so it changes nothing here but the work itself."""
        does, path = {'cut': cut_out, 'describe': write_out, 'check': compare, 'correct': correct, 'merge': merge}, folder / work.file
        noctq_asked.picture(work.file)
        new = does[work.act](path)
        is_new(work.file)
        if new and work.what == 'describe':
            work.kept = True
            if not work.apart and path.is_file():  # It may have been removed meanwhile.
                act = follow_up(path)
                work.tell(DOING[act].format(work.file))
                does[act](path)

    def end(work):
        """The run ends with what went wrong here. Its message names the picture that the text of the run tells of."""
        if work.desk:
            desk.close()
            training.note(text=work.text)
        raise work.error

    def settle(work, more):
        """What the run learns from a picture that has come to its end. more: whether there is anything else to do."""
        nonlocal row, worked, quiet, trouble
        what, file, exc = work.what, work.file, work.error
        path = folder / file
        if work.kept and work.apart:
            written.append(file)
        if not exc:
            row, worked = 0, True
            for kind in (what, *(['check'] if what == 'describe' else [])):
                gave_up(kind, file)
            if work.steady:
                took.setdefault(what, []).append(work.took)
                if len(took[what]) > 1:
                    spans[way(what)] = round(pace()[what], 1)
                    training.note(spans=spans)
        elif not isinstance(exc, Exception) or isinstance(exc, (Stopped, GpuAdmissionError, LeaseBusy)):
            end(work)
        elif path.is_file() and training.broken(path):  # The first look sees only its header.
            gave_up(what, file, UNREAD)
        elif path.is_file():  # One picture must not cost the night.
            pair, why, again = ('check' if work.kept else what, file), str(exc) or type(exc).__name__, ('check' if work.kept else what, file) in failed
            row = row + 1 if not work.desk or work.since > trouble else max(1, row)  # Those that were in work together when something went wrong count once.
            trouble = time.time()
            if again and not worked and not more:
                end(work)
            failed.add(pair)
            text = f'{file} 這次沒有做成，' + (f'先略過。{why}' if again else f'等別張做完再試一次。{why}')
            if not desk.works:
                training.note(text=text)
            say(text)
            if again:
                gave_up(*pair, why)
            else:
                late.append(pair)
            if more or late:
                rest = min(LONGEST, BREATH * 2 ** (row - 1))
                if work.desk:
                    quiet = time.monotonic() + rest
                else:
                    pause(rest)
        finish(what, file)

    def finish(what, file):
        nonlocal done
        tried.add((what, file))
        done += (what, file) not in late
    try:
        while True:
            everything, gone = training.asked(), training.dropped()
            while joined < len(everything) and joined in gone:  # Taken out of the line by the person.
                joined += 1
            wishes = [(kind, file) for n, (kind, file, _) in enumerate(everything) if n >= joined and n not in gone]
            first, late = ([pair for pair in some if pair not in wishes] for some in (first, late))  # Once is enough: written anew after that, it would lose what the hint of the person changed.
            waiting = [*wishes, *first]
            chosen = settings(folder)
            apart = helper_of(chosen) != helper_of(checker(chosen)) and not noctq_harness.plain(chosen)
            if noctq_harness.plain(chosen) and step == 'describe':
                written = []  # Only the person asks for a check.
            if not files:
                rest = uncut(folder, chosen) if step == 'cut' else unchecked(folder) if step == 'check' else [p for p in pictures(folder) if not words_of(p)]
                waiting += [(step, p.name) for p in rest if (step, p.name) not in waiting and (step, p.name) not in tried and p.name not in [work.file for work in desk.works]]
            if ended := desk.ended():
                desk.leave(ended[0])
                settle(ended[0], bool(waiting or late or written or desk.works))
                continue
            if late and not waiting and not written and not desk.works:
                waiting = first = late
                late = []
            if not waiting and not written and not desk.works:
                training.note(file=None)
                return joined
            busy = [work.what for work in desk.works]
            ahead = [*(kind for kind, _ in (*waiting, *late)), *['check'] * (len(written) + apart * [*busy, *(kind for kind, _ in waiting)].count('describe'))]
            total = done + len(busy) + len(ahead)
            for work in desk.works:  # The first one did not know it yet.
                work.usual = work.usual or pace().get(work.what)
            if not waiting and not written:
                desk.tell(soon(ahead), done=done, total=total)
                desk.wait(.5)
                continue
            what, file = waiting[0] if waiting else ('check', written[0])
            model = helper_of(checker(chosen) if what == 'check' else chosen) if what != 'cut' else BUILT_IN
            if (full := len(desk.works) >= at_once(model)) or time.monotonic() < quiet or desk.works and (desk.works[0].model != model or desk.has(file) or len(desk.works) >= seats(model)):
                desk.tell(soon(ahead), done=done, total=total)
                desk.wait(5 if full else .5)
                continue
            wish = None
            if wishes:
                if what == 'describe':
                    had[file] = everything[joined][2]
                wish = [what, file, everything[joined][2]]
                joined += 1
            elif first:
                first = first[1:]
            if what != 'cut':
                written = [f for f in written if f != file]
            path = folder / file
            if what == 'describe' and had.get(file) and path.is_file() and (words := words_of(path)) and training.mark(words) != had[file] and not (wishes and training.noted(folder / training.FIXES).get(file, {}).get('to') == words):
                used(path, training.hint(path), 'late')
                is_new(file)
                if path in training.only_written(folder):  # The run wrote these itself, and it was cut off right after that.
                    written.append(file)
            elif path.is_file():  # It may have been removed since.
                work = Work(what, file, follow_up(path) if what == 'check' else what, model, apart, wish)
                work.usual = pace().get(what)
                if what == 'describe':
                    had[file] = training.mark(words_of(path))
                if at_once(model) > 1:
                    left = soon(ahead)
                    ahead.remove(what)
                    desk.seats = seats(model)
                    desk.tell(left and soon(ahead), done=done, total=total, joined=joined)
                    say(f'{done}/{total}', work.text)
                    desk.start(work, go)
                    continue
                work.tell = functools.partial(tell, done, total, left=soon(ahead), file=file, since=work.since, usual=work.usual, joined=joined)
                token = in_work.set(work)
                try:
                    work.tell(work.text)
                    go(work)
                except Exception as exc:
                    work.error = exc
                finally:
                    in_work.reset(token)
                work.took = time.time() - work.since
                settle(work, bool(waiting[1:] or late or written))
                continue
            finish(what, file)
    finally:  # After a stop as well: what is written stays, and nobody works on.
        desk.close()


# ---------- train ----------
def library():
    """ComfyUI as a library, with the same model folders as the service. Returns a function that finds a model file."""
    before, sys.argv = sys.argv, sys.argv[:1]
    sys.path.insert(0, str(CONFIG.comfy_dir))
    import folder_paths
    from utils.extra_config import load_extra_path_config
    sys.argv = before
    args = CONFIG.comfy_args
    for flag, value in zip(args, args[1:]):
        if flag == '--extra-model-paths-config':
            load_extra_path_config(str(ROOT / value))
    return folder_paths.get_full_path_or_raise


def leave_card():
    """Give back what this process holds on the card. The workbench draws the comparison next and needs that room."""
    memory = sys.modules.get('comfy.model_management')
    if memory:
        gc.collect()  # The model refers to itself, so dropping it is not enough.
        memory.unload_all_models()
        gc.collect()
        memory.soft_empty_cache()


def share(path, chosen, width, height):
    """How much of every place in the latent is subject, as a small grey picture. None when all of the picture is learned."""
    mask = mask_of(path) if is_cut(path, chosen) else None
    if not mask or mask[1] < FOUND:
        return None
    with Image.open(mask[0]) as alpha:
        return fitted(alpha.convert('L'), edge_for(alpha.size, chosen)).resize((width, height), Image.Resampling.BOX)


def encoded(folder, chosen, find):
    """[(latent, words, weight)] for every picture. Both models leave the card again, because the image model needs the room."""
    import comfy.sd
    import comfy.utils
    import numpy
    import torch
    rows, found = [], taught(folder, chosen)

    def tensor(image):
        return torch.from_numpy(numpy.array(image).astype(numpy.float32) / 255)

    with torch.no_grad():
        clip = comfy.sd.load_clip([find('text_encoders', CONFIG.clip)], clip_type=comfy.sd.CLIPType.QWEN_IMAGE)
        texts = []
        for path in found:
            words = words_of(path)
            full = compose(words, {'text': chosen['look']}, editing=False)  # The same line that the workbench adds for a style.
            texts.append(clip.encode_from_tokens_scheduled(clip.tokenize(full))[0][0].cpu().clone())
        del clip
        leave_card()
        vae = comfy.sd.VAE(sd=comfy.utils.load_torch_file(find('vae', CONFIG.vae)))
        for path, text in zip(found, texts, strict=True):
            image = opened(path)
            image = fitted(image, edge_for(image.size, chosen))
            say(path.name, image.size)
            listen()
            latent = vae.encode(tensor(image)[None]).cpu().clone()
            subject = share(path, chosen, latent.shape[-1], latent.shape[-2])
            rows.append((latent, text, None if subject is None else BEHIND + (1 - BEHIND) * tensor(subject)))
        del vae
        leave_card()
    return rows


def adapted(net, rank, dice, device):
    """Put a small trainable layer beside each large one. The large ones are int8, which cannot take a gradient."""
    import comfy.ldm.qwen_image21.model as layers
    import torch
    import torch.utils.checkpoint
    from torch.nn.functional import linear

    tables = {}

    def table(pair, count, prefix):  # The words and the picture have a value each. All blocks share one table per step.
        key = id(pair[0]), count
        if key not in tables:
            tables[key] = pair, torch.cat([pair[0].expand(-1, prefix, -1), pair[1].expand(-1, count - prefix, -1)], dim=1)
        return tables[key][1]

    def scaled(norm, x, scale, prefix, zero):
        even = norm(x)
        return torch.addcmul(even, even, table(scale, x.shape[1], prefix))

    # ComfyUI writes into x here, and the way back still needs it.
    layers._gated_residual = lambda x, y, gate, prefix: torch.addcmul(x, y, table(gate, x.shape[1], prefix))
    layers._modulated_norm = scaled
    net.register_forward_pre_hook(lambda *_: tables.clear())
    net.diffusion_graphs = False  # It keeps the words between steps, which only works while nothing learns.
    pairs = {}

    def beside(path, layer):
        plain = layer.forward
        down = torch.nn.Parameter(torch.randn(rank, layer.in_features, device=device, generator=dice) / rank)
        up = torch.nn.Parameter(torch.zeros(layer.out_features, rank, device=device))
        pairs[path] = (down, up)
        layer.forward = lambda x: plain(x) + linear(linear(x, down.to(x.dtype)), up.to(x.dtype))

    for n, block in enumerate(net.transformer_blocks):
        attn, mlp = block.attn, block.img_mlp
        parts = {'attn.to_q': attn.to_q, 'attn.to_k': attn.to_k, 'attn.to_v': attn.to_v, 'attn.to_out.0': attn.to_out[0], 'img_mlp.out': mlp.out,
                 **({'img_mlp.gate_up': mlp.gate_up} if mlp.fused else {'img_mlp.proj': mlp.proj, 'img_mlp.gate_layer': mlp.gate_layer})}
        for part, layer in parts.items():
            beside(f'diffusion_model.transformer_blocks.{n}.{part}', layer)
        plain = block.forward
        block.forward = lambda *a, plain=plain: torch.utils.checkpoint.checkpoint(plain, *a, use_reentrant=False)
    return pairs


def recipe(name, number, folder, chosen, find):
    """What a training is made with, so that it can be done again later. File names only: no path of this computer is in it."""
    import torch
    from comfyui_version import __version__
    known = {(m['name'], m['bytes']): m for m in json.loads((ROOT / 'models.json').read_text('utf-8'))['models']}

    def model(kind, file):
        size = os.path.getsize(find(kind, file))
        source = known.get((file, size))
        return {'檔名': file, 'bytes': size, **({'sha256': source['sha256'], '下載': link(source)} if source else {})}

    found, scene = taught(folder, chosen), chosen['試畫'][0]
    return {
        '畫風': name, '版本': number, '開始時間': time.strftime('%Y-%m-%d %H:%M:%S'),
        '訓練': {**{k: chosen[k] for k in ('代號', '畫風說明', '學習速度', '容量', '圖片邊長', '偏重', '去背')}, '步數': chosen['steps'], '每幾步存一份': chosen['every'],
                 '種子': SEED, '最佳化方法': 'AdamW', '背景占的比重': BEHIND, '雜訊位移': shift_of(chosen)},
        '圖片': [{'檔名': p.name, '描述': words_of(p), '訓練大小': size_for(size, edge_for(size, chosen)), '只學主體': is_cut(p, chosen)} for p in found for size in (training.shape(p),)],
        '寫描述': {**{k: chosen[k] for k in ('描述模型', '檢查模型', '描述長度', '描述方向', '自動修正', '細看')}, **{k: chosen[k] for k in training.THOUGHTS if chosen[k]}, '必寫項目': training.points(folder, chosen)},
        '考題': chosen['考題'],
        '模型': {'生圖': model('diffusion_models', CONFIG.unet), '文字': model('text_encoders', CONFIG.clip), 'VAE': model('vae', CONFIG.vae),
                 **({'加速（只用在試畫）': model('loras', CONFIG.turbo_lora)} if CONFIG.turbo_lora else {})},
        '環境': {'ComfyUI': __version__, 'PyTorch': torch.__version__, '顯示卡': torch.cuda.get_device_name() if torch.cuda.is_available() else 'CPU'},
        '試畫的 ComfyUI 工作流': scene_graph(scene, chosen['look'], f"{name}-v{number}-{chosen['steps']}.safetensors"),
    }


def shift_of(chosen):
    return SHIFT or training.FOCUS[chosen['偏重']]


def shifted(share, shift):
    """More steps with much noise when shift is above 1. A share stays between 0 and 1, and at 1 nothing changes."""
    return share if shift == 1 else shift * share / (1 + (shift - 1) * share)


CHANGED = '圖片、描述或設定改過了，不能接著練，請重新訓練。'


def rested(folder):
    import torch
    try:
        return torch.load(folder / training.REST, map_location='cpu', weights_only=True)
    except OSError:  # Another program holds it. A moment later the same may work.
        raise
    except Exception as exc:  # Half a file, or one of another version. Nobody can go on from it, so nobody offers it again.
        (folder / training.RESTING).unlink(missing_ok=True)
        raise SystemExit(f'接續用的檔案讀不出來，請重新訓練。（{type(exc).__name__}）') from None


def card_memory(torch, device):
    """What PyTorch holds on the graphics card, for the log. '' without a card, or when it cannot be told."""
    try:
        if torch.device(device).type != 'cuda':
            return ''
        used, held = (value(device) / 1024 ** 3 for value in (torch.cuda.memory_allocated, torch.cuda.memory_reserved))
    except (AttributeError, RuntimeError, TypeError, ValueError):
        return ''
    return f'顯示卡記憶體：使用中 {used:.2f} GB，保留 {held:.2f} GB'


def learn(name, folder, chosen, onward=False, card=None):
    """card: what this process holds. With it a picture that the person asks for meanwhile is drawn first."""
    training.note(text='正在載入模型，大約 1 分鐘')
    find = library()
    import comfy.model_management as memory
    import comfy.sd
    import torch
    from safetensors import SafetensorError
    from safetensors.torch import save_file
    kept, mark = rested(folder) if onward else None, training.mark_of(folder, chosen)  # Before anything is read: a change from now on is seen later.
    if onward and not (training.rest(folder, chosen) or {}).get('same'):
        raise SystemExit(CHANGED)
    training.note(mark=mark)
    with nothing_to_lose(name):
        rows = encoded(folder, chosen, find)
        patcher = comfy.sd.load_diffusion_model(find('diffusion_models', CONFIG.unet))
        model, device = patcher.model, memory.get_torch_device()
        model.requires_grad_(False)
        memory.load_models_gpu([patcher], memory_required=0, force_full_load=True)
    rank, steps, rate = int(chosen['容量']), chosen['steps'], float(chosen['學習速度'])
    shift = shift_of(chosen)
    dice = torch.Generator(device).manual_seed(SEED)
    random.seed(SEED)
    pairs = adapted(model.diffusion_model, rank, dice, device)
    values = [p for pair in pairs.values() for p in pair]
    number = kept['number'] if kept else max(versions(name), default=0) + 1
    title = f'{name}-v{number}'
    training.note(version=number)
    if not kept or not (folder / RECIPES / f'{title}.json').exists():
        made_with = json.dumps(recipe(name, number, folder, chosen, find), ensure_ascii=False, indent=2)
        try:
            (folder / RECIPES).mkdir(exist_ok=True)
            (folder / RECIPES / f'{title}.json').write_text(made_with, 'utf-8')
        except OSError as exc:  # It only tells how the training was made.
            say('訓練設定沒有存成：', exc)
    optimizer = torch.optim.AdamW(values, lr=rate, weight_decay=.01)
    warm, late = max(1, min(50, steps // 10)), steps * .6
    pace = torch.optim.lr_scheduler.LambdaLR(
        optimizer, lambda s: min(1, (s + 1) / warm) * (1 if s < late else .1 + .45 * (1 + math.cos(math.pi * (s - late) / (steps - late)))))

    def keep(step):
        nonlocal began, at
        tensors = {}
        for path, (down, up) in pairs.items():
            tensors[path + '.lora_down.weight'] = down.detach().half().cpu().contiguous()
            tensors[path + '.lora_up.weight'] = up.detach().half().cpu().contiguous()
            tensors[path + '.alpha'] = torch.tensor(float(rank))
        made, since = training.LORAS / f'{title}-{step}.safetensors', time.time()
        while True:  # On a full disk it waits for room. What was learned is worth more than the time.
            try:
                made.parent.mkdir(parents=True, exist_ok=True)
                # The page reads these, so choosing the file also fills in the words of the style.
                save_file(tensors, str(made) + '.new', metadata={'noctq_name': name, 'noctq_look': chosen['look'], 'noctq_steps': str(step)})
                os.replace(str(made) + '.new', made)
                break
            except (OSError, SafetensorError) as exc:
                training.note(text=f'訓練好的這一份存不進硬碟，請清出空間，會自己接著做。{getattr(exc, "strerror", None) or exc}')
                say(f'沒有存成，等 {LOOK_AGAIN} 秒再試：{exc}')
            with suppress(OSError):
                Path(str(made) + '.new').unlink(missing_ok=True)
            pause(LOOK_AGAIN)
            began, at, since = began + time.time() - since, at + time.time() - since, time.time()  # The wait is no part of the pace.
        say(f'已存 {title}-{step}.safetensors')

    def hold(step):
        """All that the next step needs, so a training that is cut off goes on as if nothing had happened."""
        nonlocal rests
        if rests == step:
            return
        everything = {'step': step, 'number': number, 'values': [p.detach().cpu() for p in values], 'optimizer': optimizer.state_dict(), 'pace': pace.state_dict(),
                      'dice': dice.get_state(), 'random': random.getstate(), 'order': order, 'recent': recent, 'curve': curve}
        about = json.dumps({'step': step, 'steps': steps, 'mark': mark}).encode()
        fresh = folder / (training.REST + '.new')
        try:
            for target, write in ((training.REST, lambda file: torch.save(everything, file)), (training.RESTING, lambda file: file.write(about))):
                fresh = folder / (target + '.new')
                with fresh.open('wb') as file:  # By itself torch leaves the file open after an error, and then nobody can delete it.
                    write(file)
                    file.flush()
                    os.fsync(file.fileno())  # Or a power cut leaves the new name with nothing in it, and the older copy is gone.
                os.replace(fresh, folder / target)
            rests = step
        except (OSError, RuntimeError) as exc:  # The training itself is worth more than this copy. On a full disk torch has an error of its own.
            say(f'接續用的檔案沒有存成：{getattr(exc, "strerror", None) or exc}')
            with suppress(OSError):
                fresh.unlink(missing_ok=True)

    def stow(place):
        """Move what is learned off the card, or back. The numbers stay exactly the same."""
        for value in values:
            value.data = value.data.to(place)
        for kept in optimizer.state.values():
            kept.update({k: v.to(place) for k, v in kept.items() if torch.is_tensor(v) and v.dim()})

    def due(step):
        """Whether what was kept at this step is drawn before the next one. The last result has its turn when the training is over."""
        return bool(card) and 0 < step < steps and step % chosen['every'] == 0 and drawable(name, f'{title}-{step}.safetensors')

    def aside(step, draws=False):
        """Let the workbench have the card, or draw what was just kept. Returns the seconds that it took."""
        went, full = time.time(), 0
        if draws:
            training.note(trying=step, text=f'正在準備試畫第 {step} 步這一份，畫完會接著練')
        else:
            training.note(gone=went)  # The ring on the page stands still meanwhile. The trial pictures are a part of the whole, so with them it goes on.
        say('先停下來試畫。' if draws else '有人要用顯示卡，先讓出來。')
        memory.in_training = False
        stow('cpu')
        hold(step)  # Whatever goes wrong from here on costs no step.
        leave_card()
        if draws:
            try:
                draw_between(name, title, step, chosen, card)
            finally:
                training.note(trying=None)
        lends = not draws or LEASE.wished()
        while True:
            if lends:
                lend(card)  # A stop in here ends the training, and what it learned is saved from where it is.
            lends = True
            if not roomy(comfy_service.api):  # The card stays free for others meanwhile.
                jam = draws and jammed()
                if not jam or LIMIT_MIB and (used_vram_mib(quiet=True) or 0) > LIMIT_MIB:
                    training.note(text='ComfyUI 停不下剛才的試畫，還占著顯示卡。重新啟動 ComfyUI 之後，會自己接著練' if jam else '顯示卡還被別的程式用著，空下來就接著練')
                    continue
            training.note(text='正在把訓練的模型載回來')
            try:
                memory.load_models_gpu([patcher], memory_required=0, force_full_load=True)
                break
            except torch.OutOfMemoryError:
                leave_card()
                full += 1
                if full == 10:
                    raise
                training.note(text='顯示卡還沒有空位，等一下再試')
        stow(device)
        memory.in_training = True
        say('接著訓練。')
        gone = time.time() - went
        if not draws:
            training.note(gone=None, away=training.state().get('away', 0) + gone)
        return gone

    def forget():
        for file in (training.RESTING, training.REST):  # Without the first nobody offers to go on, also when another program holds the large one right now.
            with suppress(OSError):
                (folder / file).unlink(missing_ok=True)

    order, recent, times, curve, began, dtype = [], [], [], [], time.time(), model.get_dtype_inference()
    start = odd = rests = 0
    if kept:
        with torch.no_grad():
            for value, old in zip(values, kept['values'], strict=True):
                value.copy_(old)
        optimizer.load_state_dict(kept['optimizer'])
        pace.load_state_dict(kept['pace'])
        dice.set_state(kept['dice'])
        random.setstate(kept['random'])
        start, order, recent, curve = kept['step'], kept['order'], kept['recent'], kept['curve']
        rests = start
        del kept
    at, dot, held = began, max(1, steps // 100), began
    memory.in_training, size = True, training.pixels(folder, chosen)
    try:
        listen()  # Loading took a minute. A stop now leaves everything as it was.
        if start == steps:  # Only its last file did not find room.
            keep(steps)
            forget()
        if (training.state().get('again') or (0, 0))[1] < 2 and due(start):  # It was cut off before all of these were drawn. When that happens once more, they are left for the end.
            tell(start, steps, '準備試畫', left=training.state().get('left'), phase='train', curve=curve)
            gone = aside(start, True)
            at, began, held = at + gone, began + gone, time.time()
        for step in range(start + 1, steps + 1):
            order = order or random.sample(range(len(rows)), len(rows))
            latent, words, counts = rows[order.pop()]
            clean = model.process_latent_in(latent.to(device).float())
            noise = torch.randn(clean.shape, device=device, generator=dice)
            sigma = shifted(torch.sigmoid(torch.randn((), device=device, generator=dice)), shift)  # Balanced: most steps in the middle, where the way of drawing forms.
            mixed = ((1 - sigma) * clean + sigma * noise).to(dtype)
            # Without autocast: it turned every norm into float32, which cost a third of the time and made the gradient no better.
            guess = model.diffusion_model(mixed, sigma[None].float(), words.to(device, dtype), transformer_options={})
            error = (guess.float() - (noise - clean)) ** 2
            loss = error.mean() if counts is None else (error * counts.to(device)).sum() / (counts.sum().item() * error.shape[1])
            loss.backward()
            size_of = torch.nn.utils.clip_grad_norm_(values, 1.0).item()
            if math.isfinite(loss.item()) and math.isfinite(size_of):
                optimizer.step()
                recent, odd = [*recent[-49:], loss.item()], 0
            else:  # What it has learned is still good, so only this step is left out.
                odd += 1
                say(f'第 {step} 步算出來的數字不能用，跳過這一步')
            pace.step()
            optimizer.zero_grad(set_to_none=True)
            if step % 10 == 0:  # PyTorch keeps blocks it no longer uses. Windows puts what then does not fit on the card into shared memory, and a step takes many times as long.
                memory.soft_empty_cache()
            if odd == 10:
                forget()  # It would go wrong again at the same step.
                raise SystemExit('訓練發散了。請把「學習速度」減半再試。')
            if step in (10, 30) or step % 50 == 0:
                if step - start >= 10:
                    training.note(pace=(time.time() - began) / (step - start) / size)
                say(f'誤差 {sum(recent) / len(recent):.3f}')
                if holds := card_memory(torch, device):
                    say(holds)
            if step % chosen['every'] == 0 or step == steps:
                try:
                    keep(step)
                except Stopped:  # While it waited for room. This copy may lie on another disk.
                    hold(step)
                    raise
            if step == steps:
                forget()  # It is complete.
            if recent and (step % dot == 0 or step == steps):
                curve.append([step, round(sum(recent) / len(recent), 4)])
            if step % chosen['every'] == 0 or step == steps:
                training.keep_curve(name, number, curve)
            if step < steps and (step % chosen['every'] == 0 or time.time() - held > HOLD):
                hold(step)
                held = time.time()
            # The first two steps take longer than all others. The pictures differ in size, so one step alone says little.
            times, at = [*(times[-59:] if step - start != 3 else []), time.time() - at], time.time()
            try:
                left = sum(times) / len(times) * (steps - step)
                tell(step, steps, '正在訓練', left=left, phase='train', curve=curve)
                draws = due(step)
                if draws or card and step < steps and LEASE.wished():
                    if not draws:
                        tell(step, steps, '先讓出顯示卡，用完會自己接著練', left=left)
                    gone = aside(step, draws)  # No part of the pace.
                    at, began, held = at + gone, began + gone, time.time()
            except Stopped:
                if step < steps:
                    hold(step)
                    if step % chosen['every']:
                        keep(step)  # What it learned so far can be tried too. On a full disk a stop does not wait for room.
                        training.keep_curve(name, number, curve)
                raise
    finally:
        memory.in_training = False


def train(name, onward=False, joined=0):
    """joined: see prepare(). The same run may have written the words before."""
    folder, waited_for_it = training.HOME / name, False
    check(folder)
    keep_warm.set(lambda: 0)  # Nothing of this process stays on the card.
    while True:
        chosen = settings(folder)
        if missing := [p.name for p in pictures(folder) if not words_of(p) and p.name not in chosen['left']['words']]:
            if not waited_for_it:
                raise SystemExit('這些圖還沒有描述，請先寫描述：' + '、'.join(missing))
            training.leave(folder, words=[*chosen['left']['words'], *missing])  # They came while it waited, maybe for hours. The end of the run tells it.
        if not taught(folder, settings(folder)):
            raise SystemExit('每一張圖都留作考題了。至少要有一張圖用來訓練。')
        if not onward:  # It goes on with the cutouts that it had. Another one would be a change.
            prepare(folder, 'cut', joined=joined, calm=True)
            if whole := [p.name for p in uncut(folder, settings(folder))]:
                training.leave(folder, cut=[*settings(folder)['left']['cut'], *whole])
        chosen = settings(folder)
        kept = training.rest(folder, chosen) if onward else None
        if onward and not (kept and kept['same']):
            raise SystemExit(CHANGED)
        if not waited_for_it:
            say(f"{'接著' if kept else '開始'}訓練「{name}」，" + (f"從第 {kept['step'] + 1} 步到" if kept else '共') + f" {chosen['steps']} 步。這段時間要生圖的話，訓練會先讓你畫。")
        left, after = training.expected(folder, chosen, kept['step'] if kept else 0)
        mark = training.mark_of(folder, chosen)
        training.note(text='等顯示卡空下來', done=0, total=0, left=left, after=after, phase='ready', mark=mark, began=time.time(), away=0, gone=None)  # The clock of the page begins here, not with the cutouts.
        if patient(on_card, name, folder, chosen, onward, mark, without_comfy()) is not False:
            return
        waited_for_it = True
        say('等顯示卡的時候，圖片、描述或設定改過了，照新的來。')


def without_comfy():
    """ComfyUI, and an empty one when it did not answer for a while: a training does not need it. One that is closed is no reason to wait at all, see require_idle(). The memory of the card is still looked at."""
    gone = None

    def api(path, *data):
        nonlocal gone
        try:
            answer, gone = comfy_service.api(path, *data), None
            return answer
        except OSError:
            gone = gone or time.monotonic()
            if time.monotonic() - gone < GONE:
                raise
            return {'queue_running': [], 'queue_pending': []}
    return api


def on_card(name, folder, chosen, onward, mark, api):
    """False when something changed during the wait. Then nothing was learned yet, and train() looks at all of it once more."""
    with image_slot(api, 'train', noctq_names.training(name)) as (card, _):
        if settings(folder) != chosen or training.mark_of(folder, chosen) != mark:
            return False
        training.note(began=time.time())  # The wait is no part of the training.
        release_memory(comfy_service.api)
        learn(name, folder, chosen, onward, card)
        training.note(done=0, total=0, phase='try', text='訓練好了，準備試畫')  # From here on nobody begins it again.
        leave_card()


# ---------- try ----------
def scene_graph(prompt, look, lora, like=None, seed=11):
    size = training.shape(like) if like else (4, 3)
    aspect = min(sizes.ASPECTS, key=lambda a: abs(math.log(size[0] / size[1] * int(a.split(':')[1]) / int(a.split(':')[0]))))
    render, output = sizes.text_size('quality', aspect)
    graph = text_graph(compose(prompt, {'text': look}, editing=False), render=render, output=output, seed=seed, prefix='NoctQ_Style_' + output_uid(),
                       **sizes.text_sampling('quality', bool(CONFIG.turbo_lora), soft=True))
    return trained(graph, {'lora': lora, 'strength': 1} if lora else None)


def written(prompt, look, strict=False):
    """The words that the workbench would write for this scene, because that is how the style is used later. The caller has the card.

    strict: an error is an error. Otherwise the scene keeps its short words then, as a picture on the page does."""
    try:
        return expand(prompt, '4:3', 11, style={'name': '', 'text': look})
    except Unchanged as exc:
        if strict and exc.__cause__:
            raise exc.__cause__ from None
        return prompt


def longer(prompt, look):
    with image_slot(comfy_service.api, 'image', noctq_names.helper()):
        return written(prompt, look)


def word_scenes(folder, chosen, write):
    """Every scene gets its words once, by write(words, look). A picture that was kept back has its description. Where that does not work, the scene is not in what comes back."""
    known, look, path = training.told(folder), chosen['look'], folder / TRIALS / training.TOLD
    left = {words: like for words, like in scenes(folder, chosen) if training.mark(words, look) not in known}
    for words, like in left.items():
        try:
            more = {**known, training.mark(words, look): words if like else write(words, look)}
            training.put(path, json.dumps(more, ensure_ascii=False, indent=1))
            known = more
        except (GpuAdmissionError, LeaseBusy, TooLong):
            raise
        except (OSError, ValueError, RuntimeError) as exc:
            say('這一題的句子沒有寫詳細：', exc)
    return known


def painted(prompt, look, lora, target, like=None):
    """The caller has the card."""
    image, *_ = comfy_service.execute(scene_graph(prompt, look, lora, like), '9')
    source = CONFIG.comfy_output / image['filename']
    try:
        with Image.open(source) as picture:
            half = target.with_suffix('.tmp')
            picture.convert('RGB').save(half, 'JPEG', quality=93)  # As large as it is, or its lines and its skin could not be judged.
            os.replace(half, target)
    finally:
        with suppress(OSError):
            source.unlink()


def draw(prompt, look, lora, target, like=None):
    with image_slot(comfy_service.api, 'image', noctq_names.drawing({'lora': lora})):
        painted(prompt, look, lora, target, like)


def drawable(name, file):
    """Whether this result still has to be drawn, and ComfyUI is there and free. Otherwise the training goes on at once."""
    try:
        folder = training.HOME / name
        if all((folder / TRIALS / t).exists() for t in training.trials(folder, settings(folder), file)):
            return False
        require_idle(comfy_service.api)
        return True
    except Exception as exc:
        say('這一份等訓練完再試畫：', exc)
        return False


def lend(card):
    """Others have the card now. The clock of the page stands still meanwhile, if it does not already."""
    since = time.time()
    if training.state().get('gone'):
        return LEASE.lend(card, check=listen)
    training.note(gone=since)
    try:
        LEASE.lend(card, check=listen)
    finally:
        training.note(gone=None, away=training.state().get('away', 0) + time.time() - since)


def jammed():
    """Whether ComfyUI is busy with nothing but a trial picture that does not end. Without any memory on the card it is no reason to wait."""
    try:
        queue = comfy_service.api('/queue')
        rows = queue['queue_running'] + queue['queue_pending']
        return bool(rows) and all(str(row[3].get('client_id')).startswith('training-') for row in rows)
    except Exception:
        return False


def draw_between(name, title, step, chosen, card):
    """Draw what was kept at this step, and the model without a style, before the next step. The card is ours, with nothing on it.

    Only a stop is heard. Whatever else goes wrong costs these pictures and not the training: attempt() draws them at the end, in the same way.
    A scene whose words could not be written waits as well. Drawn with its short words now, it would be drawn once more later."""
    folder, order, spent, bad = training.HOME / name, random.getstate(), [], 0  # The order of the pictures comes from this random, so it stays as it was.

    def make_way():
        listen()
        if LEASE.wished():  # The pictures that the person asks for come first.
            release_memory(comfy_service.api)
            training.note(text='先讓出顯示卡，用完會接著試畫')
            lend(card)
            admit_gpu(comfy_service.api)

    def write(words, look):
        nonlocal bad
        if bad == 2:
            raise TooLong('試畫的句子連續兩次沒有寫成。')
        make_way()
        training.note(text='正在把試畫的句子寫詳細，畫完會接著練')
        bad += 1
        made = in_turn(written, words, look, True)
        bad = 0
        return made
    try:
        now = {**settings(folder), 'steps': chosen['steps'], 'every': chosen['every']}  # The scenes may have changed since it began.
        look, out, file = now['look'], folder / TRIALS, f'{title}-{step}.safetensors'
        out.mkdir(exist_ok=True)
        admit_gpu(comfy_service.api)
        known, rows, bad = word_scenes(folder, now, write), scenes(folder, now), 0
        wanted = [(steps, lora, out / t, known.get(training.mark(words, look)), like)
                  for steps, lora in ((step, file), (0, None)) for t, (words, like) in zip(training.trials(folder, now, lora), rows, strict=True) if not (out / t).exists()]
        for n, (steps, lora, target, words, like) in enumerate(wanted, 1):
            if not words:
                continue
            make_way()
            training.note(trying=steps, text=f"正在試畫{f'第 {steps} 步這一份' if steps else '沒有訓練的樣子'}（{n} / {len(wanted)}），畫完會接著練", after=training.expected(folder, now, step)[1])
            began = time.time()
            try:
                with LEASE.using(noctq_names.drawing({'lora': lora})):
                    in_turn(painted, words, look, lora, target, like)
            except (Stopped, GpuAdmissionError, TooLong):
                raise
            except Exception as exc:
                bad += 1
                say('這張沒畫成：', exc or type(exc).__name__)
                if bad == 2:  # In a row. The next one would hardly do better.
                    break
                continue
            bad, spent = 0, [*spent, time.time() - began]
        if spent:
            training.note(draw=sum(spent) / len(spent))
        training.note(after=training.expected(folder, now, step)[1])
    except Stopped:
        raise
    except Exception as exc:
        say('試畫先跳過，訓練完再畫：', exc or type(exc).__name__)
    finally:
        random.setstate(order)
    release_memory(comfy_service.api)


def attempt(name):
    folder, files = training.HOME / name, saved(name)
    if not files:
        raise SystemExit('還沒有訓練結果。')
    keep_warm.set(None)
    chosen, out = settings(folder), folder / TRIALS
    out.mkdir(exist_ok=True)
    columns = [('沒有訓練', None, 0), *((f'{steps} 步', file, steps) for steps, file in files)]
    rows = scenes(folder, chosen)
    if not all((out / t).exists() for _, file, _ in columns for t in training.trials(folder, chosen, file)):
        def write(words, look):
            tell(0, len(columns) * len(rows), '正在把試畫的句子寫詳細', left=training.state().get('draw', training.DRAW) * len(columns) * len(rows), after=0, phase='try')
            return patient(longer, words, look)
        known = word_scenes(folder, chosen, write)  # Without longer words, all results of a scene are drawn with its short ones.
        rows = [(known.get(training.mark(words, chosen['look']), words), kept) for words, kept in rows]
    wanted = [(x, y, out / t, label, file, prompt, kept)
              for x, (label, file, _) in enumerate(columns) for y, (t, (prompt, kept)) in enumerate(zip(training.trials(folder, chosen, file), rows, strict=True))]
    began, drawn, each, row, why = time.time(), 0, training.state().get('draw', training.DRAW), 0, ''
    for _ in range(2):  # What failed is tried once more after all others.
        rest, row = [w for w in wanted if not w[2].exists()], 0
        for n, (x, y, path, label, file, prompt, kept) in enumerate(rest):
            if row > len(rows):  # More than one result has pictures. So it is not the fault of one file, and the next one would fail as well.
                break
            tell(len(wanted) - len(rest) + n, len(wanted), f'正在試畫：{label}，第 {y + 1} 題', left=each * (len(rest) - n), after=0, phase='try', trying=columns[x][2])
            try:
                patient(draw, prompt, chosen['look'], file, path, kept)
            except (GpuAdmissionError, LeaseBusy):
                raise
            except (OSError, ValueError, RuntimeError) as exc:
                row, why = row + 1, str(exc) or type(exc).__name__
                say('這張沒畫成：', why)
                continue
            drawn, row = drawn + 1, 0
            each = (time.time() - began) / drawn
    if drawn:
        training.note(draw=each)
    try:
        font = ImageFont.truetype('msjh.ttc', 24)
    except OSError:  # A Windows without the Chinese fonts.
        font = ImageFont.load_default(24)
    beside = any(kept for _, kept in rows)  # The pictures that were kept back stand in the first column.
    sheet = Image.new('RGB', (648 * (len(columns) + beside), 40 + 488 * len(rows)), 'white')
    pen = ImageDraw.Draw(sheet)
    if beside:
        pen.text((8, 4), '你的圖', 'black', font)
        for y, (_, kept) in enumerate(rows):
            if kept:
                sheet.paste(ImageOps.contain(opened(kept), (640, 480)), (0, 40 + 488 * y))
    for x, y, path, label, *_ in wanted:
        pen.text((648 * (x + beside) + 8, 4), label, 'black', font)
        try:
            with Image.open(path) as drawn:
                sheet.paste(ImageOps.contain(drawn, (640, 480)), (648 * (x + beside), 40 + 488 * y))
        except OSError as exc:  # It is missing, or an earlier run was cut off in the middle of it. Then it is drawn the next time.
            why = why or str(exc)
            with suppress(OSError):
                path.unlink()
    try:
        sheet.save(out / '比較.jpg', quality=90)
    except OSError as exc:  # Somebody looks at the older one. The page does not need it.
        say('比較.jpg 沒有存成：', exc)
    if missing := sum(not w[2].exists() for w in wanted):
        text = f'訓練的結果都在，但有 {missing} 張試畫沒畫成，按「試畫比較」會補畫。原因：{why}'
        if missing == len(wanted):
            raise SystemExit(text)
        return text
    return TRIED


# ---------- one step, and the menu ----------
READY = {'plain': '描述寫好了，就是模型原本的回答。沒有檢查，也沒有改過。', 'merge': '描述寫好了。每張都由幾份初稿合成一份，也對照過圖片。想看初稿，按描述下面的 ‹。', 'check': '檢查好了。標出來的不一定都錯，看著圖決定要不要改。', 'correct': '描述寫好了，也自動修正過。每張圖下面會列出改了哪些。請自己再看每一張：只寫畫面裡有什麼，寫錯的改掉，不要寫畫風。', 'describe': '描述寫好了，也自動檢查過一次。請自己再看每一張：只寫畫面裡有什麼，寫錯的改掉，不要寫畫風。', 'cut': '去背做好了。請檢查每一張，圈錯的重做，或改成不去背。'}


def named(folder, text, files, kind):
    """One sentence for the end of a run, with these file names and why each of them did not work. '' without any."""
    why = {file: reason for what, file, reason in training.state().get('gave_up') or [] if what == kind}
    files = [f'{file}（{why[file].rstrip("。")}）' if file in why else file for file in dict.fromkeys(files) if (folder / file).is_file()]
    return f'{text}：{"、".join(files)}。' if files else ''


def lost(kind):
    return [file for what, file, _ in training.state().get('gave_up') or [] if what == kind]


def leave_out(folder):
    """Train without the pictures that have no usable description, and without those that nobody can read. When they are many, or when few others are there, a person has to look first.

    That is so when the training begins by itself, and nobody saw the descriptions. It is written down as alone."""
    chosen, alone = settings(folder), training.state().get('alone')
    refused = training.unclear(folder) if alone else []  # Who presses the button has seen them, with their mark.
    unread = []
    for path in pictures(folder):
        listen()
        if training.broken(path):
            unread.append(path.name)
            gave_up('describe', path.name, UNREAD)
    odd = [p.name for p in pictures(folder) if not words_of(p) or p.name in refused or p.name in unread]
    learned = [p.name for p in pictures(folder) if p.name not in chosen['考題']]
    missed = [file for file in odd if file in learned]
    if missed and (len(missed) == len(learned) or alone and (len(missed) * 5 > len(learned) or len(learned) - len(missed) < 5)):
        raise SystemExit(named(folder, '訓練還沒開始，這幾張的描述沒有寫成功', missed, 'describe') + '請自己寫，或按那張圖上的 ⋯ 重寫，再按「開始訓練」。')
    if odd != chosen['left']['words']:
        training.leave(folder, words=odd)


def failures(folder):
    """What did not work, not the second time either, for the end of a run without a training."""
    text = ''.join(named(folder, text, lost(kind), kind) for kind, text in (('cut', '這幾張沒有去背成功'), ('describe', '這幾張沒有寫成功'), ('check', '這幾張的描述沒有檢查到')))
    return text and text + '按那張圖上的 ⋯ 可以再試一次。'


def went_without(folder):
    """The same for the end of a training: what it had to do without."""
    left = settings(folder)['left']
    old = [file for file in (*lost('describe'), *(training.state().get('odd') or [])) if file not in left['words']]
    waits = [p for p in training.only_written(folder) if p.name not in (*lost('check'), *left['words'])]
    return (named(folder, '這幾張沒有可用的描述，這次沒有拿來訓練', left['words'], 'describe') + named(folder, '這幾張沒有重寫成功，用的是原來的描述', old, 'describe')
            + named(folder, '這幾張沒有去背成功，整張都拿來學了', left['cut'], 'cut') + named(folder, '這幾張的描述沒有檢查到，請自己看一下', lost('check'), 'check')
            + (f'有 {len(waits)} 張的描述沒有檢查到，請自己看一下。' if waits else ''))


def go_on(name, joined):
    """The person does not want to look at the words first: the training begins as soon as they are there."""
    listen()
    LEASE.cool()  # The model that wrote leaves the card.
    folder = training.HOME / name
    training.note(step='train', old=[])  # From now on the page takes no wish for a single picture. One may have come in the last moment.
    joined = prepare(folder, 'describe', joined=joined, calm=True)
    leave_out(folder)
    training.note(began=time.time(), away=0, gone=None, done=0, total=0, left=None, after=0, phase=None, curve=[], text='描述寫好了，準備訓練')
    kept = training.rest(folder, settings(folder))
    train(name, bool(kept and kept['same']), joined)  # A training that was cut off goes on when nothing of it changed, as the page says.
    return attempt(name) + went_without(folder)


def hand_over(name, model):
    """The next press on a picture probably needs the same model, and loading it takes longer than one picture. So the workbench keeps it for a while.

    Without a workbench, or when somebody else waits for the card, it is unloaded as before."""
    request = urllib.request.Request(f'http://{CONFIG.board_addr}/api/training/{urllib.parse.quote(name)}/keep', data=json.dumps({'model': model}).encode(),
                                     headers={'Content-Type': 'application/json', 'Origin': 'http://' + CONFIG.board_addr, 'X-NoctQ-Board': '1'})
    try:
        with suppress(Exception):  # The run is over and everything is saved, so nothing in here is worth a message.
            urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=15).close()
    finally:
        LEASE.cool()  # Nothing is left to unload when the workbench has it.


def run(name, step, *files):
    """One step from the page or from the menu. What happens stands in the file that the page reads."""
    other = training.running()
    if other and other['pid'] != os.getpid():
        raise SystemExit(f"「{other['name']}」正在處理，請等它做完。")
    training.begin(name, step, os.getpid(), files=files)
    noctq_asked.begin(training.questions(), name, training.state().get('key'))
    onward, folder = training.ONWARD in files, training.HOME / name
    now = training.state()
    joined = now.get('joined') or 0
    token, stays = noctq_stop.current.set(Wish()), None
    try:
        if step in ONE_BY_ONE:
            check(folder)
            joined = prepare(folder, step, files, joined)
            odd = training.state().get('odd')
            if step == 'describe' and files in ((), (ALL,)) and settings(folder)['寫完就訓練']:  # Asked now, so it can still be switched during the run.
                text = go_on(name, joined)
            else:
                text = f'這幾張沒有寫成功：{"、".join(odd)}。' + ('你的提示還留著，換個說法再試一次。' if any(training.hint(folder / f) for f in odd) else '按那張圖上的 ⋯ 再試一次，或自己寫。') if odd else ''
                text = text + failures(folder) or READY['plain' if step == 'describe' and noctq_harness.plain(settings(folder)) else 'merge' if step == 'describe' and noctq_harness.several(settings(folder)) else 'correct' if step == 'describe' and settings(folder)['自動修正'] else step]
                stays = CONFIG.keep_model_seconds and LEASE.kept('model')
        elif step == 'train' and not onward and settings(folder)['寫完就訓練'] and training.only_written(folder):
            text = go_on(name, joined)  # An earlier run was cut off before it had checked everything.
        elif step == 'train':
            if not onward:
                leave_out(folder)
            train(name, onward, joined)
            text = attempt(name) + went_without(folder)
        else:
            text = attempt(name) + (went_without(folder) if now.get('again') else '')  # Then it may be the end of a training.
    except Stopped:
        text = halted(name)
    except BaseException as exc:
        now = training.state()
        doing = str(now.get('text'))  # With the name of the picture.
        text = str(exc) if isinstance(exc, SystemExit) else (doing + '時' if doing.startswith(('正在替', '正在檢查', '正在修正', '正在合成')) else '') + f'沒有完成：{exc or type(exc).__name__}'
        if isinstance(exc, (OSError, comfy_service.ComfyError, GpuAdmissionError, LeaseBusy)):
            text += '\n請確認工作台已啟動，而且沒有別的工作占用顯示卡，再執行一次。做好的部分會保留。' + training.left_over(training.HOME / name)
        if not isinstance(exc, (OSError, ValueError, SystemExit, comfy_service.ComfyError, GpuAdmissionError, LeaseBusy)):
            traceback.print_exc()
        if now.get('step') == 'train' and now.get('phase') and not isinstance(exc, (SystemExit, KeyboardInterrupt, GpuAdmissionError, LeaseBusy)):
            say(text)  # Now, because the next process writes into the same log, over all that comes from this one later.
            try:
                again = training.take_up(here=True)
            except OSError as why:  # There may be no memory for a new process as long as this one is there. The workbench takes it up within a minute.
                say('現在開不了新的程序：', why)
                again = True
            if again:
                raise SystemExit('訓練會自己從存好的地方接著做，進度在工作台的訓練頁。' if sys.stderr.isatty() else 1) from None
        training.note(ended=True, failed=True, text=text)
        raise SystemExit(text) from None
    finally:
        noctq_stop.current.reset(token)
        noctq_asked.end()
        if not stays:
            LEASE.cool()
    try:
        training.note(ended=True, text=text, tells=text not in (TRIED, *READY.values()))  # The page shows what a person should know. The usual words it has itself.
        say(text)
    finally:
        if stays:  # After the end of the run, so nobody waits for it.
            hand_over(name, stays)


def menu():
    home = training.HOME
    home.mkdir(parents=True, exist_ok=True)
    names = [row['name'] for row in training.listed()['styles']]
    for n, name in enumerate(names, 1):
        print(f'  {n}. {name}（{len(pictures(home / name))} 張圖）')
    answer = input('輸入編號，或輸入新畫風的名稱' + ('，直接按 Enter 用第 1 個' if names else '') + '：').strip()
    name = names[int(answer) - 1] if answer.isdigit() and 0 < int(answer) <= len(names) else answer or (names[0] if names else '')
    if not fair(name):
        raise SystemExit('名稱不能是空的，也不能有 \\ / : * ? " < > | 這些符號。')
    (home / name).mkdir(exist_ok=True)
    labels = {'open': '打開資料夾放圖', 'describe': '替圖寫描述', 'check': '檢查描述有沒有寫錯', 'cut': '去背，只留主體', 'train': '開始訓練', 'try': '試畫比較'}
    step = next_step(name)
    chosen = settings(home / name)
    if chosen['寫完就訓練']:
        labels['describe'] = '替圖寫描述，然後訓練'
    kept = training.rest(home / name, chosen)
    if kept and kept['same'] and step in ('train', 'try', 'pick'):
        step, labels['onward'] = 'onward', f"從第 {kept['step']} 步接著練"
    step = 'try' if step == 'pick' else step
    keys = list(labels)
    for n, key in enumerate(keys, 1):
        print(f'  {n}. {labels[key]}' + ('  ← 下一步' if key == step else ''))
    answer = input(f'按 Enter 做「{labels[step]}」，或輸入編號：').strip()
    step = keys[int(answer) - 1] if answer.isdigit() and 0 < int(answer) <= len(keys) else step
    if step == 'open':
        settings(home / name)
        print('把圖片放進這個資料夾，放好後再執行一次：', home / name)
    else:
        run(name, *(('train', training.ONWARD) if step == 'onward' else (step,)))
    os.startfile(home / name if step in ('open', *ONE_BY_ONE) and training.state().get('step') != 'train' else home / name / TRIALS / '比較.jpg')


def main(args):
    if not args:
        menu()
    elif len(args) >= 2 and args[0] in (*ONE_BY_ONE, *(('train', 'try') if len(args) == 2 else ('train',) if args[2:] == [training.ONWARD] else ())) and fair(args[1]) and all(fair(a) or a == ALL for a in args[2:]) and (training.HOME / args[1]).is_dir():
        run(args[1], args[0], *args[2:])
    else:
        raise SystemExit(__doc__)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(sys.argv[1:])
