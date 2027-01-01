'use strict';
// The line that says how a picture is drawn, and which place an old name finds. See board_ui/howto.js.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../board_ui/howto.js'), 'utf8').match(/BEGIN PURE\r?\n([\s\S]*?)\/\/ END PURE/)[1];
const how = new Function(source + 'return {lineParts,oddParts,finds,timeWords};')();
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

test('the comparison is found by its name, and its switch says when it runs and where its changes are', () => {
  const read = name => fs.readFileSync(path.join(__dirname, '../board_ui', name), 'utf8'), page = read('index.html'), set = page.slice(page.indexOf('<section id="drawBox"'), page.indexOf('<section id="modelBox"'));
  const list = [...read('howto.js').matchAll(/\['([^']+)','([^']*)',away\(\(\)=>openSettings\('drawBox'\)\)/g)].map(([, name, also]) => ({name, also})), names = [...set.matchAll(/<label for="\w+">([^<]+)<\/label>/g)].map(m => m[1]);
  assert.ok(names.includes('補寫後先校對')); assert.deepEqual(how.finds(list, '補寫後先校對').map(x => x.name), ['補寫後先校對']);
  for (const word of ['校對', '比對', '寫錯']) assert.ok(how.finds(list, word).some(x => x.name === '補寫後先校對'), word);
  const part = set.split('<div class="layer-part"').find(x => x.includes('id="proofCheck"')); assert.match(part, /<h4 [^>]*>開始畫之前<\/h4>/, 'it runs after a press of the arrow too, not only while he types'); assert.match(part, /在「過程」的「照校對的結果換字」看得到/);
});

test('the time gets shorter where there is no room, and its unit is always there', () => {
  const steps = (text, all = true) => [0, 1, 2, 3].map(n => how.timeWords(text, all, n));
  assert.deepEqual(steps('約 3.5 分'), ['全部約 3.5 分', '約 3.5 分', '3.5 分', '3.5 分']);
  assert.deepEqual(steps('約 49 秒', false), ['約 49 秒', '約 49 秒', '49 秒', '49 秒']);
  assert.deepEqual(steps('約 1 小時 55 分'), ['全部約 1 小時 55 分', '約 1 小時 55 分', '1 小時 55 分', '2 小時']);
  assert.deepEqual([how.timeWords('約 1 小時 20 分', true, 3), how.timeWords('約 2 小時', true, 3), how.timeWords('等待顯卡', false, 2), how.timeWords('', false, 3)], ['1 小時', '2 小時', '等顯卡', '']);
});
