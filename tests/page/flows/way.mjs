// {"settings": {"ollama": true}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {OVERLAPS, SMALL} from '../phones.mjs';
import {comfy, ollama, HOME, control, shown, text, finished, p, tidy, weights} from '../kit.mjs';

export default {
  // The same page on a phone.
  // The steps of a task and the model of each one: the line in the settings, what it opens, the list of a picture, and the table in the settings.
  async way() {
    // The words of the line, also while the settings are shut.
    const line = `[...document.querySelectorAll('#wayBox :is(.w,.u)')].map(e=>e.textContent.trim()).filter(Boolean).join(' ')`, plan = `document.querySelector('#wayPlan').innerText.replace(/\\s+/g,' ').trim()`, list = `[...document.querySelectorAll('#infoWayList li')].map(x=>x.querySelector('b').textContent+':'+x.classList[0]).join()`;
    const sizes = [[390, 844], [360, 740], [1366, 860]], size = async ([w, h]) => { if (w < 821) await p.phone(w, h); else { await p.touch(false); await p.size(w, h); } await sleep(250); };
    const see = async name => { // Every size of it: nothing lies on anything else, nothing is cut off, and a finger finds it.
      for (const [w, h] of sizes) {
        await size([w, h]); await p.run(`{const x=document.querySelector('#infoWay');if(x.checkVisibility())x.scrollIntoView();}`); await tidy(`${name} at ${w}`);
        assert.deepEqual(await p.run(OVERLAPS), [], `${name} at ${w}`); if (w < 821) assert.deepEqual(await p.run(SMALL), [], `${name} at ${w}`);
        assert.deepEqual(await p.run(`[...document.querySelectorAll('.way-line,.way-line *,.way-list *,.way-uses *,.way-head *,.way-instead *')].filter(e=>e.checkVisibility()&&!e.closest('svg,.visually-hidden,.m')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.className+' '+e.textContent.slice(0,20))`), [], `no text is cut off: ${name} at ${w}`);
        if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `way-${name.replaceAll(' ', '-')}-${w}x${h}.png`));
      }
      await weights(name);
    };
    const settings = async () => { if (!await p.run(shown('#setBox'))) await p.click('#setOpen'); await p.until(shown('.way-line')); }; // The line is the last one in there.
    const writer = id => p.run(`{const x=document.querySelector('#helper');x.value='${id}';x.dispatchEvent(new Event('change'));}`);
    const high = `[...document.querySelectorAll('.way-line,#wayBox')].map(e=>Math.round(e.getBoundingClientRect().height)).join()`, said = `[...document.querySelectorAll('.way-line .w>b')].filter(b=>b.checkVisibility()).map(b=>b.textContent).join()`;
    // Everything that this place shows to an eye while the test goes on, once each.
    const names = place => p.run(`{const all=window.names=new Set(),look=()=>{const e=document.querySelector(${JSON.stringify(place)});if(e?.checkVisibility({visibilityProperty:true}))all.add(e.textContent);if(window.names===all)requestAnimationFrame(look);};look();}`);
    // Nothing was typed and nothing is on the card: the time and the load stand there already.
    await p.until(`/補寫.*畫圖.*核對 約 \\d+ 秒 先載入/.test(${line})`, 'the line before a word is typed');
    assert.equal(await p.run(text('#sizenote')), '1920 × 1080', 'the size has no time any more');
    // A large writer needs the card for itself. The line changes at once, and names the model and both loads.
    await p.run(`HELPERS.ollama='去審查 Qwen3.6-35B'`); await p.type('#prompt', '黃昏的舊月台，穿紅洋裝的女子提著棕色皮箱'); await writer('ollama');
    await p.until(`/28 秒 補寫 Qwen3.6-35B 12 秒 畫圖.*核對.*換 2 次模型/.test(${line})`, 'the line with a large writer');
    assert.match(await p.run(text('#shortTextNote')), /^由 去審查 Qwen3\.6-35B 寫，約多 \d+ 秒$/, 'this page of the settings covers the line, so it says it too');
    await settings(); await see('the line'); assert.equal(await p.run(`document.querySelector('.way-line').dataset.tight`), '', 'a computer has room for every word'); await size(sizes[0]); assert.equal(await p.run(high), '44,44', 'a finger finds it');
    assert.equal(await p.run(shown('.way-line .go svg')), true, 'an arrow says that there is more');
    // Four pictures: the count stands beside the word, and on a small phone the words of the steps are still there.
    const many = n => p.run(`{quantity.value=${n};quantity.dispatchEvent(new Event('input',{bubbles:true}));quantity.dispatchEvent(new Event('change',{bubbles:true}));}`);
    await many(4); await p.until(`/畫圖 ×4/.test(${line})`, 'four of them'); await size(sizes[1]); assert.match(await p.run(said), /^補寫.*,畫圖/); await see('four pictures'); await many(1); await p.until(`!/×4/.test(${line})`); await size(sizes[0]);
    // It is seen as soon as the settings are open, above the button that starts.
    assert.equal(await p.run(`document.querySelector('#wayBox').getBoundingClientRect().bottom<=document.querySelector('#setGo').getBoundingClientRect().top+1`), true);
    // A press shows the list, and what one could choose instead.
    await p.click('#wayBox button'); await p.until(`document.querySelector('#wayDialog').open`);
    assert.match(await p.run(plan), /約 .+畫好 換 2 次模型，共 40 秒/); assert.match(await p.run(plan), /載入 去審查 Qwen3\.6-35B.*補寫 去審查 Qwen3\.6-35B.*載入 生圖模型.*畫圖 生圖模型.*收尾.*核對/); assert.match(await p.run(plan), /改用內建模型寫 約 \d+ 秒 改用/); assert.match(await p.run(plan), /1920 × 1080/, 'the size is here on a phone');
    await see('the plan');
    await p.phone(844, 390); await sleep(250); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'way-the-plan-844x390.png'));
    assert.equal(await p.run(`document.querySelector('#wayPlan .way-do').getBoundingClientRect().bottom<=document.querySelector('#wayDialog').getBoundingClientRect().bottom`), true, 'on a turned phone too nobody has to look for the other choice'); await size(sizes[2]);
    await p.click('#wayPlan .way-do'); await p.until(`/^約 .+畫好 (先載入模型|不用換)/.test(${plan})&&!document.querySelector('#wayPlan .way-instead')`, 'the other choice'); assert.equal(await p.run('helper.value'), 'builtin');
    // From there to the table of all tasks. It follows what is chosen.
    await p.click('#wayPlan .way-more'); const row = key => `document.querySelector('#wayUses [data-key=${key}]')`;
    await p.until(`!document.querySelector('#wayDialog').open&&document.querySelectorAll('#wayUses details').length===12`, 'the table'); // Without a pose model that row is not there.
    assert.match(await p.run(`${row('write')}.innerText`), /補寫細節\s+官方 8B（內建）/); assert.match(await p.run(`${row('train')}.innerText`), /用整張卡/);
    await writer('ollama'); await p.until(`/去審查 Qwen3.6-35B/.test(${row('write')}.innerText)&&/要離開\\s*約 40 秒/.test(${row('write')}.innerText)`, 'the table follows the choice');
    await size(sizes[0]); assert.match(await p.run(`${row('write')}.innerText`), /要換模型\s*約 40 秒/, 'on a phone no heading says who has to leave'); assert.match(await p.run(`${row('look')}.innerText`), /多載入\s*約 \d+ 秒/, 'the image model is forgotten during the check, as long as KEEPS_LAST is off'); await size(sizes[2]);
    await p.run(`${row('write')}.open=true`); assert.match(await p.run(`${row('write')}.innerText.replace(/\\s+/g,' ')`), /28 秒 補寫.*12 秒 畫圖.*改用內建模型/);
    await see('the table'); await p.run(`${row('test')}.scrollIntoView({block:'center'});${row('test')}.open=true`); await see('the end of the table');
    await p.run(`{const x=document.querySelector('#modelWriter');x.value='ollama';x.dispatchEvent(new Event('change'));}`); await p.until(`/${'(換|輪流)'}/.test(${row('tell')}.innerText+${row('test')}.innerText)`, 'the training too');
    await p.key('Escape', 27); await p.until(`!document.querySelector('#settingsDialog').open`); await size(sizes[2]);
    // Opened again after another choice, it never shows the one before.
    const table = async () => { await p.click('#wayBox button'); await p.until(`document.querySelector('#wayDialog').open`); await p.click('#wayPlan .way-more'); await p.until(`${row('write')}?.checkVisibility()`); }, leave = async () => { await p.key('Escape', 27); await p.until(`!document.querySelector('#settingsDialog').open`); };
    await writer('builtin'); await p.until(`!/Qwen/.test(${line})`); await names('#wayUses [data-key=write] .u'); await table(); await p.until(`names.size>0`); await sleep(400); assert.deepEqual(await p.run('[...names]'), ['官方 8B（內建）']); await leave();
    await writer('ollama'); await p.until(`/換 2 次/.test(${line})`);
    // While it is drawn: the step of the moment moves, the others wait.
    await control({steps_delay: .9}); await control({delay: 2.5, answer: '黃昏的舊月台，穿紅洋裝的女子提著棕色皮箱，站在月台邊。夕陽從左側照來，主要顏色是紅與棕。'}, ollama); await p.click('#submit');
    // Nothing is typed any more. A line about yet another picture would look like a second clock for this one, so its room stays empty until there is a word.
    await p.until(`data.active&&${line}===''`, 'no line about the next one'); const space = `Math.round(document.querySelector('#wayBox').getBoundingClientRect().height)`; await size(sizes[0]); await p.click('#setOpen'); const kept = await p.run(space); assert.equal(kept, 44); await size(sizes[2]);
    await p.type('#prompt', '河邊的風車'); await p.until(`/等顯卡 .*輪到起算/.test(${line})`, 'the next one waits for it, and its time counts from its turn');
    await size(sizes[0]); await settings(); assert.equal(await p.run(space), kept, 'its room was kept'); await size(sizes[1]); assert.match(await p.run(said), /補寫.*畫圖/, 'a small phone still says which steps there are'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'way-the-next-one-waits-360x740.png')); await size(sizes[2]);
    await p.run(`studio.show(data.jobs.find(j=>j.id===data.active))`); await p.run(`document.querySelector('#canvasInfo').click()`); await p.until(shown('#infoWayList li')); assert.equal(await p.run(`document.querySelector('#infoWay').open`), true, 'open while it runs');
    // Nobody touches anything, and no row moves: neither when the steps are counted nor when the picture is there.
    await p.run(`{window.tops=new Set();const e=q=>document.querySelector(q);window.watch=setInterval(()=>{if(innerWidth!==1366||!e('#infoWayList li')?.checkVisibility())return;const body=e('#infoFacts').parentElement,from=body.getBoundingClientRect().top-body.scrollTop;tops.add([...document.querySelectorAll('#infoWayList li')].map(x=>Math.round(x.getBoundingClientRect().top-from)).join());},50);}`);
    assert.equal(await p.run(`getComputedStyle(document.querySelector('#infoWayList .load .b i'),'::after').transform`), 'none', 'the pattern of a load is uncovered and not squeezed');
    assert.equal(await p.run(`taskSteps.remains(taskSteps.of(data.jobs.find(j=>j.id===data.active)))>20`), true, 'the drawing has its time from the beginning');
    await p.until(`/^載入:done,補寫:done,載入:done,畫圖:now,收尾:next,核對:next$/.test(${list})`, 'the steps of the running picture');
    const count = `document.querySelector('#infoWayList .now small').textContent`; await p.until(`/^[1-9]\\d* \\/ 25 步 · \\d+%$/.test(${count})`, 'the steps of the sampler');
    assert.deepEqual(await p.run(`(()=>{const rows=taskSteps.of(data.jobs[0]),now=taskSteps.present(rows);return [now.words,now.state,taskSteps.remains(rows)>0]})()`), ['畫圖', 'now', true], 'what another part of the page asks');
    await see('it is drawn'); await size(sizes[2]); await control({steps_delay: .02});
    await p.until(finished(1)); await p.until(`/核對:done$/.test(${list})`, 'the check is over too');
    assert.equal((await p.run(`(clearInterval(watch),[...tops])`)).length, 1, 'no row has moved: ' + await p.run(`[...tops].join(' | ')`)); assert.equal(await p.run(`document.querySelectorAll('#infoWayList [aria-current]').length`), 0, 'no step is the current one any more');
    assert.match(await p.run(text('#infoWaySum')), /^用了 .+，換 2 次模型/); assert.equal(await p.run(list), '載入:done,補寫:done,載入:done,畫圖:done,收尾:done,核對:done');
    assert.equal(await p.run(`document.querySelector('#infoWayList .load small').textContent`), 'helper:test', 'the name that it had then'); await see('it is there'); await size(sizes[2]);
    assert.doesNotMatch(await p.run(text('#infoTimings')), /秒|沿用/, 'the times are not said twice');
    // Closed it is one line, which says how long it took.
    await p.click('#infoWay summary'); assert.equal(await p.run(`document.querySelector('#infoWay').open`), false); await see('one line about it'); await size(sizes[2]); await p.click('#infoClose');
    // The large model writes for the next one in the line too. The line says so before that one is sent, and the list of the first one says for how many.
    const next = () => p.run(`studio.goFor('new')`); await next(); await control({delay: 5}, ollama); await p.click('#submit'); await p.until(`data.active&&prompt.value===''`); const both = await p.run('data.active');
    await p.type('#prompt', '山上的小屋'); await p.until(`/等顯卡 .*補寫 一起寫 .*畫圖/.test(${line})`, 'its words come with the others'); await p.click('#submit'); await p.until(finished(3)); await control({delay: 0}, ollama);
    await p.run(`studio.show(data.jobs.find(j=>j.id==='${both}'))`); await p.run(`document.querySelector('#canvasInfo').click()`); await p.until(shown('#infoWay')); await p.click('#infoWay summary'); await p.until(shown('#infoWayList li'));
    assert.match(await p.run(`document.querySelector('#infoWayList').innerText.replace(/\\s+/g,' ')`), /補寫 2 份 .*連排隊中的 1 件一起寫/); assert.equal(await p.run(`taskSteps.of(data.jobs[0]).some(r=>r.key==='load')`), false, 'nothing was loaded for the second one');
    await see('it wrote for the next one'); await size(sizes[2]); await p.click('#infoWay summary'); await p.click('#infoClose'); await next(); await p.type('#prompt', '河邊的風車');
    // Somebody works in the page of ComfyUI. Nobody touches ours, and after a while it says that it does not know any more what is there.
    await writer('builtin'); await p.until(`/寫好了.*不用換/.test(${line})`, 'the words are written ahead, and the models are there');
    const last = Object.values(await (await fetch(`http://127.0.0.1:${comfy}/history?max_items=1`)).json())[0].prompt[2]; await fetch(`http://127.0.0.1:${comfy}/prompt`, {method: 'POST', body: JSON.stringify({prompt: last})});
    await p.until(`/可能先載入/.test(${line})`, 'the page asks by itself', 40000);
    // It writes ahead once more, so it knows again. The mark of what is on the card goes when it has left.
    await p.type('#prompt', '，清晨有霧'); await p.until(`/寫好了.*不用換/.test(${line})`, 'our own work was the last'); await table(); await p.until(`!!document.querySelector('.way-seats .on')`, 'the picture models are there'); await p.run(`fetch('/api/gpu-release',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:'{}'})`); await p.until(`document.querySelector('.way-seats')&&!document.querySelector('.way-seats .on')`, 'and now they are not', 15000); await leave();
    // Stopped: the step where it ended, and what was not reached.
    await control({steps_delay: .4}); await p.click('#canvasEdit').catch(() => {}); await p.type('#prompt', '一座橋'); await p.click('#submit'); await p.until(`data.jobs[0].step>1`); await p.click('#emergencyStop'); await p.until(`data.jobs[0].status==='failed'&&!data.active`, 'it is stopped');
    await p.run(`studio.show(data.jobs[0])`); await p.run(`document.querySelector('#canvasInfo').click()`); await p.until(shown('#infoWayList li')); assert.match(await p.run(list), /(畫圖|改圖):halt,收尾:none(,核對:none)?$/); await see('it was stopped'); await size(sizes[2]);
    // A picture from before this was kept has the sums of its stages, and says nothing about loads.
    const old = await p.run(`(()=>{const rows=taskSteps.of({id:'x',options:{},result:{timing:{wait:0,write:41.2,prepare:9.4,sample:12,decode:1,save:.5,total:64}}});return [rows.map(r=>r.key).join(),taskSteps.used(rows)]})()`); assert.deepEqual(old, ['write,load,draw,end', '用了 1 分 4 秒']);
    // A page that was just opened does not know the models of a training yet. It says nothing about them until it does. The large model was chosen for them above.
    await p.go(HOME); await p.until('lastBoardRead>0'); await names('#wayUses [data-key=tell] .u'); await p.run(`openSettings('modelBox')`); await p.until('names.size>0', 'the row of the training', 20000); await sleep(1500); assert.deepEqual(await p.run('[...names]'), [await p.run('HELPERS.ollama')]);
  },
};
