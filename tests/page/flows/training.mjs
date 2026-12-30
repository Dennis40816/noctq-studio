// {"settings": {"helper_clip": "other_uncensored.safetensors", "vision_model": "hf.co/owner/Qwen3.6-35B-A3B-Uncensored-More:Q4_K_M", "training_model": "mine-qwen4:32k", "vision_models": {"mine-qwen4:32k": "去審查 Qwen4", "other/Qwen3.6-35B-Uncensored:Q8": ""}, "basalt_models": {"models/Qwen4-35B-A3B-Uncensored-STQ-3.000bpw-16GB.basalt": ""}}}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {comfy, folder, control, shown, shut, text, p, tidy} from '../kit.mjs';

export default {
  // From a few pictures to a style in the list. The training itself needs the real card, so its files are put here.
  async training() {
    const all = async deed => { if (!await p.run(`document.querySelector('#trainAll').open`)) await p.click('#trainAll>summary'); await p.click(deed); }; // What can be done to all pictures hangs from one button.
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `training-${name}.png`)); } };
    const go = text('#trainGo'), words = n => `document.querySelectorAll('.train-card textarea')[${n}]`, loras = path.join(folder, 'main', 'comfy', 'output', 'loras');
    const open = async () => { await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelector('#trainDialog').open`); };
    const change = (element, value) => p.run(`(()=>{const e=${element};e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change'));})()`);
    await open();
    await p.until(shown('#trainName'), 'nothing is trained yet, so it asks for a name'); await tidy('a new training'); await look('new');
    await p.type('#trainName', '厚塗人物'); await p.click('text=建立');
    await p.until(`document.querySelector('#trainWriter').value==='ollama:mine-qwen4:32k'&&document.querySelector('#trainLength').value==='rich'`, 'a new training begins with the model that the settings name for it');
    assert.equal(await p.run(`document.querySelector('#trainChecker').value`), 'ollama:mine-qwen4:32k', 'and the same one checks');
    assert.equal(await p.run(`document.querySelector('#trainDrafts').value`), '3', 'and with several drafts'); await change(`document.querySelector('#trainDrafts')`, '1'); await p.until(shown('#trainFix'), 'one draft is corrected as before');
    await p.pick('#trainWriter', 'builtin'); await p.pick('#trainChecker', 'builtin'); await p.pick('#trainLength', 'usual');
    await p.until(`${go}==='加入圖片'`, 'it asks for pictures'); await tidy('no pictures'); await look('empty');
    await p.file('#trainFile', [path.join(folder, 'base.png'), path.join(folder, 'small.png')]);
    await p.until(`document.querySelectorAll('.train-card').length===2&&/^讓模型寫描述 · 2 張/.test(${go})&&!document.querySelector('#trainGo').hidden`, 'both pictures are there');
    // To ask a service that does not run takes seconds. An answer about the model from before the last choice is no answer, and the new one does not wait for it.
    const lacks = text('#trainNeeds summary'); await p.pick('#trainWriter', 'ollama'); await p.until(`/^✗ 還缺 5 項：寫描述和檢查的模型、ComfyUI/.test(${lacks})`, 'Ollama does not run');
    await p.run(`(()=>{const real=window.fetch;window.held=[];window.fetch=async(u,...r)=>{const a=await real(u,...r);if(/needs$/.test(u)&&window.held)await new Promise(go=>held.push(go));return a;};})()`);
    await p.pick('#trainWriter', 'clip'); await p.until(`held.length>0`); await p.run(`(window.late=held,window.held=null)`);
    await p.pick('#trainWriter', 'builtin'); await p.until(`/^✗ 還缺 4 項：ComfyUI/.test(${lacks})`, 'the built-in one is the text model that every training needs', 6000);
    await p.run(`late.forEach(go=>go())`); await sleep(200); assert.match(await p.run(lacks), /^✗ 還缺 4 項：ComfyUI/, 'the late answer changes nothing');
    // With the switch one press does all of it. It belongs to the training, and it is off at first.
    assert.equal(await p.run(`document.querySelector('#trainStraight').checked`), false);
    await p.click('#trainStraight'); await p.until(`${go}==='寫描述並訓練 · 2 張'&&/然後直接開始訓練，訓練約 \\d+ 分鐘/.test(${text('#trainNote')})`, 'it says what one press will do');
    await tidy('the training begins by itself'); await look('straight');
    await p.click('#trainStraight'); await p.until(`${go}==='讓模型寫描述 · 2 張'`);
    await p.file('#trainFile', [path.join(folder, 'base.png')]);
    await p.until(`/1 張已經有了/.test(${text('#trainNote')})`, 'the same picture is not added twice');
    // A whole folder: every shape of picture, with the words beside it. What is no picture stays out.
    const whole = path.join(folder, 'whole folder'), cards = `document.querySelectorAll('.train-card').length`;
    await p.file('#trainFolder', [whole]);
    await p.until(`${cards}===4&&/跳過 1 個/.test(${text('#trainNote')})`, 'the folder below it is read too');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.train-card')].map(c=>c.querySelector('img').alt+'|'+c.querySelector('textarea').value)`),
      ['base.png|', 'small.png|', 'tall-2.png|直的圖，旁邊有描述', 'tall.png|'], 'two folders may hold the same name');
    await p.until(`[...document.querySelectorAll('.train-card img:not([hidden])')].every(i=>i.naturalWidth>0)`); await tidy('pictures of every shape'); await look('folder');
    await sleep(8600); assert.match(await p.run(text('#trainNote')), /跳過 1 個/, 'what was left out stays to be read');
    for (const n of [3, 2]) { await p.click(`.train-card:nth-child(${n + 1}) .icon`); await p.until(`${cards}===${n}`); }
    const at = await p.run(`(()=>{const r=document.querySelector('#trainGrid').getBoundingClientRect();return [r.x+40,r.y+40]})()`);
    for (const type of ['dragEnter', 'dragOver', 'drop']) await p.send('Input.dispatchDragEvent', {type, x: at[0], y: at[1], data: {items: [], files: [path.join(whole, 'more')], dragOperationsMask: 1}});
    await p.until(`${cards}===3`, 'a folder can be dropped'); await p.click('.train-card:nth-child(3) .icon'); await p.until(`${cards}===2`);
    await change(words(0), '我寫的描述');
    // A click shows a picture large, also before its subject is cut out.
    const large = `document.querySelector('#picPhoto')`, title = text('#picTitle'), isOpen = `document.querySelector('#picDialog').open`;
    // Closed is not yet over: a moment later the page empties the picture and scrolls back to its card, and a click in between misses.
    const isGone = `(!${isOpen}&&!${large}.hasAttribute('src'))`;
    await p.click('.train-pair'); await p.until(`${isOpen}&&${large}.naturalWidth===1280`, 'the picture, large');
    assert.deepEqual([await p.run(title), await p.run(text('#picAt')).then(t => t.slice(0, 9)), await p.run(`document.querySelector('#picBack').disabled`)], ['base.png', '第 1 / 2 張', true]);
    assert.equal(await p.run(`document.querySelector('#picPanel textarea').value`), '我寫的描述', 'its words stand beside it');
    await tidy('a picture in large'); await look('picture');
    // The arrows and the arrow keys go through the pictures. In the words the keys move the caret.
    await p.click('#picNext'); await p.until(`${title}==='small.png'&&${large}.naturalWidth>0&&!${large}.hidden`, 'the next one');
    assert.equal(await p.run(`document.querySelector('#picNext').disabled`), true); await p.key('ArrowLeft', 37); await p.until(`${title}==='base.png'`, 'and back with a key, although the button that had the focus is off');
    await p.click('#picPanel textarea'); await p.key('ArrowRight', 39); assert.equal(await p.run(title), 'base.png');
    // The small pictures below lead to any of them, and say which one still needs something.
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.pic-thumb')].map(b=>[b.ariaLabel,b.ariaCurrent])`), [['base.png', 'true'], ['small.png，還沒有描述', null]]);
    await p.click('.pic-thumb:nth-child(2)'); await p.until(`${title}==='small.png'&&${text('#picWrite')}==='讓模型寫描述'&&document.querySelector('#picCheck').hidden`, 'one without words has only the writing');
    await p.click('.pic-thumb:nth-child(1)'); await p.until(`${title}==='base.png'&&${text('#picWrite')}==='重寫描述'`);
    // What holds for the training is a switch, and the card says the same.
    await p.click('#picExam'); await p.until(`document.querySelector('#picExam').checked&&document.querySelector('#picOnly').disabled&&/考題/.test(document.querySelector('#picDesk .row').textContent)`, 'kept for the test');
    await p.click('#picExam'); await p.until(`!document.querySelector('#picExam').checked&&!document.querySelector('#picOnly').disabled`);
    await p.click('#picOnly'); await p.until(`!document.querySelector('#picOnly').checked&&/連背景一起學/.test(${text('#picOnlyNote')})`); await p.click('#picOnly'); await p.until(`document.querySelector('#picOnly').checked`);
    // Words that are typed here are those of the card, also when the arrow comes right after them.
    await p.run(`(()=>{const e=document.querySelector('#picPanel textarea');e.value='在大圖旁邊改的';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await p.click('#picNext'); await p.until(`${title}==='small.png'`); assert.equal(await p.run(words(0) + '.value'), '在大圖旁邊改的'); await p.click('#picBack'); await p.until(`${title}==='base.png'`);
    // Words that did not arrive: the reason shows here, they stay on the screen, and they are sent once more.
    const said = `document.querySelector('#picDialog #toast')`;
    await p.run(`window.realFetch=fetch;window.fetch=(u,o)=>/words$/.test(u)?Promise.reject(new TypeError('x')):realFetch(u,o)`);
    await change(`document.querySelector('#picPanel textarea')`, '我寫的描述'); await p.click('#picNext'); await p.until(`${said}?.hidden===false&&${said}.classList.contains('failed')`, 'why it was not saved');
    await p.run('window.fetch=realFetch'); await p.click('#toastClose'); await p.click('#picExam'); await p.until(`document.querySelector('#picExam').checked`); await p.click('#picExam');
    await p.until(`fetch('/api/training/'+encodeURIComponent(document.querySelector('#trainChoice').value)).then(r=>r.json()).then(x=>x.pictures[0].words==='我寫的描述')`, 'saved after all'); assert.equal(await p.run(words(0) + '.value'), '我寫的描述');
    // One that is taken out makes room for the next, and can be brought back from here.
    await p.until(`${title}==='small.png'&&!document.querySelector('#picExam').checked`); await p.click('#picDrop'); await p.until(`${title}==='base.png'&&/1 張/.test(${text('#picAt')})&&document.querySelector('#picStrip').hidden`, 'the other one');
    await p.click('#picDialog #undoArchive'); await p.until(`/2 張/.test(${text('#picAt')})&&!document.querySelector('#picStrip').hidden&&${cards}===2`, 'it is back');
    await p.key('Escape', 27); await p.until(`${isGone}&&document.querySelector('#trainDialog').open&&document.activeElement.className==='train-pair'`, 'back to the pictures');
    const extra = `document.querySelector('#trainCutNow')`, menu = n => `.train-card:nth-child(${n}) .train-menu`;
    const items = n => p.run(`[...document.querySelectorAll('${menu(n)} .deed')].filter(b=>!b.hidden).map(b=>b.querySelector('span').textContent)`);
    const deed = async (n, name) => {
      await p.click(`${menu(n)} summary`); await sleep(150); // The open menu scrolls into view.
      await p.click(`${menu(n)} .deed:nth-of-type(${1 + await p.run(`[...document.querySelectorAll('${menu(n)} .deed')].findIndex(b=>b.querySelector('span').textContent==='${name}')`)})`);
    };
    // Words and subjects are two steps, and either can come first.
    await p.until(`${go}==='讓模型寫描述 · 1 張'&&!${extra}.hidden&&${extra}.textContent==='先去背 · 2 張'`);
    await p.click('#trainCut'); await p.until(`${extra}.hidden`, 'nothing is cut out when all of the picture is learned');
    await p.click('#trainCut'); await p.until(`!${extra}.hidden`);
    assert.deepEqual(await items(1), ['重寫描述', '檢查描述', '清空描述', '替這張去背', '這張不去背', '留作考題']);
    await p.click(`${menu(2)} summary`); await tidy('the menu of a picture'); await look('menu');
    await p.key('Escape', 27); assert.deepEqual(await p.run(`[document.querySelector('#trainDialog').open,!!document.querySelector('.train-menu[open]')]`), [true, false], 'Escape closes the menu first');
    await deed(2, '這張不去背'); await p.until(`${extra}.textContent==='先去背 · 1 張'&&/不去背/.test(${text('.train-card:nth-child(2) .row')})`, 'one picture is learned whole');
    await deed(2, '這張也去背'); await p.until(`${extra}.textContent==='先去背 · 2 張'`);
    await deed(1, '替這張去背'); await p.until(`${extra}.textContent==='先去背 · 1 張'&&!${extra}.hidden`, 'one picture is cut out alone');
    await p.click('#trainCutNow'); await p.until(`${extra}.hidden&&!document.querySelector('#trainGo').hidden&&${go}==='讓模型寫描述 · 1 張'`, 'the others follow');
    await p.click('#trainGo');
    await p.until(`/^開始訓練/.test(${go})&&!document.querySelector('#trainGo').hidden&&${words(1)}.value!==''`, 'the model wrote what was missing');
    assert.equal(await p.run(`${words(0)}.value`), '我寫的描述', 'words of the person stay');
    // One slider for all pictures. A click shows one of them large, and a wrong one is asked for again.
    await p.until(`document.querySelector('#trainSlide').checkVisibility()&&[...document.querySelectorAll('.train-pair .clear')].every(i=>i.naturalWidth>0)`, 'both subjects are cut out');
    const line = `getComputedStyle(document.querySelector('.train-pair .clear')).clipPath`, half = await p.run(line);
    await p.run(`(()=>{const e=document.querySelector('#trainSplit');e.value=80;e.dispatchEvent(new Event('input'));})()`);
    assert.notEqual(await p.run(line), half, 'the slider moves the line in the pictures');
    assert.deepEqual([await p.run(`${text('#trainSlide')}.trim().split(/\\s+/)`), await p.run(line)], [['去背後', '原圖'], 'inset(0px 20% 0px 0px)'], 'each name is on the side that it names');
    await tidy('pictures with words'); await look('pictures');
    await p.click('.train-pair'); await p.until(`${isOpen}&&!${large}.hidden&&!document.querySelector('#picCut').hidden`, 'the picture, large');
    const plain = await p.run(`${large}.src`); await p.click('#picCut'); await p.until(`${large}.src!==${JSON.stringify(plain)}&&!${large}.hidden&&document.querySelector('#picCut').ariaPressed==='true'`, 'only its subject, in the same place');
    await tidy('a cutout in large'); await look('cutout');
    await p.size(390, 844); await tidy('a picture in large on a phone'); await look('picture-phone');
    await p.run(`document.querySelector('#picDialog').scrollTo(0,9999)`); await look('picture-phone-end'); await p.size(1366, 768); await p.click('#picWhole'); await p.until(`${large}.src===${JSON.stringify(plain)}`);
    await p.key('Escape', 27); await p.until(isGone);
    const cutout = `document.querySelector('.train-card:nth-child(2) .clear').src`, wrong = await p.run(cutout);
    await deed(2, '重做去背'); await p.until(`${cutout}!==${JSON.stringify(wrong)}&&!document.querySelector('#trainGo').hidden`, 'it is cut out again');
    // Words can be written again too, and the old ones come back.
    await deed(1, '重寫描述'); await p.until(`${words(0)}.value!=='我寫的描述'&&${words(0)}.value!==''&&!document.querySelector('#trainGo').hidden`, 'the model wrote it again');
    const turn = `document.querySelector('.train-card .train-turn')`;
    assert.deepEqual(await p.run(`[${turn}.textContent,${turn}.lastChild.disabled]`), ['‹2/2›', true]); await tidy('two versions of the words');
    await p.click('.train-card .train-turn button'); await p.until(`${words(0)}.value==='我寫的描述'`, 'the old words are back');
    await p.click('.train-card .train-turn button:last-child'); await p.until(`${words(0)}.value!=='我寫的描述'&&${turn}.lastChild.disabled`, 'and the new ones again');
    await p.click('.train-card .train-turn button'); await p.until(`${words(0)}.value==='我寫的描述'`);
    await p.run(`(()=>{const [back,on]=${turn}.querySelectorAll('button');for(let n=0;n<4;n++){on.click();back.click();}})()`); await sleep(600);
    assert.deepEqual(await p.run(`[${words(0)}.value,${turn}.textContent]`), ['我寫的描述', '‹1/2›'], 'late answers do not undo what was chosen last');
    // A person tells what is wrong, and the model changes that. What it changed is listed, and each of them can go back.
    await change(words(0), '一位少年，看著鏡頭，坐著。'); await control({writer: '一位少年，看著畫面右側，坐著。'}); await p.click('.train-pair'); await p.until(`${isOpen}&&${text('#picWrite')}==='重寫描述'`);
    await p.click('#picHint'); await p.type('#picHint', '他看的是右邊'); await p.until(`${text('#picWrite')}==='照提示重寫'`); await tidy('a hint for the model'); await look('hint');
    await p.click('#picNext'); assert.equal(await p.run(`document.querySelector('#picHint').value`), '', 'it belongs to its picture'); assert.equal(await p.run(shown('#picSaid')), false); await p.click('#picBack'); assert.equal(await p.run(`document.querySelector('#picHint').value`), '他看的是右邊');
    await p.click('#picHint'); await p.key('Enter', 13); await p.until(`document.querySelector('#picPanel textarea').value==='一位少年，看著畫面右側，坐著。'&&/檢查過了/.test(${text('#picMark')})&&!document.querySelector('#picDeeds').hidden`, 'changed and checked');
    const sent = (await (await fetch(`http://127.0.0.1:${comfy}/control`, {method: 'POST', body: '{}'})).json()).asked; assert.ok(sent.some(t => t.includes('他看的是右邊') && t.includes('看著鏡頭')), 'the model got the words and the hint: ' + JSON.stringify(sent.slice(-4)));
    assert.deepEqual(await p.run(`[document.querySelector('#picHint').value,${text('#picWrite')},document.querySelector('#picDesk .train-fixes summary').textContent,document.querySelector('#picDesk .train-fixes button').textContent]`), ['他看的是右邊', '重寫描述', '模型改了 1 處', '看著鏡頭 → 看著畫面右側'], 'the hint stays, and the words follow it');
    await look('hinted'); assert.equal(await p.run(text('#picSaid')), '已照提示改了 1 處，列在描述下面。');
    await p.type('#picHint', '再看一次手'); await p.key('Enter', 13); await p.until(`/沒有改出不一樣的描述/.test(${text('#picSaid')})&&${shown('#picSaid')}`, 'the page says that the hint did nothing');
    assert.equal(await p.run(`document.querySelector('#picHint').value`), '再看一次手', 'and it can be put in other words'); await tidy('a hint that did nothing'); await look('hint-missed'); await p.type('#picHint', '');
    await change(`document.querySelector('#picPanel textarea')`, '我寫的描述'); await control({writer: ''}); await p.key('Escape', 27); await p.until(isGone);
    // What every description has to say, how long it is and who writes it belong to the training.
    const writing = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>[x.settings['描述方向'],x.settings['描述長度'],x.settings['步數']].join('|'))`;
    // What the models are told: every step can be read, some can be left out, and the language can be chosen.
    await p.run(`document.querySelector('#trainHarness').open=true`);
    await p.until(`document.querySelectorAll('#trainAsked .train-step').length===15`, 'every step is shown');
    await p.run(`[...document.querySelectorAll('#trainAsked input')].find(x=>!x.disabled).click()`);
    await p.until(`[...document.querySelectorAll('#trainAsked input')].filter(x=>!x.checked&&!x.disabled).length===1`, 'a step is left out');
    await look("harness");
    await p.run(`[...document.querySelectorAll('#trainAsked input')].find(x=>!x.checked&&!x.disabled).click()`);
    // Without any of them the model reads only what the person wrote. The other switches come back as they were.
    const stepsBox = `document.querySelector("#trainAsked")`, sentBox = `document.querySelector('#trainSent')`;
    assert.deepEqual(await p.run(`[${sentBox}.checkVisibility(),${stepsBox}.inert]`), [false, false]);
    const fixes = await p.run(`document.querySelector('#trainFix').checked`);
    await p.click('#trainPlain'); await p.until(`${sentBox}.checkVisibility()&&${stepsBox}.inert&&${sentBox}.lastChild.textContent==='描述這張圖片。'&&document.querySelector('#trainFix').disabled&&document.querySelector('#trainOff').textContent==='純 prompt'`, 'all that is sent can be read');
    await tidy('nothing but the words of the person'); await look('plain');
    await p.click('#trainPlain'); await p.until(`!${sentBox}.checkVisibility()&&!${stepsBox}.inert&&!document.querySelector('#trainFix').disabled`, 'and back');
    assert.equal(await p.run(`document.querySelector('#trainFix').checked`), fixes);
    await p.run(`document.querySelector('#trainHarness').open=false`);
    await change(`document.querySelector('#trainWish')`, '衣服要寫材質'); await change(`document.querySelector('#trainLength')`, 'rich');
    for (let n = 0; n < 50 && await p.run(writing) !== '衣服要寫材質|rich|0'; n++) await sleep(100);
    assert.equal(await p.run(writing), '衣服要寫材質|rich|0');
    const writer = `document.querySelector('#trainWriter')`, chosen = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.settings['描述模型'])`;
    assert.deepEqual(await p.run(`[...${writer}.options].map(o=>o.textContent)`), ['官方 8B（內建）', '去審查 8B', '去審查 Qwen3.6-35B（較慢）', '去審查 Qwen4（較慢）', 'Qwen3.6-35B-Uncensored:Q8（較慢）', '去審查 Qwen4-35B'], 'a long name is shown short, unless two would be the same');
    await tidy('who writes the descriptions'); await look('writer');
    for (const name of ['ollama:mine-qwen4:32k', 'basalt:Qwen4-35B-A3B-Uncensored-STQ-3.000bpw-16GB', 'ollama', 'builtin']) {
      await change(writer, name); for (let n = 0; n < 50 && await p.run(chosen) !== name; n++) await sleep(100);
      assert.equal(await p.run(chosen), name);
      await p.until(`document.querySelector('#trainChecker').value===${JSON.stringify(name)}`, 'the check follows as long as nobody chose another model for it');
    }
    await p.pick('#trainWriter', 'ollama'); await p.until(`document.querySelector('#trainChecker').value==='ollama'`);
    await p.pick('#trainChecker', 'ollama:mine-qwen4:32k'); await tidy('two large models'); await look('two-models');
    await p.pick('#trainWriter', 'builtin'); await sleep(300); await p.until(`document.querySelector('#trainChecker').value==='ollama:mine-qwen4:32k'`, 'one that somebody chose stays'); await p.pick('#trainChecker', 'builtin');
    // The check marks a phrase, and a click takes over what the picture shows.
    await p.until(`document.querySelector('#trainCheck').textContent==='檢查有沒有寫錯 · 1 張'`, 'what the model wrote was checked at once, and only the typed words are left');
    await change(words(1), '第二張的描述'); await control({verdicts: '1｜錯', instead: '1｜模型看到的'});
    await p.until(`document.querySelector('#trainCheck').textContent==='檢查有沒有寫錯 · 2 張'`);
    // Answers arrive while the page is read. What is being read stays where it is, however much appears above it.
    await p.size(390, 844); await p.until(`${words(1)}.checkVisibility()`, 'a phone shows the pictures first'); await p.run(`${words(1)}.focus()`); await sleep(100);
    const places = () => p.run(`[document.querySelector('.train-card').offsetHeight,Math.round(${words(1)}.getBoundingClientRect().top)]`), [tall, top] = await places();
    await p.run(`document.querySelector('#trainCheck').click()`);
    const doubt = `document.querySelector('.train-doubts button')`, only = `document.querySelector('#trainDoubts')`;
    await p.until(`document.querySelectorAll('.train-doubts button').length===2&&document.querySelector('#trainCheck').textContent==='都檢查過了'`, 'both pictures have something to look at');
    const [taller, now] = await places(); assert.ok(taller > tall, `the card above grew, ${tall} to ${taller}`); assert.ok(Math.abs(now - top) <= 1, `the card that is read moved from ${top} to ${now}`);
    await look('doubts-phone'); await p.size(1400, 900);
    assert.equal(await p.run(`${doubt}.textContent`), '我寫的描述 → 模型看到的'); await tidy('phrases that may be wrong'); await look('doubts');
    await p.click('.train-doubts button'); await p.until(`${words(0)}.value==='模型看到的'&&${only}.textContent==='只看可能寫錯的 · 1 張'`, 'the phrase is changed');
    await p.click('#trainDoubts'); assert.deepEqual(await p.run(`[...document.querySelectorAll('.train-card')].map(c=>c.checkVisibility())`), [false, true], 'only what may be wrong');
    await p.click('#trainDoubts');
    // What cannot be seen is taken out, by itself or with all the others, and ‹ brings it back.
    const drop = `document.querySelector('#trainDrop')`;
    await change(words(0), '一位少年，口袋，坐著。'); await control({verdicts: '1｜對\n2｜錯\n3｜對', instead: '2｜沒有口袋'});
    await p.until(`document.querySelector('#trainCheck').textContent==='檢查有沒有寫錯 · 1 張'`);
    // The window may be closed meanwhile. It lists what was found when it is opened again.
    await p.run(`document.querySelector('#trainCheck').click();document.querySelector('#trainClose').click()`); await p.until(`fetch('/api/training').then(r=>r.json()).then(x=>!x.running&&x.last?.step==='check')`); await sleep(300);
    await p.click('#artMenu summary'); await p.click('#trainOpen');
    await p.until(`${doubt}?.textContent==='口袋 → 拿掉'&&${drop}.textContent==='可能寫錯的都拿掉 · 2 句'&&!${drop}.disabled`, 'nothing takes the place of what is not there');
    await p.until(`document.querySelector('#trainGrid').classList.contains('doubted')&&/2 張有可能寫錯的句子。下面先只列出這幾張/.test(${text('#trainNote')})`, 'what needs a look is listed by itself');
    await tidy('phrases to take out'); await look('drop');
    await p.click('.train-doubts button'); await p.until(`${words(0)}.value==='一位少年，坐著。'&&${drop}.textContent==='可能寫錯的都拿掉 · 1 句'`, 'one phrase less');
    await all('#trainDrop'); await p.until(`${words(1)}.value===''&&${drop}.hidden`, 'all of them at once');
    await p.click('.train-card:nth-of-type(2) .train-turn button'); await p.until(`${words(1)}.value==='第二張的描述'`, 'and back');
    await change(words(0), '我寫的描述'); await control({verdicts: '1｜對'}); await p.until(`document.querySelector('#trainCheck').textContent.startsWith('檢查有沒有寫錯')`, 'the typed words are kept');
    // All of them can be written again, after a second click. The old words come back as before.
    await all('#trainAgain'); assert.match(await p.run(text('#trainAgain')), /^再按一次，2 張都重寫/);
    await all('#trainAgain'); await p.until(`${words(0)}.value!=='我寫的描述'&&!document.querySelector('#trainGo').hidden`, 'all of them were written again');
    await p.until(`document.querySelector('#trainCheck').textContent==='都檢查過了'`, 'and checked');
    // To begin anew the words of one picture, or of all of them, can be emptied. One click brings them back.
    const wordsNow = () => p.run(`[${words(0)}.value,${words(1)}.value]`), kept = await wordsNow(), undo = `document.querySelector('#undoArchive')`; assert.ok(kept.every(Boolean));
    await p.click('.train-card .train-menu summary'); await p.run(`[...document.querySelectorAll('.train-card .deed')].find(b=>b.textContent==='清空描述').click()`);
    await p.until(`${words(0)}.value===''&&${words(1)}.value!==''&&/已清空這張的描述/.test(${text('#toastText')})`, 'only this one'); await look('one-emptied');
    await p.run(`${undo}.click()`); await p.until(`${words(0)}.value===${JSON.stringify(kept[0])}`, 'and back');
    await all('#trainClear'); assert.equal(await p.run(text('#trainClear')), '再按一次，2 張的描述都清空');
    await p.click('#trainCount'); assert.equal(await p.run(text('#trainClear')), '全部清空', 'a click beside it takes it back'); assert.deepEqual(await wordsNow(), kept);
    await all('#trainClear'); await all('#trainClear'); await p.until(`${words(0)}.value===''&&${words(1)}.value===''&&document.querySelector('#trainClear').hidden&&document.querySelector('#trainAgain').hidden`, 'all of them');
    await tidy('without words'); await look('all-emptied');
    assert.equal(await p.run(`[...document.querySelectorAll('.train-card .train-turn')].every(x=>x.hidden)`), true, 'nothing stands behind them');
    // A file is in use, so the first try fails. The offer to undo stays, and the second one brings everything back.
    await p.run(`(()=>{const real=window.fetch;window.fetch=(url,more)=>String(url).endsWith('/clear')?(window.fetch=real,Promise.resolve(new Response('{"error":"檔案寫不進去"}',{status:500}))):real(url,more);})()`);
    await p.run(`${undo}.click()`); await p.until(`!${undo}.hidden&&/還沒有全部復原/.test(${text('#toastText')})`, 'the offer stays'); assert.deepEqual(await wordsNow(), ['', '']); await look('undo-failed');
    await p.run(`${undo}.click()`); await p.until(`${words(1)}.value===${JSON.stringify(kept[1])}`, 'the others come back too'); assert.deepEqual(await wordsNow(), kept);
    const back = `document.querySelector('.train-card .train-turn')`; assert.equal(await p.run(`${back}.hidden`), false, 'and what they were before');
    // The same for the pictures.
    await all('#trainEmpty'); assert.equal(await p.run(text('#trainEmpty')), '再按一次，2 張都移除'); await look('empty-armed');
    await p.click('#trainCount'); assert.equal(await p.run(text('#trainEmpty')), '全部移除');
    await all('#trainEmpty'); await all('#trainEmpty'); await p.until(`!document.querySelector('.train-card')&&document.querySelector('#trainEmpty').hidden&&/已移除 2 張圖/.test(${text('#toastText')})`, 'no picture is left');
    await tidy('without pictures'); await look('no-pictures');
    await p.run(`${undo}.click()`); await p.until(`document.querySelectorAll('.train-card').length===2`, 'both come back'); assert.deepEqual(await wordsNow(), kept);
    // What the model put right by itself is listed under the picture. A click takes one of them back, ‹ all of them.
    const home = path.join(folder, 'main', 'data', 'style-training', '厚塗人物'), fixed = `document.querySelector('.train-fixes')`, list = `document.querySelector('#trainPoints')`;
    const put = (name, text) => fs.writeFileSync(path.join(home, name), typeof text === 'string' ? text : JSON.stringify(text));
    assert.deepEqual(await p.run(`[document.querySelector('#trainFix').checked,${list}.value.split('，').length>=8,${fixed}.checkVisibility()]`), [true, true, false], 'a new training puts its words right by itself, and the model made its list');
    const draft = '一位少年，身旁有藍色書包的朋友，黑色短髮，站著，手拿書，木頭地板。', better = '一位少年，身旁有藍色書包的朋友，棕色短髮，站著，藍色書包，條紋上衣。';
    fs.mkdirSync(path.join(home, '舊版描述'), {recursive: true}); put('舊版描述/base.png.json', {words: [draft]}); put('base.txt', better);
    put('修正.json', {'base.png': {from: draft, to: better, changes: [['黑色短髮', '棕色短髮'], ['手拿書', '藍色書包'], ['木頭地板', ''], ['', '條紋上衣']]}});
    put('必寫項目.json', {for: ['衣服要寫材質', 'rich'], points: '髮色，髮型，視線方向，衣服材質'});
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen');
    await p.until(`${fixed}.checkVisibility()&&${fixed}.firstChild.textContent==='模型改了 4 處'&&${list}.value==='髮色，髮型，視線方向，衣服材質'`, 'what was changed, and the list of the model');
    await p.click('.train-fixes summary'); assert.deepEqual(await p.run(`[...${fixed}.querySelectorAll('button')].map(b=>b.textContent)`), ['黑色短髮 → 棕色短髮', '手拿書 → 藍色書包', '木頭地板 → 拿掉', '補上 條紋上衣']);
    await tidy('what the model put right'); await look('fixes');
    await p.click('.train-fixes button'); await p.until(`${words(0)}.value==='一位少年，身旁有藍色書包的朋友，黑色短髮，站著，藍色書包，條紋上衣。'&&${fixed}.firstChild.textContent==='模型改了 3 處'&&${fixed}.open`, 'one is taken back, and the list knows it at once', 3000);
    await p.click('.train-fixes button'); await p.until(`${words(0)}.value==='一位少年，身旁有藍色書包的朋友，黑色短髮，站著，手拿書，條紋上衣。'&&${fixed}.firstChild.textContent==='模型改了 2 處'`, 'only the whole phrase is changed, not the friend with the same bag');
    await p.run(`(()=>{const b=${fixed}.querySelector('button');b.click();b.click();})()`); await p.until(`${words(0)}.value==='一位少年，身旁有藍色書包的朋友，黑色短髮，站著，手拿書，條紋上衣，木頭地板。'&&${fixed}.firstChild.textContent==='模型改了 1 處'`, 'a double click adds it once');
    await p.click('.train-fixes button'); await p.until(`${words(0)}.value===${JSON.stringify(draft)}&&${fixed}.hidden`, 'and one that was added');
    // All of them at once with ‹. What was typed into the newer words is still there after the window was closed.
    await change(words(0), better.replace('站著', '坐著')); await p.until(`${fixed}.firstChild.textContent==='模型改了 4 處'`);
    await p.click('.train-card .train-turn button'); await p.until(`${words(0)}.value===${JSON.stringify(draft)}&&${fixed}.hidden`, 'as the model wrote it first');
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`${words(0)}?.value===${JSON.stringify(draft)}`);
    assert.equal(await p.run(`${turn}.textContent`), '‹1/2›'); await p.click('.train-card .train-turn button:last-child'); await p.until(`${words(0)}.value===${JSON.stringify(better.replace('站著', '坐著'))}`, 'nothing is lost by looking');
    // Where somebody looks was taken out and nothing took its place. The page asks for it until it is there.
    const told = await p.run(`${words(0)}.value`); await p.until(`fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.pictures.find(y=>y.file==='base.png').words===${JSON.stringify(told)})`, 'the page has stored it, so it does not write over the next words');
    put('base.txt', '一位少年，棕色短髮。'); put('修正.json', {'base.png': {from: '一位少年，視線看向左下方，黑色短髮。', to: '一位少年，棕色短髮。', changes: [['視線看向左下方', ''], ['黑色短髮', '棕色短髮']]}});
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`${fixed}.firstChild.textContent==='模型改了 2 處。視線拿掉了，請自己補'`);
    await change(words(0), '一位少年，雙眼看向前方，棕色短髮。'); await p.until(`${fixed}.firstChild.textContent==='模型改了 2 處'`, 'it is there now'); await change(words(0), told);
    assert.equal(await p.run(`document.querySelector('#trainFix').closest('.row').querySelector('.tip').checkVisibility()`), true, 'the switch is explained');
    // The person may change the list. Without words it is the one of the model again.
    await change(list, '髮色，鞋子'); await change(`document.querySelector('#trainWish')`, '別的要求'); await p.until(`fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.settings['描述方向']==='別的要求'&&x.points==='髮色，鞋子')`, 'it stays with another wish');
    await change(`document.querySelector('#trainWish')`, '衣服要寫材質'); await change(list, ''); await p.until(`${list}.value==='髮色，髮型，視線方向，衣服材質'`, 'the list of the model is back');
    const row = `document.querySelector('#trainPointsRow')`, untried = `document.querySelector('#trainFixNote')`;
    await p.until(`!${untried}.hidden`, 'it says that this model was not measured'); await tidy('a model that was not measured');
    await p.pick('#trainChecker', 'ollama:mine-qwen4:32k'); await p.until(`${untried}.hidden`); await p.pick('#trainChecker', 'builtin'); await p.until(`!${untried}.hidden`);
    await p.click('#trainFix'); await p.until(`${row}.hidden&&${untried}.hidden`, 'nothing is put right, so no list is needed'); await p.click('#trainFix'); await p.until(`!${row}.hidden`);
    await p.pick('#trainLength', 'usual'); await p.until(`${row}.hidden`, 'a short description does not tell everything'); await p.pick('#trainLength', 'rich'); await p.until(`!${row}.hidden`);
    await change(words(0), '我寫的描述'); await p.until(`fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.pictures[0].words==='我寫的描述')`);
    // One picture leaves and comes back with its words. Another is kept back to compare with.
    await p.click('.train-card .icon'); await p.until(`document.querySelectorAll('.train-card').length===1`);
    await p.click('#undoArchive'); await p.until(`document.querySelectorAll('.train-card').length===2&&${words(0)}.value==='我寫的描述'`, 'back with its words');
    await deed(1, '留作考題'); await p.until(`/1 張留作考題/.test(${text('#trainCount')})`);
    await p.click('#trainParts [value=learn]'); await p.until(shown('#trainSteps'), 'how it trains has a side of its own');
    await change(`document.querySelector('#trainSteps')`, '700'); await change(`document.querySelector('#trainAsks')`, '一隻貓\n\n一位老人');
    const settings = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>[x.settings['步數'],x.settings['試畫'].join(),x.settings['考題'].join()].join('|'))`;
    for (let n = 0; n < 50 && await p.run(settings) !== '700|一隻貓,一位老人|base.png'; n++) await sleep(100);
    assert.equal(await p.run(settings), '700|一隻貓,一位老人|base.png');
    await tidy('the settings of a training'); await look('settings');
    // The pictures are learned as large as they are, or at a size of one's own.
    const edge = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>x.settings['圖片邊長'])`, note = text('#trainEdgeNote');
    assert.match(await p.run(note), /^每張都用 \d+ × \d+。$/);
    await change(`document.querySelector('#trainEdge')`, 'own'); await p.until(shown('#trainOwn'), 'the fields for a size of its own');
    await p.until(`document.activeElement.id==='trainWide'`);
    await change(`document.querySelector('#trainWide')`, '820'); for (let n = 0; n < 50 && !/^820x/.test(await p.run(edge)); n++) await sleep(100);
    await change(`document.querySelector('#trainHigh')`, '1200'); for (let n = 0; n < 50 && await p.run(edge) !== '820x1200'; n++) await sleep(100);
    assert.equal(await p.run(edge), '820x1200'); await tidy('a size of its own'); await look('own-size');
    await change(`document.querySelector('#trainHigh')`, '3000'); await p.until(`/更吃顯示卡記憶體/.test(${note})`, 'a large one tells what it costs');
    await shut(); await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelector('#trainDialog').open`);
    await p.until(`document.querySelector('#trainEdge').value==='own'&&document.querySelector('#trainHigh').value==='3000'&&document.querySelector('#trainChoice').length>0&&!document.querySelector('#trainPictures').hidden`, 'it is still there');
    await change(`document.querySelector('#trainEdge')`, '0'); await p.until(`document.querySelector('#trainOwn').hidden&&/^每張都用/.test(${note})`, 'and back to the size of the pictures');
  },
};
