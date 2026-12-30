import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, guess, guessed, tidy, make} from '../kit.mjs';

export default {
  async pair() {
    await guess();
    const small = [path.join(folder, 'small.png')];
    const select = async () => {
      await p.click('#regionPanel summary');
      await p.click('#drawOpen');
      await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width===800&&!document.querySelector('#drawPaint').disabled`);
      await sleep(300);
      const box = await p.run(`(()=>{const r=document.querySelector('#drawCanvas').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
      await p.drag([box[0] + box[2] * .4, box[1] + box[3] * .4], [box[0] + box[2] * .6, box[1] + box[3] * .6]);
      await p.until(`/自動羽化/.test(${text('#maskStats')})`);
      await p.click('#drawApply');
      await p.until(`!document.querySelector('#drawDialog').open`);
    };
    const both = `data.jobs[0].options.region_mask&&data.jobs[0].reference2_url?1:0`;
    await p.file('#file1', small);
    await p.until(shown('#thumb1'));
    await p.file('#file2', small);
    await p.until(shown('#thumb2'));
    await tidy('two pictures');
    await select(); // the second picture came first
    await p.until(`${shown('#circleOpen')}&&/改選區/.test(${text('#circleOpen')})&&!document.querySelector('#canvasMask').hidden`, 'the selection can be opened again');
    await p.type('#prompt', 'Paint the middle red');
    for (const [value, words] of [['person', /人物.*五官.*髮型/], ['art', /畫法/]]) {
      await p.pick('.v154-roles select', value);
      assert.match(await p.run(text('.v154-role-preview pre')), words);
    }
    await tidy('selection with two pictures');
    await make('Paint the middle red');
    assert.equal(await p.run(both), 1);
    assert.match(await p.run('data.jobs[0].prompt'), /只借 pic2 的畫法/);
    await p.click('#rm1');
    if (await p.run(shown('#rm2'))) await p.click('#rm2');
    await p.file('#file1', small);
    await p.until(shown('#thumb1'));
    await select(); // the selection came first
    await p.file('#file2', small);
    await p.until(shown('#thumb2'));
    assert.equal(await p.run(`!!regionFile&&!document.querySelector('#canvasMask').hidden`), true, 'the selection stays');
    await make('Paint the middle blue');
    assert.equal(await p.run(both), 1);
    await guessed(1);
  },
};
