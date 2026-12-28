// What a picture, a button and a menu are called. Run: node --test "tests/*.test.cjs"
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (...at) => fs.readFileSync(path.join(__dirname, '..', ...at), 'utf8').replace(/\r\n/g, '\n');
const board = read('board_ui', 'board.js'), line = start => { const at = board.split('\n').filter(l => l.startsWith(start)); assert.equal(at.length, 1, start); return at[0]; };
const pure = [...board.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n');
const page = vm.runInNewContext(pure + ['const saysOf=', 'function stepsTo(', 'const wordsFor=', 'const waitsAs='].map(line).join('\n') + '\n;({asked,supplied,kindName,saysOf,wordsFor,waitsAs})',
  {PAGE: {}, TextDecoder, Uint8Array, DataView, jobs: [], everyJob: () => JOBS, data: {get jobs() { return JOBS; }}});
let JOBS = [];

// The sentences that the server writes for the steps that need no words of anybody.
const server = read('app', 'noctq_board.py'), given = name => server.match(new RegExp(`^${name} = '([^']+)'$`, 'm'))[1], wider = server.match(/else f'([^'{]+)\{extend\}([^']*)'\)/);
const job = (id, prompt, options = {}, more = {}) => ({id, prompt, options, reference_url: options.previous ? '/image/' + options.previous : null, ...more});
const steps = () => [job('a', '湖邊的木屋，木桌上有一盞燈。', {typed: '湖邊的木屋'}), job('b', given('REFINE_TEXT'), {refine: true, previous: 'a'}), job('c', given('CUTOUT_TEXT'), {cutout_only: true, backdrop: 'none', previous: 'b'}), job('d', wider[1] + '9:16' + wider[2], {extend: '9:16', extend_only: true, previous: 'c'})];

test('a picture is called by the words of its owner or by its step, and never by a sentence of the program', () => {
  JOBS = steps(); assert.deepEqual(JOBS.map(page.saysOf), ['湖邊的木屋', '放大精修', '去背', '延伸到 9:16']);
  assert.deepEqual(JOBS.map(page.supplied), [false, true, true, true], 'every sentence of the server is known here, so a changed one is noticed');
  // Whoever types the same sentence has written it. A picture that was described and then made larger is sent with its own words.
  assert.equal(page.saysOf(job('e', given('CUTOUT_TEXT'))), given('CUTOUT_TEXT')); assert.equal(page.supplied(job('e', given('CUTOUT_TEXT'))), false);
  const large = job('f', '湖邊的木屋，木桌上有一盞燈。', {refine: true, previous: 'a'}); assert.deepEqual([page.saysOf(large), page.supplied(large)], ['放大精修', false]);
});

test('what tells what is seen in a picture comes from the last step that has words', () => {
  JOBS = steps(); assert.deepEqual(JOBS.map(page.wordsFor), Array(4).fill('湖邊的木屋'));
  JOBS = steps().slice(1); assert.deepEqual(JOBS.map(page.wordsFor), ['放大精修', '去背', '延伸到 9:16'], 'and without one of them it is the name of the step');
  const large = job('f', '湖邊的木屋，木桌上有一盞燈。', {refine: true, previous: 'a'}); JOBS = [large]; assert.equal(page.wordsFor(large), large.prompt);
});

test('one that waits has its own name, and the text of the line only when nobody knows it', () => {
  JOBS = steps(); assert.deepEqual([{id: 'b', text: given('REFINE_TEXT')}, {id: 'x', text: '貓'}, {id: 'y', text: ' '}].map(page.waitsAs), ['放大精修', '貓', '沒有文字的圖']);
});

test('no name on the page is made from the text that was sent', () => {
  const found = fs.readdirSync(path.join(__dirname, '../board_ui')).filter(f => f.endsWith('.js')).flatMap(f => [...read('board_ui', f).matchAll(/(?:\btitle|aria-label|ariaLabel|textContent)\b[^;\n]{0,160}?\basked\(/g)].map(m => f + ': ' + m[0]));
  assert.deepEqual(found, [], 'saysOf() is the name of a picture');
});

test('the page of the videos calls them the same', () => {
  const called = vm.runInNewContext(read('board_ui', 'video.js').match(/^ const called=.*$/m)[0] + '\ncalled'); JOBS = steps(); assert.deepEqual(JOBS.map(called), JOBS.map(page.saysOf));
});

test('an entry of the round menu keeps its sign and the word below it', () => {
  const html = read('board_ui', 'index.html'), ways = [...html.slice(html.indexOf('id="moreBox"')).matchAll(/<(a|button)\b([^>]*\bclass="way"[^>]*)>([\s\S]*?)<\/\1>/g)].map(([, , tag, inside]) => ({id: tag.match(/\bid="([^"]+)"/)?.[1], inside}));
  assert.ok(ways.length > 10); for (const {id, inside} of ways) assert.match(inside, /^<svg [\s\S]*<\/svg><span>[^<]/, id);
  const emptied = board.match(/for\(const \[id,label,d\] of \[([\s\S]*?)\n\]\)\{\n const action=el\(id\);action\.replaceChildren\(\)/)[1];
  assert.deepEqual(ways.map(w => w.id).filter(id => emptied.includes(`['${id}'`)), [], 'that list leaves nothing but a sign, for buttons beside their content');
});

// A page with one menu. A wide letter takes 20 points, a narrow one 10, and wide ones that lean as many as they need.
function menuWith(names, room) {
  const options = names.map(textContent => ({textContent, dataset: {}, label: textContent, hasAttribute() { return this.label !== this.textContent; }, removeAttribute() { this.label = this.textContent; }})), made = [];
  const node = () => ({style: {}, children: [], setAttribute() {}, remove() {}, replaceChildren(...all) { this.children = all; }, getBoundingClientRect() { return {width: [...this.textContent].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e7f ? 20 : c === 'W' ? 15 : 10), 0)}; }});
  const all = read('board_ui', 'folders.js').split('\n'), from = start => all[all.findIndex(l => l.startsWith(start))], at = all.findIndex(l => l.startsWith('function fitNames(')), whole = all.slice(at, all.indexOf('}', at) + 1).join('\n');
  const watch = class { constructor(run) { made.push(run); } observe() { return this; } };
  const fit = vm.runInNewContext(from('function nameOption(') + '\n' + whole + '\nfitNames', {Option: class { constructor(name) { this.dataset = {}; this.textContent = name; } }, document: {createElement: node}, getComputedStyle: () => ({paddingLeft: '8', paddingRight: '8', font: 'x'}), ResizeObserver: watch, MutationObserver: watch});
  const menu = {style: {cssText: ''}, get clientWidth() { return /max-content/.test(this.style.cssText) ? 9999 : room + 16 + 24; }, classList: {contains: () => false}, options, after() {}, addEventListener() {}}; // Its names together are wider than any room.
  fit(menu); made[0](); return options.map(o => o.label);
}
test('the name of a model stays whole where it has the room', () => {
  assert.deepEqual(menuWith(['Fast · Basalt', 'Qwen4 · Basalt'], 140), ['Fast · Basalt', 'Qwen4 · Basalt']);
  const [short, other] = menuWith(['Second-20B-Long · Ollama', 'Fast · Basalt'], 160); assert.equal(other, 'Fast · Basalt'); assert.match(short, /^Second.*….*Ollama$/); assert.ok([...short].length <= 16, short);
  assert.match(menuWith(['WWWWWWWWWWWWWWWW'], 170)[0], /…/, 'it is measured, and not counted');
  // Names that differ only near their end are told apart by it, also in a narrow menu.
  const long = 'Muse-Glimmer-1.5-30B-Uncensored-STQ-2.50bpw'; assert.deepEqual([130, 140, 200].map(room => menuWith([long], room)[0]), ['Muse…2.50bpw', 'Muse-…2.50bpw', 'Muse-Glim…Q-2.50bpw']);
  // The menu gives its letters as the phone has enlarged them. Without this the phone enlarges the ones that are measured once more, and whole names seem to have no room.
  assert.match(read('board_ui', 'board.css'), /\.name-probe\{[^}]*;-webkit-text-size-adjust:none;text-size-adjust:none\}/);
});

// Everything that can stand in a menu under a sign, with the longest numbers that are usual.
const MENU = `還原這 12 筆|取消收藏這 12 張|收藏這 12 張|移到資料夾|加入對話|選取這 12 張|把這 12 筆移到垃圾桶|把這 12 張移到垃圾桶|另開原圖|詳細|打開|還原|複製提示詞|怎麼畫的|只移第 12 張到資料夾|只移這張到資料夾|整組 12 張移到資料夾|複製圖片|打開大圖|改這張|用寫好的那句改這張|從原圖改|再畫一張|再畫一張很像的|放大精修|去背|借畫風|同樣設定|再精修一次|再去背一次|再延伸一次|和之前對照|改之前|不再平鋪|看整組 12 張|做成影片|取消選取|選取這張和後來改的|只留這張|把這張移到垃圾桶|只把第 12 張移到垃圾桶|整組 12 張移到垃圾桶|刪除資料夾|放回輸入框|刪除最新一版|再按一次就永久刪除|用這個畫風|用它做一個自己的|中英分析|修改選區|收藏整組|取消收藏整組|整組移到資料夾|整組下載|整組加入對話|對照頭尾|換掉輸入框裡的字|接在後面|複製一份`.split('|');
const piecesOf = vm.runInNewContext(read('board_ui', 'menu.js').match(/^ \/\/ BEGIN PURE\n([\s\S]*?)^ \/\/ END PURE$/m)[1] + '\npiecesOf');
// Words that a break would tear apart.
const WORDS = /移到|資料夾|垃圾桶|提示詞|對話|對照|之前|整組|圖片|畫風|輸入框|精修|延伸|去背|收藏|取消|選取|後來|永久|刪除|複製|原圖|最新|影片|分析|選區|選擇|詳細|還原|很像|那句|這張|一次|一張|\d+ [張筆]/g;
test('a name in a menu breaks between its words, on a phone that knows none of them', () => {
  for (const name of MENU) {
    const pieces = [...piecesOf(name)]; assert.equal(pieces.join(''), name);
    // Four signs stand in a row of 360 points with letters at 130 %: a column has room for 4.7 letters.
    const wide = pieces.map(p => [...p.trim()].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e7f ? 1 : c === ' ' ? .25 : .56), 0)); assert.ok(Math.max(...wide) <= 4.7, name + ': ' + pieces.join(' | '));
    const at = new Set(); let n = 0; for (const p of pieces.slice(0, -1)) at.add(n += p.length);
    for (const m of name.matchAll(WORDS)) for (let i = m.index + 1; i < m.index + m[0].length; i++) assert.ok(!at.has(i), `${pieces.join(' | ')} tears ${m[0]}`);
  }
  const css = read('board_ui', 'board.css'); assert.match(css, /\.menu-row>span\{word-break:keep-all;overflow-wrap:anywhere\}/, 'and nowhere else, as long as one piece has room');
});
