// Rules of the page that need no browser. Run: node --test "tests/*.test.cjs"
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = ['board.js', 'talk.js', 'phone.js'].map(name => fs.readFileSync(path.join(__dirname, '../board_ui', name), 'utf8')).join('\n').replace(/\r\n/g, '\n');
const blocks = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]);
const names = ['ownSize', 'ownRender', 'isOwn', 'readPresets', 'readLimits', 'checkView', 'followPoints', 'composePrompt', 'splitStyle', 'encodedSize', 'promptWeight', 'editSide', 'extendSize', 'refineSize', 'measuredEdit', 'measuredPair', 'batchNews', 'seedNote', 'withKeepWarm', 'splitStage', 'leaseView', 'timingText', 'boardGraph', 'sampledBy', 'pngPrompt', 'pastPage', 'families', 'familyIds', 'matches', 'medianDuration', 'jobPace', 'restSeconds', 'steadyLeft', 'roundLeft', 'formatDuration', 'longLeft', 'curveOf', 'nearestPoint', 'trialNote', 'cardUse', 'outsideText', 'inlineOf', 'blocksOf', 'treeOf', 'cardLine', 'waitWords', 'endNote', 'qrCode', 'levelName', 'levelNow', 'levelSent'];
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

test('the end of a batch tells whether all were tried', () => {
  const reason = '顯存不足', of = b => ui.batchNews({total: 4, warned: 0, reason, ...b});
  assert.equal(of({done: 3, failed: 1}), '批次完成 3 / 4 張，1 張沒有畫成：顯存不足。');
  assert.equal(of({done: 1, failed: 0, reason: '已停止。'}), '批次完成 1 / 4 張後停止：已停止。');
  assert.equal(of({done: 0, failed: 1}), '批次完成 0 / 4 張後停止：顯存不足。', 'no other one could have been drawn either');
  assert.equal(of({done: 2, warned: 1}), '批次完成 2 / 4 張後停止：顯存不足。已完成的有 1 張請確認。', 'a workbench of an older release does not count the failed ones');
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
  assert.deepEqual([free.idle, free.text, free.model], [true, '顯卡可用', '']);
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
  assert.equal(ui.leaseView({...lease, model: undefined, use: undefined}).model, '模型未回報', 'an older version does not say it');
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
  assert.deepEqual([buttons('```\na fox', true), buttons('```\na fox\n```', true), buttons('```\na fox', false)], [[], ['複製', '放進提示詞'], ['複製', '放進提示詞']]);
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
  assert.match(note({full: .85}), /^這段對話快滿了/); assert.equal(note({full: .85}, false), '', 'only under the last answer');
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
  assert.match(all[2], /改用內建模型寫<small>約 5 秒/); assert.ok(all[2].indexOf('way-instead') < all[2].indexOf('way-list'), 'what one could choose stands above the list, where nobody has to look for it');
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
