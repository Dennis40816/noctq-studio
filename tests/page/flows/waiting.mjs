import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, tidy} from '../kit.mjs';

export default {
  // Pictures that come before the new training has a name wait for it.
  async waiting() {
    const cards = `[...document.querySelectorAll('.train-card img:not(.clear)')].map(i=>i.alt)`, said = text('#trainNote'), whole = path.join(folder, 'whole folder'), at = [683, 400];
    const drop = async files => { for (const type of ['dragEnter', 'dragOver', 'drop']) await p.send('Input.dispatchDragEvent', {type, x: at[0], y: at[1], data: {items: [], files, dragOperationsMask: 1}}); };
    const open = async () => { await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(shown('#trainName')); };
    await open(); await p.until(`/給它一個名字/.test(${said})`);
    await p.run(`(()=>{const real=XMLHttpRequest.prototype.open;window.imported=0;XMLHttpRequest.prototype.open=function(way,url){if(url.startsWith('/api/style-import'))imported++;return real.call(this,way,url);};})()`);
    await drop([path.join(folder, 'base.png'), path.join(folder, 'small.png')]);
    await p.until(`/先收著 2 張圖片/.test(${said})`, 'they wait'); await tidy('pictures wait for a name');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'training-waiting.png'));
    await drop([whole]); await p.until(`/先收著 4 張圖片/.test(${said})`, 'a folder joins them');
    assert.equal(await p.run('imported'), 0, 'pictures are no file to import');
    await p.type('#trainName', '先放圖'); await p.click('text=建立');
    await p.until(`${cards}.length===4&&/跳過 1 個/.test(${said})`, 'all of them go in by themselves');
    assert.deepEqual(await p.run(cards), ['base.png', 'small.png', 'tall-2.png', 'tall.png']);
    assert.equal(await p.run(`document.querySelectorAll('.train-card textarea')[2].value`), '直的圖，旁邊有描述', 'with the words beside them');
    // With the built-in model nothing is corrected at first. When the training also begins by itself, nobody sees the wrong phrases, so the page says what that means.
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `training-${name}.png`)); } };
    assert.deepEqual(await p.run(`[document.querySelector('#trainFix').checked,${shown('#trainUnfixed')}]`), [false, false]);
    await p.click('#trainStraight'); await p.until(shown('#trainUnfixed'), 'wrong phrases are only marked'); assert.match(await p.run(text('#trainUnfixed')), /也會一起拿去訓練/);
    await tidy('wrong phrases are trained too'); await look('unfixed');
    await p.size(390, 844); await tidy('the same on a phone'); await p.run(`document.querySelector('#trainUnfixed').scrollIntoView({block:'center'})`); await look('unfixed-phone'); await p.size(1366, 768);
    await p.click('#trainFixOn'); await p.until(`document.querySelector('#trainFix').checked&&!${shown('#trainUnfixed')}`, 'one press turns it on');
    // They belong to the new one only.
    await p.pick('#trainChoice', ''); await p.until(shown('#trainName')); await drop([path.join(folder, 'photo.png')]); await p.until(`/先收著 1 張圖片/.test(${said})`);
    await p.pick('#trainChoice', '先放圖'); await p.until(`${cards}.length===4`); await sleep(500); assert.equal(await p.run(`${cards}.length`), 4, 'another training does not get them');
    // What is no picture is still read as a file to import.
    await p.pick('#trainChoice', ''); await p.until(shown('#trainName')); await drop([path.join(whole, 'notes.pdf')]); await p.until('imported===1'); await p.until(`/這不是 LoRA/.test(${text('#importNote')})&&!!document.querySelector('#importAt').textContent`, 'the window says why, and offers another way'); p.problems.length = 0;
  },
};
