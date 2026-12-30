// {"away": false, "phone": true, "settings": {"tailscale": {}}, "proxy": true}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, way, shown, text, finished, p, tidy, fresh, pair, circle} from '../kit.mjs';

export default {
  // The phone and the computer at the same time. What is begun on the one goes on at the other, and nobody's words are touched while he types.
  async both() {
    const {q, look, same, more, box, open} = await pair('both'), says = `[...document.querySelectorAll('#draftSay')].map(e=>e.hidden?'':e.querySelector('span').textContent).join()`;
    // Begun on the phone. The computer shows it without a panel, a cursor or a step of the page.
    const still = `[document.activeElement.id,${shown('#form')},document.querySelector('#desktop').dataset.view,scrollY]`, before = await p.run(still);
    await q.type('#prompt', 'a red boat on a quiet lake'); await same(p, 'a red boat on a quiet lake', 'the computer has the words of the phone'); await look('begun');
    assert.deepEqual(await p.run(still), before, 'nothing else moved'); assert.deepEqual([await p.run(says), await q.run(says)], ['', ''], 'nobody says anything about it'); await tidy('a sentence from the phone');
    // It goes on at the computer, with other choices, and the phone follows.
    await more(p, ', in the morning mist'); await p.run(`{const x=document.querySelector('#candidateCount');x.value='2';x.dispatchEvent(new Event('input',{bubbles:true}));}`); await p.pick('#aspect', '1:1');
    await same(q, 'a red boat on a quiet lake, in the morning mist', 'the phone has the words of the computer'); await q.until(`quantity.value==='2'&&wantedAspect==='1:1'`, 'and the choices'); await look('on');
    // The cursor stands in the box of the one that only looks. It stays between the same letters.
    await sleep(3200); await p.run(`prompt.focus();prompt.setSelectionRange(10,10)`); await q.run(`prompt.focus();prompt.setSelectionRange(0,0)`); await q.send('Input.insertText', {text: 'Oil painting: '}); await same(p, 'Oil painting: a red boat on a quiet lake, in the morning mist', 'also with a cursor in the box');
    assert.deepEqual(await p.run(`[prompt.selectionStart,document.activeElement.id]`), [24, 'prompt'], 'behind the same letter');
    // His own last words are one press away.
    await p.until(shown('#promptBack'), 'the way back');
    // Sent at the computer: the box of the phone is empty, and it says why.
    await p.run(`quantity.value='1';quantity.oninput()`); await p.until(`!document.querySelector('#submit').disabled`); await p.click('#submit'); await q.until(`prompt.value===''&&/「.+」已經從電腦送出了/.test(${text('#toast')})`, 'the phone knows that it was sent'); await look('sent'); await p.until(finished(1)); await q.until(finished(1));
    assert.equal(await open(), 0, 'nothing waits'); await sleep(600); assert.deepEqual([await box(p), await box(q)], ['', '']);
    // A photo and a circle on the phone. Sent at the computer, the job has both.
    await fresh(q); await q.file('#file1', [path.join(folder, 'small.png')]); await q.until(shown('#thumb1'), 'the photo'); await circle(q); await q.type('#prompt', 'make this part green');
    await same(p, 'make this part green', 'the words'); await p.until(`!!slots[0]?.file&&!!regionFile&&document.querySelector('#thumb1').naturalWidth===800`, 'the photo and the circle'); assert.deepEqual([await p.run(`noctqShared.pictures.name(regionFile)`), await p.run(`noctqShared.pictures.name(slots[0].file)`)], [await q.run(`noctqShared.pictures.name(regionFile)`), await q.run(`noctqShared.pictures.name(slots[0].file)`)], 'they are the same pictures');
    // The computer looks at a finished picture, which has no words yet. The line in the panel leads to the photo.
    await p.click('#canvasEdit'); await p.click('#apartBack'); await look('photo'); await tidy('a photo from the phone'); await p.click('#submit'); await p.until(finished(2)); const job = await p.run(`(({prompt,reference_url,options})=>[prompt,!!reference_url,!!options.region_mask])(data.jobs[0])`); assert.deepEqual(job, ['make this part green', true, true]);
    await q.until(`prompt.value===''&&!slots[0]&&!regionFile`, 'the phone has let go of all of it'); assert.equal(await open(), 0, 'the photo that stays for a second sentence is no draft'); assert.equal(await p.run(`!!slots[0]?.file||previous?.id===data.jobs[0].id`), true, 'where it was sent the next change goes on');
    // A finished picture is the base. The other one gets it too, and a second picture.
    await fresh(p); await p.run(`studio.show(data.jobs[1])`); await p.click('#canvasEdit'); await p.type('#prompt', 'make the boat blue'); await same(q, 'make the boat blue', 'the words for a finished picture'); assert.equal(await q.run(`(d=>d.previous?.id===data.jobs[1].id&&!!d.slots[0])(studio.box('change'))`), true, 'and what they are for');
    await p.file('#file2', [path.join(folder, 'photo.png')]); await q.until(`!!slots[1]?.file`, 'the second picture'); await q.run(`studio.make(true)`); await look('base'); await q.click('#rm2'); await p.until(`!slots[1]`, 'taken away on the phone, it is gone here'); assert.equal(await p.run(`previous?.id===data.jobs[1].id`), true);
    // Cleared on one, it can come back on the other.
    await sleep(3200); await q.click('#promptClear'); await p.until(`prompt.value===''&&/「make the boat bl.*」在手機上清掉了/.test(${text('#toast')})`, 'cleared on the phone'); await look('cleared'); await p.click('#undoArchive'); await same(q, 'make the boat blue', 'and brought back at the computer');
    // Both write at once. Neither loses a letter, both are told, and one press exchanges the two.
    await sleep(3200); await p.run(`window.held=noctqShared.sync;prompt.focus()`); await q.run(`prompt.focus()`);
    await Promise.all([p.send('Input.insertText', {text: ' COMPUTER'}), q.send('Input.insertText', {text: ' PHONE'})]);
    await p.until(`!document.querySelector('#draftSay').hidden`, 'the computer knows of the other one'); await q.until(`!document.querySelector('#draftSay').hidden`, 'and the phone');
    const [mine, his] = [await box(p), await box(q)]; assert.match(mine, /COMPUTER/); assert.match(his, /PHONE/); assert.equal(await open(), 2, 'both are stored'); assert.match(await p.run(says), /還有 1 句沒送出/); await look('two'); await tidy('two sentences');
    await p.click('#draftSay button'); await p.until(`document.querySelector('#draftsDialog').open&&document.querySelectorAll('#draftsList li').length===1`, 'the list'); await look('list'); await tidy('the list of what was not sent'); await p.click('#draftsList .draft-use'); await p.until(`prompt.value===${JSON.stringify(his)}`, 'the other one is in the box'); assert.equal(await open(), 2); assert.equal(await box(q), his, 'the phone keeps its own');
    await p.click('#undoArchive'); await p.until(`prompt.value===${JSON.stringify(mine)}`, 'and back');
    await p.click('#draftSay button'); await p.click('#draftsList .icon'); await p.until(shown('#draftsList .dropped .text-action'), 'the last one is cleared, and its row has the way back'); await p.click('#draftsDialog .image-preview-close'); await q.until(`prompt.value===''||document.querySelector('#draftSay').hidden===false`, 'the phone hears of it');
    // The answer to 送出 is lost. The job has ended the sentence, so both boxes are empty and say so.
    await fresh(p); await fresh(q); await sleep(3500); await q.type('#prompt', 'a quiet harbour'); await same(p, 'a quiet harbour', 'both have it'); way.lose('POST /api/jobs'); await q.click('#submit'); await q.until(`${shown('#error')}`, 'the phone is not sure'); assert.equal(await box(q), 'a quiet harbour', 'at first the words stay');
    await q.until(`prompt.value===''&&/剛才那句已經送出了/.test(${text('#toast')})&&!${shown('#error')}`, 'then it knows'); await p.until(`prompt.value===''`); assert.equal(await open(), 0); q.problems.length = 0;
    assert.deepEqual(q.problems, [], 'the console of the phone');
  },
};
