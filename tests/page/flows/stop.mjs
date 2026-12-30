import assert from 'node:assert/strict';
import {control, shown, text, p, isle, tidy, send, make} from '../kit.mjs';

export default {
  async stop() {
    await control({steps_delay: .8});
    await send('a quiet harbour at dawn');
    await p.until(shown('#emergencyStop'));
    await p.until(`/\\d/.test(${text('#isleStep')})`);
    await p.click('#emergencyStop');
    await p.until(`!data.active&&data.jobs[0].status==='failed'`, 'the job stops');
    await p.until('studio.home()', 'where its words are'); await tidy('stopped'); await p.run('studio.show(data.jobs[0])'); assert.match(await p.run(text('#canvasStatus')), /停止|沒有成品/); await tidy('the one that was stopped'); await p.click('#newPicture');
    assert.equal(await p.run(`document.querySelector('#prompt').value`), 'a quiet harbour at dawn', 'the words are back in the box');
    await p.until(`${isle.says}==='停了'&&/已放回輸入框/.test(${isle.told})`, 'the page says so');
    // The list can be faster than the answer to the stop, and still name the ended job as the running one.
    await p.run(`(()=>{const real=window.fetch,late=()=>new Promise(ok=>{const t=setInterval(()=>{if(window.told&&!data.active){clearInterval(t);ok();}},20)});window.fetch=async(...a)=>{const r=await real(...a);if(a[0]==='/api/stop'){await late();return r}if(a[0]!=='/api/jobs'||a[1]?.method||!r.ok||window.told)return r;const b=await r.clone().json();if(b.jobs[0]?.status!=='failed'||b.jobs.length<2)return r;window.told=true;b.active=b.jobs[0].id;return new Response(JSON.stringify(b))}})()`);
    await p.until(isle.rest, 'and it is quiet again');
    await send('');
    await p.until(shown('#emergencyStop'));
    assert.equal(await p.run(`document.querySelector('#prompt').value`), '', 'the box is free again');
    await p.click('#emergencyStop');
    await p.until(`window.told&&!data.active&&data.jobs.length===2&&data.jobs[0].status==='failed'`, 'the late job stops');
    await p.until(`document.querySelector('#prompt').value==='a quiet harbour at dawn'`, 'the words are back late');
    await p.until(`/已放回輸入框/.test(${isle.told})`, 'the page says so late');
    // Something new in the box stays there.
    await send('');
    await p.until(shown('#emergencyStop'));
    await p.type('#prompt', 'a new idea');
    await p.click('#emergencyStop');
    await p.until(`!data.active&&data.jobs.length===3&&data.jobs[0].status==='failed'`, 'the third job stops');
    assert.equal(await p.run(`document.querySelector('#prompt').value`), 'a new idea');
    await control({steps_delay: .01, mode: 'oom'});
    await send('a quiet harbour at dawn');
    await p.until(`!data.active&&data.jobs.length===4&&data.jobs[0].status==='failed'`, 'the job fails');
    await p.until(`/顯存/.test(${text('#canvasStatus')})`, 'the reason is on the canvas');
    await tidy('failed');
    assert.equal(await p.run(shown('#notice')), false, 'one failure, one message'); await p.until(`${isle.says}==='沒畫成'`);
    assert.deepEqual(await p.run(`[studio.box('new').text,document.querySelector('#newPicture').classList.contains('waits')]`), ['a quiet harbour at dawn', true], 'the words are back after a failure too, and the way home says that they wait there');
    await p.until(`/提示詞已放回輸入框/.test(${text('#toastText')})`, 'the page says so');
    await control({mode: 'ok'});
    await p.click('#canvasRetry');
    await p.until(`document.querySelector('#prompt').value==='a quiet harbour at dawn'`, 'the canvas gives the settings back');
    await p.type('#prompt', 'something else');
    await p.click('#historyToggle');
    await p.run(`document.querySelector('#jobs .job').scrollIntoView()`);
    await p.click('#jobs .job .actions button');
    await p.until(`document.querySelector('#prompt').value==='a quiet harbour at dawn'`, 'the settings come back');
    await tidy('restored');
    await make('');
    // A failure gives back only what is still missing. These jobs draw for a second and then leave a broken file.
    const box = `document.querySelector('#prompt').value`, chosen = `[${box},art.key,document.querySelector('#candidateCount').value]`, look = await p.run(`'s:'+looks[0].id`);
    const wear = key => p.run(`setArt({key:'${key}',values:{}})`), fails = async meanwhile => {
      await p.until(`data.active&&${box}===''`, 'it is on its way'); const id = await p.run('data.active'); await meanwhile();
      await p.until(`!data.active&&data.jobs[0].status==='failed'&&data.jobs.some(j=>j.id==='${id}'&&j.status==='failed')`, 'it fails'); if (!await p.run('studio.home()')) await p.click('#newPicture'); // where its words are
    };
    await control({mode: 'cut', steps_delay: .05});
    await send('a stone bridge'); await fails(() => p.type('#prompt', 'typed meanwhile'));
    assert.equal(await p.run(box), 'typed meanwhile', 'new words stay');
    await wear(look); await send('a stone bridge'); await fails(() => wear(''));
    assert.deepEqual(await p.run(chosen), ['a stone bridge', '', '1'], 'a style that was changed meanwhile stays');
    await wear(look); await p.pick('#candidateCount', '3'); await p.run('quantity.oninput()'); await send(''); await fails(async () => { });
    assert.deepEqual(await p.run(chosen), ['a stone bridge', look, '3'], 'untouched, all of it comes back');
    assert.deepEqual(await p.run(`[data.last_batch.failed,data.jobs.filter(j=>j.batch===data.last_batch.id).length]`), [3, 3], 'every one of them was tried');
    await tidy('a batch that failed');
  },
};
