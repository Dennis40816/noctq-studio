// {"away": false, "settings": {"tailscale": {"state": "NeedsLogin"}}}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, group, tidy, weights} from '../kit.mjs';

export default {
  // The switch that lets the phone in, with every answer that Tailscale may give. A stand-in answers, see fake_tailscale.py.
  async connect() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `connect-${name}.png`)); } };
    const home = path.join(folder, 'main', 'tailscale'), say = said => fs.writeFileSync(path.join(home, 'says.json'), JSON.stringify(said)), asked = () => fs.existsSync(path.join(home, 'asked.txt')) ? fs.readFileSync(path.join(home, 'asked.txt'), 'utf8').trim().split('\n').map(x => JSON.parse(x)) : [];
    const state = text('#phoneState'), how = text('[aria-controls=phoneBox] small'), warned = `document.querySelector('[aria-controls=phoneBox]').classList.contains('warned')`, power = shown('#phoneRow'), link = `document.querySelector('#phoneGo').checkVisibility()&&document.querySelector('#phoneGo').href`, URL = 'https://my-pc.yak-bebop.ts.net/';
    const now = said => { say(said); return p.run('phone.look()'); }, both = async (name, what) => { for (const [w, h, size] of [[390, 844, '-phone'], [360, 740, '-small'], [1366, 768, '']]) { await p.size(w, h); if (w < 800 && !await p.run(shown('#phoneBox'))) await group('phoneBox'); await tidy(what + ' at ' + w); await look(name + size); } };
    // Neither the page nor the settings run Tailscale. Only a look at this group does.
    await p.click('#settingsOpen'); await p.until(`${how}==='還沒打開'`); await sleep(300); assert.deepEqual(asked(), []);
    // Tailscale answers too late once, as on a busy computer. The next answer comes without a press.
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const a=await real(u,...r);if(u!=='/api/phone'||!r[0]?.method)return a;window.fetch=real;return Response.json({...await a.json(),state:'silent',link:''});};})()`);
    await group('phoneBox'); await p.until(`/^Tailscale 沒有回應。/.test(${state})&&${shown('#phoneAgain')}`, 'no answer in time'); await p.until(`/^要先登入 Tailscale。/.test(${state})`, 'not logged in'); assert.deepEqual(await p.run(`[${power},${link},${warned}]`), [false, false, false]); await both('login', 'not logged in');
    // What the person does in the other program is seen without a click.
    say({state: 'NeedsLogin', auth: 'https://login.tailscale.com/a/123', linger: 2}); await p.until(`${link}==='https://login.tailscale.com/a/123'`, 'the way to log in');
    for (const [name, words] of [['NeedsMachineAuth', '這台電腦要等你核准'], ['Stopped', 'Tailscale 現在沒有連線'], ['Starting', 'Tailscale 正在連線'], ['InUseOtherUser', '別的 Windows 帳號正在用']]) { await now({state: name}); await p.until(`${state}.startsWith('${words}')`, name); assert.equal(await p.run(power), false); await tidy(name); }
    await look('starting'); await now({down: true}); await p.until(`/^連不上 Tailscale。/.test(${state})&&/Failed to connect/.test(${text('#phoneSaid')})`, 'it does not run'); await both('not-running', 'it does not run');
    await now({https: false}); await p.until(power, 'ready'); assert.match(await p.run(state), /^還沒有打開。/); assert.equal(await p.run(`document.querySelector('#phoneOn').checked`), false); await both('off', 'switched off');
    const quiet = asked().length; await sleep(4500); assert.equal(asked().length, quiet, 'as long as nothing has to change, nobody asks'); assert.equal(asked().some(words => words[0] === 'serve'), false);
    // Tailscale wants the person to agree first: its words, its link, and it goes on by itself afterwards.
    await p.click('#phoneOn'); await p.until(`/^還差一步/.test(${state})`, 'one more step'); assert.equal(await p.run(link), 'https://login.tailscale.com/f/serve?node=nTEST00CNTRL'); assert.match(await p.run(text('#phoneSaid')), /^Serve is not enabled on your tailnet\.\nTo enable, visit:\n/);
    assert.deepEqual(await p.run(`[${how},${warned},document.querySelector('#settingsOpen').title.split('\\n').at(-1),${shown('#phoneCard')}]`), ['還差一步', true, '從手機連線：還差一步', false], 'seen from outside'); await both('consent', 'one more step');
    say({}); await p.until(shown('#phoneCard'), 'it goes on by itself'); assert.deepEqual(await p.run(`[${text('#phoneUrl')},${how},${warned},${shown('#phoneSaid')},${shown('#phoneHere')},document.querySelector('#phoneOn').checked]`), [URL, '已打開', false, false, false, true]);
    assert.equal(await p.run(`(p=>p.getAttribute('d').split('M').length-1)(document.querySelector('#phoneCode path'))===qrCode('${URL}').flat().filter(Boolean).length`), true, 'the code is the one of this address'); await both('on', 'switched on'); await weights('switched on');
    await p.run(`navigator.clipboard.writeText=async t=>{window.copied=t}`); await p.click('#phoneCopy'); await p.until(`window.copied==='${URL}'`);
    for (const fold of ['怎麼設定', '誰連得進來']) { await p.run(`[...document.querySelectorAll('#phoneBox .fold')].find(f=>f.textContent.includes('${fold}')).open=true`); } await both('folds', 'the notes'); await p.run(`document.querySelectorAll('#phoneBox .fold').forEach(f=>f.open=false)`);
    // It is on, and Tailscale is not: the group says so, and the gear as well.
    await p.key('Escape', 27); say({state: 'Stopped'}); await p.click('#settingsOpen'); await p.until(`${how}==='Tailscale 沒有連線'&&${warned}`, 'told beside the name'); assert.deepEqual(await p.run(`[${power},${shown('#phoneCard')}]`), [true, false]); await both('stopped', 'on without a connection');
    // Off counts at once. What is left in Tailscale is cleared as soon as that can be done.
    await p.click('#phoneOn'); await p.until(`/^已經關掉，手機連不進來了。Tailscale 裡還留著一條設定/.test(${state})`, 'off'); await tidy('something is left'); await look('left'); await now({}); await p.until(`/^還沒有打開。/.test(${state})`, 'cleared'); assert.equal(fs.readFileSync(path.join(home, 'serves.json'), 'utf8'), '{}');
    say({fail: 'error: Access denied: serve config denied'}); await p.click('#phoneOn'); await p.until(`/^沒有打開。/.test(${state})&&/Access denied/.test(${text('#phoneSaid')})`, 'refused'); await both('failed', 'refused');
    say({}); await p.click('#phoneAgain'); await p.until(shown('#phoneCard'), 'once more'); await p.click('#phoneOn'); await p.until(`/^還沒有打開。/.test(${state})`);
    // A press while the page is just looking is not lost.
    say({hang: 1}); await p.run('phone.look()'); await sleep(200); say({}); await p.click('#phoneOn'); assert.equal(await p.run(state), '正在打開…'); await p.until(shown('#phoneCard'), 'pressed during a look'); await p.click('#phoneOn'); await p.until(`/^還沒有打開。/.test(${state})`);
    // The program is gone, or was never there. And the workbench does not answer.
    fs.renameSync(path.join(folder, 'main', 'tailscale.cmd'), path.join(folder, 'main', 'gone.cmd')); await p.key('Escape', 27); await p.click('#settingsOpen'); await p.until(`/^這台電腦還沒有 Tailscale。/.test(${state})`, 'not installed'); assert.deepEqual(await p.run(`[${power},${link}]`), [false, 'https://tailscale.com/download/windows']); await both('missing', 'not installed');
    fs.renameSync(path.join(folder, 'main', 'gone.cmd'), path.join(folder, 'main', 'tailscale.cmd')); await p.until(power, 'installed a moment ago');
    await p.run(`(()=>{const real=window.fetch;window.fetch=(u,...r)=>u==='/api/phone'?Promise.reject(new TypeError('gone')):real(u,...r)})()`); await p.click('#phoneOn'); await p.until(`/^連不上工作台。/.test(${state})&&!document.querySelector('#phoneOn').checked&&${shown('#phoneAgain')}`, 'no answer'); await tidy('no answer');
  },
};
