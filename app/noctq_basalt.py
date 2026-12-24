"""A second engine for large language models, Basalt. It keeps the whole model on a 16 GB card, so it answers much faster than Ollama.

noctq_ollama passes a question on to here when its model is one of these. The engine is started for the first question, on a port of its own.
It holds no memory of the card until then, and none after unload(). Only this machine, and nothing of a question gets into a file.
"""
import asyncio
import base64
import json
import logging
import secrets
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from aiohttp import ClientError, ClientSession, ClientTimeout

sys.path.insert(0, str(Path(__file__).resolve().parent))  # The private Python does not look there when this file is run by itself.
from noctq_config import CONFIG
from noctq_lease import process_key

HOST = CONFIG.basalt_url
MODELS = CONFIG.basalt_models  # {name: file}
HOME = CONFIG.data_dir / 'basalt'
CONTEXT = 32768
LEFT = 330  # Seconds until the engine gives the card back by itself, when the program that kept the model is gone.
GOING = 8  # Seconds to let go of the card. After that the engine is ended.
NO_ENGINE = 'Basalt 沒有啟動。可到設定把助手改成別的模型。'
UNFINISHED = 'Basalt 沒有完成這次回覆，請再試一次。'
TAKEN = f'連接埠 {CONFIG.basalt_port} 上已經有別的 Basalt。請關掉它，或在設定檔換一個 basalt_url。'
REFUSED = {401: TAKEN, 404: 'Basalt 裡沒有這個模型。請到設定改選別的模型。',
           503: 'Basalt 沒有載入模型。可能是顯存或記憶體不夠，請關掉不用的程式再試一次。'}
log = logging.getLogger('noctq-board.basalt')


def key():
    """The engine remembers the last questions until it ends, and shows them to everybody who asks. With a key only we can ask. Every start has a new one."""
    return {'Authorization': 'Bearer ' + (HOME / 'key').read_text('utf-8')}


def settings():
    """lazy: the engine starts without a model, and loads the one that is asked for."""
    entry = {'gpu': '0', 'kv': 'int8', 'max-context': CONTEXT, 'max-running': 1, 'ple-io': 'direct', 'vision': 'dynamic', 'ram-reserve-mib': 4096, 'idle-unload': LEFT,
             'fit-max-tokens': True, **CONFIG.basalt_options}
    return {'version': 2, 'models': [{'model': str(path), 'alias': name, **entry} for name, path in MODELS.items()],
            'server': {'host': '127.0.0.1', 'port': CONFIG.basalt_port, 'lazy': True, 'totals-file': 'none'}}


async def health(session, seconds=2):
    try:
        async with session.get(HOST + '/health', timeout=ClientTimeout(total=seconds)) as reply:
            state = await reply.json()
            return state if isinstance(state, dict) and state.get('status') == 'ok' else None
    except (ClientError, asyncio.TimeoutError, ValueError):
        return None


