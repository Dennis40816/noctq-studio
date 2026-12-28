// How a prompt is read out of an answer of the chat: the words of the picture, and what must not be seen in it. Run: node --test "tests/*.test.cjs"
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = ['diagnose.js', 'talk.js'].map(name => fs.readFileSync(path.join(__dirname, '../board_ui', name), 'utf8')).join('\n').replace(/\r\n/g, '\n');
const pure = [...source.matchAll(/^\/\/ BEGIN PURE\n([\s\S]*?)^\/\/ END PURE$/gm)].map(m => m[1]).join('\n') + '\n' + fs.readFileSync(path.join(__dirname, '../board_ui/howto.js'), 'utf8').replace(/\r\n/g, '\n').match(/^const addedOut=[\s\S]*?(?=^const noctqHow=)/m)[0];
const ui = vm.runInNewContext(pure + '\n;({promptParts, addedOut, NO_GUESTS, guestsFrom, onList, offList, guestsIn, withGuests, blocksOf, partsOfList, markPrompts, markNext, promptIn, treeOf})', {});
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
  const sum = plain(ui.treeOf(ui.markPrompts(ui.blocksOf('```\n=A1&B1\n```'))[0])); assert.equal(sum[1].some(x => x[2]?.class === 'code-go'), false, 'the formula of a table is no picture');
  const grows = plain(ui.treeOf({...ui.blocksOf('```\n' + written, true)[0]}, true)); assert.deepEqual(grows[1][1], ['pre', [written]], 'while it is written nothing moves about');
  // Nothing of an answer is slow to read.
  for (const text of [' '.repeat(50000) + 'x', '*'.repeat(50000), '不要出現'.repeat(12000), '負面提示詞 '.repeat(9000), '「'.repeat(30000), (cat + '\n').repeat(3000), '提示詞'.repeat(15000), '不要出現：文字\n'.repeat(3000), '，不要出現：狗。'.repeat(1500), '版本一：貓\n'.repeat(1500)]) {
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

test('what a list says beside the usual words is what the page names', () => {
  const usual = '文字，模糊'; assert.deepEqual([[null], ['文字，模糊，招牌，狗'], ['貓'], ['']].map(([now]) => ui.addedOut(now, usual)), ['', '招牌、狗', '貓', '']);
});

// Words to avoid that came with a prompt of the conversation. own: his list. They are read together, and his list never has them.
const usual = 'blurry, extra fingers, text', together = (own, came, as = '', less = []) => ui.withGuests(own, ui.guestsFrom({came, as, less}), '，');
test('the words that came with a sentence stand behind his own, and nothing is there twice', () => {
  assert.equal(together(usual, ['招牌', '狗']), usual + '，招牌，狗'); assert.equal(together('', ['招牌', '狗']), '招牌，狗'); assert.equal(together('貓，', ['招牌']), '貓，招牌');
  assert.equal(together(usual, []), usual, 'untouched, also its commas'); assert.equal(together(usual, ['Text', '招牌']), usual + '，招牌', 'a usual word needs no second one'); assert.equal(together('文字雲', ['文字']), '文字雲，文字', 'another word');
  assert.equal(together('文字（招牌、海報）', ['文字（招牌、海報）', '浮水印']), '文字（招牌、海報），浮水印', 'one thing with an explanation');
});

test('the field stays as he left it, and his own words are what is left without the others', () => {
  const came = ['招牌', '狗'], typed = {[usual + '，招牌，狗，貓']: usual + '，貓', [usual + '，貓，招牌，狗']: usual + '，貓', ['招牌、貓\n狗']: '貓', ['貓，招牌，狗']: '貓', ['招牌，狗']: '', [' 招牌 ，貓 , 狗 ; 鳥']: '貓 ; 鳥', ['招牌（紅色的），狗']: '招牌（紅色的）'};
  for (const [field, own] of Object.entries(typed)) {
    const left = ui.offList(field, came); assert.equal(left.replace(/[，、]$/, ''), own.replace(/[，、]$/, ''), field);
    assert.equal(ui.withGuests(left, ui.guestsFrom({came, as: field}), '，'), field, 'as he typed it');
  }
  // One that he took out stays out, and the others go on.
  assert.deepEqual(plain(ui.guestsIn(usual, {came, as: usual + '，狗'})), ['狗']); assert.equal(together(usual, came, usual + '，狗'), usual + '，狗');
  // The words went on to another kind, or he changed his list elsewhere: they stand behind that one.
  assert.equal(together('杯子', came, usual + '，招牌，狗'), '杯子，招牌，狗'); assert.equal(together(usual + '，貓', came, usual + '，招牌，狗'), usual + '，貓，招牌，狗');
  // A word that he has in his own list as well is his, and stays when the sentence goes.
  assert.deepEqual(plain(ui.guestsIn('狗', {came, as: '狗，招牌'})), ['招牌']); assert.equal(ui.offList('狗，招牌', ['招牌']), '狗');
  assert.equal(ui.offList('狗，貓，狗', ['狗']), '貓，狗', 'each of them once');
});

test('a diagnosis gives the whole list for one sentence, and what he wrote himself rests meanwhile', () => {
  assert.equal(together(usual + '，貓，書', ['招牌'], '', ['貓', '書']), usual + '，招牌'); assert.equal(together(usual + '，貓，書', ['招牌'], usual + '，招牌', ['貓', '書']), usual + '，招牌', 'and as it stands in the field');
  assert.equal(together('貓、書', [], '', ['貓', '書']), '', 'nothing is left out'); assert.equal(together('貓，書', ['書'], '', ['貓']), '書', 'one of his own that it names stays');
  assert.equal(together(usual + '，貓', ['招牌'], usual + '，樹，招牌', ['貓']), usual + '，招牌', 'his list was changed elsewhere, so what stood in the field is not used');
  assert.deepEqual(plain(ui.guestsFrom({less: ['貓', 7]})), {came: [], as: '', less: ['貓']});
});

test('nothing strange comes out of a stored draft or an old job', () => {
  for (const x of [undefined, null, 7, 'x', {}, {came: null}, {came: '文字'}, {came: []}, {came: ['', ' ', 7, null]}]) assert.equal(ui.guestsFrom(x), ui.NO_GUESTS, JSON.stringify(x));
  assert.deepEqual(plain(ui.guestsFrom({came: ['文字', 7, ''], as: 5, less: '貓'})), {came: ['文字'], as: '', less: []}); assert.equal(ui.withGuests('貓', ui.NO_GUESTS, '，'), '貓');
  for (const word of ['a+b', '(x', '[1]', '$&', '\\d', 'a.b', '?']) { assert.equal(together('貓', [word]), '貓，' + word, word); assert.equal(ui.offList('貓，' + word, [word]), '貓', word); }
  assert.equal(ui.offList('貓，axb', ['a.b']), '貓，axb', 'a sign in a word is only a sign');
});

test('a wish behind the list stays a wish, and a thing in the list stays a thing', () => {
  const behind = {'水彩風格。': '水彩風格。', '夜景。': '夜景。', '貓在左邊。': '貓在左邊。', '背景要保持乾淨。': '背景要保持乾淨。'};
  for (const [more, main] of Object.entries(behind)) assert.deepEqual(parts(`${cat}\n不要出現：文字、浮水印。${more}`), [`${cat}\n${main}`, AB], more);
  for (const more of ['，保持背景乾淨', '；整體保持安靜', '，背景要乾淨', '，風格：水彩']) assert.deepEqual(parts(`${cat}\n不要出現：文字、浮水印${more}`), [`${cat}\n${more.slice(1)}`, AB], more);
  assert.deepEqual(parts(`${cat}，不要出現：文字、浮水印。水彩風格。`), [`${cat}。水彩風格。`, AB], 'in one line');
  assert.deepEqual(parts('a cat\nNegative prompt: text, watermark. Watercolor style.'), ['a cat\nWatercolor style.', ['text', 'watermark']]);
  assert.deepEqual(parts('a cat. Avoid: text, watermark. The style is watercolor, soft and warm.'), ['a cat. The style is watercolor, soft and warm.', ['text', 'watermark']]);
  assert.deepEqual(parts(`${cat}\n負面提示詞：\n- 文字\n- 保持背景乾淨\n- 浮水印`), [`${cat}\n- 保持背景乾淨`, AB]);
  for (const things of [['主要人物', '重要文件', '必要標示', '需要的東西'], ['背景雜物', '畫面雜訊', '整張臉變形', '光線過曝'], ['欄杆', '可以辨讀的文字', '工作台'], ['讓人分心的雜物', '貓'], ['貓', '讓人分心的雜物'], ['文字（招牌、海報）', '浮水印'], ['「小心，有狗」的牌子', '貓']])
    assert.deepEqual(parts(`${cat}\n不要出現：${things.join('、')}`), [cat, things], things[0]);
  assert.deepEqual(parts('a cat\nNegative prompt: text (signs, posters), (blurry, logo:1.3), 3.5 mm film'), ['a cat', ['text (signs, posters)', 'blurry', 'logo', '3.5 mm film']]);
  assert.deepEqual(plain(ui.partsOfList('文字（招牌、海報）、浮水印')), ['文字（招牌、海報）', '浮水印'], 'nor is it torn on its way into the field');
});

test('exclusions in the middle of a block come out, and those on a sign stay', () => {
  for (const label of ['不要出現：', '負面提示詞：', '畫面中不要出現：', '請不要出現：', '不要有：', '不包含：', '不要出現｜', '不要出現＝', '不要出現 — ', '不要出現 - ']) assert.deepEqual(parts(`${cat}\n${label}文字、浮水印\n整張是水彩，背景乾淨`), [`${cat}\n整張是水彩，背景乾淨`, AB], label);
  for (const label of ['Do not include:', 'Things to avoid:', 'Avoid:']) assert.deepEqual(parts(`a cat\n${label} text, watermark\nsoft light`), ['a cat\nsoft light', ['text', 'watermark']], label);
  assert.deepEqual(parts(`${cat}。畫面中不要出現：文字、浮水印`), [`${cat}。`, AB]); assert.deepEqual(parts(`【提示詞】${cat}\n【不要出現】文字、浮水印`), [cat, AB]);
  for (const text of [`${cat}\n\n---\n\n不要出現：文字、浮水印`, `不要出現：文字、浮水印\n---\n${cat}`]) assert.deepEqual(parts(text), [cat, AB], 'the line between both goes');
  for (const text of ["A sign that says 'Warning! Avoid: dogs' above a door", '海報標題〈小心。不要出現：狗〉，紅色', '一間教室，黑板上用粉筆寫了三點\n1. 準時到校\n2. 避免：遲到、早退\n3. 保持安靜', '公告欄貼著校規，第一條是準時，第二條，禁止出現：手機、零食', 'A vintage warning poster.\nThe title is\nAVOID: DANGER\nin red letters', '一張海報，標題是\n不要出現：狗\n紅色大字', '不要有人的街道，清晨', '請不要出現在門口的牌子旁邊']) assert.deepEqual(parts(text), [text], text);
  assert.deepEqual(parts("The cat's bed and the dogs' bowls. Avoid: text, the owner's hands"), ["The cat's bed and the dogs' bowls.", ['text', "the owner's hands"]], 'an apostrophe is no quotation mark');
  assert.deepEqual(parts('窗邊的貓，背景沒有文字\n不要出現：人'), ['窗邊的貓，背景沒有文字', ['人']]);
});

test('below a block the same words count as in it, and what explains them does not', () => {
  const first = '```\n' + cat + '\n```', long = '任何可以辨識出來的品牌標誌與商標圖案與看起來像是浮水印的半透明圖樣或簽名或其他任何的字樣';
  for (const [words, out] of [['欄杆、可以辨讀的文字', ['欄杆', '可以辨讀的文字']], ['工作台、工具', ['工作台', '工具']], [`文字、${long}`, ['文字', long]], ['文字、浮水印。這樣畫面會比較乾淨，也比較好看。', AB], ['文字、浮水印\n這樣畫面會比較乾淨。', AB], ['文字、浮水印，這樣比較乾淨', AB]])
    for (const label of ['不要出現：', '**不要出現：** ', '> 不要出現：', '- **不要出現**：', '**不要出現：**\n']) if (!(/^[>-]/.test(label) && words.includes('\n'))) assert.deepEqual(codes(`${first}\n\n${label}${words}`), [[cat, out, '下面']], label + words);
  assert.deepEqual(codes(`${first}\n\n**不要出現：**\n\n欄杆、可以辨讀的文字`), [[cat, ['欄杆', '可以辨讀的文字'], '下面']]);
  for (const talk of ['負面提示詞：這一欄可以不寫。', '### 負面提示詞\n\n負面提示詞用來告訴模型不要畫什麼，例如模糊、多餘的手。', '我也想了負面提示詞：看工具有沒有這個欄位。', '說明：為了不要出現人，我寫了空無一人。', '不要出現：無']) assert.deepEqual(codes(`${first}\n\n${talk}`), [[cat, [], '']], talk);
  const field = '```\n文字、浮水印\n```'; for (const between of ['並在「不要出現」填入：', '不要出現的部分：', '不要出現欄位：', '### 建議加入的負面提示詞']) assert.deepEqual(codes(`${first}\n\n${between}\n${field}`), [[cat, AB, '下面'], ['', AB, '']], between);
  assert.deepEqual(codes('把「不要出現」那行拿掉，改成：\n' + first), [[cat, [], '']]);
});

test('one list for several versions reaches all of them, and each keeps its own', () => {
  const block = text => '```\n' + text + '\n```', sea = '一片海', two = `**版本一**\n${block(cat)}\n\n**版本二**\n${block(sea)}\n\n`, both = near => [[cat, AB, near], [sea, AB, near]];
  for (const line of ['**不要出現（兩個版本共用）：** 文字、浮水印', '兩個版本都不要出現：文字、浮水印', '以上版本都不要出現：文字、浮水印', '共用的負面提示詞：文字、浮水印', '負面提示詞：文字、浮水印']) assert.deepEqual(codes(two + line), both('下面'), line);
  assert.deepEqual(codes(`${two}負面提示詞：\n${block('文字、浮水印')}`), [...both('下面'), ['', AB, '']], 'in a block of its own'); assert.deepEqual(codes(`負面提示詞（共用）：文字、浮水印\n\n${block(cat)}\n\n${block(sea)}`), both('上面'), 'above them');
  assert.deepEqual(codes(`${block(cat)}\n不要出現：船\n\n${block(sea)}`), [[cat, ['船'], '下面'], [sea, [], '']], 'between them it is of the first'); assert.deepEqual(codes(`${block(cat)}\n不要出現：船\n\n${block(sea)}\n不要出現：人`), [[cat, ['船'], '下面'], [sea, ['人'], '下面']]);
  assert.deepEqual(codes(`不要出現：船\n${block(cat)}\n\n不要出現：人\n${block(sea)}`), [[cat, ['船'], '上面'], [sea, ['人'], '上面']], 'each above its own');
  assert.deepEqual(codes(`${block(cat + '\n不要出現：船')}\n${block(sea)}\n\n兩個版本都不要出現：文字`), [[cat, ['船', '文字'], '下面'], [sea, ['文字'], '下面']]); assert.deepEqual(codes(`${block(cat + '\n不要出現：船')}\n${block(sea)}\n\n不要出現：文字`), [[cat, ['船'], ''], [sea, ['文字'], '下面']]);
  // Two versions in one block are two proposals.
  for (const text of [`版本一：${cat}\n不要出現：船\n\n版本二：${sea}\n不要出現：貓`, `【版本一】\n${cat}\n不要出現：船\n\n【版本二】\n${sea}\n不要出現：貓`]) assert.deepEqual(codes(block(text)), [[cat, ['船'], ''], [sea, ['貓'], '']]);
  assert.deepEqual(codes(block(`版本一：${cat}\n\n版本二：${sea}\n\n不要出現：文字、浮水印`)), [...both('下面'), ['', AB, '']]); assert.deepEqual(plain(ui.markPrompts(ui.blocksOf(block(`版本一：${cat}\n版本二：${sea}`)))).map(b => b.title), ['版本一', '版本二']);
  assert.deepEqual(codes(block('四格漫畫\n第一格：貓\n第二格：狗\n不要出現：文字')), [['四格漫畫\n第一格：貓\n第二格：狗', ['文字'], '']], 'one picture with parts stays one');
});

test('an answer without a block: never two versions in one, never half a prompt, and no sentence of the talk', () => {
  assert.equal(one(`**版本一：遠景**\n\n${cat}\n\n不要出現：船\n\n---\n\n**版本二：近景**\n\n一片海\n\n不要出現：船`), null); assert.equal(one(`版本一：${cat}\n版本二：一片海`), null); assert.equal(one(`### 選項一\n\n> **Prompt:**\n> a cat\n\n### 選項二\n\n> **Prompt:**\n> a dog`), null);
  for (const lead of ['提示詞：', '可以這樣寫：\n\n']) assert.deepEqual(one(`${lead}${cat}\n\n背景是老街，傍晚的光。\n\n不要出現：文字、浮水印`), [`${cat}\n\n背景是老街，傍晚的光。`, AB, false], lead);
  assert.deepEqual(one(`提示詞：${cat}\n\n我加了一點光。\n\n不要出現：文字、浮水印`), [cat, AB, false], 'what speaks to the person is no part of it');
  for (const talk of ['強度先用 0.7。\n\n> 💡 總結：先設 0.7，看結果再微調。', '種子一樣，圖就一樣。\n\n> 提示詞是「指令」，不是「模具」。']) assert.deepEqual(one(talk), ['', [], true], talk);
  assert.deepEqual(one(`好的\n\n> ${cat}\n\n不要出現：文字、浮水印`), [cat, AB, false]); assert.deepEqual(one(`> ${cat}`), [cat, [], false]);
});

test('all scripts of the page fit into one scope, and what board.js needs while it starts is read before it', () => {
  const folder = path.join(__dirname, '../board_ui'), names = [...fs.readFileSync(path.join(folder, 'index.html'), 'utf8').matchAll(/<script[^>]*\/static\/([\w.]+\.js)/g)].map(m => m[1]), read = name => fs.readFileSync(path.join(folder, name), 'utf8');
  assert.ok(names.length > 20); assert.doesNotThrow(() => new vm.Script(names.map(read).join('\n;')), 'a name that is there twice stops the whole script');
  const at = names.findIndex(name => /^const addedOut=/m.test(read(name))); assert.ok(at >= 0 && at < names.indexOf('board.js'));
});
