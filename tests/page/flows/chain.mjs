import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, control, shown, text, finished, p, tidy, strip, pictures, send, make} from '../kit.mjs';

export default {
  // Changes add up, also for a photo of one's own.
  async chain() {
    const jobs = `data.jobs.map(j=>[(j.options.typed??j.prompt),data.jobs.findIndex(x=>x.id===j.options.previous)])`, on = `data.jobs.findIndex(j=>j.id===previous?.id)`;
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1'));
    await make('one'); assert.equal(await p.run(on), 0); await make('two');
    assert.deepEqual(await p.run(jobs), [['two', 1], ['one', -1]], 'the second change keeps the first');
    // Words that are typed while it is drawn go on from what comes.
    await control({steps_delay: .15}); await send('three'); await p.until(`data.active&&prompt.value===''`); await p.type('#prompt', 'four'); await control({steps_delay: .01}); await p.until(finished(3));
    await p.until(`${on}===0&&prompt.value==='four'`, 'on from the finished one'); await make('four'); assert.deepEqual(await p.run(`data.jobs[0].options.previous===data.jobs[1].id`), true);
    // The first picture again. It was a file, and the page still has it. After a reload the workbench has it.
    await p.click('#deeds summary'); await p.until(shown('#fromRoot')); await tidy('what can be done with a changed picture'); await p.click('#fromRoot');
    await p.until(`slots[0]?.file?.name==='base.png'&&previous===null`, 'the file itself'); await make('five');
    assert.deepEqual(await p.run(`[data.jobs[0].options.previous??null,familyOf(data.jobs[0])===familyOf(data.jobs[4])]`), [null, true], 'and all of them stay one group');
    await pictures(); await p.run('studio.show(data.jobs[1])'); await p.click('#deeds summary'); await p.click('#fromRoot'); await p.until(`slots[0]?.file?.name==='原圖.png'`, 'the one that is kept'); await p.click('#undoArchive'); await p.until(`slots[0]?.file?.name!=='原圖.png'`, 'and back');
    // One that was drawn from words has no file. The page may not have loaded it yet.
    await p.click('#newPicture'); await make('a red fox'); assert.equal(await p.run("document.querySelector('#fromRoot').hidden"), true); await strip(0); await make('at night'); await make('with snow');
    const [snow, night, fox] = await p.run('data.jobs.slice(0,3).map(j=>j.id)');
    await p.run(`data={...data,jobs:data.jobs.filter(j=>j.id!=='${fox}')};studio.sync(data)`); await p.click('#deeds summary'); await p.click('#fromRoot'); await p.until(`previous?.id==='${fox}'`, 'the first one'); await p.run('listingTag=listingBody=null;void poll()'); await p.until('data.jobs.length===8'); await make('at noon');
    assert.deepEqual(await p.run(`[data.jobs[0].options.previous,data.jobs.length]`), [fox, 9]); assert.ok(snow && night);
    // A series from a photo goes on from its last picture.
    await p.click('#newPicture'); await p.file('#file1', [path.join(folder, 'small.png')]); await p.until(`slots[0]?.label==='small.png'`); await p.pick('#candidateCount', '2'); await p.run('quantity.oninput()');
    await send('twice'); await p.until(`${finished(11)}&&!candidates&&${on}===0`, 'the last one is the base');
    // A pin holds against new versions. A photo gets it with one press.
    await p.click('#newPicture'); await p.file('#file1', [path.join(folder, 'small.png')]); await p.until(`slots[0]?.label==='small.png'`); await p.click('#basePin'); assert.equal(await p.run(text('#basePinText')), '已固定');
    await make('kept'); assert.deepEqual(await p.run('[previous,slots[0].label]'), [null, 'small.png']); await p.click('#basePin');
    // A borrowed seed is used once. One that was typed stays.
    await strip(0); await p.click('#canvasInfo'); await p.click('text=套用同樣設定'); await p.until(`testSeed.value!==''&&!restoring`); await make('borrowed'); assert.equal(await p.run('testSeed.value'), '');
    await p.run(`testSeed.value='42';testSeed.oninput()`); await make('typed'); assert.equal(await p.run('testSeed.value'), '42'); await p.run(`testSeed.value='';testSeed.oninput()`);
    // Sentences that are sent one after another add up as well, although the pictures are still being drawn.
    const row = `[${shown('#afterRow')},${text('#afterSays')},${text('#afterFlip')}]`, before = await p.run('data.jobs.length'); await control({steps_delay: .3}); assert.equal(await p.run(shown('#afterRow')), false);
    await send('blue'); await p.until(`data.active&&prompt.value===''`); await p.click('#canvasEdit'); await p.type('#prompt', 'a hat'); assert.deepEqual(await p.run(row), [true, '接在上一句後面', '分開改']);
    for (const [w, h] of [[390, 844], [360, 640], [1366, 768]]) { await p.size(w, h); await sleep(100); await tidy('a sentence that waits for the one before, ' + w); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `after-${w}.png`)); }
    await p.click('#submit'); await p.until(`lineNow().length===1&&prompt.value===''`); await p.click('#canvasEdit'); await p.type('#prompt', 'a scarf'); await p.click('#afterFlip'); assert.deepEqual(await p.run(row), [true, '和上一句分開改', '接在後面']);
    await p.click('#submit'); await p.until('lineNow().length===2'); await control({steps_delay: .01}); await p.until(finished(before + 3));
    assert.deepEqual(await p.run(`(()=>{const at=n=>data.jobs.findIndex(j=>j.id===data.jobs[n].options.previous);return [at(2),at(1),at(0)]})()`), [3, 2, 3], 'the hat is on the blue one, the scarf is not'); assert.equal(await p.run(shown('#afterRow')), false);
  },
};
