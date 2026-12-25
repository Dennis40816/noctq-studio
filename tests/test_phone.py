"""The way in from a phone: which addresses the workbench takes, and what it asks of Tailscale. A stand-in answers, never the real program."""
import hashlib
import io
import json
import os
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'app')]
import alone  # noqa: E402, F401
import noctq_phone
from lab import Environment, mask, picture, png, stand_in
from noctq_phone import ADDR, FUNNEL, TARGET, Phone

NAME = 'my-pc.yak-bebop.ts.net'
STATUS, SERVES = ['status', '--peers=false', '--json'], ['serve', 'status', '--json']


def entry(target=TARGET, path='/'):
    return {'Handlers': {path: {'Proxy': target}}}


class Tailscale:
    """The stand-in, and what a test may look up or change in it."""

    def __init__(self, folder):
        self.home = Path(folder) / 'tailscale'

    def say(self, **said):
        (self.home / 'says.json').write_text(json.dumps(said), 'utf-8')

    def serve(self, config):
        (self.home / 'serves.json').write_text(json.dumps(config), 'utf-8')

    @property
    def serves(self):
        path = self.home / 'serves.json'
        return json.loads(path.read_text('utf-8')) if path.is_file() else {}

    @property
    def asked(self):
        path = self.home / 'asked.txt'
        return [json.loads(line) for line in path.read_text('utf-8').splitlines()] if path.is_file() else []


