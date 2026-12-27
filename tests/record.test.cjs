'use strict';
// How a picture came about, as the page tells it. See board_ui/record.js and app/noctq_why.py.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/record.js'), 'utf8').replace(/\r\n/g, '\n');
const pure = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n');
const ui = vm.runInNewContext(pure + '\n;({sentBeside, saysWritten, saysDrawn, wayRows, originText, withOrigin, ORIGIN_MARK})', {});
const plain = value => JSON.parse(JSON.stringify(value));

const steps = [
  {kind: 'typed', typed: '狐狸看書'},
  {kind: 'words', for: 'write', typed: '狐狸看書', made: '一隻狐狸在雪地裡看書，月光很亮。', shared: 3, ahead: true, taken: ['另一條手臂垂著'], added: [], asked: [
    {model: 'Qwen4', system: {id: 4, name: '寫新圖的規則', chars: 2400}, user: '狐狸看書', pictures: 0, set: {temperature: .6, seed: 7}, answer: '壞的', end: 'ok', seconds: 1.24, used: false},
    {model: 'Qwen4', system: {id: 4, name: '寫新圖的規則', chars: 2400}, user: '狐狸看書', pictures: 1, set: {}, answer: '一隻狐狸在雪地裡看書，月光很亮。', end: 'ok', seconds: 11, used: true},
    {model: 'Qwen4', system: {id: 5, name: '再補細節的規則', chars: 900}, user: '更多', pictures: 0, set: {}, answer: '', end: 'stopped', seconds: 2}]},
  {kind: 'choices', list: [{what: 'steps', name: '步數', is: '完整 25 步', why: '畫新圖平常就用完整步數'}, {what: 'avoid', name: '不要出現', is: '只交給補寫', why: '加速時，繪圖模型不讀這一欄'}]},
  {kind: 'sent', text: 'x', negative: null, steps: 25, sampler: 'euler', schedule: 'simple', size: [1920, 1088], seed: 7, loras: [{file: 'styles\\ink.safetensors', strength: .8}]},
  {kind: 'result', state: 'done', seconds: 31.2, again: true},
  {kind: 'looked', points: [{want: '書', verdict: 'no', seen: '空的手', written: 'yes'}, {want: '狐狸', verdict: 'yes', seen: '狐狸'}], asked: []},
  {kind: 'redraw', next: 'b', itself: true, missed: [{want: '書'}]},
];

test('the rows of a picture stand in the order of time', () => {
  const rows = plain(ui.wayRows(steps, '一隻狐狸在雪地裡看書，月光很亮。'));
  assert.deepEqual(rows.map(r => [r.name, r.sum]), [
    ['補寫', 'Qwen4，1.2 秒，沒有採用'], ['再問一次', 'Qwen4，11 秒'], ['再補一段', 'Qwen4，2 秒，被停下了'], ['工作台整理補寫的字', '拿掉 1 處'],
    ['步數', '完整 25 步，畫新圖平常就用完整步數'], ['不要出現', '只交給補寫，加速時，繪圖模型不讀這一欄'], ['結果', '畫好了，31 秒，ComfyUI 中途重開，所以又送了一次'], ['看圖核對', '1 項有，1 項沒有'], ['另外再畫一張', '因為漏了書']]);
  assert.deepEqual(rows[0].parts, [['給它的內容', '狐狸看書'], ['它的回答', '壞的'], ['設定', '溫度 0.6，種子 7']]); assert.equal(rows[0].rule.id, 4); assert.equal(rows[0].off, true);
  assert.deepEqual(rows[1].parts, [['給它的內容', '狐狸看書'], ['附的圖', '1 張'], ['它的回答', '就是上面補寫後的字。']], 'the same words do not stand there twice');
  assert.deepEqual(rows[7].parts, [['看到的', '書：沒有，看到的是空的手。送出的字裡有寫\n狐狸：有']]);
  assert.equal(new Set(rows.map(r => r.key)).size, rows.length); assert.deepEqual(plain(ui.wayRows([])), []);
});

test('one line says who wrote the words, and one how the picture was drawn', () => {
  assert.equal(ui.saysWritten(steps), 'Qwen4，14 秒，問了 3 次，先寫好了，直接拿來用，和另外 2 張共用');
  assert.equal(ui.saysWritten([{kind: 'words', asked: [], lost: true}]), '這段補寫的過程沒有留下'); assert.equal(ui.saysWritten([]), '');
  assert.equal(ui.saysDrawn(steps[3]), '25 步，euler · simple，1920 × 1088，種子 7，LoRA ink，強度 0.8'); assert.equal(ui.saysDrawn({steps: 8, seed: 1}, true), '加速 8 步，種子 1'); assert.equal(ui.saysDrawn(null), '');
});

test('only what the workbench added is told once more', () => {
  assert.deepEqual(plain(ui.sentBeside('一隻狐狸。\n整張畫面的畫風：水彩', '一隻狐狸。')), ['整張畫面的畫風：水彩']);
  assert.deepEqual(plain(ui.sentBeside('一隻狐狸，沒有雨傘', '一隻狐狸')), ['沒有雨傘']); assert.deepEqual(plain(ui.sentBeside('一隻狐狸', '一隻狐狸')), []);
});

test('a diagnosis gets the story of each version once, and the rules once', () => {
  const one = {written: {by: 'Qwen4', asked: 2, unused: 1}, taken: ['垂著的手'], extra: ['畫面中必須清楚看到：書。'], choices: ['步數：加速 8 步（你選了加速）'], missed: [['書', 'no'], ['月亮', 'yes'], ['狗', 'unsure']]};
  const found = {records: {a: one, b: one, c: {choices: ['步數：完整 25 步']}}, rules: [{name: '寫新圖的規則', text: '測試的指示', used: ['a', 'b']}, {name: '不在這裡', text: '別的', used: ['x']}]};
  const versions = [{id: 'a', tag: '1'}, {id: 'b', tag: '2'}, {id: 'c', tag: '4'}, {id: 'd', tag: '5'}], text = ui.originText(found, versions);
  assert.ok(text.includes('第 1、2 張\n補寫：Qwen4，問了 2 次，其中 1 次沒有採用。\n工作台從補寫拿掉的：「垂著的手」\n送出時多加的：「畫面中必須清楚看到：書。」\n決定：步數：加速 8 步（你選了加速）。\n漏掉的：書，送出的字裡沒寫；月亮，送出的字裡有寫；狗，送出的字裡不確定有沒有寫。'), text);
  assert.ok(text.includes('第 4 張\n決定：步數：完整 25 步。') && !text.includes('第 5 張')); assert.ok(text.includes('〈寫新圖的規則〉用在第 1、2 張\n測試的指示') && !text.includes('別的'));
  const short = ui.originText(found, versions, false); assert.ok(!short.includes('測試的指示') && !short.includes('補寫的指示')); assert.equal(ui.originText(null, versions), ''); assert.equal(ui.originText({records: {}}, versions), '');
  // What is kept has the mark, and what is sent has the text. Without a record nothing is left of it.
  const kept = '前面\n\n' + ui.ORIGIN_MARK + '\n\n後面'; assert.equal(ui.withOrigin(kept, '花了 $& 元'), '前面\n\n花了 $& 元\n\n後面'); assert.equal(ui.withOrigin(kept, ''), '前面\n\n後面'); assert.equal(ui.withOrigin('沒有記號', 'x'), '沒有記號');
});
