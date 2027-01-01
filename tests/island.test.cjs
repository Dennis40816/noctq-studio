// What the island says, without a page. Run: node --test "tests/*.test.cjs"
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = ['board.js', 'island.js'].map(name => fs.readFileSync(path.join(__dirname, '../board_ui', name), 'utf8')).join('\n').replace(/\r\n/g, '\n');
const blocks = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]);
const {isleView: ui, encodedSize, extendSize, refineSize, saysOf, kindName} = vm.runInNewContext(blocks.join('\n') + '\n' + source.match(/^const saysOf=.*$/m)[0] + '\n;({isleView,encodedSize,extendSize,refineSize,saysOf,kindName})', {PAGE: {unet: 'model.safetensors'}, TextDecoder, Uint8Array, DataView});
const plain = value => JSON.parse(JSON.stringify(value));

test('every deed of the island is there once', () => {
  // Of two with one name the second one wins without a word, and a button does something else. A merge of two branches did that to the films.
  const [, body] = fs.readFileSync(path.join(__dirname, '../board_ui/island.js'), 'utf8').replace(/\r\n/g, '\n').match(/\n const deeds=\{\n([\s\S]*?)\n \};\n/);
  const names = [...body.matchAll(/(?:^ {2}|[}],)(?:async )?(\w+)\([^()]*\)\{/gm)].map(m => m[1]);
  assert.ok(names.length > 15, names.join(' '));
  assert.deepEqual(names.filter((name, n) => names.indexOf(name) !== n), []);
});

const NOW = new Date(2026, 11, 25, 14).getTime(), text = {'16:9': [1920, 1080], '3:4': [1248, 1664], '1:1': [1440, 1440]};
const presets = {quality: {label: '高品質', text, render: {'1:1': [1024, 1024]}, edit_side: 1440, edit_least: 1024, edit_pair_side: 896}};
const limits = {refine: 2752 * 1536}, own = {least: 256, most: 4096, shape: 3};
const job = (more = {}, options = {}) => ({id: 'a', status: 'running', stage: '取樣中', step: 10, total: 25, preview: 3, created: new Date(NOW - 22000).toISOString(), prompt: '一隻貓', reference_url: null, ...more, options: {preset: 'quality', aspect: '3:4', seed: 7, ...options}});
const FREE = {share: .1, busy: false, kept: false, known: true, soon: false, warned: false};
// Everything that the page knows. Without a change nothing goes on.
const world = (more = {}, data = {}) => ({now: NOW, data: {jobs: [], active: null, line: [], batch: null, last_batch: null, looking: null, stop: null, ...data}, lost: '', presets, limits, own, unet: 'NoctQ_V4.safetensors', kind: j => j.reference_url ? '改圖' : '生圖', says: saysOf, asked: j => j.prompt, sent: j => j.sent ?? j.prompt, redo: (j, word) => word,
  slow: () => false, base: () => null, preview: j => '/api/preview/' + j.id, log: () => ({}), left: null, batchLeft: null, pressed: false, onCanvas: false, between: false, news: [], training: null, trained: null, reading: null, talk: null, backup: null, bring: null, card: FREE, trains: false, phone: false, close: false, ...more});
const drawn = (more = {}, data = {}, one = job()) => world({left: 40, ...more}, {jobs: [one], active: one.id, stop: {key: one.id}, ...data});
const view = w => plain(ui.viewOf(w)), deeds = v => v.foot.map(b => b.do), states = v => v.way.map(r => r.key + ':' + r.state);
const run = {name: '水墨', step: 'train', done: 400, total: 1000, text: ''}, far = {going: true, step: 'train', phase: 'train', done: 420, total: 1000, left: 3900, after: 0, loss: [420, .064], curve: [[10, .2], [420, .064]], age: 0};

test('the frame has the shape of the picture before anything is drawn', () => {
  const shape = (more, options, base) => { const s = plain(ui.shapeOf(job(more, options), {presets, limits, own}, base)); return [s.w, s.h, s.exact]; }, from = {reference_url: '/image/b'}, base = {w: 1920, h: 1080, exact: true};
  assert.deepEqual(shape({}, {}), [1248, 1664, true], 'a new picture');
  assert.deepEqual(shape({}, {aspect: '820x1200'}), [820, 1200, true], 'a size of one\'s own');
  assert.deepEqual(shape({}, {aspect: '1:1', backdrop: 'tile'}), [1024, 1024, true], 'a pattern is not enlarged');
  assert.deepEqual(shape({}, {aspect: ''}), [1920, 1080, true]);
  assert.deepEqual(shape({result: {size: [800, 600]}}, {}), [800, 600, true], 'when it is done its own size counts');
  // Edits, by the rules of the server.
  assert.deepEqual(shape(from, {size: [1000, 1000]}, base), [1000, 1000, true]);
  assert.deepEqual(shape(from, {}, base), [...encodedSize(1920, 1080, 1440), true]);
  assert.deepEqual(shape({...from, reference2_url: '/image/c'}, {}, base), [...encodedSize(1920, 1080, 896), true], 'an older job with two pictures is drawn smaller');
  assert.deepEqual(['original', 'small'].map(helper_size => shape({...from, helpers: [{url: '/helper/a/1'}]}, {helper_size}, base)), [1440, 896].map(side => [...encodedSize(1920, 1080, side), true]), 'a picture that helps, by the size that was chosen');
  assert.deepEqual(shape(from, {region_mask: 'm.png'}, base), [1920, 1080, true], 'one part of it keeps the size');
  assert.deepEqual(shape(from, {extend: '9:16'}, base), [...extendSize(presets.quality, 1920, 1080, '9:16'), true]);
  assert.deepEqual(shape(from, {refine: true}, {w: 1376, h: 768, exact: true}), [...refineSize(limits.refine, 1376, 768), true]);
  assert.deepEqual(shape(from, {refine: true}, {w: 2752, h: 1536, exact: true}), [2752, 1536, true], 'nothing larger');
  // Until the size of its picture is known, only the proportions are said.
  assert.deepEqual(shape(from, {}, {w: 160, h: 90, exact: false})[2], false);
  assert.deepEqual(shape(from, {extend: '9:16'}), [9, 16, false]);
  assert.equal(shape(from, {})[2], false);
  assert.deepEqual([[1248, 1664], [1920, 1088], [1440, 1440], [820, 1200], [1000, 1010]].map(([w, h]) => [ui.ratioName(w / h), ui.wayUp(w / h)]), [['3:4', '直式'], ['16:9', '橫式'], ['1:1', '方形'], ['2:3', '直式'], ['1:1', '方形']]);
  assert.equal(ui.ratioName(2.4), '', 'a ratio without a name gets none');
});

