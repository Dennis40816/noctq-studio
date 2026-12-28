"""The program that does the items of one job, one after another: python measure_work.py JOB_FOLDER QUEUE_FOLDER [--small]

tools/measure.py starts it and ends it at any moment, so every finished item is stored before the next one begins. It reaches only this computer, see measure_offline.py.
It ends with 0 when no item is missing, and with WAITS when an engine, a model or the room on the card is not there. waits.json then says what it waits for."""
import asyncio
import contextlib
import http.client
import io
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.request
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / 'tests')]
import measure_offline as offline  # noqa: E402
import programs  # noqa: E402
from measure_plan import ROOT, Job, PlanError, filled, get_json, gone, port_of, put, put_json  # noqa: E402

WAITS = 75
HANGS = 300  # Seconds. What goes wrong only after such a time says more about the engine than about the item.
STAYS = 60  # Seconds that a model stays for the next item. Whoever else asks for the card ends that at once.
JUDGE = ('You look at one picture and answer questions about it. Judge only what the picture shows, not what would be usual. Many answers are no. '
         'Count one by one before you answer a question about a number. Output JSON only.')
WORD = {'type': 'string', 'enum': ['yes', 'no', 'unsure']}
plain = urllib.request.build_opener(urllib.request.ProxyHandler({})).open


class Waits(Exception):
    """The item can be made later, when something is there that is not there now."""


class Pointless(Exception):
    """An earlier stage of this item failed for good, so there is nothing to try."""


def answers(url, seconds=2):
    """What a program of this computer says there, or None."""
    try:
        with plain(url, timeout=seconds) as reply:
            said = json.loads(reply.read() or b'{}')
            return said if isinstance(said, dict) else None
    except (OSError, ValueError, http.client.HTTPException):  # The last one: the answer breaks off, or the program there is something else.
        return None


def lacks(job, settings, heard=None):
    """What the job needs and does not find, in words, or None. It loads nothing, so it may be asked often. heard: what the engines have just said to the jobs before this one."""
    heard = {} if heard is None else heard

    def ask(url):
        if url not in heard:
            heard[url] = answers(url)
        return heard[url]
    use, names = job.engines(settings), job.models(settings)
    for kind in sorted(job.kinds(settings)):
        if kind == 'comfy':
            if missing := [k for k in ('comfy_url', 'comfy_output', 'comfy_input') if not use.get(k)]:
                return f'settings.json 還沒有寫 {", ".join(missing)}'
            if ask(use['comfy_url'] + '/queue') is None:
                return f'ComfyUI 沒有回答（{use["comfy_url"]}）'
        elif kind == 'basalt':
            if not Path(use.get('basalt_exe') or '-').is_file():
                return '找不到 Basalt 的程式（settings.json 的 basalt_exe）'
            files = {Path(f).stem: Path(f) for f in use.get('basalt_models', {})}
            for name in (n.partition(':')[2] for n in names if n.startswith('basalt:')):
                if name not in files:
                    return f'模型 {name} 沒有寫在 settings.json 的 basalt_models'
                if not files[name].is_file():
                    return f'找不到模型檔 {files[name].name}'
        elif not (use.get('ollama_autostart') and Path(use.get('ollama_exe') or '-').is_file()):
            if not use.get('ollama_url') or (there := ask(use['ollama_url'] + '/api/tags')) is None:
                return f'Ollama 沒有回答（{use.get("ollama_url") or "settings.json 還沒有寫 ollama_url"}）'
            have = {m.get('name') for m in there.get('models', [])}
            for name in (n.partition(':')[2] for n in names if n.startswith('ollama:')):
                if not {name, name + ':latest'} & have:
                    return f'Ollama 裡沒有模型 {name}'
    return None


