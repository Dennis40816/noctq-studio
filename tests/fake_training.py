"""The real training program with steps that need no graphics card, for tests with real processes.

It stands in for tools/train_style.py, also when a run goes on in a new process. The folder of the test is in NOCTQ_TEST_HOME.
plan.json in the folder of the style tells what one process after the other does: raise or hang at step 30, hang at a picture that is named, or go on to the end.
seen.jsonl gets a line when one of them begins to write or to train: its number, with what it began, and whether the process before it was still there."""
import atexit
import json
import os
import sys
import time
from contextlib import nullcontext
from pathlib import Path

HERE = Path(__file__).resolve()
sys.path[:0] = [str(HERE.parents[1] / 'app'), str(HERE.parents[1] / 'tools')]
import noctq_training as training
import train_style as tool
from noctq_lease import process_key

training.HOME, training.TOOL = Path(os.environ['NOCTQ_TEST_HOME']), HERE
training.LORAS = training.HOME.parent / 'loras'
STEPS, COPY, BREAKS = 60, 25, 30
plan = None


def note_down(folder, first):
    """What this process is to do."""
    path = folder / 'seen.jsonl'
    lines = [json.loads(line) for line in path.read_text('utf-8').splitlines()] if path.exists() else []
    others = list(dict.fromkeys(line['pid'] for line in lines if line['pid'] != os.getpid()))
    with path.open('a', encoding='utf-8') as file:
        file.write(json.dumps({'pid': os.getpid(), 'before': bool(others) and process_key(others[-1]) is not None, 'first': first}) + '\n')
    return json.loads((folder / 'plan.json').read_text('utf-8'))[len(others)]


async def ask(system, request, **how):
    global plan
    if system in (tool.JUDGE, tool.noctq_harness.speak(tool.JUDGE, {'指示語言': '中文'})):
        return '1｜對\n2｜對', True
    now = training.running()
    file = now['text'].split()[1]
    plan = plan or note_down(training.HOME / now['name'], file)
    while plan == 'hang at ' + file:
        time.sleep(.05)
    return f'人物：一位新的少年，坐著{os.getpid()}', True


def learn(name, folder, chosen, onward=False, card=None):
    mark = training.mark_of(folder, chosen)
    training.note(mark=mark)
    start = training.rest(folder, chosen)['step'] if onward else 0
    act = note_down(folder, start + 1)
    for step in range(start + 1, STEPS + 1):
        if step == BREAKS and act == 'raise':
            atexit.register(time.sleep, 6)  # A driver takes its time. The next process begins while this one is still there.
            raise RuntimeError('CUDA error: the device was lost')
        while step == BREAKS and act == 'hang':
            time.sleep(.05)
            tool.listen()
        if step == COPY:
            training.put(folder / training.REST, 'x')
            training.put(folder / training.RESTING, json.dumps({'step': step, 'steps': STEPS, 'mark': mark}))
        tool.tell(step, STEPS, '正在訓練', left=1, phase='train')
    (training.LORAS / f'{name}-v1-{STEPS}.safetensors').write_bytes(b'')
    for file in (training.RESTING, training.REST):
        (folder / file).unlink(missing_ok=True)


tool.ask, tool.learn, tool.attempt = ask, learn, lambda name: tool.TRIED
tool.image_slot, tool.release_memory = lambda *of: nullcontext((None, 0)), lambda *of: None

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    tool.main(sys.argv[1:])
