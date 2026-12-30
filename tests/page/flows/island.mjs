import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {control, shown, shut, text, p, isle, tidy, phones, weights, fingersOf, send} from '../kit.mjs';

export default {
  // The island: what goes on, in one glance, and the page of it that grows out of it. On phones, on a phone on its side, and on a desktop.
  async island() {
    const sizes = [[390, 844], [320, 568], [844, 390], [1440, 900]], sheet = shown('#isleSheet'), closed = `!${sheet}`, pill = shown('#islePill'), hand = fingersOf(p);
    const at = async ([w, h]) => { if (w > 900) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(120); };
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(150); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `island-${name}.png`)); } };
    const frame = `(r=>r.width/r.height)(document.querySelector('.i-frame').getBoundingClientRect())`, wide = `Math.round(document.querySelector('#islePill').getBoundingClientRect().width)`;
    // Closed it lies on nothing that somebody needs, and open all of it is on the screen, with its buttons.
    const free = async where => assert.deepEqual(await p.run(`(()=>{const out=[],r=document.querySelector('#islePill').getBoundingClientRect();if(r.left<0||r.right>innerWidth||r.top<0||r.height<40)out.push('it is at '+[r.left,r.top,r.right,r.bottom]);
      for(const e of document.querySelectorAll((${isle.rest}?'#canvasPhoto,':'')+'[data-keep]:not([data-keep=soft]),.topbar button,.topbar summary')){if(!e.checkVisibility())continue;const k=e.getBoundingClientRect();if(Math.min(r.right,k.right)-Math.max(r.left,k.left)>1&&Math.min(r.bottom,k.bottom)-Math.max(r.top,k.top)>1)out.push('it covers '+(e.id||e.className));}return out;})()`), [], where);
    const inside = async where => assert.deepEqual(await p.run(`(()=>{const out=[],w=innerWidth,h=innerHeight,r=document.querySelector('#isleSheet').getBoundingClientRect();if(r.left<0||r.right>w||r.top<0||r.bottom>h)out.push('the page is at '+[r.left,r.top,r.right,r.bottom]+' in '+[w,h]);
      for(const b of document.querySelectorAll('#isleFoot button,#isleShut')){const k=b.getBoundingClientRect();if(k.bottom>h||k.right>w||k.height<44||k.width<44)out.push((b.textContent||b.id)+' '+[k.width,k.height,k.bottom]);}return out;})()`), [], where);
    const everywhere = async (name, check = async () => { }) => {
      for (const size of sizes) {
        const where = `${name} at ${size.join('x')}`; await at(size); await p.until(pill, where); await free(where); await tidy(where); await look(`${name}-${size[0]}`);
        await isle.open(); await inside(where); await tidy(where + ', open'); await check(where, size); await look(`${name}-open-${size[0]}`);
        if (size[0] === 390) { await phones(where + ', open'); await at(size); }
        await isle.shut();
      }
    };
    const shape = (w, h) => async where => assert.ok(Math.abs(await p.run(frame) / (w / h) - 1) < .02, `${where}: the frame has the shape of the picture, ${await p.run(frame)}`);
    await p.phone(390, 844); assert.equal(await p.run(isle.rest), true, 'nothing goes on, so it says no more than the card');

    // From the first moment on the frame is there in its shape, and nothing below it moves until the picture is done.
    await control({steps_delay: .22}); await p.pick('#aspect', '3:4'); await send('一隻白貓坐在窗邊'); await p.until(`!${isle.rest}&&!!data.active`);
    await isle.open(); await shape(1248, 1664)('before the first step'); assert.equal(await p.run(shown('.i-now')), false); assert.match(await p.run(text('.i-cap')), /^3:4 直式1248 × 1664$/);
    await p.run(`(()=>{window.places=new Set();window.stages=new Set();window.watching=true;(function f(){if(!watching)return;if(data.active&&!document.querySelector('#isleSheet').hidden){places.add(['.i-frame','.i-cap','#isleWay','#isleWhat','#isleFoot'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return [r.left,r.top,r.width].map(Math.round);}).join());stages.add(document.querySelector('#isleWay .now')?.dataset.key);}requestAnimationFrame(f);})();})()`);
    await p.until(`${shown('.i-now')}&&data.jobs[0].step>6`, 'the picture so far'); await tidy('it is drawn');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleWay li')].map(e=>e.className.trim()+' '+e.querySelector('.i-n').textContent).filter(t=>!/核對|重畫/.test(t))`), ['done 等待顯卡', 'done 載入模型', 'done 補寫細節', 'now 繪製', 'next 收尾']);
    assert.match(await p.run(text('#isleWay .now')), /^繪製\d+ 秒\d+ \/ 25 步\d+%$/); assert.match(await p.run(text('#isleWay [data-key=write] .i-t')), /^\d+ 秒$/, 'what the page saw has its time');
    assert.match(await p.run(text('#isleSub')), /^繪製中已用 \d+ 秒/); assert.match(await p.run(text('#isleBig')), /^(剩 .+秒|快好了)$/);
    // The end comes into the same page: the picture in the same frame, and other buttons. Nothing closes.
    await p.until(`!data.active&&${text('#isleBig')}==='畫好了'`, 'it is done'); await p.run(`watching=false`); assert.equal(await p.run(sheet), true, 'the page stays'); await shape(1248, 1664)('when it is done');
    await p.until(`/\\/(image|api\\/thumb)\\//.test(document.querySelector('.i-now').src)`, 'the finished picture'); assert.deepEqual(await p.run(`[places.size,stages.has('write')&&stages.has('draw')]`), [1, true], 'nothing jumped: ' + await p.run(`[...places].join(' | ')`));
    assert.equal(await p.run(text('#isleFoot')), '看這張圖'); await tidy('done'); await look('done-open-390'); await p.click('#isleFoot [data-act=show]'); await p.until(`${closed}&&studio.current()===data.jobs[0].id`); await p.until(isle.rest, 'what was seen is no news');

    // Every way in and out. On a phone the finger rests on the same place.
    await control({steps_delay: .2}); await p.pick('#aspect', '16:9'); await p.click('#newPicture'); await send('海邊的小屋'); await p.until(`data.jobs[0].step>1&&!!data.active`); await control({steps_delay: 1.5});
    const press = async q => { await hand.press(await hand.box(q)); };
    await press('#runtimeOpen'); await p.until(sheet, 'a press opens it'); await p.until(`!document.querySelector('.i-fly')`); assert.equal(await p.run(`document.querySelector('#isleSheet').contains(document.activeElement)`), true, 'the focus goes along'); await shape(1920, 1080)('a wide one');
    await press('#isleShut'); await p.until(closed, 'the arrow'); assert.equal(await p.run(`document.activeElement.id`), 'runtimeOpen', 'the focus is back');
    await isle.open(); await isle.shut();
    await isle.open(); const foot = await p.run(`document.querySelector('#isleSheet').getBoundingClientRect().bottom`), head = await hand.box('#isleHead'); await hand.push([head[0], head[1]], [head[0], head[1] - 20], true); await sleep(250); if (await p.run(sheet)) { await hand.push([150, foot - 30], [150, foot - 170]); } await p.until(closed, 'a push upwards');
    await p.run(`{const Real=CloseWatcher;window.CloseWatcher=class extends Real{constructor(...a){super(...a);window.watcher=this;}};}`); await isle.open(); await p.until('!!window.watcher'); await p.run(`watcher.requestClose()`); await p.until(closed, 'the way back of the phone'); assert.equal(await p.run(`!!data.active`), true, 'closing ends nothing');
    // The keyboard: Enter opens it, Tab stays in it.
    await at([1440, 900]); await isle.open(); const drawn = await p.run(`studio.current()`); const [lx, ly] = await hand.box('#newPicture'); const below = await p.run(`(e=>e?.id||e?.className)(document.elementFromPoint(${lx},${ly}))`); await p.press(lx, ly); await p.until(closed, `a press beside it, at ${[lx, ly].map(Math.round)} on ${below}`); assert.deepEqual(await p.run(`[studio.current(),studio.making()]`), [drawn, false], 'and it presses nothing below');
    await p.run(`document.querySelector('#runtimeOpen').focus()`); await p.key('Enter', 13); await p.send('Input.dispatchKeyEvent', {type: 'char', text: '\r'}); await p.until(sheet, 'Enter'); for (let i = 0; i < 12; i++) await p.key('Tab', 9); assert.equal(await p.run(`document.querySelector('#isleSheet').contains(document.activeElement)`), true); await isle.shut();
    // Its page keeps the place where somebody reads while the numbers go on, and what was unfolded stays so.
    await at([320, 568]); await isle.open(); await isle.press('sent'); await p.run(`document.querySelector('#isleScroll').scrollTop=90`); const [place, step] = await p.run(`[document.querySelector('#isleScroll').scrollTop,data.jobs[0].step]`); assert.ok(place > 40, 'there is something to scroll');
    await p.until(`data.jobs[0].step>=${step + 3}`, 'it goes on'); assert.deepEqual(await p.run(`[document.querySelector('#isleScroll').scrollTop,document.querySelector('.i-sent').checkVisibility()]`), [place, true]); await isle.shut();
    await control({steps_delay: 9});
    // Beside an open keyboard only the picture is left, and whoever writes keeps the caret.
    await p.phone(390, 844); await p.click('#prompt'); await p.phone(390, 420); await p.run(`(e=>{e.value='雨後的街道';e.dispatchEvent(new Event('input',{bubbles:true}));e.setSelectionRange(2,2);})(document.querySelector('#prompt'))`); await p.until(`!${shown('#isleSay')}`, 'it is small while somebody writes'); await free('while somebody writes'); await look('writing-390');
    const caret = `[document.activeElement.id,document.querySelector('#prompt').selectionStart]`; await press('#runtimeOpen'); await p.until(sheet); assert.deepEqual(await p.run(caret), ['prompt', 2]); await look('writing-open-390'); await press('#isleShut'); await p.until(closed); assert.deepEqual(await p.run(caret), ['prompt', 2]); await p.type('#prompt', '');
    await p.run(`document.activeElement.blur()`); await at([1440, 900]);
    // One press stops, and the second one hits nothing else.
    assert.equal(await p.run(`!!data.active&&${shown('#emergencyStop')}`), true); const [canvas, x, y] = await p.run(`(r=>[studio.current(),r.x+r.width/2,r.y+r.height/2])(document.querySelector('#emergencyStop').getBoundingClientRect())`); await p.press(x, y); await p.press(x, y); await sleep(150); await p.press(x, y);
    await p.until(`!data.active&&data.jobs[0].status==='failed'&&${isle.says}==='停了'`, 'it stops'); assert.deepEqual(await p.run(`[!document.querySelector('dialog[open]'),${sheet},document.querySelector('#history').hidden,data.jobs.length]`), [true, false, true, 2]); await tidy('stopped');
    await control({steps_delay: .01}); await p.until(isle.rest, 'a stop is no news for long', 8000);
    await at([390, 844]); await control({steps_delay: .2}); await send('海邊的小屋'); await p.until(`data.jobs[0].step>1&&!!data.active`); await control({steps_delay: 1.5}); await isle.open(); const [sx, sy] = await hand.box('#isleFoot [data-act=stop]'); for (const wait of [30, 120, 0]) { await hand.press([sx, sy]); await sleep(wait); }
    await p.until(`!data.active&&${text('#isleBig')}==='停了'`, 'it stops from its page too'); assert.deepEqual(await p.run(`[${sheet},data.jobs.length]`), [true, 3]); await p.until(`${text('#isleFoot')}==='回到輸入框'`); assert.match(await p.run(text('#isleWay .halt')), /停在第 \d+ \/ 25 步/); await tidy('stopped, on its page'); await look('stopped-open-390'); await isle.shut(); await p.type('#prompt', '');

    // Work of all kinds at once: a series, two that wait, and a training. The earlier pictures go, so that the strip has room.
    await p.run(`changeArchive(data.jobs.map(j=>j.id),true).then(()=>poll())`); await p.until(`!data.jobs.length`); await p.run('hideToast()');
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const way=String(u).split('?')[0];if(way==='/api/training'&&window.list)return Response.json({runs:[],running:'',run:null,last:null,...list});if(way==='/api/training-progress'&&window.far)return Response.json(far);return real(u,...r);};
      window.list={running:'水墨',run:{name:'水墨',step:'train',text:'',done:400,total:1000,stopping:false}};window.far={going:true,step:'train',phase:'train',done:420,total:1000,left:3900,after:0,loss:[420,.064],curve:Array.from({length:42},(_,i)=>[i*10+10,.06+.1*Math.exp(-i/9)])};document.querySelector('#trainDialog').dispatchEvent(new Event('close'));})()`);
    await p.until(`/小時/.test(${isle.says})`, 'the training alone'); await everywhere('training', async where => { const said = await p.run(text('#isleSheet')); for (const part of [/剩 1 小時 5 分/, /訓練「水墨」/, /誤差 0\.064/, /420 \/ 1000 步42%/]) assert.match(said, part, where); });
    await at([1440, 900]); await control({steps_delay: .12}); await p.run(`quantity.value='4';quantity.oninput()`); await send('四盞燈籠'); await p.until(`data.batch?.ids.length===2&&data.jobs[0].step>2`, 'the second one'); await control({steps_delay: 2.5});
    for (const words of ['雨後的街道', '山上的小屋']) { await p.run(`quantity.value='1';quantity.oninput()`); await send(words); await p.until(`${text('#prompt')}===''`).catch(() => { }); } await p.until(`data.line?.length===2`, 'two wait');
    await p.until(`${shown('#isleSigns .i-ring')}&&${text('#isleOf')}==='2/4'&&${text('#isleMore')}==='+2'`, 'all of it is on the desktop'); await p.run('hideToast()');
    const crowded = `[...document.querySelectorAll('#islePic .waits')].filter(c=>{const n=c.querySelector('.cell-number').getBoundingClientRect(),s=c.querySelector('span'),t=document.createRange();t.selectNodeContents(s);const w=t.getBoundingClientRect();return getComputedStyle(s).opacity!=='0'&&w.right>n.left&&w.left<n.right&&w.bottom>n.top&&w.top<n.bottom;}).map(c=>c.innerText)`;
    await everywhere('busy', async (where, [w]) => {
      assert.match(await p.run(text('#isleSeries')), /第 2 張，共 4 張全部剩/); assert.deepEqual(await p.run(`[...document.querySelectorAll('#islePic .cell')].map(t=>t.classList[1])`), ['ready', 'drawing', 'waits', 'waits'], where);
      assert.ok(await p.run(`[...document.querySelectorAll('#islePic .cell')].every(t=>{const r=t.getBoundingClientRect();return r.width>=56&&r.height>=30&&Math.abs(r.width/r.height/(16/9)-1)<.05;})`), 'every cell has the shape of its picture'); assert.deepEqual(await p.run(crowded), [], where + ': the number stands free');
      assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleRows .i-title')].map(e=>e.textContent.replace(/\\d+%/,'n%'))`).then(rows => rows.slice(0, 3)), ['雨後的街道', '山上的小屋', '訓練「水墨」'], where);
      assert.equal(await p.run(text('#isleFoot')), '停止整組畫完這張就停'); if (w === 1440) await weights('the page of the island');
    });
    // A turned phone is low, but without a keyboard the words have room while the caret is in the box.
    await at([844, 390]); await p.run(`document.querySelector('#prompt').focus()`); await sleep(100); assert.deepEqual(await p.run(`[document.activeElement.id,${shown('#isleSay')},${shown('#emergencyStop')}]`), ['prompt', true, true]); await p.run(`document.activeElement.blur()`);
    // One that waits is taken out, and one that is there already is shown.
    await at([390, 844]); await isle.open(); await isle.press('cancel', await p.run(`data.line[0].id`)); await p.until(`data.line.length===1&&data.line[0].text==='山上的小屋'&&document.querySelectorAll('#isleRows [data-act=cancel]').length===1`, 'it leaves the line'); assert.equal(await p.run(sheet), true);
    await p.click('#islePic .cell.ready'); await p.until(`${closed}&&studio.current()===data.batch.ids[0]`, 'the first one of the series'); await p.type('#prompt', '');
    await isle.open(); await p.click('#isleRows [data-key=train] .i-hit'); await p.until(`document.querySelector('#trainDialog').open&&${closed}`, 'the window of the training'); await shut();
    await isle.open(); await p.click('#lineOpen'); await p.until(`document.querySelector('#queueDialog').open&&${closed}`, 'the list of what waits'); await p.click('#queueDialog .image-preview-close');
    // Closed its width stands still while it counts.
    await control({steps_delay: .15}); await p.run(`{window.wide=new Set();window.counting=setInterval(()=>{if(data.batch?.current===data.jobs[0].id&&/^剩 \\d+ 秒$/.test(document.querySelector('#isleSay').textContent))wide.add(${wide});},50);}`);
    await p.until(`!data.active&&!data.line?.length`, 'all of it is done', 60000); await p.run(`clearInterval(counting)`); assert.ok(await p.run(`wide.size`) <= 2, 'its width stands still: ' + await p.run(`[...wide].join()`));
    await p.until(`/畫好了/.test(${isle.says})`); await isle.open(); assert.equal(await p.run(text('#isleBig')), '畫好了'); assert.match(await p.run(text('#isleRows')), /水墨/); await look('series-done-390');
    // The series ended while another picture waited. That is told too, and a press opens its pictures.
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleNeeds .i-title')].map(e=>e.textContent)`), ['畫好了：四盞燈籠']); await p.click('#isleNeeds .i-hit'); await p.until(`${closed}&&document.querySelectorAll('.batch-dialog[open] .batch-card').length===4`, 'all four of them'); await p.key('Escape', 27); await p.until(`!document.querySelector('.batch-dialog[open]')`);

    // One that failed while something else is looked at. It stays until somebody saw it.
    await p.run(`changeArchive(data.jobs.slice(2).map(j=>j.id),true).then(()=>poll())`); await p.until(`data.jobs.length===2`, 'fewer pictures, so that the strip has room');
    await p.run(`window.list={running:'',run:null,last:{name:'水墨',step:'train',failed:false}};window.far={going:false};for(const j of data.jobs)if(j.result){studio.show(j);break;}`); await control({mode: 'oom'}); await p.type('#prompt', '會失敗的一張'); await p.click('#submit'); await p.until(`!sending&&data.jobs[0].prompt.startsWith('會失敗')`); await p.run(`studio.show(data.jobs.find(j=>j.result))`);
    await p.until(`!data.active&&data.jobs[0].status==='failed'&&${isle.says}==='沒畫成'`, 'it failed'); await sleep(4500); await p.run(`studio.show(data.jobs.find(j=>j.result))`); await p.until(`!${isle.rest}`, 'and it stays');
    await everywhere('failed', async where => { assert.match(await p.run(text('#isleHead')), /沒畫成.*顯存/, where + ': ' + await p.run(text('#isleSheet'))); assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleFoot button')].map(b=>b.textContent)`), ['放回去再試', '知道了']); });
    await at([390, 844]); await isle.open(); await isle.press('seen'); await p.until(closed); await p.until(`${isle.says}!=='沒畫成'`, 'it was seen'); await control({mode: 'ok', steps_delay: .02});
    // The training ended meanwhile. That is news until its window was open.
    await p.run(`window.list&&document.querySelector('#trainDialog').dispatchEvent(new Event('close'))`); await p.until(`/練好了/.test(${isle.says})&&${pill}`, 'the training is over'); await isle.open(); await isle.press('train'); await p.until(`document.querySelector('#trainDialog').open`); await shut(); await p.until(isle.rest, 'nothing is left');

    // A picture that is changed shows the one it began with, in the shape of the result.
    await p.run(`studio.show(data.jobs.find(j=>j.result))`); await p.click('#canvasEdit'); await p.click('#modeEdit'); await control({steps_delay: .4}); await send('把天空改成橘色'); await p.until(`!!data.active&&data.jobs[0].step>2`);
    await isle.open(); assert.equal(await p.run(shown('.i-before')), false); await press('.i-base'); await p.until(shown('.i-before'), 'the base is a press away'); await press('.i-base'); await p.until(`!${shown('.i-before')}`);
    const [bx, by] = await hand.box('.i-frame'); await hand.touch('touchStart', [bx, by]); await p.until(shown('.i-before'), 'and under a finger that rests'); await hand.touch('touchEnd'); await p.until(`!${shown('.i-before')}`); assert.equal(await p.run(sheet), true, 'letting go is no press');
    const guess = await p.run(`island.shape(data.jobs[0])`); await control({steps_delay: .01}); await p.until(`!data.active`); assert.deepEqual(await p.run(`data.jobs[0].result.size`), [guess.w, guess.h], 'the size that was said is the size that came'); await isle.shut();
  },
};
