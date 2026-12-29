'use strict';
// What a picture changed, and the steps of a group, as the page tells them. See board_ui/change.js. The pictures are drawn here, no file is needed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/change.js'), 'utf8').replace(/\r\n/g, '\n');
const pure = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n');
// As a plain function. In a context of its own every use of Math went the long way, and this file took two minutes.
const ui = new Function('negativePrompt', pure + '\nreturn {differenceOf, around, together, markOf, partFor, factsOf, factWords, sharedOf, stepsIn, fromWords, numberOf, ownEach};')('Text, watermark, blurry subject');
const plain = value => JSON.parse(JSON.stringify(value));

// ---- where two pictures differ
const W = 256, H = 192;
const scene = (more = () => null, dx = 0, light = 0) => {
  const o = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x + dx, c = more(x, y) ?? [90 + 60 * Math.sin(u / 17) * Math.cos(y / 13), 110 + 40 * Math.cos(u / 29), 70 + 50 * Math.sin((u + y) / 23)], i = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) o[i + k] = c[k] + light;
    o[i + 3] = 255;
  }
  return o;
};
const box = (x0, y0, x1, y1, c) => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1 ? c : null, is = (a, b) => ui.differenceOf(a, b, W, H);

test('the same picture has no place', () => assert.equal(is(scene(), scene()).kind, 'none'));
test('what a model moves by itself, or a shift of two points, is no change', () => {
  for (const light of [-5, 4]) assert.deepEqual([is(scene(), scene(undefined, 0, light)).kind, is(scene(), scene(undefined, 0, light)).tone], ['none', false]);
  assert.equal(is(scene(), scene(undefined, 2)).kind, 'none');
});
test('a picture that became colder, darker or paler is not called unchanged', () => {
  const cast = by => { const o = scene(); for (let i = 0; i < o.length; i++) if (i % 4 < 3) o[i] += by[i % 4]; return o; }, by = f => { const o = scene(); for (let i = 0; i < o.length; i++) if (i % 4 < 3) o[i] = f(o[i], o, i - i % 4); return o; };
  for (const [name, now] of [['colder', cast([-14, -14, 14])], ['a little warmer', cast([8, 0, -8])], ['lighter', cast([8, 8, 8])], ['much darker', cast([-30, -30, -30])], ['less light', by(v => v * .9)]]) assert.equal(is(scene(), now).kind, 'tone', name);
  const d = is(scene(), scene(box(150, 60, 200, 120, [220, 30, 30]), 0, 12));
  assert.deepEqual([d.kind, d.places.length, d.tone], ['places', 1, true], 'a thing that changed too keeps its place');
});
test('one thing is one place, where it is', () => {
  const d = is(scene(), scene(box(150, 60, 200, 120, [220, 30, 30])));
  assert.equal(d.kind, 'places');
  assert.equal(d.places.length, 1);
  const p = d.places[0];
  assert.ok(Math.abs(p.x - 150 / W) < .04 && Math.abs(p.y - 60 / H) < .05 && Math.abs(p.w - 50 / W) < .06, JSON.stringify(p));
});
test('a small thing beside a large one is kept, the largest first', () => {
  const d = is(scene(), scene((x, y) => box(20, 20, 110, 170, [10, 10, 10])(x, y) ?? box(200, 30, 214, 38, [250, 250, 250])(x, y)));
  assert.equal(d.places.length, 2);
  assert.ok(d.places[0].weight > d.places[1].weight);
  assert.ok(d.places[1].x > .7);
});
test('what covers most of it is much, another picture is whole', () => {
  assert.equal(is(scene(), scene(box(20, 8, 220, 186, [200, 40, 40]))).kind, 'whole');
  assert.equal(is(scene(), scene(box(30, 20, 200, 160, [200, 40, 40]))).kind, 'much');
  assert.equal(is(scene(), scene(() => [250, 250, 250])).kind, 'whole');
});
test('the frame holds the whole place and stays in the picture', () => {
  for (const p of [{x: 0, y: 0, w: .05, h: .6}, {x: .9, y: .9, w: .1, h: .1}, {x: .2, y: .4, w: .7, h: .1}]) {
    const q = ui.around(p, .8);
    assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= 1.0001 && q.y + q.h <= 1.0001);
    assert.ok(q.x <= p.x + .001 && q.y <= p.y + .001 && q.x + q.w >= p.x + p.w - .001 && q.y + q.h >= p.y + p.h - .001, JSON.stringify([p, q]));
  }
});
test('a mark goes a little beyond the place, as far on every side, and stays on the picture', () => {
  const is4 = (m, want) => ['l', 't', 'r', 'b'].forEach((k, i) => assert.ok(Math.abs(m[k] - want[i]) < 1e-9, `${k}: ${m[k]} and not ${want[i]}`));
  is4(ui.markOf({x: .4, y: .4, w: .2, h: .2}, 2), [.375, .35, .625, .65]);
  is4(ui.markOf({x: 0, y: .9, w: 1, h: .1}, 1), [0, .875, 1, 1]);
});
test('far places are left out of the pair and counted', () => assert.equal(ui.together([{x: 0, y: 0, w: .2, h: .2}, {x: .8, y: .8, w: .1, h: .1}]).rest, 1));
test('a cut fills its frame, and what was asked for lies in it', () => {
  for (const [q, w, h, shape] of [[{x: .1, y: .7, w: .3, h: .2}, 72, 72, 1.5], [{x: 0, y: 0, w: 1, h: .4}, 58, 96, .75], [{x: .6, y: .1, w: .2, h: .8}, 90, 96, 1]]) {
    const p = ui.partFor(q, w, h, shape);
    assert.ok(Math.abs(p.w * shape / p.h - w / h) < .001, 'nothing is stretched');
    assert.ok(p.x >= -1e-9 && p.y >= -1e-9 && p.x + p.w <= 1.0001 && p.y + p.h <= 1.0001, JSON.stringify(p));
    const middle = [q.x + q.w / 2, q.y + q.h / 2];
    assert.ok(middle[0] >= p.x && middle[0] <= p.x + p.w && middle[1] >= p.y && middle[1] <= p.y + p.h);
  }
});

