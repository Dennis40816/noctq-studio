// How a prompt is read out of an answer of the chat: the words of the picture, and what must not be seen in it. Run: node --test "tests/*.test.cjs"
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = ['diagnose.js', 'talk.js'].map(name => fs.readFileSync(path.join(__dirname, '../board_ui', name), 'utf8')).join('\n').replace(/\r\n/g, '\n');
const pure = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n');
const ui = vm.runInNewContext(pure + '\n;({promptParts, leftOut, addedOut, blocksOf, markPrompts, markNext, promptIn, treeOf})', {});
const plain = value => JSON.parse(JSON.stringify(value));
const parts = text => { const {text: main, avoid} = plain(ui.promptParts(text)); return avoid ? [main, avoid] : [main]; };
// Every block of code in an answer: [the words, what is left out, where else some of it stands].
const codes = answer => plain(ui.markPrompts(ui.blocksOf(answer))).filter(b => b.kind === 'code').map(b => [b.said.text, b.said.avoid, b.said.near]);
const one = answer => { const found = plain(ui.promptIn(ui.blocksOf(answer))); return found && [found.text, found.avoid, found.whole]; };
const cat = '一隻橘貓坐在窗邊，柔和的晨光', AB = ['文字', '浮水印'];

test('what is left out is read apart from the words, however a model writes it', () => {
  const shapes = {
    'the last line': `${cat}\n不要出現：文字、浮水印`,
    'with an empty line before it': `${cat}\n\n不要出現：文字、浮水印。`,
    'a half colon and commas': `${cat}\n不要出現: 文字, 浮水印`,
    'simplified': `${cat}\n不要出现：文字，浮水印`,
    '負面提示詞': `${cat}\n負面提示詞：文字、浮水印`,
    'simplified 负面提示词': `${cat}\n负面提示词:文字、浮水印`,
    '反向提示詞': `${cat}\n反向提示詞：文字、浮水印`,
    '拒絕詞': `${cat}\n拒絕詞：文字、浮水印`,
    '排除詞': `${cat}\n排除詞：文字、浮水印`,
    '負面 alone': `${cat}\n負面：文字、浮水印`,
    'bold around the name': `${cat}\n**負面提示詞**：文字、浮水印`,
    'bold around the colon too': `${cat}\n**不要出現：** 文字、浮水印`,
    'bold without a colon': `${cat}\n**負面提示詞** 文字、浮水印`,
    'in brackets': `${cat}\n【負面提示詞】文字、浮水印`,
    'two names': `${cat}\n負面提示詞（Negative Prompt）：文字、浮水印`,
    'a marked line': `${cat}\n- 不要出現：文字、浮水印`,
    'a heading in the block': `${cat}\n\n### 負面提示詞\n文字、浮水印`,
    'the name alone, then the words': `${cat}\n負面提示詞：\n文字、浮水印`,
    'over several lines': `${cat}\n不要出現：文字、\n浮水印`,
    'one in a line': `${cat}\n負面提示詞：\n文字\n浮水印`,
    'as a list': `${cat}\n不要出現：\n- 文字\n- 浮水印`,
    'as a list with a gap': `${cat}\n不要出現：\n\n1. 文字\n2. 浮水印`,
    'as the first line': `不要出現：文字、浮水印\n${cat}`,
    'first, on two lines': `不要出現：\n文字、浮水印\n${cat}`,
    'both with a label': `提示詞：${cat}\n負面提示詞：文字、浮水印`,
    'both with a heading': `**正面提示詞：**\n${cat}\n\n**負面提示詞：**\n文字、浮水印`,
    'the exclusions first, both with a label': `負面提示詞：文字、浮水印\n提示詞：${cat}`,
    'positive and negative': `正面：${cat}\n負面：文字、浮水印`,
    'all of it in one line': `${cat}。負面提示詞：文字、浮水印`,
    'one line, plain words': `${cat}。不要出現：文字、浮水印。`,
    'in the middle of a sentence': `${cat}，不要出現：文字、浮水印`,
    'the same thing twice': `${cat}\n不要出現：文字、浮水印、文字`,
    'with "and" before the last': `${cat}\n不要出現：文字、以及浮水印`,
  };
  for (const [name, text] of Object.entries(shapes)) assert.deepEqual([parts(text)[0].replace(/。$/, ''), parts(text)[1]], [cat, AB], name);
  assert.ok(Object.keys(shapes).length >= 25);
  const boat = 'A small wooden boat, soft light';
  for (const text of [`${boat}\nNegative prompt: text, watermark`, `Prompt: ${boat}\n\nNegative Prompt:\ntext, watermark`, `**Prompt:** ${boat}\n**Negative prompt:** text, watermark`, `${boat} Negative prompt: text, watermark`, `Positive prompt: ${boat}\nNegative prompt: (text, watermark:1.3)`, `${boat}\nExclude: text, watermark`, `${boat}\nAvoid: text and watermark`.replace(' and ', ', ')])
    assert.deepEqual(parts(text), [boat, ['text', 'watermark']], text);
  assert.deepEqual(parts(`${cat}\n不要出現：無`), [cat, []], 'there is nothing'); assert.deepEqual(parts(`${cat}\nNegative prompt: none`), [cat, []]);
  assert.deepEqual(parts('一台 24" 螢幕，旁邊 27" 螢幕和 32" 電視\n不要出現："文字"、浮水印')[1], AB, 'inches are no quotation marks');
  assert.deepEqual(parts('不要出現：文字、浮水印'), ['', AB], 'nothing but exclusions'); assert.deepEqual(parts('負面提示詞：\n文字、浮水印'), ['', AB]);
  // What follows them is the picture again.
  assert.deepEqual(parts(`${cat}\n不要出現：文字、浮水印\n風格：水彩`), [`${cat}\n風格：水彩`, AB]);
  assert.deepEqual(parts(`${cat}\n負面提示詞：文字、浮水印\n\n整張是水彩`), [`${cat}\n\n整張是水彩`, AB]);
  assert.deepEqual(parts(`${cat}\n不要出現：文字、浮水印。背景要保持乾淨。`), [`${cat}\n背景要保持乾淨。`, AB], 'a wish is never turned into its opposite');
});

