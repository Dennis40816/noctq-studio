'use strict';
// The sentences about what stands in front of what. See board_ui/places.js.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../board_ui/places.js'), 'utf8').match(/BEGIN PURE\r?\n([\s\S]*?)\/\/ END PURE/)[1];
const {lines, withLines, joined, nearer, mark} = new Function(source + 'return {lines,withLines,joined,nearer,mark};')();

const place = (...things) => ({things: things.map(t => typeof t === 'string' ? {name: t, how: 'part', seen: ''} : {how: 'part', seen: '', ...t})});
const names = rows => rows.map(r => r.things.map(t => t.name).join('>'));

test('the sentences that were measured', () => {
  assert.equal(lines([place('藍色花瓶', {name: '黃色檸檬', seen: '從花瓶旁邊露出來的半顆'})]),
    '最靠近觀看者的是藍色花瓶，整個都看得到。藍色花瓶在黃色檸檬的前面。黃色檸檬有一部分被藍色花瓶擋住，只看得到從花瓶旁邊露出來的半顆，被擋住的部分不畫出來。');
  const three = '最靠近觀看者的是紅色腳踏車，整個都看得到。紅色腳踏車在大樹的前面。大樹在白色的房子的前面。白色的房子有一部分被大樹擋住，只看得到左右兩側的牆面，被擋住的部分不畫出來。';
  assert.equal(lines([place('紅色腳踏車', '大樹', {name: '白色的房子', seen: '左右兩側的牆面'})]), three, 'three things at one place');
  assert.equal(lines([place('紅色腳踏車', '大樹'), place('大樹', {name: '白色的房子', seen: '左右兩側的牆面'})]), three, 'and the same at two places');
  assert.equal(lines([place('紙箱', {name: '白色小貓', how: 'inside'})]), '最靠近觀看者的是紙箱，整個都看得到。紙箱的裡面是白色小貓。');
  assert.equal(lines([place('男子的身體', {name: '他的右手', how: 'all', seen: '手指'})]), '最靠近觀看者的是男子的身體，整個都看得到。男子的身體在他的右手的前面。他的右手被男子的身體整個擋住，不畫出來。');
});

test('without two things the request stays as it is', () => {
  for (const rows of [undefined, null, [], [place('花瓶', '')], [place('貓', ' 貓。')], ['x', null, {things: 'x'}, {things: [null]}]]) assert.equal(withLines('一顆檸檬。', rows), '一顆檸檬。');
  assert.equal(withLines('一顆檸檬。', [place('花瓶。', '', ' 檸檬 ')]), '一顆檸檬。\n最靠近觀看者的是花瓶，整個都看得到。花瓶在檸檬的前面。', 'an empty line between two things is no thing');
  assert.equal(withLines('', [place('花瓶', '檸檬')]), '');
});

test('what is found never turns round what somebody put in order', () => {
  const mine = [place('檸檬', '花瓶'), place('', '')];
  assert.deepEqual(names(joined(mine, [place('花瓶', '杯子', '檸檬'), place('桌子', {name: '貓', how: 'all'}), place('檸檬', '書')])), ['檸檬>花瓶', '桌子>貓', '檸檬>書']);
});

test('one step nearer', () => {
  const row = place('a', {name: 'b', how: 'inside', seen: 'half'}, {name: 'c', how: 'all'}, {name: 'd', seen: 'top'}).things;
  assert.deepEqual(nearer(row, 2).map(t => [t.name, t.how, t.seen]), [['a', 'part', ''], ['c', 'inside', ''], ['b', 'all', ''], ['d', 'part', '']]);
  assert.deepEqual(nearer(row, 1).map(t => t.name), ['b', 'a', 'c', 'd']); assert.deepEqual(nearer(row, 0), row); assert.equal(row[1].name, 'b', 'the old list stays');
  assert.deepEqual([mark(0), mark(19), mark(20)], ['①', '⑳', '21']);
});
