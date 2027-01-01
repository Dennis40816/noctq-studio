"""Ask a local language model that can see pictures.

The built-in one is the text model that ComfyUI loads for every picture. It needs no second model and no second
service. Others can take its place when the user asks for it. Another text encoder in ComfyUI, such as an
uncensored one, costs one more load. A larger model in Ollama or in Basalt cannot share the graphics card with the
image model, so every question costs an unload and a reload.
"""
import asyncio
import io
import json
import uuid
from contextlib import contextmanager
from contextvars import ContextVar
from functools import partial

from PIL import Image

import noctq_basalt
import noctq_effort
import noctq_names
import noctq_ollama
import noctq_record
import noctq_steps
import noctq_stop
from noctq_comfy import ComfyError, api, beside, clear_staged, finished, upload
from noctq_config import CONFIG
from noctq_gpu import HELPER_WAIT, IMAGE_WAIT, LEASE, admit_gpu, image_slot, release_memory
from noctq_graph import node
from noctq_lease import Together
from noctq_live import hears, settled  # noqa: F401  The writer takes settled() from here.

BUILT_IN, OTHER_CLIP, OLLAMA, BASALT = 'builtin', 'clip', 'ollama', 'basalt'
WRITER = '30'
NEXT_ROUND = 60  # Seconds that a large model stays after an answer that was only shown, because the next question often follows.
_there = ContextVar('noctq_large_model_that_is_loaded', default=None)
_think = ContextVar('noctq_how_much_it_thinks', default=None)
at_work = ContextVar('noctq_a_model_is_at_work', default=None)  # Called with False when a question may still have to wait, and with True as soon as a model gets it.
listens = ContextVar('noctq_somebody_hears_the_answer', default=None)  # Called with every piece of the answer of a large model as it comes, see Live.heard(). Only ask() looks here. The writer of a picture has hears.
TOGETHER = Together(LEASE)
SEED = 7  # The same question about the same picture gets the same answer.


def current(name):
    """A large model has a longer name as long as it is not the main one. Whatever was kept with that name still means the same model."""
    return OLLAMA if CONFIG.vision_model and name == f'{OLLAMA}:{CONFIG.vision_model}' else name


def still(name):
    """For what the settings of a training remember. A model of Ollama that is no longer in the settings file gives its place to the
    first one on Basalt, as where nobody chose, or else to the first large one that is left. A question that names such a model gets
    an error instead: nobody else answers in its name."""
    name = current(name)
    gone = isinstance(name, str) and name.partition(':')[0] == OLLAMA and name not in CONFIG.large
    return next((quick for quick in CONFIG.large if quick.startswith(BASALT + ':')), next(iter(CONFIG.large), name)) if gone else name


def chosen(name):
    """Check the helper that the page asked for."""
    name = current(name)
    if name in (None, BUILT_IN):
        return BUILT_IN
    if name == OTHER_CLIP:
        if not CONFIG.helper_clip:
            raise ValueError('還沒有設定第二個文字模型。請在 noctq.local.json 填入 helper_clip，或改用 Qwen3-VL 8B · ComfyUI。')
        return OTHER_CLIP
    if name in noctq_ollama.MODELS:
        return name
    if name.startswith(BASALT + ':'):
        raise ValueError('設定裡沒有這個 Basalt 模型。請改選別的模型。')
    if name != OLLAMA:
        raise ValueError('不支援的模型。')
    raise ValueError('還沒有設定 Ollama 模型。請在 noctq.local.json 填入 vision_model，或改用 Qwen3-VL 8B · ComfyUI。')


def is_large(helper):
    """One of the models in Ollama or Basalt. There can be several. None is the built-in one."""
    return isinstance(helper, str) and helper.partition(':')[0] in (OLLAMA, BASALT)


def at_once(helper):
    """How many questions this helper answers at the same time. Only Basalt has room for several."""
    model = noctq_ollama.MODELS.get(current(helper)) if is_large(helper) else None
    return noctq_basalt.at_once(model) if model in noctq_basalt.MODELS else 1


