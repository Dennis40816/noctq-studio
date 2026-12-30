let releasing=false;
el('gpuRelease').onclick=async()=>{
 if(releasing)return;releasing=true;showRuntime();
 try{
  const r=await fetch('/api/gpu-release',{method:'POST',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:'{}'});
  const reply=await r.json();if(!r.ok)throw Error(reply.error||'沒有釋出顯卡，請稍後再試。');
  if(hardware){hardware.lease=reply.lease;hardware.at=Date.now();}
  toast(reply.lease?.mine?'顯卡仍在使用中，請稍後再試。':'已釋出顯卡。下次使用會重新載入模型。');
 }catch(e){toast(e.name==='TimeoutError'?'等候釋出逾時，請查看顯卡狀態。':e.message);}
 finally{releasing=false;metricsNext=0;showRuntime();void refreshHardware();}
};
// Ollama unloads the model and goes on running. A reading from before that still names it, so it does not count any more.
let freeing=false,outsideGone=0;
const outsideNow=()=>hardware?.outside&&!(Date.parse(hardware.sampled_at)<outsideGone)?hardware.outside:null;
async function freeOutside(){
 if(freeing)return;freeing=true;showRuntime();
 try{
  const r=await fetch('/api/gpu-release',{method:'POST',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:'{"outside":true}'});
  const reply=await r.json();if(!r.ok)throw Error(reply.error||'它沒有讓出顯卡，請稍後再試。');
  if(reply.released)outsideGone=Date.now();
  toast(reply.released?'已讓出顯卡。Ollama 沒有被關閉。':'它還在回答，答完就會讓出。');
 }catch(e){toastError(reason(e,'請稍後再試。'));}
 finally{freeing=false;metricsNext=0;showRuntime();void refreshHardware();}
}
el('outsideFree').onclick=freeOutside;
// The note about the memory is one line. A press shows the rest of it, and it can be put away until the memory runs out again. The round button keeps its sign.
let memoryRead=false;
el('memoryMore').onclick=()=>el('memoryMore').setAttribute('aria-expanded',String(el('memoryMore').getAttribute('aria-expanded')!=='true'));
el('memoryClose').onclick=()=>{memoryRead=true;el('memoryNote').hidden=true;};
let loud=false; // The card works hard. It takes more to become so than to stay so, or the word would change to and fro.
// A button that is pressed keeps the focus while it waits. When it goes away, the card gets the focus, so nobody has to begin at the top again.
function cardButton(id,gone,waits){
 const b=el(id);if(gone&&!b.hidden&&document.activeElement===b)el('isleCard').focus({preventScroll:true});
 b.hidden=gone;b.setAttribute('aria-disabled',String(waits));
}
function showRuntime(){
 renderStop();
 const current=data.jobs.find(j=>j.id===data.active);
 const stale=pollingError||!lastBoardRead||Date.now()-lastBoardRead>10000;
 const meter=el('stageBar');
 meter.hidden=stale||current?.status!=='running'||!Number.isInteger(current.total)||current.total<=0||
  !Number.isInteger(current.step)||current.step<0||current.step>current.total;
 if(!meter.hidden){meter.max=current.total;meter.value=current.step;}
 const vision=data.vision?.stage;
 const centered=(occupied()||!!data.redrawing&&studio?.current()===data.redrawing)&&!el('canvasPhoto').hasAttribute('src')&&(studio?.waitsFor(data.active)??true);
 el('canvasWaiting').hidden=!centered;
 if(centered)shapeWaiting(current,meter);
 showStep(stale?null:current,centered);
 renderReel();
 const step=!meter.hidden?current.step+' / '+current.total:'';
 const stage=translatingStyle?'整理中文對照':vision==='prompt'?(data.vision?.task==='style'?'風格補寫':data.vision?.task==='write'?'補寫畫面細節':'整理提示詞'):visionStages[vision]||'等待讀圖服務回報';
 const time=t=>new Date(t).toLocaleTimeString('zh-TW',{hour12:false});
 const sampleTime=Date.parse(hardware?.sampled_at);
 const sample=!stale&&Number.isFinite(sampleTime)&&Math.abs(Date.now()-sampleTime)<25000?hardware:null;
 const q=sample?.queue;
 const put=(id,value)=>{const x=el(id);if(x.textContent!==value)x.textContent=value;};
 const phase=splitStage(current?.stage),lease=stale?null:leaseView(hardware?.lease,Math.floor((Date.now()-hardware?.at)/1000));
 document.title=(stale?'離線 · ':data.active?(step?step.replaceAll(' ','')+' · ':'處理中 · '):titleMark)+pageTitle;
 put('runtimeTime',stale&&lastBoardRead?'最後回報 '+time(lastBoardRead):sample?'更新於 '+time(sampleTime):lastBoardRead?'工作台回報 '+time(lastBoardRead):'尚未連線');
 if(!stale)samplingEstimate(current,Date.now()); // It keeps the countdown, which the island shows.
 if(centered)put('canvasAsked',current?asked(current):'');
 const namesInUse=q?.models||[];
 const mine=!!data.active||!!data.analyzing||reading||assisting||sending;
 // The card reading trails the job list by a few seconds.
 const settling=Date.now()<settledAt+8000&&hardware?.lease?.mine!==false;
 const checking=!mine&&!stale&&!!data.looking?.now;
 const held=!mine&&!checking&&lease&&!lease.idle&&!lease.canRelease&&!(hardware.lease.mine&&hardware.lease.task==='talk')?lease.text:'',elsewhere=!mine&&!checking&&!settling&&(!!held||!!q?.running&&!lease?.canRelease);
 const idle=!stale&&!data.active&&!mine&&!checking&&!elsewhere;el('runtimeState').ariaHidden=idle?'true':null; // Nobody has to hear that nothing happens.
 put('runtimeState',stale?(lastBoardRead?'連不上工作台，正在重連':'連線中'):data.active?(data.redrawing?'補畫中：':'')+(plainStage(phase.title)||'任務處理中'):
  data.analyzing||reading||assisting?stage:sending?'送出中':checking?'看圖核對中':elsewhere?held.replace(/，已 [^）]*|（已[^）]*）/g,'')||'顯卡使用中':'工作台閒置'); // It is read out, so it counts no seconds.
 const soon=!hardware&&!cardSilent&&!pollingError,numbers=cardNumbers(sample,soon);
 const loaded=sample?.loaded??[];
 // Somebody can use the card without standing in our line. Just after a picture the reading is still about the picture.
 loud=!data.active&&hardware?.lease?.state!=='busy'&&Date.now()>=settledAt+8000&&(numbers.use.share??0)>=(loud?.3:.6);const outside=stale?null:outsideNow(),strange=loud&&!!lease?.idle&&!outside;
 put('leaseLine',strange||!lease&&!soon?'沒有回報誰在用顯卡':lease?lease.idle&&loaded.length?'':lease.text:'正在讀取顯卡狀態…');put('leaseModel',lease?.model||(loaded.length?'還留著的模型：'+loaded.join('、'):''));el('isleCard').classList.toggle('idle',!!lease?.idle&&!loaded.length&&!strange);
 cardButton('gpuRelease',!lease?.canRelease||!!data.active||!!data.analyzing,releasing);
 put('outsideLine',outsideText(outside,!!hardware?.lease?.mine&&hardware.lease.state!=='free'));el('outsideLine').hidden=!outside;
 cardButton('outsideFree',!outside?.model,freeing);
 put('flowModels',[data.active?PAGE.unet||'':'',...(data.active?[]:namesInUse)].filter(Boolean).map((n,i)=>(i?'':'使用的模型：\n')+n.replace(/\.safetensors$/,'')).join('\n'));
 for(const [id,x] of [['gpu',numbers.use],['vram',numbers.vram],['ram',numbers.ram]]){put(id+'Readout',x.text);el(id+'Bar').hidden=x.share===null;el(id+'Bar').value=x.share??0;}
 const memory=sample?.memory;el('ramReadout').classList.toggle('low',!!memory?.low);
 put('ramLeft',numbers.ram.share===null?'':'電腦記憶體還能用 '+(memory.free_mib/1024).toFixed(1)+' GB。改圖時留 8 GB 以上比較順。');
 if(!memory?.low)memoryRead=false;el('memoryNote').hidden=!memory?.low||memoryRead;
 put('memoryText',memory?.low?'電腦記憶體只剩 '+(memory.free_mib/1024).toFixed(1)+' GB，生圖會變慢。其他程式也可能出錯。關掉不用的大程式就會恢復。':'');
 put('hardwareLabel',numbers.name);
 put('runtimeQueue',!q?'讀不到目前的工作':q.running||q.pending?'正在處理 '+q.running+' 件，等候 '+q.pending+' 件':'本工作台目前沒有工作');
 put('runtimeLoaded',sample?.loaded?.length?'語言模型留在顯存：'+sample.loaded.join('、'):'');
 talk?.tick();
 island?.look({card:{share:numbers.vram.share,busy:loud||(lease?hardware.lease.state==='busy'||!!q?.running&&!lease.canRelease:!!q?.running),kept:hardware?.lease?.state==='warm'&&!!lease||loaded.length>0,known:!!lease,soon,warned:!!outside}});
}
// The waiting sheet has the shape of the picture to come and brightens with every step.
function waitShape(job){const known=job&&island?.shape(job);if(known)return known.w/known.h;const options=job?.options??{},text=presets[options.preset]?.text,[w,h]=options.size??options.extend?.split(':').map(Number)??(job?.reference_url?null:ownSize(options.aspect,ownLimits)??text?.[options.aspect||'16:9'])??[16,9];return w/h;}
function shapeWaiting(job,meter){
 const sheet=el('canvasWaiting').style;
 sheet.setProperty('--shape',String(waitShape(job)));sheet.setProperty('--done',String(meter.hidden?0:meter.value/meter.max));
}
// The newest step, blurry and small. It grows where the finished picture will stand. The numbers are on the island.
function showStep(job,centered){
 const from=job?.status==='running'&&job.preview>0?'/api/preview/'+job.id+'?n='+job.preview:'';
 const [sheet,corner]=[el('canvasWaiting'),el('stepCorner')].map(x=>x.querySelector('img'));
 for(const [picture,wanted] of [[sheet,centered],[corner,!centered&&studio?.waitsFor(job?.id)!==false]]){
  const src=wanted?from:'';
  if((picture.getAttribute('src')??'')===src)continue;
  if(src)picture.src=src;else{picture.removeAttribute('src');picture.hidden=true;}
 }
 el('stepCorner').hidden=corner.hidden;
 // The change of a picture grows in its place: over it when the step shows the same frame, else small in the corner. A thin line at its edge says how far it is.
 const part=job?.status==='running'&&job.total>0?job.step/job.total:0,line=el('growLine');line.hidden=!part||studio?.waitsFor(job?.id)===false;
 el('canvasSurface').style.setProperty('--done',String(part));studio?.setOut();
}
for(const picture of document.querySelectorAll('.step-picture')){
 picture.onload=()=>{
  picture.hidden=false;const corner=el('stepCorner');if(!corner.contains(picture))return;
  const j=data.jobs.find(x=>x.id===data.active),base=el('canvasPhoto');
  corner.classList.toggle('whole',!j?.options?.region_mask&&base.naturalWidth>0&&Math.abs(picture.naturalWidth/picture.naturalHeight/(base.naturalWidth/base.naturalHeight)-1)<.03);corner.hidden=false;
 };
 picture.onerror=()=>{picture.hidden=true;};
}
el('canvasWaiting').onclick=()=>island?.open();
async function refreshHardware(){
 if(document.hidden||metricsBusy||Date.now()<metricsNext)return;
 metricsBusy=true;const begun=Date.now();
 try{
  const response=await fetch('/api/gpu-status',{cache:'no-store',signal:AbortSignal.timeout(4500)});
  if(!response.ok&&response.status!==404)throw Error();
  hardware=response.ok?await response.json():null;if(hardware)hardware.at=Date.now();if(hardware?.lease?.task==='train'&&hardware.lease.mine)trainingRuns();
  const quiet=!data.active&&!data.analyzing&&!reading&&el('talk').hidden&&(leaseView(hardware?.lease)?.idle??true);
  cardSilent=!hardware;metricsNext=response.status!==404&&island?.isOpen()?begun+900:Date.now()+(response.status===404?30000:quiet?10000:1600);
 }catch{ // One reading that got lost changes nothing. The last one counts until it is as old as showRuntime() allows.
  if(!(Date.now()-hardware?.at<25000)){hardware=null;cardSilent=true;}metricsNext=island?.isOpen()?begun+900:Date.now()+3500;
 }
 finally{metricsBusy=false;showRuntime();window.noctqSizeChanged?.();}
}
// The page of the island shows the card, and has a clock of its own for it. It reads the card every second, and its seconds go on while an answer is late.
let cardClock=0;
function watchCard(){
 clearTimeout(cardClock);if(!island?.isOpen())return;
 cardClock=setTimeout(watchCard,1100-Date.now()%1000); // Just after the full second, or the time shown would skip one now and then.
 if(!document.hidden){void refreshHardware();showRuntime();}
}
// Windows shows it, only while this page is not in front. It may appear on a locked screen, so it names no prompt and no style.
const canTell=()=>'Notification' in window&&Notification.permission==='granted';
function askToTell(){if('Notification' in window&&Notification.permission==='default')void Notification.requestPermission();}
function tellAway(title,body,open){
 if(document.hasFocus()||!canTell())return;
 try{const n=new Notification(title,{body,icon:'/static/icon.svg',tag:'noctq',renotify:true});n.onclick=()=>{window.focus();n.close();open?.();};}catch{} // Android allows it only from a service worker.
}
const pageTitle=document.title;let titleMark='';
window.addEventListener('focus',()=>{if(titleMark){titleMark='';showRuntime();}});
// The reason of one that did not come out was on the screen: on the canvas, in its details, or in the list of them.
const failureRead=id=>failures.has(id)||studio?.current()===id&&!el('canvasNext').hidden&&el('history').hidden&&!studio.onWall();
