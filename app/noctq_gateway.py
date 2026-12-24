"""Other programs on this computer use the large language models through the workbench, for example OpenCode.

Their base URL is http://127.0.0.1:18189/ollama/v1 instead of Ollama's own. The workbench then starts Ollama when it is
needed, and a question waits in the same line for the graphics card as the pictures and the trainings. Between two
questions the model stays loaded, until something else asks for the card. The models of Basalt are in the same list.
"""
import asyncio
import json
import logging

from aiohttp import ClientError, ClientSession, ClientTimeout, web

import noctq_basalt
import noctq_names
import noctq_ollama
from noctq_comfy import api
from noctq_gpu import IMAGE_WAIT, LEASE, GpuAdmissionError, admit_gpu
from noctq_lease import LeaseBusy
from noctq_training import running

# These load a model. Everything else only reads the list of models or their description.
LOADS = {'v1/chat/completions', 'v1/completions', 'v1/embeddings', 'v1/responses', 'v1/messages',
         'api/chat', 'api/generate', 'api/embed', 'api/embeddings'}
RUNS = {'cut': '去背', 'check': '檢查訓練用的描述', 'try': '試畫訓練好的畫風', 'train': '訓練畫風'}
KEEP = 300  # Seconds that a model stays after an answer. A person reads it and asks again.
LISTED = 15  # Seconds for the list of models. Without an answer of Ollama it has only those of Basalt.
QUIET = 5  # Seconds until a waiting program hears that its question is still in line. Many give up after some minutes of silence.
PASSED = ('Content-Type', 'Accept', 'Authorization')
log = logging.getLogger('noctq-board.gateway')


class Refused(Exception):
    """Safe to show in the program that asked."""

    def __init__(self, status, text):
        super().__init__(text)
        self.status = status


def trouble(exc):
    status, text = (exc.status, str(exc)) if isinstance(exc, Refused) else (503, str(exc))
    return status, json.dumps({'error': {'message': text, 'type': 'noctq'}}, ensure_ascii=False)


async def ollama(req):
    """One request, passed on as it is. The answer comes back while the model writes it."""
    path = req.match_info['path']
    if req.headers.get('Origin') or req.headers.get('Sec-Fetch-Site', 'none') not in ('none', 'same-origin'):
        return web.Response(status=403, text='{"error": {"message": "Pages of other sites cannot use this."}}', content_type='application/json')
    data = await req.read()
    try:
        asked = json.loads(data) if data else {}
    except ValueError:
        asked = {}
    asked = asked if isinstance(asked, dict) else {}
    engine = noctq_basalt if str(asked.get('model')) in noctq_basalt.MODELS else noctq_ollama
    out = Answer(req, path, asked, engine.HOST)
    async with ClientSession(timeout=ClientTimeout(total=None, connect=10), auto_decompress=False) as session:
        try:
            if path == 'v1/models' and noctq_basalt.MODELS:
                return web.json_response(await everything(session))
            if engine is noctq_basalt and (path not in LOADS or not path.startswith('v1/')):  # Our key goes along, so nothing else of the engine is open to other programs.
                raise Refused(400, '這個模型只能從 /ollama/v1 使用。')
            if path not in LOADS or engine is noctq_ollama and asked.get('keep_alive') == 0 and not any(asked.get(k) for k in ('messages', 'prompt', 'input')):  # Without a question it only unloads.
                await engine.ensure(session)
                return await out.passed(session, data)
            if (await asyncio.to_thread(LEASE.describe)).get('task') == 'train' or await asyncio.to_thread(LEASE.lent):  # Lent is for a picture, not for hours of questions.
                raise Refused(503, 'NoctQ 正在訓練畫風，顯示卡要等訓練完才能用。')
            going = await asyncio.to_thread(running)
            if going and not going.get('waiting') and not going.get('gone'):  # Every question would cost the run its model, which takes a while to load again. One that waits for the card has none there.
                raise Refused(503, f"NoctQ 正在{RUNS.get(going.get('step'), '寫訓練用的描述')}，做完就可以使用。")
            name = asked.get('model') or noctq_ollama.MODEL
            async with LEASE.hold_async('chat', wait=IMAGE_WAIT, tell=out.tell, uses=noctq_names.asked(name)) as held:
                if not held.warm:
                    await asyncio.to_thread(admit_gpu, api)
                if held.model and held.model != name:  # Two engines do not know of each other, and the card has room for one model.
                    await asyncio.to_thread(noctq_ollama.unload, held.model)
                await engine.ensure(session)
                held.keep(KEEP, lambda: noctq_ollama.unload(name), name)
                return await out.passed(session, data)
        except (Refused, LeaseBusy, GpuAdmissionError, RuntimeError, ClientError) as exc:
            if out.gone():
                return out.reply or web.Response(status=499)
            # The words of Ollama can quote the question, and so can an error about a broken answer.
            log.warning('A question from another program was not answered: %s', f'status {exc.status}' if isinstance(exc, Refused) else type(exc).__name__ if isinstance(exc, ClientError) else exc)
            return await out.failed(exc)
        finally:
            out.over()