def text_graph(system, text, seed, *, helper=BUILT_IN, pictures=(), temperature, tokens, look):
    """look: megapixels of the copy that the model sees. Without a system nothing is added: ComfyUI would put a rule of its own there, unless the whole turn is written out."""
    sampling = {'temperature': temperature, 'top_k': 20, 'top_p': .8, 'min_p': 0.0, 'repetition_penalty': 1.05, 'presence_penalty': 0.0, 'seed': seed}
    # The built-in loader is the same as in the picture graph, so ComfyUI loads the text model once for both.
    graph = {'2': node('CLIPLoader', clip_name=CONFIG.helper_clip if helper == OTHER_CLIP else CONFIG.clip, type='qwen_image', device='default'),
             '29': node('PrimitiveStringMultiline', value=system)}
    seen = {}
    for number, name in enumerate(pictures, 1):
        # A small copy shows enough, and every extra pixel is more text to read.
        graph[f'{40 + number}'] = node('LoadImage', image=name)
        graph[f'{50 + number}'] = node('ImageScaleToTotalPixels', image=[f'{40 + number}', 0], upscale_method='area', megapixels=look, resolution_steps=32)
        seen[f'images.image{number}'] = [f'{50 + number}', 0]
    if not system:
        text = f'<|im_start|>user\n{"<|vision_start|><|image_pad|><|vision_end|>" * len(pictures)}{text}<|im_end|>\n<|im_start|>assistant\n'
    graph[WRITER] = node('TextGenerateV2', clip=['2', 0], prompt=text, max_length=tokens, thinking=False,
                         use_default_template=True, mtp='off', system_prompt=['29', 0], sampling_mode='on', **seen,
                         **{'sampling_mode.' + k: v for k, v in sampling.items()})
    graph['31'] = node('PreviewAny', source=[WRITER, 0])
    return graph


def _generate(*args, **options):
    record, *_ = finished(beside(text_graph(*args, **options)))
    answer = (record.get('outputs', {}).get('31', {}).get('text') or [''])[0]
    return answer if isinstance(answer, str) else ''


def json_part(answer):
    """The JSON object inside an answer, as strict JSON. The model may add a code fence or raw line breaks."""
    start, end = answer.find('{'), answer.rfind('}')
    try:
        return json.dumps(json.loads(answer[start:end + 1], strict=False), ensure_ascii=False)
    except ValueError:
        return ''


def smaller(picture, look):
    """A picture as PNG, at the size that the built-in model would see. picture is a path or an open file."""
    with Image.open(picture) as source:
        image = source.convert('RGB')
    scale = (look * 1024 ** 2 / (image.width * image.height)) ** .5
    if scale < 1:
        image = image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))), Image.Resampling.LANCZOS)
    data = io.BytesIO()
    image.save(data, 'PNG', compress_level=1)
    return data.getvalue()


async def stoppable(work):
    """Run it, and end it when the user stops the job. What is done already counts: whoever asked has to know that the model is still there. The next question or the picture notices the stop."""
    task = asyncio.ensure_future(work)
    try:
        while not (await asyncio.wait({task}, timeout=.3))[0]:
            noctq_stop.check()
        return task.result()
    finally:
        if not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)


@contextmanager
def thinking(level):
    """How much a large model thinks about every question in here, see noctq_effort. None: as little as it can."""
    token = _think.set(level)
    try:
        yield
    finally:
        _think.reset(token)


@contextmanager
def one_text():
    """All the questions of one text. A large model is loaded for the first one, and is gone at the end, before the picture starts."""
    if _there.get() is not None:
        yield  # Part of a longer one, which ends it.
        return
    there = []
    token = _there.set(there)
    try:
        yield
    finally:
        _there.reset(token)
        for model in there:
            noctq_steps.told.get()('load', noctq_steps.IMAGE)  # What comes next needs the picture models back. They come as soon as this one has left.
            noctq_ollama.unload(model)


def still_there():
    """Whether the large model of the text that is written now is loaded. It leaves with a question that is given up in its middle."""
    return bool(_there.get())


@contextmanager
def shown_text(helper, wait=IMAGE_WAIT):
    """The card for a text of a large model that is only shown. The model stays for a moment. Whoever else asks for the card ends that at once."""
    with LEASE.hold('vision', wait=wait, check=noctq_stop.check, uses=noctq_names.helper(helper)) as held:
        if not held.warm:
            admit_gpu(api)
        there = [held.model] if held.model else []
        token = _there.set(there)
        try:
            yield
        finally:
            _there.reset(token)
            if there:
                held.keep(NEXT_ROUND, lambda: noctq_ollama.unload(there[0]), there[0])


def ask_during_job(system, text, *, helper, pictures=(), schema=None, **how):
    """For a picture job, in its own thread. The job already holds the card. pictures are names in ComfyUI's input folder.
    schema: only a large model is held to it, see structured()."""
    with LEASE.using(noctq_names.helper(current(helper), bool(pictures))), noted(system, text, helper, len(pictures), **how) as q:
        return q.answered(*_ask_during_job(q, system, text, helper=helper, pictures=pictures, schema=schema, **how))


