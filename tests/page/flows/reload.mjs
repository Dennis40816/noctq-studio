// {"settings": {"ollama": true, "helper_clip": ""}}
import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {ollama, HOME, control, shown, text, p, person, browser} from '../kit.mjs';

export default {
  // The computer goes on with an answer when its tab is loaded again. Nobody loses it, whoever needs it next.
  async reload() {
    const model = values => control(values, ollama).then(r => r.json()), sent = async () => (await model({})).asked.messages.filter(m => m.role !== 'system').map(m => m.content);
    const all = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.asked').textContent+'>'+t.querySelector('.answer').textContent+'|'+t.querySelector('.talk-note').textContent)`;
    const last = part => `(document.querySelector('.turn:last-child ${part}')?.textContent??'')`, box = `document.querySelector('#talkText').value`, theirs = `${last('.talk-note')}==='另一個分頁正在回答這一題。'`;
    const front = page => page.send('Page.bringToFront'), go = async page => { await front(page); await page.go(HOME); await page.until(`performance.getEntriesByType('paint').length>0`, 'the page is drawn'); await page.run(`new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f)))`); };
    const ask = async (page, words) => { await front(page); await page.type('#talkText', words); await page.key('Enter', 13); await page.until(`${box}===''`, 'the question leaves the box'); };
    const says = (page, wanted, what) => page.until(`${text('#talkSend')}==='送出'&&JSON.stringify(${all})===${JSON.stringify(JSON.stringify(wanted))}`, what).catch(async e => { throw Error(e.message + '\nIt says ' + JSON.stringify(await page.run(all)) + '\nThe model was sent ' + JSON.stringify(await sent())); });
    const q = person(await browser.page(1366, 768)); await go(q); // The second tab.
    // The next question waits in the second tab, and the first one is loaded again in the middle of its answer. The question goes out with all of it.
    const long = '慢慢寫。'.repeat(40); await model({answer: long, pace: .03, delay: 0}); await front(p); await p.click('#talkOpen'); await ask(p, '一'); await p.until(`${last('.answer')}.length>3`);
    await front(q); await q.click('#talkOpen'); await q.until(shown('.talk-past')); await q.click('.talk-past'); await q.until(theirs, 'the first tab answers'); await ask(q, '二'); await q.until(`${last('.talk-wait')}.includes('另一個分頁還在回答上一題')`, 'it waits');
    await model({answer: '乙'}); await go(p); await q.until(`${last('.talk-wait')}==='排隊中上一題還沒答完'`, 'it says what it waits for'); assert.equal(await q.run(`document.querySelector('.turn .talk-note').textContent`), '', 'nothing was cut off');
    const two = ['一>' + long + '|', '二>乙|']; await says(q, two, 'both answers'); assert.deepEqual(await sent(), ['一', long, '二'], 'the whole answer goes along'); await says(p, two, 'the first tab shows them');
    // The same before its first word, and the first connection for it breaks.
    await model({answer: '丙', pace: 0, delay: 3}); await ask(p, '三'); await p.until(`${last('.talk-wait strong')}==='正在讀你的問題'`); await q.until(theirs); await ask(q, '四'); await q.until(`${last('.talk-wait')}.includes('另一個分頁還在回答上一題')`);
    await q.run(`(()=>{const real=window.fetch;window.sought=0;window.fetch=(u,...r)=>/^.api.talk.[^/]+$/.test(u)&&!window.sought++?Promise.reject(new TypeError('cut')):real(u,...r);})()`);
    await model({delay: 0}); await go(p); const four = [...two, '三>丙|', '四>丙|']; await says(q, four, 'both answers again'); assert.deepEqual((await sent()).slice(-3), ['三', '丙', '四']); assert.ok(await q.run(`sought`) > 1, 'it asked a second time'); await says(p, four, 'in the first tab too');
    // Taken back while it waits, the question is in the box again, and the answer before it is not lost.
    await model({answer: '戊', delay: 4}); await ask(p, '五'); await p.until(`${last('.talk-wait strong')}==='正在讀你的問題'`); await q.until(theirs); await ask(q, '六'); await model({delay: 0}); await go(p); await q.until(`${last('.talk-wait')}==='排隊中上一題還沒答完'`);
    await front(q); await q.click('#talkSend'); await q.until(`${box}==='六'&&${text('#talkSend')}==='送出'&&${all}.length===5`, 'it is taken back'); await q.click('#talkSend'); const six = [...four, '五>戊|', '六>戊|'];
    await says(q, six, 'sent again'); assert.deepEqual((await sent()).slice(-3), ['五', '戊', '六']); await says(p, six, 'and in the first tab');
    // Asked again, and the page is loaded again after the first words: the new answer comes to its end, and the earlier one does not come back.
    const again = async () => { await front(p); await p.hover('.turn:last-child'); await p.click('.turn:last-child .talk-deeds button:last-child'); }, reads = () => p.until(`['正在載入模型','正在讀你的問題'].includes(${last('.talk-wait strong')})`, 'the model has the question');
    await model({answer: '舊的', delay: 0}); await front(p); await p.click('#talkNew'); await ask(p, '題目'); await says(p, ['題目>舊的|'], 'the earlier answer');
    const fresh = '新的回答。'.repeat(40), renewed = ['題目>' + fresh + '|']; await model({answer: fresh, pace: .03}); await again(); await p.until(`${last('.answer')}.startsWith('新的')`, 'the new answer begins'); await go(p); await says(p, renewed, 'the new answer is whole');
    // Before its first word too. The other tab says who answers.
    const opens = async wanted => { await front(q); await q.click('#talkNew'); await q.until(shown('.talk-past')); await q.click('.talk-past'); await says(q, wanted, 'the other tab has it'); }; await opens(renewed);
    await model({answer: '更新的', pace: 0, delay: 3}); await again(); await reads(); await q.until(theirs, 'the first tab answers'); await go(p); const newer = ['題目>更新的|']; await says(p, newer, 'the newer answer'); await says(q, newer, 'there too');
    // When nothing comes of it, the earlier answer is still good: after an error, and when the workbench was started anew and knows nothing of the question. The other tab looks at something else, or it would bring the answer.
    await front(q); await q.click('#talkNew'); await model({answer: '', error_line: 'x', delay: 3}); await again(); await reads(); await go(p); await p.until(`${text('#toastText')}.endsWith('模型的程式說：x')`, 'it says why'); await says(p, newer, 'the earlier answer after an error');
    const {identifier} = await p.send('Page.addScriptToEvaluateOnNewDocument', {source: `(()=>{const real=window.fetch;window.fetch=(u,...r)=>/^.api.talk.[^/]+$/.test(u)?Promise.resolve(Response.json({},{status:404})):real(u,...r);})()`});
    await model({answer: '沒人聽到', error_line: ''}); await again(); await reads(); await go(p); await says(p, newer, 'the earlier answer after a new start'); await p.send('Page.removeScriptToEvaluateOnNewDocument', {identifier}); await go(p); await says(p, newer, 'and it is kept');
    // The next question waits in the other tab for an answer that is asked for again. Nothing comes of that, so it takes the earlier one along.
    await opens(newer); await model({answer: '', error_line: 'x', delay: 3}); await again(); await reads(); await q.until(theirs); await ask(q, '然後呢'); await q.until(`${last('.talk-wait')}.includes('另一個分頁還在回答上一題')`); await go(p);
    await q.until(`${text('#talkSend')}==='送出'&&${last('.talk-note.error')}!==''`, 'the next question went out'); assert.deepEqual(await sent(), ['題目', '更新的', '然後呢']); assert.equal((await q.run(all))[0], newer[0]);
    // Somebody asks something else before the first word of 再問一次: the earlier answer is back, and the workbench does not go on with what nobody waits for.
    await front(q); await q.click('#talkNew'); await front(p); await p.click('#talkNew'); await model({answer: '舊的', error_line: '', delay: 0}); await ask(p, '另一題'); await says(p, ['另一題>舊的|'], 'one more conversation');
    await model({delay: 25}); await again(); await reads(); await sleep(300); await model({answer: '馬上', delay: 0}); await ask(p, '先問這個'); await p.until(`${last('.answer')}==='馬上'`, 'it is answered at once', 10000); await says(p, ['另一題>舊的|', '先問這個>馬上|'], 'the earlier answer stays'); assert.deepEqual(await sent(), ['另一題', '舊的', '先問這個']);
    // The tab of 再問一次 is closed. The other one asked something and took it back, and then asks the same again. Nothing comes of that either, and the earlier answer is still there.
    await p.click('#talkNew'); await ask(p, '第三題'); await says(p, ['第三題>馬上|'], 'a third conversation'); await opens(['第三題>馬上|']); await model({answer: '', error_line: 'x', delay: 6}); await again(); await reads(); await q.until(theirs); await ask(q, '等一下'); await p.send('Page.navigate', {url: 'about:blank'});
    await q.until(`${last('.talk-wait')}==='排隊中上一題還沒答完'`); await q.click('#talkSend'); await q.until(`${box}==='等一下'&&${text('#talkSend')}==='送出'`, 'it is taken back'); await q.click('.turn:last-child .talk-deeds button:last-child'); await model({delay: 0}); await q.until(`${text('#toastText')}.endsWith('模型的程式說：x')`, 'it says why'); await says(q, ['第三題>馬上|'], 'the earlier answer after two tries');
    // A question that was too long goes out once more with less beside it, and the page is loaded again right then. The model does not write that answer twice.
    await go(p); await p.click('#talkNew'); await model({refuse: 'request (9000 tokens) exceeds the available context size (7500 tokens)', error_line: ''});
    await p.run(`(()=>{const real=window.fetch,open=new Promise(ok=>{window.letGo=ok;});let n=0;window.fetch=(u,...r)=>u==='/api/talk'&&r[0]?.method==='POST'&&++n===2?(window.second=true,open.then(()=>real(u,...r))):real(u,...r);})()`);
    const {chats} = await model({}); await ask(p, '很長的題目'); await p.until('window.second', 'it goes out again'); await model({refuse: '', answer: '短的', delay: 3}); await p.run('letGo()'); await reads(); for (let n = 0; n < 200 && (await model({})).chats === chats; n++) await sleep(20);
    await sleep(300); await go(p); await says(p, ['很長的題目>短的|'], 'the answer'); assert.equal((await model({})).chats, chats + 1, 'it was asked once');
    for (const page of [p, q]) page.problems.splice(0, page.problems.length, ...page.problems.filter(x => !/api\/talk/.test(x))); // The reloads cut their connections.
    assert.deepEqual(q.problems, [], 'the console of the second tab');
  },
};
