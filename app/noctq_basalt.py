"""A second engine for large language models, Basalt. It keeps the whole model on a 16 GB card, so it answers much faster than Ollama.

noctq_ollama passes a question on to here when its model is one of these. The engine is started for the first question, on a port of its own.
It holds no memory of the card until then, and none after unload(). Only this machine, and nothing of a question gets into a file.
"""
import asyncio
import base64
import json
import logging
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

from aiohttp import ClientError, ClientSession, ClientTimeout

sys.path.insert(0, str(Path(__file__).resolve().parent))  # The private Python does not look there when this file is run by itself.
import noctq_effort
from noctq_config import CONFIG
from noctq_lease import process_key

HOST = CONFIG.basalt_url
MODELS = CONFIG.basalt_models  # {name: file}
HOME = CONFIG.data_dir / 'basalt'
TEMP = HOME / 'temp'  # The engine puts the pictures of a question here while it reads them.
CONTEXT = 32768
AT_ONCE = 4  # Questions that the engine answers at the same time. "max-running" in basalt_options, or in the options of one model, says another number.
LEFT = max(330, CONFIG.keep_model_seconds + 30)  # Seconds until the engine gives the card back by itself, when the program that kept the model is gone. So it has to be longer than anybody keeps one.
SLOW, READY = 15, 40  # Seconds for one word from our own engine, and until it is ready. A slow one is not gone.
SILENT = 15  # Seconds until an engine that was just started and never said a word counts as stuck. It usually answers after two or three.
GOING = 8  # Seconds to let go of the card. After that the engine is ended.
NO_ENGINE = 'Basalt 沒有啟動。可到「設定」的「模型」改選別的模型。'
UNFINISHED = 'Basalt 沒有完成這次回覆，請再試一次。'
BROKEN = '和 Basalt 的連線中斷，請再試一次。'
ENDED = 'Basalt 的程式中途結束了，所以沒有答完。請再問一次。'
TAKEN = f'連接埠 {CONFIG.basalt_port} 上已經有別的 Basalt。請關掉它，或在設定檔換一個 basalt_url。'
TOO_LONG = '這段對話太長，模型一次讀不下。'
THOUGHT = '</think>'
CLOSING = 32  # Tokens for a thought that is stopped at once, and for the marks around it. They count as a part of the answer.
TALKING = {'temperature': .7, 'top_p': .8, 'top_k': 20}  # For the chat. Without them the engine takes 1 for the temperature, and small files then mix in foreign words, or never end.
REFUSED = {401: TAKEN, 404: 'Basalt 裡沒有這個模型。請到設定改選別的模型。',
           503: 'Basalt 沒有載入模型。可能是顯存或記憶體不夠，請關掉不用的程式再試一次。'}
log = logging.getLogger('noctq-board.basalt')
_starting = threading.Lock()  # Two questions at the same time must not start two engines.


class Away(RuntimeError):
    """Nobody answers there. Nothing was asked, so the same question may be asked again later."""


def key():
    """The engine remembers the last questions until it ends, and shows them to everybody who asks. With a key only we can ask. Every start has a new one."""
    return {'Authorization': 'Bearer ' + (HOME / 'key').read_text('utf-8')}


def settings():
    """lazy: the engine starts without a model, and loads the one that is asked for. What stands in "engine" is left out for a model that does not know it.
    In an entry of "models" stands only what this model needs. It wins over "engine", and a wrong word there keeps the model from starting."""
    return {'version': 2, 'models': [{**CONFIG.basalt_own.get(name, {}), 'model': str(path), 'alias': name} for name, path in MODELS.items()],
            'engine': {'gpu': '0', 'max-context': CONTEXT, 'max-running': AT_ONCE, 'vision': 'dynamic', 'vision-cache-mib': 0, 'ram-reserve-mib': 4096, 'idle-unload': LEFT,
                       'fit-max-tokens': True, **CONFIG.basalt_options},
            'server': {'host': '127.0.0.1', 'port': CONFIG.basalt_port, 'lazy': True, 'totals-file': 'none'}}


def option(model, key):
    """What the engine was told for this model. Its own options win over those for all of them, as they do in the engine."""
    return CONFIG.basalt_own.get(model, {}).get(key, settings()['engine'].get(key))


def context(model):
    """How many tokens this model can read."""
    return option(model, 'max-context')


