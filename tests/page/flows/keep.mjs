import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, control, shown, text, p, tidy, strip, pictures, send, make} from '../kit.mjs';

export default {
  // The base picture that stays: by hand, because it is a file of one's own, or because work on it would be lost.
  async keep() {
    const on = `data.jobs.findIndex(j=>j.id===previous?.id)`, note = text('#baseNote'), tile = strip, sizes = [[390, 844], [360, 740], [1366, 768]];
    const differs = async (n, says, why) => assert.deepEqual(await p.run(`[${on},${note},${shown('#baseUse')},document.querySelector('#drop1').classList.contains('other')]`), [n, says, true, true], why);
    const same = async (n, why) => assert.deepEqual(await p.run(`[${on},${note},${shown('#baseUse')},document.querySelector('#drop1').classList.contains('other')]`), [n, '', false, false], why);
    const pin = () => p.run(`[document.querySelector('#basePin').getAttribute('aria-pressed'),${text('#basePinText')}]`), kept = ['true', '已固定'], free = ['false', '固定底圖'];
    const paint = async leave => {
      await p.click('#regionPanel summary'); await p.click('#drawOpen');
      await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawApply').disabled`); await sleep(300);
      const box = await p.run(`(()=>{const r=document.querySelector('#drawCanvas').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
      await p.drag([box[0] + box[2] * .4, box[1] + box[3] * .4], [box[0] + box[2] * .6, box[1] + box[3] * .6]); await p.until(`/可修改/.test(${text('#maskStats')})`, 'something is painted'); await p.click(leave); await p.until(`!document.querySelector('#drawDialog').open`);
      await p.run(`document.querySelector('#regionPanel').open=false`);
    };
    for (const words of ['a red fox', 'a green teapot']) await make(words);
    await p.click('#canvasEdit'); assert.deepEqual(await pin(), free);
    await p.click('#basePin'); await tile(1);
    assert.deepEqual(await pin(), kept); await differs(0, '和畫面的圖不同', 'it is kept, and the page says so');
    const row = `['#prompt','#submit'].map(e=>document.querySelector(e).getBoundingClientRect().bottom).join()`; await p.click('#canvasEdit'); const high = await p.run(row); await p.click('#backToLook');
    for (const [width, height] of sizes) { await p.size(width, height); await tidy('a base picture that is kept, ' + width); }
    // A reload keeps the choice.
    await pictures(); await p.click('#canvasEdit'); await p.until(shown('#thumb1')); assert.deepEqual([await pin(), await p.run(on)], [kept, 0]);
    await tile(1); await differs(0, '和畫面的圖不同');
    await p.click('#basePin'); assert.deepEqual(await pin(), free); await same(1, 'let go, it is the picture on the canvas at once');
    assert.equal(await p.run(row), high, 'the words and the button are where they were'); await tile(0); await same(0, 'and goes along again');
    // Take the one on the canvas once, without letting go.
    await p.click('#basePin'); await tile(1); await p.click('#baseUse'); await same(1); assert.deepEqual(await pin(), kept); await p.click('#basePin');
    // A file of one's own was chosen on purpose.
    const drop = `(()=>{const t=new DataTransfer();t.items.add(new File([Uint8Array.from(atob('${fs.readFileSync(path.join(folder, 'small.png')).toString('base64')}'),c=>c.charCodeAt(0))],'dropped.png',{type:'image/png'}));document.querySelector('#desktop').dispatchEvent(new DragEvent('drop',{dataTransfer:t,bubbles:true,cancelable:true}))})()`;
    for (const [bring, name] of [[() => p.file('#file1', [path.join(folder, 'base.png')]), 'base.png'], [() => p.run(drop), 'dropped.png']]) {
      await bring(); await p.until(`slots[0]?.label==='${name}'`); assert.deepEqual([await pin(), await p.run('pinned()')], [free, true], name + ' stays by itself while others are looked at');
      await tile(0); await differs(-1, '和畫面的圖不同'); assert.equal(await p.run('slots[0].label'), name);
    }
    await p.type('#prompt', 'make it blue'); await p.click('#baseUse'); await same(0); assert.deepEqual([await pin(), await p.run('prompt.value')], [free, 'make it blue']);
    await p.click('#undoArchive'); await p.until(`slots[0].label==='dropped.png'`, 'the file comes back'); assert.deepEqual(await pin(), free);
    await p.click('#basePin'); assert.deepEqual(await pin(), kept, 'one press keeps it for good'); await p.click('#basePin'); assert.equal(await p.run(`pinned()||slots[0].label!=='dropped.png'`), false, 'it is still the picture on the canvas');
    await p.type('#prompt', ''); await tile(1); await same(1, 'let go, it makes way like any other'); await p.click('#undoArchive'); await p.until(`slots[0].label==='dropped.png'`); assert.equal(await p.run('pin'), false, 'and comes back as it was');
    // The next change goes on with the new picture. One press goes back to the photograph, and another one keeps it for every change.
    await make('make it blue'); await same(0, 'on with the new version'); assert.deepEqual(await pin(), free);
    await p.click('#undoArchive'); await p.until(`slots[0].label==='dropped.png'`, 'back to the photograph'); await p.click('#basePin'); assert.deepEqual(await pin(), kept);
    await make('make it red'); await differs(-1, '和畫面的圖不同', 'kept on purpose, a new version does not take its place'); await p.click('#baseUse'); await same(0); await p.click('#basePin'); assert.deepEqual(await pin(), free);
    // An area belongs to one picture. It shows on the canvas, stays while other pictures are looked at, and only goes when the person says so.
    const clear = async () => { await p.click('#regionPanel summary'); await p.click('#regionClear'); await p.run(`document.querySelector('#regionPanel').open=false`); };
    await make('make it round'); await paint('#drawApply'); await p.until(shown('#canvasVeil'), 'the area lies on the picture'); assert.equal(await p.run('studio.current()===previous.id'), true);
    await p.run('hideToast()'); for (const [width, height] of [[390, 844], [1366, 768]]) { await p.size(width, height); await tidy('an area on the picture, ' + width);
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#canvasToolbar :is(button,summary,a,select)')].filter(e=>e.checkVisibility()).filter(e=>{const r=e.getBoundingClientRect();return r.left<0||r.right>innerWidth}).map(e=>e.id||e.textContent)`), [], 'every tool of the picture is on the screen at ' + width);
    }
    await clear(); await tile(1); await paint('#drawApply');
    await p.type('#prompt', 'only here'); await tile(0); await differs(1, '有選區，先不換'); assert.deepEqual(await p.run(`[!!regionFile,${shown('#canvasVeil')}]`), [true, false]); assert.deepEqual(await pin(), free);
    await p.run('hideToast()'); for (const [width, height] of sizes) {
      await p.size(width, height); await p.run('studio.make(true)'); await sleep(60);
      if (width > 360) await tidy('an area on another picture, ' + width); // With words and an area, the box leaves a screen of 360 × 740 no room for the picture and its tools.
      assert.deepEqual(await p.run(`['basePin','baseUse'].map(id=>{const b=document.querySelector('#'+id),r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&b.contains(document.elementFromPoint(r.x+4,r.y+r.height/2))&&b.contains(document.elementFromPoint(r.right-4,r.y+r.height/2))})`), [true, true], 'both can be pressed at ' + width);
    }
    await p.click('#baseUse'); await same(0); assert.deepEqual(await p.run('[!!regionFile,prompt.value]'), [false, 'only here']); assert.match(await p.run(text('#toastText')), /舊選區已移除/);
    await p.click('#undoArchive'); await p.until('!!regionFile', 'the area comes back'); assert.equal(await p.run(on), 1);
    await clear();
    // Painted, but not taken over yet.
    await paint('#drawClose'); assert.equal(await p.run('regionFile'), null); await tile(0); await differs(1, '有選區，先不換');
    await p.click('#canvasEdit'); await same(0, 'another picture is begun without it'); await tile(1); await p.click('#canvasEdit'); await same(1);
    await p.run(`document.querySelector('#regionPanel').open=true`); await p.click('#drawOpen'); await p.until(`/已帶回上次沒有套用的選區/.test(${text('#drawMessage')})`, 'it is still there'); await p.click('#drawClose'); await p.until(`!document.querySelector('#drawDialog').open`, 'the window of the area closes'); await p.run(`document.querySelector('#regionPanel').open=false`);
    await tile(0); await p.click('#useHere'); await same(0);
    // So does a wider format, until it is sent. Then the new picture is the base, and is not made wider again.
    await p.pick('#size', '1:1'); await tile(1); await differs(0, '要延伸，先不換'); assert.equal(await p.run('size.value'), '1:1');
    await tidy('a wider format on another picture'); await make('with more sky');
    assert.deepEqual(await p.run(`[data.jobs[0].options.extend,data.jobs[0].options.previous===data.jobs[1].id,size.value]`), ['1:1', true, '']); await same(0, 'sent, so nothing is lost');
    // When it fails after the person went on to another picture, the words come back. The format was meant for the other one.
    await control({mode: 'cut', steps_delay: .05}); await p.pick('#size', '16:9'); await send('with a wide sky'); await p.until(`data.active&&prompt.value===''`);
    await tile(2); await same(2); await p.until(`!data.active&&data.jobs[0].status==='failed'&&prompt.value==='with a wide sky'`, 'the words are back'); assert.deepEqual(await p.run(`[${on},size.value]`), [2, '']);
    // Not looked at another one: all of it comes back, and holds the picture again.
    await p.pick('#size', '1:1'); await send(''); await p.until(`data.active&&prompt.value===''`); await p.until(`!data.active&&data.jobs[0].status==='failed'&&prompt.value==='with a wide sky'`);
    assert.equal(await p.run('size.value'), '1:1'); const base = await p.run('previous.id'); await tile(2);
    assert.deepEqual(await p.run(`[previous.id,${note}]`), [base, '要延伸，先不換']);
  },
};
