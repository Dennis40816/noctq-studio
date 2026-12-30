"""Describe the same pictures three times and lay the descriptions side by side: with the instructions from before, with the new ones, and with the new ones and the closer look.

python tools/measure_close_look.py PICTURES_FOLDER OUTPUT_FOLDER [--config FILE] [--model HELPER] [--drafts N]

Each picture goes the way of a new training: the drafts and their merge, or one description and its correction. Seconds, questions and phrases of every way are in 比較.md and results.json.
It talks to the model server of the settings file (ollama_url or basalt_url) and to nothing else. There is no ComfyUI, so no limbs are measured and the built-in model cannot be asked.
It takes its turn for the graphics card like everybody else. Run it when no training is going, because a training lends the card to whoever waits for it.
The pictures are only read. Everything it writes goes to OUTPUT_FOLDER. Both files are written after every picture, so a run that is cut off keeps what it has."""
import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import types
from contextlib import contextmanager
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'app'), str(ROOT / 'tools')]
BEFORE = 'b0f9a9b'  # The last commit without the seven rules.
WAYS = ('舊指示', False, False), ('新指示', True, False), ('新指示＋細看', True, True)  # (name, the new instructions, the closer look)
SUFFIXES = {'.png', '.jpg', '.jpeg', '.webp'}


