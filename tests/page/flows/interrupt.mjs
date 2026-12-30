// {"settings": {"ollama": true, "helper_clip": ""}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {ollama, HOME, control, shown, text, p, tidy, make} from '../kit.mjs';

export default {
  async interrupt() {
    // Somebody asks the next question while the answer before is still being written.
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'interrupt-' + name + '.png')); } };
    const nth = (n, part) => `(document.querySelectorAll('.turn')[${n}]?.querySelector('${part}')?.textContent??'')`, buttons = `[${text('#talkSend')},${shown('#talkStop')},document.querySelector('#talkSend').disabled]`, box = `document.querySelector('#talkText').value`;
    const ask = async words => { await p.type('#talkText', words); await p.key('Enter', 13); await p.until(`${box}===''`, 'the question leaves the box'); };
    const answered = (n, words) => p.until(`${text('#talkSend')}==='送出'&&${nth(n, '.answer')}===${JSON.stringify(words)}`, 'the answer: ' + words), long = '這是一段很長的回答。'.repeat(40), asked = async () => (await model({})).asked.messages.filter(m => m.role !== 'system');
    await p.click('#talkOpen'); await p.until(shown('.talk-hello')); assert.deepEqual(await p.run(buttons), ['送出', false, true]);
    await model({answer: long, pace: .03, delay: 0}); await ask('第一題'); assert.deepEqual(await p.run(buttons), ['停止', false, false]);
    await p.until(`${nth(0, '.answer')}.length>12`); assert.equal(await p.run(`document.querySelector('#talkText').placeholder`), '可以直接打岔，問下一句');
    await p.type('#talkText', '換個方向，說短一點'); assert.deepEqual(await p.run(buttons), ['打岔', true, false]);
    for (const [w, h] of [[1920, 1080], [1181, 768], [820, 1100], [390, 844], [360, 740], [844, 390]]) { await p.size(w, h); await tidy('two buttons at ' + w); await look('buttons-' + w); }
    await p.size(1366, 768); await model({answer: '短的回答', pace: 0}); await p.key('Enter', 13); await answered(1, '短的回答');
    // What was written stays, says why it ends there, and goes along to the model.
    const part = await p.run(nth(0, '.answer')); assert.equal(part.length > 12 && part.length < long.length && long.startsWith(part), true); assert.equal(await p.run(nth(0, '.talk-note')), '你打岔了，寫到這裡停住。'); await tidy('an answer that was cut in on'); await look('answer');
    assert.deepEqual((await asked()).map(m => [m.role, m.content]), [['user', '第一題'], ['assistant', part], ['user', '換個方向，說短一點']]); assert.equal((await model({})).loads, 1);
    // Before the first word: the questions go together, also three of them.
    await model({delay: 4}); await ask('問一'); await p.until(`${nth(2, '.talk-wait strong')}==='正在讀你的問題'`); await ask('問二'); await p.type('#talkText', '問三'); await p.click('#talkSend'); await p.until(`${box}===''`); await look('three');
    assert.deepEqual(await p.run(`[${nth(2, '.talk-note')},${nth(3, '.talk-note')}]`), Array(2).fill('還沒回答，會和下一句一起回答。')); await model({delay: 0, answer: '一起回答'}); await answered(4, '一起回答');
    assert.equal((await asked()).at(-1).content, '問一\n\n問二\n\n問三'); assert.equal((await model({})).loads, 1); await tidy('three questions, one answer'); await look('together');
    // The button beside it stops, and the words stay in the box.
    await model({answer: long, pace: .03}); await ask('慢慢寫'); await p.until(`${nth(5, '.answer')}.length>12`); await p.type('#talkText', '還沒想好'); await p.click('#talkStop'); await p.until(`${nth(5, '.talk-note')}==='已停止'`);
    assert.deepEqual(await p.run(`[${buttons},${box}]`), [['送出', false, false], '還沒想好']);
    // Read anew, all of it is still there.
    await sleep(400); await p.go(HOME); await p.until(`document.querySelectorAll('.turn').length===6`, 'the conversation is back'); assert.deepEqual(await p.run(`[${[0, 2, 3, 5].map(n => nth(n, '.talk-note'))}]`), ['你打岔了，寫到這裡停住。', '還沒回答，會和下一句一起回答。', '還沒回答，會和下一句一起回答。', '已停止']);
    await p.until(`${text('#talkSend')}==='送出'`); await model({answer: '接著說', pace: 0}); await ask('繼續'); await answered(6, '接著說');
    assert.deepEqual((await asked()).map(m => m.role), ['user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user'], 'each question has one answer');
    // The same with a diagnosis. After its first words: they stay, half a prompt is no card, and the answer to what was asked in between has one, with the picture that the diagnosis knows.
    await p.click('#talkClose'); await make('a red kite over a stone bridge'); await p.click('#canvasEdit'); await make('make the kite larger'); const [, one] = await p.run(`data.jobs.map(j=>j.id)`), block = '\n\n```\n底圖：版本 1\n';
    const begin = async () => { await p.click('#canvasDiagnose'); await p.until(`document.querySelector('#diagnoseDialog').open`); await p.click('#diagnoseGo'); await p.until(`!document.querySelector('#diagnoseDialog').open`); }, cards = `[...document.querySelectorAll('.turn')].map(t=>t.querySelector('.next-step h3')?.textContent??'')`;
    await model({answer: '主要原因：太含糊。' + block + '風箏'.repeat(200), pace: .03}); await begin(); await p.until(`${nth(0, '.answer')}.includes('風箏風箏')`, 'it writes the new prompt'); await p.type('#talkText', '石橋不要動'); await model({answer: '好。' + block + '把風箏放大，石橋不變\n```', pace: 0}); await p.key('Enter', 13);
    await p.until(`${text('#talkSend')}==='送出'&&${cards}.at(-1)!==''`, 'the new prompt'); assert.deepEqual(await p.run(cards), ['', '新提示詞 · 從版本 1 改'], 'half a prompt is no card'); assert.equal(await p.run(nth(0, '.talk-note')), '你打岔了，寫到這裡停住。');
    let sent = await asked(); assert.deepEqual(sent.map(m => [m.role, m.images?.length ?? 0]), [['user', 2], ['assistant', 0], ['user', 0]]); assert.match(sent[0].content, /^我用繪圖模型畫了一組圖/); assert.match(sent[1].content, /^主要原因：太含糊。[^]+風箏/); assert.equal(sent[2].content, '石橋不要動'); await tidy('a diagnosis that was cut in on'); await look('diagnosis');
    await p.click('.next-step [data-do=next]'); await p.until(`document.querySelector('#prompt').value==='把風箏放大，石橋不變'`); assert.equal(await p.run('previous?.id'), one); await p.run(`document.querySelector('#undoArchive').click()`);
    // Before its first word: what is asked goes along with it, as one question with all its pictures.
    const {loads} = await model({}); await model({delay: 4}); await begin(); await p.until(`${nth(0, '.talk-wait strong')}==='正在讀你的問題'`); await ask('石橋要更清楚'); assert.equal(await p.run(nth(0, '.talk-note')), '還沒回答，會和下一句一起回答。'); await look('diagnosis-waits'); await model({delay: 0}); await p.until(`${text('#talkSend')}==='送出'&&${cards}.at(-1)!==''`, 'one answer for both');
    sent = await asked(); assert.deepEqual(sent.map(m => [m.role, m.images?.length ?? 0]), [['user', 2]]); assert.match(sent[0].content, /^我用繪圖模型畫了一組圖[^]+\n\n石橋要更清楚$/); assert.deepEqual(await p.run(cards), ['', '新提示詞 · 從版本 1 改']); assert.equal((await model({})).loads, loads, 'the model stays');
    // A diagnosis that waits lets somebody cut in on the answer before it. Then its turn comes.
    await p.click('#talkNew'); await model({answer: long, pace: .03}); await ask('別的問題'); await p.until(`${nth(0, '.answer')}.length>12`); await begin(); await p.until(`${nth(0, '.talk-fit')}.includes('上一題答完就送出診斷。')`, 'it waits');
    await p.click('#talkNew'); await p.until(`document.querySelectorAll('.talk-past').length>2`); await p.run(`[...document.querySelectorAll('.talk-past')].find(x=>x.innerText.includes('別的問題')).click()`); await p.until(buttons + '[0]==="停止"'); const {chats} = await model({}); await p.type('#talkText', '打個岔'); await model({answer: '好', pace: 0}); await p.key('Enter', 13); await answered(1, '好');
    for (let n = 0; n < 200 && (await model({})).chats < chats + 2; n++) await sleep(50); sent = await asked(); assert.deepEqual([sent.length, sent[0].images?.length, (await model({})).chats], [1, 2, chats + 2], 'the diagnosis went out last, and alone');
    // The conversation can lie over the wall. The new words lead to the picture that they are for, and taken back they leave the wall as it was.
    await p.click('#talkClose'); for (const what of ['a red fox', 'a paper boat', 'a tall tower', 'a green apple', 'a yellow bus']) { await p.click('#newPicture'); await make(what); }
    await model({answer: '好。' + block + '把風箏放大，石橋不變\n```', pace: 0}); await p.run(`studio.show(data.jobs.find(j=>j.id==='${one}'))`); await begin(); await p.until(`${text('#talkSend')}==='送出'&&${cards}.at(-1)!==''`, 'the new words'); await p.click('#talkClose');
    for (const [w, h] of [[1440, 900], [390, 844], [844, 390]]) {
      await p.size(w, h); await p.run('studio.toWall()'); await p.until('studio.onWall()', 'the wall'); const had = await p.run('slots[0]?.url??null'); await p.click('#talkOpen'); await p.until(shown('.next-step [data-do=next]')); assert.ok(await p.run(`[...document.querySelectorAll('#reel .tile')].some(t=>t.checkVisibility({visibilityProperty:true}))`), 'the wall goes on below the conversation at ' + w); await look('wall-' + w); await p.click('.next-step [data-do=next]');
      await p.until(`prompt.value==='把風箏放大，石橋不變'&&${shown('#submit')}`, 'the box'); assert.deepEqual(await p.run(`[studio.onWall(),studio.making(),studio.current(),previous?.id]`), [false, true, one, one]); await tidy('the new words from the wall at ' + w); await look('taken-' + w);
      await p.click('#undoArchive'); await p.until(`prompt.value===''`, 'taken back'); assert.deepEqual(await p.run(`[studio.onWall(),studio.making(),slots[0]?.url??null]`), [true, false, had], 'the wall is there again at ' + w); await p.run(`document.querySelector('#talk').hidden||document.querySelector('#talkClose').click()`);
    }
  },
};