def at_once(model=None):
    """How many questions to this model may be on their way at the same time."""
    number = option(model, 'max-running')
    return number if type(number) is int and number > 1 else 1


def granted():
    """How many of them the engine really answers at the same time. It takes fewer when the card has no room, and some models can only do one. None as long as no model is loaded."""
    if not ours():
        return None
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(HOST + '/v1/status', headers=key()), timeout=2) as reply:
            state = json.load(reply)
        return max(1, int((state.get('concurrency') or {}).get('serving') or at_once(state.get('model')))) if state.get('loaded') else None  # An older version does not say it.
    except (OSError, ValueError, TypeError, AttributeError):
        return None


async def health(session, seconds=2):
    """What the engine on the port says about itself. None when nobody answers. Its status is not ok while it starts."""
    try:
        async with session.get(HOST + '/health', timeout=ClientTimeout(total=seconds)) as reply:
            state = await reply.json()
            return state if isinstance(state, dict) else None
    except (ClientError, asyncio.TimeoutError, ValueError):
        return None


async def ensure(session):
    while not _starting.acquire(blocking=False):  # Every question may have a loop of its own, so it cannot be a lock of asyncio.
        await asyncio.sleep(.05)
    try:
        await _ensure(session)
    finally:
        _starting.release()


async def _ensure(session):
    wanted, file = json.dumps(settings(), ensure_ascii=False, indent=1), HOME / 'config.json'
    if not ours():
        if await health(session, .5):  # A closed port says nothing for two seconds.
            raise Away(TAKEN)  # Neither the question nor the key is for that one.
    elif file.read_text('utf-8') == wanted and await ready(session):
        return await learn(session)
    elif not await asyncio.to_thread(end):  # It began with other settings, or it hangs. A second one would not get the port, and nobody could end the first.
        raise Away(NO_ENGINE)
    if not CONFIG.basalt_exe or not CONFIG.basalt_exe.is_file():
        raise Away(NO_ENGINE)
    for hears in (SILENT, READY):  # Now and then the program is there and never opens its port. Once more is enough then.
        launch(wanted, file)
        if await ready(session, hears):
            return await learn(session, again=True)
        if hears == SILENT and not await asyncio.to_thread(end) and ours():
            break
    raise Away(NO_ENGINE)


