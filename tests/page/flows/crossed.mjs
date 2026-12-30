// {"away": false, "phone": true, "settings": {"tailscale": {}}, "proxy": true}
import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {OVERLAPS, SMALL} from '../phones.mjs';
import {HERE, shown, text, finished, p, fresh, pair, drafts, until, claims, posts} from '../kit.mjs';

export default {
  // Both devices write at once, more than once, and exchange sentences meanwhile. Every word stays, and every deed in the list can be taken back.
  async crossed() {
    const {q, same, look, box} = await pair('crossed'), {claim, end} = claims(), line = `(e=>e.hidden?'':e.querySelector('span').textContent)(document.querySelector('#draftSay'))`, all = async () => (await drafts()).map(d => d.body.prompt);
    const at = async (a, b) => { for (const x of [p, q]) await x.run(`prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`); await Promise.all([p.send('Input.insertText', {text: a}), q.send('Input.insertText', {text: b})]); };
    const list = async x => { if (!await x.run('studio.home()')) await x.click('#newPicture'); await x.click('#draftSay button'); await x.until(`document.querySelector('#draftsDialog').open`); await sleep(200); };
    // Two sentences of the phone go beside the same one of the computer, one after the other.
    await q.type('#prompt', 'a boat'); await same(p, 'a boat', 'both'); await sleep(3300); await at(' in the harbour', ' with a long story from the phone'); await q.until(`/還有 1 句/.test(${line})`); await sleep(3500);
    await q.run('studio.make(true)'); await list(q); await q.click('#draftsList .draft-use'); await sleep(3500); assert.equal(await box(q), 'a boat in the harbour');
    await at(' at night', ' at noon'); await sleep(4000); const three = (await all()).sort(); claim(['a boat in the harbour at night', 'a boat in the harbour at noon', 'a boat with a long story from the phone'].every(s => three.includes(s)), 'three sentences are open', three); await look('three');
    // The button in the line has room for a finger.
    claim(!(await q.run(SMALL)).length, 'no small button', await q.run(SMALL));
    // The hint of the list can be read, and a long sentence is told from its other version by what differs.
    const now = await (await fetch(HERE + 'api/shared')).json(), long = '海邊的車站，雨後的黃昏，遠處有燈塔。'.repeat(7), other = (id, prompt) => ({id, kind: 'draft', key: 'new', n: 1, was: 0, body: {prompt, intent: 'edit', pictures: [null, null], settings: {count: '1'}}});
    await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [other('long1', long + '加上一盞燈'), other('long2', long + '改成清晨')]}); await q.until(`/還有 [345] 句/.test(${line})`);
    await list(q); await look('list'); const rows = await q.run(`[...document.querySelectorAll('#draftsList b')].map(b=>b.textContent)`); claim(rows.some(r => r.includes('加上一盞燈')) && rows.some(r => r.includes('改成清晨')), 'the rows say what differs', rows);
    claim(await q.run(`(e=>{const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.left+20,r.top+3);return e.contains(hit);})(document.querySelector('#draftsNote'))`), 'the hint is not covered', await q.run(`(e=>JSON.stringify(e.getBoundingClientRect()))(document.querySelector('#draftsNote'))`));
    claim(!(await q.run(OVERLAPS)).length, 'nothing lies on something else', await q.run(OVERLAPS));
    // Cleared by mistake: the way back is in the row, and beside the box when the list was closed with a touch.
    const count = (await drafts()).length, gone = `[...document.querySelectorAll('#draftsList li')].find(li=>/加上一盞燈/.test(li.textContent))`; await q.run(`${gone}.querySelector('.icon').click()`); await until(async () => (await drafts()).length === count - 1, 'cleared'); await look('dropped');
    claim(await q.run(`(()=>{const b=${gone}?.querySelector('.text-action')??document.querySelector('#undoArchive'),r=b.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return b.contains(hit)&&/復原/.test(b.textContent);})()`), 'the way back can be pressed', await q.run(`document.querySelector('#toast').textContent`));
    await q.run(`${gone}?.querySelector('.text-action')?.click()`); await until(async () => (await drafts()).length === count, 'brought back', 4000).catch(e => claim(false, 'it is back', e.message));
    await q.run(`${gone}?.querySelector('.icon')?.click()`); await sleep(1500); await q.run(`document.querySelector('#draftsDialog .image-preview-close').click()`); await sleep(400); claim(await q.run(shown('#undoArchive')), 'the way back is there after the list was closed', await q.run(`document.querySelector('#toast').textContent`));
    if (await q.run(shown('#undoArchive'))) { await q.click('#undoArchive'); await until(async () => (await all()).some(s => /加上一盞燈/.test(s)), 'brought back from the message', 4000).catch(e => claim(false, 'it is back again', e.message)); }
    // He clears one and begins the next. The other device says which one was cleared.
    for (const d of await drafts()) await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [{id: d.id, kind: 'draft', key: d.key, n: Date.now(), was: d.rev, how: 'cleared'}]}); await until(async () => !(await drafts()).length, 'all are cleared'); await sleep(1500);
    for (const x of [p, q]) await x.until(`prompt.value===''`); await sleep(3300); await p.type('#prompt', '海邊的車站，雨後'); await same(q, '海邊的車站，雨後', 'the next one'); await sleep(3300); await fresh(p); await q.until(`/「海邊的車站.*」在電腦上清掉了/.test(${text('#toast')})`, 'it says which one').catch(async () => claim(false, 'it says which one', await q.run(text('#toast'))));
    // 送出 on a slow line: he writes on, and takes another sentence before the answer is there.
    await sleep(3300); await q.type('#prompt', 'a red boat'); await same(p, 'a red boat', 'stored'); await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [other('other', 'the other sentence')]}); await q.until(`/還有 1 句/.test(${line})`); await sleep(800);
    await q.run(`(()=>{const real=fetch;window.fetch=async(u,o)=>{if(String(u)==='/api/jobs'&&o?.method==='POST'){window.fetch=real;await new Promise(f=>setTimeout(f,6000));}return real(u,o);};})()`); await q.until(`!document.querySelector('#submit').disabled`); await q.click('#submit'); await sleep(500);
    await q.run(`prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`); await q.send('Input.insertText', {text: ', on a lake with swans'}); await sleep(1500); await q.run('studio.make(true)'); await list(q); await q.click('#draftsList .draft-use'); await sleep(9000); const left = await all(), jobs = await p.run(`data.jobs.map(j=>j.prompt)`);
    claim(left.includes('a red boat, on a lake with swans') && left.includes('the other sentence') && left.length === 2 && jobs.length === 1 && /^a red boat(?!, on)/.test(jobs[0]), 'what was typed on after 送出 is open', {left, jobs}); claim(await box(q) === 'the other sentence', 'the box has the one that he took', await box(q));
    // The same without typing on: the answer does not empty the box of the other sentence.
    await sleep(500); await q.until(finished(1)); await q.run(`(()=>{const real=fetch;window.fetch=async(u,o)=>{if(String(u)==='/api/jobs'&&o?.method==='POST'){window.fetch=real;await new Promise(f=>setTimeout(f,5000));}return real(u,o);};})()`); await q.run('studio.make(true)'); await q.until(`!document.querySelector('#submit').disabled`); await q.click('#submit'); await sleep(500); await q.run('studio.make(true)'); await list(q); await q.click('#draftsList .draft-use'); await sleep(8000);
    claim(await box(q) === 'a red boat, on a lake with swans' && (await all()).join() === 'a red boat, on a lake with swans', 'the box keeps what he took while the other one was sent', {box: await box(q), open: await all()});
    p.problems.length = q.problems.length = 0; end();
  },
};
