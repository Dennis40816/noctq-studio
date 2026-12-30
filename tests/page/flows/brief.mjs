import assert from 'node:assert/strict';
import {control, shown, text, finished, p, send, make} from '../kit.mjs';

export default {
  async brief() {
    // While a picture is drawn, the server says only which step it is at. The page shows that, and all of the list comes when something else has changed.
    await make('a red fox'); await control({steps_delay: .5});
    await p.run(`{const real=window.fetch;window.heard=[];window.fetch=async(a,o)=>{const r=await real(a,o);if(a==='/api/jobs'&&!o?.method&&r.status===200){const t=await r.clone().text();heard.push([Object.keys(JSON.parse(t)).join(),t.length]);}return r;};}`);
    const alone = `heard.filter(([keys])=>keys==='steps')`, counted = text('#isleStep'), now = `data.jobs.find(j=>j.id===data.active)`;
    await send('a green teapot'); await p.until(`${alone}.length>1&&/\\d+ ?\\/ ?\\d+/.test(${counted})`, 'the steps come alone'); assert.equal(await p.run(`${alone}.every(([,n])=>n<1000)`), true);
    const step = await p.run(counted), had = await p.run('heard.length'); await p.until(`${counted}!==${JSON.stringify(step)}&&heard.slice(${had}).some(([keys])=>keys==='steps')`, 'and are shown'); assert.match(await p.run(`${now}.prompt`), /^a green teapot/, 'the rest of it stays');
    // A page that does not have this picture asks for all of the list, and so does one that wants it anew.
    await p.run(`data.jobs=data.jobs.filter(j=>j.id!==data.active)`); await p.until(`!!${now}`, 'the picture is there again'); await p.run(`studio.show(${now})`);
    const before = await p.run('heard.length'); await p.run('listingTag=null;listingBody=null;void poll()'); await p.until(`heard.slice(${before}).some(([keys])=>keys!=='steps')`, 'all of it on request');
    await control({steps_delay: .01}); await p.until(finished(2), 'the picture is done'); await p.until(`${shown('#canvasPhoto')}&&!${shown('#canvasWaiting')}&&studio.current()===data.jobs[0].id&&!data.active`, 'and is on the canvas'); assert.equal(await p.run('data.jobs.length'), 2);
  },
};
