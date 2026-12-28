'use strict';
// The line that says how a picture is drawn, and which place an old name finds. See board_ui/howto.js.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../board_ui/howto.js'), 'utf8').match(/BEGIN PURE\r?\n([\s\S]*?)\/\/ END PURE/)[1];
const how = new Function(source + 'return {lineParts,oddParts,finds};')();
const usual = {news: true, shape: '16:9', size: '16:9', extend: '', style: '', count: '1', quality: '', seed: '', negative: null}, line = d => how.lineParts({...usual, ...d}).map(x => x[1]).join(' · ');

test('the line says the shape, the style and the number', () => {
  assert.equal(line({}), '橫式 · 1 張');
  assert.equal(line({shape: '3:4', style: '水彩', count: '4'}), '直式 · 水彩 · 4 張');
  assert.equal(line({shape: '9:16', size: '9:16'}), '9:16 · 1 張');
  assert.equal(line({shape: 'own', size: '820 × 1200'}), '820 × 1200 · 1 張');
  assert.equal(line({news: false}), '同原圖 · 1 張', 'a change says what is set, as a new picture does');
  assert.equal(line({news: false, extend: '21:9', count: '2'}), '延伸到 21:9 · 2 張');
});
test('only what is unusual has a sign', () => {
  assert.deepEqual(how.oddParts(usual), []);
  assert.deepEqual(how.oddParts({...usual, quality: '極致', seed: '0', way: '難動作'}).map(x => x[1]), ['極致', '畫法 難動作', '種子 0']);
  assert.deepEqual([how.oddParts({...usual, same: true}), how.lineParts({...usual, count: '2', same: true}).at(-1)], [[['same', '同一份字']], ['same', '同一份字']], 'several pictures from the same words');
  assert.deepEqual(how.oddParts({...usual, negative: '文字'}), [], 'what is to stay out has a line of its own below the sentence');
});
test('old names find the place', () => {
  const list = [{name: '不要出現', also: '排除詞 negative'}, {name: '種子', also: 'seed 42'}];
  assert.deepEqual(how.finds(list, ' 排除詞 ').map(x => x.name), ['不要出現']);
  assert.deepEqual(how.finds(list, 'SEED').map(x => x.name), ['種子']);
  assert.deepEqual([how.finds(list, ''), how.finds(list, 'seed 排除詞')], [[], []]);
});
