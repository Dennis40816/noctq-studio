import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, shown, text, p, tidy, phones, make} from '../kit.mjs';

export default {
  // The same with a thumb on two phones. Nothing is pointed at, so what says which picture is changed can be seen, read and pressed as it is.
  // A phone that only looks: the picture, what it was asked for, and what can be done with it. The box to write in comes with a press.
  async look() {
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`), tap = async e => { const spot = Array.isArray(e) ? e : await middle(e); await Promise.all([touch('touchStart', spot), touch('touchEnd')]); await sleep(150); };
    const drag = async (from, to, end = true) => { await touch('touchStart', from); for (let i = 1; i <= 8; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 8)); if (end) await touch('touchEnd'); };
    const now = `data.jobs.findIndex(j=>j.id===studio.current())`, long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(6);
    await p.phone(390, 844); await p.go(HOME); await p.run(`document.querySelector('#writeDetails').checked&&document.querySelector('#writeDetails').click()`);
    for (const words of ['a red fox', 'a green teapot', long]) await make(words);
    // The words of the picture, a few lines of them, and all of them after a press.
    await p.until(shown('#about')); assert.deepEqual(await p.run(`[${shown('#prompt')},${shown('#nextRow')},${text('#aboutMore')}]`), [false, true, '全文']); assert.ok((await p.run(text('#aboutWords'))).startsWith(long.slice(0, 40)));
    const few = await p.run(`document.querySelector('#aboutWords').clientHeight`); await tap('#aboutMore'); assert.equal(await p.run(text('#aboutMore')), '收起'); assert.ok(await p.run(`document.querySelector('#aboutWords').clientHeight`) > few, 'more of the words'); await tidy('all the words of a picture'); await phones('all the words of a picture'); await p.phone(390, 844);
    // Another picture shows its own words, short again. It moves with the finger, and slides in.
    const [x, y] = await middle('#canvasFrame'); await p.run(`window.slid=0;new MutationObserver(l=>{for(const m of l)for(const n of m.addedNodes)if(n.classList?.contains('slide'))slid++;}).observe(document.querySelector('#canvasFrame'),{childList:true,subtree:true})`);
    await drag([x + 90, y], [x - 60, y], false); assert.ok(await p.run('slid') > 0, 'the next picture comes along'); await touch('touchEnd'); await p.until(`${now}===1`, 'the next picture'); await p.until(`!document.querySelector('#canvasFrame .slide')`, 'and stands still');
    assert.deepEqual(await p.run(`[${text('#aboutWords')},${shown('#aboutMore')}]`), ['a green teapot', false]);
    // To write, and back. The words that were typed stay.
    await tap('#canvasEdit'); await p.until(shown('#prompt')); assert.equal(await p.run(shown('#about')), false); await p.type('#prompt', 'make it blue'); await p.run('prompt.blur()'); await tap('#backToLook'); assert.deepEqual(await p.run(`[${shown('#about')},${shown('#prompt')},prompt.value]`), [true, false, 'make it blue']);
    // Away with one press, and back again. The note goes on its own, and does not stand in the way of the next touch.
    await tap('#canvasDrop'); await p.until(`data.jobs.length===2`, 'one picture less'); assert.equal(await p.run(shown('#undoArchive')), true); await tap('#undoArchive'); await p.until(`data.jobs.length===3`, 'and here again');
    await p.run(`toast('一句說明')`); const began = Date.now(); await p.until(`document.querySelector('#toast').hidden`, 'a note goes'); assert.ok(Date.now() - began < 3000, 'after ' + (Date.now() - began) + ' ms');
    await p.run(`toast('一句說明')`); await sleep(800); await tap([195, 120]); assert.equal(await p.run(`document.querySelector('#toast').hidden`), true, 'a touch beside it puts it away'); if (await p.run(`document.querySelector('#imagePreview').open`)) await p.key('Escape', 27);
    // A picture of a group: this one alone, or the whole group.
    await p.run(`studio.show(data.jobs[0])`); await tap('#canvasEdit'); await p.type('#prompt', 'at night'); await p.run(`document.querySelector('#submit').click()`); await p.until(`data.jobs.length===4&&data.jobs[0].status==='done'`); await p.until(shown('#dropMenu')); await tap('#dropMenu summary'); assert.deepEqual(await p.run(`[${shown('#dropOne')},${shown('#dropAll')}]`), [true, true]); await tidy('one or all'); await tap('#dropAll'); await p.until(`data.jobs.length===2`, 'the group is gone');
    // A pull from the top goes one step back, and nothing is loaded again. A short pull does nothing.
    await p.run(`studio.show(data.jobs[1]);window.before=1`); await drag([195, 90], [195, 150]); await sleep(200); assert.deepEqual(await p.run(`[window.before,document.querySelector('#pullSign').hidden]`), [1, true], 'a short pull');
    await drag([195, 90], [195, 300], false); assert.equal(await p.run(text('#pullSign')), '放開就回主頁'); await touch('touchEnd'); await p.until(`studio.home()`, 'home'); assert.deepEqual(await p.run(`[window.before,history.state.at]`), [1, 'home']);
    // On home it loads the page again.
    await drag([195, 90], [195, 300], false); assert.equal(await p.run(text('#pullSign')), '放開就重新載入'); await touch('touchEnd'); await p.until(`window.before===undefined&&typeof studio!=='undefined'&&!!studio&&data.jobs.length===2`, 'the page loads again'); assert.equal(await p.run('studio.home()'), true);
  },
};
