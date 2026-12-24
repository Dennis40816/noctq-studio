// Rules of the page that need no browser. Run: node --test "tests/*.test.cjs"
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../board_ui/board.js'), 'utf8').replace(/\r\n/g, '\n');
const blocks = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]);
const names = ['ownSize', 'ownRender', 'isOwn', 'readPresets', 'readLimits', 'checkView', 'followPoints', 'composePrompt', 'splitStyle', 'encodedSize', 'promptWeight', 'editSide', 'extendSize', 'refineSize', 'measuredEdit', 'seedNote', 'withKeepWarm', 'splitStage', 'leaseView', 'timingText', 'boardGraph', 'sampledBy', 'pngPrompt', 'pastPage', 'families', 'familyIds', 'matches', 'medianDuration', 'jobPace', 'steadyLeft', 'roundLeft', 'formatDuration', 'longLeft', 'curveOf'];
const PAGE = {unet: 'model.safetensors', clip: 'clip.safetensors', vae: 'vae.safetensors'};
const ui = vm.runInNewContext(blocks.join('\n') + `\n;({${names.join(',')}})`, {PAGE, TextDecoder, Uint8Array, DataView});
const plain = value => JSON.parse(JSON.stringify(value));

test('the browser can read every script of the page', () => {
  const folder = path.join(__dirname, '../board_ui'), scripts = fs.readdirSync(folder).filter(name => name.endsWith('.js'));
  assert.ok(scripts.includes('board.js') && scripts.includes('backup.js'));
  for (const name of scripts) new vm.Script(fs.readFileSync(path.join(folder, name), 'utf8'), {filename: name}); // It is read, and not run.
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
  const job = (id, options = {}, result = {}) => ({id, options, result, status: result ? 'done' : 'failed'});
  const jobs = [job('d', {previous: 'b'}, null), job('x'), job('c', {previous: 'gone'}), job('b', {previous: 'a'}), job('r', {redraw_of: 'gone'}), job('a')];
  assert.deepEqual(plain(ui.families(jobs)).map(f => [f.shown.id, f.size]), [['b', 3], ['x', 1], ['c', 2]]);
  assert.deepEqual(plain(ui.familyIds(jobs, 'b')), ['a', 'b', 'd']);
  const kept = jobs.filter(j => j.id !== 'b');
  assert.equal(plain(ui.families(kept, jobs)).find(f => f.shown.id === 'a').size, 2, 'a version in the trash still ties the rest together');
  assert.deepEqual(plain(ui.familyIds(kept, 'a', jobs)), ['a', 'd']);
  assert.deepEqual(plain(ui.familyIds([job('p', {previous: 'q'}), job('q', {previous: 'p'})], 'p')).length > 0, true, 'a loop ends');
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
  const quality = {edit_least: 1024, edit_side: 1440, edit_pair_side: 896};
  assert.deepEqual([[1920, 1080], [1376, 768], [512, 512], [4000, 3000], [0, 0]].map(([w, h]) => ui.editSide(quality, w, h, false)), [1440, 1028, 1024, 1440, 1024]);
  assert.equal(ui.editSide(quality, 1920, 1080, true), 896);
  assert.equal(ui.editSide(undefined, 10, 10, false), 0);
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
  assert.equal(ui.leaseView({...lease, model: undefined, use: undefined}).model, '模型未回報', 'an older version does not say it');
});

test('stage times tolerate missing keys and never print undefined', () => {
  assert.equal(ui.timingText({size: [1, 1]}), '');
  const text = ui.timingText({timing: {wait: 0, sample: 40.25, total: 52}, warm_start: true, size: [1920, 1080], render_size: [1536, 864]});
  assert.equal(text, '取樣 40.3 秒 · 全程 52.0 秒\n以 1536 × 864 生成，再調整為 1920 × 1080；沿用已載入的模型');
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
  const missing = [...source.matchAll(/\bel\('([^']+)'\)/g)].map(m => m[1]).filter(id => !ids.includes(id) && !made.has(id));
  assert.deepEqual([...new Set(missing.filter(id => !/^(job-|file$|drop$|thumb$|name$|pick$|rm$)/.test(id)))], []);
});

test('the page needs no inline style or script', () => {
  const html = fs.readFileSync(path.join(__dirname, '../board_ui/index.html'), 'utf8');
  assert.doesNotMatch(html, /\sstyle=|<style|\son[a-z]+=|<script(?![^>]*\ssrc=)/i);
});

test('earlier jobs of a kind say how long the whole job, one step and the end take', () => {
  const job = (total, wait, sample) => ({result: {seconds: 16, steps: 8, timing: {wait, total, sample, decode: 1.5, save: .5}}});
  assert.deepEqual(plain(ui.jobPace([job(24, 0, 12), job(66, 42, 12), job(25, 0, 16)])), {total: 24, sample: 12, step: 1.5, tail: 2});
  assert.deepEqual(plain(ui.jobPace([])), {total: null, sample: null, step: null, tail: null});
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
  assert.deepEqual(plain(half), {line: 'M10,4L50,36', under: 'M10,4L50,36V40H10Z', end: [50, 36]});
  assert.deepEqual(plain(ui.curveOf([[1, .2], [2, .2]], 2).end), [100, 20], 'a level curve lies in the middle');
});
