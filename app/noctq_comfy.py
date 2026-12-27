"""Talk to the local ComfyUI: submit one graph and wait until ComfyUI says it ended.

The wait is not a stopwatch. A slow job is still our job, so it ends only when
ComfyUI reports a result, loses the job, stays unreachable, or passes HARD_LIMIT.
In the last case the job is cancelled, so no orphan keeps using the graphics card.
"""
import hashlib
import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
import uuid
from contextvars import ContextVar
from weakref import WeakValueDictionary

import noctq_record
import noctq_steps
import noctq_stop
from noctq_canvas import canvas, slot_names
from noctq_config import CONFIG
from noctq_gpu import used_vram_mib

POLL = .25
HARD_LIMIT = 900
UNREACHABLE_LIMIT = 90  # A restarted ComfyUI needs up to a minute to answer again.
# Windows may define a system proxy. Local traffic must never leave through it.
log = logging.getLogger('noctq-board')
sending = ContextVar('noctq_sending', default=None)  # Called with the exact words the image model gets.
# Whether a text and a check name the loaders of the last picture too, so that ComfyUI keeps its models. See beside(). It was never measured on a
# real card, so it is off: every graph names only what it needs itself. This line alone decides. NOCTQ_KEEPS_LAST=1 turns it on for one start, to measure it. The plan of the steps goes by it too.
KEEPS_LAST = os.environ.get('NOCTQ_KEEPS_LAST') == '1'
LOADERS = 'UNETLoader', 'CLIPLoader', 'VAELoader', 'LoraLoaderModelOnly'
_drawn = {}, []  # The loaders of the last picture and what dated() said of them, see beside().
_open = urllib.request.build_opener(urllib.request.ProxyHandler({})).open


class ComfyError(RuntimeError):
    """The message is written for the person at the workbench."""


class ComfyUnavailable(ComfyError):
    """HTTP 5xx. ComfyUI has a problem of its own, so the same question may work a moment later."""


class Unreachable(ComfyError):
    """It has not answered for UNREACHABLE_LIMIT seconds. It may still have the job."""


class Refused(ComfyError):
    """ComfyUI has no such model file or node, so it says the same about every other picture of a batch."""


class JobLost(ComfyError):
    """ComfyUI answers, but it no longer knows the job. It was restarted."""


def _explain_http(code, body):
    try:
        reply = json.loads(body)
    except ValueError:
        reply = {}
    if not isinstance(reply, dict):
        reply = {}
    if code >= 500:
        return ComfyUnavailable(f'ComfyUI 內部發生錯誤（HTTP {code}）。請稍後再試，詳細原因在 ComfyUI 的 log。')
    details = []
    errors = reply.get('node_errors')
    for node in (errors.values() if isinstance(errors, dict) else []):
        for item in node.get('errors', []) if isinstance(node, dict) else []:
            details.append(str(item.get('details') or item.get('message')))
    text = '；'.join(details) or str((reply.get('error') or {}).get('message', '') if isinstance(reply.get('error'), dict)
                                    else reply.get('error') or body)
    if 'not in [' in text or 'not in list' in text:
        return Refused('ComfyUI 找不到指定的模型檔。請執行 Setup-NoctQ.ps1 檢查模型。（' + text.split(' not in')[0][:160] + '）')
    if 'does not exist' in text and 'ode' in text:
        return Refused('ComfyUI 缺少需要的節點，請確認 ComfyUI 版本。（' + text[:160] + '）')
    return ComfyError(f'ComfyUI 不接受這次請求（HTTP {code}）：' + text[:300])


