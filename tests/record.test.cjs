'use strict';
// How a picture came about, as the page tells it. See board_ui/record.js and app/noctq_why.py.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/record.js'), 'utf8').replace(/\r\n/g, '\n');
const pure = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n');
const ui = vm.runInNewContext(pure + '\n;({sentBeside, saysWritten, saysDrawn, wayRows, saysSize, originText, withOrigin, ORIGIN_MARK})', {});
const plain = value => JSON.parse(JSON.stringify(value));

const steps = [
  {kind: 'typed', typed: '狐狸看書'},
  {kind: 'words', for: 'write', typed: '狐狸看書', made: '一隻狐狸在雪地裡看書，月光很亮。', shared: 2, ahead: true, taken: ['另一條手臂垂著'], added: [], asked: [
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
    ['補寫', 'Qwen4，1.2 秒，沒有採用'], ['再問一次', 'Qwen4，11 秒'], ['再補一段', 'Qwen4，2 秒，已停止'], ['工作台整理補寫的字', '拿掉 1 處'],
    ['步數', '完整 25 步，畫新圖平常就用完整步數'], ['不要出現', '只交給補寫，加速時，繪圖模型不讀這一欄'], ['結果', '畫好了，31 秒，ComfyUI 中途重開，所以又送了一次'], ['看圖核對', '1 項有，1 項沒有：書'], ['另外再畫一張', '因為漏了書']]);
  assert.deepEqual(rows[0].parts, [['給它的內容', '狐狸看書'], ['它的回答', '壞的'], ['設定', '溫度 0.6，種子 7']]); assert.equal(rows[0].rule.id, 4); assert.equal(rows[0].off, true);
  assert.deepEqual(rows[1].parts, [['給它的內容', '狐狸看書'], ['附的圖', '1 張'], ['它的回答', '就是上面補寫後的字。', '一隻狐狸在雪地裡看書，月光很亮。']], 'the same words do not stand there twice, and a copy takes the answer itself');
  assert.deepEqual(rows[7].parts, [['看到的', '書：沒有，看到的是空的手。送出的字裡有同樣的字\n狐狸：有']]); assert.equal(rows[7].looked, true);
  assert.equal(new Set(rows.map(r => r.key)).size, rows.length); assert.deepEqual(plain(ui.wayRows([])), []);
});

test('the comparison with the request says what it changed, what not, and why', () => {
  const asked = [{system: {id: 9, name: '校對描述的規則', chars: 1583}, user: 'Request: 杯子', answer: '{"problems": []}', end: 'ok', used: true, model: 'Qwen4', seconds: 4}], step = more => plain(ui.wayRows([{kind: 'words', for: 'write', made: 'a', asked: []}, {kind: 'words', for: 'proof', typed: 'a', made: 'b', asked, ...more}]));
  const [question, own] = step({used: [{quote: '藍色的杯子', why: '杯子是紅色', instead: '紅色的杯子'}], unused: [{quote: '三隻貓', why: 'x', instead: '', because: '描述裡沒有這句'}]});
  assert.deepEqual([question.name, question.rule.id, question.parts.map(p => p[0]), own.name, own.sum], ['校對描述', 9, ['給它的內容', '它的回答'], '照校對的結果換字', '換了 1 處，1 處沒有換']);
  assert.deepEqual(own.parts, [['換了的', '「藍色的杯子」\n換成「紅色的杯子」\n原因：杯子是紅色'], ['沒有換的', '「三隻貓」\n拿掉\n原因：x\n沒有換：描述裡沒有這句']]);
  assert.equal(step({used: [], unused: []})[1].sum, '沒有要改的');
  const twice = [{...asked[0], used: false}, {...asked[0], used: false}], failed = [['校對描述', 'Qwen4，4 秒，沒有採用'], ['再問一次', 'Qwen4，4 秒，沒有採用']];
  assert.deepEqual(step({failed: 'unread', asked: twice}).map(r => [r.name, r.sum]), [...failed, ['照校對的結果換字', '回答讀不懂，描述維持原樣']]);
  assert.deepEqual(step({failed: 'ended', asked: [{...twice[0], end: 'failed'}]}).map(r => [r.name, r.sum]), [['校對描述', 'Qwen4，4 秒，沒有問成'], ['照校對的結果換字', '校對沒有完成，描述維持原樣']]);
  assert.deepEqual(step({asked: [twice[0], {...twice[1], end: 'stopped'}]}).map(r => r.name), ['校對描述', '再問一次'], 'somebody stopped it, so nothing was found out');
  assert.deepEqual(step({used: [], unused: [{quote: '三隻貓', why: 'x', because: '回答裡少了要換的句子'}, {because: '回答裡少了要換的句子'}]})[1].parts, [['沒有換的', '「三隻貓」\n原因：x\n沒有換：回答裡少了要換的句子\n\n沒有換：回答裡少了要換的句子']], 'nobody wanted this one to go');
});

