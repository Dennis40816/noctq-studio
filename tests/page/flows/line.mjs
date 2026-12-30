import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {control, shown, text, finished, p, room, isle, tidy, weights, send, make} from '../kit.mjs';

export default {
  async line() {
    const line = `JSON.stringify((data.line??[]).map(x=>x.text))`, box = `document.querySelector('#prompt').value`;
    // One and the same time: with an empty box, with words in it, and while the longer text is still to be written.
    const pace = `document.querySelector('#wayBox .sum .w')?.textContent??''`; await p.until(`/約 .+秒/.test(${pace})`, 'the time before a word is typed'); const empty = await p.run(pace);
    await p.type('#prompt', 'a harbour'); await sleep(500);
    assert.equal(await p.run(pace), empty);
    await p.type('#prompt', '');
    assert.equal(await p.run(`(o=>kindOf({options:{...o,expand:true}})===kindOf({options:{...o,expanded:true}})&&kindOf({options:o})!==kindOf({options:{...o,expand:true}}))({preset:'quality',detail:'full'})`), true);
    assert.match(await p.run(`document.querySelector('#prompt').placeholder`), /寫一句話/);
    await control({steps_delay: 1.5}); // It is still drawn while the list is read and changed.
    await send('first harbour');
    await p.until(shown('#canvasWaiting'), 'the first one is drawn');
    for (const words of ['second harbour', 'third harbour', 'fourth harbour']) {
      await p.type('#prompt', words);
      await p.until(`${text('#submit')}==='加入排隊'&&!document.querySelector('#submit').disabled`, 'the button says that it waits');
      await p.click('#submit');
      await p.until(`${line}.includes('${words}')`, words + ' waits');
    }
    assert.equal(await p.run(box), '', 'the box is free for the next idea');
    await p.type('#prompt', 'fifth harbour'); await p.until(`${text('#submit')}==='加入排隊'&&!document.querySelector('#submit').disabled`, 'one more'); await p.click('#submit'); await p.until(`${line}.includes('fifth harbour')`, 'it waits too');
    // The answer comes after the list has forgotten the job. The words are back all the same.
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{const answer=await real(u,...r);if(String(u)==='/api/unqueue'){window.fetch=real;const gone=JSON.parse(r[0].body).ids[0];while(data.jobs.some(j=>j.id===gone&&j.status==='waiting')){await poll();await new Promise(done=>setTimeout(done,50));}}return answer;};})()`);
    await p.run(`void leaveLine([data.line.find(x=>x.text==='fifth harbour').id])`); await p.until(`${box}==='fifth harbour'&&/已取消，提示詞已放回輸入框/.test(${text('#toastText')})`, 'its words are back in the box'); await p.type('#prompt', '');
    await p.until(`${text('#isleMore')}==='+3'&&${shown('#isleMore')}`, 'the island counts them'); assert.match(await p.run(`document.querySelector('#runtimeOpen').getAttribute('aria-label')`), /3 件在排隊/);
    assert.deepEqual(await p.run(`[studio.home(),document.querySelectorAll('#homeRow>.run').length]`), [true, 1], 'home stays, and shows the running job'); await tidy('three wait, at home'); await p.click('#homeRow>.run');
    assert.equal(await p.run(`document.querySelector('#canvasWaiting').checkVisibility()&&${text('#canvasAsked')}`), 'first harbour', 'one press leads to it');
    await tidy('three wait'); await isle.open(); await tidy('three wait, on the page of the island');
    assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleRows [data-act=cancel]')].map(b=>[b.getAttribute('aria-label'),/下一件/.test(b.closest('.i-row').textContent)])`), [['取消：second harbour', true], ['取消：third harbour', false], ['取消：fourth harbour', false]], 'what waits, and which one is next');
    // The list shows all of it, and any one of them can be taken out.
    const rows = `JSON.stringify([...document.querySelectorAll('#queueList li b')].map(x=>x.textContent))`, leave = words => `[...document.querySelectorAll('#queueList button')].find(b=>b.getAttribute('aria-label')==='取消：${words}')`;
    await p.click('#lineOpen');
    await p.until(`${rows}===JSON.stringify(['first harbour','second harbour','third harbour','fourth harbour'])`, 'what is drawn and what waits');
    assert.equal(await p.run(text('#queueNote')), '排隊 3 件。');
    await tidy('the list of what waits');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'queue.png'));
    await p.run(`${leave('third harbour')}.click()`);
    await p.until(`${line}===JSON.stringify(['second harbour','fourth harbour'])`, 'the one in the middle leaves');
    await p.until(`${rows}===JSON.stringify(['first harbour','second harbour','fourth harbour'])`, 'and it is gone from the list');
    // Pictures of a training wait in the same list. Its answers are put here, because a real one needs minutes.
    await p.run(`(async()=>{const put=(what,body)=>fetch('/api/training/'+encodeURIComponent('水彩')+'/'+what,{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)});
      const c=document.createElement('canvas');c.width=640;c.height=480;await put('create',{});for(const [f,colour] of [['a.png','#c66'],['b.png','#6c6'],['c.png','#66c']]){const x=c.getContext('2d');x.fillStyle=colour;x.fillRect(0,0,640,480);await put('picture',{file:f,data:c.toDataURL().split(',')[1]});}window.drawn3=true;})()`);
    await p.until(`window.drawn3`, 'three pictures are there');
    await p.run(`(()=>{const real=window.fetch;window.gone=[];window.back=()=>{window.fetch=real;};const waits=[{place:1,step:'describe',file:'b.png'},{place:2,step:'cut',file:'c.png'}];
      window.fetch=(url,options)=>{if(url==='/api/training')return Promise.resolve(Response.json({styles:[],running:'水彩',run:{name:'水彩',step:'describe',file:'a.png',text:'',done:1,total:3,key:'k',stopping:false,waits:waits.filter(w=>!window.gone.includes(w.place))}}));
        if(url.endsWith('/unqueue')&&url.startsWith('/api/training/')){const b=JSON.parse(options.body);if(b.key==='k')window.gone.push(...b.places);return Promise.resolve(Response.json({}));}return real(url,options);};})()`);
    await p.until(`${rows}===JSON.stringify(['first harbour','a.png','b.png','c.png','second harbour','fourth harbour'])&&[...document.querySelectorAll('#queueList img')].every(x=>x.naturalWidth>0)`, 'the training is in the list too, with its pictures');
    await tidy('the list with a training'); await weights('the list of what waits');
    if (process.env.NOCTQ_PAGE_SHOTS) await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'queue-training.png'));
    await p.size(390, 844); await tidy('the list on a phone');
    if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(200); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, 'queue-phone.png')); }
    await p.size(1366, 768);
    // Another part of the page can add its own work.
    await p.run(`window.otherRows=[1];queue.join(()=>otherRows.map(n=>({id:'talk'+n,title:'a question',sub:'對話',word:'取消',act:async()=>{otherRows=[];}})))`);
    await p.until(`${rows}.includes('a question')`, 'work of another kind'); await p.run(`${leave('a question')}.click()`);
    await p.until(`!${rows}.includes('a question')&&!otherRows.length`, 'it leaves in its own way');
    await p.run(`${leave('b.png')}.click()`);
    await p.until(`${rows}===JSON.stringify(['first harbour','a.png','c.png','second harbour','fourth harbour'])`, 'one picture of it leaves');
    assert.equal(await p.run(`JSON.stringify(gone)`), '[1]');
    await p.run(`back()`);
    await p.until(`${rows}===JSON.stringify(['first harbour','second harbour','fourth harbour'])`);
    await p.click('#queueDialog .image-preview-close');
    await p.until(`!document.querySelector('#queueDialog').open`);
    await p.type('#prompt', 'third harbour'); await p.click('#submit');
    await p.until(`${line}===JSON.stringify(['second harbour','fourth harbour','third harbour'])`, 'it can come back');
    await isle.open(); await p.click('#lineOpen'); await p.until(`!${shown('#isleSheet')}`); await p.run(`${leave('fourth harbour')}.click()`);
    await p.until(`${line}===JSON.stringify(['second harbour','third harbour'])`); await p.click('#queueDialog .image-preview-close');
    await p.type('#prompt', 'fourth harbour'); await p.click('#submit');
    await p.until(`${line}===JSON.stringify(['second harbour','third harbour','fourth harbour'])`);
    await isle.open(); await isle.press('cancel', await p.run(`data.line.at(-1).id`));
    await p.until(`${line}===JSON.stringify(['second harbour','third harbour'])`, 'the last one leaves');
    await p.until(`${box}==='fourth harbour'`, 'its words are back'); assert.equal(await p.run(shown('#isleSheet')), true, 'the page stays open'); await isle.shut();
    await p.type('#prompt', '');
    // A stop ends one job. The next one starts and takes the canvas.
    await p.click('#emergencyStop');
    await p.until(`document.querySelector('#homeRow>.run')?.title==='second harbour'`, 'the next one is in its square');
    assert.equal(await p.run(box), 'first harbour', 'the stopped words are back');
    await p.until(`/停了.*接著畫下一件/.test(${isle.told})`, 'and it is told');
    await p.type('#prompt', ''); await p.click('#homeRow>.run'); await p.until(`${text('#canvasAsked')}==='second harbour'`, 'the next one is on the canvas');
    await p.click('#historyToggle');
    await p.until(`[...document.querySelectorAll('#jobs .actions button')].some(b=>b.textContent==='取消排隊')`, 'a waiting job is in the library');
    await p.until(`studio.current()===data.jobs.find(j=>asked(j)==='second harbour')?.id`, 'the canvas follows the next one');
    assert.equal(await p.run(shown('#history')), true, 'the library stays open meanwhile');
    await tidy('library with a waiting job');
    await p.click('#historyClose');
    await control({steps_delay: .01});
    await p.until(finished(2), 'the rest is drawn');
    await p.until(`${text('#isleMore')}===''`);
    // The later picture is not on the canvas. The island offers it.
    await p.until(`${isle.says}==='畫好了'&&${shown('#isleSay')}`, 'the island says that it is done'); await isle.open(); assert.match(await p.run(text('#isleAsked')), /third harbour/);
    await p.click('#isleFoot [data-act=show]');
    await p.until(`${text('#saidWords')}==='third harbour'`, 'the later picture is on the canvas');
    // The same settings again, as often as wanted.
    await control({steps_delay: .2});
    await p.click('#canvasAgain');
    await p.until(`!!data.active&&!sending`, 'one more'); // The answer to the click puts the new job on the canvas.
    await p.run(`studio.show(data.jobs.find(j=>j.result))`);
    const still = await p.run(room);
    await p.click('#canvasAgain');
    await p.until(`data.line?.length===1`, 'and another one waits');
    await p.until(`${text('#isleMore')}==='+1'`); assert.equal(await p.run(room), still, 'the queue leaves the picture alone');
    await p.run(`studio.show(data.jobs.filter(j=>j.result)[1])`);
    await control({steps_delay: .01});
    await p.until(finished(4), 'both are drawn');
    await p.until(`${isle.says}==='畫好了'&&${shown('#islePill')}`, 'the page says so'); assert.equal(await p.run(room), still, 'the message leaves it alone');
    await tidy('news beside the picture');
    assert.equal(await p.run(`new Set(data.jobs.filter(j=>j.result).slice(0,3).map(j=>j.result.seed)).size`), 3, 'each has its own seed');
    // Words come back by key and by a click.
    await p.run(`document.querySelector('#prompt').focus()`);
    await p.key('ArrowUp', 38);
    assert.equal(await p.run(box), 'third harbour', 'arrow up brings the last words back');
    await p.type('#prompt', 'something else');
    await p.key('ArrowUp', 38);
    assert.equal(await p.run(box), 'something else', 'words in the box stay');
    await p.run('hideNotice()'); await p.click('#backToLook'); await p.click('#aboutWords'); await p.click('#aboutUse');
    assert.equal(await p.run(box), await p.run(text('#aboutWords')), 'a click on the words does the same');
    // From picture to picture without a look for the button. The words were for a new one, so the switch turns them.
    await p.click('#modeEdit');
    await p.until(`!!slots[0]&&${shown('#modePicture')}`, 'the picture is the base');
    assert.equal(await p.run(shown('#canvasEdit')), false);
    await make('make it blue');
    assert.equal(await p.run(`previous.id===data.jobs[0].id&&document.querySelector('#barPicture').getAttribute('src')===(data.jobs[0].result.thumb_url||data.jobs[0].result.url)&&!${shown('#baseUse')}`), true, 'the bar changes the newest picture now');
    await tidy('go on');
    await make('make it green');
    await p.click('#newPicture');
    assert.deepEqual(await p.run(`[slots[0],${shown('#modePicture')},studio.home()]`), [null, false, true], 'the next words draw a new picture, and they have a page of their own');
    await tidy('new picture'); await p.click('#homeRow>.sq');
    assert.equal(await p.run(shown('#canvasPhoto')), true, 'the picture is still there');
  },
};