test('the way has the stages of this picture, and no time that nobody saw', () => {
  const way = (more, options, seen) => plain(ui.wayOf(job(more, options), {now: NOW, ...seen})), short = rows => rows.map(r => [r.key, r.state, r.time].join(' ').trim());
  assert.deepEqual(short(way({}, {})), ['wait done', 'load done', 'draw now', 'end next']);
  const log = {wait: [NOW - 90000, NOW - 85000], load: [NOW - 85000, NOW - 15000], write: [NOW - 15000, NOW - 9000], draw: [NOW - 9000, null]};
  assert.deepEqual(short(way({}, {expand: true}, {log})), ['wait done 5 秒', 'load done 1:10', 'write done 6 秒', 'draw now 9 秒', 'end next']);
  const at = way({}, {}, {log}).find(r => r.state === 'now');
  assert.deepEqual([at.count, at.percent, at.share], ['10 / 25 步', '40%', .4]);
  assert.deepEqual(way({stage: '等待顯卡：另一個環境正在訓練', step: 0, total: 0}, {})[0], {key: 'wait', name: '等待顯卡', state: 'now', time: '', note: '另一個環境正在訓練'});
  assert.deepEqual([['補寫第 2 份，共 4 份', 'write'], ['載入生圖模型', 'draw'], ['生成中（暫時收不到進度）', 'draw'], ['處理與儲存', 'end']].map(([stage, key]) => way({stage}, {expand: true}).find(r => r.key === key).note), ['第 2 份，共 4 份', '載入生圖模型', '收不到進度，圖照樣在畫', '存檔']);
  assert.deepEqual(way({stage: '補寫畫面細節'}, {expand: true}, {slow: true}).map(r => r.key + ':' + r.state), ['wait:done', 'write:now', 'load:next', 'draw:next', 'end:next'], 'a large model writes first');
  assert.deepEqual([['載入 Qwen4', 'write', '載入 Qwen4'], ['補寫第 3 件（排隊中）', 'write', '也寫排隊中的，第 3 件'], ['校對描述，第 3 件（排隊中）', 'write', '也寫排隊中的，第 3 件'], ['校對描述', 'write', '校對描述'], ['校對描述，第 2 份，共 4 份', 'write', '校對描述，第 2 份，共 4 份']].map(([stage, key, note]) => { const at = way({stage}, {expand: true}, {slow: true}).find(r => r.state === 'now'); return at.key === key && at.note === note; }), Array(5).fill(true), 'the words of a large model have its load, and the words for the line');
  const away = 'ComfyUI 沒有回應，連上後會自動接著畫。', gone = view(drawn({}, {}, job({stage: away, step: 0, total: 0}))); assert.deepEqual([gone.big, gone.way[0].state, gone.way[0].note, gone.shape.dash], ['等待 ComfyUI', 'now', away, true], 'no time is promised while nobody draws');
  // The server says at the end how long each one took.
  const done = {status: 'done', stage: '完成', result: {size: [1, 1], timing: {wait: .2, prepare: 3, write: 6, sample: 71, decode: 1, save: 1.4, total: 82}}};
  assert.deepEqual(short(way(done, {})), ['wait done', 'load done 3 秒', 'write done 6 秒', 'draw done 1:11', 'end done 2 秒']);
  // Where it broke.
  const broken = {...log, step: [12, 25]};
  assert.deepEqual(way({status: 'failed', stage: '失敗'}, {}, {log: broken}).filter(r => r.state === 'bad').map(r => [r.key, r.note]), [['draw', '停在第 12 / 25 步']]);
  // It broke at once, before the page saw that stage. The words of the failure name the step.
  assert.deepEqual(way({status: 'failed', stage: '失敗', error: '顯存不足，ComfyUI 在 KSampler 步驟停止。'}, {expand: true}, {log: {wait: [1, 2], load: [2, 3], write: [3, null]}}).filter(r => r.state === 'bad').map(r => r.key), ['draw']);
  assert.deepEqual(way({status: 'failed', stage: '已停止'}, {}, {log: broken}).map(r => r.state), ['done', 'done', 'done', 'halt', 'next']);
  // A look at the finished picture, and one more try.
  const checked = (result, seen) => way({...done, result: {...done.result, ...result}}, {follow: 'builtin', redraw: true}, seen).slice(-2).map(r => [r.key, r.state, r.note]), point = verdict => ({points: [{want: '風箏', seen: '只有一條線', verdict}]});
  assert.deepEqual(checked({}, {looking: {now: 'a'}}), [['check', 'now', ''], ['again', 'next', '沒照做才會']]);
  assert.deepEqual(checked({followed: point('no')}, {again: true}), [['check', 'done', '沒有照做：風箏'], ['again', 'now', '']]);
  assert.deepEqual(checked({followed: point('yes')}).map(r => r[0]), ['end', 'check'], 'nothing is drawn again when all is there');
});

test('one glance: what, how far, how long still', () => {
  const v = view(drawn());
  assert.deepEqual([v.tone, v.say, v.big, v.step, v.sub], ['run', '剩 40 秒', '剩 40 秒', '10 / 25', ['繪製中', '已用 22 秒']]);
  assert.deepEqual([v.shape.name, v.shape.up, v.shape.w, v.shape.h, v.shape.share, v.shape.src], ['3:4', '直式', 1248, 1664, .4, '/api/preview/a']);
  assert.deepEqual([deeds(v), v.stop, v.more, v.signs], [['stop', 'show'], true, 0, []]);
  assert.deepEqual(v.what.facts, ['生圖', '高品質', '種子 7', 'NoctQ_V4']);
  // Closed never minutes with seconds, open both, and the hour of the end when it is longer than two minutes.
  const long = view(drawn({left: 320})); assert.deepEqual([long.say, long.big, long.sub[2]], ['剩 5 分', '剩 5 分 30 秒', '約 14:05 畫好']);
  assert.equal(view(drawn({left: 1})).say, '快好了');
  assert.equal(view(drawn({left: null}, {}, job({stage: '載入模型與準備', step: 0, total: 0, preview: 0}))).say, '載入模型', 'no time is known yet');
  const waits = view(drawn({left: null}, {}, job({stage: '等待顯卡：另一個環境正在訓練', step: 0, total: 0, preview: 0}))); assert.deepEqual([waits.say, waits.shape.dash, waits.sub], ['等待顯卡', true, ['已等 22 秒']]);
  // Its width stands still while it counts.
  assert.deepEqual(['剩 5 秒', '剩 40 秒', '快好了', '剩 1 小時 5 分'].map(ui.ghostOf), ['剩 00 秒', '剩 00 秒', '剩 00 秒', '剩 0 小時 0 分']);
  assert.deepEqual([[59.7, '1 分'], [61, '1 分 01 秒'], [3700, '1 小時 1 分']].map(([s, said]) => [ui.span(s), said]).filter(([a, b]) => a !== b), []);
});