test('the comparison is no try of the writer', () => {
  const q = (seconds, more) => ({model: 'Qwen4', seconds, end: 'ok', used: true, ...more}), write = {kind: 'words', for: 'write', made: 'a', asked: [q(10)]}, proof = {kind: 'words', for: 'proof', typed: 'a', made: 'b', asked: [q(4, {used: false}), q(3)], used: [], unused: []};
  assert.equal(ui.saysWritten([write, proof]), 'Qwen4，10 秒，校對 7 秒'); assert.equal(ui.saysWritten([{...write, asked: [q(10), q(5)]}, proof]), 'Qwen4，15 秒，問了 2 次，校對 7 秒');
  const told = more => ui.originText({records: {a: {written: {by: 'Qwen4', asked: 1, unused: 0}, proofed: more}}}, [{id: 'a', tag: 1}]).split('\n').slice(-1)[0];
  assert.equal(told({changed: [['深紅色', '深綠色'], ['三隻貓', '']]}), '補寫之後和我寫的句子比過，換掉的：「深紅色」換成「深綠色」；「三隻貓」拿掉。');
  assert.equal(told({changed: []}), '補寫之後和我寫的句子比過，沒有換字。'); assert.equal(told({failed: true}), '補寫之後要和我寫的句子比對，沒有成功，所以沒有換字。');
});

test('a row says what the picture model got, what a failed look left, and why a picture was drawn again', () => {
  const sums = list => plain(ui.wayRows(list)).map(r => [r.name, r.sum]);
  assert.deepEqual(sums([{kind: 'sent', cfg: 4, denoise: .55, pictures: 1, more: ['ModelSamplingAuraFlow']}]), [['送進繪圖模型', 'CFG 4，重畫強度 0.55，附 1 張圖，加上 ModelSamplingAuraFlow']]);
  assert.deepEqual(sums([{kind: 'looked', failed: true, asked: [{model: 'Qwen4', answer: '好', end: 'ok', used: false}]}]), [['看圖核對', '沒有結果，模型的回答不能用'], ['核對時問模型', 'Qwen4，沒有採用']]);
  assert.deepEqual(sums([{kind: 'places', asked: [{model: 'Qwen4', answer: '1,2', end: 'ok'}]}]), [['找誰在前面', 'Qwen4']]);
  assert.deepEqual(sums([{kind: 'redraw', itself: true, broken: 'unchanged'}, {kind: 'redraw', itself: true, broken: 'black'}, {kind: 'redraw'}]).map(r => r[1]), ['因為這張看不出有改動', '因為這張畫壞了', '你要再畫一張']);
  assert.deepEqual(plain(ui.wayRows([{kind: 'words', for: 'write', made: 'a', asked: []}, {kind: 'words', for: 'write', again: true, made: 'b', asked: []}])).map(r => [r.name, r.sum]), [['再寫一份', '前一份和同一批的另一張太像']]);
  const again = plain(ui.wayRows([{kind: 'words', for: 'write', asked: [{system: {id: 1, name: '寫新圖的規則'}, answer: 'a', end: 'ok'}]}, {kind: 'words', for: 'write', asked: [{system: {id: 2, name: '照意見改寫的規則'}, answer: 'b', end: 'failed', error: 'TimeoutError'}]}]));
  assert.deepEqual(again.map(r => r.name), ['補寫', '照意見改寫']); assert.deepEqual(again[1].parts.at(-1), ['出錯的種類', 'TimeoutError']);
});

test('words that several pictures share are counted as the server counts them', () => {
  const says = (step, batch) => ui.saysWritten([...batch ? [{kind: 'typed', batch}] : [], {kind: 'words', for: 'write', made: 'x', asked: [], ...step}]);
  assert.equal(says({shared: 1}), '和另外 1 張共用'); assert.equal(says({shared: 0}), '');
  assert.equal(says({ahead: true}), '先寫好了，直接拿來用'); assert.equal(says({ahead: true}, [2, 3]), '和前面的圖一起寫的'); assert.equal(says({ahead: true, shared: 2}, [3, 3]), '和另外 2 張共用', 'the words of a batch were not written ahead');
  assert.equal(ui.saysWritten([{kind: 'words', for: 'write', made: 'x', asked: [], shared: 1}, {kind: 'words', for: 'gaps', asked: [{model: 'other'}]}]), '和另外 1 張共用', 'the gaps of a style are no writer of the words');
});

