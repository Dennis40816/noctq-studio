// A prompt that the chat proposes goes into the box: its words, and what must not be seen into its own field. For a new picture, for the one on the canvas, and for one that was attached.
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';
import {OVERLAPS, SMALL} from './phones.mjs';

function kit({p, control, ollama}) {
  const model = values => control(values, ollama).then(r => r.json()), text = id => `document.querySelector('${id}').textContent`, shots = process.env.NOCTQ_PAGE_SHOTS;
  const look = async name => { if (shots) { await sleep(300); await p.shot(path.join(shots, `proposed-${name}.png`)); } }, calm = async where => assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], where);
  const last = part => `document.querySelector('.turn:last-child ${part}')`, goes = `[...${last('.code-go')}.querySelectorAll('button')].map(b=>b.textContent)`, out = text('#avoidOpen'), said = text('#toastText');
  const opens = async () => { if (await p.run(`document.querySelector('#talk').hidden`)) { await p.run('hideToast()'); await p.click('#talkOpen'); } await p.until(`!document.querySelector('#talk').hidden`); };
  const ask = async (question, answer, pictures = 0) => {
    await opens(); if (pictures) await p.until(`document.querySelectorAll('#talkPictures .ref.has-file').length===${pictures}`, 'the picture is there'); await model({answer, pace: 0, delay: 0}); const turns = await p.run(`document.querySelectorAll('.turn').length`);
    await p.type('#talkText', question); await p.click('#talkSend'); await p.until(`document.querySelectorAll('.turn').length===${turns + 1}&&${text('#talkSend')}==='送出'&&!!${last('.answer')}?.textContent`, 'the answer'); await sleep(150);
  };
  const press = async (label, where = '.code-go') => { await p.run(`${last(where)}.scrollIntoView({block:'center'})`); await p.run(`[...${last(where)}.querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(label)}).id='pressed'`); await p.click('#pressed'); await p.run(`document.querySelectorAll('#pressed').forEach(b=>b.removeAttribute('id'))`); };
  const fence = (words, lang = '') => '```' + lang + '\n' + words + '\n```', now = `[prompt.value,usesText()?negativeNow():wantedNegative,usesText()?wantedAvoid:avoidNow()]`; // The list of the kind that is in the box has the words that came with the sentence.
  return {text, look, calm, last, goes, out, said, opens, ask, press, fence, now};
}

