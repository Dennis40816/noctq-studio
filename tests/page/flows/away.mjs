// {"away": false, "settings": {"tailscale": {}}, "proxy": true}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, HERE, way, shown, text, p, group, isle, tidy, make} from '../kit.mjs';

export default {
  // The whole page through the address of the private network, on a phone.
  async away() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `away-${name}.png`)); } };
    const {url} = way, turned = on => p.until(`phoneState.textContent.startsWith('${on ? '已經打開' : '已經關掉'}')`);
    await p.click('#settingsOpen'); await group('phoneBox'); await p.until(shown('#phoneRow')); await p.click('#phoneOn'); await turned(true); await p.size(390, 844); await p.touch(true);
    await p.go(url); assert.deepEqual(await p.run(`[location.origin,isSecureContext,location.hostname]`), ['https://my-pc.yak-bebop.ts.net', true, 'my-pc.yak-bebop.ts.net']); await tidy('the start on a phone'); await look('start'); await p.touch(false);
    await make('a small wooden boat'); await tidy('a picture on a phone'); await look('picture'); assert.equal(await p.run(`document.querySelector('#canvasPhoto').src.startsWith('${url}')`), true);
    // What asks for the address by itself: the figures of the card, the picture of the library, a selection with its mask, and the package.
    assert.equal(await p.run(`fetch('/api/gpu-status').then(r=>r.status)`), 200); await p.click('#historyToggle'); await p.until(`[...document.querySelectorAll('#jobs img')].some(i=>i.naturalWidth>0)`, 'the library has its pictures'); await tidy('the library on a phone'); await look('library'); await p.click('#historyClose');
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1')); await p.click('#regionPanel summary'); await p.click('#drawOpen'); await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawPaint').disabled`); await sleep(300);
    const [left, top, wide, high] = await p.run(`(r=>[r.left,r.top,r.width,r.height])(document.querySelector('#drawCanvas').getBoundingClientRect())`); await p.drag([left + wide * .4, top + high * .4], [left + wide * .6, top + high * .6]); await p.until(`/可修改/.test(${text('#maskStats')})`); await p.click('#drawApply'); await p.until(`!document.querySelector('#drawDialog').open`);
    await make('Change the middle to a red ball'); await look('selection'); assert.deepEqual(await p.run(`Promise.all([fetch('/api/jobs/'+data.jobs[0].id+'/mask'),fetch('/api/jobs/'+data.jobs[0].id+'/replay-package',{method:'POST',headers:{'X-NoctQ-Board':'1','X-NoctQ-Replay':'1'}})]).then(all=>all.map(r=>r.status))`), [200, 200], 'the mask and the package');
    // What only the computer can do stays, and says so.
    await isle.open(); await isle.press('rare'); await p.until(shown('#comfyHome')); assert.match(await p.run(text('#comfyHome')), /只在電腦上打得開/); await tidy('the card on a phone'); await look('card'); await isle.shut();
    await p.run(`workflowInspector.show(data.jobs[0])`); await p.until(shown('#graphOpen'), 'the workflow is there'); assert.equal(await p.run(shown('#graphAway')), true); await tidy('the workflow on a phone'); await look('workflow'); await p.run(`document.querySelector('#workflowInspector').close()`);
    for (const [w, h] of [[360, 740], [390, 844]]) { await p.size(w, h); await p.click('#settingsOpen'); await p.until(`${text('[aria-controls=phoneBox] small')}==='已打開'`, 'told beside the name'); await tidy('the list at ' + w); await look('settings-' + w); await group('phoneBox'); await p.until(`${shown('#phoneCard')}&&${shown('#phoneHere')}`); await tidy('the switch at ' + w); await look('switch-' + w); if (w === 360) await p.run(`document.querySelector('#settingsDialog').close()`); }
    // Off from here: it closes the way that the page has come.
    assert.deepEqual(p.problems, [], 'nothing went wrong until here'); await p.click('#phoneOn'); await turned(false); assert.match(await p.run(text('#phoneState')), /要到電腦上用原本的網址才能再打開/); await look('closed');
    assert.equal(await p.run(`fetch('/api/jobs').then(r=>r.status)`), 400); await p.size(1366, 768); await p.go(HERE); assert.equal(await p.run(`data.jobs.length`), 2, 'and the computer goes on'); p.problems.length = 0;
  },
};
