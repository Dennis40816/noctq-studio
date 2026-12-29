// The last tasks in the island: the list, one task again, and what a press there does.
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';

// The last tasks in the island: the list, one of them, and the way between them, on a phone and on a computer.
export async function recent({p, control, shown, text, isle: page, send, tidy, phones, fingersOf}) {
  const isle = {...page, open: async () => { await page.open(); await page.list(); }};
  const hand = fingersOf(p), sheet = shown('#isleSheet'), rows = `[...document.querySelectorAll('#isleTasks .i-task')]`, past = `document.querySelector('#isle').hasAttribute('data-past')`;
  const at = async ([w, h, letters = '']) => { await p.run(`document.documentElement.style.setProperty('text-size-adjust','${letters}')`); if (w > 900) { await p.touch(false); await p.size(w, h); } else await p.phone(w, h); await sleep(150); };
  const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await p.run('hideToast()'); await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `recent-${name}.png`)); } };
  const row = words => `${rows}.find(b=>b.querySelector('.i-title').textContent.includes(${JSON.stringify(words)}))`;
  const pick = async words => { await p.until(`!!${row(words)}`, words + ' is in the list'); await p.run(`${row(words)}.scrollIntoView({block:'center'})`); await p.click(`#isleTasks [data-id="${await p.run(`${row(words)}.dataset.id`)}"]`); await p.until(past, words + ' is shown'); };
  const back = async () => { await p.click('#isleBack'); await p.until(`!${past}`, 'back in the list'); };
  // What the finger needs is large enough, apart, and nothing lies on something else or outside.
  const fine = async where => assert.deepEqual(await p.run(`(()=>{const out=[],s=document.querySelector('#isleSheet').getBoundingClientRect();if(s.left<0||s.right>innerWidth||s.bottom>innerHeight)out.push('the page is outside');
    const all=[...document.querySelectorAll('#isleSheet button')].filter(e=>e.checkVisibility()&&!e.closest('#isleCard,#isleSeries,#islePic')&&!e.matches('.i-hit')).map(e=>[e,e.getBoundingClientRect()]);
    for(const [e,r] of all){const name=e.id||e.dataset.act;if(r.height<44||r.width<44)out.push(name+' is '+Math.round(r.width)+' x '+Math.round(r.height));if(r.left<s.left-1||r.right>s.right+1)out.push(name+' leaves the page');if(e.scrollWidth>e.clientWidth+1)out.push(name+' is cut');}
    for(const x of ['#isleBig','#isleSub'])for(const [e,r] of all)if(e.closest('#isleHead')&&!e.closest('#isleNow')){const t=document.createRange();t.selectNodeContents(document.querySelector(x+'>span>span,'+x+'>span')??document.querySelector(x));for(const b of t.getClientRects())if(b.width&&Math.min(b.right,r.right)-Math.max(b.left,r.left)>1&&Math.min(b.bottom,r.bottom)-Math.max(b.top,r.top)>1)out.push(x+' lies under '+(e.id||e.dataset.act));}
    if(document.querySelector('#isle').hasAttribute('data-past')&&!document.querySelector('#isleSub').checkVisibility())out.push('the day and the reason are not seen');
    return [...new Set(out)];})()`), [], where);
  // What the finger presses stays in its place from one task to the next.
  const foot = `(r=>[Math.round(r.top),Math.round(document.querySelector('#isleSheet').getBoundingClientRect().height)].join())(document.querySelector('#isleFoot').getBoundingClientRect())`, places = new Map(), steady = async size => { const key = size.join(); if (await p.run(`document.querySelector('#isleNow').childElementCount`)) return; const now = await p.run(foot); assert.equal(places.get(key) ?? now, now, 'the buttons at ' + key); places.set(key, now); };
  const SIZES = [[360, 740], [390, 844], [412, 836], [844, 390], [320, 568], [360, 740, '130%'], [844, 390, '130%'], [1440, 900]];
  const everywhere = async (name, check = async () => { }) => { for (const size of SIZES) { await at(size); await fine(`${name} at ${size}`); await tidy(`${name} at ${size}`); await check(size); if (await p.run(past)) await steady(size); await look(`${name}-${size.join('x').replace('%', '')}`); } await at([390, 844]); };

  // Every question to the server is noted, and the videos and the trainings are made up.
  await p.run(`(()=>{window.wanted=[];const real=window.fetch;window.fetch=async(u,o)=>{const way=String(u);wanted.push(way);const clean=way.split('?')[0];
    if(clean==='/api/videos')return Response.json({videos:[{id:'v1',family:'v1',at:Date.UTC(2026,0,1,0,2,14,500)/1000,words:'紙船慢慢漂走',sent:'A paper boat drifts away.',state:'done',took:187,seconds:5,seed:3,shown:[864,480],picture:false},{id:'v2',family:'v2',at:Date.UTC(2025,11,31,12)/1000,words:'很久以前',state:'done',picture:false}]});
    if(clean==='/api/training'&&!(o?.method==='POST'))return Response.json({styles:[{name:'水墨',pictures:24,bytes:1,made:Date.UTC(2026,0,1,0,2,10,500)/1000},{name:'油畫',pictures:9,bytes:1,made:null},{name:'厚塗',pictures:5,bytes:1,made:null}],running:null,last:{name:'厚塗',step:'train',failed:true,stopped:false,text:'同一個地方中斷了 3 次，所以停下來。',at:Date.UTC(2026,0,1,0,2,11,500)/1000,seconds:4000}});
    if(clean==='/api/jobs'&&way.includes('folder=all')&&window.broken)return new Response('',{status:500});
    if(clean==='/api/again'&&window.slow)await new Promise(go=>{window.slow=go;});
    return real(u,o);};document.documentElement.dataset.video='1';})()`);

  // ---- nothing runs
  await at([390, 844]); assert.equal(await p.run(isle.rest), true); await sleep(1200);
  assert.deepEqual(await p.run(`[wanted.filter(u=>/videos|folder=all/.test(u)),document.querySelectorAll('#isleTasks *').length]`), [[], 0], 'closed it asks for nothing and draws nothing');
  // It opens folded. A press on its line unfolds it, and one more folds it again.
  await page.open(); await sleep(400);
  assert.deepEqual(await p.run(`[isleUnfold.ariaExpanded,isleList.checkVisibility(),document.querySelectorAll('#isleTasks *').length,wanted.filter(u=>/videos|folder=all/.test(u))]`), ['false', false, 0, []], 'folded it draws nothing and asks for nothing');
  await everywhere('folded'); await isle.list(); await p.until(`${rows}.length>20`); assert.equal(await p.run('isleUnfold.ariaExpanded'), 'true');
  await p.run('isleUnfold.scrollIntoView()'); await p.click('#isleUnfold'); await p.until(`!isleList.checkVisibility()&&isleUnfold.ariaExpanded==='false'&&${sheet}`, 'folded again'); await isle.shut();
  await isle.open(); await p.until(`${rows}.length>20`); await p.until(`!!${row('紙船慢慢漂走')}`, 'the videos');
  const first = await p.run(`${rows}.slice(0,8).map(b=>[b.querySelector('.i-title').textContent,b.querySelectorAll('img').length,b.querySelector('small').textContent])`);
  assert.deepEqual(first.map(r => r.slice(0, 2)), [['六艘紙船', 4], ['紙船慢慢漂走', 0], ['會停下來的一張', 0], ['「厚塗」', 0], ['山上的小屋', 0], ['「水墨」', 0], ['一條很長的老街，雨剛停，石板路上映著兩旁的燈籠和招牌', 1], ['一條很長的老街，雨剛停，石板路上映著兩旁的燈籠和招牌', 1]], 'a set is one task, the newest first');
  assert.match(first[0][2], /^生圖 6 張/); assert.match(first[1][2], /^影片·?.*3 分 07 秒$/); assert.match(first[2][2], /^已停止/); assert.match(first[3][2], /^沒有完成.*訓練/); assert.match(first[4][2], /^沒畫成/); assert.match(first[5][2], /^訓練，練好了/);
  assert.equal(await p.run(`document.querySelector('#isleTasks h4').textContent.includes('1 月 1 日')`), true, 'by the day');
  // At least two whole rows are seen without scrolling, also on a phone on its side.
  await everywhere('list', async size => { assert.equal(await p.run(`(c=>[...document.querySelectorAll('.meters *')].filter(e=>e.getBoundingClientRect().right>c.right).length)(document.querySelector('#isleCard').getBoundingClientRect())`), 0, 'the figures stay in the card at ' + size); assert.ok(size[2] || await p.run(`${rows}.filter(b=>{const r=b.getBoundingClientRect();return r.bottom<=document.querySelector('#isleScroll').getBoundingClientRect().bottom;}).length`) >= 2, 'rows at ' + size); }); await phones('the list'); await at([390, 844]);
  // What did not come is asked for again with a press.
  await p.run('window.broken=true'); for (let n = 0; n < 20 && !await p.run(`document.querySelector('#isleEnd').textContent.startsWith('沒有載完')`); n++) { await p.run(`document.querySelector('#isleScroll').scrollTop=1e6`); await sleep(150); }
  const short = await p.run(`${rows}.length`); await p.run('window.broken=false'); await sleep(300); assert.equal(await p.run(`${rows}.length`), short, 'it waits for him'); await p.click('#isleEnd'); await p.until(`${rows}.length>${short}`, 'the older ones after all'); await isle.shut(); await isle.open(); await p.until(`!!${row('紙船慢慢漂走')}`); await p.run('wanted.length=0');
  // More come while it scrolls, and the wall of pictures gets none of them.
  const loaded = await p.run('data.jobs.length'); assert.equal(await p.run(`wanted.filter(u=>/folder=all/.test(u)).length`), 0);
  for (let n = 0; n < 40 && !await p.run(`document.querySelector('#isleEnd').hidden`); n++) { await p.run(`document.querySelector('#isleScroll').scrollTop=1e6`); await sleep(200); }
  assert.deepEqual(await p.run(`[${rows}.length,!!${row('很久以前')},document.querySelector('#isleEnd').hidden]`), [1 + 1 + 1 + 130 + 2 + 2, true, true], 'all of them, to the very first'); assert.equal(await p.run('data.jobs.length'), loaded, 'the rest of the page knows nothing of it');
  // ---- one of the old ones, and back to the same place
  await p.run(`document.querySelector('#isleScroll').scrollTop=4200`); await sleep(100);
  // The press goes to the middle of the first task under this line. A day's name may stand on the line itself.
  const [top, id, y] = await p.run(`(s=>{const b=[...document.querySelectorAll('#isleTasks .i-task')].find(e=>e.getBoundingClientRect().top>440),r=b.getBoundingClientRect();return [s.scrollTop,b.dataset.id,Math.round(r.top+r.height/2)];})(document.querySelector('#isleScroll'))`);
  await hand.press([195, y]); await p.until(`${past}&&data.jobs.some(j=>j.id==='${id}')`, 'an old one is shown'); assert.equal(await p.run(text('#isleBig')), '畫好了'); await p.until(`document.querySelector('.i-now')?.naturalWidth>0`, 'with its picture');
  await p.click('#isleFoot [data-act=show]'); await p.until(`imagePreview.open&&previewJob.id==='${id}'`, 'the large picture');
  const beside = await p.run(`[previewBeside(-1)?.id,previewBeside(1)?.id]`), next = n => (parseInt(id, 16) + n).toString(16).padStart(32, '0'); assert.deepEqual(beside, [next(-1), next(1)], 'at its left the task before it, and at its right the one after it'); await p.key('Escape', 27); await p.until(`!imagePreview.open&&${past}`, 'and back to the task');
  await back(); assert.ok(Math.abs(await p.run(`document.querySelector('#isleScroll').scrollTop`) - top) < 2, 'at the place where he was');
  await isle.shut(); assert.equal(await p.run(`document.querySelectorAll('#isleTasks *').length`), 0, 'nothing of it stays');
  // ---- a set
  await isle.open(); await pick('六艘紙船'); assert.match(await p.run(text('#isleSub')), /1 月 1 日/); assert.deepEqual(await p.run(`[[...document.querySelectorAll('#islePic .cell-number')].map(x=>x.textContent).join(),document.querySelector('#islePic .four-more').hidden,document.querySelector('#isleSeries').textContent]`), ['1,2,3,4,5,6', true, ''], 'all of them, and each one once');
  assert.deepEqual(await p.run(`[${text('#isleAsked .i-asked')},${text('.i-avoid')},document.querySelectorAll('.i-sent p').length]`), ['六艘紙船', '不要出現 人物、文字', 6]); assert.match(await p.run(text('.i-facts')), /種子 133、134、135、136 等 6 個/);
  await everywhere('set'); await phones('a set');
  await p.click('#islePic .cell:nth-child(2)'); await p.until(`imagePreview.open&&previewJob.id==='${(134).toString(16).padStart(32, '0')}'`, 'a press on one of them'); await p.key('Escape', 27); await p.until('!imagePreview.open');
  await p.click('#isleFoot [data-act=group]'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===6`, 'all of the set'); await p.key('Escape', 27); await p.until(`!document.querySelector('.batch-dialog[open]')&&${past}`);
  // ---- a push upwards means to read on. Only the head takes the page away.
  await sleep(250); for (const [from, to] of [[600, 250], [800, 450]]) { await hand.push([195, from], [195, to]); await sleep(300); assert.equal(await p.run(`${sheet}&&${past}`), true, 'pushed up from ' + from); }
  // ---- to the right is the earlier one, to the left the later one
  const now = text('#isleAsked .i-asked'); await sleep(250);
  await hand.push([120, 500], [300, 505]); await p.until(`${now}==='紙船慢慢漂走'`, 'to the right: the one before in time'); await hand.push([120, 500], [300, 505]); await p.until(`${now}==='會停下來的一張'`); await look('stopped'); await fine('stopped');
  await hand.push([300, 500], [120, 505]); await p.until(`${now}==='紙船慢慢漂走'`, 'to the left: the later one'); await everywhere('film');
  // On a computer the caret is in the box from the start. The keys turn the tasks all the same, and the caret comes back.
  await at([1440, 900]); await p.key('Escape', 27); await isle.shut(); await p.run('prompt.focus()'); await isle.open(); assert.equal(await p.run('document.activeElement===prompt'), true); await pick('紙船慢慢漂走'); await p.key('ArrowLeft', 37); await p.until(`${now}==='會停下來的一張'`, 'the left key brings the earlier one');
  for (const width of [600, 820, 900, 1000, 1440]) { await p.touch(false); await p.size(width, 900); await sleep(250); assert.deepEqual(await p.run(`[...document.querySelectorAll('.i-side')].map(b=>b.getBoundingClientRect()).filter(r=>r.width<48||r.left<0||r.right>innerWidth||(s=>r.right>s.left&&r.left<s.right)(document.querySelector('#isleSheet').getBoundingClientRect())).length`), 0, 'the arrows at ' + width); }
  assert.deepEqual(await p.run(`(s=>[isleEarlier,isleLater].map(b=>b.getBoundingClientRect().left<s.left?'left':'right'))(document.querySelector('#isleSheet').getBoundingClientRect())`), ['left', 'right'], 'the earlier one is at the left, as in the large view');
  await p.click('#isleEarlier'); await p.until(`${now}==='訓練「厚塗」'`, 'the arrow at the side'); await look('training');
  assert.match(await p.run(text('#isleSub')), /同一個地方中斷了 3 次，所以停下來。$/, 'why the training did not end well'); await p.click('#isleFoot [data-act=training]'); await p.until(`document.querySelector('#trainDialog').open`); await p.key('Escape', 27); await p.until(`!document.querySelector('#trainDialog').open`); assert.equal(await p.run(`${sheet}&&${now}`), '訓練「厚塗」', 'its window leads back to the task'); p.problems.splice(0, p.problems.length, ...p.problems.filter(t => !/api\/training\//.test(t))); await p.key('ArrowLeft', 37); await p.until(`${now}==='山上的小屋'`); await p.key('ArrowRight', 39); await p.until(`${now}==='訓練「厚塗」'`); await p.key('ArrowLeft', 37); await p.until(`${now}==='山上的小屋'`);
  // ---- one that failed says why, in plain words, and can be tried again
  assert.match(await p.run(text('#isleSub')), /顯存不足，請先關閉其他程式。$/); assert.doesNotMatch(await p.run(text('#isleSub')), /KSampler/); assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleFoot button')].map(b=>b.textContent||b.title)`), ['再試一次', '帶回設定']);
  await p.click('#isleWhat [data-act=info]'); await p.until(`document.querySelector('#info').open`); assert.equal(await p.run(text('#infoFailure')), '顯存不足，請先關閉其他程式。'); await p.key('Escape', 27); await p.until(`!document.querySelector('dialog[open]')&&${past}`, 'one step leads back from all of the settings');
  await everywhere('failed'); await phones('a failed one'); await at([390, 844]);
  await p.key('Escape', 27); await p.until(`!${past}&&${sheet}`, 'Escape goes to the list first'); await pick('山上的小屋'); await at([1440, 900]); await p.key('Escape', 27); await isle.shut(); assert.equal(await p.run('document.activeElement===prompt'), true, 'the caret is where it was'); await at([390, 844]); await isle.open(); await pick('山上的小屋'); await p.click('#isleFoot [data-act=refill]'); await p.until(`!(${sheet})&&prompt.value==='山上的小屋'`, 'its words are in the box'); await p.type('#prompt', '');
  // ---- something goes on while an old one is read. It is told above it, and its end throws nobody out.
  await control({steps_delay: .15}); await isle.open(); await pick('六艘紙船'); await p.click('#isleFoot [data-act=anew]'); await p.until(`!${past}&&!!data.active&&data.jobs[0].step>0`, 'a new one is drawn, and it is shown'); await control({steps_delay: .4});
  // An answer that comes late does not take him out of another task.
  await p.click('#islePast'); await pick('會停下來的一張'); await p.run('window.slow=true'); await p.click('#isleFoot [data-act=anew]'); await p.until(`typeof slow==='function'`); await hand.push([120, 500], [300, 505]); await p.until(`${now}!=='會停下來的一張'`); const other = await p.run(now); await p.run('slow();window.slow=null'); await p.until(`(data.line?.length??0)>0||data.jobs[0].status==='waiting'`, 'it is in the line'); await sleep(300); assert.equal(await p.run(`${past}&&${now}`), other, 'he stays where he is'); await p.run(`leaveLine(data.jobs.filter(j=>j.status==='waiting').map(j=>j.id))`); await p.until(`!data.line?.length`); await p.click('#isleBack'); await p.run(`document.querySelector('#isleScroll').scrollTop=0`);
  await fine('one runs'); await look('runs-390'); await p.click('#islePast'); await sleep(500); assert.equal(await p.run(`(r=>r.top<innerHeight*.7)(document.querySelector('#isleRecent').getBoundingClientRect())`), true, 'one press leads to the last tasks');
  assert.equal(await p.run(`${rows}.some(b=>b.dataset.id===data.active)`), false, 'what goes on stands at the top only'); await look('runs-list-390');
  await pick('會停下來的一張'); await p.until(shown('#isleNow .i-row'), 'the work of now stands above it'); assert.ok(await p.run(`document.querySelector('#isleNow').getBoundingClientRect().bottom<=document.querySelector('#isleHead').getBoundingClientRect().top`), 'above its heading, and not in the middle of it'); assert.match(await p.run(text('#isleNow')), /六艘紙船.*(剩|繪製|快好了|補寫|準備)/); await everywhere('beside');
  await p.run(`document.querySelector('#isleScroll').scrollTop=30`); const read = await p.run(`document.querySelector('#isleScroll').scrollTop`); await control({steps_delay: .01}); await p.until(`!data.active&&/畫好了/.test(${text('#isleNow')})`, 'its end is told', 40000);
  assert.deepEqual(await p.run(`[${past},${now},document.querySelector('#isleScroll').scrollTop]`), [true, '會停下來的一張', read], 'and he goes on reading'); assert.match(await p.run(isle.told), /畫好了/); await look('ended-390');
  await p.click('#isleNow .i-hit'); await p.until(`!${past}&&${text('#isleBig')}==='畫好了'`, 'a press leads to it'); await isle.shut();
  // One that is stopped from there.
  await control({steps_delay: .4}); await send('海邊的小屋'); await p.until(`!!data.active&&data.jobs[0].step>0`); await isle.open(); await pick('六艘紙船'); await p.click('#isleNow [data-act=stop]'); await p.until(`!data.active&&wasStopped(data.jobs[0])&&${past}`, 'stopped'); await control({steps_delay: .01}); await isle.shut().catch(() => { }); if (await p.run(sheet)) await isle.shut();
  // ---- one that is deleted leaves the list, also while it is read
  await p.type('#prompt', ''); await isle.open(); await p.until(`${rows}.length>5`); await pick('山上的小屋'); await p.run(`changeArchive([${JSON.stringify((131).toString(16).padStart(32, '0'))}],true).then(()=>poll())`); await p.until(`!${past}&&${sheet}&&!${row('山上的小屋')}`, 'it goes away, and the list is there'); await p.run('hideToast()');
  await p.click(`#isleTasks [data-id="${(133).toString(16).padStart(32, '0')}"]`); await p.until(past); await p.run(`changeArchive([${JSON.stringify((138).toString(16).padStart(32, '0'))}],true).then(()=>poll())`); await p.until(`document.querySelectorAll('#islePic .cell').length===5`, 'a set keeps the others'); await p.run('hideToast()');
  // ---- the very last one that is known stays, also when a new picture moves the end of the first page and the older ones do not come
  await isle.shut().catch(() => { }); if (await p.run(sheet)) await isle.shut();
  await p.run('window.broken=true'); await isle.open(); for (let n = 0; n < 30 && !await p.run(`document.querySelector('#isleEnd').textContent.startsWith('沒有載完')`); n++) { await p.run(`document.querySelector('#isleScroll').scrollTop=1e6`); await sleep(150); }
  const oldest = await p.run(`${rows}.at(-1).dataset.id`); await p.run(`${rows}.at(-1).click()`); await p.until(past); await control({steps_delay: .4}); await p.run(`void drawAgain(data.jobs.find(j=>j.result),'/api/again')`); await p.until(`!!data.active&&${shown('#isleNow .i-row')}`, 'a new one begins'); await sleep(300);
  assert.deepEqual(await p.run(`[${past},document.querySelector('#isleFoot button').dataset.id]`), [true, oldest], 'he still reads the same one'); await p.run('window.broken=false'); await control({steps_delay: .01}); await p.until('!data.active', 'it is done', 30000); await p.click('#isleBack');
  // ---- a pull downwards closes it, and a reload keeps the list
  await sleep(200); const head = await hand.box('#isleBig'); await hand.push([head[0], head[1]], [head[0], head[1] + 260]); await p.until(`!(${sheet})`, 'a pull closes it'); await p.until(`document.querySelector('#isle').dataset.form==='pill'`);
  assert.equal(await p.run(`document.querySelector('#isleSheet').style.translate`), ''); await p.send('Page.reload'); await p.until(`document.readyState==='complete'&&typeof data!=='undefined'&&data.jobs.length>5`); await sleep(300); await isle.open(); await p.until(`${rows}.length>5&&!!${row('六艘紙船')}`, 'after a reload');
  await isle.shut();
  // The training window asks for a training that this fake workbench does not have. Its answer can come after the window is shut.
  p.problems.splice(0, p.problems.length, ...p.problems.filter(t => !/api\/training\//.test(t)));
}
