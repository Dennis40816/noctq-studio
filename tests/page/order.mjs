// One order everywhere: what stands side by side runs from the first to the last, from left to right.
// To the right lies the later picture, for the key and for the sign, and the mark goes to the right too. A stroke to the right brings the earlier one, which stands at the left.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from './driver.mjs';

export async function order({p, HOME, folder, shown, fingersOf}) {
  const {four, tall, chain} = JSON.parse(fs.readFileSync(path.join(folder, 'groups.json'), 'utf8')), hand = fingersOf(p);
  const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `order-${name}.png`)); } };
  const at = async ([w, h, letters = '']) => { if (w > 900) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await p.run(`document.documentElement.style.setProperty('text-size-adjust','${letters}')`); await sleep(150); };
  const load = async id => { await p.run(`(async()=>{for(const d of document.querySelectorAll('dialog[open]'))d.close();await new Promise(ok=>setTimeout(ok,50));if(!data.jobs.some(j=>j.id==='${id}'))await wholeFamily('${[four, tall, chain].find(all => all.includes(id))[0]}');})()`); await p.until(`!document.querySelector('dialog[open]')&&data.jobs.some(j=>j.id==='${id}')`); };
  // The pictures of a row or a grid as the eye reads them, and where the marked one stands: [the IDs, the place in the order, how far from the left].
  const read = q => p.run(`(()=>{const all=[...document.querySelectorAll(${JSON.stringify(q)})].filter(e=>e.checkVisibility()).map(e=>{const r=e.getBoundingClientRect();return {id:e.dataset.job??e.dataset.id,on:e.matches('[aria-current]')||!!e.querySelector('[aria-current]'),x:Math.round(r.left),y:Math.round(r.top)};}).sort((a,b)=>Math.abs(a.y-b.y)>8?a.y-b.y:a.x-b.x),on=all.findIndex(x=>x.on);return [all.map(x=>x.id),on,all[on]?.x,all[on]?.y];})()`);
  // From the second picture on: the key, the sign, and both back again. The mark goes to the side of the arrow.
  const walk = async (row, now, where, next, back) => {
    let was = await read(row); assert.deepEqual(was.slice(0, 2), [four, 1], where + ': the first one stands at the left');
    for (const [press, to, name] of [[() => p.key('ArrowRight', 39), 2, 'the key to the right'], [() => p.click(next), 3, 'the sign to the right'], [() => p.key('ArrowLeft', 37), 2, 'the key to the left'], [() => p.click(back), 1, 'the sign to the left']]) {
      await press(); await p.until(`${now}==='${four[to]}'`, `${where}: ${name} brings picture ${to + 1}`); await sleep(80);
      const is = await read(row); assert.deepEqual(is.slice(0, 2), [four, to], `${where}: ${name}`);
      if (is[3] === was[3]) assert.equal(is[2] > was[2], to > was[1], `${where}: the mark goes along with ${name}, from ${was[2]} to ${is[2]}`); was = is;
    }
  };
  const large = 'imagePreview.open&&previewJob.id', turn = side => `#imagePreview .turn-side${side > 0 ? '.next' : ':not(.next)'}`;
  await at([1440, 900]); await p.go(HOME);

  // The page of one picture, and the large view that is opened from the row there.
  await load(four[1]); await p.run(`studio.show(data.jobs.find(j=>j.id==='${four[1]}'))`); await p.until(`studio.current()==='${four[1]}'&&${shown('#aboutMates')}`); await look('page-1440');
  await walk('#aboutMates [data-job]', 'studio.current()', 'the page', '.pic-turn.next', '.pic-turn:not(.next)');
  await p.click(`#aboutMates [data-job="${four[1]}"]`); await p.until(`${large}==='${four[1]}'`); await p.hover('#imagePreview .image-preview-frame'); await look('large-1440');
  await walk('#previewMates [data-job]', large, 'from the row on the page', turn(1), turn(-1));
  // From the wall, which begins with the newest, the sides are the same.
  await load(four[1]); await p.run(`openImagePreview(data.jobs.find(j=>j.id==='${four[1]}'),null,()=>data.jobs.filter(j=>!j.archived_at))`); await p.until(`${large}==='${four[1]}'`); await p.hover('#imagePreview .image-preview-frame');
  await walk('#previewMates [data-job]', large, 'from the wall', turn(1), turn(-1));
  // 這組圖: its pictures stand at the left of the large one.
  await load(four[1]); await p.run(`noctqBatchView.openVersions('${four[1]}',null)`); await p.until(`noctqBatchView.railed()&&${large}==='${four[1]}'`); await p.hover('#imagePreview .image-preview-frame'); await look('group-1440');
  await walk('.preview-rail .batch-card', large, 'the pictures of the group', turn(1), turn(-1));
  await p.key('End', 35); await p.until(`${large}==='${four[3]}'`, 'the end of the pictures'); await p.key('Home', 36); await p.until(`${large}==='${four[0]}'`, 'their beginning');
  // The steps stand one below the other, the newest on top. So down is the earlier one, and so is the key to the left.
  await load(tall[6]); await p.run(`noctqBatchView.openVersions('${tall[6]}',null)`); await p.until(`noctqBatchView.railed()&&${large}==='${tall[6]}'`);
  for (const [key, code, to] of [['ArrowDown', 40, 5], ['ArrowLeft', 37, 4], ['ArrowUp', 38, 5], ['ArrowRight', 39, 6], ['End', 35, 0], ['Home', 36, 6]]) { await p.key(key, code); await p.until(`${large}==='${tall[to]}'`, `${key} among the steps leads to ${to + 1}`); }

  // The pictures of one step: what was there before, and then from the first to the last. On a phone on its side the steps do not stand side by side either.
  for (const size of [[1440, 900], [412, 836], [360, 740, '130%'], [844, 390]]) {
    const where = 'the steps at ' + size.join(' '); await load(tall[4]); await at(size); await p.run(`noctqBatchView.openVersions('${tall[4]}',null)`); await p.until(`!!document.querySelector('.vpic[data-id="${tall[4]}"]')?.checkVisibility()`, where); await sleep(150);
    assert.deepEqual((await read('.vstrip .vpic')).slice(0, 2), [[tall[3], tall[4], tall[5]], 1], where);
    assert.equal(await p.run(`(([was,first])=>was.matches('.vwas')&&was.getBoundingClientRect().right<=first.getBoundingClientRect().left)(document.querySelector('.vstrip').children)`), true, where + ': what was there before stands in front of them');
    assert.equal(await p.run(`new Set([...document.querySelectorAll('.batch-steps>:is(.vstep,[data-own])')].map(e=>Math.round(e.getBoundingClientRect().left))).size`), 1, where + ': one below the other'); await look('steps-' + size[0]);
  }
  // A finger: to the right it brings the earlier one, and the mark goes to the left.
  for (const size of [[412, 836], [360, 740, '130%'], [844, 390]]) {
    const where = 'a stroke at ' + size.join(' '); await load(four[2]); await at(size); await p.run(`openImagePreview(data.jobs.find(j=>j.id==='${four[2]}'),null,()=>data.jobs.filter(j=>!j.archived_at))`); await p.until(`${large}==='${four[2]}'`);
    let was = await read('#previewMates [data-job]'); assert.deepEqual(was.slice(0, 2), [four, 2], where); const [x, y, wide] = await hand.box('#imagePreview .image-preview-frame');
    for (const [way, n] of [[1, 1], [1, 0], [-1, 1], [-1, 2]]) { await hand.push([x - way * wide * .3, y], [x + way * wide * .3, y + 2]); await p.until(`${large}==='${four[n]}'`, `${where} leads to ${n + 1}`); await sleep(250); const is = await read('#previewMates [data-job]'); assert.deepEqual(is.slice(0, 2), [four, n], where); if (is[3] === was[3]) assert.equal(is[2] > was[2], n > was[1], where + ': the mark'); was = is; }
    await look('large-' + size[0]);
  }
}
