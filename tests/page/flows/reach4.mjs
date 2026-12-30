// {"jobs": 260}
import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {control, shown, p, LONG, walk, fingersOf, send, make, make2} from '../kit.mjs';

export default {
  // The screens that only come with work: an upright picture with its versions, a series, and one that did not come out.
  async reach4() {
    const {bad, tell, see, step} = walk(), whole = `(d=>d.scrollHeight-d.clientHeight-d.scrollTop<2)(desktop)`;
    await p.phone(390, 844); await sleep(200);
    await step('versions', async () => {
      await p.click('#setOpen'); await p.click('#shapeQuick [data-pick=more]'); await p.click('text=9:16'); await p.key('Escape', 27); await make('一座很高的塔'); for (const words of ['改成傍晚的光', '塔頂多一面旗子', LONG.slice(0, 200)]) await make2(words);
      for (const [w, h] of [[360, 640], [390, 600], [300, 560], [390, 844], [844, 390]]) {
        await p.phone(w, h); await sleep(250); await p.run(`desktop.scrollTop=0`); const goes = await p.run(`!(${whole})`), [x, y] = await fingersOf(p).box('#canvasFrame');
        for (let i = 0; i < 8 && goes && !await p.run(whole); i++) { const at = await p.run(`(r=>Math.max(70,Math.min(r.bottom,innerHeight)-30))(document.querySelector('#canvasFrame').getBoundingClientRect())`); await fingersOf(p).push([x, Math.max(y, at) > h - 150 ? Math.max(60, h - 180) : at], [x, 20]); }
        if (goes && !await p.run(whole)) tell(`versions ${w}x${h}: a finger on the picture does not bring the page to its end, ${await p.run('[desktop.scrollTop,desktop.scrollHeight-desktop.clientHeight]')}`);
        if (goes && await p.run(shown('#fan'))) tell(`versions ${w}x${h}: a push upwards opens the group instead of going on`);
        if (await p.run(shown('#fan'))) await p.key('Escape', 27);
      }
      await see('versions');
    });
    await p.phone(390, 844);
    await step('a series', async () => { await p.click('#newPicture'); await p.run(`quantity.value='8';quantity.oninput()`); await send('八座高塔'); await p.until(`!data.active&&!isBusy()&&document.querySelectorAll('#canvasSet .ready').length===4`, 'four of them', 90000); await p.click('#setMore'); await p.until(`document.querySelectorAll('#canvasSet .ready').length===8`, 'eight of them'); await sleep(300); await see('a series'); await p.phone(390, 844); await p.click('#canvasSet button:nth-child(3)'); await sleep(300); await see('one of a series'); });
    await p.phone(390, 844);
    await step('failures', async () => {
      await control({mode: 'oom'}); await p.click('#newPicture'); await send('不會成功的一張'); await p.until(`!data.active&&data.jobs[0].status==='failed'`); await sleep(300); await see('a new one that failed'); await p.phone(390, 844);
      await p.type('#prompt', ''); await p.click('#toWall'); await p.click('#reel .tile'); await p.click('#canvasEdit'); await send('也不會成功'); await p.until(`!data.active&&data.jobs[0].status==='failed'&&!!data.jobs[0].reference_url`); await sleep(300); await see('a change that failed'); await control({mode: 'ok'}); await p.phone(390, 844); await p.type('#prompt', '');
    });
    assert.deepEqual(bad, []);
  },
};