class Switch(unittest.TestCase):
    """What the switch does with every answer that Tailscale may give."""

    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True)))
        self.enterContext(mock.patch.object(noctq_phone.CONFIG, 'tailscale_exe', stand_in(self.folder)))
        self.tailscale, self.phone = Tailscale(self.folder), self.fresh()

    def fresh(self):
        """As after a restart of the workbench."""
        return Phone(self.folder / 'phone.json')

    def look(self, **more):
        self.phone.settle(**more)
        return self.phone.view()

    def turn(self, on):
        self.phone.switch(on)
        return self.phone.view()

    def takes(self, host, **headers):
        return self.phone.origin(SimpleNamespace(host=host, headers=headers))

    def test_on_and_off_again(self):
        self.assertEqual(self.look(), {'state': 'ready', 'said': '', 'link': '', 'on': False, 'url': '', 'left': False})
        self.assertEqual(self.tailscale.asked, [STATUS], 'as long as it is off, it only asks how Tailscale is')
        self.assertIsNone(self.takes(NAME))
        self.assertEqual(self.turn(True), {'state': 'on', 'said': '', 'link': '', 'on': True, 'url': f'https://{NAME}/', 'left': False})
        self.assertIn(['serve', '--bg', '--yes', '--https=443', '--set-path=/', TARGET], self.tailscale.asked)
        self.assertEqual(self.tailscale.serves, {'TCP': {'443': {'HTTPS': True}}, 'Web': {f'{NAME}:443': entry()}})
        self.assertEqual((self.takes(NAME), self.takes(ADDR)), ('https://' + NAME, TARGET))
        self.phone = self.fresh()
        self.assertEqual((self.phone.view()['on'], self.phone.view()['url'], self.takes(NAME)), (True, f'https://{NAME}/', 'https://' + NAME), 'a restart changes nothing, before anybody has asked Tailscale')
        before = len(self.tailscale.asked)
        self.assertEqual((self.look()['state'], self.tailscale.asked[before:]), ('on', [STATUS, SERVES]), 'what is there already is not made again')
        self.assertEqual(self.turn(False), {'state': 'ready', 'said': '', 'link': '', 'on': False, 'url': '', 'left': False})
        self.assertEqual((self.tailscale.serves, self.takes(NAME), self.takes(ADDR)), ({}, None, TARGET))
        self.assertFalse(any('funnel' in word for words in self.tailscale.asked for word in words))

    def test_only_these_two_addresses_count(self):
        self.turn(True)
        for host in ('evil.example', 'yak-bebop.ts.net', 'other-pc.yak-bebop.ts.net', 'x' + NAME, NAME + '.evil.example', NAME + ':443', NAME + ':8443', NAME + '.', NAME.upper(), '100.64.0.7', 'localhost', '', ADDR + '0', '[::1]'):
            self.assertIsNone(self.takes(host), host)
        for host in (NAME, ADDR):
            self.assertIsNone(self.takes(host, **{FUNNEL: '?1'}), 'nothing from the internet, also when somebody opens this port with Funnel by hand')

    def test_not_ready_yet(self):
        for state, told in (('NeedsLogin', 'login'), ('NeedsMachineAuth', 'approval'), ('Stopped', 'stopped'), ('Starting', 'starting'), ('NoState', 'starting'), ('InUseOtherUser', 'other')):
            self.tailscale.say(state=state)
            self.assertEqual(self.look()['state'], told)
        self.tailscale.say(state='NeedsLogin', auth='https://login.tailscale.com/a/123')
        self.assertEqual(self.look()['link'], 'https://login.tailscale.com/a/123')
        self.tailscale.say(state='NeedsLogin', auth='javascript:alert(1)')
        self.assertEqual(self.look()['link'], '')
        self.tailscale.say(name='')
        self.assertEqual(self.look()['state'], 'unnamed')
        self.tailscale.say(down=True)
        view = self.look()
        self.assertEqual(view['state'], 'away')
        self.assertIn('Failed to connect to local Tailscale daemon', view['said'])
        with mock.patch.object(noctq_phone.CONFIG, 'tailscale_exe', self.folder / 'nothing.exe'):
            self.assertEqual(self.look()['state'], 'missing')
        self.assertEqual([words for words in self.tailscale.asked if words != STATUS], [])

    def test_an_answer_with_a_link_may_take_its_time(self):
        """On a busy computer a program needs a moment to end. Its answer counts, also when there is an address in it."""
        self.tailscale.say(state='NeedsLogin', auth='https://login.tailscale.com/a/123', linger=2)
        view = self.look()
        self.assertEqual((view['state'], view['link']), ('login', 'https://login.tailscale.com/a/123'))

    def test_the_switch_waits_for_tailscale(self):
        """Turned on too early, it stays on, and works as soon as Tailscale does."""
        self.tailscale.say(state='Stopped')
        view = self.turn(True)
        self.assertEqual((view['on'], view['state'], view['url']), (True, 'stopped', ''))
        self.assertIsNone(self.takes(NAME))
        self.tailscale.say()
        self.assertEqual(self.look(alone=True)['url'], f'https://{NAME}/')

    def test_https_has_to_be_allowed_first(self):
        for waits in (True, False):  # The real program waits for the person, or ends at once. Tailscale decides which.
            self.tailscale.say(https=False, waits=waits)
            self.assertEqual(self.look()['state'], 'ready', 'the switch is there, although there is no certificate yet')
            begun = time.monotonic()
            view = self.turn(True)
            self.assertLess(time.monotonic() - begun, 20, 'the link is read while the program still waits, which it does for a minute')
            self.assertEqual((view['state'], view['link'], view['url'], view['on']), ('consent', 'https://login.tailscale.com/f/serve?node=nTEST00CNTRL', '', True))
            self.assertEqual(view['said'], 'Serve is not enabled on your tailnet.\nTo enable, visit:\nhttps://login.tailscale.com/f/serve?node=nTEST00CNTRL')
            self.assertIsNone(self.takes(NAME))
            before = len(self.tailscale.asked)
            self.assertEqual((self.look(), self.tailscale.asked[before:]), (view, [STATUS, SERVES]), 'it looks whether the person has agreed, and does not ask again')
            self.assertEqual(self.look(again=True)['link'], view['link'])
            self.assertIn(['serve', '--bg', '--yes', '--https=443', '--set-path=/', TARGET], self.tailscale.asked[before + 2:], 'unless somebody wants that')
            self.tailscale.say()
            self.assertEqual((self.look()['state'], self.takes(NAME)), ('on', 'https://' + NAME))
            self.assertEqual(self.turn(False)['state'], 'ready')

    def test_nothing_served_yet(self):
        for empty in ('{}', 'null'):  # The first is what 1.106.6 prints. The source allows the second.
            self.tailscale.say(empty=empty)
            self.assertEqual((self.turn(True)['state'], self.turn(False)['state'], self.tailscale.serves), ('on', 'ready', {}), empty)

    def test_nobody_is_asked_while_nobody_looks(self):
        self.tailscale.say(https=False)
        self.turn(True)
        self.phone, before = self.fresh(), len(self.tailscale.asked)
        view = self.look(alone=True)
        self.assertEqual((view['state'], view['link'], self.tailscale.asked[before:]), ('consent', noctq_phone.SETTINGS, [STATUS, SERVES]))

    def test_an_address_without_a_certificate_does_not_count(self):
        self.tailscale.serve({'TCP': {'443': {'HTTPS': True}}, 'Web': {f'{NAME}:443': entry()}})
        self.tailscale.say(https=False)
        view = self.turn(True)
        self.assertEqual((view['state'], view['link'], view['url']), ('consent', noctq_phone.SETTINGS, ''))

    def test_what_goes_wrong_is_told_in_the_words_of_tailscale(self):
        self.tailscale.say(fail='error: Access denied: serve config denied')
        view = self.turn(True)
        self.assertEqual((view['state'], view['said'], view['on'], view['url']), ('failed', 'error: Access denied: serve config denied', True, ''))
        self.tailscale.say(fail='error enabling https feature: see https://tailscale.com/s/x for help')
        view = self.look()
        self.assertEqual((view['state'], view['link']), ('failed', 'https://tailscale.com/s/x'), 'a page that explains it, and nothing to agree to')
        self.tailscale.say()
        self.assertEqual(self.look()['state'], 'on')

    def test_a_program_that_hangs_does_not_hold_this_up(self):
        ask = self.phone.ask
        self.tailscale.say(hang=6)
        with mock.patch.object(self.phone, 'ask', lambda *words, seconds=0: ask(*words, seconds=.5)):
            begun = time.monotonic()
            self.assertEqual(self.look()['state'], 'silent')
            self.assertLess(time.monotonic() - begun, 5)
        self.phone.closing.set()
        begun = time.monotonic()
        self.assertEqual(self.look()['state'], 'silent')
        self.assertLess(time.monotonic() - begun, 5, 'nor the end of the workbench')

    def test_a_file_that_is_no_program(self):
        broken = self.folder / 'broken.exe'
        broken.write_bytes(b'nothing to run')
        with mock.patch.object(noctq_phone.CONFIG, 'tailscale_exe', broken):
            view = self.look()
        self.assertEqual(view['state'], 'failed')
        self.assertTrue(view['said'])

    def test_what_the_person_serves_stays(self):
        others = {'TCP': {'443': {'HTTPS': True}, '8443': {'TCPForward': '127.0.0.1:5000'}, '9000': {'HTTP': True}},
                  'Web': {f'{NAME}:443': {'Handlers': {'/': {'Proxy': 'http://127.0.0.1:3000'}, '/files': {'Path': 'D:/files'}}}, f'{NAME}:9000': entry('http://127.0.0.1:9')}, 'AllowFunnel': {f'{NAME}:443': True}}
        self.tailscale.serve(others)
        self.assertEqual(self.turn(True)['url'], f'https://{NAME}:10000/', 'the first port that nobody uses')
        self.assertEqual((self.takes(NAME + ':10000'), self.takes(NAME)), (f'https://{NAME}:10000', None))
        # Something of theirs beside ours, at the same port.
        now = self.tailscale.serves
        now['Web'][f'{NAME}:10000']['Handlers']['/notes'] = {'Text': 'mine'}
        self.tailscale.serve(now)
        self.assertEqual(self.look()['state'], 'on')
        self.assertEqual(self.turn(False)['state'], 'ready')
        self.assertEqual(self.tailscale.serves, {'TCP': {**others['TCP'], '10000': {'HTTPS': True}}, 'Web': {**others['Web'], f'{NAME}:10000': {'Handlers': {'/notes': {'Text': 'mine'}}}}, 'AllowFunnel': others['AllowFunnel']})

    def test_an_entry_that_was_made_by_hand(self):
        """It is used, and it is not ours to take away. Neither is one that the person has put in the place of ours."""
        own = {'TCP': {'8443': {'HTTPS': True}}, 'Web': {f'{NAME}:8443': entry()}}
        self.tailscale.serve(own)
        self.assertEqual(self.turn(True)['url'], f'https://{NAME}:8443/')
        self.assertEqual((self.turn(False)['left'], self.tailscale.serves), (False, own))
        self.tailscale.serve({})
        self.turn(True)
        theirs = {'TCP': {'443': {'HTTPS': True}}, 'Web': {f'{NAME}:443': entry('http://127.0.0.1:3000')}}
        self.tailscale.serve(theirs)
        self.assertEqual((self.turn(False)['left'], self.tailscale.serves), (False, theirs))

    def test_a_port_that_is_open_to_the_internet_is_left_alone(self):
        self.turn(True)
        self.tailscale.serve({**self.tailscale.serves, 'AllowFunnel': {f'{NAME}:443': True}})
        self.assertEqual(self.look()['url'], f'https://{NAME}:8443/')

    def test_another_command_that_is_still_running_keeps_its_port(self):
        self.tailscale.serve({'Foreground': {'abc': {'TCP': {'443': {'HTTPS': True}}, 'Web': {f'{NAME}:443': entry('http://127.0.0.1:3000')}}}})
        self.assertEqual(self.turn(True)['url'], f'https://{NAME}:8443/')

    def test_off_counts_at_once_also_without_tailscale(self):
        self.turn(True)
        self.tailscale.say(state='Stopped')
        view = self.turn(False)
        self.assertEqual((view['on'], view['state'], view['left'], self.takes(NAME)), (False, 'stopped', True, None))
        self.assertTrue(self.tailscale.serves, 'it cannot be taken away now')
        self.phone = self.fresh()
        self.tailscale.say()
        view = self.look()
        self.assertEqual((view['state'], view['left'], self.tailscale.serves), ('ready', False, {}), 'the next look does it')
        self.turn(True)
        with mock.patch.object(noctq_phone.CONFIG, 'tailscale_exe', self.folder / 'nothing.exe'):
            view = self.turn(False)
        self.assertEqual((view['state'], view['left']), ('missing', False), 'without Tailscale there is nothing left')

    def test_what_cannot_be_taken_away_is_told(self):
        self.turn(True)
        self.tailscale.say(fail='error: Another client is changing the serve config; please try again.')
        view = self.turn(False)
        self.assertEqual((view['state'], view['left'], self.takes(NAME)), ('failed', True, None))
        self.assertIn('Another client', view['said'])

    def test_the_computer_gets_another_name(self):
        self.turn(True)
        self.tailscale.say(name='studio.yak-bebop.ts.net')
        self.assertEqual(self.look()['url'], 'https://studio.yak-bebop.ts.net/')
        self.assertEqual((self.takes('studio.yak-bebop.ts.net'), self.takes(NAME)), ('https://studio.yak-bebop.ts.net', None))

    def test_a_damaged_file_keeps_it_closed(self):
        for text in ('', '[]', '{"on": 1, "host": "evil.example"}', '{"on": true, "host": 5}', 'null'):
            (self.folder / 'phone.json').write_text(text, 'utf-8')
            self.phone = self.fresh()
            self.assertEqual((self.takes('evil.example'), self.phone.view()['url'], self.takes(ADDR)), (None, '', TARGET), text)

    def test_where_the_program_is(self):
        place = self.folder / 'Program Files' / 'Tailscale' / 'tailscale.exe'
        with mock.patch.object(noctq_phone.CONFIG, 'tailscale_exe', None), mock.patch.dict(os.environ, {'ProgramFiles': str(place.parents[1])}), mock.patch.object(noctq_phone.shutil, 'which', return_value=None) as which:
            self.assertIsNone(noctq_phone.program())
            which.return_value = str(self.folder / 'elsewhere.exe')
            self.assertEqual(noctq_phone.program(), self.folder / 'elsewhere.exe')
            place.parent.mkdir(parents=True)
            place.write_bytes(b'')
            self.assertEqual(noctq_phone.program(), place)