test('a picture that was made larger or cut says both sizes', () => {
  assert.equal(ui.saysSize([1536, 864], [1920, 1080], true), '先畫 1536 × 864，再放大到 1920 × 1080'); assert.equal(ui.saysSize([1920, 1088], [1920, 1080], true), '先畫 1920 × 1088，再裁成 1920 × 1080');
  assert.equal(ui.saysSize([1024, 1024], [1920, 1080]), '畫的時候 1024 × 1024，成品 1920 × 1080', 'an edit is put back into its picture'); assert.equal(ui.saysSize([800, 600], [800, 600], true), '800 × 600'); assert.equal(ui.saysSize([800, 600]), '800 × 600');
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
  const one = {written: {by: 'Qwen4', asked: 2, unused: 1}, taken: ['垂著的手'], extra: ['畫面中必須清楚看到：書。'], choices: ['步數：加速 8 步（你選了加速）'], missed: [['書', 'no'], ['月亮', 'yes']]};
  const found = {records: {a: one, b: one, c: {choices: ['步數：完整 25 步']}}, rules: [{name: '寫新圖的規則', text: '測試的指示', used: ['a', 'b']}, {name: '不在這裡', text: '別的', used: ['x']}]};
  const versions = [{id: 'a', tag: '1'}, {id: 'b', tag: '2'}, {id: 'c', tag: '4'}, {id: 'd', tag: '5'}], text = ui.originText(found, versions);
  assert.ok(text.includes('第 1、2 張\n補寫：Qwen4，問了 2 次，其中 1 次沒有採用。\n工作台從補寫拿掉的：「垂著的手」\n送出時多加的：「畫面中必須清楚看到：書。」\n決定：步數：加速 8 步（你選了加速）。'), text);
  // Letters that were compared are no fact about the meaning, so they stand by themselves.
  const [facts, letters] = text.split('【漏掉的東西有沒有寫到】'); assert.ok(facts.includes('這是工作台記下的事實') && !facts.includes('月亮')); assert.ok(letters.includes('所以這一段不是事實') && letters.includes('第 1、2 張：書，沒有找到同樣的字；月亮，有同樣的字。'), letters);
  assert.ok(ui.originText({records: {a: {unseen: true}}}, versions).includes('看圖核對沒有結果。'));
  assert.ok(text.includes('第 4 張\n決定：步數：完整 25 步。') && !text.includes('第 5 張')); assert.ok(text.includes('〈寫新圖的規則〉用在第 1、2 張\n測試的指示') && !text.includes('別的'));
  const short = ui.originText(found, versions, false); assert.ok(!short.includes('測試的指示') && !short.includes('補寫的指示')); assert.equal(ui.originText(null, versions), ''); assert.equal(ui.originText({records: {}}, versions), '');
  // What is kept has the mark, and what is sent has the text. Without a record nothing is left of it.
  const kept = '前面\n\n' + ui.ORIGIN_MARK + '\n\n後面'; assert.equal(ui.withOrigin(kept, '花了 $& 元'), '前面\n\n花了 $& 元\n\n後面'); assert.equal(ui.withOrigin(kept, ''), '前面\n\n後面'); assert.equal(ui.withOrigin('沒有記號', 'x'), '沒有記號');
});

test('rules that are nearly the same go to the model once, with the lines that differ', () => {
  const base = Array.from({length: 12}, (_, n) => `第 ${n + 1} 條：這是一條測試用的指示。`), rule = (name, chars, used) => ({name, text: [...base, `長度：寫 ${chars} 字。`].join('\n'), used});
  const ids = ['a', 'b', 'c', 'd'], found = {records: Object.fromEntries(ids.map(id => [id, {choices: ['步數：完整 25 步']}])), rules: [rule('寫新圖的規則', 100, ['a']), rule('寫新圖的規則', 200, ['b']), rule('寫新圖的規則', 100, ['c']), {name: '寫新圖的規則', text: '完全不同的一份。', used: ['d']}, {name: '改圖的規則', text: base.join('\n'), used: ['a']}]};
  const text = ui.originText(found, ids.map((id, n) => ({id, tag: String(n + 1)}))), count = part => text.split(part).length - 1;
  assert.equal(count('第 5 條'), 2, 'one whole copy for each name'); assert.ok(text.includes('〈寫新圖的規則〉用在第 1、3 張\n第 1 條'), 'the very same text is told of both versions');
  assert.ok(text.includes('〈寫新圖的規則〉用在第 2 張時，只有這幾行不同：\n長度：寫 200 字。'), text); assert.ok(!text.includes('沒有這幾行'), 'a line that was only changed is not told as missing');
  assert.ok(text.includes('〈寫新圖的規則〉用在第 4 張\n完全不同的一份。'), 'one that has little in common stays whole');
});
