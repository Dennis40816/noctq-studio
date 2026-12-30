// {"settings": {"ollama": true, "basalt": true}}
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from '../driver.mjs';
import {ollama, HOME, control, shown, text, p, person, group, tidy, make, browser} from '../kit.mjs';

export default {
  // How much each model thinks: chosen for the helper, for the conversation and for a training, at each place, and kept.
  async effort() {
    const model = values => control(values, ollama).then(r => r.json()), look = async name => { if (process.env.NOCTQ_PAGE_SHOTS) { await sleep(250); await p.shot(path.join(process.env.NOCTQ_PAGE_SHOTS, `effort-${name}.png`)); } };
    const beside = (id, page = p) => page.run(`(e=>[...e.children].filter(x=>x.checkVisibility()).map(x=>x.localName==='select'?x.value:x.textContent).join())(document.querySelector('#${id}').parentElement)`), value = id => `document.querySelector('#${id}').value`;
    const NONE = '這個模型沒有思考強度', ASK = '查思考強度', fast = 'basalt:Fast-35B-Uncensored', post = (at, body) => p.run(`fetch('/api/${at}',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.json())`), training = name => p.run(`fetch('/api/training/'+encodeURIComponent('${name}')).then(r=>r.json()).then(x=>x.settings)`);
    await model({levels: {'helper:test': {values: ['high', 'low', false], default: 'high'}}, thought: '先想一想'});
    await p.click('#settingsOpen'); await group('modelBox'); await p.until(shown('#modelFiles')); assert.equal(await p.run(value('talkModel')), fast, 'nobody chose, so the quicker engine answers'); await p.pick('#modelTalk', 'ollama'); assert.deepEqual([await beside('helperThink'), await beside('modelTalkThink'), await beside('modelWriterThink')], [NONE, 'off', 'off'], 'what is not possible is said, and without a choice no model thinks');
    // Only what the model has, in the words of the page. Without a choice nothing is sent, as before there was one.
    await p.pick('#helper', 'ollama'); assert.deepEqual(await p.run(`[...document.querySelectorAll('#helperThink option')].map(o=>o.text)`), ['不思考', '思考：低', '思考：高']); assert.deepEqual(await p.run(`[withHelper({}),localStorage['noctq.helperThink']??null]`), [{helper: 'ollama'}, null]);
    await p.pick('#helperThink', 'high'); assert.deepEqual(await p.run(`withHelper({})`), {helper: 'ollama', think: 'high'}); await p.pick('#helper', 'ollama:second:35b'); assert.equal(await beside('helperThink'), NONE); assert.deepEqual(await p.run(`withHelper({})`), {helper: 'ollama:second:35b'});
    await p.pick('#helper', 'ollama'); assert.equal(await beside('helperThink'), 'high', 'each model keeps its own'); assert.equal(await beside('modelTalkThink'), 'off', 'and so does each use');
    // An engine that is closed has not said it yet. It is asked with one press, and a failure is told beside it.
    await p.pick('#modelTalk', fast); assert.equal(await beside('modelTalkThink'), ASK); await tidy('nobody knows yet'); await look('unknown'); const ask = `document.querySelector('#modelTalkThink').parentElement.querySelector('button')`;
    await p.run(`(()=>{const real=window.fetch;window.fetch=async(u,o,...r)=>{if(u!=='/api/models'||o?.method!=='POST'||!/ask/.test(o.body))return real(u,o,...r);window.fetch=real;throw new TypeError('gone')};${ask}.click()})()`);
    await p.until(`/^查不到思考強度。連不上工作台/.test(${text('#modelNote')})&&${ask}.textContent==='${ASK}'&&!${ask}.disabled`, 'it says why'); await tidy('not found out');
    await p.run(`${ask}.focus()`); await p.key(' ', 32); await p.until(`${shown('#modelTalkThink')}&&document.activeElement.id==='modelTalkThink'`, 'the engine has started and said it', 30000); assert.deepEqual(await p.run(`[...document.querySelectorAll('#modelTalkThink option')].map(o=>o.value).join()+${text('#modelNote')}`), 'off,low,high,xhigh');
    await p.pick('#modelTalkThink', 'xhigh'); assert.deepEqual(await p.run(`[${value('talkModel')},${value('talkThink')}]`), [fast, 'xhigh'], 'the conversation has the same'); await p.pick('#modelTalk', 'ollama');
    // Trainings: one that is there, and what a new one begins with.
    await post('training/' + encodeURIComponent('水彩') + '/create', {}); await p.run(`models.open()`); await p.until(`document.querySelectorAll('#modelStyle option').length===2`); assert.deepEqual(await p.run(`[[...document.querySelectorAll('#modelStyle option')].map(o=>o.text),${value('modelStyle')}]`), [['新的訓練', '水彩'], '水彩'], 'the newest one is open');
    await p.pick('#modelCheckerThink', 'high'); await p.until(`fetch('/api/training/'+encodeURIComponent('水彩')).then(r=>r.json()).then(x=>x.settings['檢查思考']['helper:test']==='high')`, 'the training has it'); assert.equal(await beside('modelWriterThink'), 'off');
    await p.pick('#modelStyle', ''); assert.deepEqual([await beside('modelCheckerThink'), await p.run(text('#modelFresh'))], ['off', '之後新建的訓練會用這兩個。已經有的訓練不會變。']); await p.pick('#modelWriter', 'ollama:second:35b'); await p.until(`${value('modelChecker')}==='ollama:second:35b'`, 'one model does both until another one is chosen'); await p.pick('#modelChecker', 'ollama'); await p.until(`${shown('#modelCheckerThink')}`); await p.pick('#modelCheckerThink', 'low');
    await p.until(`fetch('/api/models').then(r=>r.json()).then(x=>x.fresh.checker_thinks['helper:test']==='low')`, 'it is kept'); await tidy('a new training'); await look('fresh');
    await post('training/' + encodeURIComponent('油畫') + '/create', {}); const [old, fresh] = [await training('水彩'), await training('油畫')], four = s => [s['描述模型'], s['檢查模型'], s['描述思考'], s['檢查思考']];
    assert.deepEqual([four(old), four(fresh)], [['ollama', 'ollama', {}, {'helper:test': 'high'}], ['ollama:second:35b', 'ollama', {}, {'helper:test': 'low'}]], 'only a new one begins with it');
    for (const width of [360, 390]) { await p.size(width, 844); await p.run(`document.querySelector('#modelBox').scrollTop=0`); await tidy('the choices at ' + width); } await look('phone'); await p.size(1366, 768); await p.run(`document.querySelector('#settingsDialog').close()`);
    // The conversation: the page says that the model thinks, and the server gets the level. What is chosen there is in the settings too.
    await p.click('#talkOpen'); assert.equal(await beside('talkThink'), 'off'); await p.pick('#talkThink', 'low'); assert.equal(await p.run(value('modelTalkThink')), 'low'); await model({answer: '好的', delay: .3, pace: .4});
    await p.type('#talkText', '在嗎'); await p.key('Enter', 13); await p.until(`document.querySelector('.turn:last-child .talk-wait strong').textContent==='正在思考'`, 'it says that it thinks'); await tidy('it thinks'); await look('talk'); await p.until(`${text('#talkSend')}==='送出'&&document.querySelector('.turn:last-child .answer').textContent==='好的'`, 'the answer without the thought');
    assert.equal((await model({pace: 0, delay: 0})).asked.think, 'low'); for (const width of [360, 390]) { await p.size(width, 844); await tidy('the conversation at ' + width); } await look('talk-phone');
    await p.pick('#talkModel', 'ollama:second:35b'); assert.equal(await beside('talkThink'), '', 'a phone has no room for what is not possible'); await tidy('a model without levels'); await p.size(1366, 768); await p.pick('#talkModel', fast); assert.equal(await beside('talkThink'), 'xhigh'); await p.click('#talkClose');
    // The words for a picture. A picture from before brings back what it was made with, and the choice for the next visit stays.
    await model({answer: 'A small wooden boat on a calm lake at dawn, thin fog above the water, soft light from the left, muted colours and fine grain.'}); await make('a small wooden boat'); assert.deepEqual(await p.run(`[data.jobs[0].options.helper,data.jobs[0].options.think]`), ['ollama', 'high']); assert.equal((await model({})).asked.think, 'high');
    await p.run(`document.querySelector('#helperThink').value='low';document.querySelector('#helperThink').dispatchEvent(new Event('change'))`); await p.run(`restore(data.jobs[0])`); await p.until(`helperThinks()==='high'&&!restoring`, 'as it was made'); assert.deepEqual(await p.run(`JSON.parse(localStorage['noctq.helperThink'])`), {'helper:test': 'low'});
    // Another tab follows at once, and a new visit finds everything. The page knows the levels before anybody asks the engines.
    const q = person(await browser.page(1366, 768)); await q.go(HOME); assert.deepEqual([await q.run(`[helper.value,helperThinks(),${value('talkModel')},${value('talkThink')},LEVELS]`)], [['ollama', 'low', fast, 'xhigh', {ollama: ['off', 'low', 'high'], 'ollama:second:35b': [], [fast]: ['off', 'low', 'high', 'xhigh']}]]);
    await q.run(`(()=>{for(const [id,v] of [['talkModel','ollama'],['talkThink','high'],['helperThink','high'],['helper','builtin']]){const s=document.querySelector('#'+id);s.value=v;s.dispatchEvent(new Event('change'));}})()`);
    await p.until(`${value('talkModel')}==='ollama'&&${value('modelTalk')}==='ollama'&&${value('talkThink')}==='high'&&${value('modelTalkThink')}==='high'&&helper.value==='builtin'&&helperLevels.of('ollama')==='high'`, 'the first tab has it too'); assert.deepEqual(q.problems, []);
    // The window of the training.
    await p.send('Page.bringToFront'); await p.click('#artMenu summary'); await p.click('#trainOpen'); await p.until(`document.querySelectorAll('#trainChoice option').length>2`); await p.pick('#trainChoice', '水彩'); await p.until(`document.querySelector('#trainName')&&${value('trainChecker')}==='ollama'&&${value('trainCheckerThink')}==='high'`, 'the same as in the settings');
    await p.type('#trainLook', '柔和的水彩'); await p.run(`document.querySelector('#trainModels').scrollIntoView({block:'center'})`).catch(() => {}); await look('training');
  },
};
