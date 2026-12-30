import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, HOME, shown, text, upload, exported, styles, disk, p, person, tidy, browser} from '../kit.mjs';

export default {
  // A look of one's own is a folder on this computer: every change of it, also from two tabs, and a disk that says no.
  async folders() {
    const files = ['base.png', 'small.png'].map(x => path.join(folder, x)), said = text('#recipeNote'), unsaved = text('#recipeUnsaved'), url = HOME;
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `folders-${name}.png`)); };
    const menu = async q => { await q.send('Page.bringToFront'); if (!await q.run(shown('#artMenu summary'))) await q.hover('#artMenu summary'); await q.run(`document.querySelector('#artMenu').open=true`); }, open = async (q, button = '#artEdit') => { await menu(q); await q.until(shown(button)); await q.click(button); await q.until(`document.querySelector('#styleDialog').open`); };
    const pick = async (q, name) => { await menu(q); await q.until(`!!document.querySelector('[name=art-look][value="m:${name}"]')`); await q.run(`document.querySelector('[name=art-look][value="m:${name}"]').click()`); await q.until(`artEntry()?.name===${JSON.stringify(name)}`); };
    const save = async (q, button) => { await q.run(`${said}=''`); await q.click('text=' + button); await q.until(`/^已儲存/.test(${said})`); }, odd = '夜/雨: 誰?.';
    await open(p, '#styleOpen'); assert.equal(await p.run(unsaved), '');
    await p.file('#shotFile', files); await p.until(`document.querySelectorAll('#recipeShots .shot').length===2`);
    assert.match(await p.run(unsaved), /^這個畫風還沒儲存，.+只會用這一次。要留下來，先在「名稱與內容」填名稱，再按「另存範本」。$/);
    await p.type('#recipeName', odd); await p.type('#recipeSource', '下雨的夜景'); await tidy('a look that is not saved'); await look('unsaved');
    await save(p, '另存範本'); assert.equal(await p.run(unsaved), '', 'now it is');
    assert.deepEqual([disk()['夜雨 誰'][0].name, disk()['夜雨 誰'][1]], [odd, ['參考圖-1.png', '參考圖-2.png']]);
    // The window says so as soon as anything differs from what was saved, and the message after it too.
    await p.type('#recipeSource', '下雪的夜景'); assert.match(await p.run(unsaved), /^改過的內容還沒儲存，.+先按「更新範本」。$/);
    await p.type('#recipeSource', '下雨的夜景'); assert.equal(await p.run(unsaved), '');
    await p.click('#recipeSoft'); assert.deepEqual(await p.run(`[/還沒儲存/.test(${unsaved}),${said}]`), [true, ''], 'and the word about the last save is gone'); await look('changed');
    await p.click('text=用這個畫風'); assert.deepEqual(await p.run(`[art.key,/只用這一次/.test(${text('#toastText')})]`), ['once', true]);
    await menu(p); assert.match(await p.run(text('#artNote')), /^這個畫風沒有儲存，只用這一次。會附上 2 張參考圖。/); await p.key('Escape', 27);
    assert.equal(disk()['夜雨 誰'][0].soft, false);
    // Another name makes a second one, with its pictures, as before. A pin stays where it was.
    await pick(p, odd); await open(p); await p.click('.v154-favorites button');
    await p.type('#recipeName', '晨'); await save(p, '另存範本');
    assert.deepEqual([Object.keys(disk()).sort(), disk()['晨'][1]], [['夜雨 誰', '晨'], ['參考圖-1.png', '參考圖-2.png']]);
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#styleChoice optgroup')].map(g=>g.label+':'+g.children.length)`), ['釘選:1', '其他:18']);
    await p.click('#styleClose');
    // Two tabs with the same look. The second one is told, and nothing of the first is lost.
    const q = person(await browser.page(1366, 768)); await q.go(url);
    await pick(q, odd); await open(q); await pick(p, odd); await open(p);
    await p.type('#recipeSource', '第一個分頁'); await save(p, '更新範本');
    await q.send('Page.bringToFront'); await q.type('#recipeSource', '第二個分頁'); await q.click('text=更新範本');
    await q.until(`${said}==='另一個分頁已變更範本，請重開這個視窗。'`); assert.deepEqual([disk()['夜雨 誰'][0].text, await q.run(`document.querySelector('#recipeSource').value`)], ['第一個分頁', '第二個分頁'], 'what was typed is still in the window');
    await q.click('#recipeDelete'); await q.click('#recipeDelete'); await q.until(`${said}==='另一個分頁已變更範本，請重開這個視窗。'`); assert.ok(disk()['夜雨 誰']);
    assert.match(q.problems.splice(0).join(), /^[^,]*409[^,]*styles\/save[^,]*,[^,]*409[^,]*styles\/delete[^,]*$/);
    await q.click('#styleClose'); await open(q); assert.equal(await q.run(`document.querySelector('#recipeSource').value`), '第一個分頁');
    await q.type('#recipeSource', '第二個分頁'); await save(q, '更新範本'); assert.equal(disk()['夜雨 誰'][0].text, '第二個分頁');
    // Both add a file at the same moment, from the menu. Each of them is there.
    await q.click('#styleClose'); await p.send('Page.bringToFront'); await p.click('#styleClose');
    await Promise.all([p.run(`changeLook('${odd}',x=>withLora(x,'mine-600.safetensors'))`), q.run(`changeLook('${odd}',x=>withLora(x,'other.safetensors'))`)]);
    assert.deepEqual(disk()['夜雨 誰'][0].loras.map(x => x.file).sort(), ['mine-600.safetensors', 'other.safetensors']);
    for (const one of [p, q]) { await one.until(`ownNamed('${odd}').loras.length===2`, 'both tabs hear of it'); one.problems.splice(0); }
    // A preview that comes while the window is open is no change of somebody else.
    await pick(p, '晨'); await open(p); for (const n of [1, 2]) await p.click('#recipeShots .shot button'); await save(p, '更新範本'); assert.deepEqual(disk()['晨'][1], []);
    await p.run(`(async()=>{const i=new Image();i.src='/static/style-ink.jpg';await i.decode();await firstCover('晨',i);})()`); assert.deepEqual(disk()['晨'][1], ['預覽.jpg']);
    await p.type('#recipeSource', '清晨'); await save(p, '更新範本'); assert.deepEqual([disk()['晨'][0].text, disk()['晨'][1]], ['清晨', ['預覽.jpg']]);
    // A name with braces keeps its pictures, also after a reload.
    await p.click('#styleClose'); await open(p, '#styleOpen'); await p.file('#shotFile', files); await p.until(`document.querySelectorAll('#recipeShots .shot').length===2`);
    await p.type('#recipeName', '{厚塗} 人物'); await save(p, '另存範本'); await p.click('#styleClose'); await p.go(url); await pick(p, '{厚塗} 人物');
    await p.until(`document.querySelector('#artOwn .look:has([value="m:{厚塗} 人物"]) img')?.naturalWidth>0`, 'the picture of the name with braces');
    // Another tab deletes it, or changes it, while the window is open. What the window shows can still be used, for this time.
    await open(p); await q.run(`readOwnLooks().then(()=>deleteLook(ownNamed('{厚塗} 人物')))`); await p.until(`!ownNamed('{厚塗} 人物')`);
    await p.click('text=用這個畫風'); assert.deepEqual(await p.run(`[art.key,artNow()?.name,/只用這一次/.test(${text('#toastText')})]`), ['once', '{厚塗} 人物', true]); assert.deepEqual(p.problems, []);
    await pick(p, '晨'); await open(p); await q.run(`changeLook('晨',x=>({...x,text:'別的分頁'}))`); await p.until(`ownNamed('晨').text==='別的分頁'`);
    await p.click('text=用這個畫風'); assert.deepEqual(await p.run(`[art.key,artNow().text]`), ['once', '清晨'], 'the words that the window showed'); await pick(p, '晨'); await open(p);
    // Another program gives it another name. The draft that means the old name lets go of it.
    await p.click('#styleClose'); await p.run(`askLooks('/save',{was:'晨',name:'黃昏',version:ownNamed('晨').version})`); assert.deepEqual(Object.keys(disk()).sort(), ['夜雨 誰', '黃昏']);
    await menu(p); await p.until(`!!document.querySelector('[value="m:黃昏"]')&&!document.querySelector('[value="m:晨"]')&&${text('#artLabel')}==='不套用'`);
    // The disk says no. The words stay in the window, and the next try works.
    const aside = async (from, to) => { for (let n = 0; ; n++) try { return fs.renameSync(from, to); } catch (e) { if (n > 50) throw e; await sleep(50); } };
    await open(p, '#styleOpen'); await p.type('#recipeName', '新的'); await p.type('#recipeSource', '沒有空間');
    await aside(styles, styles + '-aside'); fs.writeFileSync(styles, '');
    await p.click('text=另存範本'); await p.until(`/^畫風的資料夾沒有變更/.test(${said})`); assert.equal(await p.run(`document.querySelector('#recipeSource').value`), '沒有空間');
    assert.match(p.problems.splice(0).filter(x => !/404.+styles\/%E6%99%A8/.test(x)).join(), /^[^,]*500[^,]*styles\/save[^,]*$/, 'the menu may have asked for the preview at its old address, and nothing else went wrong');
    fs.unlinkSync(styles); await aside(styles + '-aside', styles);
    await save(p, '另存範本'); assert.equal(disk()['新的'][0].text, '沒有空間');
    // Out as one file and back in, with the odd name and the pictures.
    await p.click('#styleClose'); await pick(p, odd); await open(p); const before = disk()['夜雨 誰'];
    await p.click('#styleExport'); const packed = path.join(folder, 'odd.zip'); fs.writeFileSync(packed, await exported());
    await p.click('#recipeDelete'); await p.click('#recipeDelete'); await p.until(`${said}==='已刪除。'`); assert.ok(!disk()['夜雨 誰']);
    await p.go(url); assert.equal(await p.run(`!!ownNamed('${odd}')`), false, 'it stays away');
    await open(p, '#styleOpen'); await upload('#styleImport', packed); await p.until(`/^已匯入/.test(${said})`);
    const back = disk()['夜雨 誰']; assert.deepEqual([back[0].name, back[0].text, back[1]], [odd, before[0].text, before[1]]);
    assert.deepEqual(q.problems, []);
  },
};
