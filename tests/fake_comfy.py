"""A tiny ComfyUI stand-in. It draws synthetic pictures and never needs a model or GPU.

Run: python fake_comfy.py PORT FOLDER
POST /control accepts {"steps_delay", "mode", "exit", "history_errors", "lose_reply", "writer"}. exit ends the process with that
code. leaves ends it too, with the first question after that many pictures were collected. trip lets the picture with this number
from now on fail, and only that one. history_errors answers that many history requests with HTTP 500. seen is the answer about a
finished picture, or a list with one answer for each look. The last one stays. lose_reply accepts one job and hangs up. no_info
refuses to describe its nodes. shaped sends step pictures in the shape of the picture. room is how many pictures its node for edits takes. Modes: ok, oom, oom once (then ok), missing-model, same, tint, cast, black, black once (then ok), noise, cut,
same once (then ok), same but guided (only a graph with a guidance above 1 changes the picture).
It answers with "loaded_at", a list of [when, the files of the models that a graph had to load]. loading is how many seconds that takes.
"""
import asyncio
import contextlib
import hashlib
import io
import json
import os
import random
import re
import struct
import sys
import time
import uuid
from pathlib import Path

from aiohttp import web
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageOps, PngImagePlugin

sys.path.insert(0, str(Path(__file__).resolve().parent))
import scenes  # noqa: E402

port, folder = int(sys.argv[1]), Path(sys.argv[2])
(folder / 'input').mkdir(parents=True, exist_ok=True)
(folder / 'output').mkdir(parents=True, exist_ok=True)
def judged(request, verdicts):
    """Like the real model, an answer for every numbered phrase: right, unless the test says something else."""
    told = dict(line.split('｜', 1) for line in verdicts.splitlines())
    return '\n'.join(f"{n}｜{told.get(n, '對')}" for n in re.findall(r'^(\d+)\. ', request, re.M))


def real_film(wish):
    """Plain pictures that change slowly and a tone, in the size and the length that the graph asks for."""
    import av
    import io
    import numpy as np
    data = io.BytesIO()
    with av.open(data, 'w', format='mp4') as out:
        shown, heard = out.add_stream('libx264', rate=24), out.add_stream('aac', rate=48000, layout='stereo')
        shown.width, shown.height, shown.pix_fmt = wish['width'], wish['height'], 'yuv420p'
        for n in range(wish['length']):
            out.mux(shown.encode(av.VideoFrame.from_ndarray(np.full((wish['height'], wish['width'], 3), 40 + n, np.uint8), 'rgb24')))
        out.mux(shown.encode(None))
        tone = np.tile(np.sin(np.arange(wish['length'] * 2000, dtype=np.float32) / 20) * .2, (2, 1))
        for at in range(0, tone.shape[1], 1024):
            piece = av.AudioFrame.from_ndarray(np.ascontiguousarray(tone[:, at:at + 1024]), 'fltp', 'stereo')
            piece.sample_rate, piece.pts = 48000, at
            out.mux(heard.encode(piece))
        out.mux(heard.encode(None))
    return data.getvalue()


state = {'film': 'I cannot help with that.', 'plan': 'I cannot help with that.', 'dummy': 'I cannot help with that.', 'real_film': False, 'steps_delay': .01, 'mode': 'ok', 'history_errors': 0, 'lose_reply': False, 'trip': 0, 'leaves': 0, 'no_info': False, 'shaped': False, 'writer': '', 'pointer': '', 'verdicts': '1｜對', 'instead': '', 'people': 1, 'asked': [], 'loaded_at': [], 'loading': 0, 'texts': '{"texts": []}',
         'loras': ['mine-600.safetensors', 'other.safetensors', 'chatrlabs-omni-turbo-8step-fp32.safetensors', 'notes.txt'],
         'seen': '{"points": [{"want": "主體", "seen": "橢圓", "verdict": "yes"}]}'}
running, pending, history, sockets = {}, [], {}, {}
counts = {'free': 0, 'prompt': 0, 'info': 0}
cancelled = set()
there = set()  # The models in the memory. Like ComfyUI by default, it only keeps those that the running graph names. It loads those that another node asks for.
NODES = json.loads(Path(__file__).with_name('node_info.json').read_text(encoding='utf-8'))


