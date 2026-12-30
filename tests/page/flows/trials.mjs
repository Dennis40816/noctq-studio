// {"trials": true}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, side, text, p, tidy, weights, training} from '../kit.mjs';

export default {
  // A trial picture in the whole window: to another scene, to another result and beside the picture of the person, always at the same place.
  async trials() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(350); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `trials-${name}.png`)); } };
    const trials = await training('base.png', 'photo.png'), made = path.join(folder, 'trials'); for (const file of fs.readdirSync(made)) fs.copyFileSync(path.join(made, file), path.join(trials, file));
    const go = run => p.run(`window.run=${JSON.stringify(run)}`), pic = (steps, scene) => `${steps}-${scene}.jpg`, result = (steps, ...drawn) => ({file: steps ? `厚塗人物-v1-${steps}.safetensors` : null, steps, pictures: [0, 1, 2].map(n => drawn.includes(n) ? pic(steps, n) : null)});
    const scenes = ['一位少年，站在窗邊，光從左邊來', '一位老人在市場裡挑橘子，' + '後面的攤子掛著很多燈籠，'.repeat(12), '下雨的街道'].map((words, n) => ({words, text: null, file: n ? null : 'photo.png'}));
    const curve = Array.from({length: 100}, (_, i) => [(i + 1) * 10, .09 + .06 * Math.exp(-i / 12) + .008 * Math.sin(i * 2.3)]), all = [0, 1, 2];
    const drawn = (...list) => list.map(([steps, scene]) => [pic(steps, scene), steps, scene]);
    const run = {step: 'train', phase: 'train', version: 1, trying: 1000, done: 1000, total: 2000, left: 1300, after: 420, began: Date.now() / 1000 - 1200, text: '正在試畫第 1000 步這一份（2 / 3），畫完會接著練', curve, scenes, next: 'try',
      results: [result(0, ...all), result(500, ...all), result(1000, 0)], trials: drawn([1000, 0], [0, 2], [0, 1], [0, 0], [500, 2], [500, 1], [500, 0])};
    const photo = `document.querySelector('#trialPhoto')`, own = `document.querySelector('#trialOwn')`, frame = `document.querySelector('#trialFrame')`, title = text('#trialTitle'), isOpen = `document.querySelector('#trialDialog').open`, scrolled = `[...document.querySelectorAll('#trainDialog .style-editor')].find(e=>e.checkVisibility()).scrollTop`;
    const box = element => p.run(`(()=>{const r=${element}.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)})()`), placed = `getComputedStyle(${photo}).transform`, steps = `[...document.querySelectorAll('#trialSteps button')].map(b=>(b.ariaPressed==='true'?'*':'')+b.textContent).join()`;
    // How many pixels of the window one pixel of a picture takes, and where the middle of the window lies on the picture, from 0 to 1.
    const seen = (img = photo) => p.run(`(()=>{const i=${img},f=i.parentElement,m=new DOMMatrix(getComputedStyle(i).transform),fit=Math.min(f.clientWidth/i.naturalWidth,f.clientHeight/i.naturalHeight),s=m.a*fit;return {scale:+s.toFixed(4),over:+m.a.toFixed(3),x:+(.5-m.e/(s*i.naturalWidth)).toFixed(3),y:+(.5-m.f/(s*i.naturalHeight)).toFixed(3)}})()`);
    const there = (name, file) => p.until(`${title}===${JSON.stringify(name)}&&!${photo}.hidden&&${photo}.naturalWidth>0&&${photo}.dataset.of.includes(${JSON.stringify(file)})&&${text('#trialState')}===''`, name);
    await go(run); await p.until(`document.querySelectorAll('#liveTrials img').length===7&&[...document.querySelectorAll('#liveTrials img')].every(i=>i.naturalWidth>0)`, 'what was drawn so far');
    // Nothing is cut off, whatever its shape is, and it is large enough to tell what is on it.
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#liveTrials img')].filter(i=>i.clientHeight<140||Math.abs(i.clientWidth/i.clientHeight/(i.naturalWidth/i.naturalHeight)-1)>.02).map(i=>i.alt)`), []);
    await tidy('the strip of a run'); await look('strip');
    // A press shows it in the whole window.
    const thumb = n => `#liveTrials figure:nth-child(${n}) button`; await p.run(`${scrolled}=30`); await p.click(thumb(1)); const was = await p.run(scrolled); assert.ok(was > 0);
    await there('第 1 題 · 1000 步', pic(1000, 0)); assert.deepEqual(await box(`document.querySelector('#trialDialog')`), [0, 0, 1366, 768]);
    const [x, y, w, h] = await box(frame); assert.ok(w > 1300 && h > 600, 'the picture has nearly all of it: ' + [w, h]); assert.deepEqual([(await seen()).over, await p.run(`document.querySelector('#trialZoom').value`)], [1, 'fit'], 'all of it can be seen');
    assert.deepEqual([await p.run(steps), await p.run(text('#trialAt')), await p.run(text('#trialWords')), await p.run(`document.activeElement.id`)], ['沒有訓練,500 步,*1000 步', '1 / 3', '考題：' + scenes[0].words, 'trialFrame']);
    await tidy('a trial picture in the whole window'); await weights('a trial picture'); await look('view');
    // Enlarged at one place, the other results show the same place.
    const wheel = (dx, dy, by) => p.send('Input.dispatchMouseEvent', {type: 'mouseWheel', x: x + w * dx, y: y + h * dy, deltaX: 0, deltaY: by}); for (let i = 0; i < 5; i++) await wheel(.55, .3, -160);
    await p.until(`document.querySelector('#trialZoom').value==='wheel'`); const near = await seen(), place = await p.run(placed); assert.ok(near.over > 2 && near.y < .45, 'it grows around the mouse: ' + JSON.stringify(near)); await look('near');
    await p.key('ArrowUp', 38); await there('第 1 題 · 500 步', pic(500, 0)); assert.equal(await p.run(placed), place, 'the same place'); await look('near-500'); await p.click('#trialSteps button'); await there('第 1 題 · 沒有訓練', pic(0, 0)); assert.equal(await p.run(placed), place);
    await p.key('ArrowUp', 38); assert.equal(await p.run(title), '第 1 題 · 沒有訓練', 'that was the first'); await p.key('ArrowDown', 40); await there('第 1 題 · 500 步', pic(500, 0)); assert.equal(await p.run(placed), place);
    // Between two that were loaded the old one stays until the new one is there. There is never an empty window.
    await p.run(`(()=>{window.empty=0;window.eye=setInterval(()=>{empty+=${photo}.hidden||!!${text('#trialState')};},4);})()`); for (let i = 0; i < 6; i++) { await p.key(i % 2 ? 'ArrowDown' : 'ArrowUp', i % 2 ? 40 : 38); await sleep(60); } assert.equal(await p.run(`(clearInterval(eye),empty)`), 0, 'nothing flickers');
    // Its own size, moved with the mouse and with Shift and the arrows. Another scene has another shape, but the scale stays.
    await p.pick('#trialZoom', '100'); assert.equal((await seen()).scale, 1, 'one pixel is one pixel'); const middle = [x + w / 2, y + h / 2], [before] = [await seen()];
    await p.drag(middle, [middle[0], middle[1] + 150]); const moved = await seen(); assert.ok(Math.abs((before.y - moved.y) * 1584 - 150) < 6, 'the picture follows the mouse: ' + JSON.stringify([before, moved]));
    await p.key('ArrowDown', 40, 8); assert.ok(Math.abs((moved.y - (await seen()).y) * 1584 - 24) < 6, 'and the keys'); assert.equal(await p.run(title), '第 1 題 · 500 步');
    await p.key('ArrowRight', 39); await there('第 2 題 · 500 步', pic(500, 1)); assert.equal((await seen()).scale, 1); assert.equal(await p.run(shown('#trialWays')), false, 'nobody has a picture of this one'); await tidy('a long description'); await look('own-size');
    await p.click('#trialNext'); await there('第 3 題 · 500 步', pic(500, 2)); assert.equal(await p.run(`document.querySelector('#trialNext').disabled`), true); await p.key('ArrowLeft', 37); await there('第 2 題 · 500 步', pic(500, 1)); // The button that had the focus is off, and the keys still work.
    // One that is not there yet says when it comes, and it comes by itself. A new result joins the line. What somebody looks at stays, with its place.
    await p.key('ArrowDown', 40); await p.until(`${title}==='第 2 題 · 1000 步'&&${photo}.hidden&&${text('#trialState')}==='正在畫這一份'`, 'not yet'); assert.equal(await p.run(`document.querySelectorAll('#trialSteps button')[2].getAttribute('aria-label')`), '1000 步（正在畫這一份）'); await tidy('a place without a picture'); await look('not-yet');
    await p.key('ArrowRight', 39); await p.until(`${title}==='第 3 題 · 1000 步'&&${text('#trialState')}==='正在畫這一份'`); await p.key('ArrowLeft', 37); await p.until(`${title}==='第 2 題 · 1000 步'`); await p.click('#trialSteps button:nth-child(3)');
    await go({...run, trying: null, results: [result(0, ...all), result(500, ...all), result(1000, 0, 1)]}); await there('第 2 題 · 1000 步', pic(1000, 1)); assert.equal((await seen()).scale, 1, 'at the scale of the others');
    const held = await p.run(placed); await go({...run, done: 1500, trying: 1500, results: [result(0, ...all), result(500, ...all), result(1000, 0, 1), result(1500)]}); await p.until(`${steps}==='沒有訓練,500 步,*1000 步,1500 步'`, 'one more');
    assert.deepEqual([await p.run(title), await p.run(placed), await p.run(`document.activeElement.textContent`), await p.run(`${photo}.dataset.of.endsWith('1000-1.jpg?of=trial')`)], ['第 2 題 · 1000 步', held, '1000 步', true], 'and nothing else changes');
    await p.key('ArrowRight', 39); await p.until(`${text('#trialState')}==='還沒畫，訓練完會自動補畫'`); await p.key('ArrowDown', 40); await p.until(`${text('#trialState')}==='正在畫這一份'`); await p.key('ArrowUp', 38); await p.key('ArrowLeft', 37); await there('第 2 題 · 1000 步', pic(1000, 1));
    // Beside the picture of the person. Their sizes differ, but the same thing is at the same place of both.
    await p.key('ArrowLeft', 37); await there('第 1 題 · 1000 步', pic(1000, 0)); await p.run(`document.querySelector('#trialZoom').value='fit';document.querySelector('#trialZoom').dispatchEvent(new Event('change'))`);
    await p.click('text=並排'); await p.until(`${own}.checkVisibility()&&${own}.naturalWidth===900`, 'both'); await sleep(100); const [left, right] = [await box(own + '.parentElement'), await box(frame)]; assert.ok(left[0] + left[2] <= right[0] && left[1] === right[1] && Math.abs(left[2] - right[2]) < 2, 'side by side: ' + [left, right]);
    await tidy('both of them'); await look('pair'); for (let i = 0; i < 4; i++) await p.send('Input.dispatchMouseEvent', {type: 'mouseWheel', x: left[0] + left[2] * .5, y: left[1] + left[3] * .25, deltaX: 0, deltaY: -160});
    const same = async why => { const [a, b] = [await seen(own), await seen()]; assert.ok(Math.abs(a.over / b.over - 1) < .01 && Math.abs(a.x - b.x) < .01 && Math.abs(a.y - b.y) < .01 && a.over > 1.5, why + ': ' + JSON.stringify([a, b])); };
    await same('both follow the mouse'); await look('pair-near'); await p.key('ArrowUp', 38); await there('第 1 題 · 500 步', pic(500, 0)); await same('and stay for another result');
    // One over the other, with a line between them that can be moved.
    await p.click('text=拉動比較'); await sleep(100); const area = await box(frame), at = share => [area[0] + area[2] * share, area[1] + area[3] / 2], over = share => p.run(`document.elementFromPoint(${at(share)}).closest('.image-preview-frame')?.id`);
    assert.deepEqual([await box(own + '.parentElement'), await over(.4), await over(.6)], [area, 'trialOwnFrame', 'trialFrame'], 'the picture of the person is on the left of it'); await same('at the same place');
    await tidy('one over the other'); await look('cut'); await p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: at(.5)[0], y: at(.5)[1]}); await p.drag(at(.5), at(.3));
    const line = `Number(document.querySelector('#trialCut').ariaValueNow)`; assert.equal(await p.run(line), 30); assert.deepEqual([await over(.25), await over(.4)], ['trialOwnFrame', 'trialFrame']); await p.key('ArrowRight', 39); assert.deepEqual([await p.run(line), await p.run(title)], [32, '第 1 題 · 500 步'], 'on the line the keys move the line');
    await p.key('ArrowDown', 40); await there('第 1 題 · 1000 步', pic(1000, 0)); await p.click('#trialNext'); await there('第 2 題 · 1000 步', pic(1000, 1)); assert.equal(await p.run(`document.querySelector('#trialStage').dataset.way`), 'one'); await p.key('ArrowLeft', 37); await there('第 1 題 · 1000 步', pic(1000, 0)); assert.deepEqual([await p.run(`document.querySelector('#trialStage').dataset.way`), await p.run(line)], ['cut', 32], 'as it was before');
    await p.key('ArrowDown', 40); await p.until(`${text('#trialState')}==='正在畫這一份'&&document.querySelector('#trialStage').dataset.way==='pair'&&${own}.checkVisibility()`, 'nothing to lay over it yet'); await p.key('ArrowUp', 38);
    // Escape closes the view alone. The page is where it was, and so is the focus.
    await p.key('Escape', 27); await p.until(`!${isOpen}`); assert.deepEqual([await p.run(`document.querySelector('#trainDialog').open`), await p.run(`document.activeElement===document.querySelector('${thumb(1)}')`), await p.run(scrolled)], [true, true, was]);
    await p.until(`!${photo}.hasAttribute('src')&&!${own}.hasAttribute('src')`, 'it holds no picture any more');
    // The pictures below open the same view, beside the picture of the person, at the result that is shown there.
    await side('pick'); await p.click('#trainVersions label:nth-child(2)'); await p.click('#trainScenes figure:nth-child(1) button'); await there('第 1 題 · 500 步', pic(500, 0)); assert.deepEqual([await p.run(`document.querySelector('#trialStage').dataset.way`), (await seen()).over], ['pair', 1], 'from the beginning again');
    const lower = await p.run(scrolled); await p.key('ArrowDown', 40); await there('第 1 題 · 1000 步', pic(1000, 0)); await p.click('#trialDialog .image-preview-close'); await p.until(`!${isOpen}`);
    assert.deepEqual([await p.run(`document.activeElement===document.querySelector('#trainScenes button')`), await p.run(scrolled), await p.run(text('#trainUse'))], [true, lower, '用 500 步這份'], 'looking chooses nothing');
    for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', {type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? {text: '\r'} : {})}); await p.until(isOpen, 'with the keys'); await p.key('Escape', 27); await p.until(`!${isOpen}`);
    // While somebody looks, the picture that they pressed leaves the strip, and another training begins with a list of its own.
    await side('run'); await p.click(thumb(7)); await there('第 1 題 · 500 步', pic(500, 0)); await go({...run, version: 2, done: 500, trying: 500, results: [result(0, ...all), {...result(700, 0), file: '厚塗人物-v2-700.safetensors'}], trials: drawn([700, 0])});
    await p.until(`${steps}==='沒有訓練,700 步'`); assert.deepEqual([await p.run(title), await p.run(shown('#trialPhoto'))], ['第 1 題 · 500 步', true], 'the picture stays'); await p.key('ArrowDown', 40); await there('第 1 題 · 沒有訓練', pic(0, 0));
    await p.key('Escape', 27); await p.until(`!${isOpen}&&document.activeElement===document.querySelector('${thumb(1)}')`, 'the focus has somewhere to go');
    // One that cannot be read says so, and comes when it is there after all.
    fs.renameSync(path.join(trials, pic(700, 0)), path.join(trials, 'away')); await p.run(`document.querySelector('${thumb(1)}').click()`); await p.until(`/^無法載入圖片/.test(${text('#trialState')})&&${photo}.hidden`); await look('missing'); fs.renameSync(path.join(trials, 'away'), path.join(trials, pic(700, 0))); await there('第 1 題 · 700 步', pic(700, 0));
    assert.ok(p.problems.splice(0).every(line => /404/.test(line)), 'the browser logs nothing else'); await p.key('Escape', 27); await p.until(`!${isOpen}`);
  },
};
