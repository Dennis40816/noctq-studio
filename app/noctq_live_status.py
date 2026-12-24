"""Read-only, local resource status. No prompts, job identifiers or image paths."""
import asyncio
import copy
import datetime
import json
import re
import time
from aiohttp import ClientError, ClientSession, ClientTimeout
import noctq_memory
import noctq_nvml
from noctq_config import CONFIG
from noctq_gpu import LEASE
from noctq_names import MODEL_TAG

TTL = .8  # The open panel asks once per second.
TIMEOUT = 1.5
LOCAL = .3  # Ollama answers in a few milliseconds. A closed port on Windows says nothing for two seconds.
MAX_BYTES = 2 * 1024 * 1024
QUEUE_URL = CONFIG.comfy_url + '/queue'
OLLAMA_URL = CONFIG.ollama_url + '/api/ps'
OTHER_URL = CONFIG.other_ollama_url and CONFIG.other_ollama_url + '/api/ps'
HEAVY = 1024  # MiB of another Ollama from which on it is worth a word.
BASALT_URL = CONFIG.basalt_url + '/health' if CONFIG.basalt_models else None
# Only fields that identify weights in known ComfyUI loaders; never inspect text nodes.
LOADERS = {
    'UNETLoader': ('unet_name',), 'CheckpointLoaderSimple': ('ckpt_name',),
    'CLIPLoader': ('clip_name',), 'DualCLIPLoader': ('clip_name1','clip_name2'),
    'VAELoader': ('vae_name',), 'LoraLoader': ('lora_name',),
    'LoraLoaderModelOnly': ('lora_name',), 'ControlNetLoader': ('control_net_name',),
    'DiffControlNetLoader': ('control_net_name',), 'ModelPatchLoader': ('name',),
}
MODEL_NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9._+ -]{0,159}\Z')
MODEL_EXT = ('.safetensors','.ckpt','.pt','.pth','.bin','.gguf')
_cache = None
_cache_time = 0.0
_flight = None

def _model_basename(value):
    if not isinstance(value,str) or len(value)>1024 or any(ord(c)<32 or ord(c)==127 for c in value):return None
    name=value.replace('\\','/').rsplit('/',1)[-1]
    return name if MODEL_NAME.fullmatch(name) and name.lower().endswith(MODEL_EXT) else None

def _ollama_basename(value):
    if not isinstance(value,str) or len(value)>1024 or any(ord(c)<32 or ord(c)==127 for c in value):return None
    name=value.replace('\\','/').rsplit('/',1)[-1]
    return name if MODEL_TAG.fullmatch(name) else None

def _queue_value(data):
    if not isinstance(data,dict):return None
    running,pending=data.get('queue_running'),data.get('queue_pending')
    if not isinstance(running,list) or not isinstance(pending,list) or len(running)+len(pending)>10000:return None
    names=set()
    for item in running:
        if not isinstance(item,(list,tuple)) or len(item)<3 or not isinstance(item[2],dict):continue
        graph=item[2]
        if len(graph)>2000:continue
        for node in graph.values():
            if not isinstance(node,dict):continue
            kind=node.get('class_type');keys=LOADERS.get(kind) if isinstance(kind,str) else None
            inputs=node.get('inputs')
            if not keys or not isinstance(inputs,dict):continue
            for key in keys:
                n=_model_basename(inputs.get(key))
                if n:names.add(n)
    return {'running':len(running),'pending':len(pending),'models':sorted(names)[:100]}

def _loaded_value(data):
    if not isinstance(data,dict) or not isinstance(data.get('models'),list) or len(data['models'])>1000:return None
    names=set()
    for model in data['models']:
        if isinstance(model,dict):
            name=_ollama_basename(model.get('name'))
            if name:names.add(name)
    return sorted(names)[:100]

def _outside(ps, gpu, loaded, free):
    """A program that uses the card without standing in our line, as {'model', 'mib'}, or None.

    ps: what the other Ollama has loaded. loaded: the names in our own one. free: nobody held the card a moment ago."""
    models = ps.get('models') if isinstance(ps,dict) else None
    size = lambda m: m['size_vram'] if type(m.get('size_vram')) is int else 0
    models = [m for m in models if isinstance(m,dict)] if isinstance(models,list) else []
    mib = sum(map(size,models)) >> 20
    if mib >= HEAVY:
        return {'model': _ollama_basename(max(models,key=size).get('name')) or '未知的模型', 'mib': mib}
    if free and not loaded and gpu and 0 < CONFIG.gpu_admission_mib < gpu['used_mib']:
        return {'model': None, 'mib': gpu['used_mib']}
    return None

def _both(ollama, basalt):
    """What the two engines have loaded. Unknown only when neither of them answers."""
    if not isinstance(basalt,dict) or basalt.get('status')!='ok':return ollama
    name=_ollama_basename(basalt.get('model')) if basalt.get('loaded') else None
    return sorted({*(ollama or ()),*((name,) if name else ())})

async def _gpu():
    value=await asyncio.to_thread(noctq_nvml.sample)
    if value and not MODEL_NAME.fullmatch(value['name'] or ''):value['name']=None
    return value

async def _get_json(session,url,seconds=TIMEOUT):
    if not url:return None
    try:
        async with session.get(url,allow_redirects=False,timeout=ClientTimeout(total=seconds)) as response:
            if response.status!=200:return None
            chunks=[];size=0
            async for part in response.content.iter_chunked(65536):
                size+=len(part)
                if size>MAX_BYTES:return None
                chunks.append(part)
            return json.loads(b''.join(chunks))
    except (ClientError,asyncio.TimeoutError,ValueError,UnicodeError,OSError):return None

async def _sample():
    global _cache,_cache_time
    free=False
    begun=time.monotonic()  # A closed port costs .3 s. Counted from the end, every second question would get the old numbers.
    try:
        # Before the memory is read: a job that just ended has emptied the card before it is free.
        free=(await asyncio.to_thread(LEASE.describe))['state']=='free'
        async with ClientSession(timeout=ClientTimeout(total=TIMEOUT),trust_env=False) as session:
            gpu,queue,loaded,other,basalt=await asyncio.gather(_gpu(),_get_json(session,QUEUE_URL),_get_json(session,OLLAMA_URL,LOCAL),_get_json(session,OTHER_URL,LOCAL),_get_json(session,BASALT_URL,LOCAL),return_exceptions=True)
    except Exception:
        gpu=queue=loaded=other=basalt=None
    if isinstance(gpu,BaseException):gpu=None
    if isinstance(queue,BaseException):queue=None
    there=_both(_loaded_value(loaded),basalt)
    result={'sampled_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'gpu':gpu,'memory':noctq_memory.sample(),'queue':_queue_value(queue),'loaded':there,'outside':_outside(other,gpu,there,free)}
    _cache=result;_cache_time=begun
    return result

def forget():
    """The next question gets fresh numbers."""
    global _cache
    _cache=None

async def snapshot():
    """Single-flight cache for less than a second. Unknown sources are null, never inferred from queue."""
    global _flight
    if _cache is not None and time.monotonic()-_cache_time<TTL:return copy.deepcopy(_cache)
    loop=asyncio.get_running_loop()
    if _flight is None or _flight.done() or _flight.get_loop() is not loop:
        _flight=loop.create_task(_sample())
    return copy.deepcopy(await asyncio.shield(_flight))
