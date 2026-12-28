"""A job of tools/measure.py: its plan file, its items and what was stored of them. No engine is needed to read any of it.

The folder of a job holds plan.toml and what the plan names, and beside them what the tool writes: items/ (one JSON for each finished item), pictures/, logs/, tries/, result/ and a few small notes."""
import contextlib
import hashlib
import json
import os
import random
import re
import time
import tomllib
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CLOSED = {18188, 18189, 18190, 18191, 18886}  # The daily workbench. The tool refuses these ports for itself.
STAGES = 'write', 'draw', 'judge', 'run'
NEEDS = 'card', 'browser', 'processor'
NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]{0,40}\Z')
KEYS = {
    'plan': {'question', 'needs', 'stages', 'seeds', 'tries', 'cases', 'ways', 'engines', *STAGES},
    'write': {'model', 'system', 'ask', 'tokens', 'temperature', 'think', 'extra', 'fresh', 'traditional'},
    'draw': {'prompt', 'preset', 'aspect', 'size', 'turbo', 'soft', 'steps', 'cfg', 'sampler', 'schedule', 'reuse', 'shaping', 'negative', 'tile', 'alpha', 'lora', 'strength', 'side', 'lead'},
    'judge': {'model', 'system', 'look', 'tokens', 'temperature', 'think'},
    'run': {'command', 'check', 'folder', 'env', 'numbers', 'minutes', 'hold'},
    'way': {'title', 'write', 'draw', 'run'},
    'case': {'title', 'group', 'words', 'pictures', 'questions', 'write', 'draw', 'run'},
}
FORMS = (  # What the value of a field has to be, whichever table it stands in.
    (str, '文字，前後加引號', {'question', 'title', 'group', 'words', 'model', 'system', 'ask', 'prompt', 'preset', 'aspect', 'sampler', 'schedule', 'negative', 'lora', 'folder'}),
    ((int, float), '數字', {'tokens', 'temperature', 'steps', 'cfg', 'strength', 'side', 'look', 'minutes'}),
    (bool, 'true 或 false', {'fresh', 'traditional', 'turbo', 'soft', 'tile', 'alpha', 'hold'}),
    (dict, '一個表格', {'extra', 'env', 'numbers', 'lead', 'engines', 'cases', 'ways'}),
    (list, '一串，前後加 [ ]', {'seeds', 'pictures', 'questions', 'size', 'command', 'check'}),
)
# The engines of a plan or of settings.json, by the names that noctq.example.json has for them.
ENGINES = {'comfy_url', 'comfy_dir', 'comfy_output', 'comfy_input', 'ollama_url', 'ollama_exe', 'ollama_models', 'ollama_autostart', 'basalt_url', 'basalt_exe', 'basalt_models', 'basalt_options',
           'models', 'helper_clip', 'turbo_lora', 'gpu_admission_mib'}
patience = 20  # How often it tries to change a file that another program holds, about four seconds. The process of go takes less, because somebody may wait for the card meanwhile.


class PlanError(ValueError):
    """What is wrong with a plan, in words for the person who wrote it."""


def patiently(do, *what, **how):
    """Another program may be reading the file in this moment, such as an editor, a backup or a virus scanner. Then Windows does not let it be replaced, moved or deleted."""
    for turn in range(patience):
        try:
            return do(*what, **how)
        except PermissionError:
            if turn == patience - 1:
                raise
            time.sleep(.02 * (turn + 1))


def gone(path):
    patiently(path.unlink, missing_ok=True)


