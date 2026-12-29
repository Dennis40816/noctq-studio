// What a picture, a button and a menu are called, as somebody with a phone and large letters sees it, and on a computer. And words to avoid that came with a sentence go with it.
import assert from 'node:assert/strict';
import path from 'node:path';
import {sleep} from './driver.mjs';

// The sentences that the program sends for a step without words. Only the pages that show what was sent may have them.
const PROGRAM = `(()=>{const re=/清晰細緻的畫面|去掉背景，只留下|把畫面自然延伸/,out=[];
  for(const e of document.querySelectorAll('body *')){
    if(e.closest('script,style,#readDialog,#infoExtra'))continue;const name=(e.id||e.className?.baseVal||e.className||e.tagName)+' in '+e.parentElement?.closest('[id]')?.id;
    for(const a of ['title','aria-label','placeholder','alt'])if(re.test(e.getAttribute(a)??''))out.push(a+' of '+name);
    if([...e.childNodes].some(n=>n.nodeType===3&&re.test(n.data)))out.push('text of '+name);if(typeof e.value==='string'&&re.test(e.value))out.push('value of '+name);
  }return [...new Set(out)];})()`;
// Names that are cut, or broken inside a word. What somebody typed himself may end anywhere, and so may the list behind 不要出現. The browser of this computer knows the Chinese words, and the one of a phone does not.
const CUT = `(()=>{const out=[],words=new Intl.Segmenter('zh-Hant',{granularity:'word'}),OWN=/資料夾|提示詞|畫風|精修|原圖|快捷鍵|沒畫成|底圖|圖庫|顯卡|整組|這張|種子|補寫|步數|成品|選取|垃圾桶|最後|那句|寫好|很像|之前/g,TYPED='#homeOn>b,#canvasEdit,.i-title,.prompt-preview,.i-asked',range=document.createRange(),seen=new Set();
  const front=document.elementFromPoint(innerWidth/2,innerHeight/2)?.closest('dialog[open]')??document;
  for(const b of front.querySelectorAll('button,summary,a,label,select,[role=button],h1,h2,h3,h4')){
    if(!b.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue;const name=(b.id?'#'+b.id:b.tagName+'.'+String(b.className).split(' ')[0]);
    if(b.tagName==='SELECT'){const o=b.selectedOptions[0];if(o?.dataset.short)out.push(name+' cuts '+o.textContent+' to '+o.dataset.short);continue;}
    const walk=document.createTreeWalker(b,NodeFilter.SHOW_TEXT);
    for(let t;(t=walk.nextNode());){
      const e=t.parentElement,text=t.data;if(seen.has(t)||!text.trim()||e.closest(TYPED)||!e.checkVisibility({visibilityProperty:true}))continue;seen.add(t);range.selectNodeContents(t);if(b.id==='avoidOpen'&&text.startsWith('不要出現：'))range.setEnd(t,5);const r=range.getBoundingClientRect();if(r.width<2)continue;
      let far='',gone=false;for(let n=e;n&&n!==document.body;n=n.parentElement){const s=getComputedStyle(n);if(s.overflowX==='visible'&&s.overflowY==='visible')continue;const q=n.getBoundingClientRect(),flows=/auto|scroll/.test(s.overflowY);if(q.width<2||r.top>=q.bottom-1||r.bottom<=q.top+1||r.left>=q.right-1||r.right<=q.left+1){gone=true;break;}
        if(r.right>q.right+1||r.left<q.left-1)far='at the side by '+(n.id||n.className||n.tagName);else if(!flows&&r.bottom>q.bottom+3)far='below by '+(n.id||n.className||n.tagName);if(flows)break;}
      if(gone)continue;if(far)out.push(name+' "'+text.trim().slice(0,24)+'" is cut '+far);
      const top=i=>{range.setStart(t,i);range.setEnd(t,i+1);const all=range.getClientRects();return all.length?Math.round(all[all.length-1].top):null;};
      for(const [at,word] of [...[...words.segment(text)].filter(w=>w.isWordLike).map(w=>[w.index,w.segment]),...[...text.matchAll(OWN)].map(m=>[m.index,m[0]])])if(new Set([...word].map((c,i)=>top(at+i)).filter(y=>y!==null)).size>1)out.push(name+' "'+text.trim().slice(0,24)+'" is broken inside '+word);
    }
  }return [...new Set(out)];})()`;
