// What the mouse shows when it rests on something is a short name, on every page that this walk opens.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from './driver.mjs';

// The words that a mouse is shown when it rests somewhere are the name of what lies below it: at most 14 Chinese characters,
// and the keys for it in brackets after that. They are never a sentence, and never the words of a request.
// What has to be known stands on the page, where a finger finds it too. A control that is off may say why, in the words of this list.
const REASONS = [
  '先分析底圖並採用風格', '文字超過 [\\d,]+ 字，請先縮短', '工作台離線，正在重新連線', '先描述想要的畫面', // the button that starts
  '套用後的文字不可超過 4000 字。', '範本名稱與內容都必須填寫。',                                           // ... of a style that cannot be used as it is
  '用「純 prompt」時不會自動修正',                                                                           // the correction of a training
];
export const TITLES = `(()=>{
  const reasons=${JSON.stringify(REASONS)}.map(r=>RegExp('^'+r+'$')),width=s=>[...s].reduce((n,c)=>n+(c>'\\u2e80'?1:.5),0),out=[];
  for(const e of document.querySelectorAll('[title]')){
    const title=e.getAttribute('title'); // e.title of a form is the field in it that has this name
    if(!title||!e.checkVisibility({visibilityProperty:true}))continue;
    if(e.matches('.pick-trail button,.pick-list button,.pick-shot'))continue; // the name of a folder or a file on the computer, which may be cut on the page
    if((e.matches(':disabled')||e.querySelector(':scope>:disabled'))&&reasons.some(r=>r.test(title)))continue;
    if(width(title.replace(/（[^（）]{1,16}）$/,''))>14||/[。；\\n]/.test(title))out.push((e.id||e.className||e.localName)+' has too much in its title: '+title.slice(0,60));
  }
  return [...new Set(out)];})()`;

