// What is in use is taken off where it is seen, and what is chosen can be used where it is chosen.
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';

export const rows = `[...document.querySelectorAll('.context-menu .menu-row')].map(b=>b.textContent)`, open = `!!document.querySelector('.context-menu')`;
export const tools = (p, name) => ({
  look: async what => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `${name}-${what}.png`)); } },
  at: async ([w, h, letters = '']) => { if (w > 900) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await p.run(`document.documentElement.style.setProperty('text-size-adjust','${letters}')`); await sleep(200); },
  // The finger rests on a thing. right: the right button of a mouse there, and whether the page took the press.
  hold: async q => { const [x, y] = await spot(p, q); await p.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y, id: 0}]}); await sleep(700); await p.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}); await sleep(150); },
  right: async q => { const [x, y] = await spot(p, q); await p.run(`{window.taken=null;addEventListener('contextmenu',e=>{taken=e.defaultPrevented;},{once:true});}`); for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', {type, button: 'right', clickCount: 1, x, y}); await sleep(150); return p.run('window.taken'); }
});
const spot = (p, q) => p.run(`(e=>{e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];})(document.querySelector(${JSON.stringify(q)}))`);

// The style in use has a menu on its sign in the box and on its row in the settings. The first entry is the way to use none.
export async function noStyle({p, HOME, shown, choose, tidy}) {
  const {look, at, hold, right} = tools(p, 'nostyle'), list = `document.querySelector('#artMenu').open`, worn = `[art.key,document.querySelector('#homeArt').title]`, none = ['', '畫風'];
  const wear = async name => { await p.run(`setArt({key:[...looks.map(x=>['s:'+x.id,x.name]),...ownLooks.map(x=>['m:'+x.name,x.name])].find(x=>x[1]===${JSON.stringify(name)})[0],values:{}})`); await p.until(`document.querySelector('#homeArt').title.includes(${JSON.stringify(name)})`, name + ' is worn'); };
  const shipped = ['不套用畫風', '用它做一個自己的'], own = ['不套用畫風', '編輯', '改名', '複製一份', '匯出', '移除'];
  await p.phone(412, 836); await p.go(HOME); await p.until('studio.home()');
  await p.run(`addLook({name:'夜雨',text:'soft rain at night',loras:[]})`); await p.until(`ownLooks.some(x=>x.name==='夜雨')`); await p.run(`setArt({...NO_ART})`);
  for (const size of [[412, 836], [360, 740, '130%'], [844, 390]]) {
    const where = 'at ' + size.join(' '); await at(size);
    for (const [name, wanted] of [['水彩', shipped], ['夜雨', own]]) {
      await wear(name); await hold('#homeArt'); assert.deepEqual(await p.run(`[${rows},${list}]`), [wanted, false], `the menu of ${name}, and not the list of all, ${where}`); await tidy(`the menu of ${name} ${where}`); await look(`${size[0]}-${name === '夜雨' ? 'own' : 'shipped'}`);
      await choose('不套用畫風'); await p.until(`JSON.stringify(${worn})===${JSON.stringify(JSON.stringify(none))}`, `no style ${where}`); assert.deepEqual(await p.run(`[${open},${list},isField(document.activeElement)]`), [false, false, false], 'nothing else opens, and no keyboard comes');
    }
    await hold('#homeArt'); assert.deepEqual(await p.run(`[${open},${list}]`), [false, true], 'without a style in use the press opens the list ' + where); await p.key('Escape', 27); await p.until(`!${list}`);
  }
  // The right button, and the same menu at its row in the settings.
  await at([1440, 900]); await wear('夜雨'); assert.equal(await right('#homeArt'), true, 'the page takes the right button'); assert.deepEqual(await p.run(rows), own); await look('1440'); await p.key('Escape', 27); assert.deepEqual(await p.run(`[${open},art.key]`), [false, 'm:夜雨'], 'Escape changes nothing');
  await p.click('#setOpen'); await p.until(shown('#artMenu>summary')); assert.equal(await right('#artMenu>summary'), true); assert.deepEqual(await p.run(rows), own, 'the row of the settings'); await choose('不套用畫風'); await p.until(`art.key===''`, 'the row of the settings takes it off'); assert.equal(await p.run(`document.querySelector('#artLabel').textContent`), '不套用');
  assert.equal(await p.run(`document.querySelector('#artOwn .look').textContent.trim()`), '不套用', 'the first tile of the list has the same name');
}