def explain_status(status):
    """Turn ComfyUI's execution record into one sentence. The log gets the error and its traceback."""
    for item in (status or {}).get('messages', []) if isinstance(status, dict) else []:
        if not isinstance(item, (list, tuple)) or len(item) != 2 or not isinstance(item[1], dict):
            continue
        kind, data = item
        if kind == 'execution_interrupted':
            return ComfyError('這次生圖在 ComfyUI 被中斷，沒有產生成品。')
        if kind == 'execution_error':
            text = str(data.get('exception_message', '')).strip()
            where = str(data.get('node_type', ''))
            # The record also holds current_inputs. Leave those out, because they contain the prompt.
            log.warning('ComfyUI failed in %s: %s: %s\n%s', where, data.get('exception_type'), text,
                        ''.join(map(str, data.get('traceback') or []))[-4000:])
            if 'OutOfMemory' in str(data.get('exception_type', '')) or 'out of memory' in text.lower():
                return ComfyError(f'顯存不足，ComfyUI 在 {where or "執行"} 步驟停止。請關閉其他占用顯卡的程式，或改用較小的尺寸。')
            return ComfyError(f'ComfyUI 在 {where or "執行"} 步驟失敗：{text[:240] or "未提供原因"}')
    return ComfyError('ComfyUI 結束了這次工作，但沒有產生圖片。')


def api(route, data=None, *, timeout=10):
    request = urllib.request.Request(CONFIG.comfy_url + route, data=None if data is None else json.dumps(data).encode(),
                                     headers={'Content-Type': 'application/json'})
    try:
        with _open(request, timeout=timeout) as reply:
            raw = reply.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        raise _explain_http(exc.code, exc.read(20000).decode(errors='replace')) from exc


def staged_name(uid, slot, kind='png'):
    """Fixed for each job, so our own files can be found again without a list. Receipts expect 32 hex digits."""
    return hashlib.sha256(f'noctq staged {uid} {slot}'.encode()).hexdigest()[:32] + '.' + kind


def clear_staged(uid):
    """Delete the pictures of one job from ComfyUI's input folder. No other file can match."""
    for slot in range(1, 65):  # 3 and 4 belong to a pose, see edit() in noctq_reference.py.
        try:
            for kind in ('png', 'mp4'):
                (CONFIG.comfy_input / staged_name(uid, slot, kind)).unlink(missing_ok=True)
        except OSError as exc:
            log.warning('Could not delete a staged picture: %s', exc)


def upload(png, uid=None, slot=1, kind='png'):
    """Stage one PNG in ComfyUI's input folder, or a video with kind='mp4': ComfyUI reads nothing outside of that folder. Without a uid the name is random and the caller cleans up."""
    boundary = uuid.uuid4().hex
    name = staged_name(uid, slot, kind) if uid else uuid.uuid4().hex + '.' + kind
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\n'
            f'Content-Type: {"image/png" if kind == "png" else "video/mp4"}\r\n\r\n').encode() + png + f'\r\n--{boundary}--\r\n'.encode()
    request = urllib.request.Request(CONFIG.comfy_url + '/upload/image', data=body,
                                     headers={'Content-Type': f'multipart/form-data; boundary={boundary}'})
    with _open(request, timeout=20) as reply:
        return json.load(reply)['name']


def node(kind, **inputs):
    return {'class_type': kind, 'inputs': inputs}


def queued(pid):
    queue = api('/queue')
    return any(len(row) > 1 and row[1] == pid for key in ('queue_running', 'queue_pending') for row in queue.get(key, []))


_about = {}  # What ComfyUI told about each kind of node, and when.
ABOUT_LASTS = 600  # Seconds. Another ComfyUI may be there after that.


def about(kinds):
    """What ComfyUI tells about these kinds of nodes. Only a restart can change that, so it is not asked for every picture."""
    now = time.monotonic()
    for kind in kinds:
        if kind not in _about or now - _about[kind][0] > ABOUT_LASTS:
            _about[kind] = now, api('/object_info/' + kind, timeout=3)[kind]
    return {kind: _about[kind][1] for kind in kinds}


def samplers():
    """The samplers and the schedules that the installed ComfyUI knows, by its own names."""
    need = about(['KSampler'])['KSampler']['input']['required']
    listed = [rule[0] if isinstance(rule[0], list) else rule[1]['options'] for rule in (need['sampler_name'], need['scheduler'])]  # A newer ComfyUI has the list in the second place.
    return {'samplers': [str(v) for v in listed[0]], 'schedules': [str(v) for v in listed[1]]}