class Workbench(unittest.TestCase):
    """The same in a running workbench: who is let in."""

    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.main = Environment(cls.temporary.name, tailscale={}).start()
        cls.tailscale, cls.local = Tailscale(cls.main.folder), f'http://127.0.0.1:{cls.main.board_port}'

    @classmethod
    def tearDownClass(cls):
        cls.main.stop()
        cls.temporary.cleanup()

    def through(self, path, data=None, host=NAME, origin=f'https://{NAME}', raw=False, **headers):
        """As Tailscale Serve hands a request on: the Host stays, and a few headers are added."""
        return self.main.call(path, data, raw=raw, headers={'Host': host, 'Origin': origin, 'X-Forwarded-Host': host, 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '100.64.0.9', 'Tailscale-User-Login': 'somebody@example.com', 'Tailscale-User-Name': 'Some Body',
                                                           'Tailscale-User-Profile-Pic': 'https://example.com/me.png', 'Tailscale-Headers-Info': 'https://tailscale.com/s/serve-headers', 'Sec-Fetch-Site': 'same-origin', **headers})

    def turn(self, on):
        code, view = self.main.call('/api/phone', {'on': on})
        self.assertEqual((code, view['on']), (200, on), view)
        return view

    def test_who_is_let_in(self):
        job = {'prompt': 'a red fox in a forest', 'preset': 'draft'}
        self.assertEqual((self.through('/')[0], self.through('/api/jobs', job)[0]), (400, 400), 'switched off it is closed')
        self.assertEqual(self.turn(True)['url'], f'https://{NAME}/')
        self.addCleanup(self.main.call, '/api/phone', {'on': False})
        code, page = self.through('/', raw=True)
        self.assertEqual((code, page[:15]), (200, b'<!doctype html>'))
        code, sent = self.through('/api/jobs', job)
        self.assertEqual(code, 202, sent)
        done = self.main.wait(sent['id'])
        self.assertEqual(self.through(done['result']['url'], raw=True)[1][:4], b'\x89PNG')
        self.assertEqual(self.through('/api/gpu-status')[0], 200)
        # Host and Origin have to be the same address, and one of the two that count.
        for host, origin, code in ((NAME, self.local, 403), (NAME, 'https://evil.example', 403), (NAME, f'http://{NAME}', 403), (NAME, f'https://{NAME}:8443', 403), (NAME, 'null', 403), (NAME, '', 403),
                                   ('other.yak-bebop.ts.net', 'https://other.yak-bebop.ts.net', 400), ('evil.example', 'https://evil.example', 400), (NAME + ':8443', f'https://{NAME}:8443', 400),
                                   (f'127.0.0.1:{self.main.board_port}', f'https://{NAME}', 403)):
            self.assertEqual(self.through('/api/jobs', job, host, origin)[0], code, (host, origin))
        self.assertEqual(self.through('/api/jobs', job, **{'X-NoctQ-Board': ''})[0], 403)
        self.assertEqual(self.through('/api/jobs', **{FUNNEL: '?1'})[0], 400)
        self.assertEqual(self.main.call('/api/jobs', job)[0], 202, 'the computer itself goes on as before')
        self.turn(False)
        self.assertEqual((self.through('/')[0], self.through('/api/jobs', job)[0], self.tailscale.serves), (400, 400, {}))

    def test_drafts_and_conversations(self):
        """The phone reads and writes the same as the computer. Nobody else gets a word of it, and no browser keeps a copy."""
        self.turn(True)
        photo = io.BytesIO()
        picture((40, 30)).save(photo, 'JPEG')
        origin, name = f'http://127.0.0.1:{self.main.board_port}', hashlib.sha256(photo.getvalue()).hexdigest() + '.jpg'
        row = {'id': 'from the phone', 'kind': 'draft', 'key': 'new', 'n': 1, 'body': {'prompt': '在外面想到的', 'pictures': [{'name': name}]}}
        written = {'writer': 'p', 'device': 'phone', 'rows': [row, {'id': 't', 'kind': 'turn', 'key': 'talk', 'n': 1, 'body': {'question': '?'}}]}
        wrong = ({'origin': 'https://evil.example'}, {'origin': origin}, {'host': 'evil.example'}, {'host': NAME.upper()}, {'X-NoctQ-Board': '0'}, {FUNNEL: '?1'})
        for more in wrong:
            for path, data in (('/api/shared', written), ('/api/shared/talk/talk', {'forever': True}), ('/api/shared/picture', {})):
                self.assertIn(self.through(path, data, **more)[0], (400, 403), (path, more))
        self.assertEqual(self.main.call('/api/shared')[1]['drafts'], [])
        self.assertEqual(self.through('/api/shared', written)[0], 200)
        self.assertEqual([r['body'] for r in self.main.call('/api/shared')[1]['drafts']], [row['body']], 'the computer has it')
        request = urllib.request.Request(origin + '/api/shared/picture', data=photo.getvalue(), headers={'Host': NAME, 'Origin': f'https://{NAME}', 'X-NoctQ-Board': '1', 'Content-Type': 'image/jpeg'})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=20) as reply:
            self.assertEqual((json.load(reply), reply.headers['Cache-Control']), ({'name': name, 'lacked': True}, 'no-store'))
        reads = ('/api/shared', '/api/shared/talk/talk', '/api/shared/picture/' + name)
        self.assertEqual([self.through(path, raw=True)[0] for path in reads], [200] * 3)
        for more in ({'host': 'evil.example'}, {FUNNEL: '?1'}):
            self.assertEqual([self.through(path, raw=True, **more)[0] for path in reads], [400] * 3)
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(origin + reads[2], headers={'Host': NAME})) as reply:
            self.assertEqual((reply.headers['Cache-Control'], reply.headers['Content-Type']), ('no-store', 'image/jpeg'))
        self.turn(False)
        self.assertEqual([self.through(path, raw=True)[0] for path in reads], [400] * 3)

    def test_what_checks_the_address_by_itself(self):
        """The mask of a region and the replay package are asked for by the page only, on the phone as well."""
        self.turn(True)
        self.addCleanup(self.main.call, '/api/phone', {'on': False})
        code, job = self.through('/api/jobs', {'prompt': 'a blue door', 'preset': 'draft', 'upload': png(picture((1600, 900))), 'region_mask': mask((1600, 900), (600, 300, 1000, 600))})
        self.assertEqual(code, 202, job)
        self.assertEqual(self.main.wait(job['id'], seconds=60)['status'], 'done')
        for origin, code in ((f'https://{NAME}', 200), (self.local, 403), ('https://evil.example', 403)):
            self.assertEqual(self.through(f"/api/jobs/{job['id']}/mask", origin=origin, raw=True)[0], code, origin)
            self.assertEqual(self.through(f"/api/jobs/{job['id']}/replay-package", {}, origin=origin, raw=True, **{'X-NoctQ-Replay': '1'})[0], code, origin)
        self.assertEqual(self.through(f"/api/jobs/{job['id']}/mask", raw=True, **{'Sec-Fetch-Site': 'cross-site'})[0], 403)

    def test_only_the_page_itself_can_turn_the_switch(self):
        for headers in ({'Origin': 'https://evil.example'}, {'Origin': ''}, {'X-NoctQ-Board': ''}):
            self.assertEqual(self.main.call('/api/phone', {'on': True}, headers=headers)[0], 403)
        for wrong in ({'on': 'yes'}, {'on': None}, {'on': 1}, []):
            self.assertEqual(self.main.call('/api/phone', wrong)[0], 400, wrong)
        self.assertFalse(self.main.call('/api/phone')[1]['on'])


