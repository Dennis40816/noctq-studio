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
const paper = new Function(words + pure + '\nreturn {howOf, changes, differs, letters, stateOf, roundOf, madeOf, brokeOff, textsFor, his, meant, byHand, toldOf, news};')();
const plan = new Function(fs.readFileSync(path.join(__dirname, '../board_ui/plan.js'), 'utf8').match(/BEGIN PURE\r?\n([\s\S]*?)\/\/ END PURE/)[1] + 'return {request, wishes, measure};')();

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
test('the words that he changed by hand are known, also in a version that goes on from his', () => {
  const rows = [{id: 'a', how: 'first', texts: ['a0', 'a1', null]}, {id: 'b', how: 'hand', from: 'a', texts: ['a0', 'mine', null]}], find = id => rows.find(v => v.id === id) ?? null, hand = v => paper.byHand({id: 'x', ...v}, find);
  assert.deepEqual(paper.byHand(rows[0], find), [false, false, false]);
  assert.deepEqual(hand({how: 'hand', from: 'a', texts: ['a0', 'mine', 'a2']}), [false, true, false], 'a model filled the empty place');
  assert.deepEqual(hand({how: 'hand', from: 'b', texts: ['mine too', 'mine', null]}), [true, true, false], 'two changes, one after the other');
  assert.deepEqual(hand({how: 'auto', from: 'b', texts: ['new0', 'mine', 'new2']}), [false, true, false], 'the others were written again');
  assert.deepEqual([hand({how: 'more', from: 'b', texts: ['a0 more', 'mine and more', null]}), hand({how: 'hint', from: 'b', texts: ['other', 'other', null]})], [[false, true, false], [false, false, false]], 'his words are in the longer ones, and not in those that were written over');
  assert.deepEqual(hand({how: 'hand', from: 'gone', texts: ['x']}), [true], 'never taken for the words of a model');
  assert.equal(paper.his({how: 'auto', from: 'b', sentence: '桌子', texts: ['new0', 'mine', 'new2']}, id => id === 'b' ? {how: 'hand', from: 'a', sentence: '桌子', texts: ['a0', '一張紅桌子。', null]} : {how: 'first', sentence: '桌子', texts: ['a0', '一張桌子。', null]}, plan).includes('紅'), true, 'what he changed still counts for the others');
});
test('a new text of the model is not his because it begins with the sentence, which is all that he had left', () => {
  const sentence = '一張桌子', rows = [{id: 'a', how: 'first', sentence, texts: ['一張桌子，上面有書。']}, {id: 'b', how: 'hand', from: 'a', sentence, texts: [sentence]}, {id: 'c', how: 'hand', from: 'a', sentence, texts: ['一張桌子，上面有我的書。']}];
  const hand = v => paper.byHand({id: 'x', sentence, ...v}, id => rows.find(v => v.id === id) ?? null)[0];
  for (const how of ['first', 'other', 'auto', 'half', 'hint']) assert.equal(hand({how, from: 'b', texts: ['一張桌子\n窗邊有花。']}), false, how);
  for (const how of ['first', 'other', 'auto']) assert.equal(hand({how, from: 'c', texts: [rows[2].texts[0] + '窗邊有花。']}), false, how + ' begins anew');
  for (const how of ['more', 'half', 'hint']) assert.equal(hand({how, from: 'c', texts: [rows[2].texts[0] + '窗邊有花。']}), true, how + ' goes on from his');
  for (const how of ['first', 'other', 'auto', 'half', 'hint']) assert.equal(hand({how, from: 'c', texts: rows[2].texts}), true, how + ' did not reach his');
});
test('what must not appear was told to the writer of a text or not', () => {
  const v = {avoid: '杯子、文字', older: {1: '杯子'}, texts: ['a', 'b']};
  assert.deepEqual([paper.toldOf(v, 0), paper.toldOf(v, 1), paper.toldOf({texts: ['a']}, 0)], ['杯子、文字', '杯子', '']);
  assert.deepEqual([paper.news('杯子、文字', '杯子'), paper.news('文字，杯子', '杯子、文字'), paper.news('杯子', '杯子、文字'), paper.news('', '杯子'), paper.news('blurry, Text, 傘', '', 'blurry, text'), paper.news('blurry, Text', '', 'blurry, text')], [true, false, false, false, true, false]);
});
test('the finished picture is compared with what he means, and not with a fact that he changed by hand', () => {
  const SENTENCE = '小店招牌寫著「晨光」', CARD = '一家小店。招牌寫著「晨光」。門口有盆栽。', MINE = CARD.replace('晨光', '晨曦'), rows = [], add = v => (rows.push(v = {sentence: SENTENCE, ...v}), v);
  const means = (v, n = 0) => paper.meant(v, n, id => rows.find(x => x.id === id), plan);
  assert.equal(means(add({id: 'a', how: 'first', texts: [CARD, CARD]})), SENTENCE, 'the words of the writer are not his');
  assert.equal(means(add({id: 'b', how: 'hand', from: 'a', texts: [MINE, CARD]})), MINE, 'something of the writer went, so all of it counts');
  assert.equal(means(rows[1], 1), SENTENCE, 'the other picture of the set');
  assert.equal(means(add({id: 'c', how: 'hand', from: 'a', texts: [CARD + '旁邊有一隻貓。', CARD]})), SENTENCE + '。旁邊有一隻貓。', 'what he put to it, and his sentence');
  assert.equal(means(add({id: 'd', how: 'more', from: 'b', texts: [MINE + '天空很藍。', CARD]})), MINE, 'written on from his');
  assert.equal(means(add({id: 'e', how: 'auto', from: 'b', texts: [MINE, '另一份。']})), MINE, 'the others were written again');
  assert.equal(means(rows[4], 1), SENTENCE);
  assert.equal(means(add({id: 'f', how: 'other', from: 'b', texts: ['全新的一份。', CARD]})), SENTENCE, 'written anew from the sentence');
  assert.equal(means(add({id: 'g', how: 'hint', from: 'a', texts: ['招牌寫著「晨曦」的小店。', CARD]})), '招牌寫著「晨曦」的小店。', 'he asked for another one');
  assert.equal(means({id: 'h', how: 'hand', from: 'gone', sentence: SENTENCE, texts: [MINE]}), MINE);
  assert.equal(means({id: 'i', how: 'first', sentence: '原句和畫風', typed: '原句', texts: [CARD]}), '原句');
});
test('words that got to their place later are compared with what he changed by hand, not with the old sentence', () => {
  const SENTENCE = '小店招牌寫著「晨光」', CARD = '一家小店。招牌寫著「晨光」。門口有盆栽。', MINE = CARD.replace('晨光', '晨曦'), rows = [], add = v => (rows.push(v = {sentence: SENTENCE, ...v}), v);
  const means = (v, n) => paper.meant(v, n, id => rows.find(x => x.id === id), plan);
  add({id: 'a', how: 'first', texts: [CARD]});
  const hand = add({id: 'b', how: 'hand', from: 'a', texts: [MINE, '後來的第二份。', '後來的第三份。']}); // Its own places were filled by the pictures, see filled() in noctq_writing.py.
  assert.deepEqual([means(hand, 1), means(hand, 2)], [MINE, MINE]);
  assert.equal(means({...hand, texts: [MINE, null, null]}, 2), MINE, 'one that has none yet');
  assert.equal(means(add({id: 'c', how: 'auto', from: 'b', texts: [MINE, null, '另一版的第三份。']}), 2), MINE, 'a version of their own');
  assert.equal(means(add({id: 'd', how: 'hand', from: 'b', texts: [MINE, '後來的第二份。', '後來的第三份。改一句。']}), 2), MINE + '改一句。', 'and a change of one of them');
});
test('what he asked for and the writer left out is still compared after a change by hand', () => {
  const measure = (sentence, card, now) => paper.meant({how: 'hand', from: 'a', sentence, texts: [now]}, 0, () => ({id: 'a', how: 'first', sentence, texts: [card]}), plan);
  const SENTENCE = '小孩在湖邊放紅色風箏，旁邊有一隻黃狗', CARD = '一個小孩在湖邊放風箏。陽光從左邊照來。遠處有杉樹。', NOW = CARD.replace('左邊', '右邊');
  assert.equal(measure(SENTENCE, CARD, NOW), NOW + '小孩在湖邊放紅色風箏，旁邊有一隻黃狗。');
  // What he took out or replaced on the card is not asked for again, also in other words of the sentence.
  assert.equal(measure('小店招牌寫著「晨光」', '一家小店。木招牌上寫著晨光兩個字。', '一家小店。木招牌上寫著晨曦兩個字。'), '一家小店。木招牌上寫著晨曦兩個字。');
  assert.equal(measure('橘貓在窗邊，桌上有書', '一隻橙色的貓坐在窗邊。', '一隻黑色的貓坐在窗邊。'), '一隻黑色的貓坐在窗邊。桌上有書。');
  assert.equal(measure('一個人拿紅傘', '一個人拿著紅色的傘站著。天很暗。', '天很暗。'), '天很暗。', 'he took the whole of it out');
  assert.equal(measure('湖邊的船，一隻黃狗', '湖邊停著一艘船。天很暗。', '湖邊停著一艘船和木槳。天很暗。'), '湖邊停著一艘船和木槳。天很暗。湖邊的船，一隻黃狗。', 'he only put to it');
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
test('what he put to one picture is not for another one that had words then', () => {
  const rows = [], add = v => (rows.push(v = {sentence: '一碗拉麵', ...v}), v), own = (v, ns) => paper.his(v, id => rows.find(x => x.id === id), plan, ns);
  const [A, B, C] = ['一碗拉麵放在木桌上。', '拉麵冒著熱氣。', '湯裡有半顆蛋。'], SHE = '旁邊坐著外婆。', SNOW = '窗外在下雪。', SAID = '一碗拉麵', BOTH = '一碗拉麵。旁邊坐著外婆。';
  // Every picture had words, and he changed the second one. The others are written again from what counted for them.
  add({id: 'a', how: 'first', texts: [A, B, C]}); const b = add({id: 'b', how: 'hand', from: 'a', texts: [A, B + SHE, C]});
  assert.equal(own(b, [0, 2]), SAID); for (const words of ['拉麵冒著白煙。', '拉麵。']) assert.equal(own({...b, texts: [A, words, C]}, [0, 2]), SAID, 'other words, or fewer');
  assert.equal(own({id: 'x', how: 'more', from: 'b', sentence: SAID, texts: [A + '有光。', B + SHE + '有光。', C + '有光。']}, [0, 2]), SAID, 'they were written longer after that');
  assert.equal(own(add({id: 'c', how: 'hand', from: 'b', texts: [A + SNOW, B + SHE, C]}), [2]), SAID, 'he changed two of them');
  // The others had none. They take over what he put to it, and it stays with them when they are written once more.
  add({id: 'd', how: 'first', texts: [A, null, null]}); const e = add({id: 'e', how: 'hand', from: 'd', texts: [A + SHE, null, null]}); assert.equal(own(e, [1, 2]), BOTH);
  assert.equal(own({...e, texts: [A + SHE, B, C]}, [1, 2]), BOTH, 'they got theirs in the same version'); const f = add({id: 'f', how: 'auto', from: 'e', texts: [A + SHE, B, C]}); assert.equal(own(f, [1, 2]), BOTH, 'or in one that goes on from it');
  const g = add({id: 'g', how: 'hand', from: 'f', texts: [A + SHE + SNOW, B, C]}); assert.equal(own(g, [1, 2]), BOTH, 'what he puts to it after that is not for them'); assert.equal(own({...g, texts: [A + SHE + SNOW, B, C]}, [3]), BOTH + SNOW, 'but for one that has none yet');
  assert.equal(own(b, [3, 4]), BOTH, 'more pictures than words');
  // Some of them had words, and some had none: a set has one request, so none of them hears of it.
  assert.equal(own({...b, texts: [A, B + SHE, null]}, [0, 2]), SAID); assert.equal(own(b, [0, 2, 3]), SAID);
  // The first one was drawn from the sentence as it was typed. It has words by now, and they are none of his.
  add({id: 'h', how: 'first', texts: [null, B]}); const i = {id: 'i', how: 'hand', from: 'h', sentence: SAID, texts: [null, B + SHE]}; assert.equal(own(i, [0]), BOTH); assert.equal(own({...i, texts: [A, B + SHE]}, [0]), BOTH); assert.equal(own({...i, texts: [A, B + SHE]}), BOTH);
  // A wish was for all of them, and nobody can tell which words it is in. So a whole text counts, but none with what he put to another picture.
  const night = add({id: 'j', how: 'hint', hint: '換成夜裡', from: 'b', texts: ['夜裡的一碗拉麵。', '夜裡的熱氣。' + SHE, '夜裡的半顆蛋。']}); assert.equal(own(night, [0, 2]), night.texts[0]); assert.equal(own(night, []), night.texts[0]);
  const last = add({id: 'k', how: 'hand', from: 'j', texts: [night.texts[0] + SNOW, night.texts[1], night.texts[2]]}); assert.equal(own(last, [1, 2]), night.texts[2]); assert.equal(own(last, [2]), night.texts[2]); assert.equal(own(last, [1]), night.texts[1], 'its own');
  assert.equal(own({...night, texts: [night.texts[0], null, null]}, [1, 2]), night.texts[0], 'they had none');
});
test('of a look only what he wanted of it is his own', () => {
  const first = {id: 'a', how: 'first', look: true, sentence: '', texts: ['陶碗的邊緣是細線，碗身平塗成灰色。']}, find = id => id === 'a' ? first : null, own = v => paper.his(v, find, plan);
  assert.equal(own(first), '');
  assert.match(own({id: 'b', how: 'hand', look: true, from: 'a', sentence: '', texts: ['陶碗的邊緣是細線，碗身平塗成綠色。']}), /^碗身平塗成綠色/);
  assert.equal(own({id: 'c', how: 'hint', hint: '線條粗一點', look: true, from: 'a', sentence: '', texts: ['陶碗的邊緣是粗線。']}), '線條粗一點');
});
