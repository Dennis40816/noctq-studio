"""An optional second language model in the user's own Ollama. Only this machine, never a cloud model.

The models of the other engine are reached through here too, see noctq_basalt. Nobody else has to know which engine a model needs."""
import asyncio
import base64
import json
import logging
import math
import os
import subprocess
import time
import urllib.request

from aiohttp import ClientError, ClientSession, ClientTimeout

import noctq_basalt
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
        raise Away('Ollama 沒有啟動。可到設定把助手改回內建模型。')
    command, env = serve_command()
    subprocess.Popen(command, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    for _ in range(40):
        await asyncio.sleep(.5)
        if await healthy(session):
            return
    raise Away('Ollama 啟動逾時。可到設定把助手改回內建模型。')


async def _unload(session, model=MODEL):
    """Ask for the memory back and wait until the model is gone, so ComfyUI finds room."""
    short = ClientTimeout(total=4)
    try:
        async with session.post(HOST + '/api/generate', json={'model': model, 'keep_alive': 0}, timeout=short) as reply:
            await reply.read()
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            async with session.get(HOST + '/api/ps', timeout=short) as reply:
                loaded = (await reply.json()).get('models', [])
            if not any(model in (item.get('name'), item.get('model')) for item in loaded):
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


def _call(path, body=None, seconds=4):
    request = urllib.request.Request(HOST + path, data=None if body is None else json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=seconds) as reply:
        return json.load(reply)


def _loaded():
    return [m['name'] for m in _call('/api/ps', seconds=.5)['models']]  # A closed port says nothing for two seconds.


def there(model):
    """Whether whoever had the card before left exactly this model on it. The caller holds the card, so nobody else can take it away."""
    if model in noctq_basalt.MODELS:
        return noctq_basalt.there(model)
    try:
        return bool({model, model + ':latest'} & {*_loaded()})
    except (OSError, ValueError, KeyError, TypeError):
        return False


def clear():
    """Unload what a program of ours left behind when it was ended in the middle. True when there was something.

    The caller holds the card, so no program that waits in line uses these models. In an Ollama that others share, only our own models go."""
    other = noctq_basalt.clear()
    try:
        left = [name for name in _loaded() if OWN or name in (MODEL, *MODELS.values())]
        for name in left:
            log.warning('%s was still loaded without a job. It is unloaded now.', name)
            _call('/api/generate', {'model': name, 'keep_alive': 0})
        return bool(left) or other
    except (OSError, ValueError, KeyError, TypeError):
        return other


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


async def chat(system, text, *, model=MODEL, pictures=(), schema=None, tokens=600, context=8192, temperature=.2, seed=None, timeout=PATIENCE, keep=False, odds=None, first=None):
    """Return (answer, finished). The caller holds the graphics card and gets it back empty.

    With keep the model stays for the next question, and the caller has to call unload().
    odds: two words, such as ('錯', '對'). The answer has a number for each of them, see weighed(). A server that cannot count leaves the words.
    first: a line that opens every question about the same pictures. Then they come before the rules of the question, and Ollama reads them only once."""
    if model in noctq_basalt.MODELS:
        answer, weights, complete = await noctq_basalt.chat(system, text, model=model, pictures=pictures, schema=schema, tokens=tokens, temperature=temperature, seed=seed,
                                                            timeout=timeout, keep=keep, odds=bool(odds), first=first)
        return weighed(weights, *odds).strip() if odds and weights else answer, complete
    request = {'model': model, 'stream': False, 'think': False, 'keep_alive': KEPT if keep else 0,
               'options': {'num_ctx': context, 'num_predict': tokens, 'temperature': temperature, **({} if seed is None else {'seed': seed})},
               'messages': [{'role': 'system', 'content': first}, {'role': 'user', 'content': ''}, {'role': 'user', 'content': f'{system}\n\n{text}'}] if first and pictures else [{'role': 'system', 'content': system}, {'role': 'user', 'content': text}]}
    if schema:
        request['format'] = schema
    if odds:
        request.update(logprobs=True, top_logprobs=12)
    if pictures:
        request['messages'][1]['images'] = [base64.b64encode(data).decode('ascii') for data in pictures]
    async with ClientSession(timeout=ClientTimeout(total=timeout)) as session:
        await ensure(session)
        body = None
        try:
            async with session.post(HOST + '/api/show', json={'model': model}) as reply:
                if reply.status == 404:
                    raise RuntimeError(f'Ollama 裡沒有模型 {model}。請先下載，或到設定把助手改回內建模型。')
                able = (await reply.json()).get('capabilities', []) if reply.status == 200 else []
            if pictures and 'vision' not in able:
                raise RuntimeError(f'{model} 不能看圖。請換一個能看圖的模型，或改回內建模型。')
            async with session.post(HOST + '/api/chat', json=request) as reply:
                if reply.status != 200:
                    raise RuntimeError('Ollama 沒有完成這次回覆，請再試一次。')
                body = await reply.json()
        except ClientError as exc:
            raise RuntimeError('和 Ollama 的連線中斷，請再試一次。') from exc
        finally:
            if not (keep and body):
                await _unload(session, model)
    answer = (body.get('message') or {}).get('content') if isinstance(body, dict) else None
    if odds and body.get('logprobs'):
        answer = weighed(body['logprobs'], *odds)
    return (answer.strip() if isinstance(answer, str) else ''), body.get('done_reason') != 'length'
