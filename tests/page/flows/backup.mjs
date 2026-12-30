import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, tidy, make} from '../kit.mjs';

export default {
  // From the finished files to a look that draws, and a copy that brings everything back.
  // Backups from the settings: where to, what of it is private, now, and back again.
  async backup() {
    const PATIENT = 90000; // A backup is a program of its own, and gives way to all others. On a busy computer it takes its time.
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `backup-${name}.png`)); } };
    const there = path.join(folder, '備份 #1'), note = text('#backupNote'), box = name => `[...document.querySelectorAll('#backupBox .pack-row')].find(x=>x.querySelector('span').textContent==='${name}').querySelector('input')`;
    const ask = (where, body) => p.run(`fetch('/api/${where}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.status)`);
    const files = () => fs.readdirSync(there, {recursive: true}).join(), idle = `!document.querySelector('#backupNow').disabled`, open = async () => { await p.run(`document.querySelector('#exampleMenu').open=true;document.querySelector('#settingsOpen').click();document.querySelector('#settingsDialog').scrollTop=0;document.querySelector('[aria-controls=backupBox]').click();window.places=()=>['#settingsDialog','[aria-controls=settingsMore]','#backupTitle'].map(s=>document.querySelector(s).getBoundingClientRect()).map(r=>[r.top,r.height]).join();window.wasAt=places()`); await p.until(`document.querySelectorAll('#backupPlace option').length>1`); assert.equal(await p.run(`places()===wasAt`), true, 'nothing beside or above the backups moves when they arrive'); };
    const how = text('[aria-controls=backupBox] small'), folded = `['More','Private','Back'].map(x=>document.querySelector('#backup'+x+'Now').textContent)`, warned = `[/備份：/.test(document.querySelector('#settingsOpen').title),...['[aria-controls=backupBox]','#backupPrivate'].map(s=>document.querySelector(s).classList.contains('warned'))]`; // The models are missing here too, and the button says that as well.
    for (const [name, file] of [['水彩', 'base.png'], ['家人照片', 'small.png']]) { // The same picture in both would make both of them private.
      const drawn = fs.readFileSync(path.join(folder, file)).toString('base64');
      assert.equal(await ask(`training/${encodeURIComponent(name)}/create`, {}), 200); assert.equal(await ask(`training/${encodeURIComponent(name)}/picture`, {file: 'a.png', data: drawn}), 200); }
    await make('一隻狐狸');
    await open(); assert.match(await p.run(note), /^還沒有備份。選一個位置就會開始/); assert.equal(await p.run(`document.querySelector('#backupNow').disabled`), true); assert.deepEqual([await p.run(how), await p.run(folded)], ['還沒設定', ['選好位置就會做 · 6 項', '還沒有密碼', '還沒有備份過']], 'what is folded away says how it is'); await tidy('no backup yet'); await look('none');
    await p.pick('#backupPlace', 'own'); await p.type('#backupFolder', there); await p.key('Enter', 13);
    await p.until(`/^還沒有備份過。每天 04:00 會自動做/.test(${note})`, 'the place is kept'); assert.equal(await p.run(`document.querySelector('#settingsDialog').open`), true, 'Enter does not close the window');
    assert.match(await p.run(note), /還沒有密碼，所以沒有備份歷史紀錄、參考圖、草稿和對話、畫好的圖。.*設好密碼.*其他的照常備份。/);
    // One of them is private. Without a password it stays here, as do the history and the pictures, and the page says so.
    await p.click('#backupPrivate summary'); await p.run(`${box('家人照片')}.click()`); await p.until(`${box('家人照片')}.checked&&/還沒有密碼。設好之後/.test(${text('#backupSecret')})&&/1 份私人的畫風或訓練/.test(${note})`, 'the page has heard of it'); // Until then the text grows, and the button moves away from the click.
    await p.click('#backupNow'); await p.until(`/^上次備份：20.*多了 \\d+ 個檔案/.test(${note})&&${idle}`, 'the first backup', PATIENT); assert.match(await p.run(note), /還沒有密碼，所以沒有備份歷史紀錄、參考圖、草稿和對話、畫好的圖、1 份私人的畫風或訓練。/);
    assert.match(files(), /水彩 2/); assert.doesNotMatch(files(), /家人|歷史紀錄|圖片|NoctQ_|私人/); assert.match([await p.run(how), ...await p.run(folded)].join('|'), /^上次 20\S+ \S+\|每天 04:00 · 6 項\|還沒有密碼 · 1 份私人\|最近一次 20/); assert.deepEqual(await p.run(warned), [false, false, false]); await look('no-password');
    await p.click('#backupMake'); const made = await p.run(`document.querySelector('#backupPassword').value`); assert.match(made, /^([0-9a-z]{4}-){5}[0-9a-z]{4}$/);
    await tidy('a password'); await look('private');
    await p.click('#backupKeep'); await p.until(`/^密碼已經存在這台電腦/.test(${text('#backupSecret')})`); assert.equal(await p.run(`document.querySelector('#backupPassword').value`), '', 'it is not shown again');
    assert.equal(await p.run(`fetch('/api/backup?all=1').then(r=>r.text()).then(x=>x.includes(${JSON.stringify(made)}))`), false);
    await p.click('#backupNow'); for (let n = 0; n < PATIENT / 50 && !/私人.*\.zip/.test(files()); n++) await sleep(50);
    await p.until(`${idle}&&/^上次備份/.test(${note})&&!/沒有密碼/.test(${note})`, 'the private ones are there too', PATIENT);
    assert.match(files(), /私人.[0-9a-f]{32}\.zip/); assert.doesNotMatch(files(), /家人|歷史紀錄|圖片|NoctQ_/);
    // Windows does not give the password back, as after a new installation. The page says so, once beside the picture and in the settings, and the same password goes on.
    const kept = path.join(folder, 'main', 'data', 'backup', 'password.bin'), was = fs.readFileSync(kept); fs.writeFileSync(kept, 'of another account');
    await p.key('Escape', 27);
    // The page asks by itself now and then. An answer from before, that comes late, does not hide what is known since.
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{if(!String(u).endsWith('/api/backup'))return real(u,...r);window.fetch=real;const old=await real(u,...r),said={...await old.json(),lost:false};await new Promise(go=>window.lateBackup=go);return Response.json(said);};window.first=backups.watch();})()`);
    await p.until(`!!window.lateBackup`); await p.run('backups.watch()'); await p.run('(lateBackup(),first)'); assert.match(await p.run(text('#noticeText')), /備份密碼讀不出來了.*再輸入一次/);
    assert.deepEqual(await p.run(warned), [true, true, true], 'seen from outside, layer by layer'); assert.match(await p.run(`document.querySelector('#settingsOpen').title`), /^設定\n.*備份：密碼讀不出來了$/s); assert.equal(await p.run(`document.querySelector('#settingsOpen').classList.contains('warned')`), true); await p.click('#noticeAction'); assert.equal(await p.run(shown('#backupBox')), true, 'the button leads to the backups');
    await p.until(`/^這台電腦存的密碼讀不出來了/.test(${text('#backupSecret')})`); assert.match(await p.run(note), /這台電腦存的密碼讀不出來了，所以沒有備份歷史紀錄、參考圖、草稿和對話.*再輸入一次，就會一起備份。/);
    assert.equal(await p.run(`document.querySelector('#backupSecret').className`), 'error'); await tidy('a password that is lost'); await look('lost');
    await p.type('#backupPassword', made); await p.click('#backupKeep'); await p.until(`/^密碼已經存在這台電腦/.test(${text('#backupSecret')})&&${idle}`, 'the password is known again', PATIENT); assert.notDeepEqual(fs.readFileSync(kept), was); await p.until(`!(${warned}).includes(true)`, 'and it is quiet again');
    // The names are those of the menu. A folder cannot have every one of them.
    await p.run(`saveLook({name:'夜/雨: 誰?',text:'下雨的夜景'})`); await p.key('Escape', 27); await open(); await p.until(`document.querySelectorAll('#backupNames input').length===3`); assert.match(await p.run(`document.querySelector('#backupNames').textContent`), /夜\/雨: 誰\?畫風 · 資料夾「夜雨 誰」/);
    // What goes along, and when.
    await p.click('#backupMore summary'); assert.match(await p.run(`document.querySelector('#backupItems').textContent`), /訓練資料2 個 · \d+ KB.*畫好的圖1 個/);
    await p.run(`${box('畫好的圖')}.click()`); await p.until(`fetch('/api/backup?all=1').then(r=>r.json()).then(x=>!x.items.find(i=>i.id==='pictures').on)`); await p.pick('#backupAt', '05:30'); await p.until(`fetch('/api/backup').then(r=>r.json()).then(x=>x.at==='05:30')`);
    await p.click('#backupPrivate summary'); await tidy('the items'); await look('items'); await p.click('#backupMore summary');
    // Both trainings are deleted here. One click brings them back, under their names.
    for (const name of ['水彩', '家人照片']) assert.equal(await ask(`training/${encodeURIComponent(name)}/forget`, {}), 200);
    await p.click('#backupBack summary'); await p.until(`document.querySelectorAll('#backupPick input').length>4&&${idle}`); assert.match(await p.run(`document.querySelector('#backupPick').textContent`), /水彩.*歷史紀錄加密 · .*畫好的圖加密 · 1 個.*訓練「家人照片」私人/); assert.equal(await p.run(`document.querySelector('#backupOpenRow').hidden`), false); await tidy('the way back'); await p.run(`document.querySelector('#backupPick').scrollIntoView()`); await look('restore');
    await p.click('#backupRestore'); await p.until(`/補回了訓練 2 個。/.test(${text('#backupDone')})`, 'both are back', PATIENT);
    assert.equal(await p.run(`fetch('/api/training').then(r=>r.json()).then(x=>x.styles.map(s=>s.name).sort().join())`), ['家人照片', '水彩'].sort().join());
    await look('restored'); await p.size(390, 844); for (const id of ['#backupMore', '#backupPrivate']) await p.run(`document.querySelector('${id}').open=true`); await tidy('backups on a phone'); await p.run(`document.querySelector('#backupBox').scrollIntoView()`); await look('phone'); await p.run(`document.querySelector('#backupPrivate').scrollIntoView()`); await look('phone-more');
    for (const id of ['#backupMore', '#backupPrivate', '#backupBack']) await p.run(`document.querySelector('${id}').open=false`);
    await p.run(`document.querySelector('#settingsDialog').scrollTop=0`); await look('phone-short'); await p.size(1400, 900); await look('done');
    // One that is marked after it was stored lies there without a password. The page names the file, and leaves it where it is.
    // So does everything that an older version put there.
    const reopen = async () => { await p.key('Escape', 27); await open(); };
    for (const [kind, name] of [['圖片', 'NoctQ_Wide_1.png'], ['圖片', 'NoctQ_Wide_2.png'], ['歷史紀錄', '2026-01-01 040000.zip']]) { fs.mkdirSync(path.join(there, kind), {recursive: true}); fs.writeFileSync(path.join(there, kind, name), 'x'); }
    await reopen(); await p.until(`!document.querySelector('#backupExposed').hidden`, 'it is told in red'); const bare = await p.run(text('#backupExposed')); assert.match(bare, /^備份的資料夾裡有 3 個私人的檔案沒有加密：\s「歷史紀錄」資料夾裡的 1 個檔案\s「圖片」資料夾裡的 2 個檔案\s.*舊版放的.*自己到那個資料夾刪除/); assert.equal(await p.run(`document.querySelector('#backupExposed').className`), 'error');
    await tidy('files of an older version'); await look('older'); await p.size(390, 844); await tidy('and on a phone'); await look('older-phone'); await p.size(1400, 900);
    for (const kind of ['圖片', '歷史紀錄']) { assert.notEqual(fs.readdirSync(path.join(there, kind)).length, 0); fs.rmSync(path.join(there, kind), {recursive: true}); }
    await reopen(); await p.until(`document.querySelector('#backupExposed').hidden`, 'they are gone');
    const before = files(), told = text('#backupExposed'); assert.equal(await p.run(`document.querySelector('#backupExposed').hidden`), true);
    await p.run(`${box('水彩')}.click()`); await p.until(`/^備份的資料夾裡有 1 個私人的檔案沒有加密.*訓練.水彩 20.*自己到那個資料夾刪除/s.test(${told})`, 'it is told at once'); await tidy('a file without a password'); await look('exposed');
    assert.equal(files(), before); await p.run(`${box('水彩')}.click()`); await p.until(`document.querySelector('#backupExposed').hidden`); await p.key('Escape', 27);
    // Backups that stop working are told once, beside the picture.
    await p.run(`(()=>{const real=window.fetch;window.fetch=(u,...r)=>u==='/api/backup'?real(u,...r).then(x=>x.json()).then(x=>Response.json({...x,warning:{id:'x',text:'已經 4 天沒有備份。'}})):real(u,...r);return backups.watch()})()`);
    assert.equal(await p.run(text('#noticeText')), '已經 4 天沒有備份。'); await tidy('a warning'); await look('warning');
    assert.equal(await p.run(how), '很久沒有備份'); await p.click('#noticeAction'); await p.until(shown('#backupBox')); await p.key('Escape', 27);
    await p.run('backups.watch()'); assert.equal(await p.run(`document.querySelector('#notice').hidden`), true, 'not a second time');
  },
};
