import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {control, shown, text, finished, p, tidy, phones, pictures, send, make} from '../kit.mjs';

export default {
  // Pictures that come from one another are one place. The newest ones spread out beside it, and all of them open in one sheet.
  async groups() {
    const open = shown('#fan'), gone = `document.querySelector('#fan').hidden`, cells = `[...document.querySelectorAll('#fan button')].map(b=>b.querySelector('.fan-number')?.textContent??b.textContent)`;
    const at = `data.jobs.findIndex(j=>j.id===studio.current())`, slot = '#reel .tile-slot.stacked', newest = ['7', '6', '5', '4', '3', '全部 7 張', '刪整組'], sheet = n => `document.querySelectorAll('.batch-dialog[open] .batch-card').length===${n}`;
    const focus = `document.activeElement.className`, cell = n => `#fan button:nth-child(${n})`, away = () => p.hover('#moreOpen'), deed = what => `.batch-actions [data-batch-focus=${what}]`;
    for (const words of ['a stone bridge', 'a red fox']) await make(words);
    await p.click('#canvasEdit'); for (const words of ['a blue scarf', 'at night', 'in the snow', 'in a forest', 'green eyes', 'a darker sky']) await make(words);
    const places = `[...document.querySelectorAll('#reel .tile-slot')].map(s=>[s.classList.contains('stacked'),s.querySelector('.tile-count')?.checkVisibility()?s.querySelector('.tile-count').textContent:'',s.querySelector('.tile').getAttribute('aria-current')])`;
    assert.deepEqual(await p.run(places), [[true, '7', 'true'], [false, '', null]], 'seven pictures in one place, and one that stands alone');
    assert.equal(await p.run(text('#canvasVersions')), '這組 7 張');
    // The mouse rests on it. The fan stays while the mouse is on it, and goes when the mouse leaves.
    await away(); await p.hover(slot + ' .tile'); await p.until(open, 'a mouse that waits'); assert.deepEqual(await p.run(cells), newest);
    assert.equal(await p.run(`document.querySelector('#fan [aria-current]').querySelector('.fan-number').textContent`), '7', 'the one on the canvas is marked'); await tidy('spread out beside the strip');
    await p.hover(cell(3)); await sleep(400); assert.equal(await p.run(`[${open},${text('.fan-words')}].join()`), 'true,in a forest', 'and it says what was asked for'); await away(); await p.until(gone, 'it goes with the mouse');
    await p.hover('#reel .tile-slot:not(.stacked) .tile'); await sleep(500); assert.equal(await p.run(gone), true, 'one picture has nothing to spread out');
    // The number keeps it open until it is pressed again.
    await p.click(slot + ' .tile-count'); assert.equal(await p.run(open), true); await away(); await sleep(400); assert.equal(await p.run(open), true, 'pressed, it stays'); await p.click(slot + ' .tile-count'); assert.equal(await p.run(gone), true);
    await p.click(slot + ' .tile-count'); await p.click(cell(3)); assert.deepEqual(await p.run(`[${at},${gone}]`), [2, true], 'the third newest is on the canvas'); assert.deepEqual((await p.run(places))[0], [true, '7', 'true'], 'its place is still the one that is marked');
    // The click that shows the cover is no wish for the others.
    await away(); await p.click(slot + ' .tile'); assert.equal(await p.run(at), 0); await sleep(600); assert.equal(await p.run(gone), true);
    // The keyboard.
    await p.run(`document.querySelector('${slot} .tile').focus()`); await p.key('ArrowUp', 38); assert.deepEqual(await p.run(`[${open},${focus}]`), [true, 'fan-pic']);
    await p.key('ArrowRight', 39); await p.key('ArrowDown', 40); assert.equal(await p.run(`document.activeElement.querySelector('.fan-number').textContent`), '3'); await p.key('Escape', 27); assert.deepEqual(await p.run(`[${gone},document.activeElement===document.querySelector('${slot} .tile')]`), [true, true], 'back to where it came from');
    await p.key('ArrowUp', 38); await p.key('End', 35); assert.match(await p.run(focus), /fan-(all|drop)/); await p.key('Home', 36); await p.key('ArrowRight', 39); await p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'}); await p.until(`${at}===1&&${gone}`, 'Enter shows it');
    // The library: one card for all of them. What the search finds is there by itself.
    const cards = `[...document.querySelectorAll('#jobs .job')].map(j=>[j.classList.contains('stacked'),j.querySelector('.job-family').checkVisibility()?j.querySelector('.job-family').textContent:''])`;
    await p.click('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length===2`); assert.deepEqual(await p.run(cards), [[true, '7'], [false, '']]); await tidy('a group in the library');
    await p.type('#search', 'scarf'); await p.until(`document.querySelectorAll('#jobs .job').length===1`); assert.deepEqual(await p.run(`[${cards},document.querySelector('#jobs .job').textContent.includes('a blue scarf')]`), [[[false, '7']], true], 'a picture deep in the group is found');
    await p.click('#jobs .job-family'); assert.deepEqual(await p.run(cells), newest, 'and its group is one press away'); await tidy('spread out in the library'); await p.press(700, 700); assert.deepEqual(await p.run(`[${gone},${shown('#history')}]`), [true, true], 'a click beside it puts only that away');
    await p.run(`document.querySelector('#search').value='';document.querySelector('#search').dispatchEvent(new Event('input'))`); await p.until(`document.querySelectorAll('#jobs .job').length===2`);
    await p.click('#jobs .job-family'); await p.key('Escape', 27); assert.deepEqual(await p.run(`[${gone},${shown('#history')},${focus}.includes('job-family')]`), [true, true, true]);
    await p.click('#jobs .job-family'); await p.click('.fan-all'); await p.until(sheet(7), 'all of them');
    // What can be done with the whole group.
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.batch-actions button')].map(b=>b.textContent)`), ['全選', '對照頭尾', '整組收藏', '整組下載', '整組移到資料夾', '整組移到垃圾桶']); await tidy('the whole group'); await phones('the whole group');
    await p.click(deed('compare')); await p.until(`document.querySelector('#compareDialog').open&&!document.querySelector('#compareBefore').hidden&&!document.querySelector('#compareAfter').hidden`); assert.match(await p.run(text('#compareLeft')), /^版本 1 /); assert.match(await p.run(text('#compareRight')), /^版本 7 /); await p.click('#compareDialog .image-preview-close'); await p.until(`!document.querySelector('#compareDialog').open`);
    await p.click(deed('star')); await p.until(`data.jobs.filter(j=>j.starred).length===7`, 'all are favourites'); await p.until(`${text('.batch-line p')}==='這組都是收藏，移到垃圾桶之前會先問你。'`);
    await p.click(deed('trash')); await p.until(`document.querySelector('#archiveDialog').open`, 'favourites are never thrown away without a question'); await p.key('Escape', 27); await p.until(`!document.querySelector('#archiveDialog').open`); assert.equal(await p.run('data.jobs.length'), 8);
    assert.equal(await p.run(text(deed('star'))), '取消整組收藏'); await p.click(deed('star')); await p.until(`!data.jobs.some(j=>j.starred)`);
    await p.run(`(()=>{window.took=[];HTMLAnchorElement.prototype.click=function(){took.push(this.download)}})()`); await p.click(deed('download')); await p.until('took.length===7', 'seven files, one after the other'); assert.equal(await p.run('new Set(took).size'), 7);
    await p.click(deed('trash')); await p.until(`data.jobs.length===1&&!document.querySelector('.batch-dialog').open`, 'the whole group is in the trash'); await p.click('#undoArchive'); await p.until('data.jobs.length===8', 'and comes back');
    await p.click('#jobs .stacked .preview'); await p.until(sheet(7), 'the picture of a group opens the group'); await p.click('.batch-close'); await p.click('#historyClose');
    // A new picture of the group while it is drawn: the place stays the group's, and says how far it is.
    await p.click(slot + ' .tile'); await p.until(`previous.id===data.jobs[0].id`); await control({steps_delay: .12}); await send('with a hat'); await p.until(`/%$/.test(${text(slot + ' .tile.running.over span')})`, 'the place says how far it is');
    assert.deepEqual(await p.run(`[document.querySelectorAll('#reel .tile-slot').length,document.querySelector('${slot} .tile-count').textContent,!!document.querySelector('${slot} .tile img')]`), [2, '8', true]); await p.click(slot + ' .tile-count'); assert.match((await p.run(cells))[0], /%$|…/); await tidy('one of them is drawn');
    await control({steps_delay: .01}); await p.until(finished(9)); await p.until(`${cells}[0]==='8'`, 'and it is there when it is finished'); await p.key('Escape', 27);
    // Only the newest two of the group are in the list so far, as when it is older than the page. One that stands alone came after it.
    await p.click('#newPicture'); await make('a red kite');
    await p.send('Page.addScriptToEvaluateOnNewDocument', {source: `(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const a=await real(u,...r);if(u!=='/api/jobs'||r[0]?.method||a.status!==200)return a;const x=await a.json();return Response.json({...x,jobs:x.jobs.slice(0,3),recent:3,has_more:true},{headers:a.headers});};})()`});
    await pictures(); assert.equal(await p.run('data.jobs.length'), 3); assert.deepEqual((await p.run(places))[1].slice(0, 2), [true, '8'], 'the number counts those that are not loaded');
    await p.click(slot + ' .tile-count'); await p.until(`${cells}.join()==='8,7,6,5,4,全部 8 張,刪整組'`, 'the rest is fetched').catch(async e => { throw new Error(e.message + ', but it is ' + JSON.stringify(await p.run(cells))); }); await p.key('Escape', 27);
    await pictures(); assert.equal(await p.run('data.jobs.length'), 3); await p.hover(slot + ' .tile'); await p.click(slot + ' .tile-drop'); await p.until(`!data.families||!Object.keys(data.families).length`, 'all eight go, also those that were not in the list'); assert.match(await p.run(text('#toastText')), /8/); await p.click('#undoArchive'); await p.until(`Object.values(data.families).join()==='8'`, 'and all come back');
  },
};
