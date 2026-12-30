import assert from 'node:assert/strict';
import {sleep} from '../driver.mjs';
import {HOME, control, shown, text, finished, p, tidy} from '../kit.mjs';

export default {
  async writing() {
    const more = '碗緣有一圈細細的藍色花紋，湯面浮著幾點金黃色的油光，後方木桌上放著一雙深色筷子和一個小陶杯。';
    const drawn = await p.run('data.jobs.length');
    const wait = words => p.until(`document.querySelector('#prompt').value.endsWith(${JSON.stringify(words)})&&!document.querySelector('#writePreview').disabled`);
    await p.type('#prompt', '一碗拉麵');
    assert.equal(await p.run(text('#writePreview')), '先看補寫');
    await tidy('short prompt');
    await p.click('#writePreview');
    await p.until(`/^一碗拉麵，置於畫面中央/.test(document.querySelector('#prompt').value)&&!document.querySelector('#writePreview').disabled`);
    const first = await p.run(`document.querySelector('#prompt').value`);
    assert.equal(await p.run(text('#writePreview')), '再補一輪');
    await tidy('written prompt');
    await control({writer: more});
    await p.pick('#writeLength', 'rich');
    await p.click('#writePreview');
    await wait(more);
    assert.equal(await p.run(`document.querySelector('#prompt').value`), first + more);
    assert.equal(await p.run('data.jobs.length'), drawn, 'nothing was drawn');
    await p.click('#submit');
    await p.until(finished(1));
    assert.deepEqual(await p.run('[data.jobs[0].prompt,!!data.jobs[0].options.expanded]'), [first + more, false], 'no second writer');
    // A new long prompt is written out again, because the switch is still on.
    const long = '一位年輕的陶藝師坐在明亮的工作室裡，雙手扶著轉盤上的白色陶碗，身穿深藍色圍裙，頭髮在腦後綁成一束，身後的木架上整齊擺滿大小不同的杯子和花瓶，窗外是一片綠色的庭院。';
    await p.type('#prompt', long);
    if (!await p.run(shown('#writeDetails'))) await p.click('#writeMenu>summary');
    assert.equal(await p.run(shown('#writeDetails')), true);
    assert.equal(await p.run(`document.querySelector('#writeDetails').checked`), true);
    await p.click('#submit');
    await p.until(finished(2));
    assert.deepEqual(await p.run('[data.jobs[0].prompt,data.jobs[0].options.typed]'), [long + more, long]);
    assert.equal(await p.run('data.jobs[0].options.detail'), 'rich');
    // A pause in the typing is enough: the details are there before the picture is asked for, and nothing in the box changes.
    const asked = async () => (await (await control({})).json()).asked.length, note = text('#shortTextNote');
    await p.type('#prompt', '一座海邊的燈塔');
    assert.match(await p.run(note), /約多 12 秒/);
    await p.until(`${note}==='已經先寫好了'`, 'the details are written ahead'); await p.until(`/寫好了/.test(${text('#wayBox')})`, 'the line knows it too');
    assert.equal(await p.run(`document.querySelector('#prompt').value`), '一座海邊的燈塔');
    await tidy('written ahead');
    // The words belong to one shape and one length. Another choice has them written again, without a key press.
    const ready = await asked(); await p.pick('#aspect', '1:1'); assert.match(await p.run(note), /約多 12 秒/);
    await p.until(`${note}==='已經先寫好了'`, 'another shape'); assert.ok(await asked() > ready);
    const count = await asked();
    await p.click('#submit'); await p.until(finished(3));
    assert.deepEqual([await p.run('data.jobs[0].prompt'), await asked()], ['一座海邊的燈塔\n' + more, count], 'the picture takes what was written');
    // Other words need other details, and the switch turns all of it off.
    await p.type('#prompt', '一座山上的燈塔');
    await p.until(`${note}==='已經先寫好了'`);
    await p.type('#prompt', '一座山上的小屋');
    assert.match(await p.run(note), /約多/);
    await p.run(`document.querySelector('#aheadCheck').click()`);
    const before = await asked(); await sleep(1600);
    assert.equal(await asked(), before, 'nothing is written ahead any more');
    assert.equal(await p.run(`document.querySelector('#keepWarm').value`), '300', 'the models stay for the next picture');
    // An edit is sent as it was typed. A new picture and an edit each keep their own choice, also after the page was loaded again.
    const on = `document.querySelector('#writeDetails').checked`, sent = '[data.jobs[0].prompt,!!data.jobs[0].options.expanded]';
    await p.click('#modeEdit'); await p.type('#prompt', '天空改成橘色');
    assert.deepEqual(await p.run(`[${on},${note},${shown('#writeLength')}]`), [false, '照原句改', false]); await tidy('an edit in plain words');
    await p.click('#submit'); await p.until(finished(4)); assert.deepEqual(await p.run(sent), ['天空改成橘色', false], 'nobody else writes in it');
    await p.type('#prompt', '加上一艘小船'); await p.click('#writeDetails'); assert.deepEqual(await p.run(`[${on},${shown('#writeLength')}]`), [true, true]);
    await p.click('#submit'); await p.until(finished(5)); assert.equal((await p.run(sent))[1], true, 'with the switch it is written first');
    await p.go(HOME); await p.click('#homeOn'); await p.type('#prompt', '海面平靜'); assert.equal(await p.run(on), true, 'the choice stays'); await p.click('#writeDetails'); assert.equal(await p.run(on), false);
    await p.click('#rm1'); await p.type('#prompt', '一座山'); assert.equal(await p.run(on), true, 'and a new picture has its own');
    // An edit that was written first is brought back as it was made. The next picture is an edit as ever.
    await p.run('restore(data.jobs[0])'); await p.until(`document.querySelector('#prompt').value==='加上一艘小船'&&!!slots[0]`); assert.equal(await p.run(on), true);
    await p.click('#rm1'); await p.run('studio.show(data.jobs[2])'); await p.click('#modeEdit'); await p.type('#prompt', '天空改成紫色'); assert.equal(await p.run(on), false);
  },
};