test('a sentence that only has such words in it stays whole', () => {
  const whole = [
    '門口掛著一面寫著「不要進入」的牌子',
    '牆上的告示寫著「不要出現：狗」，旁邊站著一隻狗',
    '牆上的告示寫著：「小心。不要出現：狗」，旁邊站著一隻狗',
    '紅色的告示牌上寫著：小心。不要出現：狗',
    '海報上有三行字：\n安全第一\n不要出現：狗\n請勿進入',
    '海報上有兩行字：\n安全第一\n不要出現：狗',
    '海報的標題是「\n不要出現：狗\n」，字是紅色的',
    '一片草原，不要出現任何人',
    '不要出現文字和浮水印的乾淨背景，中間一張木桌',
    '避免過曝的柔和光線，一位女子站在窗前',
    '排除雜訊的夜空，滿天的星星',
    '一本書，書名是《負面提示詞：入門》，放在桌上',
    'Negative space on the left, a small boat on the right',
    'A neon sign that says "No entry. Avoid: dogs" above a door',
    'A poster with the words:\nAvoid: dogs',
    'Avoid the crowd: an empty street at dawn',
    'prompt engineer at a desk, late at night',
    '主體：一隻貓\n背景：海邊\n風格：水彩',
    cat,
  ];
  for (const text of whole) assert.deepEqual(parts(text), [text], text);
  assert.deepEqual(parts(`提示詞：${cat}`), [cat]); assert.deepEqual(parts(`**Prompt**: a cat`), ['a cat']); assert.deepEqual(parts(`【正面提示詞】\n${cat}`), [cat]);
});

