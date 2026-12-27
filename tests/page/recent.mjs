import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';

// The last tasks in the island: the list, one of them, and the way between them, on a phone and on a computer.
export async function recent({p, control, shown, text, isle, send, tidy, phones, fingersOf}) {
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
  const SIZES = [[360, 740], [390, 844], [412, 836], [844, 390], [320, 568], [360, 740, '130%'], [844, 390, '130%'], [1440, 900]];
  const everywhere = async (name, check = async () => { }) => { for (const size of SIZES) { await at(size); await fine(`${name} at ${size}`); await tidy(`${name} at ${size}`); await check(size); await look(`${name}-${size.join('x').replace('%', '')}`); } await at([390, 844]); };

  // Every question to the server is noted, and the videos and the trainings are made up.
  await p.run(`(()=>{window.wanted=[];const real=window.fetch;window.fetch=async(u,o)=>{const way=String(u);wanted.push(way);const clean=way.split('?')[0];
    if(clean==='/api/videos')return Response.json({videos:[{id:'v1',family:'v1',at:Date.UTC(2026,0,1,0,2,14,500)/1000,words:'紙船慢慢漂走',sent:'A paper boat drifts away.',state:'done',took:187,seconds:5,seed:3,shown:[864,480],picture:false},{id:'v2',family:'v2',at:Date.UTC(2025,11,31,12)/1000,words:'很久以前',state:'done',picture:false}]});
    if(clean==='/api/training'&&!(o?.method==='POST'))return Response.json({styles:[{name:'水墨',pictures:24,bytes:1,made:Date.UTC(2026,0,1,0,2,10,500)/1000},{name:'油畫',pictures:9,bytes:1,made:null}],running:null,last:{name:'厚塗',step:'train',failed:true,stopped:false,at:Date.UTC(2026,0,1,0,2,11,500)/1000,seconds:4000}});
    return real(u,o);};document.documentElement.dataset.video='1';})()`);

  // ---- nothing runs
  await at([390, 844]); assert.equal(await p.run(isle.rest), true); await sleep(1200);
  assert.deepEqual(await p.run(`[wanted.filter(u=>/videos|folder=all/.test(u)),document.querySelectorAll('#isleTasks *').length]`), [[], 0], 'closed it asks for nothing and draws nothing');
  await isle.open(); await p.until(`${rows}.length>20`); await p.until(`!!${row('紙船慢慢漂走')}`, 'the videos');
  const first = await p.run(`${rows}.slice(0,8).map(b=>[b.querySelector('.i-title').textContent,b.querySelectorAll('img').length,b.querySelector('small').textContent])`);
  assert.deepEqual(first.map(r => r.slice(0, 2)), [['六艘紙船', 4], ['紙船慢慢漂走', 0], ['會停下來的一張', 0], ['「厚塗」', 0], ['山上的小屋', 0], ['「水墨」', 0], ['一條很長的老街，雨剛停，石板路上映著兩旁的燈籠和招牌', 1], ['一條很長的老街，雨剛停，石板路上映著兩旁的燈籠和招牌', 1]], 'a set is one task, the newest first');
  assert.match(first[0][2], /^生圖 6 張/); assert.match(first[1][2], /^影片·?.*3 分 07 秒$/); assert.match(first[2][2], /^停了/); assert.match(first[3][2], /^沒有完成.*訓練/); assert.match(first[4][2], /^沒畫成/); assert.match(first[5][2], /^訓練，練好了/);
  assert.equal(await p.run(`document.querySelector('#isleTasks h4').textContent.includes('1 月 1 日')`), true, 'by the day');
  await everywhere('list'); await phones('the list'); await at([390, 844]);
  // More come while it scrolls, and the wall of pictures gets none of them.
  const loaded = await p.run('data.jobs.length'); assert.equal(await p.run(`wanted.filter(u=>/folder=all/.test(u)).length`), 0);
  for (let n = 0; n < 40 && !await p.run(`document.querySelector('#isleEnd').hidden`); n++) { await p.run(`document.querySelector('#isleScroll').scrollTop=1e6`); await sleep(200); }
  assert.deepEqual(await p.run(`[${rows}.length,!!${row('很久以前')},document.querySelector('#isleEnd').hidden]`), [1 + 1 + 1 + 130 + 2 + 2, true, true], 'all of them, to the very first'); assert.equal(await p.run('data.jobs.length'), loaded, 'the rest of the page knows nothing of it');
  // ---- one of the old ones, and back to the same place
  await p.run(`document.querySelector('#isleScroll').scrollTop=4200`); await sleep(100); const [top, id] = await p.run(`(s=>[s.scrollTop,document.elementFromPoint(195,500).closest('.i-task').dataset.id])(document.querySelector('#isleScroll'))`);
  await hand.press([195, 500]); await p.until(`${past}&&data.jobs.some(j=>j.id==='${id}')`, 'an old one is shown'); assert.equal(await p.run(text('#isleBig')), '畫好了'); await p.until(`document.querySelector('.i-now')?.naturalWidth>0`, 'with its picture');
  await p.click('#isleFoot [data-act=show]'); await p.until(`imagePreview.open&&previewJob.id==='${id}'`, 'the large picture'); await p.key('Escape', 27); await p.until(`!imagePreview.open&&${past}`, 'and back to the task');
  await back(); assert.ok(Math.abs(await p.run(`document.querySelector('#isleScroll').scrollTop`) - top) < 2, 'at the place where he was');
  await isle.shut(); assert.equal(await p.run(`document.querySelectorAll('#isleTasks *').length`), 0, 'nothing of it stays');
  // ---- a set
  await isle.open(); await pick('六艘紙船'); assert.match(await p.run(text('#isleSub')), /1 月 1 日/); assert.equal(await p.run(`document.querySelectorAll('#isleSeries .i-tile').length`), 6);
  assert.deepEqual(await p.run(`[${text('#isleAsked .i-asked')},${text('.i-avoid')},document.querySelectorAll('.i-sent p').length]`), ['六艘紙船', '不要出現 人物、文字', 6]); assert.match(await p.run(text('.i-facts')), /種子 133、134、135、136 等 6 個/);
  await everywhere('set'); await phones('a set');
  await p.click('#islePic .cell:nth-child(2)'); await p.until(`imagePreview.open&&previewJob.id==='${(134).toString(16).padStart(32, '0')}'`, 'a press on one of them'); await p.key('Escape', 27); await p.until('!imagePreview.open');
  await p.click('#isleFoot [data-act=group]'); await p.until(`document.querySelectorAll('.batch-dialog[open] .batch-card').length===6`, 'all of the set'); await p.key('Escape', 27); await p.until(`!document.querySelector('.batch-dialog[open]')&&${past}`);
  // ---- to the right is the earlier one, to the left the later one
  const now = text('#isleAsked .i-asked'); await sleep(250);
  await hand.push([120, 500], [300, 505]); await p.until(`${now}==='紙船慢慢漂走'`, 'to the right: the one before in time'); await hand.push([120, 500], [300, 505]); await p.until(`${now}==='會停下來的一張'`); await look('stopped'); await fine('stopped');
  await hand.push([300, 500], [120, 505]); await p.until(`${now}==='紙船慢慢漂走'`, 'to the left: the later one'); await everywhere('film');
  await at([1440, 900]); await p.key('ArrowRight', 39); await p.until(`${now}==='會停下來的一張'`, 'the right key'); await p.click('#isleEarlier'); await p.until(`${now}==='訓練「厚塗」'`, 'the arrow at the side'); await look('training'); await p.key('ArrowRight', 39); await p.until(`${now}==='山上的小屋'`); await p.key('ArrowLeft', 37); await p.until(`${now}==='訓練「厚塗」'`); await p.key('ArrowRight', 39); await p.until(`${now}==='山上的小屋'`);
  // ---- one that failed says why, in plain words, and can be tried again
  assert.match(await p.run(text('#isleSub')), /顯存不足，請先關閉其他程式。$/); assert.doesNotMatch(await p.run(text('#isleSub')), /KSampler/); assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleFoot button')].map(b=>b.textContent||b.title)`), ['再試一次', '帶回輸入框']);
  await everywhere('failed'); await phones('a failed one'); await at([390, 844]);
  await p.key('Escape', 27); await p.until(`!${past}&&${sheet}`, 'Escape goes to the list first'); await pick('山上的小屋'); await p.click('#isleFoot [data-act=refill]'); await p.until(`!(${sheet})&&prompt.value==='山上的小屋'`, 'its words are in the box'); await p.type('#prompt', '');
  // ---- something goes on while an old one is read. It is told above it, and its end throws nobody out.
  await control({steps_delay: .15}); await isle.open(); await pick('六艘紙船'); await p.click('#isleFoot [data-act=anew]'); await p.until(`!${past}&&!!data.active&&data.jobs[0].step>0`, 'a new one is drawn, and it is shown'); await control({steps_delay: .4});
  await fine('one runs'); await look('runs-390'); await p.click('#islePast'); await sleep(500); assert.equal(await p.run(`(r=>r.top<innerHeight*.7)(document.querySelector('#isleRecent').getBoundingClientRect())`), true, 'one press leads to the last tasks');
  assert.equal(await p.run(`${rows}.some(b=>b.dataset.id===data.active)`), false, 'what goes on stands at the top only'); await look('runs-list-390');
  await pick('會停下來的一張'); await p.until(shown('#isleNow .i-row'), 'the work of now stands above it'); assert.match(await p.run(text('#isleNow')), /六艘紙船.*(剩|繪製|快好了|補寫|準備)/); await everywhere('beside');
  await p.run(`document.querySelector('#isleScroll').scrollTop=30`); const read = await p.run(`document.querySelector('#isleScroll').scrollTop`); await control({steps_delay: .01}); await p.until(`!data.active&&/畫好了/.test(${text('#isleNow')})`, 'its end is told', 40000);
  assert.deepEqual(await p.run(`[${past},${now},document.querySelector('#isleScroll').scrollTop]`), [true, '會停下來的一張', read], 'and he goes on reading'); assert.match(await p.run(isle.told), /畫好了/); await look('ended-390');
  await p.click('#isleNow .i-hit'); await p.until(`!${past}&&${text('#isleBig')}==='畫好了'`, 'a press leads to it'); await isle.shut();
  // One that is stopped from there.
  await control({steps_delay: .4}); await send('海邊的小屋'); await p.until(`!!data.active&&data.jobs[0].step>0`); await isle.open(); await pick('六艘紙船'); await p.click('#isleNow [data-act=stop]'); await p.until(`!data.active&&wasStopped(data.jobs[0])&&${past}`, 'stopped'); await control({steps_delay: .01}); await isle.shut().catch(() => { }); if (await p.run(sheet)) await isle.shut();
  // ---- one that is deleted leaves the list, also while it is read
  await p.type('#prompt', ''); await isle.open(); await p.until(`${rows}.length>5`); await pick('山上的小屋'); await p.run(`changeArchive([${JSON.stringify((131).toString(16).padStart(32, '0'))}],true).then(()=>poll())`); await p.until(`!${past}&&${sheet}&&!${row('山上的小屋')}`, 'it goes away, and the list is there'); await p.run('hideToast()');
  await p.click(`#isleTasks [data-id="${(133).toString(16).padStart(32, '0')}"]`); await p.until(past); await p.run(`changeArchive([${JSON.stringify((138).toString(16).padStart(32, '0'))}],true).then(()=>poll())`); await p.until(`document.querySelectorAll('#isleSeries .i-tile').length===5`, 'a set keeps the others'); await p.run('hideToast()');
  // ---- a pull downwards closes it, and a reload keeps the list
  await sleep(200); const head = await hand.box('#isleBig'); await hand.push([head[0], head[1]], [head[0], head[1] + 260]); await p.until(`!(${sheet})`, 'a pull closes it'); await p.until(`document.querySelector('#isle').dataset.form==='pill'`);
  assert.equal(await p.run(`document.querySelector('#isleSheet').style.translate`), ''); await p.send('Page.reload'); await p.until(`document.readyState==='complete'&&typeof data!=='undefined'&&data.jobs.length>5`); await sleep(300); await isle.open(); await p.until(`${rows}.length>5&&!!${row('六艘紙船')}`, 'after a reload');
  await isle.shut();
}
