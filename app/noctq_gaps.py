"""Fill the gaps of a style, such as [髮色], when its picture is drawn. The page holds nothing up for them.

The local model gets the sentence of the person and names what fits. When it cannot be asked, the gap is left out of the
text and the picture is drawn. When it answers without a word for a gap, the job ends and names the gap, so that the
person fills it: until 2026-12 a style with an open gap could not be sent at all, and nothing is drawn against that answer.
"""
import logging
import re

import noctq_stop
from noctq_prompt import suggest_style

GAP = re.compile(r'\[([\u3400-\u9fff\uf900-\ufaffA-Za-z_][\u3400-\u9fff\uf900-\ufaffA-Za-z0-9_ ]{0,63})\]')
AT_ONCE = 16  # What one question may ask for.
log = logging.getLogger('noctq-board.gaps')


class Open(ValueError):
    """The model had no word for a gap."""


def names(text):
    return list(dict.fromkeys(m[1].strip() for m in GAP.finditer(text)))


def put(text, values):
    """The text with these words in its gaps. A gap without a word goes, together with the mark that belongs to it."""
    text = GAP.sub(lambda m: values.get(m[1].strip(), '\0'), text)
    text = re.sub(r'[ \t]*[，、,;；]?[ \t]*\0', '', text)
    return re.sub(r'(^|[。\n])[ \t]*[，、,;；]+', r'\1', text).strip()


async def fill(style, brief, helper=None, ask=suggest_style):
    """The same style without a gap."""
    found, values = names(style['text']), {}
    for at in range(0, len(found), AT_ONCE):
        some = found[at:at + AT_ONCE]
        template = put(style['text'], {**values, **{name: f'[{name}]' for name in some}})  # The model fills every gap that it sees.
        try:
            values.update((await ask({'brief': (brief or style['name'])[:500], 'template': template, 'values': {name: '' for name in some}}, helper))['values'])
        except noctq_stop.Stopped:
            raise
        except Exception as exc:
            if isinstance(exc, ValueError) or type(exc) is RuntimeError:  # It answered, and not with words for these gaps.
                raise Open(f"畫風「{style['name']}」還有空格要你自己填：{'、'.join(some)}。") from exc
            log.info('Nobody could be asked about the gaps: %r', exc)  # The picture matters more.
            break
    return {**style, 'text': put(style['text'], values) or style['name']}
