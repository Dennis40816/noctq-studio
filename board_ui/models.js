'use strict';
// The part of the settings that shows the models: what is there, what each of them is for, which one has the card, and which one to take. It only looks. No file is loaded, changed or deleted here.
const models=(()=>{
 const box=el('modelBox'),dialog=el('settingsDialog'),list=el('modelList'),style=el('modelStyle'),pair=[['modelWriter','描述模型','writer','寫描述','描述思考'],['modelChecker','檢查模型','checker','檢查描述','檢查思考']];
 const FILES={unet:['生圖模型','畫圖、去背、訓練'],vae:['VAE','畫圖、去背、訓練'],turbo_lora:['8 步加速','加速畫圖、去背、訓練的試畫'],pose_model:['看懂姿勢','照一張照片的姿勢'],pose_control:['照姿勢畫','照一張照片的姿勢']};
 const nameOf=id=>FILES[id]?.[0]??HELPERS[id]??id,put=(id,text)=>{const e=el(id);if(e.textContent!==text)e.textContent=text;e.hidden=!text;};
 let found=null,failed=false,serial=0,clock=0,next=0,saving=false,picked=null;
 // By what is chosen now, here and in the other windows.
 function uses(id){
  if(FILES[id])return FILES[id][1];
  const said=[id==='builtin'&&'畫圖、訓練',helper.value===id&&'補寫、讀圖',followCheck.checked&&lookHelper()===id&&'看圖核對',LARGE.length&&el('talkModel').value===id&&'對話'];
  for(const [,,key,what] of pair){const names=found.trainings.filter(t=>t[key]===id).map(t=>t.name);if(found.fresh[key]===id)names.push('新的訓練');if(names.length)said.push(what+'（'+(names.length>2?names.length+' 個訓練':names.join('、'))+'）');}
  return said.filter(Boolean).join('、');
 }
 function line(row,use){
  const node=(tag,more={},...kids)=>{const n=Object.assign(document.createElement(tag),more);n.append(...kids);return n;},[sign,said]=VERDICTS[row.verdict],used=uses(row.id);
  const name=node('div',{},node('strong',{textContent:nameOf(row.id)}));if(use)name.append(node('span',{className:'on-card '+use,textContent:use==='busy'?'使用中':'留在顯示卡'}));
  const todo=node('small',{className:'model-todo',textContent:row.todo});if(row.link)todo.append(' ',node('a',{href:row.link,target:'_blank',rel:'noopener noreferrer',textContent:'下載頁 ↗'}));
  const li=node('li',{},node('span',{className:'mark',role:'img',ariaLabel:said,textContent:sign}),node('div',{},name,node('small',{textContent:used?'用在：'+used:'現在沒有用到'}),node('small',{textContent:row.name}),...(row.todo?[todo]:[])),node('small',{className:'model-size',textContent:row.bytes?weight(row.bytes):''}));
  li.dataset.verdict=row.verdict;return li;
 }
 function drawRows(){
  const status=Math.abs(Date.now()-Date.parse(hardware?.sampled_at))<25000?hardware:null,rank={no:0,unsure:1,yes:2};
  const rows=[...found.models].sort((a,b)=>rank[a.verdict]-rank[b.verdict]).map(row=>[row,cardUse(row,status)]),now=JSON.stringify(rows.map(([row,use])=>[row,use,uses(row.id)]));
  if(list.dataset.now===now)return;list.dataset.now=now;list.replaceChildren(...rows.map(([row,use])=>line(row,use)));
 }
 // What stands in the selects of a training: the one that is chosen, or what a new one begins with.
 const chosen=()=>found?.trainings.find(t=>t.name===style.value)??found?.fresh;
 function drawChoice(){
  const names=['',...found.trainings.map(t=>t.name)],{fresh}=found;
  if(!style.length||[...style.options].map(o=>o.value).join('/')!==names.join('/')){style.replaceChildren(...names.map(n=>new Option(n||'新的訓練',n)));style.value=names.includes(picked)?picked:names[1]??'';} // The newest one, until somebody picks another.
  if(!saving)for(const [id,,key] of pair)if(el(id).value!==chosen()[key])el(id).value=chosen()[key];
  drawEfforts();
  put('modelFresh',style.value?'只改「'+style.value+'」。新的訓練用「'+nameOf(fresh.writer)+'」寫描述'+(fresh.writer===fresh.checker?'和檢查。':'，「'+nameOf(fresh.checker)+'」檢查。'):'之後新建的訓練會用這兩個。已經有的訓練不會變。');
 }
 function draw(){
  const of=v=>found?.models.filter(m=>m.verdict===v)??[],bad=of('no'),later=of('unsure'),names=rows=>rows.slice(0,3).map(m=>nameOf(m.id)).join('、')+(rows.length>3?'…':'');
  const [short,long]=failed?['讀不到模型的狀態','讀不到模型的狀態，會自己再試。']:!found?['正在確認…','正在確認模型有沒有到齊…']:bad.length?['還缺 '+bad.length+' 項','還缺 '+bad.length+' 項：'+names(bad)+'。補好會自己變綠。']
   :later.length?['有 '+later.length+' 項還不能確認','有 '+later.length+' 項要用到時才能確認：'+names(later)+'。']:['都準備好了','需要的模型都準備好了。'];
  settingsWindow.tell('modelBox',short,!failed&&!!bad.length);put('modelState',long);el('modelState').dataset.verdict=failed||bad.length?'no':later.length||!found?'':'yes';
  put('modelCard',[el('leaseLine').textContent,el('leaseModel').textContent].filter(Boolean).join('\n'));el('modelRelease').hidden=el('gpuRelease').hidden;el('modelRelease').disabled=releasing;
  el('modelMissing').hidden=failed||!bad.length;el('modelFiles').hidden=!found;if(found){drawRows();drawChoice();}
  if(found||failed)void taskSteps.table(chosen()); // Before that nobody knows which models a training takes.
 }
 // An answer that is older than a choice of the person does not count.
 async function look(){
  const turn=++serial;next=Infinity;
  try{
   const r=await fetch('/api/models',{cache:'no-store',signal:AbortSignal.timeout(30000)}),out=await r.json();if(turn!==serial)return;
   if(!r.ok)throw Error(out.error);found=out;failed=false;learnLevels(out.models);
  }catch{if(turn!==serial)return;failed=true;}
  next=Date.now()+10000;draw();
 }
 // While somebody looks at them, a file that arrives and a model that takes the card are seen by themselves.
 function tick(){
  clearTimeout(clock);if(!dialog.open)return;
  if(!document.hidden&&box.checkVisibility()){if(Date.now()>=next)void look();metricsNext=0;void refreshHardware();draw();}
  clock=setTimeout(tick,1500);
 }
 async function change(key,value){
  const name=style.value;saving=true;serial++;put('modelNote','');
  try{
   const r=await fetch(name?'/api/training/'+encodeURIComponent(name)+'/settings':'/api/models',{method:'POST',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({[key]:value})}),out=await r.json();
   if(!r.ok)throw Error(out.error||'請再試一次。');
   if(name)Object.assign(found.trainings.find(t=>t.name===name)??{},...pair.map(([,model,who,,thinks])=>({[who]:out.settings[model],[who+'_thinks']:out.settings[thinks]})));else found=out;
  }catch(e){put('modelNote','沒有存下。'+reason(e,'請再試一次。'));}
  finally{saving=false;serial++;next=0;draw();}
 }
 const say=text=>put('modelNote',text);
 for(const [id,key,who,,thinks] of pair){
  el(id).replaceChildren(...helperOptions());el(id).onchange=()=>void change(key,el(id).value);
  effortChoice(el(id+'Think'),{model:()=>el(id).value,chosen:id=>chosen()?.[who+'_thinks'][tagOf(id)],choose:(id,level)=>change(thinks,{[tagOf(id)]:level}),say});
 }
 // The same choice as in the conversation itself.
 if(LARGE.length){
  const there=el('talkModel'),here=el('modelTalk'),same=()=>{here.value=there.value;};
  here.replaceChildren(...[...there.options].map(o=>nameOption(o.text,o.value,34)));same();el('modelTalkRow').hidden=false;
  there.addEventListener('change',()=>{same();draw();});here.onchange=()=>{there.value=here.value;there.dispatchEvent(new Event('change'));};
  effortChoice(el('modelTalkThink'),{model:()=>here.value,chosen:id=>talkLevels.of(id),choose:(id,level)=>talkLevels.choose(id,level),say});
 }
 style.onchange=()=>{picked=style.value;put('modelNote','');draw();};
 for(const input of [helper,followCheck])input.addEventListener('change',()=>draw());
 el('modelMissing').onclick=()=>{el('modelFiles').scrollIntoView({block:'start'});const first=list.querySelector('[data-verdict=no]');if(first){first.tabIndex=-1;first.focus({preventScroll:true});}}; // What is missing stands first there.
 el('modelRelease').onclick=()=>el('gpuRelease').click();
 setTimeout(look,8000); // Once by itself, so that the button of the settings can tell that something is missing.
 return {open(){draw();void look();tick();},look:()=>void look(),say,choose:(key,value)=>void change(key,value)};
})();
