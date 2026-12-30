// {"settings": {"ollama": true, "basalt": true}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {shown, p} from '../kit.mjs';

export default {
  // Names that begin the same way must be told apart, in the open list and where only one line is free.
  async endings() {
    const same = 'Muse-Glimmer-1.5-30B-Uncensored-STQ-', a = same + '2.50bpw', b = same + '3.00bpw';
    const shot = async name => { if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, name + '.png')); };
    for (const [w, h] of [[390, 844], [320, 568], [1366, 768]]) {
      if (w < 800) await p.phone(w, h); else { await p.touch(false); await p.size(w, h); }
      await p.run(`document.querySelector('#talkOpen').click()`); await p.until(shown('.talk-hello')); await p.run(`(n=>{HELPERS['basalt:a']=n[0];HELPERS['basalt:b']=n[1];const m=document.querySelector('#talkModel');m.replaceChildren(...n.map((x,i)=>nameOption(x,'basalt:'+'ab'[i])));m.hidden=false;})(${JSON.stringify([a, b])})`); await p.until(shown('#talkModel'), 'the menu of the models'); await sleep(300);
      const labels = await p.run(`[...document.querySelector('#talkModel').options].map(o=>[o.textContent,o.label])`);
      assert.deepEqual(labels.map(x => x[0]), [a, b]); assert.ok(labels.every(([all, one]) => one.length < all.length && one.endsWith(all.slice(-7))), 'closed it keeps the end: ' + JSON.stringify(labels));
      await p.click('#talkModel'); await sleep(350); await shot('names-open-' + w);
      const open = await p.run(`[...document.querySelector('#talkModel').options].map(o=>{const r=o.getBoundingClientRect();return [r.left>=0,r.right<=innerWidth,o.scrollWidth<=o.clientWidth+1,r.height>0,o.label===o.textContent];})`);
      assert.ok(open.flat().every(Boolean), 'the whole name is in the list at ' + w + ': ' + JSON.stringify(open)); await p.key('Escape', 27); await sleep(200); assert.ok((await p.run(`document.querySelector('#talkModel').selectedOptions[0].label`)).includes('…'), 'closed again it is short'); await shot('names-closed-' + w);
      await p.run(`document.querySelector('#talkClose')?.click()`); await sleep(200);
      const ends = await p.run(`(()=>{const box=document.createElement('div');box.style.cssText='position:fixed;top:0;left:0;width:150px;z-index:99';const s=nameEnds(document.createElement('span'),${JSON.stringify(b)});box.append(s);document.body.append(box);const r=s.lastChild.getBoundingClientRect(),out=[s.textContent,r.right<=150.5,r.width>20,s.lastChild.textContent];box.remove();return out;})()`);
      assert.deepEqual(ends, [b, true, true, b.slice(-8)]);
    }
  },
};
