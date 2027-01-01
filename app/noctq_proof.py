"""Compare a written description with the request before anything is drawn, and put small corrections in.

The large model that wrote the description reads both once more. It only names pieces and what shall stand there instead. Plain code puts
them in, and only where it is sure of the place. Whatever goes wrong, the text stays as it was and the picture is drawn. Every correction,
and every one that was not used with the reason, is kept with the picture, see noctq_record.
"""
import re

import noctq_record
import noctq_steps
import noctq_stop
from noctq_expand import AVOIDED, END, LONGEST, WORD, Unchanged, tidy
from noctq_helper import BASALT, NoObject, current, structured
from noctq_live import hears
from noctq_prompt import PromptRefused, _screen
from noctq_script import QUOTES, traditional

PROOF = ('A person asked for a picture. Another writer turned the request into a description, and an image model will draw exactly what the description says. Compare '
         'the two before anything is drawn. Go through the requirements of the request one by one: every thing, its number, its colour, its place, who does what and '
         'with which hand, and what is empty. For each one look at every sentence of the description that touches it, also far from its beginning. Report a problem only '
         'when the description says something that goes against the request, leaves out something the request asks for, can be read in two ways, or adds something that '
         'spoils a number or an empty place. Things to look for: left and right in the request mean the left and right side of the picture, but the right hand or right '
         'shoulder of a person who faces us is on the left side of the picture, so such words must be given as the side of the picture; a number of levels or '
         'compartments is the number of open spaces where things can stand, not the number of boards; an action needs the thing it is done to and the place where it is '
         'done; somebody who stands before or beside a thing does not stand on it. Everything that agrees with the request stays as it is: do not improve style, light '
         'or detail. For every problem give "quote", the shortest piece of the description that has to change, copied exactly; "why"; and "instead", what stands there '
         'afterwards, in Traditional Chinese. When something is missing, quote the sentence after which it belongs and repeat it in "instead" with the addition. No '
         'problem: an empty list.')
TEXT = {'type': 'string'}
PROBLEMS = {'type': 'object', 'additionalProperties': False, 'required': ['problems'], 'properties': {'problems': {'type': 'array', 'items': {
    'type': 'object', 'additionalProperties': False, 'required': ['quote', 'why', 'instead'], 'properties': {'quote': TEXT, 'why': TEXT, 'instead': TEXT}}}}}
THINKS, SEED, AGAIN = 'low', 11, .2  # As it was measured. AGAIN: how warm the second try is, for an answer that nobody can read.
CHINESE, OTHERS = re.compile('[\u3400-\u9fff]'), re.compile('[\u3040-\u30ff\uac00-\ud7af]')
# Letters in marks, of any length. The first four are how a writer marks the letters in a picture. A person may take the others too, and only what the person wrote is looked for in all of them.
SIGNS = [re.compile(mark) for mark in ('「([^「」]+)」', '『([^『』]+)』', '“([^“”]+)”', '"([^"\n]+)"')]
MARKS = SIGNS + [re.compile(mark) for mark in ('《([^《》]+)》', '〈([^〈〉]+)〉', "‘((?:[^‘’]|(?<=[A-Za-z])’(?=[A-Za-z]))+)’", "(?<![A-Za-z0-9])'((?:[^'\n]|(?<=[A-Za-z])'(?=[A-Za-z]))+)'(?![A-Za-z0-9])")]
TAKES = '(?:去掉|去除|移除|刪除|刪掉|擦掉|拿掉)'
NOT = '(?:不要|不用|不能|不可|不會|別|勿)'
# What stands before or behind letters that the person does not want to see, or wants to see replaced by others.
AWAY = re.compile(f'(?<!不要)(?<!不用)(?<!不能)(?<!不可)(?<!別)(?<!勿){TAKES}[^，。；,.;「『“"]{{0,8}}$|(?:不要|不用)再?(?:出現|寫著|寫上|寫|放|印|有)?$|(?<!not )(?<!n\'t )(?<!n’t )(?<!never )\\b(?:remove|erase|delete)\\b[^,.;“"]{{0,30}}$', re.I)
GOES = re.compile(f'(?:(?!{NOT})[^，。；,.;「『“"]){{0,8}}?(?:{TAKES}|消失|(?:改|換|變)(?!用)[^，。；,.;「『“"]{{0,6}}[「『“"])', re.I)
CHANGE, INTO = re.compile(r'\b(?:change|replace|turn)\b[^,.;“"]{0,30}$', re.I), re.compile(r'[^,.;“"]{0,10}\b(?:to|with|by|into)\b[^,.;“"]{0,20}[“"]', re.I)


def suits(opts, edit=False):
    """Whether the description of a picture with these options can be proofread at all: a new one, from words alone, by a model of Basalt."""
    return not (edit or any(opts.get(k) for k in ('needs', 'helpers', 'style_ref', 'style_only', 'backdrop'))) and str(current(opts.get('helper'))).startswith(BASALT + ':')


def fits(opts, pictures=()):
    """Whether this text is proofread. A wish or more details are newer than the request, and the comparison would undo them."""
    return bool(opts.get('proof')) and suits(opts, bool(pictures)) and not opts.get('hint') and not opts.get('more')


def readable(text):
    """The instruction asks for replacements in Traditional Chinese, so a description in another language stays as it is."""
    plain = QUOTES.sub('', text)
    return len(CHINESE.findall(plain)) > len(WORD.findall(plain)) and not OTHERS.search(plain)


