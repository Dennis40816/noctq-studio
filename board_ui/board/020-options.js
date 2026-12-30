// The server owns the list of qualities and their pixel sizes. Older servers have no list.
const aspect=el('aspect');
let ownLimits=null,limits=DEFAULT_LIMITS,wantedNegative=null,negativePrompt='',presets=DEFAULT_PRESETS,optionsState='todo',wantedPreset='quality',wantedAspect='16:9',backdrop='',allSteps=true; // Every step is the usual way: with eight, 3 of 12 pictures of a difficult pose had a hand too many or a person missing, with all of them none.
const usesText=()=>!slots[0]||intent==='style';
// One base picture and nothing else. Only then can it grow or lose its background.
const plainEdit=()=>!usesText()&&!slots[1]&&!regionFile;
const extendTo=()=>plainEdit()?size.value:'';
const ownNegative=()=>wantedNegative!==null&&wantedNegative!==negativePrompt&&!!wantedNegative.trim();
// The fast model cannot avoid anything, so own words to avoid ask for every step. The server follows the same rule.
const turboNow=()=>!!PAGE.turboLora&&!allSteps&&!(usesText()&&ownNegative());
const withSteps=(body,fast)=>fast?{...body,turbo:true}:body;
const backdropNow=()=>usesText()?noctqPlan.now('backdrop')??backdrop:plainEdit()&&backdrop==='none'&&!size.value?'none':'';
const wordless=()=>!!extendTo()||!usesText()&&backdropNow()==='none'||artAlone();
const aspectNow=()=>noctqPlan.now('shape')??(isOwn(wantedAspect)&&ownLimits?wantedAspect:aspect.value),ownNow=()=>ownSize(aspectNow(),ownLimits);
// One press for a phone that is held upright. For the server it is a typed size like any other.
const PHONE_SIZE='820x1200';
const textSize=()=>ownNow()??presets[preset.value]?.text[aspectNow()]??[1920,1080];
const ownRange=()=>'自訂尺寸的寬和高要在 '+ownLimits.least+' 到 '+ownLimits.most+' 之間，長邊不超過短邊的 '+ownLimits.shape+' 倍。';
// With the fast model a new picture is as quick in the larger size, so the small one is offered where it saves time, or while it is chosen.
const offered=()=>Object.entries(presets).filter(([k])=>k!=='draft'||wantedPreset===k||!turboNow()||!usesText());
function renderChoices(){
 const key=Object.hasOwn(presets,wantedPreset)?wantedPreset:Object.hasOwn(presets,'quality')?'quality':Object.keys(presets)[0];
 const list=offered();
 preset.replaceChildren(...list.map(([k,p])=>new Option(p.label,k)));preset.value=key;
 setTip('presetTip',...list.map(([,p])=>p.label+(p.note?'：'+p.note+'。':'')));
 const sizes=presets[key].text;
 aspect.replaceChildren(...Object.keys(sizes).map(ratioOption));
 if(ownLimits){aspect.add(new Option('手機 '+PHONE_SIZE.replace('x',' × '),'phone'));aspect.add(new Option('自訂尺寸','own'));}
 aspect.value=isOwn(wantedAspect)&&ownLimits?wantedAspect===PHONE_SIZE?'phone':'own':Object.hasOwn(sizes,wantedAspect)?wantedAspect:'16:9';renderOwn();
 aspect.disabled=aspect.options.length<2;
}
function renderOwn(){
 const on=!!ownLimits&&isOwn(wantedAspect),bad=on&&!ownNow(),typed=wantedAspect.split('x');
 // A field that nobody sees must not keep the form from being sent.
 el('ownRow').hidden=el('ownWidth').disabled=el('ownHeight').disabled=!on||!usesText()||aspect.value==='phone';
 // The browser shows this beside the field when the form is sent.
 el('ownWidth').setCustomValidity(bad&&usesText()?ownRange():'');if(!on)return;
 for(const [n,id] of ['ownWidth','ownHeight'].entries()){const x=el(id);x.setAttribute('aria-invalid',bad);if(document.activeElement!==x)x.value=typed[n];}
}
async function loadOptions(){
 if(optionsState!=='todo')return;
 optionsState='busy';
 try{
  const r=await fetch('/api/options',{cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(r.status===404){optionsState='done';return;}
  if(!r.ok)throw Error();
  const reply=await r.json();presets=readPresets(reply)??DEFAULT_PRESETS;negativePrompt=typeof reply?.negative_prompt==='string'?reply.negative_prompt.trim():'';optionsState='done';
  looks=Array.isArray(reply?.styles)?reply.styles.filter(x=>x&&['id','name','text'].every(k=>typeof x[k]==='string'&&x[k])):[];
  const own=reply?.own_size;ownLimits=own&&['least','most','shape'].every(k=>Number.isInteger(own[k])&&own[k]>0)?own:null;
  limits=readLimits(reply);quantity.max=limits.count;quantity.title='一次 1–'+limits.count+' 張，依序生成，每張使用不同種子';
  renderChoices();controls(true);count();
 }catch{optionsState='todo';}
}
// null keeps the server's own words, an empty text switches them off.
function renderNegative(){
 const changed=wantedNegative!==null&&wantedNegative!==negativePrompt,field=el('negativeText');
 if(document.activeElement!==field)field.value=wantedNegative??negativePrompt;
 el('negativeState').textContent=!changed?'':wantedNegative.trim()?' · 已修改':' · 不使用';
 el('negativeReset').hidden=!changed;renderSteps();markExtras();
}
el('negativeText').oninput=()=>{touchComposer();wantedNegative=el('negativeText').value;renderNegative();save();planAhead();};
el('negativeReset').onclick=()=>{touchComposer();wantedNegative=null;renderNegative();save();planAhead();};
const keepWarm=el('keepWarm');
try{const v=localStorage.getItem('noctq.keepWarm');if([...keepWarm.options].some(o=>o.value===v))keepWarm.value=v;}catch{}
keepWarm.onchange=()=>{try{localStorage.setItem('noctq.keepWarm',keepWarm.value)}catch{}};
const followCheck=el('followCheck');
try{followCheck.checked=localStorage.getItem('noctq.follow')!=='0';}catch{}
const redrawCheck=el('redrawCheck');
try{redrawCheck.checked=localStorage.getItem('noctq.redraw')!=='0';}catch{}
redrawCheck.disabled=!followCheck.checked;
followCheck.onchange=()=>{redrawCheck.disabled=!followCheck.checked;try{localStorage.setItem('noctq.follow',followCheck.checked?'1':'0')}catch{}};
redrawCheck.onchange=()=>{try{localStorage.setItem('noctq.redraw',redrawCheck.checked?'1':'0')}catch{}};
// Another language model is offered only when the settings file names one.
const HELPERS={builtin:PAGE.helperClip?'官方 8B（內建）':'內建模型'},uncensored=name=>/abliterat|uncensor|heretic/i.test(name);
if(PAGE.helperClip)HELPERS.clip=uncensored(PAGE.helperClip)?'去審查 8B':PAGE.helperClip.replace(/\.safetensors$/,'');
const LARGE=JSON.parse(PAGE.largeModels||'[]');
for(const [id,tag,called] of LARGE){ // The full name can be as long as the menu: owner/Qwen3.6-35B-A3B-Uncensored-…:Q4_K_M is shown as 去審查 Qwen3.6-35B.
 const name=tag.split('/').pop(),size=name.match(/^.*?\d+B\b/i)?.[0];let label=called||(size?(uncensored(name)?'去審查 ':'')+size:name);
 if(Object.values(HELPERS).includes(label))label=name; // Two of the same size are told apart by their full names.
 HELPERS[id]=label;
}
// BEGIN PURE
// How much a large model thinks before it answers. Every model has levels of its own, the least first. An empty list: it has none to choose from. null: its engine has not told them yet.
const THOUGHTS={off:'不思考',on:'思考',minimal:'思考：最低',low:'思考：低',medium:'思考：中',high:'思考：高',xhigh:'思考：很高',max:'思考：最高'};
const levelName=level=>THOUGHTS[level]??'思考：'+level;
// The level that counts now. Without a choice, or when the model has lost the one that was chosen, it thinks as little as it can.
const levelNow=(levels,chosen)=>levels?.includes(chosen)?chosen:levels?.[0]??'';
// The level to send, or undefined. Without a choice nothing is sent, and the workbench does what it did before there was one.
const levelSent=(levels,chosen)=>chosen!=='off'&&levels?.includes(chosen)?chosen:undefined;
// END PURE
const LEVELS=Object.fromEntries(LARGE.map(([id,,,levels])=>[id,levels??null])),tagOf=id=>LARGE.find(row=>row[0]===id)?.[1],levelsOf=id=>Object.hasOwn(LEVELS,id)?LEVELS[id]:[];
const effortDraws=[],drawEfforts=()=>{for(const draw of effortDraws)draw();};
function learnLevels(rows){let news=false;for(const {id,levels} of rows)if(levels&&Object.hasOwn(LEVELS,id)&&JSON.stringify(levels)!==JSON.stringify(LEVELS[id])){LEVELS[id]=levels;news=true;}if(news)drawEfforts();}
// What was chosen for one use, in this browser: {name of the model: level}. The other tabs follow.
function levelsKept(key){
 const read=()=>{try{const kept=JSON.parse(localStorage.getItem(key));return kept&&typeof kept==='object'?kept:{}}catch{return {}}};
 const own={all:read(),of:id=>own.all[tagOf(id)],sent:id=>levelSent(levelsOf(id),own.of(id)),
  only(id,level){own.all={...own.all,[tagOf(id)]:level};drawEfforts();}, // For this draft.
  choose(id,level){try{localStorage.setItem(key,JSON.stringify({...read(),[tagOf(id)]:level}))}catch{}own.only(id,level);}};
 addEventListener('storage',e=>{if(e.key===key){own.all=read();drawEfforts();}});
 return own;
}
const helperLevels=levelsKept('noctq.helperThink'),talkLevels=levelsKept('noctq.talkThink');
// The select for it, beside the one of the model. What a model cannot do is said in its place, so nobody chooses what changes nothing.
// model(): the id of the model. chosen(id): what was chosen for it. say(text): where a failure is told.
function effortChoice(select,{model,chosen,choose,say=toastError}){
 const box=select.parentElement,none=document.createElement('small'),ask=btn('查思考強度',async()=>{
  const id=model();ask.disabled=true;ask.textContent='正在查…';say('');
  try{
   const r=await fetch('/api/models',{method:'POST',signal:AbortSignal.timeout(180000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ask:tagOf(id)})}),out=await r.json();
   if(!r.ok)throw Error(out.error);
   learnLevels(out.models);if(levelsOf(id)===null)throw Error('請再試一次。');
   if(model()===id&&!select.hidden)select.focus({preventScroll:true});
  }catch(e){say('查不到思考強度。'+reason(e,'請再試一次。'));}
  ask.disabled=false;ask.textContent='查思考強度';
 },'text-action');
 none.textContent='這個模型沒有思考強度';ask.title='問這個模型有哪些思考強度可以選。不會載入模型。';box.append(none,ask);
 let saving=false; // What was just chosen stays on the select until it is known whether it was kept.
 const draw=()=>{
  const id=model(),levels=levelsOf(id);box.hidden=!LARGE.length;
  select.hidden=!levels?.length;none.hidden=!levels||!!levels.length;ask.hidden=!!levels;if(select.hidden)return;
  if([...select.options].map(o=>o.value).join()!==levels.join())select.replaceChildren(...levels.map(level=>new Option(levelName(level),level)));
  const now=levelNow(levels,chosen(id));if(select.value!==now&&!saving)select.value=now;
 };
 select.onchange=async()=>{saving=true;try{await choose(model(),select.value);}finally{saving=false;draw();}};effortDraws.push(draw);draw();
}
const helperOptions=()=>Object.entries(HELPERS).map(([id,name])=>nameOption(name+(engineOf(id)==='ollama'?'（較慢）':''),id,34));
// The main large model has a short name. What was kept while it was one of the others still finds it. One of Ollama that is gone gives its place to the first that is left, as on the server.
const helperNamed=v=>Object.hasOwn(HELPERS,v)?v:(LARGE.find(([id,tag])=>id==='ollama'&&'ollama:'+tag===v)??(engineOf(String(v??''))==='ollama'?LARGE[0]:null))?.[0];
const HELPER_NOTES={builtin:'和生圖一起放得下，不用換模型。',clip:'多載入一個約 9 GB 的模型，約 10 秒。生圖仍用官方 8B，所以同一個種子會得到同樣的圖。',
 ollama:'要和生圖輪流，每次約 40 秒。',basalt:'要和生圖輪流，每次約 40 秒。'},engineOf=v=>v.split(':')[0],isLarge=v=>['ollama','basalt'].includes(engineOf(v));
const helper=el('helper'),otherHelper=()=>helper.value!=='builtin',slowHelper=()=>isLarge(helper.value),helperThinks=()=>helperLevels.sent(helper.value),withHelper=body=>otherHelper()?{...body,helper:helper.value,...(helperThinks()?{think:helperThinks()}:{})}:body;
// The large model would push the image model out after every picture, so the built-in one looks at the pictures then.
const lookHelper=()=>helper.value==='clip'?'clip':'builtin',withFollow=body=>followCheck.checked?{...body,follow:lookHelper(),...(redrawCheck.checked?{redraw:noctqRepair.wish()}:{})}:body;
const writer=el('writer'); // the same choice, where the length is chosen
const explainHelper=()=>{writer.value=helper.value;setTip('helperNote',slowHelper()?'補寫和分析圖片用它。看圖核對仍用內建模型，才不用每張都重新載入。':'補寫、分析圖片和看圖核對都用它。',HELPER_NOTES[engineOf(helper.value)]);};
// The time in which an answer of the conversation has the card does not count, here as on the server.
const patience=ms=>{
 const late=new AbortController();let left=ms+(slowHelper()?260000:0)+(helperThinks()?900000:0),at=Date.now();
 const clock=setInterval(()=>{
  const now=Date.now(),lease=hardware?.lease;if(!(lease?.mine&&lease.state==='busy'&&lease.task==='talk'))left-=now-at;at=now;
  if(left<=0){clearInterval(clock);late.abort(new DOMException('','TimeoutError'));}
 },1000);
 return late.signal;
};
if(Object.keys(HELPERS).length>1){
 for(const menu of [helper,writer])menu.replaceChildren(...Object.entries(HELPERS).map(([value,text])=>nameOption(text,value,34)));
 writer.onchange=()=>{helper.value=writer.value;helper.dispatchEvent(new Event('change'));};
 el('helperRow').hidden=false;
 try{const v=helperNamed(localStorage.getItem('noctq.helper'));if(v)helper.value=v;}catch{}
 explainHelper();
 helper.onchange=()=>{try{localStorage.setItem('noctq.helper',helper.value)}catch{}explainHelper();drawEfforts();refreshEdit();visionControls();setButton();planAhead();};
 effortChoice(el('helperThink'),{model:()=>helper.value,chosen:id=>helperLevels.of(id),choose(id,level){helperLevels.choose(id,level);visionControls();setButton();},say:text=>models.say(text)});
 addEventListener('storage',e=>{const v=e.key==='noctq.helper'&&helperNamed(e.newValue);if(v){helper.value=v;helper.dispatchEvent(new Event('change'));}});
}
// Only this draft: the choice in the menu stays as the person left it for the next visit.
function setHelper(name,level='off'){helper.value=helperNamed(name)??'builtin';if(tagOf(helper.value))helperLevels.only(helper.value,level);else drawEfforts();explainHelper();}