// Every page with long words in it, on a computer and on a phone.
export async function titles({p, control, shown, text, training, side, viewCurrent, deedRow, folder, HOME, edits = false}) {
  const LONG = '雨後的港口，木棧道上站著一位撐紅傘的少年，他左手提著一只舊皮箱，遠處的燈塔剛剛亮起來。'.repeat(8), NAME = '用在季節卡片和節慶海報上的水彩暈染畫風', shots = process.env.NOCTQ_PAGE_SHOTS, wrong = [];
  let size = '';
  const see = async (where, selector) => {
    if (selector) await p.until(shown(selector), where + ' at ' + size, 12000);
    await sleep(200); wrong.push(...(await p.run(TITLES)).map(x => `${where} at ${size}: ${x}`));
    if (shots) await p.shot(path.join(shots, `titles-${where.replaceAll(' ', '-')}-${size}.png`));
  };
  const press = q => p.run(`document.querySelector(${JSON.stringify(q)}).click()`), away = async (q, gone) => { await press(q); await p.until(gone); };
  const post = (at, body) => p.run(`fetch('${at}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}).then(async r=>{const out=await r.json();if(!r.ok)throw Error(JSON.stringify(out));return out;})`);
  // The check itself: a sentence and too many words are found, a name with its keys is not.
  const plant = title => p.run(`(()=>{const b=document.querySelector('#homeAll'),was=b.title;b.title=${JSON.stringify(title)};const out=${TITLES}.filter(x=>x.startsWith("homeAll")).length;b.title=was;return out;})()`);
  await p.until(shown('#homeAll')); assert.deepEqual([await plant('按下去。'), await plant(LONG), await plant('一二三四五六七八九十一二三四五'), await plant('先描述想要的畫面，才能開始畫圖'), await plant('關閉（Ctrl+Shift+Z）')], [1, 1, 1, 1, 0]);

  await post('/api/folders', {name: '給朋友看的雨天港口和燈塔的那一批圖', ids: [await p.run(`data.jobs.find(j=>/木棧道/.test(j.prompt)&&j.result).id`)]}); await p.until(`data.folders?.length===1`);
  if (edits) {
    // What only a change brings: the one before beside it, several pictures from one request, and a part of a picture. Then a photo that is no picture of the workbench yet.
    await control({steps_delay: .01}); await p.run(`quantity.value='1';quantity.oninput()`);
    const start = async (where, words, n) => { const before = await p.run('data.jobs.length'); await p.type('#prompt', words); await p.until('!submit.disabled'); await press('#submit'); await p.until(`data.jobs.length>=${before + n}&&!data.active&&!isBusy()&&data.jobs[0].status==='done'`, where, 60000); await p.until(`${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').src.includes(data.jobs[0].id)`, where + ' is on the canvas'); };
    const compared = async where => { await press('#canvasCompare'); await p.until(`document.querySelector('#compareDialog').open&&document.querySelector('#compareAfter').naturalWidth>0`); await see(where, '.v154-compare-controls'); await p.key('Escape', 27); await p.until(`!document.querySelector('#compareDialog').open`); };
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      size = w + 'x' + h; if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h);
      await p.go(HOME); await p.run(`studio.show(data.jobs.find(j=>j.result&&!j.reference_url))`); await p.run(`document.querySelector('#canvasEdit').click()`); await p.until('studio.making()'); await p.run(`quantity.value='2';quantity.oninput()`);
      await start('two changes of one request', '把背景改成下雪的晚上，' + LONG, 2); await see('a change that is drawn');
      {const {root} = await p.send('DOM.getDocument'), {nodeId} = await p.send('DOM.querySelector', {nodeId: root.nodeId, selector: '#prompt'}), {nodes} = await p.send('Accessibility.getPartialAXTree', {nodeId, fetchRelatives: false}); if (!nodes[0].ignored && !nodes[0].name?.value) wrong.push('the box for the words has no name at ' + size);}
      await press('#deeds>summary'); await see('more beside a change', '#pictureMenu'); await p.key('Escape', 27); await compared('before and after');
      await press('.batch-strip .text-action'); await see('two pictures of one request', '.batch-dialog[open] .batch-card'); await press('.batch-dialog[open] [data-batch-focus=pick]');
      const arrow = `document.querySelector('.batch-close').getBoundingClientRect().top-document.querySelector('.batch-dialog[open]').getBoundingClientRect().top`, was = await p.run(arrow); await p.click('.batch-dialog[open] .batch-asks'); await see('all the words above a group'); if (Math.abs(await p.run(arrow) - was) > 1) wrong.push('the way back of a group slides down beside its words at ' + size); await press('.batch-close');
      await viewCurrent(); await press('#previewStar'); await see('where a favourite can go', '#starTo'); await press('#previewDots'); await press(await deedRow('previewInfo')); await p.run(`document.querySelector('#infoMore').open=true`); await see('all the details', '#infoExtra a'); if (!/放大精修後[\d,]+ × [\d,]+，約/.test(await p.run(text('#infoFacts')))) wrong.push('nothing tells how large a refined picture will be at ' + size); await press('#infoClose');
      await p.run('imagePreview.close()');
    }
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      size = w + 'x' + h; if (w > 1000) await p.size(w, h); else await p.phone(w, h);
      await p.go(HOME); await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1')); await p.click('#backToLook'); await p.until('!studio.making()'); await p.click('#deeds>summary'); await see('a photo of my own', '#refineNow');
      const told = await p.run(`['#refineNow small','#cutoutNow small'].map(q=>document.querySelector(q)).map(e=>(r=>r.width>20&&r.height>10?e.textContent:'')(e.getBoundingClientRect()))`); if (!/2368 × 1776/.test(told[0]) || !/透明/.test(told[1])) wrong.push('what is made of a photo is not told at ' + size + ': ' + told);
      await p.run(`document.querySelector('#deeds').open=false`); if (w < 1000) continue; await p.click('#canvasEdit'); await p.until('studio.making()');
      await press('#circleOpen'); await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawPaint').disabled`); await sleep(300);
      {const [x, y, across, down] = await p.run(`(r=>[r.left,r.top,r.width,r.height])(document.querySelector('#drawCanvas').getBoundingClientRect())`); await p.drag([x + across * .4, y + down * .4], [x + across * .6, y + down * .6]);}
      await p.until(`/可修改/.test(${text('#maskStats')})`); await see('a part that is chosen'); await press('#drawApply'); await p.until(`!document.querySelector('#drawDialog').open`);
      await start('a change of one part', '把中間的燈塔改成紅色，' + LONG, 1); await compared('a part before and after');
    }
    assert.deepEqual([...new Set(wrong)], []); return;
  }
  await p.click('#homeArt'); await p.click('#styleOpen'); await p.until(`document.querySelector('#styleDialog').open`); await p.pick('#styleChoice', 'new');
  await p.type('#recipeName', NAME); await p.type('#recipeSource', '水彩暈染，留白很多。'); await p.click('#recipeSave'); await p.until(`ownLooks.some(x=>x.name===${JSON.stringify(NAME)})`); size = '1366'; await see('own style', '#styleDialog'); await p.click('#styleClose');
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    size = w + 'x' + h; if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h);
    await p.go(HOME); await see('home', '#homeAll');
    await p.run(`setArt({key:'m:'+${JSON.stringify(NAME)},values:{}});quantity.value='4';quantity.oninput();const n=document.querySelector('#negativeText');if(n){n.value=${JSON.stringify(LONG.slice(0, 90))};n.dispatchEvent(new Event('input',{bubbles:true}));}void 0`);
    await p.type('#prompt', LONG); await see('long words on home');
    await press('#setOpen'); await see('settings', '#setBox');
    for (const id of ['exampleMenu', 'artMenu', 'writeMenu']) { await press(`#${id}>summary`); await see(id, `#${id} .sheet`); await p.run(`document.querySelector('#${id}').open=false`); }
    await p.run('openSet(false)');
    // Pictures: one that is drawn, others that wait, the wall and the window of one picture.
    await control({steps_delay: 1}); await p.run(`quantity.value='2';quantity.oninput()`); await p.until(`!submit.disabled`); await press('#submit'); await p.until(`!!data.active&&${shown('#newPicture')}`);
    await p.click('#newPicture'); await p.type('#prompt', LONG.slice(3)); await p.until('!submit.disabled'); await see('it joins the line'); await press('#submit'); await p.until(`(data.line??[]).length>0`);
    await press('#lineOpen'); await see('line', '#queueList button'); await press('#queueDialog .image-preview-close'); await see('while it is drawn');
    await p.run(`fetch('/api/unqueue',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ids:data.line.map(x=>x.id)})})`); await control({steps_delay: .01}); await p.until('!data.active&&!isBusy()', 'all is drawn', 60000);
    await p.go(HOME); await press('#homeAll'); await p.until('!studio.home()'); await see('all pictures');
    await viewCurrent(); await p.until('imagePreviewPhoto.naturalWidth>0'); await see('one picture', '#previewEdit');
    await press('#previewDots'); await see('what can be done', '#pictureMenu'); await press(await deedRow('previewInfo')); await see('details', '#infoClose'); await press('#infoClose'); await p.until('!detailsSheet.open');
    await press('#previewWords'); await see('all the words', '#readDialog'); await p.run('noctqRead.leave()'); await viewCurrent();
    await press('#previewDots'); await press(await deedRow('previewGroup')); await see('group', '.batch-sheet .batch-card'); await press('.batch-views>button:first-child'); await see('the steps of a group', '.batch-sheet .vstep'); await press('.batch-views>button:last-child');
    await press('.batch-sheet [data-batch-focus=pick]'); await see('choosing in a group', '.batch-sheet .batch-card'); await press('.batch-sheet .batch-card .batch-open'); await see('one of a group'); await p.run(`document.querySelector('.batch-dialog[open]')?.close();imagePreview.close()`);
    await viewCurrent(); await press('#previewEdit'); await p.until('studio.making()'); await p.type('#prompt', LONG); await see('a change', '#circleOpen'); await press('#basePin'); await see('a base that stays');
    await press('#writeWide'); await see('words over the whole window'); await p.run(`document.querySelector('#wideDone').checkVisibility()&&document.querySelector('#wideDone').click()`);
    await press('#circleOpen'); await p.until(`document.querySelector('#drawBase').naturalWidth>0`); await see('region', '#drawDialog'); await press('#drawClose');
    await p.go(HOME); await p.run('studio.library(true)'); await see('library', '#jobs .job'); await p.click('#jobs .prompt-preview'); await p.until('imagePreview.open', 'the words of a card, which are cut, lead to all of them'); await p.run('imagePreview.close()');
    if (w > 1000) { // With Ctrl the words of a card choose its picture, as the picture itself does.
      const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('#jobs .prompt-preview').getBoundingClientRect())`); for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1, modifiers: 2});
      if (!await p.run('managing&&selected.size>0&&!imagePreview.open')) wrong.push('Ctrl and a press on the words of a card do not choose it'); await p.run('imagePreview.open&&imagePreview.close();managing=false;selected.clear();draw()');
    }
    await press('#trash'); await see('trash', '#trashHint'); await p.run('studio.library(false)');
    await press('#talkOpen'); await see('conversation', '#talkText'); await press('#talkClose');
    await press('#settingsOpen'); await see('the window of the settings', '#settingsDialog');
    for (const id of await p.run(`[...document.querySelectorAll('#settingsLayers [aria-controls]')].filter(e=>e.checkVisibility()).map(e=>e.getAttribute('aria-controls'))`)) { await press(`[aria-controls=${id}]`); await see(id); await press('.layer-back'); }
    await p.run(`document.querySelector('#settingsDialog').close()`);
  }
  // A training: its cards, the pictures of a run, and one of them in the whole window. The longer words of the writer can be read by a press, on a phone too.
  const written = LONG.slice(5), scenes = [LONG, '一位老人'].map(words => ({words, text: written, file: null})), result = n => ({file: n ? `厚塗人物-v1-${n}.safetensors` : null, steps: n, pictures: [n ? null : '1.png', null]});
  size = '1440x900'; await p.touch(false); await p.size(1440, 900); await p.go(HOME);
  const drawn = await p.run(`(()=>{const c=document.createElement('canvas');c.width=c.height=300;c.getContext('2d').fillRect(40,40,99,99);return c.toDataURL().split(',')[1];})()`); fs.writeFileSync(path.join(folder, 'tiny.png'), Buffer.from(drawn, 'base64'));
  const FILE = '雨後的港口木棧道上撐著紅傘的少年和遠處剛剛亮起來的燈塔.png'; fs.copyFileSync(path.join(folder, 'small.png'), path.join(folder, FILE));
  const trials = await training('base.png', 'tiny.png', FILE); fs.copyFileSync(path.join(folder, 'base.png'), path.join(trials, '1.png')); await see('cards of a training', '.train-card');
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    size = w + 'x' + h; if (w < 1000) { await p.phone(w, h); await side('prep'); await see('cards of a training', '.train-card'); }
    if (w > 1000) await side('prep'); await p.click('.train-small+.tip:not([hidden])'); await p.until(`/短邊不到 512/.test(document.querySelector('#tipBubble')?.textContent)`, 'the i beside a warning tells why'); await see('why a picture is marked'); await p.key('Escape', 27); await p.until(`!document.querySelector('#tipBubble')`);
    await press('.train-card .train-full'); await see('a picture of the training', '#picStrip'); await press('#picDialog .image-preview-close'); await p.until(`!document.querySelector('#picDialog').open`);
    await p.run(`window.run=${JSON.stringify({step: 'train', phase: 'train', version: 1, trying: 500, done: 500, total: 1000, left: 1300, after: 420, began: Date.now() / 1000 - 1200, text: '正在訓練', curve: [[1, .1], [500, .05]], scenes, results: [result(0), result(500)], trials: [['1.png', 0, 0]]})}`);
    await side('run'); await p.until(shown('#liveTrials button'), 'the first trial picture'); await see('a run');
    await p.click('#liveTrials button'); await p.until(shown('#trialPhoto')); await see('a trial picture'); const cut = `(e=>e.scrollHeight>e.clientHeight+1)(document.querySelector('#trialWords'))`, all = await p.run(text('#trialWords'));
    if (!all.includes(LONG) || !all.includes('補寫成：' + written)) wrong.push('the words of a trial picture are not all there at ' + size);
    await p.click('#trialWords'); await sleep(100); await see('the words of a trial picture'); if (!await p.run(`document.querySelector('#trialWords').classList.contains('open')&&(e=>!${cut}||getComputedStyle(e).overflowY==='auto')(document.querySelector('#trialWords'))`)) wrong.push('a press does not show all the words of a trial picture at ' + size);
    await p.click('#trialWords'); await p.until(`!document.querySelector('#trialWords').classList.contains('open')`, 'the next press folds them again');
    await p.key('Escape', 27); await p.until(`!document.querySelector('#trialDialog').open`);
    await side('pick'); await see('what was trained', '#trainScenes figcaption'); await p.click('#trainScenes figcaption'); await see('its words in full'); if (!await p.run(`(e=>e.classList.contains('open')&&e.textContent.includes(${JSON.stringify('補寫成：' + written)}))(document.querySelector('#trainScenes figcaption'))`)) wrong.push('a press does not show the words below a trial picture at ' + size);
    await p.click('#trainScenes figcaption'); await p.until(`!document.querySelector('#trainScenes figcaption').classList.contains('open')`, 'the next press folds them again'); await side('run');
  }
  assert.deepEqual([...new Set(wrong)], []);
}
