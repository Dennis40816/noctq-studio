// {"trash": 230}
import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, shown, text, p} from '../kit.mjs';

export default {
  // A press shows at once in a long history too, and nothing between the pages gets lost, however it ends.
  async older() {
    const id = n => n.toString(16).padStart(32, '0'), run = (from, to) => Array.from({length: to - from + 1}, (_, n) => id(from + n)), down = (from, to) => Array.from({length: from - to + 1}, (_, n) => from - n);
    await p.run(`fetch('/api/archive',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ids:${JSON.stringify(run(1, 230))},archive:false})}).then(r=>r.json())`);
    await p.go(HOME); await p.until('data.jobs.length>0'); await p.click('#historyToggle'); for (let i = 0; i < 40 && await p.run(shown('#more')); i++) { await p.run(`document.querySelector('#more').click()`); await p.until('!olderBusy'); }
    const listed = `data.jobs.map(j=>parseInt(j.id,16))`, all = down(230, 1), without = (...gone) => all.filter(n => !gone.includes(n)), is = async (wanted, why) => assert.deepEqual(await p.run(listed), wanted, why), still = () => p.until('!archiving', 'the server has answered');
    const press = what => p.run(`(()=>{void ${what};return ${listed};})()`), said = text('#toastText'), anew = async () => { const n = await p.run('requestNumber'); await p.run('listingTag=null;listingBody=null;void poll()'); await p.until('applied>' + n, 'the list has come'); await sleep(300); };
    await is(all, 'all of them are loaded'); const page = await p.run('data.recent'); assert.ok(page < 200, 'which are more than one page: ' + page);
    await p.run(`{const real=window.fetch;window.refuse=false;window.fetch=async(a,o)=>{if(o?.method==='POST'&&a==='/api/archive'){await new Promise(r=>setTimeout(r,400));if(window.refuse)return Response.json({error:'測試說不行。'},{status:503});}return real(a,o);};}`);
    const edge = 230 - page + 1; // the last one of the first page
    for (const n of [229, edge, edge - 1, 50]) {
      assert.deepEqual(await press(`archiveNow(['${id(n)}'],true)`), without(n), n + ' leaves at the press'); await still(); await is(without(n)); await anew(); await is(without(n), n + ' stays away');
      await press('undoArchive()'); await p.until(`data.jobs.length===230`, n + ' is seen before the answer'); await is(all, n + ' comes back to its place'); await still(); await is(all); await anew(); await is(all, 'and nothing else has left');
      await p.run('refuse=true'); assert.deepEqual(await press(`archiveNow(['${id(n)}'],true)`), without(n)); await still(); await is(all, 'the server says no: ' + n); assert.match(await p.run(said), /^變更沒有完成。/); await anew(); await is(all);
      await p.run('refuse=false'); await press(`archiveNow(['${id(n)}'],true)`); await still(); await p.run('refuse=true'); await press('undoArchive()'); await still(); assert.match(await p.run(said), /^復原沒有完成。/); await is(without(n), 'and no to the undo'); await anew(); await is(without(n));
      assert.equal(await p.run(`data.trash.some(j=>j.id==='${id(n)}')`), true, 'it is in the trash'); await p.run('refuse=false'); await press(`archiveNow(['${id(n)}'],false)`); await still(); await anew(); await is(all, 'until it is taken out of there');
    }
    // All of the first page at once. What was chosen is chosen again when the server says no.
    const first = run(edge, 230); await p.run(`refuse=true;managing=true;selected=new Set(${JSON.stringify(first)});draw()`); assert.deepEqual(await press(`archiveNow([...selected],true)`), down(edge - 1, 1)); assert.equal(await p.run('selected.size'), 0);
    await still(); await is(all, 'all of them are back'); assert.equal(await p.run('selected.size'), first.length); await p.run('refuse=false'); await press(`archiveNow([...selected],true)`); await still(); await is(down(edge - 1, 1)); await anew(); await is(down(edge - 1, 1), 'and now they are gone, and only they');
  },
};
