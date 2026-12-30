let requestNumber=0,applied=0, restoredDraft=false, listingTag=null, listingBody=null, pollingError=false;
// A timed look asks the server to hold its answer until something changes, for as long as the pause would have been.
async function poll(hold=0){
 clearTimeout(timer);
 const seq=++requestNumber,begun=Date.now();let quick=false;
 void refreshHardware();void loadOptions();
 try{
  const r=await fetch('/api/jobs',{cache:'no-store',headers:{...(listingTag?{'If-None-Match':listingTag,'X-NoctQ-Steps':'1',...(hold?{'X-NoctQ-Wait':String(hold/1000)}:{})}:{}),...noctqFolders.asks([studio.box('change').previous?.id,studio.box('change').wants?.id,studio.awaits()]),...noctqShared.asks()},signal:AbortSignal.timeout(5000+hold)});
  if(seq!==requestNumber||seq<=applied)return;
  if(!restoredDraft)await noctqShared.ready; // The first list needs to know what the box holds.
  const news=noctqShared.answered(r);
  quick=r.ok||r.status===304&&(news||hold>0&&Date.now()-begun>hold*.8);
  if(r.status!==304&&!r.ok)throw Object.assign(Error('讀取歷史失敗，請重新整理。'),{said:(await r.json().catch(()=>null))?.error});
  const supportsStyle=r.headers.get('X-NoctQ-Style-Fill')==='1';
  if(styleFillAvailable!==supportsStyle){
   styleFillAvailable=supportsStyle;el('styleDialog').dispatchEvent(new Event('style-capability'));
  }
  if(r.status===304&&listingBody===null)throw Error('沒有可重用的狀態快照。');
  const body=r.status===304?null:await r.text();if(seq!==requestNumber||seq<=applied)return;
  if(r.status===304||body===listingBody){
   if(r.status!==304)listingTag=r.headers.get('ETag');
   applied=seq;lastBoardRead=Date.now();draftBox.polled(seq);
   if(pollingError){pollingError=false;draw();}
   else if(busyAfter&&Date.now()>=busyAfter){busyAfter=0;setButton();}
   if(!reading&&data.analyzing&&data.vision?.stage!=='prompt')updateVisionProgress();
   return;
  }
  const next=JSON.parse(body);applied=seq;
  if(next.steps){ // Nothing but the running picture went on.
   const going=Object.entries(next.steps).map(([id,now])=>[data.jobs.find(j=>j.id===id),now]);
   lastBoardRead=Date.now();pollingError=false;for(const [j,now] of going)if(j)Object.assign(j,now);
   // Whoever asked for all of it in the meantime gets it next, and so does a page that does not have this picture.
   const all=listingBody===null||going.some(([j])=>!j);listingTag=all?null:r.headers.get('ETag');if(!all)listingBody='';
   studio?.sync(data);draw();return;
  }
  listingTag=r.headers.get('ETag');listingBody=body;pollingError=false;
  // Between two jobs of the line nothing is active for a moment. That is not the end.
  const finished=data.active&&!next.active&&!next.line?.length?next.jobs.find(j=>j.id===data.active&&['done','failed'].includes(j.status)):null;
  // Also one that waited a moment ago: it can start and end between two looks.
  const running=new Set([...data.jobs.filter(j=>['waiting','queued','running'].includes(j.status)),...lineNow()].map(j=>j.id)),ended=next.jobs.find(j=>running.has(j.id)&&['done','failed'].includes(j.status));
  if(data.active&&!next.active)settledAt=Date.now();
  if(!!next.active!==!!data.active){metricsNext=0;void refreshHardware();}
  const before=candidates;candidates=next.batch??null;
  for(const j of next.jobs)if(running.has(j.id)&&j.result&&studio.current()!==j.id)noctqWall.land(j);
  data=withOlder(next);dropViews();lastBoardRead=Date.now();window.noctqSizeChanged?.();studio?.sync(data);workflowInspector.sync();
  if(next.page&&!outdated&&next.page!==PAGE.page){outdated=true;tellOutdated();}
  if(ended){
   // rest: the others of its batch are drawn all the same.
   const stopped=wasStopped(ended),rest=!!before&&candidates?.id===before.id;
   if(!document.hasFocus())titleMark=ended.status==='done'?'✓ 完成 · ':'！ '+(stopped?'已停止':'失敗')+' · ';
   // Only on the page that sent it. Another one that is open has no words to get back.
   const sentAs=before?.ids?.includes(ended.id)?before.id:ended.id;if(ended.status==='failed'&&!stopped&&!rest&&sentWords.has(sentAs))giveBack(ended.id,sentAs);
   // The answer may still name the ended job as the running one.
   const goesOn=!candidates&&(next.active&&next.active!==ended.id||lineNow().length);
   if(goesOn&&stopped&&studio?.current()===ended.id)studio.source();
   island?.ended(ended,!!before,rest&&ended.status==='failed'&&!stopped);
  }
  noctqRepair.sync();
  if(before&&candidates&&before.current!==candidates.current){const j=data.jobs.find(x=>x.id===candidates.current);if(j)studio?.advance(before.current,j);}
  // The words wait for the end of the batch, also when its last picture succeeded, and when the next one of the line began at once.
  const lost=before&&candidates?.id!==before.id&&sentWords.has(before.id)&&data.jobs.find(j=>before.ids?.includes(j.id)&&j.status==='failed'&&!wasStopped(j));
  if(lost&&lost.id!==ended?.id)giveBack(lost.id,before.id);
  if(before&&candidates?.id!==before.id&&next.last_batch?.id===before.id){
   const {done:n,total,reason,failed=0}=next.last_batch;tellAway(reason?'整批沒有畫完':'整批畫好了',reason?'畫好 '+n+' / '+total+(n+failed>=total?' 張，'+failed+' 張沒有畫成。':' 張後停止。'):n+' 張候選都畫好了。');
   island?.series(next.last_batch);
  }
  if(finished && el('filter').value==='active'){
   el('filter').value=finished.status;noctqFolders.leave();
   maxRows=PAGE_ROWS;
   if(finished.status==='done')toast('已完成，已切到成品。');
  }
  if(!restoredDraft){restoredDraft=true;studio.rebase();if(!slots[0]&&artBefore&&!awayBase?.parts){takeOffLook();controls(true);}welcome();}else draftBox.polled(seq);
  draw();
 }catch(e){if(seq===requestNumber){const before=pollingError;pollingError=e.said||true;if(!before)setButton();}} // What the server said, or only that it is gone.
 finally{if(seq===requestNumber)showRuntime();const busy=data.active||lineNow().length||data.analyzing||reading||sending||Date.now()<busyAfter;const pause=busy?(document.hidden?3000:700):data.looking?.now||data.looking?.waiting?.length?1000:2400;if(seq===requestNumber&&(!document.hidden||busy))timer=setTimeout(()=>poll(document.hidden?0:pause),quick&&!document.hidden?60:pause);}
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!data.active&&!lineNow().length&&!data.analyzing)clearTimeout(timer);else void poll();});
el('reload').onclick=()=>{metricsNext=0;void poll();};el('search').oninput=el('filter').onchange=()=>{clearTimeout(endTimer);endTimer=0;maxRows=PAGE_ROWS;draw();};
el('more').onclick=()=>void goOn();
function seenBatch(b){try{localStorage.setItem('noctq.seenBatch',b.ended);}catch{}}
// Things a reload would otherwise hide: a stopped batch, images of a draft that an older version did not keep.
function welcome(){
 island?.welcome(data.last_batch);
 if(startDraft.images>0&&!slots[0]&&!studio.box().slots[0]){showNotice('上次草稿的圖片沒有存下來，請重新加入。提示詞與設定都還在。');save();}
}
async function bytes(f){const file=await pictureFile(f);return new Promise((ok,bad)=>{const r=new FileReader();r.onerror=bad;r.onload=()=>ok(String(r.result).split(',')[1]);r.readAsDataURL(file);});}
// Never retry a POST or infer success from idle time.
async function postCandidate(body){
  const r=await fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)});
  const j=await r.json();if(!r.ok)throw Error(j.error??'送出失敗，草稿仍在。');
  return accepted(j);
}
function accepted(j){
 busyAfter=Date.now()+(j.status==='waiting'?0:1200);
 if(j.status==='waiting')data.line=[...lineNow(),{id:j.id,text:asked(j),count:j.options?.line?.count??1}];
 else{data.active=j.id;data.redrawing=null;}
 data.jobs=[j,...data.jobs.filter(x=>x.id!==j.id)];data.recent++;listingTag=null;listingBody=null;
 return j;
}
// The picture of the moment comes to its end, and the ones after it are dropped.
async function stopRest(){
 const key=candidates?.current;if(!key)return;
 try{
  const r=await fetch('/api/stop',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({key,scope:'rest'})});
  const answer=await r.json();if(!r.ok)throw Error(answer.error||'沒有確認。');
  toast('這張完成後就停止，後面的不再生成。');
 }catch(e){toastError('沒有停止後續。'+reason(e,'請再試一次。'));}
 finally{listingTag=null;listingBody=null;void poll();}
}
window.addEventListener('pageshow',e=>{if(e.persisted){setButton();void poll();}});
el('form').onsubmit=async e=>{
 e.preventDefault();if(submit.disabled)return;
 const text=effectiveEdit();if(!text&&!wordless()){err('請先填提示詞。');return}
 if(draftBox.waiting()){err(NOT_HERE);return;}
 if(!testSeed.validity.valid){reveal(testSeed);testSeed.reportValidity();return;}
 if(!countNow()){reveal(quantity);quantity.reportValidity();return;}
 const total=countNow(),spot=regionFile?baseSize():null;
 const revision=composerRevision,restoreAtSubmit=restoreRequest,kind=studio.kind(),box=draftBox.of(kind);
 if(finger.matches)prompt.blur(); // The keyboard goes, and the picture is seen.
 sending=true;dropAhead();setButton();err();hideNotice();if(!outdated&&!el('toast').classList.contains('failed'))hideToast(); // What it says was about the words that go now, unless the page is an old one.
 const after=noctqChain.after(),raw=prompt.value.trim(),typed=intent!=='style'&&desktopRoleText?desktopRoleText(raw):raw;let left=false;
 try{
  const mode=intent,used={slots:[...slots],region:regionFile,size:size.value,backdrop},base=slots[0]?baseSize():null;
  const details=writesDetails();
  let body=await draftBody(text);
  if(details)body=withLength(withHelper({...body,expand:true}));
  else if(used.slots[0]&&text&&followCheck.checked&&redrawCheck.checked)body=withLength(withHelper(body)); // for a second picture, if the check asks for one
  if(typed!==body.prompt&&typed.length<=limits.prompt)body.typed=typed;
  if(after)body.after=after;
  if(total>1){body.count=total;if(details&&usesText()&&varyWords.checked)body.vary=true;}
  body=noctqRepair.ask(withSteps(withFollow(withKeepWarm(body,Number(keepWarm.value))),turboNow()));
  await box.named();const ends=box.box.leave();left=true;if(ends)body.draft=ends; // The job itself ends this sentence on the workbench.
  const j=await postCandidate(body).catch(e=>{reuse=null;throw e;});
  if(j.reference_url){reuse={id:j.id,...used};noctqChain.sent(used.slots[0],j.id);if(used.region)noctqChain.circled(used.region,el('regionReach').checked,spot);}
  sentWords.set(j.id,{kind,text:raw,written,art,size:size.value,backdrop,quantity:String(total),slots:[...used.slots],region:used.region,revision,seed:noctqChain.lentNow()?testSeed.value:'',base});noctqChain.spent();
  const waits=j.status==='waiting';
  if(total>1&&!waits)candidates=data.batch={id:j.id,ids:[j.id],total,done:0,left:total-1,current:j.id};
  if(total>1)quantity.value='1';
  // Whoever went to another place meanwhile stays there. What was sent leaves its box all the same.
  const here=kind===studio.kind(),newerDraft=revision!==(here?composerRevision:studio.box(kind).revision)||restoreAtSubmit!==restoreRequest;
  if(!newerDraft&&!here){studio.lay({text:'',written:null,...(text?{}:{size:'',backdrop:''}),...noctqHow.left(used.slots[0])});artPicked=false;box.rests(false);controls(true);save();if(waits)linedUp();}
  else if(!newerDraft){
   const hold=!!(mode==='edit'&&slots[0]&&j.reference_url&&studio?.onDraft());
   // Pictures, mask and style stay, so a second instruction works on the same material.
   if(!text){size.value='';backdrop='';} // a second click must not repeat a job that needs no words
   // The style stays: the next edit keeps it, and so does the next new picture.
   artPicked=false;if(art.anew){const {anew,...rest}=art;art=rest;}restyled=used.slots[0]&&!text?{slot:used.slots[0],art}:null;
   el('wideDone').click();prompt.value='';noctqHow.spent();box.rests();controls(true);save();if(!waits){studio?.show(j,true,hold);if(total>1)studio?.gather(j);} // The whole screen for the words has nothing more to show.
  }
  left=false;box.box.left(true,newerDraft);
  el('search').value='';el('filter').value='all';draw();
  if(newerDraft)toast('上一筆已送出，目前草稿已保留。');else if(waits&&here){studio?.make(false);linedUp();}
 }catch(e){if(left)box.box.left(false);err(reason(e,'無法確認是否已送出，請先看圖庫再決定是否重送。草稿仍在。'),true);}
 finally{sending=false;setButton();poll();}
};
