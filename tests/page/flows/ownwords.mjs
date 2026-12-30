import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, finished, p, tidy, pictures, make} from '../kit.mjs';

export default {
  // Every picture keeps its own sentence, and so does a new one.
  async ownwords() {
    const ids = () => p.run('data.jobs.map(j=>j.id)'), look = id => p.run(`studio.show(data.jobs.find(j=>j.id==='${id}'))`), bar = `[${text('#barWords')},${shown('#barOn')}]`, row = `[${shown('#apartRow')},${text('#apartSays')},${shown('#apartHere')},${shown('#apartBack')}]`;
    for (const words of ['a red fox', 'a green teapot', 'a stone bridge']) await make(words);
    const [bridge, teapot, fox] = await ids();
    await p.type('#prompt', 'a new boat'); await look(fox); await p.click('#canvasEdit'); await p.type('#prompt', 'in the snow'); await look(teapot);
    assert.deepEqual(await p.run(bar), ['想改哪裡？', false], 'this one has no words yet'); await p.click('#canvasEdit');
    assert.deepEqual(await p.run(`[prompt.value,previous.id,${row}]`), ['', teapot, [true, '剛才寫的「in the snow」', true, true]]);
    for (const [w, h] of [[390, 844], [360, 640], [1366, 768]]) { await p.size(w, h); await sleep(100); await tidy('words that wait for another picture, ' + w); if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `apart-${w}.png`)); }
    await p.type('#prompt', 'with a handle'); assert.equal(await p.run(shown('#apartRow')), false, 'it makes room for the words'); await look(fox); assert.deepEqual(await p.run(bar), ['in the snow', true]); await look(teapot); assert.deepEqual(await p.run(bar), ['with a handle', true]);
    await pictures(); await look(fox); assert.deepEqual(await p.run(bar), ['in the snow', true], 'after a reload'); await p.click('#canvasEdit'); assert.deepEqual(await p.run('[prompt.value,previous.id]'), ['in the snow', fox]);
    await look(teapot); await p.click('#canvasEdit'); assert.deepEqual(await p.run('[prompt.value,previous.id]'), ['with a handle', teapot]);
    await p.click('#newPicture'); assert.equal(await p.run('prompt.value'), 'a new boat');
    // Written on the wrong side: the switch keeps both, and one press takes the other one.
    await p.click('#homeOn'); assert.equal(await p.run('prompt.value'), 'with a handle'); await p.click('#modeNew'); assert.equal(await p.run('prompt.value'), 'a new boat'); await p.click('#undoArchive'); assert.equal(await p.run('prompt.value'), 'with a handle'); await p.click('#promptBack'); assert.equal(await p.run('prompt.value'), 'a new boat');
    // Words for the fox go to the bridge.
    await look(bridge); await p.click('#canvasEdit'); await p.click('#apartHere'); assert.deepEqual(await p.run(`[prompt.value,previous.id,${shown('#apartRow')}]`), ['in the snow', bridge, false]); await p.click('#submit'); await p.until(finished(4)); assert.equal(await p.run('data.jobs[0].options.previous'), bridge);
    // A photo that was not sent has no picture anywhere. The way back stands in the panel, and on home.
    await p.click('#newPicture'); await p.file('#file1', [path.join(folder, 'small.png')]); await p.until(`slots[0]?.label==='small.png'`); await p.type('#prompt', 'warmer'); await look(fox); await p.click('#canvasEdit'); assert.deepEqual(await p.run(`[previous.id,prompt.value,${text('#apartBack')}]`), [fox, '', '回到我的照片']);
    await p.click('#apartBack'); assert.deepEqual(await p.run(`[slots[0].label,prompt.value,previous]`), ['small.png', 'warmer', null]); await make('warmer'); assert.equal(await p.run(`!!data.jobs[0].reference_url&&!data.jobs[0].options.previous`), true);
    // A circle stays with its picture too.
    await look(fox); await p.click('#canvasEdit'); await p.run(`regionFile=new File([new Uint8Array(9)],'m.png',{type:'image/png'});controls(true)`); await look(teapot); await p.click('#canvasEdit'); assert.equal(await p.run('!!regionFile'), false); await look(fox); await p.click('#canvasEdit'); assert.equal(await p.run('!!regionFile'), true);
  },
};