SHAPED = '\n\nThink first. Then finish with one JSON object of this JSON schema and nothing after it:\n{}'


def structured(system, text, shape, *, helper, think=None, pictures=(), seed=SEED, temperature=0, tokens=6000, look=1.0):
    """ask_during_job() for a large model, whose answer is a JSON object of this shape. Returns it, or raises NoObject when there is none to read.

    think: as much as thinking() says it for other questions. A model that thinks first is told the shape in words, because the engine would hold its thought to it too.
    Nobody who listens to the words of a picture hears this answer. It is no text."""
    model = noctq_ollama.MODELS.get(current(helper))
    level, quiet = noctq_effort.usable(model, think), hears.set(None)
    try:
        with thinking(level):
            answer = ask_during_job(system, text + SHAPED.format(json.dumps(shape, ensure_ascii=False)) if level else text, helper=helper, pictures=pictures, schema=None if level else shape,
                                    seed=seed, temperature=temperature, tokens=tokens, look=look)
    finally:
        hears.reset(quiet)
    return last_object(answer, shape['required'][0])


class NoObject(ValueError):
    """The answer came, and nobody can read it. Another try may bring a better one."""


def last_object(answer, key):
    """The last JSON object of an answer that has this key. A model that thinks aloud may write one twice, or add a word after it."""
    found, at = None, 0
    while (at := answer.find('{', at)) >= 0:
        try:
            value, end = json.JSONDecoder(strict=False).raw_decode(answer, at)
        except (ValueError, RecursionError):  # The second one: a row of opening brackets without an end.
            at += 1
            continue
        if key in value:
            found = value
        at = end
    if found is None:
        raise NoObject(f'no JSON object with {key}')
    return found


def noted(system, text, helper, pictures, *, seed, temperature, tokens, look=None):
    """Keep this question with the picture that it is for, see noctq_record. What is only settled on the way to the model is told with really()."""
    return noctq_record.question(system, text, noctq_names.HELPERS.get(current(helper) or BUILT_IN, helper), pictures, temperature=temperature, seed=seed, tokens=tokens, look=look if pictures else None)


def _ask_during_job(q, system, text, *, helper, seed, pictures, temperature, tokens, look, schema=None):
    """(answer, whether it is whole). ComfyUI does not say when an answer was cut off."""
    if live := hears.get():
        live.asks(bool(pictures))
    if not is_large(helper):
        if live:  # ComfyUI gives the whole answer at once.
            live.ready()
        return _generate(system, text, seed, helper=helper, pictures=pictures, temperature=temperature, tokens=tokens, look=look), True
    model = noctq_ollama.MODELS.get(current(helper))
    if not model:  # The settings changed while the job waited in line.
        raise RuntimeError('這個模型已經不在設定裡。請改選別的模型。')
    there = _there.get()
    if there != [model]:
        noctq_steps.told.get()('load', current(helper))
        if live:
            live.tell('load', helper=current(helper))
    elif live:
        live.ready()
    if not there:
        release_memory(api)
    elif there != [model]:
        noctq_ollama.unload(there.pop())
    shown, think = [smaller(CONFIG.comfy_input / name, look) for name in pictures], noctq_effort.usable(model, _think.get())
    q.really(think=think)

    def begun():
        noctq_steps.told.get()('write', current(helper))
        if live:
            live.ready()
    try:
        answer, done = asyncio.run(stoppable(noctq_ollama.chat(system, text, model=model, pictures=shown, temperature=temperature, seed=seed, tokens=tokens, context=room(think), keep=there is not None, think=think, begun=begun, **({'schema': schema} if schema else {}), **({'heard': live.heard} if live else {}))))
    except noctq_effort.TooLong:
        if there is not None:
            there[:] = [model]
        noctq_steps.told.get()('failed')
        raise
    except BaseException as exc:
        if there:
            there.clear()  # chat() has unloaded it.
        if isinstance(exc, (RuntimeError, OSError, ValueError, asyncio.TimeoutError)):  # Not when somebody stopped it.
            noctq_steps.told.get()('failed')
        raise
    if there is not None:
        there[:] = [model]
    return answer, done


def room(think, context=8192):
    """The context of a question whose answer is thought through, or of any other one."""
    return context + noctq_effort.ROOM if think else context


def _ask_comfy(system, text, png, tokens, look, helper, seed, temperature):
    uid = uuid.uuid4().hex
    try:
        with image_slot(api, uses=noctq_names.helper(helper, bool(png))):
            noctq_stop.check()
            if tell := at_work.get():
                tell(True)
            return _generate(system, text, seed, helper=helper, pictures=[upload(png, uid)] if png else (), temperature=temperature, tokens=tokens, look=look)
    finally:
        if png:
            clear_staged(uid)


