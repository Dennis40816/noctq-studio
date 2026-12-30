// Compare stored PNG samples before scaling or display color management.
async function regionDifference(before,after,id,signal){
 const w=before.naturalWidth,h=before.naturalHeight;
 if(!/^[a-f0-9]{32}$/.test(id)||Math.max(w,h)>limits.region_side||!w||!h)throw Error();
 async function read(path,gray){
  const url=new URL(path,location.href);
  if(url.origin!==location.origin)throw Error();
  const response=await fetch(url,{cache:'no-store',signal,redirect:'error'});
  if(!response.ok)throw Error();
  const blob=await response.blob();
  if(!blob.size||blob.size>(gray?4*1024*1024:PNG_MOST))throw Error();
  const header=new DataView(await blob.slice(0,26).arrayBuffer());
  if(header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0x0d0a1a0a||
     header.getUint32(16)!==w||header.getUint32(20)!==h||header.getUint8(25)!==(gray?0:2))throw Error();
  const decoder=new ImageDecoder({type:'image/png',data:await blob.arrayBuffer(),colorSpaceConversion:'none'});
  try{
   const {image}=await decoder.decode();
   try{
    if(image.codedWidth!==w||image.codedHeight!==h||decoder.tracks.selectedTrack.frameCount!==1)throw Error();
    const bytes=new Uint8Array(w*h*4);
    await image.copyTo(bytes,{format:'RGBA'});return bytes;
   }finally{image.close()}
  }finally{decoder.close()}
 }
 const m=await read('/api/jobs/'+id+'/mask',true);
 const [a,b]=await Promise.all([read(before.currentSrc,false),read(after.currentSrc,false)]);
 signal.throwIfAborted();
 let count=0,inside=0,outside=0,strong=0;
 for(let i=0;i<a.length;i+=4){
  if(a[i+3]!==255||b[i+3]!==255||m[i+3]!==255)throw Error();
  const selected=m[i]>=128;
  if(selected)count++;
  const delta=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
  if(!delta)continue;
  if(!selected)outside++;
  else{inside++;if(delta>=16)strong++}
 }
 if(!count||count===w*h)throw Error();
 const summary='區內變更 '+inside.toLocaleString()+' / '+count.toLocaleString()+' 像素';
 const protection=outside?'區外有 '+outside.toLocaleString()+' 像素不同':'區外無差異';
 const note=!inside?'選區內完全沒改變':!strong?'僅有細微色差':'明顯色差 '+(strong/count*100).toFixed(1)+'%';
 return {text:summary+' · '+protection+' · '+note,warning:!!outside||!strong};
}
function initCompare(){
 const d=el('compareDialog'), z=el('compareZoom'), status=el('compareStatus');
 const tracks=[...d.querySelectorAll('.compare-track')], images=[el('compareBefore'),el('compareAfter')];
 let marker=0, focusing=null;
 let audit;
 d.addEventListener('close',()=>{if(!d.open)audit?.abort()});
 const pairZoom=wireCanvasZoom(tracks[0],images[0],z,[[tracks[1],images[1]]]);
 d.onclose=()=>{if(d.open)return;marker++;for(const i of images){i.hidden=true;i.removeAttribute('src')}if(focusing?.isConnected)focusing.focus({preventScroll:true});else caret(el('search'),restingPlace());focusing=null;};
 return async (job, trigger, names=['修改前 · 底圖','修改後'])=>{
  if(d.open)return;
  [el('compareLeft').textContent,el('compareRight').textContent]=names;el('compareRight').dataset.name=names[1];
  const token=++marker;focusing=trigger;pairZoom.reset();
  audit?.abort();audit=new AbortController();
  status.classList.remove('region-warning');status.removeAttribute('title');
  for(const i of images)i.hidden=true;
  status.textContent='載入圖片中…';z.disabled=true;d.showModal();
  try{
   showClear(images[1],job.result);images[0].src=job.reference_url;images[1].src=job.result.url;
   await Promise.all(images.map(i=>i.decode()));
   if(marker!==token||!d.open)return;
   const [a,b]=images;
   const same=a.naturalWidth===b.naturalWidth&&a.naturalHeight===b.naturalHeight;
   status.textContent=same?a.naturalWidth+' × '+a.naturalHeight:a.naturalWidth+' × '+a.naturalHeight+' → '+b.naturalWidth+' × '+b.naturalHeight+(Math.abs(a.naturalWidth*b.naturalHeight/(a.naturalHeight*b.naturalWidth)-1)<.01?'':'，尺寸不同，請並排比較。');
   images.forEach(i=>i.hidden=false);z.disabled=false;pairZoom.refresh();
   if(same&&job.options?.region_mask&&!job.archived_at&&job.status==='done'){
    const sizeText=status.textContent;
    status.textContent=sizeText+' · 核對選區中…';
    status.title='比較瀏覽器解碼的 RGB。任一色頻差距達 16 級算明顯色差。百分比只供畫面比對，無法判斷是否遵循指令。';
    try{
     const result=await regionDifference(a,b,job.id,audit.signal);
     if(marker!==token||!d.open)return;
     status.textContent=sizeText+' · '+result.text;
     status.classList.toggle('region-warning',result.warning);
    }catch{
     if(marker===token&&d.open)status.textContent=sizeText+' · 無法核對遮罩，仍可目視對照';
    }
   }
  }catch{if(marker===token&&d.open)status.textContent='其中一張無法載入，請先確認原圖和成品還在。'}
 };
}
const openCompare=initCompare();
const imagePreview=el('imagePreview'),previewPhoto=el('imagePreviewPhoto'),previewState=el('imagePreviewState');
// A phone gets a finished picture with as many pixels as its screen has. All of it would be megabytes, and it comes as soon as somebody enlarges it.
// url stays the picture itself: for the download, for 對照, for the area that is drawn and for whatever goes on from here. Somebody with a mouse gets it in a narrow window too, for the menu of the browser saves what stands there.
const viewOf=({url,thumb_url,size,alpha})=>{
 if(!narrow.matches||!finger.matches||!thumb_url||!size||alpha)return url;
 const need=Math.min(screen.width,screen.height*size[0]/size[1])*devicePixelRatio;
 return thumb_url+'?w='+Math.min(2048,Math.ceil(need/200)*200);
};
const pictureFor=viewOf; // The same for the island, which has a viewOf of its own.
// Those that were shown last and those beside them stay in the memory of the page, for the browser itself keeps none.
const views=new Map();
function holdView(src,later=false){
 const image=views.get(src)??new Image();views.delete(src);views.set(src,image);
 if(!image.src){if(later)image.fetchPriority='low';image.onerror=()=>views.delete(src);image.src=src;}
 if(views.size>(narrow.matches?8:4))views.delete(views.keys().next().value);
}
// What was deleted for good does not stay there either.
function dropViews(){for(const src of [...views.keys()]){const id=/[a-f0-9]{32}/.exec(src)?.[0];if(id&&![...data.jobs,...data.trash??[]].some(j=>j.id===id))views.delete(src);}}
function keepBeside(beside){if(narrow.matches)for(const by of [1,-1]){const r=beside(by)?.result;if(r&&viewOf(r)!==r.url)holdView(viewOf(r),true);}}
// Shows a picture as well as it is known, and better as soon as more of it has come. sources go from the smallest to the largest. Only when the largest cannot be read is the picture missing.
function bringIn(photo,sources,shown=-1){
 const turn=photo.turn=(photo.turn??0)+1,all=[...new Set(sources.filter(Boolean))],coming=[];
 for(const old of photo.coming??[])old.src=''; // Nobody waits for those any more.
 photo.coming=coming;
 const show=(src,n)=>{if(photo.turn!==turn||n<=shown)return;shown=n;photo.last=n===all.length-1;photo.src=src;if(photo.complete&&photo.naturalWidth)photo.onload?.();};
 all.forEach((src,n)=>{
  if(!n&&shown<0){const image=new Image();image.src=src;if(image.complete&&image.naturalWidth||all.length===1)return show(src,n);} // It is on the page already, or it is the only one.
  const image=new Image();coming.push(image);image.src=src;
  image.decode().then(()=>show(src,n),()=>{if(image.naturalWidth)show(src,n);else if(photo.turn===turn&&n===all.length-1)photo.onerror?.();});
 });
}
const previewZoom=wireCanvasZoom(previewPhoto.parentElement,previewPhoto,el('previewZoom'),[],{size:()=>previewJob?.result.size,grown:n=>{ // On a phone, and in a training, a picture comes smaller than it is.
 const {whole,size,url}=previewJob?.result??{};if(url&&viewOf(previewJob.result)!==url&&previewPhoto.dataset.whole!==url){previewPhoto.dataset.whole=url;bringIn(previewPhoto,[previewPhoto.currentSrc,viewOf(previewJob.result),url]);}
 if(whole&&!previewJob.wide&&Math.max(previewPhoto.naturalWidth,previewPhoto.naturalHeight)>=2048&&n>(size?previewPhoto.naturalWidth/size[0]:1)){previewJob.wide=true;bringIn(previewPhoto,[previewPhoto.currentSrc,whole]);}
}});
let previewTrigger=null,backdropDown=false,previewJob=null,previewList=()=>[],previewLeads=true;
// list: the pictures one can go on to from here, in their order. leads: the canvas goes along. The library stays as it is instead.
// here: the same picture where it stands on the page. It is seen until the large one has come.
function openImagePreview(job,trigger,list=()=>[],leads=true,here=trigger?.querySelector?.('img')){
 if(imagePreview.open)return;
 previewTrigger=trigger;previewList=list;previewLeads=leads;backdropDown=false;const alone=narrow.matches&&finger.matches&&trigger===el('canvasLarge');imagePreview.classList.toggle('whole',alone);imagePreview.classList.toggle('bare',alone);fillPreview(job,()=>imagePreview.showModal(),here?.naturalWidth?here.currentSrc:'');
}
const previewAt=all=>all.findIndex(j=>previewJob?.id?j.id===previewJob.id:!!previewJob&&j.result.url===previewJob.result.url); // Not every picture belongs to a job.
function previewPlace(){
 const all=previewList(),at=previewAt(all),{size}=previewJob.result,turn=previewJob.id&&!previewJob.archived_at?turnOf(previewJob):null;
 el('imagePreviewSize').textContent=[size?.join(' × '),turn?'這組 '+turn.join(' / '):at>=0&&all.length>1?(at+1)+' / '+all.length:'',narrow.matches?'':noctqFolders.says(previewJob)].filter(Boolean).join(' · ');
 el('previewTurn').hidden=!turn;el('previewTurn').textContent=turn?turn.join(' / '):'';
}
const previewTold=wireTold(el('previewWords'),el('previewFacts'),el('previewMore'));
function fillPreview(job,open=()=>{},here=''){
 const result=job.result,compare=el('imageCompare');previewJob=job;previewPlace();el('previewAbout').hidden=!job.id;
 compare.hidden=!job.reference_url||!!job.archived_at;
 compare.onclick=compare.hidden?null:()=>{const trigger=previewTrigger;imagePreview.close();openCompare(job,trigger);};
 el('previewDeeds').hidden=!job.id||!!job.archived_at;
 if(!el('previewDeeds').hidden){showStar(el('previewStar'),job);el('previewSave').href=result.url;el('previewSave').download=result.image_path?.split(/[\\/]/).pop()||'noct-q.png';el('previewDrop').disabled=!eligible(job);}
 el('imagePreviewMenu').open=false;showChecks(el('previewChecks'),job);
 el('imagePreviewOriginal').href=result.url;
 previewState.textContent='正在載入原圖…';previewState.hidden=false;previewPhoto.hidden=true;previewPhoto.removeAttribute('src'); // The one before must not come back under this name.
 el('imagePreviewTitle').textContent=previewPhoto.alt=job.title??(job.id?'成品預覽':'底圖預覽');
 if(result.size)showClear(previewPhoto,result);else previewPhoto.classList.remove('clear');
 previewWiped(result.url);previewZoom.reset();delete previewPhoto.dataset.whole;bringIn(previewPhoto,[here,job.id&&result.thumb_url?result.thumb_url+'?w=640':'',viewOf(result)]);open();previewTold.show(job.id?job:null); // The large one takes a while on a phone. All of it is in place before it opens, so the page is laid out once.
}
function turnPreview(by){
 const all=previewList(),at=previewAt(all),next=at<0?null:all[at+by];if(!next)return;
 fillPreview(next);if(previewLeads&&!next.archived_at)studio.show(next); // The same picture is there afterwards.
}
const previewBeside=by=>{const all=previewList(),at=previewAt(all);return at<0?null:all[at+by]??null;};
const previewWiped=wireWipe(previewPhoto.parentElement,()=>el('previewZoom').value==='fit',(x,y)=>{if(Math.abs(x)>Math.abs(y))turnPreview(x<0?1:-1);else if(y>80)imagePreview.close();},{image:previewPhoto,down:true,near:previewBeside});
imagePreview.addEventListener('keydown',e=>{
 const by={ArrowLeft:-1,ArrowRight:1}[e.key];if(!by||e.target===el('previewZoom')||el('previewZoom').value!=='fit')return;
 e.preventDefault();e.stopPropagation();turnPreview(by);
},true);
// Opened from the picture on the page, the large view is nothing but the picture. One touch brings what can be done with it, and the next one takes it away again. Two touches enlarge, so one waits a moment for the other.
{
 const box=previewPhoto.parentElement,zoom=el('previewZoom');let was='',soon=0;
 box.addEventListener('pointerdown',()=>{was=zoom.value;clearTimeout(soon);},true);
 box.addEventListener('click',e=>{if(e.pointerType==='touch'&&imagePreview.classList.contains('whole')&&zoom.value===was&&!e.target.closest('button'))soon=setTimeout(()=>imagePreview.classList.toggle('bare'),340);});
 imagePreview.addEventListener('close',()=>clearTimeout(soon));imagePreview.addEventListener('keydown',()=>imagePreview.classList.remove('bare'));
}
el('previewStar').onclick=async()=>{const {id}=previewJob,{starred}=data.jobs.find(j=>j.id===id)??previewJob;showStar(el('previewStar'),{starred:!starred});await setStars([id],!starred);const now=data.jobs.find(j=>j.id===id);if(now&&previewJob?.id===id){previewJob=now;showStar(el('previewStar'),now);}};
el('previewEdit').onclick=()=>{const job=previewJob;imagePreview.close();studio.change(job);};
el('previewDrop').onclick=e=>{
 if(samePress(e)||archiving&&!atWork)return;
 const {id}=previewJob,all=previewList(),at=previewAt(all),next=all[at+1]??all[at-1];
 if(next){fillPreview(next);if(previewLeads)studio.show(next);}else imagePreview.close();
 void archiveNow([id],true);
};
el('previewInfo').onclick=()=>{const job=previewJob;imagePreview.close();studio.show(job);studio.info(true);};
setIcon(el('previewInfo'),'這張圖的提示詞與設定','M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-10v6m0-9.5v.5');
setIcon(el('previewDrop'),'移到垃圾桶','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');setIcon(el('previewSave'),'下載成品','M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4');
previewPhoto.onload=()=>{if(previewPhoto.naturalWidth){if(previewPhoto.last&&!previewPhoto.dataset.whole){holdView(previewPhoto.getAttribute('src'));keepBeside(previewBeside);}previewState.hidden=true;previewPhoto.hidden=false;if(imagePreview.open)previewZoom.refresh();if(!previewJob.result.size&&previewPhoto.last&&(previewJob.wide||!previewJob.result.whole||Math.max(previewPhoto.naturalWidth,previewPhoto.naturalHeight)<2048)){previewJob.result.size=[previewPhoto.naturalWidth,previewPhoto.naturalHeight];previewPlace();}}};
previewPhoto.onerror=()=>{if(imagePreview.open){
 const {url}=previewJob.result;if(viewOf(previewJob.result)!==url&&!previewPhoto.dataset.whole){previewPhoto.dataset.whole=url;return bringIn(previewPhoto,[previewPhoto.naturalWidth?previewPhoto.currentSrc:'',url]);}
 const missing='無法載入原圖，檔案可能已移動。';if(previewPhoto.dataset.whole&&previewPhoto.naturalWidth){delete previewPhoto.dataset.whole;return toast(missing);} // The smaller one stays, and it is tried again when somebody enlarges it once more.
 previewPhoto.hidden=true;previewState.hidden=false;previewState.textContent=missing;}};
