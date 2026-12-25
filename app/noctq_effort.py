"""How much a large model thinks before it answers. Every model has levels of its own, so its engine is asked for them.

What the engine said stays in one small file, because the page shows the levels while the engine is closed too.
A level is a word: off, on, or the name that the engine has for it. Without a choice a model thinks as little as it can, as it always did here.
"""
import json
import os
import threading
import uuid

from noctq_config import CONFIG

FILE = CONFIG.data_dir / 'thinking.json'  # {name of the model: its levels}
ORDER = 'off', 'minimal', 'low', 'medium', 'on', 'high', 'xhigh', 'max'
ROOM = 8192  # Tokens for a thought, on top of those for the answer. The engines count both together.
TIME = 900  # Seconds for a thought, on top of those for the answer. Enough for all of ROOM at nine tokens a second.
_writing = threading.Lock()  # The list of models asks for all of them at once. Another program that writes in the same moment can win; then the next question puts it right.
TOO_LONG = '模型想得太久，還沒寫出答案。請再試一次，或選低一點的思考強度。'


class TooLong(RuntimeError):
    """The thought took all of the room. Nothing is wrong with the engine: its model stays or leaves as after any answer."""
    def __init__(self):
        super().__init__(TOO_LONG)


def _all():
    try:
        known = json.loads(FILE.read_text('utf-8'))
        return known if isinstance(known, dict) else {}
    except (OSError, ValueError):
        return {}


def levels(model):
    """The levels of this model, the least first. Empty when there is nothing to choose, None when its engine has not said it yet."""
    found = _all().get(model)
    return found if isinstance(found, list) else None


def keep(model, said):
    """said: the values in the words of the engine, in any order."""
    names = dict.fromkeys('off' if v in (False, 'none') else 'on' if v is True else str(v) for v in said)
    if len(names.keys() - {'off', 'on'}) > 0:
        names.pop('on', None)  # It only means the one of the other levels that the model takes by itself.
    found = sorted(names, key=lambda name: ORDER.index(name) if name in ORDER else len(ORDER))
    found = found if len(found) > 1 else []
    with _writing:
        known = _all()
        if known.get(model) == found:
            return
        FILE.parent.mkdir(parents=True, exist_ok=True)
        fresh = FILE.with_name(f'{FILE.name}.{uuid.uuid4().hex[:8]}.tmp')
        try:
            fresh.write_text(json.dumps({**known, model: found}, ensure_ascii=False, indent=1), 'utf-8')
            os.replace(fresh, FILE)
        except OSError:  # Somebody reads it at this moment. The engine says it again with the next question.
            fresh.unlink(missing_ok=True)


def keep_shown(model, shown):
    """shown: the answer of Ollama to /api/show. One before 0.34.3 only tells whether the model thinks at all."""
    said = shown.get('thinking') if isinstance(shown.get('thinking'), dict) else {}
    keep(model, said['values'] if isinstance(said.get('values'), list) else [False, True] if 'thinking' in (shown.get('capabilities') or ()) else [False])


def usable(model, level):
    """The level for a question to this model, or None when it does not think. A level that it does not have counts for nothing: the model of a name can change."""
    return level if level != 'off' and level in (levels(model) or ()) else None
