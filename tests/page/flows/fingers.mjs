// {"trials": true}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, text, p, tidy, training} from '../kit.mjs';

export default {
  // The same on a phone, with fingers.
  async fingers() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(350); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `trials-${name}.png`)); } };
    const trials = await training('base.png', 'photo.png'), made = path.join(folder, 'trials'); for (const file of fs.readdirSync(made)) fs.copyFileSync(path.join(made, file), path.join(trials, file));
    const result = steps => ({file: steps ? `厚塗人物-v1-${steps}.safetensors` : null, steps, pictures: [0, 1, 2].map(n => `${steps}-${n}.jpg`)}), title = text('#trialTitle'), photo = `document.querySelector('#trialPhoto')`, zoom = `document.querySelector('#trialZoom').value`, isOpen = `document.querySelector('#trialDialog').open`;
    const scenes = ['一位少年，站在窗邊，光從左邊來', '一位老人在市場裡挑橘子，' + '後面的攤子掛著很多燈籠，'.repeat(12), '下雨的街道'].map((words, n) => ({words, text: null, file: n ? null : 'photo.png'}));
    await p.run(`window.run=${JSON.stringify({step: 'train', phase: 'train', version: 1, trying: null, done: 1100, total: 2000, left: 1300, after: 420, began: Date.now() / 1000 - 1200, text: '正在訓練', curve: [], scenes, next: 'try', results: [0, 500, 1000].map(result), trials: [1000, 500].flatMap(steps => [2, 1, 0].map(n => [`${steps}-${n}.jpg`, steps, n]))})}`);
    await p.size(390, 844); await p.touch(true); await p.until(`document.querySelectorAll('#liveTrials img').length===6&&[...document.querySelectorAll('#liveTrials img')].every(i=>i.naturalWidth>0)`); await tidy('the strip on a phone'); await look('strip-phone');
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const tap = at => Promise.all([touch('touchStart', at), touch('touchEnd')]); // At once, or it is a long press on a busy computer.
    const wipe = async (from, to) => { await touch('touchStart', from); for (let i = 1; i <= 6; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 6)); await touch('touchEnd'); };
    const there = name => p.until(`${title}===${JSON.stringify(name)}&&!${photo}.hidden&&${photo}.naturalWidth>0`, name), placed = `getComputedStyle(${photo}).transform`, grown = () => p.run(`new DOMMatrix(${placed}).a`);
    const thumb = await p.run(`(()=>{const e=document.querySelector('#liveTrials figure:nth-child(3) button');e.scrollIntoView({inline:'center',block:'nearest'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await tap(thumb); await there('第 1 題 · 1000 步'); assert.deepEqual(await p.run(`(r=>[r.width,r.height])(document.querySelector('#trialDialog').getBoundingClientRect())`), [390, 844]); await tidy('a trial picture on a phone'); await look('view-phone');
    // To the side is another scene, up and down another result.
    await wipe([300, 400], [120, 410]); await there('第 2 題 · 1000 步'); await tidy('a long description on a phone'); await look('scene-phone'); await wipe([200, 300], [190, 480]); await there('第 2 題 · 500 步'); await wipe([200, 480], [190, 300]); await there('第 2 題 · 1000 步'); await wipe([120, 400], [300, 410]); await there('第 1 題 · 1000 步');
    await wipe([200, 400], [215, 410]); assert.equal(await p.run(title), '第 1 題 · 1000 步', 'a finger that hardly moves turns nothing');
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('${e}').getBoundingClientRect())`), next = await middle('#trialNext'); await wipe([200, 300], [190, 480]); await tap(next); await there('第 2 題 · 500 步'); await wipe([120, 400], [300, 410]); await tap(await middle('#trialSteps button:nth-child(3)')); await there('第 1 題 · 1000 步'); // A button hears a press right after it.
    for (const want of ['100', 'fit']) { await sleep(400); await tap([195, 400]); await sleep(60); await tap([195, 400]); await p.until(`${zoom}==='${want}'`, 'two presses: ' + want); } assert.equal(await p.run(title), '第 1 題 · 1000 步');
    // Two fingers enlarge it where they are. After that one finger moves it, and the buttons keep the place.
    await touch('touchStart', [180, 400], [220, 400]); for (let i = 1; i <= 8; i++) await touch('touchMove', [180 - i * 8, 400 - i * 5], [220 + i * 8, 400 + i * 5]); await touch('touchEnd'); const large = await grown(); assert.ok(large > 3 && large < 5, 'as far as the fingers went apart: ' + large); assert.equal(await p.run(title), '第 1 題 · 1000 步');
    const before = await p.run(placed); await wipe([200, 400], [120, 380]); const place = await p.run(placed), [a, b] = await p.run(`${JSON.stringify([before, place])}.map(t=>new DOMMatrix(t)).map(m=>[m.e,m.f])`); assert.ok(Math.abs(b[0] - a[0] + 80) < 3 && Math.abs(b[1] - a[1] + 20) < 3, 'it follows the finger: ' + [a, b]); assert.equal(await p.run(title), '第 1 題 · 1000 步', 'and nothing is turned'); await look('near-phone');
    await p.click('#trialSteps button:nth-child(2)'); await there('第 1 題 · 500 步'); assert.equal(await p.run(placed), place, 'the same place'); await look('near-500-phone');
    await touch('touchStart', [100, 300], [300, 500]); for (let i = 1; i <= 8; i++) await touch('touchMove', [100 + i * 11, 300 + i * 11], [300 - i * 11, 500 - i * 11]); await touch('touchEnd'); assert.deepEqual([await grown(), await p.run(zoom)], [1, 'fit'], 'and back to all of it'); await wipe([300, 400], [120, 410]); await there('第 2 題 · 500 步'); await wipe([120, 400], [300, 410]); await there('第 1 題 · 500 步');
    // Beside the picture of the person: one above the other here, and beside it when the phone is turned.
    const boxes = () => p.run(`['#trialOwnFrame','#trialFrame'].map(id=>document.querySelector(id).getBoundingClientRect()).map(r=>[r.x,r.y,r.right,r.bottom].map(Math.round))`);
    await p.click('text=並排'); await sleep(100); let [mine, theirs] = await boxes(); assert.ok(mine[3] <= theirs[1] && mine[0] === theirs[0], 'one above the other: ' + [mine, theirs]); await tidy('both on a phone'); await look('pair-phone');
    await p.size(844, 390); await sleep(100); [mine, theirs] = await boxes(); assert.ok(mine[2] <= theirs[0] && mine[1] === theirs[1] && mine[3] - mine[1] > 200, 'side by side: ' + [mine, theirs]); await tidy('both on a phone that is turned'); await look('pair-turned'); await p.size(390, 844);
    await p.click('text=拉動比較'); await sleep(100); [mine] = await boxes(); const line = `Number(document.querySelector('#trialCut').ariaValueNow)`; await tidy('one over the other on a phone'); await wipe([195, 400], [100, 420]); assert.ok(Math.abs(await p.run(line) - (100 - mine[0]) / (mine[2] - mine[0]) * 100) < 2, 'the line follows the finger'); assert.equal(await p.run(title), '第 1 題 · 500 步', 'without turning'); await look('cut-phone');
    await wipe([100, 420], [195, 400]); await tap(await middle('#trialDialog .image-preview-close')); await p.until(`!${isOpen}&&document.querySelector('#trainDialog').open`);
  },
};
