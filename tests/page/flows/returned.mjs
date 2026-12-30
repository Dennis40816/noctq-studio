// {"trash": 230}
import assert from 'node:assert/strict';
import {HERE, HOME, shown, text, p} from '../kit.mjs';

export default {
  // Whatever is moved, by this page or by another one: a list that was loaded has no gaps, as far as it goes.
  async returned() {
    const id = n => n.toString(16).padStart(32, '0'), run = (from, to) => Array.from({length: to - from + 1}, (_, n) => id(from + n)), down = (from, to) => Array.from({length: from - to + 1}, (_, n) => from - n);
    const post = async (what, body) => { const r = await fetch(HERE + 'api/' + what, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-NoctQ-Board': '1', Origin: HERE.slice(0, -1)}, body: JSON.stringify(body)}); if (!r.ok) throw Error(`${what} ${r.status} ${await r.text()}`); return r.json(); }; // as another page does
    const more = async () => { for (let i = 0; i < 60 && await p.run(shown('#more')); i++) { await p.run(`document.querySelector('#more').click()`); await p.until('!olderBusy'); } };
    const known = place => `data.jobs.filter(j=>placeOf(j)==='${place}').map(j=>parseInt(j.id,16)).join()`, are = async (place, wanted, why) => p.until(`${known(place)}==='${wanted.join()}'`, why, 9000).catch(async e => { const now = (await p.run(known(place))).split(',').map(Number); throw Error(`${why}: ${now.length} of ${wanted.length}, not there: ${wanted.filter(n => !now.includes(n)).join()}, too many: ${now.filter(n => !wanted.includes(n)).join()}`); });
    const listed = async (wanted, why) => { await more(); assert.equal(await p.run(`[...document.querySelectorAll('#jobs .job')].map(j=>parseInt(j.id.slice(4),16)).join()`), wanted.join(), why); }, load = async () => { await p.go(HOME); if (!await p.run(shown('#history'))) await p.click('#historyToggle'); await p.until(`document.querySelectorAll('#jobs .job').length>0`); }, go = place => p.click(`.places [data-place="${place}"]`);
    // The next answers about where the pictures are: failed, or cut after so many rows.
    const where = answer => p.run(`(()=>{const real=window.realFetch??=window.fetch;window.questions=0;window.fetch=async(u,...r)=>{if(!String(u).endsWith('/api/folders/where'))return real(u,...r);questions++;${answer};};})()`);
    await post('archive', {ids: run(1, 230), archive: false}); const old = (await post('folders', {name: '很久以前', ids: run(1, 115)})).id;
    // All finished ones are loaded, and of the folder only its first page. Then the folder goes.
    await load(); await listed(down(230, 116), 'the finished ones'); await go(old); await are(old, down(115, 16), 'its first page'); await p.click('#folderEdit'); await p.click('#folderErase'); await are('', down(230, 1), 'all of them come back, also those that this page never had'); await listed(down(230, 1), 'and all are listed');
    await p.click('#undoArchive'); await are(old, down(115, 1), 'and into the folder again'); await listed(down(115, 1), 'the folder'); await go(''); await listed(down(230, 116), 'the finished ones again');
    // Another page moves some that this one does not know, into lists that were loaded to their end.
    const other = (await post('folders', {name: '別的', ids: run(1, 14)})).id; await load();
    await p.type('#search', 'deleted'); await p.until(`${text('#moreNote')}==='已載入 100 / 115 筆。'`, 'the line below counts the finished ones alone', 9000); await p.run(`document.querySelector('#search').value='';document.querySelector('#search').dispatchEvent(new Event('input'))`);
    await listed(down(230, 116)); await go(old); await listed(down(115, 15), 'the folder to its end');
    await post('folders/move', {ids: run(5, 6), to: old}); await are(old, [...down(115, 15), 6, 5], 'two more in the folder'); await post('folders/move', {ids: [id(10)], to: null}); await are('', [...down(230, 116), 10], 'and one among the finished ones'); await go(''); await listed([...down(230, 116), 10]);
    // Only a part is loaded. What comes back within it is there at once, and the button brings the rest.
    await post('folders/delete', {id: old}); await post('archive', {ids: run(101, 108), archive: true}); const kept = [...down(230, 15), 10, 6, 5], part = kept.filter(n => n < 101 || n > 108).slice(0, 200);
    await load(); await p.run('loadOlder()'); await are('', part, 'two pages'); await post('archive', {ids: run(101, 108), archive: false}); await are('', kept.filter(n => n >= part.at(-1)), 'what came back lies between them'); await listed(kept);
    // The question gets lost once, as with a phone. It is asked again although nothing else happens.
    await load(); await go(other); await listed([14, 13, 12, 11, 9, 8, 7, 4, 3, 2, 1], 'the other folder'); await go(''); await listed(kept);
    await where(`if(questions===1)throw new TypeError('Failed to fetch');return real(u,...r)`); await post('folders/delete', {id: other}); await are('', down(230, 1), 'after a question that was lost'); assert.ok(await p.run('questions') >= 2); await listed(down(230, 1));
    // More come back than one answer brings. The button is there for the others.
    const many = (await post('folders', {name: '很多', ids: run(1, 115)})).id; await load(); await listed(down(230, 116)); await where(`const a=await (await real(u,...r)).json();if(questions===1)for(const list of a.lists){list.whole=list.jobs.length<=10;list.jobs=list.jobs.slice(0,10);}return Response.json(a)`);
    await post('folders/delete', {id: many}); await are('', down(230, 6), 'the first of them'); assert.equal(await p.run(shown('#more')), true, 'and a way to the others'); await listed(down(230, 1), 'all of them');
    // The newest hundred and more go into a folder at once.
    await p.click('#manage'); await p.run(`for(const n of ${JSON.stringify(down(230, 111))})selected.add(n.toString(16).padStart(32,'0'));draw()`); await p.click('#bulkFolder'); await p.type('#folderName', '第一批'); await p.click('#folderNew button'); await are('', down(110, 1), 'the older ones are still there'); await listed(down(110, 1));
    // One that is thrown away and comes back is at its place again, also far down.
    await post('archive', {ids: [id(5)], archive: true}); await are('', down(110, 1).filter(n => n !== 5), 'one less'); await post('archive', {ids: [id(5)], archive: false}); await are('', down(110, 1), 'and there again');
    // The version before is put back while the page is open. It knows no folders, so every picture is a finished one.
    await p.run(`(()=>{const real=window.realFetch;window.fetch=async(u,...r)=>{if(String(u).includes('/api/folders'))return new Response('{}',{status:404});const a=await real(u,...r);if(!String(u).startsWith('/api/jobs')||a.status!==200)return a;const {folders,spread,placed,held,also,...rest}=await a.json();return Response.json(rest,{headers:a.headers});};})()`);
    await p.run('poll()'); await post('folders/delete', {id: await p.run('data.folders[0].id')}); await p.until('!data.folders'); await listed(down(230, 1), 'nothing is missing with the version before'); assert.equal(await p.run(`document.querySelectorAll('.places .place').length`), 1);
    p.problems.length = 0; // The request that failed on purpose.
  },
};
