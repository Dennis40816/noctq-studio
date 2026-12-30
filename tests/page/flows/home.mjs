import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {OVERLAPS, SMALL} from '../phones.mjs';
import {HERE, control, shown, text, finished, p, tidy, weights, fingersOf, send, make} from '../kit.mjs';

export default {
  // Home, the page that opens first: one question, one box, one button and one low row. It looks the same whatever was drawn, written or goes on, and all of it is on the screen.
  async home() {
    const SIZES = [[320, 568], [360, 640], [390, 844], [844, 390], [768, 1024], [1366, 768], [1440, 900]], hand = fingersOf(p), first = new Map(), kinds = `[...document.querySelectorAll('#homeRow>.sq')].filter(e=>e.checkVisibility()).map(e=>e.localName==='span'?'':e.className.slice(3)||'done')`;
    const at = async ([w, h]) => { if (w > 1000) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(120); };
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(120); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `home-${name}.png`)); } }, on = `(studio.home()&&document.querySelector('#desktop').dataset.view==='home')`;
    // Where everything stands: the chips, the button, the end of the box, the row with its head, and the round button. The words of the left button may be longer, and nothing else moves for them.
    const places = `(()=>{const r=q=>document.querySelector(q).getBoundingClientRect(),all=q=>(b=>[b.left,b.top,b.right,b.bottom])(r(q)),sq=[...document.querySelectorAll('#homeRow>.sq')].filter(e=>e.checkVisibility()).map(e=>e.getBoundingClientRect());
      return {plus:all('#addImage'),how:all('#setOpen'),style:all('#homeArt'),button:all('#submit'),box:[r('#form').left,r('#form').right,r('#form').bottom],head:all('#homeLow>header'),all:all('#homeAll'),row:all('#homeRow'),squares:sq.flatMap(b=>[b.left,b.top,b.width,b.height]),more:all('#moreOpen')};})()`;
    const clean = async where => {
      await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], where);
      assert.deepEqual(await p.run(`(()=>{const e=document.querySelector('#desktop'),out=[];if(e.scrollHeight>e.clientHeight+1||e.scrollTop)out.push('home scrolls');for(const q of ['#homeTitle','#prompt','#addImage','#setOpen','#homeArt','#submit'])if(document.querySelector(q).checkVisibility({visibilityProperty:true}))for(const r of [document.querySelector(q).getBoundingClientRect()])if(r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)out.push(q+' leaves the screen '+[r.left,r.top,r.right,r.bottom]);return out;})()`), [], where);
    };
    const same = async (name, sizes = SIZES) => {
      for (const size of sizes) {
        const where = `${name} at ${size.join('x')}`; await at(size); assert.equal(await p.run(on), true, where); const now = await p.run(places), then = first.get(size.join()) ?? now; first.set(size.join(), then);
        assert.deepEqual(Object.keys(now).filter(k => now[k].length !== then[k].length || now[k].some((v, i) => Math.abs(v - then[k][i]) > 1)).map(k => `${k} ${now[k]} was ${then[k]}`), [], where); await clean(where); await look(`${name.replaceAll(' ', '-')}-${size[0]}`);
      }
    };
    const post = async (what, body) => { const r = await fetch(HERE + 'api/' + what, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-NoctQ-Board': '1', Origin: HERE.slice(0, -1)}, body: JSON.stringify(body)}); assert.equal(r.status, 200); return r.json(); };
    const long = '深夜的老街下著雨，石板路映著兩側木造房子的暖黃燈光。一位穿深灰風衣的女子撐著黑傘，獨自站在巷子中央。畫面安靜，像電影的最後一幕。'.repeat(9);
    const home = async () => { await p.click('#newPicture'); await p.until(on, 'home'); }, clear = async () => { await p.run(`putWords('',null);save()`); }, stars = `[...document.querySelectorAll('#homeRow>.new')].length`;

    // The first visit: the same places, and the examples of the styles in the row.
    assert.deepEqual(await p.run(`[${on},${text('#homeTitle')},${shown('#homeTry')},${text('#homeAll')},document.activeElement.id,document.querySelector('#submit').disabled]`), [true, '想畫什麼？', true, '全部範例', 'prompt', true]); await same('nothing yet'); await weights('home');
    await at([1366, 768]); await p.click('#homeRow>.sq:nth-child(2)'); assert.deepEqual(await p.run(`[prompt.value.length>5,artNow()?.name===document.querySelector('#homeRow>.sq:nth-child(2)').title,${text('#homeArt')}===artNow().name,document.activeElement.id,${on}]`), [true, true, true, 'prompt', true], 'an example lends its sentence and its style');
    for (const size of [[390, 844], [844, 390], [1366, 768]]) {
      await at(size); await p.click('#homeAll'); await p.until(shown('#samples')); assert.equal(await p.run(`[document.querySelectorAll('#samples .example').length===looks.length,/先借一張/.test(document.querySelector('#samples p').textContent)].join()`), 'true,true'); await tidy('all examples at ' + size); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], []); await look('examples-' + size[0]);
      if (size[0] > 1000) await p.press(20, 400); else await hand.press([20, 24]); await p.until(`!${shown('#samples')}`, 'a press beside them closes them'); assert.equal(await p.run(on), true);
    }
    await p.click('#homeAll'); await p.key('Escape', 27); await p.until(`!${shown('#samples')}`, 'and Escape'); await p.click('#homeAll'); await p.click('#samples .example:nth-of-type(3)'); assert.deepEqual(await p.run(`[${shown('#samples')},artNow()?.name===document.querySelectorAll('#samples .example span')[2].textContent]`), [false, true], 'a press takes one and closes them');
    await p.run(`setArt({key:'',values:{}})`); await clear();

    // Whatever is written: the words grow upwards, and nothing below them moves.
    for (const [name, words] of [['one line', '一隻紅狐狸站在樹林裡'], ['some lines', long.slice(0, 180)], ['a long text', long]]) { await p.run(`putWords(${JSON.stringify(words)},null)`); await same(name, name === 'one line' ? SIZES.slice(2, 4) : SIZES); }
    await p.run(`wordsBack=null`); await clear();

    // The first picture is drawn, and then it is finished, while somebody is on home. A square says it, and home stays.
    await at([1366, 768]); await control({steps_delay: .3}); await send('一隻紅狐狸站在樹林裡'); await p.until(`!${on}&&data.jobs[0]?.step>0`, 'what is drawn is looked at'); assert.deepEqual(await p.run('history.state.from+history.state.n'), 'home1'); await home(); await control({steps_delay: 5});
    assert.deepEqual(await p.run(kinds), ['run', ...Array(7).fill('')], 'one square is drawn'); await same('the first one is drawn'); await control({steps_delay: .01}); await p.until(finished(1)); await p.until(`${stars}===1`, 'it has a point'); assert.deepEqual(await p.run(`[${on},studio.current(),document.querySelector('#homeOn').lastChild.textContent,${text('#homeAll')}]`), [true, null, '接著改', '全部圖片']); await same('finished and not seen');
    await at([1366, 768]); await p.click('#homeRow>.new'); await p.until(`!${on}&&studio.current()===data.jobs[0].id`); await home(); assert.deepEqual(await p.run(kinds), ['done', ...Array(7).fill('')], 'seen, so the point is gone'); assert.equal(await p.run(`document.querySelector('#homeRow img').complete`), true);
    // Pictures of every shape have equal squares.
    for (const [shape, words] of [['9:16', '一座高塔'], ['1:1', '一顆蘋果']]) { await p.click('#setOpen'); await p.pick('#aspect', shape); await p.click('#setOpen'); await make(words); await home(); }
    await p.pick('#aspect', '16:9'); assert.deepEqual(await p.run(`[data.jobs.length,new Set(data.jobs.map(j=>j.result.size.join())).size,${kinds}.join()]`), [3, 3, 'done,done,done,,,,,']); await p.until(`[...document.querySelectorAll('#homeRow img')].every(i=>i.naturalWidth>0)`); await same('three pictures of three shapes');
    // A change that waits is named at the left, and the row stays.
    await p.click('#homeOn'); await p.until(shown('#prompt')); await p.type('#prompt', '把天空改成傍晚的橘色，雲要再多一點，遠處的山也要有光'); await p.click('#backToLook'); await home(); assert.match(await p.run(text('#homeOn')), /^接著寫把天空改成/); assert.equal(await p.run('prompt.value'), ''); await same('a change waits'); await p.run(`studio.lay({text:''});save()`);
    // Forty of them.
    await p.run(`quantity.value='37';quantity.oninput()`); await send('一群小鳥'); await p.until(finished(40), 'forty pictures', 120000); await p.run(`quantity.value='1';quantity.oninput()`); await home(); await p.run(`for(const j of data.jobs)noctqWall.open(j);noctqHome.draw()`); assert.deepEqual(await p.run(kinds), Array(8).fill('done')); await same('forty pictures');
    // Something to know stands above the title, and a message as well.
    await at([1366, 768]); await p.run(`putWords(${JSON.stringify(long)},null)`);
    for (const say of [`toast('已移到垃圾桶。',true)`, `showNotice('這是一則要知道的事。')`]) { for (const size of SIZES) { await at(size); await p.run(say); await sleep(60); const now = await p.run(places), then = first.get(size.join()); for (const k of ['plus', 'button', 'box', 'row', 'more']) assert.ok(now[k].every((v, i) => Math.abs(v - then[k][i]) <= 1), `${k} with a message at ${size}`); await tidy('a message at ' + size); assert.deepEqual(await p.run(OVERLAPS), [], 'a message at ' + size); await look('message-' + size[0]); await p.run('hideToast();hideNotice()'); } }
    await p.run(`wordsBack=null`); await clear();

    // The keyboard of a phone takes the lower half. The title, the box and its buttons stay above it, whatever is written.
    const sight = async (where, ...ids) => assert.deepEqual(await p.run(`${JSON.stringify(ids)}.filter(q=>{const e=document.querySelector(q),r=e.getBoundingClientRect();return !e.checkVisibility({visibilityProperty:true})||r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight||r.height<20;})`), [], where);
    for (const [whole, small] of [[[390, 844], [390, 420]], [[360, 640], [360, 340]], [[844, 390], [844, 220]]]) for (const words of ['', '一隻紅狐狸', long]) {
      const where = `the keyboard at ${small} with ${words.length} characters`; await p.phone(...whole); await p.run('prompt.blur()'); await sleep(80); await p.run(`putWords(${JSON.stringify(words)},null)`); assert.equal(await p.run('document.activeElement===prompt'), false, 'it does not open by itself'); await hand.press((await hand.box('#prompt')).slice(0, 2)); await p.until('document.activeElement===prompt'); await p.phone(...small); await sleep(150);
      assert.deepEqual(await p.run(`[document.querySelector('#desktop').classList.contains('typing'),${shown('#homeLow')},${shown('#moreOpen')}]`), [true, false, false], where); await sight(where, ...(small[1] > 300 ? ['#homeTitle'] : []), '#prompt', '#addImage', '#setOpen', '#homeArt', '#submit'); await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...await p.run(SMALL)], [], where); assert.ok(await p.run(`innerHeight-document.querySelector('#form').getBoundingClientRect().bottom`) <= 9, 'directly above it'); await look(`keyboard-${small.join('x')}-${words.length}`);
      await p.phone(...whole); await sleep(120); assert.deepEqual(await p.run(`[document.querySelector('#desktop').classList.contains('typing'),${shown('#homeLow')},document.activeElement===prompt]`), [false, true, true], 'it goes, and all is back, also while the cursor is still there'); if (!words) await same('after the keyboard', [whole]);
    }
    await p.phone(640, 260); await sleep(120); await sight('a very low window', '#prompt', '#addImage', '#setOpen', '#homeArt', '#submit'); await tidy('a very low window'); await p.run(`wordsBack=null`); await clear();

    // The settings: a sheet from below on a phone, and below the box on a computer. Every page in it has the same place.
    for (const size of SIZES) {
      const where = 'the settings at ' + size, wide = size[0] > 1000; await at(size); const count = await p.run('data.jobs.length'); await p.click('#setOpen'); await p.until(shown('#setBox')); await tidy(where); assert.deepEqual([...await p.run(OVERLAPS), ...(wide ? [] : await p.run(SMALL))], [], where); await look('settings-' + size[0]); // On a computer a mouse presses, and a note is as small there as everywhere.
      assert.equal(await p.run(`(r=>r.left>=0&&r.top>=${wide ? 0 : 47}&&r.right<=innerWidth&&r.bottom<=innerHeight)(document.querySelector('#setBox').getBoundingClientRect())`), true, where); if (!wide) await sight(where, '#setGo');
      for (const id of ['artMenu', 'writeMenu', 'exampleMenu']) { await p.click(`#${id}>summary`); await p.until(`document.querySelector('#${id}').open`); await tidy(id + ' at ' + size); assert.equal(await p.run(`(r=>r.left>=0&&r.top>=${wide ? 0 : 47}&&r.right<=innerWidth&&r.bottom<=innerHeight)(document.querySelector('#${id}>.sheet').getBoundingClientRect())`), true, id + ' at ' + size); assert.deepEqual(await p.run(OVERLAPS), [], id + ' at ' + size); await look(`${id}-${size[0]}`); await p.click(`#${id} .sheet-back`); await p.until(`!document.querySelector('#${id}').open&&${shown('#setBox')}`, 'back to the settings'); }
      if (wide) await p.press(20, 400); else await hand.press([20, 24]); await p.until(`!${shown('#setBox')}`, 'a press beside it'); assert.deepEqual(await p.run(`[${on},data.jobs.length]`), [true, count]);
    }
    // The shape, the number and the start: three presses.
    await p.phone(390, 844); await p.click('#prompt'); await p.type('#prompt', '兩艘小船'); await p.run('prompt.blur()'); await p.click('#setOpen'); assert.equal(await p.run(text('#setGo')), '開始畫'); await p.click('#shapeQuick [data-pick="3:4"]'); await p.click('#countMenu [data-count="2"]'); assert.match(await p.run(text('#setWords')), /^直式 · 2 張$/); await p.click('#setGo'); await p.until(finished(42)); assert.deepEqual(await p.run(`[data.jobs[0].options.aspect,data.jobs[1].options.aspect,data.jobs[0].reference_url??'']`), ['3:4', '3:4', '']);
    await home(); await p.run('prompt.blur()'); await p.click('#setOpen'); await p.click('#shapeQuick [data-pick="16:9"]'); await p.click('#countMenu [data-count="1"]'); assert.equal(await p.run(text('#setGo')), '好', 'without words it only closes'); await p.click('#setGo'); assert.deepEqual(await p.run(`[${shown('#setBox')},${on},data.jobs.length]`), [false, true, 42]);
    // The styles directly. Whatever closes them leads to home, and not to the settings.
    for (const size of [[390, 844], [1366, 768]]) {
      await at(size); await p.click('#homeArt'); await p.until(`document.querySelector('#artMenu').open`); await tidy('the styles at ' + size); await p.click('#artMenu .sheet-back'); await p.until(`!${shown('#setBox')}&&!document.querySelector('#artMenu').open`, 'its arrow');
      await p.click('#homeArt'); await p.key('Escape', 27); await p.until(`!${shown('#setBox')}`, 'Escape'); await p.click('#homeArt'); if (size[0] > 1000) await p.press(20, 400); else await hand.press([20, 24]); await p.until(`!${shown('#setBox')}`, 'a press beside it'); assert.equal(await p.run(on), true);
      await p.click('#homeArt'); await p.click('#artLooks .look:nth-child(3)'); await p.until(`!${shown('#setBox')}`, 'a style closes them'); assert.equal(await p.run(`${text('#homeArt')}===artNow().name`), true); await same('a style', []); await p.click('#homeArt'); await p.click(`#artMenu .look:has([value=""])`); await p.until(`!${shown('#setBox')}`); assert.equal(await p.run(text('#homeArt')), '畫風');
    }
    // It joins the line: home stays, and says so.
    await control({steps_delay: .5}); await send('一座橋'); await p.until(`!!data.active&&!${on}`); await home(); await send('一座塔'); await p.until(`(data.line??[]).length===1`); assert.deepEqual(await p.run(`[${on},prompt.value,document.querySelector('#toast').hidden]`), [true, '', false]); await control({steps_delay: .01}); await p.until(finished(44)); assert.equal(await p.run(on), true, 'and nothing opens by itself');
    // What did not work is told by the island, and has no square.
    await control({mode: 'cut'}); await send('一顆星'); await p.until(`data.jobs[0].status==='failed'&&!data.active`); await control({mode: 'ok'}); assert.equal(await p.run(`studio.box('new').text`), '一顆星', 'the words are back'); await home(); assert.equal(await p.run(`${kinds}.includes('run')`), false); await clear();
    // Only folders: the last picture is in there, and so are all of them.
    const ids = await p.run(`data.jobs.filter(j=>j.result).map(j=>j.id)`); await post('folders', {name: '全部', ids}); await p.until(`${kinds}.every(k=>!k)`, 'nothing is outside'); await same('only folders', [[390, 844], [1366, 768]]); await p.click('#homeAll'); await p.until(shown('#history'), 'the library has them'); await p.click('#historyClose'); assert.equal(await p.run(on), true); await p.click('#homeOn'); await p.until(`studio.current()===${JSON.stringify(ids[0])}`);
  },
};
