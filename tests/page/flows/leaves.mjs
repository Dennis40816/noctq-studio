import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, shown, p, fingersOf, make} from '../kit.mjs';

export default {
  async leaves() {
    // A short pull closes the settings. The picture has its new size at once, and what lies behind the styles is not seen on the way.
    await make('a red fox'); await p.run('prompt.blur()'); await p.phone(390, 844); await p.go(HOME); await p.until('data.jobs.length===1'); await p.touch(true);
    const {touch} = fingersOf(p), middle = async (id, down) => { const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y])(document.querySelector('${id}').getBoundingClientRect())`); return [x, y + down]; };
    const pull = async (from, far, ms = 16) => { await touch('touchStart', from); for (let i = 1; i <= 8; i++) { await touch('touchMove', [from[0], from[1] + far * i / 8]); await sleep(ms); } await touch('touchEnd'); };
    const watch = () => p.run(`{window.frames=[];window.look=true;const box=s=>{const e=document.querySelector(s);if(!e?.checkVisibility({visibilityProperty:true}))return 0;const r=e.getBoundingClientRect();return Math.round(r.width);};(function each(){if(!look)return;frames.push([Math.round(performance.now()),box('#homeRow'),box('#canvasPhoto'),box('#shapeBox'),Math.round(document.querySelector('#form').getBoundingClientRect().height)${process.env.NOCTQ_TRACE ? ",(e=>[e.hidden,getComputedStyle(e).display,getComputedStyle(e).visibility,Math.round(e.getBoundingClientRect().width),document.querySelector('#canvasSurface').clientWidth,document.querySelector('#canvasSurface').clientHeight,document.querySelector('#desktop').className].join('/'))(document.querySelector('#homeRow'))" : ''}]);requestAnimationFrame(each);})();}`);
    for (const name of ['new', 'edit']) {
      if (name === 'edit') { await p.click('#homeAll'); await p.click('#canvasEdit'); await p.until('studio.making()'); } await p.run('prompt.blur()'); await sleep(300);
      for (const [what, open, box] of [['settings', '#setOpen', '#setBox'], ...name === 'new' ? [['styles', '#homeArt', '#artMenu>.sheet']] : []]) {
        await p.click(open); await p.until(shown(box)); await sleep(350); await watch(); await pull(await middle(box, 20), 90, 24); await p.until(`!${shown(box)}`, `a pull of 90 points closes it: ${name}, ${what}`); await sleep(500);
        const frames = await p.run('look=false,frames'); if (process.env.NOCTQ_TRACE) console.error('TRACE ' + name + ' ' + what + ' ' + JSON.stringify(frames.filter((f, i, all) => !i || String(f.slice(1)) !== String(all[i - 1].slice(1)))));
        if (what === 'styles') assert.ok(frames.every(f => !f[3]), 'the settings behind the styles are not seen: ' + name);
        for (const k of [1, 2]) { const seen = [...new Set(frames.map(f => f[k]))]; assert.ok(seen.every((w, i) => !i || w >= seen[i - 1]), `it never gets smaller on the way: ${name}, ${what}, ${seen}`); }
      }
      if (name === 'edit') { await p.key('Escape', 27); await p.until('!studio.making()'); }
    }
  },
};
