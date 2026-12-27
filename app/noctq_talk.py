"""The conversation on the page: one question to a large model in Ollama or Basalt, and its answer word by word.

POST /api/talk answers with one JSON object per line. A question with an id goes on by itself until it is answered or stopped: a phone
loses its connection whenever its screen goes dark. GET /api/talk/ID brings all that has come so far, and then the rest. A question can
name others that it takes the place of, because somebody cut in. Without an id
the question ends with its connection. The pages keep the conversation, see noctq_shared.py. An answer stays in the memory here for a while and
nothing of it goes into a file or a log, so of an error only the kind is logged.

A picture of a question is base64, or the name of one in the history or of one that the browsers share: {id, of, tag, area}. Then it is
made here, see shot(), and a phone does not have to fetch it and send it back.
"""
import asyncio
import base64
import io
import json
import logging
import re
from contextlib import suppress

from aiohttp import ClientError, ClientSession, ClientTimeout, web
from PIL import Image, ImageDraw, ImageFont, ImageOps

import noctq_basalt
import noctq_effort
import noctq_names
import noctq_ollama
import noctq_script
import noctq_shared as shared
from noctq_comfy import api
from noctq_gpu import LEASE, roomy
from noctq_helper import chosen, is_large
from noctq_reference import flatten

RULES = '''你在 Noct-Q 裡回答問題，這是在對方自己電腦上畫圖和改圖的工作台。用臺灣慣用的繁體中文回答，就算問題是簡體字；中文句子裡不夾英文單字，專有名詞除外。對方指定語言、格式或長度時，照他說的做。
第一句就是答案，再補用得上的說明。簡單的問題用幾句話答完。和畫圖無關的問題，照平常回答。有附圖時，先看圖再回答。
問到畫圖時，用這個工作台有的功能回答。這裡的詞是這個意思：
- 種子：決定從哪一片雜訊開始畫。字、設定和種子都一樣，圖就一樣；換種子，構圖就不同。平常每張隨機，要比較某一項設定時才固定。
- 步數：加速最快，完整的細節比較好，40 步更慢而差別很小，認真出一張時才用。
- 畫風強度：先試 0.8 到 1。調高更像那個畫風，內容也容易被帶走；調低比較照句子畫。
- 不要出現：這一格只寫東西的名稱，例如「人、文字」，不用再寫「不要」。
- 只改一部分：圈出要改的地方，只重畫那一塊，例如畫壞的手。
- 同一張改很多次，細節會走樣。回到比較早、比較好的那一張，把還要改的合成一句再改。
- 畫壞時，把那個部位寫清楚，例如哪隻手在哪裡、做什麼，或一次多畫幾張再挑。
對方想要一張圖或想改圖時，給他能直接用的提示詞。沒說要幾個就給一個，單獨放進一個程式碼區塊，用對方的語言寫成完整的句子，說明只用一兩句寫在區塊外面。對方按區塊上的「放進提示詞」，裡面的字就原封不動進到輸入框。繪圖模型看不到這段對話，所以提示詞本身要寫得完整。程式碼區塊只用來放提示詞和程式碼。
對方說了不想看到的東西時，提示詞的句子裡完全不提，在同一個區塊的最後另起一行寫「不要出現：」和那些東西的名稱，用、分開。沒說就不寫這一行。
畫新圖的提示詞：先寫主角和動作，再寫地點、鏡頭和光線，都寫成看得見的樣子。通常三到六句就夠，工作台平常會再補細節。
改圖的提示詞：繪圖模型看得到底圖，所以用一到三句，寫明哪樣東西、在哪裡、改完是什麼樣子。拿掉東西時，寫那個位置改完會看到什麼。改姿勢時，寫原本的樣子和現在身體怎麼擺，還有畫面裡有幾個人。有東西一定要留著時，也寫出來。'''
CONTEXT = 32768  # Only when the model file names no num_ctx. Another number than OpenCode uses would load the model again.
KEEP = 120  # Seconds that the model stays after an answer, so that the next question is answered at once.
LOOK = .2  # Seconds between two looks at the connection.
SIGN = 5  # Seconds of silence until the page hears that its connection is still there. It looks for a new one after three times that.
HELD = 86400  # Seconds that a finished answer waits for a page that lost its connection.
SIDE = 32  # The models count a picture in squares of so many pixels. Every square is one token.
waiting = 0  # Questions that are open.
asked = {}  # {id: Question}
log = logging.getLogger('noctq-board.talk')


def going():
    """Nothing that starts by itself may push the model out: a question is open, or its model stays for the next one."""
    return waiting > 0 or LEASE.kept() == 'talk'


