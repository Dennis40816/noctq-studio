import assert from 'node:assert/strict';
import path from 'node:path';
import {control, shown, text, p, tidy, make} from '../kit.mjs';

export default {
  async outdated() {
    // The workbench has another page to give than the one that is open, as after an update or with a new model. The words stay.
    await control({steps_delay: 0}); await make('one'); const own = await p.run('PAGE.page'); assert.match(own, /^\w{12}$/); assert.equal(await p.run(shown('#undoArchive')), false, 'nothing to say yet');
    for (const [w, h] of [[390, 844], [0, 0]]) {
      if (w) await p.phone(w, h); else { await p.touch(false); await p.size(1440, 900); }
      await p.run(`PAGE.page='from-before'`); await make('another'); await p.until(`${text('#toastText')}.startsWith('工作台更新過了')&&document.querySelector('#undoArchive').checkVisibility()`, 'it says so'); assert.equal(await p.run(text('#undoLabel')), '重新載入');
      await tidy('an old page'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `outdated-${w || 1440}.png`));
      await p.run(`hideToast();document.dispatchEvent(new Event('visibilitychange'))`); await p.until(`document.querySelector('#undoArchive').checkVisibility()`, 'and again to somebody who comes back');
      await p.type('#prompt', 'words that are not sent'); await p.run(`document.dispatchEvent(new Event('visibilitychange'))`); await p.click('#undoArchive');
      await p.until(`document.readyState==='complete'&&PAGE.page==='${own}'&&typeof data==='object'&&data.jobs.length>0`, 'the new page'); assert.equal(await p.run(`document.querySelector('#prompt').value`), 'words that are not sent'); await p.type('#prompt', '');
    }
  },
};
