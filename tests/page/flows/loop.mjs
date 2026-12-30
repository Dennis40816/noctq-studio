import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, text, p, tidy, make} from '../kit.mjs';

export default {
  // The area to change, with a finger: a ring round it, and the picture as large as somebody needs it.
  async loop() {
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))}), part = async () => Number((await p.run(text('#maskStats'))).match(/([\d.]+) ?%/)?.[1] ?? 0);
    const box = () => p.run(`(r=>[r.left,r.top,r.width,r.height])(document.querySelector('#drawCanvas').getBoundingClientRect())`), draw = async points => { await touch('touchStart', points[0]); for (const q of points.slice(1)) await touch('touchMove', q); await touch('touchEnd'); await sleep(120); }, pressed = id => p.run(`document.querySelector('${id}').getAttribute('aria-pressed')`);
    const large = async () => (await box())[2];
    await p.phone(390, 844); await p.go(HOME); await make('a harbour'); await p.click('#canvasEdit');
    for (const [width, height] of [[390, 844], [360, 640], [844, 390]]) {
      await p.phone(width, height); await sleep(150); await p.click('#drawOpen');
      await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawApply').disabled`); await sleep(200); await tidy('the area on a phone');
      if (width === 390) assert.equal(await pressed('#drawLoop'), 'true', 'a finger goes round it'); await p.click('#drawLoop');
      let b = await box(); const at = (x, y) => [b[0] + b[2] * x, b[1] + b[3] * y], first = b[2];
      await p.click('#maskMore'); await p.run(`(e=>{if(!e.disabled)e.click()})(document.querySelector('#drawClear'))`); await p.click('#maskMore'); await sleep(100); assert.equal(await part(), 0);
      // Round it: what lies inside is chosen as well.
      await draw(Array.from({length: 25}, (_, i) => at(.5 + .15 * Math.cos(i * Math.PI / 12), .5 + .2 * Math.sin(i * Math.PI / 12)))); const ring = await part(); assert.ok(ring > 7 && ring < 13, `a ring of .15 and .2 is about 9.4 %, it is ${ring}`);
      // Two fingers enlarge it, and nothing is chosen with them. One press shows all of it.
      const c = at(.5, .5); await touch('touchStart', [c[0] - 30, c[1]], [c[0] + 30, c[1]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [c[0] - 30 - i * 12, c[1]], [c[0] + 30 + i * 12, c[1]]); await touch('touchEnd'); await sleep(150); assert.ok(await large() > first * 1.6, 'larger'); assert.equal(await part(), ring);
      await tidy('the area enlarged'); await p.click('#maskWhole'); await sleep(150); assert.ok(Math.abs(await large() - first) < 2, 'all of it'); await p.click('#maskNear'); await sleep(200); assert.ok(await large() > first * 1.3, 'the chosen part'); await p.click('#maskWhole'); await sleep(150);
      // The eraser, back, and a frame.
      b = await box(); await p.click('#drawErase'); await draw([at(.45, .5), at(.5, .5), at(.55, .5)]); const less = await part(); assert.ok(less < ring, 'a part of it is gone'); await p.click('#maskUndo'); await sleep(100); assert.equal(await part(), ring); b = await box();
      await p.click('#drawFrame'); await draw([at(.1, .1), at(.15, .2), at(.3, .3)]); assert.ok(Math.abs(await part() - ring - 4) < 1.2, `a frame of .2 and .2 more than ${ring}, it is ${await part()}`);
      await p.click('#drawMove'); const was = await part(); await draw([at(.5, .5), at(.4, .4)]); assert.equal(await part(), was, 'moving chooses nothing');
      await p.click('#drawApply'); await p.until(`!document.querySelector('#drawDialog').open&&!!regionFile`); await tidy('the area is chosen');
    }
  },
};
