'use strict';
// The versions of the written words in the card: what he reads, what is sent and what comes back.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/paper.js'), 'utf8').replaceAll('\r\n', '\n');
const pure = source.slice(source.indexOf('// BEGIN PURE'), source.indexOf('// END PURE'));
const words = [...fs.readFileSync(path.join(__dirname, '../board_ui/board.js'), 'utf8').replaceAll('\r\n', '\n').matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).find(text => text.includes('const penName=')); // The words for what goes on, which the whole page shares.
const page = new Function(words + '\nreturn {penName, writerDoes, doingOf};')();
const paper = new Function(words + pure + '\nreturn {howOf, changes, differs, letters, stateOf, roundOf, madeOf, brokeOff, textsFor, his};')();
const plan = new Function(fs.readFileSync(path.join(__dirname, '../board_ui/plan.js'), 'utf8').match(/BEGIN PURE\r?\n([\s\S]*?)\/\/ END PURE/)[1] + 'return {request, wishes};')();

test('the card and everything that shows a picture have the same words for the same state', () => {
  const {penName, writerDoes, doingOf} = page, plain = d => [d.says, d.short, d.of, d.pen, d.why];
  for (const [at, many, stage] of [[0, 1, '補寫畫面細節'], [0, 4, '補寫第 1 份，共 4 份'], [2, 4, '補寫第 3 份，共 4 份']]) {
    const name = penName(at, many);
    assert.deepEqual([doingOf(stage, {nth: at}), writerDoes({state: 'write', n: at}, many)].map(d => [d.says, d.pen]), [[name, at], [name, at]], stage);
    assert.equal(paper.stateOf({state: 'write', at, many}, 67), name + ' · 67 字', 'the card');
  }
  assert.deepEqual(plain(doingOf('補寫第 1 份，共 4 份')), ['補寫第 1 份，共 4 份', '補寫第 1 份', '共 4 份', 0, ''], 'its beginning is enough where there is little room');
  // Its letters know of the next text before the workbench is asked again. A stage that is ahead of them counts as well.
  assert.deepEqual([doingOf('補寫第 1 份，共 4 份', {heard: {n: 1}}).says, doingOf('補寫第 3 份，共 4 份', {heard: {n: 1}}).says], ['補寫第 2 份，共 4 份', '補寫第 3 份，共 4 份']);
  // The picture was sent while the card wrote: it says what the card says, and why it waits as long as that one waits.
  const sent = heard => plain(doingOf('等補寫寫完', {heard, many: 3}));
  assert.deepEqual([sent({state: 'write', n: 1}), sent({state: 'load', model: 'Qwen4', n: 0}).slice(0, 1), sent({state: 'wait', why: '顯示卡正在畫圖'}), sent(null)], [['補寫第 2 份，共 3 份', '補寫第 2 份', '共 3 份', 1, ''], ['載入 Qwen4'], ['等補寫寫完', '等補寫寫完', '', -1, '顯示卡正在畫圖'], ['等補寫寫完', '等補寫寫完', '', -1, '']]);
  // Nothing else is called writing, and a wait has its reason beside it.
  assert.deepEqual(['等待顯卡：另一個環境正在訓練', '取樣中', '檢查顯卡與工作佇列', '載入 Qwen4 · Basalt', '解碼中'].map(stage => plain(doingOf(stage)).filter(x => x !== '')), [['等待顯卡', '等待顯卡', -1, '另一個環境正在訓練'], ['繪製中', '繪製中', -1], ['準備中', '準備中', -1], ['載入 Qwen4 · Basalt', '載入 Qwen4', -1], ['解碼中', '解碼中', -1]]);
});

