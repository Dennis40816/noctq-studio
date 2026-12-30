// {"settings": {"helper_clip": "other_uncensored.safetensors", "vision_model": "hf.co/owner/Qwen3.6-35B-A3B-Uncensored-More:Q4_K_M", "training_model": "mine-qwen4:32k", "vision_models": {"mine-qwen4:32k": "去審查 Qwen4", "other/Qwen3.6-35B-Uncensored:Q8": ""}, "basalt_models": {"models/Qwen4-35B-A3B-Uncensored-STQ-3.000bpw-16GB.basalt": ""}}}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {folder, shown, text, p, tidy, weights} from '../kit.mjs';

export default {
  // Each description is made of several drafts, and nothing is left to press. The answers during the writing are made up here, the files are those that a run leaves behind.
  async several() {
    const look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `several-${name}.png`)); } };
    const note = text('#trainNote'), field = `document.querySelector('#trainDrafts')`, change = value => p.run(`(()=>{const e=${field};e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change'));})()`);
    // The same on two phones: everything that is new here can be read, reached with a finger and seen in full. press: what a finger has to hit. read: words. Its picture is taken on the first one.
    const phone = async (name, part, press, read, first = async () => {}, last = async () => {}) => {
      await p.touch(true);
      for (const [w, h] of [[390, 844], [360, 740]]) {
        await p.size(w, h); if (part) await p.click(`#trainParts [value=${part}]`); await first();
        const bad = await p.run(`(()=>{const out=[];if(document.documentElement.scrollWidth>innerWidth)out.push('the page scrolls sideways');
          for(const [css,press] of ${JSON.stringify([...press.map(x => [x, 1]), ...read.map(x => [x, 0])])}){
            const there=[...document.querySelectorAll(css)].filter(e=>e.checkVisibility());if(!there.length)out.push(css+' is not there');
            for(const e of there){
              e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,size=parseFloat(getComputedStyle(e).fontSize),foot=document.querySelector('dialog[open] .train-foot')?.getBoundingClientRect().top??innerHeight;
              if(r.left<0||r.right>innerWidth||r.top<0)out.push(css+' is cut off');if(r.height<foot&&r.bottom>foot&&!e.closest('#picDialog,.train-foot'))out.push(css+' is behind the bar');
              if(!e.matches('.tip')&&size<(e.matches('input:not([type=checkbox]),textarea')?16:14))out.push(css+' has letters of '+size);
              if(press)for(const [dx,dy] of [[0,0],[0,-19],[0,19],[-19,0],[19,0]])if(!e.disabled&&!document.elementFromPoint(x+dx,y+dy)?.closest(css)){out.push(css+' is missed by a finger at '+[dx,dy]+' of '+[r.width,r.height]);break;}
            }}
          return out;})()`);
        assert.deepEqual(bad, [], `${name} at ${w}`); await tidy(`${name} at ${w}`); if (press.length || read.length) await p.run(`document.querySelector(${JSON.stringify(press[0] ?? read[0])}).scrollIntoView({block:'center'})`); if (w === 390) await look(name + '-phone'); await last();
      }
      await p.touch(false); await p.size(1366, 768);
    };
    const tipped = async (css, words) => { await p.run(`document.querySelector('${css}').scrollIntoView({block:'center'})`); await p.click(css); await p.until(`${text('#tipBubble')}.includes(${JSON.stringify(words)})`, 'a tap tells: ' + words); const at = await p.run(`(r=>[r.left>=0,r.right<=innerWidth,r.top>=0,r.bottom<=innerHeight,parseFloat(getComputedStyle(document.querySelector('#tipBubble')).fontSize)>=14])(document.querySelector('#tipBubble').getBoundingClientRect())`); assert.deepEqual(at, [true, true, true, true, true], words); };
    const untip = () => p.key('Escape', 27), open = async () => { await p.click('#artMenu summary'); await p.click('#trainOpen'); }, again = async () => { await p.click('#trainClose'); await open(); };
    await open(); await p.until(shown('#trainName')); await p.type('#trainName', '合成'); await p.click('text=建立'); await p.until(`${text('#trainGo')}==='加入圖片'`);
    // Several drafts are put right on the way, so the switch for that is not there. With one it is.
    assert.deepEqual(await p.run(`[${field}.value,${shown('#trainFix')},document.querySelector('#trainPointsRow').hidden,${shown('#trainDraftsNote')}]`), ['3', false, false, false]);
    await p.file('#trainFile', ['base.png', 'small.png', 'photo.png'].map(f => path.join(folder, f))); await p.until(`/把空白的描述一次寫完，再把每張的 3 份合成一份。/.test(${note})`, 'it says what one press will do');
    await tidy('several drafts'); await weights('several drafts'); await look('settings');
    await phone('settings', 'words', ['#trainDrafts', '#trainDraftsRow .tip'], ['#trainDraftsRow label']);
    await phone('settings-tip', 'words', [], [], () => tipped('#trainDraftsRow .tip', '每一份都留著'), untip);
    await change('1'); await p.until(`${shown('#trainFix')}&&/，再自動修正。/.test(${note})`, 'one draft is corrected as before');
    await change('12'); await p.until(`!${shown('#trainFix')}&&/每張的 12 份/.test(${note})`, 'as many as the person wants'); await change('3'); await p.until(`/每張的 3 份/.test(${note})`);
    await p.pick('#trainChecker', 'builtin'); await p.until(shown('#trainDraftsNote'), 'this model was not measured'); await tidy('a model that was not measured'); await phone('not-measured', 'words', ['#trainDrafts'], ['#trainDraftsNote']); await p.pick('#trainChecker', 'ollama:mine-qwen4:32k'); await p.until(`!${shown('#trainDraftsNote')}`);
    await p.run(`document.querySelector('#trainHarness').open=true`); await p.click('#trainPlain'); await p.until(`${field}.disabled&&!/合成/.test(${note})`, 'the plain answer is asked for once'); assert.match(await p.run(text('#trainDraftsNote')), /只寫一份/); await phone('plain', 'words', [], ['#trainDraftsNote']); await p.click('#trainPlain'); await p.until(`!${field}.disabled`);
    // The new questions can be read like the others, and one of them is always asked.
    const steps = `[...document.querySelectorAll('#trainAsked .train-step')].filter(s=>/矛盾|合成一份|補回/.test(s.querySelector('label').textContent))`;
    assert.deepEqual(await p.run(`${steps}.map(s=>s.querySelector('input').disabled)`), [false, true, false]); assert.ok(await p.run(`${steps}.every(s=>s.querySelector('pre').textContent.length>60)`));
    await p.run(`${steps}[1].querySelector('details').open=true;${steps}[1].scrollIntoView({block:'start'})`); await tidy('what it is told'); await look('told');
    await p.run(`${steps}.forEach(s=>s.classList.add('new-step'))`); await phone('told', 'words', ['.new-step label', '.new-step summary'], ['.new-step label', '.new-step small', '.new-step pre']); await p.run(`document.querySelector('#trainHarness').open=false`);
    // The page tells which draft is written, and when they become one.
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,...r)=>{
      if(decodeURIComponent(u).endsWith('/合成/run')){window.run=window.next;u=u.slice(0,-4);r=[];}
      const a=await real(u,...r);if(!window.run||!decodeURIComponent(u).endsWith('/api/training/合成')||!a.ok)return a;
      return Response.json({...await a.json(),run:{going:true,failed:false,stopping:false,curve:[],...window.run,elapsed:Date.now()/1000-window.run.began,...(window.run.since?{spent:Date.now()/1000-window.run.since}:{}),...(window.run.doing?{doing:window.run.doing.map(d=>({...d,spent:Date.now()/1000-d.since}))}:{})}});};})()`);
    const now = Date.now() / 1000, writing = {step: 'describe', whole: true, phase: null, done: 1, total: 3, left: null, after: 0, began: now - 200, file: 'small.png', since: now - 185, usual: null, text: '正在替 small.png 寫描述，第 2 / 3 份'};
    const go = run => p.run(`window.run=${JSON.stringify(run)}`), chip = text('.doing .train-doing'), clock = text('#trainClock');
    await p.run(`window.next=${JSON.stringify(writing)}`); await p.click('#trainGo');
    await p.until(`/^第 2 . 3 份 · 3 分/.test(document.querySelector('.doing .train-doing')?.textContent)&&/第 2 . 3 份，做完 1 . 3$/.test(${note})`, 'the second draft'); assert.doesNotMatch(await p.run(clock), /這張比較久/, 'three drafts take longer than one');
    await tidy('the second draft'); await look('writing'); await phone('writing', 'pics', [], ['.doing .train-doing>span', '#trainNote', '#trainClock'], async () => {
      assert.deepEqual(await p.run(`(()=>{const c=document.querySelector('.doing .train-doing').getBoundingClientRect(),s=document.querySelector('.doing .train-shot').getBoundingClientRect();return [[...document.querySelectorAll('.doing .train-menu summary,.doing>.icon')].filter(e=>{const r=e.getBoundingClientRect();return r.left<c.right&&r.right>c.left&&r.top<c.bottom&&r.bottom>c.top}).length,c.right<=s.right&&c.bottom<=s.bottom+1]})()`), [0, true], 'the step hides no button and stays on its picture');
    });
    await p.click('.doing .train-pair'); await p.until(`/^正在寫描述，第 2 . 3 份 · 3 分/.test(${text('#picBusy')})`, 'the large view says the same');
    await go({...writing, usual: 240, left: 500, text: '正在合成 small.png 的描述'}); await p.until(`/^正在合成 · 3 分/.test(${text('#picBusy')})`, 'and then they become one'); await tidy('they become one'); await look('merging-large'); await phone('merging-large', '', [], ['#picBusy']);
    await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open&&!document.querySelector('#picPhoto').hasAttribute('src')`); assert.match(await p.run(chip), /^合成 · 3 分/);
    // A fast engine has several of them in work at the same time, and every card tells of its own.
    const both = `[...document.querySelectorAll('.train-card.doing')].map(c=>c.querySelector('.train-pair img').alt+' '+c.querySelector('.train-doing').textContent).sort().join(' + ')`;
    await go({...writing, usual: 240, left: 500, text: '正在同時處理 2 張圖', doing: [{file: 'small.png', text: '正在合成 small.png 的描述', since: now - 185, usual: 240}, {file: 'photo.png', text: '正在替 photo.png 寫描述，第 1 / 3 份', since: now - 65, usual: 240}]});
    await p.until(`/^photo.png 第 1 . 3 份 · 1 分.* \\+ small.png 合成 · 3 分/.test(${both})`, 'both are marked');
    assert.match(await p.run(note), /正在同時處理 2 張圖，做完 1 . 3$/); assert.match(await p.run(clock), /^最久的一張 3 分.*全部還要約 \d+ 分/); await tidy('two at once'); await look('two-at-once'); await phone('two-at-once', 'pics', [], ['.doing .train-doing>span', '#trainNote', '#trainClock']);
    await p.run(`[...document.querySelectorAll('.train-card.doing')].find(c=>c.querySelector('.train-pair img').alt==='photo.png').querySelector('.train-pair').click()`);
    await p.until(`/^正在寫描述，第 1 . 3 份 · 1 分/.test(${text('#picBusy')})&&document.querySelector('#picDeeds').hidden`, 'the large view tells of the picture that it shows'); assert.equal(await p.run(`document.querySelectorAll('.pic-thumb[data-state=doing]').length`), 2);
    await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open&&!document.querySelector('#picPhoto').hasAttribute('src')`);
    // The end of it. One became one, one waits for that, and one was corrected instead. An old doubt about the last one is no reason to hide the others.
    const home = path.join(folder, 'main', 'data', 'style-training', '合成'), put = (name, what) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof what === 'string' ? what : JSON.stringify(what)); };
    const drafts = ['一位少年，坐著，黑色短髮。', '一位少年，坐在窗邊，短髮。', '少年，黑髮，手拿杯子。'], one = '一位少年，坐在窗邊，黑色短髮，手拿杯子。', flat = words => words.replace('。', '');
    put('base.txt', one); put('small.txt', drafts[0]); put('photo.txt', drafts[1]); put('舊版描述/base.png.json', {words: drafts}); put('初稿/small.png.json', {for: 'x', seen: null, words: drafts});
    put('合成.json', {'base.png': {words: one, of: 3, whole: true}, 'photo.png': {words: drafts[1], of: 3, whole: false}});
    put('檢查.json', {'base.png': {words: flat(one), wrong: []}, 'small.png': {words: '', wrong: [], written: drafts[0]}, 'photo.png': {words: flat(drafts[1]), wrong: [['短髮', '長髮']]}});
    const said = file => `[...document.querySelectorAll('.train-card')].find(c=>c.querySelector('img').alt==='${file}').querySelector('.train-desk .row').innerText.replace(/\\s+/g,' ').trim()`;
    await go({...writing, going: false, step: 'describe', text: '描述寫好了。每張都由幾份初稿合成一份，也對照過圖片。想看初稿，按描述下面的 ‹。'});
    await p.until(`/ 由 3 份合成$/.test(${said('base.png')})`, 'the card says where its words come from');
    assert.deepEqual([await p.run(said('base.png')), await p.run(said('small.png')), await p.run(said('photo.png'))], ['‹ 4/4 › 由 3 份合成', '等著合成 3 份', '沒有合成，改用第 1 份']);
    assert.deepEqual(await p.run(`[document.querySelector('#trainGrid').classList.contains('doubted'),[...document.querySelectorAll('.train-card')].filter(c=>c.checkVisibility()).length,[...document.querySelectorAll('.train-fixes')].some(x=>x.checkVisibility())]`), [false, 3, false], 'every picture is still there, and no list of changes');
    await tidy('one out of three'); await weights('one out of three'); await look('done');
    const row = '.train-card .train-desk>.row'; await phone('done', 'pics', [row + ' .train-turn button', row + ' .tip'], [row + ' .train-turn small', row + '>.quiet:not(:empty)']);
    await phone('not-merged-tip', 'pics', [], [], () => tipped(row + ' .tip:not([hidden])', '留下第 1 份初稿'), untip);
    // Every draft is one step back, and the last step forward is the one that is trained.
    await p.click('.train-card .train-turn button'); await p.until(`document.querySelector('.train-card textarea').value===${JSON.stringify(drafts[2])}&&!/合成/.test(${said('base.png')})`, 'the last draft'); await sleep(300); await phone('draft', 'pics', [row + ' .train-turn button'], [row + ' .train-turn small', '.train-card textarea']);
    await p.click('.train-card .train-turn button:last-child'); await p.until(`document.querySelector('.train-card textarea').value===${JSON.stringify(one)}&&/合成$/.test(${said('base.png')})`, 'and the one again');
    await p.click('.train-pair'); await p.until(`${text('#picMark')}==='由 3 份合成'`, 'the large view says it too'); await tidy('one out of three, large'); await look('done-large');
    await phone('done-large', '', ['#picTurn .train-turn button'], ['#picMark', '#picTurn small', '#picDialog textarea']); await p.key('Escape', 27); await p.until(`!document.querySelector('#picDialog').open`);
    // What is said about one picture stays with it. It is kept without a button, its card tells of it, and the page tells when the picture seems to show something else.
    const hint = '她叫小夜，手上是長笛，目光看向右邊，畫面左側的手按在笛孔上，右側的手托著笛子的尾端', closed = `!document.querySelector('#picDialog').open`, firstCard = `document.querySelector('.train-card').innerText`;
    await p.click('.train-pair'); await p.until(`${text('#picWrite')}==='重寫描述'`); await p.click('#picHint'); await p.type('#picHint', hint); await p.until(`${text('#picWrite')}==='照提示重寫'`); await tidy('something to say about a picture');
    await p.key('Escape', 27); await p.until(closed); await p.until(`/有提示/.test(${said('base.png')})`, 'its card tells of it'); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, '每張的提示.json'), 'utf8')), {'base.png': hint}, 'nobody had to press anything');
    put('修正.json', {'base.png': {from: one, to: one, changes: [], hint, odd: ['手上是長笛'], asked: false}}); await p.until(`/提示和圖不同/.test(${firstCard})`, 'the picture seems to show something else', 12000); await look('hint-card'); await phone('hint-card', 'pics', [], [row + ' .train-small', row + '>.quiet:not(:empty)']);
    await p.click('.train-pair'); await p.until(`${text('#picWrite')}==='重寫描述'&&/^你說「手上是長笛」，模型看到的不一樣。/.test(${text('#picSaid')})`, 'the words follow it, and the person learns why to look'); assert.equal(await p.run(`document.querySelector('#picHint').value`), hint);
    await tidy('the picture seems to show something else'); await look('hint'); await phone('hint', '', ['#picWrite', '#picHint'], ['.pic-hint>span', '.pic-hint small', '#picHint', '#picSaid']);
    assert.ok(await p.run(`(e=>e.scrollHeight<=e.clientHeight+2)(document.querySelector('#picHint'))`), 'all of it can be read'); await p.click('#picHint'); await p.type('#picHint', ''); await p.key('Escape', 27); await p.until(closed); await p.until(`!/有提示/.test(${firstCard})`, 'and it can be taken away');
    // With all of them done there is nothing to look through first.
    fs.rmSync(path.join(home, '初稿'), {recursive: true}); put('small.txt', one); put('photo.txt', one); const whole = {words: one, of: 3, whole: true}, right = {words: flat(one), wrong: []};
    put('合成.json', {'base.png': whole, 'small.png': whole, 'photo.png': {...whole, whole: false}}); put('檢查.json', {'base.png': right, 'small.png': right, 'photo.png': right});
    await p.run(`window.run=null`); await again(); await p.until(`/圈出每張圖的主體/.test(${note})&&document.querySelectorAll('.train-card').length===3`, 'the window is there again'); await p.click('#trainCut'); await p.until(`/^描述合成好了，可以直接訓練。/.test(${note})`, 'it can be trained as it is'); await tidy('all of them are one'); await look('ready'); await phone('ready', 'pics', ['#trainGo'], ['#trainNote']);
    await p.run(`[...document.querySelectorAll('.train-pair')].find(b=>b.querySelector('img').alt==='photo.png').click()`); await p.until(`${text('#picMark')}==='沒有合成，改用第 1 份'&&${shown('#picWhy')}`, 'the large view tells why too');
    await phone('not-merged-large', '', ['#picWhy'], ['#picMark']); await phone('not-merged-large-tip', '', [], [], () => tipped('#picWhy', '留下第 1 份初稿'), untip);
  },
};