// ---- what else is different
const job = (id, more = {}, result = {size: [1152, 864], steps: 8, turbo: true}) => ({id, status: 'done', options: {}, reference_url: '/reference/' + id, result, ...more}), fresh = (id, more, result) => job(id, {reference_url: null, ...more}, result);
test('only what differs from the picture it was made from is told', () => {
  const from = job('a', {options: {style: {name: '水彩'}, negative: '人物, 文字'}}, {size: [1152, 864], steps: 25, turbo: false});
  const facts = ui.factsOf(job('b', {options: {previous: 'a', negative: '文字、車子'}}), from);
  assert.deepEqual(plain(facts.map(ui.factWords)), ['步數 完整 25 步 → 加速 8 步', '畫風 水彩 → 沒有', '不要有 +車子 −人物']);
  assert.deepEqual(plain(ui.factsOf(job('b'), job('a'))), []);
  assert.deepEqual(plain(ui.factsOf(job('b'), null)), [], 'without the other one nothing is claimed');
});
test('the usual list of a new picture is never told, and a change of it takes nothing off', () => {
  const LIST = 'text, watermark, blurry subject', first = fresh('a', {options: {negative: LIST + '，文字'}}), told = (j, from) => plain(ui.factsOf(j, from).map(ui.factWords));
  assert.deepEqual(told(job('b', {options: {previous: 'a'}}), first), []);
  assert.deepEqual(told(job('b', {options: {previous: 'a', negative: '人物'}}), first), ['不要有 +人物']);
  assert.deepEqual(told(job('c', {options: {previous: 'b'}}), job('b', {options: {negative: '人物'}})), ['不要有 −人物'], 'two changes can be compared');
  assert.deepEqual(plain(ui.sharedOf([first, fresh('b', {options: {negative: LIST + '，文字'}})])), ['加速 8 步', '1152 × 864', '不要有 文字']);
  assert.deepEqual(plain(ui.sharedOf([fresh('a', {options: {negative: LIST}}), fresh('b', {options: {negative: LIST}})])), ['加速 8 步', '1152 × 864']);
});
test('another way of drawing and another strength of a style are told', () => {
  const told = (a, b) => plain(ui.factsOf(job('b', {options: b}), job('a', {options: a})).map(ui.factWords)), look = (strength, text = 'wash') => ({style: {name: '水彩', text, lora: 'w.safetensors', strength}});
  assert.deepEqual(told({}, {sampler: 'euler', schedule: 'beta'}), ['畫法 標準 → euler · beta']);
  assert.deepEqual(told({}, {sampler: 'er_sde', schedule: 'simple'}), [], 'the usual one by its name');
  assert.deepEqual(told(look(1), look(.6)), ['畫風強度 1 → 0.6']);
  assert.deepEqual(told(look(1), look(1, 'ink')), ['畫風 水彩 → 改過的 水彩']);
});
test('a side that was rounded is no other size, and a press without words tells only the size', () => {
  assert.deepEqual(plain(ui.factsOf(job('b', {}, {size: [1920, 1088]}), job('a', {}, {size: [1920, 1080]}))), []);
  const large = ui.factsOf(job('b', {options: {refine: true, previous: 'a'}, reference_url: '/reference/b'}, {size: [2304, 1728], steps: 4}), job('a', {options: {negative: '人物'}}));
  assert.deepEqual(plain(large.map(ui.factWords)), ['尺寸 1152 × 864 → 2304 × 1728']);
});
test('what all have in common is said once, and what differs somewhere is not in it', () => {
  const look = {options: {style: {name: '水彩'}, negative: '文字'}};
  assert.deepEqual(plain(ui.sharedOf([job('a', look), job('b', look)])), ['水彩', '加速 8 步', '1152 × 864', '不要有 文字']);
  assert.deepEqual(plain(ui.sharedOf([job('a', look), job('b', look, {size: [1152, 864], steps: 25, turbo: false}), {id: 'c', status: 'failed', options: {}}])), ['水彩', '1152 × 864', '不要有 文字']);
});