def from_git(name):
    """A module of app/ as it was in BEFORE."""
    done = subprocess.run(['git', '-C', str(ROOT), 'show', f'{BEFORE}:app/{name}.py'], capture_output=True, check=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    module = types.ModuleType(name)
    exec(compile(done.stdout.decode('utf-8'), f'{BEFORE}:app/{name}.py', 'exec'), module.__dict__)
    return module


@contextmanager
def instructions(new):
    """The words that the models are told: those of this program, or those of BEFORE. Only the words are old, the program is the same."""
    if new:
        yield
        return
    import noctq_english
    import noctq_harness
    import train_style as tool
    english = from_git('noctq_english')
    with mock.patch.dict(sys.modules, {'noctq_english': english}):
        harness = from_git('noctq_harness')
    patches = []
    for old, live in ((english, noctq_english), (harness, noctq_harness)):
        for name, value in vars(old).items():
            if name.lstrip('_').isupper() and hasattr(live, name):
                if getattr(tool, name, None) is getattr(live, name):  # train_style has many of them under its own name.
                    patches.append(mock.patch.object(tool, name, value))
                patches.append(mock.patch.object(live, name, value))
    for patch in patches:
        patch.start()
    try:
        yield
    finally:
        for patch in reversed(patches):
            patch.stop()


def no_comfyui(*_of, **_how):
    raise ConnectionRefusedError


def one_way(tool, training, folder, picture, settings, asked, seen):
    """The description of one picture as a new training makes it."""
    folder.mkdir(parents=True)
    path = folder / picture.name
    shutil.copy(picture, path)
    training.change(folder, settings)
    asked.clear()
    seen.clear()
    began = time.monotonic()
    try:
        tool.write_out(path)
        if training.words_of(path):
            {'merge': tool.merge, 'correct': tool.correct, 'check': tool.compare}[tool.follow_up(path)](path)
        why = '' if training.words_of(path) else '沒有寫出描述'
    except (tool.GpuAdmissionError, tool.LeaseBusy, tool.Stopped):
        raise
    except Exception as exc:  # The other pictures are still to be measured.
        why = f'{type(exc).__name__}：{exc}'
    words = training.words_of(path)
    return {'seconds': round(time.monotonic() - began, 1), 'questions': len(asked), 'phrases': len(training.phrases(words)), 'words': words, 'closer': list(seen), 'failed': why,
            'picture': path.relative_to(folder.parents[1]).as_posix()}


def told(results, model, drafts):
    """The summary in Traditional Chinese."""
    def cell(text):
        return text.replace('|', '｜').replace('\n', '<br>')
    names = [name for name, *_ in WAYS]
    lines = ['# 寫描述：舊指示、新指示、新指示加細看', '', f'模型 `{model}`，每張寫 {drafts} 份。舊指示是 `{BEFORE}` 的版本。共 {len(results)} 張圖。', '',
             '秒數包含等顯示卡的時間。句數多不代表比較好，寫得對不對要看圖比對。', '', '## 平均', '', '| 做法 | 每張秒數 | 每張問幾題 | 每張句數 | 沒寫成 |', '| --- | ---: | ---: | ---: | ---: |']
    for name in names:
        done = [one[name] for one in results.values() if name in one and not one[name]['failed']]
        mean = {key: f'{sum(r[key] for r in done) / len(done):.1f}' if done else '-' for key in ('seconds', 'questions', 'phrases')}
        failed = sum(bool(one.get(name, {}).get('failed')) for one in results.values())
        lines.append(f'| {name} | {mean["seconds"]} | {mean["questions"]} | {mean["phrases"]} | {failed} |')
    for picture, ways in results.items():
        here = [name for name in names if name in ways]
        lines += ['', f'## {picture}', '', f'![{picture}](<{ways[here[0]]["picture"]}>)', '', '| | ' + ' | '.join(here) + ' |', '| --- |' + ' --- |' * len(here)]
        for label, key in (('秒數', 'seconds'), ('問幾題', 'questions'), ('句數', 'phrases'), ('描述', 'words')):
            lines.append(f'| {label} | ' + ' | '.join(cell(str(ways[name][key])) for name in here) + ' |')
        for name in here:
            if ways[name]['failed']:
                lines += ['', f'{name}沒寫成：{ways[name]["failed"]}']
            if ways[name]['closer']:
                lines += ['', '細看看到的（送進檢查之前）：' + '，'.join(ways[name]['closer'])]
    return '\n'.join(lines) + '\n'


def main(args=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('pictures', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--config', type=Path, help='the settings file, instead of noctq.local.json')
    parser.add_argument('--model', help='a model on Ollama or Basalt, as the training page names it')
    parser.add_argument('--drafts', type=int, help='descriptions of each picture that become one')
    args = parser.parse_args(args)
    if args.config:
        os.environ['NOCTQ_CONFIG'] = str(args.config.resolve())  # Before the program reads it.
    import noctq_gpu
    import noctq_helper
    import noctq_training as training
    import train_style as tool

    model = args.model or training.BEST
    if not noctq_helper.is_large(model):
        raise SystemExit('這個工具只量 Ollama 或 Basalt 的模型。內建的小模型要用 ComfyUI，也不會指出頭和手的位置。用 --model 指定一個。')
    pictures = sorted(p for p in args.pictures.iterdir() if p.suffix.lower() in SUFFIXES)
    if not pictures:
        raise SystemExit(f'{args.pictures} 裡沒有圖片。')
    drafts, output = args.drafts or training.at_first(model), args.output.resolve()
    if (output / 'work').exists():
        raise SystemExit(f'{output} 已經有上一次的結果。請換一個資料夾。')
    settings = {'描述模型': model, '檢查模型': model, '描述長度': 'rich', '寫幾份': drafts, '自動修正': training.measured(model), '去背': False}
    asked, seen, results = [], [], {}
    real_ask, real_closer = tool.ask, tool.closer

    async def counted(system, request, **how):
        asked.append(system)
        return await real_ask(system, request, **how)

    def noted(*of):
        found = real_closer(*of)
        seen.extend(found)
        return found

    with mock.patch.multiple(training, HOME=output / 'work', MEASURED=output / 'measured'), mock.patch.multiple(tool, ask=counted, closer=noted), \
            mock.patch.object(noctq_helper, 'admit_gpu', lambda api: noctq_gpu.admit_gpu(no_comfyui, needed=False)):
        output.mkdir(parents=True, exist_ok=True)
        tool.say('先問一題把模型載入，這一題不算時間。')
        tool.answered(tool.ONE_PICTURE, tool.shown(pictures[0]), training.DEFAULTS | settings, tokens=16)
        for number, picture in enumerate(pictures, 1):
            for way, (name, new, close) in enumerate(WAYS):
                tool.say(f'{number} / {len(pictures)}　{picture.name}　{name}')
                tool.random.seed(number)  # The later drafts ask with seeds of their own, the same ones in every way.
                with instructions(new):
                    results.setdefault(picture.name, {})[name] = one_way(tool, training, output / 'work' / f'{way}-{number}', picture, settings | {'細看': close}, asked, seen)
                (output / 'results.json').write_text(json.dumps(results, ensure_ascii=False, indent=1), 'utf-8')
                (output / '比較.md').write_text(told(results, model, drafts), 'utf-8')
    tool.say(f'寫好了：{output / "比較.md"}')
    return results


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
