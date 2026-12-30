import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {shown, text, p, tidy, phones, touched, make} from '../kit.mjs';

export default {
  async words() {
    // The words of a picture: what was typed, what was written from it, and both. Each can be copied, or put into the box.
    const box = `document.querySelector('#prompt').value`, opened = `document.querySelector('#wordsDialog').open`, names = `[...document.querySelectorAll('#wordsList h3')].map(x=>x.textContent)`;
    const row = (n, part) => `#wordsList>section:nth-child(${n}) ${part}`, last = 'data.jobs[0]', both = `${last}.options.typed+'\\n\\n'+${last}.prompt`;
    await p.run(`navigator.clipboard.writeText=async t=>{window.copied=t}`);
    if (!await p.run('writeDetails.checked')) await p.run('writeDetails.click()');
    await make('一碗拉麵');
    assert.equal(await p.run(`${last}.options.expanded&&${last}.prompt!==${last}.options.typed`), true, 'it was written further');
    const see = async () => { if (!await p.run(shown('#info'))) await p.click('#canvasInfo'); await p.until(shown('#infoWords')); await p.click('#infoWords'); await p.until(opened); };
    await see(); assert.deepEqual(await p.run(names), ['你寫的', '補寫後的', '兩段一起']); await tidy('words'); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'words-desktop.png'));
    for (const [n, what] of [[1, `${last}.options.typed`], [2, `${last}.prompt`], [3, both]]) { await p.click(row(n, '.inline-icon')); await p.until(`window.copied===${what}`, 'copy ' + n); }
    assert.equal(await p.run(opened), true, 'a copy leaves the window where it is'); assert.equal(await p.run(box), '');
    assert.equal(await p.run(shown('#wordsAfterRow')), false, 'an empty box has nothing to go after');
    // The written words are drawn as they are. One's own words are written further, as they were the first time.
    await p.click(row(2, '.words-put')); assert.deepEqual(await p.run(`[${opened},${box}===${last}.prompt,wantsDetails()]`), [false, true, false]);
    await p.click('#undoArchive'); assert.equal(await p.run(box), '', 'and it can be taken back');
    await see(); await p.click(row(1, '.words-put')); assert.deepEqual(await p.run(`[${box},wantsDetails()]`), ['一碗拉麵', true]);
    // With something in the box it can go behind it.
    await p.type('#prompt', 'a wooden table'); await see(); assert.equal(await p.run(shown('#wordsAfterRow')), true);
    assert.equal(await p.run(text(row(3, '.words-put'))), '放進輸入框'); await p.click('#wordsAfter'); assert.equal(await p.run(text(row(3, '.words-put'))), '接在後面');
    await p.click(row(3, '.words-put')); assert.deepEqual(await p.run(`[${box}==='a wooden table\\n'+${both},wantsDetails()]`), [true, false]);
    // An edit: its own words, and those of the picture before it.
    await p.type('#prompt', ''); await p.click('#canvasEdit'); await p.until(shown('#modePicture')); await make('a blue bowl');
    await see(); assert.deepEqual(await p.run(names), ['你寫的']); await p.click('#wordsSteps summary');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#wordsBefore h3')].map(x=>x.textContent)`), ['原圖，你寫的', '原圖，補寫後的']); await tidy('words of the steps before');
    await p.click('#wordsBefore section:nth-child(1) .words-put'); assert.equal(await p.run(box), '一碗拉麵');
    // The phone: from the picture, and from the large picture, to the page where one writes.
    for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) {
      await p.phone(w, h); await p.run(`studio.show(data.jobs.at(-1));document.querySelector('#prompt').value='';count()`); await p.until(shown('#about')); await p.click('#aboutMore'); await p.until(shown('#aboutCopy'));
      await p.click('#aboutCopy'); await p.until(opened); await sleep(250); await tidy(`words ${w}x${h}`); await phones(`words ${w}x${h}`); await p.phone(w, h);
      if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `words-${w}.png`));
      await p.click(row(1, '.words-put')); await p.until(`!${opened}&&studio.home()&&${shown('#prompt')}`, 'the page to write on'); assert.equal(await p.run(box), '一碗拉麵');
      assert.notEqual(await p.run('document.activeElement.id'), 'prompt', 'the keyboard waits');
      await p.click('#homeRow>.sq'); await p.until(shown('#about'));
      // One text alone is copied at once. There is nothing to choose.
      await p.run(`studio.show(data.jobs[0])`); if (!await p.run(shown('#aboutCopy'))) await p.click('#aboutWords'); await p.until(shown('#aboutCopy')); await p.run(`window.copied=''`); await p.click('#aboutCopy'); await p.until(`window.copied==='a blue bowl'`); assert.equal(await p.run(opened), false);
    }
    await p.phone(390, 844); await p.click('#canvasLarge').catch(() => p.run(`document.querySelector('#canvasLarge').click()`)); await p.until(`document.querySelector('#imagePreview').open`); await touched(); await p.until(shown('#previewCopy')); await p.click('#previewCopy'); await p.until(opened);
    await sleep(250); await p.click(row(1, '.words-put')); await p.until(`!document.querySelector('dialog[open]')&&!studio.home()&&${shown('#backToLook')}`, 'both windows are gone, and the words of a change are at its picture');
  },
};
