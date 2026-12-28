'use strict';
// The arithmetic of the line over a changed picture, see board_ui/curtain.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/curtain.js'), 'utf8').replace(/\r\n/g, '\n');
const pure = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n');
const ui = vm.runInNewContext(pure + '\n;({lying, movedBy, spanOf, within, restOf, handleRoom, highRoom, handleHigh, nameLies, pulled, fits})');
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
test('near its edge the line goes to rest, on a narrow picture only very near', () => {
  assert.equal(ui.restOf([0, 412]), 24);
  near(ui.restOf([373, 470.5]), 11.7);
});
test('the handle stands low, below the names and above the sign with the scale', () => {
  near(ui.handleHigh({t: 0, h: 500}, 500), 360);
  assert.equal(ui.handleHigh({t: 0, h: 300}, 300, [], {foot: 64}), 214);
  assert.equal(ui.handleHigh({t: 100, h: 60}, 260), 130, 'a low strip has it in the middle');
  assert.deepEqual(plain(ui.highRoom({t: 0, h: 600}, 600, {low: true})), [62, 538], 'above a name at the foot');
});
test('the handle meets no small place on its way, and stays where it is for a large one', () => {
  const pic = {t: 0, h: 600}, free = (y, p) => y + 22 <= p.t || y - 22 >= p.b, frame = (l, t, r, b) => ({l, t, r, b});
  const cup = frame(180, 404, 240, 466), box = frame(20, 380, 80, 440);
  for (const places of [[cup], [box], [cup, box]]) { const y = ui.handleHigh(pic, 600, places); assert.ok(places.every(p => free(y, p)), y + ' lies on one of them'); assert.ok(y > 62 && y < 570); }
  assert.equal(ui.handleHigh(pic, 600, [cup]), 380, 'no further than it has to: above it, for the way down is longer');
  assert.equal(ui.handleHigh(pic, 600, [frame(180, 410, 240, 440)]), 464, 'or below it');
  assert.ok(free(ui.handleHigh(pic, 600, [frame(120, 375, 250, 488)]), frame(120, 375, 250, 488)), 'the frame of a cup on a large screen is wider than the cup, and the handle would hide half of it');
  near(ui.handleHigh(pic, 600, [frame(100, 100, 300, 560)]), 432, 'a person is not hidden by it');
  near(ui.handleHigh(pic, 600, [frame(100, 40, 200, 90)]), 432, 'nor what lies elsewhere');
  const wall = [[70, 130], [170, 230], [270, 330], [370, 430], [470, 530]].map(([t, b]) => frame(40, t, 90, b)), y = ui.handleHigh(pic, 600, wall);
  assert.ok(y >= 62 && y <= 570, 'with places everywhere it still stands on the picture');
});
test('a name goes to the foot of the picture when it would lie on what changed', () => {
  const size = [55, 24], span = [0, 412], high = [100, 400], lies = (side, ...places) => ui.nameLies(side, size, span, high, places), sun = {l: 350, t: 104, r: 405, b: 150}, sign = {l: 6, t: 108, r: 120, b: 140}, foot = {l: 340, t: 360, r: 400, b: 399};
  assert.deepEqual([lies(0), lies(1)], [0, 0], 'nothing there');
  assert.deepEqual([lies(0, sun), lies(1, sun)], [0, 1], 'only the one at its side');
  assert.deepEqual([lies(0, sun, sign), lies(1, sun, sign)], [1, 1]);
  assert.deepEqual([lies(0, sun, foot), lies(1, sun, foot)], [0, 2], 'both corners are taken');
  assert.equal(ui.nameLies(1, [0, 0], span, high, [sun]), 0, 'a name that is not shown');
});
test('the line begins where it is and reaches the finger without a jump', () => {
  assert.equal(ui.pulled(100, 100, 37), 137);
  assert.deepEqual([0, 10, 46, 92, 200].map(d => ui.pulled(0, 46, d)), [0, 15, 69, 138, 246], 'from rest it catches up with the handle');
  assert.deepEqual([0, -92, -200].map(d => ui.pulled(412, 366, d)), [412, 274, 166], 'and from the other end');
  assert.equal(ui.pulled(20, 46, -10), 10, 'the other way there is nothing to catch up with');
  for (let d = 0, last = -1; d < 300; d++) { const now = ui.pulled(0, 46, d); assert.ok(now > last); last = now; }
});
test('shapes agree within one percent', () => {
  assert.equal(ui.fits(1920 / 1080, 1920 / 1088), true);
  assert.equal(ui.fits(1216 / 832, 1216 / 840), true);
  assert.equal(ui.fits(1.5, 1.52), false);
  assert.equal(ui.fits(NaN, 1), false);
});
