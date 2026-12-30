import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {OVERLAPS, SMALL} from '../phones.mjs';
import {shown, text, p, tidy, make} from '../kit.mjs';

export default {
  // One line, one sheet with five rows, and the rest on one page. Whatever the program could do before is still there: each control is reached with real presses, and its old name leads to it.
  async homes() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `homes-${name}.png`)); } }, words = text('#setWords'), odd = `[...document.querySelectorAll('#setRow .chip')].filter(e=>e.checkVisibility()).map(e=>e.textContent)`;
    // Nothing touches the button that starts, and everything in the box begins at one line.
    const calm = async where => {
      await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], where);
      const [gap, across, lefts] = await p.run(`(()=>{const go=document.querySelector('#submit').getBoundingClientRect(),row=document.querySelector('#setRow').getBoundingClientRect(),tools=[...document.querySelectorAll('.tools :is(#addImage,#homeArt,#circleOpen)')].filter(e=>e.checkVisibility()).map(e=>e.getBoundingClientRect()),over=tools.filter(r=>r.bottom<=go.top+1),form=document.querySelector('#form').getBoundingClientRect();return [Math.min(go.top-row.bottom,...over.map(r=>go.top-r.bottom)),[row.left,row.right,go.right].map(Math.round),[form.left,form.right].map(Math.round)];})()`);
      assert.ok(gap >= 11.5, where + ': ' + gap + ' px above the button'); assert.equal(across[1], across[2], where + ': the line and the button end together'); assert.ok(Math.abs(across[0] - lefts[0] - (lefts[1] - across[1])) <= 1, where + ': the same room at both sides');
    };
    const large = value => p.run(`document.documentElement.style.setProperty('text-size-adjust','${value}')`);
    const sizes = [[390, 844], [412, 836, '130%'], [360, 640], [320, 568], [1366, 768]];
    await p.until(`looks.length>0`); await p.run(`lengths.new='400-600';lengthChanged()`);
    for (const [w, h, letters] of sizes) {
      const at = w + (letters ? ' with large letters' : ''), name = String(w); if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); if (letters) await large(letters); await sleep(150);
      await calm('home at ' + at); assert.equal(await p.run(words), '橫式 · 1 張'); await look('line-' + name);
      await p.click('#setOpen'); await p.until(shown('#setBox')); await tidy('the five rows at ' + at); assert.deepEqual([...await p.run(OVERLAPS), ...(w > 1000 ? [] : await p.run(SMALL))], [], at); await look('sheet-' + name);
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#setBox>section,#setBox>details')].filter(e=>e.checkVisibility()).map(e=>e.querySelector('strong').textContent)`), ['形狀', '畫風', '補寫', '張數', '進階']);
      await p.click('#exampleMenu>summary'); await p.until(`document.querySelector('#exampleMenu').open`); await tidy('the page of the rest at ' + at); assert.deepEqual(await p.run(OVERLAPS), [], at); assert.notEqual(await p.run('document.activeElement.id'), 'findSetting', 'no keyboard by itself'); await look('rest-' + name);
      await p.key('Escape', 27); await p.key('Escape', 27); await p.until(`!${shown('#setBox')}`); if (letters) await large('');
    }
    // What the line says, and what hangs on it. A press on a × takes that one back.
    await p.phone(390, 844); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="3:4"]'); await p.click('#writeQuick [data-pick=off]'); await p.click('#countMenu [data-count="2"]'); assert.deepEqual(await p.run(`[${words},writesNow(),aspect.value,quantity.value]`), ['直式 · 2 張', false, '3:4', '2']);
    await p.click('#writeQuick button:nth-child(3)'); assert.deepEqual(await p.run('[writesNow(),lengths.new]'), [true, '800-1000']); await p.click('#writeQuick button:nth-child(2)'); assert.deepEqual(await p.run('[writesNow(),lengths.new]'), [true, '400-600']);
    await p.click('#shapeQuick [data-pick=more]'); await p.click('text=9:16'); assert.deepEqual(await p.run(`[${words},document.querySelector('#shapeQuick [data-pick=more]').getAttribute('aria-pressed')]`), ['9:16 · 2 張', 'true']); await tidy('all shapes'); await look('shapes');
    await p.click('#artMenu>summary'); await p.click('.look:has([value="s:ink"])'); await p.until(`${words}==='9:16 · 水墨畫 · 2 張'&&${shown('#setBox')}`); assert.equal(await p.run(`document.querySelector('#artQuick [data-pick="s:ink"]').getAttribute('aria-pressed')`), 'true'); await p.click('#artQuick button'); assert.equal(await p.run('art.key'), ''); await p.click('#shapeQuick [data-pick="1:1"]');
    await p.click('#seed42'); await p.type('#negativeText', '文字、浮水印'); await p.pick('#preset', 'ultra'); await p.click('#backdropTile'); await p.key('Escape', 27); await p.key('Escape', 27); await calm('all that is unusual'); await look('odd');
    assert.deepEqual((await p.run(odd)).slice(1), ['種子 42 ×', '不要出現：文字、浮水印 ×', '無縫圖樣 ×'], 'each has its sign'); assert.equal(await p.run(`${odd}[0]===presets.ultra.label+' ×'`), true); await p.click('#setRow [data-odd=negative]'); assert.equal(await p.run('wantedNegative===null||wantedNegative===negativePrompt'), true); await p.click('#setRow [data-odd=quality]'); assert.equal(await p.run('wantedPreset'), 'quality');
    // For how long: a seed stays until its × is pressed, a background is for one picture. Both can be the other way.
    await p.run(`quantity.value='1';quantity.oninput()`); await make('藍色的波浪'); assert.deepEqual(await p.run(`[data.jobs[0].options.backdrop,data.jobs[0].options.seed,backdrop,testSeed.value]`), ['tile', 42, '', '42']); await p.click('#newPicture'); assert.deepEqual(await p.run(odd), ['種子 42 ×']);
    await p.click('#backdropTile'); await p.click('#backdropLasts [data-lasts="1"]'); await p.click('#seedLasts [data-lasts="0"]'); await p.key('Escape', 27); await p.key('Escape', 27); await make('綠色的波浪'); await p.click('#newPicture'); assert.deepEqual(await p.run(`[data.jobs[0].options.backdrop,backdrop,testSeed.value]`), ['tile', 'tile', '']);
    // All as usual, and back.
    await p.type('#prompt', '一艘船'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="3:4"]'); await p.click('#setUsual'); assert.deepEqual(await p.run(`[${words},backdrop,prompt.value]`), ['橫式 · 1 張', '', '一艘船']); await p.click('#undoArchive'); assert.deepEqual(await p.run(`[${words},backdrop,prompt.value]`), ['直式 · 1 張', 'tile', '一艘船']); await p.click('#setUsual'); await p.key('Escape', 27); await p.run('hideToast()');
    // Old names and new ones find the place, and a press goes there.
    const find = async (word, name, where) => { await p.type('#findSetting', word); await p.until(shown('#findSaid')); assert.equal(await p.run(`[...document.querySelectorAll('.found-way>strong')].some(e=>e.textContent===${JSON.stringify(name)})`), true, word); if (word === '排除詞') { await tidy('something is looked for'); await look('find'); } await p.run(`[...document.querySelectorAll('.found-way')].find(b=>b.querySelector('strong').textContent===${JSON.stringify(name)}).click()`); await p.until(shown(where), word + ' leads to ' + where); while (await p.run(`!!document.querySelector('dialog[open]')`)) { await p.key('Escape', 27); await sleep(60); } };
    for (const [word, name, where] of [['排除詞', '不要出現', '#negativeText'], ['seed', '種子', '#testSeed'], ['去背', '背景', '#backdropBox'], ['比例', '形狀', '#shapeBox'], ['批次', '張數', '#countMenu'], ['LoRA', '畫風', '#artLooks'], ['字數', '補寫', '#writeLength'], ['自動補畫', '沒畫到就再畫一張', '#redrawCheck'], ['顯存', '模型', '#modelBox'], ['還原', '備份', '#backupBox'], ['Tailscale', '從手機連線', '#phoneBox']]) await find(word, name, where);
    await p.type('#findSetting', 'zzz'); await p.until(`/換一個說法/.test(${text('#findSaid')})`); await p.run(`document.querySelector('#exampleMenu').open=false`);
    // Each old control, and where it is now. The way there is found by real presses.
    const HOMES = {new: ['#prompt', '#setOpen', '#submit', '#shapes', '#ownRow input', '#countMenu [data-count="4"]', '#candidateCount', '#varyWords', '#artLooks', '#artOwn', '#styleOpen', '#artImport', '#trainOpen', '#writeDetails', '#writeLength', '#writePreview', '#preset', '#negativeText', '#testSeed', '#seed42', '#seedClear', '#backdropTile', '#example', '#realExample', '#setUsual', '#sizenote'],
      edit: ['#prompt', '#modeEdit', '#modeNew', '#circleOpen', '#pick2', '#regionPanel>summary', '#insight>summary', '#intentStyle', '#basePin', '#shapes', '#artMenu>summary', '#writeMenu>summary', '#countMenu', '#exampleMenu>summary', '#preset', '#testSeed', '#backdropBox'],
      picture: ['#canvasEdit', '#canvasAgain', '#canvasInfo', '#canvasSave', '#canvasStar', '#refineNow', '#cutoutNow', '#extendDeed', '#fromRoot', '#canvasCompare'],
      menu: ['#historyToggle', '#wayTrain', '#settingsOpen', '#wayPick', '#wayLine']};
    assert.equal(await p.run(`['#talkOpen','#sameAgain','#canvasDiagnose','[name=steps]'].every(q=>document.querySelector(q))`), true, 'these come with a model, or when something was missed'); const away = async () => { for (let n = 0; n < 4; n++) { await p.key('Escape', 27); await sleep(40); } }, lost = [];
    const walk = async (name, ids) => { for (const id of ids) { if (!await p.run(`!!document.querySelector(${JSON.stringify(id)})`)) { lost.push(name + ': ' + id + ' is gone'); continue; } if (name === 'a change' && await p.run('studio.home()')) await p.click('#homeOn'); await p.hover(id).catch(() => {}); await p.until(shown(id), '', 2500).catch(() => lost.push(name + ': no way to ' + id)); await away(); } };
    await away(); if (!await p.run('studio.home()')) await p.click('#newPicture'); await p.type('#prompt', '一隻狐狸在雪地裡'); await p.pick('#aspect', 'own'); await p.run(`quantity.value='4';quantity.oninput()`);
    for (const [w, h] of [[390, 844], [1366, 768]]) { if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await walk('a new picture at ' + w, HOMES.new); }
    await walk('the menu', HOMES.menu);
    await p.pick('#aspect', '16:9'); await p.run(`quantity.value='1';quantity.oninput()`); await make('一隻狐狸在雪地裡'); await p.click('#canvasEdit'); await make('加上圍巾');
    await walk('a picture', HOMES.picture);
    await p.phone(390, 844); await p.click('#canvasEdit'); await calm('a change'); assert.match(await p.run(words), /^改這張/); await look('edit-390'); await p.click('#setOpen'); await tidy('the rows of a change'); await look('edit-sheet-390'); await p.size(1366, 768); await tidy('the rows of a change on a computer'); await look('edit-sheet-1366');
    await walk('a change', HOMES.edit); assert.deepEqual(lost, []);
  },
};
