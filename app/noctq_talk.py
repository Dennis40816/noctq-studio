"""The conversation on the page: one question to a large model in Ollama or Basalt, and its answer word by word.

POST /api/talk answers with one JSON object per line. When the page closes the connection, the question ends, whatever it
waits for. The browser keeps the conversation. Nothing of it goes into a file or a log here, so of an error only the kind is logged.
"""
import asyncio
import json
import logging
import re
from contextlib import suppress

from aiohttp import ClientSession, ClientTimeout, web

import noctq_basalt
import noctq_effort
import noctq_names
import noctq_ollama
from noctq_comfy import api
from noctq_gpu import LEASE, roomy
from noctq_helper import chosen, is_large

RULES = ('請用臺灣慣用的繁體中文回答，就算問題是簡體字。對方要求別的語言時照做。'
         '寫給生圖用的提示詞時，把提示詞單獨放進一個程式碼區塊。')
CONTEXT = 32768  # Only when the model file names no num_ctx. Another number than OpenCode uses would load the model again.
KEEP = 120  # Seconds that the model stays after an answer, so that the next question is answered at once.
LOOK = .2  # Seconds between two looks at the connection.
SIGN = 5  # Seconds of silence until the page hears once more what its question waits for.
waiting = 0  # Questions that are open.
log = logging.getLogger('noctq-board.talk')


def going():
    """Nothing that starts by itself may push the model out: a question is open, or its model stays for the next one."""
    return waiting > 0 or LEASE.kept() == 'talk'


async def let_go():
    """The panel was closed, so its model leaves now. True when it did. Models that others keep stay.

    A question that was stopped a moment ago still has to end. One that goes on keeps the card."""
    for _ in range(25):
        if LEASE.kept() == 'talk':
            await asyncio.to_thread(LEASE.cool)
            return True
        if not waiting:
            break
        await asyncio.sleep(LOOK)
    return False


def question(b):
    """(model, messages, how much it thinks) of a request. ValueError with words for the page."""
    helper = b.get('model')
    if not isinstance(helper, str) or not is_large(chosen(helper)):
        raise ValueError('請選一個大模型。')
    asked = b.get('messages')
    if not isinstance(asked, list) or not asked:
        raise ValueError('沒有收到問題。')
    messages = [] if b.get('plain') is True else [{'role': 'system', 'content': RULES}]  # plain: the model reads nothing but the conversation.
    for m in asked:
        images = m.get('images') or [] if isinstance(m, dict) else None
        if (not isinstance(images, list) or any(not isinstance(i, str) for i in images)
                or m.get('role') not in ('user', 'assistant') or not isinstance(m.get('content'), str)):
            raise ValueError('對話的資料格式不正確。')
        messages.append({'role': m['role'], 'content': m['content'], **({'images': images} if images else {})})
    return noctq_ollama.MODELS[chosen(helper)], messages, b.get('think') if isinstance(b.get('think'), str) else None


async def whole(work):
    """Let it end, also when the page is gone in its middle. The card stays ours as long as somebody works on it."""
    task = asyncio.ensure_future(work)
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        await asyncio.wait({task})
        raise


