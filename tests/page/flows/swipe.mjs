import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, shown, text, p, phones, make} from '../kit.mjs';

export default {
  // Looking at pictures with a finger: a tap makes one large, a wipe goes on to the next, and the way back is the button of the phone.
  async swipe() {
    await p.phone(390, 844); await p.go(HOME);
    const touch = (type, ...points) => p.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y], id) => ({x, y, id}))});
    const press = at => Promise.all([touch('touchStart', at), touch('touchEnd')]);
    const middle = e => p.run(`(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelector(${JSON.stringify(e)}).getBoundingClientRect())`), tap = async e => { await press(await middle(e)); await sleep(120); };
    const wipe = async (from, to) => { await touch('touchStart', from); for (let i = 1; i <= 6; i++) await touch('touchMove', from.map((v, k) => v + (to[k] - v) * i / 6)); await touch('touchEnd'); await sleep(120); };
    const left = () => wipe([300, 150], [110, 156]), right = () => wipe([90, 150], [290, 146]), open = `document.querySelector('#imagePreview').open`, large = `document.querySelector('#imagePreviewPhoto')`, at = `data.jobs.findIndex(j=>j.id===studio.current())`, zoom = `document.querySelector('#previewZoom').value`;
    const seen = n => p.until(`${open}&&${text('#imagePreviewSize')}.endsWith('${n} / 3')&&!${large}.hidden&&${large}.naturalWidth>0`, 'the large picture ' + n);
    for (const words of ['a red fox', 'a green teapot', 'a blue boat']) await make(words);
    // On the canvas.
    assert.equal(await p.run(at), 0); await left(); assert.equal(await p.run(at), 1, 'a wipe to the left goes on'); await right(); assert.equal(await p.run(at), 0, 'and to the right back'); await right(); assert.equal(await p.run(at), 0, 'there is nothing before the first');
    await p.until(`!document.querySelector('#canvasPhoto').hidden&&document.querySelector('#canvasPhoto').naturalWidth>0`); await tap('#canvasPhoto'); await seen(1);
    assert.deepEqual(await p.run(`(r=>[r.x,r.y,r.width,r.height])(document.querySelector('#imagePreview').getBoundingClientRect())`), [0, 0, 390, 844], 'the picture has the whole screen');
    // Nothing but the picture, so it can be shown to somebody. One touch brings what can be done with it.
    const controls = `document.querySelector('#previewDeeds').checkVisibility({visibilityProperty:true})`; assert.equal(await p.run(controls), false, 'only the picture'); await press([195, 420]); await p.until(controls, 'a touch brings the rest');
    await phones('large'); await p.phone(390, 844); await sleep(150);
    await left(); await seen(2); assert.equal(await p.run(at), 1, 'the canvas goes along'); await left(); await seen(3); await left(); await seen(3); await right(); await seen(2);
    // Two fingers, and two taps. Then a finger moves the picture and turns no page.
    await touch('touchStart', [180, 400], [210, 400]); for (let i = 1; i <= 8; i++) await touch('touchMove', [180 - i * 8, 400], [210 + i * 8, 400]); await touch('touchEnd');
    assert.ok(await p.run(`new DOMMatrix(getComputedStyle(${large}).transform).a`) > 3, 'larger'); await left(); await seen(2);
    await sleep(400); await press([195, 420]); await sleep(60); await press([195, 420]); await p.until(`${zoom}==='fit'`, 'two taps: all of it'); await sleep(400);
    // What can be done with it is below.
    await tap('#previewStar'); await p.until(`data.jobs[1].starred===true`, 'a favourite');
    await tap('#previewInfo'); await p.until(`!${open}&&!document.querySelector('#info').hidden`, 'what was asked for'); assert.equal(await p.run(at), 1);
    await p.key('Escape', 27); await p.until(`document.querySelector('#info').hidden`, 'the way back closes the panel');
    await tap('#canvasPhoto'); await seen(2); await wipe([200, 300], [205, 520]); await p.until(`!${open}`, 'a pull downwards puts it away');
    // The library stays where it is behind the picture, and no keyboard comes up.
    const library = async () => { await tap('#moreOpen'); await tap('#historyToggle'); };
    await library(); await p.until(`!document.querySelector('#history').hidden&&document.querySelectorAll('#jobs .job').length===3`); assert.notEqual(await p.run('document.activeElement.id'), 'search', 'the keyboard stays away');
    await tap('#jobs .job:nth-child(1) .preview'); await seen(1); await left(); await seen(2); assert.equal(await p.run(at), 1); await left(); await seen(3); assert.equal(await p.run(at), 1, 'only looked at'); await wipe([200, 300], [205, 520]); await p.until(`!${open}`); assert.equal(await p.run(`document.querySelector('#history').hidden`), false, 'back in the library');
    // One less, and it can be brought back from the same place.
    await tap('#jobs .job:nth-child(3) .preview'); await seen(3); await tap('#previewDrop'); await p.until(`data.jobs.length===2&&${text('#imagePreviewSize')}.endsWith('2 / 2')`, 'the one beside it follows'); await p.until(shown('#undoArchive')); await tap('#undoArchive'); await p.until(`data.jobs.length===3`, 'brought back');
    await p.key('Escape', 27); await p.until(`!${open}`, 'the way back closes the picture first'); assert.equal(await p.run(`document.querySelector('#history').hidden`), false); await p.key('Escape', 27); await p.until(`document.querySelector('#history').hidden`, 'then the library');
    // From a large picture on to a change of it.
    await library(); await p.until(`!document.querySelector('#history').hidden`); await tap('#jobs .job:nth-child(3) .preview'); await seen(3); await tap('#previewEdit'); await p.until(`!${open}&&data.jobs.findIndex(j=>j.id===previous?.id)===2&&document.querySelector('#history').hidden`, 'that one is the base');
    // The selection has nearly the whole screen, two fingers enlarge it, and they paint nothing.
    await tap('#circleOpen'); await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawBase').naturalWidth>0&&!document.querySelector('#drawDialog .draw-tools button').disabled`); await sleep(200);
    const [bw, bx, by] = await p.run(`(r=>[r.width,r.x+r.width/2,r.y+r.height/2])(document.querySelector('#drawBase').getBoundingClientRect())`); assert.ok(bw > 340, 'as wide as the phone: ' + bw);
    await touch('touchStart', [bx - 15, by], [bx + 15, by]); for (let i = 1; i <= 8; i++) await touch('touchMove', [bx - 15 - i * 5, by], [bx + 15 + i * 5, by]); await touch('touchEnd'); await sleep(100);
    assert.ok(await p.run(`document.querySelector('#drawBase').getBoundingClientRect().width`) > bw * 2, 'larger'); assert.match(await p.run(text('#maskStats')), /尚未選取/, 'two fingers paint nothing');
    await wipe([bx - 40, by], [bx + 40, by + 10]); await p.until(`!/尚未選取/.test(${text('#maskStats')})`, 'one finger does'); await phones('selection'); await p.phone(390, 844); await tap('#drawClose');
    // It can stand among the apps of the phone.
    const app = await p.run(`fetch(document.querySelector('link[rel=manifest]').href).then(async r=>[r.headers.get('Content-Type'),await r.json()])`); assert.match(app[0], /^application\/manifest\+json/); assert.deepEqual([app[1].display, app[1].icons.length > 1], ['standalone', true]);
    assert.deepEqual(await p.run(`Promise.all(${JSON.stringify(app[1].icons)}.map(async i=>{const x=new Image();x.src=new URL(i.src,document.querySelector('link[rel=manifest]').href);await x.decode();return i.sizes==='any'||x.naturalWidth+'x'+x.naturalHeight===i.sizes;}))`), app[1].icons.map(() => true), 'every sign is there in its size');
  },
};
