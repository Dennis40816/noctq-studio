// {"settings": {"ollama": true, "basalt": true, "helper_clip": ""}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {folder, ollama, HOME, control, shown, text, p, person, tidy, browser} from '../kit.mjs';

export default {
  // Two tabs with one conversation, and what else a person does beside the canvas while an answer comes.
  async tabs() {
    const url = HOME, model = values => control(values, ollama).then(r => r.json());
    const all = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.asked').textContent+'>'+t.querySelector('.answer').textContent+'|'+t.querySelector('.talk-note').textContent)`;
    const box = `document.querySelector('#talkText').value`, focus = `document.activeElement.id`, tiles = `document.querySelectorAll('#talkPictures .ref').length`, rows = `document.querySelectorAll('.talk-row').length`;
    const last = part => `(document.querySelector('.turn:last-child ${part}')?.textContent??'')`, ready = `${text('#talkSend')}==='送出'&&!!document.querySelector('.turn')`, note = text('#toastText');
    const click = async (page, what) => { await page.send('Page.bringToFront'); await page.click(what); }; // A tab behind another one draws nothing.
    const go = async page => { await page.send('Page.bringToFront'); await page.go(url); await page.until(`performance.getEntriesByType('paint').length>0`, 'the page is drawn'); await page.run(`new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f)))`); }; // The browser drops keys that come earlier.
    const ask = async (page, words) => { await page.send('Page.bringToFront'); await page.type('#talkText', words); await page.key('Enter', 13); await page.until(`${box}===''`, 'the question leaves the box'); };
    const says = (page, wanted, what) => page.until(`${ready}&&JSON.stringify(${all})===${JSON.stringify(JSON.stringify(wanted))}`, what);
    const history = async () => (await model({})).asked.messages.slice(1).map(m => m.content);
    const q = person(await browser.page(1366, 768)); await go(q); // The second tab.
    await model({answer: '甲', pace: 0}); await click(p, '#talkOpen'); await click(q, '#talkOpen'); await q.until(shown('.talk-hello'), 'the empty panel'); await p.pick('#talkModel', 'ollama'); await q.until(`document.querySelector('#talkModel').value==='ollama'`, 'the other tab follows');
    await ask(p, '一'); await says(p, ['一>甲|'], 'the first answer'); await q.until(`${rows}===1`, 'the other tab has it in its list'); await click(q, '.talk-past'); await says(q, ['一>甲|'], 'it is there too');
    await model({answer: '乙'}); await ask(q, '二'); await says(q, ['一>甲|', '二>乙|'], 'the second answer'); await says(p, ['一>甲|', '二>乙|'], 'the first tab shows it');
    // The other tabs do not hear of it from this one, only from the workbench, and one that asks at once may not know it yet. Nothing gets lost, and the model gets the whole conversation.
    await q.run(`BroadcastChannel.prototype.postMessage=()=>{}`); await model({answer: '丙'}); await ask(q, '三'); await says(q, ['一>甲|', '二>乙|', '三>丙|']);
    await model({answer: '丁'}); await ask(p, '四'); await says(p, ['一>甲|', '二>乙|', '三>丙|', '四>丁|'], 'both are there'); assert.deepEqual(await history(), ['一', '甲', '二', '乙', '三', '丙', '四']);
    await go(q); const four = ['一>甲|', '二>乙|', '三>丙|', '四>丁|']; await says(q, four, 'and after a reload');
    // An answer that another tab writes is no broken one. A question that comes meanwhile waits for it.
    const long = '慢慢寫。'.repeat(30); await model({answer: long, pace: .03}); await ask(p, '五');
    await q.until(`${last('.answer')}.length>3&&${last('.talk-note')}==='另一個分頁正在回答這一題。'`, 'the other tab says who answers'); assert.equal(await q.run(`document.querySelector('.turn:last-child .talk-deeds button:last-child').checkVisibility()`), false, 'and does not offer to ask again');
    await ask(q, '六'); await q.until(`${last('.talk-wait')}.includes('排隊中另一個分頁還在回答上一題')`, 'it waits'); await model({answer: '己', pace: .03});
    const six = [...four, '五>' + long + '|', '六>己|']; await says(q, six, 'then it is answered'); await says(p, six, 'and the first tab shows it'); assert.deepEqual((await history()).slice(-3), ['五', long, '六'], 'with the whole answer before it');
    // The list says so as well. When the tab that answers goes away, the part stands there as what it is.
    await click(q, '#talkNew'); await q.until(`${rows}===1`); await model({answer: '長'.repeat(300), pace: .03}); await ask(p, '七'); await q.until(`${text('.talk-row small')}==='回答中…'&&!document.querySelector('.talk-row .icon')`, 'the list says that it is being answered');
    await click(q, '.talk-past'); await q.until(`${last('.talk-note')}==='另一個分頁正在回答這一題。'`); await p.until(`${last('.answer')}.length>70`); await go(p);
    for (const page of [p, q]) await page.until(`${last('.talk-note')}===''&&${last('.answer')}.length===300`, 'it is written to its end', 40000); assert.equal(await p.run(last('.answer')), await q.run(last('.answer')));
    // Deleted here, gone there. Taken back, it is there again, and the box has the focus.
    await model({pace: 0, answer: '好'}); for (const page of [p, q]) { await click(page, '#talkNew'); await page.until(`${rows}===1&&!!document.querySelector('.talk-row .icon')`); }
    await p.send('Page.bringToFront'); await p.hover('.talk-row'); await click(p, '.talk-row .icon'); await p.until(`${rows}===0`); await q.until(`${rows}===0`, 'the other list'); await click(p, '#undoArchive'); await q.until(`${rows}===1`); await p.until(`${rows}===1`); assert.equal(await p.run(focus), 'talkText');
    // A reload keeps the pictures of a draft as well as its words. The browser needs a moment to store them, and longer on a busy computer.
    const stored = `new Promise(f=>{indexedDB.open('noctq.talk',1).onsuccess=e=>{const db=e.target.result;db.transaction('talks').objectStore('talks').getAll().onsuccess=e=>{db.close();f(e.target.result.some(t=>t.id.startsWith('draft.')&&t.pictures.length===1));};};})`;
    await p.run(`(async()=>{const cv=document.createElement('canvas');cv.width=cv.height=64;cv.getContext('2d').fillRect(0,0,40,40);const d=new DataTransfer();d.items.add(new File([await new Promise(f=>cv.toBlob(f))],'x.png',{type:'image/png'}));document.querySelector('#talkText').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));})()`);
    await p.until(`${tiles}===1`); await p.type('#talkText', '這是什麼？'); await p.until(stored, 'the picture is stored'); await go(p); await p.until(`${tiles}===1&&${box}==='這是什麼？'`, 'the draft is whole');
    await click(p, '#talkSend'); await p.until(`${ready}&&${last('.answer')}==='好'`); assert.equal((await model({})).asked.messages.at(-1).images.length, 1); await go(p); await p.until(`${last('.answer')}==='好'`); assert.equal(await p.run(tiles), 0, 'it was sent');
    // A model of the other engine.
    await p.pick('#talkModel', 'basalt:Fast-35B-Uncensored'); await ask(p, '換你'); await p.until(`${ready}&&${last('.answer')}.includes('人物')`, 'Basalt answers'); await p.until(`${text('#talkCardText')}==='模型已載入，會馬上回答。'`, 'its model stays'); await p.until(`/Fast/.test(${text('#leaseModel')})`, 'the line about the card names it');
    await click(p, '#talkFree'); await p.until(`/^要先載入模型/.test(${text('#talkCardText')})`, 'and leaves'); assert.equal(await p.run(focus), 'talkText');
    // The report about a picture does not come over the box in the middle of a word. Without one it opens by itself.
    await click(p, '#talkNew'); await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(`!!slots[0]`);
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{if(u!=='/api/describe')return real(u,...r);await new Promise(f=>setTimeout(f,600));return Response.json({prompt:'Soft light',prompt_pair:{en:'Soft light',zh:'柔和的光'}});};})()`);
    await click(p, '#talkText'); await p.run(`void describe(0)`); await p.send('Input.insertText', {text: '一邊等'}); await p.until(`!reading&&${note}==='中英分析已完成。'&&${text('#undoLabel')}==='查看'`, 'it is ready'); await p.send('Input.insertText', {text: '一邊寫'});
    assert.deepEqual(await p.run(`[${box},${focus},document.querySelector('#styleAnswer').hidden]`), ['一邊等一邊寫', 'talkText', true]); await tidy('a report that waits');
    await click(p, '#undoArchive'); await p.until(shown('#styleAnswer'), 'the message leads to it'); await p.key('Escape', 27); await p.until(`document.querySelector('#styleAnswer').hidden&&${focus}==='talkText'`, 'back in the box');
    if (!await p.run(shown('#insight summary'))) await click(p, '#addImage'); await click(p, '#insight summary'); await click(p, '#viewReport'); await p.until(shown('#styleAnswer'), 'and later it is found where the next one is asked for'); assert.equal(await p.run(`document.querySelector('#insight').open`), false); await p.key('Escape', 27); await p.until(`document.querySelector('#styleAnswer').hidden&&${focus}==='talkText'`, 'back in the box again');
    await p.type('#talkText', ''); await p.key('Backspace', 8); await p.until(`${box}===''`); await p.run(`document.querySelector('#prompt').focus()`); await p.run(`void describe(0)`); await p.until(shown('#styleAnswer'), 'nobody writes, so it opens'); await p.key('Escape', 27);
    // A browser that stores nothing still has the conversation: it is on the workbench. It says something only when that is not so.
    await q.send('Page.addScriptToEvaluateOnNewDocument', {source: `Object.defineProperty(window,'indexedDB',{value:undefined})`}); await go(q); await q.until(shown('.talk-hello')); await q.pick('#talkModel', 'ollama'); await model({answer: '有'}); await ask(q, '還在嗎'); await says(q, ['還在嗎>有|']);
    assert.equal(await q.run(`/沒有存下對話/.test(${note})`), false); await click(q, '#talkNew'); await q.until(`${rows}>0&&document.querySelector('.talk-past span').textContent==='還在嗎'`, 'it is in the list'); await click(q, '.talk-past'); await says(q, ['還在嗎>有|'], 'and opens');
    assert.deepEqual(q.problems, [], 'the console of the second tab');
    p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/api\/talk/.test(x))); // The reload cut its connection.
  },
};