async def ensure(session):
    wanted, file = json.dumps(settings(), ensure_ascii=False, indent=1), HOME / 'config.json'
    if await health(session):
        if not ours():
            raise RuntimeError(TAKEN)  # Neither the question nor the key is for that one.
        if file.read_text('utf-8') == wanted:
            return
        await asyncio.to_thread(end)  # It began with other settings.
    if not CONFIG.basalt_exe or not CONFIG.basalt_exe.is_file():
        raise RuntimeError(NO_ENGINE)
    HOME.mkdir(parents=True, exist_ok=True)
    (HOME / 'key').write_text(secrets.token_urlsafe(24), 'utf-8')
    file.write_text(wanted, 'utf-8')
    made = subprocess.Popen([str(CONFIG.basalt_exe), 'serve', '--config', str(file), '--api-key-file', str(HOME / 'key')], cwd=HOME, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    (HOME / 'running.json').write_text(json.dumps([made.pid, process_key(made.pid)]), 'utf-8')
    for _ in range(80):
        await asyncio.sleep(.5)
        if await health(session):
            return
        if made.poll() is not None:
            break
    raise RuntimeError(NO_ENGINE)


def ours():
    """The process number of the engine that a workbench of this folder started, while it runs."""
    try:
        pid, key = json.loads((HOME / 'running.json').read_text('utf-8'))
        return pid if key and process_key(pid) == key else None
    except (OSError, ValueError, TypeError):
        return None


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
    return not ours()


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
        if state is None and not await health(session):
            return  # It does not run.
        if state not in (None, 'busy'):
            break  # It cannot.
        await asyncio.sleep(.3)
    if ours():
        log.warning('Basalt did not unload its model. %s', 'It was ended.' if await asyncio.to_thread(end) else 'It still runs.')


def clear():
    """Unload what a program of ours left behind when it was ended in the middle. True when there was something."""
    def call(path, body=None, seconds: float = GOING):
        request = urllib.request.Request(HOST + path, data=None if body is None else json.dumps(body).encode(), headers={'Content-Type': 'application/json', **key()})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=seconds) as reply:
            return json.load(reply)
    if not ours():
        return False
    try:
        if not call('/health', seconds=2).get('loaded'):
            return False
        log.warning('Basalt still had a model without a job. It is unloaded now.')
        for model in MODELS:
            call('/v1/unload', {'model': model})
        return True
    except (OSError, ValueError, AttributeError):
        return False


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


def messages(system, text, pictures, first):
    """first: a line that opens every question about the same pictures. Then they come before the rules of the question, and are read only once."""
    shown = [{'type': 'image_url', 'image_url': {'url': 'data:image/png;base64,' + base64.b64encode(data).decode('ascii')}} for data in pictures]
    if first and shown:
        return [{'role': 'system', 'content': first}, {'role': 'user', 'content': [*shown, {'type': 'text', 'text': f'{system}\n\n{text}'}]}]
    return [{'role': 'system', 'content': system}, {'role': 'user', 'content': [*shown, {'type': 'text', 'text': text}] if shown else text}]


async def chat(system, text, *, model, pictures=(), schema=None, tokens=600, temperature=.2, seed=None, timeout=340, keep=False, odds=False, first=None):
    """Return (answer, its tokens with their probabilities, finished). See noctq_ollama.chat()."""
    # Written word by word, so that the engine notices at once when nobody listens any more.
    request = {'model': model, 'stream': True, 'enable_thinking': False, 'max_tokens': tokens, 'temperature': temperature, 'messages': messages(system, text, pictures, first)}
    if seed is not None:
        request['seed'] = seed
    if schema:
        request['response_format'] = {'type': 'json_schema', 'json_schema': {'name': 'answer', 'schema': schema, 'strict': True}}
    if odds:
        request.update(logprobs=True, top_logprobs=12)
    said, weights, ended = [], [], None
    async with ClientSession(timeout=ClientTimeout(total=timeout), read_bufsize=2 ** 20) as session:
        await ensure(session)
        try:
            async with session.post(HOST + '/v1/chat/completions', json=request, headers=key()) as reply:
                if reply.status != 200:
                    raise RuntimeError(REFUSED.get(reply.status, UNFINISHED))
                async for line in reply.content:
                    if not line.startswith(b'data:') or line[5:].strip() == b'[DONE]':
                        continue
                    part = json.loads(line[5:])
                    if part.get('error'):
                        raise RuntimeError(UNFINISHED)
                    for choice in part.get('choices') or ():
                        said.append((choice.get('delta') or {}).get('content') or '')
                        weights += (choice.get('logprobs') or {}).get('content') or ()
                        ended = choice.get('finish_reason') or ended
            if not ended:
                raise RuntimeError('和 Basalt 的連線中斷，請再試一次。')
        except (ClientError, ValueError) as exc:  # An answer that breaks off in the middle of a line.
            raise RuntimeError('和 Basalt 的連線中斷，請再試一次。') from exc
        finally:
            if not (keep and ended):
                await unload(session, model)
    return ''.join(said).strip(), [*whole(weights)], ended != 'length'


if __name__ == '__main__':  # Restart-NoctQ.ps1 calls this.
    if end():
        print('Stopped Basalt')
