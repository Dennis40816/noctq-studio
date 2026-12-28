// Rules of the page that need no browser. Run: node --test "tests/*.test.cjs"
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = ['shared.js', 'board.js', 'draft.js', 'wall.js', 'home.js', 'four.js', 'room.js', 'diagnose.js', 'talk.js', 'phone.js', 'record.js', 'read.js', 'curve.js', 'words.js'].map(name => fs.readFileSync(path.join(__dirname, '../board_ui', name), 'utf8')).join('\n').replace(/\r\n/g, '\n');
const blocks = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]);
const names = ['chartTicks', 'chartKept', 'chartZoomed', 'chartOnward', 'fourOf', 'fourFit', 'placeStep', 'placeAtStart', 'homeRow', 'ownSize', 'ownRender', 'isOwn', 'readPresets', 'readLimits', 'checkView', 'followPoints', 'composePrompt', 'splitStyle', 'encodedSize', 'promptWeight', 'editSide', 'extendSize', 'refineSize', 'measuredEdit', 'measuredPair', 'seedNote', 'withKeepWarm', 'splitStage', 'leaseView', 'timingText', 'boardGraph', 'sampledBy', 'pngPrompt', 'pastPage', 'families', 'familyIds', 'matches', 'medianDuration', 'jobPace', 'restSeconds', 'steadyLeft', 'roundLeft', 'formatDuration', 'longLeft', 'curveOf', 'nearestPoint', 'trialNote', 'cardUse', 'outsideText', 'inlineOf', 'blocksOf', 'treeOf', 'cardLine', 'waitWords', 'endNote', 'wordTokens', 'pictureTokens', 'fitTalk', 'asksOf', 'fitWords', 'toldOf', 'sizeAt', 'castName', 'castOf', 'factsOf', 'settingsText', 'askText', 'fitCast', 'baseOf', 'nextOf', 'markNext', 'nextTree', 'noteOf', 'wishesIn', 'unmet', 'qrCode', 'levelName', 'levelNow', 'levelSent', 'wallRows', 'wallBeside', 'cardNumbers', 'partsOf'];
const PAGE = {unet: 'model.safetensors', clip: 'clip.safetensors', vae: 'vae.safetensors'};
const ui = vm.runInNewContext(blocks.join('\n') + `\n;({${names.join(',')}})`, {PAGE, TextDecoder, Uint8Array, DataView});
const plain = value => JSON.parse(JSON.stringify(value));

test('a model thinks as much as was chosen, as long as it can', () => {
  const some = ['off', 'low', 'high'], always = ['low', 'medium'];
  assert.deepEqual([['off', '不思考'], ['on', '思考'], ['max', '思考：最高'], ['huge', '思考：huge']].filter(([level, name]) => ui.levelName(level) !== name), []);
  // [the levels, what was chosen, what the page shows, what it sends]
  for (const [levels, chosen, now, sent] of [[some, undefined, 'off', undefined], [some, 'high', 'high', 'high'], [some, 'off', 'off', undefined], [some, 'max', 'off', undefined], [always, undefined, 'low', undefined], [always, 'low', 'low', 'low'], [always, 'off', 'low', undefined], [[], 'high', '', undefined], [null, 'high', '', undefined], [undefined, undefined, '', undefined]])
    assert.deepEqual([ui.levelNow(levels, chosen), ui.levelSent(levels, chosen)], [now, sent], `${levels} ${chosen}`);
});

test('of a series at most four have a cell, and only the last cell changes', () => {
  for (const total of [1, 2, 3, 4]) for (let at = 0; at < total; at++) assert.deepEqual(plain(ui.fourOf(total, at)), [0, 1, 2, 3].slice(0, total), `${total} have a cell each`);
  for (const total of [5, 6, 12, 99]) for (let at = 0; at < total; at++) {
    const shown = plain(ui.fourOf(total, at)), about = `${total}, number ${at + 1} is drawn`; assert.deepEqual(shown.slice(0, 3), [0, 1, 2], about); assert.equal(shown.length, 4, about);
    assert.ok(shown.includes(at), about + ': it has a cell'); assert.ok(shown[3] > 2 && shown[3] < total, about);
  }
  assert.deepEqual([[6, 0], [6, 3], [6, 4], [6, 5], [6, -1]].map(x => plain(ui.fourOf(...x))[3]), [3, 3, 4, 5, 3]);
});

test('the cells are as large as the room lets them be, and none is cut', () => {
  const rooms = [[390, 580, 4], [412, 496, 4], [286, 320, 4], [380, 72, 4], [820, 620, 8], [1400, 700, 8]], shapes = [16 / 9, 9 / 16, 1, .75, 3, 1 / 3];
  for (const [w, h, gap] of rooms) for (const shape of shapes) for (const n of [1, 2, 3, 4]) {
    const lay = ui.fourFit(n, shape, w, h, gap), about = `${n} of ${shape.toFixed(2)} in ${w}x${h}`, b = plain(lay.boxes); assert.equal(b.length, n, about);
    assert.ok(lay.width <= w && lay.height <= h && b.every(c => c.x >= 0 && c.y >= 0 && c.x + lay.w <= lay.width + 1 && c.y + lay.h <= lay.height), about + ': inside');
    assert.ok(Math.abs(lay.w - lay.h * shape) <= Math.max(1, shape) + .01, `${about}: ${lay.w}x${lay.h} has the shape`);
    b.forEach((c, i) => b.slice(i + 1).forEach(d => assert.ok(d.y >= c.y + lay.h + gap || d.x >= c.x + lay.w + gap && d.y === c.y, about + ': in their order, with a gap')));
    for (let cols = 1; cols <= n; cols++) { const rows = Math.ceil(n / cols), most = Math.min((w - gap * (cols - 1)) / cols, (h - gap * (rows - 1)) / rows * shape); assert.ok(lay.w >= Math.floor(most / 1.13), `${about}: ${cols} beside each other would be ${most} wide, and not ${lay.w}`); }
  }
  const cols = (...x) => ui.fourFit(...x).cols; // On an upright phone two wide ones stand one above the other, and two upright ones beside each other.
  assert.deepEqual([cols(2, 16 / 9, 390, 580, 4), cols(2, 9 / 16, 390, 580, 4), cols(4, 9 / 16, 390, 580, 4), cols(4, 1, 390, 580, 4), cols(4, 16 / 9, 1400, 700, 8), cols(3, 9 / 16, 1400, 700, 8)], [1, 2, 2, 2, 2, 3]);
  // The third one of two rows stands in the middle. And a little less room moves nothing.
  const three = ui.fourFit(3, 9 / 16, 390, 580, 4); assert.equal(three.cols, 2); assert.equal(three.boxes[2].x, Math.round((three.width - three.w) / 2));
  const line = [...Array(60).keys()].map(i => cols(4, 16 / 9, 390, 580 - i, 4, 1)); assert.deepEqual([...new Set(line)], [1], 'it stays while the room changes a little');
});

test('the wall shows every picture in its order and in its shape', () => {
  const kinds = [1.78, 1.5, 1, .75, .5625, 1.33, 2.4, .42], shapes = Array.from({length: 300}, (_, n) => kinds[n * 7 % 8]);
  for (const [width, want, gap] of [[390, 140, 3], [360, 130, 3], [1392, 225, 6], [1872, 240, 6]]) for (const count of [1, 2, 5, 40, 300]) for (const ends of [true, false]) {
    const {boxes, height} = ui.wallRows(shapes.slice(0, count), width, want, gap, ends), rows = new Map(), about = `${count} pictures on ${width}`; assert.equal(boxes.length, count, about);
    boxes.forEach((b, n) => { rows.set(b.y, [...rows.get(b.y) ?? [], b]); assert.ok(Math.abs(b.w / b.h / shapes[n] - 1) < .12, `${about}: ${n} is ${b.w}x${b.h} and should be ${shapes[n]}`); });
    const all = [...rows.values()]; assert.ok(all.every(r => r.every((b, n) => !n || b.x === r[n - 1].x + r[n - 1].w + gap)), about + ': side by side'); assert.ok(all.every(r => r.at(-1).x + r.at(-1).w <= width + 1), about + ': inside');
    assert.ok(all.slice(0, -1).every(r => Math.abs(r.at(-1).x + r.at(-1).w - width) <= 1), about + ': the rows are full'); assert.equal(height, all.at(-1)[0].y + all.at(-1)[0].h, about);
  }
  // Beside the large picture they fill the room to its edges, and lose no more than a narrow edge for it.
  let filled = 0;
  for (const [width, height] of [[560, 640], [400, 520], [700, 700], [300, 250]]) {
    const {boxes} = ui.wallBeside(shapes, width, height, 180, 6); if (!boxes.length) continue; filled++;
    assert.equal(Math.max(...boxes.map(b => b.x + b.w)), width); assert.equal(Math.max(...boxes.map(b => b.y + b.h)), height);
    boxes.forEach((b, n) => assert.ok(Math.abs(Math.log(b.w / b.h / shapes[n])) < .27, `${n} is ${b.w}x${b.h} and should be ${shapes[n]}`));
  }
  assert.ok(filled > 1, 'there is a way to fill most of them');
});

test('every place is a step in the history of the browser', () => {
  // The history as a browser keeps it: a list, and where one is in it.
  let list = [{at: 'home', n: 0}], now = 0;
  const to = place => {
    const step = plain(ui.placeStep(list[now], place)); if (!step) return 'stays';
    if (step.go) { now += step.go; return ui.placeStep(list[now], place) === null ? 'back ' + -step.go : 'lost'; }
    if (step.push) { list = [...list.slice(0, now + 1), step.push]; now++; return 'forward'; }
    list[now] = step.put; return 'instead';
  }, back = () => { now--; return list[now].at + (list[now].id ? ' ' + list[now].id : ''); };
  const one = (id, few = false) => ({at: 'one', id, few}), wall = few => ({at: 'wall', few: !!few}), home = {at: 'home'};
  assert.deepEqual([to(home), to(wall()), to(one('a')), to(one('b')), back(), back(), now], ['stays', 'forward', 'forward', 'instead', 'wall', 'home', 0], 'a picture leads to where the first one was opened from');
  assert.deepEqual([to(one('a')), to(one('b')), to(wall()), to(one('c')), back(), back(), now], ['forward', 'instead', 'instead', 'forward', 'wall', 'home', 0], 'from home into a picture, and on to all of them');
  assert.deepEqual([to(wall()), to(one('a')), to(wall()), to(one('a')), to(home), now], ['forward', 'forward', 'back 1', 'forward', 'back 2', 0], 'home is the first step, from everywhere');
  assert.deepEqual([to(wall(true)), to(one('a', true)), to(wall(true)), back(), now], ['forward', 'instead', 'instead', 'home', 0], 'a few pictures have no wall, so there is one step');
  assert.deepEqual([to({at: 'photo', few: false}), to(one('a')), back(), now], ['forward', 'instead', 'home', 0], 'a photo of his own');
  assert.ok(!('few' in list[1]), 'only the place is kept');
});

test('loaded again is the same place, and opened anew is home', () => {
  const here = {at: 'one', id: 'a', n: 2, from: 'wall'}, start = (...a) => ui.placeAtStart(...a)?.at ?? 'home';
  assert.deepEqual([start('reload', false, here), start('back_forward', false, here), start('navigate', true, here)], ['one', 'one', 'one'], 'loaded again, come back to, and taken up after a sleep');
  assert.deepEqual([start('navigate', false, here), start('prerender', false, here), start(undefined, false, here)], ['home', 'home', 'home'], 'the same address opened once more');
  assert.deepEqual([start('reload', false, null), start('reload', false, {at: 'moon'}), start('reload', false, {})], ['home', 'home', 'home'], 'nothing of this page');
});

test('the low row has one square for a group and one for what is drawn', () => {
  const job = (id, result = {url: id}) => ({id, result}), group = (...all) => ({shown: all.find(j => j.result) ?? all[0], all});
  const row = (groups, now = null, ids = [], places = 4) => Array.from(ui.homeRow(groups, now, ids, places), x => x.id + (x.now ? ' now' : '') + (x.job ? ' ' + x.job.id : ''));
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map(id => job(id)), run = job('x', null);
  assert.deepEqual(row([]), []);
  assert.deepEqual(row([group(a), group(b, c), group(d)]), ['a a', 'b b', 'd d'], 'the newest of each group');
  assert.deepEqual(row([a, b, c, d, e].map(j => group(j))), ['a a', 'b b', 'c c', 'd d'], 'as many as there are places');
  assert.deepEqual(row([group(a)], run), ['x now', 'a a'], 'a new one that is drawn comes first');
  assert.deepEqual(row([group(a), group(run, b), group(c)], run), ['x now b', 'a a', 'c c'], 'a change that is drawn has the square of its group');
  assert.deepEqual(row([group(a), group(b), group(c)], run, ['a', 'b', 'x']), ['x now', 'c c'], 'a series is one square');
});

test('the browser can read every script of the page', () => {
  const folder = path.join(__dirname, '../board_ui'), scripts = fs.readdirSync(folder).filter(name => name.endsWith('.js'));
  assert.ok(scripts.includes('board.js') && scripts.includes('models.js') && scripts.includes('backup.js'));
  for (const name of scripts) new vm.Script(fs.readFileSync(path.join(folder, name), 'utf8'), {filename: name}); // It is read, and not run.
});

test('the code to scan is the one that another program makes', () => {
  const hash = rows => require('node:crypto').createHash('sha256').update(rows.map(row => row.map(Number).join('')).join('\n')).digest('hex').slice(0, 16), address = length => ('https://my-pc.yak-bebop.ts.net/' + 'abcdefghijklmnopqrstuvwxyz0123456789-.:/'.repeat(4)).slice(0, length);
  // Every length from 1 to 134 was compared with segno 1.6.6, module by module. These are one of each size, and the address of the page tests.
  assert.deepEqual(plain([[17, 21], [32, 25], [53, 29], [78, 33], [106, 37], [134, 41], [31, 25]].map(([length, size]) => { const code = ui.qrCode(address(length)); return [code.length === size && code.every(row => row.length === size), hash(code)]; })), [[true, '24f1c9bc2f81d675'], [true, '45f1cb2dcedd6b92'], [true, 'c60080b8cf5f4be5'], [true, 'c72bb84ce41a506a'], [true, '77dab320524934d7'], [true, 'd21127dde8c54839'], [true, '2c7e53fed09c60f4']]);
  assert.equal(ui.qrCode(address(135)), null, 'too long');
  assert.equal(ui.qrCode('https://電腦.ts.net/'), null, 'an address has no such letters');
});

test('presets come from the server, best quality first', () => {
  const text = {'16:9': [1920, 1080], '1:1': [1440, 1440]};
  const out = ui.readPresets({presets: {draft: {label: '較快', text}, ultra: {label: '極致', note: '最慢', text, edit_side: 1024, edit_least: 768}, quality: {label: '品質優先', text}}});
  assert.deepEqual(Object.keys(out), ['ultra', 'quality', 'draft']);
  assert.deepEqual(plain(out.ultra), {label: '極致', note: '最慢', text, render: text, edit_least: 768, edit_side: 1024, edit_pair_side: 0});
});

test('a typed size is drawn the way the server draws it', () => {
  const own = {least: 256, most: 4096, shape: 3}, square = side => ({render: {'1:1': [side, side]}});
  // The same numbers as in test_graphs.py.
  for (const [size, side, render] of [[[820, 1200], 1440, [1184, 1728]], [[820, 1200], 2048, [1696, 2496]], [[1000, 1000], 1152, [1152, 1152]], [[2560, 1440], 1440, [1920, 1088]], [[3000, 1000], 1440, [2496, 832]], [[2400, 1792], 2048, [2400, 1792]]]) {
    assert.deepEqual(plain(ui.ownSize(size.join('x'), own)), size);
    assert.deepEqual(plain(ui.ownRender(square(side), size)), render);
  }
  for (const wrong of ['255x500', '4097x3000', '3100x1000', 'x', '820x', '16:9', undefined]) assert.equal(ui.ownSize(wrong, own), null);
  assert.deepEqual(['820x1200', 'x', '820x', '820.5x-3', '1e3x', '16:9', 'own', undefined].map(ui.isOwn), [true, true, true, true, true, false, false, false], 'the fields stay while somebody types');
});

