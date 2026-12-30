import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, guess, guessed, tidy, make} from '../kit.mjs';

export default {
  async region() {
    await guess();
    await p.file('#file1', [path.join(folder, 'base.png')]);
    await p.until(shown('#thumb1'));
    await p.click('#regionPanel summary');
    await tidy('region menu');
    await p.click('#drawOpen');
    await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawPaint').disabled`);
    await sleep(300);
    await tidy('selection');
    const box = await p.run(`(()=>{const r=document.querySelector('#drawCanvas').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
    const spot = (x, y) => [box[0] + box[2] * x, box[1] + box[3] * y];
    await p.pick('#drawSize', '200'); await p.run(`document.querySelector('#drawSize').dispatchEvent(new Event('input'))`);
    await p.drag(spot(.45, .4), spot(.55, .6));
    await p.until(`/可修改/.test(${text('#maskStats')})`);
    await p.click('#drawApply');
    await p.until(`!document.querySelector('#drawDialog').open`);
    await p.until(shown('#canvasVeil'), 'the selection is drawn over the picture');
    await tidy('selection applied');
    await make('Change the middle to a red ball');
    assert.deepEqual(await p.run(`[!!data.jobs[0].options.region_mask,data.jobs[0].options.region_exact]`), [true, false]);
    await tidy('region result');
    // That change is done, so the next sentence is about the whole picture. The same place is one press away, also when the message is gone.
    assert.deepEqual(await p.run('[!!regionFile,previous?.id===data.jobs[0].id]'), [false, true], 'the circle was used'); assert.match(await p.run(text('#toastText')), /圈的地方改好了/);
    await p.click('#undoArchive'); await p.until('!!regionFile', 'the same place again'); await p.click('#regionPanel summary'); await p.click('#regionClear'); assert.equal(await p.run('!!regionFile'), false); await p.key('Escape', 27);
    await p.click('#regionPanel summary'); await p.until(shown('#regionAgain')); await tidy('the last circle'); await p.click('#regionAgain'); assert.deepEqual(await p.run('[!!regionFile,previous?.id===data.jobs[0].id]'), [true, true], 'on the new version');
    await p.click('#regionPanel summary'); await p.click('#regionReach'); await p.key('Escape', 27); assert.equal(await p.run(`document.querySelector('#regionPanel').open`), false);
    // A look goes onto the selection too, and says that only this part is drawn again.
    await p.click('#artMenu summary'); await p.click('.look:has([value="s:ink"])'); await p.until(`!document.querySelector('#artMenu').open`);
    await p.click('#artMenu summary'); await p.until(`/只重畫選區/.test(${text('#artNote')})`); await tidy('a look for the selection'); await p.click('#artMenu .sheet-back');
    await make('Change the middle to a blue ball');
    assert.deepEqual(await p.run(`[!!data.jobs[0].options.region_mask,data.jobs[0].options.region_exact,data.jobs[0].options.style.name]`), [true, true, '水墨畫']);
    assert.equal(await p.run('art.key'), 's:ink', 'the look stays for the next part');
    await p.until(`!regionFile&&art.key==='s:ink'&&/水墨畫/.test(${text('#artMenu summary')})`, 'the next part is drawn in the same style');
    await guessed(2);
  },
};
