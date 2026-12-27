// Old conversations that begin with the same words can be told apart in the list.
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';

export async function leftTalk({p, control, ollama, tidy}) {
  const start = '清晨車站的黃銅燈要怎麼畫才不會反光？我想再加上', ends = ['山上的霧', '海邊的風', '街角的花'];
  await control({answer: '好。', pace: 0}, ollama);
  await p.phone(412, 836);
  await p.click('#talkOpen');
  await p.until(`!!document.querySelector('.talk-hello')`);
  for (const [i, words] of ends.entries()) {
    await p.type('#talkText', start + words);
    await p.click('#talkSend');
    await p.until(`document.querySelector('.answer')?.textContent.includes('好。')&&document.querySelector('#talkSend').disabled`, 'the answer');
    await p.click('#talkNew');
    await p.until(`document.querySelectorAll('.talk-past').length===${i + 1}&&!document.querySelector('.turn')`, 'the list');
  }
  const bad = [];
  for (const [w, h, letters = ''] of [[412, 836], [360, 640], [390, 844, '130%'], [844, 390], [1366, 768]]) {
    if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h);
    await p.run(`document.documentElement.style.setProperty('text-size-adjust','${letters}')`);
    await sleep(150);
    await p.run(`document.querySelector('.talk-row').scrollIntoView({block:'start'})`);
    await tidy('past conversations at ' + w);
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `talks-${w}x${h}.png`));
    // The distinguishing words must fit on screen, not just in textContent behind an ellipsis.
    const hidden = await p.run(`[...document.querySelectorAll('.talk-past span')].map((e,i)=>{
      const suffix=${JSON.stringify(ends.toReversed())}[i],at=e.textContent.indexOf(suffix);
      if(at<0)return suffix;
      const r=document.createRange();r.setStart(e.firstChild,at);r.setEnd(e.firstChild,at+suffix.length);
      return r.getBoundingClientRect().right>e.getBoundingClientRect().right+1?suffix:null;
    }).filter(Boolean)`);
    if (hidden.length) bad.push([w, hidden]);
  }
  assert.deepEqual(bad, [], 'each row shows what makes it different');
  await p.click('.talk-past');
  await p.until(`document.querySelector('.turn')?.textContent.includes(${JSON.stringify(start + ends.at(-1))})`, 'the whole question opens');
}
