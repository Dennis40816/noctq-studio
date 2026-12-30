// {"away": false, "phone": true, "settings": {"tailscale": {}, "ollama": true, "helper_clip": ""}, "proxy": true}
import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HERE, text, p, pair, drafts} from '../kit.mjs';

export default {
  // What a browser kept for itself before the devices shared it: its sentence and its conversations go to the computer once, and the browser keeps them as they were.
  async carry() {
    const {q, same, look} = await pair('carry'), rows = `document.querySelectorAll('.talk-row').length`, turns = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.asked').textContent+'>'+t.querySelector('.answer').textContent)`;
    const stored = `new Promise(f=>{indexedDB.open('noctq.talk',1).onsuccess=e=>{const db=e.target.result;db.transaction('talks').objectStore('talks').getAll().onsuccess=e=>{db.close();f(e.target.result.filter(t=>t.id.startsWith('old')).map(t=>[t.id,t.changed,t.turns.length,t.turns.every(x=>x.pictures.every(b=>b instanceof Blob))]));};};})`;
    // A page of the same address that is not the workbench, so that nothing writes meanwhile.
    await p.send('Page.navigate', {url: HERE + 'api/options'}); await p.until(`location.pathname==='/api/options'&&document.readyState==='complete'`); await p.run(`(async()=>{
      localStorage.clear();sessionStorage.clear();localStorage.setItem('noctq-draft-v2',JSON.stringify({prompt:'an old sentence',preset:'quality',aspect:'1:1',images:0}));
      const c=Object.assign(document.createElement('canvas'),{width:300,height:200});c.getContext('2d').fillRect(0,0,99,99);const blob=await new Promise(f=>c.toBlob(f,'image/png'));
      const db=await new Promise((f,no)=>{const r=indexedDB.open('noctq.talk',1);r.onupgradeneeded=()=>r.result.createObjectStore('talks',{keyPath:'id'});r.onsuccess=()=>f(r.result);r.onerror=no;}),t=db.transaction('talks','readwrite');t.objectStore('talks').clear();
      for(let n=1;n<=3;n++)t.objectStore('talks').put({id:'old'+n+'-'.padEnd(20,'x'),changed:Date.UTC(2026,10,n),turns:[{id:crypto.randomUUID(),question:'舊問題 '+n,pictures:n===2?[blob]:[],model:'helper:test',think:'',answer:'舊回答 '+n,end:'done'},{id:crypto.randomUUID(),question:'再問 '+n,pictures:[],model:'helper:test',think:'',answer:'再答 '+n,end:'done'}]});
      await new Promise(f=>{t.oncomplete=f;});db.close();})()`);
    const before = await p.run(stored); assert.equal(before.length, 3); await p.go(HERE); await p.until(`prompt.value==='an old sentence'`); await same(q, 'an old sentence', 'the sentence is on the phone');
    await q.click('#talkOpen'); await q.until(`${rows}===3`, 'and all conversations'); assert.deepEqual(await q.run(`[...document.querySelectorAll('.talk-past span')].map(x=>x.textContent)`), ['舊問題 3', '舊問題 2', '舊問題 1'], 'in their order'); assert.match(await q.run(text('.talk-row small')), /^11\/3/, 'with their own time'); await look('moved');
    await q.click('.talk-row:nth-of-type(2) .talk-past'); await q.until(`JSON.stringify(${turns})===${JSON.stringify(JSON.stringify(['舊問題 2>舊回答 2', '再問 2>再答 2']))}`, 'a whole one'); await q.until(`document.querySelector('.asked-pictures img')?.naturalWidth===300`, 'with its picture');
    // Loaded again there is nothing left to do, and nothing twice. For a program of before everything still lies as it did.
    await p.go(HERE); await p.until(`prompt.value==='an old sentence'`); await sleep(1500); const all = await (await fetch(HERE + 'api/shared')).json(); assert.deepEqual([all.drafts.length, all.talks.length], [1, 3]); assert.deepEqual(await p.run(stored), before);
    // A sentence that was changed in a program of before is the newer one. It does not come back as a second one.
    await p.send('Page.navigate', {url: HERE + 'api/options'}); await p.until(`location.pathname==='/api/options'&&document.readyState==='complete'`); await p.run(`(()=>{const {writer,...old}=JSON.parse(localStorage.getItem('noctq-draft-v2'));localStorage.setItem('noctq-draft-v2',JSON.stringify({...old,prompt:'changed in the program of before'}));})()`);
    await sleep(3200); await p.go(HERE); await same(p, 'changed in the program of before', 'it is still there'); await same(q, 'changed in the program of before', 'the phone has it'); assert.equal((await drafts()).length, 1); assert.deepEqual(q.problems, []);
    p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/favicon/.test(x))); // The page that is not the workbench names no icon.
  },
};