test('while nothing runs the island is a quiet sign of the card', () => {
  const card = more => view(world({card: {...FREE, ...more}})), said = v => [v.rest, v.say, v.big, v.share, v.tone, deeds(v)];
  assert.deepEqual(said(card()), [true, '顯卡空閒', '顯卡空閒', .1, 'run', []]);
  assert.deepEqual(said(card({share: .8, kept: true})), [true, '模型還留著', '模型還留著', .8, 'run', []], 'a full ring is not called free');
  assert.equal(card({kept: true, busy: true}).say, '顯卡使用中');
  assert.deepEqual(said(card({busy: true})), [true, '顯卡使用中', '顯卡使用中', .1, 'run', []], 'another program has it');
  assert.deepEqual(deeds(view(world({card: {...FREE, busy: true}, trains: true}))), ['train'], 'a training that the page does not know yet');
  // Nothing is made up: neither before the first answer, nor without one.
  const none = {share: null, known: false}; assert.deepEqual([card({...none, soon: true}), card(none), card({...none, share: .3})].map(v => [v.say, v.share]), [['顯卡', 0], ['顯卡未回報', 0], ['顯卡', .3]]);
  // A program that does not stand in the line fills it. That is said here, and once to whoever listens, also while somebody uses it: the colour never says it alone.
  const full = card({warned: true}); assert.deepEqual([full.say, full.tone, full.dot, full.sub], ['顯存被佔用', 'need', 'ask', []]); assert.deepEqual([{busy: true}, {kept: true}].map(more => card({warned: true, ...more})).map(v => [v.say, v.tone]), Array(2).fill(['顯存被佔用', 'need']));
  assert.equal(view(world({card: FREE, close: true})).small, undefined, 'its words stay, for it lies on nothing');
});

test('beside work the card is a ring, and it never takes the place of the work', () => {
  const v = view(drawn({card: {...FREE, share: .9, busy: true}})); assert.deepEqual([v.rest, v.say, v.card, v.after], [undefined, '剩 40 秒', {share: .9, tone: ''}, []]);
  assert.deepEqual(view(drawn({card: {...FREE, share: null, warned: true}})).card, {share: 0, tone: 'need'});
  assert.deepEqual([view(world()).card, view(drawn({lost: 'gone'})).card], [null, null], 'at rest it is the sign itself, and without the workbench nobody knows');
  assert.deepEqual([view(drawn({close: true})), view(drawn())].map(v => [!!v.small, !!v.lone]), [[true, true], [false, false]], 'who looks closely keeps the picture alone');
});

test('a series: which one of how many, all of them small, and the time of all', () => {
  const first = job({id: 'b', status: 'done', stage: '完成', result: {size: [1248, 1664], thumb_url: '/thumb/b'}}), batch = {id: 'b', ids: ['b', 'a'], total: 4, done: 1, left: 2, current: 'a'};
  const v = view(drawn({batchLeft: 150}, {jobs: [job(), first], batch}));
  assert.deepEqual([v.of, v.series.title, v.series.time], ['2/4', '第 2 張，共 4 張', '全部剩 2 分 30 秒，約 14:02']);
  assert.deepEqual(v.series.frames.map(f => [f.n, f.state, f.src, f.share]), [[1, 'done', '/thumb/b', 0], [2, 'now', '/api/preview/a', .4], [3, 'next', '', 0], [4, 'next', '', 0]]);
  assert.deepEqual(v.foot.map(b => [b.do, b.word]), [['stop', '停止整組'], ['rest', '畫完這張就停'], ['group', '看這一組']]);
  // It ended early: what is there, and the way to the rest of it.
  const cut = {...batch, left: undefined, reason: '已停止'}, stopped = {id: 'a', kind: 'halt', age: 1, at: 0, batch: cut, job: job({status: 'failed', stage: '已停止', error: 'x'})}, over = view(world({news: [stopped]}, {jobs: [stopped.job, first]}));
  assert.deepEqual([over.big, over.sub, over.foot.map(b => b.word), over.series.frames.map(f => f.state)], ['已停止', ['畫好 1 張，共 4 張'], ['帶回設定，準備剩下 3 張', '看這一組'], ['done', 'halt', 'none', 'none']]);
  assert.equal(!!over.rest, false, 'it is news, and not the card at rest, which would hide the reason');
  // One of them failed and the others are there. While they are drawn it is a row beside them, afterwards it is the end of the series.
  const lost = {id: 'c', kind: 'bad', age: 1, at: 0, goesOn: true, job: job({id: 'c', status: 'failed', stage: '未完成', error: '顯存不足'})}, meanwhile = view(drawn({news: [lost]}, {jobs: [job(), lost.job, first], batch}));
  assert.deepEqual([meanwhile.say, meanwhile.needs.map(r => [r.title, r.sub.filter(Boolean)])], ['剩 40 秒', [['沒畫成：一隻貓', ['顯存不足', '其餘的接著畫']]]]);
  const last = job({id: 'd', status: 'done', stage: '完成', result: {size: [1248, 1664], thumb_url: '/thumb/d'}}), tried = view(world({news: [{...lost, goesOn: false, batch: {id: 'b', ids: ['b', 'c', 'd'], total: 3, done: 2, failed: 1, reason: '顯存不足'}}]}, {jobs: [last, lost.job, first]}));
  assert.deepEqual([tried.big, tried.tone, tried.sub, tried.foot[0].word, tried.series.frames.map(f => f.state)], ['沒有畫完', 'need', ['畫好 2 張，共 3 張', '顯存不足'], '帶回設定，準備剩下 1 張', ['done', 'bad', 'done']]);
  const whole = {id: 'a', kind: 'done', age: 1, batch: {...batch, ids: ['b', 'a'], total: 2, done: 2, warned: 1}, job: job({status: 'done', stage: '完成', result: {size: [1248, 1664], thumb_url: '/thumb/a'}})}, all = view(world({news: [whole]}, {jobs: [whole.job, first]}));
  assert.deepEqual([all.big, all.series.title, all.sub.at(-1), deeds(all), all.dot], ['畫好了', '2 張都畫好了', '其中 1 張請確認', ['group'], 'ask']);
  assert.deepEqual([all.sub.length, view(world({news: [{...whole, batch: {...whole.batch, ended: new Date(NOW + 78000).toISOString()}}]}, {jobs: [whole.job, first]})).sub[0]], [1, '整組用了 1 分 40 秒'], 'the time of all of them, or none');
});

