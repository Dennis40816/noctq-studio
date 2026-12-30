import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, tidy, make} from '../kit.mjs';

export default {
  async thumb() {
    await p.touch(true); await p.size(390, 844);
    const tap = async selector => {
      const at = await p.run(`(async()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'nearest',inline:'nearest'});await new Promise(f=>requestAnimationFrame(f));const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return e.contains(hit)?[x,y]:(e.checkVisibility()?'':'hidden, ')+'under '+(hit?.id||hit?.className||hit?.tagName)+' at '+[x,y].map(Math.round)})()`);
      assert.ok(Array.isArray(at), selector + ' can be reached, it is ' + at);
      await Promise.all([p.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: at[0], y: at[1]}]}), p.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []})]); await sleep(150); // At once, or it is a long press on a busy computer.
    };
    const tile = async n => { if (await p.run(shown('#backToLook'))) await tap('#backToLook'); await tap(`#reel .tile-slot:nth-child(${n + 1}) .tile`); }, now = `[data.jobs.length,data.jobs.findIndex(j=>j.id===studio.current()),data.jobs.findIndex(j=>j.id===previous?.id),${text('#baseNote')},${text('#basePinText')}]`;
    const clear = async (where, keyboard) => {
      for (const [width, height] of [[390, 844], [360, 740]]) for (const open of keyboard ? [false, true] : [false]) {
        await p.size(width, open ? height - 336 : height); if (open) await p.run(`prompt.focus()`); await sleep(100);
        if (!open) await tidy(where + ', ' + width);
        assert.deepEqual(await p.run(`(()=>{const out=[],all=[...document.querySelectorAll('#pick1,#baseBox button')].filter(e=>e.checkVisibility());
          if(document.documentElement.scrollWidth>innerWidth)out.push('the page scrolls sideways');
          for(const e of all){const r=e.getBoundingClientRect(),y=r.top+r.height/2;if(r.height<40)out.push(e.id+' is '+r.height+' high');if(![r.left+4,r.left+r.width/2,r.right-4].every(x=>e.contains(document.elementFromPoint(x,y))))out.push(e.id+' is covered');}
          for(const e of document.querySelectorAll('#pick1 span,#baseNote,#basePinText,#baseUse'))if(e.checkVisibility()&&parseFloat(getComputedStyle(e).fontSize)<14)out.push((e.id||'the name of the picture')+' is too small');
          if(parseFloat(getComputedStyle(prompt).fontSize)<16)out.push('the box zooms the page');return out})()`), [], `${where}, ${width}${open ? ' with the keyboard' : ''}`);
      }
      await p.run('prompt.blur()'); await p.size(390, 844); await sleep(60);
    };
    for (const words of ['a red fox', 'a green teapot']) await make(words);
    const write = async () => { await tap('#canvasEdit'); if (!await p.run(shown('#basePin'))) await tap('#addImage'); };
    await write(); await p.until(shown('#basePin'));
    await tile(1); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖'], 'the picture that is tapped is shown, and is the one that is changed'); assert.equal(await p.run(`${shown('#about')}&&!${shown('#basePin')}`), true, 'looked at, with what it was asked for'); await write(); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖']); await clear('follows', true);
    await tile(1); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖'], 'a second tap throws nothing away');
    await tap('#moreOpen'); await tap('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length===2`); await tap('#jobs .job:nth-child(1) .preview'); await p.until(`document.querySelector('#imagePreview').open`); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖'], 'only looked at in the library'); await tap('#previewEdit'); assert.deepEqual(await p.run(now), [2, 0, 0, '', '固定底圖'], 'taken from there, and it is the one on the screen'); await tile(1);
    await write(); await tap('#basePin'); await sleep(350); await tile(0); assert.deepEqual(await p.run(now), [2, 0, 1, '和畫面的圖不同', '已固定'], 'kept'); await p.run('studio.make(true)'); await clear('kept', true);
    await tap('#baseUse'); assert.deepEqual(await p.run(now), [2, 0, 0, '', '已固定'], 'taken once');
    await tap('#basePin'); await tile(1); assert.deepEqual(await p.run(now), [2, 1, 1, '', '固定底圖'], 'let go');
    await write(); await p.pick('#size', '1:1'); await tile(0); assert.deepEqual(await p.run(now), [2, 0, 1, '要延伸，先不換', '固定底圖']); await p.run('studio.make(true)'); await clear('a wider format');
    await p.pick('#size', ''); await tap('#addImage'); await tap('#baseUse'); await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(`slots[0]?.label==='base.png'`); await tile(1);
    assert.deepEqual(await p.run(now), [2, 1, -1, '和畫面的圖不同', '固定底圖'], 'a file of one\'s own'); await p.run('studio.make(true)'); await clear('a file of one\'s own');
  },
};