export async function proposed({p, control, ollama, make, HOME}) {
  const {text, look, calm, last, goes, out, said, opens, ask, press, fence, now} = kit({p, control, ollama}), big = async (w, h) => { await p.touch(false); await p.size(w, h); };
  const street = '雨後的老街，石板路映著暖黃的燈籠，遠處一座木橋，水彩風格', written = `提示詞：${street}\n**不要出現**：招牌、電線桿`;

  await p.phone(390, 844); await p.go(HOME); await p.until('negativePrompt.length>0', 'the usual words are known'); const usual = await p.run(`negativePrompt.trim()`), first = usual.split(/[,，、]/)[0].trim();

  // ---- a new picture
  await p.type('#prompt', '我自己寫的一句話'); await p.run(`wantedNegative=negativePrompt+'，貓';renderNegative()`); const before = await p.run(now);
  await ask('幫我寫一句老街的提示詞', `可以這樣寫：\n\n${fence(written)}\n\n燈籠的光會讓石板路亮起來。`);
  assert.deepEqual(await p.run(`[${last('.code pre')}.textContent,${last('.code-out p')}.textContent,${goes}]`), [street, '招牌、電線桿', ['用來畫新圖']], 'he sees both parts before he presses');
  for (const [w, h] of [[390, 844], [412, 836], [320, 568], [844, 390]]) { await p.phone(w, h); await sleep(150); await p.run(`${last('.code')}.scrollIntoView({block:'center'})`); await calm(`the block at ${w}x${h}`); await look('block-' + w); }
  await p.phone(390, 844); await p.run(`window.copied='';navigator.clipboard.writeText=async t=>{window.copied=t}`); await p.click('.turn:last-child .code [data-do=copy]'); await p.until(`window.copied!==''`); assert.equal(await p.run('window.copied'), written, 'copied as the model wrote it');
  await press('用來畫新圖'); await p.until(`prompt.value===${JSON.stringify(street)}`);
  assert.deepEqual(await p.run('[negativeNow(),wantedNegative]'), [usual + '，貓，招牌，電線桿', usual + '，貓'], 'the usual words and his own stay, and his list never has the ones that came'); assert.equal(await p.run(`document.querySelector('#talk').hidden&&studio.home()&&!slots[0]`), true);
  assert.equal(await p.run(said), '已放進輸入框，會畫新圖。不要出現：招牌、電線桿（只用這次）。還沒開始畫。'); assert.deepEqual(await p.run(out), '不要出現：貓、招牌、電線桿', 'the line below the sentence names what came along'); await calm('taken'); await look('taken-390');
  assert.deepEqual(await p.run(`draftBody(prompt.value).then(b=>[b.prompt.includes('招牌'),b.negative,b.negative_guests])`), [false, usual + '，貓，招牌，電線桿', ['招牌', '電線桿']], 'this is what is sent, and the job knows which of them came');
  await p.click('#undoArchive'); await p.until(`prompt.value==='我自己寫的一句話'`); assert.deepEqual(await p.run(now), before, 'one press gives both back');
  // The sign for 復原 in the box does the same, after the message is gone, and forward again.
  await opens(); await press('用來畫新圖'); await p.until(`prompt.value===${JSON.stringify(street)}`); await p.run('hideToast()'); await p.click('#promptBack'); assert.deepEqual(await p.run(now), before, 'the sign gives both back too');
  await p.click('#promptBack'); assert.deepEqual(await p.run(now), [street, usual + '，貓，招牌，電線桿', ''], 'and brings them again');
  // Words that are usual anyhow are not there twice. Another proposal takes the ones of the last one away, and his own stay, as the message says.
  await ask('再短一點', fence(`老街的雨夜\n負面提示詞：${first}、行人`)); await press('用來畫新圖'); await p.until(`prompt.value==='老街的雨夜'`); assert.deepEqual(await p.run('[negativeNow(),guests.came]'), [usual + '，貓，行人', ['行人']]);
  await ask('再來一句', fence('老街的清晨')); assert.equal(await p.run(`!${last('.code-out')}`), true); await press('用來畫新圖'); await p.until(`prompt.value==='老街的清晨'`); assert.equal(await p.run(said), '已放進輸入框，會畫新圖。原本寫的「不要出現」還在：貓。還沒開始畫。'); assert.equal(await p.run('negativeNow()'), usual + '，貓');
  // Exclusions in a block of their own: the first block takes both, the second one only adds.
  await ask('負面提示詞呢', `提示詞：\n${fence('海邊的燈塔')}\n\n**負面提示詞：**\n${fence('船、行人')}`); assert.equal(await p.run(`document.querySelectorAll('.turn:last-child .code').length`), 2);
  assert.deepEqual(await p.run(`[...document.querySelectorAll('.turn:last-child .code')].map(c=>[c.querySelector('pre')?.textContent??'',c.querySelector('.code-out p').textContent,[...c.querySelectorAll('.code-go button')].map(b=>b.textContent).join()])`), [['海邊的燈塔', '下面寫的會一起放：船、行人', '用來畫新圖'], ['', '船、行人', '加進「不要出現」']]); await calm('two blocks'); await look('two-390');
  await p.click('.turn:last-child .code:last-child .code-go button'); await p.until(`negativeNow()===${JSON.stringify(usual + '，貓，船，行人')}`); assert.equal(await p.run('prompt.value'), '老街的清晨', 'the box is left alone'); assert.equal(await p.run(said), '畫新圖時不要出現：船、行人（只用這次）。'); await calm('only added'); await p.click('#undoArchive'); assert.equal(await p.run('negativeNow()'), usual + '，貓');
  await opens(); await press('用來畫新圖'); await p.until(`prompt.value==='海邊的燈塔'`); assert.equal(await p.run('negativeNow()'), usual + '，貓，船，行人');
  // An answer without a block: its one prompt, and not the talk around it.
  await ask('不要用區塊', '好的，我改了光線。\n\n**提示詞：**\n\n山上的小屋，清晨的薄霧\n\n**負面提示詞：** 人、車\n\n還要改再告訴我。'); assert.equal(await p.run(text('.turn:last-child .talk-deeds>p')), '提示詞：山上的小屋，清晨的薄霧 不要出現：人、車'); await calm('an answer without a block'); await look('prose-390');
  await press('用來畫新圖', '.talk-deeds'); await p.until(`prompt.value==='山上的小屋，清晨的薄霧'`); assert.deepEqual(await p.run('[negativeNow(),wantedNegative]'), [usual + '，貓，人，車', usual + '，貓'], 'after five proposals his list is still his own');
  await ask('兩種寫法', '提示詞：一片海\n\n或是\n\n提示詞：一座山'); assert.equal(await p.run(`${last('.talk-deeds')}.querySelectorAll('[data-do=prompt]').length`), 0, 'nobody knows which one');
  await ask('你好', '你好。\n\n想畫什麼？'); assert.deepEqual(await p.run(`[...${last('.talk-deeds')}.querySelectorAll('[data-do=prompt]')].map(b=>b.textContent)`), ['整段放進提示詞']);

  // ---- the change of a picture: the one on the canvas stays the base
  await p.click('#talkClose'); await p.run(`wantedNegative=null;renderNegative()`); await make('桌上的檯燈'); const lamp = await p.run('data.jobs[0].id'); await p.run('hideToast()');
  await p.click('#canvasEdit'); await p.until('studio.making()&&!!slots[0]'); await p.type('#prompt', '我想改的地方'); await p.run(`wantedAvoid='狗';renderNegative()`); const edit = await p.run(now);
  await ask('怎麼把它改亮', fence('把檯燈打開，桌面只剩木紋\n拒絕詞：杯子、文字')); assert.deepEqual(await p.run(goes), ['用來改畫面上的圖', '用來畫新圖']); await calm('two ways'); await look('two-ways-390');
  await press('用來改畫面上的圖'); await p.until(`prompt.value==='把檯燈打開，桌面只剩木紋'`); assert.deepEqual(await p.run(`[avoidNow(),wantedAvoid,previous.id,!!slots[0],usesText(),wantedNegative,writesDetails()]`), ['狗、杯子、文字', '狗', lamp, true, false, null, true], 'the field of the edit, the same base, and the writer deals with it');
  assert.equal(await p.run(said), '已放進輸入框，底圖沒有換。不要出現：杯子、文字（只用這次），由補寫避開。還沒開始畫。'); assert.deepEqual(await p.run(out), '不要出現：狗、杯子、文字'); await calm('taken for the edit'); await look('taken-edit-390');
  assert.deepEqual(await p.run(`draftBody(prompt.value).then(b=>[b.prompt.includes('杯子'),b.negative,b.negative_guests])`), [false, '狗、杯子、文字', ['杯子', '文字']], 'this is what is sent, and the writer reads it'); await p.click('#undoArchive'); await p.until(`prompt.value==='我想改的地方'`); assert.deepEqual(await p.run(now), edit, 'one press gives both back'); assert.equal(await p.run('!studio.home()&&previous.id'), lamp);
  // The same proposal for a new picture leaves the change alone.
  await opens(); await press('用來畫新圖'); await p.until(`studio.home()&&prompt.value==='把檯燈打開，桌面只剩木紋'`); assert.deepEqual(await p.run(`[negativeNow(),studio.box().text,wantedAvoid]`), [usual + '，杯子，文字', '我想改的地方', '狗']); await p.click('#undoArchive'); await p.until(`!studio.home()&&prompt.value==='我想改的地方'`);
  // The writer was switched off: the words of the edit are kept and used all the same, as with a diagnosis, because taking them switches it on for them.
  await p.run(`writes.avoid=false;writes.edit=false;renderNegative()`); await opens(); await press('用來改畫面上的圖'); await p.until(`avoidNow()==='狗、杯子、文字'`); assert.equal(await p.run('writesDetails()'), true); await p.click('#undoArchive'); await p.until(`avoidNow()==='狗'&&!writes.avoid`, 'and that comes back as well');

  // ---- a picture that he asked about, while another one is on the canvas
  await p.run(`putWords('',null);wantedAvoid='';writes.avoid=true;renderNegative();studio.make(false)`); await opens(); await p.click('#talkNew'); await p.click('#talkAdd summary'); await p.click('#talkCanvas'); await ask('這張怎麼改', fence('把燈罩換成綠色\n不要出現：杯子'), 1); assert.deepEqual(await p.run(goes), ['用來改畫面上的圖', '用來畫新圖'], 'the same picture has one button');
  await p.click('#talkClose'); await p.click('#newPicture'); await p.until('studio.home()'); await make('窗邊的紙船'); await opens(); await p.until(`${goes}.length===3`); assert.deepEqual(await p.run(goes), ['用來改畫面上的圖', '用來改附上的圖', '用來畫新圖']); await calm('three ways'); await look('three-390');
  await press('用來改附上的圖'); await p.until(`prompt.value==='把燈罩換成綠色'`); assert.deepEqual(await p.run(`[previous.id,studio.current(),avoidNow(),studio.making()]`), [lamp, lamp, '杯子', true], 'the picture that was talked about'); assert.match(await p.run(said), /底圖是附上的圖。不要出現：杯子（只用這次），由補寫避開。/); await calm('the attached one'); await p.click('#undoArchive'); await p.until(`prompt.value===''&&studio.current()===data.jobs[0].id`);
  // Words that wait for one picture, while he looks at another one: both are named, and neither is taken for the other.
  await p.run(`(async()=>{const [boat,lamp]=data.jobs;studio.show(boat);asPrevious(boat,true);putWords('船帆改成紅色',null);studio.make(false);studio.show(lamp);})()`); await p.until(`previous.id===data.jobs[0].id&&studio.current()==='${lamp}'`); await opens(); await p.until(`${goes}.join()==='用來改輸入框的圖,用來改畫面上的圖,用來畫新圖'`, 'both pictures have a button');
  await press('用來改輸入框的圖'); await p.until(`prompt.value==='把燈罩換成綠色'`); assert.equal(await p.run(`previous.id===data.jobs[0].id`), true); await p.click('#undoArchive'); await p.until(`prompt.value==='船帆改成紅色'`); await p.run(`putWords('',null)`);
  // It is known after a reload, and a photo of his own is one as well.
  await p.go(HOME); await opens(); await p.until(`${goes}.includes('用來改附上的圖')`); await press('用來改附上的圖'); await p.until(`prompt.value==='把燈罩換成綠色'&&previous?.id==='${lamp}'`, 'after a reload too'); await p.click('#undoArchive'); await p.until(`prompt.value===''`);
  await opens(); await p.click('#talkNew'); for (const colour of ['teal', 'salmon']) await p.run(`(async()=>{const cv=document.createElement('canvas');cv.width=640;cv.height=480;const c=cv.getContext('2d');c.fillStyle='${colour}';c.fillRect(0,0,640,480);const d=new DataTransfer();d.items.add(new File([await new Promise(f=>cv.toBlob(f))],'x.png',{type:'image/png'}));document.querySelector('#talkText').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));})()`);
  await ask('兩張都看一下', fence('把背景換成海邊'), 2); assert.deepEqual((await p.run(goes)).slice(-3), ['用來改附上的第 1 張圖', '用來改附上的第 2 張圖', '用來畫新圖']); await calm('two photos'); await press('用來改附上的第 2 張圖'); await p.until(`prompt.value==='把背景換成海邊'&&!!slots[0]?.file&&!usesText()`, 'his own photo is the base'); await look('photo-390'); await p.click('#undoArchive'); await p.until(`prompt.value===''`);

  // ---- a computer: the conversation stays beside the box
  await big(1440, 900); await p.go(HOME); await p.type('#prompt', 'mine'); await opens(); await p.click('#talkNew'); await ask('老街', `可以這樣寫：\n\n${fence(written)}`); await p.run(`${last('.code')}.scrollIntoView({block:'center'})`); await calm('beside the box'); await look('block-1440');
  await press('用來畫新圖'); await p.until(`prompt.value===${JSON.stringify(street)}&&document.activeElement===prompt`); assert.equal(await p.run(`!document.querySelector('#talk').hidden`), true); assert.deepEqual(await p.run(out), '不要出現：招牌、電線桿'); await calm('taken on a computer'); await look('taken-1440');
  await p.click('#undoArchive'); await p.until(`prompt.value==='mine'&&negativeNow()===null`);
  // The buttons follow what lies in the box while the conversation stays open.
  await p.run(`putWords('',null);asPrevious(data.jobs[0]);studio.make(true)`); await p.until(`${goes}.join()==='用來改畫面上的圖,用來畫新圖'`, 'a picture came into the box'); await press('用來改畫面上的圖'); await p.until(`avoidNow()==='招牌、電線桿'`); await calm('an edit on a computer'); await look('taken-edit-1440');
  await p.click('#undoArchive'); await p.click('#newPicture'); await p.until(`${goes}.join()==='用來畫新圖'`, 'and it is gone again');
  await p.phone(412, 836); await p.run(`document.querySelector('#talk').hidden||document.querySelector('#talkClose').click()`); await opens(); await press('用來畫新圖'); await p.until(`prompt.value===${JSON.stringify(street)}`); await calm('taken at 412'); await look('taken-412');
  // A long proposal on a low screen: what came along is still seen beside the words.
  const long = '雨後的老街，石板路映著暖黃的燈籠，屋簷滴著水，遠處一座木橋。'.repeat(14); await ask('寫長一點', fence(long + '\n\n不要出現：招牌、電線桿、路邊停著的腳踏車、看著鏡頭的人')); await press('用來畫新圖'); await p.until(`prompt.value===${JSON.stringify(long)}`);
  const seen = {}; for (const [w, h] of [[390, 844], [390, 664], [412, 700], [320, 568]]) { await p.phone(w, h); await sleep(250); await look(`long-${w}x${h}`); seen[w + 'x' + h] = await p.run(`[${out},document.querySelector('#avoidOpen').checkVisibility(),desktop.dataset.low??'']`); await calm(`a long one at ${w}x${h}`); }
  for (const size in seen) assert.deepEqual(seen[size].slice(0, 2), ['不要出現：招牌、電線桿、路邊停著的腳踏車、看著鏡頭的人', true], 'its line stays also where the box has little room: ' + JSON.stringify(seen));
}