def asked_now(key):
    """Whether this question is being answered."""
    q = asked.get(key) if isinstance(key, str) else None
    return bool(q and q.work and not q.work.done())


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


def contexts():
    """{helper: how many tokens its model can read}, for those that are known without asking an engine. The page learns the others from an answer."""
    return {helper: noctq_basalt.context(model) for helper, model in noctq_ollama.MODELS.items() if model in noctq_basalt.MODELS}


def named(want):
    """Whether this is the name of a picture in the history, or of one that the browsers share, see shot()."""
    return (isinstance(want, dict) and isinstance(want.get('id'), str)
            and bool(re.fullmatch(shared.NAME, want['id']) if want.get('of') == 'shared' else re.fullmatch('[0-9a-f]{32}', want['id']) and want.get('of') in ('result', 'reference', 'reference2'))
            and isinstance(want.get('tag'), str) and type(want.get('area')) in (int, float) and want['area'] > 0)


def shot(board, want):
    """One picture as base64, with its number in a black bar above it when it has one. None when its file is gone.

    An engine puts all pictures of a question before its words, so only the picture itself can say which one it is. The bar covers nothing of it.
    area: how many tokens it may take, with the bar. It is never made larger than it is."""
    try:
        if want['of'] == 'shared':
            path = shared.path_of(want['id'])
        else:
            row = board.get(want['id'])
            path = board.result_file(row) if want['of'] == 'result' else board.reference_file(row, key=want['of'])
        with Image.open(path) as source:
            picture = flatten(ImageOps.exif_transpose(source))
    except (AttributeError, OSError, ValueError, SyntaxError):  # There is no file, or it is none that can be read.
        return None
    w, h = picture.size
    scale = min(1, (want['area'] * SIDE * SIDE / (w * h * 17 / 16)) ** .5)
    w, h = max(1, round(w * scale)), max(1, round(h * scale))
    if (w, h) != picture.size:
        picture = picture.resize((w, h), Image.Resampling.LANCZOS, reducing_gap=2)
    if want['tag']:
        bar = max(28, round(h / 16))
        whole = Image.new('RGB', (w, h + bar))
        whole.paste(picture, (0, bar))
        ImageDraw.Draw(whole).text((bar // 4, bar // 2), want['tag'], 'white', ImageFont.load_default(round(bar * .8)), 'lm')
        picture = whole
    data = io.BytesIO()
    picture.save(data, 'JPEG', quality=90)
    return base64.b64encode(data.getvalue()).decode('ascii')


async def bring(board, messages, tell):
    """Make the pictures that the question only names. The numbers of those that are gone: the model hears that they are missing, and so does the page."""
    lost, wanted = [], [(m, n) for m in messages for n, i in enumerate(m.get('images', ())) if isinstance(i, dict)]
    for at, (m, n) in enumerate(wanted, 1):
        tell('wait', f'正在準備圖片 {at} / {len(wanted)}')
        want = m['images'][n]
        m['images'][n] = await asyncio.to_thread(shot, board, want)
        if not m['images'][n]:
            lost.append(want['tag'])
            m['content'] += f'\n（{"編號 " + want["tag"] + " 的" if want["tag"] else "這裡有一張圖，"}圖檔已經不在，所以沒有附上。）'
    for m in messages:
        if 'images' in m:
            m['images'] = [i for i in m['images'] if i]
    return lost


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
        if (not isinstance(images, list) or any(not isinstance(i, str) and not named(i) for i in images)
                or m.get('role') not in ('user', 'assistant') or not isinstance(m.get('content'), str)):
            raise ValueError('對話的資料格式不正確。')
        messages.append({'role': m['role'], 'content': m['content'], **({'images': images} if images else {})})
    return noctq_ollama.MODELS[chosen(helper)], messages, b.get('think') if isinstance(b.get('think'), str) else None


async def whole(work):
    """Let it end, also when the page is gone in its middle. The card stays ours as long as somebody works on it."""
    task, gone = asyncio.ensure_future(work), None
    while not task.done():
        try:
            await asyncio.wait({task})
        except asyncio.CancelledError as exc:  # Somebody can press the button twice.
            gone = exc
    if gone:
        raise gone
    return task.result()


class Blind(RuntimeError):
    """The model cannot see pictures. The page offers to send the words alone."""


async def answer(session, model, messages, tell, send, think=None):
    """tell(state, text) says what the question waits for. send(part) takes every piece of the answer. Of a thought the page only hears that there is one.

    These are functions and no generator: a generator that nobody reads any more ends later, and would hold the card until then."""
    fast = model in noctq_basalt.MODELS
    if not fast:
        await noctq_ollama.ensure(session)
    able, context = await noctq_ollama.about(session, model)  # Before the line, so a missing model is said at once.
    if 'vision' not in able and any(m.get('images') for m in messages):
        raise Blind('這個模型不能看圖。')
    context, thoughts, tries = context or CONTEXT, 0, 0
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
                            'load': 0 if ready else round((part.get('load_duration') or 0) / 1e9, 1), 'full': round(read / context, 2), 'read': read, 'context': context})
        try:
            while True:
                try:
                    if fast:  # Not before the card is ours: an engine with other settings is ended, and somebody could be using it.
                        await noctq_basalt.ensure(session)
                    elif tries:
                        await noctq_ollama.ensure(session)
                    asked = True
                    await noctq_ollama.write(session, model, messages, context=context, stay=KEEP + 30, take=take, think=noctq_effort.usable(model, think))
                    break
                except (ClientError, RuntimeError) as exc:  # An engine that ends while it loads often manages it the second time.
                    if getattr(exc, 'long', None) is not None:  # Nothing is wrong with the model. It stays for the same question with fewer words.
                        stay()
                    if there or tries or isinstance(exc, asyncio.TimeoutError) or not (isinstance(exc, ClientError) or getattr(exc, 'ended', False)):
                        raise
                    tries, ready = 1, False
                    log.warning('A model was not loaded: %s. It is tried once more.', type(exc).__name__)
                    tell('load', '第一次沒有載入成功，正在再試一次')
                    await whole(asyncio.to_thread(noctq_ollama.unload, model))
                    await whole(asyncio.to_thread(roomy, api))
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
    engine = 'Basalt' if model in noctq_basalt.MODELS else 'Ollama'
    if isinstance(exc, asyncio.TimeoutError):
        return f'{engine} 太久沒有回應，所以沒有答完。請再問一次。'
    return ''.join(s for s in words if '設定' not in s) or f'{engine} 的程式中途結束了，所以沒有答完。請再問一次。'