def put(path, data):
    """Readers and the next start see the whole file or none of it, also when the computer goes off in this moment."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fresh = path.with_name(f'.{path.name}.{uuid.uuid4().hex}.new')
    with open(fresh, 'wb') as file:
        file.write(data if isinstance(data, bytes) else data.encode())
        file.flush()
        os.fsync(file.fileno())
    try:
        patiently(os.replace, fresh, path)
    except PermissionError:
        fresh.unlink(missing_ok=True)
        raise


def put_json(path, value):
    put(path, json.dumps(value, ensure_ascii=False, indent=1))


def get_json(path, default=None, kind=dict):
    """What is broken, or is something else than it should be, counts as not there."""
    try:
        value = json.loads(Path(path).read_text('utf-8-sig'))
    except (OSError, ValueError):
        return default
    return value if isinstance(value, kind) else default


def merged(*tables):
    """The later one wins. A table inside of it is laid over the one before, key by key."""
    out = {}
    for table in tables:
        for key, value in (table or {}).items():
            out[key] = {**out[key], **value} if isinstance(value, dict) and isinstance(out.get(key), dict) else value
    return out


def filled(text, words):
    """Only the names that are known are replaced, so other braces of a text stay."""
    return re.sub(r'\{(\w+)\}', lambda m: str(words[m[1]]) if m[1] in words else m[0], text)


def port_of(url):
    """The port of an address, also when a path follows it, or None."""
    port = re.match(r'\s*(?:\w+://)?[^/?#]*:(\d+)', str(url))
    return int(port[1]) if port else None


def changed(path):
    """When something was last written there, or 0."""
    try:
        return path.stat().st_mtime_ns
    except OSError:
        return 0


class Job:
    def __init__(self, folder, small=False):
        """small: the short run of check, which has its own place for everything that it writes."""
        self.folder, self.small = Path(folder), small
        self.name = self.folder.name
        self.at = self.folder / 'check' if small else self.folder
        self._counted = (), (0, 0, 0)
        self.plan = self.read()

    # --- the plan --------------------------------------------------------
    def read(self):
        file = self.folder / 'plan.toml'
        try:
            plan = tomllib.loads(file.read_text('utf-8-sig'))
        except OSError:
            raise PlanError(f'{self.folder} 裡沒有 plan.toml。') from None
        except ValueError as exc:
            raise PlanError(f'plan.toml 讀不懂：{exc}') from None

        def known(table, kind, where):
            if not isinstance(table, dict):
                raise PlanError(f'{where} 要是一個表格。')
            if strange := set(table) - KEYS[kind]:
                raise PlanError(f'{where} 有不認得的欄位：{", ".join(sorted(strange))}。可用的有：{", ".join(sorted(KEYS[kind]))}。')
            for form, said, names in FORMS:
                if wrong := [k for k in table if k in names and (not isinstance(table[k], form) or form is not bool and isinstance(table[k], bool))]:
                    raise PlanError(f'{where} 的 {", ".join(wrong)} 要寫成{said}。')
        known(plan, 'plan', 'plan.toml')
        for key in ('question', 'needs', 'stages'):
            if not plan.get(key):
                raise PlanError(f'plan.toml 少了 {key}。')
        plan['needs'] = [plan['needs']] if isinstance(plan['needs'], str) else plan['needs']
        for key, allowed in (('needs', NEEDS), ('stages', STAGES)):
            if not isinstance(plan[key], list) or any(v not in allowed for v in plan[key]):
                raise PlanError(f'{key} 只能是：{", ".join(allowed)}。')
        plan['stages'] = [s for s in STAGES if s in plan['stages']]
        plan.setdefault('seeds', [1])
        plan.setdefault('tries', 3)
        plan.setdefault('cases', {'all': {}})
        plan.setdefault('ways', {'only': {}})
        if not isinstance(plan['seeds'], list) or not plan['seeds'] or any(type(s) is not int or not 0 <= s < 2 ** 32 for s in plan['seeds']) or len(set(plan['seeds'])) != len(plan['seeds']):
            raise PlanError('seeds 要是不重複的整數，例如 [5101, 5102]。')
        if type(plan['tries']) is not int or plan['tries'] < 1:
            raise PlanError('tries 要是 1 以上的整數。')
        for kind, group in (('case', 'cases'), ('way', 'ways')):
            if not isinstance(plan[group], dict) or not plan[group]:
                raise PlanError(f'{group} 不能是空的。')
            if len({n.lower() for n in plan[group]}) < len(plan[group]):
                raise PlanError(f'{group} 有兩個名稱只差大小寫。')
            for name, said in plan[group].items():
                if not NAME.match(name):
                    raise PlanError(f'{group}.{name}：名稱只用英文字母、數字、- 和 _。')
                known(said, kind, f'{group}.{name}')
                for stage in set(said) & set(STAGES):
                    if said[stage] is not False or (kind, stage) != ('way', 'write'):  # Only a way without words of its own has something else to draw.
                        known(said[stage], stage, f'{group}.{name}.{stage}')
        for stage in STAGES:
            known(plan.setdefault(stage, {}), stage, stage)
        if strange := set(plan.get('engines', {})) - ENGINES:
            raise PlanError(f'engines 有不認得的欄位：{", ".join(sorted(strange))}。')
        self.plan = plan
        self.sound(plan)
        return plan

    def sound(self, plan):
        """What would only come out in the middle of the night."""
        if 'card' not in plan['needs'] and set(plan['stages']) - {'run'}:
            raise PlanError('write、draw 和 judge 都要用顯示卡，所以 needs 也要有 card。')
        if 'judge' in plan['stages']:
            if 'draw' not in plan['stages']:
                raise PlanError('judge 看的是 draw 畫的圖，所以 stages 也要有 draw。')
            for name, case in plan['cases'].items():
                asked = case.get('questions')
                if not asked or any(not isinstance(q, list) or len(q) != 2 or not isinstance(q[0], str) or q[1] not in ('yes', 'no') for q in asked):
                    raise PlanError(f'cases.{name} 的 questions 要寫成 [["Is the ball blue?", "yes"], …]。')
        for name, case in plan['cases'].items():
            if not case.get('words') and {'write', 'draw'} & set(plan['stages']):
                raise PlanError(f'cases.{name} 少了 words。')
            for picture in case.get('pictures', []):
                self.inside(picture)
        if not (items := self.items()):
            raise PlanError('這份計畫沒有要做的項目。')
        for item in items:
            said = self.said(item)
            if item['stage'] in ('write', 'judge') and not said.get('model'):
                raise PlanError(f'{item["stage"]} 少了 model。')
            if item['stage'] == 'write':
                self.text(said['system'])
            if item['stage'] == 'run' and (not isinstance(said.get('command'), list) or not said['command'] or any(not isinstance(w, str) for w in said['command'])):
                raise PlanError('run 的 command 要寫成一串文字，例如 ["{python}", "tests/run_all.py"]。')
            for name, pattern in said.get('numbers', {}).items() if item['stage'] == 'run' else ():
                try:
                    fits = re.compile(pattern).groups == 1
                except (re.error, TypeError):
                    fits = False
                if not fits:
                    raise PlanError(f'run.numbers.{name} 要是有一對括號的正規表示式，例如 \'(\\d+) tests in\'。')
            if item['stage'] == 'draw' and 'size' in said and (len(said['size']) != 2 or any(type(v) is not int or v < 1 for v in said['size'])):
                raise PlanError('draw 的 size 要寫成 [寬, 高]，例如 [1024, 768]。')
            if item['stage'] == 'draw' and 'lead' in said and (not isinstance(said['lead'].get('prompt'), str) or type(said['lead'].get('steps')) is not int):
                raise PlanError('draw 的 lead 要寫成 {prompt = "文字", steps = 數字}。')
            if item['stage'] == 'draw' and said.get('strength') is not None and not said.get('lora'):
                raise PlanError('draw 有 strength，但沒有 lora。')

    def inside(self, name):
        path = (self.folder / str(name)).resolve()
        if not path.is_relative_to(self.folder.resolve()) or not path.is_file():
            raise PlanError(f'找不到 {name}。檔案要放在 plan.toml 的資料夾裡。')
        return path

    def text(self, said):
        """A text of the plan. "@name.txt" stands for the text in that file."""
        return self.inside(said[1:]).read_text('utf-8-sig').strip() if said.startswith('@') else said.strip()

    def said(self, item):
        """The settings of one item: those of its stage, then those of its way, then those of its case."""
        stage, plan = item['stage'], self.plan
        own = [plan[group][item[key]].get(stage) for group, key in (('ways', 'way'), ('cases', 'case'))] if stage != 'judge' else []
        return merged(plan[stage], *(t for t in own if t is not False))

    def writes(self, case, way):
        """Whether this way has its own words. "write = false" in a way, or no system text at all, draws the words of the case."""
        return 'write' in self.plan['stages'] and self.plan['ways'][way].get('write') is not False and bool(self.said({'stage': 'write', 'case': case, 'way': way}).get('system'))

    # --- the items -------------------------------------------------------
    def items(self):
        """Every item in the order in which it is made. The ways take turns, so a slow hour of the computer meets all of them. The judge gets them mixed, and is not told the way."""
        plan, out = self.plan, []
        for stage in plan['stages']:
            rows = [{'id': f'{stage}.{case}.{way}.{seed}', 'stage': stage, 'case': case, 'way': way, 'seed': seed}
                    for seed in plan['seeds'] for case in plan['cases'] for way in plan['ways'] if stage != 'write' or self.writes(case, way)]
            if stage == 'judge':
                random.Random(self.name).shuffle(rows)
            out += rows
        return self.smallest(out) if self.small else out

    def smallest(self, items):
        """The shortest case, once for each way, because each may name a file that is not there. The judge looks once."""
        cases = self.plan['cases']
        first = min(cases, key=lambda c: len(cases[c].get('words', '')))
        ways = list(self.plan['ways'])
        return [i for i in items if i['case'] == first and i['seed'] == self.plan['seeds'][0] and (i['stage'] != 'judge' or i['way'] == ways[0]) and (i['stage'] != 'run' or i['way'] == ways[0] or not self.said(i).get('check'))]

    def file(self, item):
        return self.at / 'items' / f'{item["id"]}.json'

    def picture(self, item):
        return self.at / 'pictures' / f'draw.{item["case"]}.{item["way"]}.{item["seed"]}.png'

    def record(self, item):
        """What was stored of a finished item, or None. A picture that is gone or cut off is made again, unless its job was cleared."""
        got = get_json(self.file(item))
        if got is None:
            return None
        if got.get('bytes') and not self.cleared():
            path = self.picture(item)
            if not path.is_file() or path.stat().st_size != got['bytes']:
                return None
        return got

    def of(self, item, stage):
        """The record of an earlier stage for the same case, way and seed."""
        return self.record({**item, 'stage': stage, 'id': f'{stage}.{item["case"]}.{item["way"]}.{item["seed"]}'})

    def made(self, item):
        """A mark of all that the plan says about this item, so that look can tell when it was changed in the middle. The expected answers are not in it, because they are compared later."""
        case, said = self.plan['cases'][item['case']], self.said(item)
        with contextlib.suppress(PlanError):
            said = {k: self.text(v) if isinstance(v, str) and v.startswith('@') else v for k, v in said.items()}
        about = [said, case.get('words'), case.get('pictures'), [q for q, _ in case['questions']] if item['stage'] == 'judge' else None]
        return hashlib.sha256(json.dumps(about, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()[:12]

    def keep(self, item, **record):
        put_json(self.file(item), {**item, 'made': self.made(item), **record})
        gone(self.tries(item))

    def missing(self):
        return next((i for i in self.items() if self.record(i) is None), None)

    def count(self):
        """(finished, all, failed). The line asks for all of its jobs every second, so this reads the items again only when something was added or taken away.
        The clock of the files makes small steps. What changed a moment ago may change once more in the same step, so that is read again too."""
        stamp = tuple(map(changed, (self.at / 'items', self.at / 'pictures', self.folder / 'cleared.json')))
        if self._counted[0] != stamp or max(stamp) > time.time_ns() - 2 * 10 ** 9:
            got = [self.record(i) for i in self.items()]
            self._counted = stamp, (sum(g is not None for g in got), len(got), sum(bool(g and g.get('failed')) for g in got))
        return self._counted[1]

    def due(self):
        """Whether items were stored after the result was made."""
        made = changed(self.folder / 'result/table.txt')
        return not made or made < changed(self.at / 'items')

    def tries(self, item):
        return self.at / 'tries' / f'{item["id"]}.json'

    def turns(self, item):
        """How often it went wrong until now."""
        return len(get_json(self.tries(item), [], list))

    def failed(self, item, why):
        """One more try that did not work. After the last one the item is noted as failed, and the rest goes on. True when there is another try."""
        before = get_json(self.tries(item), [], list) + [str(why)[-1500:]]
        if len(before) < (1 if self.small else self.plan['tries']):
            put_json(self.tries(item), before)
            return True
        self.keep(item, failed=before[-1], tries=len(before))
        return False

    def cleared(self):
        return (self.folder / 'cleared.json').is_file()

    # --- the engines -----------------------------------------------------
    def model(self, said, settings):
        """The name of a model as the workbench knows it. A plan may use a short name from "names" in settings.json."""
        name = settings.get('names', {}).get(said, said)
        if name != 'builtin' and name != 'clip' and not re.match(r'(?:basalt|ollama):.', name):
            raise PlanError(f'不認得模型 {said}。寫 basalt:名稱、ollama:名稱或 builtin，或在 settings.json 的 names 加上它。')
        return name

    def models(self, settings):
        return list(dict.fromkeys(self.model(self.said(i)['model'], settings) for i in self.items() if i['stage'] in ('write', 'judge')))

    def engines(self, settings):
        """The addresses and files of the engines: those of the plan, or else those of settings.json."""
        out = merged({k: v for k, v in settings.items() if k in ENGINES}, self.plan.get('engines'))
        for key in ('comfy_url', 'ollama_url', 'basalt_url'):
            if port_of(out.get(key, '')) in CLOSED:
                raise PlanError(f'{key} 是正式版的埠（{out[key]}）。量測工具不連那裡，請換成測試用的引擎。')
        return out

    def kinds(self, settings):
        """Which engines the job needs."""
        kinds = {m.partition(':')[0] if ':' in m else 'comfy' for m in self.models(settings)}
        return kinds | ({'comfy'} if 'draw' in self.plan['stages'] else set())

    def mark(self):
        """The name of its work in the queue of ComfyUI."""
        return 'measure-' + self.name

    def digest(self):
        return hashlib.sha256((self.folder / 'plan.toml').read_bytes()).hexdigest()[:12]
