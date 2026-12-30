// {"trash": 230}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {HOME, shown, text, p, person, tidy, phones, browser} from '../kit.mjs';

export default {
  // Long lists and many folders: older pages, a search behind them, and what another page moves far down.
  async shelves() {
    const shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, name + '.png')); };
    const id = n => n.toString(16).padStart(32, '0'), run = (from, to) => Array.from({length: to - from + 1}, (_, n) => id(from + n)), listed = `[...document.querySelectorAll('#jobs .job')].map(j=>parseInt(j.id.slice(4),16)).join()`, down = (from, to) => Array.from({length: from - to + 1}, (_, n) => from - n).join();
    const q = person(await browser.page(1366, 768)); await q.go(HOME); await p.send('Page.bringToFront'); // The other page, which moves things meanwhile.
    const post = (what, body) => q.run(`fetch('/api/${what}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}).then(async r=>{if(!r.ok)throw Error('${what} '+r.status+' '+await r.text());return r.json();})`);
    const more = async () => { for (let i = 0; i < 40 && await p.run(shown('#more')); i++) { await p.run(`document.querySelector('#more').click()`); await p.until('!olderBusy'); } }; // A message may lie over the button.
    await post('archive', {ids: run(1, 230), archive: false});
    const old = (await post('folders', {name: '很久以前', ids: run(1, 200)})).id; await p.click('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length>0`); await more(); assert.equal(await p.run(listed), down(230, 201), 'thirty are left'); assert.equal(await p.run(shown('#more')), false);
    await p.click(`.places [data-place="${old}"]`); await p.until(`document.querySelectorAll('#jobs .job').length>0`); await more(); assert.equal(await p.run(listed), down(200, 1), 'every row of the folder, in order');
    // Far below the first page, where the usual look at the server says nothing about it.
    await post('folders/move', {ids: [id(3), id(7)], to: null}); await p.until(`document.querySelectorAll('#jobs .job').length===198`, 'two have left the folder'); assert.equal(await p.run(listed), down(200, 1).replace(',7,', ',').replace(',3,', ','));
    await p.click('#gallery'); await more(); assert.equal(await p.run(listed), down(230, 201) + ',7,3', 'and are among the others'); await post('folders/move', {ids: [id(3)], to: old}); await p.until(`${listed}==='${down(230, 201)},7'`, 'one goes back');
    // The page is loaded anew, so it knows only the first rows, and the newest hundred that lie in folders. The search asks the server.
    await p.go(HOME); await p.click('#historyToggle'); await p.type('#search', 'deleted 100'); await p.until(`${listed}==='100'`, 'found far down in a folder'); assert.equal(await p.run(text('#jobs .job-place')), '很久以前');
    await p.type('#search', 'deleted 1'); await p.until(`performance.getEntriesByType('resource').some(e=>e.name.endsWith('folder=any&q=deleted+1'))`, 'the folders are searched as well'); await sleep(100); await more(); assert.equal(await p.run(listed), [...Array(230).keys()].map(n => 230 - n).filter(n => `${n}`.includes('1')).join(), 'every page of the search, once'); await p.type('#search', ''); await p.key('Backspace', 8); await p.run(`document.querySelector('#search').dispatchEvent(new Event('input'))`);
    // Many folders with long names.
    for (const name of ['一個很長很長的資料夾名稱，用來看看版面會不會壞掉', 'A rather long name for a folder of pictures', '貓', '客戶甲', '客戶乙', '練習', '海報草稿', '桌布', '人物', '風景', '建築', '靜物']) await post('folders', {name});
    await p.until('data.folders.length===13'); await tidy('many folders'); await phones('many folders'); await shot('many');
    await p.click('#foldersOpen'); await p.until(`document.querySelector('#folderDialog').open`); await tidy('all of them'); await shot('many-window'); await phones('all of them'); await p.key('Escape', 27);
    // The end of a large folder.
    await p.click(`.places [data-place="${old}"]`); await p.click('#folderEdit'); await p.click('#folderErase'); await p.until(`data.folders.length===12&&!data.jobs.some(j=>j.folder)`); await more(); assert.equal(await p.run(listed), down(230, 1), 'all are back, and none twice');
    await p.click('#undoArchive'); await p.until(`document.querySelector('.places [aria-pressed=true]').dataset.place==='${old}'`); await more(); assert.equal(await p.run(listed), down(200, 1).replace(',7,', ','), 'all but the one that was elsewhere');
  },
};
