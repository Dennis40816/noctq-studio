// {"settings": {"ollama": true, "basalt": true}}
import assert from 'node:assert/strict';
import {shown, p, group, tidy} from '../kit.mjs';

export default {
  // The settings in layers: the list of the groups, one group, and what folds away in it. All of it with the keyboard too.
  async settings() {
    const open = `document.querySelector('#settingsDialog').open`, at = `document.activeElement.getAttribute('aria-controls')||document.activeElement.id`, groups = ['drawBox', 'modelBox', 'backupBox', 'phoneBox', 'settingsMore'];
    const seen = `[...document.querySelectorAll('#settingsDialog .layer')].filter(e=>e.checkVisibility()).map(e=>e.id).join()`, chosen = `[...document.querySelectorAll('[aria-current]')].map(e=>e.getAttribute('aria-controls')).join()`, list = shown('.layer-list');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.layers details details')].length`), 0, 'nothing folds away inside something that folds away');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.layer')].filter(e=>e.querySelectorAll('.primary').length).length`), 0, 'the one filled button of the window is below its groups');
    await p.click('#settingsOpen'); assert.deepEqual(await p.run(`[${at},${seen},${chosen}]`), ['drawBox', 'drawBox', 'drawBox'], 'what is used most comes first');
    for (const [key, code, id] of [['ArrowDown', 40, 'modelBox'], ['End', 35, 'settingsMore'], ['ArrowUp', 38, 'phoneBox'], ['ArrowUp', 38, 'backupBox'], ['Home', 36, 'drawBox'], ['ArrowUp', 38, 'drawBox'], ['End', 35, 'settingsMore']]) { await p.key(key, code); assert.deepEqual(await p.run(`[${at},${seen},${chosen}]`), [id, id, id], key); }
    await p.key('Tab', 9); assert.equal(await p.run(at), 'motionOff', 'from the list into the group'); await p.key('Escape', 27); await p.until(`!${open}`);
    await p.click('#settingsOpen'); assert.deepEqual(await p.run(`[${at},${seen}]`), ['settingsMore', 'settingsMore'], 'it opens where it was left'); await p.key('Escape', 27);
    // A phone shows the list first, and leaves one layer at a time.
    for (const width of [360, 390]) {
      await p.size(width, 844); await p.click('#settingsOpen'); assert.deepEqual(await p.run(`[${list},${seen},${shown('.layer-back')}]`), [true, '', false], 'the list alone'); await tidy('the list at ' + width);
      const box = await p.run(`(r=>[r.left,innerWidth-r.right,innerHeight-r.bottom])(document.querySelector('#settingsDialog').getBoundingClientRect())`); assert.deepEqual(box, [8, 8, 8], 'at the thumb');
      for (const id of groups) {
        await group(id); assert.deepEqual(await p.run(`[${list},${seen},document.activeElement.className]`), [false, id, 'layer-name'], 'the group alone, and a screen reader begins at its name');
        await p.run(`document.querySelectorAll('#${id} .fold').forEach(f=>f.open=true)`); await tidy(id + ' at ' + width); await p.run(`document.querySelectorAll('#${id} .fold').forEach(f=>f.open=false)`);
        if (id === 'modelBox') { await p.key('Escape', 27); assert.equal(await p.run(open), true, 'Escape leaves only the group'); } else await p.click('.layer-back');
        assert.deepEqual(await p.run(`[${list},${seen},${at}]`), [true, '', id], 'back where one came from');
      }
      await p.key('Escape', 27); await p.until(`!${open}`, 'and now the window');
    }
    await p.size(1366, 768); await p.run(`document.querySelector('[aria-controls=drawBox]').click()`);
  },
};
