import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, tidy, phones, weights} from '../kit.mjs';

export default {
  // A style from the disks of the workbench, by tapping through its folders, and one from this device, which takes a while.
  async import() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `import-${name}.png`)); } };
    const main = path.join(folder, 'main'), downloads = path.join(main, 'Downloads'), kept = path.join(downloads, '畫風備份'), loras = path.join(main, 'comfy', 'output', 'loras'), zip = path.join(kept, '夜雨.zip');
    const lora = (words, size = 0) => { const head = Buffer.from(JSON.stringify({__metadata__: words})), length = Buffer.alloc(8); length.writeUInt32LE(head.length); return Buffer.concat([length, head, Buffer.alloc(size, 7)]); };
    const is = `document.querySelector('#importDialog').open`, busy = `document.querySelector('#importDialog').hasAttribute('data-busy')`, rows = `[...document.querySelectorAll('#importList span')].map(x=>x.firstChild.data)`, said = text('#importNote'), at = text('#importAt'), styled = text('#recipeNote');
    const tap = name => p.run(`[...document.querySelectorAll('#importList button')].findIndex(b=>b.querySelector('span').firstChild.data===${JSON.stringify(name)})+1`).then(n => p.click(`#importList li:nth-child(${n}) button`)), there = place => p.until(`${at}===${JSON.stringify(place)}`, 'the folder ' + place), refused = what => assert.match(p.problems.splice(0).join(), new RegExp(`^[^,]*400[^,]*${what}[^,]*$`), 'and the browser logs nothing else');
    for (const place of [loras, kept, path.join(downloads, '.cache')]) fs.mkdirSync(place, {recursive: true});
    fs.writeFileSync(path.join(loras, '夜雨.safetensors'), lora({}, 2e6));
    fs.writeFileSync(zip, Buffer.from(await p.run(`fetch('/api/style-pack',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({name:'夜雨',text:'NQY，夜雨',lora:'夜雨.safetensors',loras:[{file:'夜雨.safetensors'}]})}).then(r=>r.json()).then(x=>fetch(x.url)).then(r=>r.blob()).then(b=>new Promise(f=>{const r=new FileReader();r.onload=()=>f(r.result.split(',')[1]);r.readAsDataURL(b);}))`), 'base64'));
    fs.unlinkSync(path.join(loras, '夜雨.safetensors')); const long = '一個名字很長的畫風，手機上要換行才看得完_final_v2(1).zip';
    for (const [name, data, day] of [[long, 'PK', 1], ['色鉛筆.safetensors', lora({noctq_name: '色鉛筆', noctq_look: 'NQP，色鉛筆'}, 6e6), 3], ['notes.txt', 'x', 4], ['沒有說法.safetensors', lora({}), 2]]) { fs.writeFileSync(path.join(downloads, name), data); fs.utimesSync(path.join(downloads, name), day * 86400, day * 86400); }
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await p.click('#styleImport'); await there(downloads);
    assert.deepEqual(await p.run(rows), ['色鉛筆.safetensors', '沒有說法.safetensors', long, '畫風備份', '.cache'], 'the newest first, then the folders, and only what can be picked');
    assert.match(await p.run(text('#importList small')), /^6 MB · 1970\/1\/4 /); await tidy('import'); await weights('import'); await look('list'); await phones('import');
    // Every way in it can be hit with a finger and read.
    for (const [w, h] of [[390, 844], [360, 640], [844, 390]]) {
      await p.phone(w, h); await sleep(100); await tidy(`import at ${w}`);
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#importDialog :is(button:not(.tip),input:not([type=file]),p,small,label)')].filter(e=>e.checkVisibility()&&e.textContent+e.placeholder!=='').flatMap(e=>{const r=e.getBoundingClientRect(),size=parseFloat(getComputedStyle(e).fontSize);return [...(e.matches('button,input')&&Math.min(r.width,r.height)<40?[e.id+e.textContent+' is '+[r.width,r.height]]:[]),...(size<(e.matches('input')?16:14)?[e.id+e.textContent+' has letters of '+size]:[])];})`), [], `import at ${w}`);
      assert.ok(await p.run(`document.querySelector('#importList').clientHeight`) >= 130, 'some of the list is in view');
    }
    await p.phone(390, 844); await tap('畫風備份'); await there(kept); await look('folder-phone'); assert.deepEqual(await p.run(rows), ['夜雨.zip']);
    // While it is read from the disk the window says so, and nothing in it starts a second time.
    await p.run(`(()=>{const real=window.fetch;window.reads=0;window.fetch=async(u,...r)=>{if(u==='/api/style-file'){reads++;await new Promise(f=>window.go=f);}return real(u,...r);};})()`);
    await tap('夜雨.zip'); await p.until(`${busy}&&!!window.go`); assert.equal(await p.run(text('#importDoing')), '正在從電腦讀「夜雨.zip」。雲端硬碟的檔案要等它下載。'); assert.deepEqual(await p.run(`['.import-ask','.import-look','#importStop'].map(x=>document.querySelector(x).checkVisibility())`), [false, false, false]);
    await tidy('import from the disk'); await look('reading-phone'); await phones('import reading'); await p.click('#importClose'); await p.click('#styleImport'); assert.deepEqual(await p.run(`[${busy},${shown('#importDoing')},reads]`), [true, true, 1], 'the same work is there again');
    await p.run('go()'); await p.until(`!${is}&&/^已匯入「夜雨」/.test(${styled})`, 'the style is open'); assert.deepEqual(await p.run(`(x=>[x.text,x.lora,document.querySelector('#recipeName').value])(ownNamed('夜雨'))`), ['NQY，夜雨', '夜雨.safetensors', '夜雨']); assert.ok(fs.existsSync(path.join(loras, '夜雨.safetensors')));
    await p.run(`(()=>{const real=window.fetch;window.fetch=(u,...r)=>{const a=real(u,...r);if(u==='/api/style-file')setTimeout(()=>window.go(),20);return a;};})()`); // From here on nothing waits.
    // It opens where it was, and leads up to the computer itself.
    await p.touch(false); await p.size(1366, 768); await p.click('#styleImport'); await there(kept); await p.click('#importUp'); await there(downloads); await p.click('#importTop'); await there('這台電腦'); assert.deepEqual(await p.run(`[${rows},document.querySelector('#importUp').disabled]`), [['下載'], true]); await tidy('import from the computer'); await look('computer'); await tap('下載'); await there(downloads);
    const open = async given => { await p.type('#importPath', given); await p.click('#importForm [type=submit]'); };
    await open(path.join(kept, '沒有.zip')); await p.until(`/^找不到這個檔案或資料夾/.test(${said})`); refused('style-folder'); assert.equal(await p.run(at), downloads, 'the list stays');
    await tap(long); await p.until(`/不完整/.test(${said})&&!${busy}`, 'no zip at all'); refused('style-file'); await tidy('import refused'); await look('refused');
    await open(kept); await there(kept); await open(`"${path.join(downloads, '色鉛筆.safetensors')}"`); await p.until(`!${is}&&/^已匯入「色鉛筆」/.test(${styled})`, 'a path to a file brings it in');
    // The folder of the last time is gone.
    fs.renameSync(kept, kept + '-2'); await p.click('#styleImport'); await p.until(`/^上次的資料夾現在讀不到/.test(${said})`); refused('style-folder'); assert.equal(await p.run(at), downloads); fs.renameSync(kept + '-2', kept);
    // From this device, over a slow line. It can be taken back, and goes on when the window is closed.
    const slow = on => p.send('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: on ? 1.5e6 : -1}), part = text('#importPart'), some = `(n=>n>0&&n<100)(parseInt(${part}))`;
    await p.send('Network.enable'); await slow(true); const own = path.join(folder, '我的.safetensors'); fs.writeFileSync(own, lora({noctq_name: '我的', noctq_look: 'NQM，水彩'}, 12e6));
    await p.file('#importFile', [own]); await p.until(some, 'how much has arrived'); assert.match(await p.run(part), /^\d+%，\d+ (KB|MB)／12 MB$/); await tidy('an upload'); await p.phone(390, 844); await look('upload-phone'); await phones('import upload'); await p.touch(false); await p.size(1366, 768);
    await p.click('#importStop'); await p.until(`${said}==='已取消，沒有匯入。'&&${shown('#importPick')}`); await sleep(300); assert.equal(fs.existsSync(path.join(loras, '我的.safetensors')), false);
    await p.file('#importFile', [own]); await p.until(some); await p.click('#importClose'); await p.click('#styleClose'); await slow(false);
    await p.until(`!!ownNamed('我的')&&/^已匯入「我的」/.test(${text('#toastText')})`, 'it is kept, although nobody waits');
    // The training has the same window, and a path to a zip is a style there where a LoRA was asked for.
    await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(shown('#trainImport')); await p.click('#trainImport'); await there(downloads); await tidy('import for a training'); await look('training'); await tap('畫風備份'); await there(kept); await tap('夜雨.zip');
    await p.until(`!document.querySelector('#trainDialog').open&&artNow()?.name==='夜雨'&&artNow().lora==='夜雨.safetensors'`, 'a style without a training is chosen'); assert.equal(await p.run(`ownLooks.filter(x=>x.name.startsWith('夜雨')).length`), 1);
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await p.pick('#styleChoice', 'new'); await p.run(`document.querySelector('#recipeEdit').open=true`); await p.pick('#recipeLora', '+'); await p.type('#recipePath', zip); await p.click('#recipeFetch'); await p.until(`/^已匯入「夜雨」/.test(${styled})&&document.querySelector('#recipeName').value==='夜雨'`);
    // From the list of styles it takes one press, and the style is chosen at once.
    await p.run(`[...document.querySelectorAll('dialog[open]')].reverse().forEach(d=>d.close())`); await p.phone(390, 844); await sleep(150);
    await p.click('#artMenu summary'); await tidy('styles on a phone'); await phones('styles'); await p.phone(390, 844); await p.run(`document.querySelector('#artMenu').open=true`);
    await p.click('#artImport'); await p.until(is); await p.run(`document.querySelector('#importPath').value=${JSON.stringify(zip)}`); await p.click('#importForm [type=submit]');
    await p.until(`!${is}&&/^m:夜雨/.test(art.key)&&!artMenu.open`, 'brought in and chosen');
  },
};
