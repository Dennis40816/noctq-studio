'use strict';
// Every window takes the shared parts of board_ui/parts.css: the switch, the tick, the fold, and a head with its × at the right. A new one that draws its own stops here.
// A name that stands in a list below and is not needed any more does no harm. Take it out when you see it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const UI = path.join(__dirname, '../board_ui'), read = f => fs.readFileSync(path.join(UI, f), 'utf8').replace(/\r\n/g, '\n');
const SCRIPTS = fs.readdirSync(UI).filter(f => f.endsWith('.js') && !f.startsWith('video')); // The page of the videos has its own style.

// Each of them chooses some out of many.
const TICKS = ['select-job', 'packTraining', 'backupAll'];
// Only on or off, but still a tick or without the shared line. They change together with the page that they stand on.
const LATER = {
  'the sheet 怎麼畫, which gets a new order': ['writeDetails', 'keepWords', 'varyWords', 'regionReach'],
};
// How many ticks a script makes, and for which list.
const MADE_TICKS = {'backup.js': [2, 'what goes into a backup, and what comes back'], 'board.js': [2, 'the files of a style, and the parts of an analysis'], 'pick.js': [1, 'the folders inside of a folder']};
// Folds that a script makes in another way, by a piece of the line.
const MADE_FOLDS = {"more=make('details'),say=make('summary','button'": 'a button that brings more buttons', '<details data-key=': 'the table of the models has columns of its own'};
// Windows whose head is different.
const HEADS = {
  reader: 'it takes in a whole section, and that one has its head',
  wayDialog: 'the plan in it is drawn with its title',
  readDialog: 'a page of its own: ‹ goes back',
  archiveDialog: 'a question, and its answers close it',
  purgeDialog: 'a question, and its answers close it',
  drawDialog: 'what was drawn is taken or left, and × would not say which',
};

const ALONE = new Set(['input', 'img', 'br', 'hr', 'path', 'circle', 'rect', 'line', 'use', 'source', 'meta', 'link', 'wbr']);
// The page as a tree. It is written by hand and is not large, so nothing more is needed to read it.
function tree(html) {
  const root = {tag: '', has: '', kids: [], up: null, line: 0};
  let here = root;
  for (const m of html.replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ' ')).matchAll(/<(\/?)([a-z][a-z0-9]*)\b((?:"[^"]*"|[^">])*?)(\/?)>/gi)) {
    const [, end, tag, has, shut] = m;
    if (end) { let at = here; while (at.up && at.tag !== tag) at = at.up; if (at.up) here = at.up; continue; }
    const node = {tag, has, kids: [], up: here, line: html.slice(0, m.index).split('\n').length};
    here.kids.push(node);
    if (!shut && !ALONE.has(tag)) here = node;
  }
  return root;
}
const all = (node, want, found = []) => { for (const kid of node.kids) { if (want(kid)) found.push(kid); all(kid, want, found); } return found; };
const of = (node, name) => new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(node.has)?.[1] ?? '';
const is = (node, ...names) => names.some(n => of(node, 'class').split(' ').includes(n));
const within = (node, ...names) => { for (let at = node.up; at; at = at.up) if (is(at, ...names)) return true; return false; };
const named = node => of(node, 'id') || of(node, 'class') || node.tag;

const box = n => n.tag === 'input' && of(n, 'type') === 'checkbox';
const lone = (page, known) => all(page, n => box(n) && !is(n, 'toggle') && !known.includes(named(n)));
const astray = (page, known) => all(page, n => box(n) && is(n, 'toggle') && !within(n, 'on-off', 'pic-choice') && !known.includes(named(n)));
const folds = page => all(page, n => n.tag === 'details' && !is(n, 'pop', 'more', 'fold'));
// The first block of a window that has its name. A form around everything is no block.
function head(window) {
  const inside = window.kids.length === 1 && window.kids[0].kids.some(k => all({kids: [k]}, n => n.tag === 'h2').length && k.tag !== 'h2') ? window.kids[0] : window;
  return inside.kids.find(k => k.tag !== 'h2' && all(k, n => n.tag === 'h2').length);
}
const closes = window => { const top = head(window); return !!top && all(top, n => n.tag === 'button' && /^(?:關閉|收合)/.test(of(n, 'aria-label'))).length > 0; };
const headless = page => all(page, n => n.tag === 'dialog' && !closes(n) && !(of(n, 'id') in HEADS));
const where = found => found.map(n => `index.html:${n.line} ${named(n)}`);
const made = (text, what) => text.split('\n').flatMap((line, n) => what.test(line) ? [[n + 1, line.trim()]] : []);