test('a preset that draws near two thousand pixels or more says so', () => {
  const out = ui.readPresets({presets: {ultra: {label: '極致', text: {'16:9': [2752, 1536]}}, quality: {label: '高品質', text: {'16:9': [1920, 1080]}}}});
  assert.equal(out.ultra.label, '極致（2K）');
  assert.equal(out.quality.label, '高品質');
});

test('versions of one picture form one family', () => {
  const job = (id, family, status = 'done') => ({id, family, status, result: status === 'done' ? {} : null});
  // Newest first. The server says which family each belongs to, so one that is not loaded ties the rest together all the same.
  const jobs = [job('e', 'x', 'running'), job('d', 'a', 'failed'), job('x', 'x'), job('c', 'gone'), job('b', 'a'), job('r', 'gone'), job('a', 'a'), job('old')];
  const seen = (...given) => plain(ui.families(...given)).map(f => [f.id, f.shown.id, f.busy?.id ?? null, f.size]);
  assert.deepEqual(seen(jobs), [['x', 'x', 'e', 2], ['a', 'b', null, 3], ['gone', 'c', null, 2], ['old', 'old', null, 1]], 'the newest finished one is the cover');
  assert.deepEqual(seen(jobs, {a: 9, gone: 2}).map(f => f[3]), [1, 9, 2, 1], 'how many there are is what the server counts');
  assert.deepEqual(seen([job('n', 'n', 'failed'), job('m', 'n', 'queued')]), [['n', 'm', 'm', 2]], 'no picture yet: the one that is drawn');
  assert.deepEqual(plain(ui.familyIds(jobs, 'a')), ['a', 'b', 'd'], 'oldest first');
  assert.deepEqual(plain(ui.familyIds(jobs, 'old')), ['old'], 'a server that knows no families yet');
});

test('the size after extending or refining is known before sending', () => {
  // The same numbers as noctq_extend.plan and noctq_sizes.refine_size.
  const quality = {edit_side: 1440, edit_least: 1024};
  assert.deepEqual(plain(ui.extendSize(quality, 1920, 1080, '9:16')), [1088, 1920]);
  assert.deepEqual(plain(ui.extendSize(quality, 800, 600, '1:1')), [1024, 1024]);
  assert.equal(ui.extendSize(quality, 1920, 1088, '16:9'), null, 'it has this shape already');
  assert.equal(ui.extendSize({edit_side: 0}, 800, 600, '1:1'), null, 'the server did not say how large');
  assert.deepEqual(plain(ui.refineSize(2752 * 1536, 1376, 768)), [2752, 1536]);
  assert.equal(ui.refineSize(2752 * 1536, 2752, 1536), null, 'nothing larger to refine to');
  assert.equal(ui.refineSize(2752 * 1536, 2000, 400), null, 'too long');
});

test('limits follow the server and ignore broken values', () => {
  assert.equal(ui.readLimits({limits: {megapixels: 50}}).megapixels, 50);
  assert.equal(ui.readLimits({limits: {megapixels: '50', count: 0}}).megapixels, 100);
  assert.equal(ui.readLimits(null).count, 100);
});

test('only a warning about a finished picture is shown', () => {
  assert.equal(ui.checkView(undefined), null);
  assert.equal(ui.checkView({level: 'ok', items: []}), null);
  assert.deepEqual(plain(ui.checkView({level: 'warn', items: [{code: 'a', title: '改動太小', detail: '幾乎相同'}, {code: 'b'}], changed_share: .004})),
    {items: [{title: '改動太小', detail: '幾乎相同'}], share: '畫面約有不到 1% 不同'});
  assert.equal(ui.checkView({level: 'warn'}).share, '');
});

test('what the picture misses is a warning too', () => {
  const point = (want, verdict) => ({want, seen: '看到' + want, verdict});
  const followed = {level: 'warn', points: [point('紅色大衣', 'yes'), point('兩隻貓', 'no'), point('左手', 'unsure'), {want: 'x', verdict: 'no'}, point('y', 'maybe')]};
  assert.deepEqual(plain(ui.checkView({level: 'ok'}, followed)), {items: [{title: '沒有照做：兩隻貓', detail: '看到的是：看到兩隻貓'}], share: ''});
  assert.equal(ui.checkView({level: 'warn', items: [{title: '改動太小'}]}, followed).items.length, 2);
  assert.equal(ui.checkView({level: 'ok'}, {level: 'ok', points: [point('狐狸', 'yes')]}), null);
  assert.equal(ui.followPoints(followed).length, 3);
  assert.deepEqual(plain(ui.followPoints({points: 'none'})), []);
});

test('unusable preset data is skipped instead of guessed', () => {
  assert.equal(ui.readPresets(null), null);
  assert.equal(ui.readPresets({presets: []}), null);
  assert.equal(ui.readPresets({presets: {quality: {label: 'x', text: {'16:9': ['1920', 1080]}}}}), null);
  const out = ui.readPresets({presets: {quality: {label: 'x', text: {'16:9': [1920, 1080], '5:1': [5000, 1000], '1:1': [0, 0]}}}});
  assert.deepEqual(Object.keys(out.quality.text), ['16:9']);
});

test('the choice about keeping the models is always sent', () => {
  assert.deepEqual(plain(ui.withKeepWarm({seed: 1}, 0)), {seed: 1, keep_warm: 0});
  assert.deepEqual(plain(ui.withKeepWarm({seed: 1}, 300)), {seed: 1, keep_warm: 300});
});

test('a style prompt splits back into the scene and the style', () => {
  assert.deepEqual(plain(ui.splitStyle(ui.composePrompt('a cat\n\non a roof', 'style', 'soft light'))), {text: 'a cat\n\non a roof', style: 'soft light'});
  assert.equal(ui.splitStyle(ui.composePrompt('a cat', 'edit', 'soft light')), null);
  assert.equal(ui.splitStyle(undefined), null);
});

test('the shown edit size matches the encoder', () => {
  const sizes = fs.readFileSync(path.join(__dirname, '../app/noctq_sizes.py'), 'utf8');
  assert.match(sizes, /round\(math\.sqrt\(side \* side \* ratio\) \/ 32\) \* 32/);
  assert.deepEqual(plain(ui.encodedSize(1600, 900, 1024)), [1376, 768]);
  assert.deepEqual(plain(ui.encodedSize(1000, 1000, 896)), [896, 896]);
  assert.deepEqual(plain(ui.encodedSize(1280, 720, 960)), [1280, 704], 'a half goes to the even number, as in Python');
  const quality = {edit_least: 1024, edit_side: 1440, edit_pair_side: 1152}, ultra = {edit_least: 1536, edit_side: 2080, edit_pair_side: 1440};
  assert.deepEqual([[1920, 1080], [1376, 768], [512, 512], [4000, 3000], [0, 0]].map(([w, h]) => ui.editSide(quality, w, h, '')), [1440, 1028, 1024, 1440, 1024]);
  // The same numbers as in test_graphs.py.
  assert.deepEqual([[1920, 1080], [1376, 768], [512, 512], [2752, 1536]].map(([w, h]) => ['original', 'small'].map(helped => ui.editSide(quality, w, h, helped))), [[1440, 1152], [1028, 1028], [1024, 1024], [1440, 1152]], 'a picture that helps makes it no smaller, unless that is wanted');
  assert.deepEqual([[1920, 1080], [1024, 1024], [2752, 1536]].map(([w, h]) => ['original', 'small'].map(helped => ui.editSide(ultra, w, h, helped))), [[1440, 1440], [1440, 1440], [2056, 1440]]);
  assert.equal(ui.editSide(undefined, 10, 10, 'original'), 0);
  const pair = [[896, 14], [1152, 24], [1440, 38]];
  assert.deepEqual([768, 896, 1024, 1152, 1296, 1440, 2056].map(s => ui.measuredPair(pair, s)), [14, 14, 19, 24, 31, 38, null], 'nothing is told about a size that is larger than what was measured');
  assert.deepEqual([768, 896, 1024].map(s => ui.measuredPair([[896, 19]], s)), [19, 19, null]);
  assert.deepEqual([1024, 1232, 1440, 2000].map(s => ui.measuredEdit([[1024, 33], [1440, 85]], s)), [33, 59, 85, 85]);
  assert.match(ui.seedNote({asked_seed: 42, seed: 43}), /42.*43/);
  assert.equal(ui.seedNote({seed: 43}), '');
  assert.deepEqual(['一碗拉麵', 'a red fox', '紅色 fox 35mm', ' ，。', ''].map(t => ui.promptWeight(t)), [4, 6, 8, 0, 0]);
});

test('a waiting stage is split into a short title and its reason', () => {
  assert.deepEqual(plain(ui.splitStage('等待顯卡：顯卡由「main」環境使用中（生圖，已 12 秒）')),
    {title: '等待顯卡', detail: '顯卡由「main」環境使用中（生圖，已 12 秒）'});
  assert.deepEqual(plain(ui.splitStage('取樣中')), {title: '取樣中', detail: ''});
  assert.deepEqual(plain(ui.splitStage(undefined)), {title: '', detail: ''});
});

test('a model is on the card when somebody names it', () => {
  const image = {name: 'NoctQ_V4_int8_convrot.safetensors', called: 'NoctQ V4'}, large = {name: 'hf.co/me/Qwen4:Q4', called: 'Qwen4'}, lease = more => ({lease: {state: 'busy', mine: true, ...more}});
  assert.equal(ui.cardUse(image, null), '', 'nobody says anything');
  assert.equal(ui.cardUse(image, {queue: {models: ['NoctQ_V4_int8_convrot.safetensors']}}), 'busy', 'ComfyUI draws with it');
  assert.equal(ui.cardUse(image, lease({model: 'NoctQ V4 + 畫風「水彩」'})), 'busy', 'with a trained style');
  assert.equal(ui.cardUse(image, lease({model: 'NoctQ V4', state: 'warm'})), 'kept');
  assert.deepEqual([{model: 'NoctQ V4', mine: false}, {model: 'NoctQ V42'}, {model: null}, {model: 'NoctQ V4', state: 'free'}].map(more => ui.cardUse(image, lease(more))), ['', '', '', ''], 'not ours, another one, not named, and over');
  assert.deepEqual([['Qwen4:Q4'], ['qwen4:q4:latest'], ['Qwen4:Q8'], []].map(loaded => ui.cardUse(large, {loaded})), ['kept', 'kept', '', '']);
  assert.equal(ui.cardUse(large, {loaded: ['Qwen4:Q4'], ...lease({model: 'Qwen4', use: '看圖'})}), 'busy', 'it answers');
});

test('the lease line names the holder, the time and who waits', () => {
  const busy = ui.leaseView({state: 'busy', environment: 'main', mine: false, task: 'image', label: '生圖', seconds: 72,
    waiting: [{environment: 'test', task: 'vision', seconds: 5}]});
  assert.equal(busy.text, '顯卡由「main」環境使用中（生圖，已 1 分 12 秒） · 等候中：「test」讀圖（已等 5 秒）');
  assert.equal(busy.canRelease, false);
  assert.match(ui.leaseView({state: 'busy', environment: 'main', mine: false, label: '生圖', waiting: [{environment: 'main', task: 'ahead'}]}).text, /「main」先補寫/);
  assert.equal(ui.leaseView({state: 'warm', environment: 'test', mine: true, seconds: 3, waiting: []}).canRelease, true);
  assert.equal(ui.leaseView({state: 'warm', environment: 'main', mine: false, seconds: 3, waiting: []}).canRelease, false);
  const free = ui.leaseView({state: 'free', waiting: []});
  assert.deepEqual([free.idle, free.text, free.model], [true, '顯卡空閒', '']);
  assert.equal(ui.leaseView(undefined), null);
  assert.equal(ui.leaseView({state: 'new-state'}), null);
});

test('the lease names the model, and its seconds go on between two answers', () => {
  const lease = {state: 'busy', environment: 'test', mine: false, task: 'vision', label: '讀圖', model: 'Qwen4', use: '看圖', seconds: 58, waiting: [{environment: 'main', task: 'image', seconds: 3}]};
  assert.equal(ui.leaseView(lease).model, '模型：Qwen4（看圖）');
  assert.equal(ui.leaseView(lease, 2).text, '顯卡由「test」環境使用中（讀圖，已 1 分 00 秒） · 等候中：「main」生圖（已等 5 秒）');
  assert.equal(ui.leaseView({...lease, state: 'warm', use: null}).model, '模型：Qwen4');
  const stays = ui.leaseView({...lease, state: 'warm', mine: true, use: '留給訓練圖的描述', waiting: []});
  assert.deepEqual([stays.text, stays.model, stays.canRelease], ['模型仍留在顯存（已 58 秒）', '模型：Qwen4（留給訓練圖的描述）', true]);
  assert.equal(ui.leaseView({...lease, model: undefined, use: undefined}).model, '那邊沒有寫是哪個模型，不影響畫圖', 'another program does not have to say it');
});

test('the numbers of the card are the ones that were reported, and nothing else', () => {
  const whole = {gpu: {name: 'NVIDIA GeForce RTX 5080', util: 98, used_mib: 14650, total_mib: 16303, temp_c: 67}, memory: {free_mib: 16384, total_mib: 65536}}, show = (...a) => { const n = plain(ui.cardNumbers(...a)); return [n.name, ...['use', 'vram', 'ram'].map(k => [n[k].text, n[k].share === null ? null : +n[k].share.toFixed(2)])]; };
  assert.deepEqual(show(whole), ['RTX 5080 · 67°C', ['98%', .98], ['14.3 / 15.9 GB', .9], ['48.0 / 64.0 GB', .75]], 'the words and the bar tell the same');
  assert.deepEqual(show({...whole, gpu: {name: 'NVIDIA RTX A2000', util: 0, used_mib: 0, total_mib: 6144}}).slice(0, 3), ['RTX A2000', ['0%', 0], ['0.0 / 6.0 GB', 0]], 'nothing used is a number too');
  const none = ['未回報', null]; assert.deepEqual([null, {}, {gpu: null, memory: null}, {gpu: {util: null, used_mib: null, total_mib: null}, memory: {free_mib: null, total_mib: 65536}}, {gpu: {util: 400, used_mib: 9, total_mib: 0}, memory: {free_mib: 9, total_mib: 3}}].map(s => show(s)), Array(5).fill(['顯卡', none, none, none]));
  assert.deepEqual(show(null, true)[1], ['讀取中', null], 'the first answer is on its way');
});

test('the notes of a picture tolerate missing keys and never print undefined', () => {
  assert.equal(ui.timingText({size: [1, 1]}), '');
  const text = ui.timingText({timing: {wait: 0, sample: 40.25, total: 52}, warm_start: true, size: [1920, 1080], render_size: [1536, 864]});
  assert.equal(text, '以 1536 × 864 生成，再調整為 1920 × 1080；沿用已載入的模型');
  assert.equal(ui.timingText({timing: {total: 52}, warm_start: true, way: []}), '', 'the steps say it already');
  assert.match(ui.timingText({recovered: true}), /重新啟動後接回/);
  assert.match(ui.timingText({region_grown: .083}), /比選區多 8%/);
  assert.equal(ui.timingText({region_grown: 0}), '');
});