test('while words are written the island says which text, as the page behind it does, and the time stands beside it', () => {
  const set = {id: 'b', current: 'a', ids: ['a'], total: 4, left: 3, done: 0, failed: 0, vary: true}, at = (stage, more = {}, batch = set) => view(drawn({left: 40, ...more}, {batch}, job({stage, step: 0, total: 0, preview: 0}, {expand: true}))), said = v => [v.say, v.of, v.step, v.big, v.whole];
  const v = at('補寫第 1 份，共 4 份'); assert.deepEqual(said(v), ['補寫第 1 份', '共 4 份', '剩 40 秒', '補寫第 1 份，共 4 份', '補寫第 1 份，共 4 份']); assert.deepEqual([v.sub, v.series.title, v.series.frames.map(f => f.state)], [['剩 40 秒', '已用 22 秒'], '共 4 張', ['now', 'next', 'next', 'next']]);
  // One picture writes the texts of the others too. The place that is marked is the one whose words come, with how much of them is there.
  const second = at('補寫第 1 份，共 4 份', {doing: () => ({says: '補寫第 2 份，共 4 份', short: '補寫第 2 份', of: '共 4 份', pen: 1, far: '67 字', words: () => '一艘小木船'})}); assert.deepEqual([said(second)[0], second.sub[0], second.series.frames.map(f => f.state), second.series.frames[1].says], ['補寫第 2 份', '67 字', ['next', 'now', 'next', 'next'], '補寫第 2 份，共 4 份']); assert.equal(second.shape.words, '一艘小木船');
  // A single picture has no number. A model that is loaded for the words is named, and what waits for the card says that.
  assert.deepEqual(['補寫畫面細節', '載入 Qwen4 · Basalt', '等補寫寫完'].map(stage => said(at(stage, {}, null)).filter(x => x !== undefined)), [['補寫中', '剩 40 秒', '補寫中', '補寫中'], ['載入 Qwen4', '剩 40 秒', '載入 Qwen4 · Basalt', '載入 Qwen4 · Basalt'], ['等補寫寫完', '剩 40 秒', '等補寫寫完', '等補寫寫完']]);
  assert.deepEqual(said(at('取樣中', {}, {...set, left: 3})).slice(0, 2), ['剩 40 秒', '1/4'], 'while it is drawn the time stands first, and which picture it is');
  // Words that the card writes, without a picture.
  const card = more => view(world({write: {says: '補寫第 2 份，共 3 份', short: '補寫第 2 份', of: '共 3 份', far: '67 字', ...more}})); assert.deepEqual(said(card()), ['補寫第 2 份', '共 3 份', '67 字', '補寫第 2 份，共 3 份', '補寫第 2 份，共 3 份']); assert.deepEqual([card({seen: true}).step, card({stopping: true}).say], ['', '正在停'], 'the card in sight counts its letters itself');
});

test('a stop is one press, and it is told until it is sure', () => {
  const pressed = view(drawn({pressed: true})); assert.deepEqual([pressed.say, pressed.stop, pressed.stopping, pressed.foot[0]], ['停止中', false, true, {do: 'stop', icon: 'stop', word: '停止中', off: true}]);
  const stuck = view(drawn({}, {stop: {key: 'a', problem: 'ComfyUI 沒有回答。'}})); assert.deepEqual([stuck.say, stuck.told, stuck.tone, stuck.stop, deeds(stuck)], ['還沒停下來', 'ComfyUI 沒有回答。', 'need', true, ['stop']]);
  assert.deepEqual(deeds(view(drawn({}, {stop: null}))), ['show'], 'what cannot be stopped has no button for it');
});

test('a new result after a stopped group survives the last poll that still calls it active', () => {
  const result = {id: 'new', kind: 'done', on: true, age: 0};
  assert.equal(ui.keepResult(result, 'new', 'new'), true, 'done while still active');
  assert.equal(ui.keepResult({...result, age: .3}, 'new', null), true, 'the idle poll can still tell it');
  assert.equal(ui.keepResult(result, 'new', 'next'), false, 'another picture has begun');
  assert.equal(ui.keepResult({...result, age: 2}, 'new', null), false, 'the picture is on the canvas');
  assert.equal(ui.keepResult({...result, age: 2, batch: {warned: 1}}, 'new', null), true, 'a warning stays');
});

