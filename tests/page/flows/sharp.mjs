import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, shown, text, p, make} from '../kit.mjs';

export default {
  async sharp() {
    // A phone sees a picture with as many pixels as its screen has. Enlarged it is the picture itself, and so it is for the download, 對照 and the area.
    const src = id => p.run(`document.querySelector('${id}').getAttribute('src')`), big = '#imagePreviewPhoto', wide = id => p.run(`document.querySelector('${id}').naturalWidth`);
    await make('a red fox'); await p.run('prompt.blur()'); await sleep(300); await p.click('#canvasEdit'); await make('make it green'); await p.run('prompt.blur()'); await sleep(300);
    const [last, first] = await p.run('data.jobs.map(j=>j.result.url)'), size = await p.run('data.jobs[0].result.size'), small = last.replace('/image/', '/api/thumb/') + '?w=';
    assert.equal(await src('#canvasPhoto'), last, 'a desk shows all of it');
    for (const [w, h, dots] of [[390, 844, 1], [390, 844, 2], [844, 390, 2]]) {
      const at = `${w}x${h} at ${dots}`; await p.phone(w, h); await p.send('Emulation.setDeviceMetricsOverride', {width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: dots, mobile: true});
      await p.go(HOME); await p.until('data.jobs.length===2'); await p.run('studio.show(data.jobs[0])');
      const need = Math.min(w, h * size[0] / size[1]) * dots; await p.until(`(i=>i.getAttribute('src').startsWith('${small}')&&i.complete&&i.naturalWidth>=${Math.min(need, size[0])})(document.querySelector('#canvasPhoto'))`, 'enough for the screen: ' + at).catch(async e => { throw Error(e.message + ', but there is ' + await p.run(`(i=>[i.getAttribute('src'),i.complete,i.naturalWidth,narrow.matches,screen.width,devicePixelRatio].join())(document.querySelector('#canvasPhoto'))`)); });
      assert.equal(await p.run(text('#canvasSize')), size.join(' × '), 'it says how large the picture is, not what is shown');
      assert.deepEqual(await p.run(`performance.getEntriesByType('resource').map(e=>new URL(e.name).pathname).filter(u=>/^\\/(image|reference)\\//.test(u))`), [], 'and nothing on the page has loaded an original: ' + at);
      await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`imagePreview.open&&document.querySelector('${big}').getAttribute('src').startsWith('${small}')&&!document.querySelector('${big}').hidden`, 'the large view too: ' + at); assert.ok(await wide(big) >= Math.min(need, size[0]));
      assert.equal(await p.run(`new URL(document.querySelector('#imagePreviewOriginal').href).pathname`), last, 'the original is the original');
      await p.pick('#previewZoom', '200'); await p.until(`document.querySelector('${big}').getAttribute('src')==='${last}'&&document.querySelector('${big}').naturalWidth===${size[0]}`, 'enlarged it is the picture itself: ' + at);
      await p.key('Escape', 27); await p.until('!imagePreview.open'); assert.ok((await src('#canvasPhoto')).startsWith(small));
    }
    // The original does not come: the smaller one stays, it is said, and the next time is another try.
    const stands = `!document.querySelector('${big}').hidden&&document.querySelector('${big}').naturalWidth>0`; await p.send('Network.enable'); await p.send('Network.setBlockedURLs', {urls: ['*' + last]});
    await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`imagePreview.open&&${stands}`); await p.pick('#previewZoom', '200'); await p.until(`/^無法載入原圖/.test(${text('#toastText')})`); assert.equal(await p.run(stands), true, 'the smaller one stays');
    await p.send('Network.setBlockedURLs', {urls: []}); await p.pick('#previewZoom', '100'); await p.until(`document.querySelector('${big}').getAttribute('src')==='${last}'&&${stands}`, 'the next try brings it'); await p.key('Escape', 27); await p.until('!imagePreview.open');
    // The one for the screen does not come: the picture itself is shown, on the canvas and large.
    await p.send('Network.setBlockedURLs', {urls: ['*' + small + '*']}); await p.run(`studio.source();views.clear();studio.show(data.jobs[1])`); await p.until(`document.querySelector('#canvasPhoto').naturalWidth>0`); await p.run('studio.show(data.jobs[0])');
    await p.until(`document.querySelector('#canvasPhoto').getAttribute('src')==='${last}'&&${shown('#canvasPhoto')}`, 'the canvas shows it all the same'); await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`imagePreview.open&&document.querySelector('${big}').getAttribute('src')==='${last}'&&${stands}`, 'and so does the large view');
    await p.send('Network.setBlockedURLs', {urls: []}); await p.key('Escape', 27); await p.until('!imagePreview.open'); await p.go(HOME); await p.until('data.jobs.length===2'); await p.run('studio.show(data.jobs[0])'); await p.until(`${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').getAttribute('src').startsWith('${small}')`);
    // Nothing of the next one comes. The one before it does not stand there under its name, and neither does it when the phone is turned meanwhile.
    const at = `document.querySelector('${big}')`, turn = (w, h) => p.send('Emulation.setDeviceMetricsOverride', {width: w, height: h, screenWidth: w, screenHeight: h, deviceScaleFactor: 2, mobile: true}), latency = ms => p.send('Network.emulateNetworkConditions', {offline: false, latency: ms, downloadThroughput: -1, uploadThroughput: -1});
    await p.run(`document.querySelector('#canvasLarge').click()`); await p.until(`imagePreview.open&&${stands}`); await p.send('Network.setBlockedURLs', {urls: ['*/image/*', '*/api/thumb/*']}); await p.run('views.clear();turnPreview(1)');
    await p.until(`/^無法載入原圖/.test(${text('#imagePreviewState')})&&${shown('#imagePreviewState')}`, 'it says that there is none'); assert.deepEqual(await p.run(`[previewJob.id===data.jobs[1].id,${at}.hidden]`), [true, true]); await p.send('Network.setBlockedURLs', {urls: []}); await p.run('turnPreview(-1)'); await p.until(stands, 'the line is there again');
    await latency(1200); await p.run('views.clear();turnPreview(1)'); await sleep(100); await turn(390, 844); await sleep(400); assert.equal(await p.run(`${at}.hidden||${at}.currentSrc.includes(data.jobs[1].id)`), true, 'turned while it was on its way'); await latency(0); await p.until(`${stands}&&${at}.currentSrc.includes(data.jobs[1].id)`, 'then it comes'); await p.run('turnPreview(-1)'); await p.until(stands);
    await turn(844, 390); await p.key('Escape', 27); await p.until(`!imagePreview.open&&${shown('#canvasPhoto')}`); await sleep(200);
    // A window that is as narrow as a phone has a wheel. On the canvas the picture itself comes as well, and nothing jumps when it does.
    const [cx, cy] = await p.run(`(()=>{const r=document.querySelector('#canvasFrame').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];})()`), drawn = () => p.run(`document.querySelector('#canvasPhoto').getBoundingClientRect().width`);
    await p.send('Input.dispatchMouseEvent', {type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: -150}); await p.until(`document.querySelector('#canvasZoom').value==='wheel'`); const large = await drawn();
    await p.until(`document.querySelector('#canvasPhoto').getAttribute('src')==='${last}'`, 'the canvas has the picture itself'); await sleep(200); assert.ok(Math.abs(await drawn() - large) < 1, 'and it is as large as before'); assert.equal(await p.run(text('#canvasSize')), size.join(' × '));
    await p.run(`document.querySelector('#canvasCompare').click()`); await p.until(`document.querySelector('#compareDialog').open&&!document.querySelector('#compareAfter').hidden`);
    assert.deepEqual(await p.run(`['compareBefore','compareAfter'].map(id=>new URL(document.getElementById(id).src).pathname.split('/')[1])`), ['reference', 'image'], 'compared are the files themselves'); await p.key('Escape', 27);
    // The base picture beside the words is small. What is sent and what is painted on is not.
    assert.equal(await p.run('slots[0].url'), last); assert.ok((await src('#thumb1')).startsWith(small)); assert.deepEqual(await p.run('baseSize()'), size);
    await p.size(1366, 768); await p.until(`document.querySelector('#canvasPhoto').getAttribute('src')==='${last}'`, 'on a desk again'); assert.ok(first);
    // With a mouse a narrow window has the picture itself too, for the menu of the browser saves what stands there.
    await p.touch(false); await p.size(700, 900); await p.go(HOME); await p.until('data.jobs.length===2'); await p.run('studio.show(data.jobs[0])'); await p.until(shown('#canvasPhoto')); assert.deepEqual([await p.run('narrow.matches'), await src('#canvasPhoto')], [true, last]);
    // What is deleted for good goes out of the memory of the page.
    const held = `[...views.keys()].some(src=>src.includes(gone))`; await p.size(1366, 768); await p.run('window.gone=data.jobs[1].id;studio.show(data.jobs[1])'); await p.until(held, 'it was shown'); await p.run('void archiveNow([gone],true)'); await p.until('!archiving'); assert.equal(await p.run(held), true);
    await p.run(`fetch('/api/trash/purge',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({mode:'all',revision:data.trash_revision,confirm:true,delete_owned_png:true})}).then(r=>r.json())`); await p.until('!data.trash.length', 'deleted for good'); assert.equal(await p.run(held), false);
  },
};
