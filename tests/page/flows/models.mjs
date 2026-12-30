// {"settings": {"ollama": true, "basalt": true}}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, group, tidy} from '../kit.mjs';

export default {
  // Every model of the settings file: what is missing, what each one is for, which one has the card, and which one to take.
  async models() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `models-${name}.png`)); } };
    const state = text('#modelState'), how = text('[aria-controls=modelBox] small'), warned = `document.querySelector('#settingsOpen').classList.contains('warned')`, row = name => `[...document.querySelectorAll('#modelList li')].find(x=>x.querySelector('strong').textContent==='${name}')`, rows = `[...document.querySelectorAll('#modelList li')].map(x=>x.querySelector('.mark').textContent+x.querySelector('strong').textContent).join()`;
    const main = path.join(folder, 'main'), put = (file, data) => { fs.mkdirSync(path.dirname(path.join(main, file)), {recursive: true}); fs.writeFileSync(path.join(main, file), data); };
    const head = Buffer.from(JSON.stringify({w: {dtype: 'U8', shape: [64], data_offsets: [0, 64]}})), size = Buffer.alloc(8), whole = (size.writeBigUInt64LE(BigInt(head.length)), Buffer.concat([size, head, Buffer.alloc(64)]));
    const ask = (name, what, body) => p.run(`fetch('/api/training/'+encodeURIComponent('${name}')${what ? `+'/${what}'` : ''}${body ? `,{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}` : ''}).then(r=>r.json())`);
    // Without a training only the one that a new training would take is told. The first answer is late, and nothing is claimed until then.
    await p.run(`(()=>{const real=window.fetch;window.answer={};window.fetch=async(u,...r)=>{const a=window.answer[u];return a===undefined?real(u,...r):typeof a==='number'?(await new Promise(f=>setTimeout(f,a)),real(u,...r)):a===null?Promise.reject(new TypeError('gone')):Response.json({...await real(u,...r).then(x=>x.json()),...a})}})()`);
    await p.run(`answer['/api/models']=700`); await p.click('#settingsOpen'); await group('modelBox'); assert.deepEqual(await p.run(`[${state},${how},${shown('#modelFiles')},${warned}]`), ['正在確認模型有沒有到齊…', '正在確認…', false, false]); await tidy('nothing is known yet');
    await p.until(`${how}==='還缺 5 項'`, 'the files are missing'); await p.run(`delete answer['/api/models']`);
    assert.deepEqual(await p.run(`[${state},${warned},document.querySelector('#settingsOpen').title]`), ['還缺 5 項：生圖模型、VAE、官方 8B（內建）…。補好會自己變綠。', true, '設定\n模型：還缺 5 項'], 'seen from outside');
    assert.equal(await p.run(rows), '✗生圖模型,✗VAE,✗官方 8B（內建）,✗去審查 8B,✗Fast,✓helper:test,✓Second', 'what is missing comes first'); assert.deepEqual(await p.run(`[document.querySelector('#modelStyle').selectedOptions[0].text,document.querySelector('#modelWriter').value,${text('#modelFresh')}]`), ['新的訓練', 'ollama', '之後新建的訓練會用這兩個。已經有的訓練不會變。'], 'without a training there is what a new one begins with');
    assert.match(await p.run(`${row('生圖模型')}.innerText`), /用在：畫圖、去背、訓練[^]*NoctQ_V4_int8_convrot\.safetensors[^]*找不到這個檔案。請放進 .*diffusion_models.*下載頁[^]*7\.3 GB/); assert.match(await p.run(`${row('Second')}.innerText`), /現在沒有用到[^]*second:35b[^]*23\.9 GB/);
    await tidy('models are missing'); await look('missing'); await p.run(`document.querySelector('#modelFiles').scrollIntoView()`); await tidy('the list'); await look('missing-list');
    // Put there, they are seen without a click. A half one is told as well.
    for (const [place, name] of [['diffusion_models', 'NoctQ_V4_int8_convrot'], ['vae', 'qwen_image_2.1_vae_bf16'], ['text_encoders', 'qwen3vl_8b_int8_convrot']]) put(`comfy/models/${place}/${name}.safetensors`, whole);
    put('comfy/models/text_encoders/other_uncensored.safetensors', whole.subarray(0, 40)); put('models/Fast-35B-Uncensored.basalt', 'x');
    await p.until(`${how}==='還缺 1 項'`, 'the files have come', 20000); assert.match(await p.run(`${row('去審查 8B')}.innerText`), /檔案不完整。還在複製就等它做完/);
    put('comfy/models/text_encoders/other_uncensored.safetensors', whole); await p.run(`models.open()`); await p.until(`${how}==='都準備好了'`, 'all of them are there'); assert.deepEqual(await p.run(`[${state},${warned},document.querySelector('#modelState').dataset.verdict]`), ['需要的模型都準備好了。', false, 'yes']); await look('all');
    // The workbench does not answer: that is told, the list stays, and it comes back by itself.
    await p.run(`answer['/api/models']=null;models.open()`); await p.until(`/^讀不到模型的狀態，會自己再試/.test(${state})&&${how}==='讀不到模型的狀態'`, 'no answer'); assert.equal((await p.run(rows)).split(',').length, 7, 'what was known stays'); await tidy('no answer'); await look('no-answer');
    await p.run(`delete answer['/api/models'];models.open()`); await p.until(`${how}==='都準備好了'`, 'it answers again');
    // Who has the card, from the two things that tell it: the lease, and what the engines have loaded.
    const lease = {state: 'warm', environment: 'main', mine: true, task: 'image', label: '生圖', model: 'NoctQ V4', seconds: 5, waiting: []}, use = name => `${row(name)}.querySelector('.on-card')?.textContent`;
    await p.run(`answer['/api/gpu-status']=${JSON.stringify({lease, loaded: ['second:35b']})}`); await p.until(`${use('生圖模型')}==='留在顯示卡'&&${use('Second')}==='留在顯示卡'&&!${use('VAE')}`, 'both are kept'); assert.match(await p.run(text('#modelCard')), /^模型仍留在顯存.*\n模型：NoctQ V4$/);
    assert.equal(await p.run(shown('#modelRelease')), true); await tidy('models on the card'); await look('card'); await p.run(`answer['/api/gpu-status']=${JSON.stringify({lease: {...lease, state: 'busy', use: '寫文字', model: 'Fast'}, loaded: []})}`); await p.until(`${use('Fast')}==='使用中'&&!${use('生圖模型')}&&!${shown('#modelRelease')}`, 'another one works');
    await p.run(`answer['/api/gpu-status']=${JSON.stringify({lease})}`); await p.until(shown('#modelRelease')); await p.run(`delete answer['/api/gpu-status']`); await p.click('#modelRelease'); await p.until(`/釋出/.test(${text('#toastText')})&&!${shown('#modelRelease')}`, 'the card is given back');
    // What is chosen here is what the other windows have, and the list says what each one is for.
    await p.pick('#helper', 'clip'); assert.match(await p.run(`${row('去審查 8B')}.innerText`), /用在：補寫、讀圖、看圖核對/); assert.match(await p.run(`${row('官方 8B（內建）')}.innerText`), /用在：畫圖、訓練\n/); assert.equal(await p.run(`withHelper({}).helper`), 'clip'); await p.pick('#helper', 'builtin');
    for (const name of ['水彩', '厚塗人物']) { await ask(name, 'create', {}); await sleep(50); }
    await p.run(`models.open()`); await p.until(`document.querySelectorAll('#modelStyle option').length===3`, 'the trainings are listed'); assert.deepEqual(await p.run(`[...document.querySelectorAll('#modelTraining .choice>select')].map(s=>s.value)`), ['厚塗人物', 'ollama', 'ollama'], 'the newest one is open'); assert.equal(await p.run(text('#modelFresh')), '只改「厚塗人物」。新的訓練用「helper:test」寫描述和檢查。');
    await p.pick('#modelStyle', '水彩'); await p.pick('#modelWriter', 'basalt:Fast-35B-Uncensored'); await p.until(`document.querySelector('#modelChecker').value==='basalt:Fast-35B-Uncensored'`, 'one model does both until another one is chosen');
    await p.pick('#modelChecker', 'clip'); await p.until(`${row('去審查 8B')}.innerText.includes('檢查描述（水彩）')`); const chosen = async name => { const {settings} = await ask(name); return [settings['描述模型'], settings['檢查模型']]; };
    assert.deepEqual([await chosen('水彩'), await chosen('厚塗人物')], [['basalt:Fast-35B-Uncensored', 'clip'], ['ollama', 'ollama']], 'each training has its own'); assert.match(await p.run(`${row('Fast')}.innerText`), /用在：對話、寫描述（水彩）/);
    await p.pick('#modelStyle', '厚塗人物'); assert.equal(await p.run(`document.querySelector('#modelWriter').value`), 'ollama');
    await p.run(`answer['/api/training/'+encodeURIComponent('厚塗人物')+'/settings']=null`); await p.pick('#modelWriter', 'builtin'); await p.until(`/^沒有存下。連不上工作台/.test(${text('#modelNote')})&&document.querySelector('#modelWriter').value==='ollama'`, 'what was not kept is not shown'); await tidy('not kept');
    await p.pick('#modelStyle', '水彩'); assert.equal(await p.run(shown('#modelNote')), false);
    for (const width of [360, 390]) { await p.size(width, 844); await p.run(`document.querySelector('#modelBox').scrollTop=0`); await tidy('models on a phone'); if (width === 390) await look('phone'); await p.run(`document.querySelector('#modelFiles').scrollIntoView()`); await tidy('the list on a phone'); }
    await look('phone-list'); await p.size(1366, 768); await p.run(`document.querySelector('#settingsDialog').close()`);
    // The training window has the same, and the trained names stay with it.
    await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelectorAll('#trainChoice option').length>2`); await p.pick('#trainChoice', '水彩'); await p.until(`document.querySelector('#trainWriter').value==='basalt:Fast-35B-Uncensored'&&document.querySelector('#trainChecker').value==='clip'`, 'the window of the training agrees');
  },
};