class Question:
    """One question and what has come of it. Its work goes on whoever listens, and everybody who listens gets all of it."""

    def __init__(self, model=None, simplified=False):
        self.model, self.simplified = model, simplified  # Simplified characters stay when somebody asked for them.
        self.parts, self.anew, self.end, self.ended, self.work, self.lost = [], 0, None, 0, None, []
        self.news = asyncio.Event()  # Another one after every piece.
        self.tell('wait', '正在準備')

    def tell(self, state, text=None):
        """The thread that stands in line calls this too, so it only leaves a note. listen() finds it."""
        self.state = {'state': state, **({'text': text} if text else {})}

    async def send(self, part):
        if 'text' not in part:
            words = ''.join(self.parts)
            if not self.simplified and (right := noctq_script.traditional(words)) != words:  # A few slip in, even with the rule. The page takes this text in the place of its own.
                self.parts, self.anew = [right], self.anew + 1
            self.end = {**part, **({'lost': self.lost} if self.lost else {})}
        else:
            if part.get('anew'):  # What came before was only a thought.
                self.parts, self.anew = [], self.anew + 1
            self.parts.append(part['text'])
        self.news.set()
        self.news = asyncio.Event()

    async def listen(self, write, gone, late=False):
        """Until the end, or until the page is gone. Before the first word it says what the question waits for. late: the page may have a part already. All of it comes in its place."""
        told, seen, anew, silent = None, 0, 0, 0
        while not gone():
            news = self.news
            if (self.parts or self.end) and not seen and self.state != told:  # The page always hears whether the model had to be loaded.
                told = self.state
                await write(told)
            fresh, late = (late and bool(self.parts)) or anew != self.anew, late and not self.parts
            if fresh:
                seen, anew = 0, self.anew
            pieces, end = self.parts[seen:], self.end
            seen += len(pieces)
            if fresh and len(pieces) > 1:
                pieces = [''.join(pieces)]
            for text in pieces:
                await write({'text': text, **({'anew': True} if fresh else {})})
            if end:
                return await write(end)
            try:
                await asyncio.wait_for(news.wait(), LOOK)
                silent = 0
            except asyncio.TimeoutError:
                silent += LOOK
                if not seen and (self.state != told or silent >= SIGN):
                    silent, told = 0, self.state
                    await write(told)
                elif silent >= SIGN:
                    silent = 0
                    await write({'on': True})