function graph(extra = {}, model = ['1', 0]) {
  const node = (class_type, inputs) => ({class_type, inputs});
  return {
    1: node('UNETLoader', {unet_name: PAGE.unet, weight_dtype: 'default'}),
    2: node('CLIPLoader', {clip_name: PAGE.clip, type: 'qwen_image', device: 'default'}),
    3: node('VAELoader', {vae_name: PAGE.vae}),
    4: node('TextEncodeQwenImage21', {clip: ['2', 0], prompt: 'a fox', negative_prompt: 'text', resolution: 1024}),
    5: node('EmptyLatentImage', {width: 1088, height: 1920, batch_size: 1}),
    6: node('KSampler', {model, positive: ['4', 0], negative: ['4', 1], latent_image: ['5', 0], seed: 7, steps: 25, cfg: 3, sampler_name: 'euler', scheduler: 'simple', denoise: 1}),
    7: node('VAEDecodeTiled', {samples: ['6', 0], vae: ['3', 0], tile_size: 512}),
    8: node('ImageCrop', {image: ['7', 0], width: 1080, height: 1920, x: 4, y: 0}),
    9: node('SaveImage', {images: ['8', 0], filename_prefix: 'NoctQ_Wide_' + 'a'.repeat(32)}),
    ...extra,
  };
}
const job = {result: {seed: 7, steps: 25}};
const apg = {class_type: 'APG', inputs: {model: ['1', 0], eta: 1, norm_threshold: 5, momentum: 0}};
const cache = {class_type: 'EasyCache', inputs: {model: ['1', 0], reuse_threshold: .1, start_percent: .15, end_percent: .95, verbose: false}};
const fresca = {class_type: 'FreSca', inputs: {model: ['20', 0], scale_low: 1, scale_high: 1.25, freq_cutoff: 20}};

function pngWith(texts) {
  const crc = bytes => { let c = ~0; for (const b of bytes) { c ^= b; for (let n = 0; n < 8; n++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const chunk = (kind, body) => { const inner = Buffer.concat([Buffer.from(kind), body]), out = Buffer.alloc(inner.length + 8); out.writeUInt32BE(body.length); inner.copy(out, 4); out.writeUInt32BE(crc(inner), out.length - 4); return out; };
  const all = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.alloc(13)), ...texts.map(([key, value]) => chunk('tEXt', Buffer.from(key + '\0' + JSON.stringify(value)))), chunk('IEND', Buffer.alloc(0))]);
  return Uint8Array.from(all).buffer;
}

test('the workflow viewer reads the graph beside the canvas that ComfyUI also stores', () => {
  const canvas = ['workflow', {nodes: [{id: 1, type: 'KSampler'}], extra: {prompt: 'no'}}];
  for (const texts of [[['prompt', graph()], canvas], [canvas, ['prompt', graph()]]]) assert.deepEqual(plain(ui.pngPrompt(pngWith(texts))), plain(graph()));
  assert.throws(() => ui.pngPrompt(pngWith([canvas])), /工作流記錄/);
});

test('the workflow viewer accepts a job that is still drawn', () => {
  assert.equal(Object.keys(ui.boardGraph(graph(), {status: 'running', options: {}})).length, 9);
});

test('the workflow viewer accepts the known graphs', () => {
  assert.equal(Object.keys(ui.boardGraph(graph(), job)).length, 9);
  assert.equal(Object.keys(ui.boardGraph(graph({7: {class_type: 'VAEDecode', inputs: {samples: ['6', 0], vae: ['3', 0]}}}), job)).length, 9);
  assert.equal(Object.keys(ui.boardGraph(graph({20: apg, 21: fresca}, ['21', 0]), job)).length, 11);
  const cached = {...apg, inputs: {...apg.inputs, model: ['22', 0]}};
  assert.equal(Object.keys(ui.boardGraph(graph({22: cache, 20: cached, 21: fresca}, ['21', 0]), job)).length, 12);
  assert.equal(Object.keys(ui.boardGraph(graph({22: cache}, ['22', 0]), job)).length, 10);
});

test('the workflow viewer knows a sampler and a schedule that somebody chose', () => {
  const drawn = (sampler_name, scheduler) => { const g = graph(); Object.assign(g[6].inputs, {sampler_name, scheduler}); return g; }, by = options => ({...job, options});
  assert.equal(Object.keys(ui.boardGraph(drawn('heun', 'karras'), by({sampler: 'heun', schedule: 'karras'}))).length, 9);
  assert.equal(Object.keys(ui.boardGraph(drawn('euler', 'beta'), by({schedule: 'beta'}))).length, 9);
  for (const options of [{}, {sampler: 'heun'}, {sampler: 'er_sde', schedule: 'karras'}]) assert.throws(() => ui.boardGraph(drawn('heun', 'karras'), by(options)), /無法匯出/);
});

test('the workflow viewer knows the eight step model', () => {
  const lora = {class_type: 'LoraLoaderModelOnly', inputs: {model: ['1', 0], lora_name: 'chatrlabs-omni-turbo-8step-fp32.safetensors', strength_model: 1}};
  const shift = {class_type: 'ModelSamplingFlux', inputs: {model: ['29', 0], max_shift: .6935, base_shift: .5, width: 1088, height: 1920}};
  const fast = (sampler, extra) => { const g = graph(extra, ['30', 0]); Object.assign(g[6].inputs, {sampler_name: sampler, steps: 8, cfg: 1}); return g; };
  const quick = {result: {seed: 7, steps: 8}};
  assert.equal(Object.keys(ui.boardGraph(fast('er_sde', {29: lora, 30: shift}), quick)).length, 11);
  // The LoRA of a trained style has any name, and it stands below everything else.
  const style = {class_type: 'LoraLoaderModelOnly', inputs: {model: ['1', 0], lora_name: '厚塗-v2-900.safetensors', strength_model: .8}};
  const above = {...lora, inputs: {...lora.inputs, model: ['60', 0]}};
  assert.equal(ui.boardGraph(fast('er_sde', {60: style, 29: above, 30: shift}), quick)[60].inputs.lora_name, '厚塗-v2-900.safetensors');
  assert.equal(Object.keys(ui.boardGraph(graph({60: style}, ['60', 0]), {result: {seed: 7, steps: 25}})).length, 10);
  for (const bad of [fast('euler', {29: lora, 30: shift}), fast('er_sde', {30: {...shift, inputs: {...shift.inputs, model: ['1', 0]}}}),
    fast('er_sde', {29: {...lora, inputs: {...lora.inputs, lora_name: 'other.safetensors'}}, 30: shift})])
    assert.throws(() => ui.boardGraph(bad, quick), /無法匯出/);
});

test('the workflow viewer knows an edit that encodes its words once', () => {
  const n = (class_type, inputs) => ({class_type, inputs});
  const edit = (pair, cfg = 1) => {
    const g = graph({4: n('LoadImage', {image: 'b'.repeat(32) + '.png'}), 5: n('TextEncodeMingImageEdit', {clip: ['2', 0], prompt: 'x', 'images.image_1': ['31', 0]}),
      7: n('VAEDecode', {samples: ['6', 0], vae: ['3', 0]}), 8: n('SaveImage', {images: ['25', 0], filename_prefix: 'NoctQ_Ref_' + 'a'.repeat(32)}), 25: n('SplitImageWithAlpha', {image: ['7', 0]}),
      28: n('QwenImage21Cache', {model: ['1', 0], device: 'cpu', dtype: 'int8'}), 31: n('ImageScale', {image: ['4', 0], width: 1376, height: 768}), 33: n('VAEEncode', {pixels: ['31', 0], vae: ['3', 0]}),
      35: n('ReferenceLatent', {conditioning: ['5', 0], latent: ['33', 0]}), 37: n('EmptyLatentImage', {width: 1376, height: 768, batch_size: 1}),
      ...(pair ? {10: n('LoadImage', {image: 'c'.repeat(32) + '.png'}), 32: n('ImageScale', {image: ['10', 0], width: 1024, height: 1024}), 34: n('VAEEncode', {pixels: ['32', 0], vae: ['3', 0]}),
        36: n('ReferenceLatent', {conditioning: ['35', 0], latent: ['34', 0]})} : {})}, ['28', 0]);
    delete g[9]; Object.assign(g[6].inputs, {cfg, positive: [pair ? '36' : '35', 0], negative: [pair ? '36' : '35', 0], latent_image: ['37', 0]}); return g;
  };
  assert.equal(Object.keys(ui.boardGraph(edit(false), job)).length, 14);
  assert.equal(Object.keys(ui.boardGraph(edit(true), job)).length, 18);
  assert.throws(() => ui.boardGraph(edit(false, 3), job), /無法匯出/, 'guidance needs both texts');
  // Words alone draw the first steps in the style of pictures. An older picture has one seed twice.
  const led = (more = {}) => {
    const g = edit(true), {seed, denoise, latent_image, ...ways} = g[6].inputs;
    g[38] = n('TextEncodeMingImageEdit', {clip: ['2', 0], prompt: 'x'});
    g[39] = n('KSamplerAdvanced', {...ways, model: ['1', 0], positive: ['38', 0], negative: ['38', 0], latent_image, noise_seed: seed, start_at_step: 0, end_at_step: 3});
    g[6] = n('KSamplerAdvanced', {...ways, latent_image: ['39', 0], noise_seed: seed + 2 ** 31, start_at_step: 3, end_at_step: ways.steps, ...more}); return g;
  };
  for (const more of [{}, {noise_seed: job.result.seed}]) assert.equal(Object.keys(ui.boardGraph(led(more), job)).length, 20);
  assert.deepEqual([ui.sampledBy(led()).seed, ui.sampledBy(led()).denoise], [job.result.seed, 1]);
  for (const more of [{noise_seed: job.result.seed + 1}, {start_at_step: 4}, {latent_image: ['37', 0]}]) assert.throws(() => ui.boardGraph(led(more), job), /無法匯出/);
  const lost = edit(true); delete lost[36];
  assert.throws(() => ui.boardGraph(lost, job), /無法匯出/);
});

test('the workflow viewer accepts the graphs of the newer kinds', () => {
  const n = (class_type, inputs) => ({class_type, inputs}), save = from => n('SaveImage', {images: [from, 0], filename_prefix: 'NoctQ_Ref_' + 'a'.repeat(32)});
  const decode = n('VAEDecode', {samples: ['6', 0], vae: ['3', 0]}), split = n('SplitImageWithAlpha', {image: ['7', 0]});
  const tile = graph({7: n('VAEDecode', {samples: ['6', 0], vae: ['24', 0]}), 9: save('25'), 25: split,
    23: n('SeamlessTiling', {model: ['1', 0], tile_x: true, tile_y: true}), 24: n('SeamlessTilingVAE', {vae: ['3', 0], tile_x: true, tile_y: true})}, ['23', 0]);
  delete tile[8];
  assert.equal(Object.keys(ui.boardGraph(tile, job)).length, 11);
  const kept = {28: n('QwenImage21Cache', {model: ['1', 0], device: 'cpu', dtype: 'int8'})};
  const edit = graph({...kept, 4: n('LoadImage', {image: 'b'.repeat(32) + '.png'}), 7: decode, 8: save('25'), 25: split,
    5: n('TextEncodeQwenImage21', {clip: ['2', 0], vae: ['3', 0], prompt: 'x', negative_prompt: '', resolution: 1024, 'images.image_1': ['4', 0]})}, ['28', 0]);
  edit[6].inputs = {...edit[6].inputs, positive: ['5', 0], negative: ['5', 1], latent_image: ['5', 2]};
  delete edit[9];
  assert.equal(Object.keys(ui.boardGraph(edit, job)).length, 10);
  // Only an edit has references to keep.
  assert.throws(() => ui.boardGraph(graph(kept, ['28', 0]), job));
  const refined = (denoise, extra = {}) => {
    const g = graph({5: n('LoadImage', {image: 'b'.repeat(32) + '.png'}), 7: decode, 9: save('25'), 25: split,
      26: n('ImageScale', {image: ['5', 0], width: 2752, height: 1536}), 27: n('VAEEncode', {pixels: ['26', 0], vae: ['3', 0]}), ...extra});
    delete g[8]; g[6].inputs = {...g[6].inputs, latent_image: ['27', 0], denoise}; return g;
  };
  assert.equal(Object.keys(ui.boardGraph(refined(.4), job)).length, 11);
  assert.throws(() => ui.boardGraph(refined(1), job), /無法匯出/, 'a refined picture never starts from nothing');
  assert.throws(() => ui.boardGraph(refined(.4, {10: n('LoadImage', {image: 'c'.repeat(32) + '.png'})}), job), /無法匯出/);
});

test('a picture saved at the size it was drawn has no resize step', () => {
  const direct = graph({9: {class_type: 'SaveImage', inputs: {images: ['7', 0], filename_prefix: 'NoctQ_Wide_' + 'a'.repeat(32)}}});
  delete direct[8];
  assert.equal(Object.keys(ui.boardGraph(direct, job)).length, 8);
});

test('the workflow viewer still refuses anything unexpected', () => {
  const refuse = raw => assert.throws(() => ui.boardGraph(raw, job), /無法匯出/);
  const lost = graph();
  delete lost[8];
  refuse(lost);                                                                             // the saved picture comes from nowhere
  refuse(graph({30: apg}));
  refuse(graph({20: {...apg, class_type: 'LoadLora'}}, ['20', 0]));
  refuse(graph({20: apg, 21: fresca}));                                                    // sampler skips the patches
  refuse(graph({20: apg, 21: {...fresca, inputs: {...fresca.inputs, model: ['1', 0]}}}, ['21', 0]));
  refuse(graph({22: cache, 20: apg, 21: fresca}, ['21', 0]));                               // the cache is left out of the chain
  refuse(graph({}, ['2', 0]));
  refuse(null);
});

test('the search in the page follows the rules of the server', () => {
  const file = 'D:\\wide_1\\output\\NoctQ_Ref_0a1b_00001_.png';
  assert.equal(ui.matches(['A red fox', '紅狐狸'], file, ' fox  red'), true);
  assert.equal(ui.matches(['A red fox'], file, 'fox noctq_ref_0A1B'), true);
  assert.equal(ui.matches(['A red fox'], file, 'ref'), false, 'a plain word is not a file name');
  assert.equal(ui.matches(['A red fox'], file, 'wide_1'), false, 'the folder does not count');
  assert.equal(ui.matches(['A red fox'], undefined, ''), true);
});

test('rows beyond the newest page stay in order and leave no gap', () => {
  const row = (id, created) => ({id, created}), ids = rows => plain(rows.map(j => j.id));
  const page = [row('f', 6), row('e', 5)];
  assert.deepEqual(ids(ui.pastPage([row('e', 5), row('d', 4), row('b', 2), row('c', 2), row('d', 4)], page, 'created')), ['d', 'c', 'b']);
  assert.deepEqual(ids(ui.pastPage([row('x', 6), row('a', 5)], page, 'created')), ['a'], 'a row that left the page itself is gone');
  assert.deepEqual(ids(ui.pastPage([row('a', 1)], [], 'created')), []);
});

test('the reader keeps the original and its expansion apart', () => {
  const parts = options => plain(ui.partsOf({prompt: 'moon over the sea', options}));
  assert.deepEqual(parts({typed: '  moon  ', expanded: true}), [
    {name: '你寫的', text: 'moon', mark: null},
    {name: '補寫後的', text: 'moon over the sea', mark: {text: 'moon over the sea'}},
  ]);
  assert.deepEqual(parts({expand: true}), [{name: '你寫的', text: 'moon over the sea', mark: null}]);
  assert.deepEqual(parts({}), [{name: '你寫的', text: 'moon over the sea', mark: {text: 'moon over the sea'}}]);
  assert.deepEqual(parts({style_only: true, style_details: '  ink  '}), [{name: '補寫後的', text: 'ink', mark: {text: 'ink', look: true}}]);
  for (const option of ['style_only', 'refine', 'extend_only', 'cutout_only']) assert.deepEqual(parts({[option]: true}), []);
});