test('what is over stays until it was seen, and never takes the place of work', () => {
  const ended = (more, own = {}) => ({id: 'z', kind: 'done', age: 1, job: job({id: 'z', prompt: '一隻狗', status: 'done', stage: '完成', result: {size: [1440, 1440], thumb_url: '/thumb/z', timing: {total: 40}}, ...own}), ...more}), bad = {status: 'failed', stage: '失敗', result: null, error: '顯存不足'};
  const good = view(world({news: [ended()]})); assert.deepEqual([good.say, good.sub, deeds(good), good.dot, !!good.small], ['畫好了', ['用了 40 秒'], ['show'], 'new', false]);
  const halted = {id: 'y', kind: 'halt', job: job({id: 'y', status: 'failed', stage: '已停止'})}; assert.deepEqual([1, 9].map(age => view(world({news: [ended(), {...halted, age}]})).say), ['已停止', '畫好了'], 'a stop is told first, and then what was drawn since');
  assert.equal(view(world({news: [ended({age: 20})]})).small, true, 'after a moment only the picture stays');
  const failed = view(world({news: [ended({kind: 'bad', age: 9000}, bad)]})); assert.deepEqual([failed.say, failed.sub, deeds(failed), failed.tone, failed.dot, !!failed.small], ['沒畫成', ['顯存不足'], ['redo', 'seen'], 'need', 'ask', false]);
  // The page that somebody has open keeps it, although a training goes on. Closed, the training comes back.
  const kept = {news: [ended({age: 20})], training: {run, far}}; assert.deepEqual([view(world({...kept, shown: 'z'})), view(world(kept)), view(drawn({...kept, shown: 'z'}))].map(v => [v.kind, v.big]), [['draw', '畫好了'], ['train', '剩 1 小時 5 分'], ['draw', '剩 40 秒']]);
  // Beside work it is a sign and a row.
  const beside = view(drawn({news: [ended({kind: 'bad'}, bad), ended({id: 'y'}, {id: 'y', prompt: '一隻魚'})]}));
  assert.deepEqual([beside.say, beside.dot, beside.signs.map(s => s.icon), beside.needs.map(r => r.title), beside.heard], ['剩 40 秒', 'ask', ['need', 'done'], ['沒畫成：一隻狗', '畫好了：一隻魚'], '沒畫成：一隻狗']);
  assert.equal(view(drawn({news: [ended({kind: 'halt'}, {status: 'failed', stage: '已停止', result: null})]})).heard, '已停止，接著畫下一件');
  // Drawn again by itself.
  const again = view(world({news: [ended({again: true, first: true, missed: ['風箏']})]})); assert.deepEqual([again.sub[1], deeds(again)], ['上一張沒有照做「風箏」，所以補畫了這張', ['show', 'first']]);
});

test('what waits is counted, listed, and can be taken out one by one', () => {
  const waiting = n => job({id: 'w' + n, status: 'waiting', stage: '排隊中', prompt: '第 ' + n + ' 張', step: 0, total: 0}), line = n => Array.from({length: n}, (_, i) => ({id: 'w' + i, text: '第 ' + i + ' 張', count: i ? 1 : 4}));
  const rows = n => view(drawn({}, {jobs: [job(), ...line(n).map((_, i) => waiting(i))], line: line(n)}));
  const two = rows(2); assert.deepEqual([two.more, two.lined, two.after.map(r => [r.title, r.sub.filter(Boolean), r.act.do])], [2, true, [['第 0 張', ['下一件', '4 張', '3:4 直式'], 'cancel'], ['第 1 張', ['3:4 直式'], 'cancel']]]);
  assert.deepEqual([rows(4).after.length, rows(9).after.map(r => r.title).slice(3)], [4, ['還有 6 件在排隊']]);
  // Between two of them it does not go away.
  const gap = view(world({between: true}, {jobs: [waiting(0), waiting(1)], line: line(2)})); assert.deepEqual([gap.say, gap.stop, gap.stopping, gap.more], ['換下一件', undefined, true, 1]);
  const still = view(world({}, {line_note: '排隊先停在這裡。', line: line(1), jobs: [waiting(0)]})); assert.deepEqual([still.say, still.tone, still.sub, deeds(still)], ['排隊停住了', 'need', ['排隊先停在這裡。'], ['line']]);
});

test('a training runs for hours beside other work', () => {
  const alone = view(world({training: {run, far}, phone: true})); assert.deepEqual([alone.say, alone.big, alone.sub, alone.loss, !!alone.small, deeds(alone)], ['剩 1 小時 5 分', '剩 1 小時 5 分', ['訓練「水墨」', '約 15:05 做完'], .064, false, ['train', 'trainStop']]);
  assert.deepEqual(states(alone), ['ready:done', 'train:now', 'try:next']); assert.deepEqual([alone.way[1].count, alone.way[1].percent], ['420 / 1000 步', '42%']);
  const beside = view(drawn({training: {run, far}})); assert.deepEqual([beside.kind, beside.signs, beside.after.map(r => [r.title, r.sub, r.note, r.open])], ['draw', [{icon: 'train', share: .42}], [['訓練「水墨」', ['第 420 / 1000 步', '42%', '剩 1 小時 5 分'], '先把顯卡讓給這張圖', 'train']]]);
  // While it waits for the card, or is being stopped, nobody knows when it is done.
  assert.deepEqual([{text: '等顯示卡空下來，會自己接著做。'}, {stopping: true}].map(more => view(world({training: {run: {...run, ...more}, far}})).sub), [['訓練「水墨」'], ['訓練「水墨」']]);
  // The faster numbers are left alone while they are about something else.
  assert.equal(view(world({training: {run: {...run, step: 'describe', done: 3, total: 10, file: 'a.png'}, far}})).way[0].count, '3 / 10 張');
  const over = {name: '水墨', step: 'train', failed: false, age: 1}, ended = view(world({trained: over})); assert.deepEqual([ended.big, deeds(ended)], ['「水墨」練好了', ['train', 'trainSeen']]);
  assert.deepEqual([view(world({trained: {...over, failed: true}})).tone, view(drawn({trained: over})).needs.map(r => r.title)], ['need', ['「水墨」練好了']]);
});

test('a video has the island for itself, or a row beside a picture', () => {
  const film = {id: 'v1', words: '海浪', state: 'drawing', says: '第 3 / 8 步', share: .375, left: null, gone: 65, stopping: false, src: '', waits: 0}, alone = view(world({film}));
  assert.deepEqual([alone.kind, alone.say, alone.big, alone.share, alone.stop, alone.sub, alone.what.asked, deeds(alone)], ['film', '做影片', '做影片', .375, true, ['第 3 / 8 步', '已用 1 分 05 秒'], '海浪', ['stop', 'film']]);
  const known = view(world({film: {...film, left: 200}})); assert.deepEqual([known.say, known.sub[0]], ['剩 3 分', '做影片，第 3 / 8 步']); assert.deepEqual([view(world({film: {...film, stopping: true}})).say, view(world({film: {...film, stopping: true}})).stop], ['停止中', false]);
  const beside = view(drawn({film: {...film, waits: 2}})); assert.equal(beside.kind, 'draw'); assert.deepEqual(beside.after.map(r => [r.title, r.act?.do ?? r.open]), [['海浪', 'filmStop'], ['還有 2 支影片在排隊', 'line']]); assert.equal(beside.lined, true);
  const over = {id: 'v1', words: '海浪', state: 'done', error: '', src: '', age: 1}, done = view(world({filmed: over})); assert.deepEqual([done.kind, done.big, done.tone, deeds(done)], ['filmed', '影片做好了', 'run', ['film', 'filmSeen']]);
  assert.deepEqual([view(world({filmed: {...over, state: 'failed', error: '記憶體不夠。'}})).sub, view(drawn({filmed: over})).needs.map(r => r.title)], [['記憶體不夠。'], ['影片做好了：海浪']]);
});

