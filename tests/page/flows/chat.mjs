// {"away": false, "phone": true, "settings": {"tailscale": {}, "ollama": true, "helper_clip": ""}, "proxy": true}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, ollama, HERE, way, control, shown, text, p, tidy, pair, drafts, workbench} from '../kit.mjs';

export default {
  // One conversation on two devices: asked on the phone, read along at the computer while it is written, and gone on with there.
  async chat() {
    const {q, look} = await pair('chat'), model = values => control(values, ollama).then(r => r.json()), rows = `document.querySelectorAll('.talk-row').length`, bin = `document.querySelectorAll('.bin-row').length`, box = `document.querySelector('#talkText').value`;
    const all = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.asked').textContent+'>'+t.querySelector('.answer').textContent+'|'+t.querySelector('.talk-note').textContent)`, ready = `${text('#talkSend')}==='送出'&&!!document.querySelector('.turn')`;
    const says = (x, wanted, what) => x.until(`${ready}&&JSON.stringify(${all})===${JSON.stringify(JSON.stringify(wanted))}`, what).catch(async e => { throw Error(e.message + `. It says: ${JSON.stringify(await x.run(all))}`); }), last = `(document.querySelector('.turn:last-child .answer')?.textContent??'')`, tiles = `document.querySelectorAll('#talkPictures .ref img:not([hidden])').length`;
    await model({answer: '這是一艘船。', pace: 0}); await p.click('#talkOpen'); await p.until(shown('.talk-hello')); assert.match(await p.run(text('.talk-hello')), /對話存在這台電腦上，手機和電腦看得到同樣的內容。/);
    // The words and a picture of a question, before it is asked.
    await q.click('#talkOpen'); await q.until(shown('.talk-hello')); await q.type('#talkText', '這是什麼'); await q.file('#talkFile', [path.join(folder, 'small.png')]); await q.until(`${tiles}===1`, 'the picture'); await p.until(`${box}==='這是什麼'&&${tiles}===1`, 'the computer has the words and the picture'); await look('draft'); await tidy('a question that is written on the phone');
    await sleep(3200); await p.type('#talkText', '這是什麼船？'); await q.until(`${box}==='這是什麼船？'`, 'and the phone what was changed'); await sleep(3200);
    // Asked on the phone, answered on both. The box of the computer is empty.
    await q.click('#talkSend'); await says(q, ['這是什麼船？>這是一艘船。|'], 'the answer'); await p.until(`${box}===''&&${tiles}===0`, 'it left the box at the computer'); await p.until(`${rows}===1`, 'the list at the computer has it'); assert.equal((await drafts()).length, 0);
    await p.click('.talk-past'); await says(p, ['這是什麼船？>這是一艘船。|'], 'the whole of it'); await p.until(`document.querySelector('.asked-pictures img')?.naturalWidth===800`, 'with its picture'); await look('opened'); await tidy('a conversation from the phone');
    // It goes on at the computer. The model gets all of it, and the phone reads along while it is written.
    const long = '慢慢地寫。'.repeat(40); await model({answer: long, pace: .04}); await p.type('#talkText', '再說詳細一點'); await p.click('#talkSend'); await q.until(`${last}.length>10&&${last}.length<150`, 'the phone reads along'); await look('along'); const heard = (await model({})).asked.messages;
    assert.deepEqual([heard.at(-3).content, heard.at(-3).images.length, heard.at(-2).content, heard.at(-1).content], ['這是什麼船？', 1, '這是一艘船。', '再說詳細一點']); for (const x of [p, q]) await says(x, ['這是什麼船？>這是一艘船。|', `再說詳細一點>${long}|`], 'the same on both'); assert.equal((await model({})).count ?? 2, 2, 'nobody asked twice');
    // The phone goes away in the middle of an answer. The computer hears the end of it.
    await model({answer: '第三個回答。'.repeat(40), pace: .04}); await q.type('#talkText', '第三題'); await q.click('#talkSend'); await p.until(`${last}.length>10&&document.querySelectorAll('.turn').length===3`, 'the third one'); way.cut(); await says(p, ['這是什麼船？>這是一艘船。|', `再說詳細一點>${long}|`, `第三題>${'第三個回答。'.repeat(40)}|`], 'to its end'); way.join(); await says(q, await p.run(all), 'and the phone when it is back');
    // Stopped before its first word on the phone: the question is in the box there, and nowhere else.
    await model({answer: '不會來', delay: 6, pace: 0}); await q.type('#talkText', '算了'); await q.click('#talkSend'); await p.until(`document.querySelectorAll('.turn').length===4`, 'the computer sees the question'); await q.click('#talkSend'); await q.until(`${box}==='算了'&&document.querySelectorAll('.turn').length===3`, 'it is back in the box'); await p.until(`document.querySelectorAll('.turn').length===3`, 'and gone at the computer'); await model({delay: 0});
    await p.until(`${box}==='算了'`, 'as words that were not sent'); assert.equal((await drafts()).length, 1); await sleep(3200); await p.type('#talkText', ''); await p.key('Backspace', 8); await q.until(`${box}===''`);
    // Both ask at once in the same conversation. Both questions stay, in the same order on both.
    await model({answer: '好', pace: 0}); await p.type('#talkText', '電腦問'); await q.type('#talkText', '手機問'); await Promise.all([p.click('#talkSend'), q.click('#talkSend')]); for (const x of [p, q]) await x.until(`document.querySelectorAll('.turn').length===5&&${ready}&&!/回答/.test(document.querySelector('.turn:last-child .talk-note').textContent)`, 'both questions'); // Each device hears of the answer of the other with its next question to the workbench, which can take some seconds.
    for (const x of [p, q]) await x.until(`JSON.stringify(${all}.slice(3).sort())===${JSON.stringify(JSON.stringify(['手機問>好|', '電腦問>好|']))}`, 'both answers'); assert.deepEqual(await q.run(all), await p.run(all));
    // A reload, and a browser that has never seen it.
    await q.go(way.url); await q.until(`document.querySelectorAll('.turn').length===5`, 'after a reload'); await workbench('stop'); await workbench('start'); await p.until(`!pollingError`);
    // Deleted on the phone, gone at the computer. It lies among the deleted ones until it is brought back, or deleted for good.
    await q.click('#talkNew'); await p.click('#talkNew'); for (const x of [p, q]) await x.until(`${rows}===1`); await q.run(`document.querySelector('.talk-row').scrollIntoView()`); await q.click('.talk-row .icon'); for (const x of [p, q]) await x.until(`${rows}===0&&${bin}===1`, 'it is gone from both lists'); await look('deleted'); await p.click('.talk-bin summary'); await tidy('the deleted ones'); await p.click('.bin-row button'); for (const x of [p, q]) await x.until(`${rows}===1&&${bin}===0`, 'and back in both');
    await p.click('.talk-past'); await p.until(`document.querySelectorAll('.turn').length===5`, 'whole'); await p.click('#talkNew'); await p.until(`${rows}===1`); await p.hover('.talk-row'); await p.click('.talk-row .icon'); await p.until(`${bin}===1`); if (!await p.run(shown('.bin-row'))) await p.click('.talk-bin summary'); await p.click('.bin-row .danger-outline'); await p.until(`document.querySelector('#purgeDialog').open`); await tidy('the question before it is deleted for good'); await look('forever'); await p.click('#purgeConfirm');
    for (const x of [p, q]) await x.until(`${rows}===0&&${bin}===0`, 'nothing is left of it'); assert.deepEqual((await (await fetch(HERE + 'api/shared')).json()).talks.filter(t => t.count), []); assert.deepEqual(fs.readdirSync(path.join(folder, 'main', 'data', 'shared')).filter(f => /\.(png|jpg|webp)$/.test(f)), [], 'nor of its picture');
    for (const x of [p, q]) x.problems.splice(0, x.problems.length, ...x.problems.filter(t => !/ERR_|Failed to load/.test(t))); assert.deepEqual(q.problems, [], 'the console of the phone');
  },
};
