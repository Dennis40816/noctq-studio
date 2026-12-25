"""Keep the test page for the phone running: newer code and pictures of its own, with the ComfyUI and the language models of a sandbox.

python tools/preview.py [--port 18213] [--code cache/live] [--data cache/live-data] [--label 測試版] [--folder SANDBOX]

It waits for its turn on the card like everybody else. The workbench starts again whenever it ends, so ending it is the way to take new code.
A file named "stop" in the data folder ends all of this. It does not start again before somebody deletes that file.
Start-Test.ps1 -Preview starts it in the background, together with the ComfyUI that it needs.
"""
import argparse
import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAIN = {18188, 18189, 18190, 18191, 18886}  # The ports of the main copy. Nothing here ever uses one of them.
PATHS = 'comfy_dir', 'comfy_output', 'comfy_input', 'python', 'tailscale_exe', 'ollama_exe', 'ollama_models', 'basalt_exe', 'gpu_lease_dir'
UP, TRIES, PAUSE = 20, 3, 2  # A workbench that ends within UP seconds did not start. So many of them in a row, and it is given up.


def say(text):
    print(time.strftime('%Y-%m-%d %H:%M:%S'), text, flush=True)


def parse(argv=None):
    parser = argparse.ArgumentParser(prog='preview', description='Keep the test page for the phone running.')
    parser.add_argument('--folder', type=Path, default=ROOT, help='the sandbox whose noctq.local.json, ComfyUI and language models are used')
    parser.add_argument('--code', type=Path, default='cache/live', help='the folder with the program that runs')
    parser.add_argument('--data', type=Path, default='cache/live-data', help='the folder for its pictures, its history and its log')
    parser.add_argument('--port', type=int, default=18213)
    parser.add_argument('--label', default='測試版', help='shown on the page')
    parser.add_argument('--show', action='store_true', help='only print what would run, for Start-Test.ps1')
    options = parser.parse_args(argv)
    options.folder = options.folder.absolute()
    options.code, options.data = options.folder / options.code, options.folder / options.data
    options.board, options.stop = options.code / 'app/noctq_board.py', options.data / 'stop'
    return options


def settings(options):
    """The settings of the sandbox, with the port and the data of the preview. The file lies in another folder, so every path in it is a whole one."""
    os.environ['NOCTQ_CONFIG'] = str(options.folder / 'noctq.local.json')
    sys.path.insert(0, str(ROOT / 'app'))
    try:
        from noctq_config import CONFIG
    except ValueError as exc:
        sys.exit(str(exc))
    said = json.loads(CONFIG.source.read_text('utf-8-sig'))
    # An address that is not in the file is the one of the main copy.
    used = {'--port': options.port, 'comfy_url': CONFIG.comfy_port, 'ollama_url': CONFIG.ollama_port, **({'basalt_url': CONFIG.basalt_port} if CONFIG.basalt_models or 'basalt_url' in said else {})}
    for key, port in used.items():
        if port in MAIN:
            sys.exit(f'{key} is a port of the main copy. The preview needs another one.')
    if not options.board.is_file():
        sys.exit(f'There is no program at {options.board}')
    said.update({key: str(getattr(CONFIG, key)) for key in PATHS if said.get(key)}, comfy_dir=str(CONFIG.comfy_dir))
    if CONFIG.basalt_models:
        said['basalt_models'] = {str(CONFIG.basalt_models[Path(file).stem]): name for file, name in said['basalt_models'].items()}
    return {**said, 'board_port': options.port, 'data_dir': str(options.data / 'data'), 'environment': 'preview', 'label': options.label, 'other_ollama_url': '', 'backup_dir': ''}


def taken(port):
    with socket.socket() as probe:
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            probe.bind(('127.0.0.1', port))
        except OSError:
            return True
    return False


def keep(options, env):
    """Run the workbench until the file "stop" is there. Ends with the reason when it does not stay up."""
    log, short = options.data / 'board.log', 0
    while not options.stop.exists():
        began = time.monotonic()
        with log.open('ab') as out:
            mark = out.tell()
            board = subprocess.Popen([sys.executable, '-s', '-B', '-X', 'utf8', str(options.board)], env=env, cwd=options.folder, stdin=subprocess.DEVNULL, stdout=out, stderr=out,
                                     creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        say(f'started on {options.port}, PID {board.pid}')
        try:
            while board.poll() is None and not options.stop.exists():
                time.sleep(.5)
        finally:  # Also after Ctrl+C.
            if stopped := board.poll() is None:
                board.terminate()
                board.wait()
        if stopped:
            break
        say(f'ended with {board.returncode}')
        short = short + 1 if time.monotonic() - began < UP else 0
        if short == TRIES:
            with log.open('rb') as file:
                file.seek(mark)
                last = file.read().decode('utf-8', 'replace').strip().rpartition('\n')[2] or 'nothing'
            sys.exit(f'The workbench does not stay up. It ended {TRIES} times within {UP} s of its start. The log is {log}\nThe last line in it: {last}')
        time.sleep(PAUSE)
    say(f'stopped, because {options.stop} is there')


def main():
    options = parse()
    said = settings(options)
    if options.show:
        print(json.dumps({**{key: str(getattr(options, key)) for key in ('folder', 'code', 'data', 'label', 'board', 'stop')}, 'port': options.port, 'stopped': options.stop.exists()}))
        return
    if taken(options.port):
        sys.exit(f'Port {options.port} is in use, perhaps by a preview that runs already.')
    (options.data / 'data').mkdir(parents=True, exist_ok=True)
    file = options.data / 'settings.json'
    file.write_text(json.dumps(said), encoding='utf-8')
    env = {key: value for key, value in os.environ.items() if not key.startswith('NOCTQ_')}
    keep(options, {**env, 'NOCTQ_CONFIG': str(file), 'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1'})


if __name__ == '__main__':
    main()
