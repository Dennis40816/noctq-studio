'use strict';
// What a sentence itself says about the picture, such as its shape or how many, and what only looks like it. See board_ui/plan.js.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../board_ui/plan.js'), 'utf8').match(/BEGIN PURE\r?\n([\s\S]*?)\/\/ END PURE/)[1];
const {read, without, letters, changes, request, wishes} = new Function(source + 'return {read,without,letters,changes,request,wishes};')();
const NAMES = [...['水墨畫', '水彩', '油畫', '鉛筆素描', '童書繪本', '浮世繪', '黑白漫畫', '日系動畫', '紙雕', '像素畫', '復古海報', '底片攝影'].map(name => ({name, key: 's:' + name})), {name: '狐狸', key: 'm:狐狸', own: true}, {name: '夏日', key: 'm:夏日', own: true}];
const said = text => { const {pieces, ...rest} = read(text, NAMES); return rest; };

// The sentence, and what it says about the picture.
const HITS = [
  ['一隻狐狸，直式', {shape: '3:4'}], ['一隻狐狸，橫式', {shape: '16:9'}], ['直式，一隻狐狸', {shape: '3:4'}], ['一隻狐狸 直式', {shape: '3:4'}], ['一隻狐狸。直式構圖。', {shape: '3:4'}], ['一隻狐狸，直的構圖', {shape: '3:4'}],
  ['一隻狐狸，手機桌布', {shape: '9:16'}], ['一張手機桌布，雪山', {shape: '9:16', count: 1}], ['雪山，電腦桌布', {shape: '16:9'}], ['貓的臉，大頭貼', {shape: '1:1'}], ['貓的臉，頭像', {shape: '1:1'}], ['畫一張海報，夏天的海邊', {shape: '2:3', count: 1}],
  ['一隻狐狸，方形的圖', {shape: '1:1'}], ['一隻狐狸，畫成方形', {shape: '1:1'}], ['一隻狐狸，整張方形', {shape: '1:1'}], ['一隻狐狸，9:16', {shape: '9:16'}], ['一隻狐狸，比例 3:4', {shape: '3:4'}], ['一隻狐狸，1080×1920', {shape: '1080x1920'}], ['一隻狐狸，1080 x 1920 像素', {shape: '1080x1920'}], ['820*1200，一隻狐狸', {shape: '820x1200'}],
  ['一隻狐狸，給我四張圖', {count: 4}], ['一隻狐狸，畫四張', {count: 4}], ['一隻狐狸，來兩張', {count: 2}], ['一隻狐狸，要3張', {count: 3}], ['給我12張圖，一隻狐狸', {count: 12}], ['四張圖，一隻狐狸', {count: 4}],
  ['一隻狐狸，水彩', {style: 's:水彩'}], ['一隻狐狸，水彩畫風', {style: 's:水彩'}], ['一隻狐狸，用水彩', {style: 's:水彩'}], ['一隻狐狸，水墨風格', {style: 's:水墨畫'}], ['一隻狐狸，水墨畫', {style: 's:水墨畫'}], ['日系動畫風格，一隻狐狸', {style: 's:日系動畫'}], ['夏天的海，夏日畫風', {style: 'm:夏日'}], ['一隻狐狸，復古海報', {style: 's:復古海報'}],
  ['一隻狐狸，透明背景', {backdrop: 'none'}], ['一隻狐狸，背景透明', {backdrop: 'none'}], ['一隻狐狸，去背', {backdrop: 'none'}], ['藍色海浪，無縫圖樣', {backdrop: 'tile'}],
  ['畫四張直式的水彩，一隻狐狸', {count: 4, shape: '3:4', style: 's:水彩'}], ['一隻狐狸，直式、水彩', {shape: '3:4', style: 's:水彩'}], ['一隻狐狸，直式，橫式', {shape: '16:9'}], ['水彩', {style: 's:水彩'}], ['畫一張海報', {shape: '2:3', count: 1}],
];
// Words that look like a setting and are things in the picture.
const TRAPS = [
  '四張椅子', '桌邊有四張椅子', '一間教室，四張椅子', '牆上有海報', '牆上有時鐘，一張油畫', '一個玻璃杯，透明', '一個蛋糕，方形', '一個蛋糕，要方形', '一個蛋糕，做成方形', '一張方形的桌子', '紅格子桌布', '桌上有手機、桌布、花瓶', '一支水彩筆',
  '桌上有鉛筆、水彩、紙', '房間裡有床、書桌、海報', '牆上掛著三張水彩', '直式信封', '直的電線桿', '橫的木頭', '一條橫幅', '畫家在畫油畫', '一位畫水彩的老人', '一本童書繪本放在床上', '看浮世繪展覽的人', '一台底片相機', '透明的雨傘', '一件透明雨衣',
  '拿著四張票的男孩', '四張紙飛機', '兩張笑臉', '三張面具，掛在牆上', '兩張床', '一隻狐狸', '狐狸', '夏日', '夏日的海邊，狐狸', '方形眼鏡', '頭像雕塑', '一幅海報被風吹起', '他的背景是老師', '時鐘指著 3 點', '1080 個氣球', '門牌 1920', '比數 3 比 4', '海報設計師的工作室', '一張老照片', '一張床，一張桌子',
  '把帽子換成海報上的那頂', '桌布是紙雕花紋', '無縫的牛仔褲', '水墨山水屏風', '手機螢幕亮著', '孩子在畫四張卡片', '十張郵票', '像素風的耳環', '直式吸塵器', '橫式招牌的老店',
];
test('sure words are heard, wherever they stand', () => { for (const [text, wants] of HITS) assert.deepEqual(said(text), wants, text); });
test('things in the picture are no settings', () => { for (const text of TRAPS) { assert.deepEqual(said(text), {}, text); } assert.ok(HITS.length + TRAPS.length >= 80); });
test('the words for the model lose the settings, and never all of them', () => {
  const cut = text => without(text, read(text, NAMES).pieces);
  assert.equal(cut('一隻狐狸，直式，水彩'), '一隻狐狸'); assert.equal(cut('直式，一隻狐狸在雪地裡。'), '一隻狐狸在雪地裡。'); assert.equal(cut('一隻狐狸，直式，在雪地裡'), '一隻狐狸，在雪地裡'); assert.equal(cut('一隻狐狸。直式。'), '一隻狐狸。');
  assert.equal(cut('一隻狐狸，給我四張圖'), '一隻狐狸，給我四張圖', 'a number stays until somebody measured it'); assert.equal(cut('直式，水彩'), '直式，水彩', 'nothing else was said'); assert.equal(cut('一隻狐狸'), '一隻狐狸');
});
test('added words are no wish of the person', () => {
  const own = '一隻狐狸，直式', text = own + '，站在雪地裡，水彩，方形的圖'; assert.deepEqual(read(text, NAMES, own.length).pieces.map(p => p.text), ['直式']);
  assert.deepEqual(read(text, NAMES, 0).pieces, []);
});
test('what is written in the picture', () => { assert.deepEqual(letters('招牌寫著「晨光」，門上「歡迎光臨」'), ['晨光', '歡迎光臨']); assert.deepEqual(letters('沒有字'), []); });
test('what was changed by hand in written words goes to the ones who write the other pictures', () => {
  const from = '一碗拉麵', was = '一碗拉麵放在木桌上，旁邊有一雙筷子，光線從左邊照來，牆是白色的。';
  assert.equal(request(from, was, was), from, 'nothing was changed');
  assert.equal(request(from + '。', was, was + '窗外在下雪。'), '一碗拉麵。窗外在下雪。', 'only his own clause, and not what the model wrote before it');
  assert.equal(request('a red boat', 'a red boat on a lake.', 'a red boat on a lake, hard light from the left.'), 'a red boat. hard light from the left.');
  // Then his sentence may say something else, and nobody but the text knows what he wants.
  for (const [now, why] of [[was.replace('木桌', '石桌'), 'other words'], [was.replace('旁邊有一雙筷子，', ''), 'something was taken out'], [was.replace('拉麵', '炒飯'), 'his own sentence was changed']]) assert.equal(request(from, was, now), now, why);
  assert.equal(request(undefined, was, was), was, 'nobody knows what it was written from'); assert.equal(request('', '', was), was);
});
test('a point that belongs to a number or a name ends nothing', () => {
  const was = 'a house by the lake.', add = words => request('a house', was, was + ' ' + words + '.');
  for (const words of ['the sign says No. 7', 'the sign says No.  7', 'v1. 5 stands on it', 'a lens of 3.5 metres', 'a boat of Mr. Li', 'Mr. Li, No. 7 and Mt. Fuji', 'it is the end. Next comes a dog']) assert.equal(add(words), 'a house. ' + words + '.');
  assert.equal(request('一間木屋', '木屋在湖邊。', '木屋在湖邊。門牌寫著No. 7，門口站著Mr. Li。'), '一間木屋。門牌寫著No. 7，門口站著Mr. Li。');
  // Where nothing of that follows, a point still ends a clause, also at the very end.
  const put = text => [...changes('', text).put]; assert.deepEqual(put('It is the end. Next comes a dog.'), ['It is the end', 'Next comes a dog']); assert.deepEqual(put('a dog.'), ['a dog']); assert.deepEqual(put('the sign says No.'), ['the sign says No']);
  assert.deepEqual(put('No. 7, v1. 5, 3.5'), ['No. 7', 'v1. 5', '3.5']); assert.equal(changes('the sign says No. 7.', 'the sign says No. 8.').gone, true, 'another number is another clause');
  // The end of a line is no blank: what stands below it begins anew.
  assert.deepEqual(put('It rains.\n3 ducks swim.'), ['It rains', '3 ducks swim']); assert.equal(add('it rains.\n3 ducks swim'), 'a house. it rains, 3 ducks swim.');
  // For a look, also when he goes on from it.
  const look = '木板是細線。', more = look + '門牌寫著No. 7，門口站著Mr. Li。', mine = wishes('', look, more); assert.equal(mine, '門牌寫著No. 7，門口站著Mr. Li'); assert.equal(wishes(mine, more, more + '背景留白。'), mine + '，背景留白');
});
test('a change never stands beside the sentence that says the opposite', () => {
  for (const [from, was, now] of [
    ['一隻紅色的貓坐在椅子上', '畫面中央有一隻毛色偏紅的貓坐在木椅上，窗外是黃昏的街道。', '畫面中央有一隻毛色偏藍的貓坐在木椅上，窗外是黃昏的街道。'],
    ['白天的海邊有一個女孩', '沙灘上站著一位女孩，正午的陽光很強，影子很短。', '沙灘上站著一位女孩，深夜只有月光，影子很淡。'],
    ['a red cat on a chair', 'A ginger cat with red fur sits on a wooden chair, soft light.', 'A cat with blue fur sits on a wooden chair, soft light.'],
  ]) assert.equal(request(from, was, now), now);
});
test('what was changed by hand in the words of a look goes along, whatever else went', () => {
  const was = '貓的毛平塗成灰色，陶碗的邊緣是細線，牆角畫著蛛網。', blue = was.replace('灰色', '藍色');
  assert.equal(wishes('', was, was), ''); assert.equal(wishes(undefined, was, blue), '貓的毛平塗成藍色');
  assert.equal(wishes('', was, blue.replace('，牆角畫著蛛網', '')), '貓的毛平塗成藍色', 'a clause that was taken out takes no other change with it');
  // The words were written further after that, and changed again.
  const more = blue + '背景留白。'; assert.equal(wishes('貓的毛平塗成藍色', more, more), '貓的毛平塗成藍色');
  assert.equal(wishes('貓的毛平塗成藍色', more, more.replace('留白', '塗黑')), '貓的毛平塗成藍色，背景塗黑'); assert.equal(wishes('貓的毛平塗成藍色', more, more.replace('藍色', '綠色')), '貓的毛平塗成綠色', 'the older change is gone');
});
