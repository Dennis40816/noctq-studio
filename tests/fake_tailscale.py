"""A stand-in for tailscale.exe, for the few commands that the workbench uses: python fake_tailscale.py FOLDER words...

FOLDER/says.json is written by the test: {"state", "name", "https", "auth", "down", "fail", "hang", "linger", "waits", "empty"}.
hang: seconds before it does anything. linger: seconds until it ends after it has answered.
FOLDER/serves.json is what 'serve' keeps, in the form of the real one (ServeConfig in ipn/serve.go).
FOLDER/asked.txt has one line of JSON for every call.
The words, the output and the messages follow the source of Tailscale 1.106 (cmd/tailscale/cli/serve_v2.go and serve_legacy.go, status.go),
and what 1.106.6 answered on a computer where nothing was served and HTTPS was not enabled yet: '{}', and null for CertDomains.
"""
import json
import sys
import time
from pathlib import Path

HOME, words = Path(sys.argv[1]), sys.argv[2:]
CONSENT = '\nServe is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=nTEST00CNTRL\n'


def says():
    return {'state': 'Running', 'name': 'my-pc.yak-bebop.ts.net', 'https': True, 'auth': '', 'down': False, 'fail': '', 'hang': 0, 'linger': 0, 'waits': True, 'empty': '{}',
            **json.loads((HOME / 'says.json').read_text('utf-8'))}


def serves(config=None):
    path = HOME / 'serves.json'
    if config is not None:
        path.write_text(json.dumps(config), 'utf-8')
    return json.loads(path.read_text('utf-8')) if path.is_file() else {}


def fail(text):
    print(text, file=sys.stderr)
    sys.exit(1)


def status(now):
    ready, name = now['state'] == 'Running', now['name']
    print(json.dumps({
        'Version': '1.106.6', 'TUN': True, 'BackendState': now['state'], 'HaveNodeKey': ready, 'AuthURL': now['auth'], 'TailscaleIPs': ['100.64.0.7'] if ready else None,
        'Self': {'HostName': 'MY-PC', 'DNSName': name + '.' if ready else '', 'OS': 'windows'}, 'Health': [], 'MagicDNSSuffix': name.partition('.')[2],
        'CurrentTailnet': {'Name': 'somebody@example.com', 'MagicDNSSuffix': name.partition('.')[2], 'MagicDNSEnabled': True} if ready else None,
        'CertDomains': [name] if ready and now['https'] else None, 'Peer': None, 'User': None}, indent=2))


def serve(now):
    flags = dict(word.lstrip('-').partition('=')[::2] for word in words[1:] if word.startswith('--'))
    rest = [word for word in words[1:] if not word.startswith('--')]
    if set(flags) - {'bg', 'yes', 'https', 'set-path'} or len(rest) != 1:
        fail('flag provided but not defined')
    port, path, config = flags['https'], flags['set-path'], serves()
    at, sites = f"{now['name']}:{port}", config.setdefault('Web', {})
    if now['state'] != 'Running':
        fail('panic: runtime error: invalid memory address or nil pointer dereference')  # The real one has no name to work with then.
    if rest == ['off']:
        if path not in sites.get(at, {}).get('Handlers', {}):
            fail('error: failed to remove web serve: handler does not exist\n\ntry `tailscale serve --help` for usage info')
        if now['fail']:
            fail(now['fail'])
        del sites[at]['Handlers'][path]
        if not sites[at]['Handlers']:
            del sites[at], config['TCP'][port]
            config.get('AllowFunnel', {}).pop(at, None)
        serves({key: value for key, value in config.items() if value})
        return
    if not now['https']:
        print(CONSENT, flush=True)
        if not now['waits']:
            sys.exit(0)
        end = time.monotonic() + 60  # The real one waits until the person has agreed. The workbench does not, and has ended it by then.
        while time.monotonic() < end and (HOME / 'says.json').is_file() and not says()['https']:
            time.sleep(.2)
        return
    if now['fail']:
        fail(now['fail'])
    if config.get('TCP', {}).get(port, {}).get('TCPForward'):
        fail('error: cannot serve web; already serving TCP\n\ntry `tailscale serve --help` for usage info')
    config.setdefault('TCP', {})[port] = {'HTTPS': True}
    sites.setdefault(at, {'Handlers': {}})['Handlers'][path] = {'Proxy': rest[0]}
    config.get('AllowFunnel', {}).pop(at, None)
    serves({key: value for key, value in config.items() if value})
    shown = f"https://{now['name']}{'' if port == '443' else ':' + port}{path}"
    print(f'Available within your tailnet:\n\n{shown}\n|-- proxy {rest[0]}\n\nServe started and running in the background.\nTo disable the proxy, run: tailscale serve --https={port} off')


with (HOME / 'asked.txt').open('a', encoding='utf-8') as file:
    file.write(json.dumps(words) + '\n')
now = says()
time.sleep(now['hang'])
if now['down']:
    fail('Failed to connect to local Tailscale daemon for /localapi/v0/status; not running? Error: dial tcp: connect: No connection could be made because the target machine actively refused it.')
if words == ['status', '--peers=false', '--json']:
    status(now)
    sys.stdout.flush()
    time.sleep(now['linger'])
elif words == ['serve', 'status', '--json']:
    print(json.dumps(serves(), indent=2) if serves() else now['empty'])
elif words[0] == 'serve':
    serve(now)
else:
    fail(f'tailscale: unknown subcommand: {words[0]}')
