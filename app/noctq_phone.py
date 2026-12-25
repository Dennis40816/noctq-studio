"""The way in from a phone, through Tailscale, a private network between the devices of one person.

The workbench itself keeps listening on 127.0.0.1 only. When the person switches this on, Tailscale Serve hands an HTTPS address of that
network on to it, and the workbench takes this one name besides its own. Tailscale Funnel, which opens an address to the whole internet,
is never started here, and what comes through one is refused.

Tailscale is not run before the person opens this part of the settings or has switched it on. What it has to say is passed on as it is.
"""
import asyncio
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

from aiohttp import web

from noctq_config import CONFIG

ADDR = CONFIG.board_addr
TARGET = 'http://' + ADDR
STATE = CONFIG.data_dir / 'phone.json'
PORTS = (443, 8443, 10000, *range(8444, 8544))  # The first one that nothing else uses. With 443 the address needs no number.
FUNNEL = 'Tailscale-Funnel-Request'  # Tailscale sets it on what comes from the internet, and takes it off everything else.
SETTINGS = 'https://console.tailscale.com/admin/dns'
LINK = re.compile(r'https://[^\s"<>]+')
NOTHING = {'on': False, 'host': '', 'port': 0, 'added': False}  # added: the entry at this port is ours to take away again.
WAITS = {'NeedsLogin': 'login', 'NeedsMachineAuth': 'approval', 'Stopped': 'stopped', 'InUseOtherUser': 'other'}
AGAIN, LATEST = 5, 900  # Seconds until the next look by itself, while Tailscale is not ready.
log = logging.getLogger('noctq-board.phone')


class Trouble(Exception):
    """Why it does not work now: a state that the page has words for, what Tailscale said, and where the person can do something about it."""

    def __init__(self, state, said='', link=''):
        super().__init__(state)
        self.told = {'state': state, 'said': '\n'.join(line.strip() for line in said.splitlines() if line.strip())[:2000], 'link': link}


def program():
    """Where tailscale.exe is, or None. When it was installed a moment ago, the PATH of this process does not have it yet."""
    if CONFIG.tailscale_exe:
        return CONFIG.tailscale_exe if CONFIG.tailscale_exe.is_file() else None
    usual = Path(os.environ.get('ProgramFiles') or 'C:/Program Files') / 'Tailscale' / 'tailscale.exe'
    found = usual if usual.is_file() else shutil.which('tailscale')
    return Path(found) if found else None


# ---------- what Tailscale serves ----------
def leads_here(config, at):
    """Whether the root of this address, 'name:port', is handed on to this workbench."""
    site = (config.get('Web') or {}).get(at) or {}
    return ((site.get('Handlers') or {}).get('/') or {}).get('Proxy', '').rstrip('/') == TARGET


def port_of(at):
    return int(at.rpartition(':')[2])


def taken(config):
    """The ports that something else uses, or that are open to the internet."""
    used = set()
    for part in (config, *(config.get('Foreground') or {}).values()):
        web_at = part.get('Web') or {}
        ours = {port_of(at) for at, site in web_at.items() if leads_here(part, at) and len(site['Handlers']) == 1}
        used |= {*map(int, part.get('TCP') or {}), *map(port_of, web_at)} - ours
        used |= {port_of(at) for at, on in (part.get('AllowFunnel') or {}).items() if on}
    return used


