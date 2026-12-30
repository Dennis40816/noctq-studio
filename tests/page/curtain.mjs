// The line over a changed picture: with a finger, with the mouse and with the keys, in the large view, on the page and in the window that compares two. See board_ui/curtain.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {sleep} from './driver.mjs';
import {OVERLAPS, SMALL} from './phones.mjs';

export function curtain({p, home, folder}) {
  const ids = JSON.parse(fs.readFileSync(path.join(folder, 'changed.json'), 'utf8'));
  const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `curtain-${name}.png`)); } };
  const calm = async where => assert.deepEqual([...await p.run(OVERLAPS), ...await p.run('innerWidth>1000') ? [] : await p.run(SMALL)], [], where);
  const frames = {large: '#imagePreview .image-preview-frame', page: '#canvasFrame', both: '#compareDialog figure:last-of-type>.compare-track'};
  // Where things stand on the screen. line: null while it is at rest. pic: the picture after, as it is drawn.
  const state = frame => p.run(`(()=>{const box=document.querySelector('${frames[frame]}'),layer=box.querySelector('.curtain'),knob=layer.querySelector('.curtain-knob'),seen=!layer.hidden&&knob.checkVisibility({visibilityProperty:true}),r=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];},photo=[...box.children].find(e=>e.localName==='img'),drawn=e=>{const l=lies(e);return [l.x-l.w/2,l.y-l.h/2,l.w,l.h];},before=layer.querySelector('.curtain-was>img');
    return {seen,knob:seen?r(knob):null,line:seen&&layer.classList.contains('off')?r(layer.querySelector('.curtain-line'))[0]+1:null,now:+knob.getAttribute('aria-valuenow'),says:knob.getAttribute('aria-valuetext'),pic:drawn(photo),before:seen&&layer.classList.contains('off')?drawn(before):null,
      names:seen&&layer.classList.contains('off')?[...layer.querySelectorAll('.curtain-name>span')].filter(n=>n.checkVisibility()).map(n=>[n.textContent,...r(n),n.offsetTop<n.parentElement.clientHeight]):[],marks:[...layer.querySelectorAll('.curtain-marks>i')].map(r),src:before.getAttribute('src'),focus:knob===document.activeElement};})()`);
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
  // A part of the picture on the screen: x, y, width in parts of its width, and as high as it is wide.
  const spot = (pic, x, y, w = .1) => [pic[0] + x * pic[2], pic[1] + y * pic[3], w * pic[2], w * pic[2]], clear = (a, b) => a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1];
  const spread = async (a, b, c, d, then = async () => { }) => { await touch('touchStart', a); await touch('touchStart', a, b); for (let i = 1; i <= 8; i++) { await touch('touchMove', ...[[a, c], [b, d]].map(([from, to]) => from.map((v, k) => v + (to[k] - v) * i / 8))); await sleep(16); } await then(); await touch('touchEnd'); await sleep(350); };
  const tap = async at => { await touch('touchStart', at); await touch('touchEnd'); };
  const page = async (...all) => { for (const id of all) await p.run(`studio.show(data.jobs.find(j=>j.id==='${id}'))`); };
  return {p, home, ids, look, calm, frames, state, ready, resting, touch, mouse, middle, wipe, drag, near, open, letters, colours, spot, clear, spread, tap, page};
}
const red = ([r, g, b]) => r > 200 && g < 110 && b < 110, blue = ([r, g, b]) => b > 190 && r < 180;

