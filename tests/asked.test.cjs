// The arithmetic of the window that shows what a training asks its models, see board_ui/asked.js. Run with: node --test tests/asked.test.cjs
const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'board_ui', 'asked.js'), 'utf8').split('// BEGIN PURE')[1].split('// END PURE')[0];
const {askedTime, askedTook, askedMarks, askedWhy, askedCounts, askedSum, askedSteps, askedState, askedTotal, askedFacts, askedGist, askedText} =
  new Function(source + ';return {askedTime,askedTook,askedMarks,askedWhy,askedCounts,askedSum,askedSteps,askedState,askedTotal,askedFacts,askedGist,askedText};')();
let n = 0;
const question = (stage, more = {}) => ({n: ++n, stage, try: 1, at: 1000 + n, model: 'Qwen4 · Basalt', tokens: 2048, heat: .2, picture: true, rule: 'a', asked: 'what is there?', waited: 0, first: 1, seconds: 5, end: 'ok', said: '人物：一位少年', thought: 0, ...more});
const now = (stage, more = {}) => ({...question(stage), end: undefined, said: '', state: 'read', since: 1100, at: 1090, got: 1100, seconds: 14, waited: 10, over: false, ...more});

test('a time is short, and as exact as somebody needs it', () => {
  assert.deepEqual([0, .04, 2.14, 9.94, 9.96, 14.4, 59.4, 59.6, 65, 605, 3599.7, 3725].map(askedTime), ['0 秒', '0 秒', '2.1 秒', '9.9 秒', '10 秒', '14 秒', '59 秒', '1 分 00 秒', '1 分 05 秒', '10 分 05 秒', '1 小時 0 分', '1 小時 2 分']);
  assert.equal(askedTime(undefined), '0 秒');
});

test('the wait for the card is no time of the model', () => {
  const waits = question('第 1 份', {seconds: 300, waited: 295});
  assert.equal(askedTook(waits), 5); assert.deepEqual(askedMarks(waits), [], 'a long wait is no slow answer'); assert.match(askedFacts(waits), /等顯示卡 4 分 55 秒/);
  assert.deepEqual(askedMarks(question('第 1 份', {seconds: 301, waited: 240})), ['超過 1 分鐘']); assert.deepEqual(askedMarks(question('第 1 份', {seconds: 60})), [], 'a minute is not longer than a minute');
});

test('every fault has its mark, the worst first, and says why', () => {
  const all = question('第 1 份', {end: 'failed', wrong: 'HTTP 500', loop: ['手指碰著杯子', 31], cut: true, tokens: 900, seconds: 75, try: 2, why: 'script'});
  assert.deepEqual(askedMarks(all), ['沒有成功', '一直重複同一句', '寫到上限就停了', '超過 1 分鐘', '第 2 次問']);
  assert.deepEqual(askedWhy(all), ['沒有成功：HTTP 500', '一直重複同一句：「手指碰著杯子」，共 31 次', '寫到 900 個 token 的上限就停了，後面沒有寫完', '這一題用了 1 分 15 秒，比平常久很多', '這是第 2 次問：上一次的回答夾了簡體字']);
  assert.match(askedWhy(question('檢查', {try: 3, why: 'failed'}))[0], /第 3 次問：上一次沒有成功/); assert.deepEqual([askedMarks(question('檢查')), askedWhy(question('檢查'))], [[], []]);
  assert.deepEqual(askedCounts(askedSum([all, question('檢查'), question('檢查', {seconds: 99})])), ['1 題沒有成功', '1 題一直重複同一句', '1 題寫到上限就停了', '2 題超過 1 分鐘', '1 題問了不只一次']);
  assert.deepEqual(askedCounts({n: 5, count: 3, failed: 0, slow: 2, stage: 'x', now: null}), ['2 題超過 1 分鐘'], 'what the workbench counted is read in the same way');
});

test('the questions become steps, and one that comes back is a step of its own', () => {
  const rows = [question('找手', {seconds: 2}), question('第 1 份'), question('合成 · 核對', {end: 'failed'}), question('合成 · 重寫成一份'), question('合成 · 核對', {waited: 6, seconds: 9}), question('合成 · 核對')];
  const steps = askedSteps(rows);
  assert.deepEqual(steps.map(s => [s.name, s.state, s.questions.length, s.seconds]), [['找手', 'done', 1, 2], ['第 1 份', 'done', 1, 5], ['合成 · 核對', 'bad', 1, 5], ['合成 · 重寫成一份', 'done', 1, 5], ['合成 · 核對 · 第 2 次', 'done', 2, 14]]);
  assert.equal(steps[4].waited, 6); assert.equal(new Set(steps.map(s => s.key)).size, 5, 'each has a key of its own'); assert.deepEqual(steps[2].faults, ['1 題沒有成功']);
  const live = now('合成 · 核對'), going = askedSteps(rows, live, true); assert.deepEqual([going.at(-1).state, going.at(-1).questions.length, going.at(-1).questions.at(-1)], ['now', 3, live]);
  assert.equal(askedSteps(rows, null, true).at(-1).state, 'now', 'between two questions the step goes on'); assert.equal(askedSteps(rows, {...live, over: true}).at(-1).state, 'halt', 'the run is gone');
  assert.equal(askedSteps([question('第 1 份', {end: 'failed'}), question('第 1 份', {try: 2, why: 'failed'})])[0].state, 'done', 'the second try went well'); assert.equal(askedSteps([question('第 1 份', {end: 'stopped'})])[0].state, 'halt'); assert.deepEqual(askedSteps([]), []);
  assert.equal(askedSteps([question('')])[0].name, '其他');
});

