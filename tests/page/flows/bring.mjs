// {"settings": {"ollama": true, "basalt": true}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {control, shown, text, p, tidy, phones, fingersOf, touched, make} from '../kit.mjs';

export default {
  // Every window closes with a press beside it, and on a phone with a pull downwards. What was typed there is kept.
  async bring() {
    // Finished pictures, also old ones, go into the conversation: from the canvas, from the large view, and from the library.
    const tiles = `document.querySelectorAll('#talkPictures .ref.has-file').length`, open = shown('#talk'), there = n => p.until(`${tiles}===${n}&&!document.querySelector('#talkPictures .is-coming')`, n + ' pictures wait for the question');
    for (const words of ['a red kite', 'a stone well', 'a paper boat']) await make(words);
    await p.click('#deeds>summary'); await tidy('what can be done with a picture'); await p.click('#deedTalk'); await p.until(open); await there(1);
    // From the conversation to the library and back, with a search between.
    const choose = async () => { await p.click('#talkAdd>summary'); await p.click('#talkLibrary'); await p.until(shown('#bulkTalk')); };
    await choose(); assert.deepEqual(await p.run(`[${shown('#bulkAction')},${text('#manage')},document.querySelector('#bulkTalk').disabled]`), [false, '取消', true]); await tidy('pictures to choose');
    await p.type('#search', 'kite'); await p.until(`document.querySelectorAll('#jobs .job').length===1`); await p.click('#jobs .select-hit'); await p.type('#search', ''); await p.until(`document.querySelectorAll('#jobs .job').length===3`);
    await p.click('#jobs .job:nth-child(2) .select-hit'); await p.until(`${text('#selectedCount')}==='已選 2 筆'`); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'bring-library.png'));
    await p.click('#bulkTalk'); await p.until(open); await there(3); assert.deepEqual(await p.run(`[managing,selected.size,${shown('#history')}]`), [false, 0, false]);
    // Leaving without a choice changes nothing, and the library is as it was.
    await choose(); await p.click('#manage'); await p.click('#historyClose'); await p.until(open); assert.equal(await p.run(tiles), 3);
    await choose(); await p.click('#historyClose'); await p.click('#historyToggle'); await p.until(shown('#history')); assert.deepEqual(await p.run(`[managing,${shown('#bulkbar')},document.querySelector('#history').classList.contains('for-talk')]`), [false, false, false]);
    // From the library, when several are chosen there. What was not drawn has no picture.
    await control({fail: true}).catch(() => {}); await p.click('#manage'); await p.click('#jobs .job:nth-child(1) .select-hit'); assert.deepEqual(await p.run(`[${shown('#bulkTalk')},${shown('#bulkAction')}]`), [true, true]); await p.click('#bulkTalk'); await there(4);
    await control({fail: false}).catch(() => {});
    // The question takes them along.
    await p.type('#talkText', 'which one is red?'); await p.key('Enter', 13); await p.until(`document.querySelectorAll('.turn:last-child .asked-pictures button,.turn:last-child .asked-pictures img').length>=4`, 'the pictures stand with the question'); await p.until(`${text('#talkSend')}==='送出'`, 'the answer', 30000);
    // The phone: from the picture, and from the large view.
    for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) {
      await p.phone(w, h); if (await p.run(open)) await p.run(`document.querySelector('#talkClose').click()`);
      await p.run('studio.make(false)'); await p.click('#deeds>summary'); await tidy(`the menu at ${w}x${h}`); await p.click('#deedTalk'); await there(1); await sleep(200); await tidy(`a picture for the question at ${w}x${h}`); await phones(`a picture for the question at ${w}x${h}`); await p.phone(w, h);
      await choose(); await tidy(`pictures to choose at ${w}x${h}`); await phones(`pictures to choose at ${w}x${h}`); await p.phone(w, h);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `bring-${w}.png`));
      await p.click('#jobs .job:nth-child(3) .select-hit'); await p.click('#bulkTalk'); await there(2);
      for (let n = 0; n < 2; n++) await p.run(`document.querySelector('#talkPictures .ref-remove').click()`); await p.run(`document.querySelector('#talkClose').click()`);
    }
    await p.phone(390, 844); await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`document.querySelector('#imagePreview').open`); await touched(); await p.click('#imagePreviewMenu summary'); await sleep(150); await tidy('more in the large view'); await p.click('#previewTalk'); await p.until(open); await there(1);
    // On a phone it goes away with a pull downwards, and what waits for the question is there again.
    await sleep(350); const [x, y] = await p.run(`(r=>[r.left+r.width/2,r.top+20])(document.querySelector('#talk').getBoundingClientRect())`), hand = fingersOf(p); await hand.push([x, y], [x, y + 240]); await p.until(`!${open}`, 'a pull closes the conversation'); await p.click('#moreOpen'); await p.click('#talkOpen'); await p.until(open); await there(1);
  },
};
