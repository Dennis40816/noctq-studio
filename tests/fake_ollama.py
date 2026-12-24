"""A tiny Ollama stand-in. Run: python fake_ollama.py PORT MODEL [MODEL ...]

POST /control accepts {"answer", "delay", "vision", "loaded"} and returns what the workbench asked for last.
"""
import asyncio
import re
import sys

from aiohttp import web

port, known = int(sys.argv[1]), sys.argv[2:]
state = {'answer': '', 'delay': 0, 'vision': True, 'loaded': False, 'asked': None, 'unloads': 0, 'loads': 0, 'chats': 0}


async def show(request):
    if (await request.json())['model'] not in known:
        return web.json_response({'error': 'model not found'}, status=404)
    return web.json_response({'capabilities': ['completion'] + ['vision'] * state['vision']})


async def chat(request):
    body = await request.json()
    new = not state['loaded'] or (state['asked'] or {}).get('model') != body['model']
    state.update(asked=body, loaded=True, chats=state['chats'] + 1, loads=state['loads'] + new)
    await asyncio.sleep(state['delay'])
    asked = str(body['messages'])
    answer = '\n'.join(f'{n}｜對' for n in range(1, 1 + len(re.findall(r'\d+\. ', asked)))) if 'You compare a description' in asked or '你要比對描述和圖片' in asked else state['answer']
    return web.json_response({'message': {'content': answer}, 'done_reason': 'stop'})


async def stream(request):
    """The way of OpenAI, which most other programs use."""
    body = await request.json()
    if body['model'] not in known:
        return web.json_response({'error': {'message': 'model not found'}}, status=404)
    state.update(asked=body, loaded=True, chats=state['chats'] + 1)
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
    state.update(loaded=False, unloads=state['unloads'] + 1)
    return web.json_response({'done': True})


async def loaded(request):
    return web.json_response({'models': [{'name': (state['asked'] or {}).get('model', known[0])}] * state['loaded']})


async def version(request):
    return web.json_response({'version': '0'})


async def control(request):
    state.update(await request.json())
    return web.json_response(state)


if __name__ == '__main__':
    app = web.Application(client_max_size=64 * 1024 ** 2)
    app.add_routes([web.get('/api/version', version), web.post('/api/show', show), web.post('/api/chat', chat), web.get('/', version),
                    web.post('/api/generate', generate), web.post('/v1/chat/completions', stream), web.get('/v1/models', models), web.get('/api/ps', loaded), web.post('/control', control)])
    web.run_app(app, host='127.0.0.1', port=port, print=None)
