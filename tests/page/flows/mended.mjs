import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, shown, p, make} from '../kit.mjs';

export default {
  // Small things that stood in the way of somebody.
  async mended() {
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const drag = async (from, to, end = true) => { await touch('touchStart', from); for (let i = 1; i <= 8; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 8)); if (end) await touch('touchEnd'); };
    const middle = async s => p.run(`(r=>[r.left+r.width/2,r.top+r.height/2])(document.querySelector('${s}').getBoundingClientRect())`);
    const inside = selector => p.run(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.checkVisibility()).filter(e=>{const r=e.getBoundingClientRect();return r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight}).map(e=>e.id||e.textContent)`);
    const long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(6);
    await p.phone(390, 844); await p.go(HOME); await p.run(`document.querySelector('#writeDetails').checked&&document.querySelector('#writeDetails').click()`); for (const words of ['a red fox', 'a green teapot', long]) await make(words);
    // A picture slides in, and the page goes to another one before it is all there: nothing of the first one stays.
    const [x, y] = await middle('#canvasFrame'); await drag([x + 90, y], [x - 60, y]); await p.until(`studio.current()===data.jobs[1].id`); await p.run('studio.show(data.jobs[0])');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#canvasFrame .slide')].filter(e=>e.dataset.of!==data.jobs[0].result.url).length`), 0);
    // The words beside the picture on a phone that is turned, and every button of the large picture on the screen.
    await p.phone(844, 390); await sleep(200); assert.equal(await p.run(`getComputedStyle(document.querySelector('.told p')).webkitLineClamp`), '6');
    for (const [width, height] of [[640, 360], [667, 375], [360, 640]]) { await p.phone(width, height); await sleep(100); await p.run(`document.querySelector('#canvasLarge').click()`); await p.until('imagePreview.open'); await sleep(200); assert.deepEqual(await inside('#previewDeeds>*'), [], `${width}x${height}`); await p.key('Escape', 27); await p.until('!imagePreview.open'); }
    // The seed and the number of pictures are there again after a pull. The end of a number closes its menu.
    await p.phone(390, 844); await p.run(`studio.make(true)`); await p.run(`document.querySelector('#exampleMenu').open=true`); await p.type('#candidateCount', '6'); await p.key('Enter', 13); assert.equal(await p.run(`document.querySelector('#exampleMenu').open`), false, 'the key at the end of a number');
    await p.run(`testSeed.value='42';testSeed.oninput();studio.show(data.jobs[0]);window.before=1`); await sleep(200); await drag([195, 90], [195, 300]); await p.until('studio.home()', 'one step back'); assert.equal(await p.run('window.before'), 1); await sleep(200); await drag([195, 90], [195, 300]); await p.until(`window.before===undefined&&typeof studio!=='undefined'&&data.jobs.length===3`, 'the page loads again'); await p.until(`quantity.value==='6'&&testSeed.value==='42'`, 'the same number and seed');
    // A finished answer about a picture is no place to pull.
    await p.run(`(e=>{e.hidden=false;window.before=1})(document.querySelector('#styleAnswer'))`); await sleep(150); const panel = await p.run(`(r=>[r.left+r.width/2,r.top+30])(document.querySelector('#styleAnswer').getBoundingClientRect())`); await drag(panel, [panel[0], panel[1] + 260], false); assert.equal(await p.run(`document.querySelector('#pullSign').hidden`), true); await touch('touchEnd'); await sleep(200); assert.equal(await p.run('window.before'), 1); await p.go(HOME);
    // While another picture is drawn, the buttons that take a picture away say nothing about the line.
    await p.run(`studio.show(data.jobs[0])`); await p.run('setButton()'); assert.deepEqual(await p.run(`['dropOne','dropAll'].map(id=>document.getElementById(id).title)`), ['', '']);
    // A tall picture in the window for the area is all there with every tool.
    await p.run(`studio.make(true)`); await p.run(`document.querySelector('#newPicture')?.checkVisibility()&&document.querySelector('#newPicture').click()`); await p.pick('#aspect', '9:16').catch(() => p.run(`(s=>{s.value='9:16';s.dispatchEvent(new Event('change',{bubbles:true}))})(document.querySelector('#aspect'))`)); await p.run(`quantity.value='1';quantity.oninput()`); await make('a tall tower'); await p.run(`document.querySelector('#canvasEdit').click()`); await p.run(`document.querySelector('#regionPanel').open=true`); await p.click('#drawOpen');
    await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawCanvas').width>0&&!document.querySelector('#drawApply').disabled`);
    for (const tool of ['#drawLoop', '#drawPaint', '#drawErase', '#drawFrame']) { await p.click(tool); await sleep(250); assert.ok(await p.run(`(([a,b])=>a.top>=b.top-1&&a.bottom<=b.bottom+1)(['#drawCanvas','#maskViewport'].map(s=>document.querySelector(s).getBoundingClientRect()))`), tool + ' leaves all of the picture in sight'); }
    await p.run(`document.querySelector('#drawDialog').close()`);
    // A narrow window with a mouse: the panel with everything about a picture goes back to the picture. A row with too much in it breaks.
    await p.size(780, 900); await p.go(HOME); await p.run(`studio.show(data.jobs[0]);studio.info(true)`); await p.run(`document.querySelector('#infoClose').click()`); await sleep(100); assert.equal(await p.run(shown('#about')), true, 'back at the picture');
    for (const width of [834, 1024, 1280]) {
      await p.size(width, 900); await p.go(HOME); await p.type('#prompt', long); await p.run(`document.querySelector('#promptBar').hidden=false;for(const b of document.querySelectorAll('#promptBar button'))b.hidden=false`); await sleep(150);
      assert.deepEqual(await p.run(`(()=>{const all=[...document.querySelectorAll('#form>.tools>*')].filter(e=>e.checkVisibility()).map(e=>[e.id||e.className,e.getBoundingClientRect(),e]),out=[];for(const [a,r,e] of all){if(e.matches('.opt')&&e.scrollWidth>e.clientWidth+2)out.push(a+' is cut');for(const [b,s] of all)if(a<b&&r.left<s.right-1&&s.left<r.right-1&&r.top<s.bottom-1&&s.top<r.bottom-1)out.push(a+' over '+b);}return out})()`), [], width + ' wide');
    }
  },
};
