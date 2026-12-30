// {"settings": {"vision_model": "hf.co/owner/Qwen3.6-35B-A3B-Uncensored-More:Q4_K_M"}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {shown, text, p, group, tidy, phones, make} from '../kit.mjs';

export default {
  async phone() {
    await p.size(390, 844);
    await tidy('phone start');
    await p.touch(true);
    assert.deepEqual(await p.run(`[...document.querySelectorAll('input:not([type=checkbox],[type=radio],[type=range],[type=file]),select,textarea')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<16).map(e=>e.id)`), [], 'a phone enlarges the page for smaller letters');
    await tidy('phone with large letters');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'phone-letters.png'));
    for (const width of [360, 390]) {
      await p.size(width, 844);
      if (!await p.run(shown('#addImage'))) await p.click('#newPicture');
      const row = await p.run(`['#setOpen','#addImage','#submit'].map(x=>document.querySelector(x)).map(e=>e.checkVisibility()&&(r=>(r.top+r.bottom)/2)(e.getBoundingClientRect()))`); assert.ok(row.every(y => y) && [row[1] - row[0], row[2] - row[1]].every(far => far > 40 && far < 64), `the line, the picture and the start stand below each other at ${width}: ${row}`);
      await p.click('#settingsOpen'); await tidy('phone list of settings at ' + width); await group('modelBox'); await p.until(shown('#helper'));
      // The note names the model that really looks at the pictures: a large one leaves that to the built-in one.
      for (const [value, said] of [['ollama', /看圖核對仍用內建模型/], ['builtin', /看圖核對都用它/]]) { await p.pick('#helper', value); assert.equal(await p.run(`withFollow({}).follow`), 'builtin'); assert.match(await p.run(`document.querySelector('#helperNote').ariaLabel`), said); }
      await tidy('phone settings at ' + width); await p.run(`document.querySelector('#settingsDialog').close()`);
    }
    // What starts along with the workbench has a switch here, when the settings file names something.
    await p.run(`{const real=window.fetch;window.sides=[];window.fetch=(a,o)=>{if(a!=='/api/start-with')return real(a,o);if(o?.body)sides.push(JSON.parse(o.body).on);return Promise.resolve(Response.json({there:true,on:sides.at(-1)??true,test:true}));};}`);
    await p.click('#settingsOpen'); await group('phoneBox'); await p.until(shown('#alongOn'), 'the switch is there'); await tidy('the switch for what starts along'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'phone-along.png'));
    await p.click('#alongOn'); await p.until(`/不會一起打開/.test(${text('#alongState')})`); assert.deepEqual(await p.run('[sides,document.querySelector("#alongOn").checked]'), [[false], false]); await p.run(`document.querySelector('#settingsDialog').close()`);
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await tidy('phone own style with large letters');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#styleDialog :is(button,select,input,textarea)')].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().right>document.querySelector('#styleDialog').getBoundingClientRect().right).map(e=>e.id||e.textContent)`), [], 'nothing is cut off on the right');
    await p.click('#styleClose');
    await p.touch(false);
    await make('a small wooden boat');
    await tidy('phone result');
    await p.click('#deeds summary'); await p.click('#canvasInfo'); await sleep(300); await tidy('phone info');
    assert.equal(await p.run(`document.querySelector('#info').getBoundingClientRect().left>=0`), true, 'the panel is inside the screen');
    await p.click('#infoClose');
    await p.click('#historyToggle');
    await p.run(`document.querySelector('#trash-count').hidden=false;document.querySelector('#trash-count').textContent='1230'`);
    assert.equal(await p.run(`Math.abs(document.querySelector('#historyClose').getBoundingClientRect().top-document.querySelector('#trash').getBoundingClientRect().top)<6`), true, 'a long count leaves the close button in its row');
    await tidy('phone library'); await p.click('#historyClose');
    assert.equal(await p.run(`document.querySelector('#desktop').classList.contains('looking')`), true, 'the picture is still there after its panel and the library'); await p.run(`studio.make(true)`);
    await p.click('#exampleMenu summary'); await tidy('phone more'); await p.key('Escape', 27);
    await p.click('#artMenu summary'); await tidy('phone art styles');
    await p.click('#styleOpen'); await tidy('phone styles'); await p.click('#styleClose');
    await p.click('#canvasEdit'); await p.until(shown('#modePicture'), 'the switch shows the picture that is changed'); await tidy('phone attached');
    await p.click('#regionPanel summary'); await p.click('#drawOpen');
    await p.until(`document.querySelector('#drawDialog').open`); await sleep(300); await tidy('phone selection');
    await p.click('#drawClose');
    await p.click('#deeds summary').catch(() => { }); await tidy('phone deeds'); await p.run(`document.querySelector('#deeds').open=false`);
    await make('make the boat red'); await tidy('phone edited');
    // The picture stays large enough to judge it, what one can do with it shares one row in the reach of a thumb, and the bar is on the screen. While one writes, so is the button to start.
    const centre = q => `[...document.querySelectorAll(${JSON.stringify(q)})].filter(e=>e.checkVisibility()).map(e=>(r=>[Math.round((r.top+r.bottom)/8),r.height,r.bottom])(e.getBoundingClientRect()))`;
    for (const [width, height, least] of [[412, 780, 231], [390, 844, 219], [360, 740, 202], [360, 640, 202]]) {
      await p.size(width, height); await sleep(200);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `phone-edited-${width}x${height}.png`));
      const [high, foot, tools, bar] = await p.run(`[document.querySelector('#canvasSurface').getBoundingClientRect().height,document.querySelector('#nextRow').getBoundingClientRect().top,${centre('#canvasToolbar .ghost')},${centre('#canvasEdit,#moreOpen')}]`);
      assert.ok(high >= least, `the picture has ${high} of ${height}`); assert.ok(tools.length >= 4 && new Set(tools.map(t => t[0])).size === 1, 'one row at ' + width); assert.ok(tools.every(t => t[1] >= 44 && t[2] <= foot), `the tools end above the bar at ${width}x${height}: ${tools} of ${foot}`);
      assert.ok(bar.length === 2 && bar.every(t => t[2] <= height), `the bar ends at ${bar} of ${height}`);
      await tidy(`phone edited at ${width}x${height}`);
      await p.click('#canvasEdit'); await sleep(200);
      const [attach, end] = await p.run(`[new Set(${centre('.attach-tools>:not([hidden])')}.map(t=>t[0])).size,document.querySelector('#submit').getBoundingClientRect().bottom]`);
      assert.ok(attach <= 1, 'one row at ' + width); assert.ok(end <= height, `the button ends at ${end} of ${height}`); assert.ok(await p.run(`(([a,b])=>b-a>40&&b-a<70)(['#setOpen','#submit'].map(q=>(r=>(r.top+r.bottom)/2)(document.querySelector(q).getBoundingClientRect())))`), 'the start is directly below the line at ' + width);
      await tidy(`phone writing at ${width}x${height}`); await p.click('#backToLook');
    }
    await p.size(390, 844);
    await p.click('#canvasCompare'); await p.until(`document.querySelector('#compareDialog').open`); await sleep(200); await tidy('phone compare'); await phones('compare');
  },
};
