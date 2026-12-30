import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {shown, p, tidy} from '../kit.mjs';

export default {
  // The i beside a function says what it is for: under the mouse, with the keyboard and on a tap.
  async tips() {
    const bubble = `document.querySelector('#tipBubble')`, gone = `!${bubble}`;
    const inside = `(()=>{const r=${bubble}.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()`;
    await p.until(`/。/.test(document.querySelector('#presetTip').ariaLabel)`, 'the sizes say what they are for');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.tip')].filter(x=>!/^說明：./.test(x.ariaLabel)||/。。|：。|undefined/.test(x.ariaLabel)).map(x=>x.outerHTML)`), [], 'every i has words');
    await p.hover('#presetTip'); await p.until(shown('#tipBubble'), 'the mouse shows it'); assert.equal(await p.run(inside), true); await tidy('a tip');
    assert.equal(await p.run(`${bubble}.textContent`), await p.run(`document.querySelector('#presetTip').ariaLabel.slice(3)`));
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'tip.png'));
    await p.hover('#prompt'); await p.until(gone, 'and it leaves with the mouse');
    // In a dialog the first Escape closes only the bubble.
    await p.click('#settingsOpen'); await p.run(`document.querySelector('#settingsDialog .tip').focus({focusVisible:true})`);
    await p.until(shown('#tipBubble'), 'the keyboard shows it'); assert.equal(await p.run(inside), true); await tidy('a tip in a dialog');
    await p.key('Escape', 27); assert.deepEqual(await p.run(`[${gone},document.querySelector('#settingsDialog').open]`), [true, true]);
    await p.key('Escape', 27); await p.until(`!document.querySelector('#settingsDialog').open`);
    await p.click('#artMenu summary'); await p.click('#artMenu .tip'); await p.until(shown('#tipBubble')); assert.equal(await p.run(`document.querySelector('#artMenu').open`), true, 'the menu stays open');
    await p.size(390, 844); await sleep(200); await p.run(`document.querySelector('#artMenu').open=true`);
    await p.click('#artMenu .tip'); await p.until(shown('#tipBubble')); assert.equal(await p.run(inside), true, 'it fits on a phone'); await tidy('a tip on a phone');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'tip-phone.png'));
  },
};
