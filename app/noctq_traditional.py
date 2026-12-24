"""Simplified characters in an answer become traditional ones.

A model that is asked for Traditional Chinese lets one slip in now and then: 肩膀放松, 支撐头部. Asked once more it takes its time and does it again.
Windows has a table for single characters. Where one simplified character stands for several traditional ones, the words around it decide, and those are here.
What stands in quotation marks may be printed in the picture, so it stays."""
import ctypes
import re
import sys

QUOTED = re.compile('(「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*")')
# These are in the traditional code page too, but nobody writes them there.
SAFE = str.maketrans('体与价优坏听儿庄异怀惊挂据机极构气洁洒确种离网胜虫触赶适帘篱蜡荐岭扰扑宁墻', '體與價優壞聽兒莊異懷驚掛據機極構氣潔灑確種離網勝蟲觸趕適簾籬蠟薦嶺擾撲寧牆')
# Words that are wrong in every traditional text, although each of their characters exists there.
ALWAYS = tuple((re.compile(wrong), right) for wrong, right in (
    ('(?<=[放寬宽輕轻蓬疏鬆])松(?![樹树林木柏針针果鼠葉叶])|松(?=[散開开軟软垮弛緊紧動动])', '鬆'),
    ('(?<=[背身腦脑耳往向之前最以頸颈])后(?!妃)|后(?=[方面仰側侧腦脑背頸颈領领腿腳脚傾倾退景])', '後'),
    ('(?<=[位由對对至在終终關关處处置屬属高低大小多少介基限急善便敢甘樂乐趨趋等])于|于(?=是)', '於'),
    ('采(?=[用取樣样光納纳購购集訪访])|(?<=[開开])采', '採'),
    ('(?<!茶)几(?=[根縷缕個个顆颗條条滴撮片道處处束張张本件位隻支把朵棵乎])|(?<=[好十])几', '幾'),
    ('丰(?=[富滿满厚腴盛])', '豐'), ('朴(?=[素實实])', '樸'), ('复(?=[雜杂])|(?<=重)复', '複'),
    ('(?<=[軀躯樹树枝])干(?!燥)', '幹'),
    ('干(?=[淨净燥枯])', '乾'),
    ('(?<=[手懷怀袋屋房嘴眼水夜盒杯碗籃篮面景])里(?![程約约長长])', '裡'),
    ('(?<=[一二兩两三四五六七八九十幾几數数每單单])只(?=[手眼耳腳脚腿貓猫狗鳥鸟袖鞋襪袜杯動动寵宠大小白黑手])', '隻'),
))
HAIR = re.compile('(?<=[头頭长長短黑白金银銀棕褐红紅蓝藍灰紫粉绿綠橙卷捲直束秀毛理色的鬓鬢盘盤散披亂乱染黃黄碎瀏浏])发|发(?=[丝絲型色梢尾际際带帶夹夾髻根辫辮饰飾束髮线線量质質髮])')
_BIG5 = {}


def known(character):
    """Whether it is in the code page that Traditional Chinese is written with."""
    if character not in _BIG5:
        _BIG5[character] = character.encode('cp950', 'ignore') != b''
    return _BIG5[character]


def by_table(text):
    """Character by character, with the table of Windows. Elsewhere the text stays as it is."""
    if sys.platform != 'win32' or not text:
        return text
    turn = ctypes.windll.kernel32.LCMapStringEx
    size = turn('zh-TW', 0x04000000, text, len(text), None, 0, None, None, 0)  # LCMAP_TRADITIONAL_CHINESE
    out = ctypes.create_unicode_buffer(size + 1)
    return out[:size] if size and turn('zh-TW', 0x04000000, text, len(text), out, size, None, None, 0) else text


def _turned(text):
    if not all(map(known, text)):
        text = HAIR.sub('髮', text)
        text = ''.join(c if known(c) else by_table(c) for c in text)
    for wrong, right in ALWAYS:
        text = wrong.sub(right, text)
    return text.translate(SAFE)


def traditional(text):
    """The text with the simplified characters turned into traditional ones, but for what stands in quotation marks."""
    return ''.join(str(part) if n % 2 else _turned(str(part)) for n, part in enumerate(QUOTED.split(text)))
