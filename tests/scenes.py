"""Texts that a stand-in writes for the pictures of a batch. A real writer gives every picture another scene, and the workbench looks whether it did."""
import re

WHERE = ('碗放在木桌靠窗的一角', '碗擺在石頭吧台正中間', '碗端在一位老人手裡', '碗擱在藍色格子餐墊上', '碗立在堆滿書的矮櫃上')
NEAR = ('旁邊有一雙筷子和一杯熱茶', '左邊散著幾片切好的檸檬', '後面掛著一排黃銅湯勺', '前方躺著一隻打呵欠的貓', '右側疊了三只空盤子', '腳邊擺著一盆蕨類', '上頭吊著一盞紙燈籠')
LIGHT = ('光線從側面柔柔照來', '夜色裡只亮著一顆燈泡', '正午的太陽把影子縮得很短')
PLACE = ('背景是安靜的小店', '遠處看得見下雨的街道', '牆面貼滿褪色海報', '外頭是一片剛插秧的水田')


def scene(number):
    """Four sentences about the picture of this number. The lengths of the lists have no common divisor, so no two in a row share one."""
    return '，'.join(choices[(number - 1) % len(choices)] for choices in (WHERE, NEAR, LIGHT, PLACE)) + '。'


def fill(text, number):
    return text.replace('<number>', str(number)).replace('<scene>', scene(int(number)))


def told(text, asked):
    """The same for what a stand-in is asked. Without a number it is the first picture."""
    return fill(text, (re.search(r'This is number ([0-9]+)', asked) or [0, '1'])[1])
