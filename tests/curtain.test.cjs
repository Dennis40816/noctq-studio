'use strict';
// The arithmetic of the line over a changed picture, see board_ui/curtain.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/curtain.js'), 'utf8').replace(/\r\n/g, '\n');
const pure = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n');
const ui = vm.runInNewContext(pure + '\n;({lying, movedBy, spanOf, within, handleRoom, handleHigh, pulled, markOf, fits})');
const plain = value => JSON.parse(JSON.stringify(value)), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} and not ${b}`);

test('a picture lies in the middle of its frame, whole', () => {
  assert.deepEqual(plain(ui.lying(400, 800, 2)), {l: 0, t: 300, w: 400, h: 200});
  assert.deepEqual(plain(ui.lying(800, 400, .5)), {l: 300, t: 0, w: 200, h: 400});
});
test('what the zoom writes is read again', () => {
  assert.deepEqual(plain(ui.movedBy('translate(-12.5px, 30px) scale(2.25)')), {x: -12.5, y: 30, k: 2.25});
  assert.deepEqual(plain(ui.movedBy('translate(0px,1e-7px) scale(1)')), {x: 0, y: 1e-7, k: 1});
  for (const nothing of ['', undefined, 'none']) assert.deepEqual(plain(ui.movedBy(nothing)), {x: 0, y: 0, k: 1});
});
test('the line goes over what can be seen, also of an enlarged picture', () => {
  assert.deepEqual(plain(ui.spanOf(ui.lying(800, 400, .5), 800)), [300, 500]);
  assert.deepEqual(plain(ui.spanOf(ui.lying(800, 400, .5, {x: 100, y: 0, k: 3}), 800)), [200, 800]);
});
test('the handle stays 24 points away from both edges of the screen', () => {
  assert.deepEqual(plain(ui.handleRoom([0, 412], 412)), [46, 366]);
  assert.deepEqual(plain(ui.handleRoom([0, 380], 380, {left: 16, wide: 412})), [30, 350], 'a frame that begins further in');
  assert.deepEqual(plain(ui.handleRoom([300, 500], 800)), [330, 470], 'a picture in the middle');
  assert.deepEqual(plain(ui.handleRoom([0, 800], 800, {beside: 60})), [90, 710], 'beside an arrow');
  assert.deepEqual(plain(ui.handleRoom([100, 130], 230)), [115, 115], 'a very narrow picture');
});
test('the handle stands low, below the names and above the sign with the scale', () => {
  near(ui.handleHigh({t: 0, h: 500}, 500), 360);
  assert.equal(ui.handleHigh({t: 0, h: 300}, 300, 64), 214);
  assert.equal(ui.handleHigh({t: 100, h: 60}, 260), 130, 'a low strip has it in the middle');
});
test('the line begins where it is and reaches the finger without a jump', () => {
  assert.equal(ui.pulled(100, 100, 37), 137);
  assert.deepEqual([0, 10, 46, 92, 200].map(d => ui.pulled(0, 46, d)), [0, 15, 69, 138, 246], 'from rest it catches up with the handle');
  assert.deepEqual([0, -92, -200].map(d => ui.pulled(412, 366, d)), [412, 274, 166], 'and from the other end');
  assert.equal(ui.pulled(20, 46, -10), 10, 'the other way there is nothing to catch up with');
  for (let d = 0, last = -1; d < 300; d++) { const now = ui.pulled(0, 46, d); assert.ok(now > last); last = now; }
});
test('a frame goes a little beyond the place, as far on every side, and stays on the picture', () => {
  const near4 = (m, want) => ['l', 't', 'r', 'b'].forEach((k, i) => near(m[k], want[i]));
  near4(ui.markOf({x: .4, y: .4, w: .2, h: .2}, 2), [.375, .35, .625, .65]);
  near4(ui.markOf({x: 0, y: .9, w: 1, h: .1}, 1), [0, .875, 1, 1]);
});
test('shapes agree within one percent', () => {
  assert.equal(ui.fits(1920 / 1080, 1920 / 1088), true);
  assert.equal(ui.fits(1216 / 832, 1216 / 840), true);
  assert.equal(ui.fits(1.5, 1.52), false);
  assert.equal(ui.fits(NaN, 1), false);
});
