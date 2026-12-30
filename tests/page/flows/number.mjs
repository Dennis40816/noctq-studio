import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {control, p, tidy, make} from '../kit.mjs';

export default {
  async number() {
    await control({steps_delay: 0}); for (const words of ['one', 'two', 'three', 'four', 'five', 'six', 'seven']) await make(words);
    await p.click('#canvasEdit'); for (const words of ['a blue scarf', 'at night']) await make(words);
    // How many there are stands on the picture itself among all pictures, without a pointer, on every screen.
    for (const [w, h] of [[390, 844], [844, 390], null].map(x => x ?? [0, 0])) {
      if (w) await p.phone(w, h); else { await p.touch(false); await p.size(1440, 900); } await p.run(`studio.show(data.jobs[0])`); await p.run(`(b=>b.checkVisibility()&&b.click())(document.querySelector('#toWall'))`); await p.until(`document.querySelector('#desktop').classList.contains('wall')`); await sleep(350);
      const big = `(b=>{const r=b.getBoundingClientRect(),f=document.querySelector('#canvasFrame').getBoundingClientRect();return [b.checkVisibility({opacityProperty:true,visibilityProperty:true}),b.textContent,r.left>f.left&&r.right<=f.right&&r.top>=f.top,document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b];})(document.querySelector('#bigCount'))`;
      assert.deepEqual(await p.run(big), [true, '3 / 3', true, true], `the number on the large one at ${w}x${h}`); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `number-large-${w}x${h}.png`));
      await tidy('the number'); if (w) { await p.run(`document.querySelector('#toWall').hidden||0;studio.show(data.jobs[0])`); await p.until(`!document.querySelector('#desktop').classList.contains('wall')`); await sleep(300); assert.deepEqual(await p.run(big), [true, '3 / 3', true, true], `beside one picture at ${w}x${h}`); await p.run(`studio.show(data.jobs[2])`); await p.until(`document.querySelector('#bigCount').textContent==='1 / 3'`, 'the oldest one is the first'); await p.click('#canvasLarge'); await p.until(`imagePreview.open`); await sleep(300); const lone = `(t=>[t.checkVisibility(),t.textContent])(document.querySelector('#previewTurn'))`; assert.deepEqual(await p.run(lone), [true, '1 / 3'], `alone on the screen at ${w}x${h}`); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `turn-${w}x${h}.png`)); await p.run(`imagePreview.classList.remove('bare')`); assert.deepEqual(await p.run(`[document.querySelector('#previewTurn').checkVisibility(),document.querySelector('#imagePreviewSize').textContent.endsWith('這組 1 / 3')]`), [false, true], 'the line above says it'); await tidy('the turn in the line above'); await p.run(`imagePreview.close();studio.show(data.jobs[0])`); await p.until(`document.querySelector('#bigCount').textContent==='3 / 3'`); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `number-one-${w}x${h}.png`)); await p.click('#bigCount'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===3`, 'a press shows all of them'); await p.run(`document.querySelector('.batch-dialog').close()`); await p.run(`document.querySelector('#toWall').click()`); }
    }
    // After another picture the group stands among the small ones.
    await p.phone(390, 844); await p.run(`document.querySelector('#newPicture').click()`); await make('eight');
    for (const [w, h] of [[390, 844], [844, 390], [0, 0]]) {
      if (w) await p.phone(w, h); else { await p.touch(false); await p.size(1440, 900); } await p.run(`(b=>b.checkVisibility()&&b.click())(document.querySelector('#toWall'))`); await p.until(`document.querySelector('#desktop').classList.contains('wall')`); await sleep(350);
      assert.equal(await p.run(`document.querySelector('#bigCount').checkVisibility()`), false, 'one that stands alone has no number');
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#reel .tile-count')].filter(c=>c.checkVisibility({opacityProperty:true})).map(c=>{const r=c.getBoundingClientRect(),t=c.parentElement.getBoundingClientRect();return [c.textContent,getComputedStyle(c).opacity,r.width>=20&&r.left>t.left&&r.right<=t.right&&r.top>=t.top];})`), [['3', '1', true]], `the number at ${w}x${h}`);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `number-${w}x${h}.png`));
    }
  },
};