def settle(job, settings, queue):
    """The settings with which the program of the workbench runs in here. Those of the workbench itself are never read."""
    use = job.engines(settings)
    data = job.at / 'engine' if job.small else queue / 'engine'  # Several checks may run at the same time, and beside the line.
    data.mkdir(parents=True, exist_ok=True)
    comfy, ollama = (use.get(key) or f'http://127.0.0.1:{port}' for key, port in (('comfy_url', 18299), ('ollama_url', 18298)))
    port = port_of(use.get('basalt_url') or ':18247')
    taken = {port_of(comfy), port_of(ollama), settings['board_port'], *offline.CLOSED}
    while job.small:  # Two Basalts with one folder and one port would end each other.
        with socket.create_server(('127.0.0.1', 0)) as free:
            port = free.getsockname()[1]
        if port not in taken:
            break
    said = {'environment': settings['environment'], 'data_dir': str(data), 'board_port': settings['board_port'], 'ollama_autostart': False, 'other_ollama_url': '', 'tailscale_exe': str(data / 'none.exe'),
            'gpu_lease_dir': settings['gpu_lease_dir'], 'vision_models': {n.partition(':')[2]: '' for n in job.models(settings) if n.startswith('ollama:')},
            **{k: v for k, v in use.items() if v not in ('', None)},
            'comfy_url': comfy, 'ollama_url': ollama, 'basalt_url': f'http://127.0.0.1:{port}'}
    file = data / f'settings-{os.getpid()}.json'
    put_json(file, said)
    os.environ['NOCTQ_CONFIG'] = str(file)
    os.environ['NOCTQ_CLIENT_ID'] = job.mark()
    sys.path.insert(0, str(ROOT / 'app'))
    try:
        import noctq_config  # noqa: F401  It reads the file now, and only once.
    finally:
        file.unlink(missing_ok=True)


