"""A tiny stand-in for Basalt, started like the real one: python fake_basalt.py serve --config FILE --api-key-file FILE

POST /control accepts {"answer", "thought", "delay", "pace", "fail", "why", "stuck", "starting", "loading", "slow", "slots", "proof", "texts"} and returns what the workbench asked for last.
slots: so many questions at the same time find room, although the settings ask for more.
proof: what it answers when it shall compare a description with the request, or a list of such answers, one after the other. Such a question is not in asked and chats, which are about the texts. texts: the last questions without a picture, the oldest first.
fail: the status of an error, and why its words. pace: seconds between two letters. Without it an answer comes line by line. thought: what a model that shall think writes before its answer.
"""
import asyncio
import json
import math
import re
import sys
import time
from pathlib import Path

from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parent))
import scenes  # noqa: E402

config = json.loads(open(sys.argv[3], encoding='utf-8').read())
known = [entry['alias'] for entry in config['models']]
said = {entry['alias']: {**config['engine'], **entry} for entry in config['models']}  # What an entry says wins.
OWN = {'spec', 'kv', 'max-context', 'max-running', 'vram-reserve-mib', 'reasoning-wrap-up'}
# The real one does not start with a setting that it does not know, or with one of these beside a model that lacks it.
assert set(config) <= {'version', 'models', 'engine', 'server'} and all(set(entry) - OWN == {'model', 'alias'} for entry in config['models'])
assert set(config['server']) <= {'host', 'port', 'lazy', 'totals-file'}
assert set(config['engine']) <= {'gpu', 'kv', 'max-context', 'max-running', 'vision', 'vision-cache-mib', 'vram-reserve-mib', 'ram-reserve-mib', 'idle-unload', 'fit-max-tokens'}
EFFORTS = 'xhigh', 'high', 'low', 'none'  # What Qwen4-35B-A3B has.
ALWAYS = 'Muse'  # A model with such a name always thinks, so it has no level "none".
efforts = lambda name: ('xhigh', 'high', 'medium', 'low') if name.startswith(ALWAYS) else EFFORTS
state = {'answer': '人物：一位少年，站著', 'thought': '', 'delay': 0, 'pace': 0, 'fail': 0, 'why': 'D:/a/private/path does not fit', 'stuck': False, 'starting': False, 'loading': False, 'slow': 0, 'loaded': None, 'busy': 0, 'asked': None, 'unloads': 0, 'loads': 0, 'chats': 0, 'config': config, 'proof': '{"problems": []}', 'texts': [],
         'most': 0, 'seats': [], 'loaded_at': []}  # most: questions that were there at the same time. seats: [(who asked, whether that one keeps its place)]


def tokens(text):
    """Like the real one: a rare character comes in two parts, and every token tells what else it could have been."""
    for char in text:
        data = char.encode()
        parts = [data[:2], data[2:]] if char == '蹙' else [data]
        for part in parts:
            said = part.decode(errors='replace')
            other = {'對': '錯', '錯': '對'}.get(char)
            yield {'token': said, 'bytes': [*part], 'logprob': math.log(.9) if other else 0.0,
                   'top_logprobs': [{'token': said, 'logprob': math.log(.9) if other else 0.0}, *([{'token': other, 'logprob': math.log(.1)}] if other else [])]}


@web.middleware
async def locked(request, handler):
    """Only the state is open to everybody, and /control, which is no part of the real one."""
    wanted = 'Bearer ' + open(sys.argv[5], encoding='utf-8').read()
    if request.path not in ('/health', '/control') and request.headers.get('Authorization') != wanted:
        return web.json_response({'error': {}}, status=401)
    return await handler(request)


async def health(request):
    await asyncio.sleep(state['slow'])
    if state['starting']:
        return web.json_response({'status': 'starting'}, status=503)
    return web.json_response({'status': 'ok', 'loaded': bool(state['loaded']), 'loading': state['loading'], 'model': state['loaded'] or known[0]})


async def status(request):
    slots = said[state['loaded']].get('max-running', 1) if state['loaded'] else 1
    return web.json_response({'service': 'basalt', 'loaded': bool(state['loaded']), 'concurrency': {'serving': min(slots, state.get('slots') or slots), 'requested': slots}})


async def models(request):
    return web.json_response({'object': 'list', 'data': [{'id': name, 'reasoning': {'supported_efforts': efforts(name), 'default_effort': 'high'}} for name in known]})


