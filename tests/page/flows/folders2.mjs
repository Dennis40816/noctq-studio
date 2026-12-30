import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {HOME, shown, text, p, person, tidy, phones, weights, pictures, make, browser} from '../kit.mjs';

export default {
  // Folders of one's own: a picture that is put into one leaves the finished ones, the strip and the row of swipes, and is found in its folder.
  async folders2() {
    const shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, name + '.png')); };
    const names = `[...document.querySelectorAll('#jobs .job')].map(j=>data.jobs.concat(data.trash??[]).find(x=>'job-'+x.id===j.id)?.prompt.split('，')[0])`, tiles = `[...document.querySelectorAll('#reel .tile-slot')].map(s=>data.jobs.find(j=>j.id===s.querySelector('.tile').dataset.job)?.prompt.split('，')[0])`;
    const note = text('#toastText'), shelf = `[...document.querySelectorAll('.places .place')].map(b=>b.querySelector('.folder-name').textContent+' '+b.querySelector('.folder-count').textContent)`, open = `document.querySelector('#folderDialog').open`, windowed = `[...document.querySelectorAll('.folder-grid .folder-tile')].map(b=>b.querySelector('.folder-name').textContent+' '+b.querySelector('.folder-count').textContent)`;
    const says = (what, wanted, why) => p.until(`JSON.stringify(${what})===${JSON.stringify(JSON.stringify(wanted))}`, why ?? JSON.stringify(wanted)).catch(async e => { throw new Error(e.message + ', but it is ' + JSON.stringify(await p.run(what))); });
    const on = words => p.until(`data.jobs.find(j=>j.id===studio.current())?.prompt.split('，')[0]===${JSON.stringify(words)}`, words + ' is on the canvas');
    const at = name => p.run(`data.folders.find(f=>f.name===${JSON.stringify(name)}).id`), go = async name => { await p.click(`.places [data-place="${name ? await at(name) : ''}"]`); }, tile = async name => p.click(`#folderDialog [data-place="${name ? await at(name) : ''}"]`);
    const chips = `[...document.querySelectorAll('#folderDeed .row button')].map(b=>b.textContent)`, chip = n => `#folderDeed .row button:nth-child(${n})`, enter = () => p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'}), menu = async () => { await p.click('#intoMenu summary'); await p.until(shown('#folderDeed')); };
    for (const words of ['a green teapot', 'a yellow lighthouse', 'a blue bicycle']) await make(words);
    // The first folder: the menu, its name, Enter. The picture is in it, and the one beside it comes.
    await menu(); assert.deepEqual(await p.run(chips), ['新增資料夾']); await tidy('the menu without a folder'); await shot('canvas-menu-none');
    await p.click(chip(1)); await p.until(open); assert.equal(await p.run(`document.activeElement.id`), 'folderName', 'its name can be written at once'); await tidy('no folder yet'); await shot('window-none');
    await p.type('#folderName', '風景'); await enter(); await says(tiles, ['a yellow lighthouse', 'a green teapot'], 'it leaves the strip'); await on('a yellow lighthouse');
    assert.equal(await p.run(note), '已放進新的「風景」'); await tidy('moved'); await shot('moved');
    await p.click('#undoArchive'); await says(tiles, ['a blue bicycle', 'a yellow lighthouse', 'a green teapot'], 'back in the strip'); await says('data.folders.length', 0, 'and the folder that was made for it is gone');
    // Again, and from then on it takes two presses.
    await p.click('#reel .tile'); await on('a blue bicycle'); await menu(); await p.click(chip(1)); await p.type('#folderName', '風景'); await enter(); await says(tiles, ['a yellow lighthouse', 'a green teapot']);
    await menu(); assert.deepEqual(await p.run(chips), ['風景', '其他…']); await tidy('the menu with a folder'); await shot('canvas-menu'); await p.click(chip(1)); await says(tiles, ['a green teapot'], 'two presses'); assert.equal(await p.run(note), '已移到「風景」');
    await p.click('#undoArchive'); await says(tiles, ['a yellow lighthouse', 'a green teapot']);
    // The library shows where one is, and what is there.
    await p.click('#historyToggle'); await says(shelf, ['成品 2', '風景 1']); await says(names, ['a yellow lighthouse', 'a green teapot']); await tidy('the library with a folder'); await weights('the library with a folder'); await shot('library');
    await go('風景'); await says(names, ['a blue bicycle']); await tidy('a folder'); await shot('folder');
    // From the folder: the large picture, its settings, a favourite, and a new picture made of it, which is a new work.
    await p.click('#jobs .job .preview'); await on('a blue bicycle'); assert.equal(await p.run(text('#canvasFolder')), '風景'); assert.deepEqual(await p.run(tiles), ['a yellow lighthouse', 'a green teapot'], 'it is not in the strip, also while it is looked at'); await tidy('a picture of a folder'); await shot('canvas-in-folder');
    await p.click('#canvasStar'); await p.until(`data.jobs.find(j=>/bicycle/.test(j.prompt)).starred`);
    await p.click('#canvasEdit'); await make('with a basket'); await says(tiles, ['with a basket', 'a yellow lighthouse', 'a green teapot'], 'the new one is among the finished ones'); assert.equal(await p.run(text('#canvasVersions')), '這組 2 張', 'and still belongs to the first');
    // The window of the group shows both places.
    await p.click('#canvasVersions'); await p.until(`!!document.querySelector('.batch-dialog[open]')`); await says(`[...document.querySelectorAll('.batch-places button')].map(b=>b.textContent+b.getAttribute('aria-pressed'))`, ['成品 1true', '風景 1false']); await tidy('a group in two places'); await phones('a group in two places'); await shot('group-places');
    await p.click('.batch-places button:nth-child(2)'); await says(`[...document.querySelectorAll('.batch-places button')].map(b=>b.getAttribute('aria-pressed'))`, ['false', 'true']); await p.click('.batch-close');
    // The whole group, or only this one. The first folder in the menu is the one that got something last.
    await p.click('#reel .tile'); await on('with a basket'); for (const words of ['at night', 'in the snow']) await make(words); await says(tiles, ['in the snow', 'a yellow lighthouse', 'a green teapot']);
    const scope = `[...document.querySelectorAll('#folderDeed .switch button')].map(b=>b.textContent+b.getAttribute('aria-pressed'))`;
    await menu(); assert.deepEqual(await p.run(scope), ['只移這張true', '整組 3 張false'], 'three of the four are here'); await p.click('#folderDeed .switch button:nth-child(2)'); assert.deepEqual(await p.run(scope), ['只移這張false', '整組 3 張true']); await tidy('the menu of a group'); await shot('canvas-menu-group');
    await p.click(chip(2)); await p.until(open); assert.deepEqual(await p.run(`[...document.querySelectorAll('#folderDialog .folder-scope button')].map(b=>b.textContent+b.getAttribute('aria-pressed'))`), ['只移這張false', '整組 3 張true'], 'the window goes on with it');
    assert.deepEqual(await p.run(windowed), ['風景 1']); await tidy('the window with the folders'); await phones('the window with the folders'); await shot('window');
    await p.type('#folderName', '  夜  景 '); await p.click('#folderNew button'); await says(tiles, ['a yellow lighthouse', 'a green teapot'], 'three pictures leave together'); assert.equal(await p.run(note), '已放進新的「夜 景」，3 張'); await says(`data.folders.map(f=>f.name+f.count)`, ['夜 景3', '風景1']);
    await p.click('#undoArchive'); await says(tiles, ['in the snow', 'a yellow lighthouse', 'a green teapot'], 'and come back together'); await says(`data.folders.map(f=>f.name)`, ['風景']);
    // The library: a card has its own way in, and a card of a group takes the group.
    await p.click('#newPicture'); await p.click('#historyToggle'); await says(names, ['a blue bicycle'], 'the library opens where it was left'); await go(''); await says(names, ['in the snow', 'a yellow lighthouse', 'a green teapot']); await p.hover('#jobs .job'); await p.click('#jobs .job .into-folder'); await p.until(open); assert.equal(await p.run(`document.querySelector('.folder-scope [aria-pressed=true]').textContent`), '整組 3 張');
    await p.key('Escape', 27); await p.until(`!${open}`); assert.equal(await p.run(shown('#history')), true, 'the way back closes only the window');
    await p.hover('#jobs .job:nth-child(2)'); await p.click('#jobs .job:nth-child(2) .into-folder'); await p.until(open); assert.equal(await p.run(shown('.folder-scope')), false, 'one picture has nothing to choose'); await tile('風景'); await says(names, ['in the snow', 'a green teapot']); await says(shelf, ['成品 4', '風景 2']);
    // Several at once, into a folder that is made for them.
    await p.click('#manage'); await says(names, ['in the snow', 'at night', 'with a basket', 'a green teapot'], 'every picture can be chosen'); await p.click('#jobs .job .preview'); await p.click('#selectVisible'); await tidy('several are chosen'); await phones('several are chosen'); await shot('several'); await p.click('#bulkFolder'); await p.until(open); await p.type('#folderName', '挑過的'); await enter(); await says(names, []); await says(shelf, ['成品 0', '挑過的 4', '風景 2']);
    assert.equal(await p.run(text('#jobs .empty')), '圖都收進資料夾了。新畫的圖會出現在這裡。'); await tidy('nothing left'); await shot('library-empty'); assert.equal(await p.run(`document.querySelectorAll('#homeRow img').length`), 0);
    // A search among the finished ones finds what lies in a folder, and says where.
    const found = `[...document.querySelectorAll('#jobs .job')].map(j=>(j.querySelector('.job-place')?.textContent??'')+': '+data.jobs.find(x=>'job-'+x.id===j.id)?.prompt.split('，')[0])`;
    await p.type('#search', 'a'); await p.until(`document.querySelectorAll('#jobs .job').length>3`); await p.type('#search', 'lighthouse'); await says(found, ['風景: a yellow lighthouse']); await tidy('found in a folder'); await phones('found in a folder'); await shot('search');
    await p.click('.job-place'); await says(names, ['a blue bicycle', 'a yellow lighthouse'], 'one press opens the folder'); assert.equal(await p.run(`document.querySelector('#search').value`), '');
    // Its name, and its end. No picture goes with it.
    await p.click('#folderEdit'); await p.until(open); assert.equal(await p.run(`document.querySelector('#folderNewName').value`), '風景'); await tidy('the name of a folder'); await phones('the name of a folder'); await shot('edit'); await p.type('#folderNewName', '山與海'); await enter(); await says(shelf, ['成品 0', '挑過的 4', '山與海 2']); assert.equal(await p.run(note), '已改名為「山與海」');
    await p.click('#folderEdit'); await p.until(open); await p.click('#folderErase'); await says(shelf, ['成品 2', '挑過的 4']); assert.equal(await p.run(note), '已刪除「山與海」，2 張回到「成品」'); await says(names, ['a blue bicycle', 'a yellow lighthouse']); await tidy('a folder is deleted');
    await p.click('#undoArchive'); await says(shelf, ['成品 0', '挑過的 4', '山與海 2'], 'the folder is back with its pictures'); await says(names, ['a blue bicycle', 'a yellow lighthouse']);
    // Into the trash from a folder, and back into it.
    await p.hover('#jobs .job'); await p.click('#jobs .job .archive-row'); await says(names, ['a yellow lighthouse']); await p.click('#undoArchive'); await says(names, ['a blue bicycle', 'a yellow lighthouse'], 'back in its folder'); assert.equal(await p.run(`data.jobs.filter(j=>!j.folder).length`), 0);
    // An empty folder says how pictures get there.
    await p.click('#foldersOpen'); await p.until(open); await tidy('all folders'); await shot('window-look'); await p.type('#folderName', '空的'); await enter(); await says(`document.querySelector('.places [aria-pressed=true] .folder-name').textContent`, '空的'); assert.match(await p.run(text('#jobs .empty')), /^這裡還沒有圖。看圖時按下面的資料夾圖示/); await tidy('an empty folder'); await phones('an empty folder'); await shot('folder-empty');
    // A second page sees the same, and what is moved there is moved here.
    const q = person(await browser.page(1366, 768)); await q.go(HOME); await q.click('#historyToggle'); await q.until(`JSON.stringify(${shelf})===${JSON.stringify(JSON.stringify(['成品 0', '空的 0', '挑過的 4', '山與海 2']))}`, 'the same folders there'); const mine = await at('挑過的'); await p.send('Page.bringToFront');
    await go('挑過的'); await says(names, ['in the snow', 'a green teapot']);
    await q.send('Page.bringToFront'); await q.click(`.places [data-place="${mine}"]`); await q.until(`document.querySelectorAll('#jobs .job').length===2`); await q.hover('#jobs .job:nth-child(2)'); await q.click('#jobs .job:nth-child(2) .into-folder'); await q.click(`#folderDialog [data-place=""]`); await q.until(`document.querySelectorAll('#jobs .job').length===1`);
    await p.send('Page.bringToFront'); await says(names, ['in the snow'], 'this page follows'); await says(shelf, ['成品 1', '空的 0', '挑過的 3', '山與海 2']); assert.deepEqual(q.problems, []);
    await q.send('Page.bringToFront'); await q.click('#folderEdit'); await q.click('#folderErase'); await q.until(`document.querySelectorAll('.places .place').length===3`); await p.send('Page.bringToFront'); await says(shelf, ['成品 4', '空的 0', '山與海 2'], 'the open folder is deleted over there'); await says(names, ['in the snow', 'a green teapot']);
    // The picture to be changed next may lie in a folder. It is still there after the page is loaded again.
    await go('山與海'); await p.click('#jobs .job .preview'); await on('a blue bicycle'); await p.click('#canvasEdit'); await p.until(`previous&&/bicycle/.test(previous.prompt??data.jobs.find(j=>j.id===previous.id)?.prompt)`); await sleep(400); await p.go(HOME); await p.until(`/bicycle/.test(data.jobs.find(j=>j.id===studio.box('change').previous?.id)?.prompt??'')`, 'it is still the one to change');
    // With a finger: one button names the place that is open, and leads to all of them.
    await p.run('clearRefs(true);save()'); await p.click('#homeAll'); await p.until(shown('#canvasPhoto')); await phones('the canvas'); await p.phone(390, 844); await pictures(); await menu(); await phones('the menu'); await p.phone(390, 844); await p.run(`document.querySelector('#intoMenu').open=false`); await p.click('#historyToggle'); await p.until(shown('#history')); assert.equal(await p.run(`[...document.querySelectorAll('.places .place')].filter(b=>b.checkVisibility()).length`), 1); await phones('the library'); await p.phone(390, 844);
    await p.click('#gallery'); await p.until(open); assert.deepEqual(await p.run(windowed), ['成品 4', '空的 0', '山與海 2']); await phones('all folders'); await p.phone(390, 844); await tile('山與海'); await says(names, ['a blue bicycle', 'a yellow lighthouse']); await phones('a folder'); await p.phone(390, 844);
    // The large picture has it as well: two presses, and the next one of the folder comes.
    await p.click('#jobs .job .preview'); await p.until(`document.querySelector('#imagePreview').open`); await phones('a large picture of a folder'); for (const [w, h] of [[360, 640], [640, 360]]) { await p.phone(w, h); await sleep(100); assert.ok(await p.run(`(r=>r.right<=${w}&&r.bottom<=${h})(document.querySelector('#previewDrop').getBoundingClientRect())`), 'six buttons on ' + w); await shot('large-' + w); } await p.phone(390, 844); assert.match(await p.run(text('#imagePreviewSize')), /1 \/ 2$/); await p.click('#previewFolder'); await p.until(open); await phones('where it goes'); await p.phone(390, 844); await tile(''); await p.until(`/lighthouse/.test(previewJob.prompt)&&document.querySelector('#imagePreview').open`, 'the next one'); await p.key('Escape', 27); await says(names, ['a yellow lighthouse']);
    await p.key('Escape', 27); await p.until(`!document.querySelector('#folderEdit').checkVisibility()||!${shown('#history')}`); await p.touch(false); await p.size(1366, 768);
  },
};
