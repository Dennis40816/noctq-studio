import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {control, shown, text, finished, p, isle, tidy, send, make} from '../kit.mjs';

export default {
  // A picture that misses something is drawn once more. Both stay, and the page leads from one to the other.
  async redraw() {
    const answer = (...points) => JSON.stringify({points: points.map(([want, seen, verdict]) => ({want, seen, verdict}))});
    const without = answer(['風箏', '只有一條線', 'no']), complete = answer(['風箏', '在天空中央', 'yes']);
    await control({seen: [without, complete], steps_delay: .15}); // Slow enough for the page to see it at work.
    await make('小孩放風箏');
    await p.until(`data.jobs.length===2&&!!data.redrawing`, 'it starts by itself');
    await control({steps_delay: .01});
    await p.until(finished(2), 'the second picture is ready');
    await p.until(`studio.current()===data.jobs[0].id`, 'the page moves on to the new one');
    await p.until(`${isle.says}==='畫好了'`); await isle.open(); assert.match(await p.run(text('#isleSub')), /上一張沒有照做「風箏」，所以補畫了這張/);
    await tidy('drawn again, on the page of the island'); await isle.press('first'); await p.until(`studio.current()===data.jobs[1].id&&!${shown('#isleSheet')}`, 'the one before is a press away');
    await p.run(`studio.show(data.jobs[0])`); await p.until(`studio.current()===data.jobs[0].id`);
    await tidy('drawn again');
    await p.until(`data.jobs[0].result?.followed?.level==='ok'&&!data.looking`, 'the second one is compared as well');
    assert.equal(await p.run(shown('#canvasRedraw')), false);
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoNotes')), /這張是補畫的。第一張沒有照做：風箏。/);
    assert.match(await p.run(text('#infoPrompt')), /畫面中必須清楚看到：風箏。$/);
    assert.equal(await p.run(text('#infoRedraw')), '看第一張');
    await tidy('info of the second');
    await p.click('#infoRedraw');
    await p.until(`studio.current()===data.jobs[1].id&&${text('#infoRedraw')}==='看補畫的那張'`, 'the first one leads back');
    assert.equal(await p.run(shown('#canvasRedraw')), false, 'one repeat is enough');
    await p.key('Escape', 27);
    // The user sends something else while the page repeats a picture that nobody asked for.
    await control({seen: [without, complete], steps_delay: .15});
    await send('小孩放風箏');
    await p.until(`!!data.redrawing&&data.jobs.length===4&&/補畫中/.test(${text('#runtimeState')})`, 'the page says that it repeats', 40000);
    await tidy('repeating');
    await isle.open(); assert.match(await p.run(text('#isleSub')), /^自動重畫/); assert.equal(await p.run(`document.querySelector('#isleWay [aria-current]')?.checkVisibility()`), true);
    await p.click('#isleFoot [data-act=show]'); await p.until(`!!data.active&&studio.current()===data.active`, 'the island leads to the picture that is drawn');
    await p.click('#home');
    await control({steps_delay: .01});
    await make('a green teapot');
    assert.equal(await p.run(`data.jobs.length===4&&data.jobs[0].prompt.startsWith('a green teapot')&&!data.jobs.some(j=>j.status!=='done')`), true, 'the repeat made way and left nothing');
    // By hand, when it is turned off.
    await p.click('#settingsOpen');
    await p.until(`document.querySelector('#settingsDialog').open`);
    await p.click('#redrawCheck');
    await tidy('settings');
    await p.key('Escape', 27);
    await control({seen: [without]});
    await make('小孩放風箏');
    await p.until(shown('#canvasRedraw'), 'the button is beside the warning');
    await sleep(500);
    assert.equal(await p.run(`data.active`), null, 'nothing starts by itself');
    await tidy('by hand');
    assert.equal(await p.run(text('#canvasRedraw')), '現在補'); for (const [w, h] of [[390, 844], [360, 640], [1366, 768]]) { await p.size(w, h); await sleep(150); await tidy('one line for the result, ' + w); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `result-${w}.png`)); }
    await p.click('#canvasRedraw');
    await p.until(`data.jobs.length===6&&${finished(6)}&&studio.current()===data.jobs[0].id`, 'the second one is on the canvas');
    assert.deepEqual(await p.run(`data.jobs[0].options.missed`), ['風箏']);
    // Up to three times by itself. Only a better one comes to the front, and the line offers the others.
    await p.until('!data.looking'); await p.run(`redrawCheck.checked=true;redrawCheck.dispatchEvent(new Event('change'))`); await p.pick('#redrawTimes', '2'); await control({seen: [without], steps_delay: .1}); await make('小孩放風箏');
    const said = `[${shown('#repairSays')}&&${text('#repairSays')},${shown('#canvasRedraw')}&&${text('#canvasRedraw')}]`;
    await p.until(`!!data.redrawing&&JSON.stringify(${said})==='["正在再畫一張","不用了"]'`, 'the line says what goes on'); await tidy('drawn once more'); const first = await p.run('studio.current()');
    await p.until(`JSON.stringify(${said})==='["正在再畫一張，第 2 次","不用了"]'`, 'the second time', 40000); await p.click('#canvasRedraw'); await control({steps_delay: .01}); await p.until('!data.active&&!data.looking&&data.jobs.length===8', 'it ends, and leaves nothing');
    assert.deepEqual(await p.run(`[studio.current(),${said},families(data.jobs).find(f=>f.id===familyOf(data.jobs[0])).shown.id,data.jobs[0].result.behind]`), [first, [false, '看第二張'], first, true], 'the first one stays in front');
    await p.click('#canvasRedraw'); await p.until(`studio.current()!=='${first}'`, 'the second one is a press away');
    // A broken one is drawn once more at once.
    await p.run(`{const x=document.querySelector('#mendCheck');x.checked=true;x.onchange();}`); await control({mode: 'black once', seen: [complete]}); await send('小孩放風箏'); await p.until(`data.jobs.length===10&&${finished(10)}&&studio.current()===data.jobs[0].id&&!data.looking`, 'the good one is on the canvas'); assert.deepEqual(await p.run(`[data.jobs[0].options.round,${shown('#said')}]`), [0, false]);
    // What is missing in a picture that was changed since is added to the newest one.
    await control({seen: [without]}); await p.run(`redrawCheck.checked=false;redrawCheck.dispatchEvent(new Event('change'))`); await make('小孩放風箏'); await p.until(shown('#canvasRedraw')); const old = await p.run('data.jobs[0].id');
    await control({seen: [complete]}); await p.click('#canvasEdit'); await make('大衣改成紅色'); await p.until('!data.looking'); await p.run(`studio.show(data.jobs.find(j=>j.id==='${old}'))`); await p.click('#canvasRedraw'); await sleep(400); assert.deepEqual(await p.run('[prompt.value,data.jobs.findIndex(j=>j.id===previous?.id),studio.making()]'), ['補上風箏', 0, true]);
  },
};
