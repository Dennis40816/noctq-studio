// The dialog of a style on five screens: a draft with missing fields, and a training with pictures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from './driver.mjs';

// A draft with missing fields and a training with pictures need room even on a short phone.
export async function leftStyle({p, training, shown, text, shut}) {
  const screens = [[412, 836], [360, 640], [390, 844, '130%'], [844, 390], [1366, 768]];
  const problems = [], sizes = {}, shots = process.env.NOCTQ_PAGE_SHOTS;
  const check = (ok, why) => { if (!ok) problems.push(why); };
  const shot = async name => { if (shots) await p.shot(path.join(shots, name + '.png')); };
  const size = async (w, h, letters = '') => {
    if (w < 1000) await p.phone(w, h);
    else { await p.touch(false); await p.size(w, h); }
    await p.run(`document.documentElement.style.setProperty('text-size-adjust','${letters}')`);
    await sleep(150);
  };
  await size(412, 836);
  const open = async () => {
    if (!await p.run(`document.querySelector('#artMenu').open`)) await p.click('#artMenu summary');
    await p.click('#styleOpen');
    await p.until(shown('#styleDialog'));
  };
  await open();
  await p.type('#recipeSource', '水彩，[天氣]的[時間]');
  await p.click('#styleClose');
  await p.until(`!${shown('#styleDialog')}`);
  for (const [w, h, letters] of screens) {
    await size(w, h, letters);
    await open();
    await p.until(`/帶回來了/.test(${text('#recipeNote')})`, 'the draft is back');
    await sleep(200);
    const [room, gap] = await p.run(`[document.querySelector('#styleDialog .style-editor').clientHeight,
      document.querySelector('#recipeApply').getBoundingClientRect().left - document.querySelector('#recipeSave').getBoundingClientRect().right]`);
    sizes[w] = {room, gap};
    check(room >= Math.min(h / 2, 350), `Only ${room}px for the fields at ${w}`);
    check(gap >= 16, `The main actions are too close at ${w}`);
    check(await p.run(`document.querySelector('#recipeSource').value==='水彩，[天氣]的[時間]' && ${shown('#recipeNext')}`), 'The draft or its empty fields are missing');
    await shot('style-' + w);
    await p.click('#styleClose');
    await p.until(`!${shown('#styleDialog')}`);
    await sleep(200);
    check(!await p.run(shown('#toast')), `A draft message covers the page at ${w}`);
    if (!await p.run(`document.querySelector('#artMenu').open`)) await p.click('#artMenu summary');
    await sleep(200);
    check(await p.run(shown('#artDraft')), `The style list does not mention the draft at ${w}`);
    await shot('style-list-' + w);
  }
  if (await p.run(`document.querySelector('#artMenu').open`)) await p.key('Escape', 27);
  await size(412, 836);
  await training('base.png', 'photo.png', 'small.png');
  await p.until(shown('.train-shot'));
  check(await p.run("!!document.querySelector('#trainPick[title][aria-label]')"), 'The folder control needs a name');
  for (const [w, h, letters] of screens) {
    await size(w, h, letters);
    await p.run(`document.querySelector('#trainPictures .train-work').scrollTop=0`);
    await sleep(150);
    const {visible, height, tools, signs} = await p.run(`(()=>{
      const box=q=>document.querySelector(q).getBoundingClientRect(),area=box('#trainPictures .train-work'),shot=box('.train-shot');
      const row=selectors=>selectors.map(q=>{const r=box(q);return [r.left,r.top,r.right,r.height]});
      const tools=row(['#trainPick','#trainPc','#trainAll>summary']),signs=row(['.train-card .train-full','.train-menu summary','.train-card>.icon']);
      return {visible:Math.round(Math.min(area.bottom,shot.bottom)-Math.max(area.top,shot.top)),height:Math.round(shot.height),tools,signs};
    })()`);
    Object.assign(sizes[w], {visible, height, tools, signs});
    check(visible === height, `Only ${visible}px of the first ${height}px photo at ${w}`);
    const fits = row => row.every(([x, y, right, height], i) => Math.abs(y - row[0][1]) < 1 && right <= w &&
      (!i || x - row[i-1][2] >= 8) && (w > 1000 || height >= 44 && right - x >= 44));
    check(fits(tools), `Training tools at ${w}: ${JSON.stringify(tools)}`);
    if (w < 1000) check(fits(signs), `Photo controls at ${w}: ${JSON.stringify(signs)}`);
    // Beside the pictures the column of the settings scrolls by itself. Its bar keeps the usual distance from what can be pressed.
    if (w > 1000) {
      const [measured, near] = await p.run(`(()=>{const found=[...document.querySelectorAll('#trainDialog .train-side')].flatMap(column=>{
        const edge=column.getBoundingClientRect().left+column.clientLeft+column.clientWidth;
        return [...column.querySelectorAll('select,input,textarea,button,summary')].filter(c=>c.offsetWidth).map(c=>[c.id||c.textContent.trim().slice(0,8),Math.round(edge-c.getBoundingClientRect().right)])});
        return [found.length,found.filter(x=>x[1]<8)]})()`);
      check(measured > 3 && !near.length, `Beside the scroll bar at ${w}: ${measured} measured, ${JSON.stringify(near)}`);
    }
    await shot('training-' + w);
  }
  await shut();
  if (shots) fs.writeFileSync(path.join(shots, 'style-sizes.json'), JSON.stringify(sizes, null, 2));
  assert.deepEqual(problems, []);
}