// A finger. At rest the finished picture is whole, the handle alone moves the line, and everything else a finger does on a picture stays as it was.
export async function first(context) {
  const {p, home, ids, look, calm, state, ready, resting, middle, wipe, near, open, letters, touch, colours, tap} = curtain(context);
  const shows = `previewJob.id`;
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
    assert.deepEqual(s.names.map(n => n[0]), ['改之前', '改之後']); for (const n of s.names) if (n[5]) assert.ok(n[0] === '改之前' ? n[1] + n[3] <= s.line + 1 : n[1] >= s.line - 1, 'each name on its side'); await calm('pulled, ' + at); await look('half-' + name);
    // To the end: the picture before is whole, and the handle stays in reach.
    await wipe(middle(s.knob), [s.pic[0] + s.pic[2] + 40, knob[1]]); s = await state('large'); near(s.line, s.pic[0] + s.pic[2], 1, 'the line reaches the end, ' + at); assert.ok(s.knob[0] + s.knob[2] <= w - 24, `and the handle does not: ${s.knob} ${at}`); assert.equal(s.now, 100);
    // Back to its edge it rests. Two presses do the same.
    await wipe(middle(s.knob), [s.pic[0] - 10, knob[1]]); await resting('large', 'pulled back it is at rest, ' + at);
    s = await state('large'); await tap(middle(s.knob)); await p.until('previewCurtain.off()', 'one press opens it, ' + at); s = await state('large'); near(s.line, s.pic[0] + s.pic[2] / 2, 2, 'to the middle, ' + at); await sleep(350); await tap(middle(s.knob)); await sleep(60); await tap(middle((await state('large')).knob)); await resting('large', 'two presses bring it back, ' + at);
    await p.run('imagePreview.close()'); await p.until('!imagePreview.open');
  }
  await letters(100); await p.phone(412, 836);

  // A swipe beside the handle turns, and the next picture is at rest. So does one while the line is somewhere.
  await open(ids.tall[1]); let s = await ready('large'); await wipe(middle(s.knob), [250, s.knob[1]]); assert.equal((await state('large')).line === null, false);
  s = await state('large'); await wipe([120, 200], [320, 206], async () => { const on = await state('large'); assert.ok(on.pic[0] - s.pic[0] > 100, 'the picture follows the finger'); near(on.line - s.line, on.pic[0] - s.pic[0], 2, 'and the line goes with it'); }); await p.until(`${shows}==='${ids.tall[0]}'`, 'to the right is the earlier one'); assert.equal((await state('large')).seen, false, 'a new picture has nothing before it');
  await wipe([320, 200], [110, 206]); await p.until(`${shows}==='${ids.tall[1]}'`, 'and back'); s = await ready('large'); assert.equal(s.line, null, 'every picture begins at rest');
  // Held still, all of it is the one before.
  await touch('touchStart', [200, 300]); await p.until('!previewBefore.hidden', 'held still'); await touch('touchEnd'); assert.deepEqual(await p.run(`[previewBefore.hidden,imagePreview.open]`), [true, true]);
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