async def everything(session):
    """The models of both engines. Basalt does not have to run for that, and Ollama may be missing."""
    try:
        async with asyncio.timeout(LISTED):
            await noctq_ollama.ensure(session)
            async with session.get(noctq_ollama.HOST + '/v1/models') as got:
                there = (await got.json(content_type=None)).get('data') or []
    except (RuntimeError, ClientError, TimeoutError, ValueError, AttributeError):
        there = []
    return {'object': 'list', 'data': [*there, *({'id': name, 'object': 'model', 'created': 0, 'owned_by': 'basalt'} for name in noctq_basalt.MODELS)]}


class Answer:
    """The reply to the other program. A program that wants a stream hears something every few seconds, also while it waits."""

    def __init__(self, req, path, asked, host):
        self.req, self.path, self.host, self.reply = req, path, host, None
        self.streams = path.startswith('v1/') and asked.get('stream') is True
        self.said, self.answering, self.turn = '', False, asyncio.Lock()
        self.beat = asyncio.ensure_future(self._beat(asyncio.current_task())) if path in LOADS else None

    def gone(self):
        return self.req.transport is None or self.req.transport.is_closing()

    def tell(self, text):
        self.said = text

    async def _beat(self, work):
        """Notice a program that is gone, and tell the others that their question is not lost."""
        silent = 0
        while not self.answering:
            await asyncio.sleep(.5)
            silent += .5
            if self.gone():
                return work.cancel()
            if self.streams and silent >= QUIET:
                silent = 0
                async with self.turn:
                    if self.answering:
                        return
                    if self.reply is None:
                        self.reply = web.StreamResponse(headers={'Content-Type': 'text/event-stream; charset=utf-8'})
                        await self.reply.prepare(self.req)
                    await self.reply.write(f": {self.said or 'the model is being loaded'}\n\n".encode())

    async def passed(self, session, data):
        headers = {k: self.req.headers[k] for k in PASSED if k in self.req.headers} | (noctq_basalt.key() if self.host == noctq_basalt.HOST else {})
        async with session.request(self.req.method, f'{self.host}/{self.path}', params=self.req.query, data=data or None, headers=headers) as got:
            async with self.turn:
                self.answering = True
            if self.reply is None:
                self.reply = web.StreamResponse(status=got.status, headers={'Content-Type': got.headers.get('Content-Type', 'application/json')})
                await self.reply.prepare(self.req)
            elif got.status != 200:  # The stream has begun, so its status cannot say it any more.
                raise Refused(got.status, (await got.text())[:2000])
            async for part in got.content.iter_any():
                await self.reply.write(part)
        await self.reply.write_eof()
        return self.reply

    async def failed(self, exc):
        async with self.turn:
            self.answering = True
        status, text = trouble(exc)
        if self.reply is None:
            return web.Response(status=status, text=text, content_type='application/json')
        await self.reply.write(f'data: {text}\n\n'.encode())
        await self.reply.write_eof()
        return self.reply

    def over(self):
        self.answering = True
        if self.beat:
            self.beat.cancel()


routes = [web.route('*', '/ollama/{path:.+}', ollama)]