test('without the workbench no number goes on', () => {
  const v = view(drawn({lost: 'gone', left: 40})); assert.deepEqual([v.say, v.tone, v.stop, v.step, v.shape.dash, deeds(v)], ['連不上', 'lost', false, '', true, ['retry']]); assert.equal(v.way.every(r => r.state !== 'now' || !r.time), true);
  assert.equal(view(drawn({lost: '工作台正在升級，請稍候。'})).big, '工作台更新中');
  assert.deepEqual([view(world({lost: 'gone'})).say, view(world({lost: 'gone'})).foot[0].word], ['連不上', '現在再試']);
});

test('the order of what goes first', () => {
  const talk = {question: '你好？', model: 'Qwen', title: '正在思考', detail: '已 12 秒', part: 0}, reading = {word: '讀圖', stage: 'analyze', started: NOW - 5000, usual: 20, picture: null}, bad = {id: 'z', kind: 'bad', age: 99, job: job({id: 'z', status: 'failed', stage: '失敗', error: 'x'})};
  const more = {talk, reading, news: [bad], training: {run, far}, backup: {do: 'backup', done: 3, total: 9}, card: {...FREE, busy: true}}, kinds = [];
  for (const gone of [null, 'job', 'reading', 'talk', 'news', 'training', 'backup']) { if (gone === 'news') more.news = []; else if (gone) more[gone] = null; const v = view(gone === null ? drawn(more) : world(more)); kinds.push(v.kind); }
  assert.deepEqual(kinds, ['draw', 'read', 'talk', 'draw', 'train', 'backup', 'card']);
  const read = view(world({reading})); assert.deepEqual([read.say, read.big, states(read)], ['讀圖，剩 15 秒', '剩 15 秒', ['prepare:done', 'gpu:done', 'loading:done', 'analyze:now', 'release:next']]);
  // Everything that is not first is a row.
  assert.deepEqual(view(drawn({talk, backup: {do: 'restore', done: 3, total: 9}, training: {run, far}})).after.map(r => r.open), ['train', 'talk', 'backup']);
});

// ---- the last tasks ----
const old = (id, at, more = {}, options = {}) => job({id, status: 'done', stage: '', created: new Date(NOW - at * 1000).toISOString(), result: {url: '/image/' + id, thumb_url: '/thumb/' + id, seed: 7, seconds: 20, size: [1248, 1664]}, ...more}, options);
const broken = (id, at, error, more = {}, options = {}) => old(id, at, {status: 'failed', result: null, error, ...more}, options);
const about = (more = {}) => world({warns: j => !!j.result?.look, usual: '模糊', unet: '', slow: () => false, ...more}), list = (jobs, going) => plain(ui.tasksOf(jobs, new Set(going ?? []))), only = (...jobs) => ui.tasksOf(jobs)[0];

test('one press is one task, and the newest stands first', () => {
  const jobs = [old('c', 10), old('b3', 100, {}, {series: 'b1'}), old('b2', 100, {nth: 2}, {series: 'b1'}), old('b1', 101), old('r1', 200, {}, {redraw_of: 'r0', round: 1}), old('r0', 210), old('m1', 300, {}, {redraw_of: 'm0'}), old('m0', 310)];
  assert.deepEqual(list(jobs).map(t => [t.id, t.jobs.map(j => j.id)]), [['c', ['c']], ['b1', ['b1', 'b3', 'b2']], ['r0', ['r0', 'r1']], ['m1', ['m1']], ['m0', ['m0']]], 'what was drawn again without being asked for belongs to the first one');
  assert.deepEqual(list([old('b2', 100, {}, {series: 'gone'}), old('b3', 90, {}, {series: 'gone'})]).map(t => [t.id, t.jobs.length]), [['gone', 2]], 'a set whose first picture is deleted stays one');
  assert.deepEqual(list([old('x', 5, {}, {series: 'y'}), old('y', 6, {}, {series: 'x'})]).length > 0, true, 'a circle does not stop the page');
  assert.deepEqual(list([job({id: 'n'}), old('b2', 3, {}, {series: 'b1'}), old('b1', 4), old('a', 5)], ['b1']).map(t => t.id), ['a'], 'work that goes on is not among them, nor the pictures of it that are ready');
});

test('trainings and videos, as far as anybody kept them', () => {
  const at = NOW / 1000, learnt = {styles: [{name: '水墨', pictures: 24, made: at - 50}, {name: '油畫', pictures: 9, made: null}, {name: '厚塗', pictures: 5, made: at - 900}], last: {name: '厚塗', step: 'train', failed: true, stopped: false, at: at - 40, seconds: 4000}};
  assert.deepEqual(plain(ui.trainingsOf(learnt)).map(t => [t.id, t.train.pictures]), [['train 水墨', 24], ['train 厚塗', 5]]);
  assert.deepEqual([plain(ui.trainingsOf({})), plain(ui.trainingsOf({styles: [{name: '厚塗'}], last: {name: '厚塗', step: 'train'}}))], [[], []], 'without a time it has no place in the list');
  assert.deepEqual(plain(ui.trainingsOf({styles: [], last: learnt.last})), [], 'one that was deleted has none either');
  const films = plain(ui.filmsOf([{id: 'v2', family: 'v1', at: at - 5, state: 'failed'}, {id: 'v1', at: at - 9, state: 'done'}, {id: 'v3', at, state: 'running'}]));
  assert.deepEqual(films.map(t => [t.id, t.films.map(v => v.id)]), [['film v1', ['v2', 'v1']]]);
});