// What the handle and the names must not hide, and what is meant for the picture although it begins on the handle.
export async function third(context) {
  const {p, home, ids, look, calm, state, ready, resting, middle, wipe, drag, near, open, letters, spot, clear, spread, tap, page} = curtain(context);
  const shows = 'previewJob.id', move = seen => p.send('Emulation.setEmulatedMedia', {features: seen ? [{name: 'prefers-reduced-motion', value: 'no-preference'}] : []}), known = id => p.until(`!!noctqChange.known('${id}')`, 'the places are known'); let s;
  await p.phone(412, 836); await p.go(home);
  for (const [w, h, scale] of [[412, 836, 100], [360, 740, 130], [844, 390, 100], [1440, 900, 100]]) {
    const at = `at ${w}x${h} ${scale}`; w > 1000 ? (await p.touch(false), await p.size(w, h)) : await p.phone(w, h); await letters(scale);
    // A small thing just where the handle would stand: the button leads to it, and it is free.
    await open(ids.small[1]); await ready('large'); await known(ids.small[1]); await p.click('#previewWas'); s = await state('large'); const ball = spot(s.pic, .45, .69);
    near(s.line, ball[0] + ball[2] / 2, s.pic[2] * .03, 'the line goes through the ball ' + at); assert.ok(clear(s.knob, ball), `the handle hides nothing of it ${at}: ${s.knob} and ${ball}`); await calm('at the ball ' + at); await look('ball-' + w);
    await open(ids.small[2]); s = await ready('large'); assert.ok(s.line === null && clear(s.knob, spot(s.pic, .06, .69)), `nor does it at rest ${at}: ${s.knob} and ${spot(s.pic, .06, .69)}`); await look('ball-rest-' + w);
    // The names give way to what changed in the upper corners, each on its side.
    await open(ids.corner[1]); s = await ready('large'); await p.run(`document.querySelector('#imagePreview .curtain-knob').focus()`); await p.key('Enter', 13); await p.until('previewCurtain.off()'); s = await state('large'); near(s.line, s.pic[0] + s.pic[2] / 2, 2, 'the line is in the middle ' + at);
    for (const [name, ...box] of s.names) { assert.ok(box[4] && [spot(s.pic, .87, .02), spot(s.pic, .03, .02)].every(b => clear(box, b)), `${name} hides nothing ${at}: ${box}`); assert.ok(box[1] >= s.pic[1] && box[1] + box[3] <= s.pic[1] + s.pic[3] && clear(box, s.knob), `and lies on the picture, beside the handle ${at}: ${box}`); }
    await calm('the names ' + at); await look('corners-' + w); await p.run('imagePreview.close()'); await p.until('!imagePreview.open');
  }
  await letters(100); await p.phone(412, 836);

  // A finger that goes up or down is meant for the picture, also when it came down on the handle. The line stays where it is.
  for (const pulled of [null, 202]) {
    await open(ids.tall[1]); s = await ready('large'); if (pulled) await wipe(middle(s.knob), [pulled, s.knob[1] + 22]); s = await state('large'); const [x, y] = middle(s.knob), {line} = s;
    await wipe([x, y], [x + 6, y + 50]); s = await state('large'); assert.deepEqual([s.line, await p.run('imagePreview.open')], [line, true], 'a short way down changes nothing'); await wipe([x, y], [x + 20, y + 230]); await p.until('!imagePreview.open', 'down closes the view, the line ' + (pulled ? 'was pulled' : 'was at rest'));
  }
  await open(ids.tall[1]); s = await ready('large'); { const [x, y] = middle(s.knob); await wipe([x, y], [x + 120, y - 60]); const now = await state('large'); near(now.line, x + 120, 6, 'a slanting pull is still a pull'); near(middle(now.knob)[1], y - 60, 4, 'and the handle goes along, up and down too'); }
  // Two quick presses on the resting handle do nothing to the picture. One brings the line to the middle.
  await move(true); for (const gap of [60, 160]) { await open(ids.tall[1]); s = await ready('large'); await tap(middle(s.knob)); await sleep(gap); await tap(middle(s.knob)); await sleep(900); assert.deepEqual([(await state('large')).line, await p.run(`[document.querySelector('#previewZoom').value,imagePreview.classList.contains('bare')]`)], [null, ['fit', false]], `two presses, ${gap} ms`); }
  await tap(middle(s.knob)); await sleep(900); s = await state('large'); near(s.line, s.pic[0] + s.pic[2] / 2, 2, 'one press'); await move(false); await tap(middle(s.knob)); await sleep(60); await tap(middle(s.knob)); await resting('large'); await sleep(500); assert.equal(await p.run(`imagePreview.classList.contains('bare')`), false, 'the second press is none on the picture, though the handle has left');
  // Enlarged, such a stroke pushes the picture.
  await wipe(middle((await state('large')).knob), [210, 500]); await spread([150, 300], [250, 300], [60, 260], [340, 340]); s = await state('large'); { const [x, y] = middle(s.knob); await wipe([x, y], [x + 4, y - 90]); const now = await state('large'); assert.ok(s.pic[1] - now.pic[1] > 50, `it goes up with the finger: ${s.pic[1]} and ${now.pic[1]}`); near(now.line, s.line, .6, 'under the line'); }
  await p.run('imagePreview.close()'); await p.until('!imagePreview.open');

  // On the page the same stroke moves the page along, and two fingers take the line with them to the large view.
  await page(ids.tall[1]); s = await ready('page'); await p.until(`document.querySelector('#desktop').matches('.goes-on')`, 'the page goes on below the picture'); { const [x, y] = middle(s.knob); await wipe([x, y], [x + 4, y - 170]); await p.until(`document.querySelector('#desktop').scrollTop>60`, 'the page moves'); assert.equal((await state('page')).line, null); await p.run(`document.querySelector('#desktop').scrollTop=0`); }
  await page(ids.wide[1]); s = await ready('page'); await sleep(300); await wipe(middle(s.knob), [202, s.knob[1] + 22]); s = await state('page'); near(s.line, 202, 6, 'the line on the page'); { const y = s.pic[1] + 60, down = []; await spread([150, y], [250, y], [80, y - 20], [330, y + 30], async () => { await sleep(120); down.push(await state('large')); }); const now = await state('large'); near(down[0].line, s.line, 1.5, 'it is there while the fingers are down'); near(now.line, s.line, 1.5, 'and stays'); assert.ok(now.pic[2] > s.pic[2] * 1.4); near(now.before[0], now.pic[0], 1.5, 'both pictures as one'); await look('taken'); }
  await p.run('imagePreview.close()'); await p.until('!imagePreview.open'); near((await state('page')).line, s.line, .6, 'the page kept its own');

  // On its side a phone shows an enlarged picture up to the edge of the screen, and the line goes that far too. Small again it is at rest when it came out at the edge.
  await p.phone(844, 390); await open(ids.tall[1]); s = await ready('large'); await spread([230, 190], [290, 190], [110, 160], [410, 220]); s = await state('large'); assert.ok(s.pic[0] + s.pic[2] > 640, 'it goes on beyond its frame: ' + s.pic); await wipe(middle(s.knob), [600, s.knob[1] + 22]); s = await state('large'); near(s.line, 600, 6, 'the line follows'); assert.ok(s.names.every(n => n[5]) && s.knob[0] > 560, 'with its handle and both names: ' + JSON.stringify(s.names)); await calm('beyond the frame'); await look('beyond');
  await wipe(middle(s.knob), [92, s.knob[1] + 22]); near((await state('large')).line, 92, 6); await p.click('#imagePreview .zoom-sign'); await resting('large', 'small again it is at rest'); assert.deepEqual(await p.run(`[previewWas,previewNow].map(b=>b.getAttribute('aria-pressed'))`), ['false', 'true']);
  // A very narrow picture: a short pull opens it, and back at the edge it rests.
  await open(ids.strip[1]); s = await ready('large'); { const [x, y] = middle(s.knob); await wipe([x, y], [x + 19, y]); s = await state('large'); assert.ok(s.line !== null && s.line - s.pic[0] > 12, 'it stays: ' + s.line); await wipe(middle(s.knob), [s.pic[0] - 10, y]); await resting('large', 'and goes back'); } await p.run('imagePreview.close()'); await p.until('!imagePreview.open');

  // A mouse that pulls takes no keys: what is typed still goes to the words, and the arrows still turn the picture.
  await p.touch(false); await p.size(1440, 900); await p.go(home); await page(ids.wide[0], ids.wide[1]); s = await ready('page'); assert.equal(await p.run('document.activeElement===prompt'), true, 'a computer writes at once'); await sleep(300); s = await state('page'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] * .5, s.knob[1] + 22]); near((await state('page')).line, s.pic[0] + s.pic[2] * .5, 6, 'pulled'); await p.send('Input.insertText', {text: '加一隻貓'}); await p.until(`prompt.value.endsWith('加一隻貓')`, 'the words arrive'); await p.run(`prompt.value='';prompt.dispatchEvent(new Event('input',{bubbles:true}));studio.make(false)`);
  await open(ids.tall[2]); s = await ready('large'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] * .5, s.knob[1] + 90]); s = await state('large'); near(middle(s.knob)[1], s.pic[1] + s.pic[3] * .72 + 68, 40, 'the mouse moves the handle down as well'); await p.key('ArrowLeft', 37); await p.until(`${shows}==='${ids.tall[1]}'`, 'the arrow turns the picture'); assert.equal((await ready('large')).line, null);
  // Two places one above the other: the words lead from one to the next, and its frame stands out.
  await open(ids.tall[2]); await ready('large'); await p.until(`!!document.querySelector('#previewFrom button.told-kind')`, 'another place'); await p.click('#previewWas'); await p.click('#previewFrom button.told-kind'); { const [near_, far] = await p.run(`(all=>['here','rest'].map(k=>all.filter(i=>i.matches('.here')===(k==='here')).map(i=>i.getBoundingClientRect().top)))([...document.querySelectorAll('#imagePreview .curtain-marks.points>i')])`); assert.ok(near_.length === 1 && far.length >= 1 && near_[0] < Math.min(...far), `the roof stands out, not the ground: ${near_} and ${far}`); await look('roof'); }
  // The frames are as thin on an enlarged picture as on a whole one.
  await p.pick('#previewZoom', '200'); await sleep(300); assert.ok(await p.run(`[...document.querySelectorAll('#imagePreview .curtain-marks>i')].every(i=>Math.abs(i.getBoundingClientRect().width-i.offsetWidth)<1&&parseFloat(getComputedStyle(i).borderTopWidth)<2)`), 'nothing makes them thicker'); await p.run('imagePreview.close()'); await p.until('!imagePreview.open');

  // Two versions with long names, laid on one another: both can be read in every way of comparing, and the window stays as it is.
  for (const [w, h, scale] of [[1440, 900, 100], [844, 390, 100], [412, 836, 100], [360, 740, 130]]) {
    w > 1000 ? (await p.touch(false), await p.size(w, h)) : await p.phone(w, h); await letters(scale); await p.run(`(([a,b])=>openCompare({reference_url:a.result.url,before:a.result,result:b.result},null,['夏天去北海道旅行的照片 · 第 12 張','成品 · 第 1 張']))(['${ids.tall[0]}','${ids.tall[1]}'].map(id=>data.jobs.find(j=>j.id===id)))`); s = await ready('both');
    assert.deepEqual([s.says, await p.run(`document.querySelector('#compareDialog .curtain-knob').title`)], ['左邊 50% 是夏天去北海道旅行的照片 · 第 12 張', '拉動看另一張']); const stands = () => p.run(`['.image-preview-head','.compare-tools'].map(q=>(r=>[r.y,r.height])(document.querySelector('#compareDialog '+q).getBoundingClientRect())).flat().map(Math.round)`), before = await stands();
    for (const way of ['line', 'side', 'diff']) {
      await p.click(`#compareWays [value=${way}]`); await sleep(120); assert.deepEqual(await stands(), before, `${way}: the head and the buttons stay at ${w}`);
      const seen = await p.run(`(all=>all.map(n=>{const r=n.getBoundingClientRect(),e=document.querySelector('.compare-pair').getBoundingClientRect(),shown=n.checkVisibility({visibilityProperty:true});return [n.textContent,shown&&r.width>0&&r.left>=e.left-1&&r.right<=e.right+1&&r.bottom<=innerHeight];}))([...compareLeft.children,...compareRight.children,compareNote])`);
      assert.deepEqual(seen.filter(([text, on]) => text && on).map(([text]) => text), way === 'diff' ? ['黑色代表畫面相同'] : ['夏天去北海道旅行的照片', ' · 第 12 張', '成品', ' · 第 1 張'], `${way} at ${w}`); await calm(`${way} with long names at ${w}`); await look(`named-${way}-${w}`);
    }
    await p.run(`document.querySelector('#compareDialog').close()`); await p.until(`!document.querySelector('#compareDialog').open`);
  }
  await letters(100);
}

