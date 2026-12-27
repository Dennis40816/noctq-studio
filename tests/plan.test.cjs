'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../board_ui/plan.js'), 'utf8').match(/BEGIN PURE\r?\n([\s\S]*?)\/\/ END PURE/)[1];
const {read, without, letters, promise} = new Function(source + 'return {read,without,letters,promise};')();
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
test('a text that is long enough gets no promise of more words', () => { assert.equal(promise(true, true), promise(true, false)); assert.match(promise(true, false), /照你寫的畫/); assert.match(promise(false, false), /補上細節/); assert.match(promise(false, true), /正在想/); });
test('added words are no wish of the person', () => {
  const own = '一隻狐狸，直式', text = own + '，站在雪地裡，水彩，方形的圖'; assert.deepEqual(read(text, NAMES, own.length).pieces.map(p => p.text), ['直式']);
  assert.deepEqual(read(text, NAMES, 0).pieces, []);
});
test('what is written in the picture', () => { assert.deepEqual(letters('招牌寫著「晨光」，門上「歡迎光臨」'), ['晨光', '歡迎光臨']); assert.deepEqual(letters('沒有字'), []); });
