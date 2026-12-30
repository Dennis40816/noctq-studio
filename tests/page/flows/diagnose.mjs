// {"settings": {"ollama": true, "helper_clip": ""}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, ollama, control, shown, text, p, tidy, phones, weights, fingersOf, touched, diagnosis, deeds, send, make} from '../kit.mjs';

export default {
  async diagnose() {
    // A group in which one edit changed nothing and one failed goes into a conversation of its own. The answer has new words, with the picture to go on from.
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'diagnose-' + name + '.png')); } };
    const open = `document.querySelector('#diagnoseDialog').open`, tile = (n, part) => `#diagnosePictures .exhibit:nth-child(${n}) .exhibit-${part}`, names = `[...document.querySelectorAll('.exhibit-words b')].map(b=>b.textContent)`, box = `document.querySelector('#prompt').value`;
    const size = text('#diagnoseSize span'), hint = text('#diagnoseHint'), ready = `${text('#talkSend')}==='送出'`, turn = part => `document.querySelector('.turn:last-child ${part}')`;
    const wish = '把左邊天空的紅色風箏放大，佔滿天空的左半邊，石橋維持原本的樣子', block = (base, words = wish) => '\n\n```\n底圖：' + base + '\n' + words + '\n```';
    const said = '主要原因：「大一點」太含糊，模型照抄了底圖。\n\n1. 版本 2：風箏放大，沒有，看到的風箏和版本 1 一樣大。\n2. 版本 3：到晚上，有。\n\n設定：步數改成完整，數量會比較準。';
    // Four versions: a picture, an edit that changed nothing, one at night, and one that was not drawn.
    await make('a red kite over a stone bridge'); await p.click('#canvasEdit');
    await control({mode: 'same'}); await make('風箏大一點'); await control({mode: 'ok'}); await make('改成晚上');
    await control({mode: 'oom'}); await send('風箏再大一點'); await p.until(`!data.active&&data.jobs[0].status==='failed'`, 'one edit fails'); await control({mode: 'ok'}); await p.type('#prompt', 'my own draft');
    const [failed, night, same, first] = await p.run(`data.jobs.map(j=>j.id)`), family = await p.run(`familyOf(data.jobs[0])`); await p.run(`studio.show(data.jobs[1])`);
    // The window: all versions with their numbers, the one that is looked at, and why one has no picture.
    await p.size(1440, 900); await p.click('#deeds>summary'); await p.until(shown('#canvasDiagnose')); await tidy('the diagnosis in the menu of the picture'); await look('menu-desktop');
    await p.click('#canvasDiagnose'); await p.until(open); assert.deepEqual(await p.run(names), ['版本 1', '版本 2', '版本 3 · 目前', '版本 4']);
    await p.key('Escape', 27); await p.until(`!${open}`); await p.until(`document.activeElement.parentElement?.id==='deeds'&&!document.querySelector('#deeds').open`, 'the way back leads to the menu', 3000); await p.click('#canvasDiagnose'); await p.until(open);
    assert.deepEqual(await p.run(`[${text(tile(4, 'words span'))},document.querySelector('${tile(4, 'picture')}').nodeName,${text('#diagnoseTitle')},document.querySelector('#diagnoseWay').hidden]`), ['風箏再大一點', 'DIV', '診斷這組圖', false]);
    await tidy('the window of the diagnosis'); await weights('the window of the diagnosis'); await look('window-desktop');
    // A press marks a favourite. That is the star of the history, and it goes when the mark is taken back.
    const star = id => `!!data.jobs.find(j=>j.id==='${id}').starred`; await p.click(tile(2, 'picture')); await p.until(star(same), 'the mark is the star'); await p.click(tile(2, 'picture')); await p.until(`!${star(same)}`, 'and it goes again');
    await p.click(tile(1, 'picture')); await p.until(star(first)); assert.equal(await p.run(`document.querySelector('${tile(1, 'picture')}').getAttribute('aria-pressed')`), 'true');
    // Only the way to this picture, one that stays out, and all that will be sent.
    await p.click('#diagnoseWay button:nth-child(2)'); assert.deepEqual(await p.run(names), ['版本 1', '版本 2', '版本 3 · 目前']); await p.click('#diagnoseWay button:nth-child(1)');
    await p.click(tile(3, 'drop')); assert.equal(await p.run(`document.querySelector('#diagnosePictures .exhibit:nth-child(3)').hasAttribute('data-out')`), true); await p.click('#diagnoseShow'); assert.match(await p.run(text('#diagnoseText')), /這組有 4 個版本，這裡是其中 3 個/); await p.click('#diagnoseShow'); await p.click(tile(3, 'drop'));
    await p.type('#diagnoseNote', '風箏一直沒有變大'); await p.click('#diagnoseShow'); await tidy('what will be sent'); await look('text-desktop'); const words = await p.run(text('#diagnoseText')); await p.click('#diagnoseShow');
    for (const part of ['【我最想改善的】\n風箏一直沒有變大', '【我比較喜歡的】\n版本 1', '【我正在看的】\n版本 3', '我寫的：風箏大一點', '沒有成品：沒畫成']) assert.ok(words.includes(part), part + ' in ' + words);
    // It goes out in a new conversation: three pictures with their numbers, and exactly these words.
    await model({answer: said + block('版本 1'), pace: 0, delay: .3}); await p.click('#diagnoseGo'); await p.until(`${ready}&&!!${turn('.next-step')}`, 'the new words'); const sent = (await model({})).asked;
    const plain = t => t.replace(/^工作台核對：.*\n/gm, ''); // The checks of the pictures can come in between.
    assert.deepEqual([sent.messages.map(m => m.role), sent.messages.at(-1).images.length, plain(sent.messages.at(-1).content)], [['system', 'user'], 3, plain(words)]);
    assert.deepEqual(await p.run(`[${turn('.next-step h3')}.textContent,${turn('.next-step p')}.textContent,${turn('.next-step [data-do=next]')}.textContent,${turn('.asked-card p')}.textContent]`), ['新提示詞 · 從版本 1 改', wish, '用這句改版本 1', '診斷這組 4 張\n比較喜歡：版本 1\n想改善：風箏一直沒有變大']);
    await tidy('the answer to a diagnosis'); await weights('the answer to a diagnosis'); await look('answer-desktop');
    // The words and their base go into the box together, and one press takes all of it back.
    const state = `[${box},intent,previous?.id??null,studio.current(),studio.making()]`, was = await p.run(state); assert.equal(was[4], false); await p.click('.next-step [data-do=next]'); await p.until(`${box}!=='my own draft'`); assert.deepEqual(await p.run(state), [wish, 'edit', first, first, true]);
    assert.equal(await p.run(text('#toastText')), '已放進輸入框，底圖是版本 1。還沒開始畫。'); await tidy('the new words in the box'); await look('taken-desktop'); await p.click('#undoArchive'); await p.until(`${box}==='my own draft'`); assert.deepEqual(await p.run(state), was);
    await p.click('.next-step [data-do=next]'); await p.until(`${box}!=='my own draft'`); await make('');
    assert.deepEqual(await p.run(`(j=>[j.options.previous,familyOf(j),j.options.typed??j.prompt])(data.jobs[0])`), [first, family, wish], 'it is drawn from version 1 and stays in the group');
    // While another answer is written, the diagnosis waits and then goes out by itself.
    await p.click('#talkNew'); await model({answer: '慢慢寫。'.repeat(60), pace: .02}); await p.type('#talkText', '別的問題'); await p.key('Enter', 13); await p.until(`${turn('.answer')}.textContent.length>4`);
    await p.click('#canvasDiagnose'); await p.until(open); assert.equal(await p.run(names + '.length'), 5); await p.click('#diagnoseGo'); await p.until(`${turn('.talk-fit')}.textContent.startsWith('上一題答完就送出診斷。')`, 'it waits'); await tidy('a diagnosis that waits'); await look('waits-desktop');
    await model({answer: said + '\n\n底圖：無\n\n```text\nA red kite fills the sky\n```', pace: 0}); await p.until(`${ready}&&!!${turn('.next-step')}`, 'it goes out by itself', 60000);
    assert.deepEqual(await p.run(`[${turn('.next-step h3')}.textContent,document.querySelectorAll('.turn').length]`), ['新提示詞 · 畫新圖', 1]); await p.click('.next-step [data-do=next]'); await p.until(`${box}==='A red kite fills the sky'`); assert.deepEqual(await p.run(`[intent,slots[0]]`), ['edit', null]);
    // From the window of the group, for the ones that are ticked.
    await p.run(`noctqBatchView.openVersions(data.jobs[0].id,null)`); await p.until(shown('.batch-dialog[open] [data-batch-focus=diagnose]')); assert.equal(await p.run(text('.batch-dialog[open] [data-batch-focus=diagnose]')), '診斷'); await tidy('the group with its diagnosis'); await look('group-desktop');
    for (const n of [1, 2]) await p.click(`.batch-dialog[open] .batch-card:nth-child(${n}) .batch-pick input`); assert.equal(await p.run(text('.batch-dialog[open] [data-batch-focus=diagnose]')), '診斷這 2 張');
    await p.click('.batch-dialog[open] [data-batch-focus=diagnose]'); await p.until(open); assert.equal(await p.run(`document.querySelectorAll('.exhibit[data-out]').length`), 3); await tidy('the diagnosis of two'); await p.key('Escape', 27); await p.until(`!${open}`); await p.key('Escape', 27);
    // From one that was not drawn: its menu has only the reason and the diagnosis, and the reason has the button too.
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${failed}'))`); await p.click('#deeds>summary'); await p.until(shown('#canvasDiagnose')); assert.deepEqual(await p.run(deeds), ['canvasInfo', 'canvasDiagnose']); await tidy('the menu of a failure'); await look('failed-menu-desktop'); await p.click('#canvasDiagnose'); await p.until(open); assert.match(await p.run(names + '.join()'), /版本 4 · 目前/); await p.key('Escape', 27); await p.until(`!${open}`); await p.click('#canvasInfo'); await p.until(`[...document.querySelectorAll('#infoActions button')].some(b=>b.textContent==='診斷')`); await tidy('the details of a failure'); await look('failed-desktop');
    await p.run(`[...document.querySelectorAll('#infoActions button')].find(b=>b.textContent==='診斷').click()`); await p.until(open); assert.match(await p.run(names + '.join()'), /版本 4 · 目前/); await p.key('Escape', 27); await p.run('studio.info(false)');
    // A model that reads little: all words go along, fewer pictures, and the page says so. The person can put all of them back.
    await p.run(`localStorage.setItem('noctq.talkRoom',JSON.stringify({[tagOf(document.querySelector('#talkModel').value)]:{context:9000,ratio:1}}))`);
    await p.run(`studio.show(data.jobs[0])`); await p.click('#canvasDiagnose'); await p.until(open); await p.until(`/^(圖太多|圖比較多)/.test(${size})`, 'it says what has no room'); await tidy('a diagnosis with little room'); await look('small-desktop'); await p.key('Escape', 27);
    // A picture of one's own stands before the versions. The new words can begin with it again, and what is drawn stays in the group.
    await p.run(`localStorage.removeItem('noctq.talkRoom')`); await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(`slots[0]?.label==='base.png'`); await make('a red scarf'); const scarf = await p.run('data.jobs[0].id');
    await model({answer: said + block('起始圖', 'a long blue scarf'), pace: 0}); await p.click('#canvasDiagnose'); await p.until(open); assert.deepEqual(await p.run(names), ['起始圖', '版本 1 · 目前']); await look('own-desktop'); await p.click('#diagnoseGo');
    await p.until(`${ready}&&${turn('.next-step h3')}?.textContent==='新提示詞 · 從起始圖改'`, 'it begins with the first picture'); const asked = (await model({})).asked.messages.at(-1); assert.equal(asked.images.length, 2); assert.match(asked.content, /0 是起始圖/);
    await p.click('.next-step [data-do=next]'); await p.until(`${box}==='a long blue scarf'`); assert.deepEqual(await p.run(`[intent,previous?.id??null,!!slots[0],!!slots[1]]`), ['edit', null, true, false]); await make('');
    assert.deepEqual(await p.run(`(j=>[familyOf(j)===familyOf(data.jobs.find(x=>x.id==='${scarf}')),j.options.previous??null,!!j.reference_url])(data.jobs[0])`), [true, null, true], 'it stays in the group'); await p.click('#canvasDiagnose'); await p.until(open); assert.deepEqual(await p.run(names), ['起始圖', '版本 1', '版本 2 · 目前']); await p.key('Escape', 27); await p.until(`!${open}`);
    // The phone: the menu of the picture, 診斷, 開始診斷, 用這句, 開始改. Five taps, and nothing to type.
    const {press, box: at} = fingersOf(p), tap = async e => { await p.run(`document.querySelector(${JSON.stringify(e)}).scrollIntoView({block:'nearest'})`); await press(await at(e)); await sleep(150); };
    for (const [w, h] of [[390, 844], [360, 640], [320, 568], [844, 390]]) {
      const all = async where => { if (w !== 390) return; await phones(where); await p.phone(w, h); }; // It goes through all sizes itself, so once is enough.
      await p.run(`localStorage.removeItem('noctq.talkRoom')`); await p.phone(w, h); await p.run(`document.querySelector('#talk').hidden||document.querySelector('#talkClose').click();studio.make(false);studio.show(data.jobs.find(j=>j.id==='${night}'))`); await p.until(shown('#deeds>summary'));
      await model({answer: said + block('版本 3'), pace: 0}); await diagnosis(tap, async () => { await p.run('hideToast()'); await tidy(`the menu at ${w}x${h}`); await look(`menu-${w}`); await all('the diagnosis in the menu'); }); await sleep(250); await tidy(`the window at ${w}x${h}`); await look(`window-${w}`); await all('the window of the diagnosis');
      await p.click('#diagnoseShow'); await tidy(`what will be sent at ${w}x${h}`); await look(`text-${w}`); await p.click('#diagnoseShow');
      await tap('#diagnoseGo'); await p.until(`${ready}&&!!${turn('.next-step')}`, 'the new words on the phone'); await sleep(200); await tidy(`the answer at ${w}x${h}`); await look(`question-${w}`);
      for (let n = 0; n < 3 && await p.run(shown('#talkDown')); n++) { assert.equal(await p.run(text('#talkDown')), '看新提示詞 ↓'); await tap('#talkDown'); } assert.equal(await p.run(shown('#talkDown')), false, 'the button of the new words is in view'); await tidy(`the new words at ${w}x${h}`); await look(`answer-${w}`); await all('the answer to a diagnosis'); await p.run(`${turn('.next-step [data-do=next]')}.scrollIntoView({block:'nearest'})`); await sleep(100);
      await tap('.next-step [data-do=next]'); await p.until(`${box}===${JSON.stringify(wish)}&&${shown('#submit')}`, 'the page to write on'); assert.deepEqual(await p.run(`[previous?.id,document.activeElement.id==='prompt']`), [night, false], 'the keyboard waits'); await tidy(`the new words in the box at ${w}x${h}`); await look(`taken-${w}`); await all('the new words in the box');
      if (w === 390) { const count = await p.run('data.jobs.length'); await tap('#submit'); await p.until(`data.jobs.length>${count}&&!data.active&&data.jobs[0].status==='done'`, 'the edit'); assert.equal(await p.run(`data.jobs[0].options.previous`), night); }
    }
    // From the large view. Its menu lies over the words, also on a turned phone, where they stand right below it.
    for (const [w, h] of [[844, 390], [390, 844]]) {
      await p.phone(w, h); await p.run(`studio.make(false);document.querySelector('#canvasLarge').click()`); await p.until(`document.querySelector('#imagePreview').open`); await touched(); await p.click('#imagePreviewMenu summary'); await sleep(150); if (w === 390) await tidy('more in the large view'); await look('large-' + w);
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#imagePreviewMenu>:not(summary) :is(button,a)')].filter(b=>b.checkVisibility()).filter(b=>{const r=b.getBoundingClientRect();return !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}).map(b=>b.id)`), [], 'nothing lies on the menu at ' + w);
      await tap('#previewDiagnose'); await p.until(open); await p.key('Escape', 27); await p.until(`!${open}`);
    }
    // Whoever closed the conversation gets to the answer with one press, and no keyboard comes up over it.
    await model({answer: said + block('版本 3'), pace: 0, delay: 1}); await diagnosis(tap); await tap('#diagnoseGo'); await p.until(`!${open}`); await tap('#talkClose'); await p.until(`${text('#toastText')}==='診斷好了。'&&${shown('#undoArchive')}`, 'it is told'); await tap('#undoArchive'); await p.until(`!document.querySelector('#talk').hidden&&!!${turn('.next-step')}`); assert.notEqual(await p.run('document.activeElement.id'), 'talkText'); await tap('#talkClose'); await model({delay: 0});
    await p.run(`noctqBatchView.openVersions(data.jobs[0].id,null)`); await p.until(shown('.batch-dialog[open] [data-batch-focus=diagnose]')); await sleep(200); await tidy('the group on the phone'); await look('group-390'); await phones('the group with its diagnosis');
  },
};