const page = tree(read('index.html'));

test('what is on or off is a switch, and a tick chooses some out of many', () => {
  const known = [...TICKS, ...Object.values(LATER).flat()];
  assert.deepEqual(where(lone(page, known)), [], 'write <div class="on-off"><div><label for=…>…</label></div><input type="checkbox" role="switch" class="toggle" …></div>, or add it to TICKS when it stands in a list');
  assert.deepEqual(where(astray(page, known)), [], 'a switch stands at the right end of a line .on-off');
  for (const file of SCRIPTS) {
    const ticks = made(read(file), /type\s*[:=]\s*'checkbox'/).filter(([, line]) => !line.includes('toggle')), [most = 0] = MADE_TICKS[file] ?? [];
    assert.ok(ticks.length <= most, `${file} makes ${ticks.length} ticks and ${most} are known: lines ${ticks.map(([n]) => n).join(', ')}. A single one is a switch with the class toggle`);
  }
});

test('every list to choose from opens the same way', () => {
  const own = fs.readdirSync(UI).filter(f => f.endsWith('.css') && !f.startsWith('video') && f !== 'parts.css').flatMap(f => made(read(f), /::picker[(]|::checkmark|appearance:base-select[}]/).filter(([, line]) => !line.startsWith('@supports')).map(([n]) => `${f}:${n}`));
  assert.deepEqual(own, [], 'the look of the lists stands in parts.css, for all of them');
  assert.match(read('parts.css'), /select,select::picker\(select\)\{appearance:base-select\}/);
});

test('what is folded away has the shared arrow', () => {
  assert.deepEqual(where(folds(page)), [], 'use the class more for a line, fold for a part of a page, pop for a menu');
  for (const file of SCRIPTS) {
    const other = made(read(file), /<details\b|make\('details'|createElement\('details'\)/).filter(([, line]) => !/\b(?:more|fold|pop)\b['" ]/.test(line.replace(/\bmore=/g, '')) && !Object.keys(MADE_FOLDS).some(x => line.includes(x)));
    assert.deepEqual(other.map(([n]) => `${file}:${n}`), [], 'use the class more for a line, fold for a part of a page, pop for a menu');
  }
});

test('a window begins with its name and closes at the right of it', () => {
  assert.deepEqual(where(headless(page)), [], 'begin with <form method="dialog" class="words-top"><h2>…</h2><button class="icon" aria-label="關閉" …>×</button></form>');
});

test('these checks find what they are for, and leave the rest', () => {
  const see = html => tree(html);
  assert.equal(lone(see('<label><input type="checkbox" id="new"> 新的開關</label>'), []).length, 1);
  assert.equal(lone(see('<label class="on-off"><span>新的開關</span><input class="toggle" type="checkbox"></label>'), []).length, 0);
  assert.equal(astray(see('<p><input type="checkbox" class="toggle" id="x"></p>'), []).length, 1);
  assert.equal(astray(see('<div class="on-off"><div><label for="x">名稱</label><button class="tip" aria-label="說明：1 > 0"></button></div><input type="checkbox" class="toggle" id="x"></div>'), []).length, 0);
  assert.equal(folds(see('<details><summary>看內容</summary></details>')).length, 1);
  assert.equal(folds(see('<details class="wide more" open><summary>看內容</summary></details>')).length, 0);
  assert.equal(headless(see('<dialog id="new"><h2>新視窗</h2><p>內容</p><form method="dialog"><button aria-label="關閉">×</button></form></dialog>')).length, 1, 'the × stands below');
  assert.equal(headless(see('<dialog id="new"><div class="queue-head"><h2>新視窗</h2><form method="dialog"><button aria-label="關閉新視窗">×</button></form></div><p>內容</p></dialog>')).length, 0);
  assert.equal(headless(see('<dialog id="new"><form id="all"><div class="answer-head"><h2></h2><button aria-label="關閉匯出">×</button></div><p>內容</p></form></dialog>')).length, 0, 'a form around everything');
});
