// {"settings": {"ollama": true, "helper_clip": ""}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {OVERLAPS, SMALL} from '../phones.mjs';
import {shown, p, tidy, fingersOf, make} from '../kit.mjs';

export default {
  // The ways between home, all pictures, one picture and a photo of one's own. The way back of the browser, Escape and a pull lead one step back, 畫新的 leads home, and what was written stays where it belongs.
  // The four signs of home: the gallery, the conversation, the trainings and the settings. Each one does what its button in the menu does.
  async signs() {
    const SIZES = [[320, 568], [360, 640], [390, 844], [740, 330], [844, 390], [650, 900], [768, 1024], [1366, 768], [1440, 900]], sign = id => `#homeWays>[data-way=${id}]`, all = ['historyToggle', 'talkOpen', 'wayTrain', 'settingsOpen'];
    const at = async ([w, h]) => { if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(120); }, look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `signs-${name}.png`)); } };
    const where = `[...document.querySelectorAll('#homeWays>button')].filter(e=>e.checkVisibility()).map(e=>(r=>[r.left,r.top,r.width,r.height].map(Math.round).join())(e.getBoundingClientRect()))`, letters = to => p.run(`document.documentElement.style.setProperty('text-size-adjust','${to}');document.documentElement.style.setProperty('-webkit-text-size-adjust','${to}')`);
    const clear = async what => { await tidy(what); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], what); };
    await p.until(`${where}.length===4`, 'the conversation knows its models'); const said = await p.run(`[...document.querySelectorAll('#homeWays>button')].map(e=>[e.dataset.way,e.getAttribute('aria-label'),e.title,document.getElementById(e.dataset.way).querySelector('span').textContent])`); assert.deepEqual(said.map(x => x[0]), all); for (const [id, ...names] of said) assert.equal(new Set(names).size, 1, id + ' has the name of the menu');
    const words = '深夜的老街下著雨，石板路映著兩側木造房子的暖黃燈光。'.repeat(20);
    for (const some of ['nothing', 'pictures']) {
      if (some === 'pictures') for (const what of ['a red fox', 'a stone bridge', 'a paper boat', 'a tall tower', 'a green apple', 'a yellow bus']) { if (!await p.run('studio.home()')) await p.click('#newPicture'); await make(what); }
      if (!await p.run('studio.home()')) await p.click('#newPicture');
      for (const size of SIZES) {
        await at(size); const name = `${some}-${size.join('x')}`, there = await p.run(where); assert.equal(there.length, 4, name); await p.until(`document.querySelector('#islePill').checkVisibility({visibilityProperty:true})`, 'the island is there at ' + name); await clear(name); await look(name);
        // The sign stands on the edge of the page like the words below it, and nothing moves it.
        const [mark, title, more] = await p.run(`[document.querySelector('#homeWays svg').getBoundingClientRect().left,document.querySelector('#homeLow').getBoundingClientRect().left,innerWidth-document.querySelector('#moreOpen').getBoundingClientRect().right]`); if (size[0] < 500) assert.ok(Math.abs(mark - title) <= 3, `${name}: the sign at ${mark}, the page at ${title}`); assert.ok(mark >= 10 && more >= 10);
        await p.run(`putWords(${JSON.stringify(words)},null)`); await clear(name + ' with a long text'); assert.deepEqual(await p.run(where), there, name); await p.run(`toast('已移到垃圾桶。',true)`); await clear(name + ' with a message'); assert.deepEqual(await p.run(where), there, name); await p.run(`hideToast();putWords('',null);wordsBack=null;save()`);
        await p.click('#setOpen'); await p.until(shown('#setBox')); await sleep(60); assert.deepEqual(await p.run(`(b=>[...document.querySelectorAll('#homeWays>button')].filter(e=>{const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return x>b.left&&x<b.right&&y>b.top&&y<b.bottom&&e.contains(document.elementFromPoint(x,y));}).length)(document.querySelector('#setBox').getBoundingClientRect())`), 0, name + ': the settings lie over them'); await p.key('Escape', 27); await p.run('document.activeElement.blur()');
        await letters('130%'); await p.until(`isleRow.offsetWidth<=islePill.offsetWidth+1`, 'the pill is as wide as its larger words, ' + name); await clear(name + ' with large letters'); assert.deepEqual(await p.run(where), there, name); await look(name + '-130'); await letters('');
      }
    }
    // Each one opens its page, and home is there again when that is closed.
    for (const size of [[390, 844], [844, 390], [1440, 900]]) {
      await at(size); const on = size.join('x');
      await p.click(sign('historyToggle')); await p.until(shown('#history'), 'the gallery at ' + on); if (size[0] > 1000) { assert.equal(await p.run(`document.querySelector('${sign('historyToggle')}').getAttribute('aria-expanded')`), 'true'); } await p.click('#historyClose'); await p.until(`!${shown('#history')}`);
      await p.click(sign('talkOpen')); await p.until(shown('#talk'), 'the conversation at ' + on); await p.click('#talkClose'); await p.until(`!${shown('#talk')}`);
      await p.click(sign('wayTrain')); await p.until(shown('#trainName'), 'a training at ' + on); await p.click('#trainClose'); await p.until(`!document.querySelector('dialog[open]')`);
      await p.click(sign('settingsOpen')); await p.until(`document.querySelector('#settingsDialog').open`, 'the settings at ' + on); await p.key('Escape', 27); await p.until(`!document.querySelector('dialog[open]')`); assert.equal(await p.run('studio.home()'), true, on);
    }
    // They are only on home, and away while somebody writes with the keyboard of a phone.
    await p.click('#homeAll'); assert.deepEqual(await p.run(where), []); await p.click('#newPicture'); await p.run(`document.querySelector('#talkOpen').hidden=true`); await sleep(50); assert.equal((await p.run(where)).length, 3, 'without a model for it there is no conversation'); await p.run(`document.querySelector('#talkOpen').hidden=false`);
    await at([390, 844]); await fingersOf(p).press((await fingersOf(p).box('#prompt')).slice(0, 2)); await p.until('document.activeElement===prompt'); await p.phone(390, 420); await sleep(150); assert.deepEqual(await p.run(where), []); await clear('the keyboard is open'); await p.phone(390, 844); await sleep(150); assert.equal((await p.run(where)).length, 4);
  },
};
