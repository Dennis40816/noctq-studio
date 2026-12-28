// The library: what is chosen can be used there, choosing ends with the last of the chosen ones, and no card runs into the next.
import assert from 'node:assert/strict';
import {sleep} from './driver.mjs';
import {open, rows, tools} from './handy.mjs';

export async function shelf({p, HOME, shown, text, choose, tidy}) {
  const {look, at, hold} = tools(p, 'shelf'), id = n => n.toString(16).padStart(32, '0'), card = n => '#job-' + id(n);
  const same = (js, want, why) => p.until(`JSON.stringify(${js})===${JSON.stringify(JSON.stringify(want))}`, why), note = text('#toastText'), trash = `data.trash.map(j=>j.id)`, asked = `!!document.querySelector('#archiveDialog[open]')`;
  const library = async size => { await at(size); if (!await p.run(shown('#history'))) { await p.run('studio.browse()'); await p.until(shown('#history')); } if (await p.run('showTrash')) { await p.click('#gallery'); await p.until('!showTrash'); } await p.run(`document.querySelector('#history').scrollTop=0`); await sleep(150); };
  const buttons = `[...document.querySelectorAll('#bulkbar>button')].filter(e=>e.checkVisibility()).map(e=>e.id)`, lefts = `['selectVisible','bulkFolder','bulkAction'].map(q=>Math.round(document.getElementById(q).getBoundingClientRect().left))`, right = q => `Math.round(document.querySelector('${q}').getBoundingClientRect().right)`;
  await p.phone(412, 836); await p.go(HOME); await p.until('studio.home()'); await p.run(`noctqChoose.apart()&&document.querySelector('.stack-switch').click()`);

  // Exactly one is chosen: its menu is one press away, in the place of 加入對話. With two of them that is back, and no other button moves.
  for (const size of [[412, 836], [360, 740, '130%'], [844, 390], [1440, 900]]) {
    const where = 'at ' + size.join(' '), finger = size[0] < 900, take = n => p.click(card(n) + (finger ? ' .preview' : ' .select-hit')); await library(size);
    if (finger) await hold(card(301) + ' .preview'); else await take(301); await same(`[managing,[...selected]]`, [true, [id(301)]], 'one is chosen ' + where);
    const ends = finger ? ['bulkEnd'] : []; assert.deepEqual(await p.run(buttons), [...ends, 'selectVisible', 'bulkMore', 'bulkFolder', 'bulkAction'], 'one is chosen ' + where); const lie = await p.run(lefts); await tidy('one is chosen ' + where); await look('one-' + size[0]);
    await p.click('#bulkMore'); await p.until(open, 'the menu of the one that is chosen ' + where); const has = await p.run(rows); assert.ok(['打開大圖', '改這張', '收藏', '下載', '移到資料夾', '加入對話', '把這張移到垃圾桶'].every(x => has.includes(x)), has.join()); await tidy('its menu ' + where); await look('menu-' + size[0]); await p.key('Escape', 27); await p.until(`!${open}`);
    assert.deepEqual(await p.run(`[managing,[...selected],${shown('#history')}]`), [true, [id(301)], true], 'Escape closes the menu alone ' + where);
    await take(302); await same(`[...selected]`, [id(301), id(302)], 'two are chosen ' + where); assert.deepEqual(await p.run(`[${buttons},${lefts}]`), [[...ends, 'selectVisible', 'bulkTalk', 'bulkFolder', 'bulkAction'], lie], 'nothing else moves ' + where);
    // Taking the last one out by hand is no end of choosing.
    await take(301); await take(302); await same(`[managing,selected.size,${shown('#bulkbar')}]`, [true, 0, true], 'by hand it goes on ' + where); await p.click(finger ? '#bulkEnd' : '#manage'); await same(`[managing,${shown('#bulkbar')},${shown('#manage')}]`, [false, false, true], 'the end ' + where);
  }
  // 加入對話 is a row of that menu. Whoever chooses pictures for the conversation has the button for one as well.
  await library([412, 836]); await hold(card(301) + ' .preview'); await p.click('#bulkMore'); await choose('加入對話'); await p.until(`${shown('#talk')}&&document.querySelectorAll('#talkPictures .ref.has-file').length===1`, 'the picture waits in the conversation'); assert.deepEqual(await p.run(`[managing,selected.size,${shown('#history')}]`), [false, 0, false]);
  await p.click('#talkAdd>summary'); await p.click('#talkLibrary'); await p.until(shown('#history')); await p.click(card(302) + ' .preview'); await same(`[selected.size,${shown('#bulkTalk')},${shown('#bulkMore')}]`, [1, true, false], 'one for the conversation'); await look('for-talk'); await p.click('#bulkTalk'); await p.until(`${shown('#talk')}&&document.querySelectorAll('#talkPictures .ref.has-file').length===2`); await p.run(`document.querySelector('#talkClose').click()`);
}