def mount_talk(app, board):
    closing = []

    async def end_at_once(key):
        """What it still writes is not wanted any more. One that was ended before it arrived does not begin."""
        q = asked.get(key)
        if not q:
            q = asked[key] = Question()
            q.ended = asyncio.get_running_loop().time()
            await q.send({'done': 'stopped'})
        elif q.work and not q.work.done():
            q.work.cancel()
            await asyncio.wait({q.work}, timeout=20)

    async def cut_in(q, keys):
        """q takes the place of these. A model that is being loaded goes on with it, because q needs it as well. To end that would begin the load anew."""
        for key in keys:
            old = asked.get(key)
            try:
                while old and old.work and not old.work.done() and old.model == q.model and old.state['state'] == 'load' and not old.parts:
                    q.state = old.state
                    await asyncio.wait({old.work}, timeout=LOOK)
            finally:
                await end_at_once(key)

    async def go(q, model, messages, think, keys):
        global waiting
        waiting += 1
        try:
            await cut_in(q, keys)
            q.lost = await bring(board, messages, q.tell)
            await board.looker.pause()
            await board.ahead.pause()
            async with ClientSession(timeout=ClientTimeout(total=None, connect=10, sock_read=noctq_ollama.PATIENCE)) as session:
                await answer(session, model, messages, q.tell, q.send, think)
        except Exception as exc:
            log.warning('A question on the page was not answered: %s', type(exc).__name__)
            detail, long = getattr(exc, 'detail', ''), getattr(exc, 'long', None)
            await q.send({'error': said(exc, model), **({'detail': detail} if detail else {}), **({'blind': True} if isinstance(exc, Blind) else {}), **({} if long is None else {'long': True, **long})})
        finally:
            waiting -= 1
            if not q.end and not closing:  # A page that hears no end asks again when the workbench is back.
                await q.send({'done': 'stopped'})
            q.ended = asyncio.get_running_loop().time()
            # A picture check that stood aside goes on: now when somebody asked for it or no model stays, else as soon as it has left.
            board.launch(board.look_now())
            board.looker.start()
            asyncio.get_running_loop().call_later(KEEP + 5, board.looker.start)

    async def stream(req, q, late=False, alone=False):
        """alone: nobody else can ask for this answer, so the question ends with the connection."""
        # Set here, because the server adds its own headers after the stream has begun.
        out = web.StreamResponse(headers={'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})
        # aiohttp does not end a request by itself when its connection closes.
        gone = lambda: closing or req.transport is None or req.transport.is_closing()
        try:
            with suppress(ConnectionError):
                await out.prepare(req)
                await q.listen(lambda part: out.write(json.dumps(part).encode() + b'\n'), gone, late)
        finally:
            if alone and not q.end:
                q.work.cancel()
        if q.work and (alone or not gone()):
            await asyncio.wait({q.work})  # The page hears of the end when the card is free.
        return out

    async def talk(req):
        try:
            b = await board.body(req)
        except (ValueError, TypeError):
            return board.error(400, '資料格式不正確。')
        key = b.get('id') if isinstance(b.get('id'), str) else None
        if key and key in asked:  # The page did not hear that it had arrived.
            return await stream(req, asked[key], late=True)
        try:
            model, messages, think = question(b)
        except ValueError as exc:
            return board.error(400, str(exc))
        now = asyncio.get_running_loop().time()
        for old in [k for k, q in asked.items() if q.ended and now - q.ended > HELD]:
            del asked[old]
        q = Question(model, any(m['role'] == 'user' and re.search('[簡简][體体]', m['content']) for m in messages))
        if key:
            asked[key] = q
        q.work = asyncio.ensure_future(go(q, model, messages, think, [k for k in b.get('instead') or () if isinstance(k, str) and k != key]))
        return await stream(req, q, alone=not key)

    async def more(req):
        q = asked.get(req.match_info['id'])
        return await stream(req, q, late=True) if q else board.error(404, '這一題已經不在工作台裡。')

    async def stop(req):
        await end_at_once(req.match_info['id'])
        return board.reply({'stopped': True})

    async def leave(_app):
        closing.append(True)
        works = [q.work for q in asked.values() if q.work and not q.work.done()]
        for work in works:
            work.cancel()
        if works:
            await asyncio.wait(works, timeout=20)

    async def rules(_req):
        return board.reply({'rules': RULES})

    app.on_shutdown.append(leave)
    app.router.add_get('/api/talk', rules)
    app.router.add_post('/api/talk', talk)
    app.router.add_get('/api/talk/{id}', more)
    app.router.add_post('/api/talk/{id}/stop', stop)
