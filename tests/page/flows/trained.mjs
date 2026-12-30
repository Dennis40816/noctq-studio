import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, control, shown, shut, text, upload, exported, p, group, tidy, weights, make} from '../kit.mjs';

export default {
  async trained() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `training-${name}.png`)); } };
    const go = text('#trainGo'), words = n => `document.querySelectorAll('.train-card textarea')[${n}]`, loras = path.join(folder, 'main', 'comfy', 'output', 'loras');
    const open = async () => { await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelector('#trainDialog').open`); };
    const change = (element, value) => p.run(`(()=>{const e=${element};e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change'));})()`);
    // The list of the window comes late. By then somebody has made a style and works on it.
    await p.run(`(()=>{const real=window.fetch;let late=true;window.fetch=async(...of)=>{const r=await real(...of);if(late&&of[0]==='/api/training'){late=false;await new Promise(done=>setTimeout(done,2500));window.came=true;}return r;};})()`);
    await open(); await p.until(shown('#trainName')); await p.type('#trainName', '厚塗人物'); await p.click('text=建立'); await p.until(`${go}==='加入圖片'`);
    await p.file('#trainFile', [path.join(folder, 'base.png'), path.join(folder, 'small.png')]); await p.until('window.came'); await sleep(200);
    await p.until(`document.querySelectorAll('.train-card').length===2`, 'the pictures stay', 5000);
    // From the words straight to the switch. The words are stored while the button of the mouse is still down, and nothing may move away under it.
    await p.type('.train-card textarea', '我寫的描述'); const at = await p.run(`(()=>{const e=document.querySelector('#trainCut');e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await p.press(...at, 400); await p.until(`!document.querySelector('#trainCut').checked`, 'the click counts', 3000);
    await change(words(1), '第二張的描述'); await p.until(`/^開始訓練/.test(${go})`, 'nothing is missing');
    // Beside the button stands which models the training still needs. It only tells: the button works all the time, and it stays where it is.
    const needs = text('#trainNeeds summary'), list = `document.querySelector('#trainNeeds')`, rows = `[...${list}.querySelectorAll('li')].map(li=>li.dataset.verdict+' '+li.lastChild.firstChild.textContent)`;
    const model = (place, name) => {
      const head = JSON.stringify({w: {dtype: 'U8', shape: [4], data_offsets: [0, 4]}}), size = Buffer.alloc(8), at = path.join(folder, 'main', 'comfy', 'models', place); size.writeUInt32LE(head.length);
      fs.mkdirSync(at, {recursive: true}); fs.writeFileSync(path.join(at, name), Buffer.concat([size, Buffer.from(head + 'xxxx')]));
    };
    await p.until(`${needs}==='✗ 還缺 4 項：ComfyUI、生圖模型、文字模型、VAE。補好會自己變綠'&&${list}.checkVisibility()`, 'none of them is there'); assert.equal(await p.run(`${list}.open`), false, 'the pictures keep their room'); await look('needs-closed');
    await p.run(`(()=>{window.off=0;window.spots=new Set();window.eye=setInterval(()=>{const b=document.querySelector('#trainGo'),r=b.getBoundingClientRect();off+=b.disabled||!b.checkVisibility();spots.add([innerWidth,r.right,r.bottom].map(Math.round).join());},20);
      window.usual=window.setTimeout;window.setTimeout=(f,ms,...more)=>usual(f,ms===8000?300:ms,...more);})()`); // It looks every eight seconds, which is long for a test.
    await p.click('#trainNeeds summary'); await p.until(`${list}.querySelector('li small').checkVisibility()`); await tidy('what the training needs'); await weights('what the training needs'); await look('needs');
    assert.deepEqual(await p.run(`(s=>[s.color===getComputedStyle(document.querySelector('#trainPictures .text-action')).color,s.textDecorationLine])(getComputedStyle(document.querySelector('#trainNeeds a')))`), [true, 'underline'], 'the link looks like all the words to press');
    await p.size(390, 844); await tidy('what the training needs, on a phone'); await look('needs-phone'); await p.click('#trainNeeds summary'); await sleep(80); await p.click('#trainNeeds summary'); await sleep(80); await p.size(1366, 768);
    fs.writeFileSync(path.join(folder, 'main', 'comfy', 'main.py'), ''); model('diffusion_models', 'NoctQ_V4_int8_convrot.safetensors'); model('text_encoders', 'qwen3vl_8b_int8_convrot.safetensors');
    await p.until(`${needs}==='✗ 還缺 1 項：VAE。補好會自己變綠'`, 'the others are found by themselves');
    assert.deepEqual(await p.run(rows), ['no VAE：qwen_image_2.1_vae_bf16.safetensors', 'yes ComfyUI', 'yes 生圖模型：NoctQ_V4_int8_convrot.safetensors', 'yes 文字模型：qwen3vl_8b_int8_convrot.safetensors'], 'what is missing comes first');
    assert.match(await p.run(`${list}.querySelector('small').textContent`), /^找不到這個檔案。請放進 .+[\\/]vae 下載頁 ↗$/); assert.equal(await p.run(`${list}.querySelector('a').href`), 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1');
    assert.equal(await p.run(`${list}.open`), true, 'it stays as the person left it'); await look('needs-one');
    model('vae', 'qwen_image_2.1_vae_bf16.safetensors'); await p.until(`${needs}==='✓ 需要的模型都準備好了'&&${list}.dataset.verdict==='yes'`, 'it turns green by itself'); await tidy('all of it is there'); await look('needs-green');
    await p.size(390, 844); await tidy('all of it is there, on a phone'); await look('needs-green-phone'); await p.size(1366, 768); await p.click('#trainNeeds summary');
    assert.deepEqual(await p.run(`(clearInterval(eye),window.setTimeout=usual,[off,[...spots].filter(s=>s.startsWith('1366')).length,[...spots].filter(s=>s.startsWith('390')).length])`), [0, 1, 1], 'the button is always there, in one place');
    await p.click('.train-card:nth-child(1) .train-menu summary'); await sleep(150);
    await p.click(`.train-card:nth-child(1) .train-menu .deed:nth-of-type(${1 + await p.run(`[...document.querySelectorAll('.train-card:nth-child(1) .train-menu .deed')].findIndex(b=>b.querySelector('span').textContent==='留作考題')`)})`);
    await p.until(`/1 張留作考題/.test(${text('#trainCount')})`); await p.click('#trainParts [value=learn]'); await p.until(shown('#trainSteps'), 'how it trains has a side of its own');
    await change(`document.querySelector('#trainSteps')`, '700'); await change(`document.querySelector('#trainAsks')`, '一隻貓\n\n一位老人');
    const settings = `fetch('/api/training/'+encodeURIComponent('厚塗人物')).then(r=>r.json()).then(x=>[x.settings['步數'],x.settings['試畫'].join()].join('|'))`;
    for (let n = 0; n < 50 && await p.run(settings) !== '700|一隻貓,一位老人'; n++) await sleep(100);
    fs.mkdirSync(loras, {recursive: true});
    for (const steps of [350, 700]) fs.writeFileSync(path.join(loras, `厚塗人物-v1-${steps}.safetensors`), '');
    await control({loras: ['厚塗人物-v1-350.safetensors', '厚塗人物-v1-700.safetensors']});
    await shut(); await open();
    await p.until(`${go}==='試畫比較'`, 'the results are found'); await look('waiting');
    await p.click('#trainGo');
    await p.until(shown('#trainStop'), 'the run can be stopped'); assert.equal(await p.run(shown('#trainNeeds')), false, 'it has begun, so nobody asks any more'); await tidy('while it draws'); await look('drawing');
    await p.until(`/^重新訓練/.test(${go})&&!document.querySelector('#trainGo').hidden`, 'every scene is drawn', 60000); await p.until(shown('#trainNeeds'), 'and for the next training');
    await p.until(`document.querySelectorAll('#trainScenes img').length===4&&[...document.querySelectorAll('#trainScenes img')].every(i=>i.naturalWidth>0)`, 'the picture that was kept back stands beside its scene');
    assert.equal(await p.run(text('#trainUse')), '用 700 步這份');
    await tidy('the results'); await look('results');
    await p.click('#trainScenes button'); await p.until(`document.querySelector('#trialDialog').open&&${shown('#trialPhoto')}&&document.querySelector('#trialPhoto').naturalWidth>0&&document.querySelector('#trialOwn').naturalWidth>0`, 'both of them in the whole window');
    await tidy('a result in large'); await look('large'); await p.key('Escape', 27); await p.until(`!document.querySelector('#trialDialog').open`);
    const drawn = `document.querySelector('#trainScenes .drawn').src`, before = await p.run(drawn);
    await p.click('text=350 步'); await p.until(`${drawn}!==${JSON.stringify(before)}`, 'another result shows its own pictures');
    // A result that is taken into use is copied to the folder that the settings name.
    const copies = path.join(folder, 'copies'), backedUp = text('#backupNote'), ownPlace = async () => { await p.until(`document.querySelectorAll('#backupPlace option').length>1`); await p.pick('#backupPlace', 'own'); };
    await p.run(`openSettings('backupBox')`); await ownPlace();
    await p.type('#backupFolder', 'copies'); await p.run(`document.querySelector('#backupFolder').blur()`); await p.until(`/完整路徑/.test(${backedUp})`, 'a folder needs its whole path');
    assert.match(p.problems.splice(0).join(), /^[^,]*400[^,]*api\/backup[^,]*$/, 'and the browser logs that answer alone');
    await ownPlace(); await p.type('#backupFolder', copies); await p.run(`document.querySelector('#backupFolder').blur()`); await p.until(`/^還沒有備份過。每天 04:00/.test(${backedUp})`, 'the folder is kept');
    await p.run(`document.querySelector('#settingsDialog').close()`);
    await p.click('#trainUse');
    await p.until(`!document.querySelector('#trainDialog').open&&artNow()?.lora==='厚塗人物-v1-350.safetensors'`, 'the result is the chosen look');
    await p.until(`fetch('/api/backup').then(r=>r.json()).then(x=>x.last?.file==='厚塗人物-v1-350.zip'&&!x.waiting)`, 'its copy is there');
    assert.deepEqual(fs.readdirSync(copies), ['厚塗人物-v1-350.zip']);
    await p.run(`document.querySelector('#exampleMenu')&&(document.querySelector('#exampleMenu').open=true);document.querySelector('#settingsOpen').click()`); await group('backupBox'); await p.until(`/^最近選用的畫風：厚塗人物-v1-350.zip，20/.test(${text('#backupStyles')})`);
    await tidy('settings with a backup folder'); await look('settings'); await p.size(390, 844); await tidy('settings on a phone'); await look('settings-phone'); await p.size(1400, 900); await p.key('Escape', 27);
    assert.equal(await p.run(`artNow().soft`), true, 'drawn like the pictures that were compared');
    // While ComfyUI still starts, the menu shows the file of the look, and the others as soon as there is an answer.
    const offers = `[...document.querySelector('#artLora').options].map(o=>o.textContent).join()`;
    await p.run(`(()=>{const real=window.fetch;let left=1;window.fetch=(u,...r)=>/trained-styles/.test(u)&&left-->0?Promise.resolve(new Response('{}',{status:503})):real(u,...r);trainedFiles=[];trainedRead=false;})()`);
    await p.click('#artMenu summary'); await p.until(`${offers}==='第 1 版 · 350 步,不使用'`);
    await p.until(`${offers}==='第 1 版 · 350 步,第 1 版 · 700 步,不使用'`, 'the open menu asks again'); await p.key('Escape', 27);
    await p.until(`!!ownNamed('厚塗人物').cover`, 'its preview is one of the scenes');
    await make('一隻狐狸');
    assert.deepEqual(await p.run(`[data.jobs[0].options.style.lora,data.jobs[0].options.style.name]`), ['厚塗人物-v1-350.safetensors', '厚塗人物']);
    // The workflow of the picture says which files it was drawn with.
    await p.run(`workflowInspector.show(data.jobs[0])`); await p.until(shown('#graphFields'), 'the workflow with a trained style can be read');
    assert.match(await p.run(text('#graphFields')), /畫風 LoRA厚塗人物-v1-350\.safetensors · 強度 1加速 LoRA沒有使用/); await tidy('a workflow with a trained style'); await look('workflow');
    await p.key('Escape', 27);
    await p.size(390, 844); await p.run('studio.make(true)'); await open(); await p.until(shown('#trainUse')); await tidy('training on a phone'); await look('phone');
    // A copy of all of it, then the pictures are deleted, and the copy brings them back.
    await p.click('#trainKeep summary'); await tidy('keep and delete on a phone'); await look('keep-phone');
    await p.size(1400, 900); await tidy('keep and delete'); await look('keep');
    const copy = path.join(folder, '備份.zip'), alone = path.join(folder, '別人的.safetensors'), head = JSON.stringify({__metadata__: {noctq_name: '水墨', noctq_look: 'NQI，水墨插畫'}});
    await p.click('#trainExport'); await p.until(`document.querySelectorAll('#packLoras .pack-row').length===2`);
    assert.deepEqual(await p.run(`[[...document.querySelectorAll('#packLoras input')].map(x=>x.checked),document.querySelector('#packTraining').checked]`), [[true, false], true], 'the look with its file, and the pictures it learned from');
    fs.writeFileSync(copy, await exported(() => look('export')));
    await p.click('#trainKeep summary'); await p.click('#trainForget'); assert.match(await p.run(text('#trainForget')), /^再按一次/); assert.equal(await p.run(`document.querySelectorAll('.train-card').length`), 2, 'one click deletes nothing');
    await p.click('#trainForget'); await p.until(shown('#trainImport'), 'nothing is left'); await tidy('bring a backup back'); await look('import');
    await upload('#trainImport', copy);
    await p.until(`document.querySelectorAll('.train-card').length===2&&/^重新訓練/.test(${go})&&${words(0)}.value==='我寫的描述'`, 'the pictures, the words and the scenes are back');
    assert.equal(await p.run(`document.querySelector('#trainChoice').value`), '厚塗人物');
    // Another result of the same training is offered with the look, and taking it adds it there.
    await p.click('text=700 步'); await p.click('#trainUse'); await p.until(`artNow()?.lora==='厚塗人物-v1-700.safetensors'`);
    assert.deepEqual(await p.run(`[ownLooks.filter(x=>x.name.startsWith('厚塗人物')).length,ownLooks.find(x=>x.name==='厚塗人物').loras.map(x=>x.file).join()]`), [1, '厚塗人物-v1-350.safetensors,厚塗人物-v1-700.safetensors']);
    await p.click('#artMenu summary'); await p.until(shown('#artLora')); assert.deepEqual(await p.run(`[...document.querySelector('#artLora').options].map(o=>o.textContent)`), ['第 1 版 · 350 步', '第 1 版 · 700 步', '不使用']);
    await tidy('the menu with a look of a training'); await look('list');
    await p.size(390, 844); await tidy('that menu on a phone'); await look('list-phone'); await p.size(1400, 900); await p.click('#artLora');
    // Pointing at a file shows what it draws, before it is chosen.
    const spot = await p.run(`(()=>{const r=document.querySelector('#artLora option').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: spot[0], y: spot[1]});
    await p.until(`document.querySelectorAll('#tipBubble img').length===2&&[...document.querySelectorAll('#tipBubble img')].every(i=>i.naturalWidth>0)`, 'the first two scenes of that result');
    assert.equal(await p.run(`artNow().lora`), '厚塗人物-v1-700.safetensors', 'nothing is chosen by that'); await look('hover');
    assert.equal(await p.run(`(()=>{const b=document.querySelector('#tipBubble').getBoundingClientRect();return [...document.querySelector('#artLora').options].some(o=>{const r=o.getBoundingClientRect();return r.left<b.right&&b.left<r.right&&r.top<b.bottom&&b.top<r.bottom})})()`), false, 'the choices stay in view');
    await p.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 5, y: 5}); await p.until(`!document.querySelector('#tipBubble')`, 'it leaves with the mouse');
    await tidy('the results of a training in the menu'); await p.key('Escape', 27);
    assert.deepEqual(await p.run(`[document.querySelector('#artLora').matches(':open'),document.querySelector('#artMenu').open]`), [false, true], 'Escape closes the list and leaves the menu');
    await p.key('Escape', 27); assert.equal(await p.run(`document.querySelector('#artMenu').open`), false);
    // A result alone is a look at once.
    await open(); await p.until(`document.querySelector('#trainChoice').value==='厚塗人物'&&${shown('#trainUse')}`, 'the list is read');
    const size = Buffer.alloc(8); size.writeUInt32LE(Buffer.byteLength(head)); fs.writeFileSync(alone, Buffer.concat([size, Buffer.from(head)]));
    await p.run(`(()=>{const c=document.querySelector('#trainChoice');c.value='';c.dispatchEvent(new Event('change'));})()`);
    await upload('#trainImport', path.join(folder, 'base.png')); await p.until(`/這不是 LoRA/.test(${text('#importNote')})`, 'another file is refused in words');
    assert.match(p.problems.splice(0).join(), /^[^,]*400[^,]*style-import[^,]*$/, 'and the browser logs nothing else');
    await p.file('#importFile', [alone]);
    await p.until(`!document.querySelector('#trainDialog').open&&artNow()?.lora==='別人的.safetensors'&&artNow().name==='水墨'&&artNow().text==='NQI，水墨插畫'`, 'a style file is chosen right away');
  },
};