async def ask(system, text, *, helper, png=None, schema=None, tokens=600, look=.8, context=8192, timeout=140, stage=lambda name: None, seed=SEED, temperature=.2, keep=0, odds=None, first=None, think=None, seat=None):
    """Return (answer, finished). With a schema the answer is strict JSON. Cancelling the call frees the card.

    keep: seconds that a large model stays for the next question, for a run of many. Such a run also waits longer for the card. Without it one that is asked alone stays for NEXT_ROUND.
    LEASE.cool() ends it early, and so does everybody else who asks for the card. The models in ComfyUI stay by themselves.
    odds, first: see noctq_ollama.chat(). The models in ComfyUI answer with the words, and always read the picture again.
    think: how much a large model thinks first, or what thinking() says. The models in ComfyUI cannot.
    seat: who asks, when several ask at the same time. See noctq_basalt.chat() and at_once(). For any other model it changes nothing."""
    with noted(system, text, helper, int(bool(png)), seed=seed, temperature=temperature, tokens=tokens, look=look) as q:
        answer, done = await _ask(q, system, text, helper, png, schema, tokens, look, context, timeout, stage, seed, temperature, keep, odds, first, think, seat)
        return q.answered(answer, done), done


async def _ask(q, system, text, helper, png, schema, tokens, look, context, timeout, stage, seed, temperature, keep, odds, first, think, seat):
    if tell := at_work.get():
        await asyncio.to_thread(tell, False)
    if is_large(helper):
        model = noctq_ollama.MODELS[helper]
        think = noctq_effort.usable(model, think or _think.get())
        q.really(think=think)
        stage('gpu')
        together = seat is not None and model in noctq_basalt.MODELS
        stays = keep or (0 if together else NEXT_ROUND)
        card = partial(TOGETHER.hold_async, keep=keep, free=partial(noctq_ollama.unload, model)) if together else LEASE.hold_async
        async with card('vision', wait=IMAGE_WAIT if keep else HELPER_WAIT, uses=noctq_names.helper(helper, bool(png)), model=model) as held:
            if not held.warm:
                try:
                    there = await asyncio.to_thread(noctq_ollama.there, model)  # Then the last run of the training page left it for this one.
                except asyncio.CancelledError:  # And nobody else looks after it any more.
                    if await asyncio.to_thread(noctq_ollama.there, model):
                        await asyncio.to_thread(noctq_ollama.unload, model)
                    raise
                if not there:
                    await asyncio.to_thread(admit_gpu, api)
            elif held.model not in (None, model):
                await asyncio.to_thread(noctq_ollama.unload, held.model)
            stage('analyze')
            late, heard = None, listens.get() if not odds or model in noctq_basalt.MODELS else None  # Ollama weighs its words only in an answer that comes in one piece.
            if tell:
                tell(True)  # Without a wait: a cancel in it would leave a model behind that nobody looks after.
            try:
                answer, complete = await noctq_ollama.chat(system, text, model=model, pictures=[png] if png else (), schema=schema, tokens=tokens, context=room(think, context), timeout=max(timeout, noctq_ollama.PATIENCE),
                                                           temperature=temperature, seed=seed, keep=bool(stays), odds=odds, first=first, think=think, **({'begun': lambda: None, 'heard': heard} if heard else {}), **({'seat': seat, 'spoiled': TOGETHER.spoil} if together else {}))
            except noctq_effort.TooLong as exc:
                late = exc  # Told when the card is given back, because the model stays as after an answer.
            if not together:
                held.keep(stays, lambda: noctq_ollama.unload(model), model)
        if late:
            raise late
    else:
        stage('analyze')
        if schema:
            system += ' Answer with one JSON object. Its keys are exactly: ' + ', '.join(schema['required']) + '.'
            q.really(system)
        handle = noctq_stop.Generation(uuid.uuid4().hex, noctq_stop.current.get())
        token = noctq_stop.current.set(handle)
        try:
            answer, complete = await asyncio.to_thread(_ask_comfy, system, text, png, tokens, look, helper, seed, temperature), True
        except asyncio.CancelledError:
            handle.request()
            raise
        finally:
            noctq_stop.current.reset(token)
    if not answer.strip():
        raise ComfyError('本機模型的回覆是空白的，請再試一次。')
    if schema:
        # An answer that was cut off has no closing brace, so nothing is left of it here.
        answer = json_part(answer)
    return answer.strip(), complete and bool(answer)