// The signs of one row stand in one line, also when a name needs two lines.
const ROWS = `(()=>{const rows={};for(const b of [...document.querySelectorAll('.way,.context-menu .menu-row:not(.only-tells)')].filter(b=>b.checkVisibility()&&b.querySelector('svg'))){(rows[Math.round(b.getBoundingClientRect().top)]??=new Set()).add(Math.round(b.querySelector('svg').getBoundingClientRect().top));}return Object.values(rows).filter(r=>r.size>1).map(r=>'the signs of a row stand at '+[...r].join(' and '));})()`;
// On a card of the library the name of a step is in one piece, the time is whole, and nothing is said twice.
const CARDS = `[...document.querySelectorAll('#jobs>.job')].filter(c=>c.checkVisibility()).flatMap(c=>{const step=c.querySelector('.prompt-preview>span'),time=c.querySelector('time'),kind=c.querySelector('.kind'),said=c.querySelector('.prompt-preview').textContent;
  return [step&&step.getClientRects().length>1&&'the name '+step.textContent+' is in two pieces',time.scrollWidth>time.clientWidth+1&&'the time of '+said+' is cut',kind.checkVisibility()&&kind.textContent===said&&said+' is said twice'].filter(Boolean);})`;
const MENU = `document.querySelector('.context-menu')?.checkVisibility()`;

// Everything that is wrong is told at the end, so that one mistake does not hide the next.
function notes(p, flow) {
  const wrong = [], shots = process.env.NOCTQ_PAGE_SHOTS, look = async name => { if (shots) { await sleep(200); await p.shot(path.join(shots, `${flow}-${name.replaceAll(' ', '-')}.png`)); } };
  return {look, see: async (where, ...what) => { for (const one of what) for (const x of await p.run(one)) { wrong.push(where + ': ' + x); console.error(flow + ': ' + wrong.at(-1)); } await look(where); }, end: () => assert.deepEqual(wrong, [])};
}

