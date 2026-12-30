import assert from 'node:assert/strict';
import path from 'node:path';
import {HOME, control, shown, text, finished, p, isle, tidy, phones, send} from '../kit.mjs';

export default {
  async batch() {
    await p.click('#setOpen');
    await tidy('how it is drawn');
    await p.click('#countMenu [data-count="4"]');
    assert.deepEqual(await p.run(`[${shown('#submit')},/4 張/.test(${text('#setOpen')})]`), [true, true], 'the line says what is chosen, and the button to start stays in sight');
    await p.type('#candidateCount', '3');
    await p.key('Enter', 13);
    assert.match(await p.run(text('#setOpen')), /3 張/, 'any other number can be typed');
    assert.equal(await p.run(`data.jobs.length`), 0, 'Enter in the menu sends nothing');
    await control({steps_delay: .02});
    await send('three little boats');
    await p.until(`/^\\d\\/3$/.test(${text('#isleOf')})&&${shown('#isleOf')}`, 'the batch is announced'); assert.equal(await p.run(shown('#candidateNote')), false, 'once is enough');
    await tidy('batch running');
    // Something else may join the line meanwhile. It is no candidate.
    assert.equal(await p.run(`fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({prompt:'a green teapot',preset:'draft'})}).then(r=>r.status)`), 202);
    await p.until(finished(4), 'three pictures and the other one');
    await p.until(shown('.batch-strip'));
    await tidy('batch done');
    await p.click('text=挑選');
    await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===3`);
    await tidy('batch sheet'); await phones('batch sheet');
    assert.equal(await p.run(`[...document.querySelectorAll('.batch-card img')].filter(i=>i.src.includes(data.jobs.find(j=>/teapot/.test(j.prompt)).id)).length`), 0, 'the other picture is not on the sheet');
    await p.click('.batch-card[aria-current] .star');
    await p.until(`/不含收藏/.test(document.querySelector('.batch-actions').textContent)`);
    await p.click('.batch-actions [data-batch-focus=all]');
    await tidy('batch with a favourite');
    await p.click('.batch-actions [data-batch-focus=trash]');
    await p.until(`document.querySelectorAll('.batch-card').length===1&&!archiving`, 'all but the favourite go');
    await p.click('#undoArchive');
    await p.until(`document.querySelectorAll('.batch-card').length===3&&!archiving`);
    await p.key('Escape', 27);
    await p.click('.batch-strip .icon');
    await p.until(`!${shown('.batch-strip')}`);
    await control({steps_delay: .15});
    await p.run(`document.querySelector('#candidateCount').value='4';document.querySelector('#candidateCount').dispatchEvent(new Event('input'))`);
    await send('four little boats');
    await p.until(`/4$/.test(${text('#isleOf')})`); await isle.open();
    await p.click('#isleFoot [data-act=rest]');
    await p.until(`!data.active&&!data.batch`, 'the rest is dropped'); await p.until(`${text('#isleBig')}==='畫好了'&&${shown('#isleFoot [data-act=show]')}`, 'the open page goes on to the picture'); await isle.shut();
    assert.equal(await p.run(`data.jobs.filter(j=>/four/.test(j.prompt)).length<4`), true);
    // Every new picture gets words of its own, as long as somebody wants that. An edit has one text for all.
    await control({steps_delay: .01, writer: 'Scene number <number>: a small boat lies on a calm lake, reeds stand in front, and soft light comes from the left side over grey water.'});
    const wordsOf = name => p.run(`new Set(data.jobs.filter(j=>j.options.typed===${JSON.stringify(name)}).map(j=>j.prompt)).size`), two = `quantity.value='2';quantity.oninput()`;
    await p.phone(390, 844); await p.run(two); await p.type('#prompt', 'five boats'); await p.click('#exampleMenu summary');
    assert.deepEqual(await p.run(`[document.querySelector('#varyRow').checkVisibility(),document.querySelector('#varyWords').checked]`), [true, true]); await p.run(`document.querySelector('#varyRow').scrollIntoView({block:'center'})`); await tidy('words for every picture, on a phone'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'vary-phone.png'));
    await p.key('Escape', 27); await p.touch(false); await p.size(1366, 768); await p.click('#setOpen'); await tidy('words for every picture'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'vary-desk.png')); await p.key('Escape', 27); assert.match(await p.run(text('#candidateState')), /每張補寫不同內容/);
    await p.click('#submit'); await p.until(`data.last_batch&&!data.active&&data.jobs.filter(j=>j.options.typed==='five boats'&&j.status==='done').length===2`); assert.equal(await wordsOf('five boats'), 2);
    await p.run(two); await p.type('#prompt', 'six boats'); await p.click('#setOpen'); // The whole batch has one time, and the line in the settings says the same. One text for both takes less than one for each.
    const whole = `(()=>{const sum=document.querySelector('#wayBox .sum .w')?.textContent;return !!sum&&document.querySelector('#candidateState').textContent.startsWith('整批'+sum+'。')&&preset.title.includes(sum)})()`;
    await p.until(whole, 'the time of a batch'); const each = await p.run('taskSteps.expected()');
    await p.click('#varyWords'); await p.key('Escape', 27); assert.match(await p.run(text('#candidateState')), /種子不同/); await p.until(`${whole}&&taskSteps.expected()<${each}`, 'one text less');
    await p.click('#submit'); await p.until(`!data.active&&data.jobs.filter(j=>j.options.typed==='six boats'&&j.status==='done').length===2`); assert.equal(await wordsOf('six boats'), 1, 'one text for both');
    const expected = await p.run(`(()=>{const pace=paceOf(plannedJob()),known=data.jobs.filter(j=>/^(five|six) boats/.test(j.options.typed||'')).map(j=>j.result.timing.words||'new').sort().join();return [known,pace.first>0];})()`); assert.deepEqual(expected, ['new,new,new,same', true], 'what is known of them');
    // The words of a job may have been written while it stood in line. Then it counts down from less.
    assert.equal(await p.run(`(()=>{const now=Date.now(),job=data.jobs.find(j=>j.options.typed==='five boats'),left=words=>{countdown=startedAt=null;samplingEstimate({...job,id:'in line',status:'running',stage:'檢查顯卡與工作佇列',step:0,total:0,words,created:new Date(now).toISOString()},now);return countdown.left;},pace=paceOf(job);const all=[left('ready'),left()];countdown=startedAt=null;return pace.draw.ready<pace.total&&all[0]===Math.max(pace.sample+pace.tail,pace.draw.ready)&&all[1]===pace.total;})()`), true, 'the time of a job whose words are ready'); // Never less than the drawing itself: here all of it takes tenths of a second.
    await p.go(HOME); await p.run(two); await p.type('#prompt', 'seven boats'); await p.click('#setOpen'); assert.equal(await p.run(`document.querySelector('#varyWords').checked`), false, 'the choice stays');
    await p.run(`document.querySelector('#writeDetails').click()`); assert.equal(await p.run(`document.querySelector('#varyRow').hidden`), true, 'nothing is written, so there is nothing to choose');
    // The second of four fails. Its reason is told at once, the others are drawn, and the words come back only at the end.
    await p.run(`quantity.value='4';quantity.oninput()`); await control({steps_delay: .1, trip: 2}); await send('eight little boats');
    await p.until(`data.batch?.failed===1`, 'one of them failed', 20000);
    assert.equal(await p.run('prompt.value'), ''); await isle.open(); await p.until(`/沒畫成：eight little boats.*顯存不足.*其餘的接著畫/.test(${text('#isleNeeds')})`, 'its reason, while the others are drawn'); assert.equal(await p.run(`!!data.active`), true); await tidy('one of a batch failed'); await isle.shut();
    await p.until(`!data.active&&!data.batch&&data.last_batch?.failed===1`, 'the others are drawn', 20000);
    assert.deepEqual(await p.run(`[studio.box('new').text,quantity.value]`), ['eight little boats', '4']); await p.until(`${isle.says}==='沒有畫完'`, 'the island tells the end'); await isle.open();
    assert.match(await p.run(text('#isleSub')), /畫好 3 張，共 4 張.*顯存不足/); assert.equal(await p.run(text('#isleFoot .main')), '帶回設定，準備剩下 1 張'); assert.equal(await p.run(text('#isleNeeds')), '', 'it is told once'); await tidy('the end of that batch'); await isle.press('seen');
    assert.deepEqual(await p.run(`data.jobs.filter(j=>/^eight/.test(j.prompt)).map(j=>j.status)`), ['done', 'done', 'failed', 'done']);
    // The same when the next one of the line begins at once. That one is no batch, so the news of this one stays.
    await control({trip: 1}); await send('nine little boats'); await p.until(`data.batch?.failed===1`, 'the first one failed', 20000); await p.type('#prompt', 'a blue teapot'); await p.run(`quantity.value='1';quantity.oninput()`); await p.click('#submit'); await p.until(`data.line.length===1&&prompt.value===''`, 'it waits');
    await p.until(`!data.active&&!data.batch&&data.jobs[0].status==='done'&&/teapot/.test(data.jobs[0].prompt)`, 'all are drawn', 30000);
    assert.deepEqual(await p.run(`[studio.box('new').text,quantity.value,data.last_batch?.failed]`), ['nine little boats', '1', 1], 'the words come back, and the settings that were changed meanwhile stay');
  },
};
