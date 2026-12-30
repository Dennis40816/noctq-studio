// {"jobs": 260}
import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, shown, text, p, tidy, walk, aside, fingersOf} from '../kit.mjs';

export default {
  async reach() {
    const {bad, tell, see, step} = walk();
    await p.phone(390, 844); await sleep(200);
    await see('home'); await p.phone(390, 844); await p.click('#homeAll'); await p.until('studio.onWall()'); await see('the wall'); for (const [w, h] of [[390, 844], [844, 390]]) { await p.phone(w, h); await sleep(150); await aside(tell, `the wall ${w}x${h}`); }
    // A picture is opened from far down, and the way back leads to it. The wall stands as it stood.
    await p.phone(390, 844);
    for (const down of [900, 2600, 4400]) await step('the place on the wall, ' + down, async () => {
      await p.run(`desktop.scrollTop=${down}`); await sleep(400); const place = id => p.run(`(r=>[Math.round(r.top),desktop.scrollTop])(document.querySelector('#reel .tile[data-job="${id}"]').getBoundingClientRect())`);
      const [id, x, y] = await p.run(`(()=>{const t=[...document.querySelectorAll('#reel .tile')].find(t=>(r=>r.top>200&&r.bottom<620)(t.getBoundingClientRect())),r=t.getBoundingClientRect();return [t.dataset.job,r.x+r.width/2,r.y+r.height/2]})()`), was = await place(id);
      await fingersOf(p).press([x, y]); await p.until(`studio.current()==='${id}'&&!studio.onWall()`, 'it opens'); await sleep(350); await p.click('#toWall'); await p.until(`studio.onWall()`); await sleep(300); const now = await place(id);
      if (Math.abs(now[0] - was[0]) > 3) tell(`the picture stood at ${was[0]} and stands at ${now[0]} after the way back, ${down} px down`);
    });
    await p.run(`desktop.scrollTop=3000`); await sleep(200); await p.click('#reelTop'); await p.until(`desktop.scrollTop===0`, 'one press to the newest one'); await sleep(200);
    await step('library', async () => {
      const count = `document.querySelectorAll('#jobs .job').length`, over = `document.querySelector('#more').hidden`, order = `[...document.querySelectorAll('#jobs .job')].map(j=>parseInt(j.id.slice(4),16)).join()`, from = (a, b) => Array.from({length: a - b + 1}, (_, n) => a - n).join();
      // The end comes near, and more is there without a press. What somebody looks at stays where it is meanwhile, in every frame.
      const stands = async (screens, where) => {
        const [more, ...places] = await p.run(`(async()=>{const h=document.querySelector('#history'),had=${count},frame=()=>new Promise(requestAnimationFrame),seen=new Set();h.scrollTop=h.scrollHeight-h.clientHeight*${screens};
          const card=[...document.querySelectorAll('#jobs .job')].find(j=>j.getBoundingClientRect().bottom>150),look=()=>seen.add(h.scrollTop+' '+card.getBoundingClientRect().top);look();
          for(let i=0;i<400&&${count}===had;i++){await frame();look();}for(let i=0;i<5;i++){await frame();look();}return [${count}-had,...seen]})()`);
        if (more < 1 || more > 48 || places.length !== 1) tell(`${where}: ${more} more, and what is looked at stood at ${places.slice(0, 4).join(', ')}`);
      };
      const down = async (where, wanted) => { // With a finger alone.
        const hand = fingersOf(p); for (let i = 0; i < 160 && !await p.run(`${over}&&(h=>h.scrollHeight-h.clientHeight-h.scrollTop<2)(document.querySelector('#history'))`); i++) await hand.push([200, 780], [200, 160], true);
        await p.until(over, where + ' comes to its end', 3000); assert.equal(await p.run(order), wanted, where);
      };
      // A half of them lies in a folder. Some of each half is on the server only.
      const id = await p.run(`fetch('/api/folders',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({name:'一個很長很長的資料夾名稱，用來看看版面會不會壞掉',ids:Array.from({length:130},(_,n)=>(n+1).toString(16).padStart(32,'0'))})}).then(r=>r.json()).then(f=>f.id)`); await p.go(HOME);
      await p.run(`(()=>{window.calls=[];window.sends=window.fetch;window.fetch=(u,...r)=>{if(String(u).startsWith('/api/jobs?')){calls.push(u);if(window.broken)return Promise.reject(new TypeError('Failed to fetch'));}return sends(u,...r);};})()`);
      await p.click('#historyToggle'); await p.until(shown('#history')); await sleep(600); const few = await p.run(count);
      if (few > 48 || (await p.run('calls')).length) tell(`the library begins with ${few} pictures and ${await p.run('calls')}`);
      await stands(1.5, 'near the end'); await stands(1, 'at the end');
      // The server is away: it is tried once, the button stays for another try, and it works then.
      await p.run('window.broken=true'); await p.until(`(document.querySelector('#history').scrollTop=1e6,calls.length>0&&!olderBusy)`); await sleep(900);
      assert.deepEqual(await p.run(`[calls.length,document.querySelector('#more').disabled,${over},${text('#toastText')}]`), [1, false, false, '連不上工作台。請稍後再試。'], 'one try, and then the button'); await tidy('the button after a failure');
      await p.run('window.broken=false'); const had = await p.run(count); await p.run(`document.querySelector('#more').focus()`); await p.key(' ', 32); await p.until(`${count}>${had}`, 'the button brings the next ones');
      await down('the gallery', from(260, 131)); await see('library', [[390, 844], [360, 640], [300, 560], [844, 390]]); await p.phone(390, 844);
      // The same in a folder, and in what a search finds.
      await p.run(`document.querySelector('#history').scrollTop=0`); await p.click('#gallery'); await p.until(`document.querySelector('#folderDialog').open`); await see('the folders', [[390, 844], [300, 560], [844, 390]]); await p.phone(390, 844);
      await p.click(`#folderDialog [data-place="${id}"]`); await p.until(`${count}>0`); assert.ok(await p.run(count) <= 48, 'a folder begins with some of them'); await down('a folder', from(130, 1)); await see('in a folder', [[390, 844], [360, 640]]); await p.phone(390, 844);
      await p.run(`document.querySelector('#history').scrollTop=0`); await p.click('#folderEdit'); await see('the name of a folder', [[390, 844], [390, 510], [844, 390]]); await p.phone(390, 844); await p.key('Escape', 27);
      await p.run(`document.querySelector('.places [aria-pressed=true]').click()`); await p.click(`#folderDialog [data-place=""]`); await p.type('#search', '海邊'); await p.until(`${count}>0`); await p.until(`(document.querySelector('#history').scrollTop=1e6,${over})`, 'a search comes to its end'); assert.equal(await p.run(order), from(260, 1), 'all that it finds');
      await p.type('#search', '沒有這種圖'); await p.until(`${over}&&${shown('#jobs .empty')}`, 'and says when there is nothing'); assert.equal(await p.run(`document.querySelector('#toast').hidden`), true, 'without a message about it'); await p.run(`document.querySelector('#historyClose').click()`);
    });
    await p.phone(390, 844);
    await step('settings', async () => {
      await p.click('#settingsOpen'); await see('settings');
      for (const id of await p.run(`[...document.querySelectorAll('#settingsDialog [aria-controls]')].filter(e=>e.checkVisibility()).map(e=>e.getAttribute('aria-controls'))`)) await step('settings ' + id, async () => { await p.phone(390, 844); await p.run(`document.querySelector('#settingsDialog').open||document.querySelector('#settingsOpen').click()`); await p.run(`document.querySelector('[aria-controls=${id}]').click()`); await sleep(250); await see('settings ' + id, [[390, 844], [360, 640], [844, 390]]); await p.run(`document.querySelector('#settingsDialog').close()`); });
      await p.run(`document.querySelector('#settingsDialog').close()`);
    });
    await p.phone(390, 844);
    await step('arts', async () => { await p.click('#artMenu summary'); await see('arts'); await p.phone(390, 844); await p.click('#styleOpen'); await see('style window'); await p.run(`document.querySelector('#styleDialog').close()`); });
    assert.deepEqual(bad, []);
  },
};
