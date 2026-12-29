// Room above the start button, plain words in the trash, and a group that is stopped halfway.
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';

export async function leftPage({p, control, shown, text, circle, send}) {
  const wrong = [], shots = process.env.NOCTQ_PAGE_SHOTS;
  const look = async name => { await sleep(300); if (shots) await p.shot(path.join(shots, name + '.png')); };
  const check = (ok, reason) => { if (!ok) wrong.push(reason); };
  const box = id => `document.querySelector('#${id}').getBoundingClientRect()`;
  await p.phone(360, 640);
  await p.type('#prompt', '夜晚的港口，船上有燈');
  await p.click('#setOpen'); await p.until(shown('#wayBox .way-line'));
  await look('settings-360x640');
  const space = await p.run(`${box('setGo')}.top-${box('wayBox')}.bottom`);
  check(space >= 15.5, 'the whole line of steps leaves room above the start button: ' + space);
  await p.key('Escape', 27); await p.until('!' + shown('#setBox'));
  await p.phone(412, 836);
  await p.click('#historyToggle'); await p.click('#trash'); await p.until(shown('#trashHint p'));
  await look('trash-412x836');
  check(!/核實|獨佔|專屬/.test(await p.run(text('#trashHint p'))), 'the trash explains deletion in plain words');
  await p.click('#purgeAll'); await p.until(shown('#purgeText'));
  await look('trash-confirm-412x836');
  // One and all of them: the same plain words, and the same name on the button. These cards have no picture, so none is spoken of.
  const asks = async title => { const said = await p.run(`[purgeTitle.textContent,purgeText.textContent,purgeConfirm.textContent].join('|')`); check(said === title + '|不能復原。參考圖和別張還在用的檔案會留著。|永久刪除', 'the question before it is deleted: ' + said); await p.click('#purgeDialog [value=cancel]'); await p.until(`!purgeDialog.open`); };
  await asks('永久刪除垃圾桶裡的 2 筆？'); const one = '#jobs .job .archive-row[aria-label^=永久刪除]'; await p.click(one); await p.until(shown('#purgeText')); await look('trash-one-412x836'); await asks('永久刪除這一筆？');
  await p.click(one); await p.until('purgeDialog.open'); await p.click('#purgeConfirm'); await p.until(`data.trash_count===1&&${shown('#toast')}`); check(await p.run(text('#toastText')) === '已永久刪除 1 筆。', 'the answer counts as the question did: ' + await p.run(text('#toastText'))); await look('trash-gone-412x836'); await p.run('hideToast()');
  await p.click('#historyClose');

  // Stop the second of a group after the first one is drawn.
  await control({steps_delay: .15});
  await p.click('#setOpen'); await p.click('[data-count="4"]'); await p.click('#setGo');
  await p.until(`data.batch?.ids.length===2&&data.jobs[0].step>0&&${shown('#emergencyStop')}`, 'the second picture starts');
  await p.click('#emergencyStop'); await p.until(`!data.active&&wasStopped(data.jobs[0])`);
  await p.until(`!${shown('#canvasSet')}&&${shown('#aboutMates .whole')}`); await p.click('#aboutMates .whole'); await p.until(shown('.batch-dialog[open] .batch-open .lack'));
  await look('stopped-412x836');
  check(/已停止/.test(await p.run(text('.batch-open .lack'))) && /已停止/.test(await p.run(text('#aboutFacts'))), 'the caption agrees with the stopped picture');
  await p.click('.batch-card:first-child .batch-open'); await p.until(`imagePreview.open&&${shown('#previewEdit')}`);
  await p.click('#previewEdit'); await p.until(`!imagePreview.open&&${shown('#prompt')}`);
  await control({mode: 'ok', steps_delay: .01, writer: JSON.stringify({zh: '左側的柔光，低彩度，細細的顆粒。', en: 'Soft light from the left, a muted palette, fine film grain and calm, even contrast.'})});
  await p.run('hideToast()');
  await p.type('#prompt', '夜晚的港口，船上有燈');
  await p.click('#takeFirst label:has(#intentStyle)'); await p.until('!!adoptedStyle', 'the look is learnt');
  await p.run('hideToast();prompt.blur()');
  for (const [w,h] of [[412,836],[360,640],[390,844],[844,390],[1366,768]]) {
    if (w > 1000) { await p.touch(false); await p.size(w,h); } else await p.phone(w,h);
    await p.run(`document.documentElement.style.setProperty('text-size-adjust','${w === 390 ? '130%' : ''}')`);
    await look('learnt-' + w + 'x' + h);
    check(await p.run(`${text('#counter')}===prompt.value.length+' 字'&&${text('#adoptedCount')}===adoptedStyle.length+' 字'`), 'count the sentence separately at ' + w);
    const row = await p.run(`[...document.querySelectorAll('#adoptedStyle>.row>*')].filter(e=>e.checkVisibility()).map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})`);
    const aligned = row.every(([,y,,h]) => Math.abs(y + h / 2 - row[0][1] - row[0][3] / 2) < 1);
    const apart = row.length >= 2 && row.at(-1)[0] - row.at(-2)[0] - row.at(-2)[2] >= 8;
    const tappable = w > 1000 || row.slice(-2).every(([,,width,height]) => width >= 44 && height >= 44);
    check(aligned && apart && tappable, 'one row at ' + w + ': ' + JSON.stringify(row));
  }
  await p.phone(412, 836);
  await p.type('#prompt', '夜晚的港口，船上有燈'.repeat(6)); await p.run('prompt.blur()');
  await look('count-412x836');
  check(await p.run(`${shown('#counter')}&&${text('#counter')}==='60 字'`), 'the header shows only the sixty characters typed');
  await p.click('#takeFirst label:has(#intentEdit)');
  await p.run("quantity.value='1';quantity.oninput()");
  await circle(p);
  await control({mode: 'oom', steps_delay: .01});
  await send('把燈換成紅色');
  await p.until(`!data.active&&data.jobs[0].status==='failed'&&data.jobs[0].options.region_mask&&${shown('#canvasRetry')}`);
  await p.click('#canvasRetry'); await p.until(`!restoring&&!!regionFile&&prompt.value==='把燈換成紅色'`);
  await look('restored-412x836');
  check(await p.run(`!document.querySelector('#regionPanel').open&&[prompt,submit].every(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})`), 'the mark comes back without covering the sentence or start');

  assert.deepEqual(wrong, []);
}
