// The page flow measures what is visible. Check the hidden rules here too.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function rawDistances(css) {
  // Keep line breaks for diagnostics. Quoted text can contain whole declarations.
  const code = css.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
    text => text.replace(/[^\n]/g, ' '));
  const property = /(?:^|[;{}])\s*((?:grid-)?(?:row-|column-)?gap|(?:margin|padding)(?:-[\w-]+)?)\s*:([^;{}]+)/gi;
  const errors = [];
  for (const match of code.matchAll(property)) {
    const [, name, value] = match;
    if (!/\dpx\b/i.test(value)) continue;
    const line = code.slice(0, match.index + match[0].indexOf(name)).split('\n').length;
    errors.push(line + ': ' + name + ': ' + value.trim());
  }
  return errors;
}

test('spacing checks cover wrapped rows, logical edges and lengths in calculations', () => {
  const css = '.a{--slit:2px; gap:var(--slit); margin:auto; padding:0; border:1px solid; content:";gap:4px"}\n' +
    '/* margin:6px */ .b{grid-row-gap:3px; column-gap:0 5px;\n' +
    'margin-inline-start:-.5px; padding:calc(var(--side) + 1px)}';
  assert.deepEqual(rawDistances(css), ['2: grid-row-gap: 3px', '2: column-gap: 0 5px',
    '3: margin-inline-start: -.5px', '3: padding: calc(var(--side) + 1px)']);
});

test('use spacing tokens for gaps, margins and padding in every sheet', () => {
  const dir = path.join(__dirname, '../board_ui');
  const files = fs.readdirSync(dir, {recursive: true}).filter(file => /\.css$/i.test(file));
  assert.ok(files.includes('board.css'));
  const errors = files.flatMap(file => rawDistances(fs.readFileSync(path.join(dir, file), 'utf8'))
    .map(error => file + ':' + error));
  // Exceptions belong next to the scale, each with its own name and reason.
  assert.equal(errors.length, 0, 'Use a spacing token or document a named exception.\n' + errors.join('\n'));
});

test('the measurement reports both neighbours, also across wrappers', async () => {
  const {inspect} = await import('./page/gaps.mjs');
  const box = (id, parent, name, l, r, height, press = false) =>
    ({id, parent, name, l, r, height, t: 0, b: height, seen: true, press, align: 'normal'});
  const row = {...box(0, -1, '#actions', 0, 150, 48), row: true};
  const a = box(1, 0, '#left', 0, 40, 48, true);
  const b = box(2, 0, '#middle', 48, 88, 48, true);
  const c = box(3, 0, '#right', 96, 136, 48, true);
  const check = (...all) => inspect({all, overlaps: []}).failures.join('\n');
  assert.equal(check(row, a, b, c), '');
  const crowded = {...c, l: 94, height: 40, b: 40};
  for (const kind of ['off', 'close', 'height']) {
    assert.match(check(row, a, b, crowded), new RegExp(kind + ' #middle.*#right'));
  }
  assert.match(check(row, a, b, crowded), /uneven #left.*#middle/);
  assert.match(check(row, a, {...b, press: false}, crowded,
    box(4, 2, '#inside', 48, 88, 48, true)), /close #inside.*#right/);
  assert.match(check(row, a, {...b, primary: true}), /close #left.*#middle/);
  assert.match(check({...row, wrap: true, gap: [8, 4]}, a, b), /wrap #left.*#middle/);
  assert.equal(check({...row, name: 'div.switch'}, a, {...b, l: 42}), '');
  assert.match(check(row, a, {...b, l: 42}), /close #left.*#middle/);
});
