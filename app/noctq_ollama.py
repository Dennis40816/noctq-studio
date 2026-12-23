"""An optional second language model in the user's own Ollama. Only this machine, never a cloud model."""
import asyncio
import base64
import logging
import os
import subprocess
import time

from aiohttp import ClientError, ClientSession, ClientTimeout

from noctq_config import CONFIG

HOST = CONFIG.ollama_url
MODEL = CONFIG.vision_model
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
               OLLAMA_MAX_LOADED_MODELS='1', OLLAMA_NUM_PARALLEL='1')
    if CONFIG.ollama_models:
        env['OLLAMA_MODELS'] = str(CONFIG.ollama_models)
    return [str(CONFIG.ollama_exe), 'serve'], env


async def ensure(session):
    if await healthy(session):
        return
    if not CONFIG.ollama_autostart or not CONFIG.ollama_exe or not CONFIG.ollama_exe.is_file():
        raise RuntimeError('Ollama 沒有啟動。可到設定把助手改回內建模型。')
    command, env = serve_command()
    subprocess.Popen(command, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    for _ in range(40):
        await asyncio.sleep(.5)
        if await healthy(session):
            return
    raise RuntimeError('Ollama 啟動逾時。可到設定把助手改回內建模型。')


async def _unload(session):
    """Ask for the memory back and wait until the model is gone, so ComfyUI finds room."""
    short = ClientTimeout(total=4)
    try:
        async with session.post(HOST + '/api/generate', json={'model': MODEL, 'keep_alive': 0}, timeout=short) as reply:
            await reply.read()
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            async with session.get(HOST + '/api/ps', timeout=short) as reply:
                loaded = (await reply.json()).get('models', [])
            if not any(MODEL in (item.get('name'), item.get('model')) for item in loaded):
                return
            await asyncio.sleep(.25)
        log.warning('%s is still loaded after the unload request', MODEL)
    except (ClientError, asyncio.TimeoutError, ValueError):
        log.warning('Could not confirm that %s was unloaded', MODEL)


async def chat(system, text, *, pictures=(), schema=None, tokens=600, context=8192, temperature=.2, timeout=140):
    """Return (answer, finished). The caller holds the graphics card and gets it back empty."""
    request = {'model': MODEL, 'stream': False, 'think': False, 'keep_alive': 0,
               'options': {'num_ctx': context, 'num_predict': tokens, 'temperature': temperature},
               'messages': [{'role': 'system', 'content': system}, {'role': 'user', 'content': text}]}
    if schema:
        request['format'] = schema
    if pictures:
        request['messages'][1]['images'] = [base64.b64encode(data).decode('ascii') for data in pictures]
    async with ClientSession(timeout=ClientTimeout(total=timeout)) as session:
        await ensure(session)
        try:
            async with session.post(HOST + '/api/show', json={'model': MODEL}) as reply:
                if reply.status == 404:
                    raise RuntimeError(f'Ollama 裡沒有模型 {MODEL}。請先下載，或到設定把助手改回內建模型。')
                able = (await reply.json()).get('capabilities', []) if reply.status == 200 else []
            if pictures and 'vision' not in able:
                raise RuntimeError(f'{MODEL} 不能看圖。請換一個能看圖的模型，或改回內建模型。')
            async with session.post(HOST + '/api/chat', json=request) as reply:
                if reply.status != 200:
                    raise RuntimeError('Ollama 沒有完成這次回覆，請再試一次。')
                body = await reply.json()
        except ClientError as exc:
            raise RuntimeError('和 Ollama 的連線中斷，請再試一次。') from exc
        finally:
            await _unload(session)
    answer = (body.get('message') or {}).get('content') if isinstance(body, dict) else None
    return (answer.strip() if isinstance(answer, str) else ''), body.get('done_reason') != 'length'
