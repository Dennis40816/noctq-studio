// Every small sign is large enough for a finger and nothing covers it. What copies text copies all of it.
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';

export async function leftSigns({p, control, ollama, shown, make, isle, send, deedRow}) {
  const wrong = [], shots = process.env.NOCTQ_PAGE_SHOTS;
  const check = async (where, selectors, visible = true) => {
    await sleep(200);
    if (shots) await p.shot(path.join(shots, 'signs-' + where + '.png'));
    for (const selector of selectors) {
      const problem = await p.run(`(()=>{
        const e=document.querySelector(${JSON.stringify(selector)});
        if(!e)return 'missing';
        if(!e.title||!e.ariaLabel)return 'no tooltip or accessible name';
        if(!e.querySelector('svg')&&!/^[×＋]$/.test(e.textContent))return 'no sign';
        const caption=[...e.childNodes].some(n=>n.nodeType===3&&/[^\\s×＋]/.test(n.textContent)||n.localName==='span'&&!n.classList.contains('visually-hidden'));
        if(caption)return 'still has a caption';
        if(!${visible})return '';
        const r=e.getBoundingClientRect();
        if(r.width<44||r.height<44)return 'size '+r.width+' x '+r.height;
        if(!e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))return 'covered';
        return '';
      })()`);
      if (problem) wrong.push(where + ' ' + selector + ' ' + problem);
    }
  };
  await p.phone(412, 836);
  await check('controls', ['#noticeClose','#memoryClose','#infoClose','#talkClose','#toastClose','#promptPairClose','#backToDraft','#keysDialog button','#diagnoseCopy','#importUp','#trainAdd','#picDrop','#backupStop','#trainStop','.layer-back','#wideCopy', '#talkStop', '#talkSend', '#removeStyle', '#previewSave', '#canvasLarge', '#addImage', '#rm1', '#rm2', '#phoneCopy',
    '#workflowInspector .image-preview-close', '#compareDialog .image-preview-close', '#placesDialog .icon', '#diagnoseDialog .icon'], false);
  await p.click('#homeArt'); await p.until(shown('#styleOpen'));
  await check('styles', ['#styleOpen']);
  await p.click('#styleOpen'); await p.until(shown('#styleDialog'));
  await p.run("document.querySelector('#shotAdd').scrollIntoView({block:'center'})");
  await check('reference', ['#shotAdd']);
  await p.click('#styleClose');
  if (await p.run(shown('#setBox'))) await p.key('Escape', 27);
  await p.click('#talkOpen'); await p.until(shown('#talkText'));
  const answer = '一盞燈。\n\n```text\n一扇窗。\n```';
  await control({answer, delay: 1.5, pace: 0}, ollama);
  await p.type('#talkText', '寫兩個物件'); await p.click('#talkSend');
  await p.until("document.querySelector('#talkSend').textContent==='停止'", 'the answer has started');
  await check('talk-stop', ['#talkSend']);
  if (!await p.run("!!document.querySelector('#talkSend[aria-label=停止回答][title=停止回答] .halt')")) wrong.push('the stop sign still says send');
  await p.until(`document.querySelector('#talkSend').disabled&&${shown('.talk-deeds button')}`);
  await check('talk', ['.talk-deeds button', '.code-head [data-do=copy]']);
  await p.run('navigator.clipboard.writeText=async s=>{window.copied=s}');
  await p.click('.code-head [data-do=copy]'); await p.until("window.copied?.trim()==='一扇窗。'", 'copy the code alone');
  await p.run('hideToast()'); await p.click('.talk-deeds button');
  await p.until(`window.copied===${JSON.stringify(answer)}`, 'copy the whole answer');
  await p.run('hideToast()'); await p.click('#talkClose');
  await control({steps_delay: .5}); await send('船在海上');
  await p.until(`data.jobs[0]?.step>0&&${shown('#emergencyStop')}`);
  await isle.open(); await check('stop', ['#isleFoot [data-act=stop]']);
  await p.run("document.querySelector('#lineOpen').click()");
  await p.until(shown('#queueList button')); await check('queue', ['#queueList button']);
  await p.click('#queueList button'); await p.until('!data.active&&wasStopped(data.jobs[0])');
  await p.click('#queueDialog .image-preview-close'); await p.until('studio.home()');
  await control({steps_delay: .01}); await make('河邊有一盞燈');
  await p.click('#canvasLarge'); await p.until('imagePreview.open');
  await check('picture', ['#previewStar', '#previewRefine', '#previewRedo', '#previewEdit', '#previewSave', '#previewFolder', '#previewDrop']);
  await p.click('#previewDots'); await p.click(await deedRow('previewInfo')); await p.until(shown('#info'));
  await check('information', ['#infoClose']);
  await p.click('#infoClose'); await p.until('imagePreview.open&&!document.querySelector("#info").open');
  await check('returned', ['#previewDrop']);
  assert.deepEqual(wrong, []);
}