async def load(graph):
    loaders = {name: n for name, n in graph.items() if n['class_type'] in ('UNETLoader', 'CLIPLoader', 'VAELoader', 'LoraLoaderModelOnly', 'ModelPatchLoader', 'CheckpointLoaderSimple')}

    def files(nodes):
        return {value for n in nodes for key, value in n['inputs'].items() if key.endswith('name')}

    def asked(nodes):
        return {v[0] for n in nodes for v in n['inputs'].values() if isinstance(v, list) and v and v[0] in loaders}
    needed = asked(n for name, n in graph.items() if name not in loaders)
    while more := asked(loaders[name] for name in needed) - needed:  # A trained style asks for the image model.
        needed |= more
    named, wanted = files(loaders.values()), files(loaders[name] for name in needed)
    if missing := wanted - there:
        state['loaded_at'].append([time.time(), sorted(missing)])
        await asyncio.sleep(state['loading'])
    there.intersection_update(named)
    there.update(wanted)


async def tell(client, kind, data):
    ws = sockets.get(client)
    if ws and not ws.closed:
        with contextlib.suppress(ConnectionError):  # A client that just died must not end the work here either.
            await ws.send_json({'type': kind, 'data': data})


async def show(client, step, graph=None):
    """The small picture that ComfyUI sends after a step, with its header. shaped: in the shape of the picture and in a colour of its own, with a bar that grows."""
    ws = sockets.get(client)
    if ws and not ws.closed:
        buffer = io.BytesIO()
        image = Image.new('RGB', (96, 54), (step * 9 % 255, 90, 130))
        latent = next((n['inputs'] for n in (graph or {}).values() if n['class_type'] == 'EmptyLatentImage'), None)
        if state['shaped'] and latent:
            size = latent['width'] // 16, latent['height'] // 16
            image = Image.new('RGB', size, random.Random(json.dumps(graph, sort_keys=True)).choice([(120, 70, 60), (60, 110, 80), (90, 70, 130), (130, 110, 50)]))
            ImageDraw.Draw(image).rectangle((4, 4, 4 + (size[0] - 9) * min(step, 25) // 25, size[1] - 5), outline=(240, 230, 200), width=2)
        image.save(buffer, 'JPEG')
        with contextlib.suppress(ConnectionError):
            await ws.send_bytes(struct.pack('>II', 1, 1) + buffer.getvalue())


def draw(graph):
    """The real model always writes an alpha channel, near 252 in a solid picture. Node 25 drops it."""
    guided = any(n['inputs'].get('cfg', 1) > 1 for n in graph.values())
    same = state['mode'] in ('same', 'same once') or state['mode'] == 'same but guided' and not guided
    image = scene(graph, same)
    if state['mode'] == 'same once':
        state['mode'] = 'ok'
    if image.mode == 'RGB' and '25' not in graph:
        image.putalpha(252)
    if state['mode'] in ('black', 'black once'):
        state['mode'] = 'ok' if state['mode'] == 'black once' else 'black'
        return Image.new('RGB', image.size, (3, 2, 4))
    if state['mode'] == 'noise':
        return Image.frombytes('RGB', image.size, random.Random(5).randbytes(image.width * image.height * 3))
    return image


def scene(graph, same=False):
    """same: the edit does nothing."""
    latent = next((n['inputs'] for n in graph.values() if n['class_type'] == 'EmptyLatentImage'), None)
    if latent and '37' not in graph:
        final = graph['8']['inputs'] if '8' in graph else latent
        width, height = final['width'], final['height']
        clear = 'transparent background' in graph['4']['inputs']['prompt'] and state['mode'] != 'same'
        image = Image.new('RGBA', (width, height), (0, 0, 0, 0)) if clear else Image.new('RGB', (width, height), (60, 90, 130))
        ImageDraw.Draw(image).ellipse((width * .3, height * .2, width * .7, height * .8), fill=(220, 180, 60))
        return image
    if '26' in graph:
        with Image.open(folder / 'input' / graph['5']['inputs']['image']) as source:
            image = ImageOps.fit(source.convert('RGB'), [graph['26']['inputs'][k] for k in ('width', 'height')])
        return ImageOps.invert(image) if state['mode'] == 'tint' else image
    with Image.open(folder / 'input' / graph['4']['inputs']['image']) as source:
        image = source.convert('RGB')
    if latent:
        image = image.resize((latent['width'], latent['height']))
    else:  # Above guidance 1 the encoder gives the size itself.
        side, ratio = graph['5']['inputs']['resolution'], image.width / image.height
        image = image.resize((round(side * ratio ** .5 / 32) * 32, round(side / ratio ** .5 / 32) * 32))
    if 'transparent background' in graph['5']['inputs']['prompt'] and not same:
        shape = Image.new('L', image.size, 0)
        ImageDraw.Draw(shape).ellipse((image.width * .3, image.height * .2, image.width * .7, image.height * .8), fill=255)
        image.putalpha(shape)
        return image
    if '灰色區域' in graph['5']['inputs']['prompt'] and not same:
        grey = ImageChops.difference(image, Image.new('RGB', image.size, (127, 127, 127))).convert('L').point([255] + [0] * 255)
        image.paste(Image.linear_gradient('L').resize(image.size).convert('RGB'), mask=grey)
        return image.point([min(255, v + 4) for _ in range(3) for v in range(256)])
    if state['mode'] == 'tint':
        return ImageEnhance.Color(Image.blend(image, Image.new('RGB', image.size, (255, 160, 90)), .35)).enhance(1.4)
    if not same:
        w, h = image.size
        ImageDraw.Draw(image).rectangle((w * .35, h * .35, w * .65, h * .65), fill=(200, 30, 60))
    if state['mode'] == 'cast':
        image = image.point([min(255, max(0, v + d)) for d in (8, 2, -7) for v in range(256)])
    return image


def people(name):
    """What SDPose says about a picture: one person who stands in the middle, with the right arm up in every picture that is higher than wide."""
    with Image.open(folder / 'input' / name) as image:
        w, h = image.size
    arm = [(.4, .2), (.38, .1)] if h > w else [(.38, .45), (.36, .6)]
    spots = [(.5, .2), (.5, .3), (.43, .3), *arm, (.57, .3), (.62, .45), (.64, .6), (.46, .6), (.46, .75), (.46, .9), (.54, .6), (.54, .75), (.54, .9),
             (.49, .18), (.51, .18), (.47, .19), (.53, .19)]
    flat = [v for x, y in spots for v in (x * w, y * h, .9)]
    return json.dumps([{'people': [{'pose_keypoints_2d': flat}] * state['people'], 'canvas_width': w, 'canvas_height': h}])


WRITTEN = '，置於畫面中央，表面紋理清楚可見。前景是木桌，背景是灰色牆面。柔和的日光從左側照來，主要顏色是灰與木褐。'


async def end(client, pid, **record):
    """Like ComfyUI: first the record, and then the message that no node runs any more."""
    running.pop(pid, None)
    history[pid] = record
    await tell(client, 'executing', {'node': None, 'prompt_id': pid})


async def work():
    while True:
        if not pending:
            await asyncio.sleep(.01)
            continue
        number, pid, graph, extra = pending.pop(0)
        running[pid] = [number, pid, graph, extra, []]
        client = extra.get('client_id')
        status = {'status_str': 'success', 'completed': True, 'messages': []}
        outputs = {}
        await load(graph)
        await tell(client, 'execution_start', {'prompt_id': pid})
        if any(n['class_type'] == 'SDPoseKeypointExtractor' for n in graph.values()):
            state['last_pose'] = graph
            outputs = {k: {'text': [people(graph[graph[n['inputs']['source'][0]]['inputs']['image'][0]]['inputs']['image'])]}
                       for k, n in graph.items() if n['class_type'] == 'PreviewAny'}
            await end(client, pid, prompt=[number, pid, graph, extra, []], outputs=outputs, status=status)
            continue
        writer = next((k for k, n in graph.items() if n['class_type'] == 'TextGenerateV2'), None)
        if writer:
            state['last_writer'] = graph
            state['asked'].append(graph[writer]['inputs']['prompt'])
            await tell(client, 'executing', {'node': writer, 'prompt_id': pid})
            until = asyncio.get_running_loop().time() + state['steps_delay'] * 10
            while pid not in cancelled and asyncio.get_running_loop().time() < until:  # Like ComfyUI, it can stop after every word.
                await asyncio.sleep(.02)
            stopped = pid in cancelled
            if stopped or state['writer'] == 'broken':
                status = {'status_str': 'error', 'completed': False, 'messages': [['execution_interrupted' if stopped else 'execution_error', {
                    'node_type': 'TextGenerateV2', 'exception_type': 'RuntimeError', 'exception_message': 'no text head'}]]}
            else:
                system = graph[graph[writer]['inputs']['system_prompt'][0]]['inputs']['value']
                seen = state['seen']
                if isinstance(seen, list) and system.startswith('You check whether'):
                    seen = seen.pop(0) if len(seen) > 1 else seen[0]
                film = state['film'].pop(0) if isinstance(state['film'], list) and len(state['film']) > 1 and system.startswith('You plan a short video') else state['film']
                usual = (film[0] if isinstance(film, list) else film) if system.startswith('You plan a short video') else state['plan'] if system.startswith('You change the plan of a short video') else state['dummy'] if system.startswith('You set the poses of a dummy') else seen if system.startswith('You check whether') else state['texts'] if system.startswith('You read the text') else judged(graph[writer]['inputs']['prompt'], state['verdicts']) if system.startswith(('You compare a description', '你要比對描述和圖片')) else state['instead'] if system.startswith(('Each numbered phrase', '每一句有編號的短句')) else state['pointer'] if system.startswith('A picture was drawn') and state['pointer'] else state['writer'] or graph[writer]['inputs']['prompt'].split('\n')[0] + WRITTEN
                if isinstance(usual, str):  # which picture of a batch the words are for
                    usual = scenes.told(usual, graph[writer]['inputs']['prompt'])
                outputs = {k: {'text': [usual]}
                           for k, n in graph.items() if n['class_type'] == 'PreviewAny'}
            await end(client, pid, prompt=[number, pid, graph, extra, []], outputs=outputs, status=status)
            continue
        if 'video' in graph:
            for step in range(1, 9):
                await asyncio.sleep(state['steps_delay'])
                if pid in cancelled:
                    status = {'status_str': 'error', 'completed': False, 'messages': [['execution_interrupted', {'node_type': 'SamplerCustomAdvanced'}]]}
                    break
                await tell(client, 'progress', {'node': 'draw', 'value': step, 'max': 8, 'prompt_id': pid})
            else:
                state['last_film'] = graph
                name = graph['save']['inputs']['filename_prefix'] + '_00001_.mp4'
                (folder / 'output' / name).write_bytes(real_film(graph['start']['inputs']) if state['real_film'] else b'film')
                outputs = {'save': {'images': [{'filename': name, 'subfolder': '', 'type': 'output'}], 'animated': [True]}}
            await end(client, pid, prompt=[number, pid, graph, extra, []], outputs=outputs, status=status)
            continue
        encode, trips = '5' if graph['4']['class_type'] == 'LoadImage' else '4', state['trip'] > 0
        await tell(client, 'executing', {'node': encode, 'prompt_id': pid})
        await asyncio.sleep(.02)
        await tell(client, 'executing', {'node': '6', 'prompt_id': pid})
        state['trip'] -= state['trip'] > 0
        if state['mode'] in ('oom', 'oom once') or trips and not state['trip']:
            state['mode'] = 'ok' if state['mode'] == 'oom once' else state['mode']
            status = {'status_str': 'error', 'completed': False, 'messages': [['execution_error', {
                'node_type': 'KSampler', 'exception_type': 'torch.OutOfMemoryError',
                'exception_message': 'CUDA out of memory. Tried to allocate 2.00 GiB. GPU 0'}]]}
        else:
            steps = graph['6']['inputs']['steps']
            led = graph['39']['inputs']['end_at_step'] if '39' in graph else 0
            for step in range(1, steps + 1):
                sampler, done, share = ('39', step, led) if step <= led else ('6', step - led, steps - led)
                if led and done == 1:
                    await tell(client, 'executing', {'node': sampler, 'prompt_id': pid})
                await asyncio.sleep(state['steps_delay'])
                if pid in cancelled:
                    status = {'status_str': 'error', 'completed': False,
                              'messages': [['execution_interrupted', {'node_type': 'KSampler'}]]}
                    break
                if extra.get('preview_method'):
                    await show(client, step, graph)
                await tell(client, 'progress', {'node': sampler, 'value': done, 'max': share, 'prompt_id': pid})
            else:
                await tell(client, 'executing', {'node': '7', 'prompt_id': pid})
                save = next(k for k, n in graph.items() if n['class_type'] == 'SaveImage')
                await tell(client, 'executing', {'node': save, 'prompt_id': pid})
                name = graph[save]['inputs']['filename_prefix'] + '_00001_.png'
                meta = PngImagePlugin.PngInfo()
                for item in graph.values():
                    if item['class_type'] in ('LoadImage', 'LoadImageMask'):  # ComfyUI stores the digest of every input picture.
                        item['is_changed'] = [hashlib.sha256((folder / 'input' / item['inputs']['image']).read_bytes()).hexdigest()]
                meta.add_text('prompt', json.dumps(graph))
                for key, value in extra.get('extra_pnginfo', {}).items():
                    meta.add_text(key, json.dumps(value))
                target = folder / 'output' / name
                draw(graph).save(target, pnginfo=meta)
                if state['mode'] == 'cut':
                    data = target.read_bytes()
                    target.write_bytes(data[:len(data) // 2] + data[-12:])
                outputs = {save: {'images': [{'filename': name, 'subfolder': '', 'type': 'output'}]}}
        await end(client, pid, prompt=[number, pid, graph, extra, []], outputs=outputs, status=status)


async def prompt(request):
    body = await request.json()
    if state['mode'] == 'missing-model':
        name = body['prompt']['1']['inputs']['unet_name']
        return web.json_response({'error': {'type': 'prompt_outputs_failed_validation', 'message': 'Prompt outputs failed validation'},
                                  'node_errors': {'1': {'errors': [{'message': 'Value not in list',
                                                                    'details': f"unet_name: '{name}' not in []"}]}}}, status=400)
    counts['prompt'] += 1
    pid = body.get('prompt_id') or str(uuid.uuid4())
    pending.append([counts['prompt'], pid, body['prompt'], {**body.get('extra_data', {}), 'client_id': body.get('client_id')}])
    if state['lose_reply']:
        state['lose_reply'] = False
        request.transport.abort()
    return web.json_response({'prompt_id': pid, 'number': counts['prompt'], 'node_errors': {}})


async def queue(request):
    return web.json_response({'queue_running': [*running.values(), *([[0, 'somebody else']] if state.get('others') else [])], 'queue_pending': pending})


async def object_info(request):
    kind = request.match_info['kind']
    counts['info'] += 1
    if state['no_info']:
        return web.Response(status=500)
    about = json.loads(json.dumps({kind: NODES[kind]} if kind in NODES else {}))
    if kind == 'TextEncodeMingImageEdit' and state.get('room'):
        about[kind]['input']['required' if 'images' in about[kind]['input'].get('required', {}) else 'optional']['images'][1]['template']['names'] = [f'image_{n}' for n in range(1, state['room'] + 1)]
    return web.json_response(about)


async def loras(request):
    return web.json_response(state['loras'])


async def checkpoints(request):
    return web.json_response(state.get('checkpoints', []))


async def record(request):
    if state['history_errors']:
        state['history_errors'] -= 1
        return web.Response(status=500)
    pid = request.match_info['pid']
    if state['leaves'] and any(o.get('images') for o in history.get(pid, {}).get('outputs', {}).values()):
        state['leaves'] -= 1
        state['left'] = not state['leaves']
    return web.json_response({pid: history[pid]} if pid in history else {})


async def newest(request):
    """The last pieces of work, as many as asked for."""
    return web.json_response(dict(list(history.items())[-int(request.query.get('max_items', 200)):]))


async def upload(request):
    part = await (await request.multipart()).next()
    (folder / 'input' / part.filename).write_bytes(await part.read())
    return web.json_response({'name': part.filename, 'subfolder': '', 'type': 'input'})


async def cancel(request):
    pid = request.match_info['pid']
    cancelled.add(pid)
    if state['mode'] == 'noted first':  # The record of the end is there before the job has left the queue.
        history[pid] = {'prompt': [], 'outputs': {}, 'status': {'status_str': 'error', 'completed': False, 'messages': [['execution_interrupted', {}]]}}
    return web.json_response({'cancelled': True})


async def free(request):
    counts['free'] += 1
    there.clear()
    return web.Response()


async def control(request):
    state.update(await request.json())
    if 'exit' in state:
        os._exit(state['exit'])
    return web.json_response({**state, **counts})


async def socket(request):
    ws = web.WebSocketResponse()
    await ws.prepare(request)
    sockets[request.query.get('clientId')] = ws
    async for _ in ws:
        pass
    return ws


@web.middleware
async def leave(request, handler):
    if state.get('left'):
        os._exit(0)
    return await handler(request)


async def start(app):
    app['worker'] = asyncio.create_task(work())


app = web.Application(client_max_size=64 * 1024 ** 2, middlewares=[leave])
app.on_startup.append(start)
app.add_routes([web.post('/prompt', prompt), web.get('/queue', queue), web.get('/history', newest), web.get('/history/{pid}', record), web.get('/object_info/{kind}', object_info), web.get('/models/loras', loras), web.get('/models/checkpoints', checkpoints),
                web.post('/upload/image', upload), web.post('/api/jobs/{pid}/cancel', cancel),
                web.post('/free', free), web.post('/control', control), web.get('/ws', socket)])
if __name__ == '__main__':
    web.run_app(app, host='127.0.0.1', port=port, print=None)
