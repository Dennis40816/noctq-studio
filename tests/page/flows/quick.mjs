import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {shown, text, p, make} from '../kit.mjs';

export default {
  async quick() {
    // What a press does shows at once, however slow the line is. The next press waits for nothing, and all of it is taken back when the server says no.
    for (const words of ['a red fox', 'a green teapot', 'a stone bridge', 'a small boat']) await make(words);
    await p.run(`{const real=window.fetch;window.slow=0;window.refuse=false;window.verdicts=[];window.hang=false;window.fetch=async(a,o)=>{if(o?.method==='POST'){if(window.hang)return new Promise((_,bad)=>o.signal?.addEventListener('abort',()=>bad(o.signal.reason)));await new Promise(r=>setTimeout(r,window.slow));if(verdicts.length&&/archive|star/.test(a)?verdicts.shift():window.refuse)return Response.json({error:'測試說不行。'},{status:503});}return real(a,o);};}`); // verdicts: whether it refuses the next ones, in their order
    const [a, b, c, d] = await p.run('data.jobs.map(j=>j.id)'), now = `[data.jobs.map(j=>j.id),document.querySelectorAll('#reel .tile-slot').length]`, still = () => p.until('!archiving', 'the server has answered'), said = text('#toastText');
    await p.run('slow=1200');
    assert.deepEqual(await p.run(`(()=>{void archiveNow(['${b}'],true);void archiveNow(['${c}'],true);return ${now};})()`), [[a, d], 2], 'two, one straight after the other');
    await still(); assert.deepEqual(await p.run(now), [[a, d], 2]); assert.deepEqual(await p.run('data.trash.map(j=>j.id).sort()'), [b, c].sort());
    // Undo, while the server has not even heard of it. It brings back this one and not the one before.
    assert.deepEqual(await p.run(`(()=>{void archiveNow(['${d}'],true);const gone=${now};void undoArchive();return gone;})()`), [[a], 1]);
    await still(); assert.deepEqual(await p.run(now), [[a, d], 2], 'only the last one came back'); assert.match(await p.run(said), /^已復原 1 筆/);
    // The server says no.
    await p.run('slow=300;refuse=true'); assert.deepEqual(await p.run(`(()=>{void archiveNow(['${d}'],true);return ${now};})()`), [[a], 1]);
    await still(); assert.deepEqual(await p.run(now), [[a, d], 2], 'it is back in its place'); assert.match(await p.run(said), /^變更沒有完成。/);
    assert.equal(await p.run(`(()=>{void toggleStar(data.jobs[1]);return data.jobs[1].starred;})()`), true); await p.until(`!data.jobs[1].starred&&/測試說不行/.test(${said})`, 'the star is taken back');
    await p.run('refuse=false'); await p.run(`void archiveNow(['${a}'],true)`); await still(); await p.run('refuse=true');
    assert.deepEqual(await p.run(`(()=>{void undoArchive();return archiving;})()`), true); await p.until(`${now}[0].length===2`, 'it is seen before the answer'); await still(); assert.deepEqual(await p.run(now), [[d], 1], 'and stays in the trash'); assert.match(await p.run(said), /^復原沒有完成。/);
    await p.run('refuse=false;slow=0;listingTag=null;void poll()'); await p.until(`data.trash.length===3`); assert.deepEqual(await p.run(now), [[d], 1], 'the server says the same');
    // All four again. A star that was pressed twice and refused twice is as it was before, and so is one that nobody answers.
    const post = (path, body) => p.run(`fetch('/api/${path}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(${JSON.stringify(body)})}).then(r=>r.json())`), anew = 'listingTag=null;listingBody=null;void poll()';
    await post('archive', {ids: [a, b, c], archive: false}); await p.run(anew); await p.until('data.jobs.length===4');
    const star = `data.jobs.find(j=>j.id==='${a}').starred`, twice = `(()=>{const j=()=>data.jobs.find(j=>j.id==='${a}'),seen=[];for(let i=0;i<2;i++){void toggleStar(j());seen.push(j().starred);}return seen;})()`, answered = () => p.until('!starring.size', 'every press on the star has its answer'), kept = () => p.run(`fetch('/api/jobs').then(r=>r.json()).then(d=>!!d.jobs.find(j=>j.id==='${a}').starred)`);
    await p.run('slow=300;verdicts=[true,true]'); assert.deepEqual(await p.run(twice), [true, false]); await answered(); assert.deepEqual([await p.run(star), await kept()], [false, false], 'both were refused');
    await p.run('verdicts=[false,true]'); await p.run(twice); await answered(); assert.deepEqual([await p.run(star), await kept()], [true, true], 'only the second was refused'); await p.run(`void toggleStar(data.jobs.find(j=>j.id==='${a}'))`); await answered();
    await p.run('slow=1500'); assert.equal(await p.run(`(async()=>{void toggleStar(data.jobs.find(j=>j.id==='${a}'));listingTag=null;listingBody=null;await poll();return ${star};})()`), true, 'a list that comes before the answer does not take it back'); await answered(); assert.deepEqual([await p.run(star), await kept()], [true, true]);
    await p.run(`{const real=AbortSignal.timeout.bind(AbortSignal);AbortSignal.timeout=ms=>real(ms===12000?300:ms);window.usual=()=>{AbortSignal.timeout=real;};}hang=true;void toggleStar(data.jobs.find(j=>j.id==='${a}'))`); assert.equal(await p.run(star), false); await p.until(`${star}&&/^等候工作台回應逾時。/.test(${said})`, 'nobody answers, and it says so'); await p.run('hang=false;slow=0;usual();hideToast()');
    // Large: the second press takes back the first one, also when a new list has come since it was opened.
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${a}'))`); await p.until(`${shown('#canvasPhoto')}&&!document.querySelector('#canvasLarge').disabled`); await p.click('#canvasLarge'); await p.until('imagePreview.open'); await p.run(anew); await p.until(`data.jobs.find(j=>j.id==='${a}')!==previewJob`, 'a new list');
    await p.run(`slow=300;{const b=document.querySelector('#previewStar');b.click();b.click();}`); await answered(); assert.deepEqual([await p.run(star), await kept(), await p.run(`document.querySelector('#previewStar').ariaPressed`)], [true, true, 'true'], 'off and on again'); await p.key('Escape', 27); await p.until('!imagePreview.open');
    // The first of three is refused. That stays on the screen, whatever goes well behind it. Somebody who goes on later has read it.
    const failed = `document.querySelector('#toast').classList.contains('failed')&&${shown('#toast')}`, throwAway = (...ids) => p.run(`{${ids.map(id => `void archiveNow(['${id}'],true);`).join('')}}`);
    await p.run('slow=250;verdicts=[true]'); await throwAway(b, c); await p.until(failed, 'it is said'); await throwAway(d); await still(); assert.deepEqual(await p.run(now), [[a, b], 2]); assert.equal(await p.run(failed), true, 'and stays'); assert.match(await p.run(said), /^變更沒有完成。/);
    await sleep(1600); await throwAway(b); assert.match(await p.run(said), /^已移到垃圾桶 1 筆/); await still(); assert.match(await p.run(said), /^已移到垃圾桶 1 筆/);
    // It is thrown away again while its undo is on its way: it never comes back for a moment.
    await p.run('slow=500;void undoArchive()'); await p.until('data.jobs.length===2', 'the undo is seen'); await throwAway(b); assert.deepEqual(await p.run(`new Promise(done=>{const seen=new Set();(function look(){seen.add(data.jobs.map(j=>j.id).join());if(archiving)requestAnimationFrame(look);else done([...seen]);})();})`), [a], 'it is away all the time');
    await post('archive', {ids: [b, c, d], archive: false}); await p.run('slow=0;' + anew); await p.until('data.jobs.length===4');
    // A key that is held takes one picture.
    const enter = async (repeats = 0) => { for (let i = 0; i <= repeats; i++) { await p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat: i > 0}); await sleep(i ? 60 : 300); } await p.send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13}); };
    await p.run(`studio.show(data.jobs[0])`); await p.until(shown('#canvasDrop')); await p.run(`document.querySelector('#canvasDrop').focus()`); await enter(5); await still(); assert.equal(await p.run('data.jobs.length'), 3, 'one of them'); await p.run('void undoArchive()'); await still(); assert.equal(await p.run('data.jobs.length'), 4);
    // By the keyboard in the library: it is said once, and after a refusal the keyboard is at the same picture.
    await p.click('#historyToggle'); await p.until(shown('#jobs .job')); const row = `document.activeElement.closest('.job')?.id??document.activeElement.id`, on = id => p.run(`document.querySelector('#job-${id} .archive-row').focus()`);
    await p.run(`{window.heard=[];const t=document.querySelector('#toastText');new MutationObserver(()=>{if(t.textContent)heard.push(t.textContent);}).observe(t,{childList:true,characterData:true,subtree:true});}slow=200`);
    await on(b); await enter(); await still(); assert.deepEqual(await p.run('heard'), ['已移到垃圾桶 1 筆']); await p.run('verdicts=[true]'); await on(c); await enter(); await still(); assert.equal(await p.run(failed), true); assert.equal(await p.run(row), 'job-' + c, 'back at its place');
  },
};