test('every id the script asks for exists in the page', () => {
  const html = fs.readFileSync(path.join(__dirname, '../board_ui/index.html'), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate id');
  const made = new Set(['restoreCancelNotice']);
  const scripts = source + ['models.js', 'backup.js'].map(name => fs.readFileSync(path.join(__dirname, '../board_ui', name), 'utf8')).join('\n');
  const missing = [...scripts.matchAll(/\bel\('([^']+)'\)/g)].map(m => m[1]).filter(id => !ids.includes(id) && !made.has(id));
  assert.deepEqual([...new Set(missing.filter(id => !/^(job-|file$|drop$|thumb$|name$|pick$|rm$)/.test(id)))], []);
});

test('the page needs no inline style or script', () => {
  const html = fs.readFileSync(path.join(__dirname, '../board_ui/index.html'), 'utf8');
  assert.doesNotMatch(html, /\sstyle=|<style|\son[a-z]+=|<script(?![^>]*\ssrc=)/i);
});

test('earlier jobs of a kind say how long the whole job, one step and the end take', () => {
  const job = (total, wait, sample) => ({result: {seconds: 16, steps: 8, timing: {wait, total, sample, decode: 1.5, save: .5}}});
  assert.deepEqual(plain(ui.jobPace([job(24, 0, 12), job(66, 42, 12), job(25, 0, 16)])), {first: 0, next: null, draw: {new: 24, ready: 24, same: 24}, total: 24, sample: 12, step: 1.5, tail: 2});
  assert.deepEqual(plain(ui.jobPace([])), {first: 0, next: null, draw: {new: null, ready: null, same: null}, total: null, sample: null, step: null, tail: null});
});

test('the time of a batch counts every text, and loading a large model once', () => {
  const job = (total, more = {}) => ({result: {seconds: 9, timing: {total, ...more}}}), all = jobs => ui.jobPace(jobs.slice(0, 5), jobs);
  // From the first moment of its first picture. Before the start the server says it, see steps.js.
  const batch = (pace, pictures, vary, large, text) => pace.total + ui.restSeconds(pace, {left: pictures - 1, vary, texts: vary ? pictures - 1 : 0}, large, true, text);
  // A large model: 30 seconds for loading and the first text, 4 for each of the next three. Then four pictures.
  const own = [job(12, {words: 'ready'}), job(12, {words: 'ready'}), job(12, {words: 'ready'}), job(58, {write: 42, more: 12, texts: 4})];
  const shared = [job(8, {words: 'same'}), job(8, {words: 'same'}), job(8, {words: 'same'}), job(46, {write: 30})];
  for (const jobs of [own, [...own, ...shared], [...shared, ...own]]) {
    const pace = all(jobs);
    assert.deepEqual([pace.first, pace.next, pace.total, batch(pace, 4, true, true, 6)], [30, 4, 46, 94], 'what else was drawn changes nothing');
  }
  assert.equal(batch(all([...own, ...shared]), 4, false, true, 6), 70);
  assert.equal(batch(all(shared), 4, true, true, 6), 46 + 3 * (16 + 6), 'nobody has measured one more text yet');
  assert.equal(batch(all(own), 9, true, true, 6), 2 * 46 + 7 * 16, 'it is loaded again after eight texts');
  // The built-in model writes one before each picture. With the same words, only the first picture waits for it.
  const each = [job(16, {write: 6}), job(16, {write: 6})], one = [job(7, {words: 'same'}), job(16, {write: 6})];
  assert.deepEqual([batch(all([...each, ...one]), 4, true, false, 6), batch(all([...one, ...each]), 4, false, false, 6)], [64, 37]);
  assert.equal(batch(all([job(10)]), 4, false, false, 6), 40, 'nothing was written');
  // What is left after the picture of the moment.
  const pace = all([...own, ...shared]), left = (b, further) => ui.restSeconds(pace, {left: 3, ...b}, true, further, 6);
  assert.deepEqual([left({vary: false, texts: 0}), left({vary: true, texts: 0}), left({vary: true, texts: 2}, true), left({vary: true, texts: 1}, false)], [24, 36, 44, 24 + 46]);
  assert.equal(ui.restSeconds(pace, {left: 3, vary: true, texts: 3}, true, true, 6, true), 36, 'the plan of the running picture holds the other texts already');
  assert.equal(left({left: 11, vary: true, texts: 9}, true), 2 * 12 + 5 * 16 + 46 + 3 * 16, 'eight texts at most before this picture, and the others later');
  const small = all([...each, ...one]);
  assert.equal(ui.restSeconds(small, {left: 3, vary: true, texts: 3}, false, true, 6), 48, 'the built-in model writes for one picture');
});

test('the countdown never goes up for a small correction, and it ends with the job', () => {
  let held = null, now = 0;
  const shown = [];
  // The estimate jumps about by several seconds, as the three parts of a job used to do.
  for (let real = 24; real >= 0; real -= .7, now += 700) {
    held = ui.steadyLeft(held, 'a', Math.max(0, real + 5 * Math.sin(now / 900)), now);
    shown.push(ui.roundLeft(held.left));
  }
  for (let i = 1; i < shown.length; i++) assert.ok(shown[i] <= shown[i - 1], shown.join());
  assert.ok(held.left < 4, String(held.left));
  assert.ok(shown.every((v, i) => !i || shown[i - 1] - v <= 5), shown.join());
});

test('an estimate that was far off is corrected at once, and another job starts its own countdown', () => {
  const first = ui.steadyLeft(null, 'a', 20, 0);
  assert.equal(ui.steadyLeft(first, 'a', 90, 1000).left, 90);
  assert.equal(ui.steadyLeft(first, 'b', 40, 1000).left, 40);
  assert.equal(ui.steadyLeft(first, 'a', null, 5000).left, 15);
  assert.equal(ui.steadyLeft(null, 'a', null, 0), null);
  assert.deepEqual([3.4, 14, 23, 33, 63, 200].map(ui.roundLeft), [4, 14, 23, 35, 70, 210]);
});

test('a long run is counted in minutes, and only its last ten in seconds', () => {
  assert.deepEqual([12000, 7200, 3570, 660, 200, 14].map(ui.longLeft), ['3 小時 20 分', '2 小時', '1 小時', '11 分鐘', ui.formatDuration(210), ui.formatDuration(14)]);
});

test('a chart that is enlarged keeps the step under the finger and follows the newest one', () => {
  assert.deepEqual(plain(ui.chartTicks(0, 1000, 5)), {step: 200, at: [0, 200, 400, 600, 800, 1000], digits: 0});
  assert.deepEqual(plain(ui.chartTicks(.052, .148, 5)), {step: .02, at: [.06, .08, .1, .12, .14], digits: 2});
  assert.equal(ui.chartTicks(10, 12, 9, 1).step, 1, 'there is no half step');
  const all = [0, 1000], near = plain(ui.chartZoomed(all, all, 250, 4, 40)); assert.deepEqual(near, [187.5, 437.5]); assert.equal((250 - near[0]) / 250, .25, 'it is where it was');
  assert.deepEqual(plain(ui.chartZoomed(all, all, 1000, 1e6, 40)), [960, 1000], 'not closer than that'); assert.deepEqual(plain(ui.chartZoomed(near, all, 250, .01, 40)), all, 'and not farther than all');
  assert.deepEqual(plain(ui.chartKept([-50, 50], all)), [0, 100]); assert.deepEqual(plain(ui.chartKept([980, 1080], all)), [900, 1000]);
  assert.deepEqual(plain(ui.chartOnward([900, 1000], all, [0, 1030])), [930, 1030], 'the newest'); assert.deepEqual(plain(ui.chartOnward([100, 200], all, [0, 1030])), [100, 200], 'older ones'); assert.equal(ui.chartOnward(null, all, [0, 1030]), null, 'all of it');
});

test('the curve of a run grows to the right and stays in its box', () => {
  const half = ui.curveOf([[10, .5], [50, .1]], 100);
  assert.deepEqual(plain(half), {line: 'M10,4L50,36', under: 'M10,4L50,36V40H10Z', at: [[10, 4], [50, 36]], low: .1, high: .5});
  assert.deepEqual(plain(ui.curveOf([[1, .2], [2, .2]], 2).at[1]), [100, 20], 'a level curve lies in the middle');
  // Pointing between two of its points, or beside it, finds the closest one.
  for (const [step, n] of [[-20, 0], [0, 0], [10, 0], [14, 0], [16, 1], [24, 1], [26, 2], [900, 2]]) assert.equal(ui.nearestPoint([[10, .5], [20, .3], [30, .1]], step), n);
});

test('an empty place says when its picture comes', () => {
  const run = {going: true, step: 'train', phase: 'train', version: 2, done: 500, total: 1500, trying: null}, of = steps => ({file: steps ? `貓-v2-${steps}.safetensors` : null, steps});
  const say = (more, steps, next = 'try') => ui.trialNote({...run, ...more}, next, of(steps));
  assert.equal(say({trying: 500}, 500), '正在畫這一份');
  assert.equal(say({trying: 500}, 0), '還沒畫，輪到就會自動畫');
  assert.equal(say({trying: 0}, 0), '正在畫這一份', 'the model without any training is drawn after it');
  assert.equal(say({trying: 0}, 500), '還沒畫，訓練完會自動補畫', 'that one was not drawn at its turn');
  assert.equal(say({}, 500), '還沒畫，輪到就會自動畫', 'it was only just kept');
  assert.equal(say({done: 700}, 500), '還沒畫，訓練完會自動補畫');
  assert.equal(say({done: 700}, 0), '還沒畫，輪到就會自動畫', 'the next turn makes up for it');
  assert.equal(say({done: 1000, trying: 1000}, 500), '還沒畫，訓練完會自動補畫');
  assert.equal(say({phase: 'try', trying: 0, done: 3}, 500), '還沒畫，輪到就會自動畫', 'after the training all of them are drawn');
  assert.equal(say({step: 'try', phase: 'try', version: null, trying: 500}, 500), '正在畫這一份');
  // The results of an earlier training stay on the page until this one has kept something. Nobody draws them now.
  for (const version of [null, 3]) assert.equal(say({version, done: 0, phase: 'ready'}, 500), '還沒畫');
  for (const other of [null, {...run, going: false}, {...run, stopping: true}, {...run, step: 'cut'}]) assert.equal(ui.trialNote(other, 'try', of(500)), '沒有畫成，按「試畫比較」補畫');
  assert.equal(ui.trialNote(null, 'describe', of(500)), '還沒畫', 'the button would do something else');
});

// The whole answer as the page shows it. A tree holds texts and tags, so nothing in an answer can become a part of the page.
const tree = (text, open = false) => { const blocks = plain(ui.blocksOf(text, open)); return plain(blocks.map((b, i) => ui.treeOf(b, open && i === blocks.length - 1))); };
const tagsOf = node => typeof node === 'string' ? [] : [node[0], ...node[1].flatMap(tagsOf)];

test('an answer becomes headings, lists, tables and code', () => {
  const text = '## 光\n先看**光源**，再看 `暗部`。\n第二行\n\n1. 路燈\n   - 暖\n   - 冷\n\n2. 招牌\n   很亮\n\n| 時間 | 光 |\n| --- | :-: |\n| 夜 | 燈<br>窗 |\n\n> 小\n> 聲\n\n---\n完';
  assert.deepEqual(tree(text), [
    ['h3', ['光']],
    ['p', ['先看', ['strong', ['光源']], '，再看 ', ['code', ['暗部']], '。\n第二行']],
    ['ol', [['li', ['路燈', ['ul', [['li', ['暖']], ['li', ['冷']]], {}]]], ['li', ['招牌\n很亮']]], {start: '1'}],
    ['div', [['table', [['thead', [['tr', [['th', ['時間']], ['th', ['光']]]]]], ['tbody', [['tr', [['td', ['夜']], ['td', ['燈\n窗']]]]]]]]], {class: 'table'}],
    ['blockquote', [['p', ['小\n聲']]]],
    ['hr', []],
    ['p', ['完']],
  ]);
  const [before, code, after] = plain(ui.blocksOf('1. 這樣寫：\n   ```text\n   a red fox,\n     in snow\n   ```\n2. 再來'));
  assert.deepEqual([before.items[0].text, code.text, code.closed, after.start], ['這樣寫：', 'a red fox,\n  in snow', true, 2], 'code inside a list stands alone, and the numbers go on');
  assert.deepEqual(tree('2 * 3 * 4、2**10 和 **沒有結尾'), [['p', ['2 * 3 * 4、2**10 和 **沒有結尾']]], 'a mark that is none stays');
});

test('an answer that is still written looks like the finished one', () => {
  assert.deepEqual(tree('**光', true), [['p', [['strong', ['光']]]]]);
  assert.deepEqual(tree('用 `warm', true), [['p', ['用 ', ['code', ['warm']]]]]);
  for (const start of ['好\n-', '好\n#', '好\n##', '好\n1', '好\n1.', '好\n```', '好\n|', '好\n**']) assert.deepEqual(tree(start, true), [['p', ['好']]], 'the mark waits for its words: ' + start);
  assert.equal(tree('| 時間 | 光 |', true)[0][2].class, 'table', 'the first line of a table is one already');
  // Code without its end is code, and it has no buttons before it is whole.
  const buttons = (text, open) => tree(text, open).at(-1)[1][0][1].filter(x => x[0] === 'button').map(x => x[1][0]);
  assert.deepEqual(plain(ui.blocksOf('```\na fox', true)).map(b => [b.kind, b.text, b.closed]), [['code', 'a fox', false]]);
  assert.deepEqual([buttons('```\na fox', true), buttons('```\na fox\n```', true), buttons('```\na fox', false)], [[], ['複製'], ['複製']]);
  // Letter by letter, what stands above the last part never changes again.
  const text = '# 一\n段落\n接著\n\n- a\n- b\n\n  c\n\n1. x\n2. y\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet a\n\n# b\n```\n尾';
  let before = [];
  for (let n = 1; n <= text.length; n++) {
    const now = plain(ui.blocksOf(text.slice(0, n), true)).map(b => b.src), firm = before.slice(0, -1);
    assert.deepEqual(now.slice(0, firm.length), firm, text.slice(0, n)); before = now;
  }
});

test('nothing in an answer becomes a part of the page', () => {
  const bad = '<script>alert(1)</script> <img src=x onerror=alert(1)>', text = `${bad}\n\n# ${bad}\n\n- ${bad}\n\n| ${bad} |\n|---|\n| ${bad} |\n\n> ${bad}\n\n\`\`\`${'html" onclick="x'}\n${bad}\n\`\`\`\n[連結](javascript:alert(1))`;
  const out = tree(text), known = ['p', 'h3', 'ul', 'li', 'div', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'span', 'button', 'pre'];
  assert.deepEqual([...new Set(out.flatMap(tagsOf))].filter(t => !known.includes(t)), []);
  assert.deepEqual(out[0], ['p', [bad]]);
  assert.equal(JSON.stringify(out.at(-1)), JSON.stringify(['p', ['[連結](javascript:alert(1))']]));
});

test('a very long answer and one that goes wrong are read at once', () => {
  const line = n => `${n}. 這裡有**粗體**和 \`code\`，還有普通的說明文字。`;
  const texts = [Array.from({length: 2000}, (_, n) => line(n)).join('\n'), '**a '.repeat(20000), '`a '.repeat(20001), '-'.repeat(50000) + 'x', '>'.repeat(5000) + 'x', '|' + '-|'.repeat(20000) + 'x\n|' + '-|'.repeat(20000), ' '.repeat(50000) + 'x', '- a\n' + '\n'.repeat(20000) + 'b'];
  for (const text of texts) {
    const begun = performance.now(); tree(text, true);
    assert.ok(performance.now() - begun < 400, text.slice(0, 12) + ' took ' + (performance.now() - begun)); // 2 to 20 ms on a desktop.
  }
});

test('the line above the text box says who uses the card', () => {
  const own = {mine: true, environment: 'test'}, main = {mine: false, environment: 'main'}, free = {state: 'free', waiting: []};
  const line = more => plain(ui.cardLine({lease: free, loaded: false, seconds: 34, ...more})), words = more => line(more).text;
  assert.equal(words({}), '要先載入模型，約 35 秒。');
  assert.equal(words({running: true, offline: true}), '', 'the place of the answer says it then');
  assert.equal(words({offline: true}), '連不上工作台，正在重連。');
  assert.equal(words({lease: undefined}), '', 'nobody knows yet');
  assert.equal(words({lease: {state: 'busy', task: 'train', ...own}}), '正在訓練畫風。送出後，訓練會先讓出顯卡。');
  assert.equal(words({lease: {state: 'busy', task: 'train', ...main}}), '「main」環境正在訓練，要等它練完。');
  assert.equal(words({lease: {state: 'busy', task: 'chat', ...own}}), '其他程式正在問模型，送出後排在它後面。');
  assert.equal(words({lease: {state: 'busy', task: 'talk', ...own}}), '另一題還沒結束，送出後排在它後面。');
  assert.equal(words({lease: {state: 'busy', task: 'talk', ...own}, ending: true}), '剛才那一題正在收尾，送出後排在它後面。', 'it was stopped a moment ago');
  assert.equal(words({lease: {state: 'busy', task: 'image', ...own}}), '正在生圖，送出後排在它後面。');
  assert.equal(words({lease: {state: 'busy', task: 'image', ...main}}), '「main」環境正在生圖，送出後排在它後面。');
  assert.equal(words({lease: {state: 'busy', task: 'look', ...own}}), '要先載入模型，約 35 秒。', 'our own check makes way');
  const warm = {state: 'warm', kept: 'talk', ...own};
  assert.deepEqual(line({lease: warm, loaded: true}), {text: '模型已載入，會馬上回答。', button: '放開顯示卡'});
  assert.deepEqual(line({lease: {...warm, kept: 'chat'}, loaded: true}).button, '放開顯示卡', 'it was loaded for another program');
  assert.equal(words({lease: warm}), '要先載入模型，約 35 秒。', 'another model is there');
  assert.equal(line({lease: warm}).button, '放開顯示卡', 'and it can leave');
  assert.equal(words({lease: {...warm, kept: 'image'}, loaded: true}), '要先載入模型，約 35 秒。');
  // Another program on the card comes before everything about our own work.
  const outside = {model: 'guest:7b', mib: 5400};
  assert.deepEqual(line({outside, lease: warm, loaded: true}), {text: '另一個 Ollama（guest:7b）佔用 5.3 GB 顯存。和工作台的模型擠在一起，畫面會卡。', warn: true, button: '請它讓出'});
  assert.deepEqual(line({outside: {model: null, mib: 6144}}), {text: '別的程式佔用 6.0 GB 顯存。這時再載入模型，畫面可能會卡。', warn: true});
  assert.equal(ui.outsideText(null, true), '');
  assert.equal(ui.outsideText({model: 'guest:7b'}, false), '另一個 Ollama（guest:7b）佔用顯存。這時再載入模型，畫面可能會卡。', 'no size, no figure');
});

test('the place of the answer says what it waits for, and how it ended', () => {
  const wait = (state, seconds, usual = 30) => plain(ui.waitWords(state, seconds, usual));
  assert.deepEqual(wait({state: 'wait', text: '顯卡由本工作台使用中（生圖，已 12 秒）'}, 2), {title: '排隊中', detail: '顯卡由本工作台使用中（生圖，已 12 秒）'});
  assert.deepEqual(wait({state: 'wait', text: '正在確認顯存'}, 2), {title: '正在確認顯存', detail: ''});
  assert.deepEqual(wait({state: 'load'}, 15), {title: '正在載入模型', detail: '約剩 15 秒', part: .5});
  assert.deepEqual(wait({state: 'load'}, 60), {title: '正在載入模型', detail: '比平常久一點', part: .97});
  assert.deepEqual([wait({state: 'read'}, 1), wait({state: 'read'}, 12)], [{title: '正在讀你的問題', detail: ''}, {title: '正在讀你的問題', detail: '已 12 秒'}]);
  assert.deepEqual([wait({state: 'think'}, 1), wait({state: 'think'}, 70)], [{title: '正在思考', detail: ''}, {title: '正在思考', detail: '已 1 分 10 秒'}]);
  assert.equal(wait(null, 0).title, '正在準備');
  const note = (more, last) => ui.endNote({answer: '好', end: 'stop', error: '', full: .1, ...more}, last);
  assert.equal(note({}), '');
  assert.equal(note({end: 'length'}), '寫到長度上限就停了，可以說「繼續」。');
  assert.equal(note({end: 'cut'}), '連線中斷，只收到一部分。');
  assert.equal(note({end: 'cut', answer: ''}), '連線中斷了，沒有收到回答。');
  assert.equal(note({answer: ''}), '這次沒有寫出答案。');
  assert.deepEqual([note({end: 'cutin'}), note({end: 'cutin', answer: ''}), note({end: 'next', answer: ''})], ['你打岔了，寫到這裡停住。', '還沒回答，會和下一句一起回答。', '這一句還沒送出。']);
  assert.match(note({answer: '', end: 'length', think: 'high'}), /^想到長度上限，還沒寫出答案。請選低一點的思考強度/); assert.equal(note({answer: '', end: 'length'}), '這次沒有寫出答案。');
  assert.equal(note({end: 'error', error: '這個模型不能看圖。', answer: ''}), '這個模型不能看圖。');
  assert.equal(note({answer: '', end: 'waits'}), '', 'it was not asked yet');
  assert.match(note({full: .85}), /^這段對話快滿了/); assert.doesNotMatch(note({full: .85}), /忘記/, 'nothing is lost silently'); assert.equal(note({full: .85}, false), '', 'only under the last answer');
});

// ---- diagnose.js and room.js ----
const hex = n => String(n).padStart(32, '0');
// A group as the server tells of it: version n was made at minute n. more: what is different for this one.
const drawnJob = (n, {options = {}, result = {}, ...more} = {}) => ({id: hex(n), created: `2026-12-25T10:${String(n).padStart(2, '0')}:00`, status: 'done', stage: '完成', prompt: '第 ' + n + ' 句', family: hex(1), starred: false, error: null,
  options: {preset: 'quality', turbo: true, ...options}, result: result && {size: [1920, 1088], seed: 100 + n, steps: 8, turbo: true, url: '/image/' + hex(n), ...result}, ...more});
const edited = (n, from, more = {}) => drawnJob(n, {reference_url: '/reference/' + hex(n), ...more, options: {previous: hex(from), ...more.options}});
const tags = cast => plain(cast).map(i => i.tag);

test('a group becomes a cast with the numbers of the group window', () => {
  const failed = edited(3, 2, {status: 'failed', result: null, error: '記憶體不夠\n細節'}), going = edited(4, 2, {status: 'running', result: null}), gone = edited(5, 77), again = edited(6, 77);
  const two = edited(7, 6, {reference2_url: '/reference2/' + hex(7)});
  // The page has the newest first. What the group window numbers from the oldest on, this does too.
  const cast = plain(ui.castOf([two, again, gone, going, failed, edited(2, 1), drawnJob(1)], hex(6)));
  assert.deepEqual(cast.map(i => i.tag), ['1', '2', '3', '4', 'B5', '5', '6', 'R7', '7'], 'a base that is gone stands before the first version that needs it, and only once');
  assert.deepEqual(cast.filter(i => i.none).map(i => [i.tag, i.none]), [['3', '沒畫成'], ['4', '處理中']]);
  assert.deepEqual(cast.filter(i => i.job).map(i => [i.tag, i.base]), [['1', ''], ['2', '1'], ['3', '2'], ['4', '2'], ['5', 'B5'], ['6', 'B5'], ['7', '6']]);
  assert.deepEqual(cast.filter(i => i.now).map(i => i.tag), ['6']);
  // A file of the person is picture 0. One can go on from it with a job that has nothing else beside it.
  const own = ui.castOf([edited(1, 0, {options: {previous: undefined, region_mask: 'x.png'}}), edited(2, 0, {options: {previous: undefined}}), edited(3, 2)], hex(3));
  assert.deepEqual(tags(own), ['0', '1', '2', '3']); assert.deepEqual([own[0].id, own[0].of], [hex(2), 'reference']);
  assert.deepEqual(tags(ui.castOf([drawnJob(1)], hex(1))), ['1']);
  // The older ones are not loaded yet. The numbers are the right ones all the same.
  assert.deepEqual(plain(ui.castOf([edited(3, 2), edited(4, 3)], hex(4), 2)).map(i => [i.tag, i.base ?? '']), [['B3', ''], ['3', 'B3'], ['4', '3']]);
  const names = ['0', '3', 'B5', 'R3'].map(ui.castName); assert.deepEqual(names, ['起始圖', '第 3 張', '第 5 張的底圖', '第 3 張的參考圖']);
});

test('the model is told what was asked, how, and what came of it', () => {
  const tell = {quality: key => ({quality: '高品質'})[key] ?? '', lora: file => file.replace('.safetensors', '')};
  const look = {name: '水彩', text: 'soft', lora: 'water.safetensors', strength: .8}, followed = {points: [{want: '風箏放大', seen: '風箏和之前一樣大。', verdict: 'no'}, {want: '天空是藍色', seen: '藍天', verdict: 'yes'}]};
  const jobs = [drawnJob(1, {options: {negative: '文字'}}), edited(2, 1), edited(3, 2, {prompt: '把左邊的風箏放大', options: {style: look}, result: {followed, checks: {level: 'warn', items: [{title: '看不出有改動', detail: '成品和原圖幾乎相同。請把指令寫得更具體。'}], changed_share: .012}}}),
    edited(4, 3, {prompt: '長長的補寫', options: {typed: '風箏再大', expanded: true}}), edited(5, 4, {status: 'failed', result: null, error: '記憶體不夠\n請再試'}), edited(6, 3, {prompt: '長長的補寫', options: {typed: '風箏再大', expanded: true}}), drawnJob(7, {options: {extend_only: true, extend: '16:9', previous: hex(6)}, reference_url: 'x'})];
  const cast = ui.castOf(jobs, hex(6)), facts = (tag, more = {}) => ui.factsOf(cast.find(i => i.tag === tag), cast, {...tell, ...more});
  assert.equal(facts('1'), '第 1 張｜新圖｜高品質，加速 8 步，1920 × 1088，種子 101\n我寫的：第 1 句\n排除詞：文字');
  assert.equal(facts('3', {liked: true}), '第 3 張｜改圖並換畫風，底圖是第 2 張｜高品質，加速 8 步，1920 × 1088，種子 103｜畫風「水彩」，LoRA water，強度 0.8｜我比較喜歡這張\n我寫的：把左邊的風箏放大\n工作台核對：風箏放大，沒有，看到的是風箏和之前一樣大；天空是藍色，有；看不出有改動：成品和原圖幾乎相同，畫面約有 1% 不同');
  assert.equal(facts('4', {shown: false}), '第 4 張｜改圖，底圖是第 3 張｜高品質，加速 8 步，1920 × 1088，種子 104\n我寫的：風箏再大\n補寫後送出的：長長的補寫\n（這張只附文字，沒有附圖）');
  assert.equal(facts('5'), '第 5 張｜改圖，底圖是第 4 張｜高品質\n我寫的：第 5 句\n沒有成品：沒畫成，記憶體不夠 請再試');
  // What the page measured is a fact of its own: with every version that has a base and a picture, also one that only has another seed or goes along without its picture. Nothing stands there as long as it is not known.
  const known = {[hex(3)]: '畫面中間約 27% 的範圍變了', [hex(4)]: '看不出改變', [hex(6)]: '畫面左邊約 2% 的範圍變了'}, measured = {changed: job => known[job.id] ?? ''};
  assert.ok(facts('3', measured).includes('\n我寫的：把左邊的風箏放大\n和底圖相比：畫面中間約 27% 的範圍變了\n工作台核對：風箏放大，沒有'), 'it stands before what a model saw');
  assert.match(facts('4', {...measured, shown: false}), /\n補寫後送出的：長長的補寫\n和底圖相比：看不出改變\n（這張只附文字，沒有附圖）$/);
  assert.equal(facts('6', measured), '第 6 張｜文字和設定同第 4 張，只換種子 106\n和底圖相比：畫面左邊約 2% 的範圍變了');
  for (const tag of ['1', '5']) assert.equal(facts(tag, {changed: () => '看不出改變'}), facts(tag), 'no base, or no picture');
  for (const tag of ['2', '7']) assert.equal(facts(tag, measured), facts(tag), 'not known yet');
  assert.equal(facts('6'), '第 6 張｜文字和設定同第 4 張，只換種子 106');
  assert.match(facts('7'), /^第 7 張｜延伸到 16:9，底圖是第 6 張｜.*\n我寫的：沒有寫字$/);
  assert.match(ui.factsOf(cast.find(i => i.tag === '4'), cast, {...tell, short: 2}), /補寫後送出的：長長（後面省略）/);
  // The version that has the same words was taken out, so this one says all of it.
  assert.match(ui.factsOf(cast.find(i => i.tag === '6'), cast.filter(i => i.tag !== '4'), tell), /我寫的：風箏再大/);
  assert.match(ui.factsOf(cast[0], cast, {...tell, turbo: false}), /，8 步，/);
  // The file of a finished version is gone. The server sends it without a result then.
  const lost = ui.castOf([drawnJob(1), edited(2, 1, {result: null, missing: true})], hex(1)); assert.equal(lost[1].none, '原檔不在'); assert.match(ui.factsOf(lost[1], lost, tell), /\n沒有成品：原檔不在$/);
  // The workbench drew it once more by itself and added a sentence. The model hears of it, and does not take the seed for the reason.
  const more = {redraw_of: hex(1), missed: ['風箏'], expanded: true, typed: '小孩放風箏'}, written = '小孩放風箏，在草地上。', redrawn = [drawnJob(1, {prompt: written, options: {expanded: true, typed: '小孩放風箏'}}), drawnJob(2, {prompt: written, options: {...more, sent: written + '\n畫面中必須清楚看到：風箏。'}}), drawnJob(3, {prompt: written, options: {expanded: true, typed: '小孩放風箏'}})], again = ui.castOf(redrawn, hex(3));
  assert.equal(ui.factsOf(again[1], again, tell), '第 2 張｜我寫的字和設定同第 1 張，換了種子 102\n工作台自動補畫，因為上一張沒有照做：風箏。送出時多加的字：畫面中必須清楚看到：風箏。');
  assert.equal(ui.factsOf(again[2], again, tell), '第 3 張｜文字和設定同第 1 張，只換種子 103');
  assert.match(ui.factsOf(again[2], again.slice(1), tell), /我寫的：小孩放風箏/, 'it is not the same as the one with the added words');
  assert.match(ui.factsOf(again[1], again.slice(1), tell), /補寫後送出的：小孩放風箏，在草地上。\n工作台自動補畫，因為上一張沒有照做：風箏。送出時多加的字：畫面中必須清楚看到：風箏。$/);
  // Without any words only the style changes. The prompt of the job is its title then, and what was sent is the description of the style.
  const alone = ui.castOf([drawnJob(1), edited(2, 1, {prompt: '改成水彩', options: {style: look, style_only: true, style_details: '柔和的水彩'}})], hex(2)); assert.match(ui.factsOf(alone[1], alone, tell), /^第 2 張｜改畫風，.*\n我寫的：沒有寫字\n補寫後送出的：柔和的水彩$/);
});

test('the text for the model has every part, and only settings that the page has', () => {
  const html = fs.readFileSync(path.join(__dirname, '../board_ui/index.html'), 'utf8'), settings = ui.settingsText({quality: ['草稿', '高品質'], turbo: true, styles: ['水彩', '我的'], ratios: ['16:9', '1:1'], pose: true});
  for (const name of ['步數', '種子', '不要出現', '改這張', '學畫風', '寫成文字', '照一張照片的姿勢', '放大精修', '透明', '無縫圖樣']) { assert.ok(settings.includes(name), name); assert.ok(html.includes(name.replace('無縫圖樣', '無縫')), name + ' is on the page'); }
  // One name for one thing, as the page has it, and what several pictures really get.
  assert.match(settings, /\n- 只改一部分：/); assert.doesNotMatch(settings, /局部|只有種子不同/); assert.match(settings, /- 張數：.*改圖平常還會每張換個說法.*開著補寫時，每張補寫不同內容。/);
  assert.match(html, /<summary[^>]*title="只改一部分"/); assert.match(html, /想保留原句，就在這一頁打開「原話也放進去」/); assert.doesNotMatch(html, /想保留原句，在「其他」/);
  assert.doesNotMatch(ui.settingsText({quality: ['草稿'], ratios: ['1:1']}), /步數|姿勢|false|undefined/);
  const jobs = [edited(1, 0, {options: {previous: undefined, style: {name: '我的', text: 'x'.repeat(300)}}}), edited(2, 1, {options: {expanded: true, typed: '短'}, prompt: '長'.repeat(300)}), edited(3, 2), edited(4, 3)];
  const cast = ui.castOf(jobs, hex(4)), ask = more => ui.askText({cast, shown: ['0', '1', '2', '3', '4'], now: '4', total: 4, settings, ...more}), text = ask({note: ' 風箏一直太小 ', liked: ['3']});
  const parts = [...text.matchAll(/^【(.+)】$/gm)].map(m => m[1]);
  assert.deepEqual(parts, ['圖', '我最想改善的', '我比較喜歡的', '我正在看的', '這個繪圖模型怎麼改圖', '可以調整的設定', '請這樣回答']);
  for (const words of ['0 是起始圖，是我自己加進來的', '由舊到新共 4 張，附上 5 張圖。', '【我最想改善的】\n風箏一直太小\n', '【我比較喜歡的】\n第 3 張\n', '【我正在看的】\n第 4 張\n', '｜我比較喜歡這張', '```\n底圖：第 3 張\n', '畫風「我的」的內容：xxx']) assert.ok(text.includes(words), words);
  assert.doesNotMatch(text, /undefined|null|NaN|\{|\}/);
  assert.match(ask({}), /我沒有另外寫。[\s\S]*我沒有標。/);
  // A measured change is one more line of its version. All else, and with it every instruction, stays the same to the letter.
  const plainer = ask({}), fuller = ask({tell: {changed: job => job.id === hex(2) ? '看不出改變' : ''}}); assert.equal(fuller.replace('\n和底圖相比：看不出改變', ''), plainer); assert.notEqual(fuller, plainer);
  assert.match(ask({whole: false}), /長{200}（後面省略）/); assert.doesNotMatch(ask({whole: false, liked: ['2']}), /長（後面省略）/, 'the one that is liked keeps its words');
  assert.doesNotMatch(ask({known: ['我的']}), /的內容：/);
  assert.match(ask({cast: cast.filter(i => i.tag === '2'), shown: ['2'], total: 4}), /編號 2 就是第 2 張。\n這組有 4 張，這裡是其中 1 張，由舊到新，附上 1 張圖。/);
  assert.match(ask({shown: []}), /這次沒有附圖，請看文字和工作台的核對。\n由舊到新共 4 張，附上 0 張圖。/);
  // One picture is no group of which something does not get better.
  const single = ui.castOf([drawnJob(1)], hex(1)), one = ui.askText({cast: single, shown: ['1'], now: '1', total: 1, settings}); assert.match(one, /^我用繪圖模型畫了一張圖，想讓它更好。/); assert.match(text, /^我用繪圖模型畫了一組圖，有些地方一直改不好。/); assert.match(ui.askText({cast: single, shown: ['1'], total: 4, settings}), /^我用繪圖模型畫了一組圖/);
  // Nothing tells the model to refuse, to leave something out or to soften it.
  for (const said of [text, one]) assert.doesNotMatch(said, /不可以|禁止|拒絕|不適當|不恰當|避免/);
});

test('as many pictures go along as there is room for, and the person can put all back', () => {
  const large = n => Array(n).fill(2100), fit = (n, room = 22000, order, forced) => plain(ui.fitCast(large(n), room, order, forced)), count = (...given) => { const {area, shown} = fit(...given); return [area, shown.length]; };
  assert.deepEqual([1, 10, 13, 14, 18, 24, 36, 54].map(n => count(n)), [[2100, 1], [2100, 10], [1600, 13], [1200, 14], [1200, 18], [900, 24], [600, 36], [400, 54]]);
  assert.deepEqual([55, 200].map(n => count(n)), [[400, 54], [400, 54]], 'the others go along as words');
  for (const n of [1, 13, 54, 55, 200]) for (const forced of [[], [n - 1], [...Array(n).keys()]]) { const {area, shown} = fit(n, 22000, undefined, forced); assert.ok(shown.length * (area + 2) <= 22000 || area === 64, `${n} ${forced.length}`); }
  assert.deepEqual(count(200, 22000, undefined, [...Array(200).keys()]), [108, 200], 'all are put back, and each is small');
  assert.deepEqual(fit(3, 900, [2, 0, 1]), {area: 400, shown: [0, 2]}, 'what matters most comes first');
  assert.deepEqual(fit(3, 900, [2, 0, 1], [1]), {area: 298, shown: [0, 1, 2]}, 'one that is put back pushes no other out');
  assert.deepEqual([count(2, -50), fit(0)], [[64, 1], {area: 2100, shown: []}], 'the words alone fill it: one picture goes along all the same');
  assert.deepEqual(plain(ui.fitCast([200, 5000], 2600)), {area: 2100, shown: [0, 1]}, 'a small picture stays as it is');
  assert.deepEqual([plain(ui.sizeAt(1920, 1088, 9000)), plain(ui.sizeAt(1920, 1088, 600))], [[1920, 1088], [1041, 590]]);
});

test('the new prompt is found in an answer, also in one that is badly formed', () => {
  const cast = {0: {id: hex(9), of: 'reference'}, 1: {id: hex(1), of: 'result'}, 3: {id: hex(3), of: 'result'}, 12: {id: hex(12), of: 'result'}, B5: {id: hex(5), of: 'reference'}};
  const next = (text, more = {}) => { const found = plain(ui.nextOf(ui.blocksOf(text), {cast, now: '12', ...more})); return found && [found.base, found.text, found.note]; }, block = (first, lang = '') => '主要原因：太含糊。\n\n```' + lang + '\n' + first + '\n把風箏放大\n第二行\n```\n';
  const words = '把風箏放大\n第二行';
  for (const [line, base] of [['底圖：第 3 張', '3'], ['底圖：第3張', '3'], ['底圖是第 3 張', '3'], ['**底圖：第 3 張**（風箏最大的那張）', '3'], ['底圖：第三張', '3'], ['Base: 第 3 張', '3'], ['底圖：第 5 張的底圖', 'B5'], ['底圖：版本 3', '3'], ['底圖:版本3', '3'], ['底圖： 第 3 版', '3'], ['底圖：3', '3'], ['**底圖：版本 3**', '3'], ['**底圖**：版本 3。', '3'], ['- 底圖：「版本 3」（風箏最大的那張）', '3'], ['底圖：起始圖', '0'], ['底圖：原圖', '0'], ['底圖：無', ''], ['底圖：沒有', ''], ['底圖：不用底圖', ''], ['底圖：版本 5 的底圖', 'B5'], ['底圖：B5', 'B5'], ['底圖：版本 12', '12']])
    for (const lang of ['', 'text']) assert.deepEqual(next(block(line, lang)), [base, words, ''], line);
  assert.deepEqual(next('```\n\n底圖：版本 3\n\n把風箏放大\n第二行\n```'), ['3', words, ''], 'empty lines');
  assert.deepEqual(next('~~~\n底圖：版本 3\n把風箏放大\n第二行\n~~~'), ['3', words, '']);
  assert.deepEqual(next('底圖：版本 3\n```\n把風箏放大\n第二行\n```'), ['3', words, ''], 'the line stands above the block');
  assert.deepEqual(next('5. 新的提示詞\n   底圖：版本 3\n\n   ```\n   把風箏放大\n   第二行\n   ```'), ['3', words, ''], 'in a list');
  assert.deepEqual(next('```\n底圖：版本 3，把風箏放大\n```'), ['3', '把風箏放大', ''], 'all in one line');
  for (const line of ['底圖：第 3 張，把風箏放大', '底圖：第 3 張 把風箏放大', '底圖：第3張。把風箏放大']) assert.deepEqual(next('```\n' + line + '\n```'), ['3', '把風箏放大', ''], line);
  assert.deepEqual(next('```\n底圖：版本 1\n舊的\n```\n改一下：\n```\n底圖：版本 3\n把風箏放大\n第二行\n```'), ['3', words, ''], 'the last one counts');
  assert.deepEqual(next('```\n底圖：版本 3\n把風箏放大\n第二行\n```\n設定：\n```\n高品質\n```'), ['3', words, ''], 'the one with the line counts');
  assert.deepEqual(next('```\n底圖：版本 3\n底圖：照舊\n```'), ['3', '底圖：照舊', ''], 'only the first line is not a part of it');
  // Without a base that can be used it is the picture that was looked at, and the page says so.
  assert.deepEqual(next('```\n把風箏放大\n第二行\n```'), ['12', words, '它沒有寫從哪一張改，先用你正在看的第 12 張。']);
  assert.deepEqual(next(block('底圖：看起來最好的')), ['12', words, '看不出它要從哪一張改，先用你正在看的第 12 張。']);
  assert.deepEqual(next(block('底圖：版本 99')), ['12', words, '第 99 張不在這組，先用你正在看的第 12 張。']);
  assert.deepEqual(next(block('底圖：版本 99'), {now: ''}), ['12', words, '第 99 張不在這組，先用最新的第 12 張。']);
  assert.deepEqual(next('```\n把風箏放大\n```', {cast: {}, now: ''}), ['', '把風箏放大', '它沒有寫從哪一張改，所以會畫新圖。']);
  assert.deepEqual(next(block('底圖：起始圖'), {cast: {1: cast[1]}, now: '1'}), ['1', words, ''], 'the first picture was made here');
  // Other letters, other numbers and other languages. The line never stays in the prompt.
  for (const [line, base] of [['底图：版本 3', '3'], ['底图:版本3', '3'], ['底图：起始图', '0'], ['底图：无', ''], ['底图：没有', ''], ['底圖：版本三', '3'], ['底圖：第三版', '3'], ['底圖：版本十二', '12'], ['底圖：版本 #3', '3'], ['底圖：版本（3）', '3'], ['底圖：【版本 3】', '3'], ['底圖：版本３', '3'], ['底圖：Version 3', '3'], ['底圖：V3', '3'], ['Base: version 3', '3'], ['Base image: version 3 ', '3'], ['Base: none', ''], ['底圖＝版本 3', '3'], ['底圖 版本 3', '3'], ['底圖是版本 3', '3'], ['5. 底圖：版本 3', '3'], ['底圖：重新畫一張', '']])
    assert.deepEqual(next(block(line)), [base, words, ''], line);
  // The words of a prompt that only look like it stay where they are.
  for (const line of ['Base: a stone well', 'Base: 3 apples on a table', '底圖是夜晚的石橋']) assert.deepEqual(next(block(line)), ['12', line + '\n' + words, '它沒有寫從哪一張改，先用你正在看的第 12 張。'], line);
  // The name of what comes next: between the line and the block, in the block, and on the line that opens it.
  for (const label of ['提示詞：', '新的提示詞', '**新提示詞：**', '提示词：', 'Prompt:']) {
    assert.deepEqual(next('底圖：版本 3\n' + label + '\n```\n' + words + '\n```'), ['3', words, ''], label); assert.deepEqual(next('底圖：版本 3\n\n' + label + '\n\n```\n' + words + '\n```'), ['3', words, ''], label);
    assert.deepEqual(next('```\n底圖：版本 3\n' + label + '\n' + words + '\n```'), ['3', words, ''], label);
  }
  assert.deepEqual(next('```\n底圖：版本 3\n提示詞：把風箏放大\n第二行\n```'), ['3', words, '']); assert.deepEqual(next('```\n底圖：版本 3\n提示詞卡片上寫著：生日快樂\n```'), ['3', '提示詞卡片上寫著：生日快樂', ''], 'these words are of the picture');
  assert.deepEqual(next('```底圖：版本 3\n' + words + '\n```'), ['3', words, ''], 'on the line that opens the block');
  assert.deepEqual(next('```\n底圖：版本 3\n' + words + '```\n\n希望這樣有幫助，還有問題再問我。'), ['3', words, ''], 'the end stands behind the last word');
  assert.deepEqual(next('```\n底圖：版本 3 把風箏放大\n```'), ['3', '把風箏放大', '']); assert.deepEqual(next('```\n舊的\n```\n底圖：版本 3\n```\n新的\n```'), ['3', '新的', ''], 'each block has its own line');
  assert.deepEqual(next(block('底圖：版本 3 的底圖'), {cast: {...cast, 3: {...cast[3], from: '1'}}}), ['1', words, ''], 'the base of a version can be a version itself');
  // No block, an empty one, one that was cut off in the middle, and code that is no prompt.
  assert.equal(next('主要原因：太含糊。\n底圖：版本 3\n把風箏放大'), null); assert.equal(next(''), null); assert.equal(next('```\n底圖：版本 3\n```'), null); assert.equal(next('```json\n{"a": 1}\n```'), null);
  const cut = '```\n底圖：版本 3\n把風箏放大\n第二行';
  assert.equal(next(cut, {ended: false}), null, 'more of it may come'); assert.deepEqual(next(cut), ['3', words, ''], 'the model only forgot the end of the block');
  assert.equal(next('```\n把風箏放大\n```', {ended: false}), null, 'the block with the line may still come');
});

test('the block of the new prompt becomes a card with its buttons', () => {
  const turn = {cast: {3: {id: hex(3), of: 'result'}, 0: {id: hex(9), of: 'reference'}}, now: '3', group: {family: hex(1)}}, blocks = ui.blocksOf('先看這裡。\n```\n底圖：版本 3\n把風箏放大\n```\n就這樣。');
  const marked = ui.markNext(blocks, turn, true); assert.deepEqual(plain(marked).map(b => b.kind), ['words', 'next', 'words']);
  const tree = plain(ui.treeOf(marked[1])), buttons = tree[1].at(-1)[1];
  assert.deepEqual([tree[0], tree[2].class, tree[1][0][1][0], tree[1][1]], ['section', 'next-step', ['h3', ['新提示詞 · 從第 3 張改']], ['p', ['把風箏放大']]]);
  assert.deepEqual(buttons.map(b => [b[1][0], b[2]['data-do']]), [['用這句改第 3 張', 'next'], ['複製', 'copy'], ['繼續問', 'ask']]);
  assert.deepEqual([buttons[0][2]['data-id'], buttons[0][2]['data-of'], buttons[0][2]['data-family']], [hex(3), 'result', hex(1)]);
  const label = first => { const t = plain(ui.treeOf(ui.markNext(ui.blocksOf('```\n' + first + '\nx\n```'), turn, true)[0])); return [t[1][0][1][0][1][0], t[1].at(-1)[1][0][1][0]]; };
  assert.deepEqual([label('底圖：起始圖'), label('底圖：無')], [['新提示詞 · 從起始圖改', '用這句改起始圖'], ['新提示詞 · 畫新圖', '用這句畫新圖']]);
  assert.equal(ui.markNext(blocks, undefined, true), blocks, 'a usual conversation stays as it is');
});

test('what was cut in on before its first word goes along with the next question', () => {
  const ids = turns => plain(ui.asksOf(turns)).map(all => all.map(t => t.id).join('+')), turn = (id, answer = '', more = {}) => ({id, answer, ...more}), on = {on: true};
  assert.deepEqual(ids([turn('a', 'x'), turn('b')]), ['a', 'b']);
  assert.deepEqual(ids([turn('a', 'half', on), turn('b')]), ['a', 'b'], 'what was written until then stays its answer');
  assert.deepEqual(ids([turn('a', '', on), turn('b', '', on), turn('c')]), ['a+b+c'], 'nothing was written, so all of them are one question');
  assert.deepEqual(ids([turn('a', '', on), turn('b', 'x'), turn('c'), turn('d')]), ['a+b', 'd'], 'c failed or was stopped, and nobody waits for it');
  assert.deepEqual(ids([turn('a')]), ['a']);
});
test('a long conversation makes room for itself, the oldest pictures first', () => {
  const turn = (pictures = [], more = {}) => ({words: 100, reply: 300, told: 50, pictures, ...more}), last = (pictures = []) => ({words: 100, reply: 0, told: 0, pictures}), fit = (...given) => plain(ui.fitTalk(...given));
  const left = out => out.left.map(x => x.out ? 'out' : x.bare ? 'bare' : '').join('|');
  let out = fit([turn([1000]), turn(), last([1000])], 5000); assert.deepEqual([left(out), out.share, out.total], ['||', 1, 2900]);
  out = fit([turn([1000]), turn([1000]), turn([1000]), last([1000])], 5000); assert.deepEqual([left(out), out.share, out.total], ['bare|bare||', 1, 3400], 'more than needed, so that the next question fits too');
  // What stayed out stays out, or the engine reads everything again.
  const again = fit([turn([1000], {bare: true}), turn([1000], {bare: true}), turn([1000]), turn([1000]), last()], 5000); assert.deepEqual([left(again), again.total], ['bare|bare|||', 3800]);
  assert.equal(left(fit([turn([1000], {bare: true}), last()], 5000)), '|', 'a model with more room gets all of it again');
  // A diagnosis and the last question stay. Their pictures get smaller, and then the questions between them make way.
  out = fit([turn([1500, 1500], {keep: true}), turn(), turn(), last([500])], 4000); assert.deepEqual([left(out), out.share < 1 && out.share >= .5, out.total <= 3201], ['|||', true, true]);
  out = fit([turn([1500, 1500], {keep: true}), ...Array(5).fill(0).map(() => turn()), last([500])], 3500); assert.deepEqual([left(out), out.share, out.total <= 2800], ['|out|out|out|out||', .5, true]);
  out = fit([turn([9000], {keep: true}), turn(), last()], 2000); assert.deepEqual([left(out), out.share < .5, out.total <= 1601], ['|out|', true, true]);
  assert.deepEqual(left(fit([turn([9000]), last([9000])], Infinity)), '|', 'the person wants all of it');
  assert.deepEqual([{pictures: 5}, {questions: 3, middle: true}, {pictures: 2, share: .5, questions: 1}, {}].map(ui.fitWords), ['較早的 5 張圖只附文字', '不附中間的 3 題', '較早的 2 張圖只附文字，圖縮小一些，不附最早的 1 題', '']);
  assert.equal(ui.toldOf(2, ['一隻狐狸', '']), '（這一題附過 2 張圖，現在放不下，所以沒有附上。第 1 張的提示詞：一隻狐狸）');
  assert.deepEqual([ui.wordTokens('畫風'.repeat(50)), ui.wordTokens('a'.repeat(100)), ui.wordTokens(null), ui.pictureTokens(2048, 1152), ui.pictureTokens(2048, 2048, 2116), ui.pictureTokens(8, 8)], [80, 32, 0, 2306, 2116, 3]);
  // What the workbench adds to every question has its room.
  const rules = fs.readFileSync(path.join(__dirname, '../app/noctq_talk.py'), 'utf8').match(/^RULES = '''([\s\S]*?)'''/m)[1], kept = +fs.readFileSync(path.join(__dirname, '../board_ui/room.js'), 'utf8').match(/free\(id,level\)-(\d+)/)[1];
  assert.ok(rules.length > 100 && ui.wordTokens(rules) + 20 <= kept, `${ui.wordTokens(rules)} of ${kept}`);
});

// The steps of a task, see steps.js. The rows are those that the server sends, with the name of the model.
const steps = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../board_ui/steps.js'), 'utf8').replace(/\r\n/g, '\n').match(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/m)[1] + '\n;({STEPS, STATES, SIGNS, follow, kept, present, remains, total, answer, planned, used, timeOf, spoken, about, brief, span, lineHTML, listHTML, beforeHTML, usesHTML})');
const LARGE_PLAN = [{key: 'load', id: 'ollama', model: 'Qwen4', usual: 28, leaves: 'image'}, {key: 'write', id: 'ollama', model: 'Qwen4', usual: 6}, {key: 'load', id: 'image', model: '生圖模型', how: 'back', usual: 12, leaves: 'ollama'}, {key: 'draw', id: 'image', model: '生圖模型', usual: 12}, {key: 'end', id: 'image', model: '生圖模型', usual: 3}, {key: 'look', id: 'builtin', model: '內建', usual: 3, later: true}];
const OWN_PLAN = [{key: 'write', id: 'builtin', usual: 6}, {key: 'load', id: 'image', how: 'back', what: 'UV', usual: 3}, {key: 'draw', id: 'image', usual: 12}, {key: 'end', id: 'image', usual: 3}];
const states = rows => rows.map(r => r.key + (r.state ? ':' + r.state : '')).join(' ');

test('one sentence says whether a model has to be loaded', () => {
  assert.deepEqual([steps.answer(LARGE_PLAN), steps.answer(LARGE_PLAN, true), steps.total(LARGE_PLAN)], ['換 2 次模型，共 40 秒', '換 2 次', 61], 'the check comes after the picture and does not count');
  assert.deepEqual([steps.answer(OWN_PLAN), steps.answer(OWN_PLAN, true)], ['不用換模型，只多載 3 秒', '不用換'], 'a short load is in the list, so the sentence above it names it too');
  const unsure = [{key: 'load', id: 'builtin', usual: 4.5, sure: false}, {key: 'write', id: 'builtin', usual: 6}, {key: 'load', id: 'image', usual: 3.4}];
  assert.deepEqual([steps.answer(unsure), steps.answer(unsure, true)], ['可能要先載入模型，約 8 秒', '可能先載入'], 'also when every load alone is short');
  assert.equal(steps.answer([{key: 'load', id: 'builtin', usual: 4}, {key: 'write', id: 'builtin', usual: 6}, {key: 'load', id: 'image', usual: 3.4}]), '先載入模型，7 秒', 'on an empty card the small ones add up');
  assert.equal(steps.answer([{key: 'load', id: 'image', usual: 8}, {key: 'draw', id: 'image', usual: 12}]), '先載入模型，8 秒', 'on an empty card nothing is changed');
  assert.equal(steps.answer([{key: 'load', id: 'image', usual: 8, sure: false}]), '可能要先載入模型，約 8 秒', 'nobody knows what ComfyUI has');
  assert.equal(steps.answer([{key: 'load', id: 'ollama', took: 3, state: 'done'}, {key: 'load', id: 'image', leaves: 'ollama', took: 1, state: 'done'}]), '換 2 次模型，共 4 秒', 'a large model counts also when the card was empty and it came at once');
  assert.equal(steps.answer([{key: 'load', id: 'ollama', usual: 56, times: 2, leaves: 'image'}, {key: 'load', id: 'image', usual: 24, times: 2, leaves: 'ollama'}]), '換 4 次模型，共 1:20');
  assert.deepEqual([steps.planned(LARGE_PLAN), steps.planned([{key: 'wait', id: ''}, ...LARGE_PLAN]), steps.planned([{key: 'draw', id: 'image', usual: null}])], ['約 60 秒畫好', '約 60 秒畫好，從輪到算起', '第一次畫這種圖，還不知道多久']);
  assert.deepEqual([steps.about(21.4), steps.about(125), steps.about(0), steps.brief(59), steps.brief(125), steps.brief(120), steps.span(125), steps.span(4000)], ['約 21 秒', '約 2 分', '約 1 秒', '59 秒', '2:05', '2:00', '2 分 5 秒', '1 小時 6 分']);
});

test('the plan and what really happens become one list', () => {
  const seen = [{key: 'load', id: 'ollama', from: 0, to: null}], at = (more, now) => steps.follow(LARGE_PLAN, more, {now});
  let rows = at(seen, 14000);
  assert.equal(states(rows), 'load:now write:next load:next draw:next end:next look:next');
  assert.deepEqual([rows[0].share, steps.remains(rows), steps.present(rows).words], [.5, 47, '載入 Qwen4']);
  assert.equal(at(seen, 60000)[0].slow, true);
  // Counted steps know better than the plan how long it still takes.
  rows = steps.follow(OWN_PLAN, [{key: 'write', id: 'builtin', from: 0, to: 6000}, {key: 'load', id: 'image', from: 6000, to: 8000}, {key: 'draw', id: 'image', from: 8000, to: null}], {now: 16000, step: 5, steps: 10});
  assert.deepEqual([rows[2].count, rows[2].percent, steps.remains(rows)], ['5 / 10 步', '50%', 11]);
  // A load that fell away is good news, and one that nobody planned gets a row too.
  rows = at([{key: 'write', id: 'ollama', from: 0, to: null}], 1000);
  assert.deepEqual([states(rows).split(' ')[0], rows[0].note, steps.timeOf(rows[0])], ['load:skip', '還在顯示卡上', '不用做']);
  rows = steps.follow([OWN_PLAN[2]], [{key: 'load', id: 'image', from: 0, to: 9000}, {key: 'draw', id: 'image', from: 9000, to: null}], {now: 9500});
  assert.equal(states(rows), 'load:done draw:now');
  assert.equal(steps.remains(steps.follow([], [{key: 'draw', id: 'image', from: 0, to: null}], {now: 1000})), null, 'without a usual time nothing is promised');
});

test('a job that did not end well says where, and what was not reached', () => {
  for (const over of ['bad', 'halt']) {
    const rows = steps.follow(OWN_PLAN, [{key: 'write', id: 'builtin', from: 0, to: 6000}, {key: 'load', id: 'image', from: 6000, to: null}], {now: 9000, over});
    assert.equal(states(rows), `write:done load:${over} draw:none end:none`);
    assert.deepEqual([rows[1].took, steps.timeOf(rows[2]), steps.present(rows).state], [3, '沒做到', over]);
  }
});

test('a model that could not be loaded was not loaded', () => {
  // Ollama does not have it any more. The picture is drawn all the same, with the words as they were typed.
  const lost = {key: 'load', id: 'ollama', from: 0, to: 2000, bad: true}, reload = {key: 'load', id: 'image', what: 'BUV', from: 2000, to: 14000};
  let rows = steps.follow(LARGE_PLAN, [lost, reload, {key: 'draw', id: 'image', from: 14000, to: null}], {now: 15000});
  assert.equal(states(rows), 'load:bad write:none load:done draw:now end:next look:next');
  assert.deepEqual([rows[0].note, steps.present(rows).words], ['沒有載入成功', '畫圖']);
  assert.equal(states(steps.follow(LARGE_PLAN, [lost], {now: 2100})), 'load:bad write:none load:next draw:next end:next look:next', 'it does not wait to be loaded any more');
  rows = steps.kept({way: [{key: 'load', id: 'ollama', bad: true, s: 2}, {key: 'write', id: 'ollama', state: 'none'}, {key: 'load', id: 'image', s: 12}, {key: 'draw', id: 'image', s: 12}, {key: 'end', id: 'image', s: 2}]});
  assert.equal(states(rows), 'load:bad write:none load:done draw:done end:done');
  assert.deepEqual([steps.used(rows), steps.present(rows)], ['用了 28 秒，先載入模型，12 秒', null], 'one model was loaded, and the picture did not fail');
  // ComfyUI fell over while it drew. The first drawing is lost, and the second one has its place in the plan.
  rows = steps.follow(OWN_PLAN.slice(2), [{key: 'draw', id: 'image', from: 0, to: 8000, bad: true}, {key: 'load', id: 'image', from: 8000, to: null}], {now: 9000});
  assert.deepEqual([states(rows), rows[0].note], ['draw:bad load:now draw:next end:next', '途中當掉，重畫一次']);
  rows = steps.kept({way: [{key: 'draw', id: 'image', bad: true, s: 8}, {key: 'load', id: 'image', s: 6}, {key: 'draw', id: 'image', s: 10}]});
  assert.equal(states(rows), 'draw:bad load:done draw:done');
});

test('a batch that is stopped says how many texts there are', () => {
  const plan = [{key: 'write', id: 'ollama', usual: 24, times: 4}, ...LARGE_PLAN.slice(2)], seen = more => [{key: 'write', id: 'ollama', from: 0, to: null, ...more}];
  let [row] = steps.follow(plan, seen({made: 1}), {now: 9000});
  assert.deepEqual([row.times, row.note], [4, '寫好 1 份，共 4 份']);
  [row] = steps.follow(plan, seen({made: 1}), {now: 9000, over: 'halt'});
  assert.deepEqual([row.note, /補寫 4 份/.test(steps.listHTML([row]))], ['寫好 1 份，共 4 份', false], 'the planned number is not what was written');
  [row] = steps.follow(plan, seen(), {now: 900, over: 'halt'});
  assert.equal(row.note, '寫好 0 份，共 4 份');
});

test('a finished picture says how long it took and whether a model was loaded', () => {
  const way = [{key: 'load', id: 'ollama', s: 31.2}, {key: 'write', id: 'ollama', model: 'Qwen4', s: 5.6, times: 4}, {key: 'load', id: 'image', leaves: 'ollama', s: 12}, {key: 'draw', id: 'image', s: 11}, {key: 'end', id: 'image', s: 2}];
  assert.equal(steps.used(steps.kept({way: way.map((s, n) => n ? s : {...s, leaves: 'image'})})), '用了 1 分 2 秒，換 2 次模型，共 43 秒');
  const ready = steps.kept({way: [{key: 'write', id: 'builtin', state: 'skip'}, ...way.slice(3)]});
  assert.deepEqual([states(ready), ready[0].note, steps.used(ready)], ['write:skip draw:done end:done', '已經先寫好了', '用了 13 秒，不用換模型']);
  // Before the steps were kept there were only sums.
  assert.equal(steps.used(steps.kept({timing: {wait: 0, write: 41.2, prepare: 9.4, sample: 12, decode: 1, save: .5, total: 64}})), '用了 1 分 4 秒');
  // A change of models is one, however short it was.
  assert.equal(steps.used(steps.kept({way: [{key: 'load', id: 'ollama', leaves: 'image', s: 3}, {key: 'load', id: 'image', leaves: 'ollama', s: 1}, {key: 'load', id: 'image', s: 2}, {key: 'draw', id: 'image', s: 5}]})), '用了 11 秒，換 2 次模型，共 4 秒');
  assert.deepEqual([steps.kept({}).length, steps.listHTML(steps.kept({timing: {total: 3}})).includes('undefined')], [0, false]);
});

test('what is drawn of the steps has words for everything, and none that could be code', () => {
  for (const [name, sign] of Object.values(steps.STEPS)) assert.ok(name && steps.SIGNS[sign], name);
  const bad = [{...LARGE_PLAN[1], model: '<img src=x>'}, ...LARGE_PLAN.slice(2)], all = [steps.lineHTML(bad), steps.listHTML(bad), steps.beforeHTML(bad, {instead: {helper: 'builtin', saves: 28}, size: '1920 × 1080'})];
  for (const html of all) { assert.doesNotMatch(html, /<img|undefined|NaN/); assert.doesNotMatch(html, / style=/, 'the page forbids styles in its markup'); }
  assert.match(all[2], /改用 Qwen3-VL 8B 寫<small>約 5 秒/); assert.ok(all[2].indexOf('way-instead') < all[2].indexOf('way-list'), 'what one could choose stands above the list, where nobody has to look for it');
  assert.match(steps.lineHTML(LARGE_PLAN), /aria-label="步驟：載入 Qwen4，約 28 秒；補寫，約 6 秒；/);
  assert.doesNotMatch(steps.beforeHTML(LARGE_PLAN, {instead: {helper: 'builtin', saves: 9}}), /改用/, 'less than ten seconds are not worth a word');
  // Several pictures: the count stands beside the word, so the name of the model keeps its place below it.
  const four = LARGE_PLAN.map(r => r.key === 'load' ? r : {...r, times: 4}), short = html => html.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.match(short(steps.lineHTML(four)), /28 秒 補寫 ×4 Qwen4 12 秒 畫圖 ×4 核對 ×4 約 .+ 換 2 次 模型$/);
  // While the steps are counted no line is added to a row, or everything below it would move.
  const parts = rows => steps.listHTML(rows).match(/<\w+/g).join();
  const drawn = at => steps.follow(OWN_PLAN, [{key: 'write', id: 'builtin', from: 0, to: 6000}, {key: 'load', id: 'image', from: 6000, to: 8000}, {key: 'draw', id: 'image', from: 8000, to: null}], {now: 9000, ...at});
  assert.equal(parts(drawn({step: 1, steps: 25})), parts(drawn({}))); assert.match(steps.listHTML(drawn({step: 1, steps: 25})), /<small>1 \/ 25 步 · 4%<\/small>/);
  // A load for the check belongs to the time after the picture, like the check itself.
  const later = [{key: 'load', id: 'clip', model: '8B', usual: 7, leaves: 'image', later: true}, {key: 'look', id: 'clip', model: '8B', usual: 5, later: true}];
  assert.equal(steps.listHTML([...LARGE_PLAN.slice(0, 5), ...later]).match(/畫好之後才做/g).length, 2);
  const uses = ['draw', 'write', 'read', 'tell', 'test', 'train'].map(key => ({key, ids: [['draw', 'train'].includes(key) ? 'image' : 'ollama'], cost: ['draw', 'train'].includes(key) ? 0 : 40, back: true})), table = steps.usesHTML({uses, on: 'image'}, {name: id => ({image: '生圖模型', ollama: 'Qwen4'})[id], keep: 300});
  assert.match(table, /現在在顯示卡上/); assert.match(table, /畫完會留 5 分鐘/); assert.match(table, /data-set="helper:builtin"/); assert.doesNotMatch(table, /undefined|NaN/);
});

test('the table of the tasks does not contradict itself', () => {
  const names = {name: id => ({image: '生圖模型', builtin: '官方 8B', clip: '8B', ollama: 'Qwen4'})[id], keep: 300}, row = (one, more = {}) => steps.usesHTML({uses: [{key: 'read', ids: ['builtin'], cost: 0, ...one}], on: ''}, {...names, ...more}).match(/<details[\s\S]*<\/details>/)[0];
  // The model of the image model is on the card beside it, however long it takes until the picture models are back.
  let read = row({cost: 7.9, gone: true, back: true}); assert.doesNotMatch(read, /要離開|要換模型/); assert.match(read, /多載入/); assert.match(read, /看完就離開，下一張圖要再載入/);
  read = row({cost: 3.4, back: true}); assert.match(read, /看完只要把生圖模型載回來/); assert.match(read, /class="far">要載回來</);
  read = row(); assert.match(read, /不用另外載入/); assert.match(read, /class="near">不用換</); assert.doesNotMatch(read, /載回來/);
  // Another one needs the card for itself, however quickly it is loaded. On a phone nobody sees the heading, so the words say what happens.
  for (const id of ['ollama', 'clip']) { read = row({ids: [id], cost: 2, back: true}); assert.match(read, /class="near">要換模型</); assert.match(read, /class="far">要離開</); }
  // Only a model in Ollama or Basalt writes several texts before the picture models come back.
  const write = id => row({key: 'write', ids: [id], cost: 19, back: true}); assert.match(write('ollama'), /會先寫好幾份再換回來/); assert.match(write('clip'), /每一張都要換過去，再換回來/); assert.doesNotMatch(write('clip'), /先寫好幾份/);
  // The other text model leaves the picture models where they are, when a text names them. Then no word says that they go.
  for (const key of ['read', 'write', 'look', 'again']) { read = row({key, ids: ['clip'], cost: 7, back: false}); assert.match(read, /class="near">多載入</); assert.match(read, /class="far">留著</); assert.doesNotMatch(read, /換|要離開|載回來/); }
  const seats = back => steps.usesHTML({uses: [{key: 'read', ids: ['clip'], cost: 7, back}], on: ''}, names); assert.match(seats(true), /要自己用整張卡/); assert.doesNotMatch(seats(false), /要自己用整張卡/);
  // Nothing is kept: every picture loads its models, and the word in the row says the same as the sentence.
  const none = row({key: 'draw', ids: ['image'], cost: 7.9}, {keep: 0}); assert.match(none, /每次載入/); assert.match(none, /約 8 秒/); assert.match(none, /畫完就離開/); assert.doesNotMatch(none, /不用換|留著/);
});

test('no function has the name of another one beside it, for the later one would take its place', () => {
  const folder = path.join(__dirname, '..', 'board_ui');
  for (const file of fs.readdirSync(folder).filter(f => f.endsWith('.js'))) {
    const above = [], seen = new Set();
    fs.readFileSync(path.join(folder, file), 'utf8').split('\n').forEach((line, n) => {
      if (!line.trim()) return;
      const deep = line.search(/\S/), name = /^\s*(?:async )?function\*? +(\w+)/.exec(line)?.[1];
      while (above.length && above.at(-1).deep >= deep) above.pop();
      if (name) { const key = `${above.at(-1)?.n ?? -1} ${name}`; assert.ok(!seen.has(key), `${file}:${n + 1} ${name}`); seen.add(key); }
      above.push({deep, n});
    });
  }
});

test('a diagnosis can name what a new picture or an edit is to leave out', () => {
  const cast = {1: {id: hex(1), of: 'result'}};
  const found = text => plain(ui.nextOf(ui.blocksOf(text), {cast, now: '1'}));
  const fresh = found('```\n底圖：無\n不要出現：招牌、文字。\n一條老街\n```');
  assert.deepEqual([fresh.text, fresh.avoid], ['一條老街', ['招牌', '文字']]);
  assert.deepEqual(found('```\n底圖：無\n一條老街\n排除詞: 招牌, 文字\n```').avoid, ['招牌', '文字'], 'also as the last line');
  assert.deepEqual(found('```\n底圖：無\n不要出現：無\n一條老街\n```').avoid, [], 'nothing is to stay of it'); assert.equal(found('```\n底圖：無\n一條老街\n```').avoid, undefined, 'nothing was said about it');
  const edit = found('```\n底圖：版本 1\n不要出現：招牌\n拿掉招牌\n```');
  assert.deepEqual([edit.base, edit.text, edit.avoid], ['1', '拿掉招牌', ['招牌']]);
});

test('a diagnosis can propose settings that go along with its words', () => {
  const cast = {1: {id: hex(1), of: 'result'}}, found = lines => plain(ui.nextOf(ui.blocksOf('```\n底圖：版本 1\n' + lines + '\n拿掉招牌\n```'), {cast, now: '1'}));
  const all = found('設定：步數 完整、畫質 最好、畫風 水彩、畫風強度 0.8、種子 隨機、張數 4、補寫 關、形狀 1:1');
  assert.deepEqual([all.text, all.set, all.unread], ['拿掉招牌', [['steps', 'all'], ['quality', '最好'], ['style', '水彩'], ['strength', '0.8'], ['seed', ''], ['count', '4'], ['write', 'off'], ['shape', '1:1']], undefined]);
  // As models write it: other marks, simplified letters, the old value too, and the two lines in either order.
  for (const line of ['設定：步數：加速 → 完整，張數=4', '**設定**：「步數」改成完整；張數 4 張。', '设定：步数 从加速改成完整、张数 4', '設定：步數 完整 25 步、張數: 4']) assert.deepEqual(found(line).set, [['steps', 'all'], ['count', '4']], line);
  for (const lines of ['設定：張數 2\n不要出現：文字', '不要出現：文字\n設定：張數 2']) { const both = found(lines); assert.deepEqual([both.text, both.set, both.avoid], ['拿掉招牌', [['count', '2']], ['文字']], lines); }
  assert.deepEqual(found('設定：不用改').set, undefined); assert.equal(found('設定：不用改').text, '拿掉招牌');
  const odd = found('設定：光圈 8、張數 900、畫風強度 9、種子 7、種子 8'); assert.deepEqual([odd.set, odd.unread], [[['seed', '7']], ['光圈 8', '張數 900', '畫風強度 9', '種子 8']], 'what the page does not have is named');
  assert.equal(found('設定：') .text, '拿掉招牌'); assert.equal(plain(ui.nextOf(ui.blocksOf('```\n底圖：無\n設定：夜晚的車站\n```'), {cast, now: '1'})).text, '設定：夜晚的車站', 'the only line is the prompt');
  const [marked] = ui.markNext(ui.blocksOf('```\n底圖：版本 1\n設定：步數 40 步\n不要出現：無\nx\n```'), {cast, now: '1'}, true), chips = plain(ui.treeOf(marked))[1].find(n => n[2]?.class === 'next-set')[1];
  assert.deepEqual(chips.map(c => [c[1][0], c[2]['data-key'], c[2]['data-value'], c[2]['aria-pressed']]), [['步數 40 步', 'steps', 'fine', 'true'], ['不要出現：清空', 'avoid', '', 'true']]);
});

test('a note that names a setting is read, and usual sentences ask for none', () => {
  const page = {styles: ['水彩', '油畫', '水墨畫'], quality: ['品質優先', '較快']}, read = note => plain(ui.wishesIn(note, page)).map(([key, value]) => key + ' ' + value).join('，');
  // Notes to a real model. The last one asked for a shape that its card did not have.
  const last = '全部重新畫一張，不用底圖：同樣的桌面，換成黃色杯子。形狀 1:1，種子 42，補寫關掉，不要出現植物';
  for (const [note, all] of [['杯子一直沒有變大', ''], ['這兩張裡，哪一張桌上還有盆栽？我要紅色杯子、書上有小鴨、沒有盆栽', ''], ['小鴨不該在書上，要在杯子旁邊的桌面上。請一起建議：張數 4、補寫打開、步數用完整，不要出現盆栽和文字', 'count 4，write on，steps all，avoid 盆栽和文字'],
    ['小白狗的位置不對，我要牠坐在草地上，不是長椅上。路人和垃圾桶請寫進不要出現', 'avoid 路人和垃圾桶'], [last, 'shape 1:1，seed 42，avoid 植物'],
    // In other words, in simplified letters, with the marks of a phone, and with nothing but a space between two.
    ['請把形狀換成 9:16', 'shape 9:16'], ['形狀：1：1', 'shape 1:1'], ['改成 1:1', 'shape 1:1'], ['我要方形的圖', 'shape 1:1'], ['改成直式', 'shape 直式'], ['圖的形狀改成正方形', 'shape 1:1'], ['请把种子改成 5', 'seed 5'], ['種子用 7 就好', 'seed 7'], ['換個種子', 'seed '], ['用完整步數', 'steps all'], ['步數改成 40 步', 'steps fine'], ['步數 30', 'steps 30'], ['張數改成四張', 'count 4'],
    ['打開補寫', 'write on'], ['補写：开', 'write on'], ['用水彩畫風', 'style 水彩'], ['畫風改成水墨畫', 'style 水墨畫'], ['拿掉畫風', 'style 不指定'], ['畫風強度調到 1.2', 'strength 1.2'], ['畫質用品質優先', 'quality 品質優先'], ['形狀 1:1 種子 42 步數完整 不要出現文字', 'shape 1:1，seed 42，steps all，avoid 文字'], ['不要出現盆栽，也不要出現路人', 'avoid 盆栽、路人'],
    ['請把文字寫進不要出現', 'avoid 文字'], ['幫我把文字和招牌加進「不要出現」', 'avoid 文字和招牌'], ['不要出現無人機', 'avoid 無人機'], ['不要出現沒有頭的人', 'avoid 沒有頭的人'], ['不要出現都市', 'avoid 都市']]) assert.equal(read(note), all, note);
  // He tells what he sees or did, asks something, or wants that something stays.
  for (const note of ['杯子的形狀怪怪的', '杯子太圓，形狀改成方形', '形狀不要變', '向日葵的種子要大一點', '桌上放 42 顆種子', '種子 3 顆就好', '種子 42 那張比較好', '第 3 張的種子是 42', '同一個種子畫出來都一樣', '補寫開始亂寫', '補寫打開了還是一樣', '補寫打開，還是一樣', '補寫開著也沒用', '補寫關掉', '補寫後的字太長', '步數 8 的時候糊掉', '步數太少了', '步數用完整，結果更糊', '上次用完整步數比較好', '用完整的句子寫',
    '要不要把步數改成完整？', '步數要改成完整嗎', '不要把張數改成 4', '張數太多了', '四張都一樣', '畫四張都不對', '第 4 張', '只有第 3 張的杯子有變大', '貓不要出現在左邊', '同一個人不要出現兩次', '不要出現這種情況', '畫風走樣了', '畫風不要變', '畫風維持水彩', '水彩畫風，邊緣太硬', '畫質不好', '畫質好一點', '人物比例 1:7', '比例怪怪的', '延伸到 16:9 之後兩邊怪怪的', '直式的那張比較好', '方形桌子要大一點', '把杯子改成方形', '改成三個杯子', '畫風強度 1.6 太強', '不要那麼像水彩', '強度太強', '']) assert.equal(read(note), '', note);
  // The same words are the name of a field. He tells what became of it, and nothing that he wants to be gone.
  for (const note of ['不要出現沒有用', '不要出現根本沒效果', '不要出現的還是出現了', '不要出現的東西還在', '不要出現寫了文字，還是有字', '不要出現裡面有寫文字', '不要出現已經寫了文字', '文字已經寫進不要出現', '已經把文字寫進不要出現，還是有字', '我把狗放進不要出現了', '我有把狗加進「不要出現」', '狗寫進不要出現沒有用', '上次狗有寫進不要出現']) assert.equal(read(note), '', note);
  // The note comes out of the whole question as he wrote it.
  const asked = note => ui.askText({cast: ui.castOf([drawnJob(1)], hex(1)), shown: ['1'], total: 1, settings: '- 形狀：16:9、1:1。', note}); assert.equal(ui.noteOf(asked(last + '\n第二行')), last + '\n第二行'); assert.equal(read(ui.noteOf(asked(''))), ''); assert.equal(ui.noteOf('杯子大一點'), '');
});

test('the card says which setting it has nothing for, and is silent when nothing is missing', () => {
  const page = {styles: ['水彩'], quality: ['較快']}, miss = (note, card, holds) => plain(ui.unmet(ui.wishesIn(note, page), {text: '一張木桌', ...card}, holds));
  assert.deepEqual(miss('形狀 1:1，種子 42，補寫關掉，不要出現植物', {set: [['steps', 'all'], ['seed', '42']], avoid: ['植物']}), ['形狀 1:1'], 'as it was with the real model');
  assert.deepEqual(miss('形狀 1:1，種子 42，補寫打開，畫風用水彩，不要出現植物'), ['形狀 1:1', '種子 42', '補寫 開', '畫風 水彩', '不要出現植物']);
  assert.deepEqual(miss('形狀 1:1，種子 42', {set: [['shape', '16:9']], unread: ['種子 一樣']}), [], 'the card names both, whatever it says');
  assert.deepEqual(miss('不要出現植物和文字', {text: '桌上沒有植物'}), [], 'the words deal with it'); assert.deepEqual(miss('不要出現植物', {avoid: []}), [], 'the card has a word on it');
  assert.deepEqual(miss('形狀 1:1，步數完整', {}, key => key === 'steps'), ['形狀 1:1'], 'the page has the other one already');
  const cast = {1: {id: hex(1), of: 'result'}}, blocks = ui.blocksOf('```\n底圖：無\n設定：種子 42\n一張木桌\n```'), shown = lacks => plain(ui.treeOf(ui.markNext(blocks, {cast, now: '1'}, true, lacks)[0]))[1].filter(n => n[2]?.class === 'quiet').map(n => n[1][0]);
  assert.deepEqual(shown(next => ui.unmet(ui.wishesIn('形狀 1:1，種子 42', page), next)), ['沒有寫到：形狀 1:1']); assert.deepEqual(shown(() => []), []); assert.deepEqual(shown(), []);
  assert.notEqual(ui.markNext(blocks, {cast, now: '1'}, true, () => ['形狀 1:1'])[0].src, ui.markNext(blocks, {cast, now: '1'}, true)[0].src, 'the card is drawn anew when the line comes or goes');
});
