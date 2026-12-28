// The card with the words that a model writes: they come letter by letter, every version stays, and the rest of the page goes on. Used by flows.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from './driver.mjs';
import {OVERLAPS, SMALL} from './phones.mjs';

const FAST = 'basalt:Fast-35B-Uncensored';
const BOAT = '湖面停著一艘深綠色的小木船，船身的漆面平滑，木板的接縫筆直，兩支木槳整齊地放在座板上。前景是圓潤的鵝卵石，背景是薄霧中的杉樹林，清晨的光從右後方照來。水面映出樹影，幾片落葉漂在船邊，遠處的山脊只剩下淡淡的藍色輪廓，天空由淺灰慢慢變成淡橘色。構圖把小船放在畫面左側三分之一的位置，右邊留出寬闊的水面，讓光線有地方散開。木棧橋從右下角伸進湖裡，橋板有些潮濕，邊緣長著一點青苔。';
const NIGHT = '夜裡的湖面停著一艘深綠色的小木船，船頭掛著一盞亮著的油燈，兩支木槳整齊地放在座板上。前景是圓潤的鵝卵石，岸上的杉樹林只剩下黑色的輪廓，水面有細細的銀色波紋。';
const FOG = '濃霧蓋住整個湖面，小木船只露出船頭和半支木槳。前景是圓潤的鵝卵石，杉樹林在白霧裡一層比一層淡，光線柔和而沒有方向，水面平得像一面鏡子。';
const text = q => `document.querySelector('${q}').textContent`, shown = q => `!!document.querySelector('${q}')?.checkVisibility()`;