test('exclusions below a block belong to it', () => {
  const block = (text, lang = '') => '```' + lang + '\n' + text + '\n```', first = block(cat), second = block('文字、浮水印');
  for (const between of ['負面提示詞：', '**負面提示詞**', '### 負面提示詞', '### Negative prompt', '不要出現：', '再加上反向提示詞：', '### 2. 負面提示詞（Negative）']) assert.deepEqual(codes(`${first}\n\n${between}\n\n${second}`), [[cat, AB, '下面'], ['', AB, '']], between);
  assert.deepEqual(codes(`${first}\n\n${block('不要出現：文字、浮水印')}`), [[cat, AB, '下面'], ['', AB, '']], 'the second one says it itself');
  assert.deepEqual(codes(`${first}\n${block('文字、浮水印', 'negative prompt')}`), [[cat, AB, '下面'], ['', AB, '']], 'by the name of the block');
  assert.deepEqual(codes('1. 提示詞：\n   ```\n   一片海\n   ```\n2. 負面提示詞：\n   ```\n   文字、浮水印\n   ```'), [['一片海', AB, '下面'], ['', AB, '']], 'in a numbered list');
  assert.deepEqual(codes(`負面提示詞：\n${second}\n\n提示詞：\n${first}`), [['', AB, ''], [cat, AB, '上面']], 'the other way round');
  assert.deepEqual(codes(`${first}\n\n不要出現：文字、浮水印`), [[cat, AB, '下面']], 'a line'); assert.deepEqual(codes(`${first}\n\n**不要出現：**\n\n- 文字\n- 浮水印`), [[cat, AB, '下面']], 'a list');
  assert.deepEqual(codes(`${first}\n\n負面提示詞：可以留空，因為工作台已經有了。`), [[cat, [], '']], 'an explanation is no list');
  assert.deepEqual(codes(`### 版本一\n${first}\n\n不要出現：文字\n\n### 版本二\n${block('一片海\n不要出現：船')}`), [[cat, ['文字'], '下面'], ['一片海', ['船'], '']], 'each has its own');
  assert.deepEqual(codes(`負面提示詞和提示詞我都改好了：\n${first}`), [[cat, [], '']]); assert.deepEqual(codes(`這個版本不用負面提示詞：\n${first}`), [[cat, [], '']]);
  assert.deepEqual(codes(block('exclude:\n - a', 'yaml')), [['exclude:\n - a', [], '']], 'a file is a file');
});

test('a block shows both parts, and copying gives the words as they were written', () => {
  const written = `提示詞：${cat}\n**不要出現**：文字、浮水印`, [block] = ui.markPrompts(ui.blocksOf('```\n' + written + '\n```')), [tag, children, about] = plain(ui.treeOf(block));
  assert.equal(tag, 'div'); assert.equal(about['data-raw'], written); assert.equal(about['data-avoid'], '文字、浮水印');
  assert.deepEqual(children.slice(1), [['pre', [cat]], ['div', [['b', ['不要出現']], ['p', ['文字、浮水印']]], {class: 'code-out'}], ['div', [], {class: 'code-go'}]]);
  const only = plain(ui.treeOf(ui.markPrompts(ui.blocksOf('```\n不要出現：文字\n```'))[0])); assert.equal(only[1].some(x => x[0] === 'pre'), false, 'there is nothing for the box');
  const grows = plain(ui.treeOf({...ui.blocksOf('```\n' + written, true)[0]}, true)); assert.deepEqual(grows[1][1], ['pre', [written]], 'while it is written nothing moves about');
  // Nothing of an answer is slow to read.
  for (const text of [' '.repeat(50000) + 'x', '*'.repeat(50000), '不要出現'.repeat(12000), '負面提示詞 '.repeat(9000), '「'.repeat(30000), (cat + '\n').repeat(3000), '提示詞'.repeat(15000), '不要出現：文字\n'.repeat(3000)]) {
    const begun = performance.now(); plain(ui.markPrompts(ui.blocksOf('```\n' + text + '\n```'))); ui.promptIn(ui.blocksOf(text)); assert.ok(performance.now() - begun < 900, `${text.slice(0, 8)} took ${performance.now() - begun}`);
  }
});

