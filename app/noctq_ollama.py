"""An optional second language model in the user's own Ollama. Only this machine, never a cloud model.

The models of the other engine are reached through here too, see noctq_basalt. Nobody else has to know which engine a model needs."""
import asyncio
import base64
import contextlib
import json
import logging
import math
import os
import re
import subprocess
import time
import urllib.request

from aiohttp import ClientConnectorError, ClientError, ClientSession, ClientTimeout

import noctq_basalt
import noctq_effort
from noctq_basalt import Away
from noctq_config import CONFIG

HOST = CONFIG.ollama_url
MODEL = CONFIG.vision_model
MODELS = CONFIG.large  # Every model that the person can choose, by the name of the helper.
OWN = CONFIG.ollama_port != 11434  # That is where Ollama's own app listens, which other programs use too.
PATIENCE = 340  # Seconds for one answer. The first one loads a model that is larger than the card, which alone took two minutes.
KEPT = max(120, CONFIG.keep_model_seconds + 60)  # Seconds until Ollama gives a kept model back by itself, when the program that kept it is gone. So it has to be longer than anybody keeps one.
log = logging.getLogger('noctq-board.ollama')


async def healthy(session):
    try:
        async with session.get(HOST + '/api/version', timeout=ClientTimeout(total=2)) as reply:
            return reply.status == 200 and bool((await reply.json()).get('version'))
    except (ClientError, asyncio.TimeoutError, ValueError):
        return False


def serve_command():
    """Start only our own Ollama port, with cloud features off. Never touch another server."""
    env = dict(os.environ, OLLAMA_HOST=f'127.0.0.1:{CONFIG.ollama_port}', OLLAMA_NO_CLOUD='1',
               OLLAMA_MAX_LOADED_MODELS='1', OLLAMA_NUM_PARALLEL='1', OLLAMA_NOPRUNE='1')  # The folder may be shared with another server.
    if CONFIG.ollama_models:
        env['OLLAMA_MODELS'] = str(CONFIG.ollama_models)
    return [str(CONFIG.ollama_exe), 'serve'], env


