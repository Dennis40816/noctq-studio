import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, tidy, phones, ends, fingersOf} from '../kit.mjs';

export default {
  async pick() {
    // Pictures for a training from a folder of the computer, on a phone and on a desk. What lies there is only copied.
    const start = path.join(folder, 'main', 'Downloads'), art = path.join(start, '插畫練習'), long = '二〇二五年夏天在海邊畫的水彩人物與風景練習第三批', put = (at, from, n = 0) => { fs.mkdirSync(path.dirname(at), {recursive: true}); fs.writeFileSync(at, Buffer.concat([fs.readFileSync(path.join(folder, from)), Buffer.alloc(n)])); }; // The bytes after the end make another picture of it.
    const from = ['base.png', 'small.png', 'photo.png', 'camera.jpg'];
    for (let n = 1; n <= 17; n++) put(path.join(art, `練習 ${n}${path.extname(from[n % 4])}`), from[n % 4], n);
    fs.copyFileSync(path.join(art, '練習 1.png'), path.join(art, '練習 99.png')); fs.writeFileSync(path.join(art, '練習 2.txt'), '窗邊的人\n'); fs.writeFileSync(path.join(art, '練習 98.png'), 'nothing'); fs.writeFileSync(path.join(art, 'IMG_1.heic'), 'x');
    put(path.join(art, '草稿', 'a.png'), 'small.png'); put(path.join(start, long, long + '的 1.png'), 'photo.png'); fs.mkdirSync(path.join(start, '空的'));
    for (let n = 1; n <= 40; n++) fs.mkdirSync(path.join(start, '年份', String(1980 + n)), {recursive: true});
    const all = at => fs.readdirSync(at, {recursive: true}).sort().map(f => [f, fs.statSync(path.join(at, f)).mtimeMs]), was = all(start);
    const row = name => `[...document.querySelectorAll('.pick-list button')].find(b=>b.title===${JSON.stringify(name)})`, crumb = name => `[...document.querySelectorAll('.pick-trail button')].find(b=>b.textContent===${JSON.stringify(name)})`;
    const press = async (what, name) => { await p.until(`!!${what(name)}`, name + ' is there'); await p.run(`${what(name)}.id='pickThis'`); await p.click('#pickThis'); await p.run(`document.querySelector('#pickThis')?.removeAttribute('id')`); };
    const at = name => p.until(`document.querySelector('.pick-trail [aria-current]')?.textContent===${JSON.stringify(name)}&&document.querySelector('.pick-foot>p').hidden`, 'the window is at ' + name), use = text('#pickUse'), open = `document.querySelector('#pickDialog').open`;
    const drawn = `document.querySelectorAll('.pick-shot>*').length===document.querySelectorAll('.pick-shot').length&&[...document.querySelectorAll('.pick-shot img')].every(i=>i.complete&&i.naturalWidth)`;
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(200); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `pick-${name}.png`)); } };
    const fits = async where => assert.deepEqual(await p.run(`(()=>{const out=[],d=document.querySelector('#pickDialog').getBoundingClientRect(),use=document.querySelector('#pickUse').getBoundingClientRect(),body=document.querySelector('.pick-body').getBoundingClientRect(),beside=use.right<=body.left;
      for(const b of document.querySelectorAll('#pickDialog button')){const r=b.getBoundingClientRect();if(matchMedia('(pointer:coarse)').matches&&r.height<44)out.push((b.title||b.textContent)+' is '+r.height+' high');}
      if(!beside&&use.top-body.bottom<11.5)out.push('the button is '+(use.top-body.bottom)+' below the list');if(use.bottom>d.bottom-10||d.bottom>innerHeight||d.top<0)out.push('the button leaves the window');if(document.querySelector('.pick-body').scrollWidth>document.querySelector('.pick-body').clientWidth)out.push('the list is too wide');return out})()`), [], where);
    await p.phone(412, 836);
    await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(shown('#trainName')); await p.type('#trainName', '厚塗人物'); await p.click('text=建立'); await p.until(shown('#trainPc'), 'the button in the training window');
    await p.run(`document.activeElement.blur()`); await tidy('an empty training on a phone'); await look('button-phone');
    // It begins at the computer itself, and no keyboard comes.
    await p.click('#trainPc'); await at('這台電腦'); assert.deepEqual(await p.run(`[document.querySelector('#pickUse').disabled,isField(document.activeElement),document.querySelector('.pick-way>button').disabled]`), [true, false, true]); await tidy('the computer'); await fits('the computer');
    await press(row, '下載'); await at('Downloads'); await p.until(`${row('插畫練習')}?.querySelector('small').textContent==='19 張'&&${row('空的')}.querySelector('small').textContent==='0 張'`, 'the folders say how many pictures they hold');
    assert.equal(await p.run(`${row(long)}.querySelector('span').lastChild.textContent`), long.slice(-8), 'a long name keeps its end'); await tidy('the folders'); await fits('the folders'); await look('folders-phone');
    await press(row, '插畫練習'); await at('插畫練習'); assert.equal(await p.run(use), '用這個資料夾（19 張）'); await p.until(drawn, 'the previews'); await tidy('a folder with pictures'); await fits('a folder with pictures'); await look('folder-phone');
    assert.deepEqual(await p.run(`[document.querySelectorAll('.pick-shot').length,document.querySelector('.pick-body>p').textContent]`), [12, '1 張有描述，會一起加入。1 個不是圖片或格式不合，不會加入。']);
    // The folders below come along when somebody wants that, for this folder only.
    const deep = `[document.querySelector('.pick-below').hidden,document.querySelector('#pickDeep').checked,${use}]`; assert.deepEqual(await p.run(deep), [false, false, '用這個資料夾（19 張）']);
    await p.click('.pick-below'); await p.until(`${use}==='用這個資料夾（20 張）'`, 'with the folder below'); assert.deepEqual(await p.run(deep), [false, true, '用這個資料夾（20 張）']); await p.until(drawn); await tidy('with the folders below'); await fits('with the folders below'); await look('deep-phone');
    await press(row, '草稿'); await at('草稿'); assert.deepEqual(await p.run(deep), [true, false, '用這個資料夾（1 張）']); await p.click('.pick-way>button'); await at('插畫練習'); assert.deepEqual(await p.run(deep), [false, false, '用這個資料夾（19 張）']); await p.until(drawn);
    await p.run(`document.querySelector('.pick-shots').scrollLeft=1e6`); await p.until(`document.querySelectorAll('.pick-shot').length===19`, 'the rest of them comes when the strip is pushed along');
    await phones('a folder of the computer'); await p.phone(412, 836);
    for (const [w, h, name] of [[360, 740, 'folder-360'], [836, 412, 'folder-turned'], [740, 330, 'folder-low']]) { await p.phone(w, h); await sleep(150); await tidy(name); await fits(name); assert.ok(await p.run(`(([a,b])=>a.right<=b.right+1)(['.pick-trail [aria-current]','.pick-trail'].map(q=>document.querySelector(q).getBoundingClientRect()))`), 'where one is stays in sight'); await look(name); }
    await p.phone(412, 836); await p.run(`document.documentElement.style.setProperty('text-size-adjust','130%')`); await sleep(150); await fits('large letters'); await look('folder-large'); await p.run(`document.documentElement.style.removeProperty('text-size-adjust')`);
    // Up, by the path, into a long name, and into a folder without pictures.
    await p.click('.pick-way>button'); await at('Downloads'); await press(row, '空的'); await at('空的'); assert.deepEqual(await p.run(`[document.querySelector('#pickUse').disabled,document.querySelector('.pick-body>p').textContent]`), [true, '這個資料夾裡沒有 PNG、JPG 或 WebP 圖片。']); await look('empty-phone');
    await press(crumb, 'Downloads'); await at('Downloads'); await press(row, '年份'); await at('年份'); await fits('many folders'); await ends('many folders', [[412, 836], [360, 640], [844, 390]]); await p.phone(412, 836);
    await p.click('.pick-way>button'); await at('Downloads'); await press(row, long); await at(long); await tidy('a long name'); await fits('a long name'); await look('long-phone');
    // A folder that cannot be read says so, and the window stays where it is.
    await p.click('.pick-way>button'); await at('Downloads'); await p.until(shown('.pick-list')); fs.renameSync(path.join(start, '空的'), path.join(start, '不見')); await press(row, '空的'); await p.until(`/找不到/.test(${text('.pick-foot>p')})`, 'it says why'); assert.equal(await p.run(text('.pick-trail [aria-current]')), 'Downloads'); await fits('a folder that is gone'); await look('gone-phone'); fs.renameSync(path.join(start, '不見'), path.join(start, '空的'));
    // Every way out, and the next time it is where it was.
    await press(row, '插畫練習'); await at('插畫練習');
    for (const out of [() => p.key('Escape', 27), async () => { const [x, y] = await p.run(`(r=>[r.left+r.width/2,r.top+20])(document.querySelector('#pickDialog').getBoundingClientRect())`); await sleep(300); await fingersOf(p).push([x, y], [x, y + 260]); }, () => p.press(200, 20), () => p.click('#pickDialog .image-preview-close')]) {
      await out(); await p.until(`!${open}`, 'it closes'); assert.equal(await p.run(`document.querySelector('#trainDialog').open`), true, 'and the training stays'); await sleep(250); await p.click('#trainPc'); await at('插畫練習');
    }
    // The place of the last time is gone.
    await p.click('#pickDialog .image-preview-close'); await p.run(`localStorage.setItem('noctq.pickFolder',${JSON.stringify(path.join(start, 'gone'))})`); await p.click('#trainPc'); await p.until(`/上次的資料夾/.test(${text('.pick-foot>p')})&&!!${row('下載')}`, 'it begins at the computer again');
    await press(row, '下載'); await at('Downloads'); await press(row, '插畫練習'); await at('插畫練習'); await p.until(drawn);
    // All of them come in, once each. What the disk had is as it was.
    await p.click('#pickUse'); await p.until(`!${open}&&document.querySelectorAll('.train-card').length===17&&/1 張沒有加入/.test(${text('#trainNote')})`, 'the pictures are in the training', 60000);
    assert.match(await p.run(text('#trainNote')), /練習 98\.png.*1 張已經有了/); assert.deepEqual(await p.run(`[...document.querySelectorAll('.train-card textarea')].map(t=>t.value).filter(Boolean)`), ['窗邊的人'], 'the words came along'); await look('added-phone');
    await p.phone(360, 740); await sleep(150); await tidy('the training at 360'); await look('added-360'); await p.phone(412, 836);
    assert.deepEqual(all(start), was, 'the folder of the person is as it was'); assert.equal(await p.run(`performance.getEntriesByType('resource').some(r=>/Downloads|%E6%8F%92/i.test(r.name))`), false, 'no address holds a path');
    // On a desk, with the keys.
    await p.touch(false); await p.size(1366, 768); await sleep(200); await tidy('the training on a desk'); await look('button-desk'); await p.click('#trainPc'); await at('插畫練習'); await p.until(drawn); await tidy('the window on a desk'); await fits('the window on a desk'); await look('folder-desk');
    await p.run(`${row('草稿')}.focus()`); await p.key(' ', 32); await at('草稿'); assert.equal(await p.run(use), '用這個資料夾（1 張）'); await p.click('.pick-way>button'); await at('插畫練習'); await p.click('.pick-way>button'); await at('Downloads'); await p.until(`${row('年份')}.querySelector('small').textContent!==''`); await look('folders-desk'); await p.key('Escape', 27); await p.until(`!${open}`);
    assert.equal(await p.run(`document.querySelector('#trainDialog').open`), true);
    p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/status of 400/.test(x))); // the folders that were gone, and the file that is no picture
  },
};