// What came along stays where it belongs: after a reload, with several versions, and when one goes back.
export async function proposedStays({p, control, ollama, make, HOME}) {
  const {text, look, calm, last, goes, out, said, opens, ask, press, fence, now} = kit({p, control, ollama}), blocks = `[...document.querySelectorAll('.turn:last-child .code')].map(c=>[c.querySelector('pre')?.textContent??'',c.querySelector('.code-out p')?.textContent??''])`, taken = words => p.until(`prompt.value===${JSON.stringify(words)}`);
  const whole = `[...${last('.talk-deeds')}.querySelectorAll('[data-do=prompt]')].map(b=>b.textContent)`;
  await p.phone(390, 844); await p.go(HOME); await p.until('negativePrompt.length>0', 'the usual words are known'); const usual = await p.run('negativePrompt.trim()');

  // ---- a new picture with exclusions of its own, and the page is loaded again
  await make('窗邊的紙船'); await p.click('#newPicture'); await p.until('studio.home()'); await p.run('hideToast()');
  await ask('一座山', fence('一座山\n不要出現：狗')); await press('用來畫新圖'); await taken('一座山'); assert.equal(await p.run('negativeNow()'), usual + '，狗');
  for (const turn of [1, 2]) { await p.go(HOME); assert.deepEqual(await p.run(`[prompt.value,negativeNow(),wantedNegative,data.jobs.length>0,studio.home()]`), ['一座山', usual + '，狗', null, true, true], 'after reload ' + turn); assert.deepEqual(await p.run(out), '不要出現：狗'); }

  // ---- several versions
  const [low, near] = ['海邊的日落，遠處的地平線', '沙灘上的人影，濕沙映著天空'], shared = `**版本一**\n${fence(low)}\n\n**版本二**\n${fence(near)}\n\n**不要出現（兩個版本共用）：** 欄杆、可以辨讀的文字\n這樣畫面會比較乾淨。`;
  await ask('兩個版本', shared); assert.deepEqual(await p.run(blocks), [low, near].map(x => [x, '下面寫的會一起放：欄杆、可以辨讀的文字']), 'one list for both');
  await p.run(`document.querySelector('.turn:last-child .code').scrollIntoView({block:'center'})`); await calm('one list for both'); await look('shared-390'); await p.run(`document.querySelector('.turn:last-child .code .code-go button').id='first'`); await p.click('#first'); await taken(low);
  assert.equal(await p.run('negativeNow()'), usual + '，欄杆，可以辨讀的文字', 'the 狗 of the last proposal went with it'); assert.match(await p.run(said), /不要出現：欄杆、可以辨讀的文字（只用這次）。/); await calm('taken with the list for both'); await look('shared-taken-390');
  await ask('放在一起', fence(`版本一：${low}\n不要出現：船\n\n版本二：${near}\n不要出現：狗`)); assert.deepEqual(await p.run(blocks), [[low, '船'], [near, '狗']], 'two versions in one block are two proposals'); assert.deepEqual(await p.run(`[...document.querySelectorAll('.turn:last-child .code-head span')].map(e=>e.textContent)`), ['版本一', '版本二']); await calm('two versions in one block'); await look('versions-390');
  await ask('不要區塊', `**版本一：遠景**\n\n${low}\n\n不要出現：船\n\n---\n\n**版本二：近景**\n\n${near}\n\n不要出現：船`); assert.deepEqual(await p.run(whole), [], 'nobody knows which one');
  await ask('強度要多少', '畫風強度先用 0.7。\n\n> 💡 總結：先設 0.7，看結果再微調。'); assert.deepEqual(await p.run(whole), ['整段放進提示詞'], 'a sentence that is set apart is no prompt'); assert.equal(await p.run(`!!${last('.talk-deeds>p')}`), false);

  // ---- a wish behind the list belongs to the picture
  await ask('水彩', fence('一隻橘貓坐在窗邊\n不要出現：文字（招牌、海報）、浮水印。水彩風格。')); assert.deepEqual(await p.run(blocks), [['一隻橘貓坐在窗邊\n水彩風格。', '文字（招牌、海報）、浮水印']]);
  await press('用來畫新圖'); await taken('一隻橘貓坐在窗邊\n水彩風格。');

  // ---- going back in the box of the change leaves the new picture alone, and the other way round
  await p.run(`putWords('',null);wantedNegative=null;renderNegative();hideToast();studio.show(data.jobs[0])`); await p.click('#canvasEdit'); await p.until('studio.making()&&!!slots[0]'); await p.type('#prompt', '我想改的地方'); await p.run(`wantedAvoid='書';renderNegative()`);
  await ask('改亮', fence('把檯燈打開\n不要出現：杯子')); await press('用來改畫面上的圖'); await taken('把檯燈打開'); await p.run('hideToast()');
  await p.click('#backToLook'); await p.click('#newPicture'); await p.until('studio.home()'); await p.run(`wantedNegative=negativePrompt.trim()+'，狗';renderNegative();save()`); await p.run(`studio.show(data.jobs[0]);studio.make(true)`); await p.until(`prompt.value==='把檯燈打開'`);
  await p.click('#promptBack'); assert.deepEqual(await p.run(now), ['我想改的地方', usual + '，狗', '書'], 'only the field of the change goes back'); await p.click('#promptBack'); assert.deepEqual(await p.run(now), ['把檯燈打開', usual + '，狗', '書、杯子']); await p.click('#promptBack');
  await opens(); await press('用來改畫面上的圖'); await taken('把檯燈打開'); await p.run(`wantedNegative=negativePrompt.trim()+'，鳥';renderNegative()`); await p.click('#undoArchive'); await taken('我想改的地方'); assert.deepEqual(await p.run(now), ['我想改的地方', usual + '，鳥', '書'], 'nor does the message');
  await opens(); await press('用來畫新圖'); await taken('把檯燈打開'); assert.equal(await p.run('negativeNow()'), usual + '，鳥，杯子'); await p.run(`wantedAvoid='燈';renderNegative()`); await p.click('#undoArchive'); await taken('我想改的地方'); assert.deepEqual(await p.run(now), ['我想改的地方', usual + '，鳥', '燈'], 'the change keeps its own');
}