imagePreview.addEventListener('pointerdown',e=>{backdropDown=e.target===imagePreview;});
imagePreview.addEventListener('click',e=>{if(backdropDown&&e.target===imagePreview)imagePreview.close();backdropDown=false;});
imagePreview.addEventListener('close',()=>{
 if(imagePreview.open)return;
 bringIn(previewPhoto,[]);previewZoom.reset();previewPhoto.removeAttribute('src');previewPhoto.hidden=true;el('imagePreviewOriginal').removeAttribute('href');
 const trigger=previewTrigger;previewTrigger=null;
 el('imageCompare').onclick=null;
 if(el('compareDialog').open)return;
 (trigger?.isConnected&&trigger.checkVisibility()?trigger:el(el('history').hidden?'moreOpen':finger.matches?'historyClose':'search')).focus({preventScroll:true});
});
// Two fingers on any picture of the page take it from there to the whole screen, whatever a press on it does. It never leaves the fingers.
// Where the picture stands only says which one it is, so a list may draw itself anew meanwhile.
const LARGE_ONES='.image-preview-frame,.compare-track,.draw-work',LAYERS='dialog,.side,.history,.sheet,#isle,.composer,#about.open,#toast'; // The first ones do it themselves. What lies below one of the others is not meant.
function pictureUnder(x,y){
 for(const e of document.elementsFromPoint(x,y)){
  if(e.localName==='img')return e.closest(LARGE_ONES)||e.id==='canvasVeil'?null:e.naturalWidth?e:null;
  if(e.matches(LAYERS))return null;
 }
 return null;
}
// The same picture for the large view: what openImagePreview asks for.
function largeOf(img){
 if(img.id==='canvasPhoto')return studio.large();
 const at=new URL(img.currentSrc,location.href),trigger=img.closest('button')??img,of=at.searchParams.get('of'),id=/^\/(?:image|reference|api\/thumb)\/([^/]+)$/.exec(at.pathname)?.[1];
 const job=id&&everyJob().find(j=>j.id===id);
 // One of a group, with the others of it.
 if(job?.result&&img.closest('#fan'))return window.noctqGroup.large(img,job);
 if(job?.result&&img.closest('.batch-dialog'))return [job,trigger,window.noctqBatchView.pictures,false,img];
 if(job?.result&&!of&&!at.pathname.startsWith('/reference/'))return img.closest('.history')?[job,trigger,()=>visibleJobs.filter(j=>j.result),false,img]:[job,trigger,img.closest('#reel')?()=>studio.pictures(''):()=>[],true,img];
 // Any other picture, with those beside it.
 const full=i=>{
  const url=new URL(i.currentSrc||i.src,location.href),own=url.pathname.split('/').pop(),known=url.pathname.startsWith('/api/thumb/')&&everyJob().find(j=>j.id===own)?.reference_url;
  const less=/^\/api\/training\/.+\/picture\//.test(url.pathname)&&url.searchParams.get('of')!=='trial',more=what=>{const to=new URL(url);to.searchParams.set(what,'1');return to.href;};
  return {title:i.alt||i.closest('[title]')?.title||'圖片',result:{url:known||(less?more('large'):url.href),...(less?{whole:more('whole')}:{}),...(i.naturalWidth&&!known&&!less?{size:[i.naturalWidth,i.naturalHeight]}:{})}};
 };
 const row=img.closest('#trainGrid,#picStrip,#liveTrials,#trainScenes,#infoRefs,.asked-pictures'),all=[...(row?.querySelectorAll('img')??[])].filter(i=>i.checkVisibility()&&i.currentSrc),mine=full(img),list=all.map(i=>i===img?mine:full(i));
 return [mine,trigger,()=>list,false,img];
}
let pair=null;
const pressed=new Set(),spent=new Set(); // The fingers that are down, and those of them that held a picture. Their end is no press.
document.addEventListener('pointerdown',e=>{if(e.isPrimary){pressed.clear();spent.clear();}pressed.add(e.pointerId);},true);
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,e=>pressed.delete(e.pointerId),true);
document.addEventListener('click',e=>{
 if(spent.has(e.pointerId)){e.preventDefault();e.stopImmediatePropagation();return;}
 const img=e.pointerType==='touch'?pictureUnder(e.clientX,e.clientY):null;if(!img)return;
 const r=lies(img);lastPress={t:e.timeStamp,x:e.clientX,y:e.clientY,u:(e.clientX-r.x)/r.w,v:(e.clientY-r.y)/r.h};
},true);
// A finger that rests on a picture or a button means nothing by it. The menu of the browser would only be in the way. Words can still be marked.
let lastPointer='';const byFinger=on=>document.documentElement.classList.toggle('by-finger',on);
document.addEventListener('pointerdown',e=>{lastPointer=e.pointerType;byFinger(lastPointer!=='mouse');},true);byFinger(finger.matches);
document.addEventListener('contextmenu',e=>{if(pair||(e.pointerType||lastPointer)==='touch'&&e.target.closest?.('img,svg,canvas,button,a,summary,label,.job,.tile-slot,#canvasSurface,.image-preview-frame,.batch-card,#fan'))e.preventDefault();},true);
document.addEventListener('touchstart',e=>{
 if(pair||e.touches.length!==2||imagePreview.open||pageLarge())return;
 const [a,b]=[...e.touches].map(t=>({id:'t'+t.identifier,x:t.clientX,y:t.clientY})),m=between(a,b),img=pictureUnder(m.x,m.y)??pictureUnder(a.x,a.y)??pictureUnder(b.x,b.y);
 if(!img||img.id==='canvasPhoto'&&!narrow.matches)return;
 pair={img,a:{...a},b:{...b},from:[a,b],wide:m.wide,large:false};for(const id of pressed)spent.add(id);
 // The fingers belong to what they came down on, also when that has left the page.
 const nodes=new Set([...e.touches].map(t=>t.target)),types=['touchmove','touchend','touchcancel'];
 pair.end=()=>{for(const n of nodes)for(const type of types)n.removeEventListener(type,onPair);pair=null;};
 for(const n of nodes)for(const type of types)n.addEventListener(type,onPair,{passive:false});
},{capture:true,passive:false});
function onPair(e){
 const mine=pair,ends=e.type!=='touchmove';if(!mine)return;
 for(const t of e.changedTouches){
  const f=[mine.a,mine.b].find(f=>f.id==='t'+t.identifier);if(!f)continue;
  if(ends){f.up=true;if(mine.large)previewZoom.lift(f.id,e.timeStamp);}
  else{f.x=t.clientX;f.y=t.clientY;if(mine.large)previewZoom.move(f.id,f.x,f.y,e.timeStamp);}
 }
 if(ends){if(mine.a.up&&mine.b.up||!e.touches.length)mine.end();return;}
 if(!mine.large){
  const by=between(mine.a,mine.b).wide-mine.wide;
  if(by>6&&!mine.a.up&&!mine.b.up)bringLarge(mine);
 }
 if(e.cancelable)e.preventDefault();
}
function bringLarge(mine){
 const {img}=mine;mine.large=true;if(!img.isConnected)return; // It went away under the fingers.
 const at=lies(img);openImagePreview(...largeOf(img));if(!imagePreview.open)return;
 previewZoom.take(at,mine.from,()=>imagePreview.close());
 for(const f of [mine.a,mine.b])previewZoom.move(f.id,f.x,f.y,performance.now());
}
