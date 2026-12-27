'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/paper.js'), 'utf8').replaceAll('\r\n', '\n');
const pure = source.slice(source.indexOf('// BEGIN PURE'), source.indexOf('// END PURE'));
const paper = new Function(pure + '\nreturn {howOf, changes, differs, letters, stateOf, roundOf, madeOf, textsFor};')();

test('the head says what goes on, in few words', () => {
  const says = (state, n = 0, quiet = 0) => paper.stateOf(state, n, quiet);
  assert.equal(says({state: 'wait', text: '這張畫完就寫'}), '排隊中 · 這張畫完就寫');
  assert.equal(says({state: 'wait'}), '排隊中');
  assert.equal(says({state: 'load', model: 'Qwen4', seconds: 15}), '載入 Qwen4 · 約 15 秒');
  assert.equal(says({state: 'load'}), '載入模型', 'no seconds that nobody measured');
  assert.equal(says({state: 'look'}), '正在看底圖');
  assert.equal(says({state: 'think'}), '正在想');
  assert.equal(says({state: 'write'}, 1280), '正在寫 · 1,280 字');
  assert.equal(says({state: 'write'}, 1280, 1000), '整理一下');
  assert.deepEqual([says({state: 'think', at: 1, many: 3}), says({state: 'write', at: 1, many: 3}, 67)], ['第 2 / 3 份 · 正在想', '第 2 / 3 份 · 67 字']);
  assert.deepEqual([{}, {round: 2, why: 'more'}, {round: 3, why: 'again'}].map(paper.roundOf), ['', '接著寫第 2 段', '第 3 次，前一次不能用']);
});
test('a version says how it came about', () => {
  assert.deepEqual([{how: 'first'}, {how: 'other'}, {how: 'hint', hint: '改成夜景'}, {how: 'hint'}, {how: 'more'}, {how: 'hand'}, {how: 'half'}, {how: 'auto'}, {how: 'new kind'}].map(paper.howOf),
    ['第一次', '換一種', '「改成夜景」', '第一次', '接著寫長', '你改過', '停在一半', '自動寫的', '第一次']);
});
test('a version says who wrote it, how long it took and what stayed', () => {
  assert.equal(paper.madeOf({how: 'first', texts: ['a'], seconds: 38, rounds: 2}, 'Qwen4'), 'Qwen4 · 38 秒 · 寫了 2 輪');
  assert.equal(paper.madeOf({how: 'first', texts: ['a', 'b'], seconds: 38, rounds: 2}, 'Qwen4'), 'Qwen4 · 38 秒', 'one round for each text');
  assert.equal(paper.madeOf({how: 'hint', texts: ['a', 'b', 'c'], stayed: [1, 2]}), '第 2、3 張沒改到');
  assert.equal(paper.madeOf({how: 'hand', texts: ['a'], seconds: 38}, 'Qwen4'), '', 'he did it himself');
});
test('what differs is marked, and nothing is lost', () => {
  const old = '一艘綠色的小船，停在湖邊。遠處是山。', now = '一艘藍色的小船，停在湖邊。遠處是山。';
  const parts = paper.changes(now, old);
  assert.equal(parts.map(p => p.text).join(''), now);
  assert.deepEqual(parts.filter(p => p.fresh).map(p => p.text), ['一艘藍色的小船，']);
  assert.equal(paper.changes('全部都是新的字，一句也不留。', old).some(p => p.fresh), false, 'a mark on everything says nothing');
  assert.equal(paper.changes(now).some(p => p.fresh), false);
  assert.equal(paper.differs(now, old), '一艘藍色的小船');
  assert.equal(paper.differs(old, old), old);
  for (const text of ['', '，，。', 'no marks at all', '一句\n\n兩句']) assert.equal(paper.changes(text, old).map(p => p.text).join(''), text);
});
test('a set gets as many texts as pictures', () => {
  assert.deepEqual(paper.textsFor(['a', 'b'], 4, true, 0), ['a', 'b', null, null]);
  assert.deepEqual(paper.textsFor(['a', 'b', 'c'], 2, true, 0), ['a', 'b']);
  assert.deepEqual(paper.textsFor(['a', 'b'], 3, false, 1), ['b'], 'the same words for all are those on the page');
  assert.deepEqual(paper.textsFor(['a', null], 1, true, 1), ['a']);
});