class Phone:
    def __init__(self, file=STATE):
        self.file, self.kept = file, {**NOTHING}
        self.seen = {'state': None, 'said': '', 'link': ''}  # Nobody has looked yet.
        self.asking, self.writing, self.closing = threading.Lock(), threading.Lock(), threading.Event()
        try:
            found = json.loads(file.read_text('utf-8'))
            self.kept.update({key: found[key] for key, usual in NOTHING.items() if type(found.get(key)) is type(usual)})
        except FileNotFoundError:
            pass
        except (OSError, ValueError, AttributeError) as exc:  # Closed is the safe side.
            log.warning('The settings for the phone cannot be read, so it stays off: %s', exc)

    def remember(self, **changes):
        with self.writing:
            now = {**self.kept, **changes}
            if now == self.kept:
                return
            half = self.file.with_suffix('.tmp')
            half.write_text(json.dumps(now, indent=2), 'utf-8')
            os.replace(half, self.file)
            self.kept = now

    def origin(self, req):
        """The origin of a page that was opened at this Host, or None when the Host is not ours. The only place that knows which ones are.

        Both have to match exactly. A name that some other site points at this computer is refused, and so is a request that such a site sends."""
        if FUNNEL in req.headers:
            return None
        if req.host == ADDR:
            return TARGET
        kept = self.kept
        return 'https://' + kept['host'] if kept['on'] and kept['host'] and req.host == kept['host'] else None

    def view(self):
        kept = self.kept
        return {**self.seen, 'on': kept['on'], 'url': f"https://{kept['host']}/" if kept['on'] and kept['host'] else '', 'left': kept['added'] and not kept['on']}

    # ---------- asking Tailscale ----------
    def ask(self, *words, seconds=15, asks=False):
        """(how it ended, what it printed, what it complained about). None: it was ended here, because it took too long or waits until somebody follows a link.

        asks: this command may print a link and then wait for the person. For all others a link is a part of the answer, and a busy computer needs a while to end a program."""
        if not (exe := program()):
            raise Trouble('missing')
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:  # Files instead of pipes, so that nothing can hold this up.
            out, err = Path(folder) / 'out', Path(folder) / 'err'
            read = lambda path: path.read_text('utf-8', errors='replace')
            with out.open('wb') as said, err.open('wb') as wrong:
                try:
                    process = subprocess.Popen([str(exe), *words], stdin=subprocess.DEVNULL, stdout=said, stderr=wrong, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
                except OSError as exc:
                    raise Trouble('failed', str(exc)) from None
            end, linked = time.monotonic() + seconds, False
            while process.poll() is None and time.monotonic() < end and not self.closing.is_set():
                if asks and not linked and LINK.search(read(out) + read(err)):
                    linked, end = True, min(end, time.monotonic() + 1)  # The rest of the line may still come, or the end of a program that is done.
                time.sleep(.05)
            if (code := process.poll()) is None:
                process.kill()
                process.wait()
            return code, read(out), read(err)

    def told(self, *words):
        """An answer in JSON. Nothing at all is an answer too."""
        code, out, err = self.ask(*words, '--json')
        try:
            found = json.loads(out) or {}
        except ValueError:
            found = None
        if code is None:
            raise Trouble('silent')
        if code or not isinstance(found, dict):
            raise Trouble('away', err or out)
        return found

    def here(self):
        """(the name of this computer in the network, whether it may have a certificate). Trouble while Tailscale is not connected."""
        now = self.told('status', '--peers=false')
        if now.get('BackendState') != 'Running':
            link = str(now.get('AuthURL') or '')
            raise Trouble(WAITS.get(now.get('BackendState'), 'starting'), link=link if LINK.fullmatch(link) else '')
        name = str((now.get('Self') or {}).get('DNSName') or '').rstrip('.').lower()
        if not name:
            raise Trouble('unnamed', link=SETTINGS)
        return name, name in (now.get('CertDomains') or ())

    # ---------- making it so ----------
    def settle(self, again=False, alone=False):
        """Bring Tailscale in line with the switch, as far as that goes now. The answer is in view().

        again: ask Tailscale once more, although it already waits for the person. alone: nobody looks, so nothing is asked that a person has to answer."""
        with self.asking:
            on = self.kept['on']
            try:
                self.serve(again, alone) if on else self.clear()
            except Trouble as trouble:
                self.seen = trouble.told
            else:
                self.seen = {'state': 'on' if on else 'ready', 'said': '', 'link': ''}

    def serve(self, again, alone):
        name, certified = self.here()
        config, port = self.told('serve', 'status'), self.kept['port']
        there = [at for at in config.get('Web') or () if at.rpartition(':')[0] == name and leads_here(config, at) and not (config.get('AllowFunnel') or {}).get(at)]
        if f'{name}:{port}' not in there:
            if there:  # The person has done this by hand. It is used, and it stays when the switch goes off.
                port = port_of(there[0])
                self.remember(port=port, added=False)
            else:
                if not certified and not again and (alone or self.seen['state'] == 'consent'):
                    raise Trouble('consent', self.seen['said'], self.seen['link'] or SETTINGS)
                port = self.add(name, config)
        if not certified:
            raise Trouble('consent', link=SETTINGS)
        self.remember(host=name + ('' if port == 443 else f':{port}'))

    def add(self, name, config):
        """Hand a port of the address on to this workbench. It is noted down before, so that it can be taken away whatever happens."""
        used = taken(config)
        port = next(port for port in (self.kept['port'], *PORTS) if port and port not in used)
        self.remember(port=port, added=True)
        code, out, err = self.ask('serve', '--bg', '--yes', f'--https={port}', '--set-path=/', TARGET, seconds=30, asks=True)
        if leads_here(self.told('serve', 'status'), f'{name}:{port}'):
            return port
        said = '\n'.join(filter(str.strip, (out, err)))
        link = (LINK.search(said) or [''])[0]
        raise Trouble('failed' if code else 'consent' if link else 'silent' if code is None else 'failed', said, link)

    def clear(self):
        """Take away what was added here, and nothing else. Whether that is needed or not, Trouble tells what keeps the switch from working."""
        done = {key: usual for key, usual in NOTHING.items() if key != 'on'}  # The switch may have been turned again by now.
        if self.kept['added'] and not program():
            self.remember(**done)  # It went away together with Tailscale.
        name, _ = self.here()
        at = f"{name}:{self.kept['port']}"
        if self.kept['added'] and leads_here(self.told('serve', 'status'), at):
            _, out, err = self.ask('serve', '--yes', f"--https={self.kept['port']}", '--set-path=/', 'off')
            if leads_here(self.told('serve', 'status'), at):
                raise Trouble('failed', err or out)
        self.remember(**done)

    def switch(self, on):
        self.remember(on=on)  # Off counts at once, whatever Tailscale does about it.
        self.settle(again=True)


phone = Phone()


def mount_phone(app, board):
    async def show(req):
        """What is known already. It never runs Tailscale."""
        return board.reply(phone.view())

    async def act(req):
        """Look how it is now, after the switch was turned if that was asked for."""
        try:
            b = await board.body(req)
        except ValueError:
            b = {'on': None}
        if 'on' in b and not isinstance(b['on'], bool):
            return board.error(400, '內容不完整。')
        try:
            await (asyncio.to_thread(phone.switch, b['on']) if 'on' in b else asyncio.to_thread(phone.settle, again=b.get('again') is True))
        except OSError as exc:
            return board.error(500, f'沒有存下設定：{exc.strerror or exc}')
        return board.reply(phone.view())

    async def watch(app):
        async def always():
            """After a start of the computer, Tailscale may need longer than the workbench. As soon as it works, nobody looks any more."""
            wait = AGAIN
            while True:
                await asyncio.sleep(wait)
                if not phone.kept['on'] or phone.seen['state'] == 'on':
                    wait = AGAIN
                    continue
                try:
                    await asyncio.to_thread(phone.settle, alone=True)
                except Exception as exc:  # The next look may do better.
                    log.warning('Could not look at Tailscale: %r', exc)
                wait = min(wait * 2, LATEST)
        task = asyncio.create_task(always())
        yield
        phone.closing.set()
        task.cancel()

    app.cleanup_ctx.append(watch)
    app.add_routes([web.get('/api/phone', show), web.post('/api/phone', act)])
