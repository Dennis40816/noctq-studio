// {"settings": {"ollama": true, "helper_clip": ""}, "jobs": 260}
import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {ollama, control, shown, text, p, LONG, walk} from '../kit.mjs';

export default {
  async reach3() {
    const {bad, see, step} = walk();
    await p.phone(390, 844); await sleep(200);
    await step('talk', async () => {
      await control({answer: '第一行，說得久一點，看看這一行會不會超出畫面的邊界。\n\n'.repeat(16) + '`' + 'x'.repeat(90) + '`\n\n最後一行。', pace: 0, delay: 0}, ollama);
      await p.click('#talkOpen'); await p.until(shown('.talk-hello')); await sleep(300); await see('talk, empty', [[390, 844], [300, 560], [844, 390]]); await p.phone(390, 844);
      await p.type('#talkText', '說一個很長的故事'); await p.click('#talkSend'); await p.until(`${text('#talkSend')}==='送出'&&(document.querySelector('.turn:last-child .answer')?.textContent??'').includes('最後一行')`, 'the answer'); await sleep(200); await see('talk'); await p.phone(390, 844);
      await p.click('#talkRules summary'); await sleep(100); await see('talk, its rules', [[390, 844], [300, 560], [844, 390]]); await p.phone(390, 844); await p.run(`document.querySelector('#talkRules').open=false`);
      await p.type('#talkText', LONG); await sleep(100); await see('talk with long words', [[390, 844], [360, 640], [844, 390]]); await p.phone(390, 844); await p.run(`document.querySelector('#talkText').focus()`); await see('talk with the keyboard', [[390, 510], [360, 380], [844, 200]]);
    });
    assert.deepEqual(bad, []);
  },
};
