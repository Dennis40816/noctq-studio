import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {control, shown, text, p, isle, tidy, phones, LONG, fingersOf, pictures, send, make} from '../kit.mjs';

export default {
  // What was wrong with the first screen once, each fault by itself.
  async first() {
    const onWall = `studio.onWall()`, bar = text('#barWords'), low = `document.querySelector('#islePill').getBoundingClientRect().bottom`, back = async () => { await p.click('#toWall'); await p.until(onWall); };
    for (const [n, words] of ['a red fox', 'a red fox', 'a stone bridge', 'a paper boat', 'a tall tower', 'a green apple', 'a yellow bus', 'a quiet harbour'].entries()) { if (!await p.run('studio.home()')) await p.click('#newPicture'); await make(words);
      if (n === 1 || n === 2) assert.deepEqual(await p.run(`[${shown('#aboutMates')},${shown('#reel')}]`), [n === 1, n === 2], 'two of one sentence stand below it, and not a second time in the row of the others'); }
    await p.phone(390, 844); await pictures(); await p.until(onWall); const all = await p.run('data.jobs.length');
    // The library begins with everything, whatever was looked for last time, and choosing ends with it.
    await p.click('#bigOpen'); await p.click('#canvasStar'); await p.until('data.jobs[0].starred'); await back();
    await p.click('#wayStars'); await p.until(`document.querySelectorAll('#jobs .job').length===1`); await p.click('#historyClose'); await p.click('#historyToggle'); assert.deepEqual(await p.run(`[document.querySelector('#filter').value,document.querySelectorAll('#jobs .job').length]`), ['all', all], 'all of them again');
    await p.type('#search', 'harbour'); await p.until(`document.querySelectorAll('#jobs .job').length===1`); await p.click('#historyClose'); await p.click('#wayPick'); assert.deepEqual(await p.run(`[managing,document.querySelector('#search').value,document.querySelectorAll('#jobs .job').length]`), [true, '', all]);
    await p.click('#historyClose'); assert.equal(await p.run('managing'), false, 'nothing is chosen any more'); await p.click('#historyToggle'); await p.click('#jobs .job:nth-child(2) .preview'); await p.until('imagePreview.open', 'a press opens a picture again'); await p.key('Escape', 27); await p.click('#historyClose');
    // On a phone too a picture goes with one press on the wall, and comes back with one.
    for (const bin of ['#reel .tile-slot:nth-child(3) .tile-drop', '#bigDrop']) { const id = await p.run(bin === '#bigDrop' ? 'studio.current()' : `document.querySelector('#reel .tile-slot:nth-child(3) .tile').dataset.job`), at = await fingersOf(p).box(bin); assert.ok(at[2] >= 44 && at[3] >= 44, 'large enough for a finger');
      if (bin === '#bigDrop') { await p.run(`toggleStar(data.jobs[0])`); await p.until('!data.jobs[0].starred'); } await fingersOf(p).press(at); await p.until(`!data.jobs.some(j=>j.id==='${id}')`, 'it is gone'); assert.equal(await p.run(onWall), true); await p.click('#undoArchive'); await p.until(`data.jobs.some(j=>j.id==='${id}')`, 'and back'); }
    // One that failed takes no place on the wall. A word leads to it, until it was read. Its reason stands below the island and keeps away from the edges.
    await control({mode: 'oom'}); await p.click('#newPicture'); await p.type('#prompt', 'it will not come out'); await p.click('#submit'); await p.until(`data.jobs[0].prompt==='it will not come out'&&studio.current()===data.jobs[0].id&&!studio.onWall()`); if (await p.run('!!data.active')) await back(); else { await back(); await p.run(`localStorage.removeItem('noctq.readFailed')`); await pictures(); }
    await p.until(`!data.active&&data.jobs[0].status==='failed'&&${shown('#folderRow .lost')}`, 'a word on the wall'); assert.deepEqual(await p.run(`[${onWall},!!data.jobs.find(j=>j.id===studio.current()).result,document.querySelectorAll('#reel .lacks').length,${text('#folderRow .lost')}]`), [true, true, 0, '沒畫成 1']); await tidy('a failure and the wall'); await phones('a failure and the wall'); await p.phone(390, 844);
    for (const [w, h] of [[390, 844], [360, 640]]) {
      await p.phone(w, h); if (await p.run(onWall)) await p.click('#folderRow .lost'); await p.until(shown('#canvasRetry')); await sleep(100);
      const [top, left, right] = await p.run(`(()=>{const g=document.createRange();g.selectNodeContents(document.querySelector('#canvasStatus'));const r=g.getBoundingClientRect();return [r.top,r.left,innerWidth-r.right]})()`); assert.ok(top >= 52 && left >= 16 && right >= 16, `its reason has room at ${w}x${h}: ${[top, left, right]}`);
      assert.equal(await p.run(shown('#canvasDrop')), true, 'it can be thrown away');
    }
    await p.click('#canvasRetry'); await p.until(`prompt.value==='it will not come out'&&studio.home()`, 'one press brings its words back'); await p.type('#prompt', ''); await p.click('#backToLook'); if (!await p.run(onWall)) await back(); assert.equal(await p.run(shown('#folderRow .lost')), false, 'it was read'); await p.until(`${isle.says}!=='沒畫成'`, 'the island says it no more');
    // A change that failed says why below the picture, and what can be done.
    await p.click('#bigOpen'); await p.click('#canvasEdit'); await send('it fails too'); await p.until(`!data.active&&data.jobs[0].status==='failed'&&${shown('#lostWhy')}`); assert.match(await p.run(text('#lostWhy')), /顯存/); assert.deepEqual(await p.run(`['#canvasRetry','#canvasWhy','#canvasDrop'].map(q=>document.querySelector(q).checkVisibility())`), [true, true, true]); await tidy('a change that failed'); await phones('a change that failed');
    await p.phone(844, 390); await sleep(200); await p.run(`toast('提示詞已放回輸入框。')`); await sleep(100); assert.equal(await p.run(`(r=>document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id)(document.querySelector('#canvasRetry').getBoundingClientRect())`), 'canvasRetry', 'the message covers no button'); await p.run('hideToast()'); await p.phone(390, 844);
    await p.click('#canvasDrop'); await p.until(`data.jobs[0].status!=='failed'||data.jobs[0].prompt!=='it fails too'`, 'it can go'); await p.run('hideToast()'); await p.type('#prompt', ''); await control({mode: 'ok'}); if (!await p.run(onWall)) { if (await p.run(shown('#backToLook'))) await p.click('#backToLook'); if (!await p.run(onWall)) await back(); }
    // The picture never goes away while a change of it begins: no frame without it.
    await p.click('#bigOpen'); await p.until(`${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').naturalWidth>0`); const origin = await p.run('studio.current()'); await p.click('#canvasEdit'); await p.type('#prompt', 'at night');
    await p.run(`(()=>{window.black=0;window.watching=true;(function f(){if(!watching)return;if(document.querySelector('#canvasPhoto').hidden&&!document.querySelector('#canvasSurface').style.backgroundImage)black++;requestAnimationFrame(f);})();})()`); await p.click('#submit'); await p.until(`!data.active&&data.jobs[0].status==='done'&&data.jobs[0].options.previous==='${origin}'`); await sleep(400); await p.run('watching=false'); assert.equal(await p.run('black'), 0, 'frames without a picture');
    // The one before the change is looked at: then the bar means that one.
    await p.click('#viewBase'); await p.until(`${bar}==='改這張原圖'`); const before = await p.run(`document.querySelector('#canvasPhoto').src`); await p.click('#canvasEdit'); await sleep(200); assert.deepEqual(await p.run(`[previous?.id,document.querySelector('#canvasPhoto').src]`), [origin, before], 'it is the one that is changed, and it stays on the screen'); await p.click('#backToLook'); await back();
    // Of a series one is looked at, and the way back leads to the others first.
    for (const phone of [true, false]) {
      if (phone) await p.phone(390, 844); else { await p.touch(false); await p.size(1440, 900); }
      await p.click('#newPicture'); await p.run(`quantity.value='3';quantity.oninput()`); await make(phone ? 'three birds' : 'three boats', 3); if (phone) await p.run(`{const Real=CloseWatcher;window.CloseWatcher=class extends Real{constructor(...a){super(...a);window.watcher=this;}};}`); await p.click('#canvasSet button:nth-child(2)'); await p.until(shown('#canvasPhoto')); assert.match(await p.run(`document.querySelector('#toWall').innerText`), /^這 3 張$/); await sleep(350);
      if (phone) await p.run('watcher.requestClose()'); else await p.key('Escape', 27); await p.until(shown('#canvasSet'), 'the three again'); assert.equal(await p.run(onWall), false); if (phone) await p.click('#toWall'); else await p.key('Escape', 27); await p.until(phone ? onWall : 'studio.home()', 'and then the wall, or home, where they were begun');
    }
    // Escape closes one layer: the whole screen for the words, and then the box. On home the box is the page, and it stays.
    for (const at of ['home', 'a picture']) {
      if (at === 'home') { if (!await p.run('studio.home()')) await p.click('#newPicture'); } else await p.click('#homeOn'); await p.type('#prompt', LONG); await p.click('#writeWide'); await p.key('Escape', 27); assert.deepEqual(await p.run(`[studio.home()||studio.making(),document.querySelector('#wideBar').hidden]`), [true, true], at);
      await p.key('Escape', 27); assert.deepEqual(await p.run('[studio.home(),studio.making(),prompt.value.length>500]'), [at === 'home', false, true], at); if (at === 'home') await p.type('#prompt', '');
    }
    // A sentence that waits leaves the way to a new picture, and goes on with one press.
    await p.click('#newPicture'); assert.deepEqual(await p.run(`[prompt.value,studio.home()]`), ['', true]); await p.click('#homeOn'); assert.equal(await p.run('prompt.value.length>500'), true); await p.click('#promptClear'); await p.click('#backToLook'); await p.click('#newPicture');
    // A style that has something to fill in leaves its fields open.
    await p.phone(390, 844); await p.click('#homeArt'); await p.until(`document.querySelector('#artMenu').open`, 'two presses to the styles'); await p.click('#artLooks .look:nth-child(2)'); await p.until(`!document.querySelector('#artMenu').open&&document.querySelector('#setBox').hidden`, 'one is chosen, and the list is away'); assert.notEqual(await p.run(text('#homeArt')), '畫風');
    await p.click('#homeArt'); await p.click('#styleOpen'); await p.until(`document.querySelector('#styleDialog').open`); await p.pick('#styleChoice', 'new'); await p.type('#recipeName', '季節卡片'); await p.type('#recipeSource', '一張[季節]主題的卡片。'); await p.click('#recipeSave'); await p.until(`ownLooks.some(x=>x.name==='季節卡片')`); await p.click('#styleClose'); await p.run('hideToast()');
    if (!await p.run(`document.querySelector('#artMenu').open`)) await p.click('#homeArt'); await p.click('#artOwn .look:nth-child(1)'); await sleep(200); if (!await p.run(`document.querySelector('#artMenu').open`)) await p.click('#homeArt'); await p.click('#artOwn .look:has([value="m:季節卡片"])'); await sleep(400);
    assert.deepEqual(await p.run(`[document.querySelector('#artMenu').open,${shown('#artFields [data-key="季節"]')}]`), [true, true], 'its fields are there to be filled in');
  },
};