test('the head says what goes on, in few words', () => {
  const says = (state, n = 0, quiet = 0) => paper.stateOf(state, n, quiet);
  assert.equal(says({state: 'wait', text: '這張畫完就寫'}), '排隊中 · 這張畫完就寫');
  assert.equal(says({state: 'wait'}), '排隊中');
  assert.equal(says({state: 'load', model: 'Qwen4', seconds: 15}), '載入 Qwen4 · 約 15 秒');
  assert.equal(says({state: 'load'}), '載入模型', 'no seconds that nobody measured');
  assert.equal(says({state: 'look'}), '補寫中 · 正在看底圖');
  assert.equal(says({state: 'think'}), '補寫中 · 正在想');
  assert.equal(says({state: 'write'}, 1280), '補寫中 · 1,280 字');
  assert.equal(says({state: 'write'}, 1280, 1000), '補寫中 · 整理一下');
  assert.deepEqual([says({state: 'think', at: 1, many: 3}), says({state: 'write', at: 1, many: 3}, 67)], ['補寫第 2 份，共 3 份 · 正在想', '補寫第 2 份，共 3 份 · 67 字']);
  assert.equal(says({state: 'load', at: 1, many: 3, model: 'Qwen4 · Basalt'}), '載入 Qwen4 · Basalt');
  assert.deepEqual([{}, {round: 2, why: 'more'}, {round: 3, why: 'again'}, {round: 2, why: 'again', like: true}].map(paper.roundOf), ['', '接著寫第 2 段', '第 3 次，前一次不能用', '第 2 次，前一次和另一張太像']);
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
  assert.equal(paper.madeOf({how: 'first', texts: ['a', 'a'], alike: {1: 2}, seconds: 38}, 'Qwen4'), '第 2 張太像 · Qwen4 · 38 秒');
  assert.equal(paper.madeOf({how: 'hand', texts: ['a', 'a', 'a'], alike: {1: 0, 2: 0}}), '第 2、3 張太像', 'also when he changed another one of them');
});
test('a set that broke off says how much of it is there, and why', () => {
  const failed = '補寫失敗：本機模型服務沒有回應。', broke = v => paper.brokeOff({how: 'first', texts: ['a', 'b', null, null], ...v});
  assert.equal(broke({failed}), '寫好 2 / 4 份，第 3、4 份沒寫成：本機模型服務沒有回應。');
  assert.equal(broke({failed: failed + '舊的還在。', texts: ['a', 'b'], stayed: [1]}), '第 2 張沒改到：本機模型服務沒有回應。');
  assert.deepEqual([broke({}), broke({failed, texts: ['a', 'b']})], ['', ''], 'nothing failed, or the picture wrote its own words meanwhile');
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
test('the other pictures of a set are written from what is his own in a version', () => {
  const first = {id: 'a', how: 'first', sentence: '一碗拉麵', texts: ['一碗拉麵放在木桌上，旁邊有一雙筷子。', null]}, rows = [first], from = (v, id) => (rows.push(v = {id, sentence: '一碗拉麵', ...v}), v);
  const own = v => paper.his(v, id => rows.find(x => x.id === id), plan);
  assert.equal(own(first), '一碗拉麵', 'nothing of it is his but the sentence');
  assert.equal(own({...first, typed: '一碗拉麵，直式'}), '一碗拉麵，直式');
  const added = from({how: 'hand', from: 'a', texts: [first.texts[0] + '旁邊坐著外婆。', null]}, 'b');
  assert.equal(own(added), '一碗拉麵。旁邊坐著外婆。', 'the sentence, and what he put to it');
  const swapped = from({how: 'hand', from: 'a', texts: [first.texts[0].replace('木桌', '石桌'), null]}, 'c');
  assert.equal(own(swapped), swapped.texts[0], 'something of the writer went, so all of it counts');
  const longer = from({how: 'more', from: 'b', texts: [added.texts[0] + '窗外有一排路燈。', null]}, 'd');
  assert.equal(own(longer), '一碗拉麵。旁邊坐著外婆。', 'what the writer added stays with that picture');
  const hinted = from({how: 'hint', hint: '換成夜裡', from: 'a', texts: ['夜裡的一碗拉麵，桌上有一盞燈。']}, 'e');
  assert.equal(own(hinted), hinted.texts[0]);
  assert.equal(own(from({how: 'other', from: 'e', texts: ['拉麵冒著熱氣。']}, 'f')), '一碗拉麵', 'another way to write the sentence');
  const second = from({how: 'hand', from: 'g', texts: ['第一份。', '第二份，雪地。旁邊有狗。']}, 'h'); rows.push({id: 'g', how: 'first', sentence: '一碗拉麵', texts: ['第一份。', '第二份，雪地。']});
  assert.equal(own(second), '一碗拉麵。旁邊有狗。', 'also when he changed the second one');
  assert.equal(own({...added, from: 'gone'}), added.texts[0], 'the version before is not known here');
});
test('of a look only what he wanted of it is his own', () => {
  const first = {id: 'a', how: 'first', look: true, sentence: '', texts: ['陶碗的邊緣是細線，碗身平塗成灰色。']}, find = id => id === 'a' ? first : null, own = v => paper.his(v, find, plan);
  assert.equal(own(first), '');
  assert.match(own({id: 'b', how: 'hand', look: true, from: 'a', sentence: '', texts: ['陶碗的邊緣是細線，碗身平塗成綠色。']}), /^碗身平塗成綠色/);
  assert.equal(own({id: 'c', how: 'hint', hint: '線條粗一點', look: true, from: 'a', sentence: '', texts: ['陶碗的邊緣是粗線。']}), '線條粗一點');
});
