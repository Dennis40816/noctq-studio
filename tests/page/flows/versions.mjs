import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {shown, text, p, tidy, phones, make} from '../kit.mjs';

export default {
  // Edits of one picture take one place in the library, two of them can be compared, and a favourite stays one.
  async versions() {
    await make('a red fox');
    await make('a green teapot');
    await p.run(`studio.show(data.jobs[1])`);
    await p.click('#canvasEdit');
    for (const words of ['give it a blue scarf', 'make it night']) await make(words);
    assert.equal(await p.run(text('#canvasVersions')), '這組 3 張');
    await p.click('#canvasStar');
    await p.until(`data.jobs[0].starred&&document.querySelector('#canvasStar').getAttribute('aria-pressed')==='true'`, 'it is a favourite');
    await tidy('version on the canvas');
    await p.click('#historyToggle');
    await p.until(`document.querySelectorAll('#jobs .job').length===2`, 'two families');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#jobs .job')].map(j=>[j.classList.contains('stacked'),j.querySelector('.job-family').checkVisibility()&&j.querySelector('.job-family').textContent])`), [[true, '3'], [false, false]], 'one place for the three, with their number');
    await tidy('library in families'); await phones('library');
    await p.phone(390, 844); await sleep(100); assert.equal(await p.run(`(()=>{const j=document.querySelector('#jobs .job:has(.job-family:not([hidden]))'),a=j.querySelector('.job-family').getBoundingClientRect(),b=j.querySelector('.preview').getBoundingClientRect();return a.top>=b.top&&a.top<b.top+20&&a.right<=b.right&&a.right>b.right-20})()`), true, 'how many there are stands in the upper right corner'); await p.touch(false); await p.size(1366, 768); await sleep(100);
    // On a phone the buttons are always there, on a card half as wide. The number of versions lies on none of them.
    await p.touch(true);
    for (const width of [360, 390]) {
      await p.size(width, 844); await sleep(100);
      const parts = await p.run(`[...document.querySelectorAll('#jobs .job:has(.job-family:not([hidden])) :is(.actions>*,.job-family,.select-job)')].filter(e=>e.checkVisibility()).map(e=>{const r=e.getBoundingClientRect();return [e.textContent||e.title||e.className,e.contains(document.elementFromPoint(r.x+4,r.y+r.height/2))&&e.contains(document.elementFromPoint(r.right-4,r.y+r.height/2)),r.width>=28||e.type==='checkbox']})`);
      assert.deepEqual(parts, ['select-job', '3', '取消收藏', '整組 3 張移到垃圾桶，收藏的會留下'].map(name => [name, true, true]), 'every button of a card can be pressed at ' + width);
    }
    await p.touch(false); await p.size(1366, 768);
    await p.pick('#filter', 'starred');
    await p.until(`document.querySelectorAll('#jobs .job').length===1`, 'only the favourite');
    await p.pick('#filter', 'all');
    // The row stands for three versions. Its bin takes them all, without a question, and leaves the favourite.
    const left = n => `data.jobs.length===${n}&&!archiving`, act = what => `.batch-actions [data-batch-focus=${what}]`;
    const deeds = `[...document.querySelectorAll('.batch-actions button')].map(b=>b.textContent)`, chosen = text('.batch-line p');
    await p.click('#jobs .job:first-child .archive-row');
    await p.until(left(2), 'two versions go, the favourite stays');
    assert.equal(await p.run(`document.querySelector('#archiveDialog').open||!data.jobs.some(j=>j.starred)`), false);
    assert.match(await p.run(text('#toast')), /已移到垃圾桶 2 筆，收藏的 1 張留下/);
    await p.click('#undoArchive');
    await p.until(left(4), 'undo brings the whole set back');
    await p.click('#jobs .stacked .preview');
    await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===3`);
    // Nothing chosen: what can be done with all of them, and what happens to the favourite. The others come with the choice.
    const all = ['全選（不含收藏）', '對照頭尾', '整組收藏', '整組下載', '整組移到資料夾', '整組移到垃圾桶'];
    assert.deepEqual(await p.run(`[${chosen},${deeds}]`), ['整組移到垃圾桶時，收藏的 1 張會留下。', all]);
    await p.click(act('all'));
    assert.deepEqual(await p.run(`[${chosen},${deeds}]`), ['已選 2 張', ['取消選取', '對照', '下載', '移到資料夾', '移到垃圾桶']]);
    await tidy('two of three chosen');
    await p.click(act('trash'));
    await p.until(`${left(2)}&&document.querySelectorAll('.batch-card').length===1`, 'the chosen ones go');
    await p.click('#undoArchive');
    await p.until(`${left(4)}&&document.querySelectorAll('.batch-card').length===3`);
    await p.click('.batch-card:nth-child(3) .batch-pick input');
    assert.deepEqual(await p.run(deeds), ['全選（不含收藏）', '下載', '移到資料夾', '移到垃圾桶'], 'the first version has no base');
    await p.run(`document.querySelectorAll('.batch-pick input')[0].dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}))`);
    assert.deepEqual(await p.run(`[${chosen},${deeds}]`), ['已選 3 張', ['取消選取', '下載', '移到資料夾', '移到垃圾桶']], 'Shift chooses a run');
    await p.click(act('trash'));
    await p.until(`${left(1)}&&!document.querySelector('.batch-dialog').open`, 'the sheet closes when nothing is left');
    await p.click('#undoArchive');
    await p.until(left(4));
    await p.click('#jobs .stacked .preview');
    await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===3`);
    await p.click('.batch-card:nth-child(2) .batch-pick input');
    await p.click(act('compare'));
    await p.until(`document.querySelector('#compareDialog').open&&!document.querySelector('#compareAfter').hidden`, 'one version beside its base');
    await p.click('#compareDialog .image-preview-close');
    await p.click('.batch-card:nth-child(2) .batch-pick input');
    await tidy('versions'); await phones('versions');
    for (const n of [0, 2]) await p.run(`document.querySelectorAll('.batch-card input')[${n}].click()`);
    await p.click(act('compare'));
    await p.until(`document.querySelector('#compareDialog').open&&!document.querySelector('#compareAfter').hidden`);
    assert.match(await p.run(`document.querySelector('#compareLeft').textContent+document.querySelector('#compareRight').textContent`), /^版本 1 · 種子 \d+版本 3 · 種子 \d+$/);
    assert.deepEqual(await p.run(`['compareBefore','compareAfter'].map(id=>new URL(document.getElementById(id).src).pathname)`), await p.run(`[data.jobs[3],data.jobs[0]].map(j=>'/image/'+j.id)`));
    await tidy('two versions');
    await p.click('#compareDialog .image-preview-close');
    // The version in the middle goes with one click. The others stay together, and the offer to undo is on the sheet.
    const count = n => `document.querySelectorAll('.batch-dialog[open] .batch-card').length===${n}`, middle = await p.run('data.jobs[1].id');
    await p.click('.batch-card:nth-child(2) .archive-row');
    await p.until(count(2), 'one version less');
    assert.equal(await p.run(`document.querySelector('#archiveDialog').open`), false, 'no question for one picture');
    await p.until(`data.trash.some(j=>j.id==='${middle}')`, 'and is in the trash');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.batch-card h3')].map(n=>n.textContent.slice(0,4))`), ['版本 2', '版本 1'], 'the newest first');
    await p.until(shown('#toast'));
    await tidy('a version less');
    await p.click('#undoArchive');
    await p.until(count(3), 'undo brings the version back');
    await p.click('.batch-card:nth-child(2) .archive-row');
    await p.until(count(2));
    await p.key('z', 90, 2);
    await p.until(count(3), 'Ctrl+Z works on the sheet');
    for (const n of [2, 1, 0]) { await sleep(600); await p.click('.batch-card:nth-child(1) .archive-row'); await p.until(n ? count(n) : `!document.querySelector('.batch-dialog').open`, n + ' versions left'); }
    assert.equal(await p.run(`document.querySelector('#toast').parentElement===document.body&&data.jobs.length`), 1, 'the other picture stays');
  },
};
