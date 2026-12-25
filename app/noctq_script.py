"""Traditional Chinese as used in Taiwan for what a model wrote.

A large model that is asked for Traditional Chinese slips into Simplified in a long text, most often in the last rounds.
Windows knows the characters. It does not know the words, and turns 皇后 into 皇後, so it is only asked about characters that
Traditional Chinese does not have. The words that need more than that are in the lists below.
"""
import ctypes
import re

TRADITIONAL = 0x04000000  # LCMAP_TRADITIONAL_CHINESE
# Big5 knows these too, and in a text with Simplified characters they always stand for the other one.
ALSO = dict(zip('万与丰价优体儿厂听坏异怀惊扑扰据机构极气洁洒离种网胜虫触适确准干于云并划采',
                '萬與豐價優體兒廠聽壞異懷驚撲擾據機構極氣潔灑離種網勝蟲觸適確準乾於雲並劃採'))
# A character with two others behind it. First the words, then what is left.
WORDS = [(re.compile(p), t) for p, t in (
    (r'(?<=[头頭短长長黑白金银銀棕褐灰红紅蓝藍绿綠粉秀碎卷捲直鬓鬢束披染散湿濕理假毛盘盤])发(?![光亮出热熱现現射散生白黄黃])', '髮'),
    (r'发(?=[丝絲型际際梢尾根髻夹夾饰飾带帶色辫辮簪箍圈量缕縷])', '髮'),
    (r'(?<=[树樹枝躯軀主])干', '幹'),
    (r'(?<![皇王太母])后(?!妃|冠)', '後'),
    (r'(?<=[这這那哪心手怀懷眼嘴屋房城夜家水店面])里(?!程)|(?<![公英华華海千邻鄰万萬\d])里(?=[面侧側头頭])', '裡'),
    (r'面(?=[粉包条條团團糊])', '麵'),
    (r'(?<=[木铁鐵铜銅钢鋼金银銀皮布纸紙陶瓷石竹革玻璃塑料质質])制(?!服)', '製'),
    (r'制(?=[作造成品])', '製'),
    (r'(?<=[蓬宽寬放轻輕])松|松(?=[弛散软軟垮])', '鬆'),
    (r'(?<=[微翻内內外])卷|卷(?=[曲发髮起边邊翘翹])', '捲'),
    (r'复(?=[杂雜数數合])|(?<=[重])复', '複'),
    (r'复(?=[古原])', '復'),
    (r'(?<=[覆])盖|覆盖', '蓋'),
    (r'(?<=[手怀懷腕秒])表(?![面情现現示])', '錶'),
    (r'(?<=[一二两兩三四五六七八九十几幾数數每这這那半])只(?![有是在能见見剩])', '隻'),
    (r'(?<!茶)几(?=[乎个個只隻缕縷本张張片株盆朵根条條道处處盏盞棵支枝位名座件双雙颗顆滴块塊束枚把扇幅层層])', '幾'),
    (r'胡(?=[须須茬渣])', '鬍'),
    (r'须(?=根)', '鬚'),
    (r'(?<=鬍)[须須]', '鬚'),
)]
SENTENCE = re.compile(r'[^。！？!?\n]+[。！？!?\n]*')
QUOTES = re.compile(r'「[^「」]*」|『[^『』]*』|“[^“”]*”|"[^"\n]*"')
# A word that a model leaves in English in the middle of a Chinese sentence.
WIDE = re.compile(r'(?<=[\u4e00-\u9fff])\s*wide\s*(?:廣角|广角|角度|角|shot|angle)\s*(?=[\u4e00-\u9fff])', re.I)


def _windows(text):
    convert = ctypes.windll.kernel32.LCMapStringEx
    size = convert('zh-CN', TRADITIONAL, text, len(text), None, 0, None, None, 0)
    answer = ctypes.create_unicode_buffer(size)
    return str(answer[:size]) if size and convert('zh-CN', TRADITIONAL, text, len(text), answer, size, None, None, 0) else text


def _only_simplified(char):
    if not '\u4e00' <= char <= '\u9fff':
        return False
    try:
        char.encode('big5')
        return False
    except UnicodeEncodeError:
        return _windows(char) != char


def is_simplified(text):
    """Not what stands in quotation marks: these are the letters on a sign."""
    try:
        return any(map(_only_simplified, set(QUOTES.sub('', text))))
    except (AttributeError, OSError):  # not Windows
        return False


def _sentence(text):
    for pattern, wanted in WORDS:
        text = pattern.sub(wanted, text)
    return ''.join(_windows(c) if _only_simplified(c) else ALSO.get(c, c) for c in text)


def traditional(answer, request=''):
    """The answer without Simplified characters. Somebody who writes Simplified gets it back, and quoted words stay as they are."""
    if is_simplified(request):
        return answer
    if not re.search(r'\bwide\b', request, re.I):
        answer = WIDE.sub('廣角', answer)
    if not is_simplified(answer):
        return answer
    kept = []

    def aside(match):
        kept.append(match[0])
        return chr(0xe000 + len(kept) - 1)
    plain = QUOTES.sub(aside, answer)
    plain = SENTENCE.sub(lambda m: _sentence(m[0]) if is_simplified(m[0]) else m[0], plain)
    return re.sub('[\ue000-\uf8ff]', lambda m: kept[ord(m[0]) - 0xe000] if ord(m[0]) - 0xe000 < len(kept) else m[0], plain)
