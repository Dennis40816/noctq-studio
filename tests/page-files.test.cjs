// The reader of the page files that the other tests use, on small pages of its own.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {read, scripts, names, where, partsOf} = require('./page-files.cjs');

// files: {'board/010-a.js': 'text'}
function web(t, files) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'noctq-page-files-')); t.after(() => fs.rmSync(folder, {recursive: true}));
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(folder, name)), {recursive: true}); fs.writeFileSync(path.join(folder, name), text); }
  return folder;
}

test('one file and its parts are the same to a test', t => {
  const whole = web(t, {'board.js': 'one\ntwo\nthree\n', 'talk.js': 'talk\n'}), cut = web(t, {'board/020-b.js': 'three\n', 'board/010-a.js': 'one\ntwo\n', 'talk.js': 'talk\n'});
  for (const folder of [whole, cut]) assert.deepEqual([read('board.js', folder), read('talk.js', folder), scripts(folder)], ['one\ntwo\nthree\n', 'talk\n', ['board.js', 'talk.js']]);
  assert.deepEqual([1, 2, 3, 4].map(n => where('board.js', n, cut)), ['board/010-a.js:1', 'board/010-a.js:2', 'board/020-b.js:1', null]);
  assert.equal(where('board.js', 3, whole), 'board.js:3');
});

test('a hundredth part comes after the twentieth, and a copy is no part', t => {
  const folder = web(t, {'board/100-c.js': 'c', 'board/020-b.js': 'b', 'board/010-a - Copy.js': 'x', 'board/010-a.js': 'a', 'board/note.txt': 'x', 'board/30-old.js': 'x', 'style/010-a.css': 'a{}', 'page/010-a.html': '<p>'});
  assert.equal(read('board.js', folder), 'abc'); assert.equal(partsOf('board.js', folder).length, 3);
  assert.deepEqual([read('board.css', folder), read('index.html', folder), names('.css', folder)], ['a{}', '<p>', ['board.css']]);
});

test('two parts with one number, and a file beside its parts, are mistakes', t => {
  assert.throws(() => read('board.js', web(t, {'board/010-a.js': 'a', 'board/010-b.js': 'b'})), /two parts of board\.js have the number 010/);
  assert.throws(() => read('board.js', web(t, {'board/010-a.js': 'a', 'board.js': 'a'})), /board\.js stands beside its parts/);
});

test('it reads the page of this program', () => {
  assert.ok(scripts().includes('board.js') && scripts().includes('talk.js')); assert.ok(read('board.js').startsWith("'use strict';")); assert.match(read('index.html'), /^<!doctype html>/i); assert.ok(read('board.css').includes('{'));
});