test('a line of the list', () => {
  const line = (t, w = about()) => { const {title, faces, signs, sub} = plain(ui.lineOf(t, w)); return [title, faces, signs, sub]; };
  assert.deepEqual(line(only(old('a', 60))), ['一隻貓', ['/thumb/a'], [], ['生圖', '13:59', '20 秒']]);
  assert.deepEqual(line(only(...[1, 2, 3, 4, 5].map(n => old('b' + n, 60 - n, n === 2 ? {result: {url: '/image/b2', seconds: 20, look: 1}} : {}, n > 1 ? {series: 'b1'} : {})))), ['一隻貓', ['/thumb/b1', '/image/b2', '/thumb/b3', '/thumb/b4'], [['1 張請確認', true]], ['生圖 5 張', '13:59', '1 分 40 秒']]);
  assert.deepEqual(line(only(broken('a', 60, '顯存不足'))), ['一隻貓', [], [['沒畫成', true]], ['生圖', '13:59']]);
  assert.deepEqual(line(only(broken('a', 60, '已停止', {reference_url: '/image/z', reference_thumb_url: '/thumb/z'})))[1], ['/thumb/z'], 'what it was made from, when there is no result');
  assert.deepEqual(line(only(old('a', 60, {missing: true})))[2], [['原檔不在', true]]);
  assert.equal(line(only(old('a', 60, {prompt: ' '})))[0], '生圖', 'without words the kind is the title');
});

test('a step without words is called by its name everywhere, and never by what the program sent', () => {
  const SENT = '清晰細緻的畫面，保留原圖的所有內容。', w = about({kind: kindName}), fine = old('a', 60, {prompt: SENT, reference_url: '/image/z'}, {refine: true}), said = v => JSON.stringify(plain(v));
  assert.deepEqual([plain(ui.lineOf(only(fine), w)).title, plain(ui.lineOf(only(fine), w)).sub], ['放大精修', ['13:59', '20 秒']], 'the list says it once');
  assert.equal(plain(ui.lineOf(only(old('b', 60)), w)).sub[0], '生圖', 'and tells the kind of all others');
  const past = plain(ui.pastOf(only(fine), w)); assert.deepEqual([past.what.asked, past.what.sent], ['放大精修', '']);
  const now = {...fine, status: 'running', result: null, stage: '取樣中'}, waits = {...fine, id: 'w', status: 'waiting', result: null}, v = view(world({kind: kindName, left: 20}, {jobs: [now, waits], active: 'a', line: [{id: 'w', text: SENT, count: 1}]}));
  assert.deepEqual([v.what.asked, v.after.map(r => r.title), plain(ui.nowOf(v))[0].title], ['放大精修', ['放大精修'], '放大精修'], 'while it is drawn, in the line, and above an old one');
  const over = kind => view(world({kind: kindName, news: [{id: 'x', job: {...fine, id: 'x', status: kind === 'done' ? 'done' : 'failed'}, kind, age: 1}, {id: 'a', job: fine, kind: 'done', age: 9}]}, {jobs: [fine]}));
  for (const v of [past, over('done'), over('bad'), ui.lineOf(only(fine), w)]) assert.ok(!said(v).includes('清晰細緻'), said(v).slice(0, 400));
});

test('a change names the settings that differ from its base, as the list of steps does, and says each once', () => {
  const steps = {words: '步數 加速 8 步 → 完整 25 步', short: '完整 25 步'}, size = {words: '尺寸 800 × 600 → 1200 × 900', short: '1200 × 900'};
  const w = about({changed: j => ({a: [steps, size], b: [steps]})[j.id] ?? []}), a = old('a', 60), b = old('b', 50, {}, {series: 'a'});
  assert.deepEqual(plain(ui.lineOf(only(a), w)).sub, ['生圖', '完整 25 步', '1200 × 900', '13:59', '20 秒']);
  assert.deepEqual(plain(ui.lineOf(only(a, b), w)).sub.slice(0, 2), ['生圖 2 張', '完整 25 步'], 'of several only what all of them have');
  const facts = plain(ui.pastOf(only(a), w)).what.facts;
  assert.deepEqual(facts.slice(1, 3), [steps.words, size.words]); assert.equal(facts.filter(f => /步/.test(f)).length, 1, facts.join());
});

test('the day of a task', () => {
  const at = (...d) => ui.dayOf(new Date(...d).getTime(), NOW);
  assert.deepEqual([at(2026, 11, 25, 0, 1), at(2026, 11, 24, 23, 59), at(2026, 11, 23, 12), at(2025, 11, 31, 12)], ['今天', '昨天', '12 月 23 日（三）', '2025 年 12 月 31 日（三）']);
});