// ---- the steps
const said = list => plain(list.map(s => [s.words, ui.numberOf(s.pics), s.facts.map(ui.factWords).join('；'), s.pics.map(p => p.own).join('｜')]));
const steps = (jobs, more = {}) => {
  const rows = jobs.map((j, i) => ({j, n: i + 1})).reverse(), at = new Map(rows.map(r => [r.j.id, r]));
  return ui.stepsIn(rows, {says: j => j.words, why: j => j.error ?? '', fromOf: j => {
    const id = j.options.previous, ahead = j.status === 'waiting' && at.get(j.options.after);
    if (ahead) return {kind: 'after', job: ahead.j, n: ahead.n};
    if (!id) return j.reference_url ? {kind: 'own', job: null} : null;
    return at.has(id) ? {kind: 'here', job: at.get(id).j, n: at.get(id).n} : more.fromOf?.(id) ?? {kind: 'gone', job: null};
  }});
};
const edit = (id, words, previous, more = {}) => job(id, {words, options: {previous, ...more.options}, reference_url: '/reference/' + id, ...more.row}, more.result);
test('one request is one step, however many pictures it gave', () => {
  const list = steps([fresh('a', {words: '一'}), ...['b', 'c', 'd'].map((id, i) => edit(id, '二', 'a', {row: {batch: 'x', nth: i + 1}})), edit('e', '三', 'c')]);
  assert.deepEqual(plain(list.map(s => [s.words, ui.numberOf(s.pics)])), [['三', '5'], ['二', '2–4'], ['一', '1']]);
  assert.deepEqual(plain(list.map((s, i) => ui.fromWords(s, list[i + 1] ?? null))), ['從 3 改的', '', '']);
});
test('two requests with the same words right after each other are one step, but not from another picture or with other settings', () => {
  assert.equal(steps([fresh('a', {words: '一'}), edit('b', '二', 'a'), edit('c', '二', 'a')]).length, 2);
  assert.equal(steps([fresh('a', {words: '一'}), edit('b', '二', 'a'), edit('c', '二', 'b')]).length, 3);
  assert.equal(steps([fresh('a', {words: '一'}), edit('b', '二', 'a'), edit('c', '二', 'a', {result: {size: [1152, 864], steps: 25, turbo: false}})]).length, 3);
  assert.deepEqual(said(steps([fresh('a', {words: '一'}), edit('b', '二', 'a'), edit('c', '二', 'a', {options: {sampler: 'euler', schedule: 'beta'}})])).slice(0, 2), [['二', '3', '畫法 標準 → euler · beta', ''], ['二', '2', '', '']]);
  assert.equal(steps([fresh('a', {words: '一'}), fresh('b', {words: '一', options: {sampler: 'er_sde', schedule: 'beta'}})]).length, 2, 'new pictures too');
});
test('pictures of one request stay one step while they are drawn', () => {
  const full = {size: [1152, 864], steps: 25, turbo: false}, part = (id, status) => edit(id, '戴上帽子', 'a', {row: {batch: 'x', status}, options: {turbo: true}, result: status === 'done' ? undefined : null});
  const list = steps([fresh('a', {words: '一'}, full), part('b', 'done'), part('c', 'running')].map(j => ({...j, result: j.status === 'running' ? null : j.result})));
  assert.deepEqual(said(list), [['戴上帽子', '2–3', '步數 完整 25 步 → 加速 8 步', '｜'], ['一', '1', '', '']]);
});
test('a change that waits for a picture stands behind that one, and not behind the one before', () => {
  const wait = {...edit('d', '帽子換成紅色', 'b', {options: {after: 'c'}}), status: 'waiting', result: null}, list = steps([fresh('a', {words: '一'}), edit('b', '二', 'a'), edit('c', '加一頂帽子', 'b'), wait]);
  assert.equal(ui.fromWords(list[0], list[1]), '接在 3 後面');
  assert.deepEqual(plain(list[0].facts), []);
});
test('a picture of a request that was drawn later once more says which one it belongs to', () => {
  const list = steps([fresh('a', {words: '一'}), edit('b', '二', 'a', {row: {batch: 'x'}}), edit('c', '三', 'a'), edit('d', '二', 'a', {row: {batch: 'x'}})]);
  assert.deepEqual(plain(list.map(s => s.again ?? 0)), [2, 0, 0, 0]);
});
test('what failed is a step of its own, and two alike are one line', () => {
  const lost = (id, error) => ({id, status: 'failed', words: '跳', options: {previous: 'a'}, error});
  const list = steps([fresh('a', {words: '一'}), lost('b', '記憶體不夠'), lost('c', '記憶體不夠'), lost('d', '停電'), edit('e', '二', 'a')]);
  assert.deepEqual(plain(list.map(s => [!!s.lost, s.pics.length, s.why ?? ''])), [[false, 1, ''], [true, 1, '停電'], [true, 2, '記憶體不夠'], [false, 1, '']]);
});
test('where it comes from is said only when the row below is not that picture', () => {
  const photo = {...edit('a', '二', undefined), reference_url: '/reference/a'};
  delete photo.options.previous;
  const list = steps([photo, edit('b', '三', 'x'), edit('c', '四', 'y')], {fromOf: id => id === 'y' ? {kind: 'elsewhere', job: job('y')} : null});
  assert.deepEqual(plain(list.map((s, i) => ui.fromWords(s, list[i + 1] ?? 'own'))), ['從另一個資料夾的圖改的', '從一張已刪除的圖改的', '']);
  assert.equal(ui.fromWords(list[2], null), '從你的照片改的');
});
test('a redraw after a check stands with the picture that it repairs, and says what it adds', () => {
  const list = steps([fresh('a', {words: '一'}), fresh('b', {words: '一', options: {redraw_of: 'a', missed: [{want: '蘑菇'}]}})]);
  assert.equal(list.length, 1);
  assert.deepEqual(plain(list[0].pics.map(p => p.own)), ['補上：蘑菇', '']);
});
test('what only one of them has stands below that one, and a number between them that is another step is left out', () => {
  const full = {size: [1152, 864], steps: 25, turbo: false}, lost = {id: 'c', status: 'failed', words: '二', options: {previous: 'a'}, error: '已停止'};
  const list = steps([fresh('a', {words: '一'}), edit('b', '二', 'a', {row: {batch: 'x'}}), edit('c', '二', 'a', {row: {batch: 'x'}, options: {redraw_of: 'b'}, result: full})]);
  assert.deepEqual(said(list)[0], ['二', '2–3', '', '完整 25 步｜']);
  assert.equal(ui.numberOf([{n: 7}, {n: 5}]), '5、7');
  assert.equal(ui.numberOf([{n: 8}, {n: 7}, {n: 5}]), '5、7–8');
  assert.equal(steps([lost]).length, 1);
});
test('what came after his own words is not told where nobody heard of it', () => {
  const LIST = 'text, watermark, blurry subject', late = {aspect: null, negative: '杯子、文字、人物', avoid_after: ['文字', '人物']}, told = (j, from) => plain(ui.factsOf(j, from).map(ui.factWords));
  const change = (options, ...result) => told(job('b', {options: {...late, ...options}}, ...result), job('a', {options: {negative: '杯子'}}));
  assert.deepEqual(change({}), [], 'the model of a change does not read the field');
  assert.deepEqual(change({}, null), [], 'and while it waits that is known already');
  assert.deepEqual(change({avoid_after: ['人物']}), ['不要有 +文字'], 'the writer was told of the others');
  assert.deepEqual(change({avoid_after: true}), ['不要有 +文字 +人物'], 'an older one does not say which');
  // The model of a new picture reads it, but not with few steps and not from other pictures.
  const made = (options, ...result) => told(fresh('b', {options: {aspect: '1:1', negative: LIST + '，文字', avoid_after: ['文字'], ...options}}, ...result), fresh('a')), full = {size: [1152, 864], steps: 8, turbo: true};
  assert.deepEqual([made({}, {...full, negative: LIST + '，文字'}), made({}, null)], [['不要有 +文字'], ['不要有 +文字']]);
  assert.deepEqual([made({turbo: true}, {...full, negative: ''}), made({turbo: true}, null), made({}, full), made({helpers: [{}]}, null), made({style_ref: 'x.png'}, null)], [[], [], [], [], []]);
  // Of a set only those say it whose words were written again. Two requests that differ by nothing else are one step.
  const three = [{avoid_after: ['文字']}, {}, {}].map((o, nth) => edit('b' + nth, '二', 'a', {row: {batch: 'x', nth}, options: {negative: '文字', ...o}}));
  assert.deepEqual(said(steps([fresh('a', {words: '一'}), ...three]))[0], ['二', '2–4', '', '不要有 +文字｜不要有 +文字｜']);
  assert.equal(steps([fresh('a', {words: '一'}), edit('b', '二', 'a'), edit('c', '二', 'a', {options: {negative: '文字', avoid_after: ['文字']}})]).length, 2);
});
test('each picture of one sentence says what it has of its own', () => {
  const own = jobs => [...ui.ownEach(jobs).values()], wrote = (id, prompt) => fresh(id, {prompt, options: {typed: '街角的咖啡館', expanded: true}});
  assert.deepEqual(own([fresh('a', {batch: 'x', options: {apart: ['照原句']}}), fresh('b', {batch: 'x', options: {apart: ['遠景', '黃昏']}})]), ['照原句', '遠景，黃昏']);
  assert.deepEqual(own([wrote('a', '街角的咖啡館，雪地，藍色腳踏車，天色灰藍。'), wrote('b', '街角的咖啡館，午後的光，藍色腳踏車，路面乾燥。'), fresh('c', {prompt: '街角的咖啡館'})]), ['雪地，天色灰藍', '午後的光，路面乾燥', '照原句'], 'older ones: what no other text has');
  assert.deepEqual(own([wrote('a', '一樣的字。'), wrote('b', '一樣的字。')]), ['', '']);
});
test('pictures that differ only by the seed are called so, and no others', () => {
  const chance = jobs => !!steps(jobs)[0].chance, drawn = (id, seed, more = {}) => fresh(id, {words: '一', prompt: '一', batch: 'x', ...more}, {size: [1152, 864], steps: 8, turbo: true, seed});
  assert.equal(chance([drawn('a', 1), drawn('b', 2)]), true);
  assert.equal(chance([drawn('a', 1), drawn('b', 1)]), false, 'the same seed');
  assert.equal(chance([drawn('a', 1), drawn('b', 2, {prompt: '一，雪地'})]), false, 'another text');
  assert.equal(chance([drawn('a', 1)]), false);
});
