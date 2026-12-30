// {"settings": {"turbo_lora": "chatrlabs-omni-turbo-8step-fp32.safetensors"}, "keepLength": true}
import assert from 'node:assert/strict';
import {shown, text, finished, p, tidy, make} from '../kit.mjs';

export default {
  async steps() {
    const choose = value => p.run(`{const x=document.querySelector('#preset');x.value=${JSON.stringify(value)};x.onchange();}`);
    const last = 'data.jobs[0]', open = async () => { await p.click('#exampleMenu summary'); await p.until(`document.querySelector('#exampleMenu').open`); };
    const sizes = () => p.run(`[...document.querySelector('#preset').options].map(x=>x.value).join()`);
    assert.equal(await sizes(), 'ultra,quality,draft', 'with every step the small size saves time');
    await make('a red fox');
    assert.deepEqual(await p.run(`[${last}.result.steps,${last}.options.turbo??null]`), [25, null], 'every step is the usual way');
    // The fast way on request. The choice stays in sight and one click takes it back.
    await open();
    await tidy('the page of the rest, with the steps');
    await p.click('label:has([name="steps"][value="turbo"])');
    await p.click('#exampleMenu summary');
    assert.equal(await p.run(shown('#stepsChip')), true);
    await tidy('the fast way');
    assert.equal(await sizes(), 'ultra,quality', 'the small size saves no time with eight steps');
    // A choice that was made stays, also when it no longer saves time.
    await p.click('#stepsChip'); assert.equal(await p.run(shown('#stepsChip')), false);
    await choose('draft');
    await p.run(`document.querySelector('[name="steps"][value="turbo"]').click()`);
    assert.equal(await sizes() + await p.run(`document.querySelector('#preset').value`), 'ultra,quality,draftdraft');
    await choose('quality');
    assert.equal(await sizes(), 'ultra,quality');
    await make('a blue owl');
    assert.deepEqual(await p.run(`[${last}.result.steps,${last}.options.turbo]`), [8, true]);
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoDeep')), /步數8（加速）/);
    await p.key('Escape', 27);
    // Own words to avoid need every step, and the page says so.
    await open();
    await p.type('#negativeText', 'clouds');
    assert.match(await p.run(text('#stepsHint')), /完整步數/);
    assert.equal(await p.run(`document.querySelector('[name="steps"][value="all"]').checked`), true);
    await p.click('#negativeReset');
    assert.equal(await p.run(`document.querySelector('[name="steps"][value="turbo"]').checked`), true);
    await p.click('#exampleMenu summary');
    // The choice is kept. A page that was saved before every step became the usual way gets the new ways once, and a length that somebody chose stays.
    const kept = () => p.run(`[allSteps,lengths.new]`), again = async change => { await p.run(`{const s=JSON.parse(localStorage.getItem(storage));(${change})(s);save=()=>{};localStorage.setItem(storage,JSON.stringify(s));}`); await p.go(await p.run('location.href')); await p.until(`typeof allSteps==='boolean'&&data.jobs.length>1`); };
    await again('s=>{}'); assert.deepEqual(await kept(), [false, '400-600']);
    await again(`s=>{delete s.defaults;delete s.writer;s.allSteps=false;s.lengths={new:'usual',look:'usual',edit:'usual'};}`); assert.deepEqual(await kept(), [true, '400-600'], 'an older page gets the new ways');
    await again(`s=>{delete s.defaults;s.lengths={new:'800-1000',look:'usual',edit:'usual'};}`); assert.deepEqual(await kept(), [true, '800-1000'], 'a chosen length stays');
    // Taking the settings of an older picture back gives the same picture again.
    await p.run(`restore(data.jobs.find(j=>j.options.typed==='a red fox'))`);
    await p.until(`!${shown('#stepsChip')}`, 'the older picture had every step');
    await p.run(`restore(data.jobs.find(j=>j.options.typed==='a blue owl'))`);
    await p.until(shown('#stepsChip'), 'and this one did not');
    // The buttons under the picture take the short way too.
    await p.run(`studio.show(data.jobs.find(j=>j.options.typed==='a red fox'))`);
    await p.run(`document.querySelector('#cutoutNow').click()`);
    await p.until(finished(3));
    assert.deepEqual(await p.run(`[${last}.result.steps,${last}.options.turbo,${last}.options.backdrop]`), [8, true, 'none']);
  },
};
