// A style in the common form: the sign beside it asks a model, and the person takes the answer or leaves it.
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
  // Closed under a style that nobody changed, the window forgets the others.
  const anew = async () => { await p.pick('#styleChoice', 's:ink'); await p.key('Escape', 27); await p.until(`!document.querySelector('#styleDialog').open`); await open('#styleOpen'); await p.pick('#styleChoice', 'new'); assert.equal(await p.run(field), ''); await p.run(`document.querySelector('#recipeEdit').open=true`); };
  const version = which => p.click(`#formChoice label:has([value="${which}"])`);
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
  await sleep(500); await p.click(go); await p.until(`${said}==='已停止，原文沒有變。'`); assert.equal(await p.run(field), spoken);
  await p.until('!data.analyzing', 'the card is free again long before the answer', 9000);
  await answer(result, {delay: 1.5}); await p.click(go); await p.until(`document.querySelector('${go}').title==='停止'`); await p.type('#recipeSource', spoken + '！'); await p.until(`${said}==='內容已變更，沒有套用。'`); assert.equal(await p.run(field), spoken + '！');
  await p.type('#recipeSource', spoken);

  // The second half of a double press does not stop it. After a real stop the next press waits for the card by itself.
  await p.run('document.activeElement.blur()'); await p.run(`document.querySelector('${go}').scrollIntoView({block:'center'})`); await sleep(200);
  const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('${go}').getBoundingClientRect())`);
  await answer(result, {delay: 1.5}); await p.press(x, y); await sleep(120); await p.press(x, y); await sleep(300); assert.deepEqual(await p.run(`[document.querySelector('${go}').title,/重新編排…$/.test(${said})]`), ['停止', true], 'two quick presses are one');
  await sleep(300); await p.press(x, y); await p.until(`${said}==='已停止，原文沒有變。'`); await sleep(20); await p.press(x, y); assert.match(await p.run(said), /重新編排…$/);
  await p.until(`${field}===${JSON.stringify(formed)}`, 'the press after a stop is not refused'); await version('old'); assert.equal(await p.run(field), spoken);

  // The new text is in the field. What was taken out, what is lost and what was not said stand below it.
  const values = `[...document.querySelectorAll('#recipeFields input')].map(x=>x.dataset.key+'='+x.value).sort().join()`, filled = await p.run(values);
  await answer(result); await p.run('document.activeElement.blur()'); await p.click(go); await p.until(`${field}===${JSON.stringify(formed)}`, 'the new text');
  assert.equal(await p.run(on), 'new'); assert.equal(await p.run(values), filled, 'what was filled in stays'); assert.match(filled, /銀色/);
  assert.equal(await p.run(text('#formApartWords')), '這些像是畫面內容，已拿出來：一個銀色長頭髮的女生在下雨的街上、高畫質'); assert.equal(await p.run(text('#formOpen')), '沒提到：線條、背景（可以不寫）');
  assert.equal(await p.run(text('#formLost')), '新版沒有的字：紙紋明顯放回內容'); assert.equal(await p.run(text('#formFresh')), '原文沒有的字：顏料暈開'); assert.equal(await p.run(said), '有些字不同，列在下面'); assert.equal(await p.run(shown('#formMissing')), false); assert.deepEqual(Object.keys(disk()), [], 'nothing is saved by it');
  assert.match(await p.run(text('#recipeUnsaved')), /還沒儲存/); assert.ok(!['TEXTAREA', 'INPUT'].includes(await p.run(`document.activeElement.matches('textarea,input:not([type=radio])')?'INPUT':''`)));
  const scroll = () => p.run(`document.querySelector('#formChoice').scrollIntoView({block:'center'})`);
  await p.run(`document.querySelector('#formNotes').scrollIntoView({block:'center'})`); await look('notes-390'); await scroll(); await tidy('the new text'); await phones('style form'); await p.phone(390, 844); await scroll(); await look('new-390');

  // Before and after: each keeps what is typed into it, and the switch stays where it is.
  const top = `document.querySelector('#formChoice').getBoundingClientRect().top`, was = await p.run(top);
  await version('old'); assert.equal(await p.run(field), spoken); assert.equal(await p.run(values), filled); assert.equal(await p.run(shown('#formApart')), false); assert.equal(await p.run(shown('#formLost')), false, 'all of them are here'); assert.equal(await p.run(top), was, 'the switch does not move'); await look('old-390');
  await p.type('#recipeSource', spoken + '，邊緣軟'); await version('new'); assert.equal(await p.run(field), formed); await version('old'); assert.equal(await p.run(field), spoken + '，邊緣軟');
  await p.key('ArrowLeft', 37); assert.equal(await p.run(on), 'new', 'the arrows turn it too'); assert.equal(await p.run(field), formed);
  await p.click('#formBack'); assert.equal(await p.run(field), formed + '\n一個銀色長頭髮的女生在下雨的街上，高畫質。'); assert.equal(await p.run(shown('#formApart')), false);
  await p.click('#formLostBack'); assert.match(await p.run(field), /高畫質。\n紙紋明顯。$/); assert.equal(await p.run(shown('#formLost')), false);
  await p.type('#recipeSource', formed); assert.equal(await p.run(shown('#formLost')), true, 'gone again, named again'); await p.type('#recipeSource', formed + '紙紋明顯，金箔邊框'); assert.equal(await p.run(shown('#formLost')), false, 'typed back it is not lost');
  // Pressed again, what the person wrote first is still there, and so is what was typed into the new version.
  const labels = () => p.run(`[...document.querySelectorAll('#formChoice label')].map(x=>x.textContent).join()`);
  await p.run('document.activeElement.blur()'); await p.click(go); await p.until(`${field}===${JSON.stringify(formed)}`); assert.equal(await labels(), '重編後,上一版,原文'); assert.match(await p.run(text('#formLost')), /金箔邊框/);
  await version('1'); assert.equal(await p.run(field), formed + '紙紋明顯，金箔邊框'); await version('old'); assert.equal(await p.run(field), spoken + '，邊緣軟');
  await version('new'); await p.type('#recipeSource', formed + '金粉'); await version('old'); await p.click(go); await p.until(`${field}===${JSON.stringify(formed)}`); assert.equal(await labels(), '重編後,上一版,前 2 版,原文', 'also when it is written from the first one'); await scroll(); await tidy('four versions'); await look('versions');
  await version('2'); assert.equal(await p.run(field), formed + '金粉'); await version('1'); assert.equal(await p.run(field), formed + '紙紋明顯，金箔邊框'); await version('new');

  // The window closes and opens again: every version is there.
  await p.key('Escape', 27); await p.until(`!document.querySelector('#styleDialog').open`); await open('#styleOpen'); assert.equal(await p.run(field), formed); assert.match(await p.run(text('#recipeNote')), /草稿帶回來了/);
  assert.equal(await labels(), '重編後,上一版,前 2 版,原文'); assert.equal(await p.run(shown('#formLost')), true); assert.equal(await p.run(values), filled); await scroll(); await look('reopened');
  await version('old'); assert.equal(await p.run(field), spoken + '，邊緣軟'); await version('new');
  await p.key('Escape', 27); await p.until(`!document.querySelector('#styleDialog').open`); await open('#styleOpen'); await version('old'); assert.equal(await p.run(field), spoken + '，邊緣軟', 'and once more'); await version('new');

  // What was emptied stays empty in every version.
  await p.type('#recipeFields [data-key=髮色]', '銀'); await p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8}); assert.match(await p.run(values), /髮色=(,|$)/); await version('old'); assert.match(await p.run(values), /光線=晨光/); assert.match(await p.run(values), /髮色=(,|$)/);
  await p.click('#recipeClear'); await version('new'); await version('old'); assert.equal(await p.run(values), '光線=,髮色='); await p.type('#recipeFields [data-key=髮色]', '銀色'); await p.type('#recipeFields [data-key=光線]', '晨光'); await version('new'); await p.run('document.activeElement.blur()');

  // Small, wide and with large letters.
  for (const [w, h, letters] of [[320, 640, ''], [320, 640, '130%'], [390, 844, '130%'], [1440, 900, '']]) {
    if (w < 1000) await p.phone(w, h); else { await p.touch(false); await p.size(w, h); }
    await p.run(`document.documentElement.style.setProperty('text-size-adjust','${letters}')`); await scroll(); await sleep(150);
    const name = `${w}${letters ? '-large' : ''}`; await tidy('the form at ' + name); if (w < 1000) for (const check of checks) assert.deepEqual(await p.run(check), [], name); await look(name);
    const size = await p.run(`(r=>[r.width,r.height])(document.querySelector('${go}').getBoundingClientRect())`); assert.ok(size.every(n => n >= (w < 1000 ? 44 : 40)), `${name}: ${size}`);
  }
  await p.run(`document.documentElement.style.removeProperty('text-size-adjust')`); await p.phone(390, 844);

  // With the keyboard open: the switch, what it says and what is missing are seen without scrolling, and a part of the field too.
  const seen = q => p.run(`(()=>{const e=document.querySelector('${q}'),r=e.getBoundingClientRect(),b=document.querySelector('.style-editor').getBoundingClientRect();return e.checkVisibility()&&r.top>=b.top-1&&r.bottom<=b.bottom+1})()`);
  const typed = spoken + '，沒有輪廓線'; await anew(); await p.type('#recipeSource', typed); await p.type('#recipeFields [data-key=髮色]', '銀色'); await p.type('#recipeFields [data-key=光線]', '晨光');
  for (const [w, h, letters] of [[390, 480, ''], [320, 400, '130%']]) {
    if (await p.run(shown('#formChoice'))) await version('old'); await p.phone(w, h); await p.run(`document.documentElement.style.setProperty('text-size-adjust','${letters}')`); await p.click('#recipeSource'); await p.run(`document.querySelector('${go}').scrollIntoView({block:'start'})`);
    await answer({text: '水彩畫。輪廓線，柔和的[光線]。', apart: ['高畫質'], open: []}); await p.click(go); await p.until(shown('#formMissing')); await sleep(150); assert.equal(await p.run(focus), 'recipeSource', 'the keyboard stays'); await look(`keyboard-${w}`);
    for (const q of [go, '#formChoice', '#formSay', '#formMissing']) assert.equal(await seen(q), true, `${w}x${h} ${q}`);
    assert.ok(await p.run(`document.querySelector('.style-editor').getBoundingClientRect().bottom-document.querySelector('#recipeSource').getBoundingClientRect().top`) > 40, `${w}x${h}: the field`);
    assert.equal(await p.run(`document.querySelector('.recipe-footer').checkVisibility()`), false); await tidy('with the keyboard'); await p.run('document.activeElement.blur()');
  }
  await p.run(`document.documentElement.style.removeProperty('text-size-adjust')`); await p.phone(390, 844);

  // A gap that does not come back is asked for once more. Then its words stand on the last line, and not among what was taken out. What was filled in stays.
  await version('old'); await answer({text: '水彩畫。沒有輪廓線，柔和的[光線]。', apart: ['高畫質', '[髮色]頭髮'], open: []}); const asked = (await (await control({}, ollama)).json()).chats; await p.click(go); await p.until(`${field}==='水彩畫。沒有輪廓線，柔和的[光線]。\\n[髮色]頭髮。'`, 'the gap is on the last line');
  assert.equal((await (await control({}, ollama)).json()).chats, asked + 2, 'the model was asked twice'); assert.equal(await p.run(shown('#formMissing')), false); assert.equal(await p.run(text('#formApartWords')), '這些像是畫面內容，已拿出來：高畫質'); assert.match(await p.run(values), /髮色=銀色/); await scroll(); await tidy('a gap is put back'); await look('gap-back');
  await version('old'); assert.match(await p.run(values), /髮色=銀色/, 'with what was filled in');
  // Nothing to change, and an answer that is none.
  await answer({text: typed, apart: [], open: []}); await p.click(go); await p.until(`${said}==='已經是公版的寫法。'`);
  await answer('我不知道'); await p.click(go); await p.until(`/^沒有編排好，原文沒有變。/.test(${said})`); assert.equal(await p.run(field), typed); assert.equal(await seen('#formSay'), true, 'a failure is seen at once'); await look('failed'); assert.match(p.problems.splice(0).join(), /503/, 'the browser notes the answer of the server');

  // A "not" that got lost is missing too.
  await p.type('#recipeSource', '水彩，沒有輪廓線，不是黑色'); await answer({text: '水彩畫。輪廓線，黑色，霓虹燈。', apart: ['穿著制服'], open: []}); await p.click(go); await p.until(shown('#formMissing')); assert.match(await p.run(text('#formMissing')), /^新版少了：沒有輪廓線、不是黑色。/); assert.match(await p.run(text('#formFresh')), /霓虹燈/); assert.equal(await p.run(shown('#formApart')), false, 'nobody wrote it'); await scroll(); await tidy('a not is missing'); await look('turned');
  await version('old'); assert.equal(await p.run(shown('#formMissing')), false, 'in the version of the person it is there'); await version('new');
  // Longer than a style may be: it is said right there.
  const long = '水彩很淡，紙紋明顯，'.repeat(399); await version('old'); await p.type('#recipeSource', long + '一隻貓在大雨的街上'); await answer({text: long, apart: ['一隻貓在大雨的街上'], open: []}); await p.click(go); await p.until(shown('#formApart')); await p.click('#formBack');
  assert.match(await p.run(said), /^已放回最後一行。現在 4,001 字，超過 4,000 字就不能套用/); await version('old'); await p.type('#recipeSource', spoken); await p.run('document.activeElement.blur()');

  // Saved as a style of one's own. The two versions are gone then.
  await answer(result); await p.click(go); await p.until(`${field}===${JSON.stringify(formed)}`); await p.type('#recipeName', '粉紫水彩'); await p.click('text=另存範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
  assert.equal(disk()['粉紫水彩'][0].text, formed); assert.equal(await p.run(shown('#formBox')), false);
  // Saved while it writes: the answer still comes into the field.
  await p.type('#recipeSource', spoken); await p.type('#recipeName', '粉紫水彩二'); await answer(result, {delay: 2}); await p.click(go); await p.click('text=另存範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`); assert.equal(await p.run(`document.querySelector('${go}').title`), '停止'); assert.equal(disk()['粉紫水彩二'][0].text, spoken);
  await p.until(`${field}===${JSON.stringify(formed)}`, 'the answer after saving'); await version('old'); assert.equal(await p.run(field), spoken); await version('new');
  // Another style never gets the text of this one. The writing for the old one ends, without a word under the new one.
  await answer(result, {delay: 20}); await p.click(go); await p.until('!!data.analyzing'); await p.pick('#styleChoice', 's:ink'); assert.deepEqual(await p.run(`[document.querySelector('${go}').classList.contains('works'),document.querySelector('#formBox').hidden]`), [false, true]); await p.until('!data.analyzing', 'the card is free again', 9000); assert.match(await p.run(field), /^傳統水墨畫/); await sleep(300); assert.match(await p.run(field), /^傳統水墨畫/); assert.equal(await p.run(shown('#formChoice')), false);

  // Chosen with the keys and back again: the versions of the first style are there, and what was typed.
  await p.pick('#styleChoice', 'new'); await p.type('#recipeSource', spoken); await answer(result); await p.click(go); await p.until(`${field}===${JSON.stringify(formed)}`); await p.type('#recipeSource', formed + '金粉');
  await p.run(`document.querySelector('#styleChoice').focus()`); await p.key('ArrowDown', 40); await p.until(`document.querySelector('#styleChoice').value!=='new'`); assert.equal(await p.run(shown('#formChoice')), false); assert.ok(!(await p.run(field)).includes('金粉'));
  await p.key('ArrowUp', 38); await p.until(`document.querySelector('#styleChoice').value==='new'`); assert.equal(await p.run(field), formed + '金粉'); await version('old'); assert.equal(await p.run(field), spoken); await version('new'); assert.equal(await p.run(field), formed + '金粉'); await version('old');

  // A file without words of its own shows the same text, so both versions stay.
  const file = (name, about) => { const head = JSON.stringify({__metadata__: about}), size = Buffer.alloc(8), at = path.join(folder, name); size.writeUInt32LE(Buffer.byteLength(head)); fs.writeFileSync(at, Buffer.concat([size, Buffer.from(head)])); return at; };
  const add = async at => { await p.run(`document.querySelector('#recipeEdit').open=true`); await p.pick('#recipeLora', '+'); await p.until(shown('#recipePath')); await p.type('#recipePath', at); await p.click('#recipeFetch'); await p.until(`/已讀入/.test(${text('#recipeNote')})`); };
  await p.click(go); await p.until(`${field}===${JSON.stringify(formed)}`); await add(file('沒有字.safetensors', {}));
  assert.equal(await p.run(field), formed); assert.equal(await p.run(shown('#formChoice')), true); await scroll(); await look('lora'); await version('old'); assert.equal(await p.run(field), spoken); await p.click('#loraRows label:has([value=""])'); assert.equal(await p.run(field), spoken); await version('new'); assert.equal(await p.run(field), formed);

  // With a trained file the empty field asks for one sentence, and the sentence it was trained with needs no model.
  await anew(); await add(file('雲端.safetensors', {noctq_name: '外面的', noctq_look: 'NQO wash'})); await p.until(`${field}==='NQO wash'`);
  assert.match(await p.run(`document.querySelector('#recipeSource').placeholder`), /^有 LoRA，一句就夠/);
  const chats = (await (await control({}, ollama)).json()).chats; await p.click(go); await p.until(`${said}==='已經是公版的寫法。'`); assert.equal((await (await control({}, ollama)).json()).chats, chats);
  await answer({text: 'NQO Wash. Warm.', apart: ['short hair'], open: ['質感']}); await p.type('#recipeSource', 'NQO wash, warm, short hair'); await p.click(go); await p.until(`${field}==='NQO wash. Warm.'`, 'the trained sentence is put back'); assert.equal(await p.run(shown('#formOpen')), false); await scroll(); await look('trained');
}
