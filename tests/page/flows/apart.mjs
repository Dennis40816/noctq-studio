// {"away": false, "phone": true, "settings": {"tailscale": {}}, "proxy": true}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {SMALL} from '../phones.mjs';
import {folder, HERE, way, finished, p, person, toWords, pair, drafts, until, workbench, browser} from '../kit.mjs';

export default {
  // One of them is alone for a while: no network, a reload, or a new start of the workbench. Nothing that was written gets lost.
  async apart() {
    const {q, look, same, more, box, open} = await pair('apart'), says = `(e=>e.hidden?'':e.querySelector('span').textContent)(document.querySelector('#draftSay'))`;
    // Without a network the phone goes on writing, also through a reload, and with a photo. It says that the computer does not have it yet.
    await q.type('#prompt', 'a paper kite'); await same(p, 'a paper kite', 'the beginning'); await q.send('Network.enable');
    way.cut(); await more(q, ' over the hills'); await q.file('#file1', [path.join(folder, 'photo.png')]); await q.until(`${says}==='還沒存到電腦，連上後會自己存。'`, 'it says so', 15000); await look('alone'); assert.equal(await box(p), 'a paper kite');
    way.join(); await same(p, 'a paper kite over the hills', 'it goes by itself when the network is back'); await p.until(`!!studio.box('change').slots[0]?.file`, 'with its photo'); await q.until(`${says}===''`); await look('back');
    // A reload on both: the words, the photo and the choices are there again.
    await q.run(`testSeed.value='77';testSeed.oninput()`); await p.until(`[testSeed.value,studio.box().commons?.seed].includes('77')`); for (const [x, home] of [[q, way.url], [p, HERE]]) { await x.go(home); await same(x, 'a paper kite over the hills', 'home knows of it after a reload'); await toWords(x); await x.until(`prompt.value==='a paper kite over the hills'&&!!slots[0]?.file&&document.querySelector('#thumb1').naturalWidth===900&&testSeed.value==='77'`, 'all of it is there after a reload'); }
    assert.equal(await open(), 1, 'a reload makes no second one'); await sleep(700); assert.equal(await open(), 1); assert.deepEqual([await p.run(says), await q.run(says)], ['', '']);
    // Closed in the middle of a sentence, and opened again without the workbench ever hearing of it before.
    await more(q, ' at dusk'); await q.go('about:blank').catch(() => { }); const again = person(await browser.page(390, 844, true)); await again.phone(390, 844); await q.send('Page.close').catch(() => { }); await again.go(way.url); await same(again, 'a paper kite over the hills at dusk', 'another tab has the last words'); await same(p, 'a paper kite over the hills at dusk', 'and so has the computer'); assert.equal(await open(), 1);
    // Both go on while the phone is alone. Both sentences stay, on both of them.
    await sleep(3200); way.cut(); await more(again, ', from the phone'); await more(p, ', from the computer'); await sleep(1500); way.join(); await again.until(`!document.querySelector('#draftSay').hidden&&/還有 1 句/.test(${says})`, 'the phone tells of the other one'); await p.until(`/還有 1 句/.test(${says})`, 'the computer too');
    assert.deepEqual([await box(p), await box(again)], ['a paper kite over the hills at dusk, from the computer', 'a paper kite over the hills at dusk, from the phone']); assert.equal(await open(), 2); await look('two', again); assert.deepEqual(await again.run(SMALL), [], 'the button in the line has room for a finger');
    // The workbench starts anew while he types.
    await workbench('stop'); await p.until(`!!pollingError`); await more(p, ', and on'); await more(again, ' and on'); await sleep(500); await workbench('start'); await p.until(`!pollingError`, 'it is back'); await until(async () => (await drafts()).map(d => d.body.prompt).sort().join('|') === 'a paper kite over the hills at dusk, from the computer, and on|a paper kite over the hills at dusk, from the phone and on', 'both are stored after the new start');
    // Sent on the phone while the computer has none of the news: the job ends only its own.
    await again.until(`!document.querySelector('#submit').disabled`); await again.click('#submit'); await again.until(finished(1)); assert.equal(await open(), 1); assert.equal(await box(p), 'a paper kite over the hills at dusk, from the computer, and on');
    p.problems.length = again.problems.length = 0; // The lost requests.
  },
};