// Answers that come late, not at once, or never. A relay between the page and the workbench holds them back.
export async function fourth(context) {
  const {p, home, ids, look, calm, state, ready, middle, drag, near, open, touch, page} = curtain(context), held = {late: null, wait: 0, broken: null, until: 0, asked: []};
  const relay = http.createServer((q, r) => {
    held.asked.push(q.url); if (held.broken?.test(q.url) && Date.now() < held.until) return q.socket.destroy();
    setTimeout(() => { const on = http.request({host: '127.0.0.1', port: context.board, path: q.url, method: q.method, headers: {...q.headers, host: '127.0.0.1:' + context.board, ...(q.headers.origin ? {origin: 'http://127.0.0.1:' + context.board} : {})}}, a => { r.writeHead(a.statusCode, a.headers); a.pipe(r); }); on.on('error', () => r.destroy()); q.pipe(on); }, held.late?.test(q.url) ? held.wait : 0);
  });
  await new Promise(ok => relay.listen(0, '127.0.0.1', ok)); const small = /\/api\/thumb\/[a-f0-9]+\?of=reference&w=640/, all = () => Object.assign(held, {late: null, wait: 0, broken: null, until: 0}); let s;
  await p.phone(412, 836); await p.go(`http://127.0.0.1:${relay.address().port}/`);
  // The picture itself comes later than the one before it. The handle is there all the same.
  Object.assign(held, {late: /\?w=(?!640)\d+|^\/image\//, wait: 900}); await page(ids.wide[1]); await sleep(500); assert.equal((await state('page')).seen, false, 'nothing without the picture'); await ready('page', 'the handle after a picture that came late'); all();
  // 之前 is pressed before the line can be there: all of the picture before lies over it, and then the line takes its place.
  Object.assign(held, {late: small, wait: 1200}); await open(ids.tall[1]); await p.click('#previewWas'); await p.until('!previewBefore.hidden', 'all of the one before'); assert.equal((await state('large')).seen, false); await p.until('previewBefore.hidden&&previewCurtain.off()', 'then the line'); s = await state('large'); near(s.line, s.pic[0] + s.pic[2] * .83, s.pic[2] * .04, 'at the place that changed'); assert.deepEqual(await p.run(`[previewWas,previewNow].map(b=>b.getAttribute('aria-pressed'))`), ['true', 'false']); await look('early');
  // The key does the same only as long as it is down.
  await p.run('imagePreview.close()'); await open(ids.tall[2]); await p.send('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86}); await p.until('!previewBefore.hidden', 'V'); await ready('large'); await sleep(300); assert.deepEqual([await p.run('previewBefore.hidden'), (await state('large')).line], [false, null], 'the line waits'); await p.send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86}); await p.until('previewBefore.hidden'); all(); await p.run('imagePreview.close()');
  // A line that breaks for a moment: it is asked for again.
  assert.deepEqual(p.problems, []); Object.assign(held, {broken: small, until: Date.now() + 1500}); await open(ids.small[1]); await sleep(1200); assert.equal((await state('large')).seen, false, 'it did not come'); await ready('large', 'it comes by itself'); assert.ok(p.problems.length && p.problems.every(x => /Failed to load/.test(x)), 'only the line that broke: ' + p.problems.join()); p.problems.length = 0; all(); await p.run('imagePreview.close()');
  // The picture before is gone for good. Nothing offers it, neither the buttons nor a finger that rests, and the window that compares shows what is there.
  await open(ids.wide[2]); await p.until('previewDuo.hidden', 'no 之前 and 之後'); await calm('a picture that lost the one before'); await look('lost'); await touch('touchStart', [200, 300]); await sleep(600); assert.equal(await p.run('previewBefore.hidden'), true); await touch('touchEnd'); await p.run('imagePreview.close()');
  await page(ids.wide[2]); await p.until(`!canvasPhoto.hidden&&canvasPhoto.naturalWidth>0`); s = await state('page'); await touch('touchStart', [200, s.pic[1] + 60]); await sleep(600); assert.equal(await p.run('beforePeek.hidden'), true); await touch('touchEnd'); await sleep(400); await p.run(`for(const d of document.querySelectorAll('dialog[open]'))d.close()`);
  const compare = id => p.run(`openCompare(data.jobs.find(j=>j.id==='${id}'),null)`), way = `document.querySelector('.compare-pair').dataset.way`; await compare(ids.wide[2]); await p.until(`!compareAfter.hidden&&/讀不到「改之前」/.test(compareStatus.textContent)`, 'the finished one is there'); assert.deepEqual(await p.run(`[${way},compareBefore.hidden,compareWays.hidden,compareAfter.checkVisibility({visibilityProperty:true})]`), ['one', true, true, true]); await calm('only one of two'); await look('compare-lost'); await p.run(`document.querySelector('#compareDialog').close()`);
  held.asked.length = 0; await open(ids.wide[2]); await sleep(900); assert.deepEqual([await p.run('previewDuo.hidden'), held.asked.filter(u => /reference/.test(u))], [true, []], 'nobody asks for it again'); await p.run('imagePreview.close()');
  assert.ok(p.problems.every(x => /404/.test(x) && x.includes(ids.wide[2])), 'only the file that is missing: ' + p.problems.join()); p.problems.length = 0;
  // The window that compares opens as it stays: one large picture, also while both are on their way.
  for (const [w, h] of [[412, 836], [1440, 900]]) {
    w > 1000 ? (await p.touch(false), await p.size(w, h)) : await p.phone(w, h); Object.assign(held, {late: /^\/(?:reference|image)\//, wait: 700}); const stands = () => p.run(`['.image-preview-head','.compare-tools','figure:last-of-type>.compare-track'].map(q=>(r=>[r.y,r.height])(document.querySelector('#compareDialog '+q).getBoundingClientRect())).flat().map(Math.round)`);
    await compare(ids.tall[1]); await sleep(150); assert.equal(await p.run(way), 'line'); const before = await stands(); await look('opening-' + w); await ready('both'); assert.deepEqual(await stands(), before, 'nothing moves when they come, at ' + w); await p.run(`document.querySelector('#compareDialog').close()`); await p.until(`!document.querySelector('#compareDialog').open`); all();
  }
  // Enlarging alone asks for nothing more. The first pull asks for the picture itself, and not for small ones to find the places.
  await open(ids.corner[1]); s = await ready('large'); await sleep(900); held.asked.length = 0; await p.send('Input.dispatchMouseEvent', {type: 'mouseWheel', x: s.pic[0] + s.pic[2] / 2, y: 250, deltaX: 0, deltaY: -300}); await sleep(500); const before = () => held.asked.filter(u => /^\/reference\/|of=reference/.test(u)); assert.deepEqual(before(), [], 'enlarged, and nobody pulled'); s = await state('large'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] * .5, s.knob[1] + 22]); await sleep(500); assert.deepEqual(before(), ['/reference/' + ids.corner[1]], 'the picture itself, once'); assert.equal((await state('large')).src, '/reference/' + ids.corner[1]); await p.run('imagePreview.close()');
  await p.go(home); relay.closeAllConnections(); relay.close();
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
  await p.run(`document.querySelector('#imagePreview .image-preview-frame').focus()`); await p.key('ArrowLeft', 37); await p.until(`${shows}==='${ids.tall[1]}'`, 'the arrows turn the picture'); s = await ready('large'); assert.equal(s.line, null);
  // The handle had the keys when a button turned the picture: they go on to the next one, and are not lost.
  await p.run(`document.querySelector('#imagePreview .curtain-knob').focus();turnPreview(1)`); await p.until(`${shows}==='${ids.tall[2]}'`); await p.key('ArrowLeft', 37); await p.until(`${shows}==='${ids.tall[1]}'`, 'the keys still reach the large view');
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
  // Closed and opened again at once, before the browser has said that it closed: the line is in the middle again, not where it was left.
  await compare(ids.tall[1]); s = await ready('both'); const left = s.pic[0] + s.pic[2] * .7; await drag(middle(s.knob), [left, s.knob[1] + 22]); near((await state('both')).line, left, 6, 'the line was moved'); await compare(ids.tall[1]); s = await ready('both'); await sleep(200); s = await state('both'); near(s.line, s.pic[0] + s.pic[2] / 2, 1.5, 'it begins in the middle again'); await p.run(`${both}.close()`); await p.until(`!${both}.open`);

  // Another shape: nothing on the picture, and both side by side. A few points more or less are laid as the engine laid them.
  await open(ids.other[0]); await sleep(900); assert.equal((await state('large')).seen, false, 'another shape has no line'); await p.click('#previewWas'); await p.until('!previewBefore.hidden', 'the button shows all of the one before, as it did'); await p.click('#previewNow'); await compare(ids.other[0]); await sleep(200); assert.deepEqual([await p.run(way), await p.run('compareWays.hidden'), (await state('both')).seen], ['side', true, false]); assert.match(await p.run('compareStatus.textContent'), /尺寸不同/); await calm('another shape'); await look('compare-other');
  await open(ids.other[1]); s = await ready('large'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] / 2, s.knob[1]]); s = await state('large'); for (const n of [0, 1, 2, 3]) near(s.before[n], s.pic[n], 1, 'laid to the size of the new one');
  // Cut out: at the right of the line there is no ground any more.
  await open(ids.tall[3]); s = await ready('large'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] / 2, s.knob[1]]); s = await state('large'); await sleep(300); { const y = s.pic[1] + s.pic[3] * .1, [a, b] = await colours([s.line - 40, y], [s.line + 40, y]); assert.ok(blue(a) && Math.max(...b) - Math.min(...b) < 12, `the sky and the board: ${a} and ${b}`); } await look('cut-out');
  // Refined: the soft one and the sharp one, laid on one another.
  await open(ids.sharp[1]); s = await ready('large'); await drag(middle(s.knob), [s.pic[0] + s.pic[2] * .4, s.knob[1]]); await p.pick('#previewZoom', '100'); await sleep(400); s = await state('large'); near(s.before[2], s.pic[2], 1.5, 'the smaller one is as large'); assert.equal(s.src, '/reference/' + ids.sharp[1], 'enlarged it is the picture itself'); await look('refined'); await p.run('imagePreview.close()');
  // The picture before is gone: no handle and no word about it.
  assert.deepEqual(p.problems, []); await open(ids.wide[2]); await sleep(1200); assert.deepEqual([(await state('large')).seen, await p.run(`document.querySelector('#toast').checkVisibility()`)], [false, false]); await p.run('imagePreview.close()'); await p.run(`studio.show(data.jobs.find(j=>j.id==='${ids.wide[2]}'))`); await sleep(800); assert.equal((await state('page')).seen, false);
  assert.ok(p.problems.every(x => /404/.test(x) && x.includes(ids.wide[2])), 'only the file that is missing: ' + p.problems.join()); p.problems.length = 0;
  // Turning asks for nothing more. The picture before comes when it is quiet, and a larger one when the handle is touched.
  await open(ids.small[2]); await p.run('performance.clearResourceTimings()'); const asked = `performance.getEntriesByType('resource').map(e=>e.name).filter(n=>/of=reference/.test(n)&&/w=640/.test(n)||/\\/reference\\//.test(n)).map(n=>new URL(n).pathname.split('/').pop())`;
  await p.run('turnPreview(-1);turnPreview(-1);turnPreview(1)'); await sleep(120); assert.deepEqual(await p.run(asked), [], 'nothing while he turns'); await ready('large'); assert.deepEqual(await p.run(asked), [await p.run(shows)], 'then only that of the picture he stays at');
}
