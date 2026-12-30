import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';
import {control, shown, text, p, isle, send, make} from './kit.mjs';

export default {
  async words1(sizes) {
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`), tap = async e => { const spot = await middle(e); await touch('touchStart', spot); await touch('touchEnd'); await sleep(250); };
    const push = async ([x, y], by) => { await touch('touchStart', [x, y]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [x, y + by * i / 10]); await sleep(16); } await sleep(60); await touch('touchEnd'); await sleep(200); };
    // Is the first or the last letter in sight, and nothing over it?
    const seen = (words, last) => `(()=>{const all=document.createTreeWalker(document.querySelector(${JSON.stringify(words)}),4),nodes=[];while(all.nextNode())if(all.currentNode.data.trim())nodes.push(all.currentNode);const n=${last}?nodes.at(-1):nodes[0],r=document.createRange(),i=${last}?n.data.trimEnd().length-1:n.data.length-n.data.trimStart().length;r.setStart(n,i);r.setEnd(n,i+1);const b=r.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;return y>0&&y<innerHeight&&!!document.elementFromPoint(x,y)?.closest(${JSON.stringify(words)});})()`;
    const spot = words => p.run(`(()=>{let n=document.querySelector(${JSON.stringify(words)});while(n!==document.body&&!(/auto|scroll/.test(getComputedStyle(n).overflowY)&&n.scrollHeight>n.clientHeight+1))n=n.parentElement;const r=n.getBoundingClientRect(),a=Math.max(0,r.top),z=Math.min(innerHeight,r.bottom);return [r.x+r.width/2,(a+z)/2,z-a,n.scrollTop];})()`); // the middle of what scrolls these words
    const reads = async (words, open, where) => {
      const [x, y, high] = await spot(words), by = Math.min(high * .5, 400), found = [], closed = async () => !await p.run(open);
      for (const [last, way, says] of [[true, -1, 'the end is never seen'], [false, 1, 'the beginning does not come back']]) {
        for (let before = NaN, at = 0; !await p.run(seen(words, last)) && !await closed() && at !== before;) { before = (await spot(words))[3]; await push([x, y - way * by / 2], way * by); if (await closed()) break; at = (await spot(words))[3]; }
        if (await closed()) { found.push('it closed'); break; } if (!await p.run(seen(words, last))) found.push(says);
      }
      if (found.length) wrong.push(where + ': ' + found.join(', '));
    };
    const see = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `whole-${name.replaceAll(' ', '-')}.png`)); };
    const wrong = []; const long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(20);
    if (!await p.run('writeDetails.checked')) await p.run('writeDetails.click()');
    await make('一碗拉麵'); await control({steps_delay: 0});
    const lengthen = `for(const j of d?.jobs??[])if(j.options?.expanded&&j.prompt.length<900){j.options.typed??=j.prompt;j.prompt=${JSON.stringify(long)};}`;
    await p.run(`{const real=JSON.parse;JSON.parse=(...a)=>{const d=real(...a);${lengthen}return d;};const json=Response.prototype.json;Response.prototype.json=async function(){const d=await json.call(this);${lengthen}return d;};const d=data;${lengthen}}`); assert.ok(await p.run(`data.jobs[0].prompt.length`) > 900);
    for (const [w, h] of sizes) {
      const at = ` at ${w}x${h}`; await p.phone(w, h); await sleep(300);
      const fresh = () => p.run(`studio.show(data.jobs[0])`);
      await fresh(); if (!await p.run(shown('#aboutMore'))) await p.run(`document.querySelector('#aboutWords').click()`); else await tap('#aboutMore'); await p.until(`about.isOpen()`); await reads('#aboutWords', 'about.isOpen()', 'the words of the picture' + at); await see('about' + at); await p.run('about.close()');
      await p.run(`openImagePreview(data.jobs[0],null)`); await p.until(shown('#previewMore')); if (await p.run(text('#previewMore')) === '全文') await tap('#previewMore'); if (!await p.run(`document.querySelector('#previewWords').classList.contains('open')`)) { wrong.push('a press on 全文 of the large picture opens nothing' + at); await see('stuck' + at); await p.run(`document.querySelector('#previewMore').click()`); } await see('preview' + at); await reads('#previewWords', `document.querySelector('#imagePreview').open`, 'the large picture' + at); await p.run(`document.querySelector('#imagePreview').close()`);
      await p.run(`studio.info(true);document.querySelector('#infoSent').open=true`); await p.until(shown('#infoPrompt')); await see('info' + at); await reads('#infoPrompt', `!document.querySelector('#info').hidden`, 'the panel' + at); await p.click('#infoWords'); await p.until(`document.querySelector('#wordsDialog').open`); await p.run(`document.querySelector('#wordsList>section:nth-child(2) .text-action').click()`); await reads('#wordsList>section:nth-child(2) .words-text', `document.querySelector('#wordsDialog').open`, 'the window of the words' + at); await p.run(`document.querySelector('#wordsDialog').close();studio.info(false)`);
    }
    // Also while the picture is drawn, on the page of the island.
    await control({steps_delay: 1.5}); await p.run(`studio.make(true)`); await send('兩碗拉麵'); await p.until(`!!data.active&&data.jobs[0].options.expanded&&data.jobs[0].step>0`);
    for (const [w, h] of sizes) { const at = ` at ${w}x${h}`; await p.phone(w, h); await isle.open(); await isle.press('sent'); await p.until(`!!document.querySelector('.i-sent')?.checkVisibility()`); await see('island' + at); await reads('.i-sent', `!document.querySelector('#isleSheet').hidden`, 'the page of the island' + at); await isle.shut(); }
    await control({steps_delay: 0});
    assert.deepEqual(wrong, []);
  },
};
