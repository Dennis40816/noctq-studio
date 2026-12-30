import assert from 'node:assert/strict';
import path from 'node:path';
import {folder, control, shown, text, finished, p, tidy, strip, send, make} from '../kit.mjs';

export default {
  // While a picture is edited, the base picture is the finished one on the canvas. Nothing else in the box changes.
  async base() {
    // Which picture is changed, which one is shown, and whether the small one in the bar is the same.
    const now = `[data.jobs.findIndex(j=>j.id===previous?.id),data.jobs.findIndex(j=>j.id===studio.current()),!!previous&&slots[0].url===previous.url&&document.querySelector('#thumb1').getAttribute('src').startsWith('/api/thumb/'+previous.id)]`;
    const is = async (n, why) => assert.deepEqual(await p.run(now), [n, n, true], why), tile = strip, edits = `!!slots[0]&&intent==='edit'`;
    for (const words of ['a red fox', 'a green teapot', 'a stone bridge']) await make(words);
    // A new picture has no base, whatever is looked at.
    await tile(1);
    assert.deepEqual(await p.run(`[slots[0],previous,${edits},${shown('#canvasEdit')}]`), [null, null, false, true], 'looking around starts no edit');
    await p.click('#canvasEdit'); await p.until(edits); await p.until(shown('#modePicture'));
    assert.equal(await p.run(`previous.id===data.jobs[1].id`), true);
    await tidy('an edit');
    // Everything else in the box stays: the second picture and its use, the style and the number.
    await p.click('#addImage'); assert.equal(await p.run(shown('#baseBox')), true); await p.file('#file2', [path.join(folder, 'small.png')]); await p.until(shown('#thumb2'));
    await p.pick('.v154-roles select', 'material'); await p.run(`setArt({key:'s:ink',values:{}})`); await p.pick('#candidateCount', '3'); await p.run('quantity.oninput()');
    const rest = `[prompt.value,slots[1].label,document.querySelector('.v154-roles select').value,art.key,quantity.value]`, before = await p.run(rest);
    assert.deepEqual(before, ['', 'small.png', 'material', 's:ink', '3']);
    await tile(0); await is(0, 'a small picture beside the canvas');
    await p.click('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length===3`);
    await p.click('#jobs .job:nth-child(3) .preview'); await is(2, 'a picture from the library');
    assert.deepEqual(await p.run(rest), before, 'the rest of the box stays'); assert.equal(await p.run(`document.querySelector('#baseUse').hidden&&!pinned()`), true);
    // Also while an analysis of the last base picture is there to be read: it says whose it is.
    await p.run(`styleText='soft light';reportSlot=0;document.querySelector('#styleHeading').textContent='底圖 · 風格分析';studio.refreshReport()`);
    await tile(1); await is(1); assert.deepEqual(await p.run(`[styleText,${text('#styleHeading')},!document.querySelector('#viewReport').hidden]`), ['soft light', '之前的底圖 · 風格分析', true]);
    // One that was only looked at and then thrown away is no base. The one before it is, and it is on the canvas.
    const [last, seen] = await p.run('[data.jobs[1].id,data.jobs[0].id]'); await tile(0); await is(0); await p.run(`void archiveNow(['${seen}'],true)`);
    await p.until(`data.jobs.length===2&&previous.id==='${last}'&&studio.current()===null`, 'the one before it is the base again'); assert.deepEqual(await p.run(rest), before);
    await p.click('#undoArchive'); await p.until('data.jobs.length===3'); await tile(1); await is(1);
    // A sentence keeps the picture it was written for, whatever is looked at. The bar always speaks of the picture on the screen.
    await p.type('#prompt', 'typed already'); await tile(0);
    assert.deepEqual(await p.run(`[previous.id==='${last}',studio.current()===data.jobs[0].id,${text('#barWords')},${shown('#barOn')}]`), [true, true, '想改哪裡？', false], 'the words stay with their picture');
    await tile(1); assert.deepEqual(await p.run(`[${text('#barWords')},${shown('#barOn')}]`), ['typed already', true]); await p.click('#canvasEdit'); await is(1, 'on with the sentence, in front of its own picture'); assert.equal(await p.run('prompt.value'), 'typed already');
    // By hand it can be meant for the other one.
    await tile(0); await p.click('#useHere'); await is(0, 'the sentence is for this one now'); assert.equal(await p.run('prompt.value'), 'typed already'); await p.type('#prompt', ''); await tile(1); await is(1, 'without words it goes along again');
    await p.click('#rm2'); await p.run(`setArt(NO_ART)`); await p.pick('#candidateCount', '1'); await p.run('quantity.oninput()');
    // A new version is the next base. What was sent keeps the picture it was sent with, also in the line.
    await make('add snow'); await is(0, 'the picture that was just drawn');
    assert.equal(await p.run(`data.jobs[0].options.previous===data.jobs[2].id`), true, 'it was made from the picture before');
    await p.click('#canvasVersions'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===2`);
    await p.click('.batch-card:not([aria-current]) .batch-open'); await is(2, 'an earlier version');
    const [snow, bridge, teapot, fox] = await p.run('data.jobs.map(j=>j.id)'), from = words => p.run(`data.jobs.find(j=>(j.options.typed??j.prompt)==='${words}').options.previous`);
    await control({steps_delay: .15});
    await tile(1); await send('one'); await p.until(`data.jobs[0].id===data.active&&prompt.value===''`);
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${fox}'))`); assert.equal(await p.run('previous.id'), fox, 'another picture while one is drawn');
    await send('two'); await p.until(`lineNow().length===1&&prompt.value===''`);
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${teapot}'))`); await control({steps_delay: .01});
    await p.until(finished(6), 'both are drawn');
    assert.deepEqual([await from('one'), await from('two')], [bridge, fox], 'what was sent stays as it was');
    assert.deepEqual(await p.run('[previous.id,studio.current()]'), [teapot, teapot], 'a picture that is not on the canvas changes nothing');
    // A series starts from one picture. Its last one is the next base, not each one that passes.
    await control({steps_delay: .04}); await p.pick('#candidateCount', '3'); await p.run('quantity.oninput()');
    await p.run(`(()=>{window.bases=new Set();const real=setBase;setBase=(...a)=>{bases.add(a[0].id);real(...a);};})()`);
    await send('three'); await p.until(`${finished(9)}&&!candidates&&previous.id===data.jobs[0].id`, 'the series is done'); await control({steps_delay: .01});
    assert.deepEqual(await p.run(`[bases.size,data.jobs.slice(0,3).every(j=>j.options.previous==='${teapot}')]`), [1, true]);
    // Only the look is borrowed: that picture stays, as before.
    await p.click('#canvasSet button:last-child'); await control({writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})}); if (await p.run(shown('#addImage'))) await p.click('#addImage'); await p.click('#takeFirst label:has(#intentStyle)'); await tile(4);
    assert.deepEqual(await p.run(`[previous.id===data.jobs[0].id,${edits},${shown('#canvasEdit')}]`), [true, false, true], 'the picture for the look stays'); await p.until('!reading'); await control({writer: ''});
    await p.run('prompt.focus()'); await p.click('#takeFirst label:has(#intentEdit)'); assert.deepEqual(await p.run(`[!document.querySelector('#baseUse').hidden,${text('#modeEdit')}.trim()]`), [true, '改別張'], 'back to an edit, the page says that the two are not the same');
    await p.click('#newPicture'); assert.deepEqual(await p.run(`[slots[0],previous,${edits}]`), [null, null, false], 'no base any more');
    await tile(2); await is(2, 'at a picture the words are about that one'); await p.click('#newPicture'); await make('a paper boat'); assert.equal(await p.run(`data.jobs[0].reference_url??data.jobs[0].options.previous??null`), null, 'and a new one has none');
  },
};