class Worker:
    def __init__(self, job, settings, queue):
        self.job, self.settings, self.queue, self.card, self.more = job, settings, queue, False, {}
        self.env = dict(os.environ)  # For the commands, before settle() names a file that is gone a moment later.

    def engines(self):
        """Load what talks to them, for the first item that needs it. A job that only runs commands never does."""
        if self.card:
            return
        settle(self.job, self.settings, self.queue)
        import aiohttp

        import noctq_gpu
        import noctq_names
        self.card = True
        for name in ('helper', 'drawing'):  # So the page of a workbench can say who has the card.
            usual = getattr(noctq_names, name)
            setattr(noctq_names, name, lambda *a, usual=usual, **k: {**usual(*a, **k), 'use': '測試'})
        noctq_gpu.keep_warm.set(lambda: STAYS)
        send = aiohttp.ClientSession._request

        def request(session, method, url, **how):
            """What a plan says in "extra" goes into the question as it stands there. The workbench has no name for such settings."""
            if self.more and isinstance(how.get('json'), dict) and 'messages' in how['json']:
                asked = how['json']
                how['json'] = {**asked, 'options': {**asked['options'], **self.more}} if 'options' in asked else {**asked, **self.more}
            return send(session, method, url, **how)
        aiohttp.ClientSession._request = request

    def leave(self):
        if self.card:
            import noctq_basalt
            from noctq_gpu import LEASE
            LEASE.cool()
            noctq_basalt.end()

    # --- the stages ------------------------------------------------------
    async def ask(self, said, system, text, seed, **how):
        """(answer, what it took). The time counts from the moment in which the card is ours."""
        import noctq_basalt
        import noctq_helper
        import noctq_ollama
        from noctq_gpu import LEASE
        helper = self.job.model(said['model'], self.settings)
        model = noctq_ollama.MODELS[helper] if noctq_helper.is_large(helper) else None
        if model and said.get('fresh'):
            await asyncio.to_thread(LEASE.cool)
        if model in noctq_basalt.MODELS:  # Its program starts without a model, so this needs no card and does not count.
            import aiohttp
            async with aiohttp.ClientSession() as session:
                await noctq_basalt.ensure(session)
        came = time.monotonic()
        begun, there = [came], []

        def stage(name):
            if name == 'analyze':
                begun[0] = time.monotonic()
                there.extend([noctq_ollama.there(model)] if model else [])
        self.more, tokens = said.get('extra') or {}, said.get('tokens', 600)
        if self.job.small and 'schema' not in how and not said.get('think'):
            tokens = min(tokens, 24)
        answer, whole = await noctq_helper.ask(system, text, helper=helper, seed=seed, tokens=tokens, temperature=said.get('temperature', .2), think=said.get('think'), keep=STAYS, stage=stage, **how)
        return answer, {'seconds': round(time.monotonic() - begun[0], 2), 'waited': round(begun[0] - came, 2), 'whole': whole, 'seed_sent': seed, **({'was_loaded': there[0]} if there else {})}

    def write(self, item, turn):
        self.engines()
        said, case = self.job.said(item), self.job.plan['cases'][item['case']]
        words = {'words': case['words'], 'seed': item['seed']}
        system, asked = (filled(self.job.text(t), words) for t in (said['system'], said.get('ask', '{words}')))
        text, took = asyncio.run(self.ask(said, system, asked, item['seed'] + 100_000 * turn))  # With the same seed it would go wrong in the same way.
        if said.get('traditional'):
            from noctq_script import traditional
            text = traditional(text, case['words'])
        return {'text': text, 'letters': len(text), 'model': said['model'], **took}

    def draw(self, item, turn):
        self.engines()
        import noctq_sizes as sizes
        from noctq_comfy import api, clear_staged, finished, staged_name, upload
        from noctq_config import CONFIG
        from noctq_gpu import image_slot
        from noctq_graph import NEGATIVE, edit_graph, text_graph, trained
        from noctq_names import drawing
        job, small = self.job, self.job.small
        said, case, seed = job.said(item), job.plan['cases'][item['case']], item['seed']
        text = case['words']
        if job.writes(item['case'], item['way']):
            text = (job.of(item, 'write') or {}).get('text')
            if not text:
                raise Pointless('沒有補寫的文字，所以沒有畫。')
        words = {'text': text, 'words': case['words']}
        prompt = filled(job.text(said.get('prompt', '{text}')), words)
        preset, turbo, names, uid = said.get('preset', 'draft'), bool(said.get('turbo')), case.get('pictures', []), uuid.uuid4().hex
        sampling = sizes.edit_sampling(preset, turbo) if names else sizes.text_sampling(preset, turbo, bool(said.get('soft')))
        sampling.update({k: said[k] for k in ('steps', 'cfg', 'sampler', 'schedule', 'reuse', 'shaping') if k in said})
        how = {'seed': seed, 'prefix': 'Measure_' + uid, **{k: bool(said.get(k)) for k in ('tile', 'alpha')}}
        size, side, lead = said.get('size'), said.get('side'), said.get('lead')
        if small:
            shaped(job, sizes)
            sampling['steps'], size, side = min(2, sampling['steps']), None if names else [512, 512], 512
        pictures = [as_png(job.inside(name), sizes.STAGE_EDGE) for name in names]
        slots = [n if n < 3 else n + 2 for n in range(1, len(pictures) + 1)]
        put_json(job.at / 'now.json', {**item, 'at': time.time(), 'uid': uid, 'staged': [staged_name(uid, n) for n in slots]})
        try:
            with image_slot(api, uses=drawing(said if said.get('lora') else None)):
                if pictures:
                    shapes = [shape for _, shape in pictures]
                    side = side or sizes.edit_side(preset, shapes)
                    graph = edit_graph(prompt, uploads=[upload(data, uid, n) for n, (data, _) in zip(slots, pictures)], encoded=[sizes.encoded_size(s, side) for s in shapes],
                                       side=side, negative=said.get('negative', ''), canvas=tuple(size) if size else None,
                                       lead=(filled(lead['prompt'], words), max(1, min(lead['steps'], sampling['steps'] - 1))) if lead else None, **how, **sampling)
                else:
                    render, output = (tuple(size),) * 2 if size else sizes.text_size(preset, said.get('aspect', '1:1'))
                    graph = text_graph(prompt, render=render, output=render if how['tile'] else output, negative=said.get('negative', '' if turbo else NEGATIVE), **how, **sampling)
                if said.get('lora'):
                    trained(graph, {'lora': said['lora'], 'strength': said.get('strength', 1.0)})
                save = next(k for k, n in graph.items() if n['class_type'] == 'SaveImage')
                record, seconds, peak, _ = finished(graph, lambda out: out.get(save, {}).get('images'))
            made = record['outputs'][save]['images'][0]
            data = (CONFIG.comfy_output / made.get('subfolder', '') / made['filename']).read_bytes()
        finally:
            clear_staged(uid)
            sweep(CONFIG.comfy_output, uid)
        size, black = look_at(data)
        if black:
            raise RuntimeError('這張圖全黑。')
        put(job.picture(item), data)
        return {'bytes': len(data), 'size': size, 'seconds': seconds, 'peak_mib': peak, 'steps': sampling['steps'], 'cfg': sampling['cfg'], 'prompt': prompt}

    def judge(self, item, turn):
        self.engines()
        from noctq_helper import smaller
        said, asked = self.job.said(item), self.job.plan['cases'][item['case']]['questions']
        if not (self.job.of(item, 'draw') or {}).get('bytes'):
            raise Pointless('沒有圖可以看。')
        keys, look = [f'a{n}' for n in range(1, len(asked) + 1)], said.get('look', 1.0)
        # It gets the pixels alone. A file name, or the text inside of a PNG, would tell how the picture was made.
        answer, took = asyncio.run(self.ask({'tokens': 40 + 12 * len(asked), 'temperature': .1, **said}, self.job.text(said.get('system', JUDGE)), '\n'.join(f'{k}: {q}' for k, (q, _) in zip(keys, asked)), 7 + turn,
                                            png=smaller(self.job.picture(item), look), look=look,
                                            schema={'type': 'object', 'additionalProperties': False, 'required': keys, 'properties': {k: WORD for k in keys}}))
        told = json.loads(answer)
        return {'answers': [str(told[k]).lower() for k in keys], 'model': said['model'], **took}  # Whether they are right, look finds out by the plan of that moment.

    def run(self, item, turn):
        job, said = self.job, self.job.said(item)
        for folder in ('logs', 'out'):
            (job.at / folder).mkdir(parents=True, exist_ok=True)
        words = {'python': sys.executable, 'repo': get_json(job.folder / 'about.json', {}).get('repo') or str(ROOT), 'job': str(job.folder), 'out': str(job.at / 'out'),
                 'words': job.plan['cases'][item['case']].get('words', ''), **{k: item[k] for k in ('case', 'way', 'seed')}}
        command = [filled(w, words) for w in (job.small and said.get('check') or said['command'])]
        env = {**self.env, 'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1', **{k: filled(str(v), words) for k, v in said.get('env', {}).items()}}
        log, minutes = job.at / 'logs' / f'{item["id"]}.txt', said.get('minutes')
        with contextlib.ExitStack() as held:
            if 'browser' in job.plan['needs']:
                held.enter_context(programs.place())
                env['NOCTQ_TEST_PLACED'] = '1'
            if said.get('hold'):
                self.engines()
                from noctq_comfy import api
                from noctq_gpu import IMAGE_WAIT, LEASE, admit_gpu
                held.enter_context(LEASE.hold('vision', wait=IMAGE_WAIT, uses={'model': job.name, 'use': '測試'}))
                admit_gpu(api, needed=False)
            at, family = time.monotonic(), programs.Together()
            with open(log, 'wb') as file:
                process = subprocess.Popen(command, cwd=filled(said.get('folder', '{job}'), words), env=env, stdin=subprocess.DEVNULL, stdout=file, stderr=subprocess.STDOUT, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
                try:
                    family.add(process)
                    code = process.wait(minutes and minutes * 60)
                    seconds = time.monotonic() - at
                except subprocess.TimeoutExpired:
                    raise RuntimeError(f'超過 {minutes} 分鐘，已經停止。') from None
                finally:  # With everything that it started, or the next try would run beside it.
                    process.kill()
                    family.end()
                    process.wait()
        text = log.read_text('utf-8', 'replace')
        if code:
            raise RuntimeError(f'結束代碼 {code}\n' + '\n'.join(text.strip().splitlines()[-12:]))
        found = {name: re.findall(pattern, text) for name, pattern in said.get('numbers', {}).items()}
        return {'seconds': round(seconds, 2), 'numbers': {name: float(all_[-1]) for name, all_ in found.items() if all_}}

    # --- one after another -----------------------------------------------
    def later(self, exc):
        """What the job waits for after this error, or None when the item itself went wrong."""
        if self.card:
            import noctq_basalt
            from noctq_comfy import Refused, Unreachable
            from noctq_gpu import GpuAdmissionError
            from noctq_lease import LeaseBusy
            if isinstance(exc, (LeaseBusy, GpuAdmissionError, Refused, Unreachable, noctq_basalt.Away)) or str(exc) in noctq_basalt.REFUSED.values():
                return str(exc)
        return lacks(self.job, self.settings)

    def all(self):
        job = self.job
        while item := job.missing():
            put_json(job.at / 'now.json', {**item, 'at': time.time()})
            at = time.monotonic()
            try:
                record = getattr(self, item['stage'])(item, job.turns(item))
            except Pointless as exc:
                job.keep(item, failed=str(exc), tries=0)
                say(item['id'], exc)
            except Exception as exc:
                if wait := self.later(exc):
                    raise Waits(wait) from exc
                minutes = (time.monotonic() - at) / 60
                why = str(exc) if type(exc) is RuntimeError and str(exc) else f'{type(exc).__name__}: {str(exc) or f"沒有說原因，過了 {minutes:.1f} 分鐘"}'
                again = job.failed(item, why)
                say(item['id'], '沒有做成，再試一次：' if again else '沒有做成：', why.splitlines()[0][:200])
                if item['stage'] != 'run' and minutes * 60 > HANGS:  # The jobs behind this one may use the card better meanwhile.
                    raise Waits(f'{item["id"]} 過了 {minutes:.0f} 分鐘才失敗，引擎可能停住了') from exc
            else:
                job.keep(item, **record, at=round(time.time()))
                say(item['id'], f'{record["seconds"]:.1f} 秒')
        gone(job.at / 'now.json')


def shaped(job, sizes):
    """The picture of a check has a small size of its own. So this works out what every real one will have, or a wrong word for it would first be found in the night."""
    for item in Job(job.folder).items():
        if item['stage'] != 'draw':
            continue
        said, edit = job.said(item), job.plan['cases'][item['case']].get('pictures')
        preset, aspect = said.get('preset', 'draft'), said.get('aspect', '1:1')
        try:
            (sizes.edit_sampling if edit else sizes.text_sampling)(preset)
            if not edit and not said.get('size'):
                sizes.text_size(preset, aspect)
        except KeyError as exc:
            raise RuntimeError(f'{item["id"]} 的 preset 或 aspect 沒有 {exc} 這一種。') from None
        except ValueError as exc:
            raise RuntimeError(f'{item["id"]} 的 aspect 不能用：{exc}') from None


def as_png(path, edge):
    """A picture of the plan as PNG, upright and without transparency, and its size."""
    from PIL import Image, ImageOps
    with Image.open(path) as source:
        image = ImageOps.exif_transpose(source).convert('RGB')
    image.thumbnail((edge, edge), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    image.save(out, 'PNG', compress_level=1)
    return out.getvalue(), image.size


def look_at(data):
    """((width, height), whether all of it is black). It raises when the picture cannot be read to its end."""
    from PIL import Image
    with Image.open(io.BytesIO(data)) as image:
        image.load()
        return list(image.size), max(high for _, high in image.convert('RGB').getextrema()) <= 8


def sweep(folder, uid):
    """Take our own files out of the output folder of ComfyUI. The name holds a number that nobody else has."""
    if folder and re.fullmatch('[0-9a-f]{32}', str(uid)):
        for path in Path(folder).glob(f'Measure_{uid}_*.png'):
            with contextlib.suppress(OSError):
                path.unlink()


def say(*words):
    print(time.strftime('%H:%M:%S'), *words, flush=True)


def main(folder, queue, small=False):
    queue = Path(queue)
    job = Job(folder, small)
    job.at.mkdir(exist_ok=True)
    os.environ[offline.LOG] = str(job.at / 'wanted.txt')
    offline.install()
    os.environ.update(offline.Refuser().variables())
    worker = Worker(job, get_json(queue / 'settings-now.json', {}), queue)
    try:
        worker.all()
        return 0
    except (Waits, PlanError) as exc:
        put_json(job.at / 'waits.json', {'why': str(exc), 'at': time.time()})
        say('要等：', exc)
        return WAITS
    finally:
        worker.leave()


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.exit(main(sys.argv[1], sys.argv[2], '--small' in sys.argv[3:]))
