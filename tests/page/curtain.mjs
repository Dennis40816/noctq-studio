// The line over a changed picture: with a finger, with the mouse and with the keys, in the large view, on the page and in the window that compares two. See board_ui/curtain.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from './driver.mjs';
import {OVERLAPS, SMALL} from './phones.mjs';

export function curtain({p, home, folder}) {
  const ids = JSON.parse(fs.readFileSync(path.join(folder, 'changed.json'), 'utf8'));
  const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `curtain-${name}.png`)); } };
  const calm = async where => assert.deepEqual([...await p.run(OVERLAPS), ...await p.run('innerWidth>1000') ? [] : await p.run(SMALL)], [], where);
  const frames = {large: '#imagePreview .image-preview-frame', page: '#canvasFrame', both: '#compareDialog figure:last-child>.compare-track'};
  // Where things stand on the screen. line: null while it is at rest. pic: the picture after, as it is drawn.
  const state = frame => p.run(`(()=>{const box=document.querySelector('${frames[frame]}'),layer=box.querySelector('.curtain'),knob=layer.querySelector('.curtain-knob'),seen=!layer.hidden&&knob.checkVisibility({visibilityProperty:true}),r=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];},photo=[...box.children].find(e=>e.localName==='img'),drawn=e=>{const l=lies(e);return [l.x-l.w/2,l.y-l.h/2,l.w,l.h];},before=layer.querySelector('.curtain-was>img');
    return {seen,knob:seen?r(knob):null,line:seen&&layer.classList.contains('off')?r(layer.querySelector('.curtain-line'))[0]+1:null,now:+knob.getAttribute('aria-valuenow'),says:knob.getAttribute('aria-valuetext'),pic:drawn(photo),before:seen&&layer.classList.contains('off')?drawn(before):null,
      names:seen&&layer.classList.contains('off')?[...layer.querySelectorAll('.curtain-name')].map(n=>[n.textContent,...r(n)]):[],marks:[...layer.querySelectorAll('.curtain-marks>i')].map(r),src:before.getAttribute('src'),focus:knob===document.activeElement};})()`);
  const ready = async (frame, what = 'the handle is there') => { await p.until(`(e=>!!e&&e.checkVisibility()&&!e.closest('.curtain').hidden)(document.querySelector('${frames[frame]} .curtain-knob'))`, what); return state(frame); };
  const resting = (frame, what = 'it is at rest') => p.until(`!document.querySelector('${frames[frame]} .curtain').classList.contains('off')`, what);
  const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
  const mouse = (type, x, y, button = 'left') => p.send('Input.dispatchMouseEvent', {type, x, y, button, clickCount: 1});
  const middle = ([x, y, w, h]) => [x + w / 2, y + h / 2];
  const wipe = async (from, to, then = async () => { }) => { await touch('touchStart', from); for (let i = 1; i <= 8; i++) { await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 8)); await sleep(12); } await then(); await touch('touchEnd'); await sleep(80); };
  const drag = async (from, to, then = async () => { }) => { await mouse('mouseMoved', ...from, 'none'); await mouse('mousePressed', ...from); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', ...from.map((v, k) => v + (to[k] - v) * i / 8)); await then(); await mouse('mouseReleased', ...to); await sleep(80); };
  const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} and not ${b}`);
  const open = async id => { await p.run(`(()=>{const j=data.jobs.find(j=>j.id==='${id}');for(const d of document.querySelectorAll('dialog[open]'))d.close();openImagePreview(j,null,()=>data.jobs.filter(x=>x.result&&familyOf(x)===familyOf(j)));})()`); await p.until(`imagePreview.open&&previewJob.id==='${id}'&&!previewPhoto.hidden&&previewPhoto.naturalWidth>0`); };
  const letters = scale => p.run(`document.documentElement.style.setProperty('text-size-adjust','${scale}%')`);
  // The colours that are really on the screen, from a picture of the page.
  const colours = async (...spots) => { const {data} = await p.send('Page.captureScreenshot', {format: 'png'}); return p.run(`(async()=>{const b=await createImageBitmap(new Blob([Uint8Array.from(atob('${data}'),c=>c.charCodeAt(0))])),c=new OffscreenCanvas(b.width,b.height),x=c.getContext('2d');x.drawImage(b,0,0);return ${JSON.stringify(spots)}.map(([u,v])=>[...x.getImageData(Math.round(u),Math.round(v),1,1).data].slice(0,3));})()`); };
  return {p, home, ids, look, calm, frames, state, ready, resting, touch, mouse, middle, wipe, drag, near, open, letters, colours};
}
const red = ([r, g, b]) => r > 200 && g < 110 && b < 110, blue = ([r, g, b]) => b > 190 && r < 180;

// A finger. At rest the finished picture is whole, the handle alone moves the line, and everything else a finger does on a picture stays as it was.
export async function first(context) {
  const {p, home, ids, look, calm, state, ready, resting, middle, wipe, near, open, letters, touch, colours} = curtain(context);
  const shows = `previewJob.id`, zoom = `document.querySelector('#previewZoom').value`, tap = async at => { await touch('touchStart', at); await touch('touchEnd'); };
  await p.phone(412, 836); await p.go(home);
  for (const [w, h, scale] of [[412, 836, 100], [360, 740, 130], [844, 390, 100]]) for (const [shape, id] of [['tall', ids.tall[1]], ['wide', ids.wide[1]]]) {
    const at = `${shape} at ${w}x${h} ${scale}`, name = `${shape}-${w}`; await p.phone(w, h); await letters(scale); await open(id); let s = await ready('large', 'the handle at ' + at); await sleep(1500); s = await state('large');
    assert.deepEqual([s.line, s.before, s.now, s.says], [null, null, 0, '整張是改之後'], 'the finished picture is whole: ' + at);
    assert.ok(s.knob[0] >= 24 && s.knob[0] >= s.pic[0] && s.knob[2] >= 44 && s.knob[3] >= 44 && s.knob[1] >= s.pic[1] && s.knob[1] + s.knob[3] <= s.pic[1] + s.pic[3], `the handle lies on the picture, clear of the way back of the phone: ${at} ${s.knob} of ${s.pic}`);
    await calm('at rest, ' + at); await look('rest-' + name);
    // Through the middle of the balloon: left of the line it is not there yet.
    const x = s.pic[0] + s.pic[2] * .83, y = s.pic[1] + s.pic[3] * (shape === 'tall' ? .185 : .26), job = await p.run(shows), knob = middle(s.knob);
    await wipe(knob, [x, knob[1]], async () => { const now = await state('large'); near(now.line, x, 6, 'the line is below the finger, ' + at); assert.ok(now.marks.length >= 1, 'the place is marked while it is pulled'); });
    s = await state('large'); near(s.line, x, 6, 'it stays where it is let go, ' + at); assert.equal(await p.run(shows), job, 'no other picture'); await sleep(260);
    const [a, b] = await colours([s.line - 7, y], [s.line + 7, y]); assert.ok(blue(a) && red(b), `before and after: ${a} and ${b}, ${at}`); near(s.before[0], s.pic[0], .6, 'both lie on one another'); near(s.before[2], s.pic[2], 1, 'and are as large');
    assert.deepEqual(s.names.map(n => n[0]), ['改之前', '改之後']); assert.ok(s.names[0][1] + s.names[0][3] <= s.line + 1 && s.names[1][1] >= s.line - 1, 'each name on its side'); await calm('pulled, ' + at); await look('half-' + name);
    // To the end: the picture before is whole, and the handle stays in reach.
    await wipe(middle(s.knob), [s.pic[0] + s.pic[2] + 40, knob[1]]); s = await state('large'); near(s.line, s.pic[0] + s.pic[2], 1, 'the line reaches the end, ' + at); assert.ok(s.knob[0] + s.knob[2] <= w - 24, `and the handle does not: ${s.knob} ${at}`); assert.equal(s.now, 100);
    // Back to its edge it rests. Two presses do the same.
    await wipe(middle(s.knob), [s.pic[0] - 10, knob[1]]); await resting('large', 'pulled back it is at rest, ' + at);
    s = await state('large'); await tap(middle(s.knob)); await sleep(400); s = await state('large'); near(s.line, s.pic[0] + s.pic[2] / 2, 2, 'one press opens it, ' + at); await tap(middle(s.knob)); await sleep(60); await tap(middle((await state('large')).knob)); await resting('large', 'two presses bring it back, ' + at);
    await p.run('imagePreview.close()'); await p.until('!imagePreview.open');
  }
  await letters(100); await p.phone(412, 836);

  // A swipe beside the handle turns, and the next picture is at rest. So does one while the line is somewhere.
  await open(ids.tall[1]); let s = await ready('large'); await wipe(middle(s.knob), [250, s.knob[1]]); assert.equal((await state('large')).line === null, false);
  s = await state('large'); await wipe([120, 200], [320, 206], async () => { const on = await state('large'); assert.ok(on.pic[0] - s.pic[0] > 100, 'the picture follows the finger'); near(on.line - s.line, on.pic[0] - s.pic[0], 2, 'and the line goes with it'); }); await p.until(`${shows}==='${ids.tall[0]}'`, 'to the right is the earlier one'); assert.equal((await state('large')).seen, false, 'a new picture has nothing before it');
  await wipe([320, 200], [110, 206]); await p.until(`${shows}==='${ids.tall[1]}'`, 'and back'); s = await ready('large'); assert.equal(s.line, null, 'every picture begins at rest');
  // Held still, all of it is the one before.
  await touch('touchStart', [200, 300]); await sleep(450); assert.equal(await p.run('previewBefore.hidden'), false); await touch('touchEnd'); assert.deepEqual(await p.run(`[previewBefore.hidden,imagePreview.open]`), [true, true]);
  // Two fingers enlarge. The line stays on the screen, and both pictures move together. One of the two may lie on the handle.
  const apart = async (a, b, c, d) => { await touch('touchStart', a); await touch('touchStart', a, b); for (let i = 1; i <= 8; i++) await touch('touchMove', ...[[a, c], [b, d]].map(([from, to]) => from.map((v, k) => v + (to[k] - v) * i / 8))); await touch('touchEnd'); await sleep(350); };
  await wipe(middle(s.knob), [210, s.knob[1]]); const was = await state('large'); await apart([150, 300], [250, 300], [60, 260], [340, 340]); s = await state('large'); assert.ok(s.pic[2] > was.pic[2] * 2, 'it is enlarged: ' + s.pic[2]); near(s.line, was.line, .6, 'the line keeps its place on the screen');
  for (const n of [0, 1, 2, 3]) near(s.before[n], s.pic[n], 1.5, 'both pictures move together'); await look('enlarged');
  await wipe([300, 420], [200, 380]); const pushed = await state('large'); near(pushed.line, s.line, .6, 'also when it is pushed'); near(pushed.before[0], pushed.pic[0], 1.5, 'and both go along'); assert.ok(Math.abs(pushed.pic[0] - s.pic[0]) > 20); assert.equal(await p.run(shows), ids.tall[1]);
  await wipe(middle(pushed.knob), [120, pushed.knob[1]]); near((await state('large')).line, 120, 6, 'the handle works on an enlarged picture'); await p.run('previewZoom.reset()'); await sleep(200);
  s = await state('large'); await apart(middle(s.knob), [middle(s.knob)[0] + 150, 250], [60, 480], [380, 200]); assert.ok((await state('large')).pic[2] > was.pic[2] * 1.4, 'a finger on the handle is one of the two'); await p.run('previewZoom.reset()'); await sleep(200);
  // The same for whoever sees motion: it glides to the middle and back, and a swipe takes the line along.
  await p.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'no-preference'}]}); await p.run(`(()=>{const k=document.querySelector('#imagePreview .curtain-knob');k.focus();})()`); await p.key('Home', 36); await resting('large'); s = await state('large');
  await tap(middle(s.knob)); await sleep(700); near((await state('large')).line, s.pic[0] + s.pic[2] / 2, 2, 'it glides to the middle'); await tap(middle((await state('large')).knob)); await sleep(60); await tap(middle((await state('large')).knob)); await resting('large', 'and back');
  await tap(middle((await state('large')).knob)); await sleep(700); await wipe([120, 200], [320, 206]); await p.until(`${shows}==='${ids.tall[0]}'`); await wipe([320, 200], [110, 206]); await p.until(`${shows}==='${ids.tall[1]}'`); s = await ready('large'); assert.equal(s.line, null); assert.equal(await p.run(`document.querySelector('#imagePreview .curtain').getAnimations().length`), 0, 'nothing is left of the way');
  await p.send('Emulation.setEmulatedMedia', {features: []}); await wipe(middle(s.knob), [210, s.knob[1]]);
  // A pull downwards closes, also with the line pulled.
  await wipe([210, 200], [216, 420]); await p.until('!imagePreview.open', 'a pull down closes it');

  // The same on the page. A press beside the handle still opens the picture, and the wall has no handle.
  for (const [w, h, scale] of [[412, 836, 100], [360, 740, 130], [844, 390, 100]]) {
    await p.phone(w, h); await letters(scale); for (const id of [ids.wide[0], ids.wide[1]]) await p.run(`studio.show(data.jobs.find(j=>j.id==='${id}'))`); s = await ready('page'); await sleep(200); s = await state('page'); assert.ok(s.line === null && s.knob[0] >= 24 && s.knob[3] >= 44, 'on the page: ' + s.knob); await calm(`on the page at ${w}`); await look('page-rest-' + w);
    const x = s.pic[0] + s.pic[2] * .83; await wipe(middle(s.knob), [x, s.knob[1] + 22]); s = await state('page'); near(s.line, x, 6, 'on the page at ' + w); assert.equal(await p.run('studio.current()'), ids.wide[1]); await sleep(250); await calm(`pulled on the page at ${w}`); await look('page-half-' + w);
  }
  await letters(100); await p.phone(412, 836); await sleep(200); s = await state('page'); await wipe([100, s.pic[1] + 60], [300, s.pic[1] + 64]); await p.until(`studio.current()==='${ids.wide[0]}'`, 'a swipe turns the page'); await wipe([300, s.pic[1] + 60], [100, s.pic[1] + 64]); await p.until(`studio.current()==='${ids.wide[1]}'`); s = await ready('page'); assert.equal(s.line, null);
  await touch('touchStart', [220, s.pic[1] + 60]); await touch('touchEnd'); await p.until('imagePreview.open', 'a press opens it'); await p.run('imagePreview.close()'); await p.click('#canvasEdit'); await p.until('studio.making()'); assert.equal((await state('page')).seen, false, 'nothing lies there while he writes'); await p.click('#backToLook'); await ready('page', 'and it is back afterwards');
}

// A mouse and the keys, the window that compares two, and the pictures for which there is no line.
export async function second(context) {
  const {p, home, ids, look, calm, state, ready, resting, middle, wipe, drag, near, open, touch, mouse, colours} = curtain(context);
  const shows = `previewJob.id`, both = `document.querySelector('#compareDialog')`, way = `document.querySelector('.compare-pair').dataset.way`; let s;
  await p.size(1440, 900); await p.go(home);
  for (const [w, h] of [[1440, 900], [1920, 1080]]) {
    await p.size(w, h); await open(ids.wide[1]); await ready('large'); await sleep(1500); s = await state('large'); assert.equal(s.line, null); await calm('at rest at ' + w); await look('large-rest-' + w);
    const x = s.pic[0] + s.pic[2] * .83, y = s.pic[1] + s.pic[3] * .26; await drag(middle(s.knob), [x, s.knob[1]]); s = await state('large'); near(s.line, x, 6, 'the line is at the mouse'); await sleep(260); const [a, b] = await colours([s.line - 7, y], [s.line + 7, y]); assert.ok(blue(a) && red(b), `before and after: ${a} and ${b}`); await look('large-half-' + w);
    // The wheel enlarges, and the line stays.
    await p.send('Input.dispatchMouseEvent', {type: 'mouseWheel', x: x - 200, y, deltaX: 0, deltaY: -300}); await sleep(200); const large = await state('large'); assert.ok(large.pic[2] > s.pic[2] * 1.3); near(large.line, s.line, .6, 'the line stays while the wheel turns'); near(large.before[0], large.pic[0], 1.5, 'both together');
    await p.run('previewZoom.reset()'); const [u, v] = middle((await state('large')).knob); await mouse('mouseMoved', u, v, 'none'); for (const n of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', {type, x: u, y: v, button: 'left', clickCount: n}); await resting('large', 'two presses');
    assert.equal(await p.run(`document.querySelector('#previewZoom').value`), 'fit', 'and they enlarge nothing'); await p.run('imagePreview.close()');
    for (const id of [ids.wide[0], ids.wide[1]]) await p.run(`studio.show(data.jobs.find(j=>j.id==='${id}'))`); s = await ready('page'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] * .83, s.knob[1]]); s = await state('page'); near(s.line, s.pic[0] + s.pic[2] * .83, 6, 'on the page'); await sleep(400); assert.equal(await p.run(`!!document.querySelector('dialog[open]')`), false, 'a pull is no press on the picture'); await calm('pulled on the page at ' + w); await look('page-half-' + w);
  }
  // The keys move the line while the handle has them, and turn the picture otherwise.
  await p.size(1440, 900); await open(ids.tall[2]); await ready('large'); await p.run(`document.querySelector('#imagePreview .curtain-knob').focus()`); await p.key('ArrowRight', 39); await p.key('ArrowRight', 39); s = await state('large'); assert.deepEqual([s.now, s.says, await p.run(shows)], [10, '左邊 10% 是改之前', ids.tall[2]], 'the arrows move the line');
  await p.key('End', 35); assert.equal((await state('large')).now, 100); await p.key('Home', 36); await resting('large', 'Home'); await p.key('Enter', 13); assert.equal((await state('large')).line === null, false, 'Enter opens it');
  await p.run(`document.querySelector('#imagePreview .image-preview-frame').focus()`); await p.key('ArrowRight', 39); await p.until(`${shows}==='${ids.tall[1]}'`, 'the arrows turn the picture'); s = await ready('large'); assert.equal(s.line, null);
  // The handle had the keys when a button turned the picture: they go on to the next one, and are not lost.
  await p.run(`document.querySelector('#imagePreview .curtain-knob').focus();turnPreview(-1)`); await p.until(`${shows}==='${ids.tall[2]}'`); await p.key('ArrowRight', 39); await p.until(`${shows}==='${ids.tall[1]}'`, 'the keys still reach the large view');
  // The small pictures and the words below lead to the places.
  await ready('large'); await p.until(`!!document.querySelector('#previewNow canvas')?.width&&!!noctqChange.known('${ids.tall[1]}')`); await p.click('#previewWas'); s = await state('large'); near(s.line, s.pic[0] + s.pic[2] * .83, s.pic[2] * .04, 'the line is in the middle of the place'); assert.deepEqual(await p.run(`[previewWas,previewNow].map(b=>b.getAttribute('aria-pressed'))`), ['true', 'false']);
  await p.click('#previewNow'); await resting('large', 'the finished picture again'); assert.deepEqual(await p.run(`[previewWas,previewNow].map(b=>b.getAttribute('aria-pressed'))`), ['false', 'true']);
  await open(ids.tall[2]); await ready('large'); await p.until(`!!document.querySelector('#previewFrom button.told-kind')`, 'another place'); await p.click('#previewFrom button.told-kind'); s = await state('large'); assert.ok(s.line !== null, 'the words lead there'); await look('large-place'); await p.run('imagePreview.close()');

  // The window that compares two begins with one large picture and the line in the middle.
  const compare = async id => { await p.run(`(()=>{for(const d of document.querySelectorAll('dialog[open]'))d.close();openCompare(data.jobs.find(j=>j.id==='${id}'),null);})()`); await p.until(`${both}.open&&!compareAfter.hidden`); };
  for (const [w, h] of [[1440, 900], [412, 836], [844, 390], [360, 740]]) {
    w > 1000 ? await p.size(w, h) : await p.phone(w, h); await compare(ids.tall[1]); s = await ready('both'); await sleep(200); s = await state('both'); near(s.line, s.pic[0] + s.pic[2] / 2, 1.5, 'it begins in the middle at ' + w); assert.equal(await p.run(way), 'line'); assert.equal(await p.run(`compareBefore.checkVisibility({visibilityProperty:true})`), false, 'one large picture'); await calm('compare at ' + w); await look('compare-' + w);
    const to = [s.pic[0] + s.pic[2] * .7, s.knob[1] + 22]; await (w > 1000 ? drag : wipe)(middle(s.knob), to); near((await state('both')).line, to[0], 6, 'the same line at ' + w);
    await p.click('#compareWays [value=side]'); assert.equal((await state('both')).seen, false); assert.deepEqual(await p.run(`[compareBefore,compareAfter].map(i=>i.checkVisibility({visibilityProperty:true}))`), [true, true]); await calm('side by side at ' + w); await look('compare-side-' + w);
    await p.click('#compareWays [value=diff]'); await sleep(100); const box = await state('both'), [sky, balloon] = await colours([box.pic[0] + box.pic[2] * .3, box.pic[1] + box.pic[3] * .1], [box.pic[0] + box.pic[2] * .83, box.pic[1] + box.pic[3] * .185]); assert.ok(Math.max(...sky) < 12 && Math.max(...balloon) > 60, `only the difference: ${sky} and ${balloon}`); await calm('the difference at ' + w); await look('compare-diff-' + w);
    await p.click('#compareWays [value=line]'); assert.equal((await state('both')).seen, true); await p.run(`${both}.close()`); await p.until(`!${both}.open`);
  }
  await p.touch(false); await p.size(1440, 900);

  // Another shape: nothing on the picture, and both side by side. A few points more or less are laid as the engine laid them.
  await open(ids.other[0]); await sleep(900); assert.equal((await state('large')).seen, false, 'another shape has no line'); await p.click('#previewWas'); assert.equal(await p.run('previewBefore.hidden'), false, 'the button shows all of the one before, as it did'); await p.click('#previewNow'); await compare(ids.other[0]); await sleep(200); assert.deepEqual([await p.run(way), await p.run('compareWays.hidden'), (await state('both')).seen], ['side', true, false]); assert.match(await p.run('compareStatus.textContent'), /尺寸不同/); await calm('another shape'); await look('compare-other');
  await open(ids.other[1]); s = await ready('large'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] / 2, s.knob[1]]); s = await state('large'); for (const n of [0, 1, 2, 3]) near(s.before[n], s.pic[n], 1, 'laid to the size of the new one');
  // Cut out: at the right of the line there is no ground any more.
  await open(ids.tall[3]); s = await ready('large'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] / 2, s.knob[1]]); s = await state('large'); await sleep(300); { const y = s.pic[1] + s.pic[3] * .1, [a, b] = await colours([s.line - 40, y], [s.line + 40, y]); assert.ok(blue(a) && Math.max(...b) - Math.min(...b) < 12, `the sky and the board: ${a} and ${b}`); } await look('cut-out');
  // Refined: the soft one and the sharp one, laid on one another.
  await open(ids.sharp[1]); s = await ready('large'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] * .4, s.knob[1]]); await p.pick('#previewZoom', '100'); await sleep(400); s = await state('large'); near(s.before[2], s.pic[2], 1.5, 'the smaller one is as large'); assert.equal(s.src, '/reference/' + ids.sharp[1], 'enlarged it is the picture itself'); await look('refined'); await p.run('imagePreview.close()');
  // The picture before is gone: no handle and no word about it.
  assert.deepEqual(p.problems, []); await open(ids.wide[2]); await sleep(1200); assert.deepEqual([(await state('large')).seen, await p.run(`document.querySelector('#toast').checkVisibility()`)], [false, false]); await p.run('imagePreview.close()'); await p.run(`studio.show(data.jobs.find(j=>j.id==='${ids.wide[2]}'))`); await sleep(800); assert.equal((await state('page')).seen, false);
  assert.ok(p.problems.every(x => /404/.test(x) && x.includes(ids.wide[2])), 'only the file that is missing: ' + p.problems.join()); p.problems.length = 0;
  // Turning asks for nothing more. The picture before comes when it is quiet, and a larger one when the handle is touched.
  await open(ids.tall[3]); await p.run('performance.clearResourceTimings()'); const asked = `performance.getEntriesByType('resource').map(e=>e.name).filter(n=>/of=reference/.test(n)&&/w=640/.test(n)||/\\/reference\\//.test(n)).map(n=>new URL(n).pathname.split('/').pop())`;
  await p.run('turnPreview(1);turnPreview(1);turnPreview(-1)'); await sleep(120); assert.deepEqual(await p.run(asked), [], 'nothing while he turns'); await ready('large'); assert.deepEqual(await p.run(asked), [await p.run(shows)], 'then only that of the picture he stays at');
}
