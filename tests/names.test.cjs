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