async def answer(session, model, messages, tell, send, think=None):
    """tell(state, text) says what the question waits for. send(part) takes every piece of the answer. Of a thought the page only hears that there is one.

    These are functions and no generator: a generator that nobody reads any more ends later, and would hold the card until then."""
    fast = model in noctq_basalt.MODELS
    if not fast:
        await noctq_ollama.ensure(session)
    able, context = await noctq_ollama.about(session, model)  # Before the line, so a missing model is said at once.
    if 'vision' not in able and any(m.get('images') for m in messages):
        raise RuntimeError('這個模型不能看圖。')
    context, thoughts = context or CONTEXT, 0
    async with LEASE.hold_async('talk', wait=float('inf'), tell=lambda text: tell('wait', text), uses=noctq_names.asked(model)) as held:
        ready = held.warm and held.model == model
        asked = there = False

        def stay():
            nonlocal there
            there = True
            held.keep(KEEP, lambda: noctq_ollama.unload(model), model)
        if not held.warm:
            tell('wait', '正在確認顯存')
            await whole(asyncio.to_thread(roomy, api))  # Empties the card of what is ours. The page has named the others already, so a no changes nothing.
        elif held.model not in (None, model):
            await whole(asyncio.to_thread(noctq_ollama.unload, held.model))
        tell('read' if ready else 'load')

        async def take(part):
            nonlocal thoughts
            if not there:
                stay()
            if (part.get('message') or {}).get('thinking'):
                thoughts += 1  # About one token. The next question does not have them in its context.
                tell('think')
            if text := (part.get('message') or {}).get('content'):
                await send({'text': text, **({'anew': True} if part.get('anew') else {})})
            if part.get('done'):
                read = (part.get('prompt_eval_count') or 0) + max(0, (part.get('eval_count') or 0) - thoughts)
                await send({'done': 'length' if part.get('done_reason') == 'length' else 'stop',
                            'load': 0 if ready else round((part.get('load_duration') or 0) / 1e9, 1), 'full': round(read / context, 2)})
        try:
            if fast:  # Not before the card is ours: an engine with other settings is ended, and somebody could be using it.
                await noctq_basalt.ensure(session)
            asked = True
            await noctq_ollama.write(session, model, messages, context=context, stay=KEEP + 30, take=take, think=noctq_effort.usable(model, think))
        except asyncio.CancelledError:
            if ready:  # A question that is taken back does not push out what was there before it.
                stay()
            raise
        finally:
            if asked and not there:
                await whole(asyncio.to_thread(noctq_ollama.unload, model))


def said(exc, model):
    """What the page says about an error. Our own texts also have words about the setting of the helper, which is another one."""
    words = re.findall('[^。]+。', str(exc)) if isinstance(exc, RuntimeError) else ()
    return ''.join(s for s in words if '設定' not in s) or f"和 {'Basalt' if model in noctq_basalt.MODELS else 'Ollama'} 的連線中斷了。"


class Reply:
    """The stream to the page. Until the first word it says what the question waits for."""

    def __init__(self, req):
        self.req = req
        # Set here, because the server adds its own headers after the stream has begun.
        self.stream = web.StreamResponse(headers={'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})
        self.told, self.answering = None, False
        self.tell('wait', '正在準備')

    def gone(self):
        return self.req.transport is None or self.req.transport.is_closing()

    def tell(self, state, text=None):
        """The thread that stands in line calls this too, so it only leaves a note. watch() sends it."""
        self.state = {'state': state, **({'text': text} if text else {})}

    async def _write(self, part):
        await self.stream.write(json.dumps(part).encode() + b'\n')

    async def send(self, part):
        if not self.answering:
            self.answering = True
            if self.state != self.told:  # The page always hears whether the model had to be loaded.
                await self._write(self.state)
        await self._write(part)

    async def watch(self, work):
        """aiohttp does not end a request by itself when its connection closes."""
        silent = 0
        with suppress(ConnectionError):
            while not self.gone():
                await asyncio.sleep(LOOK)
                silent += LOOK
                if not self.answering and (self.state != self.told or silent >= SIGN):
                    silent, self.told = 0, self.state
                    await self._write(self.told)
        work.cancel()


def mount_talk(app, board):
    async def talk(req):
        global waiting
        try:
            b = await board.body(req)
        except (ValueError, TypeError):
            return board.error(400, '資料格式不正確。')
        try:
            model, messages, think = question(b)
        except ValueError as exc:
            return board.error(400, str(exc))
        out = Reply(req)
        waiting += 1
        watch = asyncio.ensure_future(out.watch(asyncio.current_task()))
        try:
            await out.stream.prepare(req)
            await board.looker.pause()
            await board.ahead.pause()
            async with ClientSession(timeout=ClientTimeout(total=None, connect=10, sock_read=noctq_ollama.PATIENCE)) as session:
                await answer(session, model, messages, out.tell, out.send, think)
        except Exception as exc:
            if not out.gone():
                log.warning('A question on the page was not answered: %s', type(exc).__name__)
                with suppress(ConnectionError):
                    await out.send({'error': said(exc, model)})
        finally:
            watch.cancel()
            waiting -= 1
            # A picture check that stood aside goes on: now when somebody asked for it or no model stays, else as soon as it has left.
            board.launch(board.look_now())
            board.looker.start()
            asyncio.get_running_loop().call_later(KEEP + 5, board.looker.start)
        return out.stream

    async def rules(_req):
        return board.reply({'rules': RULES})

    app.router.add_get('/api/talk', rules)
    app.router.add_post('/api/talk', talk)
