// {"browsers": 2}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, HOME, control, shown, text, upload, exported, styles, disk, p, tidy, make} from '../kit.mjs';

export default {
  async looks() {
    const label = text('#artLabel'), last = 'data.jobs[0]', shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, name + '.png')); } }, shots = `document.querySelectorAll('#recipeShots .shot').length`;
    const files = [path.join(folder, 'base.png'), path.join(folder, 'small.png')];
    const open = async () => { await p.click('#artMenu summary'); await p.until(`document.querySelector('#artMenu').open`); };
    const change = async button => { await open(); await p.click(button); await p.until(`document.querySelector('#styleDialog').open`); }, edit = () => change('#artEdit');
    const cover = name => `document.querySelector('#artOwn .look:has([value="m:${name}"]) img')`;
    // Two pictures and a name are enough for a look of one's own.
    await open(); assert.equal(await p.run(shown('#artOwnRow')), false, 'nothing to change yet'); await p.key('Escape', 27);
    await change('#styleOpen');
    assert.deepEqual(await p.run(`[document.querySelector('#styleChoice').value,document.querySelector('#recipeEdit').open]`), ['new', true], 'a new look starts empty');
    await p.file('#shotFile', files);
    await p.until(`${shots}===2&&!${shown('#shotAdd')}`, 'two pictures, and no room for a third');
    assert.match(await p.run(`document.querySelector('#recipeSource').value`), /和參考圖相同的畫法/);
    await p.type('#recipeName', '我的畫風');
    await tidy('a look with pictures');
    await p.click('text=另存範本');
    await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('text=用這個畫風');
    assert.equal(await p.run(label), '我的畫風');
    await open();
    assert.match(await p.run(text('#artNote')), /附上 2 張參考圖/);
    await p.until(`${cover('我的畫風')}?.naturalWidth>0`, 'the list shows the picture');
    assert.equal(await p.run(`${cover('我的畫風')}.src===location.origin+ownNamed('我的畫風').pictures[0]`), true, 'the first style picture stands for the look');
    assert.deepEqual(await p.run(`[${text('#artOwnName')},${shown('#artEdit')},${shown('#artLora')}]`), ['我的畫風', true, false], 'it can be changed, and it has no files to choose from');
    await tidy('the list with an own picture');
    await p.key('Escape', 27);
    await make('a red fox');
    assert.deepEqual(await p.run(`[${last}.style_urls.length,${last}.reference_url??null,${label}]`), [2, null, '我的畫風']);
    await p.click('#canvasInfo');
    assert.equal(await p.run(`document.querySelectorAll('#infoRefs img').length`), 2);
    await p.key('Escape', 27);
    // The result on the canvas can stand for the look instead. The style pictures stay as they are.
    await p.click('#canvasEdit'); await edit();
    assert.deepEqual(await p.run(`[document.querySelector('#recipeName').value,document.querySelector('#recipeEdit').open]`), ['我的畫風', true], 'its name and words are open at once');
    assert.equal(await p.run(text('[for=styleChoice]')), '要編輯的畫風');
    await p.click('#coverNow');
    await p.until(`/儲存後生效/.test(${text('#recipeNote')})&&document.querySelector('#coverPick img').naturalWidth>0`);
    await tidy('the preview of a look');
    await p.click('text=更新範本');
    await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('#styleClose'); await open();
    await p.until(`${cover('我的畫風')}?.src===location.origin+ownNamed('我的畫風').cover`, 'the chosen preview is in the list');
    assert.equal(await p.run(`ownNamed('我的畫風').pictures.length`), 2);
    await p.key('Escape', 27);
    // The pictures are still there after a reload, and an edit leaves them out.
    await p.run('save()'); await p.go(HOME);
    await p.until(`${label}==='我的畫風'&&artPictures().length===2`, 'the pictures outlive the page');
    await p.file('#file1', [files[1]]); await p.until(shown('#thumb1')); await p.click('#undoArchive'); // it waits until it is asked for
    await open(); assert.match(await p.run(text('#artNote')), /不附參考圖/); await p.key('Escape', 27);
    await p.click('#rm1');
    // One picture less, for this time only: the saved look keeps both.
    await edit();
    await p.until(`${shots}===2`);
    await p.run(`document.querySelector('#recipeEdit').open=true`);
    await p.click('#recipeShots .shot button');
    await p.click('text=用這個畫風');
    assert.deepEqual(await p.run(`[art.key,artPictures().length,ownNamed('我的畫風').pictures.length]`), ['once', 1, 2]);
    await p.run('save()'); await p.until(`lookPictures.read('once').then(x=>x.length===1&&x[0] instanceof Blob)`, 'the picture is stored'); await p.go(HOME);
    await p.until(`art.key==='once'&&artPictures().length===1`, 'a look for one time keeps its picture too');
    // A look that was changed and not saved says so, and one press saves it as it is used.
    const said = text('#toastText'), offer = `${shown('#undoArchive')}&&${text('#undoLabel')}==='存起來'`;
    await p.run(`setArt({key:'m:我的畫風',values:{}})`); await edit(); await p.type('#recipeSource', '粗黑線條'); await p.click('text=用這個畫風');
    await p.until(offer); assert.equal(await p.run(said), '已選畫風「我的畫風」。只用這一次，還沒存。'); await tidy('a look that is not saved'); await shot('style-unsaved');
    assert.deepEqual(await p.run(`[art.key,ownLooks.find(x=>x.name==='我的畫風').text==='粗黑線條']`), ['once', false]);
    await p.click('#undoArchive'); await p.until(`art.key==='m:我的畫風'&&/已儲存/.test(${said})`, 'it is saved and in use');
    assert.deepEqual(await p.run(`[ownLooks.filter(x=>x.name==='我的畫風').map(x=>x.text),artPictures().length]`), [['粗黑線條'], 2], 'the look that was open has the new words and its pictures');
    // Unchanged, it is only chosen.
    await edit(); await p.click('text=用這個畫風'); await p.until(`/尚未送出/.test(${said})`); assert.equal(await p.run(shown('#undoArchive')), false);
    // Without a name the window comes back with everything in it.
    await change('#styleOpen'); await p.pick('#styleChoice', 'new'); await p.type('#recipeSource', '水彩，[天氣]的光線'); await p.type('#recipeFields input', '雨天'); await p.click('text=用這個畫風');
    await p.until(offer); await p.click('#undoArchive'); await p.until(`document.querySelector('#styleDialog').open`);
    assert.deepEqual(await p.run(`[document.querySelector('#recipeSource').value,document.querySelector('#recipeFields input').value,document.activeElement.id,${text('#recipeNote')}]`), ['水彩，[天氣]的光線', '雨天', 'recipeName', '取個名稱，按「另存範本」。']);
    // The name of another look is not taken over.
    await p.type('#recipeName', '我的畫風'); await p.click('text=用這個畫風'); await p.until(offer); await p.click('#undoArchive'); await p.until(`/已經有同名的畫風/.test(${text('#recipeNote')})`);
    assert.equal(await p.run(`ownLooks.find(x=>x.name==='我的畫風').text`), '粗黑線條');
    await p.type('#recipeName', '雨天水彩'); await p.click('text=用這個畫風'); await p.until(offer); await p.click('#undoArchive');
    await p.until(`art.key==='m:雨天水彩'&&artNow().text==='水彩，雨天的光線'`, 'a new look keeps its field, and what was filled in stays');
    assert.equal(await p.run(`ownLooks.find(x=>x.name==='雨天水彩').text`), '水彩，[天氣]的光線');
    // The settings of the first job bring the saved look back.
    await p.click('#canvasInfo').catch(() => {});
    await p.run(`restore(data.jobs.find(j=>j.style_urls?.length===2))`);
    await p.until(`art.once?.name==='我的畫風'`, 'with the words it had then'); await p.run(`setArt({key:'m:我的畫風',values:{}})`);
    // A look that is deleted goes to the trash as a whole.
    await edit();
    await p.run(`document.querySelector('#recipeEdit').open=true`);
    await p.click('#recipeDelete'); await p.click('#recipeDelete');
    await p.until(`!ownNamed('我的畫風')&&/已刪除/.test(${text('#recipeNote')})`); assert.deepEqual(Object.keys(disk()), ['雨天水彩']); assert.deepEqual(fs.readdirSync(path.join(styles, '.trash', '我的畫風', '畫風圖')).sort(), ['參考圖-1.png', '參考圖-2.png', '預覽.jpg']);
    // A look of words alone gets its first result as the preview.
    await p.pick('#styleChoice', 'new');
    await p.type('#recipeName', '只有文字'); await p.type('#recipeSource', 'thin pencil lines');
    await p.click('#recipeSoft');
    await p.click('text=另存範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('text=用這個畫風');
    await open(); assert.equal(await p.run(`!!${cover('只有文字')}`), false); await p.key('Escape', 27);
    await make('a blue boat');
    await p.until(`!!ownNamed('只有文字').cover`, 'the first result is the preview');
    await open(); await p.until(`${cover('只有文字')}?.naturalWidth>0`); await tidy('a look with its first result'); await p.key('Escape', 27);
    // Soft colouring belongs to the look: the job has it, the settings bring it back, and the dialog shows it.
    assert.deepEqual(await p.run(`[${last}.options.style.soft,${last}.result.shaped]`), [true, false]);
    await p.run(`setArt(NO_ART);restore(${last})`);
    await p.until(`art.key==='m:只有文字'&&artNow().soft===true`);
    await edit(); assert.equal(await p.run(`document.querySelector('#recipeSoft').checked`), true);
    await p.pick('#styleChoice', 'preset'); assert.equal(await p.run(`document.querySelector('#recipeSoft').checked`), false);
    // A trained style: a file without words changes none of the person's, goes to the job with its strength, and comes back with the settings.
    await p.pick('#styleChoice', 'new');
    await p.until(`document.querySelectorAll('#recipeLora option').length===6`, 'the trained styles');
    assert.equal(await p.run(`document.querySelector('#strengthRow').hidden`), true);
    await p.type('#recipeName', '練過的'); await p.type('#recipeSource', 'NQ thick paint'); await p.pick('#recipeLora', 'mine-600.safetensors');
    await p.run(`(()=>{const s=document.querySelector('#recipeStrength');s.value='0.8';s.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    assert.deepEqual(await p.run(`[document.querySelector('#strengthRow').hidden,document.querySelector('#strengthValue').textContent,document.querySelector('#recipeSource').value]`), [false, '0.8', 'NQ thick paint']);
    await tidy('a trained style');
    await p.click('text=另存範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('text=用這個畫風'); await make('a green boat');
    assert.deepEqual(await p.run(`[${last}.options.style.lora,${last}.options.style.strength]`), ['mine-600.safetensors', .8]);
    await p.run(`setArt(NO_ART);restore(${last})`);
    await p.until(`art.key==='m:練過的'&&artNow().strength===.8`);
    const picked = `document.querySelector('#loraRows :checked')?.value`, words = `document.querySelector('#recipeSource').value`;
    await edit(); assert.equal(await p.run(picked), 'mine-600.safetensors');
    // A file from anywhere: the path is asked for, a copy stays here, and the look remembers where it came from.
    const from = text('#loraFrom'), head = JSON.stringify({ __metadata__: { noctq_name: '外面的', noctq_look: 'NQO wash' } });
    const size = Buffer.alloc(8), away = path.join(folder, '雲端.safetensors'); size.writeUInt32LE(Buffer.byteLength(head));
    await p.run(`document.querySelector('#recipeEdit').open=true`); await p.pick('#recipeLora', '+'); await p.until(shown('#recipePath')); await tidy('the path of a style file');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'style-path.png'));
    await p.type('#recipePath', away); await p.click('#recipeFetch'); await p.until(`/找不到這個檔案/.test(${text('#recipeNote')})`, 'a missing file is said in words');
    assert.match(p.problems.splice(0).join(), /^[^,]*400[^,]*style-file[^,]*$/, 'and the browser logs nothing else');
    fs.writeFileSync(away, Buffer.concat([size, Buffer.from(head)]));
    await p.click('#recipeFetch'); await p.until(`${picked}==='雲端.safetensors'`, 'the copy is chosen'); fs.unlinkSync(away);
    assert.ok((await p.run(from)).includes(away)); assert.equal(await p.run(words), 'NQO wash', 'the file is used with the words it was trained with');
    await p.click('#loraRows .lora-row:nth-child(1) label'); assert.deepEqual(await p.run(`[${picked},${words}]`), ['mine-600.safetensors', 'NQ thick paint'], 'the words of the person stay with the others');
    await p.click('#loraRows .lora-row:nth-child(2) label'); assert.deepEqual(await p.run(`[${picked},${words},${text('#sourceFor')}]`), ['雲端.safetensors', 'NQO wash', '用「雲端」時']);
    await tidy('a style file from a path'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'style-source.png'));
    await p.click('text=更新範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await p.click('text=用這個畫風'); await make('a red boat');
    assert.deepEqual(await p.run(`[${last}.options.style.lora,${last}.options.style.text,'source' in ${last}.options.style]`), ['雲端.safetensors', 'NQO wash', false], 'the path stays in the browser');
    // The menu changes the file of the look. The settings of a picture bring its own file back for one time, and the look keeps what was chosen.
    const now = `[artNow().lora??'',artNow().text,artNow().strength??1]`, chosen = `inTurn(()=>askLooks()).then(x=>x.styles.find(x=>x.name==='練過的').lora??'')`;
    await open(); assert.deepEqual(await p.run(`[...document.querySelector('#artLora').options].map(o=>o.value)`), ['mine-600.safetensors', '雲端.safetensors', '']);
    const take = async n => { await p.click('#artLora'); await p.click(`#artLora option:nth-child(${n})`); };
    await take(1); assert.deepEqual(await p.run(now), ['mine-600.safetensors', 'NQ thick paint', .8]); await tidy('a look with several files');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'style-pick.png'));
    await p.key('Escape', 27); await p.run(`setArt(NO_ART);restore(${last})`);
    await p.until(`art.key==='m:練過的'&&artNow().lora==='雲端.safetensors'`); assert.deepEqual([...await p.run(now), await p.run(chosen)], ['雲端.safetensors', 'NQO wash', 1, 'mine-600.safetensors']);
    await p.run('save()'); await p.go(HOME); await p.until(`artNow()?.lora==='雲端.safetensors'`, 'that choice outlives the page');
    await open(); await take(3); assert.deepEqual([...await p.run(now), await p.run(chosen)], ['', 'NQ thick paint', 1, '']);
    await take(2); await p.run(`document.querySelector('#artMenu').open=false`);
    await edit(); await p.until(`/不見了/.test(${from})`, 'the stand-in does not list the copy, so the look says where to get it again');
    await p.pick('#recipeLora', '+'); assert.equal(await p.run(`document.querySelector('#recipePath').value`), away);
    await p.pick('#recipeLora', 'other.safetensors'); assert.equal(await p.run(`document.querySelector('#loraFrom').hidden`), true, 'another file has another source');
    await p.click('#loraRows [aria-label="拿掉 other"]'); assert.equal(await p.run(`document.querySelectorAll('#loraRows .lora-row').length`), 3, 'a file can be taken off the look');
    // The whole look as one file: only what is here can go along. It comes back after the look is deleted.
    const has = `ownNamed('練過的')`;
    await p.file('#coverFile', [files[0]]); await p.until(`/儲存後生效/.test(${text('#recipeNote')})`); await p.click('#loraRows .lora-row:nth-child(2) label'); await p.click('text=更新範本'); await p.until(`/已儲存/.test(${text('#recipeNote')})`);
    await control({loras: ['mine-600.safetensors', '雲端.safetensors']});
    await p.click('#styleExport'); await p.until(`document.querySelectorAll('#packLoras .pack-row').length===2`);
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#packLoras input')].map(x=>[x.checked,x.disabled])`), [[false, true], [true, false]], 'a file that another folder holds stays here');
    assert.equal(await p.run(`document.querySelector('#packTrainingRow').hidden`), true, 'nothing was trained here');
    const whole = path.join(folder, '練過的.zip'); fs.writeFileSync(whole, await exported(async () => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'style-export.png')); }));
    await p.click('#recipeDelete'); await p.click('#recipeDelete'); await p.until(`!${has}&&/已刪除/.test(${text('#recipeNote')})`);
    await upload('#styleImport', whole); await p.until(`/已匯入/.test(${text('#recipeNote')})`, 'the look is back');
    assert.deepEqual(await p.run(`[${has}.text,${has}.lora,${has}.loras.length,${has}.loras[0].text,!!${has}.cover,document.querySelector('#recipeName').value]`), ['NQ thick paint', '雲端.safetensors', 1, 'NQO wash', true, '練過的']);
    await upload('#styleImport', whole); await p.until(`/已匯入/.test(${text('#recipeNote')})`); assert.deepEqual(Object.keys(disk()).sort(), ['只有文字', '練過的', '雨天水彩'], 'the same look twice is one look');
  },
};
