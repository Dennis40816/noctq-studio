"""A tiny Ollama stand-in. Run: python fake_ollama.py PORT MODEL [MODEL ...]

POST /control accepts {"answer", "delay", "vision", "loaded"} and returns what the workbench asked for last.
<number> in an answer becomes the picture of a batch that the words are for, and <scene> what is seen in it. See scenes.py.
For an answer that comes letter by letter in /api/chat there are also "pace" (seconds between two letters), "error_line" (the text
of an error behind the answer), "refuse" (the text of an error with status 400), "falls" (how often the model ends while it is loaded) and "num_ctx" (of the model file). "vram" is the
memory on the card in bytes that a loaded model reports. "levels" is {model: what /api/show says of its thinking, or true for an
Ollama from before 0.34.3}, and "thought" is what a model that shall think writes before its answer.
"leaving" is how many seconds a model takes to leave the card. "loaded_at" is when a question had to load its model.
"""
import asyncio
import base64
import io
import json
import re
import sys
import time
from pathlib import Path

from aiohttp import web
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import scenes  # noqa: E402

port, known = int(sys.argv[1]), sys.argv[2:]
state = {'answer': '', 'delay': 0, 'leaving': 0, 'vision': True, 'loaded': False, 'asked': None, 'unloads': 0, 'loads': 0, 'chats': 0,
         'pace': .01, 'error_line': '', 'refuse': '', 'num_ctx': 0, 'vram': 0, 'there': None, 'levels': {}, 'thought': '', 'falls': 0, 'loaded_at': []}


def began(body):
    """True when the question loads its model: another one is there, or the same one with another context length."""
    there = [body['model'], (body.get('options') or {}).get('num_ctx', state['num_ctx'])]
    new = not state['loaded'] or state['there'] != there
    state.update(asked=body, loaded=True, chats=state['chats'] + 1, loads=state['loads'] + new, there=there)
    if new:
        state['loaded_at'].append(time.time())
    return new


def squares(picture):
    """The tokens of a picture, as the real one counts them. Some tests send a word where a picture belongs."""
    try:
        w, h = Image.open(io.BytesIO(base64.b64decode(picture))).size
    except (OSError, ValueError):
        return 0
    return max(1, round(w / 32)) * max(1, round(h / 32)) + 2


async def tags(_request):
    return web.json_response({'models': [{'name': name, 'size': 23_900_000_000} for name in known]})


async def show(request):
    model = (await request.json())['model']
    if model not in known:
        return web.json_response({'error': 'model not found'}, status=404)
    said = state['levels'].get(model)
    size = f'num_ctx                        {state["num_ctx"]}\n' if state['num_ctx'] else ''
    return web.json_response({'capabilities': ['completion'] + ['vision'] * state['vision'] + ['thinking'] * bool(said), **({'thinking': said} if isinstance(said, dict) else {}), 'parameters': f'temperature                    1\n{size}top_k                          20'})


async def chat(request):
    body = await request.json()
    if state['refuse']:
        return web.json_response({'error': state['refuse']}, status=400)
    if state['falls']:
        state['falls'] -= 1
        return web.json_response({'error': 'llama runner process has terminated: exit status 2'}, status=500)
    new = began(body)
    await asyncio.sleep(state['delay'])
    asked = str(body['messages'])
    answer = '\n'.join(f'{n}｜對' for n in range(1, 1 + len(re.findall(r'\d+\. ', asked)))) if 'You compare a description' in asked or '你要比對描述和圖片' in asked else scenes.told(state['answer'], asked)
    if body.get('stream'):
        return await letters(request, body, new, answer)
    return web.json_response({'message': {'content': answer, **({'thinking': state['thought']} if body.get('think') else {})}, 'done_reason': 'stop' if answer else 'length'})


async def letters(request, body, new, answer):
    reply = web.StreamResponse(headers={'Content-Type': 'application/x-ndjson'})
    await reply.prepare(request)

    async def line(**part):
        await reply.write(json.dumps({'model': body['model'], **part}).encode() + b'\n')
    thought, short = state['thought'] if body.get('think') else '', 'num_predict' in body.get('options', {})  # short: a text for a picture. Only a conversation is read while it is written, so only there the pace matters.
    for letter in thought:
        await line(message={'role': 'assistant', 'content': '', 'thinking': letter}, done=False)
        await asyncio.sleep(state['pace'])
    for letter in [answer] * bool(answer) if short else answer:
        await line(message={'role': 'assistant', 'content': letter}, done=False)
        await asyncio.sleep(state['pace'])
    if state['error_line']:
        await line(error=state['error_line'])
    else:
        await line(message={'role': 'assistant', 'content': ''}, done=True, done_reason='stop' if answer or not short else 'length', load_duration=31_200_000_000 if new else 0,
                   prompt_eval_count=sum(len(m['content']) + sum(map(squares, m.get('images') or [])) for m in body['messages']), eval_count=len(thought + answer))
    return reply


async def stream(request):
    """The way of OpenAI, which most other programs use."""
    body = await request.json()
    if body['model'] not in known:
        return web.json_response({'error': {'message': 'model not found'}}, status=404)
    if state['refuse']:
        return web.json_response({'error': {'message': state['refuse']}}, status=400)
    began(body)
    await asyncio.sleep(state['delay'])
    if not body.get('stream'):
        return web.json_response({'choices': [{'message': {'content': state['answer']}}]})
    reply = web.StreamResponse(headers={'Content-Type': 'text/event-stream'})
    await reply.prepare(request)
    for word in state['answer']:
        await reply.write(('data: ' + word + '\n\n').encode())
        await asyncio.sleep(.05)
    await reply.write(b'data: [DONE]\n\n')
    return reply


async def models(request):
    return web.json_response({'data': [{'id': name} for name in known]})


async def generate(request):
    await asyncio.sleep(state['leaving'])
    state.update(loaded=False, unloads=state['unloads'] + 1)
    return web.json_response({'done': True})


async def loaded(request):
    return web.json_response({'models': [{'name': (state['asked'] or {}).get('model', known[0]), 'size_vram': state['vram']}] * state['loaded']})


async def version(request):
    return web.json_response({'version': '0'})


async def control(request):
    state.update(await request.json())
    return web.json_response(state)


if __name__ == '__main__':
    app = web.Application(client_max_size=64 * 1024 ** 2)
    app.add_routes([web.get('/api/version', version), web.post('/api/show', show), web.post('/api/chat', chat), web.get('/', version),
                    web.post('/api/generate', generate), web.post('/v1/chat/completions', stream), web.get('/v1/models', models), web.get('/api/ps', loaded), web.get('/api/tags', tags), web.post('/control', control)])
    web.run_app(app, host='127.0.0.1', port=port, print=None)
