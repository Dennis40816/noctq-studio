'use strict';
// 怎麼畫的: one place for all the words of a picture and for how it came about. Captions, the island and the menus lead here. The ids run from oldest to newest.
window.noctqRead=(()=>{
 const dialog=el('readDialog'),body=el('readBody'),back=el('readBack'),extras=el('readExtras');
 const jobOf=id=>id?data.jobs.find(j=>j.id===id)??data.trash?.find(j=>j.id===id):null;
 let ids=[],at=0,timer=0,batch='',returnTo=null,requestKey='',start=null,fromNewest=false; // fromNewest: single pictures are counted as in the large view, where the newest is the first
 const current=()=>jobOf(ids[at]);
 const put=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
 function show(figure,src,says){
  const box=el(figure),img=box.querySelector('img');box.hidden=!src;
  if(src&&img.getAttribute('src')!==src)img.src=src;
  put(box.querySelector('figcaption'),says);img.alt=says;
 }
 function panel(open){extras.hidden=!open;el('readMore').setAttribute('aria-expanded',String(open));}
 // Beside each heading stand the signs for its words. They are made anew only when the words or their writing state change.
 function signs(row,part){
  const head=el(row).querySelector('.words-head'),look=JSON.stringify(part??null);if(head.dataset.look===look)return;head.dataset.look=look;
  head.querySelectorAll('button').forEach(b=>b.remove());if(part)head.append(...noctqWords.deeds(part));
 }
 const fold=(id,name,text)=>{const box=el(id);box.hidden=!text;if(name)put(box.querySelector('summary'),name);put(box.querySelector('p'),text||'');};
 const looked=()=>[...document.querySelectorAll('#readWay [data-looked]')].at(-1);
 // What the job knows by itself stands at once, also for a picture from the time before there was a record. The record only adds to it.
 function drawWay(j,said,main,later){
  const o=j?.options??{},r=j?.result,{steps,state}=noctqRecord.of(j,()=>{if(dialog.open)draw();}),sent=lastOf(steps,'sent'),kept=state==='here';
  const avoid=typeof o.negative==='string'?o.negative.trim():'',fate=recordChoice(steps,'avoid');
  el('readAvoidRow').hidden=!avoid;put(el('readAvoid'),avoid);put(el('readFate'),fate?[fate.is,fate.why].filter(Boolean).join('，')+'。':'');el('readFate').hidden=!fate;
  const style=o.style;el('readStyleRow').hidden=!style?.name;
  if(style?.name){put(el('readStyleName'),style.name+(style.lora&&Number.isFinite(style.strength)?'，強度 '+style.strength:'')+(o.kept?'，只沿用':''));put(el('readStyle'),style.text||'這個畫風沒有文字，只用 LoRA。');}
  const written=saysWritten(steps);put(el('readWritten'),written);el('readWritten').hidden=!written;
  const text=sent?.text??(r||o.sent?sentText(j):''),beside=text?sentBeside(text,said,main):[],same=text.trim()===main.trim();
  el('readSentRow').hidden=!text;
  put(el('readBeside'),!text?'':same?'和上面的字一樣。':beside.length?'工作台多加了：'+beside.join('，'):'和上面的字有一點不同。');
  put(el('readDrawn'),saysDrawn(sent??(r?{steps:r.steps,sampler:o.sampler,schedule:o.schedule,size:r.size,seed:r.seed??o.seed,loras:style?.lora?[{file:style.lora,strength:style.strength??1}]:[]}:null),!!(r?.turbo??o.turbo),r?.size,!j?.reference_url));
  el('readSentAll').hidden=!text||same;put(el('readSent'),text);
  fold('readLead',sent?.lead?'前 '+sent.lead.steps+' 步只看這段字':'',sent?.lead?.text);
  fold('readNegative','',(sent?sent.negative??'':typeof r?.negative==='string'?r.negative:'').trim());
  // The decisions say most of this already when there is a record.
  const notes=[...(o.notes??[]),...kept?[]:[o.missed?.length?'這張是補畫的。第一張沒有照做：'+o.missed.join('、')+'。':o.round===0?(o.broken==='unchanged'?'第一張看不出有改動':'第一張是壞的')+'，所以換種子重畫了這張。':'',o.unwritten,o.write_note,o.same_note,seedNote(o)],r?.extended?.kept?'只補了外圍，中間是原圖的像素。':''].filter(Boolean).join('\n');
  put(el('readNotes'),notes);el('readNotes').hidden=!notes;
  noctqRecord.draw(el('readWay'),j?.id??'',wayRows(steps,later?'':main));
  el('readWayRow').hidden=!j||j.status==='waiting'&&!steps.length&&!notes;
  put(el('readWayNone'),state==='failed'?'過程沒有讀到。':state==='none'&&(r||j.status==='failed')?'這張沒有留下過程紀錄。':'');el('readWayNone').hidden=!el('readWayNone').textContent;
  el('readWayAgain').hidden=state!=='failed';
  // What the check did not see stands at the top, right below what was asked for. A press leads to what the check says about it.
  const gone=missedPoints(j),line=el('readMissed');line.hidden=!gone.length;put(line,'沒畫出來：'+gone.join('、'));line.disabled=!looked();
 }
 function draw(){
  // A slot can acquire its own job while the reader stays open.
  const first=ids.find(Boolean);if(!batch&&ids.includes('')&&data.batch?.ids.includes(first))batch=data.batch.id; // It waited in line, and has begun.
  const series=batch&&[data.batch,data.last_batch].find(b=>b?.id===batch);
  if(series)ids=ids.map((id,i)=>id||series.ids[i]||'');
  const j=current(),any=j||ids.map(jobOf).find(Boolean),many=ids.length>1;
  const o=j?.options??{},waiting=!j||j.status==='waiting',lost=j?.status==='failed';
  const later=!lost&&!o.expanded&&(waiting||!!o.expand);
  const automatic=o.refine||o.extend_only||o.cutout_only||o.style_only;
  const inLine=any?.status==='waiting',over=!j&&many&&!inLine&&!ids.some(id=>id&&data.batch?.ids.includes(id));
  // The words of a picture that has no job yet. A large model writes them for all of them at once. The same words for all are those of the first one.
  const own=j||over?'':inLine?any.options?.line?.words?.[at-1]?.prompt:series?.words?.[at-series.ids.length]??(series&&!series.vary&&any?.options?.expanded?any.prompt:'');
  const more=!!any?.options?.expand||!!any?.options?.typed,said=any?asked(any).trim():'';
  // The words of this one are written right now, so they are read here as they come.
  const runs=data.jobs.find(x=>x.id===data.active),set=data.batch,does=runs&&(runs===j||set&&set.id===batch)?doing(runs):null,live=does?.pen>=0&&(!set||does.pen===(j?set.ids.indexOf(j.id):at))?does:null;
  const sent=(live?live.words(live.pen):o.style_only&&o.style_details||j?.prompt||own||'').trim();
  const main=later&&!own&&!live?said:sent||said,both=!!said&&!!sent&&(!later||!!own||!!live)&&!automatic&&said!==sent;
  put(el('readTitle'),(fromNewest?ids.length-at:at+1)+' / '+ids.length);
  const step=j?.status==='running'&&j.preview>0?'/api/preview/'+j.id+'?n='+j.preview:'';
  show('readBase',any?.reference_thumb_url||any?.reference_url||'','底圖');
  show('readNow',j?.result?(j.result.thumb_url?j.result.thumb_url+'?w=640':j.result.url):step,step?'正在畫':'畫好的圖');
  el('readPictures').hidden=el('readBase').hidden&&el('readNow').hidden;
  const status=lost?wasStopped(j)?'已停止，沒有畫完。':'沒畫成：'+(j.error||'沒有回報原因。'):
   live?[live.says,live.far,live.again].filter(Boolean).join(' · '):over?'這張沒有畫。這是你寫的字。':own||waiting&&!later?'等待中。':waiting?'等待中。這是你寫的字，輪到時'+(more?'會先補寫再畫。':'照它畫。'):later?'正在補寫，這是你寫的字。':'';
  const kind=automatic?kindName(j??any):!sent?'':sent===said?'照你寫的字畫':'補寫後的，共 '+sent.length.toLocaleString()+' 字';
  el('readAskedRow').hidden=!both;
  const key=JSON.stringify([said,sent,both,main,missedPoints(j)]);
  if(key!==requestKey){
   requestKey=key;
   if(both)showRequest(el('readAsked'),j,said);
   if(main&&main===said)showRequest(el('readText'),j,main);
   else el('readText').textContent=main||'這張沒有字。';
  }
  const heading=el('readKind');
  put(heading,status&&both&&!live?status+' '+kind:status||kind);heading.hidden=!heading.textContent;heading.classList.toggle('error',!!lost&&!wasStopped(j));
  el('readPrev').hidden=el('readNext').hidden=!many;el('readPrev').disabled=!at;el('readNext').disabled=at>=ids.length-1;
  el('readShow').disabled=!j;el('readEdit').disabled=!j?.result||!!j.archived_at||!!j.missing;
  el('readDiagnose').hidden=!window.noctqDiagnose;el('readDiagnose').disabled=!j||!!j.archived_at;el('readAll').disabled=!main;
  el('readAgain').hidden=!!any?.options?.refine;el('readAgain').disabled=!any;
  // A future slot shares the request, never another picture's expansion.
  noctqWords.show(!j&&any?own?{...any,prompt:own,options:{...any.options,expanded:true,expand:false,typed:said}}:{...any,prompt:said,options:{...any.options,expanded:false,expand:more}}:j);
  const parts=noctqWords.parts;signs('readAskedRow',both?parts[0]:null);signs('readTextRow',both?parts.at(-1):parts[0]??(main?{name:'送出的',text:main,mark:{text:main}}:null));
  drawWay(j,said,main,later);
 }
 function select(index){
  if(index<0||index>=ids.length)return;
  at=index;panel(false);noctqWords.reset();requestKey='';draw();body.scrollTop=0;
  if(document.activeElement?.disabled)back.focus({preventScroll:true});
 }
 function open(list,id,place=-1,down=false){
  ids=list.length?list:[id];fromNewest=down;
  batch=ids.includes('')&&ids.some(x=>x&&data.batch?.ids.includes(x))?data.batch.id:'';
  select(place>=0&&place<ids.length?place:Math.max(0,ids.indexOf(id)));
  if(!dialog.open){
   if(finger.matches&&isField(document.activeElement))document.activeElement.blur();
   dialog.showModal();body.scrollTop=0; // A closed dialog has no scroll box to reset.
  }
  clearInterval(timer);timer=setInterval(draw,1000);
 }
 function from(job){
  if(!job)return;
  // Free the large viewer for a tap or a pinch here. Back returns to the view that opened us.
  if(imagePreview.open){
   if(!dialog.open){
    const trigger=previewTrigger,list=previewList,details=detailsSheet.open;
    returnTo=()=>{openImagePreview(jobOf(job.id)??job,trigger,list,null);if(details)showDetails();};
   }
   detailsSheet.close();imagePreview.close();
  }
  if(dialog.open&&ids.includes(job.id)){
   if(ids[at]!==job.id)select(ids.indexOf(job.id));
  }else{
   const family=familyOf(job),place=placeOf(job);
   const group=()=>data.jobs.filter(x=>familyOf(x)===family&&placeOf(x)===place&&!x.archived_at).map(x=>x.id).reverse();
   const members=job.archived_at?[job.id]:group(),series=job.archived_at?null:seriesOf(job);
   const size=job.archived_at?1:groupAt(family,place);
   const inLine=job.status==='waiting'?job.options?.line?.count??1:1;
   if(inLine>1)open(Array.from({length:inLine},(_,i)=>i?'':job.id),job.id);
   else if(series?.total>1&&(size<=1||series.key===data.batch?.id)){
    open(Array.from({length:series.total},(_,i)=>series.ids[i]??''),job.id);
   }else{
    // A standalone picture follows the same strip as the canvas, within its folder.
    const alone=job.result&&!job.archived_at&&!job.missing&&size<=1&&members.length===1;
    open(alone?studio.pictures(place).map(x=>x.id).reverse():members,job.id,-1,!!alone);
    if(size>members.length){
     const opened=ids;
     void wholeFamily(family,place).then(()=>{
      if(!dialog.open||opened!==ids)return;
      const here=ids[at],all=group();if(!all.includes(here))return;
      ids=all;at=ids.indexOf(here);draw();
     }).catch(e=>toastError(reason(e,'請稍後再試。')));
    }
   }
  }
  panel(false);
 }
 // Actions that leave the picture also leave the views below the reader.
 function leave(){
  if(!dialog.open)return;
  returnTo=null;dialog.close();island?.close();studio.library(false);studio.info(false);
  for(const d of document.querySelectorAll('.batch-dialog[open],#diagnoseDialog[open]'))d.close();
 }
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  clearInterval(timer);start=null;ids=[];noctqWords.reset();noctqRecord.reset();
  const restore=returnTo;returnTo=null;restore?.();
 });
 for(const [id,name,path] of [
  ['readBack','返回','M20 12H4m7-7-7 7 7 7'],['readPrev','上一張','M15 5l-7 7 7 7'],['readNext','下一張','M9 5l7 7-7 7'],
  ['readDiagnose','診斷','M3 12h4l2.500-6 5 12 2.500-6h4'],
  ['readEdit','改這張','M4 20h4L19 9l-4-4L4 16zM13 7l4 4'],['readMore','更多','M5 12h.1M12 12h.1M19 12h.1']
 ])setIcon(el(id),name,path);
 named(el('readShow'),'看圖','M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9v.01','看圖');
 named(el('readAll'),'複製全部','M9 9h11v11H9zM5 15H4V4h11v1','複製全部');
 back.onclick=()=>dialog.close();
 el('readPrev').onclick=()=>select(at-1);el('readNext').onclick=()=>select(at+1);
 dialog.addEventListener('keydown',e=>{
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();select(at+(e.key==='ArrowLeft'?-1:1));}
 });
 el('readMore').onclick=()=>panel(extras.hidden);
 el('readEdit').onclick=()=>{const j=current();leave();studio.change(j);};
 // The words, what must not appear, the style, the steps and the seed go back into the box. Nothing is sent.
 el('readAgain').onclick=()=>{const j=current()||ids.map(jobOf).find(Boolean);leave();redo(j);};
 el('readDiagnose').onclick=e=>noctqDiagnose.open(current(),e.currentTarget,null);
 el('readWayAgain').onclick=()=>{noctqRecord.reset();draw();};
 el('readMissed').onclick=()=>{const row=looked();if(!row)return;
  const go=()=>{row.scrollIntoView({block:'start'});row.querySelector('summary')?.focus({preventScroll:true});}; // A row gets its text only when it opens, and there is no room to scroll before that.
  if(row.open)go();else{row.addEventListener('toggle',go,{once:true});row.open=true;}
 };
 el('readShow').onclick=e=>openImagePreview(current(),e.currentTarget,Object.assign(()=>ids.map(jobOf).filter(Boolean),{fromNewest}));
 el('readAll').onclick=()=>{
  const all=[...noctqWords.parts.map(p=>[p.name,p.text]),['不要出現',el('readAvoidRow').hidden?'':el('readAvoid').textContent],['實際送出',el('readSentAll').hidden?'':el('readSent').textContent]].filter(p=>p[1]);
  void copy(all.length>1?all.map(([name,text])=>name+'：\n'+text).join('\n\n'):all[0]?.[1]??el('readText').textContent,'已複製這張全部的字。');
 };
 const pictures=()=>ids.map(jobOf).filter(j=>j?.result).reverse();
 el('readNow').querySelector('button').onclick=e=>{
  const [one,...rest]=largeOf(e.currentTarget.querySelector('img'));
  if(/^\/api\/preview\//.test(new URL(one.result.url,location.href).pathname)){
   const shape=island?.shape(current());one.title='正在畫';if(shape?.exact)one.result.size=[shape.w,shape.h];
  }
  openImagePreview(one,...rest);
 };
 el('readBase').querySelector('button').onclick=e=>{
  const base={...largeOf(e.currentTarget.querySelector('img'))[0],title:'底圖',created:''};
  openImagePreview(base,e.currentTarget,()=>[...pictures(),base]);
 };
 // windows.js handles downward pulls. A pinch or a vertical scroll is never a page turn.
 body.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null;},{passive:true});
 // Consume only a horizontal move so the next tap is not spent stopping a scroll.
 body.addEventListener('touchmove',e=>{
  if(!start||!e.cancelable||e.touches.length!==1)return;
  const t=e.touches[0],x=Math.abs(t.clientX-start.clientX),y=Math.abs(t.clientY-start.clientY);
  if(x>6&&x>2*y)e.preventDefault();
 },{passive:false});
 body.addEventListener('touchcancel',()=>{start=null;},{passive:true});
 body.addEventListener('touchend',e=>{
  if(!start||!e.changedTouches.length)return;
  const x=e.changedTouches[0].clientX-start.clientX,y=e.changedTouches[0].clientY-start.clientY;start=null;
  if(Math.abs(x)>60&&Math.abs(x)>2*Math.abs(y))select(at-wayOf(x));
 },{passive:true});
 return Object.freeze({open,from,leave,pictures});
})();
