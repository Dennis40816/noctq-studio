"""Starts a Python program that can reach only this computer, for the measurements of tools/measure.py.

    python measure_offline.py [-c CODE | -m MODULE | SCRIPT] ARGUMENTS

What it covers: every connection, message and question for a name that Python makes, also in asyncio, and the same in each Python program that this one starts
with subprocess. Other programs, such as curl, git or node, get proxy variables that lead to a proxy which refuses everything. The wanted address is written down in both cases.

What it does not cover: a program that is not Python and ignores the proxy variables, a Python started through a batch file, a shell or multiprocessing, a library in C that
opens its own connection, and an engine that ran before, such as ComfyUI or Ollama. It is a guard against mistakes, not a wall. The network of the computer itself is never touched."""
import importlib.util
import json
import os
import re
import socket
import subprocess
import sys
import threading

FILE = os.path.abspath(__file__)
HERE = {'127.0.0.1', '::1', 'localhost'}
CLOSED = {18188, 18189, 18190, 18191, 18886}  # The daily workbench. No measurement talks to it.
LOG = 'NOCTQ_OFFLINE_LOG'  # The file that keeps the addresses. The variable goes to every program below.
_on = False


class NoNetwork(PermissionError):
    """Libraries treat it like any connection that did not come about."""


def note(address):
    if path := os.environ.get(LOG):
        with open(path, 'a', encoding='utf-8') as file:
            file.write(json.dumps(address) + '\n')


def wanted(path):
    """The addresses that were asked for, each once."""
    try:
        with open(path, encoding='utf-8') as file:
            return list(dict.fromkeys(json.loads(line) for line in file if line.strip()))
    except (OSError, ValueError):
        return []


def allow(address):
    """address: (host, port, ...). Anything else is a socket of this computer."""
    if not isinstance(address, tuple) or not address:
        return
    host, port = address[0], address[1] if len(address) > 1 else None
    host = host.decode('ascii', 'replace') if isinstance(host, (bytes, bytearray)) else host
    if host in (None, ''):
        return
    if str(host).lower() not in HERE:
        name = f'{host}:{port}' if port else str(host)
        note(name)
        raise NoNetwork(f'No connection to {name}: this runs without the internet.')
    if port in CLOSED or str(port) in map(str, CLOSED):
        note(f'{host}:{port}')
        raise NoNetwork(f'No connection to port {port}: it belongs to the daily workbench.')


def watch(event, args):
    if event in ('socket.connect', 'socket.sendto', 'socket.sendmsg'):
        allow(args[1])
    elif event == 'socket.getaddrinfo':
        allow((args[0], args[1]))
    elif event in ('socket.gethostbyname', 'socket.gethostbyaddr'):
        allow((args[0],))
    elif event == 'socket.getnameinfo':
        allow(args[0])


def guarded(command):
    """The same command for a Python program, started through this file. Everything else stays as it is."""
    if not isinstance(command, (list, tuple)) or not command:
        return command
    parts = [os.fsdecode(p) for p in command]
    if not re.fullmatch(r'python(?:w|[\d.]+)?(?:\.exe)?', os.path.basename(parts[0]), re.I):
        return command
    n = 1
    while n < len(parts) and parts[n].startswith('-') and parts[n] not in ('-c', '-m'):
        flag = parts[n]
        if flag == '-' or flag.startswith('--') or flag[1] in 'Vh?' or flag[1] not in 'XW' and flag[-1] in 'cm':
            return command  # A program from the keyboard, a question for the version, or flags in one word.
        n += 2 if flag in ('-X', '-W') else 1
    if n >= len(parts) or os.path.normcase(os.path.abspath(parts[n])) == os.path.normcase(FILE):
        return command
    return [*parts[:n], FILE, *parts[n:]]


class Refuser:
    """A proxy that lets nothing through and writes down where a program wanted to go."""

    def __init__(self):
        self.server = socket.create_server(('127.0.0.1', 0))
        self.port = self.server.getsockname()[1]
        threading.Thread(target=self.serve, daemon=True, name='refusing proxy').start()

    def serve(self):
        while True:
            try:
                client, _ = self.server.accept()
            except OSError:
                return
            with client:
                try:
                    client.settimeout(3)
                    words = client.recv(4096).decode('latin-1').split()
                    if len(words) > 1:
                        where = words[1].partition('://')[2].partition('/')[0] or words[1]  # http://host/path, or host:443 for the others.
                        note(where if ':' in where else where + ':80')
                    client.sendall(b'HTTP/1.1 403 No network\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
                except OSError:
                    pass

    def variables(self):
        way = f'http://127.0.0.1:{self.port}'
        return {**{k: way for k in ('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY')}, 'NO_PROXY': '127.0.0.1,localhost,::1', 'HF_HUB_OFFLINE': '1', 'TRANSFORMERS_OFFLINE': '1'}


def install():
    """For this process, and for what it starts. It cannot be taken away again."""
    global _on
    if _on:
        return
    _on = True
    sys.addaudithook(watch)
    first = subprocess.Popen.__init__

    def begin(self, args, *more, **options):
        first(self, guarded(args), *more, **options)
    subprocess.Popen.__init__ = begin
    if sys.platform == 'win32':  # asyncio connects through a function of Windows there, and nobody is told.
        from asyncio.windows_events import IocpProactor
        connect, send = IocpProactor.connect, IocpProactor.sendto

        def connected(self, conn, address):
            allow(address)
            return connect(self, conn, address)

        def sent(self, conn, buf, flags=0, addr=None):
            allow(addr)
            return send(self, conn, buf, flags, addr)
        IocpProactor.connect, IocpProactor.sendto = connected, sent


def run(args):
    """As Python itself would start them."""
    install()
    own = bool(sys.path) and os.path.normcase(sys.path[0]) == os.path.normcase(os.path.dirname(FILE))  # The private Python puts no folder there.
    if args[0] == '-m':
        import runpy
        sys.argv = args[1:]
        if own:
            sys.path[0] = os.getcwd()
        runpy.run_module(args[1], run_name='__main__', alter_sys=True)
        return
    space = sys.modules['__main__'].__dict__
    space.clear()
    space.update(__name__='__main__', __builtins__=__builtins__, __doc__=None, __spec__=None, __loader__=None, __package__=None)
    if args[0] == '-c':
        code, sys.argv, folder, name = args[1], ['-c', *args[2:]], '', '<string>'
    else:
        with open(args[0], 'rb') as file:
            code = file.read()
        sys.argv, folder, name = args, os.path.dirname(os.path.abspath(args[0])), args[0]
        space['__file__'] = name
    if own:
        sys.path[0] = folder
    exec(compile(code, name, 'exec'), space)


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    spec = importlib.util.spec_from_file_location('measure_offline', FILE)  # A module of its own, because the program gets this one's place.
    sys.modules['measure_offline'] = module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.run(sys.argv[1:])
