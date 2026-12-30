// {"away": true, "settings": {"ollama": true, "helper_clip": ""}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, ollama, HERE, way, control, shown, text, finished, p, person, group, tidy, send, make, browser} from '../kit.mjs';

export default {
  // A phone in the middle of something: its network goes, or its screen. The computer works on, and the page finds out by itself.
  async gone() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `gone-${name}.png`)); } };
    const says = text('#runtimeState'), done = async (n, what) => { for (const end = Date.now() + 30000; Date.now() < end; await sleep(100)) if ((await (await fetch(HERE + 'api/jobs')).json()).jobs.filter(j => j.status === 'done').length >= n) return; throw Error(what); };
    const back = async (n, what) => { await p.until(`${finished(n)}&&${shown('#canvasPhoto')}&&document.querySelector('#canvasPhoto').src.includes(data.jobs[0].id)&&document.querySelector('#canvasPhoto').naturalWidth>0`, what, 8000); };
    const model = values => control(values, ollama).then(r => r.json()); await p.size(390, 844);
    // No network while a picture is drawn.
    await control({steps_delay: .15}); await send('a small wooden boat'); await p.until(`!!data.active`); way.cut(); await p.until(`${says}==='連不上工作台，正在重連'`, 'it says what is the matter'); await tidy('without a network'); await look('lost');
    await done(1, 'the computer goes on without the phone'); await sleep(1500); way.join(); await back(1, 'the picture is there without a click'); await p.until(`${says}==='工作台閒置'`); await tidy('back again'); await look('back');
    // The screen goes off: the page stands still, and its connections are gone when it wakes up.
    await send('a red kite over the sea'); await p.until(`!!data.active`); await p.send('Page.setWebLifecycleState', {state: 'frozen'}); way.cut(); await done(2, 'also while the page sleeps'); way.join(); await p.send('Page.setWebLifecycleState', {state: 'active'});
    assert.equal(await p.run(`document.visibilityState`), 'hidden'); const other = person(await browser.page(390, 844)); await other.send('Page.bringToFront'); await p.send('Page.bringToFront'); await p.until(`document.visibilityState==='visible'`); await back(2, 'it wakes up with the picture');
    // The answer to the sending is lost, and the picture is not. The page does not claim that nothing was sent, and the words stay until the workbench says that they arrived.
    await control({steps_delay: .01}); way.lose('POST /api/jobs'); await send('a quiet harbour'); await p.until(`/^連不上工作台。無法確認是否已送出，請先看圖庫/.test(${text('#error')})`, 'it is not sure'); await look('unsure'); assert.equal(await p.run(`prompt.value`), 'a quiet harbour'); await p.click('#error .text-action'); assert.deepEqual(await p.run(`[${shown('#history')},${shown('#error')},prompt.value]`), [true, false, 'a quiet harbour'], 'one press leads to the list, and the words stay'); await p.click('#historyClose');
    await done(3, 'it had arrived'); await p.until(`data.jobs.length===3&&data.jobs[0].status==='done'`, 'and is found in the list', 8000); await p.until(`prompt.value===''&&!${shown('#error')}&&document.body.innerText.includes('剛才那句已經送出了。')`, 'then the box is empty and says why', 8000);
    // A photo as the camera of a phone stores it: lying on its side, with a note that says so.
    await p.file('#file1', [path.join(folder, 'camera.jpg')]); await p.until(shown('#thumb1'), 'the photo of the phone'); await p.type('#prompt', 'make it an evening'); await make('', 1); await p.hover('#home'); await tidy('an edited photo'); await look('photo');
    assert.equal(await p.run(`document.querySelector('#canvasPhoto').naturalHeight>document.querySelector('#canvasPhoto').naturalWidth`), true, 'it stands as it was taken');
    // A conversation: what has come stays and says that it is not all.
    const turn = part => `(document.querySelector('.turn:last-child ${part}')?.textContent??'')`; await model({answer: '第一句。' + '然後還有下一句。'.repeat(60), pace: .02, delay: 0}); await p.click('#talkOpen'); await p.until(shown('.talk-hello'));
    await p.type('#talkText', '說長一點'); await p.click('#talkSend'); await p.until(`${turn('.answer')}.length>40`, 'it comes word by word'); way.cut(); await p.until(`/連線斷了，正在接回去。電腦上會繼續寫。/.test(${turn('')})`, 'it is cut off, and says so'); assert.equal(await p.run(`${turn('.answer')}.length>40`), true); await tidy('a part of an answer'); await look('talk');
    // The computer went on with it, so nobody asks again.
    way.join(); await p.until(`!pollingError&&${turn('.answer')}.length===${4 + 8 * 60}&&!/連線/.test(${turn('')})&&document.querySelector('#talkSend').textContent==='送出'`, 'the whole answer comes by itself'); await model({answer: '這次說完了。', pace: 0}); await p.key('Escape', 27); await p.run(`document.querySelector('#talkClose')?.click()`);
    // A backup is followed to its end, however long the phone was away.
    await p.run(`(()=>{const real=window.fetch,wait=window.setTimeout;window.ended=false;window.followed=0;window.setTimeout=(f,ms,...r)=>wait(f,ms===1000||ms===5000?30:ms,...r);window.fetch=async(u,...r)=>{const a=await real(u,...r);if(!String(u).startsWith('/api/backup')||window.ended)return a;window.followed++;return Response.json({...await a.json(),folder:'D:/there',running:{do:'backup',done:3,total:9,text:'圖片'}});};})()`);
    await p.click('#settingsOpen'); await group('backupBox'); await p.until(`/^正在備份/.test(${text('#backupNote')})`); await p.run(`document.querySelector('#backupNow').onclick()`); await p.until('window.followed>4'); way.cut(); await sleep(1500); const before = await p.run('window.followed'); way.join(); await p.until(`window.followed>${before}`, 'it is looked after again', 8000); await p.run('window.ended=true'); await p.until(`!/^正在備份/.test(${text('#backupNote')})`, 'the end is told', 8000);
    // The switch itself.
    await p.run(`document.querySelector('#settingsDialog').close()`); await p.click('#settingsOpen'); await group('phoneBox'); await p.until(shown('#phoneCard')); way.cut(); await p.run('phone.look()'); await p.until(`/^連不上工作台。/.test(${text('#phoneState')})`); way.join(); await p.until(`/^已經打開/.test(${text('#phoneState')})&&${shown('#phoneCard')}`, 'it looks again by itself', 9000);
    p.problems.length = 0; // The lost requests.
  },
};
