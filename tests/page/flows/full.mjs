// {"settings": {"ollama": true, "helper_clip": ""}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {ollama, control, shown, text, p, tidy, phones, make} from '../kit.mjs';

export default {
  async full() {
    // A conversation that has more pictures than the model can read. The oldest ones make way for their words, the page says so before and after, and all of them can go along anyhow.
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'full-' + name + '.png')); } };
    const ready = `${text('#talkSend')}==='送出'`, turn = part => `document.querySelector('.turn:last-child ${part}')`, line = text('#talkRoom span'), counts = async () => (await model({})).asked.messages.filter(m => m.role === 'user').map(m => m.images?.length ?? 0), tiles = n => p.until(`document.querySelectorAll('#talkPictures .ref.has-file').length===${n}&&!document.querySelector('#talkPictures .is-coming')`);
    const ask = async (words, answer) => { await model({answer, pace: 0}); await p.type('#talkText', words); await p.click('#talkSend'); await p.until(`${ready}&&(${turn('.answer')}?.textContent??'').includes('${answer}')`, 'the answer: ' + answer); };
    await make('a red kite'); await make('a stone well'); await p.size(1366, 860); await p.click('#deeds>summary'); await p.click('#deedTalk'); await tiles(1); assert.equal(await p.run(shown('#talkRoom')), false, 'there is room');
    // A model that reads so much: two pictures go in, three do not.
    await model({num_ctx: 7500}); await ask('第一張有什麼？', '一口井'); assert.deepEqual(await counts(), [1]); const again = async () => { await p.click('#deeds>summary'); await p.click('#deedTalk'); await tiles(1); };
    await again(); await ask('現在呢？', '還是井'); await again();
    await p.until(`/^這次放不下全部。較早的 \\d 張圖只附文字/.test(${line})`, 'it says so before it is sent'); await p.type('#talkText', '第三次呢？'); await tidy('a full conversation'); await look('before-desktop');
    await p.phone(390, 844); await tidy('a full conversation on the phone'); await look('before-390'); await phones('a full conversation'); await p.phone(390, 844);
    await ask('第三次呢？', '看到了'); let last = (await model({})).asked.messages; assert.equal((await counts())[0], 0, 'the oldest picture makes way'); assert.equal((await counts()).at(-1), 1, 'the new one goes along');
    assert.match(last.find(m => m.role === 'user').content, /第一張有什麼？\n\n（這一題附過 1 張圖，現在放不下，所以沒有附上。第 1 張的提示詞：a stone well）/); assert.match(await p.run(`${turn('.talk-fit p')}.textContent`), /^為了讀得下，較早的 \d 張圖只附文字/);
    await p.run(`document.querySelector('#talkLog').scrollTop=1e6`); await tidy('what stayed out, on the phone'); await look('after-390'); await p.size(1366, 860); await p.touch(false); await tidy('what stayed out'); await look('after-desktop');
    await model({answer: '全部看到了'}); await p.click('.turn:last-child .talk-fit button'); await p.until(`${ready}&&${turn('.answer')}.textContent.includes('全部看到了')`); assert.deepEqual(await counts(), [1, 1, 1], 'all of them, when the person says so'); assert.equal(await p.run(`${turn('.talk-fit')}.hidden`), true);
    // The model says itself that it is too much. The same question goes out again with less. When that does not help either, the page says why, and what one can do.
    await model({refuse: 'request (9000 tokens) exceeds the available context size (7500 tokens)'}); await p.type('#talkText', '再一次'); await p.key('Enter', 13); await p.until(`${ready}&&${turn('.talk-note')}.textContent.length>4`, 'it says why'); await tidy('too much for the model'); await look('refused-desktop');
    assert.equal((await model({})).unloads, 0, 'the model stays'); await model({refuse: '', answer: '這次可以'}); await p.click('.turn:last-child .talk-fit button'); await p.until(`${ready}&&${turn('.answer')}.textContent.includes('這次可以')`, 'less beside it');
  },
};
