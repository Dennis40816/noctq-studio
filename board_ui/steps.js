'use strict';
/* The steps of a task and the model of each one, in three sizes: the line in the settings of the next picture, the list of a running or a finished picture, and the table in the settings.
   The server reckons the plan and writes down what really happens, see app/noctq_steps.py. This file gives the steps their names and their signs, and draws them.
   For another part of the page: taskSteps.show(node, job) draws the list of a job into a node and keeps it moving. docs/DEVELOPMENT.md has the rest. */
const taskSteps=(()=>{
// BEGIN PURE
// key: [name, sign]. The only names and signs for a step on the whole page. The keys are those of the server.
const STEPS={
 wait:['等顯卡','clock'],load:['載入','swap'],read:['讀圖','eye'],pose:['看姿勢','figure'],write:['補寫','pen'],draw:['畫圖','picture'],edit:['改圖','picture'],end:['收尾','tray'],look:['核對','lens'],again:['重畫','loop'],
 hear:['讀問題','eye'],think:['思考','dots'],talk:['回答','bubble'],tell:['寫描述','pen'],test:['檢查','lens'],cut:['去背','cut'],train:['訓練','cap'],try:['試畫','picture'],
};
const STATES={done:'做完了',now:'進行中',next:'還沒開始',skip:'不用做',bad:'沒成功',halt:'停在這裡',none:'沒做到'};
const FAILED={load:'沒有載入成功',write:'沒有寫成',draw:'途中當掉，重畫一次',edit:'途中當掉，重畫一次'}; // A step that came to nothing, after which the job went on.
const alone=r=>!['image','builtin','pose',''].includes(r.id??''); // This model needs the card for itself, or comes to the others. So the line names it.
const FELT=5; // Seconds. When none of our own models has to leave for it, a shorter load is in the list, but the line has no mark for it: nobody would choose something else because of it. The load of a model that comes from outside always counts.
const OVER=['done','bad','halt'],COUNTED=['draw','edit','try','train'],times=r=>r.times??1,spent=r=>r.took??r.usual??0;
const counts=r=>!r.later&&!['skip','none'].includes(r.state),marked=r=>r.key==='load'&&(!!r.leaves||alone(r)||spent(r)/times(r)>=FELT),loaded=r=>r.key==='load'&&r.state!=='bad'&&counts(r),felt=r=>loaded(r)&&marked(r);
const sum=(rows,of)=>rows.reduce((all,r)=>all+of(r),0);
const span=s=>{const n=Math.max(1,Math.round(s));return n<60?n+' 秒':n<3600?Math.floor(n/60)+' 分'+(n%60?' '+n%60+' 秒':''):Math.floor(n/3600)+' 小時'+(Math.floor(n%3600/60)?' '+Math.floor(n%3600/60)+' 分':'');};
const brief=s=>s<59.5?Math.max(1,Math.round(s))+' 秒':span(s).replace(/ 分 (\d+) 秒$/,(_,x)=>':'+x.padStart(2,'0')).replace(/ 分$/,':00');
const about=s=>s<100?'約 '+Math.max(1,s<60?Math.round(s):Math.round(s/5)*5)+' 秒':s<570?'約 '+Math.round(s/30)/2+' 分':'約 '+span(Math.round(s/60)*60); // A plan never needs minutes and seconds.
// Seconds until the picture is there. null: a step has no usual time yet, and a guess would be wrong.
const total=rows=>rows.some(r=>counts(r)&&r.took==null&&r.usual==null&&r.key!=='wait')?null:sum(rows.filter(counts),r=>r.state==='now'?Math.max(r.took??0,r.usual??0):spent(r));
function remains(rows){
 let left=0;
 for(const r of rows.filter(counts)){
  if(!['now','next',undefined].includes(r.state)||r.key==='wait')continue;
  if(r.usual==null&&!r.count)return null;
  const whole=r.count&&r.share>.15?Math.max(r.took/r.share,r.took):r.usual??0; // Counted steps know it better than the plan.
  left+=Math.max(0,r.state==='now'?whole-r.took:whole);
 }
 return left;
}
// The one sentence that answers: does a model have to be loaded?
function answer(rows,short){
 const all=rows.filter(felt),n=sum(all,times),s=brief(sum(all,spent)),first=n===1&&!all[0].leaves;
 const maybe=s=>short?'可能先載入':'可能要先載入模型，約 '+s;
 if(!n){ // On an empty card even the small ones come one after the other. Otherwise they are named too, because the list shows them.
  const small=rows.filter(loaded),cold=sum(small.filter(r=>r.how!=='back'),spent),more=sum(small,spent);
  if(cold>=FELT)return small.some(r=>r.sure===false)?maybe(brief(cold)):short?'先載入':'先載入模型，'+brief(cold);
  return short?'不用換':'不用換模型'+(more>=.5?'，只多載 '+brief(more):'');
 }
 if(all.some(r=>r.sure===false))return maybe(s);
 return first?short?'先載入':'先載入模型，'+s:'換 '+n+(short?' 次':' 次模型，共 '+s);
}
// The plan together with what really happened. seen: [{key, id, from, to}] in ms, to is null while it goes on. over: '' while it goes on, 'done', 'bad' or 'halt'.
// A load that was planned and did not happen stays in the list and says so: that is the good news. What came to nothing (bad) stays too, and its plan with it, because it may come once more.
function follow(plan,seen,{now=0,step=0,steps=0,over='',note=''}={}){
 const out=[],failed=new Set(),gone=new Set();let i=0;
 const left=p=>p.state==='skip'?[p]:failed.has(p.key+p.id)?[]:gone.has(p.id)?[{...p,state:'none'}]:[{...p,state:'skip',note:p.key==='load'?'還在顯示卡上':p.note??''}];
 for(const r of seen){
  const at=plan.findIndex((p,k)=>k>=i&&p.key===r.key&&p.id===r.id),open=r.to==null,lost=!open&&!!r.bad;
  if(at>=0){for(;i<at;i++)out.push(...left(plan[i]));i=lost?at:at+1;}
  if(lost&&!COUNTED.includes(r.key)){failed.add(r.key+r.id);if(r.key==='load')gone.add(r.id);}
  const took=Math.max(0,((open?now:r.to)-r.from)/1000),{from,to,made,bad,...told}=r,{usual=null,note:said,sure,...planned}=at>=0?plan[at]:{};
  const row={...planned,usual,...told,state:lost?'bad':!open?'done':!over?'now':over,took,note:open&&over?note:lost?FAILED[r.key]??'':told.note??''},many=times(row);
  if(open&&r.key==='write'&&many>1&&(over||made)){row.note='寫好 '+(made??0)+' 份，共 '+many+' 份';if(over)row.times=null;} // How many were planned says nothing about how many there are.
  if(row.state==='now'){
   if(COUNTED.includes(r.key)&&steps)Object.assign(row,{share:step/steps,count:step+' / '+steps+' 步',percent:Math.round(step/steps*100)+'%'});
   else if(usual)Object.assign(row,{share:Math.min(.97,took/usual),slow:took>usual*1.3&&took>usual+3});
  }
  out.push(row);
 }
 for(const p of plan.slice(i))out.push(...(over==='done'||failed.has(p.key+p.id)?left(p):[over||gone.has(p.id)?{...p,state:'none'}:p.state?p:{...p,state:'next'}]));
 return out;
}
// A finished picture. The steps with their models are kept since 2026-12. Before that there were only sums, and a load of a large model is hidden in the time of the writing.
function kept(result){
 if(result.way)return result.way.map(({s,bad,...r})=>({...r,...(r.state==='skip'?{note:'已經先寫好了'}:r.state==='none'?{}:bad?{state:'bad',took:s,note:FAILED[r.key]??''}:{state:'done',took:s})}));
 const t=result.timing??{},end=(t.decode??0)+(t.save??0)+(t.composite??0)+(t.check??0);
 return [['wait','',t.wait],['write','',t.write],['load','image',t.prepare],['draw','image',t.sample],['end','image',end]].filter(([,,s])=>s>=.05).map(([key,id,took])=>({key,id,took,state:'done',old:true,...(key==='write'&&t.texts>1?{times:t.texts}:{}),...(key==='load'?{note:'載入與準備'}:{})}));
}
// For a place with room for one step: the one of the moment, as a sign and a few words.
function present(rows){
 const r=rows.find(x=>x.state==='now')??rows.findLast(x=>OVER.includes(x.state)&&!x.later);if(!r||r.state==='done')return null; // What came to nothing is over as soon as another step is done.
 return {sign:STEPS[r.key][1],words:STEPS[r.key][0]+(r.key==='load'&&r.model?' '+r.model:''),share:r.share??0,state:r.state};
}
const several=r=>times(r)<2?'':times(r)+({write:' 份',draw:' 張',edit:' 張',end:' 張'}[r.key]??' 次');
const timeOf=r=>['skip','none'].includes(r.state)?STATES[r.state]:r.took!=null?brief(r.took):r.usual!=null?'約 '+brief(r.usual):'';
const spoken=r=>[STEPS[r.key][0]+(r.key==='load'&&r.model?' '+r.model:''),several(r),r.state&&!['skip','none'].includes(r.state)&&STATES[r.state],timeOf(r),r.note].filter(Boolean).join('，');
// Before the start, and after the end.
const planned=rows=>{const s=total(rows);return s==null?'第一次畫這種圖，還不知道多久':about(s)+(rows.some(r=>r.key==='wait')?'畫好，從輪到算起':'畫好');};
const used=rows=>'用了 '+span(total(rows)??0)+(rows.some(r=>r.old)?'':'，'+answer(rows));

const SIGNS={
 clock:'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.500l3 2',swap:'M4 9h14l-4-4M20 15H6l4 4',eye:'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.300a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400z',
 figure:'M12 3.200a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5 9.500l7 1 7-3M12 10.500v5M8 21l4-5.500 4 5.500',pen:'M4 20l1-4L15.500 5.500l3 3L8 19zM13.500 7.500l3 3M14 20h6',picture:'M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15.500 8.700v.100',
 tray:'M12 4v9M8.500 10l3.500 3.500 3.500-3.500M4 14v5h16v-5',lens:'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.300 15.300L20.500 20.500M7.700 10.600l2 2 3.700-4',loop:'M19 12a7 7 0 1 1-2.100-5M19 4v4h-4',
 dots:'M6 12h.100M12 12h.100M18 12h.100',bubble:'M4 5h16v11H10l-4 4v-4H4z',cut:'M6 4.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM6 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM8.200 8.200L20 17M8.200 15.800L20 7',cap:'M3 9l9-4 9 4-9 4-9-4zM7 11v5c3 2 7 2 10 0v-5M21 9v5',
 to:'M4 12h14M13 7l5 5-5 5',right:'M9 6l6 6-6 6',
};
const sign=name=>`<svg class="way-i" viewBox="0 0 24 24" aria-hidden="true"><path d="${SIGNS[name]}"/></svg>`;
const look=state=>state==='skip'?'spare':state; // The page has a class of the name skip.
const safe=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const shortName=name=>String(name??'').replace(/^去審查\s*/,'').replace(/（.*）$| · .*$/,''); // The line has little room, and the list has the whole name.

// The page forbids styles in its markup. So data-v carries them, and dress() below puts them on.
// The line. An arrow: it goes on with the same models. The plate with two arrows: another model is loaded first, and it stands close to the step that needs it.
function lineHTML(rows,{tag='button',size=''}={}){
 const shown=rows.filter(r=>r.key!=='end'&&(r.key!=='load'||r.state!=='skip'&&marked(r))),out=[],drawn=shown.findIndex(r=>COUNTED.includes(r.key)),s=total(rows);
 shown.forEach((r,i)=>{
  const kind=look(r.state??'')+(r.later?' later':'')+(i>drawn&&drawn>=0?' after':'')+(r.key==='wait'?' wait':'');
  if(r.key==='load'){out.push(`<span class="swap ${kind}"><span class="w">${sign('swap')}</span><span class="u">${r.sure===false?'可能':brief(spent(r))}</span></span>`);return;}
  if(i&&shown[i-1].key!=='load')out.push(`<span class="to${i>drawn&&drawn>=0?' after':''}">${sign('to')}</span>`);
  const under=r.state==='skip'?r.note?'一起寫':'寫好了':alone(r)?shortName(r.model):''; // note: an earlier job writes these words too, when it is its turn.
  out.push(`<span class="${kind}"><span class="w">${sign(STEPS[r.key][1])}<b>${STEPS[r.key][0]}${times(r)>1?`<i> ×${times(r)}</i>`:''}</b></span><span class="u${alone(r)?' who':''}">${safe(under)}</span></span>`);
 });
 const short=answer(rows,true)+'<i>模型</i>',waits=rows.some(r=>r.key==='wait'),say=rows.filter(r=>r.key!=='end').map(spoken).join('；')+'。'+planned(rows)+'，'+answer(rows)+'。';
 return `<${tag} class="way-line${out.some(x=>/class="u[^>]*>[^<]/.test(x))?'':' plain'}"${tag==='button'?' type="button" aria-haspopup="dialog"':''} aria-label="${safe('步驟：'+say)}">${out.join('')}${tag==='button'?`<span class="sum"><span class="w">${s==null?short:about(s)}</span><span class="u">${s==null?'時間未知':waits?'輪到起算':short}</span></span><span class="go">${sign('right')}</span>`:''}</${tag}>`;
}
// Below the name of a step: its model, and what there is to say. While the steps of the sampler are counted they stand there instead, so no row grows and nothing below it moves.
function under(r){
 const own=r.count?r.count+' · '+r.percent:r.key==='wait'?'':r.key==='end'?'解碼、存檔':r.model;
 return [own,r.slow?'比平常久':r.note||(r.sure===false&&(r.state??'next')==='next'?'可能還在，那就不用載入':'')].filter(Boolean).join(' · ');
}
// The list. The bars lie on one line of time, so the longest one shows where the time went.
function listHTML(rows){
 const over=r=>OVER.includes(r.state),long=r=>counts(r)?over(r)?r.took:Math.max(r.took??0,r.usual??0):0,all=sum(rows,long)||1;let at=0;
 const filled=r=>over(r)?1:r.state==='now'?r.share??1:0;
 const track=`<div class="way-track" aria-hidden="true">${rows.filter(r=>long(r)>0).map(r=>`<i${r.key==='load'?' class="load"':''} data-v="s:${long(r).toFixed(1)};f:${filled(r).toFixed(3)}"></i>`).join('')}</div>`;
 return `<div class="way-list">${track}<ol aria-label="步驟">${rows.map(r=>{
  const from=at/all*100,wide=long(r)/all*100,[name,icon]=STEPS[r.key],state=r.state??'next';at+=long(r);
  const ring=state==='now'?`<svg class="arc${r.share==null?' free':''}" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14.500"/><circle cx="16" cy="16" r="14.500" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${(100-100*(r.share??.25)).toFixed(1)}"/></svg>`:'';
  const bar=wide?`<span class="b"><i data-v="a:${from.toFixed(2)}%;l:${wide.toFixed(2)}%;f:${filled(r).toFixed(3)}"></i></span>`:`<span class="b note">${r.later&&state==='next'?'畫好之後才做':''}</span>`;
  return `<li class="${look(state)}${r.key==='load'?' load':''}"${state==='now'?' aria-current="step"':''}><span class="m">${ring}${sign(icon)}</span><span class="n"><b>${name}${several(r)?' '+several(r):''}</b><small>${safe(under(r))}</small></span>${bar}<span class="t">${['skip','none'].includes(state)?'':`<span class="visually-hidden">${STATES[state]}，</span>`}${timeOf(r)}</span></li>`;
 }).join('')}</ol></div>`;
}
// What the line opens: the answer, the list, and what one could choose instead. size: a line about the picture itself.
function beforeHTML(rows,{instead,size='',from=''}={}){
 const s=total(rows),other=instead?.saves>=10&&s!=null; // Less is not worth a word.
 return `<div class="way-head"><b>${planned(rows)}</b><span>${answer(rows)}</span></div>${other?`<div class="way-instead"><span>改用 Qwen3-VL 8B 寫<small>${about(s-instead.saves)}</small></span><button type="button" class="way-do" data-set="helper:${safe(instead.helper)}">改用</button></div>`:''}${listHTML(rows)}<p class="way-from">${safe([size,from].filter(Boolean).join('。'))}</p><button type="button" class="way-more" data-go="uses"><span>每件事用哪個模型</span>${sign('right')}</button>`;
}
// The table: which task takes which model, by what is chosen now. rows: what the server says to {uses}. name: the name of a model. keep: how long the models of a picture stay, in seconds.
const TASKS={draw:'畫新圖',edit:'改圖',write:'補寫細節',look:'看圖核對',again:'沒照做時重畫',pose:'照片的姿勢',read:'分析圖片、中英對照',talk:'對話',tell:'寫描述',test:'檢查描述',cut:'去背',train:'訓練',try:'試畫'};
const GROUPS=[['畫圖',['draw','edit','write','look','again','pose']],['看圖和文字',['read','talk']],['訓練',['tell','test','cut','train','try']]];
// back: the picture models leave for it and are loaded again.
function sayUse(r,keep){
 const large=r.ids.some(id=>alone({id})),clip=r.ids.includes('clip'),beside=clip&&!r.back?'要先載入它，生圖模型留著。':!large&&!(r.cost>=.5)?'和畫圖是同一組模型，不用另外載入。':'',held=keep?'畫完會留 '+span(keep).replace(' 分',' 分鐘')+'，下一張不用再載入。':'畫完就離開，下一張要再載入。';
 return {draw:held,edit:'預設照你的原句改，不先補寫。'+held,
  write:beside||(clip?'一次畫多張時，每一張都要換過去，再換回來。':large?'一次畫多張，或有別件在排隊時，會先寫好幾份再換回來。':'和畫圖是同一組模型。寫完只要把生圖模型載回來。'),
  look:'圖畫好後才看，不影響這張圖出來的時間。',again:'先把要求寫清楚再畫'+(large?clip&&!r.back?'，所以要先載入它。':'，所以又換一次。':'。'),pose:'姿勢模型只在這時載入，算在 20 到 30 秒裡。',
  read:large&&!clip?'看完會留 1 分鐘，接著看不用再載入。要畫圖時會馬上讓出。':r.gone?(large?'':'和畫圖是同一組模型，但')+'看完就離開，下一張圖要再載入。':beside||(clip?'要換過去，再換回來。':'和畫圖是同一組模型。看完只要把生圖模型載回來。'),talk:'答完會留 2 分鐘，接著問不用再載入。要畫圖時會馬上讓出。',
  tell:large?'整批只載入一次。':'和畫圖是同一組模型，但訓練的程式要自己載入一次。',test:r.same?'和寫描述用同一個，不用輪流。':'和寫描述的不同，所以兩個要輪流載入。',
  cut:'用畫圖的模型。',train:'開始時載入，約 1 分鐘。要畫圖時會先讓給圖，之後再載入一次。',try:'訓練先讓出顯示卡，畫完再載回來，約 30 秒。'}[r.key];
}
function insteadOf(r,rows){
 const large=r.ids.some(id=>alone({id}));
 if(r.key==='test')return r.same||!(r.cost>=FELT)?null:['和寫描述用同一個','checker:'+rows.find(x=>x.key==='tell').ids[0]];
 return large&&['write','again','read'].includes(r.key)?['改用 Qwen3-VL 8B','helper:builtin']:large&&r.key==='tell'?['改用 Qwen3-VL 8B','writer:builtin']:null;
}
function usesHTML({uses:rows,on},{name,keep}){
 // The other text model stays out of the way of the picture models, unless they have to leave for its words.
 const large=[...new Set(rows.flatMap(r=>r.ids).filter(id=>alone({id})&&(id!=='clip'||rows.some(r=>r.back&&r.ids.includes(id)&&['write','look','read'].includes(r.key)))))],here='<br>現在在顯示卡上',box=(ids,words,note)=>`<div${ids.includes(on)?' class="on"':''}><b>${safe(words)}</b><small>${note}${ids.includes(on)?here:''}</small></div>`;
 const seats=large.length?`<div class="way-seats">${box(['image','builtin','pose'],'生圖＋Qwen3-VL 8B','一起放得下')}${sign('swap')}${box(large,large.map(name).join('、'),'要自己用整張卡')}</div>`:'';
 const row=r=>{
  const special={train:'用整張卡',try:'訓練先讓開',test:r.same&&r.ids.some(id=>alone({id}))&&'不用再換'}[r.key]||null,swap=!special&&r.back&&r.ids.some(id=>alone({id})),cost=r.cost>=.5?'約 '+brief(r.cost):'',other=insteadOf(r,rows);
  // Only another model that needs the card for itself changes the models. What belongs to the image model is loaded beside it or again. near: on a phone, where no heading says whom it is about.
  const [near,far]=special?[special,special]:swap?['要換模型','要離開']:!cost?keep?['不用換','留著']:['不用多載','不用多載']:['draw','edit'].includes(r.key)?['每次載入','每次載入']:['多載入',r.back?'要載回來':'留著'];
  return `<details data-key="${r.key}"><summary>${sign(STEPS[r.key][1])}<span class="n">${TASKS[r.key]}</span><span class="u">${safe([...new Set(r.ids.map(name))].join('、'))}</span><span class="c${swap?' swap':''}">${swap?sign('swap'):''}<span class="leave"><span class="near">${near}</span><span class="far">${far}</span></span><span class="cost">${cost}</span></span></summary><div class="open">${r.way?lineHTML(r.way,{tag:'div'}):''}<p>${sayUse(r,keep)}</p>${other?`<button type="button" class="way-do" data-set="${safe(other[1])}">${other[0]}</button>`:''}</div></details>`;
 };
 return `<div class="way-uses">${seats}${GROUPS.map(([title,keys],n)=>`<h5>${title}</h5><div class="rows">${n?'':'<div class="cols" aria-hidden="true"><span></span><span>事情</span><span>模型</span><span>生圖模型</span><span>多花</span></div>'}${rows.filter(r=>keys.includes(r.key)).map(row).join('')}</div>`).join('')}</div>`;
}
// END PURE

// ---------- on the page ----------
const nameOf=(id,told)=>!id?'':id==='image'?(PAGE.unet?.replace(/\.safetensors$/,'').replace(/[-_ ](?:step\d+|(?:int|fp|bf)\d+).*/i,'').replaceAll('_',' ')||'生圖模型'):id==='pose'?'SDPose':id==='builtin'?HELPERS.builtin:told??HELPERS[helperNamed(id)]??id;
const named=rows=>rows.map(r=>({...r,model:nameOf(r.id,r.model)}));
// Every node keeps what it has, and only takes over what is new. So nothing jumps, and a ring goes on where it was.
function dress(node){for(const e of node.querySelectorAll('[data-v]')){if(e.dataset.on===e.dataset.v)continue;e.dataset.on=e.dataset.v;for(const pair of e.dataset.v.split(';')){const [key,value]=pair.split(':');e.style.setProperty('--'+key,value);}}}
const OWN=['style','data-on','data-tight','open']; // What the page itself puts on: dress(), fit(), and a row that somebody opened.
function take(old,fresh){
 if(old.nodeName!==fresh.nodeName)return void old.replaceWith(fresh);
 if(old.nodeType===3){if(old.data!==fresh.data)old.data=fresh.data;return;}
 for(const {name,value} of fresh.attributes)if(old.getAttribute(name)!==value)old.setAttribute(name,value);
 for(const name of old.getAttributeNames())if(!fresh.hasAttribute(name)&&!OWN.includes(name))old.removeAttribute(name);
 const a=[...old.childNodes],b=[...fresh.childNodes];b.forEach((n,i)=>a[i]?take(a[i],n):old.append(n));a.slice(b.length).forEach(n=>n.remove());
}
const drawn=new WeakMap();
function put(node,html){
 if(drawn.get(node)===html)return false;drawn.set(node,html);
 const fresh=document.createElement('template');fresh.innerHTML=html;const parts=[...fresh.content.childNodes],old=[...node.childNodes];
 parts.forEach((n,i)=>old[i]?take(old[i],n):node.append(n));old.slice(parts.length).forEach(n=>n.remove());dress(node);return true;
}
// It gives something up before anything is cut off: 1 some room, 2 the words of the wait and of what comes after the picture, 3 their arrow, 4 how many there are, 5 the names of the models, and at last 6 all words. The signs stay.
function fit(line){
 if(!line?.clientWidth)return;
 const right=e=>e.getBoundingClientRect().right,edge=parseFloat(getComputedStyle(line).paddingRight)-1;
 for(let n=0;n<7;n++){line.dataset.tight='1 2 3 4 5 6'.slice(0,n*2);if(right(line.lastElementChild)<=right(line)-edge)return;} // On a computer the line is as wide as its words, so both are measured every time.
}

// The steps of a job, whatever its state. [] when nobody knows them.
const heard=new WeakMap(); // job: when its answer came. The times in it are those of that moment.
function of(job){
 const o=job.options??{},r=job.result;let rows=[];
 if(job.way){
  const {seen,over='',now}=job.way,guess=drawnFor(job),plan=(job.way.plan??[]).map(p=>p.usual==null&&['draw','edit'].includes(p.key)?{...p,usual:guess==null?null:Math.max(1,guess-3)}:p); // Without the last step. For the first picture of a kind that another button began, the time of another card is better than none.
  if(!heard.has(job))heard.set(job,performance.now());rows=follow(plan,seen,{now:over?now:now+performance.now()-heard.get(job),step:job.step??0,steps:job.total??0,over});
 }else if(r)rows=kept(r);
 if(r&&rows.length&&(r.followed||o.follow)){
  const state=lookState(job.id),took=r.followed?.seconds;
  rows=[...rows,{key:'look',id:o.follow||'builtin',later:true,...(state==='now'?{state:'now',usual:took??5,took:0}:state==='waiting'?{state:'next',usual:took??5}:state==='failed'?{state:'bad',took:0}:took!=null?{state:'done',took}:{state:'none'})}];
 }
 return named(rows);
}
// One call for every place that shows a job. It returns the rows, for present(), remains() and used().
const watched=new Map();let clock=0;
function show(node,job){
 const rows=of(job);put(node,rows.length?listHTML(rows):'');
 if(job.way&&!job.way.over){watched.set(node,job);clock||=setInterval(tick,500);}else watched.delete(node);
 return rows;
}
function tick(){
 for(const [node,job] of watched)if(!node.isConnected)watched.delete(node);else if(!document.hidden&&node.checkVisibility())show(node,job);
 if(!watched.size){clearInterval(clock);clock=0;}
}

// ---------- before the start ----------
let plan=null,asked='',serial=0,wait=0,later=0;
const post=async body=>{
 const r=await fetch('/api/steps',{method:'POST',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)}),out=await r.json();
 if(!r.ok)throw Error(out.error);return out;
};
// What stands in the composer, as the server keeps it with a job.
function draft(){
 const job=plannedJob(),many=countNow()||1,vary=many>1&&varyWords.checked&&varies(),read=noctqPaper.version()?.texts,there=!!read&&(!vary||read.filter(Boolean).length>=many),writes=!there&&(vary||willWrite()&&!longEnough()),look=artNow(); // there: words that he read already take no more time.
 return {reference:!!job.reference_url,count:many,ready:writes&&aheadWrites()&&aheadReady(),draw:measuredSeconds()||undefined,
  options:{...job.options,helpers:job.helpers.map(()=>({})),expand:writes,vary:vary||many>1&&usesText()&&varyWords.checked,follow:followCheck.checked?lookHelper():undefined,...(look?.lora?{style:{lora:look.lora}}:{})}};
}
// Anything that may change the answer calls this. It asks once the page is quiet, and only when the question or the card is a different one. While models are kept it asks again after some seconds, see until in noctq_steps.answer().
function changed(){
 const running=data.jobs.find(j=>j.id===data.active);if(running?.way&&!heard.has(running))heard.set(running,performance.now());
 clearTimeout(wait);wait=setTimeout(ask,150);
}
const card=()=>{const l=hardware?.lease;return [l?.state,l?.mine,l?.task,l?.model,l?.environment,data.active,data.line?.filter(j=>!j.stuck).length,!!data.looking?.now,!!data.analyzing,l?.waiting?.map(w=>w.environment+' '+w.task).join()];};
async function ask(again=false){
 if(document.hidden||!lastBoardRead||pollingError)return;
 const body=draft(),key=JSON.stringify([body,card()]);if(key===asked&&again!==true)return drawLine(); // The first word brings the line back, see idle().
 asked=key;clearTimeout(later);const turn=++serial;
 try{const out=await post(body);if(turn!==serial)return;plan={...out,steps:named(out.steps),count:body.count};if(out.until)later=setTimeout(()=>ask(true),out.until*1000+500);}
 catch{if(turn===serial){asked='';plan=null;later=setTimeout(ask,5000);}} // The line stays empty until somebody knows it.
 drawLine();
}
// While our own pictures are drawn, a line without a word in the composer would look like a second clock for the one that was just started. Its room stays.
const idle=()=>(data.active||data.line?.some(j=>!j.stuck))&&!finalText().trim()&&!slots.some(Boolean);
function drawLine(){
 const box=el('wayBox');if(put(box,plan&&!idle()?lineHTML(plan.steps):''))fit(box.firstElementChild);
 if(el('wayDialog').open)drawBefore();
 candidateNotice();showPace(); // They name the same time.
}
// The time of what stands in the composer: all its pictures, from the moment when the card is free. Every other place takes it from here.
const expected=()=>plan&&total(plan.steps),many=()=>plan?.count??1;
const drawBefore=()=>{if(plan)put(el('wayPlan'),beforeHTML(plan.steps,{instead:plan.instead,size:el('sizenote').textContent,from:plan.own?'時間照這台電腦最近的圖估算':'畫圖的時間照 RTX 5060 Ti 16 GB 估算'}));};

// ---------- the table ----------
let usesAsked='',usesTurn=0,usesOf='';
async function table(chosen,again=false){
 const box=el('wayUses');if(!box.checkVisibility())return;
 const body={writer:helper.value,look:lookHelper(),talk:LARGE.length?el('talkModel').value:'',tell:chosen?.writer,test:chosen?.checker,keep:Number(keepWarm.value)},about=JSON.stringify(body),key=JSON.stringify([about,card()]);if(key===usesAsked&&!again)return;
 if(!usesAsked&&about!==usesOf)box.classList.add('old'); // It was closed, and something else was chosen meanwhile. Nobody shall read the old one.
 usesAsked=key;const turn=++usesTurn;
 try{
  const out=await post({uses:body});if(turn!==usesTurn)return;
  put(box,usesHTML({...out,uses:out.uses.map(r=>r.way?{...r,way:named(r.way)}:r)},{name:id=>nameOf(id),keep:body.keep}));usesOf=about;box.classList.remove('old');
 }catch{if(turn===usesTurn)usesAsked='';}
}
// What a button here chooses is the same as in the lists above it.
function choose(set){
 const at=set.indexOf(':'),key=set.slice(0,at),id=set.slice(at+1);
 if(key==='helper'){helper.value=id;helper.dispatchEvent(new Event('change'));}else models.choose(key,id);
}
document.addEventListener('DOMContentLoaded',()=>{
 const dialog=el('wayDialog');
 el('wayBox').onclick=()=>{if(!plan)return;drawBefore();dialog.showModal();};
 dialog.addEventListener('click',e=>{
  const b=e.target.closest('[data-set],[data-go]');if(!b)return;
  if(b.dataset.set)return choose(b.dataset.set);
  dialog.close();openSettings('modelBox');el('wayUses').closest('.layer-part').scrollIntoView({block:'start'});
 });
 el('wayUses').addEventListener('click',e=>{const b=e.target.closest('[data-set]');if(b)choose(b.dataset.set);});
 el('wayUses').addEventListener('toggle',e=>{if(e.target.open)fit(e.target.querySelector('.way-line'));},true);
 for(const input of [helper,quantity,varyWords,followCheck,keepWarm])input.addEventListener('change',changed);
 new ResizeObserver(()=>fit(el('wayBox').firstElementChild)).observe(el('wayBox'));
 el('settingsDialog').addEventListener('close',()=>{usesAsked='';});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){asked='';changed();}}); // Nothing was asked meanwhile.
 changed();
});
return {of,show,present,remains,expected,many,total,used,answer,about,changed,table,put,sign,STEPS};
})();