// The pictures of the stations are there before it begins: from six on there is a wall.
export async function called({p, control, ollama, shown, text, isle, make, HOME}) {
  const {see, look, end} = notes(p, 'called'), done = `!data.active&&!data.line?.length&&!isBusy()&&data.jobs[0].status==='done'`, large = async words => { await p.run(`document.documentElement.style.setProperty('text-size-adjust','${words}')`); await sleep(250); };
  const step = async body => { const n = await p.run('data.jobs.length'); await p.run(`sendNow(${body})`); await p.until(`data.jobs.length>${n}&&${done}`, 'the step is done'); return p.run('data.jobs[0].id'); };
  const job = id => `data.jobs.find(j=>j.id==='${id}')`, open = async id => { await p.run(`openImagePreview(${job(id)})`); await p.until('imagePreview.open&&!imagePreviewPhoto.hidden', 'the large picture'); await sleep(200); }, away = async () => { for (let n = 0; n < 5 && await p.run(`!!document.querySelector('dialog[open],.context-menu')`); n++) { await p.key('Escape', 27); await sleep(200); } };
  const home = async () => { await away(); await p.run(`studio.goFor('new')`); await p.until('studio.home()'); await sleep(200); }, wall = async () => { await away(); await p.run('studio.toWall()'); await p.until('studio.onWall()'); await sleep(300); }, press = async at => { await p.run(`document.querySelector('${at}').click()`); await sleep(350); };

  // ---- a picture is called by the words of its owner, or by its step
  await control({steps_delay: .01}); await p.phone(412, 836); await p.go(HOME); await make('湖邊的木屋');
  const base = await p.run('data.jobs[0].id'), fine = await step(`{previous:'${base}',refine:true,prompt:''}`), alone = await step(`{previous:'${fine}',backdrop:'none'}`), wide = await step(`{previous:'${base}',extend:'1:1'}`), names = ['延伸到 1:1', '去背', '放大精修', '湖邊的木屋'];
  assert.deepEqual(await p.run('data.jobs.slice(0,4).map(saysOf)'), names);
  await home(); assert.deepEqual(await p.run(`[...document.querySelectorAll('#homeRow .sq[data-job]')].slice(0,1).map(e=>[e.title,e.ariaLabel].join().includes('延伸到 1:1'))`), [true], 'its tile on home'); await see('home', PROGRAM);
  await p.run('prompt.focus()'); await p.key('ArrowUp', 38); await p.until(`prompt.value==='湖邊的木屋'`, 'the last words that he wrote himself'); await p.run(`promptClear.click();prompt.blur()`);
  await wall(); await see('wall', PROGRAM);
  await isle.open(); await isle.list(); await p.until(`document.querySelectorAll('#isleTasks .i-task').length>=4`); assert.deepEqual(await p.run(`[...document.querySelectorAll('#isleTasks .i-title')].slice(0,4).map(e=>e.textContent)`), names, 'the last tasks'); await see('last tasks', PROGRAM);
  await p.run(`[...document.querySelectorAll('#isleTasks .i-task')].find(b=>b.querySelector('.i-title').textContent==='放大精修').click()`); await p.until(`document.querySelector('#isle').hasAttribute('data-past')`); await see('one task', PROGRAM); await p.key('Escape', 27); await p.until(`!document.querySelector('#isle').hasAttribute('data-past')`, 'back in the list'); await isle.shut();
  for (const [id, name] of [[fine, 'refined'], [alone, 'alone'], [wide, 'wider']]) { await p.run(`studio.show(${job(id)})`); await sleep(250); await see(name, PROGRAM); await open(id); await p.click('#previewDots'); await p.until(MENU); await see(name + ' large', PROGRAM); await away(); }
  await open(fine); await p.click('#previewNth'); await p.until(`!!document.querySelector('.batch-dialog[open]')`); await see('group', PROGRAM); await away();
  await p.run('studio.library(true)'); await p.until(shown('#history')); await sleep(300); await see('library', PROGRAM); await p.type('#search', '畫面'); await sleep(900); await see('found', PROGRAM); await p.type('#search', '放大精修'); await p.until(`[...document.querySelectorAll('#jobs .prompt-preview')].map(e=>e.textContent).join()==='放大精修'`, 'a step is found by its name'); await p.type('#search', ' '); await p.run(`search.value='';search.dispatchEvent(new Event('input',{bubbles:true}))`); await sleep(400);
  // While it waits, when it is taken out of the line, and while it is drawn.
  await p.run('studio.library(false)'); await control({steps_delay: 3}); await p.run(`sendNow({previous:'${base}',refine:true,prompt:''})`); await p.until('!!data.active'); await p.run(`sendNow({previous:'${fine}',backdrop:'none'})`); await p.until('data.line?.length===1'); await p.run(`sendNow({previous:'${base}',refine:true,prompt:''})`); await p.until('data.line?.length===2');
  await p.run(`studio.show(data.jobs.find(j=>j.id===data.active))`); await sleep(300); await see('while it is drawn', PROGRAM); await p.run(`document.querySelector('#lineOpen').click()`); await p.until(`document.querySelector('#queueDialog').open`); assert.deepEqual(await p.run(`[...document.querySelectorAll('#queueList li b')].map(b=>b.textContent)`), ['放大精修', '去背', '放大精修'], 'the one that is drawn, and the line'); await see('line', PROGRAM); await away();
  await p.run('leaveLine([data.line[1].id])'); await p.until(`${text('#noticeAction')}==='再精修一次'&&${shown('#noticeAction')}`, 'it can be sent again'); await see('taken out of the line', PROGRAM); await p.click('#noticeAction'); await p.until('data.line?.length===2', 'it waits again'); assert.deepEqual(await p.run(`[prompt.value,studio.box().text]`), ['', ''], 'and nothing of it is put into a box');
  await control({steps_delay: .01}); await p.until(done, 'all are drawn', 60000); await see('drawn', PROGRAM);
  const last = await p.run('data.jobs[0].id'); await open(last); await p.click('#previewDrop'); await p.click('#previewOnly'); await p.until(`!${job(last)}`, 'it is in the trash'); await see('thrown away', PROGRAM); await away(); await p.run('studio.library(true)'); await p.until(shown('#history')); await p.click('#trash'); await p.until('showTrash'); await sleep(400); await see('trash', PROGRAM); await p.click('#trash'); await p.run('studio.library(false);hideToast()');
  // In the conversation, in a diagnosis, and beside a change of it that waits while another picture is shown.
  await p.run(`talk.bring(['${fine}'])`); await p.until(`document.querySelectorAll('#talkPictures .ref img').length===1`); await see('conversation', PROGRAM); await p.run(`document.querySelector('#talkPictures .ref-remove').click();document.querySelector('#talkClose').click()`); await sleep(250);
  await p.run(`noctqDiagnose.open(${job(fine)},null,null)`); await p.until(`document.querySelector('#diagnoseDialog').open`); await sleep(300); await see('diagnosis', PROGRAM); await away();
  await p.run(`studio.show(${job(fine)})`); await p.click('#canvasEdit'); await p.type('#prompt', '把燈打開'); await p.run(`prompt.blur();studio.make(false);studio.show(${job(base)})`); await sleep(300); await see('a change that waits', PROGRAM); await home(); await see('home with a change that waits', PROGRAM);
  await p.run(`document.querySelector('#homeOn').click()`); await p.until(`prompt.value==='把燈打開'`, 'the way back to it'); await p.click('#promptClear'); await home();

  // ---- no name is cut or broken inside a word: the smallest phone that is usual, with letters at 130 %
  await p.phone(360, 740); await p.run(`localStorage.setItem('noctq.shelf','fold')`); await p.go(HOME); await large('130%'); await home();
  const sign = await p.run(`(e=>[e.title||e.ariaLabel,Math.round(e.getBoundingClientRect().width),Math.round(e.getBoundingClientRect().height),[...e.querySelectorAll('span')].some(s=>s.getBoundingClientRect().top<e.getBoundingClientRect().bottom-2)])(document.querySelector('#homeOn'))`); assert.match(sign[0], /改/); assert.ok(sign[1] >= 44 && sign[2] >= 44, String(sign)); await see('small home', CUT);
  await press('#moreOpen'); await see('small round menu', CUT, ROWS); await away(); await p.run(`document.querySelector('#moreBox').hidden||document.querySelector('#moreOpen').click()`); await wall(); await see('small wall', CUT); await press('#moreOpen'); await see('small round menu of the wall', CUT, ROWS); await p.key('Escape', 27); await sleep(200);
  for (const [id, name] of [[base, 'drawn one'], [fine, 'refined one'], [alone, 'cut one']]) { await open(id); await see('small ' + name, CUT); await p.click('#previewDots'); await p.until(MENU); await see(`small menu of a ${name}`, CUT, ROWS); await away(); }
  await open(fine); await p.click('#previewNth'); await p.until(`!!document.querySelector('.batch-dialog[open]')`); await see('small group', CUT); await p.click('dialog[open] [title="對這組圖"]'); await p.until(MENU); await see('small menu of a group', CUT, ROWS); await away();
  // Words that are written, and what stands around them. The head tells the model whole, or not at all.
  await home(); await large('130%'); await p.type('#prompt', '月光下的湖，一艘小船'); await p.run('prompt.blur()'); await p.click('#writeFirst'); await p.until(`/^(?:先寫好了|補寫好了|寫好了)/.test(${text('#paperSays')})`, 'the words', 60000); await see('small paper', CUT);
  await p.run(`putWords(prompt.value,written,guestsFrom({came:['文字','浮水印','多餘的手指'],as:''}))`); await sleep(400); await see('small paper with words to avoid', CUT); await p.run(`document.querySelector('#avoidOpen').click()`); await p.until(shown('#negativeText')); await see('small field', CUT); assert.equal(await p.run(text('#avoidOpen')), '不要出現 · 3 個只用這次'); await p.run(`document.querySelector('#avoidOpen').click()`);
  await p.run(`putWords('一張海報，寫著「春天的音樂會，在河邊的公園」',null,NO_GUESTS)`); await sleep(400); assert.match(await p.run(text('#addsSays')), /^畫面上會寫/); await see('small letters', CUT); await p.click('#promptClear');
  // The conversation, with a name that has one letter more than the ones that are here.
  await press('#talkOpen'); await p.until(`!document.querySelector('#talk').hidden`); await p.run(`document.querySelector('#talkModel').append(new Option('Qwen4 · Basalt','x'))`); await sleep(400); assert.deepEqual(await p.run(`[...document.querySelector('#talkModel').options].filter(o=>/Basalt/.test(o.textContent)&&o.dataset.short).map(o=>o.textContent+' is '+o.dataset.short)`), [], 'the names of the models are whole'); await see('small talk', CUT); await press('#talkClose');
  await press('#settingsOpen'); await sleep(300); await see('small settings', CUT); await away(); await p.run('studio.library(true)'); await p.until(shown('#history')); await sleep(300); await see('small library', CUT, CARDS);
  const only = v => p.run(`(e=>{e.value='${v}';e.dispatchEvent(new Event('change',{bubbles:true}));})(document.querySelector('#filter'))`); await only('done'); await sleep(400); assert.ok((await p.run(`[...document.querySelectorAll('#jobs .prompt-preview')].map(e=>e.textContent)`)).includes('延伸到 1:1'), 'every picture for itself'); await see('small library one by one', CUT, CARDS); await only('all'); await p.run('studio.library(false)');

  // ---- a computer
  await p.run(`localStorage.removeItem('noctq.shelf')`); await p.touch(false); await p.size(1440, 900); await p.go(HOME); await p.click('#moreOpen'); await sleep(300); await see('round menu', CUT, ROWS);
  const ways = await p.run(`[...document.querySelectorAll('.way')].filter(b=>b.checkVisibility()).map(b=>{const r=b.getBoundingClientRect(),s=b.querySelector('svg')?.getBoundingClientRect(),w=b.querySelector('span')?.getBoundingClientRect();return {name:b.textContent.trim(),left:Math.round(r.left),wide:Math.round(r.width),sign:s&&Math.round(s.width),mid:s&&Math.abs(s.left+s.width/2-r.left-r.width/2)<2,below:!!s&&!!w&&w.top>=s.bottom-1};})`);
  assert.ok(ways.length > 10); assert.ok(ways.some(w => w.name === '快捷鍵')); assert.deepEqual(ways.filter(w => !w.name || w.sign !== ways[0].sign || w.wide !== ways[0].wide || !w.mid || !w.below || ways.slice(0, 4).every(x => x.left !== w.left)), [], 'every entry has a sign with its word below it, in the four columns'); await p.key('Escape', 27); await sleep(200);
  // The signs of home and the island beside them stand in one line, also while the conversation is open.
  const middle = q => p.run(`(r=>r.top+r.height/2)(document.querySelector('${q}').getBoundingClientRect())`);
  for (const [w, h] of [[1440, 900], [1024, 768]]) { await p.size(w, h); await p.run(`document.querySelector('#talk').hidden&&document.querySelector('#talkOpen').click()`); await p.until(`!document.querySelector('#talk').hidden`); await sleep(500); const [isleAt, signs] = [await middle('#islePill'), await middle('#homeWays')]; assert.ok(Math.abs(isleAt - signs) <= 1, `${w}x${h}: the island is at ${isleAt} and the signs at ${signs}`); await look('talk-' + w); }
  end();
}

