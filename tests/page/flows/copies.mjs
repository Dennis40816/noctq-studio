// {"away": false, "phone": true, "settings": {"tailscale": {}}, "proxy": true}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, HERE, p, person, fresh, pair, drafts, until, workbench, claims, posts, browser} from '../kit.mjs';

export default {
  // A tab that was closed with words of its own, and a workbench whose history is an older copy, as after a crash and last night's backup.
  async copies() {
    const {q, same, more, box} = await pair('copies'), {claim, end} = claims(), all = async () => (await drafts()).map(d => d.body.prompt), t2 = person(await browser.page(1366, 768, true)); await t2.go(HERE);
    const DB = path.join(folder, 'main', 'data', 'board-history.sqlite3'), kept = path.join(folder, 'older.sqlite3'), copy = (from, to) => { for (const tail of ['', '-wal', '-shm']) { fs.rmSync(to + tail, {force: true}); if (fs.existsSync(from + tail)) fs.copyFileSync(from + tail, to + tail); } };
    const back = async () => { for (const x of [p, q]) await x.until(`!pollingError`, 'it is back'); };
    // The last words of a tab arrive after it was closed. The tab beside it shows them.
    await p.type('#prompt', 'a boat'); await same(t2, 'a boat', 'the second tab follows'); await same(q, 'a boat', 'the phone too'); await sleep(1500); await workbench('stop'); await t2.until(`!!pollingError`); await more(t2, ' at dusk with three lamps'); await sleep(700); await t2.send('Page.close').catch(() => { }); await sleep(500);
    await workbench('start'); await p.go(HERE); await until(async () => (await all()).some(s => /lamps/.test(s)), 'the words of the closed tab arrive'); await sleep(5000); claim(await box(p) === 'a boat at dusk with three lamps', 'the other tab shows them', await box(p)); await more(p, ', and fog'); await sleep(2500); claim((await all()).join('|').includes('lamps'), 'and they stay', await all());
    // Now the older copy. Both devices have newer words, and one sentence waits in the list.
    await fresh(p); await q.until(`prompt.value===''`); await sleep(3300); await q.type('#prompt', 'a harbour'); await same(p, 'a harbour', 'both'); await sleep(1200); await workbench('stop'); copy(DB, kept); await workbench('start'); await back();
    await more(q, ' at dawn with gulls'); await same(p, 'a harbour at dawn with gulls', 'both have the newer words'); const now = await (await fetch(HERE + 'api/shared')).json(); await posts('/api/shared', {store: now.store, writer: 'W-other', device: 'computer', rows: [{id: 'listed', kind: 'draft', key: 'new', n: 1, was: 0, body: {prompt: 'only in the list', intent: 'edit', pictures: [null, null], settings: {count: '1'}}}]}); await sleep(4000);
    await workbench('stop'); copy(kept, DB); await workbench('start'); await back(); await sleep(6000); const open = (await all()).sort(); claim(open.includes('a harbour at dawn with gulls') && open.includes('only in the list') && open.length === 2, 'the newer words are stored again, and once', open); claim(await box(p) === 'a harbour at dawn with gulls' && await box(q) === 'a harbour at dawn with gulls', 'and nobody lost them', [await box(p), await box(q)]);
    // A tab was closed when everything was stored, and then comes the older copy.
    const t3 = person(await browser.page(1366, 768, true)); await t3.go(HERE); await fresh(t3); await sleep(3500); for (const d of await drafts()) await posts('/api/shared', {store: (await (await fetch(HERE + 'api/shared')).json()).store, writer: 'W-other', device: 'computer', rows: [{id: d.id, kind: 'draft', key: d.key, n: Date.now(), was: d.rev, how: 'cleared'}]});
    for (const x of [p, q, t3]) await x.until(`prompt.value===''`); await sleep(3300); await q.send('Page.close').catch(() => { }); await workbench('stop'); await t3.until(`!!pollingError`); await p.type('#prompt', 'said in the first tab'); await t3.type('#prompt', 'said in a third tab'); await workbench('start'); await until(async () => (await all()).length === 2, 'both are stored'); await sleep(3500); assert.equal(await box(p), 'said in the first tab');
    await t3.send('Page.close').catch(() => { }); await sleep(500); await workbench('stop'); copy(kept, DB); await workbench('start'); await p.go(HERE); await sleep(6000);
    claim((await all()).includes('said in a third tab'), 'the sentence of a tab that was closed is stored again', await all());
    p.problems.length = 0; end();
  },
};