class Along(unittest.TestCase):
    def test_the_switch_for_what_starts_along(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder, start_with=["& 'D:/x/Start-Test.ps1' -Preview"]).start()
            self.addCleanup(env.stop)
            view = {'there': True, 'on': True, 'test': True}
            self.assertEqual(env.call('/api/start-with'), (200, view))
            for on in (False, False, True, True):
                self.assertEqual(env.call('/api/start-with', {'on': on}), (200, {**view, 'on': on}))
                self.assertEqual(len([*Path(folder).rglob('start-with-off')]), int(not on))
            for wrong in ({}, {'on': 1}, {'on': None}):
                self.assertEqual(env.call('/api/start-with', wrong)[0], 400)


class Restart(unittest.TestCase):
    def test_as_long_as_it_is_off_tailscale_is_never_run(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder, tailscale={}).start()
            self.addCleanup(env.stop)
            env.wait(env.submit())
            time.sleep(noctq_phone.AGAIN + 1)  # The time for a look has come and gone.
            self.assertEqual(env.call('/api/phone'), (200, {'state': None, 'said': '', 'link': '', 'on': False, 'url': '', 'left': False}))
            self.assertEqual((Tailscale(env.folder).asked, (env.folder / 'data/phone.json').exists()), ([], False))

    def test_it_is_still_on_after_a_restart(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            env = Environment(folder, tailscale={}).start()
            self.addCleanup(env.stop)
            tailscale, host = Tailscale(env.folder), {'Host': NAME}
            env.call('/api/phone', {'on': True})
            env.board.kill()
            # The computer starts again, and Tailscale is not ready yet. It has also lost what it served.
            tailscale.say(state='Starting')
            tailscale.serve({})
            before = len(tailscale.asked)
            env.board.start()
            self.assertEqual((env.call('/', raw=True, headers=host)[0], env.call('/api/phone')[1]['on']), (200, True))
            deadline = time.monotonic() + 30
            while len(tailscale.asked) == before and time.monotonic() < deadline:
                time.sleep(.1)
            tailscale.say()
            while env.call('/api/phone')[1]['state'] != 'on' and time.monotonic() < deadline:
                time.sleep(.2)
            self.assertEqual(tailscale.serves['Web'], {f'{NAME}:443': entry(f'http://127.0.0.1:{env.board_port}')}, 'it was put back by itself')


if __name__ == '__main__':
    unittest.main()
