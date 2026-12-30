// {"away": false, "phone": true, "settings": {"tailscale": {}}, "proxy": true}
import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {p, pair, drafts, claims} from '../kit.mjs';

export default {
  // A line with some delay, and an input method that is in the middle of a word.
  async line2() {
    const {q, same} = await pair('line2'), {claim, end} = claims(), spy = `(()=>{window.posts=[];const real=fetch;window.fetch=(u,o)=>{if(String(u)==='/api/shared'&&o?.method==='POST')posts.push(Date.now());return real(u,o);};})()`;
    await q.send('Network.enable'); await q.run(spy);
    for (const [latency, keys, pace] of [[150, 60, 150], [400, 60, 150], [0, 200, 0]]) {
      await q.send('Network.emulateNetworkConditions', {offline: false, latency, downloadThroughput: -1, uploadThroughput: -1}); await q.type('#prompt', '海邊的車站，雨後的黃昏。'.repeat(40)); await sleep(2500); await q.run(`posts.length=0;prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`);
      const began = Date.now(); for (let n = 0; n < keys; n++) { await q.send('Input.insertText', {text: '字'}); if (pace) await sleep(pace); } const seconds = (Date.now() - began) / 1000; await sleep(1800); const sent = await q.run('posts.length'); claim(sent >= 1 && sent <= Math.ceil(seconds / 2) + 3, `${latency} ms: a sending every two seconds at the most`, [sent, 'in', seconds]); await same(p, await q.run('prompt.value'), 'and the last letter is there');
    }
    await q.send('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1}); await q.type('#prompt', '在海邊'); await same(p, '在海邊', 'stored'); await sleep(2500); await q.run(`prompt.focus();prompt.setSelectionRange(prompt.value.length,prompt.value.length)`);
    await q.send('Input.imeSetComposition', {text: 'ㄒㄧㄚ', selectionStart: 3, selectionEnd: 3}); await sleep(2000); claim(await p.run('prompt.value') === '在海邊', 'half a word is not sent', await p.run('prompt.value')); await q.send('Input.insertText', {text: '下'}); await same(p, '在海邊下', 'the whole one is');
    // An input method that never closes its word, as for English on some phones, does not hold the sentence back for good.
    await q.send('Input.imeSetComposition', {text: 'rain', selectionStart: 4, selectionEnd: 4}); await same(p, '在海邊下rain', 'after a while it goes as it is'); assert.equal((await drafts()).length, 1); p.problems.length = q.problems.length = 0; end();
  },
};
