import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {shown, shut, text, p, group, isle, tidy} from '../kit.mjs';

export default {
  async dialogs() {
    await p.click('#exampleMenu summary');
    await tidy('more');
    await p.key('Escape', 27);
    await p.click('#artMenu summary');
    await tidy('art styles');
    await p.click('#styleOpen');
    await p.until(`document.querySelector('#styleDialog').open`);
    await tidy('styles');
    await p.run(`(()=>{const c=document.querySelector('#styleChoice');c.selectedIndex=Math.min(2,c.options.length-1);c.dispatchEvent(new Event('change'))})()`);
    await sleep(100);
    await tidy('one style');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#styleDialog,#styleDialog *')].filter(e=>e.checkVisibility()&&/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1).map(e=>e.className||e.id).filter(n=>n!=='style-editor')`), [], 'one scroll area');
    await p.click('#styleClose');
    assert.equal(await p.run(`document.querySelector('#styleDialog').open`), false);
    await p.click('#settingsOpen');
    for (const id of ['drawBox', 'modelBox', 'backupBox', 'settingsMore']) { await group(id); await tidy('settings: ' + id); }
    await p.key('Escape', 27);
    await p.click('#wayCard'); await p.until(shown('#isleCard'), 'the page of the card'); await isle.press('rare');
    await tidy('graphics card');
    if (process.platform === 'win32') await p.until(`/[0-9]/.test(${text('#ramReadout')})`, 'the memory of the computer is shown');
    assert.equal(await p.run(text('#runtimeQueue')), '本工作台目前沒有工作');
    // The open page reads the card once per second. Two readings never run at the same time, and the seconds go on without an answer.
    await p.run(`(()=>{const real=window.fetch;window.reads=0;window.going=0;window.most=0;window.late=0;window.card=null;window.fetch=async(u,...r)=>{
      if(u==='/api/steps')window.plans=(window.plans??0)+1;if(u!=='/api/gpu-status')return real(u,...r);reads++;going++;most=Math.max(most,going);
      try{const a=await real(u,...r),x=await a.json();if(late)await new Promise(f=>setTimeout(f,late));return Response.json({...x,gpu:x.gpu&&{...x.gpu,util:3},lease:window.card??x.lease});}finally{going--;}};})()`);
    const watched = async seconds => { const times = new Set(), before = await p.run(`reads`); for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(100)) times.add(await p.run(text('#runtimeTime'))); return [times.size, await p.run(`reads`) - before]; };
    const [times, reads] = await watched(6);
    assert.ok(times >= 5 && times <= 8 && reads >= 5 && reads <= 7, `${times} times and ${reads} readings in 6 s`);
    assert.equal(await p.run(`[${text('#leaseLine')},${text('#leaseModel')}].join('|')`), '顯卡空閒|');
    const other = {state: 'busy', environment: 'test', mine: false, task: 'vision', label: '讀圖', model: 'Qwen4', use: '看圖', seconds: 57, waiting: []}, card = value => p.run(`window.card=${JSON.stringify(value)}`);
    const below = `document.querySelector('#isleCard .meters').getBoundingClientRect().top`, place = await p.run(below);
    assert.equal(await p.run(text('#sizenote')), '1920 × 1080');
    await card(other); await p.until(`${text('#leaseModel')}==='模型：Qwen4（看圖）'`, 'the model of the other workbench'); await tidy('the card of another workbench');
    assert.match(await p.run(text('#leaseLine')), /^顯卡由「test」環境使用中（讀圖，已 5[78] 秒）$/);
    await p.run(`window.late=4000`); const started = await p.run(`reads`); await p.until(`/已 1 分 0[01] 秒/.test(${text('#leaseLine')})`, 'the seconds go on while the answer is late', 6000);
    assert.ok(await p.run(`reads`) - started <= 2 && await p.run('most') === 1, 'one reading at a time');
    assert.equal(await p.run(below), place, 'the figures stay where they are');
    await p.run(`window.late=0`); await card({...other, model: undefined, use: undefined}); await p.until(`${text('#leaseModel')}==='那邊沒有寫是哪個模型，不影響畫圖'`, 'another program does not have to name it', 8000);
    await card({...other, state: 'warm', task: 'warm', use: null}); await p.until(`${text('#leaseModel')}==='模型：Qwen4'`, 'a model that is only kept'); assert.equal(await p.run(below), place);
    await p.run(`window.plans=0`); await card({...other, mine: true, task: 'chat'}); await p.until(`plans>0`, 'the steps are asked for again when the card changes');
    await card(null); await p.until(`${text('#leaseLine')}==='顯卡空閒'&&plans>1`);
    await p.press(20, 600); await p.until(`!${shown('#isleSheet')}`, 'a press beside it closes the page'); await p.key('Escape', 27);
    await sleep(1100); const [, closed] = await watched(5);
    assert.ok(closed <= 1, `${closed} readings in 5 s while it is closed`);
    // The sign at the top tells who has the card, and its page has the way to a training.
    const pill = async (value, words) => { await card(value); await p.until(`(metricsNext=0,void refreshHardware(),${shown('#runtimeOpen')}&&${text('#runtimeState')}.includes(${JSON.stringify(words)}))`, 'the pill says ' + words); };
    await pill(other, '「test」環境使用中（讀圖'); await tidy('the pill');
    assert.equal(await p.run(`document.querySelector('#runtimeOpen').getAttribute('aria-label')`), '顯卡使用中，打開詳細');
    await isle.open(); assert.match(await p.run(text('#leaseLine')), /「test」環境使用中（讀圖/); await tidy('the page of the card'); await isle.shut();
    await pill({...other, mine: true, label: '讀圖'}, '本工作台使用中（讀圖'); await isle.open(); assert.equal(await p.run(text('#isleFoot')), '', 'no training runs, so there is no way to one'); await isle.shut();
    await pill({...other, mine: true, task: 'train', label: '訓練畫風'}, '本工作台使用中（訓練畫風'); await isle.open(); assert.equal(await p.run(text('#isleFoot .main')), '打開訓練視窗');
    await isle.press('train'); await p.until(`document.querySelector('#trainDialog').open`, 'the window of the training'); await shut();
    await card(null); await p.until(`(metricsNext=0,void refreshHardware(),${isle.rest}&&${isle.says}==='顯卡空閒')`, 'the sign says when nothing works');
    await p.click('#historyToggle');
    await p.click('#keys');
    await tidy('keys');
    await p.key('Escape', 27);
  },
};
