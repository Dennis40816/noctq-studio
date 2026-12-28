// What a flow with many places tells at its end. And words to avoid that came with a sentence go with it.
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';

// Everything that is wrong is told at the end, so that one mistake does not hide the next.
function notes(p, flow) {
  const wrong = [], shots = process.env.NOCTQ_PAGE_SHOTS, look = async name => { if (shots) { await sleep(200); await p.shot(path.join(shots, `${flow}-${name.replaceAll(' ', '-')}.png`)); } };
  return {look, see: async (where, ...what) => { for (const one of what) for (const x of await p.run(one)) { wrong.push(where + ': ' + x); console.error(flow + ': ' + wrong.at(-1)); } await look(where); }, end: () => assert.deepEqual(wrong, [])};
}

// Words to avoid that came with a sentence of the conversation belong to it. They go when it is sent, cleared or replaced. What he typed into the list himself stays.
export async function once({p, control, ollama, shown, text, make, HOME}) {
  const {look} = notes(p, 'once'), model = values => control(values, ollama).then(r => r.json()), box = 'prompt.value', out = text('#avoidOpen'), said = text('#toastText'), field = `document.querySelector('#negativeText').value`, came = 'guestsNow().join()', calm = `!data.active&&!isBusy()&&data.jobs[0].status==='done'`;
  const last = part => `document.querySelector('.turn:last-child ${part}')`, sent = `[data.jobs[0].options.negative??null,data.jobs[0].options.negative_guests??null]`;
  const take = async (words, avoid, label = '用來畫新圖') => {
    await p.run(`hideToast();document.querySelector('#talk').hidden&&document.querySelector('#talkOpen').click()`); await p.until(`!document.querySelector('#talk').hidden`); await model({answer: '```\n' + words + (avoid ? '\n不要出現：' + avoid : '') + '\n```', pace: 0, delay: 0}); const n = await p.run(`document.querySelectorAll('.turn').length`);
    await p.type('#talkText', '寫一句：' + words); await p.click('#talkSend'); await p.until(`document.querySelectorAll('.turn').length===${n + 1}&&${text('#talkSend')}==='送出'&&!!${last('.code-go')}`, 'the proposal'); await sleep(150);
    await p.run(`${last('.code')}.scrollIntoView({block:'center'});[...${last('.code-go')}.querySelectorAll('button')].find(b=>b.textContent==='${label}').id='pressed'`); await p.click('#pressed'); await p.run(`document.querySelector('#pressed')?.removeAttribute('id')`); await p.until(`${box}===${JSON.stringify(words)}`, 'it is in the box');
  };
  const draw = async words => { const n = await p.run('data.jobs.length'); if (words) await p.type('#prompt', words); await p.click('#submit'); await p.until(`data.jobs.length>${n}&&${calm}`, 'the picture'); await p.run('hideToast()'); };
  const put = async (words, at) => { await p.run(`(e=>{e.focus();e.setSelectionRange(${at},${at});})(document.querySelector('#negativeText'))`); await p.send('Input.insertText', {text: words}); }, home = async () => { if (!await p.run('studio.home()')) await p.click('#newPicture'); await p.until('studio.home()'); };
  const marked = async run => { await p.run('prompt.focus();prompt.select()'); await run(); };

  await control({steps_delay: .01}); await p.phone(412, 836); await p.go(HOME); await p.until('negativePrompt.length>0'); const usual = await p.run('negativePrompt.trim()');
  // ---- his own words beside the ones that came, and what is sent
  await take('雨後的老街', '文字、浮水印、多餘的手指'); assert.deepEqual(await p.run(`[${out},${came},wantedNegative]`), ['不要出現：文字、浮水印、多餘的手指', '文字,浮水印,多餘的手指', null]); assert.equal(await p.run(said), '已放進輸入框，會畫新圖。不要出現：文字、浮水印、多餘的手指（只用這次）。還沒開始畫。'); await look('taken');
  await p.run('hideToast()'); await p.click('#avoidOpen'); await p.until(shown('#negativeText')); assert.deepEqual(await p.run(`[${field},${out},document.querySelector('#negativeHint').ariaLabel.split('\\n').at(-1)]`), [usual + '，文字，浮水印，多餘的手指', '不要出現 · 3 個只用這次', '「文字、浮水印、多餘的手指」只用這次，送出或清空後就會自己拿掉。']); await look('field');
  await put('，貓', '1e6'); await put('，狗', usual.length); assert.deepEqual(await p.run(`[${field},wantedNegative,${came}]`), [usual + '，狗，文字，浮水印，多餘的手指，貓', usual + '，狗，貓', '文字,浮水印,多餘的手指'], 'what he types between them and behind them is his own');
  await p.run(`(e=>{const at=e.value.indexOf('，浮水印');e.focus();e.setSelectionRange(at,at+4);})(document.querySelector('#negativeText'))`); await p.key('Backspace', 8); await p.until(`${came}==='文字,多餘的手指'`, 'one that he takes out stays out'); await p.run('negativeText.blur()'); await p.click('#avoidOpen');
  await draw(); assert.deepEqual(await p.run(sent), [usual + '，狗，文字，多餘的手指，貓', ['文字', '多餘的手指']], 'what was sent, and which of them came with it'); const first = await p.run('data.jobs[0].id');
  await home(); assert.deepEqual(await p.run(`[${box},${came},wantedNegative,${out}]`), ['', '', usual + '，狗，貓', '不要出現：狗、貓'], 'sent, so they are gone and his own are there'); await look('after');
  await draw('山谷裡的紅色列車'); assert.deepEqual(await p.run(sent), [usual + '，狗，貓', null], 'the next sentence has nothing of them');
  // ---- cleared, and back
  const both = [box, came, out].join(), state = `[${both}]`, taken = async (words, avoid) => { await home(); await take(words, avoid); await p.run('hideToast()'); return p.run(state); }, A = await taken('海邊的燈塔', '招牌、電線桿'); assert.deepEqual(A, ['海邊的燈塔', '招牌,電線桿', '不要出現：狗、貓、招牌、電線桿']);
  await p.click('#promptClear'); assert.deepEqual(await p.run(state), ['', '', '不要出現：狗、貓']); await p.click('#promptBack'); assert.deepEqual(await p.run(state), A, 'one press brings both back'); await p.click('#promptClear');
  await p.type('#prompt', '一座山'); assert.equal(await p.run(came), ''); await p.click('#promptClear');
  // ---- replaced by another proposal, and by hand. A letter more or less changes nothing.
  await taken('海邊的燈塔', '招牌、電線桿'); assert.deepEqual(await taken('山上的小屋', '人'), ['山上的小屋', '人', '不要出現：狗、貓、人'], 'another proposal'); assert.deepEqual(await taken('一片海', ''), ['一片海', '', '不要出現：狗、貓'], 'one that says nothing of it');
  const B = await taken('窗邊的紙船', '書本'); await p.run('prompt.focus();prompt.setSelectionRange(1e6,1e6)'); await p.send('Input.insertText', {text: '，傍晚'}); assert.deepEqual(await p.run(`[${came},${box}]`), ['書本', '窗邊的紙船，傍晚']);
  await p.send('Input.imeSetComposition', {text: 'ㄍㄨㄤ', selectionStart: 3, selectionEnd: 3}); await p.send('Input.insertText', {text: '的光'}); assert.deepEqual(await p.run(`[${came},${box}]`), ['書本', '窗邊的紙船，傍晚的光'], 'a word out of several letters');
  await marked(() => p.send('Input.insertText', {text: '一隻鶴站在湖中'})); assert.deepEqual(await p.run(`[${came},${box}]`), ['', '一隻鶴站在湖中'], 'other words in place of all of it'); await p.click('#promptBack'); assert.deepEqual(await p.run(`[${came},${box}]`), ['書本', '窗邊的紙船，傍晚的光'], 'and back');
  await marked(async () => { await p.send('Input.imeSetComposition', {text: 'ㄏ', selectionStart: 1, selectionEnd: 1}); await p.send('Input.imeSetComposition', {text: 'ㄏㄜ', selectionStart: 2, selectionEnd: 2}); await p.send('Input.insertText', {text: '鶴'}); }); assert.deepEqual(await p.run(`[${came},${box}]`), ['', '鶴'], 'the same with a word out of several letters'); await p.click('#promptBack'); assert.equal(await p.run(came), '書本');
  await marked(() => p.key('Backspace', 8)); assert.deepEqual(await p.run(`[${came},${box}]`), ['', ''], 'and when he takes all of it away'); await p.click('#promptBack'); assert.equal(await p.run(came), '書本'); await p.click('#promptClear');
  // ---- it is known after a reload, and to another device
  await taken('橋上的人', '車'); const C = await p.run(state); await sleep(400); await p.go(HOME); await p.until(`${box}==='橋上的人'`); assert.deepEqual(await p.run(state), C, 'after a reload'); await p.until(`fetch('/api/shared').then(r=>r.json()).then(s=>s.drafts.some(d=>d.body?.settings?.guests?.came?.join()==='車'))`, 'the workbench has it');
  await p.send('Page.navigate', {url: HOME + 'api/options'}); await p.until(`location.pathname==='/api/options'&&document.readyState==='complete'`); await p.run(`localStorage.clear();sessionStorage.clear()`); await p.go(HOME); await p.until(`${box}==='橋上的人'`, 'the draft of another device'); assert.deepEqual(await p.run(`[${came},wantedNegative]`), ['車', usual + '，狗，貓'], 'with the words that belong to it'); await look('other-device'); await draw(); await home(); assert.equal(await p.run(came), '');
  // ---- one more of a picture, and its settings again
  await p.run(`openImagePreview(data.jobs.find(j=>j.id==='${first}'))`); await p.until('imagePreview.open'); const n = await p.run('data.jobs.length'); await p.click('#previewRedo'); await p.until(`data.jobs.length>${n}&&${calm}`, 'one more'); assert.deepEqual(await p.run(`[data.jobs[0].options.negative,data.jobs[0].options.negative_guests,${came}]`), [usual + '，狗，文字，多餘的手指，貓', ['文字', '多餘的手指'], ''], '再畫一次 has them, and the box has none of them');
  for (let k = 0; k < 4 && await p.run(`!!document.querySelector('dialog[open]')`); k++) { await p.key('Escape', 27); await sleep(150); } await p.run(`restore(data.jobs.find(j=>j.id==='${first}'))`); await p.until(`${box}==='雨後的老街'`); assert.deepEqual(await p.run(`[${came},wantedNegative,negativeNow()]`), ['文字,多餘的手指', usual + '，狗，貓', usual + '，狗，文字，多餘的手指，貓'], '帶回設定 knows which of them came'); await look('settings-back');
  await draw(); assert.deepEqual(await p.run(sent), [usual + '，狗，文字，多餘的手指，貓', ['文字', '多餘的手指']]); await home(); assert.deepEqual(await p.run(state), ['', '', '不要出現：狗、貓'], 'and they go again');
  // ---- the change of a picture has a list of its own
  await p.run(`studio.show(data.jobs[0])`); await p.click('#canvasEdit'); await p.until('studio.making()&&!!slots[0]'); await p.click('#avoidOpen'); await p.type('#negativeText', '樹'); await p.run('negativeText.blur()'); await p.click('#avoidOpen'); await take('把燈打開', '杯子', '用來改畫面上的圖'); assert.deepEqual(await p.run(`[${out},wantedAvoid,${came}]`), ['不要出現：樹、杯子', '樹', '杯子']); await look('change');
  await draw(); assert.deepEqual(await p.run(sent), ['樹、杯子', ['杯子']]); await p.click('#canvasEdit'); await p.until('studio.making()'); assert.deepEqual(await p.run(`[${box},wantedAvoid,${came},wantedNegative]`), ['', '樹', '', usual + '，狗，貓']);
  p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/favicon/.test(x))); // The page that is not the workbench names no icon.
}
