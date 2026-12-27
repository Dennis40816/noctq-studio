'use strict';
// One reader for captions, the island and picture information. The ids run from oldest to newest.
window.noctqRead=(()=>{
 const dialog=el('readDialog'),body=el('readBody'),back=el('readBack'),choices=el('readChoices'),extras=el('readExtras');
 const jobOf=id=>id?data.jobs.find(j=>j.id===id)??data.trash?.find(j=>j.id===id):null;
 let ids=[],at=0,timer=0,batch='',returnTo=null,requestKey='',start=null,fromNewest=false; // fromNewest: single pictures are counted as in the large view, where the newest is the first
 const current=()=>jobOf(ids[at]);
 const put=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
 function show(figure,src,says){
  const box=el(figure),img=box.querySelector('img');box.hidden=!src;
  if(src&&img.getAttribute('src')!==src)img.src=src;
  put(box.querySelector('figcaption'),says);img.alt=says;
 }
 function panel(which){
  choices.hidden=which!==choices;extras.hidden=which!==extras;
  el('readUse').setAttribute('aria-expanded',String(!choices.hidden));
  el('readMore').setAttribute('aria-expanded',String(!extras.hidden));
  if(which)which.scrollTop=0;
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
  const sent=(o.style_only&&o.style_details||j?.prompt||own||'').trim();
  const main=later&&!own?said:sent||said,both=!!said&&!!sent&&(!later||!!own)&&!automatic&&said!==sent;
  put(el('readTitle'),(fromNewest?ids.length-at:at+1)+' / '+ids.length);
  const step=j?.status==='running'&&j.preview>0?'/api/preview/'+j.id+'?n='+j.preview:'';
  show('readBase',any?.reference_thumb_url||any?.reference_url||'','底圖');
  show('readNow',j?.result?(j.result.thumb_url?j.result.thumb_url+'?w=640':j.result.url):step,step?'正在畫':'畫好的圖');
  el('readPictures').hidden=el('readBase').hidden&&el('readNow').hidden;
  const status=lost?wasStopped(j)?'已停止，沒有畫完。':'沒畫成：'+(j.error||'沒有回報原因。'):
   over?'這張沒有畫。這是你寫的字。':own||waiting&&!later?'等待中。':waiting?'等待中。這是你寫的字，輪到時'+(more?'會先補寫再畫。':'照它畫。'):later?'正在補寫，這是你寫的字。':'';
  const kind=automatic?kindName(j??any):!sent?'':sent===said?'照你寫的字畫':'補寫後送出的字，共 '+sent.length.toLocaleString()+' 字';
  el('readAskedRow').hidden=!both;
  const key=JSON.stringify([said,sent,both,main,missedPoints(j)]);
  if(key!==requestKey){
   requestKey=key;
   if(both)showRequest(el('readAsked'),j,said);
   if(main&&main===said)showRequest(el('readText'),j,main);
   else el('readText').textContent=main||'這張沒有字。';
  }
  const heading=el('readKind');
  put(heading,status&&both?status+' '+kind:status||kind);heading.hidden=!heading.textContent;heading.classList.toggle('error',!!lost&&!wasStopped(j));
  el('readPrev').hidden=el('readNext').hidden=!many;el('readPrev').disabled=!at;el('readNext').disabled=at>=ids.length-1;
  el('readShow').disabled=!j;el('readEdit').disabled=!j?.result||!!j.archived_at||!!j.missing;
  el('readReuse').disabled=!any;el('readCopy').disabled=!main;el('readUse').disabled=!any;
  // A future slot shares the request, never another picture's expansion.
  noctqWords.show(!j&&any?own?{...any,prompt:own,options:{...any.options,expanded:true,expand:false,typed:said}}:{...any,prompt:said,options:{...any.options,expanded:false,expand:more}}:j);
 }
 function select(index){
  if(index<0||index>=ids.length)return;
  at=index;panel(null);noctqWords.reset();requestKey='';draw();body.scrollTop=0;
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
 function from(job,actions=false){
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
  panel(actions?choices:null);
 }
 // Actions that leave the picture also leave the views below the reader.
 function leave(){
  if(!dialog.open)return;
  returnTo=null;dialog.close();island?.close();studio.library(false);studio.info(false);
  for(const d of document.querySelectorAll('.batch-dialog[open],#diagnoseDialog[open]'))d.close();
 }
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  clearInterval(timer);start=null;ids=[];noctqWords.reset();
  const restore=returnTo;returnTo=null;restore?.();
 });
 for(const [id,name,path] of [
  ['readBack','返回','M20 12H4m7-7-7 7 7 7'],['readPrev','上一張','M15 5l-7 7 7 7'],['readNext','下一張','M9 5l7 7-7 7'],
  ['readCopy','複製','M9 9h11v11H9zM5 15H4V4h11v1'],['readUse','用這些字','M8 5H5v16h14V5h-3M8 3h8v4H8zM9 12h6m-6 4h4'],
  ['readEdit','改這張','M4 20h4L19 9l-4-4L4 16zM13 7l4 4'],['readMore','更多','M5 12h.1M12 12h.1M19 12h.1']
 ])setIcon(el(id),name,path);
 named(el('readShow'),'看圖','M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9v.01','看圖');
 named(el('readReuse'),'拿來改寫','M4 11a8 8 0 1 1 2 7M4 5v6h6','拿來改寫');
 back.onclick=()=>dialog.close();
 el('readPrev').onclick=()=>select(at-1);el('readNext').onclick=()=>select(at+1);
 dialog.addEventListener('keydown',e=>{
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();select(at+(e.key==='ArrowLeft'?-1:1));}
 });
 el('readMore').onclick=()=>panel(extras.hidden?extras:null);
 el('readUse').onclick=()=>panel(choices.hidden?choices:null);
 el('readEdit').onclick=()=>{const j=current();leave();studio.change(j);};
 el('readReuse').onclick=()=>{const j=current()||ids.map(jobOf).find(Boolean);leave();studio.reuse(j);};
 el('readShow').onclick=e=>openImagePreview(current(),e.currentTarget,Object.assign(()=>ids.map(jobOf).filter(Boolean),{fromNewest}));
 el('readCopy').onclick=()=>{
  const all=noctqWords.parts;
  if(all.length>1)panel(choices.hidden?choices:null);
  else void copy(all[0]?.text??el('readText').textContent,'已複製這張的字。');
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
