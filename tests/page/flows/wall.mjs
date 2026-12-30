import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {HERE, shown, text, finished, p, tidy, phones, pictures, make} from '../kit.mjs';

export default {
  // All pictures: a wall of them, the newest one large with its words, and a bar that means the same everywhere.
  async wall() {
    const onWall = `document.querySelector('#desktop').classList.contains('wall')`, said = text('#aboutWords'), at = n => `studio.current()===data.jobs[${n}].id`, tiles = `document.querySelectorAll('#reel .tile').length`;
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `wall-${name}.png`)); }, state = `[${onWall},${at(0)},${said}]`;
    const post = async (what, body) => { const r = await fetch(HERE + 'api/' + what, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-NoctQ-Board': '1', Origin: HERE.slice(0, -1)}, body: JSON.stringify(body)}); assert.equal(r.status, 200); return r.json(); };
    // Nothing is there yet: a sample lends its sentence and its style with one press.
    await p.click('#homeAll'); await p.until(`document.querySelectorAll('#samples button').length>9`, 'the samples'); await tidy('the first visit'); await look('first'); await phones('the first visit');
    await p.click('#samples button:nth-of-type(2)'); assert.deepEqual(await p.run(`[prompt.value.length>5,artNow()?.name===document.querySelector('#samples button:nth-of-type(2) span').textContent,document.activeElement.id,${shown('#form')}]`), [true, true, 'prompt', true]);
    const words = await p.run('prompt.value'); await make(''); assert.deepEqual(await p.run(`[${state},${shown('#reel')},${shown('#samples')}]`), [[false, true, words], false, false], 'one picture is a view of its own'); await tidy('one picture'); await phones('one picture');
    for (const what of ['a red fox', 'a stone bridge', 'a paper boat', 'a tall tower', 'a green apple']) await make(what);
    await pictures(); await p.until(`${tiles}===5`, 'the wall'); assert.deepEqual(await p.run(state), [true, true, 'a green apple'], 'the newest one is the current one, with its words'); await tidy('the wall'); await look('wall'); await phones('the wall');
    for (const [w, h, most] of [[390, 844, 7], [1366, 768, 7]]) {
      await p.size(w, h); await sleep(200);
      const press = await p.run(`[...document.querySelectorAll('button,a,summary,select,input,textarea')].filter(e=>!e.closest('#reel')&&e.checkVisibility({visibilityProperty:true,opacityProperty:true})&&(r=>r.width>4&&r.top<innerHeight&&r.bottom>0)(e.getBoundingClientRect())).map(e=>e.id||e.className)`);
      assert.ok(press.length <= most, `beside the pictures there are ${press.length} things to press at ${w}: ${press}`);
      assert.equal(await p.run(`(a=>a.bottom<=document.querySelector('#nextRow').getBoundingClientRect().top)(document.querySelector('#aboutWords').getBoundingClientRect())`), true, 'its words are on the first screen');
    }
    // A sentence keeps the picture that it was written for, on the wall and after a reload. Only the switch turns it.
    const third = await p.run('data.jobs[2].id'), waits = `[${text('#barWords')},${shown('#barOn')},document.querySelector('#barPicture').src.includes('${third}')]`, meant = `[studio.current()==='${third}',previous?.id==='${third}',!!slots[0],prompt.value]`;
    await p.click('#reel .tile-slot:nth-child(2) .tile'); await p.until(`!${onWall}&&studio.current()==='${third}'`, 'a picture opens'); await p.click('#canvasEdit'); await p.type('#prompt', 'make it blue'); await p.click('#backToLook'); await p.click('#toWall'); await p.until(onWall);
    assert.deepEqual(await p.run(`[${at(0)},${waits}]`), [true, ['make it blue', true, true]], 'the bar shows what it is for'); await tidy('a sentence that waits'); await look('draft');
    await pictures(); await p.until(`${onWall}&&${shown('#barOn')}`); assert.deepEqual(await p.run(waits), ['make it blue', true, true], 'also after a reload'); await p.click('#canvasEdit'); assert.deepEqual(await p.run(meant), [true, true, true, 'make it blue']);
    await p.click('#modeNew'); assert.deepEqual(await p.run(`[!!slots[0],prompt.value,studio.home()]`), [false, 'make it blue', true], 'the switch makes it a new picture'); assert.equal(await p.run(text('#undoLabel')), '回去改這張'); await p.click('#undoArchive'); assert.deepEqual(await p.run(meant), [true, true, true, 'make it blue'], 'and back');
    await p.click('#submit'); await p.until(finished(7)); assert.equal(await p.run('data.jobs[0].options.previous'), third);
    // The right half of the bar is a new picture, wherever one is.
    await p.click('#newPicture'); assert.deepEqual(await p.run(`[!!slots[0],studio.home(),document.activeElement.id]`), [false, true, 'prompt']); await make('a yellow bus');
    // On a phone a group is spread out sideways, and the pictures scroll below the bar.
    await p.phone(390, 844); await pictures(); await p.until(shown('#reel .tile-slot.stacked .tile'), 'the picture and its change are one tile');
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    await p.run(`document.querySelector('#reel .tile-slot.stacked .tile').scrollIntoView({block:'center'})`); await sleep(150); const a = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('#reel .tile-slot.stacked .tile').getBoundingClientRect())`), to = a[0] > 195 ? -1 : 1;
    await touch('touchStart', a); for (const d of [15, 30, 45, 60]) await touch('touchMove', [a[0] + to * d, a[1]]); await touch('touchEnd'); await p.until(shown('#fan'), 'it is spread out'); await look('spread'); await p.key('Escape', 27); assert.equal(await p.run(shown('#fan')), false);
    await p.phone(360, 520); await p.run(`document.querySelector('#desktop').scrollTop=1e5`); await p.until(shown('#reelAll'), 'further down one can search'); await tidy('further down'); await p.click('#reelAll'); assert.deepEqual(await p.run(`[${shown('#history')},document.activeElement.id]`), [true, 'historyClose'], 'without the keyboard'); await p.click('#historyClose'); await p.touch(false); await p.size(1366, 768);
    // A folder is a sign with its name. What lies in it is on the wall no more.
    const gone = await p.run('data.jobs[3].id'); await post('folders', {name: '旅行', ids: [gone]}); await p.until(shown('#folderRow button:nth-child(2)'), 'the row of folders');
    assert.deepEqual(await p.run(`[${text('#folderRow')},document.querySelectorAll('#folderRow img').length,document.querySelectorAll('#reel .tile[data-id="${gone}"],#reel img[src*="${gone}"]').length]`), ['圖庫旅行', 0, 0]); await tidy('a folder'); await look('folder'); await phones('a folder on the wall');
    await p.click('#folderRow button:nth-child(2)'); await p.until(`document.querySelectorAll('#jobs .job').length===1`, 'the folder opens'); await p.click('#historyClose');
    // Of a series one stays, and the others can come back.
    await p.click('#newPicture'); await p.click('#setOpen'); await p.run(`{const x=document.querySelector('#candidateCount');x.value='3';x.dispatchEvent(new Event('input',{bubbles:true}));x.dispatchEvent(new Event('change',{bubbles:true}));}`); await make('three birds', 3); await tidy('a series');
    const count = await p.run('data.trash_count'); await p.click('#canvasSet button:nth-child(2)'); await p.click('text=只留這張'); await p.until(`data.trash_count===${count + 2}`, 'the others go to the trash'); await p.click('#undoArchive'); await p.until(`data.trash_count===${count}`, 'and come back');
  },
};