async def chat(request):
    body = await request.json()
    if body['model'] not in known:
        return web.json_response({'error': {'message': 'model not found'}}, status=404)
    if body.get('reasoning_effort') not in (None, *efforts(body['model'])):
        return web.json_response({'error': {'message': 'unknown reasoning effort'}}, status=400)
    if state['fail']:
        return web.json_response({'error': {'message': state['why']}}, status=state['fail'])
    if state['loaded'] != body['model']:
        state['loaded_at'].append(time.time())
    compares = 'Compare the two before anything is drawn' in str(body.get('messages'))
    if not compares:
        state.update(asked=body, chats=state['chats'] + 1)
    state.update(loads=state['loads'] + (state['loaded'] != body['model']), loaded=body['model'], busy=state['busy'] + 1)
    state.update(most=max(state['most'], state['busy']), seats=[*state['seats'], (request.headers.get('x-session-id'), request.headers.get('x-session-conversations'))])
    try:
        asked = str(body.get('messages'))
        answer = '\n'.join(f'{n}｜對' for n in range(1, 1 + len(re.findall(r'\d+\. ', asked)))) if 'You compare a description' in asked or '你要比對描述和圖片' in asked else scenes.told(state['answer'], asked)
        if len(asked) < 60000:  # Not one with a picture.
            state['texts'] = [*state['texts'], body][-20:]
        if compares:
            answer = state['proof'] if isinstance(state['proof'], str) else state['proof'].pop(0)
        if not body.get('stream'):
            await asyncio.sleep(state['delay'])
            return web.json_response({'choices': [{'message': {'content': answer}, 'finish_reason': 'stop'}]})
        reply = web.StreamResponse(headers={'Content-Type': 'text/event-stream'})
        await reply.prepare(request)

        async def send(delta, ended=None, weights=(), **more):
            part = {'index': 0, 'delta': delta, 'finish_reason': ended, **({'logprobs': {'content': [*weights]}} if weights and body.get('logprobs') else {})}
            await reply.write(f'data: {json.dumps({"choices": [part], **more})}\n\n'.encode())
        await send({'role': 'assistant'})
        until = asyncio.get_running_loop().time() + state['delay']
        while asyncio.get_running_loop().time() < until:  # It says that it is alive, and so it notices when nobody listens.
            await send({})
            await asyncio.sleep(.1)
        thought, room = state['thought'] if 'reasoning_effort' in body and body.get('enable_thinking') is not False else '', body.get('max_tokens', 9999)
        if body['model'].startswith(ALWAYS):  # It counts the thought and the answer together, and what has no room is not written.
            budget = body.get('reasoning_budget_tokens') or 9999
            thought = state['thought'][:budget] + ('' if len(state['thought']) <= budget or said[body['model']].get('reasoning-wrap-up') == 'bare' else 'I should answer now.')
            thought = thought[:room]
            answer = answer[:room - len(thought)]
        for letter in thought:
            await send({'reasoning_content': letter})
            await asyncio.sleep(state['pace'])
        for line in answer if state['pace'] else answer.splitlines(keepends=True):
            await send({'content': line}, weights=tokens(line))
            await asyncio.sleep(state['pace'])
        await send({}, ended='length' if len(thought + answer) > body.get('max_tokens', 9999) else 'stop', timings={'prompt_ms': 100.0},
                   usage={'prompt_tokens': 3000, 'completion_tokens': len(thought + answer), 'total_tokens': 3000 + len(thought + answer)})
        await reply.write(b'data: [DONE]\n\n')
        return reply
    finally:
        state['busy'] -= 1


async def unload(request):
    if request.content_type != 'application/json':
        return web.json_response({'error': {}}, status=415)
    name = (await request.json()).get('model')
    if state['busy'] or state['stuck']:
        return web.json_response({'status': 'busy'}, status=409)
    if state['loaded'] != name:
        return web.json_response({'status': 'not loaded'})
    state.update(loaded=None, unloads=state['unloads'] + 1)
    return web.json_response({'status': 'unloaded'})


async def control(request):
    state.update(await request.json())
    return web.json_response(state)


if __name__ == '__main__':
    app = web.Application(client_max_size=64 * 1024 ** 2, middlewares=[locked])
    app.add_routes([web.get('/health', health), web.get('/v1/status', status), web.get('/v1/models', models), web.post('/v1/chat/completions', chat), web.post('/v1/unload', unload), web.post('/control', control)])
    web.run_app(app, host='127.0.0.1', port=config['server']['port'], print=None, handler_cancellation=True)
