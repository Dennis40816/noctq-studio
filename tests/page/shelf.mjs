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

  // The cards. The edge of a pile lies above its picture, and never on the card before. The date belongs to its own picture, no word is broken, and what is pressed has room for a finger.
  const cards = finger => p.run(`(()=>{const out=[],box=e=>e.getBoundingClientRect(),all=[...document.querySelectorAll('#jobs .job')].filter(e=>e.checkVisibility()).slice(0,14);for(const c of all){const r=box(c),up=c.matches('.stacked')?parseFloat(getComputedStyle(c,'::after').top):0,name=c.querySelector('.prompt-preview').textContent.slice(0,12);
    for(const o of all){const q=box(o);if(q.bottom<=r.top&&q.left<r.right&&q.right>r.left&&r.top+up-q.bottom<4)out.push(name+' reaches up to '+(r.top+up-q.bottom)+' px below the card before');}
    const kind=c.querySelector('.kind'),time=box(c.querySelector('time')),gap=time.left-box(kind).right;if(kind.checkVisibility()&&Math.abs(time.top-box(kind).top)<4&&(gap<7.5||gap>8.5))out.push(name+': the date is '+gap+' px from the kind');
    for(const w of c.querySelectorAll('.job-meta>*'))if(w.checkVisibility()&&box(w).height>2*parseFloat(getComputedStyle(w).fontSize)&&!w.matches('button'))out.push(name+': '+w.textContent+' is broken');
    const deeds=[...c.querySelectorAll('.actions>*')].filter(e=>e.checkVisibility());if(${finger})for(const b of deeds){const q=box(b);if(q.height<43.5||q.width<43.5)out.push(name+': '+(b.title||b.textContent)+' is '+q.width+' by '+q.height);}
    deeds.slice(1).forEach((b,i)=>{if(box(b).left-box(deeds[i]).right<7.5)out.push(name+': two signs are too near');});}
    return [...new Set(out)];})()`);
  await p.run(`setStars(['${id(303)}'],true)`); await p.until(`data.jobs.some(j=>j.starred&&j.id==='${id(303)}')`);
  for (const size of [[412, 836], [360, 740, '130%'], [844, 390], [1440, 900]]) {
    const where = 'at ' + size.join(' '), finger = size[0] < 900; await library(size); await p.until(`document.querySelectorAll('#jobs .job.stacked').length>2`, 'there are piles'); assert.deepEqual(await cards(finger), [], 'the library ' + where); await tidy('the library ' + where); await look('cards-' + size[0]);
    await p.click('#trash'); await p.until(`showTrash&&document.querySelectorAll('#jobs .job').length===3`); assert.deepEqual(await cards(finger), [], 'the trash ' + where); await tidy('the trash ' + where); await look('trash-' + size[0]);
  }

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

  // What was chosen is moved or thrown away: choosing is over, and the bar goes with it. The message takes it back.
  const over = why => same(`[managing,selected.size,${shown('#bulkbar')},${shown('#manage')}]`, [false, 0, false, true], why), rests = why => p.until(`document.activeElement!==document.body&&document.activeElement.checkVisibility()`, why);
  for (const size of [[360, 740, '130%'], [412, 836]]) { await library(size); await hold(card(301) + ' .preview'); assert.equal(await p.run(right('.filters .stack-switch')), await p.run(right('#search')), 'the sign for groups stands at the edge, with no hole beside it at ' + size.join(' ')); if (size[0] < 412) await p.click('#bulkEnd'); }
  await p.click('#bulkFolder'); await p.until(shown('#folderDialog')); await p.type('#folderName', '風景'); await p.click('#folderNew button'); await p.until(`data.folders?.[0]?.count===1`); await over('moved to a folder'); await rests('the keyboard has a place after the move'); await tidy('moved to a folder'); await look('moved');
  await p.click('#undoArchive'); await p.until(`data.jobs.some(j=>j.id==='${id(301)}'&&!j.folder)`, 'and back'); await over('after the undo');
  await hold(card(301) + ' .preview'); await p.click(card(302) + ' .preview'); await p.click('#bulkAction'); await p.until(asked, 'several are asked about before they go to the trash'); await p.click('#archiveConfirm'); await p.until(`data.trash.length===5`); await over('thrown away'); await rests('the keyboard has a place after the trash'); await p.click('#undoArchive'); await p.until(`data.trash.length===3&&!archiving`);
  // The workbench does not do it: they come back, and so does the choice.
  await hold(card(301) + ' .preview'); await p.click(card(302) + ' .preview'); await p.run(`{const real=window.fetch;window.fetch=(u,...r)=>String(u)==='/api/archive'?(window.fetch=real,Promise.resolve(Response.json({error:'現在不行。'},{status:409}))):real(u,...r);}`);
  await p.click('#bulkAction'); await p.until(asked); await p.click('#archiveConfirm'); await p.until(`document.querySelector('#toast').classList.contains('failed')`, 'a failure is told'); await same(`[managing,[...selected].sort(),${shown('#bulkbar')}]`, [true, [id(301), id(302)], true], 'both are chosen again'); await p.click('#toastClose'); await p.click('#bulkEnd');

  // 還原 acts at once, and the message takes it back, also before the workbench has answered. The second half of a double press restores nothing else.
  const were = await p.run(trash), first = `#jobs .job:first-child .actions .button`; await p.click('#trash'); await p.until('showTrash'); const top = await p.run(`document.querySelector('#jobs .job').id.slice(4)`), rest = were.filter(x => x !== top);
  { const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('${first}').getBoundingClientRect())`); assert.equal(await p.run(text(first)), '還原'); for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount}); }
  await same(trash, rest, 'one of them is back at once'); assert.equal(await p.run(asked), false, 'without a question'); await p.until(`${note}==='已還原 1 筆'&&${shown('#undoArchive')}`, 'the message offers the way back'); await sleep(200); assert.deepEqual(await p.run(trash), rest, 'a double press takes one'); await tidy('restored'); await look('restored');
  await p.click('#undoArchive'); await p.until(`data.trash.length===3&&!archiving`, 'and it is in the trash again'); assert.deepEqual((await p.run(trash)).sort(), [...were].sort());
  await p.run(`{const real=window.fetch,gate=new Promise(ok=>{window.answer=()=>{window.fetch=real;ok();};});window.fetch=(u,...r)=>String(u)==='/api/archive'?gate.then(()=>real(u,...r)):real(u,...r);}`);
  await p.click(first); assert.deepEqual(await p.run(`[archiving,${note},${shown('#undoArchive')}]`), [true, '已還原 1 筆', true], 'the message is there at the press'); await p.click('#undoArchive'); await p.run('answer()'); await p.until('!archiving'); assert.deepEqual((await p.run(trash)).sort(), [...were].sort(), 'and it takes this one back');
  await p.click('#manage'); await p.click('#selectVisible'); await p.until('selected.size===3'); await p.click('#bulkAction'); await p.until('!data.trash.length', 'all three are back'); assert.equal(await p.run(asked), false); await over('restored together'); await same(note, '已還原 3 筆'); await p.click('#undoArchive'); await p.until(`data.trash.length===3&&!archiving`); await p.click('#gallery'); await p.until('!showTrash');
  // Deleted for good is asked about as before, and ends the choosing too. One that is chosen in the trash has its menu there.
  await p.click('#trash'); await p.until(`showTrash&&data.trash.length===3`); await hold('#jobs .job:first-child .preview'); assert.deepEqual(await p.run(buttons), ['bulkEnd', 'selectVisible', 'bulkMore', 'bulkAction']); await p.click('#bulkMore'); await p.until(open); assert.ok((await p.run(rows)).includes('還原')); await p.key('Escape', 27); await p.until(`!${open}`);
  await p.click('#purgeAll'); await p.until(`document.querySelector('#purgeDialog').open`); await p.click('#purgeConfirm'); await p.until('data.trash.length===2&&!archiving'); await over('deleted for good');

  // A message in the large view is as high as its words, also while the bin or the bar of the library lies behind it.
  const said = `(r=>[Math.round(r.top),r.height<70,r.left>=0&&r.right<=innerWidth])(document.querySelector('#toast').getBoundingClientRect())`;
  for (const size of [[412, 836], [360, 740, '130%'], [844, 390]]) {
    const where = 'at ' + size.join(' '); await library(size); await hold(card(303) + ' .preview'); await p.click('#bulkMore'); await choose('打開大圖'); await p.until(`imagePreview.open&&previewJob.id==='${id(303)}'`); await p.run(`toast('一則訊息',()=>{})`); await sleep(100); assert.deepEqual(await p.run(said), [62, true, true], 'while one is chosen ' + where); await look('said-' + size[0]);
    await p.key('Escape', 27); await p.until('!imagePreview.open'); await p.click('#bulkEnd'); await p.click('#trash'); await p.until('showTrash'); await p.click('#jobs .job:first-child .preview'); await p.until('imagePreview.open'); await p.run(`toast('一則訊息',()=>{})`); await sleep(100); assert.deepEqual(await p.run(said), [62, true, true], 'over the trash ' + where); await p.key('Escape', 27); await p.until('!imagePreview.open'); await p.run('hideToast()');
  }
}