def picture_room():
    """How many pictures one job can have, by the inputs that the node of the installed ComfyUI names: image_1, image_2 and so on. None when nobody says.

    Asked anew each time and not kept as in about(): a job is refused by it, and ComfyUI may have been updated a minute ago."""
    kind = 'TextEncodeMingImageEdit'
    try:
        inputs = api('/object_info/' + kind, timeout=3)[kind]['input']
        names = slot_names({**inputs.get('optional', {}), **inputs.get('required', {})}['images'][1]['template'])
    except (OSError, ValueError, KeyError, TypeError, IndexError, ComfyError):
        return None
    room = 0
    while f'image_{room + 1}' in names:
        room += 1
    return room or None


def shown(graph, pid):
    """What the ComfyUI page needs to open this job from its queue. ComfyUI also writes it into the PNG."""
    try:
        return {'extra_pnginfo': {'workflow': canvas(graph, about({n['class_type'] for n in graph.values()}), pid)}} if graph else {}
    except Exception as exc:  # The picture matters more than a look at its nodes.
        log.warning('This job cannot be opened in the ComfyUI page: %r', exc)
        return {}


def drawing(jid):
    """The graph of the picture that ComfyUI draws or will draw for this board job. None when it has none."""
    queue = api('/queue')
    for row in queue.get('queue_running', []) + queue.get('queue_pending', []):
        # A job may first ask the text model for better words. Only a graph that saves a picture is the one to show.
        if row[3].get('client_id') == jid and any(n['class_type'] == 'SaveImage' for n in row[2].values()):
            return {key: {part: n[part] for part in ('class_type', 'inputs')} for key, n in row[2].items()}
    return None


def submit(graph, *, clock=time.monotonic, sleep=time.sleep):
    """Send the job once and return its id. Without a clear answer, look for the job. Never send it twice."""
    pid = str(uuid.uuid4())
    extra = {'preview_method': 'latent2rgb', noctq_steps.MARK: True, **shown(graph, pid)}
    try:
        # ComfyUI sends a small picture after every step. It costs no model time.
        return api('/prompt', {'prompt': graph, 'client_id': noctq_stop.job_id(), 'prompt_id': pid,
                               'extra_data': extra})['prompt_id']
    except ComfyUnavailable as exc:
        problem = exc
    except ComfyError:
        raise
    except (OSError, ValueError, KeyError, TypeError) as exc:
        if isinstance(getattr(exc, 'reason', None), ConnectionRefusedError):
            raise  # Nothing listens there, so nothing was sent.
        problem = exc
    log.warning('No clear answer to /prompt (%r). Looking for the job.', problem)
    last_contact, missing = clock(), 0
    while missing < 5:
        if noctq_stop.closing.is_set():
            raise noctq_stop.Detached()
        try:
            # The queue first: a job can move from the queue to the history, but not back.
            if queued(pid) or pid in api('/history/' + pid):
                return pid
            missing, last_contact = missing + 1, clock()
        except (OSError, ValueError, ComfyUnavailable):
            if clock() - last_contact > UNREACHABLE_LIMIT:
                break
        sleep(1)
    raise ComfyError('ComfyUI 沒有收到這張圖，佇列與歷史裡都找不到。請重新送出。')


_bells = WeakValueDictionary()  # One for every graph that somebody waits for.


def over(pid):
    """ComfyUI said that this graph is over, so the next look need not wait for POLL. Nothing depends on this message."""
    if bell := _bells.get(pid):
        bell.set()


