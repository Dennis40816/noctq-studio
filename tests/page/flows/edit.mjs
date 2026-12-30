import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, control, shown, text, p, tidy, phones, make} from '../kit.mjs';

export default {
  async edit() {
    await make('a red fox in a forest');
    await p.click('#canvasEdit');
    await p.until(`!!slots[0]&&${shown('#modePicture')}`, 'the picture is attached');
    assert.equal(await p.run(shown('#circleOpen')), true, 'a part of it can be chosen'); await tidy('written');
    await p.click('#addImage'); await p.until(shown('#thumb1')); assert.equal(await p.run(shown('#regionPanel')), true);
    await tidy('attached');
    await make('Turn the season into winter', 1);
    await p.until(`!document.querySelector('#canvasCompare').hidden`, 'compare is offered');
    await p.click('#viewBase');
    assert.equal(await p.run(`document.querySelector('#viewBase').getAttribute('aria-pressed')`), 'true');
    await p.until(`document.querySelector('#canvasPhoto').src.includes('/reference/')&&${shown('#canvasPhoto')}`);
    await p.click('#viewResult');
    await tidy('edited');
    await p.click('#canvasCompare');
    await p.until(`document.querySelector('#compareDialog').open&&document.querySelector('#compareAfter').naturalWidth>0`);
    await sleep(200);
    assert.equal(await p.run(shown('.v154-compare-controls')), true, 'a few pixels more or less, as the model rounds the size, still get the slider');
    await tidy('compare');
    await p.run(`new Promise(done=>{const a=document.querySelector('#compareAfter');a.onload=done;a.src=document.querySelector('#compareBefore').src})`);
    await p.until(shown('.v154-compare-controls'), 'pictures of one size get the slider');
    await p.key('Escape', 27); await p.until(`!document.querySelector('dialog[open]')`);
    // Held down, the picture shows what it was before. Let go, it is itself again, and nothing else happens.
    {const [x, y] = await p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector('#canvasPhoto').getBoundingClientRect())`), mouse = type => p.send('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1}), before = shown('#beforePeek');
      assert.equal(await p.run(before), false); await mouse('mousePressed'); await p.until(`${before}&&document.querySelector('#beforePeek img').src.includes('/reference/')&&document.querySelector('#beforePeek img').naturalWidth>0`, 'the picture before'); await mouse('mouseReleased'); assert.deepEqual(await p.run(`[${before},!!document.querySelector('dialog[open]')]`), [false, false]);}
    // The result is attached now, so the next instruction needs no upload.
    assert.equal(await p.run(`!!slots[0]&&previous.id===data.jobs[0].id`), true);
    await control({writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})}); await p.click('#addImage'); await p.click('#takeFirst label:has(#intentStyle)');
    await p.until(`document.querySelector('#intentStyle').checked&&!!adoptedStyle`, 'the look is read and taken over by itself'); assert.deepEqual(await p.run(`[${shown('#styleAnswer')},${shown('#adoptedStyle')}]`), [false, true]); await tidy('a look that was learnt'); await p.click('#removeStyle'); await control({writer: ''});
    await tidy('style only');
    // The hint names the buttons as they are written, in the place where they are.
    const steps = await p.run(`(()=>{const hint=document.querySelector('#intentHint'),summary=document.querySelector('#insight>summary');return [hint.textContent,summary.textContent,document.querySelector('#describe1').textContent,document.querySelector('#applyStyle').textContent,summary.getBoundingClientRect().bottom<=hint.getBoundingClientRect().top]})()`);
    assert.deepEqual([steps[0].match(/「[^」]+」/g), steps[4]], [steps.slice(1, 4).map(x => '「' + x + '」'), true], 'above the hint'); assert.match(steps[0], /上面/);
    await p.click('#rm1'); await p.until(`/先加入一張圖/.test(${text('#intentHint')})`, 'without a picture it asks for one'); await tidy('style only, no picture');
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#thumb1'));
    await p.click('#takeFirst label:has(#intentEdit)');
    await p.click('#rm1');
    await p.until(`document.querySelector('#refGrid').hidden`, 'the attachment row goes away');
    // An edit that changed nothing: it is said once, below the picture and not on it.
    await p.run(`studio.show(data.jobs[0])`); await p.click('#canvasEdit'); await control({mode: 'same'}); await make('add a small flower'); await control({mode: 'ok'});
    await p.until(shown('#weakEdit'), 'the page compared the two pictures');
    assert.match(await p.run(text('#canvasChecks')), /看不出有改動/); assert.equal(await p.run(text('#weakEdit')), '請用「對照」確認改動。', 'only the way to see it is added');
    for (const [width, height] of [[1366, 768], [390, 844]]) {
      await p.size(width, height); await sleep(100);
      assert.deepEqual(await p.run(`(()=>{const r=document.querySelector('#canvasSurface').getBoundingClientRect(),on=[];for(let x=.05;x<1;x+=.1)for(let y=.05;y<1;y+=.1){const e=document.elementFromPoint(r.x+r.width*x,r.y+r.height*y);if(!e.closest('#canvasFrame,#toast,#islePill,#bigCount,#newPicture'))on.push(e.id||e.className);}return [r.height>100,...new Set(on)]})()`), [true], 'nothing lies on the picture at ' + width);
      await tidy('nothing changed at ' + width);
    }
    await phones('nothing changed'); await p.run(`studio.make(true);document.activeElement.blur()`); await phones('writing an edit'); await p.run(`studio.make(false)`);
    await p.size(1366, 768);
    // A picture without words and without a comparison: the line is there for this alone, and says all of it.
    await p.run(`(()=>{const j=data.jobs[0];Object.assign(j,{prompt:'',options:{...j.options,typed:'',follow:null}});j.result.checks=j.result.followed=null;studio.show(data.jobs[1]);studio.show(j);})()`);
    await p.until(shown('#weakEdit')); assert.equal(await p.run(text('#weakEdit')), '前後畫面差異很小，請用「對照」確認改動。');
  },
};
