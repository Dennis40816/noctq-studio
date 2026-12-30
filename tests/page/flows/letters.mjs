import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, control, shown, text, p, group, isle, tidy, weights, send} from '../kit.mjs';

export default {
  // Thin letters and weak grey were hard to read.
  async letters() {
    assert.equal(await p.run(`['body','#submit','#prompt','#aboutWords'].some(s=>/JhengHei/.test(getComputedStyle(document.querySelector(s)).fontFamily))`), false, 'that font has no weight between thin and bold, and Brave takes it before Noto Sans TC');
    const weight = id => p.run(`getComputedStyle(document.querySelector('${id}')).fontWeight`);
    await p.type('#prompt', '一隻狐狸'); await p.click('#exampleMenu summary'); await weights('more');
    assert.deepEqual([await weight('.foot'), await weight('#prompt'), await weight('#backdropTitle')], ['400', '450', '600'], 'what explains, what is read, what names');
    await p.key('Escape', 27); await p.key('Escape', 27); await p.click('#settingsOpen'); for (const id of ['drawBox', 'backupBox', 'settingsMore', 'modelBox']) { await group(id); await weights('settings: ' + id); }
    assert.deepEqual([await weight('.prompt-option'), await weight('#keepWarm')], ['600', '450'], 'a name and its value differ');
    await p.run(`document.querySelector('#settingsDialog').close()`);
    // How much brighter than what lies behind it. The panel is the darkest one that explanations stand on, after the page itself.
    const contrast = (color, behind) => p.run(`((...both)=>{const [a,b]=both.map(c=>{const n=document.createElement('i');n.style.color=c;document.body.append(n);const rgb=getComputedStyle(n).color.match(/[0-9]+/g).slice(0,3).map(v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4);n.remove();return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]+.05}).sort((x,y)=>y-x);return a/b})('${color}','${behind}')`);
    const color = id => p.run(`getComputedStyle(document.querySelector('${id}')).color`), named = name => p.run(`(()=>{const n=document.createElement('i');n.style.color='var(--${name})';document.body.append(n);const c=getComputedStyle(n).color;n.remove();return c})()`);
    const [dim, hue, plain] = [await named('dim'), await named('hue'), await named('text')];
    // The same three sizes in every group, for the name of the group, the title of a part or of what folds away, and what explains.
    const sizes = names => p.run(`[...new Set([...document.querySelectorAll('${names}')].map(e=>{const s=getComputedStyle(e);return s.fontSize+' '+s.color}))]`);
    for (const [names, size, shade] of [['.layer-name', 20, 'text'], ['.layer-title,.fold>summary>span', 15, 'dim'], ['.layer .quiet:not([data-verdict=no]),.fold>summary>small', 14, 'dim']]) assert.deepEqual(await sizes(names), [size + 'px ' + await named(shade)], names);
    await p.click('#artMenu summary'); await p.click('#styleOpen'); await weights('own style');
    assert.ok(await contrast(await color('#recipeMissing'), 'var(--raised)') >= 9.9, 'an explanation can be read'); assert.equal(await color('.foot'), dim);
    assert.ok(await contrast(await p.run(`getComputedStyle(document.querySelector('#recipeName'),'::placeholder').color`), 'var(--raised)') >= 7.2, 'and so can the hint in an empty field');
    assert.deepEqual([await color('#styleImport'), await p.run(`getComputedStyle(document.querySelector('#styleImport')).textDecorationLine`)], [plain, 'underline'], 'words to press have a line below them'); assert.equal(await p.run(`getComputedStyle(document.querySelector('.foot')).textDecorationLine`), 'none', 'an explanation has none'); await p.click('#styleClose');
    await p.file('#file1', [path.join(folder, 'base.png')]); await p.until(shown('#insight')); await p.type('#prompt', '生成一張類似的圖'); await p.until(shown('#editHint'));
    assert.equal(await color('#editHint'), dim, 'a hint that cannot be pressed does not look like it');
    const menus = ['#exampleMenu', '#regionPanel', '#insight', '#deeds'], arrows = () => p.run(`${JSON.stringify(menus)}.map(m=>getComputedStyle(document.querySelector(m+'>summary'),'::after')).map(s=>s.content!=='none'&&s.display!=='none')`);
    for (const menu of menus) assert.equal(await color(menu + '>summary'), plain, menu); assert.deepEqual(await arrows(), [true, true, true, false], 'a menu with a name shows its arrow, the three dots say it themselves'); await tidy('arrows');
    for (const width of [360, 390]) {
      await p.size(width, 844); await sleep(100); assert.deepEqual(await arrows(), [true, true, true, false], 'also on a phone');
      assert.equal(await p.run(`Math.abs(document.querySelector('#regionPanel').getBoundingClientRect().top-document.querySelector('#insight').getBoundingClientRect().top)<3`), true, 'the menus of the picture stay in one row');
    }
    // The words over the picture of a step can be read, whatever it shows. Here it is white, the words are taken away, and what is left behind them is measured.
    await p.size(1366, 768); await p.click('#rm1'); await control({steps_delay: .5}); await send('一隻狐狸站在樹林裡，' + '遠方有一點光，'.repeat(12)); await p.until(shown('#canvasWaiting .step-picture'), 'the picture of a step');
    await p.run(`(async()=>{const c=document.createElement('canvas');c.width=96;c.height=54;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,96,54);const url=URL.createObjectURL(await new Promise(f=>c.toBlob(f)));
      window.white=setInterval(()=>{const i=document.querySelector('#canvasWaiting .step-picture');if(i.getAttribute('src')!==url)i.src=url;for(const e of document.querySelectorAll('#canvasWaiting :is(p,button,strong,span)'))e.style.opacity=0;},10);})()`);
    for (const over of [false, true]) for (const [w, h] of [[1366, 768], [390, 844]]) {
      if (over) await p.run(`document.querySelector('.wait-words').style.setProperty('display','block','important')`);
      await p.size(w, h); await sleep(200); const shot = (await p.send('Page.captureScreenshot', {format: 'png'})).data;
      const light = await p.run(`(async()=>{const i=await createImageBitmap(new Blob([Uint8Array.from(atob('${shot}'),c=>c.charCodeAt(0))])),c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);
        const f=document.querySelector('#canvasWaiting').getBoundingClientRect();return ['#canvasAsked'].map(id=>document.querySelector(id)).filter(e=>e.checkVisibility()&&e.textContent).map(e=>{const r=e.getBoundingClientRect(),top=Math.max(r.top,f.top);return Math.max(...x.getImageData(r.left,top,r.width,r.bottom-top).data.filter((v,n)=>n%4<3));});})()`);
      // The words stand beside the picture or below it, so nothing lies over it. Where nobody says them, they lie over it, and can be read there too.
      if (over) assert.equal(light.length, 1); else { assert.equal(light.length, 0); assert.deepEqual(await p.run(`((a,b)=>[!!a.width&&(a.left>=b.right-1||a.top>=b.bottom-1),${text('#aboutWords')}.startsWith('一隻狐狸站在樹林裡')])(document.querySelector('#aboutWords').getBoundingClientRect(),document.querySelector('#canvasWaiting').getBoundingClientRect())`), [true, true], 'the words are clear of the picture at ' + w); }
      for (const v of light) assert.ok(await contrast(dim, `rgb(${v},${v},${v})`) >= 4.5, `the words over a white picture at ${w}: ${light}`);
    }
    await p.run(`clearInterval(white)`);
    // The same for the island, closed and open, with a white page behind it.
    await p.run(`{const d=document.createElement('div');d.id='behind';document.body.append(d);Object.assign(d.style,{position:'fixed',inset:'0',background:'#fff',zIndex:65});}`);
    for (const [w, h] of [[1366, 768], [390, 844]]) for (const [open, words] of [[false, ['#isleSay', '#isleStep']], [true, ['#isleSub', '#isleWay .next>.i-n', '#isleWay .done>.i-n', '#isleWay .now>.i-num', '.i-facts', '.i-cap']]]) {
      await p.size(w, h); await p.until(shown('#isleSay')); if (open) await isle.open(); await sleep(250);
      const seen = await p.run(`${JSON.stringify(words)}.map(q=>document.querySelector(q)).filter(e=>e?.checkVisibility()).map(e=>{const r=e.getBoundingClientRect();window.pale=[...(window.pale??[]),e];e.style.opacity=0;return [r.left,r.top,r.width,r.height,getComputedStyle(e).color];})`);
      await sleep(80); const shot = (await p.send('Page.captureScreenshot', {format: 'png'})).data; await p.run(`pale.forEach(e=>{e.style.opacity='';});pale=[]`);
      const light = await p.run(`(async()=>{const i=await createImageBitmap(new Blob([Uint8Array.from(atob('${shot}'),c=>c.charCodeAt(0))])),c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);
        return ${JSON.stringify(seen)}.map(([l,t,w,h])=>Math.max(...x.getImageData(l,t,w,h).data.filter((v,n)=>n%4<3)));})()`);
      assert.ok(seen.length >= (open ? 5 : 1), 'the words are there'); for (const [n, v] of light.entries()) assert.ok(await contrast(seen[n][4], `rgb(${v},${v},${v})`) >= 4.5, `${words[n]} of the island over white at ${w}: ${seen[n][4]} on ${v}`);
      if (open) await isle.shut();
    }
    await p.run(`document.querySelector('#behind').remove()`); await p.size(1366, 768); await p.click('#emergencyStop'); await p.until(`!data.active`);
  },
};