def wait_for(pid, *, limit=HARD_LIMIT, clock=time.monotonic, sleep=None):
    """Return (history record, peak MiB). Raise only when the job can no longer finish."""
    bell = _bells[pid] = threading.Event()
    started = last_contact = clock()
    next_queue_check, missing, peak = started + 2, 0, 0
    next_sample = started
    while True:
        now = clock()
        if now >= next_sample:
            used = used_vram_mib(quiet=True)
            peak = max(peak, used or 0)
            next_sample = now + (POLL if used is not None else 5)
        noctq_stop.check(api, pid)
        try:
            record = api('/history/' + pid).get(pid)
            if record is None and now >= next_queue_check:
                missing = 0 if queued(pid) else missing + 1
                next_queue_check = now + 2
            last_contact = now
        except (OSError, ValueError, ComfyUnavailable):
            if now - last_contact > UNREACHABLE_LIMIT:
                raise Unreachable(f'ComfyUI 已超過 {UNREACHABLE_LIMIT} 秒沒有正常回應，請確認它是否還在執行。') from None
            record = None
        if record is not None:
            return record, peak
        if missing >= 3:
            raise JobLost('ComfyUI 在生圖途中重新啟動，這張圖沒有完成。請重新送出。')
        if now - started > limit:
            try:
                api('/api/jobs/' + pid + '/cancel', {})
            except (OSError, ValueError, ComfyError):
                pass
            raise ComfyError(f'這次生圖超過 {limit // 60} 分鐘，已要求 ComfyUI 停止。')
        (sleep or bell.wait)(POLL)
        bell.clear()  # When it rang too early, the look after this one comes after POLL again.


def loaders(graph):
    """The nodes of a picture graph that load its models, under numbers that no graph for a text has."""
    names = {key: f'1{key:0>2}' for key, n in graph.items() if n['class_type'] in LOADERS}
    return {name: node(graph[key]['class_type'], **{k: [names[v[0]], v[1]] if isinstance(v, list) else v for k, v in graph[key]['inputs'].items()}) for key, name in names.items()}


def dated(nodes):
    """When the files of the trained styles in these loaders were written."""
    found = []
    for n in nodes.values():
        if name := n['inputs'].get('lora_name'):
            try:
                found.append((CONFIG.comfy_output / 'loras' / name).stat().st_mtime_ns)
            except OSError:  # The one for fewer steps lies somewhere else, and nobody writes it anew.
                found.append(None)
    return found


def beside(graph):
    """A graph that only writes or looks, together with the loaders of the last picture.

    Nothing asks for them, so ComfyUI does not run them. But it forgets every result that the running graph does not name, and the next picture would load its models again.
    That is right when a trained style has another file under the same name now, because ComfyUI goes by the name alone."""
    if not KEEPS_LAST:
        return graph
    nodes, dates = _drawn
    return {**{key: n for key, n in nodes.items() if n not in graph.values()}, **graph} if dated(nodes) == dates else graph


def finished(graph, complete=bool, limit=HARD_LIMIT, sent=None):
    """Return (history record, seconds, peak MiB, submitted again). One crash of ComfyUI costs time, not the job.

    complete(outputs) says whether everything the caller needs is there. sent(id) is told every time that the graph was submitted."""
    noctq_stop.check()
    started, again = time.monotonic(), False
    while True:
        pid = noctq_steps.LOADED.through(graph, submit, api)
        if sent:
            sent(pid)
        try:
            record, peak = wait_for(pid, limit=limit)
            break
        except JobLost:
            _about.clear()
            noctq_steps.LOADED.emptied()
            noctq_steps.told.get()('failed')
            if again:
                raise
            again = True
    status = record.get('status') or {}
    if not status.get('completed') or not complete(record.get('outputs') or {}):
        # A stop request that raced with the end of the job is reported as a stop.
        if not status.get('completed'):
            noctq_stop.check(api, pid)
        noctq_steps.told.get()('failed')
        raise explain_status(status)
    return record, round(time.monotonic() - started, 1), peak, again


def execute(graph, save_node):
    """Return (output record, seconds, peak MiB, submitted again) of the picture that save_node wrote."""
    global _drawn

    def pictures(outputs):
        return outputs.get(save_node, {}).get('images', [])
    if tell := sending.get():
        tell(next(n['inputs']['prompt'] for n in graph.values() if n['class_type'] in ('TextEncodeQwenImage21', 'TextEncodeMingImageEdit')))
    noctq_record.sent(graph)
    drawn = (nodes := loaders(graph)), dated(nodes)
    record, *numbers = finished(graph, pictures)
    _drawn = drawn
    return pictures(record['outputs'])[0], *numbers