// Words to avoid that came with a sentence of the conversation belong to it. They go when it is sent, cleared or replaced. What he typed into the list himself stays.
export async function once({p, control, ollama, shown, text, make, HOME}) {
  const {look} = notes(p, 'once'), model = values => control(values, ollama).then(r => r.json()), box = 'prompt.value', out = text('#avoidOpen'), said = text('#toastText'), field = `document.querySelector('#negativeText').value`, came = 'guestsNow().join()', calm = `!data.active&&!isBusy()&&data.jobs[0].status==='done'`;
  const last = part => `document.querySelector('.turn:last-child ${part}')`, sent = `[data.jobs[0].options.negative??null,data.jobs[0].options.negative_guests??null]`;
  const take = async (words, avoid, label = '用來畫新圖') => {
    await p.run(`hideToast();document.querySelector('#talk').hidden&&document.querySelector('#talkOpen').click()`); await p.until(`!document.querySelector('#talk').hidden`); await model({answer: '```\n' + words + (avoid ? '\n不要出現：' + avoid : '') + '\n```', pace: 0, delay: 0}); const n = await p.run(`document.querySelectorAll('.turn').length`);
    await p.type('#talkText', '寫一句：' + words); await p.click('#talkSend'); await p.until(`document.querySelectorAll('.turn').length===${n + 1}&&${text('#talkSend')}==='送出'&&!!${last('.code-go')}`, 'the proposal'); await sleep(150);
    await p.run(`${last('.code')}.scrollIntoView({block:'center'});[...${last('.code-go')}.querySelectorAll('button')].find(b=>b.textContent==='${label}').id='pressed'`); await p.click('#pressed'); await p.run(`document.querySelector('#pressed')?.removeAttribute('id')`); await p.until(`${box}===${JSON.stringify(words)}`, 'it is in the box');
  };
  const draw = async words => { const n = await p.run('data.jobs.length'); if (words) await p.type('#prompt', words); await p.click('#submit'); await p.until(`data.jobs.length>${n}&&${calm}`, 'the picture'); await p.run('hideToast()'); };
  const put = async (words, at) => { await p.run(`(e=>{e.focus();e.setSelectionRange(${at},${at});})(document.querySelector('#negativeText'))`); await p.send('Input.insertText', {text: words}); }, home = async () => { if (!await p.run('studio.home()')) await p.click('#newPicture'); await p.until('studio.home()'); };
  const marked = async run => { await p.run('prompt.focus();prompt.select()'); await run(); };

  await control({steps_delay: .01}); await p.phone(412, 836); await p.go(HOME); await p.until('negativePrompt.length>0'); const usual = await p.run('negativePrompt.trim()');
  // ---- his own words beside the ones that came, and what is sent
  await take('雨後的老街', '文字、浮水印、多餘的手指'); assert.deepEqual(await p.run(`[${out},${came},wantedNegative]`), ['不要出現：文字、浮水印、多餘的手指', '文字,浮水印,多餘的手指', null]); assert.equal(await p.run(said), '已放進輸入框，會畫新圖。不要出現：文字、浮水印、多餘的手指（只用這次）。還沒開始畫。'); await look('taken');
  await p.run('hideToast()'); await p.click('#avoidOpen'); await p.until(shown('#negativeText')); assert.deepEqual(await p.run(`[${field},${out},document.querySelector('#negativeHint').ariaLabel.split('\\n').at(-1)]`), [usual + '，文字，浮水印，多餘的手指', '不要出現 · 3 個只用這次', '「文字、浮水印、多餘的手指」只用這次，送出或清空後就會自己拿掉。']); await look('field');
  await put('，貓', '1e6'); await put('，狗', usual.length); assert.deepEqual(await p.run(`[${field},wantedNegative,${came}]`), [usual + '，狗，文字，浮水印，多餘的手指，貓', usual + '，狗，貓', '文字,浮水印,多餘的手指'], 'what he types between them and behind them is his own');
  await p.run(`(e=>{const at=e.value.indexOf('，浮水印');e.focus();e.setSelectionRange(at,at+4);})(document.querySelector('#negativeText'))`); await p.key('Backspace', 8); await p.until(`${came}==='文字,多餘的手指'`, 'one that he takes out stays out'); await p.run('negativeText.blur()'); await p.click('#avoidOpen');
  await draw(); assert.deepEqual(await p.run(sent), [usual + '，狗，文字，多餘的手指，貓', ['文字', '多餘的手指']], 'what was sent, and which of them came with it'); const first = await p.run('data.jobs[0].id');
  await home(); assert.deepEqual(await p.run(`[${box},${came},wantedNegative,${out}]`), ['', '', usual + '，狗，貓', '不要出現：狗、貓'], 'sent, so they are gone and his own are there'); await look('after');
  await draw('山谷裡的紅色列車'); assert.deepEqual(await p.run(sent), [usual + '，狗，貓', null], 'the next sentence has nothing of them');
  // ---- cleared, and back
  const both = [box, came, out].join(), state = `[${both}]`, taken = async (words, avoid) => { await home(); await take(words, avoid); await p.run('hideToast()'); return p.run(state); }, A = await taken('海邊的燈塔', '招牌、電線桿'); assert.deepEqual(A, ['海邊的燈塔', '招牌,電線桿', '不要出現：狗、貓、招牌、電線桿']);
  await p.click('#promptClear'); assert.deepEqual(await p.run(state), ['', '', '不要出現：狗、貓']); await p.click('#promptBack'); assert.deepEqual(await p.run(state), A, 'one press brings both back'); await p.click('#promptClear');
  await p.type('#prompt', '一座山'); assert.equal(await p.run(came), ''); await p.click('#promptClear');
  // ---- replaced by another proposal, and by hand. A letter more or less changes nothing.
  await taken('海邊的燈塔', '招牌、電線桿'); assert.deepEqual(await taken('山上的小屋', '人'), ['山上的小屋', '人', '不要出現：狗、貓、人'], 'another proposal'); assert.deepEqual(await taken('一片海', ''), ['一片海', '', '不要出現：狗、貓'], 'one that says nothing of it');
  const B = await taken('窗邊的紙船', '書本'); await p.run('prompt.focus();prompt.setSelectionRange(1e6,1e6)'); await p.send('Input.insertText', {text: '，傍晚'}); assert.deepEqual(await p.run(`[${came},${box}]`), ['書本', '窗邊的紙船，傍晚']);
  await p.send('Input.imeSetComposition', {text: 'ㄍㄨㄤ', selectionStart: 3, selectionEnd: 3}); await p.send('Input.insertText', {text: '的光'}); assert.deepEqual(await p.run(`[${came},${box}]`), ['書本', '窗邊的紙船，傍晚的光'], 'a word out of several letters');
  await marked(() => p.send('Input.insertText', {text: '一隻鶴站在湖中'})); assert.deepEqual(await p.run(`[${came},${box}]`), ['', '一隻鶴站在湖中'], 'other words in place of all of it'); await p.click('#promptBack'); assert.deepEqual(await p.run(`[${came},${box}]`), ['書本', '窗邊的紙船，傍晚的光'], 'and back');
  await marked(async () => { await p.send('Input.imeSetComposition', {text: 'ㄏ', selectionStart: 1, selectionEnd: 1}); await p.send('Input.imeSetComposition', {text: 'ㄏㄜ', selectionStart: 2, selectionEnd: 2}); await p.send('Input.insertText', {text: '鶴'}); }); assert.deepEqual(await p.run(`[${came},${box}]`), ['', '鶴'], 'the same with a word out of several letters'); await p.click('#promptBack'); assert.equal(await p.run(came), '書本');
  await marked(() => p.key('Backspace', 8)); assert.deepEqual(await p.run(`[${came},${box}]`), ['', ''], 'and when he takes all of it away'); await p.click('#promptBack'); assert.equal(await p.run(came), '書本'); await p.click('#promptClear');
  // ---- it is known after a reload, and to another device
  await taken('橋上的人', '車'); const C = await p.run(state); await sleep(400); await p.go(HOME); await p.until(`${box}==='橋上的人'`); assert.deepEqual(await p.run(state), C, 'after a reload'); await p.until(`fetch('/api/shared').then(r=>r.json()).then(s=>s.drafts.some(d=>d.body?.settings?.guests?.came?.join()==='車'))`, 'the workbench has it');
  await p.send('Page.navigate', {url: HOME + 'api/options'}); await p.until(`location.pathname==='/api/options'&&document.readyState==='complete'`); await p.run(`localStorage.clear();sessionStorage.clear()`); await p.go(HOME); await p.until(`${box}==='橋上的人'`, 'the draft of another device'); assert.deepEqual(await p.run(`[${came},wantedNegative]`), ['車', usual + '，狗，貓'], 'with the words that belong to it'); await look('other-device'); await draw(); await home(); assert.equal(await p.run(came), '');
  // ---- one more of a picture, and its settings again
  await p.run(`openImagePreview(data.jobs.find(j=>j.id==='${first}'))`); await p.until('imagePreview.open'); const n = await p.run('data.jobs.length'); await p.click('#previewRedo'); await p.until(`data.jobs.length>${n}&&${calm}`, 'one more'); assert.deepEqual(await p.run(`[data.jobs[0].options.negative,data.jobs[0].options.negative_guests,${came}]`), [usual + '，狗，文字，多餘的手指，貓', ['文字', '多餘的手指'], ''], '再畫一次 has them, and the box has none of them');
  for (let k = 0; k < 4 && await p.run(`!!document.querySelector('dialog[open]')`); k++) { await p.key('Escape', 27); await sleep(150); } await p.run(`restore(data.jobs.find(j=>j.id==='${first}'))`); await p.until(`${box}==='雨後的老街'`); assert.deepEqual(await p.run(`[${came},wantedNegative,negativeNow()]`), ['文字,多餘的手指', usual + '，狗，貓', usual + '，狗，文字，多餘的手指，貓'], '帶回設定 knows which of them came'); await look('settings-back');
  await draw(); assert.deepEqual(await p.run(sent), [usual + '，狗，文字，多餘的手指，貓', ['文字', '多餘的手指']]); await home(); assert.deepEqual(await p.run(state), ['', '', '不要出現：狗、貓'], 'and they go again');
  // ---- the change of a picture has a list of its own
  await p.run(`studio.show(data.jobs[0])`); await p.click('#canvasEdit'); await p.until('studio.making()&&!!slots[0]'); await p.click('#avoidOpen'); await p.type('#negativeText', '樹'); await p.run('negativeText.blur()'); await p.click('#avoidOpen'); await take('把燈打開', '杯子', '用來改畫面上的圖'); assert.deepEqual(await p.run(`[${out},wantedAvoid,${came}]`), ['不要出現：樹、杯子', '樹', '杯子']); await look('change');
  await draw(); assert.deepEqual(await p.run(sent), ['樹、杯子', ['杯子']]); await p.click('#canvasEdit'); await p.until('studio.making()'); assert.deepEqual(await p.run(`[${box},wantedAvoid,${came},wantedNegative]`), ['', '樹', '', usual + '，狗，貓']);
  p.problems.splice(0, p.problems.length, ...p.problems.filter(x => !/favicon/.test(x))); // The page that is not the workbench names no icon.
}
