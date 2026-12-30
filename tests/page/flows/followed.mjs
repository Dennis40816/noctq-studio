import assert from 'node:assert/strict';
import {control, shown, text, p, room, tidy, make} from '../kit.mjs';

export default {
  // The local model looks at the finished picture and says what is missing.
  async followed() {
    const seen = (...points) => control({seen: JSON.stringify({points: points.map(([want, seen, verdict]) => ({want, seen, verdict}))})});
    const answered = `data.jobs[0].result?.followed&&!data.looking`;
    await seen(['一隻狐狸', '一隻狐狸', 'yes']);
    await make('一隻狐狸');
    await p.until(answered, 'the picture is compared');
    assert.equal(await p.run(shown('#canvasChecks')), false, 'nothing to say about a picture that fits');
    assert.deepEqual(await p.run(`[${text('#aboutWords')},${shown('#said')}]`), ['一隻狐狸', false], 'the words are below the picture, and no line about a comparison that found nothing');
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoPoints')), /✓一隻狐狸$/);
    await tidy('all there');
    await seen(['兩隻狐狸', '只有一隻狐狸', 'no'], ['雪地', '雪地', 'yes'], ['左手舉起', '看不清楚', 'unsure'], ...[1, 2, 3, 4, 5, 6].map(n => [`第 ${n} 棵長滿雪的樹`, '看得到', 'yes']));
    await p.size(1400, 520); // A low window: the panel has room to scroll.
    const still = await p.run(room), facts = `Math.round(document.querySelector('#infoFacts').getBoundingClientRect().top)`;
    await p.click('#infoLook'); await p.hover('#infoFacts'); const read = await p.run(facts);
    await p.until(`/只有一隻狐狸/.test(${text('#infoPoints')})&&!data.looking`, 'it looks again');
    assert.equal(await p.run(`document.querySelectorAll('#infoPoints li').length`), 9);
    assert.equal(await p.run(room), still, 'a long answer leaves the picture alone');
    assert.ok(Math.abs(await p.run(facts) - read) < 3, 'what is being read stays where it is');
    await p.size(1400, 900);
    assert.deepEqual(await p.run(`[document.querySelector('#canvasFrame').getBoundingClientRect().right<=document.querySelector('#info').getBoundingClientRect().left+1,${shown('#info')}]`), [true, true], 'the panel lies over the words, which it says itself, and never over the picture');
    assert.match(await p.run(text('#saidPoints')), /^✗兩隻狐狸看到的是：只有一隻狐狸？/, 'what is missing comes first');
    assert.equal(await p.run(`!!document.querySelector('#reel .tile.warned')`), true, 'the strip marks it');
    await tidy('something is missing');
    await p.key('Escape', 27);
    // New work does not wait for the model that looks.
    await control({steps_delay: 1.5});
    await p.until('!data.looking', 'the last look is over');
    await p.click('#canvasInfo'); await p.click('#infoLook');
    await p.until(`!!data.looking?.now&&/正在看圖/.test(${text('#infoLookNote')})&&/看圖核對中/.test(${text('#runtimeState')})`, 'the page says what the card does');
    await tidy('looking');
    await p.key('Escape', 27);
    await control({steps_delay: .01, seen: 'no JSON'});
    const start = Date.now();
    await make('a green teapot');
    assert.ok(Date.now() - start < 9000, 'the new picture came first');
    await p.until(`data.looking?.failed?.id===data.jobs.find(j=>j.prompt!=='a green teapot').id`, 'both were looked at');
    await p.run(`studio.show(data.jobs.find(j=>j.id===data.looking.failed.id))`);
    await p.click('#canvasInfo');
    assert.match(await p.run(text('#infoLookNote')), /沒有核對成功/);
    await p.key('Escape', 27);
    await p.click('#settingsOpen');
    await p.until(`document.querySelector('#settingsDialog').open`);
    await p.click('#followCheck');
    await tidy('settings');
    await p.key('Escape', 27);
    await make('a yellow lighthouse');
    assert.deepEqual(await p.run(`[data.jobs[0].options.follow??null,data.jobs[0].result.followed??null]`), [null, null], 'it can be turned off');
  },
};