def _clean(piece, request):
    """What written text goes through, for this piece alone. Nothing is added to it."""
    piece = traditional(piece, request)
    if not piece.strip():
        return ''
    ended = piece.rstrip()[-1] in END
    piece = tidy(piece if ended else piece + '。', '', least=1)
    return _screen(piece if ended else piece[:-1])


def _plain(text):
    return re.sub(r'\s+', '', text)


def _lettering(text, marks=MARKS):
    """The letters that stand in marks, as often as they do."""
    return [_plain(found) for mark in marks for found in mark.findall(text)]


def _goes(before, behind):
    if behind.startswith(('以外', '之外')):  # Nothing but these letters.
        return False
    return AWAY.search(before) or GOES.match(behind) or CHANGE.search(before) and INTO.match(behind)


def _wanted(request):
    """The letters in marks that the picture has to show. They are wanted unless every place in the request says clearly that they go. written() in noctq_expand.py lets more of them go, and that is for a picture that is changed."""
    return {_plain(found[1]) for mark in MARKS for found in mark.finditer(request) if not _goes(request[:found.start()], request[found.end():])}


def _loses(word, text, new):
    """Whether these letters stood in the text and do not any more, or stand there less often."""
    return _lettering(new).count(word) < _lettering(text).count(word) or word in _plain(text) and word not in _plain(new)


def _put_in(text, row, request, most):
    """(the text with this correction, '', the words that were put in) or (None, why it is not used, None)."""
    quote, instead = (row.get(k) if isinstance(row, dict) else None for k in ('quote', 'instead'))
    if not isinstance(quote, str) or not isinstance(instead, str) or not quote.strip():
        return None, '回答裡少了要換的句子', None
    if (often := len(re.findall(f'(?={re.escape(quote)})', text))) != 1:  # Two that share letters are two places.
        return None, f'這句在描述裡有 {often} 處，分不出是哪一處' if often else '描述裡沒有這句', None
    at, own = text.index(quote), len(request.rstrip()) if text.startswith(request.rstrip()) else 0
    if at < own:
        return None, '這是你寫的字', None
    try:
        piece = _clean(instead, request)
        piece.encode()  # JSON lets a model write half of a character. The picture could not be stored with it.
    except (Unchanged, PromptRefused, UnicodeEncodeError):
        return None, '換上的字不能用', None
    new = text[:at] + piece + text[at + len(quote):]
    if new == text:
        return None, '換了也一樣', None
    if any(_loses(word, text, new) for word in _wanted(request)):
        return None, '會改到你要寫在圖上的字', None
    if any(word not in _plain(request) and word not in _plain(text) for word in _lettering(new, SIGNS)):  # He may have written them without marks.
        return None, '會多出你沒有要的字', None
    if not new.strip():
        return None, '換了就沒有字了', None
    if len(new) > max(most, len(text)):
        return None, f'換了會超過{"你要的" if most < LONGEST else ""} {most:,} 字', None
    return new, '', piece


def corrected(text, problems, request, most=LONGEST):
    """(the text, [correction that was used], [correction that was not, with because]). One after the other, each in the text that the one before it left.

    most: so many characters the person wants at most, as the writer was told. A text that is longer already does not grow."""
    used, unused = [], []
    for row in problems:
        new, because, piece = _put_in(text, row, request, most)
        said = {k: row[k].encode(errors='replace').decode() for k in ('quote', 'why', 'instead') if isinstance(row.get(k), str)} if isinstance(row, dict) else {}
        if because:
            unused.append({**said, 'because': because})
        else:
            text = new
            used.append({**said, 'instead': piece})
    return text, used, unused


def _asked(text, request, helper, avoid):
    """The problems that the model found. avoid: what the writer was told to keep out of the text. Without that the comparison could bring it back."""
    system = PROOF + ('\n' + AVOIDED.format(avoid) if avoid else '')
    for turn in range(2):
        try:
            found = structured(system, f'Request: {request}\n\nDescription:\n{text}', PROBLEMS, helper=helper, think=THINKS, seed=SEED + turn, temperature=AGAIN if turn else 0)['problems']
            if isinstance(found, list):
                return found
            raise NoObject('problems is no list')
        except NoObject:
            if turn:
                raise


def proofread(text, request, helper, said=None, avoid='', most=LONGEST):
    """Call it while the writer is still loaded, inside one_text(). The text with its corrections, or as it was. Only a stop passes through.

    request: what the description was written from. said: what the person typed, when the request is more than that.
    avoid: what the person does not want to see. most: see corrected()."""
    if not text.strip() or not readable(text):
        return text
    live = hears.get()
    if live:
        live.settled(text)
        live.tell('proof')
    new, read = text, []
    with noctq_steps.for_others(), noctq_record.writing(text, 'proof', request if said is None else said) as noted:
        try:
            new, used, unused = corrected(text, _asked(text, request, helper, avoid), request, most)
            noted.about.update(used=used, unused=unused)
            read = noted.asked[-1:]
        except (noctq_stop.Stopped, noctq_stop.Detached):
            raise
        except Exception as exc:
            noctq_stop.check()  # Nobody may want the picture any more, and that is no failure either.
            noted.about['failed'] = 'unread' if isinstance(exc, NoObject) else 'ended'  # The record has the question and how it ended.
        for question in noted.asked:
            question['used'] = question in read
        noted.became(new)
    if live and new != text:
        live.settled(new)
    return new
