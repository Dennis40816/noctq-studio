import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {PHONES, OVERLAPS} from '../phones.mjs';
import {HOME, shown, text, p, pictures, make} from '../kit.mjs';

export default {
  // The same with a finger: upwards from the strip, or the number of a card in the library.
  async spread() {
    await p.phone(390, 844); await p.go(HOME);
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))}), open = shown('#fan'), gone = `document.querySelector('#fan').hidden`, at = `data.jobs.findIndex(j=>j.id===studio.current())`;
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`), tap = async to => { const spot = Array.isArray(to) ? to : await middle(to); await Promise.all([touch('touchStart', spot), touch('touchEnd')]); await sleep(150); };
    const move = async (from, to) => { for (let i = 1; i <= 6; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 6)); }, lift = async () => { await touch('touchEnd'); await sleep(120); };
    const tile = '#reel .tile-slot.stacked .tile', cell = n => `#fan button:nth-child(${n})`, large = n => p.until(`document.querySelector('#imagePreview').open&&${text('#imagePreviewSize')}.endsWith('${n}')`, 'the large picture ' + n);
    const up = async (far = 60) => { await p.run(`document.querySelector('${tile}').scrollIntoView({block:'nearest'})`); await sleep(100); const a = await middle(tile); await touch('touchStart', a); await move(a, [a[0], a[1] - far]); await p.until(open, 'a finger that goes up').catch(async e => { throw new Error(e.message + JSON.stringify(await p.run(`[innerWidth,innerHeight,desktop.className,reelStands(),(e=>e&&e.id+'.'+e.className)(document.elementFromPoint(${a})),${JSON.stringify(a)}]`))); }); return [a[0], a[1] - far]; };
    for (const words of ['a stone bridge', 'a red fox']) await make(words);
    await tap('#canvasEdit'); for (const words of ['a blue scarf', 'at night', 'in the snow', 'in a forest', 'a darker sky']) await make(words);
    const library = async () => { await tap('#moreOpen'); await tap('#historyToggle'); };
    // The movement that spreads it out chooses nothing, wherever the finger goes and lets go. The next tap does.
    let from = await up(); assert.equal(await p.run(text('.fan-words')), '點一張來看'); for (const n of [3, 5, 2]) await move(from, from = await middle(cell(n)));
    await lift(); await sleep(300); assert.deepEqual(await p.run(`[${gone},${at},document.querySelector('#imagePreview').open]`), [false, 0, false], 'letting go on a picture leaves it spread out');
    await tap(cell(3)); assert.deepEqual(await p.run(`[${gone},${at}]`), [true, 2], 'a tap shows it');
    await up(); await lift(); assert.equal(await p.run(open), true, 'it stays for a tap'); await tap(cell(1)); assert.deepEqual(await p.run(`[${gone},${at}]`), [true, 0]);
    // It goes with a tap beside it, which does nothing else, with a pull downwards, and with the way back.
    await up(); await lift(); await tap('#moreOpen'); assert.deepEqual(await p.run(`[${gone},${shown('#moreBox')}]`), [true, false], 'the tap beside it only puts it away'); await library(); await p.until(shown('#history'), 'the next one counts'); await tap('#historyClose');
    await up(); await lift(); const a = await middle(cell(2)); await touch('touchStart', a); await move(a, [a[0], a[1] + 90]); await lift(); assert.equal(await p.run(gone), true, 'a pull downwards');
    from = await up(); const start = await middle(tile); await move(from, [start[0], start[1] + 40]); await lift(); assert.equal(await p.run(gone), true, 'back down with the same finger');
    await up(); await lift(); await p.key('Escape', 27); assert.equal(await p.run(gone), true);
    // Sideways the strip scrolls as before, and a tap shows the cover.
    const b = await middle(tile); await touch('touchStart', b); await move(b, [b[0] - 90, b[1] - 8]); assert.equal(await p.run(gone), true, 'sideways is the strip'); await lift(); await tap(tile); await sleep(500); assert.deepEqual(await p.run(`[${gone},${at}]`), [true, 0]);
    await up(); await lift(); await tap('.fan-all'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===6`, 'all of them');
    await tap('.batch-card:nth-child(2) .batch-open'); await large('5 / 6'); await p.key('Escape', 27); await p.until(`!document.querySelector('#imagePreview').open`); assert.equal(await p.run(`document.querySelector('.batch-dialog').open`), true, 'the way back leads to the group'); await tap('.batch-close');
    // The library scrolls under a finger. A finger that rests on something brings no menu of the browser, and throws nothing away.
    await p.run(`window.menus=0;document.addEventListener('contextmenu',e=>{if(!e.defaultPrevented)menus++;})`);
    await library(); await p.until(`document.querySelectorAll('#jobs .job').length===2`); await sleep(200); const card = await middle('#jobs .stacked .preview');
    await touch('touchStart', card); await move(card, [card[0], card[1] - 120]); await sleep(500); assert.equal(await p.run(gone), true, 'up and down is the list'); await lift(); await p.run(`document.querySelectorAll('#history,#jobs').forEach(e=>e.scrollTop=0)`); await sleep(200);
    for (const e of ['#jobs .stacked .preview', '#jobs .job:not(.stacked) .preview']) { await touch('touchStart', await middle(e)); await sleep(900); await touch('touchEnd'); await sleep(200); assert.deepEqual(await p.run(`[${gone},menus,data.jobs.length]`), [true, 0, 7], 'a long touch'); if (await p.run(`!!document.querySelector('dialog[open]')`)) { await p.key('Escape', 27); await p.until(`!document.querySelector('dialog[open]')`); } }
    await tap('#jobs .job-family'); await p.until(open, 'the number spreads it out'); await tap(cell(2)); await large('5 / 6'); await p.key('Escape', 27); await p.until(`!document.querySelector('#imagePreview').open`); assert.equal(await p.run(shown('#history')), true, 'back in the library');
    await tap('#jobs .job-family'); await p.until(open); await tap([195, 60]); assert.deepEqual(await p.run(`[${gone},${shown('#history')}]`), [true, true], 'a tap beside it');
    await tap('#jobs .stacked .preview'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===6`, 'a tap opens the group'); await tap('.batch-close'); await tap('#historyClose');
    // A tablet: the same. The finger goes towards the picture, and sideways is the strip.
    await p.phone(1180, 820); await pictures(); await p.run(`document.querySelector('${tile}').scrollIntoView({block:'nearest'})`); await sleep(100); const c = await middle(tile); await touch('touchStart', c); await move(c, [c[0] - 70, c[1] + 4]); assert.equal(await p.run(gone), true, 'along the strip'); await lift();
    await touch('touchStart', c); await move(c, [c[0] + 4, c[1] - 60]); await p.until(open, 'towards the canvas'); await move([c[0] + 4, c[1] - 60], await middle(cell(4))); await lift(); assert.deepEqual(await p.run(`[${gone},${at}]`), [false, 0]); await tap(cell(4)); assert.deepEqual(await p.run(`[${gone},${at}]`), [true, 3]);
    // Every phone: it is on the screen, every picture is large enough for a finger, and nothing lies on it.
    for (const [width, height] of PHONES) for (const where of ['strip', 'library']) {
      await p.phone(width, height); await sleep(150); if (where === 'library') { await library(); await p.until(shown('#history')); await sleep(300); }
      if (where === 'strip') { await up(); await lift(); } else await tap('#jobs .job.stacked .job-family'); await p.until(open, `spread out, ${where} ${width}x${height}`);
      assert.deepEqual(await p.run(`(()=>{const f=document.querySelector('#fan').getBoundingClientRect(),out=[];if(f.left<0||f.top<0||f.right>innerWidth||f.bottom>innerHeight)out.push('it leaves the screen');for(const b of document.querySelectorAll('#fan button')){const r=b.getBoundingClientRect();if(r.width<52||r.height<44)out.push(r.width+' x '+r.height);if(![[.5,.5],[.1,.1],[.9,.9]].every(([x,y])=>b.contains(document.elementFromPoint(r.x+r.width*x,r.y+r.height*y))))out.push(b.textContent+' is covered');}return out})()`), [], `${where} ${width}x${height}`);
      assert.deepEqual(await p.run(OVERLAPS), [], `spread out, ${where} ${width}x${height}`);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `phones-spread-${where}-${width}x${height}.png`));
      await p.key('Escape', 27); assert.equal(await p.run(gone), true); if (where === 'library') await p.run(`document.querySelector('#historyClose').click()`);
    }
  },
};
