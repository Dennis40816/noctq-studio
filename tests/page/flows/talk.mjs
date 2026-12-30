// {"guest": "guest:7b", "settings": {"ollama": true, "helper_clip": ""}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {ollama, guest, HOME, control, shown, text, finished, p, isle, tidy, weights, send, make} from '../kit.mjs';

export default {
  async talk() {
    const model = values => control(values, ollama).then(r => r.json()), other = values => control(values, guest).then(r => r.json()); // The Ollama of the workbench, and the one of another program.
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'talk-' + name + '.png')); } };
    const visible = `document.querySelector('#talk').checkVisibility({visibilityProperty:true})`, top = `document.querySelector('#talkLog').scrollTop`;
    const turns = `document.querySelectorAll('.turn').length`, last = part => `(document.querySelector('.turn:last-child ${part}')?.textContent??'')`, box = `document.querySelector('#talkText').value`;
    const ready = `${text('#talkSend')}==='送出'`, card = text('#talkCardText'), stands = `Math.round(document.querySelector('.turn:last-child').getBoundingClientRect().top-document.querySelector('#talkLog').getBoundingClientRect().top)`;
    const ask = async words => { await p.type('#talkText', words); await p.key('Enter', 13); await p.until(`${box}===''`, 'the question leaves the box'); };
    const answered = async part => p.until(`${ready}&&${last('.answer')}.includes(${JSON.stringify(part)})`, 'the answer: ' + part);
    const sizes = [[1920, 1080], [1366, 768], [1181, 768], [820, 1100], [390, 844], [360, 740]], focus = `document.activeElement.id`;
    await make('a small wooden boat');
    assert.equal(await p.run(visible), false, 'a new tab starts without it');
    await p.click('#talkOpen'); await p.until(shown('.talk-hello'), 'the empty panel');
    assert.equal(await p.run(`document.activeElement.id`), 'talkText', 'the box is ready for the question');
    await p.until(`/^要先載入模型，約 40 秒。$/.test(${card})`, 'it says that a question loads the model');
    for (const [w, h] of sizes) { await p.size(w, h); await tidy('an empty conversation at ' + w); await look('empty-' + w); }
    await p.size(1366, 768);
    // An input method uses Enter for its own words. That one, and one that is still held down, sends nothing.
    await model({answer: '你好，**今天**想畫什麼？', pace: 0, delay: 9, leaving: 1}); // A model that leaves at once can be gone before the page looks.
    await p.send('Input.imeSetComposition', {text: '你好', selectionStart: 2, selectionEnd: 2}); await p.key('Enter', 13);
    await p.send('Input.insertText', {text: '你好'}); await p.send('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, autoRepeat: true}); await sleep(200);
    assert.deepEqual(await p.run(`[${turns},${box}]`), [0, '你好'], 'nothing was sent'); assert.equal((await model({})).chats, 0);
    await p.key('Enter', 13); await p.until(`${last('.talk-wait strong')}==='正在載入模型'&&document.querySelector('.talk-wait progress').checkVisibility()`, 'it loads the model'); await tidy('while the model is loaded'); await look('loading');
    // Taken back while it loads: the question is in the box again, and the line does not blame another one.
    await p.click('#talkSend'); await p.until(`${ready}&&${box}==='你好'&&${turns}===0`, 'the question is back'); await p.until(`${card}==='剛才那一題正在收尾，送出後排在它後面。'`, 'it is on its way out'); await look('loading-stopped');
    await p.until(`/^要先載入模型/.test(${card})`, 'the card is free'); assert.equal((await model({delay: .5, leaving: 0})).unloads, 1); await model({unloads: 0}); await p.key('Enter', 13);
    await answered('你好，今天想畫什麼？'); assert.equal(await p.run(`document.querySelector('.answer strong').textContent`), '今天');
    await p.until(`/^模型已載入/.test(${card})&&${text('#talkFree')}==='放開顯示卡'`, 'the next answer comes at once');
    assert.equal(await p.run(`JSON.parse(localStorage.getItem('noctq.talkLoad'))['ollama']>1`), true, 'the time of the loading is kept');
    // The question goes to the top once. Then nothing moves while 200 lines come.
    await model({answer: Array(200).fill('雨').join('\n'), pace: .001, delay: 0}); await ask('寫兩百行');
    await p.run(`(()=>{window.places=new Set();window.looker=setInterval(()=>{if(${last('.answer')})places.add(${top}+' '+${stands});},30);})()`);
    await p.until(shown('#talkDown'), 'there is more below'); await p.type('#talkText', '下一題');
    assert.deepEqual([await p.run(text('#talkSend')), await p.run(shown('#talkStop'))], ['打岔', true], 'the next question can cut in'); await look('growing');
    await p.until(`${ready}&&${last('.answer')}.split('\\n').length===200`, '200 lines', 60000);
    const places = await p.run(`(clearInterval(looker),[...places])`); assert.equal(places.length, 1, 'the view stood still: ' + places); assert.match(places[0], /^[1-9]\d* 1[0-9]$/, 'the question is at the top');
    await tidy('a long answer'); await p.click('#talkDown'); assert.equal(await p.run(`${top}>${parseInt(places[0])}`), true); await p.type('#talkText', '');
    // Sent with the mouse, the box has the focus as well. Else the next space would press the button, which stops the answer now.
    await model({answer: '好。'.repeat(40), pace: .02}); await p.type('#talkText', '用滑鼠送'); await p.click('#talkSend'); await p.until(`${last('.answer')}.length>4`); await p.key(' ', 32); await p.send('Input.insertText', {text: '下一題'});
    await answered('好。'.repeat(40)); assert.deepEqual(await p.run(`[${box},${last('.talk-note')},${focus}]`), ['下一題', '', 'talkText']);
    // A long question is folded. Opened, it pushes the answer out of view, and the button for that appears.
    await model({pace: 0, answer: '讀完了。'}); await ask(Array(60).fill('很長的問題').join('\n')); await answered('讀完了。'); assert.equal(await p.run(shown('#talkDown')), false); await p.click('.turn:last-child .asked .text-action'); await p.until(shown('#talkDown'), 'the answer lies below');
    // Stopped in the middle the words stay, and so does the model.
    await model({answer: '這是一段很長的回答。'.repeat(40), pace: .02}); await ask('慢慢寫'); await p.until(`${last('.answer')}.length>12`); await p.click('#talkSend');
    await p.until(`${ready}&&${last('.talk-note')}==='已停止'`, 'it says that it was stopped'); assert.equal(await p.run(`${last('.answer')}.length>12`), true); await look('stopped');
    assert.match(await p.run(card), /^模型已載入/, 'the line says so at once'); await sleep(500); assert.equal((await model({})).unloads, 0, 'the model stays'); assert.match(await p.run(card), /^模型已載入/);
    // Pictures: the one on the canvas, one that is pasted and one that is dropped. The base picture of the canvas is not touched.
    // What the workbench adds can be read and left out, and the browser remembers it.
    await p.click('#talkRules summary'); await p.until(`/繁體中文/.test(${text('#talkRule')})&&document.querySelector('#talkRule').checkVisibility()`, 'the rules can be read'); await tidy('the rules'); await look('rules');
    await p.click('#talkPlain'); await p.until(`${text('#talkRules summary')}==='純 prompt'&&!document.querySelector('#talkRule').checkVisibility()&&localStorage['noctq.talkPlain']==='true'`, 'and left out'); await tidy('without rules'); await look('plain');
    await p.click('#talkPlain'); await p.until(`${text('#talkRules summary')}==='指示'`); await p.click('#talkRules summary');
    // Pressed twice while a picture is still on its way: the question goes once, with its picture, and nobody is told that something changed.
    await model({answer: '看到了。', pace: 0, chats: 0}); await p.run(`el('toastText').textContent=''`);
    await p.run(`(async()=>{const cv=document.createElement('canvas');cv.width=cv.height=600;cv.getContext('2d').fillRect(0,0,300,300);const d=new DataTransfer();d.items.add(new File([await new Promise(f=>cv.toBlob(f))],'x.png',{type:'image/png'}));const b=document.querySelector('#talkText');b.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));b.value='按兩次';b.dispatchEvent(new Event('input',{bubbles:true}));for(let i=0;i<2;i++)b.form.requestSubmit();})()`);
    await answered('看到了。'); { const {chats, asked} = await model({}); assert.deepEqual([chats, asked.messages.at(-1).content, asked.messages.at(-1).images.length, await p.run(box), await p.run(text('#toastText'))], [1, '按兩次', 1, '', '']); }
    await p.click('#talkAdd summary'); await tidy('the menu for pictures'); await look('add'); await p.click('#talkCanvas'); const tiles = `document.querySelectorAll('#talkPictures .ref.has-file').length`; await p.until(`${tiles}===1`);
    const bring = (kind, event, data) => p.run(`(async()=>{const cv=document.createElement('canvas');cv.width=2400;cv.height=1200;cv.getContext('2d').fillRect(0,0,900,600);const d=new DataTransfer();d.items.add(new File([await new Promise(f=>cv.toBlob(f))],'x.png',{type:'image/png'}));document.querySelector('#talkText').dispatchEvent(new ${event}('${kind}',{bubbles:true,cancelable:true,${data}:d}));})()`);
    await bring('paste', 'ClipboardEvent', 'clipboardData'); await p.until(`${tiles}===2`); await bring('drop', 'DragEvent', 'dataTransfer'); await p.until(`${tiles}===3`); assert.equal(await p.run(`slots[0]`), null);
    await tidy('three pictures'); await look('pictures');
    // Stopped before the first word, the question and its pictures are in the box again.
    await model({delay: 3}); const count = await p.run(turns); await p.type('#talkText', '這三張有什麼不同？'); await p.key('Enter', 13); await p.until(`${last('.talk-wait strong')}==='正在讀你的問題'`); await look('reading');
    await p.click('#talkSend'); await p.until(`${ready}&&${box}==='這三張有什麼不同？'&&${tiles}===3&&${turns}===${count}`, 'nothing is lost'); await sleep(500); assert.equal((await model({})).unloads, 0, 'what was loaded before the question stays'); await p.until(`/^模型已載入/.test(${card})`, 'and the line says so');
    const prompt = 'A small wooden boat on a calm lake at dawn, thin fog above the water, soft light from the left';
    await model({delay: 0, pace: 0, answer: `差在光線：\n\n### 哪裡不同\n\n1. 第一張最亮\n   - 天空佔一半\n2. 其他兩張偏暗\n\n| 圖 | 尺寸 | 光 |\n| --- | --- | --- |\n| 1 | 1920x1080 | 光線柔和，天空佔了畫面的一半，水面有一層薄霧，遠處看得到山的輪廓。 |\n\n可以這樣寫：\n\n\`\`\`text\n${prompt}\n\`\`\`\n\n<img src=x onerror="window.bad=1">`});
    await p.key('Enter', 13); await answered('差在光線'); const sent = (await model({})).asked;
    assert.deepEqual([sent.stream, sent.messages.at(-1).images.length, sent.messages.at(-1).content], [true, 3, '這三張有什麼不同？']); assert.equal(sent.messages.some(m => m.content === '你好'), true, 'the conversation goes along');
    const picture = Buffer.from(sent.messages.at(-1).images[1], 'base64'); let at = 2; while (picture[at + 1] < 0xC0 || picture[at + 1] > 0xC3) at += 2 + picture.readUInt16BE(at + 2); // The head of a JPEG file names its size.
    assert.deepEqual([picture.readUInt16BE(at + 7), picture.readUInt16BE(at + 5)], [2048, 1024], 'a large picture is made smaller');
    assert.deepEqual(await p.run(`[document.querySelectorAll('.answer img').length,window.bad??0,!!document.querySelector('.turn:last-child ol ul li'),!!document.querySelector('.turn:last-child table td')]`), [0, 0, true, true], 'an answer is words, never a part of the page'); await weights('an answer');
    assert.equal(await p.run(`getComputedStyle(document.querySelector('.turn:last-child .answer p')).fontWeight`), '400', 'a long text is light, so that what the model stresses stands out');
    for (const [w, h] of sizes) { await p.size(w, h); await tidy('a conversation at ' + w); await look('answer-' + w);
      assert.deepEqual(await p.run(`['th:nth-child(2)','td:nth-child(2)'].map(s=>{const r=document.createRange();r.selectNodeContents(document.querySelector('.turn:last-child '+s));return r.getClientRects().length;})`), [1, 1], 'a short value stays in one line at ' + w); }
    assert.equal(await p.run(`getComputedStyle(document.querySelector('.turn:last-child h4')).marginBottom`), '0px', 'a heading belongs to what is below it');
    // The prompt of an answer goes into the box of the canvas, and back out.
    await p.size(1366, 768); await p.type('#prompt', 'mine'); await p.run(`document.querySelector('.code [data-do=prompt]').scrollIntoView({block:'center'})`); await p.click('.code [data-do=prompt]');
    await p.until(`document.querySelector('#prompt').value===${JSON.stringify(prompt)}&&document.activeElement.id==='prompt'`); await look('to-prompt'); await p.click('#undoArchive'); assert.equal(await p.run(`document.querySelector('#prompt').value`), 'mine');
    await p.size(1000, 768); await p.click('.code [data-do=prompt]'); assert.equal(await p.run(visible), false, 'on a small window the panel makes way for the box'); await p.size(1366, 768); await p.type('#prompt', '');
    // The info of the picture and the gallery lie over it. It is still there when they close.
    await p.click('#talkOpen'); await p.until(visible); await p.click('#canvasInfo'); assert.deepEqual(await p.run(`[${visible},document.querySelector('#talkOpen').getAttribute('aria-expanded')]`), [false, 'false']); await tidy('info over the conversation');
    await p.click('#infoClose'); assert.equal(await p.run(visible), true); await p.click('#historyToggle'); await p.run(`hideToast()`); await tidy('the gallery over the conversation'); await p.click('#historyClose'); assert.equal(await p.run(`document.querySelector('#history').hidden&&${visible}`), true, 'and it is there again');
    // An answer that ends while the panel is closed leaves a dot. Escape closes the panel.
    await model({answer: '寫好了。', delay: .6}); await ask('再說一次'); await p.key('Escape', 27); assert.equal(await p.run(visible), false); await p.until(`document.querySelector('#talkOpen').classList.contains('news')`, 'the dot'); await look('news');
    await p.until(`hardware?.lease?.state==='free'`, 'the model leaves with the panel'); for (let n = 0; n < 50 && (await model({})).loaded; n++) await sleep(100); assert.equal((await model({})).loaded, false);
    await p.click('#talkOpen'); await answered('寫好了。'); assert.equal(await p.run(`document.querySelector('#talkOpen').classList.contains('news')`), false);
    // Asked again, the same question gets another answer in its place.
    await model({answer: '換一個說法。', delay: 0}); const before = await p.run(turns); const repeat = async () => { await p.hover('.turn:last-child'); await p.click('.turn:last-child .talk-deeds button:last-child'); }; await repeat(); await answered('換一個說法。'); assert.equal(await p.run(focus), 'talkText'); assert.equal(await p.run(turns), before);
    await model({refuse: 'x'}); await repeat(); await p.until(`${ready}&&${text('#toastText')}==='Ollama 沒有完成這次回答。\\n模型的程式說：x'`, 'it did not work'); assert.equal(await p.run(last('.answer')), '換一個說法。', 'the earlier answer is still there'); await model({refuse: ''}); await p.click('#toastClose');
    // A reload brings everything back, and the answer goes on where it was.
    await model({answer: '第一句。' + '然後還有下一句。'.repeat(60), pace: .02}); await ask('長一點'); await p.until(`${last('.answer')}.length>70`, 'a part is there'); await p.go(HOME);
    await p.until(`${visible}&&${turns}===${before + 1}&&${ready}&&${last('.answer')}.length===${4 + 8 * 60}&&${last('.talk-note')}===''`, 'the conversation is back, with all of the answer'); assert.equal(await p.run(`${last('.answer')}.startsWith('第一句。然後')`), true); assert.equal(await p.run(`document.querySelectorAll('.asked-pictures img').length`), 4); await look('after-reload');
    // Another conversation, the list of the earlier ones, and one that is deleted by mistake.
    await model({answer: '藍色。', pace: 0}); await p.click('#talkNew'); await p.until(`document.querySelectorAll('.talk-row').length===1`); await ask('一種顏色'); await answered('藍色。'); assert.equal((await model({})).asked.messages.length, 2, 'the rules and the question, nothing of before');
    await p.click('#talkNew'); await p.until(`document.querySelectorAll('.talk-row').length===2`); for (const [w, h] of sizes) { await p.size(w, h); await tidy('earlier conversations at ' + w); await look('earlier-' + w); } await p.size(1366, 768); await weights('earlier conversations');
    // One conversation is answered while another one is looked at.
    await model({answer: '慢慢來。'.repeat(20), pace: .02}); await ask('慢的'); await p.click('#talkNew'); await p.until(`document.querySelector('.talk-row small')?.textContent==='回答中…'`, 'the list says so');
    await p.type('#talkText', '再一題'); await p.key('Enter', 13); assert.deepEqual([await p.run(text('#toastText')), await p.run(box)], ['上一段對話還在回答，答完再送。', '再一題']); await p.type('#talkText', '');
    await p.until(`${text('#toastText')}==='上一段對話回答好了。'&&/\\d/.test(${text('.talk-row small')})`, 'it is told');
    // Several are deleted one after another: only the rows below move, and the message leaves the head of the panel free.
    const heads = `[...document.querySelectorAll('.talk-start :is(h3,h4),.talk-row:first-of-type')].map(e=>Math.round(e.getBoundingClientRect().top)).join()`, stand = await p.run(heads);
    await p.hover('.talk-row'); await p.click('.talk-row .icon'); await p.until(`document.querySelectorAll('.talk-row').length===2`); await model({pace: 0}); assert.equal(await p.run(heads), stand, 'the next one is at the same place');
    await p.hover('.talk-row'); await p.click('.talk-row .icon'); await p.until(`document.querySelectorAll('.talk-row').length===1`); await p.size(390, 844); await tidy('a message on a phone'); await look('message-phone'); await p.click('#talkNew'); await p.size(1366, 768); await p.click('#undoArchive'); await p.until(`document.querySelectorAll('.talk-row').length===2`, 'it is back');
    await p.click('.talk-past'); await answered('藍色。'); assert.equal(await p.run(turns), 1);
    // Another Ollama crowds the card: the sign says so, a word before the question, and a button that asks it to leave. Ours stays.
    const ours = (await model({})).unloads; await other({loaded: true, vram: 5400 * 2 ** 20}); await p.until(`${isle.says}==='顯存被佔用'&&document.querySelector('#isle').dataset.tone==='need'&&/^另一個 Ollama（guest:7b）佔用 5.3 GB 顯存。/.test(${card})`, 'the warning');
    await tidy('a warning'); await look('warning'); await isle.open(); assert.equal(await p.run(shown('#outsideFree')), true); await tidy('the warning beside the card'); await look('warning-card'); await isle.shut();
    await p.size(390, 844); await tidy('a warning on a phone'); await look('warning-phone'); await p.size(1366, 768);
    await p.click('#talkFree'); await p.until(`/^已讓出顯卡/.test(${text('#toastText')})`); await p.until(`${isle.says}!=='顯存被佔用'&&!/另一個/.test(${card})`, 'the warning goes');
    assert.deepEqual([(await other({})).unloads, (await model({})).unloads], [1, ours]);
    // A picture that was sent during an answer takes the card behind it, and the line says so at once.
    await control({steps_delay: .04}); await model({answer: '慢慢來。'.repeat(15), pace: .03}); await ask('先回答我'); await p.until(`${last('.answer')}.length>4`); await send('another boat'); await p.until(`${isle.says}==='等待顯卡'`, 'the picture waits'); await isle.open(); await p.until(`/對話/.test(${text('#isleWay .now')})`, 'the picture says what it waits for'); await isle.shut();
    await p.until(ready); assert.equal(await p.run(card), '正在生圖，送出後排在它後面。'); await p.until(finished(2)); await control({steps_delay: .01}); await model({pace: 0});
    // While a style is trained the line says so before a question, and the question says what it waits for. It can be taken back.
    await p.run(`(()=>{window.realFetch=window.fetch;window.fetch=async(u,o)=>{
      if(u==='/api/gpu-status'){const r=await (await realFetch(u,o)).json();return Response.json({...r,lease:{state:'busy',mine:true,environment:'test',task:'train',label:'訓練畫風',seconds:5400,waiting:[]}});}
      if(u!=='/api/talk')return realFetch(u,o);
      return new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(JSON.stringify({state:'wait',text:'顯卡由本工作台使用中（訓練畫風，已 5400 秒），做完這一步就會讓出來'})+'\\n'));o.signal.addEventListener('abort',()=>c.error(o.signal.reason));}}));};})()`);
    await p.until(`${card}==='正在訓練畫風。送出後，訓練會先讓出顯卡。'`, 'it says who has the card'); await tidy('a training'); await look('training'); await ask('訓練時問的');
    await p.until(`${last('.talk-wait strong')}==='排隊中'&&${last('.talk-wait')}.includes('訓練畫風')`, 'the question waits'); await tidy('a question during a training'); await look('training-waits');
    await p.size(390, 844); await tidy('a question during a training on a phone'); await look('training-waits-phone'); await p.size(1366, 768);
    // It stands in the list of what waits, and can be taken back there too.
    const waits = `[...document.querySelectorAll('#queueList li')].find(x=>x.querySelector('b').textContent==='訓練時問的')`;
    await p.run(`document.querySelector('#lineOpen').click()`); await p.until(`${waits}?.querySelector('small').textContent==='對話，等顯示卡'&&${waits}.querySelector('button').textContent==='取消'`, 'the list has the question'); await look('in-the-list');
    await p.run(`${waits}.querySelector('button').click()`); await p.until(`!${waits}`, 'it leaves the list'); await p.click('#queueDialog .image-preview-close'); await p.until(`!document.querySelector('#queueDialog').open`);
    await p.until(`${ready}&&${box}==='訓練時問的'`, 'it is taken back'); await p.run(`window.fetch=realFetch`); await p.type('#talkText', ''); await p.until(`!/訓練/.test(${card})`, 'the training is over');
    // The words of an error stand in the place of the answer, and the question can be sent again.
    await model({refuse: 'x'}); await ask('會壞掉的'); await p.until(`${ready}&&${last('.talk-note.error')}==='Ollama 沒有完成這次回答。\\n模型的程式說：x'`, 'the error'); await tidy('an error'); await look('error');
    await p.run(`hideToast()`); await repeat(); await p.until(`${ready}&&${last('.talk-note.error')}==='Ollama 沒有完成這次回答。\\n模型的程式說：x'`, 'it fails again');
    assert.equal(await p.run(shown('#toast')), false, 'it is said once, in its place'); await model({refuse: '', answer: '這次成功了。'}); await repeat(); await answered('這次成功了。'); assert.equal(await p.run(shown('.talk-note.error')), false);
    p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/api\/talk/.test(x))); // The reload and the stops cut their connections.
  },
};