export const FLOWS = ['states', 'beside', 'versions', 'sets', 'place', 'away', 'kept', 'sent', 'gone', 'says', 'broke', 'turned', 'wide', 'told', 'fits'];
export function paper({p, home, finished, folder, tidy, person, browser, control}) {
  const shots = process.env.NOCTQ_PAGE_SHOTS, look = async name => { if (shots) { await sleep(200); await p.shot(path.join(shots, name + '.png')); } };
  const engine = async (values, tries = 40) => { for (;;) { try { return await (await fetch(`http://127.0.0.1:${process.env.NOCTQ_BASALT}/control`, {method: 'POST', body: JSON.stringify(values)})).json(); } catch (e) { if (!tries--) throw e; await sleep(250); } } };
  const says = text('#paperSays'), words = text('#paperText'), done = /^寫好了/;
  const until = (expression, what, ms) => p.until(expression, what, ms);
  const written = answer => until(`/^(寫好了|停在|你改過)/.test(${says})&&${words}.startsWith(${JSON.stringify(answer.slice(0, 12))})`, 'it is written');
  const large = value => p.run(`document.documentElement.style.setProperty('text-size-adjust','${value}')`);
  const begin = async (sentence = '湖邊的一艘小木船') => {
    await p.run(`(()=>{HELPERS[${JSON.stringify(FAST)}]&&0;localStorage.setItem('noctq.helper',${JSON.stringify(FAST)});})()`); await p.go(home); await until(`helper.value===${JSON.stringify(FAST)}`, 'the model of the stand-in');
    await p.run(`fetch('/api/write-preview',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({prompt:'一扇門',expand:true,helper:${JSON.stringify(FAST)}})}).then(r=>r.ok)`);
    await engine({answer: BOAT, pace: 0, delay: 0}); p.problems.length = 0; await p.run(`negativeReset.click();quantity.value='1';quantity.oninput();lengths.new='usual';lengthChanged();aheadCheck.checked=false;aheadCheck.dispatchEvent(new Event('change'))`); if (sentence) await p.type('#prompt', sentence);
  };
  const some = async () => { if (await p.run(`paper.dataset.size==='line'`)) await p.click('#paperTitle'); };
  const hand = async more => { await some(); await p.run('paperEdit.click()'); await p.run(`paperHand.value+=${JSON.stringify(more)};paperHand.dispatchEvent(new Event('input'))`); await p.run('paperEdit.click()'); };
  const sentText = async () => { await p.click('#paperMore'); await p.click('text=實際送出的字'); await until(`/ · [0-9]+ 字$/.test(${text('#sentName')})`, 'the text that is sent'); };
  const versionsOf = sheet => p.run(`fetch('/api/words/${sheet}').then(r=>r.json()).then(x=>x.versions)`);
  const hold = (url, ms) => p.run(`(()=>{const real=window.realFetch??=fetch;window.fetch=async(u,o)=>{if(u===${JSON.stringify(url)}&&o?.method==='POST')await new Promise(f=>setTimeout(f,${ms}));return real(u,o);};})()`);
  // The card and everything around it, in sight and with nothing over it.
  const calm = async (where, phone = true) => {
    await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...(phone ? await p.run(SMALL) : [])], [], where);
    if (phone) assert.ok(await p.run(`(()=>{const [now,again]=[paperNow,paperAgain].map(e=>e.checkVisibility({visibilityProperty:true})&&e.closest('#paperFoot')&&e.getBoundingClientRect().top);return !now||!again||Math.abs(now-again)<=4||paperFresh.checkVisibility()||!!paperHint.value})()`), where + ': one row of buttons');
    assert.deepEqual(await p.run(`(()=>{const f=document.querySelector('#form').getBoundingClientRect(),bad=[];for(const e of document.querySelectorAll('#paper button,#paperHint,#paperText,#submit,#avoidOpen')){if(!e.checkVisibility({visibilityProperty:true})||e.closest('#paperList,#sentBody,#paperSet'))continue;const r=e.getBoundingClientRect();if(r.left<f.left-1||r.right>f.right+1||r.bottom>Math.min(f.bottom,innerHeight)+1||r.top<0)bad.push(e.id+' '+[r.left,r.top,r.right,r.bottom].map(Math.round)+' of '+[f.left,f.top,f.right,f.bottom].map(Math.round));else if(e.localName==='button'){const hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);if(hit!==e&&!e.contains(hit))bad.push(e.id+' is under '+(hit?.id||hit?.className));}}return bad;})()`), [], where + ': all of it is in the box');
  };
  const SIZES = [['412x836', 412, 836], ['320x568', 320, 568], ['360x640', 360, 640], ['412-large', 412, 836, '130%'], ['844x390', 844, 390], ['1440x900', 1440, 900]];
  const every = async (name, make = async () => {}, sizes = SIZES) => {
    for (const [as, w, h, letters] of sizes) {
      if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); if (letters) await large(letters);
      await make(as); await sleep(250); await look(name + '-' + as); await calm(name + ' at ' + as, w < 1000); if (letters) await large('');
    }
    await p.phone(412, 836);
  };

  return {
    // Every state, as it looks on every size.
    async states() {
      await begin(); await p.phone(412, 836); await until(shown('#writeFirst'), 'the pen');
      await every('paper-none');
      await engine({delay: 60}); await p.click('#writeFirst'); await until(`/^(載入|補寫中 · 正在想|排隊中)/.test(${says})`, 'it waits for the model'); await every('paper-wait'); assert.equal(await p.run(`submit.disabled`), false);
      await engine({delay: 0, pace: .12}); await p.click('#paperStop'); await until(`!${shown('#paper')}`, 'nothing was written, so nothing is there');
      await p.click('#writeFirst'); await until(`/^補寫中/.test(${says})&&${words}.length>12`, 'letters'); await every('paper-live');
      await engine({pace: .05}); await until(`!${shown('#paper')}||!/^補寫中/.test(${says})||${words}.length>60`, 'more of them'); await p.click('#paperStop'); await until(`/^停在這裡/.test(${says})`, 'it stops'); await every('paper-half');
      await p.click('#paperAgain'); await written(BOAT); await every('paper-done');
      await engine({answer: NIGHT}); await p.type('#paperHint', '改成夜景'); await p.click('#paperAgain'); await written(NIGHT); await every('paper-second');
      await p.click('#paperNow'); await until(shown('#paperList'), 'the list'); await every('paper-list'); await p.click('#paperNow');
      await engine({fail: 500, why: 'no room'}); await p.click('#paperAgain'); await until(`/^沒寫成/.test(${says})`, 'it failed'); await every('paper-failed'); await engine({fail: 0});
      await p.type('#prompt', '湖邊的一艘小木船，還有一隻貓'); await until(`/^句子改了/.test(${says})`, 'the sentence is another one'); await p.run('prompt.blur()'); await every('paper-old');
      await p.click('#paperPrev'); await until(`prompt.value==='湖邊的一艘小木船'&&/^寫好了/.test(${says})`, 'the sentence comes back with its words');
      p.problems.length = 0; // The one that failed.
    },
    // Everything else goes on while it is written, and nobody waits in a window.
    async beside() {
      const LONG = BOAT + NIGHT + FOG; await begin(); await p.phone(412, 836); await engine({answer: LONG, pace: .05}); await p.click('#writeFirst'); await until(`/^補寫中/.test(${says})&&${words}.length>5`, 'letters');
      const some = await p.run(words); await sleep(500); const more = await p.run(words); assert.ok(more.length > some.length && more.startsWith(some), 'they grow at the end'); assert.equal(await p.run(`document.querySelectorAll('dialog[open]').length`), 0, 'no window');
      assert.deepEqual(await p.run(`[document.querySelector('#paperTell').textContent,document.querySelector('#paperTell').getAttribute('role'),document.querySelector('#paperText').getAttribute('aria-live')]`), ['補寫中', 'status', 'off'], 'only the state is read aloud');
      // The settings, the style and the pictures work.
      await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="1:1"]'); await p.key('Escape', 27); assert.equal(await p.run('aspect.value'), '1:1'); assert.match(await p.run(says), /^補寫中/, 'Escape does not stop it'); await p.run(`document.querySelector('#paperTitle').focus()`); await p.key('Escape', 27); assert.match(await p.run(says), /^補寫中/); assert.equal(await p.run(`paper.dataset.size`), 'line', 'it makes the card smaller'); await p.click('#paperTitle');
      // Whoever reads further up stays there.
      await until(`paperText.scrollHeight>paperText.clientHeight+60`, 'more than fits', 20000); await sleep(200); assert.ok(await p.run(`paperText.scrollHeight-paperText.clientHeight-paperText.scrollTop<30`), 'it follows the letters'); await p.run(`paperText.scrollTop=0`); await sleep(500); assert.equal(await p.run(`paperText.scrollTop`), 0, 'who reads above stays there');
      await engine({pace: .001}); await written(LONG); assert.equal(await p.run(words), LONG); assert.equal(await p.run('prompt.value'), '湖邊的一艘小木船', 'his sentence stays');
      // A press that draws takes the words that are on their way.
      const chats = (await engine({answer: NIGHT, pace: .03})).chats; await p.click('#paperAgain'); await until(`/^補寫中/.test(${says})&&${words}.length>8`); assert.match(await p.run('submit.title'), /^寫完就畫/); await p.click('#submit');
      await until(`studio.box('new').text===''&&!${shown('#paper')}`, 'the box is empty'); await until(`document.querySelector('#canvasAsked').classList.contains('writes')&&document.querySelector('#canvasAsked').textContent.length>12&&${shown('#canvasAsked')}`, 'the words go on where the picture will be'); await engine({pace: .3}); await look('paper-canvas'); await engine({pace: .001});
      await until(finished(1)); assert.equal(await p.run('data.jobs[0].prompt'), NIGHT); assert.equal((await engine({pace: 0})).chats, chats + 1, 'written once');
      // Away from it, the island says how far it is, and leads back.
      await p.click('#newPicture'); await p.type('#prompt', '一座燈塔'); await engine({answer: FOG, pace: .08}); await p.click('#writeFirst'); await until(`/^補寫中/.test(${says})`); await p.click('#toWall').catch(() => p.run('studio.wall?.()')); await until(`/補寫中 *[0-9]+ 字/.test(document.querySelector('#isle').textContent)`, 'the island'); await look('paper-island'); await engine({pace: 0});
    },
    // While the words of a set are written everything that he sees says so, in the same words: the cell, the line below it, the island, home and the window with all of them. No cell is ever empty without a word.
    async told() {
      const SET = '第<number>種畫面：<scene>' + BOAT + NIGHT + FOG, now = `data.jobs.find(j=>j.id===data.active)`, texts = `(noctqPaper.heard(${now}??{})?.texts??[])`;
      const SEEN = [['412x836', 412, 836], ['360x740-large', 360, 740, '130%'], ['844x390', 844, 390], ['1440x900', 1440, 900]];
      const at = n => until(`/^補寫第 ${n} 份/.test(${now}?.stage??'')&&(${texts}[${n - 1}]?.length??0)>90`, 'text ' + n, 60000);
      // What stands in the cells of a place, as far as it is to be seen: not cut off, and under neither the number nor the button that counts the others.
      const cells = box => p.run(`[...document.querySelectorAll('${box} .cell')].map(c=>{
        const free=[c.querySelector('.cell-number'),c.parentElement.nextElementSibling].filter(e=>e?.matches('.cell-number,.four-more')&&e.checkVisibility()).map(e=>e.getBoundingClientRect()),own=c.getBoundingClientRect(),
          parts=[...c.querySelectorAll('.cell-state>span')].filter(s=>{const r=s.getBoundingClientRect(),b=s.parentElement.getBoundingClientRect();return r.width&&s.checkVisibility()&&r.top<b.bottom-4;}),
          over=parts.filter(s=>{const r=s.getBoundingClientRect();return r.left<own.left||r.right>own.right+1||r.top<own.top-2||r.bottom>own.bottom+2||free.some(f=>r.right>f.left+1&&r.left<f.right-1&&r.bottom>f.top+3&&r.top<f.bottom-3);}).map(s=>s.textContent),
          words=c.querySelector('.cell-text'),room=!!words?.checkVisibility({visibilityProperty:true});
        return {n:Number(c.querySelector('.cell-number').textContent),live:c.hasAttribute('data-live'),says:parts.map(s=>s.textContent).join('').replaceAll('\u00a0',' '),over,words:room?words.textContent:'',end:!room||words.scrollTop+words.clientHeight>=words.scrollHeight-1,picture:!!c.querySelector('img:not([hidden])')};})`);
      const same = async (n, where) => {
        const name = `補寫第 ${n} 份，共 4 份`, [line, pill, read, title, label] = await p.run(`[${text('#aboutFacts')},document.querySelector('#islePill').innerText.replace(/\\s+/g,' '),${text('#runtimeState')},document.title,document.querySelector('#runtimeOpen').ariaLabel]`);
        assert.ok(line.startsWith(name) && /[0-9]+ 字|整理一下/.test(line), where + ': the line below: ' + line); assert.ok(pill.includes(`補寫第 ${n} 份`), where + ': the island: ' + pill); assert.equal(read, name, where); assert.ok(title.startsWith(`補寫第 ${n} 份`), where + ': ' + title); assert.ok(label.startsWith(name), where + ': ' + label);
      };
      const good = async (box, n, where) => {
        await sleep(800); // It lays the letters out anew, at the latest with its next look.
        const all = await cells(box), live = all.find(c => c.live); assert.deepEqual(all.filter(c => !c.picture && !c.says), [], where + ': no cell without a word'); assert.deepEqual(all.flatMap(c => c.over), [], where + ': every word is free');
        assert.equal(live?.n, n, where + ': the cell whose words are written'); assert.ok(`補寫第 ${n} 份，共 4 份`.startsWith(live.says.split(' · ')[0]), where + ': ' + live.says); assert.ok(live.end, where + ': it goes along with the last letters');
        for (const c of all) assert.ok(c.n < n ? /^寫好了/.test(c.says) : c.n > n ? /^等待中?$/.test(c.says) : true, `${where}: ${c.n} says ${c.says}`); return all;
      };
      await begin('山谷裡的紅色列車'); await p.phone(412, 836); await p.run(`quantity.value='4';quantity.oninput();varyWords.checked=true;varyWords.onchange?.()`); await engine({answer: SET, pace: .01}); await p.click('#submit'); await at(1); await engine({pace: 3});
      await every('told-first', async as => { await same(1, as); const all = await good('#canvasSet', 1, as); assert.ok(all[0].words.length > 90, as + ': the words themselves'); }, SEEN);
      await p.click('#islePill'); await until(shown('#isleSheet'), 'the page of the island'); assert.equal(await p.run(text('#isleBig')), '補寫第 1 份，共 4 份'); await every('told-first-island', as => good('#islePic', 1, as + ', on the island'), SEEN); await p.key('Escape', 27); await until(`!${shown('#isleSheet')}`);
      // One picture writes the texts of the others too, so the words are those of the second one, and the first one has its own.
      await engine({pace: .01}); await at(2); await engine({pace: 3}); await every('told-second', async as => { await same(2, as); const [first] = await good('#canvasSet', 2, as); assert.match(first.says, /^寫好了( · [0-9]+ 字)?$/); assert.ok(first.words.startsWith('第1種畫面'), as + ': its beginning'); }, SEEN);
      await p.run('window.before=1;location.reload()').catch(() => { }); await until(`window.before===undefined&&typeof studio!=='undefined'&&(${texts}[1]?.length??0)>90`, 'after a reload', 20000); await sleep(300); await same(2, 'after a reload'); await good('#canvasSet', 2, 'after a reload');
      // A press on it leads to these words, and the one that waits for its picture says both.
      await p.click('#canvasSet .cell:nth-child(2)'); await until(`readDialog.open&&/^補寫第 2 份，共 4 份 · /.test(${text('#readKind')})&&${text('#readText')}.startsWith('第2種畫面')`, 'its words as they come'); await calm('the words that are written', true); await p.key('Escape', 27); await until('!readDialog.open');
      await p.click('#canvasSet .cell:nth-child(1)'); await until(`imagePreview.open&&/^寫好了 · [0-9]+ 字\\n補寫第 2 份，共 4 份 · [^]*第1種畫面/.test(${text('#imagePreviewState')})`, 'the first one, large'); await look('told-large'); await tidy('the first one, large'); await p.key('Escape', 27); await until('!imagePreview.open');
      // The window with all of them, and home.
      await p.click('#islePill'); await until(shown('#isleSheet')); await p.click('#isleFoot [data-act=group]'); await until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===4`, 'all of them'); assert.deepEqual(await p.run(`[...document.querySelectorAll('.batch-card')].map(c=>c.querySelector('small').textContent+' | '+c.querySelector('.batch-reason').textContent.replace(/[0-9]+ 字/,'N 字'))`), ['寫好了 | 寫好了 · N 字', '補寫中 | 補寫第 2 份，共 4 份', '等待中 | 等前面的圖畫好', '等待中 | 等前面的圖畫好']); await look('told-group'); await tidy('all of them'); await p.key('Escape', 27); await until(`!document.querySelector('.batch-dialog[open]')`);
      await p.click('#newPicture'); await until('studio.home()'); await until(`/^2 \\/ 4\\s*補寫$/.test(document.querySelector('#homeRow .run')?.innerText??'')`, 'home'); assert.match(await p.run(`document.querySelector('#homeRow .run').ariaLabel`), /^補寫第 2 份，共 4 份：/); await look('told-home'); await tidy('home meanwhile'); await p.click('#homeAll'); await until(shown('#canvasSet'), 'back to them');
      // Then they are drawn, and nothing says that words are written.
      await control({mode: 'ok', steps_delay: .5}); await engine({pace: 0}); await until(`${now}?.step>1`, 'it draws', 60000); await sleep(300); const drawn = await cells('#canvasSet'); assert.deepEqual(drawn.map(c => [c.live, c.picture ? '' : c.says.split(' · ')[0]]), [[false, ''], ...Array(3).fill([false, '寫好了'])], 'the first one is drawn, and the others have their words'); await every('told-drawn', async as => { await sleep(1200); assert.deepEqual((await cells('#canvasSet')).slice(1).map(c => c.words.length > 90), [true, true, true], as + ': and each of them shows its words'); }, SEEN); assert.doesNotMatch(await p.run(`${text('#aboutFacts')}+document.querySelector('#islePill').innerText+document.title`), /補寫/);
      await control({mode: 'ok', steps_delay: .004}); await until(finished(4), 'the set', 60000);
      // One picture says the same, without a number. Its words stand on the page and on the island.
      await p.click('#newPicture'); await p.run(`quantity.value='1';quantity.oninput()`); await engine({pace: .01}); await p.type('#prompt', '一座燈塔'); await p.click('#submit'); await until(`${texts}[0]?.length>90`, 'one text', 30000); await engine({pace: 3}); await until(`/^補寫中 · /.test(${text('#aboutFacts')})&&${shown('#canvasAsked')}&&document.querySelector('#canvasAsked').textContent.length>90`, 'one picture');
      await p.click('#islePill'); await until(shown('#isleSheet')); assert.equal(await p.run(text('#isleBig')), '補寫中'); await until(`document.querySelector('#islePic .cell-text')?.checkVisibility()&&document.querySelector('#islePic .cell-text').textContent.length>90`, 'its words on the island'); await look('told-one-island'); await tidy('one picture on the island'); await p.key('Escape', 27); await until(`!${shown('#isleSheet')}`); await engine({pace: 0}); await until(finished(5), 'the last one', 60000);
    },
    // How many pictures there will be, what he writes and every setting have room, also on a narrow phone with large letters.
    async fits() {
      const {boxes, inspect} = await import('./gaps.mjs'), number = n => p.run(`quantity.value='${n}';quantity.oninput()`), SEEN = [['412x836', 412, 836], ['360x740-large', 360, 740, '130%'], ['844x390', 844, 390], ['1440x900', 1440, 900]];
      const at = async (w, h, letters = '') => { if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await large(letters); await sleep(300); };
      // No distance and no height in these parts is below the rule.
      const rule = async (where, parts) => assert.deepEqual(inspect({...await p.run(`(${boxes})()`), overlaps: await p.run(OVERLAPS)}).failures.filter(x => parts.test(x)), [], where);
      // The line that says how it is drawn: the number and the time are there as a whole, whatever else has to go.
      const line = `(()=>{const o=document.querySelector('#setOpen').getBoundingClientRect(),whole=(e,box)=>{const r=document.createRange();r.selectNodeContents(e);const a=r.getBoundingClientRect(),b=box.getBoundingClientRect();return e.checkVisibility()&&a.width>0&&a.left>=Math.max(o.left,b.left)-.6&&a.right<=Math.min(o.right,b.right)+.6;},words=document.querySelector('#setWords'),count=words.querySelector('[data-part=count]'),time=document.querySelector('#setTime');return [count.textContent,whole(count,words),time.textContent,whole(time,time)];})()`;
      const told = async (n, where) => { const [count, all, time, whole] = await p.run(line), said = `${n} ${where}: ${count}, ${time}`; assert.deepEqual([count, all, whole], [n + ' 張', true, true], said); assert.match(time, /^(全部)?(約 )?[0-9.]+ (秒|分|小時)( [0-9]+ 分)?$/, said); };
      await begin(); await p.phone(412, 836); await p.run('prompt.blur()'); await until(`/[0-9]/.test(${text('#setTime')})`, 'the time', 20000);
      for (const n of [1, 4, 100]) { await number(n); for (const [w, h] of [[412, 836], [375, 667], [360, 740], [320, 568]]) for (const letters of ['', '130%']) {
        const where = `at ${w}x${h} ${letters}`; await at(w, h, letters); await told(n, where); if (w === 360 && n === 4) { await look('fits-line' + (letters && '-large')); await calm(where); }
      } }
      // The settings. On a computer all rows and the steps with the time are in sight, and in a low window the steps still are. What the rows say ends in one line.
      const box = `(()=>{const b=document.querySelector('#setBox'),w=document.querySelector('#wayBox').getBoundingClientRect(),hit=(x,y)=>!!document.elementFromPoint(x,y)?.closest('#wayBox'),words=q=>{const r=document.createRange();r.selectNodeContents(document.querySelector(q));return r.getBoundingClientRect();},end=q=>Math.round(words(q).right),mid=q=>{const r=words(q);return Math.round((r.top+r.bottom)/2);};return {more:b.scrollHeight-b.clientHeight,steps:w.height>30&&hit(w.left+40,w.top+6)&&hit(w.left+40,w.bottom-6)&&hit(w.right-20,w.bottom-6),ends:['#artLabel','#placesSay','#writeSay','#moreLabel'].map(end),level:mid('#placesSay')-mid('#moreLabel')};})()`;
      for (const n of [1, 4]) { await number(n); for (const [as, w, h, letters] of [['412x836', 412, 836], ['360x740-large', 360, 740, '130%'], ['1280x640', 1280, 640], ['1280x720', 1280, 720], ['1366x768', 1366, 768], ['1440x900', 1440, 900]]) {
        await at(w, h, letters); const title = `document.querySelector('#homeTitle').getBoundingClientRect().top`, was = await p.run(title); await p.click('#setOpen'); await until(shown('#setBox'), 'the settings'); await sleep(350); const {more, steps, ends, level} = await p.run(box), where = `the settings for ${n} at ${as}`; await look(`fits-set-${n}-${as}`); assert.ok(await p.run(shown('#placesRow')), where);
        assert.deepEqual(w > 1000 ? [ends[0], ends[2]] : ends.slice(0, 3), w > 1000 ? [ends[1], ends[3]] : Array(3).fill(ends[3]), where + ': the ends of the rows ' + ends); if (w > 1000) { assert.equal(steps, true, where + ': the steps are in sight'); assert.equal(level, 0, where + ': one row'); assert.equal(await p.run(title), was, where + ': the title stays'); if (h > 640) assert.ok(more <= 1, `${where}: ${more} px of it are not`); }
        await p.run('openSet(false)'); await sleep(150);
      } }
      // What is to be different: the question is whole, and what he writes has the line. The versions wait for the end of it.
      await number(1); await at(412, 836); await p.click('#writeFirst'); await written(BOAT); await some(); await engine({answer: NIGHT}); await p.click('#paperAgain'); await written(NIGHT); await until(shown('#paperNow'), 'two versions');
      const WISH = '改成夜景，窗外下雪，杯子冒煙', field = `(()=>{const e=paperHint,c=document.createElement('canvas').getContext('2d'),s=getComputedStyle(e);c.font=s.fontWeight+' '+s.fontSize+' '+s.fontFamily;const r=e.getBoundingClientRect(),t=paperTurn.checkVisibility()?paperTurn.getBoundingClientRect():null;return {asks:c.measureText(e.placeholder).width<=e.clientWidth+.5,wide:Math.round(e.clientWidth/paperFoot.clientWidth*100),turn:!t?'away':t.bottom<=r.top+.5?'above':'beside',wish:e.value};})()`;
      for (const [as, w, h, letters, narrow = true] of [['412x836', 412, 836], ['360x740', 360, 740], ['360x740-large', 360, 740, '130%'], ['1440x900', 1440, 900, '', false]]) {
        await at(w, h, letters); const empty = await p.run(field); assert.deepEqual([empty.asks, empty.turn], [true, 'beside'], as + ': the whole question, in one row with the versions'); await rule(as + ': the card', /#paper/); await look('fits-card-' + as);
        await p.type('#paperHint', WISH); await sleep(250); const writes = await p.run(field); await look('fits-wish-' + as); assert.equal(writes.turn, narrow ? 'away' : 'beside', as); assert.ok(writes.wide > 65, `${as}: what he writes has ${writes.wide} % of the line`); await rule(as + ': while he writes', /#paper/);
        await p.run('paperHint.blur()'); await sleep(250); const left = await p.run(field); assert.deepEqual([left.turn, left.wish], [narrow ? 'above' : 'beside', WISH], as + ': the versions are back, and nothing of it is lost'); if (narrow) assert.equal(left.wide, writes.wide, as + ': it keeps its line'); await rule(as + ': a wish and the versions', /#paper/); await look('fits-left-' + as); await calm(as + ': a wish and the versions', w < 1000);
        await p.click('#paperPrev'); await until(`${words}===${JSON.stringify(BOAT)}`, 'the version before'); assert.equal((await p.run(field)).wish, WISH); await p.click('#paperNext'); await until(`${words}===${JSON.stringify(NIGHT)}`); await p.run(`paperHint.value='';paperHint.dispatchEvent(new Event('input'))`);
      }
      // A set, with a few pictures there already: their row stands right below its words, and no empty strip.
      await at(412, 836); await number(1); await engine({answer: BOAT}); for (const [k, door] of ['紅色的門', '藍色的門'].entries()) { await p.type('#prompt', door); await p.click('#submit'); await until(finished(k + 1), door, 60000); await p.click('#newPicture'); await until('studio.home()'); }
      await control({mode: 'ok', steps_delay: .8}); await number(4); await engine({answer: '第<number>種畫面：<scene>' + BOAT, pace: .02}); await p.type('#prompt', '山谷裡的紅色列車'); await p.click('#submit');
      await until(`desktop.classList.contains('abreast')&&${shown('#reel .tile')}&&${text('#reel .tile')}==='補寫'&&/^補寫第 [0-9] 份/.test(${text('#aboutFacts')})`, 'its tile says that the words are written', 30000); await engine({pace: 0}); await until(`data.jobs.find(j=>j.id===data.active)?.step>0`, 'it is drawn', 60000);
      await every('fits-few', async as => assert.deepEqual(await p.run(`(()=>{const row=document.querySelector('#reel'),facts=document.querySelector('#aboutFacts').getBoundingClientRect(),far=row.querySelector('.tile').getBoundingClientRect().top-facts.bottom;return [desktop.classList.contains('few'),row.checkVisibility({visibilityProperty:true}),far>0&&far<=24||far];})()`), [true, true, true], as + ': the row of the others'), SEEN);
      await control({mode: 'ok', steps_delay: .004}); await until(finished(6), 'the set', 90000);
      // A change: its two ways are far enough apart, each as high as a finger needs, and the number is there as well.
      await p.click('#canvasEdit'); await until(shown('#modeSwitch'), 'the change'); await number(4); await every('fits-switch', async as => {
        await sleep(300); await told(4, as); await rule(as + ': the switch', /#mode/); const [one, two] = await p.run(`['#modeEdit','#modeNew'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return [r.left,r.right,r.height];})`); assert.equal(Math.round(two[0] - one[1]), 8, as); if (as !== '1440x900') assert.ok(one[2] >= 44 && two[2] >= 44, as);
      }, SEEN); await number(1);
    },
    // Every text stays, and one gets back to each of them.
    async versions() {
      const turnTo = async n => { await p.click('#paperNow'); await until(shown('#paperList')); await p.run(`[...document.querySelectorAll('#paperList button')].find(b=>b.querySelector('b').textContent==='${n}').click()`); };
      const answers = [BOAT, NIGHT, FOG, BOAT.replaceAll('綠', '藍')], now = text('#paperNow');
      await begin(); await p.phone(412, 836); await p.click('#writeFirst'); await written(BOAT); assert.equal(await p.run(shown('#paperTurn')), false, 'one version has nothing to turn');
      for (const [n, answer] of answers.slice(1).entries()) { await engine({answer}); if (n === 0) { await p.type('#paperHint', '改成夜景'); await p.key('Enter', 13); } else await p.click('#paperAgain'); await until(`/^寫好了/.test(${says})&&${words}===${JSON.stringify(answer)}&&${now}==='${n + 2} / ${n + 2}'`, 'version ' + (n + 2)); }
      assert.deepEqual(await p.run(`[document.activeElement.matches('input,textarea'),paperHint.value,prompt.value]`), [false, '', '湖邊的一艘小木船']);
      // By hand: the pen, the same line breaks, and no keyboard before it.
      await p.click('#paperText'); await until(`paper.dataset.size==='all'`, 'a press opens it to read'); assert.equal(await p.run(`document.activeElement.matches('input,textarea')`), false, 'no keyboard'); await look('paper-read-412x836'); await calm('to read');
      const lines = q => `(()=>{const e=document.querySelector('${q}'),c=getComputedStyle(e);return [c.fontSize,c.lineHeight,c.paddingLeft,c.paddingRight,c.letterSpacing,c.fontFamily,e.clientWidth,Math.round(e.getBoundingClientRect().left),Math.round(e.getBoundingClientRect().top)]})()`, plain = await p.run(lines('#paperText'));
      await p.run(`paperText.scrollTop=40`); const top = await p.run(`paperText.scrollTop`); await p.click('#paperEdit'); assert.equal(await p.run('document.activeElement.id'), 'paperHand'); assert.deepEqual(await p.run(lines('#paperHand')), plain, 'the letters stay where they are'); assert.equal(await p.run(`paperHand.scrollTop`), top, 'and so does the place'); await look('paper-hand');
      await p.run(`paperHand.setSelectionRange(paperHand.value.length,paperHand.value.length)`); await p.send('Input.insertText', {text: '岸邊有一隻白鷺。'}); await until(`/^你改過/.test(${says})`); await p.click('#paperEdit'); await until(`${now}==='5 / 5'`, 'it is a version of its own'); assert.ok(await p.run(`${words}.endsWith('白鷺。')`));
      // Taking the change back removes it again.
      await p.click('#paperEdit'); await p.run(`paperHand.value=${JSON.stringify(answers[3])};paperHand.dispatchEvent(new Event('input'))`); await p.click('#paperEdit'); await until(`${now}==='4 / 5'`, 'it is that version again, and the other one stays'); await p.click('#paperEdit'); await p.run(`paperHand.value+='岸邊有一隻白鷺。';paperHand.dispatchEvent(new Event('input'))`); await p.click('#paperEdit'); await until(`${now}==='5 / 5'`);
      // The way back of the phone makes it smaller, and stays on the page.
      const at = await p.run('location.href'); await p.run('history.back()'); await until(`paper.dataset.size==='some'`, 'smaller'); assert.equal(await p.run('location.href'), at);
      // After a reload: the same words, and version 2 in two presses.
      await sleep(900); await p.go(home); await until(`${now}==='5 / 5'&&${words}.endsWith('白鷺。')`, 'after a reload'); await turnTo(2); await until(`${words}===${JSON.stringify(NIGHT)}&&${now}==='2 / 5'`, 'version 2'); await look('paper-two');
      await p.click('#paperPrev'); await until(`${now}==='1 / 5'&&${words}===${JSON.stringify(BOAT)}`); assert.equal(await p.run('paperPrev.disabled'), true); await p.click('#paperNext'); await until(`${now}==='2 / 5'`);
      // The arrows of the keyboard turn them only when the versions have the focus.
      await p.run('paperNow.focus()'); await p.key('ArrowRight', 39); await until(`${now}==='3 / 5'`); await p.key('ArrowLeft', 37); await until(`${now}==='2 / 5'`);
      // He reads version 2 while another one is written: nothing moves, and the foot says when it is there.
      await engine({answer: FOG, pace: .03}); await p.click('#paperAgain'); await until(`/^補寫中/.test(${says})`); await p.click('#paperPrev'); await until(`${words}.length>150&&${now}==='5 / 6'`); await p.click('#paperPrev'); await p.click('#paperPrev'); await p.click('#paperPrev'); await until(`${now}==='2 / 6'`); await p.run('paperText.scrollTop=30'); const still = await p.run('paperText.scrollTop'); await engine({pace: 0}); await until(shown('#paperFresh'), 'the other one is there', 40000);
      assert.deepEqual(await p.run(`[${text('#paperFresh')},${words},paperText.scrollTop]`), ['6 寫好了 ›', NIGHT, still]); await look('paper-fresh'); await p.click('#paperFresh'); await until(`${now}==='6 / 6'&&${words}===${JSON.stringify(FOG)}`);
      // The sentence alone is the last row, and the picture is drawn with what is on the page.
      await turnTo(''); await until(`/^照你寫的畫/.test(${says})`, 'only what he wrote'); await look('paper-plain'); await p.click('#submit'); await until(finished(1)); assert.deepEqual(await p.run(`[data.jobs[0].prompt,!!data.jobs[0].options.expand]`), ['湖邊的一艘小木船', false]);
      // A finished picture brings all of them back.
      await p.run('restore(data.jobs[0])'); await until(`prompt.value==='湖邊的一艘小木船'`); await until(shown('#paperTurn'), 'its versions');
      if (await p.run(`paper.dataset.size==='line'`)) await p.click('#paperTitle'); await turnTo(5); await until(`${words}.endsWith('白鷺。')`, 'the one by hand'); await p.click('#submit'); await until(finished(2)); assert.ok(await p.run(`data.jobs[0].prompt.endsWith('白鷺。')&&data.jobs[0].options.typed==='湖邊的一艘小木船'`), 'drawn as it was changed'); assert.equal((await engine({})).asked.messages.length > 0, true);
      // A second page has the same versions.
      await p.run('restore(data.jobs[0])'); await until(`${now}==='5 / 6'`); await sleep(1200); const q = person(await browser.page(1440, 900, true)); await q.go(home); await q.run(`localStorage.removeItem('noctq.words')`); await q.go(home); await q.until(shown('#paper')); if (await q.run(`paper.dataset.size==='line'`)) await q.click('#paperTitle'); await q.until(`prompt.value==='湖邊的一艘小木船'&&${now}==='5 / 6'&&${words}.endsWith('白鷺。')`, 'the other page'); assert.deepEqual(q.problems, []); await look('paper-both'); if (shots) await q.shot(path.join(shots, 'paper-other.png')); await q.send('Page.close');
    },
    // Each picture of a set has its own words, and one version is all of them.
    async sets() {
      const now = text('#paperNow'), row = `[...document.querySelectorAll('#paperSet button')].map(b=>b.getAttribute('aria-label')+(b.getAttribute('aria-pressed')==='true'?' *':'')).join()`, prompts = `data.jobs.map(j=>j.prompt)`;
      await begin('湖邊的一艘小木船'); await p.phone(412, 836); await p.run(`quantity.value='3';quantity.oninput();varyWords.checked=true;varyWords.onchange?.()`); await engine({answer: BOAT}); await p.click('#writeFirst'); await until(`/^寫好了/.test(${says})`); await until(shown('#paperSet'), 'the pictures of the set'); assert.equal(await p.run(`document.querySelectorAll('#paperSet button').length`), 3); await every('paper-set');
      const own = await p.run(`noctqPaper.picked().v.texts.map(t=>!!t)`); assert.equal(own[0], true);
      // A change by hand is for the one that is shown.
      const last = own.filter(Boolean).length; await p.click(`#paperSet button:nth-child(${last})`); await until(`document.querySelector('#paperSet button:nth-child(${last})').getAttribute('aria-pressed')==='true'`); const before = await p.run(`JSON.stringify(noctqPaper.picked().texts)`);
      await p.click('#paperEdit'); await p.run(`paperHand.value+='岸邊有一隻白鷺。';paperHand.dispatchEvent(new Event('input'))`); await p.click('#paperEdit'); await until(`${now}==='2 / 2'`, 'a version'); const after = JSON.parse(await p.run(`JSON.stringify(noctqPaper.picked().texts)`)); assert.deepEqual(after.map((t, n) => t === JSON.parse(before)[n]), after.map((t, n) => n !== last - 1), 'only that one');
      // A picture whose words are not there gets them when it is its turn, and says so.
      if (own.length < 3) { await p.click('#paperSet button:nth-child(3)'); await until(`${words}==='輪到時才寫'`); }
      await p.click('#submit'); await until(finished(3), 'the set', 90000); const drawn = await p.run(prompts); assert.ok(drawn.slice(0, 3).includes(after[last - 1]), 'with the words as they were changed'); assert.equal(await p.run(`new Set(data.jobs.slice(0,3).map(j=>j.result.seed)).size`), 3, 'three seeds');
      // A hint is for every text of the set.
      await p.run('restore(data.jobs[2])'); await until(`!!noctqPaper.picked()?.v`, 'the set is back'); if (await p.run(`paper.dataset.size==='line'`)) await p.click('#paperTitle'); await p.run(`quantity.value='3';quantity.oninput()`); await engine({answer: NIGHT}); await p.type('#paperHint', '改成夜景'); await p.click('#paperAgain'); await until(`${now}==='3 / 3'&&/^寫好了/.test(${says})`, 'all of them are written again');
      const night = await p.run(`noctqPaper.picked().v.texts`); assert.ok(night.filter(Boolean).every(t => t.startsWith(NIGHT.slice(0, 20))), 'each of them'); assert.equal(night.filter(Boolean).length, after.filter(Boolean).length);
      // Three were written at once, and he changed the second one. All three are drawn from what stood there. One more picture is written from his sentence with his change.
      await begin('一碗拉麵'); await engine({answer: '第<number>種畫面：<scene>再說一次：<scene>'}); await p.run(`quantity.value='3';quantity.oninput()`); await p.click('#writeFirst'); await until(`noctqPaper.version()?.texts.filter(Boolean).length===3`, 'a text for each', 30000);
      await some(); await p.click('#paperSet button:nth-child(2)'); await hand('旁邊坐著外婆。'); await until(`${words}.endsWith('外婆。')&&/^你改過/.test(${says})`, 'his change'); const read = await p.run('noctqPaper.picked().texts'); assert.deepEqual([read.length, new Set(read).size], [3, 3], read.join(' / '));
      await p.run(`quantity.value='4';quantity.oninput()`); await p.click('#submit'); await until(finished(4), 'four pictures', 90000); const four = await p.run(`data.jobs.slice(0,4).sort((a,b)=>a.nth-b.nth).map(j=>j.prompt)`);
      assert.deepEqual(four.slice(0, 3), read, 'what he read is what is drawn'); assert.equal(new Set(four).size, 4); assert.equal(await p.run(`new Set(data.jobs.slice(0,4).map(j=>j.result.seed)).size`), 4, 'four seeds'); assert.match(JSON.stringify((await engine({})).asked.messages), /一碗拉麵。旁邊坐著外婆/, 'and his change reaches the fourth');
    },
    // Everything that belongs to the words of a picture stands in one place, in the order in which it comes to be. It is the same for a change.
    async place() {
      await begin('湖邊的一艘小木船，牆上寫著「晨光」'); await p.phone(412, 836); assert.equal(await p.run(text('#addsSays')), '畫面上會寫：晨光'); assert.equal(await p.run(text('#avoidOpen')), '＋ 不要出現');
      await p.click('#avoidOpen'); await until(shown('#negativeText'), 'the field, in its place'); await every('paper-avoid'); await p.type('#negativeText', '文字、浮水印'); await p.run(`negativeText.blur()`); await p.click('#avoidOpen'); await until(`!${shown('#negativeText')}&&${text('#avoidOpen')}==='不要出現：文字、浮水印'`, 'the line says it').catch(async e=>{throw Error(await p.run(`JSON.stringify([negativeText.value,avoidOpen.textContent,negativeBox.hidden,avoidOpen.checkVisibility(),innerWidth,desktop.className,document.activeElement?.id])`)+e.message);});
      await engine({answer: BOAT}); await p.click('#writeFirst'); await written(BOAT); assert.deepEqual(await p.run(`['#prompt','#addsRow','#paper','#setOpen'].map(q=>document.querySelector(q)).filter(e=>e.checkVisibility()).map(e=>e.getBoundingClientRect().top).every((t,i,a)=>!i||t>a[i-1])`), true, 'in the order in which it comes to be');
      // What really goes to the image model.
      await sentText(); await every('paper-sent'); const parts = await p.run(`[...document.querySelectorAll('#sentBody p')].map(e=>[e.querySelector('small').textContent,e.lastChild.textContent])`); assert.equal(parts[0][0], '補寫'); assert.ok(parts[0][1].startsWith(BOAT.slice(0, 20))); assert.ok(parts.some(x => x[0] === '不要出現' && x[1] === '文字、浮水印'), JSON.stringify(parts));
      assert.equal(await p.run(shown('#paperText')), false, 'in the place of the words');
      const full = parts.filter(x => !['不要出現', '還沒定'].includes(x[0])).map(x => x[1]).join(''); await p.click('#sentOpen'); await until(shown('#paperText')); assert.equal(await p.run(shown('#paperSent')), false, 'and it takes no room when it is shut'); await p.click('#submit'); await until(finished(1)); assert.ok(full.replace(/\s/g, '').includes((await p.run('data.jobs[0].prompt')).replace(/\s/g, '')), 'the same as was drawn');
      // A change: nothing is written by itself, and the pen is in the same place.
      await p.click('#canvasEdit'); await p.type('#prompt', '把船改成紅色'); await sleep(1600); assert.equal(await p.run(shown('#paper')), false, 'nothing by itself'); const pen = await p.run(`writeFirst.getBoundingClientRect().right<submit.getBoundingClientRect().left`); assert.equal(pen, true);
      await engine({answer: NIGHT}); await p.click('#writeFirst'); await written(NIGHT); await every('paper-change'); await p.type('#prompt', '把船改成藍色'); await until(`/^句子改了/.test(${says})`); await p.run('prompt.blur()'); await p.click('#paperPrev'); await until(`prompt.value==='把船改成紅色'`, 'one press brings the sentence back');
      await p.click('#submit'); await until(finished(2)); assert.deepEqual(await p.run(`[data.jobs[0].prompt,data.jobs[0].options.typed]`), [NIGHT, '把船改成紅色']);
      // None, once: the sentence is drawn as it is, and it comes back with one press.
      await p.click('#newPicture'); await p.type('#prompt', '一座木橋'); await p.click('#writeFirst'); await written(NIGHT); await p.click('#paperMore'); await until(shown('#paperMenu')); await look('paper-menu'); await p.click('text=不補寫'); assert.equal(await p.run('writesNow()'), false); await p.click('#undoArchive'); await until(`writesNow()&&/^寫好了/.test(${says})`, 'as before');
      await engine({answer: FOG}); await p.click('#paperMore'); await p.click('text=接著寫長一點'); await until(`${text('#paperNow')}==='2 / 2'&&/^寫好了/.test(${says})`, 'a longer one');
    },
    // Nothing that he typed or changed is lost, and no picture is drawn from words for another sentence.
    async kept() {
      const now = text('#paperNow'), NEW = '我想了很久才寫出來的新句子，貓在屋頂上看月亮';
      // Two versions of two sentences, and a third sentence that nothing was written for.
      await begin(); await p.phone(412, 836); await p.click('#writeFirst'); await written(BOAT); await p.type('#prompt', '夜裡的一艘小木船'); await p.run('prompt.blur()'); await engine({answer: NIGHT}); await p.click('#paperAgain'); await written(NIGHT);
      await p.type('#prompt', NEW); await p.run('prompt.blur()'); await some(); await p.click('#paperPrev'); await until(`${words}===${JSON.stringify(NIGHT)}`); await p.click('#paperPrev'); await until(`${now}==='1 / 3'&&prompt.value==='湖邊的一艘小木船'`, 'two presses'); await sleep(900);
      await p.go(home); await until(`${now}==='1 / 3'`, 'after a reload'); await some(); await p.click('#paperNow'); await until(shown('#paperList')); assert.match(await p.run(text('#paperList')), /你寫的句子，還沒補寫我想了很久/); await look('paper-mine'); await p.click('#paperNow');
      await p.click('#paperNext'); await p.click('#paperNext'); await until(`prompt.value===${JSON.stringify(NEW)}`, 'the third sentence is still there'); await p.click('#paperPrev'); await until(`prompt.value==='夜裡的一艘小木船'&&${words}===${JSON.stringify(NIGHT)}`);
      // Changed by hand, and changed again: both stay.
      await hand('第一次手改。'); await until(`${words}.endsWith('第一次手改。')`); await hand('第二次手改。'); await until(`${words}.endsWith('第二次手改。')`); await sleep(900); const sheet = await p.run('written.sheet'); assert.deepEqual((await versionsOf(sheet)).map(v => v.how), ['first', 'first', 'hand', 'hand'], 'each of them is a version');
      // Another version is written while he changes the older one, and the page is loaded again in the middle of it.
      await engine({answer: FOG, pace: .15}); await p.click('#paperAgain'); await until(`/^補寫中/.test(${says})`); await p.click('#paperPrev'); await until(`${words}.endsWith('第二次手改。')`); await hand('重新載入前加的。'); await sleep(900); await p.go(home); await until(`${words}.endsWith('重新載入前加的。')`, 'he still looks at his own words'); await engine({pace: 0}); await until(`!noctqPaper.picked()?.run&&!written.run`, 'it ends', 40000); await sleep(300); assert.ok((await p.run(words)).endsWith('重新載入前加的。'), 'and nothing took their place'); assert.ok((await versionsOf(sheet)).some(v => v.texts[0].endsWith('重新載入前加的。')));
      // He types another sentence while it is written. The words are not for that one: not here, not on another device, and not after a reload.
      await p.click('#promptClear'); await p.type('#prompt', '湖邊的一艘小木船'); await engine({answer: BOAT, pace: .12}); await p.click('#writeFirst'); await until(`/^補寫中/.test(${says})&&${words}.length>6`); await p.type('#prompt', '一隻狗在海邊奔跑'); await until(`${text('#paperNote')}.startsWith('給改之前的句子')||paper.dataset.size==='line'`); await sleep(1200);
      const q = person(await browser.page(1440, 900, true)); await q.go(home); await q.until(`prompt.value==='一隻狗在海邊奔跑'&&/^補寫中/.test(${says})`, 'the other device'); assert.deepEqual(await q.run(`[!!noctqPaper.picked()?.run,!!noctqPaper.take(1).writing]`), [false, false]); await q.send('Page.close');
      await p.go(home); await until(`/^補寫中/.test(${says})`, 'after a reload'); assert.equal(await p.run('!!noctqPaper.picked()?.run'), false); const n = await p.run('data.jobs.length'); await p.click('#submit'); await sleep(500); await engine({answer: FOG, pace: 0}); await until(`data.jobs.length>${n}&&data.jobs[0].status==='done'&&!isBusy()`, 'drawn', 60000); assert.deepEqual(await p.run('[data.jobs[0].options.typed,data.jobs[0].prompt]'), ['一隻狗在海邊奔跑', FOG]); p.problems.length = 0;
    },
    // What is sent empties the box, and every finished picture brings back the words that it was drawn from.
    async sent() {
      await begin(); await p.phone(412, 836); await p.click('#writeFirst'); await written(BOAT);
      // Changed by hand, and a press at once.
      await some(); await p.run('paperEdit.click()'); await p.run(`paperHand.value+='我加的字。';paperHand.dispatchEvent(new Event('input'))`); await p.click('#submit'); await until(finished(1)); assert.deepEqual(await p.run(`[prompt.value,/草稿已保留/.test(document.querySelector('#toast').textContent),data.jobs[0].prompt.endsWith('我加的字。')]`), ['', false, true]);
      // The writing ends while the job is on its way.
      await p.click('#newPicture'); await p.type('#prompt', '一座木橋'); await engine({answer: NIGHT, pace: .02}); await p.click('#writeFirst'); await until(`/^補寫中/.test(${says})`); await hold('/api/jobs', 2500); await p.click('#submit'); await engine({pace: 0}); await until(finished(2), 'the second one', 60000); await hold('', 0); assert.deepEqual(await p.run(`[prompt.value,/草稿已保留/.test(document.querySelector('#toast').textContent),data.jobs[0].prompt]`), ['', false, NIGHT]);
      // A set without a look at the card: each picture brings back its own words.
      await p.click('#newPicture'); await p.type('#prompt', '湖邊的一艘小木船'); await engine({answer: BOAT}); await p.run(`quantity.value='3';quantity.oninput();varyWords.checked=true;varyWords.onchange?.()`); await p.click('#submit'); await until(finished(5), 'a set', 90000);
      for (const n of [0, 1, 2]) { const job = await p.run(`(()=>{const j=data.jobs[${n}];return {id:j.id,prompt:j.prompt,version:j.options.version}})()`); assert.ok(job.version, 'it names a version'); await p.run(`restore(data.jobs[${n}])`); await until(`noctqPaper.picked()?.texts?.[written.nth??0]===${JSON.stringify(job.prompt)}`, 'the words of picture ' + n); }
      // The numbers stay beside the text that is really sent, and it is the one of the picture that is chosen.
      await p.run(`quantity.value='3';quantity.oninput()`); await some(); await p.click('#paperSet button:nth-child(2)'); await hand('只有第二張有這句。'); await sentText(); assert.ok(await p.run(`${text('#sentBody')}.includes('只有第二張有這句。')&&${shown('#paperSet')}`)); await look('paper-sent-second'); await calm('the text of the second one'); await p.click('#paperSet button:nth-child(1)'); await until(`!${text('#sentBody')}.includes('只有第二張有這句。')&&!document.querySelector('#paperSent').classList.contains('waits')`, 'the first one'); await p.click('#sentOpen');
      // A picture whose version does not have its words, as an older state of this page wrote it.
      const sheet = 'a'.repeat(32), v = 'b'.repeat(32); await p.run(`fetch('/api/words/${sheet}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({id:'${v}',how:'first',sentence:'一座橋',typed:'一座橋',texts:['橋的第一份字，石頭砌成。',null]})}).then(r=>r.ok)`);
      await p.run(`restore({...data.jobs[0],prompt:'第二張自己寫的字，木頭做的橋。',options:{...data.jobs[0].options,typed:'一座橋',sheet:'${sheet}',version:'${v}'}})`); await until(`prompt.value==='一座橋'&&!!written&&!written.of`, 'its own words'); await some(); assert.equal(await p.run(words), '第二張自己寫的字，木頭做的橋。'); assert.equal(await p.run(`noctqPaper.picked().texts[0]`), '第二張自己寫的字，木頭做的橋。', 'they would be drawn again'); assert.equal((await versionsOf(sheet)).length, 2);
      // The change of a picture: nothing is said about writing when nothing will be written.
      await p.run(`promptClear.click();studio.show(data.jobs[0])`); await p.click('#canvasEdit'); await p.type('#prompt', '把橋改成紅色'); await engine({answer: NIGHT}); await p.click('#writeFirst'); await written(NIGHT); await p.type('#prompt', '把橋改成藍色'); await p.run('prompt.blur()'); await until(`${says}==='句子改了，會照原句改'`, 'it says what will be drawn'); await look('paper-as-typed'); await calm('another sentence for a change');
    },
    // 清空 and ×, also at the wrong moment.
    async gone() {
      await begin('一座石橋'); await p.phone(412, 836); await p.click('#writeFirst'); await written(BOAT); await sleep(1000); const sheet = await p.run('written.sheet'), clock = ms => p.run(`(()=>{const now=Date.now.bind(Date);Date.now=()=>now()+${ms};})()`);
      await p.click('#promptClear'); await sleep(3500); await clock(65000); await sleep(1500); assert.equal((await versionsOf(sheet)).length, 1, 'as long as 復原 can bring it back'); await p.type('#prompt', '完全不同的一句'); await sleep(1500); await clock(65000); for (let n = 0; n < 40 && (await versionsOf(sheet)).length; n++) await sleep(200); assert.deepEqual(await versionsOf(sheet), [], 'and then they go');
      // × before the workbench has heard of the writing.
      const chats = (await engine({pace: .05})).chats; await hold('/api/writing', 2000); await p.click('#writeFirst'); await sleep(300); await p.click('#paperStop'); await until(`!${shown('#paper')}&&/還沒有寫好的句子/.test(document.querySelector('#toast').textContent)`, 'it is stopped, and says so', 20000); await sleep(600); assert.deepEqual([(await engine({})).chats, await p.run('data.writing??null')], [chats, null]); await hold('', 0);
      // One short sentence is worth keeping.
      await engine({answer: FOG, pace: .08}); await p.click('#writeFirst'); await until(`${words}.length>=34`); await p.click('#paperStop'); await until(`/^停在這裡/.test(${says})`); assert.equal(await p.run(words), FOG.slice(0, FOG.indexOf('。') + 1));
      // 清空 while it is written: the island leads back to it, or stops it.
      await p.click('#promptClear'); await p.type('#prompt', '月光下的小船'); await engine({answer: BOAT, pace: .15}); await p.click('#writeFirst'); await until(`/^補寫中/.test(${says})&&${words}.length>4`); await p.click('#promptClear'); await until(`/補寫/.test(${text('#islePill')})`); await p.click('#islePill'); await until(`[...document.querySelectorAll('#isleSheet button')].some(b=>/停止補寫/.test(b.textContent))`, 'a stop'); await look('paper-island-stop'); await p.run(`[...document.querySelectorAll('#isleSheet button')].find(b=>/回到補寫/.test(b.textContent)).click()`); await until(`prompt.value==='月光下的小船'&&/^補寫中/.test(${says})`, 'the sentence is back');
      // The same when he wrote something else meanwhile. That sentence is not lost either.
      await p.click('#promptClear'); await p.type('#prompt', '另一句，一座塔'); await p.run('prompt.blur()'); await sleep(300); await p.click('#islePill'); await p.run(`[...document.querySelectorAll('#isleSheet button')].find(b=>/回到補寫/.test(b.textContent)).click()`); await until(`prompt.value==='月光下的小船'&&noctqPaper.picked()?.run`); assert.equal(await p.run('written.mine[0].text'), '另一句，一座塔');
      await p.click('#promptClear'); await sleep(300); await p.click('#islePill'); await p.run(`[...document.querySelectorAll('#isleSheet button')].find(b=>/停止補寫/.test(b.textContent)).click()`); await until(`!data.writing&&noctqPaper.going()===null`, 'the engine is free', 20000); assert.equal((await engine({})).busy, 0);
    },
    // What the writer does stands there at every moment, and nothing moves while one reads.
    async says() {
      const tops = `(()=>{window.log=[];const f=()=>{const r=q=>Math.round(document.querySelector(q).getBoundingClientRect().top),v=[r('#prompt'),r('#paper'),r('#paperText')].join();if(log.at(-1)!==v)log.push(v);window.raf=requestAnimationFrame(f)};f()})()`, moves = () => p.run('(()=>{cancelAnimationFrame(raf);return log;})()');
      for (const [as, w, h] of [['412x836', 412, 836], ['1440x900', 1440, 900]]) {
        if (w > 1000) { await p.touch(false); await p.size(w, h); } await begin('湖邊的一艘小木船' + as); if (w < 1000) await p.phone(w, h);
        await engine({answer: BOAT, pace: .03}); await p.click('#writeFirst'); await until(`/^補寫中/.test(${says})&&${words}.length>20`); await until(`/[0-9]+ 秒/.test(${text('#paperNote')})`, 'the seconds'); await sleep(300); await p.run(tops); await engine({pace: .001}); await written(BOAT); await sleep(500); const seen = await moves(); assert.equal(seen.length, 1, 'nothing moves at the end at ' + as + ': ' + seen); assert.match(await p.run(text('#paperNote')), /[0-9]+ 秒/, 'who wrote it and how long it took');
      }
      // The keyboard focus stays in the card. (1440x900)
      await engine({answer: NIGHT}); await p.click('#paperAgain'); await written(NIGHT); for (let n = 0; n < 4 && !await p.run('paperPrev.disabled'); n++) { await p.run('paperPrev.focus();paperPrev.click()'); await sleep(300); } assert.equal(await p.run('paperPrev.disabled'), true, 'the first one'); assert.equal(await p.run('document.activeElement.id'), 'paperNow', 'not lost with the button that went'); await p.phone(412, 836);
      // Several rounds, and the texts of a set.
      await engine({answer: BOAT, pace: .02}); await p.run(`quantity.value='3';quantity.oninput();varyWords.checked=true;varyWords.onchange?.()`); await p.click('#promptClear'); await p.type('#prompt', '三隻鳥'); await p.click('#writeFirst'); await until(`/^補寫第 2 份，共 3 份/.test(${says})`, 'which one it writes', 30000);
      const pressed = `[...document.querySelectorAll('#paperSet button')].findIndex(b=>b.getAttribute('aria-pressed')==='true')+1`; await until(`${pressed}===2&&${words}.length>4&&${words}.length<${BOAT.length - 20}`, 'the card goes along to its letters'); await look('paper-set-live'); await calm('a set on its way');
      await p.click('#paperSet button:nth-child(3)'); await until(`${pressed}===3&&/^等待中$/.test(${words})&&/^補寫第 2 份/.test(${says})`, 'one that is not begun says so'); await p.click('#paperSet button:nth-child(1)'); await until(`/^補寫第 3 份，共 3 份/.test(${says})`, 'the third text', 30000); await engine({pace: .2}); await sleep(400); assert.deepEqual(await p.run(`[${pressed},!!document.querySelector('#paperText>.writes:not([hidden])')]`), [1, false], 'it stays at the one that he chose');
      await p.click('#paperSet button:nth-child(3)'); await until(`${pressed}===3&&${words}.length>4&&!!document.querySelector('#paperText>.writes:not([hidden])')`, 'and goes along again'); await large('130%'); await p.phone(360, 740); await sleep(500); assert.deepEqual(await p.run(`(e=>[['#paperSays','#paperNote'].every(q=>(e=>e.scrollWidth<=e.clientWidth+1)(document.querySelector(q))),/^補寫第 3 份，共 3 份/.test(e.textContent)])(document.querySelector('#paperSays'))`), [true, true], 'whole words in the head'); await look('paper-set-live-large'); await large(''); await p.phone(412, 836); await engine({pace: .001}); await until(`/^寫好了/.test(${says})`, 'the set', 30000); assert.equal(await p.run(pressed), 3, 'nothing moves at the end'); await engine({pace: 0}); await p.run(`quantity.value='1';quantity.oninput()`);
      // It fails: the whole reason, and what is drawn instead.
      await p.click('#promptClear'); await p.type('#prompt', '一座藍色的橋'); await engine({answer: '太短'}); await p.click('#writeFirst'); await until(`/^沒寫成/.test(${says})`); assert.equal(await p.run(text('#paperNote')), '送出時會再寫一次'); assert.ok(await p.run(`(()=>{const e=document.querySelector('#paperSays');return e.scrollWidth<=e.clientWidth&&e.scrollHeight<=e.clientHeight+1})()`), 'nothing is cut off');
      await engine({answer: BOAT}); await p.click('#paperAgain').catch(() => p.click('#writeFirst')); await written(BOAT); await engine({fail: 500, why: '顯示卡的記憶體不夠，模型沒有載入'}); await some(); await p.click('#paperAgain'); await until(`/^沒寫成/.test(${says})`); assert.equal(await p.run(text('#paperNote')), '送出時照這一版畫'); await every('paper-wrong');
      // A picture that could not have words of its own says so below it, with one press to try again.
      await p.click('#promptClear'); await p.type('#prompt', '燈塔旁的海'); await p.click('#submit'); await until(finished(1)); await until(`${shown('#unwritten')}&&/已用原句生圖/.test(${text('#unwritten')})&&${text('#canvasRedraw')}==='再寫一次'`, 'below the picture'); await look('paper-unwritten'); await tidy('a picture without words'); assert.deepEqual(await p.run(OVERLAPS), []);
      await engine({fail: 0, answer: FOG}); await p.click('#canvasRedraw'); await until(finished(2)); assert.equal(await p.run('data.jobs[0].prompt'), FOG); await until(`!${shown('#unwritten')}`);
      // Words that are written ahead: the page says so before the first letter.
      await p.click('#newPicture'); await engine({answer: NIGHT, delay: 2.5, pace: .01}); await p.run(`aheadCheck.checked=true;aheadCheck.dispatchEvent(new Event('change'))`); await p.type('#prompt', '港口的紅色漁船'); await until(`/^先寫著 · (載入|正在想)/.test(${says})&&${shown('#paper')}`, 'while the model reads', 20000); await until(`/^先寫好了/.test(${says})`, 'and then they are there', 30000); await engine({delay: 0});
      // A phone that lies on its side: the versions stand in the head.
      await engine({answer: BOAT}); await p.click('#writeFirst'); await some(); await p.click('#paperAgain'); await written(BOAT); await p.phone(844, 390); await until(`/^[0-9] \\/ [0-9]$/.test(${text('#paperNow')})&&${shown('#paperNow')}&&paperNow.closest('#paperHead')`, 'in the head'); await look('paper-turned'); await calm('turned'); await p.click('#paperPrev'); await until(`${words}===${JSON.stringify(NIGHT)}`, 'one press'); await p.phone(412, 836); await until(`!!paperNow.closest('#paperFoot')`); p.problems.length = 0;
    },
    // What was not written is told with its reason, and no other text stands in its place.
    async broke() {
      const four = `quantity.value='4';quantity.oninput();varyWords.checked=true;varyWords.onchange?.()`, OWN = '第<number>種畫面：<scene>再說一次：<scene>', note = text('#paperNote'), again = `paperAgain.title`, nth = n => p.click(`#paperSet button:nth-child(${n})`);
      // The model fails at the third text of four.
      await begin('一碗拉麵'); await p.phone(412, 836); await p.run(four); await engine({answer: OWN, pace: .03}); await p.click('#writeFirst'); await until(`/^補寫第 2 份，共 4 份/.test(${says})`, 'the second text', 30000); await engine({fail: 500, why: '顯示卡的記憶體不夠'});
      await until(`/^寫好 2 \\/ 4 份，第 3、4 份沒寫成：./.test(${says})`, 'how much of it is there, and why', 30000); await engine({fail: 0, pace: 0}); assert.deepEqual(await p.run(`[${note},${again}]`), ['輪到時會再寫', '再寫一次']); assert.ok((await p.run(words)).length > 20, 'what was written is there to read');
      await every('paper-broke'); await nth(3); await until(`${words}==='輪到時才寫'`); await p.click('#submit'); await until(finished(4), 'the others are written then', 90000); assert.equal(await p.run(`new Set(data.jobs.slice(0,4).map(j=>j.prompt)).size`), 4); p.problems.length = 0;
      // Stopped at the third one, after a version for another sentence: that one's text is not shown for the fourth picture.
      await begin(); await p.run(four.replace("'4'", "'1'")); await p.click('#writeFirst'); await written(BOAT); await p.type('#prompt', '一碗熱湯'); await p.run(four); await engine({answer: OWN, pace: .03}); await p.click('#writeFirst'); await until(`/^補寫第 3 份，共 4 份 · [0-9]/.test(${says})`, 'the third text', 40000); await p.click('#paperStop'); await until(`!noctqPaper.picked()?.run`, 'it stops'); await engine({pace: 0});
      await some(); await nth(4); await until(`${words}==='輪到時才寫'`, 'nothing of the older one'); assert.deepEqual(await p.run(`[${says},${note}]`), ['第 4 張還沒寫', '']); await look('paper-not-yet'); await calm('a picture without words'); await nth(1); assert.match(await p.run(says), /^停在這裡 · [0-9]+ 字/);
      // A wish that makes all of them the same: the card says so, and so does the picture.
      await begin('一碗湯麵'); await p.run(four); await engine({answer: OWN}); await p.click('#writeFirst'); await until(`noctqPaper.version()?.texts.filter(Boolean).length===4`, 'four texts', 40000); await engine({answer: NIGHT}); await some(); await p.type('#paperHint', '改成夜晚'); await p.click('#paperAgain'); await until(`!noctqPaper.picked()?.run&&${words}===${JSON.stringify(NIGHT)}`, 'the same four times', 40000);
      assert.match(await p.run(note), /^第 [2-4、]+ 張太像/); await every('paper-alike', async () => {}, SIZES.slice(0, 2)); const before = await p.run('data.jobs.length'); await p.click('#submit'); await until(finished(before + 4), 'the set', 90000); assert.ok(await p.run(`data.jobs.slice(0,4).some(j=>/幾乎一樣/.test(j.options.same_note??''))`), 'told with the picture as well');
      // The first writing of a sentence failed: the pen that began it begins it again, and the presses change nothing else.
      await begin('一座藍色的橋'); await p.run(four.replace("'4'", "'1'")); await engine({fail: 500, why: '顯示卡的記憶體不夠'}); const pen = `writeFirst.title`; await p.click('#writeFirst'); await until(`/^沒寫成/.test(${says})&&${pen}==='再寫一次'`, 'the pen says it'); await look('paper-pen');
      for (let n = 0; n < 2; n++) { await hold('/api/writing', 100); await p.run(`window.asks=0;{const held=fetch;window.fetch=(u,o)=>{if(u==='/api/writing')asks++;return held(u,o);};}`); await p.click('#writeFirst'); await until(`asks===1&&/^沒寫成/.test(${says})&&!writeFirst.disabled`, 'it is asked again'); }
      await engine({fail: 0}); await p.click('#writeFirst'); await written(BOAT); assert.deepEqual(await p.run(`[paper.dataset.size,${pen}]`), ['some', '收起補寫']); p.problems.length = 0;
    },
    // The sentence, the wish and what must not appear: the page says what will be done with them, and drops none of them.
    async turned() {
      const hint = `[paperHint.checkVisibility({visibilityProperty:true}),paperHint.value,paperAgain.title]`, asked = async () => JSON.stringify((await engine({})).asked.messages);
      await begin(); await p.phone(412, 836); await p.click('#writeFirst'); await written(BOAT); await some(); await p.type('#paperHint', '改成清晨'); await p.type('#prompt', '湖邊的一艘小木船，旁邊有兩隻狗'); await p.run('prompt.blur()'); await until(`${says}==='句子改了，會重寫'`);
      assert.deepEqual(await p.run(hint), [false, '改成清晨', '再寫一次'], 'no wish for words of another sentence'); await look('paper-wish-kept'); await engine({answer: FOG}); await p.click('#paperAgain'); await written(FOG); assert.deepEqual(await p.run(hint), [true, '改成清晨', '照這樣重寫'], 'and it is not lost');
      await engine({answer: NIGHT}); await p.click('#paperAgain'); await written(NIGHT); const told = await asked(); assert.ok(told.includes('改成清晨') && told.includes(FOG.slice(0, 20)) && !told.includes(BOAT.slice(0, 20)), 'it goes on from the words of this sentence'); assert.equal(await p.run('paperHint.value'), '');
      // While words come ahead there is nothing yet that a wish could go on from.
      await engine({answer: FOG, pace: .04}); await p.run(`aheadCheck.checked=true;aheadCheck.dispatchEvent(new Event('change'))`); await p.type('#prompt', '湖邊的一艘小木船，旁邊有三隻狗'); await p.run('prompt.blur()'); await until(`paper.dataset.kind==='coming'&&${words}.length>5`, 'they come', 30000); assert.equal((await p.run(hint))[0], false); await engine({pace: 0}); await until(`/^先寫好了/.test(${says})`, 'they are there', 30000); assert.equal((await p.run(hint))[0], true);
      await p.type('#paperHint', '改成傍晚'); await engine({answer: NIGHT}); await p.click('#paperAgain'); await written(NIGHT); assert.ok((await asked()).includes(FOG.slice(0, 20)), 'from the words on the page');
      // What must not appear: the row is the heading of its field, and the field goes with the picture. Words that were written ahead heard of it.
      const heads = `[...document.querySelectorAll('#form *')].filter(e=>!e.children.length&&e.checkVisibility()&&/不要出現/.test(e.textContent)).length`, field = shown('#negativeText'); await p.click('#avoidOpen'); await until(field); await p.type('#negativeText', '釣魚的人'); assert.deepEqual(await p.run(`[${text('#avoidOpen')},${heads},${shown('#negativeHint')}]`), ['不要出現 · 已修改', 1, true]); await every('paper-heading');
      await p.click('#promptClear'); await engine({answer: BOAT}); await p.type('#prompt', '月光下的湖'); await until(`/^先寫好了/.test(${says})`, 'ahead again', 30000); await p.run('prompt.blur()'); await p.click('#submit'); await until(finished(1)); assert.equal(await p.run(field), false, 'shut for the next picture'); const {sheet, version} = await p.run('data.jobs[0].options'); assert.equal((await versionsOf(sheet)).find(v => v.id === version)?.avoid, '釣魚的人');
      await p.click('#newPicture').catch(() => {}); await p.click('#avoidOpen'); await until(field); await p.run('restore(data.jobs[0])'); await until(`prompt.value==='月光下的湖'&&!${field}&&${text('#avoidOpen')}==='不要出現：釣魚的人'`, 'the line says it, once'); assert.equal(await p.run(heads), 1); await p.run(`aheadCheck.checked=false;aheadCheck.dispatchEvent(new Event('change'))`);
      // A change of a picture: other exclusions mean other words. The card and the line say so with the first letter.
      await p.run(`promptClear.click();studio.show(data.jobs[0])`); await p.click('#canvasEdit'); await p.type('#prompt', '加一條紅色圍巾'); await p.click('#avoidOpen'); await p.type('#negativeText', '筷子'); await engine({answer: NIGHT}); await p.click('#writeFirst'); await written(NIGHT); await hand('船上有一條圍巾。'); await until(`/^你改過/.test(${says})`); await p.run('history.back()'); await until(field, 'smaller, and the field is there again');
      await p.type('#negativeText', '文字'); assert.equal(await p.run('document.activeElement.id'), 'negativeText'); assert.equal(await p.run(says), '不要出現改了，會重寫', 'the real reason, at once'); await p.run('negativeText.blur()'); await look('paper-avoid-changed'); await calm('other exclusions'); await p.click('#avoidOpen'); await until(`${text('#avoidOpen')}==='不要出現：文字'`);
      await p.click('#avoidOpen'); await p.type('#negativeText', '筷子'); await until(`/^你改過/.test(${says})`, 'the same ones as before: his words are there again');
      // The style that the sentence names is on the buttons only as long as it is named.
      const art = `[homeArt.title,document.querySelector('#artMenu summary').title]`; await p.click('#modeNew').catch(() => p.click('#newPicture')); await p.type('#prompt', '湖邊小船，水彩風格'); await until(`${art}.every(x=>x==='畫風：水彩')`, 'the style is named'); await look('paper-style-named'); await p.type('#prompt', '湖邊小船'); assert.deepEqual(await p.run(art), ['畫風', '畫風'], 'and not any more'); assert.equal(await p.run('artNow()'), null);
    },
    // The narrow panel of a computer, and the pencil there.
    async wide() {
      await p.touch(false); await p.size(1440, 900); await begin('湖邊的一艘小木船'); await p.click('#writeFirst'); await written(BOAT); await some(); assert.deepEqual(await p.run(`[${shown('#paperEdit')},paperEdit.title]`), [true, '改這些字']); await look('paper-pencil'); await p.click('#paperEdit'); assert.equal(await p.run('document.activeElement.id'), 'paperHand'); await p.click('#paperEdit');
      await p.click('#submit'); await until(finished(1)); await p.click('#canvasEdit'); await p.type('#prompt', '把船改成紅色'); await p.run(`quantity.value='4';quantity.oninput()`); await sleep(300); const line = `(()=>{const e=document.querySelector('#setWords'),r=document.createRange();r.selectNodeContents(e);return [e.innerText.trim(),r.getBoundingClientRect().width<=e.clientWidth+1,e.checkVisibility()];})()`;
      assert.deepEqual(await p.run(line), ['4 張', true, true], 'the number is there to read'); await look('paper-number'); await calm('a change of four pictures', false); await p.click('#writeFirst'); await written(BOAT); assert.equal(await p.run(shown('#paperEdit')), true); await look('paper-number-written'); await calm('with its words', false); await p.phone(412, 836); await sleep(200); assert.match((await p.run(line))[0], /4 張$/);
    },
    // The connection breaks, the page is loaded again, the workbench goes: the words are still there.
    async away() {
      // The stream of a writing breaks, as on a phone that goes into another room.
      await begin(); await p.phone(412, 836); await p.run(`(()=>{const real=window.fetch;let broken=false,tell=()=>{},cut=new Promise(f=>{tell=f;});window.cutOff=on=>{broken=on;if(on)tell();else cut=new Promise(f=>{tell=f;});};
        window.fetch=async(url,o)=>{if(!String(url).startsWith('/api/writing/'))return real(url,o);if(broken)throw new TypeError('cut');const r=await real(url,o),from=r.body.getReader(),mine=cut;return new Response(new ReadableStream({async pull(c){const x=await Promise.race([from.read(),mine.then(()=>null)]);if(!x){c.error(new TypeError('cut'));void from.cancel();}else if(x.done)c.close();else c.enqueue(x.value);}}),{status:r.status});};})()`);
      await engine({pace: .06}); await p.click('#writeFirst'); await until(`/^補寫中/.test(${says})&&${words}.length>8`);
      const had = await p.run(words); await p.run('cutOff(true)'); await until(`/^連線中斷/.test(${says})`, 'it says so'); await look('paper-offline'); assert.ok((await p.run(words)).startsWith(had), 'what was there stays'); assert.equal(await p.run('submit.disabled'), false); await p.run('cutOff(false)'); await until(`/^補寫中/.test(${says})&&${words}.length>${had.length + 6}&&${words}.startsWith(${JSON.stringify(had)})`, 'it goes on where it is', 20000);
      // A reload in the middle.
      await p.go(home); await until(`/^補寫中/.test(${says})&&${words}.length>${had.length}`, 'after a reload'); await engine({pace: .001}); await written(BOAT); assert.equal(await p.run(words), BOAT);
      // He types in the sentence while it is written. No letter is lost, and the text is a version.
      await engine({answer: NIGHT, pace: .04}); await p.click('#paperAgain'); await until(`/^補寫中/.test(${says})`); await p.type('#prompt', '湖邊的一艘小木船和一隻狗'); await engine({pace: .001}); await until(`!noctqPaper.picked()?.run&&/^(句子改了|寫好了)/.test(${says})`, 'it ends beside it', 40000); assert.equal(await p.run('prompt.value'), '湖邊的一艘小木船和一隻狗'); await p.run('prompt.blur()'); await until(shown('#paperTurn')); assert.match(await p.run(text('#paperNow')), /2$/); await p.click('#paperPrev'); await until(`prompt.value==='湖邊的一艘小木船'`);
      // 清空, and back within the minute.
      await p.click('#promptClear'); await until(`prompt.value===''&&!${shown('#paper')}`); await p.click('#promptBack'); await until(`prompt.value==='湖邊的一艘小木船'&&${shown('#paper')}`, 'with its versions');
      if (process.env.NOCTQ_DEV) return;
      // The workbench goes away in the middle. What it had not finished is lost, and the page says so.
      await engine({pace: .3}); await p.click('#paperTitle').catch(() => {}); if (!await p.run(shown('#paperAgain'))) await p.click('#paperTitle'); await p.click('#paperAgain'); await until(`/^補寫中/.test(${says})`); const note = async name => { fs.writeFileSync(path.join(folder, name), ''); while (fs.existsSync(path.join(folder, name))) await sleep(100); };
      await note('stop'); await until(`/^連線中斷/.test(${says})`); await note('start'); await until(`/^工作台重新啟動/.test(${says})`, 'it says that this one is lost', 60000); await look('paper-restart'); assert.ok(await p.run(`${words}.length>20&&!!noctqPaper.picked()?.v`), 'the version before is still there'); p.problems.length = 0;
    },
  };
}