test('the line at the top tells what happens right now, and for how long', () => {
  const rows = [question('找手')], at = (state, more = {}) => askedState({rows, now: now('第 1 份', {state, ...more}), work: true, folder: null});
  assert.equal(at('wait', {since: 1090, got: null}), '第 1 份 · 在等顯示卡 · 14 秒'); assert.equal(at('engine', {since: 1101}), '第 1 份 · 在等模型程式 · 3 秒'); assert.equal(at('read'), '第 1 份 · 模型正在讀 · 4 秒');
  assert.equal(at('think'), '第 1 份 · 模型在想 · 4 秒'); assert.equal(at('write', {since: 1102}), '第 1 份 · 模型正在寫 · 2 秒');
  assert.equal(askedState({rows: [], now: null, work: true, folder: {state: 'write', seconds: 81}}), '在等整個資料夾的清單 · 1 分 21 秒'); assert.equal(askedState({rows: [], now: null, work: true, folder: null}), '正在準備第一題'); assert.equal(askedState({rows, now: null, work: true, folder: null}), '正在準備下一題');
  assert.equal(askedState({rows, now: null, work: false}), '都問完了'); assert.equal(askedState({rows: [], now: null, work: false}), '還沒有問過模型'); assert.equal(askedState({rows: [question('檢查', {end: 'failed'})], now: null}), '最後一題沒有成功');
  assert.equal(askedState({rows: [question('檢查', {end: 'stopped'})], now: null}), '停在「檢查」，沒有做完'); assert.equal(askedState({rows, now: now('第 2 份', {over: true}), work: false}), '停在「第 2 份」，沒有做完');
});

test('the sum counts the question that is being answered, and names a long wait', () => {
  assert.equal(askedTotal([]), ''); assert.equal(askedTotal([question('找手'), question('第 1 份', {seconds: 60})]), '問了 2 題，共 1 分 05 秒'); assert.equal(askedTotal([question('找手')], now('第 1 份')), '問了 2 題，共 19 秒，其中等顯示卡 10 秒');
});

test('the settings and the first words of a question', () => {
  assert.equal(askedFacts(question('第 1 份', {think: 'low', thought: 340, waited: .4})), 'Qwen4 · Basalt · 看了圖 · 上限 2048 token · 溫度 0.2 · 會先想（低） · 第一個字 1 秒 · 想了約 340 token · 全部 5 秒');
  assert.equal(askedFacts(question('清單', {picture: undefined, heat: 0, first: undefined})), 'Qwen4 · Basalt · 沒有附圖 · 上限 2048 token · 溫度 0 · 不先想 · 全部 5 秒');
  assert.equal(askedGist(question('找手', {said: ' 左 1\n右  1\n'})), '左 1 右 1'); assert.equal(askedGist(question('找手', {said: ''})), '沒有回答'); assert.equal(askedGist(question('找手', {said: '', end: 'stopped'})), '停止了，沒有回答'); assert.equal(askedGist(now('找手', {state: 'wait'}), true), '在等顯示卡'); assert.equal(askedGist(question('x', {said: '長'.repeat(300)})).length, 80);
});

test('the whole course as text: every instruction once, every fault named, nothing left out', () => {
  n = 0; const rows = [question('找手', {rule: 'a'}), question('第 1 份', {rule: 'b', end: 'failed', wrong: 'HTTP 500', said: ''}), question('第 1 份', {rule: 'b', try: 2, why: 'failed', sure: '1｜0.9'})], live = now('第 2 份', {rule: 'b', said: '人物：一', state: 'write'});
  const text = askedText({title: '厚塗', file: 'a.png', rows, now: live, rules: {a: 'POINT AT THE HANDS', b: 'WRITE IT DOWN'}, state: '第 2 份 · 模型正在寫'});
  assert.match(text, /^畫風訓練「厚塗」，圖片 a\.png\n第 2 份 · 模型正在寫\n問了 4 題，共 /); assert.equal(text.split('POINT AT THE HANDS').length, 2); assert.equal(text.split('WRITE IT DOWN').length, 2); assert.equal(text.split('【給模型的規則 2】和前面的規則 2 一樣').length, 3);
  assert.equal(text.split('【給模型的內容】\nwhat is there?').length, 5); assert.equal(text.split('【模型的回覆】').length, 5); assert.match(text, /注意：沒有成功：HTTP 500/); assert.match(text, /【模型的回覆】\n（沒有）/); assert.match(text, /【程式算出的把握】\n1｜0\.9/); assert.match(text, /---- 第 4 題 · 模型正在寫 ----/);
  assert.deepEqual(text.match(/======== .+ ========/g), ['======== 找手 ========', '======== 第 1 份 ========', '======== 第 2 份 ========']); assert.match(askedText({title: '厚塗', file: '', rows: [question('清單', {rule: 'z'})], now: null}), /整個資料夾的清單[^]*【給模型的規則 1】\n（沒有留下）/);
});
