// {"settings": {"ollama": true, "helper_clip": ""}, "jobs": 260}
import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {shown, p, LONG, walk} from '../kit.mjs';

export default {
  async reach2() {
    const {bad, tell, see, step} = walk();
    await p.phone(390, 844); await p.click('#homeAll'); await sleep(200);
    await step('looking', async () => { await p.click('#reel .tile'); await p.until(shown('#canvasPhoto')); await sleep(300); await see('looking'); await p.phone(390, 844);
      await p.click('#aboutMore'); await sleep(200); await see('all its words'); await p.phone(390, 844); if (await p.run(`document.querySelector('#about').classList.contains('open')`)) await p.click('#aboutMore');
      await p.click('#deeds summary'); await see('deeds'); await p.phone(390, 844); if (!await p.run(`document.querySelector('#deeds').open`)) await p.click('#deeds summary'); await p.click('#canvasInfo'); await sleep(300); await see('info'); await p.run(`document.querySelector('#infoClose').click()`); });
    await p.phone(390, 844);
    await step('large', async () => { await p.run(`document.querySelector('#canvasLarge').click()`); await p.until('imagePreview.open'); await sleep(300); await p.run(`imagePreview.classList.remove('bare')`); await sleep(200); await see('large', [[390, 844], [360, 640], [844, 390]]); await p.key('Escape', 27); });
    await p.phone(390, 844);
    await step('changing', async () => { await p.click('#canvasEdit'); await p.until(shown('#modePicture')); await sleep(300); await see('changing'); await p.phone(390, 844);
      await p.type('#prompt', LONG); await sleep(200); await see('changing with long words'); await p.phone(390, 844); await p.run(`document.querySelector('#prompt').focus()`); await see('with the keyboard', [[390, 510], [360, 380], [844, 200]]);
      await p.phone(390, 844); await p.click('#writeWide'); await sleep(200); await see('the whole screen for the words'); await p.phone(390, 844); await p.click('#wideDone'); });
    await p.phone(390, 844);
    await step('how it is drawn', async () => { await p.type('#prompt', ''); await p.click('#modeNew'); await p.click('#setOpen'); await sleep(200); await see('how it is drawn'); await p.phone(390, 844); for (const id of ['exampleMenu', 'writeMenu']) { await p.click(`#${id} summary`); await sleep(150); await see('how it is drawn, ' + id); await p.phone(390, 844); await p.click(`#${id} .sheet-back`); } await p.click('#backToLook'); });
    await p.phone(390, 844);
    await step('drawing', async () => { await p.click('#modeEdit').catch(() => {}); if (!await p.run(shown('#circleOpen'))) await p.click('#canvasEdit'); await p.click('#circleOpen'); await p.until(`document.querySelector('#drawDialog').open&&document.querySelector('#drawBase').naturalWidth>0`); await sleep(300); await see('drawing'); await p.run(`document.querySelector('#drawClose').click()`); });
    await p.phone(390, 844);
    await step('the menu', async () => { await p.click('#moreOpen'); await sleep(200); await see('the menu'); await p.phone(390, 844); await p.click('#wayCard'); await sleep(300); await see('the page of the card'); await p.click('#isleShut'); });
    assert.deepEqual(bad, []);
  },
};
