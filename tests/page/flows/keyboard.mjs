// {"settings": {"ollama": true, "helper_clip": ""}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {HOME, shown, p, tidy, pictures, make} from '../kit.mjs';

export default {
  // On a phone the keyboard covers half of the page. So it only comes when somebody taps a field.
  async keyboard() {
    const field = `(e=>!!e?.matches('textarea,input:not([type=button],[type=checkbox],[type=color],[type=file],[type=radio],[type=range],[type=submit])')&&e.id)(document.activeElement)`;
    const away = async what => { await sleep(120); assert.equal(await p.run(field), false, 'no keyboard: ' + what); };
    await make('a red fox'); await make('a stone bridge');
    for (const [w, h] of [[390, 844], [844, 390]]) {
      await p.phone(w, h); await p.go(HOME); await p.until(shown('#form'), 'the page to write on'); await away('the first screen');
      await p.click('#homeAll'); await p.until(shown('#newPicture')); await away('all pictures'); await p.click('#newPicture'); await p.until('studio.home()'); await away('a new picture'); await tidy(`to write on ${w}x${h}`);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `keyboard-${w}.png`));
      await p.click('#setOpen'); await p.until(shown('#setBox')); await away('the settings'); await p.click('#setOpen');
      // A tap brings it. It stays while the words are wiped, and what is typed next goes into the box.
      await p.click('#prompt'); assert.equal(await p.run(field), 'prompt', 'a tap on the box'); await p.type('#prompt', 'a yellow bus'); await p.click('#promptClear'); assert.deepEqual(await p.run(`[${field},prompt.value]`), ['prompt', ''], 'it stays while somebody writes');
      await p.run(`document.activeElement.blur()`); await p.click('#backToLook'); await away('back to the picture');
      await p.run(`studio.show(data.jobs[0])`); await p.until(shown('#canvasEdit')); await p.click('#canvasEdit'); await p.until(shown('#modeNew')); await away('to change a picture');
      await p.click('#modeNew'); await away('a new one instead'); await p.click('#modeEdit'); await away('and back');
      await p.run(`replacePrompt(${JSON.stringify('a long sentence about a harbour '.repeat(30))},'',null)`); await p.until(shown('#writeWide')); await p.click('#writeWide'); await p.until(shown('#wideBar')); await away('the whole screen for the words');
      await p.click('#wideClear'); await away('wiped without writing'); await p.click('#wideDone'); await p.click('#backToLook');
      await p.click('#moreOpen'); await p.click('#historyToggle'); await p.until(shown('#history')); assert.equal(await p.run('document.activeElement.id'), 'historyClose'); await away('the library'); await p.click('#historyClose');
      await p.run(`document.querySelector('#talkOpen').click()`); await p.until(shown('.talk-hello')); assert.equal(await p.run('document.activeElement.id'), 'talkClose'); await away('the conversation');
      await p.click('#talkText'); assert.equal(await p.run(field), 'talkText'); await p.click('#talkClose');
      await p.run(`document.querySelector('#styleOpen').click()`); await p.until(`document.querySelector('#styleDialog').open`); await away('the styles'); await p.click('#styleClose');
      await p.run(`document.querySelector('#trainOpen').click()`); await p.until(shown('#trainName')); await away('a new training'); await p.click('#trainClose');
    }
    // With a mouse the cursor waits in the box, as before.
    await p.touch(false); await p.size(1366, 768); await pictures(); await p.click('#newPicture'); assert.equal(await p.run(field), 'prompt');
    await p.click('#talkOpen'); await p.until(shown('.talk-hello')); assert.equal(await p.run(field), 'talkText');
  },
};
