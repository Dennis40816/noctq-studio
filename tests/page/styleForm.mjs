import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from './driver.mjs';

// The sparkle beside the text of a style: a model puts it into the common form, and what was there before stays one press away.
export async function styleForm({p, control, ollama, folder, home, shown, text, tidy, phones, disk, checks}) {
  const shots = process.env.NOCTQ_PAGE_SHOTS, look = async name => { if (shots) { await sleep(200); await p.shot(path.join(shots, `form-${name}.png`)); } };
  const answer = (value, more = {}) => control({answer: typeof value === 'string' ? value : JSON.stringify(value), delay: 0, ...more}, ollama);
  const field = `document.querySelector('#recipeSource').value`, said = text('#formSay'), go = '#formGo', on = `document.querySelector('#formChoice :checked').value`, focus = 'document.activeElement.id';
  const open = async button => { if (!await p.run(`document.querySelector('#artMenu').open`)) await p.click('#artMenu summary'); await p.click(button); await p.until(`document.querySelector('#styleDialog').open`); };
  const version = which => p.click(`#formChoice label:has([value=${which}])`);
  const spoken = '水彩那種暈暈的，淡淡的粉紫，一個銀色長頭髮的女生在下雨的街上，[髮色]頭髮，柔和的[光線]，紙紋明顯，高畫質', formed = '水彩畫。顏料暈開，柔和的[光線]，淡淡的粉紫。\n[髮色]頭髮。';
  const result = {text: formed, apart: ['一個銀色長頭髮的女生在下雨的街上', '高畫質'], open: ['線條', '背景']};
  await p.pick('#helper', 'ollama'); await p.phone(390, 844); await p.go(home);

  // The empty field shows the form, and there is nothing to rewrite.
  await open('#styleOpen'); await p.pick('#styleChoice', 'new');
  assert.match(await p.run(`document.querySelector('#recipeSource').placeholder`), /^媒材。線條/);
  assert.deepEqual(await p.run(`[document.querySelector('${go}').disabled,document.querySelector('${go}').title,${shown('#formBox')}]`), [true, '先寫幾個字', false]); await tidy('the empty form'); await look('empty');

  // While it writes the sparkle is the way to stop it, and the field can still be used.
  await p.type('#recipeSource', spoken); assert.equal(await p.run(`document.querySelector('${go}').title`), '重新編排成公版');
  await p.type('#recipeFields [data-key=髮色]', '銀色'); await p.type('#recipeFields [data-key=光線]', '晨光'); await p.run('document.activeElement.blur()');
  await answer(result, {delay: 20}); await p.click(go); await p.until(`document.querySelector('${go}').title==='停止'`); assert.match(await p.run(said), /重新編排…$/); await p.until('!!data.analyzing', 'the workbench says that it works');
  assert.ok(!['TEXTAREA', 'INPUT'].includes(await p.run('document.activeElement.tagName')), 'no keyboard comes up'); await tidy('while it writes'); await look('writes');
  await p.click(go); await p.until(`${said}==='已停止，原文沒有變。'`); assert.equal(await p.run(field), spoken);
  await p.until('!data.analyzing', 'the card is free again long before the answer', 9000);
  await answer(result, {delay: 1.5}); await p.click(go); await p.until(`document.querySelector('${go}').title==='停止'`); await p.type('#recipeSource', spoken + '！'); await p.until(`${said}==='內容已變更，沒有套用。'`); assert.equal(await p.run(field), spoken + '！');
  await p.type('#recipeSource', spoken);

  // The new text is in the field. What was taken out, what is lost and what was not said stand below it.
  const values = `[...document.querySelectorAll('#recipeFields input')].map(x=>x.dataset.key+'='+x.value).sort().join()`, filled = await p.run(values);
  await answer(result); await p.run('document.activeElement.blur()'); await p.click(go); await p.until(`${field}===${JSON.stringify(formed)}`, 'the new text');
  assert.equal(await p.run(on), 'new'); assert.equal(await p.run(values), filled, 'what was filled in stays'); assert.match(filled, /銀色/);
  assert.equal(await p.run(text('#formApartWords')), '這些像是畫面內容，已拿出來：一個銀色長頭髮的女生在下雨的街上、高畫質'); assert.equal(await p.run(text('#formOpen')), '沒提到：線條、背景（可以不寫）');
  assert.equal(await p.run(text('#formLost')), '新版沒有的字：紙紋明顯'); assert.equal(await p.run(shown('#formMissing')), false); assert.deepEqual(Object.keys(disk()), [], 'nothing is saved by it');
  assert.match(await p.run(text('#recipeUnsaved')), /還沒儲存/); assert.ok(!['TEXTAREA', 'INPUT'].includes(await p.run(`document.activeElement.matches('textarea,input:not([type=radio])')?'INPUT':''`)));
  const scroll = () => p.run(`document.querySelector('#formChoice').scrollIntoView({block:'center'})`);
  await scroll(); await tidy('the new text'); await phones('style form'); await p.phone(390, 844); await scroll(); await look('new-390');

  // Before and after: each keeps what is typed into it, and the switch stays where it is.
  const top = `document.querySelector('#formChoice').getBoundingClientRect().top`, was = await p.run(top);
  await version('old'); assert.equal(await p.run(field), spoken); assert.equal(await p.run(values), filled); assert.equal(await p.run(shown('#formApart')), false); assert.equal(await p.run(shown('#formLost')), true); assert.equal(await p.run(top), was, 'the switch does not move'); await look('old-390');
  await p.type('#recipeSource', spoken + '，邊緣軟'); await version('new'); assert.equal(await p.run(field), formed); await version('old'); assert.equal(await p.run(field), spoken + '，邊緣軟');
  await p.key('ArrowLeft', 37); assert.equal(await p.run(on), 'new', 'the arrows turn it too'); assert.equal(await p.run(field), formed);
  await p.click('#formBack'); assert.equal(await p.run(field), formed + '\n一個銀色長頭髮的女生在下雨的街上，高畫質。'); assert.equal(await p.run(shown('#formApart')), false);
  // Pressed again, what the person wrote first is still there.
  await p.click(go); await p.until(`${field}===${JSON.stringify(formed)}`); await version('old'); assert.equal(await p.run(field), spoken + '，邊緣軟'); await version('new');

  // Small, wide and with large letters.
  for (const [w, h, letters] of [[320, 640, ''], [320, 640, '130%'], [390, 844, '130%'], [1440, 900, '']]) {
    if (w < 1000) await p.phone(w, h); else { await p.touch(false); await p.size(w, h); }
    await p.run(`document.documentElement.style.setProperty('text-size-adjust','${letters}')`); await scroll(); await sleep(150);
    const name = `${w}${letters ? '-large' : ''}`; await tidy('the form at ' + name); if (w < 1000) for (const check of checks) assert.deepEqual(await p.run(check), [], name); await look(name);
    const size = await p.run(`(r=>[r.width,r.height])(document.querySelector('${go}').getBoundingClientRect())`); assert.ok(size.every(n => n >= (w < 1000 ? 44 : 40)), `${name}: ${size}`);
  }
  await p.run(`document.documentElement.style.removeProperty('text-size-adjust')`); await p.phone(390, 844);

  // With the keyboard open only the field and the switch need the room.
  await p.phone(390, 480); await p.click('#recipeSource'); await scroll(); assert.deepEqual(await p.run(`['#formChoice','#formNotes','.recipe-footer'].map(q=>document.querySelector(q).checkVisibility())`), [true, false, false]); await tidy('with the keyboard'); await look('keyboard'); await p.run('document.activeElement.blur()'); await p.phone(390, 844);

  // A gap that does not come back is asked for once more, and then named. In the version of the person it is there.
  await version('old'); await answer({text: '水彩畫。柔和的[光線]。', apart: [], open: []}); await p.click(go); await p.until(shown('#formMissing')); assert.match(await p.run(text('#formMissing')), /^新版少了：\[髮色\]/); await scroll(); await tidy('a gap is missing'); await look('missing');
  await version('old'); assert.equal(await p.run(shown('#formMissing')), false); assert.match(await p.run(values), /髮色=銀色/, 'with what was filled in');
  // Nothing to change, and an answer that is none.
  await answer({text: spoken + '，邊緣軟', apart: [], open: []}); await p.click(go); await p.until(`${said}==='已經是公版的寫法。'`);
  await answer('我不知道'); await p.click(go); await p.until(`/^沒有編排好，原文沒有變。/.test(${said})`); assert.equal(await p.run(field), spoken + '，邊緣軟'); await look('failed'); assert.match(p.problems.splice(0).join(), /503/, 'the browser notes the answer of the server');

  // Saved as a style of one's own. The two versions are gone then.
  await answer(result); await p.click(go); await p.until(`${field}===${JSON.stringify(formed)}`); await p.type('#recipeName', '粉紫水彩'); await p.click('text=另存範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
  assert.equal(disk()['粉紫水彩'][0].text, formed); assert.equal(await p.run(shown('#formBox')), false);
  // Another style never gets the text of this one.
  await p.click(go); await p.until(shown('#formSay')); await p.pick('#styleChoice', 's:ink'); await p.until(`!document.querySelector('${go}').classList.contains('works')`); assert.match(await p.run(field), /^傳統水墨畫/); await sleep(300); assert.match(await p.run(field), /^傳統水墨畫/); assert.equal(await p.run(shown('#formChoice')), false);

  // With a trained file the empty field asks for one sentence, and the sentence it was trained with needs no model.
  const head = JSON.stringify({__metadata__: {noctq_name: '外面的', noctq_look: 'NQO wash'}}), size = Buffer.alloc(8), away = path.join(folder, '雲端.safetensors');
  size.writeUInt32LE(Buffer.byteLength(head)); fs.writeFileSync(away, Buffer.concat([size, Buffer.from(head)]));
  await p.pick('#styleChoice', 'new'); await p.run(`document.querySelector('#recipeEdit').open=true`); await p.pick('#recipeLora', '+'); await p.until(shown('#recipePath')); await p.type('#recipePath', away); await p.click('#recipeFetch'); await p.until(`${field}==='NQO wash'`);
  assert.match(await p.run(`document.querySelector('#recipeSource').placeholder`), /^有 LoRA，一句就夠/);
  const chats = (await (await control({}, ollama)).json()).chats; await p.click(go); await p.until(`${said}==='已經是公版的寫法。'`); assert.equal((await (await control({}, ollama)).json()).chats, chats);
  await answer({text: 'NQO Wash. Warm.', apart: ['short hair'], open: ['質感']}); await p.type('#recipeSource', 'NQO wash, warm, short hair'); await p.click(go); await p.until(`${field}==='NQO wash. Warm.'`, 'the trained sentence is put back'); assert.equal(await p.run(shown('#formOpen')), false); await scroll(); await look('trained');
}
