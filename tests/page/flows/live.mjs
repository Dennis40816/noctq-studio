import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, shut, side, text, p, isle, tidy, phones, training} from '../kit.mjs';

export default {
  // A training takes an hour or more. The answers of the workbench are made up here, the page and its clock are real.
  async live() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(1100); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `live-${name}.png`)); } };
    const read = id => p.run(text(id)), said = (id, words) => p.until(`${words}.test(${text(id)})`, `${id} says ${words}`);
    const trials = await training('base.png', 'small.png');
    for (const n of [1, 2, 3, 4, 5]) fs.copyFileSync(path.join(folder, n % 2 ? 'base.png' : 'photo.png'), path.join(trials, `${n}.png`));
    const began = Date.now() / 1000 - 1200, curve = Array.from({length: 42}, (_, i) => [i * 10 + 1, .09 + .06 * Math.exp(-i / 12) + .008 * Math.sin(i * 2.3)]);
    const go = run => p.run(`window.run=${JSON.stringify(run)}`);
    // It writes first and trains after that. Every page says so, also one that did not begin it, and only while that is true.
    await p.click('#trainStraight'); await p.until(`${text('#trainGo')}==='寫描述並訓練 · 2 張'`);
    const writing = {step: 'describe', whole: true, phase: null, done: 1, total: 4, left: 60, after: 0, began: began - 600, text: '正在替 small.png 寫描述', curve: []};
    await go(writing); await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await said('#trainNote', '/寫完會接著訓練。$/'); await tidy('it writes and will train'); await look('writing');
    // One picture takes a while. The page shows which one it is, and something on it moves every second.
    const clock = text('#trainClock'), doing = `[...document.querySelectorAll('.train-card.doing')].map(c=>c.querySelector('.train-pair img').alt).join()`;
    assert.deepEqual([await p.run(shown('#trainSpin')), await p.run(shown('#trainClock')), await p.run(doing)], [true, false, '']);
    await go({...writing, began: began - 500, left: null, file: 'small.png', since: Date.now() / 1000 - 5, usual: null}); await p.until(`/^這張 \\d+ 秒 · 第一張要先載入模型，做完才知道還要多久$/.test(${clock})`, 'nobody knows yet how long it takes');
    assert.equal(await p.run(doing), 'small.png'); const second = await p.run(clock); await p.until(`${clock}!==${JSON.stringify(second)}`, 'the seconds go on');
    await go({...writing, left: 400, file: 'base.png', since: Date.now() / 1000 - 30, usual: 60}); await p.until(`/^這張 \\d+ 秒 · 全部還要約 \\d+ 分 \\d\\d 秒，預計 .*\\d\\d:\\d\\d 完成$/.test(${clock})`, 'how long it takes and when it ends');
    assert.equal(await p.run(doing), 'base.png'); assert.match(await p.run(text('.doing .train-doing')), /^\d+ 秒$/);
    await p.click('.doing .train-pair'); await p.until(`/^正在寫描述 · \\d+ 秒$/.test(${text('#picBusy')})&&document.querySelector('#picDeeds').hidden`, 'the large view tells it too');
    await tidy('the large view while words are written'); await look('describing-large');
    await p.click('#picNext'); await p.until(`document.querySelector('#picBusy').hidden&&!document.querySelector('#picDeeds').hidden`, 'another one can be asked for meanwhile'); await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open&&!document.querySelector('#picPhoto').hasAttribute('src')`);
    const part = await p.run(`document.querySelector('#trainBar').value`); assert.ok(part > 1.4 && part < 2, 'the bar moves within one picture: ' + part);
    await tidy('one picture is being described'); await look('describing');
    await go({...writing, left: 400, file: 'base.png', since: Date.now() / 1000 - 400, usual: 60}); await p.until(`/這張比較久，還在等模型$/.test(${clock})`, 'it says so when one takes much longer');
    await go({...writing, whole: false}); await p.until(`!/接著訓練/.test(${text('#trainNote')})`, 'one picture alone does not lead to it');
    await go(writing); await said('#trainNote', '/寫完會接著訓練。$/');
    await go({...writing, stopping: true}); await p.until(`!/接著訓練/.test(${text('#trainNote')})`, 'and a stop is a stop');
    // The training begins while somebody corrects the words. The page stays with them.
    await p.size(1366, 420); await p.click('.train-card:nth-child(2) textarea'); const place = `Math.round(document.activeElement.getBoundingClientRect().top)`, here = await p.run(place);
    await go({...writing, step: 'train', done: 0, total: 2, left: null, text: '正在替 base.png 去背'}); await p.until(`!document.querySelector('#trainLive').hidden`, 'the training is shown'); await sleep(400);
    assert.deepEqual([await p.run(`document.activeElement.matches('.train-card:nth-child(2) textarea')`), Math.abs(await p.run(place) - here) < 3, await read('#liveEnd')], [true, true, ''], 'nothing moves, and no end is told before it is known');
    await p.size(1366, 768); await tidy('the subjects before the training'); await look('subjects');
    await go({step: 'train', phase: 'ready', done: 0, total: 1000, left: 4600, after: 300, began: began + 1190, text: '正在準備訓練', curve: []});
    await said('#livePercent', '/^[01]%$/'); // The time that the words took is not a share of the training.
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await p.until(shown('#trainLive'), 'the run is shown'); assert.equal(await read('#liveTitle'), '正在準備訓練'); assert.match(await read('#liveLeft'), /^還要約 1 小時 2\d 分$/);
    assert.equal(await p.run(shown('#liveCurveBox')), false, 'no curve before the first steps'); await tidy('a run that gets ready'); await look('ready');
    await go({step: 'train', phase: 'train', done: 420, total: 1000, left: 1500, after: 300, began, text: '正在訓練', curve});
    await said('#liveTitle', '/^正在訓練 · 第 420 .+ 1000 步$/'); await said('#liveLeft', '/^還要約 30 分鐘$/');
    assert.match(await read('#livePercent'), /^(39|40)%$/, 'the share of the time, with the pictures at the end');
    assert.match(await read('#liveEnd'), /^預計 (明天 )?\d\d:\d[05] 完成，含試畫約 5 分鐘$/);
    assert.deepEqual(await p.run(`[...document.querySelector('#livePhases').children].map(x=>x.className+(x.getAttribute('aria-current')??''))`), ['past', 'step', '']);
    assert.deepEqual(await p.run(`[${shown('#trainBar')},${shown('#trainStop')},${shown('#trainGo')}]`), [false, true, false]); assert.match(await read('#trainNote'), /先讓你畫/);
    assert.equal(await p.run(`document.querySelector('#liveRing svg').getBoundingClientRect().width`), 112, 'the ring goes around its number');
    await tidy('a run'); await look('train'); await phones('a run');
    // An hour for which it let others draw is no part of the training. The workbench leaves it out, and the ring follows that.
    await go({step: 'train', phase: 'train', done: 100, total: 1000, left: 2700, after: 300, began: began - 1, elapsed: 330, text: '先讓出顯示卡，用完會自己接著練', curve}); await said('#livePercent', '/^(9|10)%$/');
    await go({step: 'train', phase: 'train', done: 300, total: 1000, left: 2700, after: 300, began: began - 1, elapsed: 1000, text: '正在訓練', curve}); await said('#livePercent', '/^2[45]%$/');
    await go({step: 'train', phase: 'train', done: 420, total: 1000, left: 1500, after: 300, began, text: '正在訓練', curve}); await said('#livePercent', '/^(39|40)%$/');
    // The steps come unevenly. The time left does not jump, and the ring never goes back.
    await go({step: 'train', phase: 'train', done: 424, total: 1000, left: 1590, after: 300, began, text: '正在訓練', curve});
    await said('#liveTitle', '/第 424/'); await sleep(1200); assert.match(await read('#liveLeft'), /^還要約 (30|29) 分鐘$/); assert.match(await read('#livePercent'), /^(39|40)%$/);
    // Pointing at the curve tells the error of that step. It stays on it while the training goes on, and at the sides stand the ends of the scale.
    const told = text('#liveCurveNow'), errorAt = n => `第 ${curve[n][0]} 步 · 誤差 ${curve[n][1].toFixed(3)}`, more = [...curve, [421, .095], [431, .09]], errors = curve.map(c => c[1]);
    const over = async (step, height = .5) => { const [x, y, w, h] = await p.run(`(()=>{const r=document.querySelector('#liveCurve').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()`); return {x: x + step / 1000 * w, y: y + height * h}; };
    const mouse = async (...at) => p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', ...await over(...at)}), spot = `document.querySelector('#liveSpot')`, spotAt = `[${spot}.hidden,${spot}.style.left].join()`;
    assert.deepEqual([await p.run(told), await read('#liveHigh'), await read('#liveLow'), await p.run(spotAt)], ['0.150 → 0.092', Math.max(...errors).toFixed(3), Math.min(...errors).toFixed(3), 'true,']);
    await mouse(203); await p.until(`${told}===${JSON.stringify(errorAt(20))}&&${spotAt}==='false,20.1%'`, 'the closest point'); await tidy('somebody points at the curve'); await look('curve');
    await go({step: 'train', phase: 'train', done: 431, total: 1000, left: 1560, after: 300, began, text: '正在訓練', curve: more}); await said('#liveTitle', '/第 431/'); assert.deepEqual([await p.run(told), await p.run(spotAt)], [errorAt(20), 'false,20.1%'], 'it is still the same step');
    await mouse(900); await p.until(`${told}==='第 431 步 · 誤差 0.090'`, 'nothing is known behind it'); await mouse(203, -3); await p.until(`${told}==='0.150 → 0.090'&&${spot}.hidden`, 'and back to the whole of it');
    // The same with the keys, for whoever does not use a mouse or does not see the curve.
    const heard = `document.querySelector('#liveCurve').getAttribute('aria-valuetext')`; await p.run(`document.querySelector('#liveCurveBox .tip').focus()`); await p.key('Tab', 9); await p.until(`document.activeElement.id==='liveCurve'&&${told}==='第 431 步 · 誤差 0.090'`, 'it begins at the newest');
    for (const [key, code, n] of [['ArrowLeft', 37, 42], ['ArrowLeft', 37, 41], ['ArrowRight', 39, 42], ['Home', 36, 0], ['ArrowLeft', 37, 0], ['ArrowRight', 39, 1]]) { await p.key(key, code); assert.deepEqual([await p.run(told), await p.run(heard)], ['·', '，'].map((mark, i) => `第 ${more[n][0]} 步${i ? '' : ' '}${mark}${i ? '' : ' '}誤差 ${more[n][1].toFixed(3)}`), key); }
    await p.run(`document.activeElement.blur()`); assert.equal(await p.run(told), '0.150 → 0.090');
    await p.size(390, 844); await tidy('a run on a phone'); await look('train-phone');
    // A finger that is held on it and moved to the side does the same. One that goes up or down moves the page.
    await p.touch(true); const finger = async (type, ...at) => p.send('Input.dispatchTouchEvent', {type, touchPoints: at.length ? [await over(...at)] : []}), scrolled = `document.querySelector('#trainLive').scrollTop`;
    await finger('touchStart', 60); await p.until(`${told}===${JSON.stringify(errorAt(6))}`, 'at once'); for (const at of [[90], [130, .6], [170, .8], [200, .9]]) await finger('touchMove', ...at); await p.until(`${told}===${JSON.stringify(errorAt(20))}`, 'it follows the finger');
    await tidy('a finger on the curve'); await look('curve-phone'); await finger('touchEnd'); await p.until(`${told}==='0.150 → 0.090'&&${spot}.hidden`); assert.equal(await p.run(scrolled), 0, 'the page stayed');
    await p.size(390, 480); // On a tall phone all of it fits.
    const {x, y} = await over(200); await finger('touchStart', 200); for (let up = 15; up < 180; up += 15) await p.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x, y: y - up}]});
    await p.until(`${scrolled}>100&&${told}==='0.150 → 0.090'`, 'the page moves'); await finger('touchEnd'); await sleep(400); await p.run(`${scrolled}=0`); await p.touch(false); await p.size(1366, 768);
    // Each result is drawn as soon as it is kept, and the training goes on after that. The page tells which one it draws.
    const result = (steps, ...pictures) => ({file: steps ? `厚塗人物-v1-${steps}.safetensors` : null, steps, pictures}), scenes = ['一隻貓', '一位老人', '下雨的街道'].map((words, n) => ({words, text: null, file: n ? null : 'base.png'}));
    const strip = `[...document.querySelectorAll('#liveTrials figure')].map(f=>f.textContent)`, seen = `[...document.querySelectorAll('#liveTrials img')].every(i=>i.naturalWidth>0)`, notes = `[...document.querySelectorAll('#trainScenes .not-drawn')].map(x=>x.checkVisibility()?x.textContent:'')`;
    const between = {step: 'train', phase: 'train', version: 1, trying: null, done: 500, total: 1000, left: 1300, after: 420, began, text: '正在訓練', curve, scenes, next: 'try'}, soon = '還沒畫，輪到就會自動畫', later = '還沒畫，訓練完會自動補畫', now = '正在畫這一份';
    await go({...between, trying: 500, text: '正在試畫第 500 步這一份（2 / 3），畫完會接著練', trials: [['4.png', 500, 0]], results: [result(0, null, null, null), result(500, '4.png', null, null)]});
    await said('#liveTitle', '/^正在試畫第 500 步這一份（2 .+ 3），畫完會接著練$/'); await p.until(`${strip}.join()==='500 步'&&${seen}`, 'the first picture can be seen while the training is not done');
    assert.equal(await p.run(`document.querySelector('#liveTrials img').alt`), '500 步：一隻貓'); await tidy('it draws between two steps'); await look('between');
    await side('pick'); assert.deepEqual(await p.run(notes), ['', now, now], 'the others are on their way'); await look('empty');
    // The words stand where the picture will be, in the large view as well, and whoever does not see the page hears them.
    await p.click('text=沒有訓練'); await p.until(`${notes}.join()==='${[soon, soon, soon]}'`, 'its turn comes'); 
    assert.equal(await p.run(`document.querySelector('#trainScenes figure:nth-child(3) button').getAttribute('aria-label')`), `放大：下雨的街道（${soon}）`);
    await p.size(390, 844); await tidy('places without pictures on a phone'); await look('empty-phone');
    await side('run'); await look('between-phone'); await p.size(1366, 768);
    // After that the training goes on. What did not come at its turn is drawn in the end. A picture that is there already does not appear anew.
    await p.run(`document.querySelector('#liveTrials figure').kept=true`);
    const longer = [...curve, ...Array.from({length: 19}, (_, i) => [421 + i * 10, .09 + .004 * Math.sin(i * 2.3)])];
    await go({...between, done: 610, left: 1100, after: 180, curve: longer, trials: [['2.png', 0, 1], ['1.png', 0, 0], ['5.png', 500, 1], ['4.png', 500, 0]], results: [result(0, '1.png', '2.png', null), result(500, '4.png', '5.png', null)]});
    await said('#liveTitle', '/^正在訓練 · 第 610 .+ 1000 步$/'); await p.until(`${strip}.join()==='沒有訓練,沒有訓練,500 步,500 步'&&${seen}`, 'the newest comes first'); assert.equal(await p.run(`document.querySelector('#liveTrials figure:last-child').kept`), true);
    assert.equal(await p.run(`document.querySelector('#liveCurve .saved').getAttribute('d')`), 'M50,40V34', 'the step that was kept has its mark');
    await side('pick'); assert.deepEqual(await p.run(notes), ['', '', soon]); await p.click('text=500 步'); await p.until(`${notes}.join()===',,${later}'`); await tidy('it trains on'); await look('between-after');
    await p.size(390, 844); await side('run'); await tidy('it trains on, on a phone'); await look('between-after-phone'); await p.size(1366, 768);
    const results = [result(0, '1.png', '2.png', '3.png'), result(500, '4.png', '5.png', null)];
    await go({step: 'train', phase: 'try', trying: 500, done: 5, total: 6, left: 21, after: 0, began: began - 1800, text: '正在試畫', curve, results, scenes, trials: [['5.png', 500, 1], ['4.png', 500, 0], ['3.png', 0, 2], ['2.png', 0, 1], ['1.png', 0, 0]]});
    await p.until(`${strip}.length===5&&${seen}`, 'all of the pictures'); await side('pick'); assert.deepEqual(await p.run(notes), ['', '', now]); await side('run');
    assert.match(await p.run(`document.querySelector('#liveTrials img').alt`), /^500 步/, 'the newest comes first'); await said('#liveLeft', '/^還要約 [12][0-9] 秒$/');
    const first = await read('#liveLeft'); await p.until(`${text('#liveLeft')}!==${JSON.stringify(first)}`, 'its clock goes on'); await tidy('the pictures at the end'); await look('try');
    // Others use the card, and the page says so. In the end it names what the run had to do without.
    await go({step: 'train', phase: 'ready', done: 0, total: 0, left: 1590, after: 300, began: Date.now() / 1000, text: '等顯示卡空下來，會自己接著做。顯卡由「別的」環境使用中（生圖，已 1260 秒）', curve: []});
    await said('#liveTitle', '/別的/'); await tidy('it waits for the card'); await look('waits');
    const lacks = '試畫好了。挑畫法像、而且每個人還是不同人的那一份。這幾張沒有可用的描述，這次沒有拿來訓練：small.png（本機模型的回覆是空白的）。';
    await go({going: false, tells: true, step: 'train', whole: true, done: 0, total: 0, text: lacks}); await said('#trainNote', '/small\\.png（本機模型的回覆是空白的）/'); await tidy('what it did without'); await look('without');
    await go({going: false, step: 'train', done: 0, total: 0, text: '已停止。', results, scenes, next: 'try'}); await side('pick'); await p.until(`${notes}.join()===',,沒有畫成，按「試畫比較」補畫'&&${text('#trainGo')}==='試畫比較'`, 'nothing comes by itself any more, and there is a button for it'); await look('empty-end');
    await p.run(`window.run=null`); await p.until(`document.querySelector('#trainLive').hidden&&!document.querySelector('#trainGo').hidden`, 'it is over');
    // Whoever does something else meanwhile hears of the end, but not of a stop, and not while the page is in front.
    await p.run(`(()=>{window.told=[];window.Notification=class{static permission='granted';constructor(title,{body,tag,renotify}){told.push(title+'：'+body+(tag&&!renotify?' (without a sound)':''));window.newest=this;}close(){}};
      window.front=false;document.hasFocus=()=>front;const real=window.fetch;window.fetch=async(u,...r)=>u==='/api/training'&&window.list?Response.json({styles:[{name:'厚塗人物',pictures:2,bytes:1}],...window.list}):real(u,...r);})()`);
    // Windows waits for a restart. The window says so beside the button, and the button works.
    assert.equal(await p.run(shown('#trainRestart')), false, 'nothing waits');
    const restart = 'Windows 更新後還沒重新開機，請先重新開機再開始。不然它可能在 3:00 到 9:00 之間自己重開，工作就會中斷。';
    await shut(); await p.run(`window.list=${JSON.stringify({running: null, last: null, restart})}`); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await p.until(shown('#trainRestart'), 'a restart waits'); assert.equal(await read('#trainRestart'), restart); assert.equal(await p.run(`document.querySelector('#trainGo').disabled`), false);
    await tidy('a restart waits'); await look('restart'); await p.size(390, 844); await tidy('a restart waits, on a phone'); await look('restart-phone'); await p.size(1366, 768);
    // The pill leads back to the training, also while it only writes and the card says no more than that.
    await shut();
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const a=await real(u,...r);return u==='/api/gpu-status'&&window.card?Response.json({...await a.json(),lease:window.card}):a;};window.list={running:'厚塗人物',last:null};window.card={state:'busy',mine:true,environment:'main',task:'vision',label:'讀圖',seconds:57,waiting:[]};})()`);
    await p.until(`(metricsNext=0,void refreshHardware(),${isle.says}!=='顯卡空閒')`, 'the pill says that the card works'); await tidy('the pill of a training'); await look('pill');
    await isle.open(); await tidy('the page of a training'); await isle.press('train'); await p.until(`document.querySelector('#trainDialog').open&&document.querySelector('#trainChoice').value==='厚塗人物'`, 'the training that runs');
    await p.run(`window.card=null`);
    const ends = async last => {
      await p.run(`window.list={running:'厚塗人物',last:null};trainingRuns()`); await sleep(200);
      await p.run(`window.list={running:null,last:${JSON.stringify({name: '厚塗人物', step: 'train', failed: false, stopped: false, ...last})}}`); await sleep(250);
      return p.run(`told.splice(0)`);
    };
    await p.run(`window.list={running:null,last:null}`); await shut(); await sleep(200);
    assert.deepEqual(await ends({}), ['訓練完成：試畫也畫好了，可以挑一份。']);
    await p.run(`newest.onclick()`); await p.until(`document.querySelector('#trainDialog').open`, 'a click opens the training'); await shut();
    assert.deepEqual(await ends({failed: true}), ['訓練沒有完成：打開訓練頁看原因。']);
    assert.deepEqual(await ends({stopped: true}), [], 'whoever stopped it knows');
    await p.run(`window.front=true`); assert.deepEqual(await ends({}), [], 'the page is in front');
    // A training that was cut off goes on from there. When something changed since, the page says why it cannot.
    await p.run(`(()=>{window.list=null;window.rest={step:420,steps:1000,same:true,minutes:31};const real=window.fetch;window.sent=[];window.fetch=async(u,...r)=>{
      const at=decodeURIComponent(u);if(at.endsWith('/厚塗人物/run')){sent.push(JSON.parse(r[0].body));return real('/api/training/'+encodeURIComponent('厚塗人物'));}
      if(window.lacks&&at.endsWith('/needs'))return Response.json({needs:window.lacks});
      const a=await real(u,...r);if(!at.endsWith('/api/training/厚塗人物')||!a.ok)return a;return Response.json({...await a.json(),next:'train',rest:window.rest,...window.other});};})()`);
    await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(shown('#trainOnward'), 'it can go on');
    assert.deepEqual([await read('#trainOnward'), (await read('#trainGo')).slice(0, 4), await p.run(`document.querySelector('#trainGo').className`)], ['從第 420 步接著練 · 約 31 分鐘', '重新訓練', 'text-action']);
    assert.match(await read('#trainNote'), /^上次練到第 420 .+ 1000 步。接著練，前面的不用重來。$/); await tidy('a training that was cut off'); await look('rest');
    await p.size(390, 844); await tidy('going on, on a phone'); await look('rest-phone'); await p.size(1366, 768);
    // Another training is going on. Nobody looks then, so nothing is promised here.
    const missing = shown('#trainNeeds'); await p.until(missing); await p.run(`window.other={elsewhere:'別的'};trainingLook()`); await p.until(`!${missing}&&document.querySelector('#trainOnward').disabled`, 'the list waits too');
    await p.run(`window.other={};trainingLook()`); await p.until(`${missing}&&!document.querySelector('#trainOnward').disabled`, 'it is back');
    // Only the run can find out about an Ollama that it starts itself. That is neither green nor missing.
    await p.run(`window.lacks=[['ComfyUI','','yes',''],['寫描述的模型','Qwen4','unsure','Ollama 還沒啟動。']].map(([what,name,verdict,todo])=>({what,name,verdict,todo,link:''}));trainingLook()`);
    await said('#trainNeeds summary', '/^？ 有 1 項要開始之後才能確認$/'); assert.deepEqual(await p.run(`[document.querySelector('#trainNeeds').dataset.verdict,...[...document.querySelectorAll('#trainNeeds li')].map(li=>li.textContent)]`), ['unsure', '？寫描述的模型：Qwen4Ollama 還沒啟動。', '✓ComfyUI']);
    await p.click('#trainOnward'); await p.until(`sent.length===1`); assert.deepEqual(await p.run(`sent[0]`), {step: 'train', onward: true});
    await p.run(`window.rest.same=false`); await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await said('#trainNote', '/改過了，所以不能從第 420 步接著練/'); assert.equal(await p.run(shown('#trainOnward')), false);
  },
};
