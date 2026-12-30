// {"trash": 230}
import assert from 'node:assert/strict';
import {p, tidy} from '../kit.mjs';

export default {
  async trash() {
    const rows = `document.querySelectorAll('#jobs .job').length`;
    await p.click('#historyToggle');
    await p.click('#trash');
    await p.until(`(document.querySelector('#history').scrollTop=1e6,!olderBusy&&document.querySelector('#more').hidden)`, 'who goes down comes to the end');
    assert.equal(await p.run(rows), 230, 'every deleted row can be reached');
    assert.equal(await p.run(`[...document.querySelectorAll('#jobs .job')].every((n,i)=>n.id==='job-'+(230-i).toString(16).padStart(32,'0'))`), true, 'in order');
    await p.run(`document.querySelector('#history').scrollTop=0`); await tidy('all of the trash');
    // A row restored from the last page leaves the trash, and the rest stays loaded.
    await p.run(`confirmArchive(['${'3'.padStart(32, '0')}'],false)`);
    await p.until(`document.querySelector('#archiveDialog').open`);
    await p.click('#archiveConfirm');
    await p.until(`data.trash.length===229&&data.jobs.length===1`, 'one row goes back');
    // A newly deleted row pushes the last one off the first page.
    await p.run(`confirmArchive(['${'3'.padStart(32, '0')}'],true)`);
    await p.until(`document.querySelector('#archiveDialog').open`);
    await p.click('#archiveConfirm');
    await p.until(`data.trash.length===230&&new Set(data.trash.map(j=>j.id)).size===230`, 'no row is lost between the pages');
  },
};
