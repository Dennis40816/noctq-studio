// Another program has the card. What was asked for on the page waits its turn, and says for whom where it was pressed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from './driver.mjs';

export async function inturn({p, control, ollama, folder, home, shown, text, tidy, isle, group, checks}) {
  const WHO = '顯卡由「other」環境使用中（生圖）', LINE = '排隊中 · ' + WHO, note = path.join(folder, 'taken'), shots = process.env.NOCTQ_PAGE_SHOTS;
  const look = async name => { if (shots) { await sleep(250); await p.shot(path.join(shots, `inturn-${name}.png`)); } };
  const answer = (value, more = {}) => control({answer: typeof value === 'string' ? value : JSON.stringify(value), delay: 0, ...more}, ollama);
  const lease = `fetch('/api/gpu-status').then(r=>r.json()).then(s=>s.lease)`, stands = `(async()=>(await ${lease}).waiting.length>0)()`;
  // The process that runs this flow takes the card like any other program would, see test_page.py.
  const taken = async (name = 'other') => { fs.writeFileSync(note, name + ' image'); await p.until(`(async()=>{const l=await ${lease};return l.state==='busy'&&l.environment==='${name}'&&!l.own;})()`, 'another program has the card'); };
  const free = () => fs.writeFileSync(note, ''), nobody = what => p.until(`(async()=>!(await ${stands})&&!data.analyzing)()`, what + ': nothing of it is left in the line', 9000);
  const good = async where => { await tidy(where); for (const check of checks) assert.deepEqual(await p.run(check), [], where); };
  const small = async (w = 390, h = 844) => { await p.touch(true); await p.phone(w, h); }, wide = async () => { await p.touch(false); await p.size(1440, 900); };

  await p.pick('#helper', 'ollama'); await small(); await p.go(home);

  // The star. It says for whom it waits, and the time in the line is no reason to give up. The same press stops it.
  const field = `document.querySelector('#recipeSource').value`, said = text('#formSay'), star = `document.querySelector('#formGo').title`, spoken = '水彩那種暈暈的，柔和的[光線]，紙紋明顯', formed = '水彩畫。顏料暈開，紙紋明顯。\n柔和的[光線]。';
  await answer({text: formed, apart: [], open: []}); await p.click('#artMenu summary'); await p.click('#styleOpen'); await p.until(`document.querySelector('#styleDialog').open`); await p.pick('#styleChoice', 'new');
  await p.type('#recipeSource', spoken); await p.run('document.activeElement.blur()'); await taken();
  await p.click('#formGo'); await p.until(`${said}===${JSON.stringify(LINE)}`, 'the star says for whom it waits'); assert.equal(await p.run(star), '停止');
  assert.deepEqual([await p.run(isle.says), await p.run(text('#runtimeState'))], ['排隊中', '排隊中'], 'the island too'); await p.run(`document.querySelector('#formGo').scrollIntoView({block:'center'})`); await good('the star in the line'); await look('star-390');
  await sleep(600); await p.click('#formGo'); await p.until(`${said}==='已停止，原文沒有變。'`); await nobody('the star was stopped'); assert.equal(await p.run(field), spoken);
  await p.click('#formGo'); await p.until(`${said}===${JSON.stringify(LINE)}`); await wide(); await p.run(`document.querySelector('#formGo').scrollIntoView({block:'center'})`); await tidy('the star in the line, wide'); await look('star-1440'); await small();
  await answer({text: formed, apart: [], open: []}, {delay: 3}); free(); await p.until(`${said}==='正在載入模型，接著重新編排…'`, 'its turn'); await p.until(`${field}===${JSON.stringify(formed)}`, 'the new text', 30000);

  // The other program may use the same name of environment. It is not this workbench.
  const other = '顯卡由另一個程式使用中（生圖'; await taken('main'); await p.click('#formGo'); await p.until(`${said}===${JSON.stringify('排隊中 · ' + other + '）')}`, 'it is named as another program'); await tidy('behind a program with the same name'); await look('same-name-390');
  await p.click('#formGo'); await p.until(`${said}==='已停止，原文沒有變。'`); await nobody('stopped'); await p.key('Escape', 27); await p.until(`!document.querySelector('#styleDialog').open`); await isle.open(); await p.until(`${text('#leaseLine')}.startsWith(${JSON.stringify(other)})`, 'the page of the card says the same'); await look('same-name-card-390');
  await isle.shut(); free(); await p.click('#artMenu summary'); await p.click('#styleOpen'); await p.until(`document.querySelector('#styleDialog').open`); assert.equal(await p.run(field), formed);

  // The gaps of a style. Whoever closes the window does not wait any more.
  await taken(); await p.type('#recipeBrief', '下雨的街上'); await p.run('document.activeElement.blur()'); await p.click('#recipeFill'); await p.until(`${text('#recipeFillStatus')}===${JSON.stringify(LINE)}`, 'the gaps');
  await p.run(`document.querySelector('#recipeFillStatus').scrollIntoView({block:'center'})`); await good('the gaps in the line'); await look('gaps-390');
  await p.key('Escape', 27); await p.until(`!document.querySelector('#styleDialog').open`); await nobody('the window was closed');

  // Who is in front. The seconds begin when its turn comes.
  await p.type('#prompt', '花瓶後面有一顆檸檬'); await p.run('prompt.blur()'); await p.click('#setOpen'); await p.click('#placesOpen'); await p.until(`document.querySelector('#placesDialog').open`);
  await answer({places: [{things: [{name: '花瓶', how: 'part', seen: ''}, {name: '檸檬', how: 'part', seen: '半顆'}]}]}, {delay: 3}); await p.click('#placesFind'); await p.until(`${text('#placesState')}===${JSON.stringify(LINE)}`, 'the places'); await good('the places in the line'); await look('places-390');
  await sleep(3500); free(); await p.until(`/^正在從句子找… [0-3] 秒$/.test(${text('#placesState')})`, 'its turn'); await p.until(`/^找到 1 處/.test(${text('#placesState')})`, 'the places are there', 30000); await p.key('Escape', 27); await p.until(`!document.querySelector('dialog[open]')`);

  // The sentence in two languages.
  await p.run(`(x=>{if(!x.checked)x.click();})(document.querySelector('#promptToggle'))`); await taken(); await answer({zh: '花瓶後面有一顆檸檬', en: 'A lemon behind a vase'});
  await p.click('#promptTranslate'); await p.until(`${text('#promptHelpStatus')}===${JSON.stringify(LINE)}`, 'the two languages'); await good('the two languages in the line'); await look('translate-390');
  free(); await p.until(`/^對照已就緒/.test(${text('#promptHelpStatus')})`, 'both languages', 30000); await p.run(`document.querySelector('#promptToggle').click()`);

  // A picture is read. How long that takes is kept for the next time, without the time in the line.
  await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1')); await answer({zh: '左側的柔光，低彩度。', en: 'Soft light from the left, a muted palette and calm contrast.'}, {delay: 2}); await taken();
  await p.click('#insight summary'); await p.click('#describe1'); await p.until(`${text('#visionStatus')}===${JSON.stringify('底圖 · ' + LINE)}`, 'the picture'); await good('a picture in the line'); await look('picture-390');
  await isle.open(); await good('the island in the line'); assert.ok((await p.run(text('#isleSheet'))).includes(WHO)); await look('island-390'); await isle.shut();
  await sleep(6000); const at = Date.now(); free(); await p.until(`/中英分析已完成/.test(${text('#toastText')})||${shown('#styleAnswer')}`, 'it is read', 30000);
  const took = (Date.now() - at) / 1000, kept = await p.run(`recentVision('style').at(-1)`); assert.ok(kept >= 2 && kept < took + 2, `it read for ${kept} s, and ${took} s went by after the line`); await p.run(`document.querySelector('#dismissStyle').click()`);

  // The pose of a photo.
  await taken(); await p.click('#regionPanel summary'); await p.file('#poseFile', [path.join(folder, 'photo.png')]); await p.until(`${text('#regionStatus')}===${JSON.stringify(LINE)}`, 'the pose'); await good('a pose in the line'); await look('pose-390');
  free(); await p.until(`prompt.value.includes('讓他改成這個姿勢：')`, 'the words of the pose', 30000);

  // How much a model can think. Its engine is asked under the card as well, and the same button stops that.
  const ASK = '查思考強度', ask = `document.querySelector('#modelTalkThink').parentElement.querySelector('button')`, words = `document.querySelector('#modelTalkThink').parentElement.querySelector('small')`;
  await p.click('#settingsOpen'); await group('modelBox'); await p.until(shown('#modelFiles')); await p.pick('#modelTalk', 'basalt:Fast-35B-Uncensored'); assert.equal(await p.run(`${ask}.textContent`), ASK); await taken();
  await p.run(`${ask}.click()`); await p.until(`${words}.textContent===${JSON.stringify(LINE)}&&${words}.checkVisibility()`, 'the levels'); assert.equal(await p.run(`${ask}.textContent`), '停止'); await p.run(`${ask}.scrollIntoView({block:'center'})`); await good('the levels in the line'); await look('levels-390');
  await wide(); await p.run(`${ask}.scrollIntoView({block:'center'})`); await tidy('the levels in the line, wide'); await look('levels-1440');
  const tops = await p.run(`[...document.querySelectorAll('#modelTalkRow>label,#modelTalkRow>select,#modelTalkRow>.tip')].map(e=>{const r=e.getBoundingClientRect();return Math.round(r.y+r.height/2);})`); assert.ok(Math.max(...tops) - Math.min(...tops) < 3, 'the row stays as it is: ' + tops); await small();
  await p.run(`${ask}.click()`); await p.until(`${ask}.textContent==='${ASK}'&&!${words}.checkVisibility()`, 'it was stopped'); await nobody('the levels were stopped'); assert.equal(await p.run(shown('#modelNote')), false, 'and that is no failure');
  await p.run(`${ask}.click()`); await p.until(`${words}.textContent===${JSON.stringify(LINE)}`); free(); await p.until(`${shown('#modelTalkThink')}&&!${ask}.checkVisibility()&&!${words}.checkVisibility()`, 'the engine has said it', 30000); await p.key('Escape', 27);

  // The dummy of a video, on a page of its own.
  const pose = (t, hand) => ({t, view: 'front', x: .5, body: 'stand', right_hand: hand, left_hand: 'down'});
  await answer({poses: [pose(0, 'down'), pose(1, 'up out')]}, {delay: 4}); await p.send('Page.navigate', {url: home + 'video'}); await p.until(`location.pathname==='/video'&&document.readyState==='complete'&&!!document.querySelector('#setOpen')?.textContent`, 'the page of the video'); await p.click('#dummyOpen'); await p.until(`document.querySelector('#dummy').open`); await taken();
  await p.type('#dummyWish', '揮手'); await p.click('#dummyPut'); await p.until(`${text('#dummyState')}===${JSON.stringify(LINE)}`, 'the dummy'); await tidy('the dummy in the line'); await look('dummy-390');
  await sleep(2500); free(); await p.until(`/^Qwen4 在擺動作（[0-2] 秒）/.test(${text('#dummyState')})`, 'its turn'); await p.until(`videoDummy.get().length===2`, 'it is posed', 30000);
}
