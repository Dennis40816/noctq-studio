import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {launch, sleep} from '../driver.mjs';
import {folder, way, HOME, text, styles, disk, p, tidy} from '../kit.mjs';

export default {
  // What a browser kept before the looks had folders goes there once, and nothing on the way may get lost.
  async moved() {
    const url = HOME, OLD = 'noctq.styleTemplates.v1', NOTE = 'noctq.styleTemplates.moved', PINS = 'noctq-style-pins-v154';
    const small = fs.readFileSync(path.join(folder, 'small.png')).toString('base64'), base = fs.readFileSync(path.join(folder, 'base.png')).toString('base64');
    // Written the way the page before wrote it, on a page that has nothing to move yet.
    const keep = (q, list, pictures, more = '') => q.run(`(async()=>{localStorage.setItem('${OLD}',${JSON.stringify(JSON.stringify(list))});
      for(const [key,files] of ${JSON.stringify(Object.entries(pictures))})await lookPictures.put(key,files.map(x=>new File([Uint8Array.from(atob(x),c=>c.charCodeAt(0))],'a.png',{type:'image/png'})));${more}})()`);
    const held = (q, keys) => q.run(`Promise.all(${JSON.stringify(keys)}.map(async k=>Promise.all((await lookPictures.read(k)).map(bytes)))).then(x=>JSON.stringify([localStorage.getItem('${OLD}'),x]))`);
    const go = async q => { await q.go(url); await q.run('looksReady'); }, toast = text('#toastText');
    const spoil = async (q, code) => (await q.send('Page.addScriptToEvaluateOnNewDocument', {source: code})).identifier, mend = (q, identifier) => q.send('Page.removeScriptToEvaluateOnNewDocument', {identifier});
    const whole = () => Object.fromEntries(fs.readdirSync(styles, {recursive: true, withFileTypes: true}).filter(f => f.isFile()).map(f => path.join(f.parentPath, f.name)).sort().map(f => [path.relative(styles, f), fs.readFileSync(f).toString('base64')]));
    const names = q => q.run(`ownLooks.map(x=>x.name)`), says = f => (({name, text, soft, lora, loras}) => ({name, text, soft, lora, loras}))(disk()[f][0]);
    const shot = (f, n) => fs.readFileSync(path.join(styles, f, '畫風圖', n)).toString('base64');
    const mine = [{name: '水彩', text: '透明的水彩\n', soft: true}, {name: '日/夜: 誰?', text: '[主題] 夜景'},
      {name: '結尾.', text: '墨線', loras: [{file: 'mine-600.safetensors', strength: .8, text: 'NQ', soft: true, source: 'E:\\雲端\\a.safetensors'}, {file: 'b.safetensors', strength: 1}], lora: 'mine-600.safetensors'},
      {name: '舊的', text: '油彩', lora: 'old.safetensors', strength: .5, source: 'D:\\old.safetensors'}];
    const shots = {'m:水彩': [small, base], 'c:m:水彩': [small], 'm:日/夜: 誰?': [base], 'c:m:舊的': [base]}, keys = Object.keys(shots);
    await keep(p, mine, shots, `art={key:'m:水彩',values:{}};save();`);
    const before = await held(p, keys);
    // 1. The disk refuses one of them, and the storage of the browser fails for the pictures of another. Both wait, the others go.
    let bad = await spoil(p, `(()=>{const real=window.fetch,get=IDBObjectStore.prototype.get;
      window.fetch=(u,o)=>u==='/api/styles/add'&&JSON.parse(o.body).name==='水彩'?Promise.resolve(new Response('{"error":"畫風的資料夾沒有變更：No space left on device"}',{status:500})):real(u,o);
      IDBObjectStore.prototype.get=function(k){if(k==='c:m:舊的')throw new DOMException('broken');return get.call(this,k);};})()`);
    await go(p);
    assert.match(await p.run(toast), /「水彩」、「舊的」還沒有搬到.+還在這個瀏覽器裡/); assert.deepEqual(await names(p), ['日/夜: 誰?', '結尾.']);
    await mend(p, bad);
    // 2. Cut off: the folder is written, but the page ends before it hears of that.
    bad = await spoil(p, `(()=>{const real=window.fetch;window.fetch=(u,o)=>u==='/api/styles/add'?real(u,o).then(()=>new Promise(()=>{})):real(u,o);})()`);
    await p.go(url); for (let i = 0; i < 200 && !disk()['水彩']; i++) await sleep(50);
    assert.deepEqual(Object.keys(disk()).sort(), ['日夜 誰', '水彩', '結尾'].sort()); await mend(p, bad);
    await go(p);
    assert.deepEqual(await names(p), ['日/夜: 誰?', '結尾.', '水彩', '舊的'], 'the rest goes on, and nothing came twice');
    assert.deepEqual(['水彩', '日夜 誰', '結尾', '舊的'].map(says), [{name: '水彩', text: '透明的水彩\n', soft: true, lora: null, loras: []}, {name: '日/夜: 誰?', text: '[主題] 夜景', soft: false, lora: null, loras: []},
      {name: '結尾.', text: '墨線', soft: false, lora: 'mine-600.safetensors', loras: [{file: 'mine-600.safetensors', strength: .8, text: 'NQ', soft: true, source: 'E:\\雲端\\a.safetensors'}, {file: 'b.safetensors', strength: 1, text: '', soft: false}]},
      {name: '舊的', text: '油彩', soft: false, lora: 'old.safetensors', loras: [{file: 'old.safetensors', strength: .5, text: '', soft: false, source: 'D:\\old.safetensors'}]}]);
    assert.deepEqual([shot('水彩', '預覽.png'), shot('水彩', '參考圖-1.png'), shot('水彩', '參考圖-2.png'), shot('日夜 誰', '參考圖-1.png'), shot('舊的', '預覽.png')].map(x => [small, base].indexOf(x)), [0, 0, 1, 1, 1], 'the pictures byte for byte');
    assert.equal(Object.values(disk()).flatMap(x => x[1]).length, 5);
    assert.deepEqual(await p.run(`[${text('#artLabel')},artPictures().length]`), ['水彩', 2], 'the draft still means it');
    assert.equal(await held(p, keys), before, 'the browser keeps what it had');
    // 3. Done twice, also after the note about it was lost.
    const after = whole(); await go(p); assert.deepEqual(whole(), after);
    await p.run(`localStorage.removeItem('${NOTE}')`); await go(p); assert.deepEqual(whole(), after, 'the same is there already');
    // 4. What the person deletes stays away.
    await p.run(`deleteLook(ownNamed('水彩'))`); await go(p); assert.deepEqual(await names(p), ['日/夜: 誰?', '結尾.', '舊的']);
    // 5. A page from before that was still open changes one: it comes beside the other.
    await keep(p, [...mine.map(x => x.name === '舊的' ? {...x, text: '厚的油彩'} : x), {name: '\u001c記號', text: '\u0085'}], {}); await go(p);
    assert.deepEqual(await names(p), ['日/夜: 誰?', '結尾.', '舊的', '舊的-2', '\u001c記號'], 'also one whose words are only a sign that nobody sees'); assert.equal(says('記號').text, '\u0085'); assert.deepEqual([says('舊的').text, says('舊的-2').text, shot('舊的-2', '預覽.png') === base], ['油彩', '厚的油彩', true]);
    // 6. Another browser with two tabs at once. One look is the same, one has the name of another, and several wait. A picture that nobody can read stays behind, its look does not.
    const other = await launch(folder, 2, way?.flags);
    try {
      const q = await other.page(1366, 768), more = [1, 2, 3].map(n => ({name: '同時 ' + n, text: 'text ' + n}));
      await q.go(url); const r = await other.page(1366, 768);
      await keep(q, [mine[2], {name: '舊的', text: '另一種油彩'}, {name: '舊的-3', text: '第三種'}, ...more], {'m:舊的': [small], 'm:同時 1': [base, small]}, `art={key:'m:舊的',values:{}};save();localStorage.setItem('${PINS}','["舊的","同時 2"]');`);
      const lost = `(()=>{const real=FileReader.prototype.readAsDataURL;FileReader.prototype.readAsDataURL=function(f){f.size===${Buffer.from(base, 'base64').length}?this.onerror(new Event('error')):real.call(this,f);};})()`;
      await spoil(q, lost); await spoil(r, lost);
      await Promise.all([q, r].map(x => x.send('Page.navigate', {url})));
      for (const one of [q, r]) { await one.send('Page.bringToFront'); await one.until('!!studio&&lastBoardRead>0', 'the tab in front is ready'); await one.run('looksReady'); } // The one behind does not ask for the jobs.
      const all = ['日/夜: 誰?', '結尾.', '舊的', '舊的-2', '\u001c記號', '舊的-4', '舊的-3', '同時 1', '同時 2', '同時 3'];
      for (const one of [q, r]) {
        assert.deepEqual(await names(one), all, 'every look once, and none got a name that another one had here');
        await one.until(`${text('#artLabel')}==='舊的-4'&&artNow().text==='另一種油彩'&&artPictures().length===1`, 'the draft means the look of this browser');
      }
      assert.deepEqual([await q.run(`localStorage.getItem('${PINS}')`), says('舊的').text, says('同時 1').text, disk()['同時 1'][1]], ['["舊的-4","同時 2"]', '油彩', 'text 1', ['參考圖-1.png']]);
      assert.equal((await Promise.all([q, r].map(x => x.run(toast)))).filter(x => /「同時 1」有圖片讀不出來/.test(x)).length, 1, 'the tab that moved it says so');
      assert.deepEqual([...q.problems, ...r.problems], []);
    } finally { await other.close(); }
    await p.click('#artMenu summary'); await p.until(`ownLooks.length===10&&document.querySelectorAll('#artOwn .look').length===12`, 'the menu asks for what another browser brought');
    await tidy('the menu with looks that came over'); await p.until(`[...document.querySelectorAll('#artOwn .look img')].filter(i=>i.naturalWidth>0).length>=5`, 'with their pictures');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'looks-menu.png'));
  },
};
