import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {control, shown, finished, p, tidy, phones, send, make} from '../kit.mjs';

export default {
  // A wide window: the picture has its side for itself, whatever is written, waited for or said. And the pictures of one press stand side by side until one is chosen.
  async column() {
    const lies = e => `(r=>[r.x,r.y,r.width,r.height].map(Math.round).join())(document.querySelector('${e}').getBoundingClientRect())`, picture = lies('#canvasPhoto'), row = lies('#canvasToolbar'), bar = lies('#nextRow .bar');
    // What lies at the middle of each of these belongs to it, and the message touches none of them.
    const free = ids => `(()=>{const t=document.querySelector('#toast').getBoundingClientRect();return ${JSON.stringify(ids)}.filter(id=>{const e=document.querySelector(id),r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !e.contains(hit)||r.top<t.bottom&&r.bottom>t.top&&r.left<t.right&&r.right>t.left;})})()`;
    const line = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。', named = ['#canvasEdit', '#newPicture', '#moreOpen', '#canvasAgain', '#canvasStar', '#canvasPhoto'];
    await make('a red fox');
    for (const [w, h] of [[1440, 900], [1100, 700]]) {
      await p.size(w, h); await sleep(200); const at = await p.run(picture);
      for (const words of ['make it blue', line.repeat(5), line.repeat(20)]) {
        await p.click('#canvasEdit'); await p.run('prompt.select()'); await p.type('#prompt', words); await sleep(100);
        assert.equal(await p.run(picture), at, `the picture stays with ${words.length} characters at ${w}`); assert.equal(await p.run(`document.querySelector('#form').getBoundingClientRect().left>=document.querySelector('#canvasSurface').getBoundingClientRect().right&&(r=>r.bottom<=innerHeight&&r.right<=innerWidth)(document.querySelector('#submit').getBoundingClientRect())`), true, 'the box is beside it'); await tidy(`${words.length} characters at ${w}`);
        await p.click('#backToLook'); assert.equal(await p.run(picture), at, 'and afterwards');
      }
    }
    await p.click('#canvasEdit'); await p.click('#promptClear'); await p.click('#backToLook');
    // A message lies above the bar and above the row of the picture. All of them can be pressed meanwhile.
    for (const [w, h] of [[1440, 900], [390, 844], [360, 640], [844, 390]]) { w < 900 ? await p.phone(w, h) : await p.size(w, h); await sleep(200); await p.run(`toast('已移到垃圾桶。',true)`); await sleep(100); assert.deepEqual(await p.run(free(named)), [], `the message at ${w}x${h}`); await p.run('hideToast()'); }
    // The row and the bar stand at the same place, whatever the shape of the picture is.
    await p.phone(390, 844); const places = [await p.run(row), await p.run(bar)]; await p.click('#newPicture'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick=more]'); await p.click('text=9:16'); await make('a tall tower'); assert.deepEqual([await p.run(row), await p.run(bar)], places, 'an upright picture'); await tidy('an upright picture');
    // Four at once: four places of one size from the first moment on. The first ones are looked at while the others are drawn.
    await p.touch(false); await p.size(1366, 768); await control({steps_delay: .03}); await p.click('#newPicture'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="16:9"]'); await p.click('#countMenu [data-count="4"]'); await p.click('#setOpen'); await send('four little boats');
    const cells = `[...document.querySelectorAll('#canvasSet .cell')]`, sizes = `(()=>{const r=${cells}.map(c=>c.getBoundingClientRect());return [r.length,new Set(r.map(x=>Math.round(x.width)+'x'+Math.round(x.height))).size,r.map(x=>[x.x,x.y].map(Math.round).join()).join(' ')]})()`, kinds = `${cells}.map(c=>c.className.slice(5))`;
    await p.until(`${cells}.length===4&&!!document.querySelector('#canvasSet .drawing')`, 'a place for each'); const four = await p.run(sizes); assert.deepEqual(four.slice(0, 2), [4, 1], 'all of one size'); await tidy('four are drawn');
    await p.until(`document.querySelectorAll('#canvasSet .ready img').length>0`, 'the first one'); assert.deepEqual(await p.run(sizes), four, 'nothing moves'); await p.until(finished(6)); await p.until(`${kinds}.join()==='ready,ready,ready,ready'`); assert.deepEqual(await p.run(sizes), four, 'nothing moved'); await tidy('four are done'); await phones('four pictures');
    assert.equal(await p.run(shown('#canvasEdit')), false, 'which one would it be'); await p.click('#canvasSet button:nth-child(2)'); await p.until(`${cells}.length===0||document.querySelector('#canvasSet').hidden`); const batch = 'data.last_batch.ids';
    assert.deepEqual(await p.run(`[studio.current()===${batch}[1],${shown('#canvasEdit')}]`), [true, true], 'one is chosen'); await tidy('one of four'); await p.click('.mate.whole'); await p.until(shown('#canvasSet'), 'all of them again'); assert.deepEqual(await p.run(sizes), four);
    // The next sentence is written on home, and the series is there again one step back.
    await p.click('#newPicture'); await p.type('#prompt', 'a green kite'); await p.click('#homeRow>.sq'); await p.until(`${shown('#canvasPhoto')}&&!studio.home()`); await p.click('.mate.whole'); await p.until(shown('#canvasSet')); await control({steps_delay: .01});
  },
};