async def ensure(session):
    if await healthy(session):
        return
    if not CONFIG.ollama_autostart or not CONFIG.ollama_exe or not CONFIG.ollama_exe.is_file():
        raise Away('Ollama 沒有啟動。可到「設定」的「模型」改選 Qwen3-VL 8B · ComfyUI。')
    command, env = serve_command()
    subprocess.Popen(command, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    for _ in range(40):
        await asyncio.sleep(.5)
        if await healthy(session):
            return
    raise Away('Ollama 啟動逾時。可到「設定」的「模型」改選 Qwen3-VL 8B · ComfyUI。')


async def _loaded(session, host):
    async with session.get(host + '/api/ps', timeout=ClientTimeout(total=4)) as reply:
        return (await reply.json()).get('models') or []


async def _unload(session, model=MODEL, host=None):
    """Ask for the memory back and wait until the model is gone, so ComfyUI finds room."""
    host = host or HOST
    try:
        async with session.post(host + '/api/generate', json={'model': model, 'keep_alive': 0}, timeout=ClientTimeout(total=4)) as reply:
            await reply.read()
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            if not any(model in (item.get('name'), item.get('model')) for item in await _loaded(session, host)):
                return
            await asyncio.sleep(.25)
        log.warning('%s is still loaded after the unload request', model)
    except (ClientError, asyncio.TimeoutError, ValueError):
        log.warning('Could not confirm that %s was unloaded', model)


def unload(model=MODEL):
    """For a caller that kept the model."""
    async def work():
        async with ClientSession() as session:
            await (noctq_basalt.unload if model in noctq_basalt.MODELS else _unload)(session, model)
    asyncio.run(work())


async def leave(host):
    """Ask an Ollama that is not ours to give the card back. True when nothing is loaded there any more. It finishes a running answer first."""
    async with ClientSession() as session:
        try:
            await asyncio.gather(*(_unload(session, item['name'], host) for item in await _loaded(session, host)))
            return not await _loaded(session, host)
        except ClientConnectorError:
            return True  # It was closed in the meantime.
        except (ClientError, asyncio.TimeoutError, ValueError, KeyError, TypeError, AttributeError):
            return False


def _call(path, body=None, seconds=4):
    request = urllib.request.Request(HOST + path, data=None if body is None else json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=seconds) as reply:
        return json.load(reply)


def _names():
    return [m['name'] for m in _call('/api/ps', seconds=.5)['models']]  # A closed port says nothing for two seconds.


def there(model):
    """Whether whoever had the card before left exactly this model on it. The caller holds the card, so nobody else can take it away."""
    if model in noctq_basalt.MODELS:
        return noctq_basalt.there(model)
    try:
        return bool({model, model + ':latest'} & {*_names()})
    except (OSError, ValueError, KeyError, TypeError):
        return False


def clear():
    """Unload what a program of ours left behind when it was ended in the middle. True when there was something.

    The caller holds the card, so no program that waits in line uses these models. In an Ollama that others share, only our own models go."""
    other = noctq_basalt.clear()
    try:
        left = [name for name in _names() if OWN or name in (MODEL, *MODELS.values())]
        for name in left:
            log.warning('%s was still loaded without a job. It is unloaded now.', name)
            _call('/api/generate', {'model': name, 'keep_alive': 0})
        return bool(left) or other
    except (OSError, ValueError, KeyError, TypeError):
        return other


def behind(tokens, answer):
    """The tokens of the answer alone. Those of a thought stand before them."""
    left, found = len(answer), []
    for token in reversed(tokens):
        if left <= 0:
            break
        found.append(token)
        left -= len(token['token'])
    return found[::-1]


def weighed(tokens, no, yes):
    """The answer with a number in place of every no and yes: how likely no was, from 0.00 to 1.00."""
    said = ''
    for token in tokens:
        text = token['token']
        if word := next((w for w in (no, yes) if w in text), None):
            share = {w: sum(math.exp(o['logprob']) for o in token.get('top_logprobs') or [token] if w in o['token']) for w in (no, yes)}
            text = text.replace(word, f'{share[no] / sum(share.values()):.2f}')
        said += text
    return said


async def about(session, model):
    """(what the model can do, the context length that its model file names or None)"""
    if model in noctq_basalt.MODELS:
        return ['completion', 'vision'], noctq_basalt.context(model)
    async with session.post(HOST + '/api/show', json={'model': model}) as reply:
        if reply.status == 404:
            raise RuntimeError(f'Ollama 裡沒有模型 {model}。請先下載，或到「設定」的「模型」改選 Qwen3-VL 8B · ComfyUI。')
        told = await reply.json() if reply.status == 200 else {}
    if told:
        await asyncio.to_thread(noctq_effort.keep_shown, model, told)
    size = re.search(r'^num_ctx\s+(\d+)', told.get('parameters') or '', re.M)
    return told.get('capabilities') or [], int(size[1]) if size else None


async def learn(session, model):
    """Ask the engine which levels of thinking this model has, see noctq_effort. It starts when it is closed, and loads nothing."""
    if model in noctq_basalt.MODELS:
        await noctq_basalt.ensure(session)
    else:
        await ensure(session)
        await about(session, model)


def why(text):
    """What went wrong, as an error with words for the page. detail: what Ollama itself said. It can quote the question, so it goes to the page that asked and into no log.
    ended: its program for the model came to an end, so another try can help. long: the question has no room, see noctq_basalt.too_long()."""
    if isinstance(text, dict):
        text = text.get('error')
    with contextlib.suppress(ValueError, TypeError, AttributeError):
        text = json.loads(text).get('error') or text
    text = str(text or '').strip()
    low, ended, long = text.lower(), False, noctq_basalt.too_long(text)
    if long is not None:
        said = noctq_basalt.TOO_LONG
    elif sizes := re.search(r'system memory \(([\d.]+ \w+)\).*?\(([\d.]+ \w+)\)', text):
        said = f'電腦的記憶體不夠載入這個模型，要 {sizes[1]}，只剩 {sizes[2]}。請關掉不用的大程式再試一次。'
    elif 'memory' in low:
        said = '記憶體不夠載入這個模型，請關掉不用的大程式再試一次。'
    elif 'terminated' in low or 'exit status' in low or 'runner' in low:
        said, ended = 'Ollama 的模型程式中途結束了，多半是記憶體不夠。請關掉不用的大程式再試一次。', True
    elif 'timed out' in low or 'timeout' in low:
        said, ended = 'Ollama 載入模型太久，所以放棄了。請再問一次。', True
    else:
        said = 'Ollama 沒有完成這次回答。'
    exc = RuntimeError(said)
    exc.detail, exc.ended, exc.long = text[:300], ended, long
    return exc


def how_much(level):
    """The level in the words of Ollama. A model that always thinks takes False as its least."""
    return True if level == 'on' else level or False


async def write(session, model, messages, *, context, stay, take, think=None):
    """Ask, and give every line of the answer to take() as soon as it comes. The caller holds the graphics card.

    stay: seconds until Ollama gives the model back by itself. think: a level from noctq_effort.usable().
    truncate, shift: without these two Ollama leaves out the oldest words of a long conversation and tells nobody. Now it says that there is no room, and the page chooses what stays, see room.js."""
    if model in noctq_basalt.MODELS:
        return await noctq_basalt.write(session, model, messages, take=take, think=think)
    request = {'model': model, 'messages': messages, 'stream': True, 'think': how_much(think), 'keep_alive': stay, 'truncate': False, 'shift': False, 'options': {'num_ctx': context}}
    data = (await asyncio.to_thread(json.dumps, request)).encode()  # Pictures make it large.
    async with session.post(HOST + '/api/chat', data=data, headers={'Content-Type': 'application/json'}) as reply:
        if reply.status != 200:
            raise why(await reply.text(errors='replace'))
        async for line in noctq_basalt.lines(reply.content):
            try:
                part = json.loads(line)
            except ValueError:
                part = None
            if not isinstance(part, dict) or part.get('error'):
                raise why(part)
            await take(part)
            if part.get('done'):
                return
    raise why(None)


async def _joined(reply, begun, heard=None):
    """An answer that comes word by word, as if it had come in one piece."""
    said, part = [], None
    async for line in noctq_basalt.lines(reply.content):
        part = json.loads(line)
        if part.get('error'):
            raise RuntimeError('Ollama 沒有完成這次回覆，請再試一次。')
        if not said:
            begun()
        said.append(text := (part.get('message') or {}).get('content') or '')
        if heard and (text or (part.get('message') or {}).get('thinking')):
            heard(text, thought=not text)
    if not part or not part.get('done'):
        raise RuntimeError('和 Ollama 的連線中斷，請再試一次。')
    return {**part, 'message': {'content': ''.join(said)}}


async def chat(system, text, *, model=MODEL, pictures=(), schema=None, tokens=600, context=8192, temperature=.2, seed=None, timeout=PATIENCE, keep=False, odds=None, first=None, think=None, seat=None, spoiled=None, begun=None, heard=None):
    """Return (answer, finished). The caller holds the graphics card and gets it back empty.

    With keep the model stays for the next question, and the caller has to call unload(). After an error it is gone already, except after noctq_effort.TooLong.
    odds: two words, such as ('錯', '對'). The answer has a number for each of them, see weighed(). A server that cannot count leaves the words.
    first: a line that opens every question about the same pictures. Then they come before the rules of the question, and Ollama reads them only once.
    think: a level from noctq_effort.usable(). The thought gets tokens and seconds of its own. The caller makes the context large enough for it.
    seat, spoiled: only for Basalt, which can answer several questions at the same time. See noctq_basalt.chat().
    begun: called with the first word, so from then on the model is loaded. The answer then comes word by word.
    heard: called with every piece of such an answer, see Live.heard() in noctq_live.py."""
    if think:
        tokens, timeout = tokens + noctq_effort.ROOM, timeout + noctq_effort.TIME
    if model in noctq_basalt.MODELS:
        answer, weights, complete = await noctq_basalt.chat(system, text, model=model, pictures=pictures, schema=schema, tokens=tokens, temperature=temperature, seed=seed,
                                                            timeout=timeout, keep=keep, odds=bool(odds), first=first, think=think, seat=seat, spoiled=spoiled, begun=begun, heard=heard)
        return weighed(weights, *odds).strip() if odds and weights else answer, complete
    request = {'model': model, 'stream': bool(begun), 'think': how_much(think), 'keep_alive': KEPT if keep else 0,
               'options': {'num_ctx': context, 'num_predict': tokens, 'temperature': temperature, **({} if seed is None else {'seed': seed})},
               'messages': [{'role': 'system', 'content': first}, {'role': 'user', 'content': ''}, {'role': 'user', 'content': f'{system}\n\n{text}'}] if first and pictures else [{'role': 'system', 'content': system}, {'role': 'user', 'content': text}]}
    if schema:
        request['format'] = schema
    if odds:
        request.update(logprobs=True, top_logprobs=12)
    if pictures:
        request['messages'][1]['images'] = [base64.b64encode(data).decode('ascii') for data in pictures]
    async with ClientSession(timeout=ClientTimeout(total=timeout)) as session:
        try:
            await ensure(session)
        except asyncio.CancelledError:  # The last question may have left the model for this one.
            if await healthy(session):
                await _unload(session, model)
            raise
        body = None
        try:
            able, _ = await about(session, model)
            if pictures and 'vision' not in able:
                raise RuntimeError(f'{model} 不能看圖。請換一個能看圖的模型，或改回 Qwen3-VL 8B · ComfyUI。')
            async with session.post(HOST + '/api/chat', json=request) as reply:
                if reply.status != 200:
                    raise RuntimeError('Ollama 沒有完成這次回覆，請再試一次。')
                body = await _joined(reply, begun, heard) if begun else await reply.json()
        except ClientError as exc:
            raise RuntimeError('和 Ollama 的連線中斷，請再試一次。') from exc
        finally:
            if not (keep and body):
                await _unload(session, model)
    answer = (body.get('message') or {}).get('content') if isinstance(body, dict) else None
    whole = body.get('done_reason') != 'length'
    if think and not whole and not (answer or '').strip():
        raise noctq_effort.TooLong()
    if odds and body.get('logprobs'):
        answer = weighed(behind(body['logprobs'], answer or '') if think else body['logprobs'], *odds)
    return (answer.strip() if isinstance(answer, str) else ''), whole
