import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {OVERLAPS} from '../phones.mjs';
import {folder, control, shown, text, p, isle, tidy, send} from '../kit.mjs';

export default {
  // The pictures of one press while they are drawn: at most four cells, each with its number, whole and as large as they can be. The same on the canvas, on the page of the island and among all pictures.
  // This one has the wide pictures, and four2 the upright ones with the wall, the failures and the changes of a photo.
  async four(second = false) {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(120); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `four-${name}.png`)); } };
    const at = async ([w, h]) => { if (w > 900) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(150); };
    const cells = box => p.run(`[...document.querySelectorAll('${box} .cell')].map(c=>{const r=c.getBoundingClientRect(),i=c.querySelector('img:not([hidden])');return {n:c.querySelector('.cell-number').textContent,kind:c.className.slice(5),x:r.x,y:r.y,w:r.width,h:r.height,said:c.innerText.replace(/\\s+/g,' '),src:i?new URL(i.src).pathname:'',cut:!!i?.naturalWidth&&getComputedStyle(i).objectFit!=='contain'&&Math.abs(i.naturalWidth/i.naturalHeight/(r.width/r.height)-1)>.05||r.bottom>c.parentElement.parentElement.getBoundingClientRect().bottom+1};})`);
    const more = box => p.run(`(b=>b?.checkVisibility()?b.getAttribute('aria-label').match(/\\d+/)[0]:'')(document.querySelector('${box} .four-more'))`);
    const kinds = async (box, want, rest, where) => { const all = await cells(box); assert.deepEqual([all.map(c => c.n + ' ' + c.kind), await more(box === '#canvasSet' ? '#canvasSurface' : '#islePic')], [want, rest], where); return all; };
    // All of one size and in the shape of the picture, on the screen, and none on another one.
    const lies = (all, ratio, where, [w, h]) => {
      for (const c of all) { assert.ok(Math.abs(c.w / c.h / ratio - 1) < .06 && c.w === all[0].w && c.h === all[0].h, `${where}: cell ${c.n} is ${c.w}x${c.h}`); assert.ok(c.x >= -1 && c.y >= 0 && c.x + c.w <= w + 1 && c.y + c.h <= h, `${where}: cell ${c.n} leaves the screen`); assert.equal(c.cut, false, where + ': whole'); }
      for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1, `${where}: ${a.n} and ${b.n} apart`);
    };
    const begin = async (count, aspect, words) => { await control({mode: 'ok', steps_delay: .02, shaped: true}); if (!await p.run('studio.home()')) await p.click('#newPicture'); await p.pick('#aspect', aspect); await p.run(`quantity.value='${count}';quantity.oninput()`); await send(words); };
    const until = async n => { await p.until(`data.batch?.ids.length===${n}&&data.jobs.find(j=>j.id===data.active)?.step>8`, 'number ' + n, 60000); await control({steps_delay: 4}); await p.until(`!!document.querySelector('.drawing img:not([hidden])')`, 'its step picture'); await p.run('hideToast()'); };
    const done = async () => { await control({mode: 'ok', steps_delay: .004}); await p.until(`!data.active&&!data.batch&&!isBusy()`, 'the series is done', 60000); };
    const PLACES = [[390, 844], [412, 760], [844, 390], [1440, 900]], word = `document.documentElement.style.setProperty('text-size-adjust','130%')`, plain = `document.documentElement.style.removeProperty('text-size-adjust')`;
    await p.run(`{window.loads=[];new PerformanceObserver(l=>loads.push(...l.getEntries().map(e=>[new URL(e.name).pathname+new URL(e.name).search,e.transferSize]))).observe({type:'resource'});}`);
    const [aspect, ratio, name] = second ? ['9:16', 9 / 16, 'upright'] : ['16:9', 16 / 9, 'wide'];
    for (const count of [2, 3, 4, 6]) {
      await at([390, 844]); await begin(count, aspect, `${count} ${name} kites`); await until(2);
      const want = ['1 ready', '2 drawing', '3 waits', '4 waits'].slice(0, count), rest = count > 4 ? String(count - 4) : '';
      for (const size of PLACES) {
        const where = `${count} ${name} at ${size.join('x')}`; await at(size); const all = await kinds('#canvasSet', want, rest, where); lies(all, ratio, where, size);
        assert.match(all[1].src, /^\/api\/preview\//, 'the one that is drawn grows'); assert.match(all[0].src, /^\/api\/thumb\//, 'the finished one is there, and small'); await tidy(where); await look(`${name}-${count}-${size[0]}`);
        // Text at 130 %: the cells stay, and every word has its room.
        if (size[0] < 500) { await p.run(word); await sleep(120); assert.deepEqual(await p.run(OVERLAPS), [], where + ' with large letters'); assert.deepEqual((await cells('#canvasSet')).map(c => [c.w, c.h]), all.map(c => [c.w, c.h]), where + ' with large letters'); if (count > 3) await look(`${name}-${count}-${size[0]}-large-text`); await p.run(plain); await sleep(80); }
        if (count === 4 || count === 6 || size[0] === 390) {
          await isle.open(); const on = await kinds('#islePic', want, rest, where + ', on the island'); lies(on, ratio, where + ', on the island', size); await tidy(where + ', on the island'); await look(`${name}-${count}-${size[0]}-island`);
          if (size[0] === 390) assert.deepEqual(await p.run(OVERLAPS), [], where + ', on the island'); await isle.shut();
        }
      }
      if (count === 6) {
        // The first three stay, and the fourth cell goes along with the work.
        await at([390, 844]); const was = await cells('#canvasSet'); await control({steps_delay: .02}); await until(5); const now = await kinds('#canvasSet', ['1 ready', '2 ready', '3 ready', '5 drawing'], '2', 'the fifth one'); assert.deepEqual(now.map(c => [c.x, c.y, c.w, c.h]), was.map(c => [c.x, c.y, c.w, c.h]), 'nothing moved'); await tidy('the fifth one'); await look(`${name}-6-later`);
        // The smallest phone: the cells of the island have room for the number, and it does not touch the button.
        await at([320, 568]); await isle.open(); lies(await cells('#islePic'), ratio, 'the island at 320', [320, 568]); await look(`${name}-6-320-island`);
        assert.deepEqual(await p.run(`(b=>[...document.querySelectorAll('#islePic .cell-number')].filter(n=>{const r=n.getBoundingClientRect();return r.right>b.left&&r.left<b.right&&r.bottom>b.top&&r.top<b.bottom;}).map(n=>n.textContent))(document.querySelector('#islePic .four-more').getBoundingClientRect())`), [], 'the number is free'); await isle.shut(); await at([390, 844]);
      }
      if (count === 4 && name === 'wide') {
        // A press opens a picture, and the way back leads to all of them. The one that is drawn stays the same one when it is done.
        await at([390, 844]); await p.click('#canvasSet .cell:nth-child(1)'); await p.until(`studio.current()===data.batch.ids[0]&&${shown('#canvasPhoto')}`, 'the first one'); assert.equal(await p.run(`document.querySelector('#toWall').innerText.trim()`), '這 4 張'); await p.click('#toWall'); await p.until(shown('#canvasSet'), 'all of them again');
        await p.click('#canvasSet .cell:nth-child(2)'); await p.until(`${shown('#canvasWaiting')}&&!${shown('#canvasSet')}`, 'the one that is drawn, large'); await tidy('one of them'); await p.click('#canvasWaiting'); await p.until(shown('#isleSheet'), 'its details'); await p.click('#isleFoot [data-act=show]'); await p.until(shown('#canvasSet'), 'from the island to all of them');
        await p.click('#canvasSet .cell:nth-child(2)'); const second = await p.run('data.active'); await control({steps_delay: .02}); await until(3); assert.equal(await p.run('studio.current()'), second, 'it stays'); await p.click('#toWall'); await p.until(shown('#canvasSet'));
        // The cells of the island lead there too, and the page that is loaded again shows all of them.
        await isle.open(); await p.click('#islePic .cell:nth-child(1)'); await p.until(`!${shown('#isleSheet')}&&studio.current()===data.batch.ids[0]&&!${shown('#canvasSet')}`, 'from the island to the first one'); await p.click('#toWall'); await p.until(shown('#canvasSet'));
        await sleep(400); await p.run('window.before=1;location.reload()').catch(() => { }); await p.until(`window.before===undefined&&typeof studio!=='undefined'&&${shown('#canvasSet')}`, 'after a reload'); await kinds('#canvasSet', ['1 ready', '2 ready', '3 drawing', '4 waits'], '', 'after a reload');
        await p.run(`{window.loads=[];new PerformanceObserver(l=>loads.push(...l.getEntries().map(e=>[new URL(e.name).pathname+new URL(e.name).search,e.transferSize]))).observe({type:'resource'});}`);
      }
      await done();
      if (count === 6) {
        // Done, the last one is in the fourth cell. The button on it leads to all six, and so does the way back from one of them.
        await kinds('#canvasSet', ['1 ready', '2 ready', '3 ready', '6 ready'], '2', 'six are done'); await tidy('six are done'); await p.click('#setMore'); await p.until(`document.querySelectorAll('#canvasSet .ready').length===6`, 'all six'); assert.equal(await more('#canvasSurface'), ''); await look(`${name}-6-all`); await p.click('#canvasSet .cell:nth-child(5)'); await p.until(`studio.current()===data.last_batch.ids[4]`); await p.click('#toWall'); await p.until(`${shown('#canvasSet')}&&document.querySelectorAll('#canvasSet .ready').length===6`, 'all six again');
        await at([1440, 900]); await tidy('all six on a wide screen'); assert.deepEqual((await cells('#canvasSet')).map(c => c.n), ['1', '2', '3', '4', '5', '6']);
      }
    }
    // Nothing is fetched twice, and nothing in its full size.
    const twice = await p.run(`(()=>{const n={};for(const [u,size] of loads)if(/^\\/api\\/preview\\//.test(u)&&size>0)n[u]=(n[u]??0)+1;return Object.entries(n).filter(x=>x[1]>1).map(x=>x.join(' '))})()`); assert.deepEqual(twice, [], 'every step picture once');
    if (!second) return;
    // Among all pictures the large place shows them, and home says which one it is.
    await at([390, 844]); await begin(3, '16:9', 'three boats'); await until(2); await p.click('#newPicture'); await p.until('studio.home()'); await p.run(`document.querySelector('#toast').hidden||hideToast()`); assert.match(await p.run(text('#homeRow .run')), /^2 \/ 3/); await tidy('home meanwhile'); await look('home-390'); await p.click('#homeAll'); await p.until('studio.onWall()', 'the wall');
    for (const size of PLACES) { await at(size); await sleep(150); const all = await kinds('#canvasSet', ['1 ready', '2 drawing', '3 waits'], '', 'on the wall'); lies(all, 16 / 9, 'on the wall at ' + size, size); await tidy('on the wall at ' + size); await look(`wall-3-${size[0]}`); }
    await at([390, 844]); await p.click('#canvasSet .cell:nth-child(1)'); await p.until(`studio.current()===data.batch.ids[0]&&!studio.onWall()`); await p.click('#toWall'); await p.until(`${shown('#canvasSet')}&&!studio.onWall()`, 'the three first'); await p.click('#toWall'); await p.until('studio.onWall()'); await done();
    // One that failed says so, and so does one that was stopped. A press leads to the reason. With motion too.
    await p.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'no-preference'}]});
    await begin(4, '3:4', 'four lamps'); await until(2); await control({mode: 'oom', steps_delay: .02}); await p.until(`!data.active&&!data.batch&&data.jobs[0].status==='failed'`, 'the third one fails, and the batch goes on', 40000);
    let all = await cells('#canvasSet'); if (all.length !== 4) { await sleep(500); all = await cells('#canvasSet'); } assert.deepEqual(all.map(c => c.n + ' ' + c.kind), ['1 ready', '2 ready', '3 lost', '4 lost'], 'the last one is tried too'); assert.match(all[2].said, /沒畫成/); await p.run('hideToast()'); await sleep(300); lies(await cells('#canvasSet'), .75, 'one failed', [390, 844]); await tidy('one failed'); await look('failed-390'); await at([1440, 900]); await look('failed-1440'); await at([390, 844]);
    await p.click('#canvasSet .cell:nth-child(1)'); await p.until(`studio.current()===data.last_batch.ids[0]`); await p.click('#toWall'); await p.until(shown('#canvasSet')); assert.equal((await cells('#canvasSet')).length, 4, 'it is there afterwards too'); await p.click('#canvasSet .lost'); await p.until(shown('#canvasRetry'), 'the way to try again'); await tidy('why it failed');
    await begin(4, '1:1', 'four bells'); await until(2); await p.click('#emergencyStop'); await p.until(`!data.active&&data.jobs[0].status==='failed'`, 'it stops'); await p.click('#newPicture').catch(() => { }); await p.run('studio.gather(data.jobs[0])'); await p.until(shown('#canvasSet')); all = await cells('#canvasSet'); assert.deepEqual(all.map(c => c.n + ' ' + c.kind), ['1 ready', '2 lost']); assert.match(all[1].said, /已停止/); await sleep(300); lies(await cells('#canvasSet'), 1, 'one was stopped', [390, 844]); await tidy('one was stopped'); await look('stopped-390');
    assert.equal(await p.run(`document.getAnimations().filter(a=>a.effect?.target?.closest?.('#canvasSet')).length`), 0, 'nothing in the cells moves by itself'); await p.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
    // Several changes of one's own photo: the photo stands beside them on the island, and it can be looked at.
    await control({mode: 'ok', steps_delay: .02}); await at([1440, 900]); await p.click('#newPicture'); await p.type('#prompt', ''); await p.file('#file1', [path.join(folder, 'photo.png')]); await p.until('!!slots[0]'); await p.run(`quantity.value='4';quantity.oninput()`); await send('make it blue'); await until(2);
    for (const size of [[390, 844], [1440, 900]]) { await at(size); lies(await kinds('#canvasSet', ['1 ready', '2 drawing', '3 waits', '4 waits'], '', 'changes of a photo'), .75, 'changes of a photo', size); await tidy('changes of a photo'); await look(`photo-${size[0]}`); await isle.open(); await tidy('changes of a photo, on the island'); await look(`photo-${size[0]}-island`); await p.click('#islePic .i-base'); await p.until(shown('#islePic .i-before'), 'the photo'); await p.click('#islePic .i-base'); await isle.shut(); }
    await p.click('#canvasSet .cell:nth-child(1)'); await p.until(`studio.current()===data.batch.ids[0]&&!${shown('#canvasSet')}`, 'the first change alone'); await sleep(300); await tidy('the first change of a photo'); await done();
  },
};
