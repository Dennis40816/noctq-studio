import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {HOME, shown, text, styles, p, tidy, make} from '../kit.mjs';

export default {
  // Files that somebody changed by hand, or that a disk damaged. The page starts, shows the others and names those.
  async broken() {
    const put = (name, content) => { fs.mkdirSync(path.join(styles, name), {recursive: true}); fs.writeFileSync(path.join(styles, name, '畫風.json'), typeof content === 'string' ? content : JSON.stringify(content)); };
    const names = `ownLooks.map(x=>x.name).join()`, note = text('#artBroken'), good = {name: '好的', text: '用水彩畫', soft: false, lora: null, loras: []};
    const open = async () => { await p.go(HOME); await p.click('#artMenu summary'); await p.until(`document.querySelector('#artMenu').open`); };
    put('好的', good); await open(); assert.deepEqual(await p.run(`[${names},document.querySelector('#artBroken').hidden]`), ['好的', true]);
    const bad = {'只有記號': {...good, text: '\ufeff'}, '斷掉': '{"name": "斷掉", ', '錯的種類': {...good, name: '錯的種類', loras: [{file: 5}]}, '數字': {...good, name: 5}, '無限': '{"name":"無限","text":"a","loras":[{"file":"a.safetensors","strength":1e999}]}'};
    for (const [name, content] of Object.entries(bad)) { // Each of them alone.
      put(name, content); await open(); assert.equal(await p.run(names), '好的', name); assert.ok((await p.run(note)).startsWith(`讀不出來的畫風：「${name}」。`), name);
      assert.ok(await p.run(`${shown('#artBroken')}&&!!document.querySelector('[value="m:好的"]')`)); fs.rmSync(path.join(styles, name), {recursive: true, maxRetries: 20}); // The workbench may be reading it.
    }
    for (const [name, content] of Object.entries(bad)) put(name, content);
    await open(); for (const name of Object.keys(bad)) assert.ok((await p.run(note)).includes(`「${name}」`), name); await tidy('styles that cannot be read');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'looks-broken.png'));
    // The others can be used, and a picture is drawn. A file that is repaired is back when the menu opens again.
    await p.run(`document.querySelector('[value="m:好的"]').click()`); await p.key('Escape', 27); await make('a red fox'); assert.equal(await p.run(`data.jobs[0].options.style.name`), '好的');
    put('斷掉', {...good, name: '斷掉', text: '修好了'}); await p.click('#artMenu summary'); await p.until(`${names}==='好的,斷掉'&&!${note}.includes('「斷掉」')&&${note}.includes('「數字」')`);
    // Should the page itself not be able to take one, that one alone is left out.
    assert.deepEqual(await p.run(`(()=>{const x=ownLooks[0];takeLooks({styles:[{...x,folder:'a',version:'1',text:'\\ufeff'},x],broken:['b']});return [${names},brokenLooks];})()`), ['好的', ['b', 'a']]);
    // A style without words from elsewhere is refused in words, before anything is written.
    assert.match(await p.run(`takeLook({name:'外來的',text:'\\ufeff',soft:false,lora:null,loras:[],pictures:[]}).catch(e=>e.message)`), /都必須填寫/); assert.equal(fs.readdirSync(styles).length, 6);
  },
};
