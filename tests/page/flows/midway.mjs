import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, control, shown, p, tidy} from '../kit.mjs';

export default {
  // What happens while somebody is in the middle of something: writing the next words, typing a number, reading on another page.
  async midway() {
    const value = `document.querySelector('#prompt').value`, long = '清晨的老街剛下過雨，石板路面映著兩側木造店家的暖黃燈光。一位穿深藍色風衣的女子撐著透明雨傘走在畫面右側。'.repeat(6), done = `data.jobs[0]?.status==='done'&&!data.active`;
    // A number of any size counts, and the key at its end only confirms it.
    await p.size(1366, 860); await p.go(HOME); await p.type('#prompt', 'a lantern'); await p.pick('#writeLength', 'own'); const before = await p.run('data.jobs.length');
    await p.run(`document.querySelector('#writeFew').select()`); await p.type('#writeFew', '870'); await p.until(shown('#writeFew')); await p.key('Enter', 13); assert.equal(await p.run('document.activeElement.id'), 'writeMost'); await p.type('#writeMost', '1033'); await p.key('Enter', 13); await sleep(300);
    assert.deepEqual(await p.run(`[data.jobs.length,${value},lengthNow()]`), [before, 'a lantern', '870-1033'], 'nothing is sent by it');
    await p.run(`document.querySelector('#submit').click()`); await p.until(`data.jobs.length===${before + 1}&&${done}`, 'a length that is no round number', 40000); assert.equal(await p.run('data.jobs[0].options.detail'), '870-1033'); await p.pick('#writeLength', 'usual');
    // The picture lands while the next words are typed. On a phone the box stays, with all of them.
    await p.phone(390, 844); await p.go(HOME); await p.run(`document.querySelector('#newPicture')?.checkVisibility()&&document.querySelector('#newPicture').click()`); await p.run(`document.querySelector('#writeDetails').checked&&document.querySelector('#writeDetails').click()`);
    await control({steps_delay: .4}); await p.run(`prompt.focus()`); await p.type('#prompt', 'a red fox'); await p.run(`document.querySelector('#submit').click()`); await p.until(`!!data.active&&${value}===''`); await p.run('prompt.focus()'); await p.type('#prompt', 'make it bl'); await p.until(done, 'it lands', 30000); await sleep(300);
    assert.deepEqual(await p.run(`[${shown('#prompt')},document.activeElement.id]`), [true, 'prompt'], 'the box stays under the fingers'); assert.equal(await p.run(value), 'make it bl'); await p.type('#prompt', 'make it blue'); await tidy('the next words beside a picture that has just landed');
    // A message about it waits until they are written, and then goes by itself.
    await p.phone(390, 420); await sleep(150); await p.run(`showNotice('畫好了：a red fox','看這張',()=>{})`); assert.equal(await p.run(shown('#notice')), false, 'it does not lie on what is typed'); await p.phone(390, 844); await p.run('prompt.blur()'); assert.equal(await p.run(shown('#notice')), true); await p.until(`document.querySelector('#notice').hidden`, 'it goes by itself', 12000);
    // Another picture is still being drawn when the page is loaded again. The words keep the picture that they are about.
    const base = await p.run('data.jobs[0].id'); await p.click('#homeOn'); await p.until(`slots[0]&&previous?.id==='${base}'`); await p.run('prompt.focus()'); await p.type('#prompt', 'make it blue and round');
    await control({steps_delay: 1.2}); await p.run(`fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({prompt:'a green teapot',preset:preset.value})}).then(r=>r.json()).then(j=>window.other=j.id)`); await p.until('!!data.active&&data.active===window.other'); await p.run('save()');
    await p.go(HOME); await p.until(`studio.box('change').slots[0]&&studio.box('change').previous?.id==='${base}'`, 'the picture of the draft is back'); await control({steps_delay: .01}); await p.until(`${done}&&data.jobs[0].prompt==='a green teapot'`, 'the other one is done', 60000); await sleep(400); await p.click('#homeOn');
    assert.deepEqual(await p.run(`[previous?.id,${value}]`), [base, 'make it blue and round'], 'and stays the one to change');
    // Sent from the whole screen for the words, by keys: that screen goes.
    await p.phone(390, 844); await p.run('prompt.focus()'); await p.run(`prompt.select()`); await p.type('#prompt', long); await p.phone(390, 420); await p.run('prompt.focus()'); await p.until(shown('#writeWide'), 'with the keyboard open some of it is out of sight'); await p.click('#writeWide'); await p.until(shown('#wideBar')); await p.key('Enter', 13, 2); await p.phone(390, 844); await p.until(`!${shown('#wideBar')}&&${value}===''`, 'back on the page'); await p.until(done, 'drawn', 40000); await p.until(shown('#canvasPhoto'), 'and the picture is there');
    // The text of a finished picture, to be changed: the box comes, and what was in it can be had back.
    await p.run(`document.querySelector('#writeDetails').checked||document.querySelector('#writeDetails').click()`); await p.run(`document.querySelector('#newPicture')?.checkVisibility()&&document.querySelector('#newPicture').click()`); await p.run(`studio.make(true);document.querySelector('#writeDetails').checked||document.querySelector('#writeDetails').click()`); await p.run('prompt.focus()'); await p.type('#prompt', 'a stone bridge'); await p.until('!submit.disabled', 'it can be sent'); await p.run(`document.querySelector('#submit').click()`); await p.until(`${done}&&data.jobs[0].options.typed==='a stone bridge'`, 'written and drawn', 40000);
    await p.until(shown('#about')); await p.run(`document.querySelector('#canvasEdit').click()`); await p.run('prompt.focus()'); await p.type('#prompt', 'an unsent sentence'); await p.run('prompt.blur()'); await p.click('#backToLook'); await p.run('studio.info(true)'); await p.click('#infoWords'); await p.click('#wordsList>section:nth-child(2) .words-put');
    assert.deepEqual(await p.run(`[${shown('#info')},${shown('#prompt')},${value}===data.jobs[0].prompt,studio.home(),studio.box('change').text]`), [false, true, true, true, 'an unsent sentence'], 'the text of a new picture is in the box of home, and the unsent sentence is where it was'); await p.click('#homeOn'); assert.equal(await p.run(value), 'an unsent sentence');
  },
};