test('an answer without a block gives its one prompt and not the words around it', () => {
  assert.deepEqual(one(`可以這樣寫：\n\n${cat}\n\n這樣光線會比較柔和。`), [cat, [], false]);
  assert.deepEqual(one(`好的。\n\n**提示詞：**\n\n${cat}\n\n**負面提示詞：**\n\n文字、浮水印\n\n要再改請告訴我。`), [cat, AB, false]);
  assert.deepEqual(one(`我改了光線。\n\n提示詞：${cat}\n不要出現：文字、浮水印`), [cat, AB, false]);
  assert.deepEqual(one(`試試看：\n\n> ${cat}\n\n不要出現：文字、浮水印`), [cat, AB, false]);
  assert.deepEqual(one(`整理如下。\n\n- **提示詞**：${cat}\n- **負面提示詞**：文字、浮水印`), [cat, AB, false]);
  assert.deepEqual(one(cat), [cat, [], false], 'the answer is the prompt'); assert.deepEqual(one(`${cat}\n不要出現：文字、浮水印`), [cat, AB, false]);
  assert.deepEqual(one('光線可以更柔和。\n\n背景也可以簡單一點。'), ['', [], true], 'nobody knows, so it is all of it, and the button says so');
  assert.equal(one(`提示詞：${cat}\n\n或是\n\n提示詞：一片海`), null, 'with two of them there is no button'); assert.equal(one('```\nx\n```'), null, 'a block has its own');
});

test('a diagnosis reads the exclusions in the same way', () => {
  const cast = {1: {id: '1'.repeat(32), of: 'result'}}, next = answer => plain(ui.markPrompts(ui.markNext(ui.blocksOf(answer), {cast, now: '1'}, true))).find(b => b.kind === 'next');
  for (const answer of ['```\n底圖：版本 1\n拿掉招牌\n**負面提示詞**：文字、浮水印\n```', '```\n底圖：版本 1\n不要出現：\n- 文字\n- 浮水印\n\n拿掉招牌\n```', '```\n底圖：版本 1\n拿掉招牌\n```\n\n負面提示詞：\n```\n文字、浮水印\n```', '底圖：無\n```\n拿掉招牌\n```\n不要出現：文字、浮水印'])
    assert.deepEqual([next(answer).text, next(answer).avoid], ['拿掉招牌', AB], answer);
  assert.deepEqual(next('```\n底圖：版本 1\n不要出現：狗\n```').text, '不要出現：狗', 'the only line is the prompt');
});

test('the usual words stay in the field and are never there twice', () => {
  const usual = '文字，模糊';
  assert.equal(ui.leftOut(null, usual, ['招牌', '文字']), '文字，模糊，招牌'); assert.equal(ui.leftOut(null, usual, ['文字']), null, 'they are the usual ones');
  assert.equal(ui.leftOut('文字，模糊，貓', usual, ['招牌']), '文字，模糊，招牌', 'the ones of before make room'); assert.equal(ui.leftOut('文字，模糊，貓', usual, ['招牌', '貓'], true), '文字，模糊，貓，招牌', 'or stay');
  assert.equal(ui.leftOut('模糊、貓', usual, ['招牌']), '模糊，招牌', 'one that he took out stays out'); assert.equal(ui.leftOut('', usual, ['招牌']), '招牌');
  assert.deepEqual([[null], ['文字，模糊，招牌，狗'], ['貓'], ['']].map(([now]) => ui.addedOut(now, usual)), ['', '招牌、狗', '貓', '']);
});