test('one of them has the parts of the work of now', () => {
  const past = (t, w = about()) => plain(ui.pastOf(t, w)), did = v => v.foot.map(b => b.do), timing = {wait: 2, prepare: 5, sample: 12, decode: 1, total: 20};
  const one = past(only(old('a', 60, {sent: 'A cat.', result: {url: '/image/a', seed: 7, size: [1248, 1664], timing}}, {negative: '文字'})));
  assert.deepEqual([one.big, one.sub, did(one), one.what.asked, one.what.sent, one.what.avoid, one.what.usual, one.shape.src, [one.shape.w, one.shape.h]], ['畫好了', ['今天 13:59', '用了 20 秒'], ['show', 'anew', 'refill'], '一隻貓', 'A cat.', '文字', false, '/image/a', [1248, 1664]]);
  assert.deepEqual([one.what.facts.includes('種子 7'), one.way.find(r => r.key === 'draw').time, one.way.every(r => r.state === 'done'), one.past, one.stop, one.fresh], [true, '12 秒', true, 'a', undefined, undefined]);
  assert.equal(past(only(old('a', 60, {}, {negative: '模糊'}))).what.usual, true, 'the usual ones are told as such');
  // A set is seen whole, with its seeds and its texts.
  const set = past(only(...[1, 2, 3, 4, 5].map(n => old('b' + n, 60 - n, {sent: 'Cat ' + n, result: {url: '/image/b' + n, seed: n, seconds: 20, size: [1248, 1664], timing, look: n === 3}}, n > 1 ? {series: 'b1'} : {}))));
  assert.deepEqual([did(set), set.what.facts[0], set.series.frames.map(f => f.id + f.state), set.what.sents.length, set.checks, set.way.find(r => r.key === 'draw').time, set.sub[1]], [['group', 'anew', 'refill'], '生圖', [1, 2, 3, 4, 5].map(n => 'b' + n + 'done'), 5, [{n: 3, id: 'b3'}], '1:00', '用了 1 分 40 秒']);
  assert.ok(set.what.facts.includes('種子 1、2、3、4 等 5 個'), set.what.facts.join());
  const same = past(only(old('b1', 60, {sent: 'A cat.'}), old('b2', 59, {sent: 'A cat.'}, {series: 'b1'}))); assert.deepEqual([same.what.sent, same.what.sents, same.what.facts.includes('種子 7')], ['A cat.', [], true], 'the same text is said once');
  // A failed one says why, without the names of the inside, and has no empty frame.
  const bad = past(only(broken('a', 60, 'ComfyUI 在 KSampler 步驟停止。顯存不足，請先關閉其他程式。')));
  assert.deepEqual([bad.big, bad.tone, bad.sub, did(bad), bad.foot[0].word, bad.shape], ['沒畫成', 'need', ['今天 13:59', '顯存不足，請先關閉其他程式。'], ['anew', 'refill'], '再試一次', null]);
  assert.equal(past(only(broken('a', 60, 'ComfyUI 在 KSampler 步驟停止。'))).sub[1], 'ComfyUI 在 KSampler 步驟停止。', 'when nothing else is known, that is said');
  assert.equal(past(only(broken('a', 60, null))).sub[1], '沒有回報原因');
  const mixed = past(only(old('b1', 60), broken('b2', 59, '顯存不足', {}, {series: 'b1'}))); assert.deepEqual([mixed.sub.slice(1), did(mixed)], [['畫好 1 張，共 2 張', '用了 20 秒', '顯存不足'], ['group', 'anew', 'refill']]);
  assert.deepEqual([one.foot.map(b => [b.word, !!b.told]), bad.foot.map(b => b.word)], [[['看這張圖', false], ['再畫一張', true], ['帶回設定', true]], ['再試一次', '帶回設定']], 'a sign without words has its name below it');
  assert.deepEqual(did(past(only(old('a', 60, {}, {refine: true})))), ['show', 'anew'], 'a refined picture has nothing to bring back');
  const gone = past(only(old('a', 60, {missing: true}))); assert.deepEqual([gone.big, gone.sub.at(-1)], ['原檔不在', '原檔已移走或刪除。']);
  // A training and a video lead to their own pages.
  const learnt = more => past({id: 'train 厚塗', at: NOW - 6e4, train: {name: '厚塗', step: 'train', failed: true, stopped: false, seconds: 4000, pictures: 5, ...more}}), train = learnt({text: '同一個地方中斷了 3 次，所以停下來。'});
  assert.deepEqual([train.big, did(train), train.foot[0].word, train.what.asked, train.what.facts, train.sub.at(-1)], ['沒有完成', ['training'], '到訓練視窗再試', '訓練「厚塗」', ['訓練', '5 張圖'], '同一個地方中斷了 3 次，所以停下來。']);
  assert.deepEqual([learnt().sub.at(-1), learnt({failed: false}).foot[0].word], ['訓練視窗裡寫著原因', '打開訓練視窗'], 'a server of the version before gives no reason');
  const film = past({id: 'film v1', at: NOW - 6e4, films: [{id: 'v2', words: '漂走', sent: 'Drifts.', state: 'done', took: 187, seconds: 5, seed: 3, picture: true, shown: [864, 480]}, {id: 'v1'}]}); assert.deepEqual([film.big, film.sub, did(film), film.shape.src, film.what.sent, film.what.facts], ['做好了', ['今天 13:59', '用了 3 分 07 秒'], ['film'], '/api/videos/v2/first.png', 'Drifts.', ['影片', '5 秒', '2 支', '種子 3']]);
});

test('as many pictures come back as were asked for', () => {
  const n = (...jobs) => ui.wantedOf(jobs), one = (nth, more = {}) => old('x' + nth + JSON.stringify(more), 60 - nth, {nth}, more);
  assert.equal(n(one(0), one(1, {redraw_of: 'x', round: 1})), 1, 'what was drawn again by itself was not asked for');
  assert.equal(n(one(0), one(1, {series: 'x'}), one(2, {series: 'x'})), 3);
  assert.equal(n(one(0), one(1, {redraw_of: 'x', round: 0}), one(2, {series: 'x'})), 2);
  assert.equal(n(one(0), one(3, {series: 'x'})), 4, 'two of them were deleted since');
  assert.equal(n(one(5, {redraw_of: 'x'})), 1, 'one that was drawn once more by hand stands alone');
});

test('all pictures of an old set have a place of the same size', () => {
  for (const n of [5, 6, 9, 20, 64]) for (const ratio of [1, 3 / 4, 16 / 9, 9 / 16]) for (const [w, h] of [[342, 287], [360, 460], [272, 232], [300, 72]]) {
    const g = plain(ui.gridOf(n, ratio, w, h, 8)), last = g.boxes.at(-1), where = JSON.stringify([n, ratio, w, h, g.cols, g.w, g.h]);
    assert.equal(g.boxes.length, n); assert.ok(g.width <= w && last.y + g.h === g.height, where); assert.ok(Math.min(g.w, g.h) >= 62, where);
    assert.ok(Math.abs(g.w / g.h / ratio - 1) < .05, where); assert.ok(g.height <= h || Math.min(g.w, g.h) < 130, 'higher only when they would be small: ' + where);
  }
});

test('the work of now is told above an old one', () => {
  assert.deepEqual(plain(ui.nowOf(ui.viewOf(world()))), [], 'nothing goes on, so nothing is said');
  const [row] = plain(ui.nowOf(ui.viewOf(drawn()))); assert.deepEqual([row.title, row.open, row.act.do, row.sub[0], /剩 40 秒/.test(row.sub.filter(Boolean).join())], ['一隻貓', 'now', 'stop', '現在', true]);
  const over = old('a', 1), told = ui.viewOf(world({data: {...world().data, jobs: [over]}, news: [{id: 'a', job: over, kind: 'done', age: 1}]})); assert.deepEqual(plain(ui.nowOf(told))[0].sub.slice(0, 2), ['剛才', '畫好了'], 'it is over, and so it says');
});
