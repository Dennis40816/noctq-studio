import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, finished, p, guess, guessed, tidy, make} from '../kit.mjs';

export default {
  async size() {
    await guess();
    const note = () => p.run(text('#sizenote')), fill = (id, value) => p.run(`{const x=document.querySelector('${id}');x.value='${value}';x.dispatchEvent(new Event('input',{bubbles:true}));}`);
    const pick = value => p.run(`{const x=document.querySelector('#aspect');x.value='${value}';x.onchange();}`), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `size-${name}.png`)); } };
    await p.click('#setOpen'); assert.equal(await p.run(shown('#ownRow')), false);
    // A phone that is held upright: one press, no numbers to type. From there the own size begins with these numbers.
    await p.click('#shapeQuick [data-pick=phone]'); assert.deepEqual(await p.run(`[wantedAspect,document.querySelector('#shapeQuick [data-pick=phone]').getAttribute('aria-pressed'),${shown('#ownRow')}]`), ['820x1200', 'true', false]); assert.match(await note(), /存成 820 × 1200/); await tidy('the size of a phone'); await look('phone-on-a-computer');
    await pick('own'); assert.equal(await p.run(`document.querySelector('#ownWidth').value+'x'+document.querySelector('#ownHeight').value`), '820x1200');
    await pick('9:16'); await pick('own');
    assert.equal(await p.run(`document.querySelector('#ownWidth').value+'x'+document.querySelector('#ownHeight').value+document.activeElement.id`), '1088x1920ownWidth', 'it begins with the size that was there');
    await fill('#ownWidth', '820'); await fill('#ownHeight', '1200');
    assert.match(await note(), /^先畫 1184 × 1728，存成 820 × 1200/);
    await tidy('a typed size'); await look('own');
    // A size that cannot be drawn says what can, and nothing is sent.
    await fill('#ownHeight', '9000');
    assert.match(await note(), /256 到 4096/);
    assert.equal(await p.run(`document.querySelector('#ownWidth').getAttribute('aria-invalid')`), 'true');
    await p.type('#prompt', 'a red fox'); await p.click('#setOpen'); assert.equal(await p.run(shown('#ownRow')), false, 'the field is put away'); await p.click('#submit'); await sleep(300);
    assert.match(await p.run(`document.querySelector('#ownWidth').validationMessage+document.activeElement.id`), /256 到 4096.*ownWidth$/, 'it says why nothing was sent');
    assert.equal(await p.run('data.jobs.length'), 0);
    // A half number keeps the fields, and another shape is free again.
    await fill('#ownWidth', '820.5'); assert.equal(await p.run(shown('#ownRow')), true); assert.match(await note(), /256 到 4096/);
    await pick('16:9'); assert.equal(await p.run(`document.querySelector('#form').checkValidity()`), true, 'a hidden field stops nothing');
    await pick('own'); await fill('#ownWidth', '820'); await fill('#ownHeight', '1200');
    // Enter in the width goes on to the height, and then to the words.
    await p.run(`document.querySelector('#ownWidth').focus()`); await p.key('Enter', 13); assert.equal(await p.run('document.activeElement.id'), 'ownHeight');
    await p.key('Enter', 13); assert.equal(await p.run('document.activeElement.id'), 'prompt'); assert.equal(await p.run('data.jobs.length'), 0, 'nothing was sent');
    await p.click('#submit'); await p.until(finished(1), 'the picture');
    assert.deepEqual(await p.run(`[data.jobs[0].result.size,data.jobs[0].options.aspect]`), [[820, 1200], '820x1200']);
    // On a phone too, and the choice stays after a visit.
    await p.phone(390, 844); await p.go(await p.run('location.href')); await p.run(`studio.make(true)`); await p.until(shown('#setOpen')); if (!await p.run(shown('#setBox'))) await p.click('#setOpen'); await p.until(shown('#shapeQuick')); await p.click('#shapeQuick [data-pick=phone]'); assert.equal(await p.run('wantedAspect'), '820x1200'); await tidy('the size of this phone'); await look('phone');
    await p.go(await p.run('location.href')); await p.until(`document.querySelector('#aspect').value==='phone'`, 'the phone is kept'); await p.phone(1366, 860, false).catch(() => {}); await p.go(await p.run('location.href')); await p.run(`studio.make(true)`); if (!await p.run(shown('#setBox'))) await p.click('#setOpen'); await pick('own');
    // Larger than the model draws: no more detail, and the line says so.
    await fill('#ownWidth', '2400'); await fill('#ownHeight', '3600');
    assert.match(await note(), /再放大成 2400 × 3600，細節不會變多/);
    // The choice stays after a visit, and an old picture brings its size back.
    await p.go(await p.run('location.href')); await p.until(`document.querySelector('#aspect').value==='own'`, 'the choice is kept');
    assert.equal(await p.run(`document.querySelector('#ownWidth').value`), '2400');
    await pick('1:1'); assert.equal(await p.run(shown('#ownRow')), false);
    await p.run(`restore(data.jobs[0])`); await p.until(`document.querySelector('#aspect').value==='phone'&&wantedAspect==='820x1200'`, 'the size of the old picture'); await pick('own');
    await p.size(390, 844); await tidy('a typed size on a phone'); await look('own-phone'); await p.size(1366, 860);
    // A second picture makes the result no smaller, and the settings say the size that comes.
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1'));
    await p.until(`/原圖 1280 × 960 → 輸出約 1280 × 960$/.test(${text('#sizenote')})`, 'alone');
    await p.file('#file2', [path.join(folder, 'small.png')]); await p.until(shown('#thumb2')); await sleep(100);
    assert.match(await note(), /原圖 1280 × 960 → 輸出約 1280 × 960/);
    // The clock while it is drawn starts at the time that stood there, or tells none where none is known.
    const clocks = [];
    for (const value of ['quality', 'draft']) {
      await p.run(`(x=>{x.value='${value}';x.onchange();})(document.querySelector('#preset'))`); await p.type('#prompt', 'wear the hat of pic2'); const before = await p.run('measuredSeconds()');
      await p.until(`(s=>s==null?s:Math.round(s))(taskSteps.expected())===${before}`, 'the line of the steps says the same time, or that nobody knows it');
      await make('wear the hat of pic2'); clocks.push([before, await p.run('measuredFor(data.jobs[0])')]);
      if (clocks.length === 1) assert.deepEqual(await p.run(`(j=>[j.result.size,j.options.helper_size,j.helpers.length])(data.jobs[0])`), [[1280, 960], 'original', 1]);
    }
    assert.deepEqual(clocks, [[30, 30], [null, null]]);
    // Sent from another page: the size of the picture that it changes is known when that one is in the list.
    assert.deepEqual(await p.run(`(([,k])=>[measuredFor({...k,id:'elsewhere'}),measuredFor({...k,id:'elsewhere',options:{...k.options,previous:k.id}})])(data.jobs)`), [null, 30]);
    await guessed(2);
  },
};