def launch(wanted, file):
    wipe()
    TEMP.mkdir(parents=True, exist_ok=True)
    (HOME / 'key').write_text(secrets.token_urlsafe(24), 'utf-8')
    file.write_text(wanted, 'utf-8')
    made = subprocess.Popen([str(CONFIG.basalt_exe), 'serve', '--config', str(file), '--api-key-file', str(HOME / 'key')], cwd=HOME, env={**os.environ, 'TEMP': str(TEMP), 'TMP': str(TEMP)}, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    (HOME / 'running.json').write_text(json.dumps([made.pid, process_key(made.pid)]), 'utf-8')


async def learn(session, again=False):
    """Which levels of thinking every model has, see noctq_effort. The engine tells it without loading one, since 0.7.3. again: also of those that are known, because another version may be there now."""
    if not again and all(noctq_effort.levels(name) is not None for name in MODELS):
        return
    try:
        async with session.get(HOST + '/v1/models', headers=key(), timeout=ClientTimeout(total=SLOW)) as reply:
            for row in (await reply.json())['data']:
                if row['id'] in MODELS and isinstance(found := (row.get('reasoning') or {}).get('supported_efforts'), list):
                    await asyncio.to_thread(noctq_effort.keep, row['id'], [*found, *(['none'] if silenced(row['id']) else [])])
    except (ClientError, asyncio.TimeoutError, OSError, ValueError, KeyError, TypeError, AttributeError):
        pass  # The question goes on without it.


async def ready(session, hears=None):
    """Wait until our engine takes questions. It may still start, for somebody who did not want to wait for it. False when it ended or says nothing.

    hears: seconds within which it has to say anything at all, also that it still starts."""
    began, heard = time.monotonic(), False
    while ours() and time.monotonic() < began + READY:
        state = await health(session, SLOW)
        if (state or {}).get('status') == 'ok':
            return True
        heard = heard or bool(state)
        if not heard and time.monotonic() - began >= (hears or READY):
            return False
        await asyncio.sleep(.5)
    return False


def ours():
    """The process number of the engine that a workbench of this folder started, while it runs."""
    try:
        pid, key = json.loads((HOME / 'running.json').read_text('utf-8'))
        return pid if key and process_key(pid) == key else None
    except (OSError, ValueError, TypeError):
        return None


def wipe():
    """An engine that is ended leaves the pictures that it was reading."""
    shutil.rmtree(TEMP, ignore_errors=True)


def end():
    """End that engine and what it started. Windows takes the memory back at once."""
    pid = ours()
    if not pid:
        return False
    try:
        subprocess.run(['taskkill', '/PID', str(pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except (OSError, subprocess.SubprocessError):
        return False
    until = time.monotonic() + 5
    while ours() and time.monotonic() < until:
        time.sleep(.1)
    if ours():
        return False
    wipe()
    return True


async def unload(session, model):
    """Ask for the memory back and wait until it is there, so ComfyUI finds room."""
    until, state = time.monotonic() + GOING, None
    while ours() and time.monotonic() < until:  # It is busy as long as it reads the question that was just given up.
        try:
            async with session.post(HOST + '/v1/unload', json={'model': model}, headers=key(), timeout=ClientTimeout(total=GOING)) as reply:
                state = (await reply.json()).get('status')
        except (ClientError, asyncio.TimeoutError, ValueError, AttributeError):
            state = None
        if state in ('unloaded', 'not loaded'):
            return
        if state not in (None, 'busy'):
            break  # It cannot.
        await asyncio.sleep(.3)
    if ours():
        log.warning('Basalt did not unload its model. %s', 'It was ended.' if await asyncio.to_thread(end) else 'It still runs.')


def says(*signs):
    """What our engine answers to these, for a caller outside of the loop. None when it does not answer."""
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(HOST + '/health', timeout=2) as reply:
            state = json.load(reply)
        return [state.get(sign) for sign in signs]
    except (OSError, ValueError, AttributeError):
        return None


def left_behind(*signs):
    """Whether our engine still has a model of a program that was ended in the middle. The caller holds the card, so nobody waits for that model. An engine that does not answer may have one."""
    if not ours():
        return False
    state = says(*signs)
    return state is None or any(state)


def there(model):
    """Whether our engine has exactly this model, ready for a question."""
    state = ours() and says('loaded', 'loading', 'model')
    return bool(state and state[0] and not state[1]) and Path(str(state[2])).name.removesuffix('.basalt') == model


def loading():
    """It takes memory from now on, which the card does not show yet."""
    return left_behind('loading')


def clear():
    """End an engine with such a model. An unload would have to wait until the model is there. True when there was something."""
    if not left_behind('loaded', 'loading'):
        return False
    log.warning('Basalt still had a model without a job. It is ended now.')
    return end()


def whole(tokens):
    """A rare character takes several tokens. They are put together, so that none of them is half a character."""
    held = b''
    for token in tokens:
        held += bytes(token.get('bytes') or token['token'].encode())
        try:
            text = held.decode()
        except UnicodeDecodeError:
            continue
        held = b''
        yield {**token, 'token': text}


async def lines(content):
    """The lines of an answer, as soon as they come. The errors of its own readline() would quote them."""
    rest = b''
    async for piece in content.iter_any():
        *done, rest = (rest + piece).split(b'\n')
        for line in filter(bytes.strip, done):
            yield line


def too_long(text):
    """What an engine says of a question that has no room in its context, as {read, context} when it names the numbers. None when it says something else.

    Ollama: "request (40960 tokens) exceeds the available context size (32768 tokens)". Basalt: "prompt (40960 tokens) leaves no room to answer in the context (32768)"."""
    low = text.lower()
    if 'context' not in low or 'deadline' in low or not any(sign in low for sign in ('exceed', 'too long', 'limit', 'no room')):
        return None
    sizes = re.findall(r'\((\d+)', low)
    return dict(zip(('read', 'context'), map(int, sizes))) if len(sizes) == 2 else {}


def told(words, detail='', ended=False):
    """An error for the conversation, see noctq_ollama.why()."""
    if not isinstance(detail, dict):
        try:
            detail = json.loads(detail)
        except ValueError:
            pass
    if isinstance(detail, dict):
        detail = detail.get('error') or detail.get('message') or ''
        detail = detail.get('message') or '' if isinstance(detail, dict) else detail
    detail = str(detail).strip()
    long = too_long(detail)
    exc = RuntimeError(words if long is None else TOO_LONG)
    exc.detail, exc.ended, exc.long = detail[:300], ended, long
    return exc


def silenced(model):
    """Whether a thought of this model can be stopped after its first token. Some models always think, and their engine then knows no level without it.
    "reasoning-wrap-up": "bare" among the options says so. The other way to stop, "model", lets it write a sentence about that first."""
    return option(model, 'reasoning-wrap-up') == 'bare'


def how_much(level, model=None):
    """The level in the words of the engine."""
    return {'reasoning_effort': level} if level else {'enable_thinking': False, **({'reasoning_budget_tokens': 1} if silenced(model) else {})}


async def write(session, model, asked, *, take, think=None):
    """One more answer in a conversation. See noctq_ollama.write(): asked and what take() gets look as they do there.
    anew: what came before was only a thought, and the answer begins here.

    The caller has called ensure(). Without max_tokens an answer may be as long as the context. How long the loading took is not said,
    so it is the time until the first word, without the reading."""
    request = {'model': model, 'stream': True, **how_much(think, model), **{k: v for k, v in TALKING.items() if option(model, k.replace('_', '-')) is None}, 'messages': [{'role': m['role'], 'content': [
        *({'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + data}} for data in m['images']),
        *([{'type': 'text', 'text': m['content']}] if m['content'] else [])] if m.get('images') else m['content']} for m in asked]}
    data = (await asyncio.to_thread(json.dumps, request)).encode()  # Pictures make it large.
    begun, first, last = time.monotonic(), None, {}
    end, thought = '', None  # The last letters that came. None: no thought has ended. True: one has, and the answer comes. False: it is there.
    try:
        async with session.post(HOST + '/v1/chat/completions', data=data, headers={'Content-Type': 'application/json', **key()}) as reply:
            if reply.status != 200:
                raise told(REFUSED.get(reply.status, UNFINISHED), await reply.text(errors='replace'))
            async for line in lines(reply.content):
                if not line.startswith(b'data:'):
                    continue  # It says that it is alive.
                if line[5:].strip() == b'[DONE]':
                    break
                part = json.loads(line[5:])
                if part.get('error'):
                    raise told(UNFINISHED, part)
                for choice in part.get('choices') or ():
                    if text := (choice.get('delta') or {}).get('reasoning_content'):
                        first = first or time.monotonic() - begun
                        await take({'message': {'thinking': text}})
                    if text := (choice.get('delta') or {}).get('content'):
                        first = first or time.monotonic() - begun
                        if thought is None:
                            _, mark, after = (end + text).partition(THOUGHT)
                            end = (end + text)[-len(THOUGHT):]
                            if mark:
                                thought, text = True, after
                        if not thought:
                            await take({'message': {'content': text}})
                        elif text := text.lstrip():
                            thought = False
                            await take({'message': {'content': text}, 'anew': True})
                    if choice.get('finish_reason'):
                        last = {**part, 'ended': choice['finish_reason']}
    except (ClientError, ValueError) as exc:  # Its text can quote the answer.
        raise told(ENDED, ended=True) from exc
    if not last:
        raise told(ENDED, ended=True)
    count, read = last.get('usage') or {}, (last.get('timings') or {}).get('prompt_ms') or 0
    await take({'done': True, 'done_reason': last['ended'], 'load_duration': max(0, (first or 0) - read / 1000) * 1e9,
                'prompt_eval_count': count.get('prompt_tokens'), 'eval_count': count.get('completion_tokens')})


def messages(system, text, pictures, first):
    """first: a line that opens every question about the same pictures. Then they come before the rules of the question, and are read only once."""
    shown = [{'type': 'image_url', 'image_url': {'url': 'data:image/png;base64,' + base64.b64encode(data).decode('ascii')}} for data in pictures]
    if first and shown:
        return [{'role': 'system', 'content': first}, {'role': 'user', 'content': [*shown, {'type': 'text', 'text': f'{system}\n\n{text}'}]}]
    return [{'role': 'system', 'content': system}, {'role': 'user', 'content': [*shown, {'type': 'text', 'text': text}] if shown else text}]


async def chat(system, text, *, model, pictures=(), schema=None, tokens=600, temperature=.2, seed=None, timeout=340, keep=False, odds=False, first=None, think=None, seat=None, spoiled=None, begun=None, heard=None):
    """Return (answer, its tokens with their probabilities, finished). See noctq_ollama.chat().

    seat: a number for a row of questions about the same pictures, when others are asked at the same time. The engine keeps what it has read for every seat, so none of them pushes out the pictures of another.
    Every question still brings all of its own words and pictures. spoiled: called instead of an unload, because others may still wait for their answers.
    heard(text, thought, anew): called with every piece as it comes, see Live.heard(). Of a thought it only hears that there is one."""
    # Written word by word, so that the engine notices at once when nobody listens any more.
    much = how_much(think, model)
    request = {'model': model, 'stream': True, **much, 'max_tokens': tokens + (CLOSING if 'reasoning_budget_tokens' in much else 0), 'temperature': temperature, 'messages': messages(system, text, pictures, first)}
    if think:
        request['reasoning_budget_tokens'] = noctq_effort.ROOM  # So there is always room left for the answer.
    if seed is not None:
        request['seed'] = seed
    if schema:
        request['response_format'] = {'type': 'json_schema', 'json_schema': {'name': 'answer', 'schema': schema, 'strict': True}}
    if odds:
        request.update(logprobs=True, top_logprobs=12)
    # Without the second one the engine may take another place that is free, and read the pictures again there.
    place = {} if seat is None else {'x-session-id': f'noctq-{seat}', 'x-session-conversations': '1'}
    said, weights, ended, last, thought = [], [], None, '', None  # last, thought: as in write().
    async with ClientSession(timeout=ClientTimeout(total=timeout), read_bufsize=2 ** 20) as session:
        try:
            await ensure(session)
        except asyncio.CancelledError:  # The last question may have left the model for this one.
            if spoiled:
                spoiled()
            elif (await health(session) or {}).get('loaded'):
                await unload(session, model)
            raise
        try:
            async with session.post(HOST + '/v1/chat/completions', json=request, headers={**key(), **place}) as reply:
                if reply.status != 200:
                    raise RuntimeError(REFUSED.get(reply.status, UNFINISHED))
                async for line in reply.content:
                    if not line.startswith(b'data:') or line[5:].strip() == b'[DONE]':
                        continue
                    part = json.loads(line[5:])
                    if part.get('error'):
                        raise RuntimeError(UNFINISHED)
                    if begun and not said:
                        begun()
                    for choice in part.get('choices') or ():
                        said.append(text := (choice.get('delta') or {}).get('content') or '')
                        if heard and (choice.get('delta') or {}).get('reasoning_content'):
                            heard(thought=True)
                        if heard and text:
                            if thought is None:
                                _, mark, after = (last + text).partition(THOUGHT)
                                last = (last + text)[-len(THOUGHT):]
                                if mark:
                                    thought, text = True, after
                            if not thought:
                                heard(text)
                            elif text := text.lstrip():
                                thought = False
                                heard(text, anew=True)
                        weights += (choice.get('logprobs') or {}).get('content') or ()
                        ended = choice.get('finish_reason') or ended
                    if part.get('usage'):  # Only numbers. They tell whether the pictures were read once or again.
                        log.debug('seat %s: %s of %s tokens were read before, %s ms for the others', seat, (part['usage'].get('prompt_tokens_details') or {}).get('cached_tokens'),
                                  part['usage'].get('prompt_tokens'), (part.get('timings') or {}).get('prompt_ms'))
            if not ended:
                raise RuntimeError(BROKEN)
        except (ClientError, ValueError) as exc:  # An answer that breaks off in the middle of a line.
            raise RuntimeError(BROKEN) from exc
        finally:
            if spoiled and not ended:
                spoiled()
            elif not spoiled and not (keep and ended):
                await unload(session, model)
    before, mark, after = ''.join(said).rpartition(THOUGHT)
    if think and ended == 'length' and not (before + after).strip():
        raise noctq_effort.TooLong()
    weights, skip = [*whole(weights)], len(before + mark) if after.strip() else 0  # Now and then it thinks although it should not, and then writes all of it once more.
    while weights and skip > 0:
        skip -= len(weights.pop(0)['token'])
    return after.strip() or before.strip(), weights, ended != 'length'


if __name__ == '__main__':  # Restart-NoctQ.ps1 calls this.
    if end():
        print('Stopped Basalt')
