'use strict';
// One order everywhere: what stands side by side runs from the first to the last. See onwards() and previewBeside() in board_ui/board.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const pureOf = name => [...fs.readFileSync(path.join(__dirname, '../board_ui', name), 'utf8').replace(/\r\n/g, '\n').matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n');
const {onwards} = vm.runInNewContext(pureOf('shared.js') + '\n' + pureOf('board.js') + '\n;({onwards})', {TextDecoder, Uint8Array, DataView});
// The one at that side of a picture: 1 is the right one.
const at = (all, name, by) => { const i = all.findIndex(j => j.name === name); return all[i + by * onwards(all)]?.name ?? null; };
const drawn = (name, created, nth, id = name) => ({name, created, nth, id});

test('the later picture stands at the right, whatever list the large view was opened from', () => {
  const set = [drawn('1', '2026-01-08T17:00:00'), drawn('2', '2026-01-08T17:00:20'), drawn('3', '2026-01-08T17:00:40'), drawn('4', '2026-01-08T17:01:00')];
  for (const [list, where] of [[set, 'a set, which begins with its first'], [[...set].reverse(), 'the wall, which begins with the newest']]) {
    assert.deepEqual(['1', '2', '3', '4'].map(n => [at(list, n, -1), at(list, n, 1)]), [[null, '2'], ['1', '3'], ['2', '4'], ['3', null]], where);
  }
});

test('pictures of the same second go by their number, and then by their ID', () => {
  const same = '2026-01-08T17:00:00', set = [drawn('1', same, 0, 'f'), drawn('2', same, 1, 'c'), drawn('3', same, 2, 'a')];
  assert.deepEqual([at(set, '2', 1), at([...set].reverse(), '2', 1)], ['3', '3']);
  const two = [drawn('older', same, undefined, 'a'), drawn('newer', same, undefined, 'b')]; assert.deepEqual([at(two, 'older', 1), at([...two].reverse(), 'older', 1)], ['newer', 'newer']);
});

test('what has no time of its own keeps its place', () => {
  // The photo that somebody added has the time of the first picture that was made from it, and stands before it.
  const photo = {name: 'photo', created: '2026-01-08T17:00:00'}, first = drawn('first', '2026-01-08T17:00:00', 0), then = drawn('then', '2026-01-08T18:00:00', 0);
  assert.deepEqual([at([photo, first], 'photo', 1), at([photo, first, then], 'photo', 1), at([photo, first, then], 'first', -1)], ['first', 'first', 'photo']);
  // The base that is opened from the words of a picture has no time. It was there before all of them.
  assert.deepEqual([at([then, first, {name: 'base', created: ''}], 'base', 1), at([then, first, {name: 'base', created: ''}], 'first', -1)], ['first', 'base']);
  // The pictures of one question in the conversation, and one alone.
  assert.deepEqual([at([{name: 'a'}, {name: 'b'}], 'a', 1), at([{name: 'a'}, {name: 'b'}], 'a', -1), at([{name: 'a'}], 'a', 1), onwards([])], ['b', null, null, 1]);
});
