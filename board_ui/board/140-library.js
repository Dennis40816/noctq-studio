// Jobs that need no words: they start from the picture on the canvas and leave the draft alone.
async function sendNow(body){
 if(sending||restoring||pollingError)return;
 const from={slots:[...slots],region:null};
 sending=true;setButton();err();hideNotice();
 try{
  const seed=testSeed.value===''?{}:{seed:Number(testSeed.value)};
  const sent={prompt:'',preset:preset.value,...seed,...body,...(body.file?{file:undefined,upload:await bytes(body.file)}:{})};
  const j=await postCandidate(withSteps(withFollow(withKeepWarm(sent,Number(keepWarm.value))),!!PAGE.turboLora&&(!allSteps||!!sent.refine))); // Measured: a picture that is made larger is as sharp with the few steps.
  if(j.reference_url&&body.file)noctqChain.sent(from.slots[0],j.id);
  if(body.file&&from.slots[0]===slots[0]&&!slots[1])reuse={id:j.id,...from};
  if(j.status==='waiting')linedUp();else studio?.show(j);
  draw();
 }catch(e){err(reason(e,'無法確認是否已送出，請先看圖庫再決定是否重送。'),true);}
 finally{sending=false;setButton();void poll();}
}
async function copy(text,msg){try{await navigator.clipboard.writeText(text);toast(msg);}catch{toast('未能複製，可展開詳情後手動選取。');}}
function btn(label,fn,cls='button'){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.onclick=fn;return b;}
// BEGIN PURE
const asked=j=>j.options?.typed||j.prompt,purpose=j=>j.reference_url?'change':'new'; // its words describe a new picture, or they change one
const sentText=j=>j.options?.sent||j.prompt;
// The same words as on the button that sent it. An edit that keeps the style of its picture is an edit; only a style that is new for the picture changes it.
const kindName=j=>j.options?.refine?'放大精修':j.options?.extend?'延伸到 '+j.options.extend:j.options?.backdrop?(j.reference_url?'去背':BACKDROPS[j.options.backdrop]):j.options?.region_mask?'局部改圖':j.reference2_url?'雙圖改圖':j.reference_url?j.options?.style&&!j.options.kept?j.options.style_only?'改畫風':'改圖並換畫風':'改圖':'生圖';
// END PURE
function makeRow(j){
 const f=el('card').content.cloneNode(true),node=f.querySelector('.job'),q=x=>node.querySelector(x);
 const t={node,q,staticKey:null,dynKey:null};node.id='job-'+j.id;
 q('time').dateTime=j.created;q('time').textContent=new Date(j.created).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
 q('.kind').textContent=kindName(j);
 q('.prompt-preview').textContent=q('.prompt-preview').title=asked(j);
 q('.prompt-preview').id='prompt-'+j.id;node.setAttribute('aria-labelledby','prompt-'+j.id);
 return t;
}
function setIcon(control,label,d) {
 control.title=label;control.setAttribute('aria-label',label);
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',d);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
 svg.append(path);control.append(svg);return control;
}
// A sign with its word beside or below it. It can be told again.
const named=(control,label,path,word)=>{control.replaceChildren();setIcon(control,label,path).append(word);return control;};
// Favourites live in the history on this computer, so they are there after a restart.
const STAR='M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z';
function showStar(control,j){
 if(!control.firstElementChild)setIcon(control,'收藏',STAR);
 control.setAttribute('aria-pressed',String(!!j.starred));control.title=j.starred?'取消收藏':'收藏';
}
const toggleStar=j=>setStars([j.id],!j.starred);
// It shows at the press, and the workbench hears of one press after the other. When it refuses the last one, the page shows again what it has.
const starring=new Map();let lastStar=Promise.resolve(); // {id: {kept: as the workbench has it, on: as it was pressed last, left: how many presses it has not answered}}
const asPressed=jobs=>{for(const j of jobs??[]){const s=starring.get(j.id);if(s)j.starred=s.on;}};
function setStars(ids,on){
 const show=()=>{asPressed(data.jobs);draw();studio.sync(data);},mine=new Map();
 for(const {id,starred} of data.jobs)if(ids.includes(id)){const s=starring.get(id)??{kept:!!starred,left:0};s.on=on;if(!mine.has(id))s.left++;starring.set(id,s);mine.set(id,s);}
 show();
 return lastStar=lastStar.then(async()=>{
  let failed=null;
  try{
   const r=await fetch('/api/star',{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ids,on}),signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw Error((await r.json()).error||'沒有存下收藏。');
  }catch(e){failed=e;}
  for(const s of mine.values()){if(!failed)s.kept=on;if(!--s.left)s.on=s.kept;}
  show();for(const [id,s] of mine)if(!s.left)starring.delete(id);
  if(failed){toastError(reason(failed,'沒有存下收藏，請再試一次。'));listingTag=null;listingBody=null;void poll();} // Its list says whether it has it after all.
  return !failed;
 });
}
// A picture that was marked can go into a folder with the next press. The offer leaves by itself.
let offerEnds=0;
const endOffer=()=>{clearTimeout(offerEnds);el('starTo').hidden=true;};
function offerFolder(j){
 endOffer();const list=(data.folders??[]).filter(f=>f.id!==placeOf(j));if(!list.length)return;
 const say=document.createElement('span'),row=document.createElement('div');say.textContent='已收藏。也移到資料夾？';
 row.append(...list.slice(0,narrow.matches?2:3).map(f=>named(btn('',()=>{endOffer();void noctqFolders.into(j,f.id);}),'移到「'+f.name+'」',FOLDER,nameEnds(document.createElement('span'),f.name))),btn('其他…',()=>{endOffer();noctqFolders.one(j);},'button'));
 el('starTo').replaceChildren(say,row);el('starTo').hidden=false;offerEnds=setTimeout(()=>{if(!el('starTo').matches(':hover,:focus-within'))endOffer();},7000);
}
document.addEventListener('pointerdown',e=>{if(!el('starTo').hidden&&!el('starTo').contains(e.target))endOffer();});
// Every PNG carries its prompt and workflow. This copy has the same pixels and none of the text.
function cleanDownload(result){
 const link=document.createElement('a');link.className='button';link.textContent='下載不含提示詞的圖';
 link.href=result.url+'?clean=1';link.download='noct-q-clean.png';link.title='原本的 PNG 會帶著提示詞與工作流程。要分享時用這一份。';
 return link;
}
function downloadPng(result){
 const link=document.createElement('a');
 link.className='button inline-icon';link.href=result.url;
 const file=result.image_path?.split(/[\\\\/]/).pop();
 link.download=file||'noct-q.png';
 return setIcon(link,'下載 PNG','M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4');
}
// One picture goes at once, because the message brings it back. Neither the second click of a double click nor a key that is held takes the next one.
let keyHeld=false;for(const type of ['keydown','keyup'])document.addEventListener(type,e=>{keyHeld=e.repeat;},true);
const samePress=e=>e.detail>1||!e.detail&&keyHeld;
const trashOne=(id,next)=>e=>{if(!samePress(e))void archiveNow([id],true,next);};
function archiveIcon(job,permanent=false,next){
 const action=permanent?()=>openPurge('selected',[job.id]):trashOne(job.id,next);
 const control=btn('',action,'button inline-icon archive-row');
 return setIcon(control,permanent?'永久刪除此筆記錄':'移到垃圾桶','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');
}
// A place that stands for a whole group takes all of it along, except the favourites. Where there are only favourites, it asks first.
async function trashFamily(id,control,next=null,place=''){
 let all;try{all=(await wholeFamily(id,place)).filter(eligible);}catch(e){return toastError(reason(e,'請稍後再試。'));}
 const plain=all.filter(j=>!j.starred);
 if(!all.length||all.length<2&&groupAt(id,place)<2)return archiveNow(all.map(j=>j.id),true,next); // One that others still wait beside is asked about like the rest.
 return plain.length?archiveNow(plain.map(j=>j.id),true,next,control,all.length-plain.length):confirmArchive(all.map(j=>j.id),true);
}
const allToTrash=n=>'整組 '+n+' 張移到垃圾桶，收藏的會留下';
function familyIcon(job,n){
 const control=btn('',e=>{if(!samePress(e))void trashFamily(familyOf(job),control,null,placeOf(job));},'button inline-icon archive-row');
 return setIcon(control,allToTrash(n),'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5');
}
// A see-through picture stands on a checkerboard of exactly its own shape.
function showClear(image,result){
 const on=!!result?.alpha;image.classList.toggle('clear',on);
 if(on)image.style.setProperty('--shape',String(result.size[0]/result.size[1]));
}
function setThumb(image,url,full){
 image.loading='lazy';image.decoding='async';
 if(url&&url!==full)image.addEventListener('error',()=>{image.src=full;},{once:true});
 image.src=url||full;
}
const needsLook=j=>j?.result?.checks?.level==='warn'||j?.result?.followed?.level==='warn';
function showChecks(box,job){
 const view=checkView(job?.result?.checks,job?.result?.followed);box.hidden=!view;box.replaceChildren();if(!view)return;
 const head=document.createElement('strong');head.textContent='請確認';box.append(head);
 if(view.share){const share=document.createElement('small');share.textContent=view.share;box.append(share);}
 for(const item of view.items){const line=document.createElement('p'),title=document.createElement('b');title.textContent=item.title;line.append(title);if(item.detail){const detail=document.createElement('span');detail.className='detail';detail.textContent=' '+item.detail;line.append(detail);}box.append(line);}
}
const missedPoints=j=>followPoints(j?.result?.followed).filter(p=>p.verdict==='no').map(p=>p.want);
// The two pictures of one request know each other.
const otherOf=j=>data.jobs.find(x=>x.id===(j?.result?.redrawn||j?.options?.redraw_of)&&x.result&&!x.missing&&!x.archived_at);
// Once more: what was missed, or the same settings with another seed.
async function drawAgain(j,route='/api/redraw'){
 if(sending||restoring||pollingError)return;
 sending=true;setButton();
 try{
  const r=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({id:j.id})});
  const made=await r.json();if(!r.ok)throw Error(made.error||'沒有開始。');
  accepted(made);if(made.status==='waiting')linedUp();else studio?.show(made);
  draw();
 }catch(e){toast(reason(e,'無法確認是否已開始，請先看圖庫。'));}
 finally{sending=false;setButton();void poll();}
}
// The server names the sampling stage after the algorithm. The page says what it means.
const plainStage=stage=>stage==='取樣中'?'繪製中':stage;
// BEGIN PURE
const wasStopped=j=>j.status==='failed'&&/^(已停止|停止後)/.test(j.stage||'');
// END PURE
const stateName=j=>j.status==='failed'&&!wasStopped(j)?modes.failed:plainStage(j.stage)||modes[j.status]||'未知';
const troubles=j=>[j.damaged?'這筆記錄的資料已損壞，只能看到提示詞。':j.error||(j.missing?'原檔已移走或刪除。':''),j.unmerged?'模型原圖還在輸出資料夾：'+j.unmerged:''].filter(Boolean).join('\n');
// group: {size, whole, busy}. whole: the card stands for all of its group. Else it is one picture of it, found by a search.
function updateRow(t,j,group={}){
 const {size=1,whole=false}=group,going=group.busy&&group.busy!==j?group.busy:null,many=whole&&size>1;
 const q=t.q,dk=JSON.stringify([j.stage,j.status,j.error,j.missing,j.damaged,j.unmerged,going?.stage,going?.status]);
 if(dk!==t.dynKey){
  t.dynKey=dk;q('.state').textContent=stateName(going??j);q('.state').dataset.state=going?.status??(wasStopped(j)?'stopped':j.status);
  const wrong=wasStopped(j)&&!j.unmerged?'':troubles(j);q('.failure').hidden=!wrong;q('.failure').textContent=q('.failure').title=wrong;
 }
 t.node.dataset.family=familyOf(j);t.node.dataset.place=placeOf(j);noctqFolders.card(t.node,j,many);t.node.classList.toggle('stacked',many);t.node.classList.toggle('ready',!showTrash&&!!j.result&&eligible(j));
 // A group is known by its first picture. The last change alone says little about it.
 const way=many?stepsTo(j):[],words=way.length>1?saysOf(way[0])+' → '+saysOf(j):asked(j),shown=foundIn(words,j.prompt);if(q('.prompt-preview').textContent!==shown){q('.prompt-preview').textContent=shown;q('.prompt-preview').title=words;}
 const sk=JSON.stringify([j.status,j.result?.url,j.missing,showTrash,j.options?.region_mask,j.reference_url,needsLook(j),j.starred,size,whole,placeOf(j)]);
 if(sk===t.staticKey)return;t.staticKey=sk;
 const a=q('.actions'),image=q('.preview img'),blank=q('.job-blank'),trigger=q('.preview');a.replaceChildren();
 const picture=j.result?.thumb_url||j.result?.url||j.reference_thumb_url||j.reference_url;
 image.hidden=!picture;blank.hidden=!!picture;blank.textContent=j.status==='failed'?'沒有成品':j.status==='waiting'?'排隊中':'處理中';
 if(picture)setThumb(image,picture,j.result?.url||j.reference_url);showClear(image,j.result);
 q('.job-flag').hidden=!needsLook(j);
 const family=q('.job-family');family.hidden=size<2;family.textContent=size;family.title='這組有 '+size+' 張，看最近幾張';family.onclick=e=>window.noctqGroup.press(family,e);
 t.node.classList.toggle('starred',!!j.starred);
 trigger.onclick=()=>{if(managing){const box=q('.select-job');if(!q('.select-hit').hidden)box.click();return;}if(many)window.noctqBatchView.openVersions(j.id,trigger);else if((showTrash||narrow.matches)&&j.result)openImagePreview(j,trigger,()=>visibleJobs.filter(x=>x.result),false);else{studio.show(j);if(!j.result)studio.info(true);}};
 trigger.setAttribute('aria-label',(many?'看這組 '+size+' 張':showTrash||narrow.matches&&j.result?'預覽成品':j.result?'在畫布上看':'查看這筆任務')+'：'+asked(j).replace(/\s+/g,' ').slice(0,20));
 if(showTrash&&eligible(j))a.append(btn('還原',()=>confirmArchive([j.id],false)),archiveIcon(j,true));
 else{
  if(j.result){const star=btn('',()=>void toggleStar(data.jobs.find(x=>x.id===j.id)??j),'button inline-icon star less'),save=downloadPng(j.result);showStar(star,j);save.classList.add('less');a.append(star,btn('改這張',()=>studio.change(data.jobs.find(x=>x.id===j.id)??j),'button less'),save);}
  else if(j.status==='failed')a.append(btn(redoLabel(j,'帶回設定'),()=>redo(j)));
  else if(j.status==='waiting')a.append(btn('取消排隊',()=>void leaveLine([j.id])));
  if(eligible(j))a.append(many?familyIcon(j,size):archiveIcon(j));
 }
 for(const x of [family,...a.children])x.setAttribute('aria-label',(x===family?x.title:x.getAttribute('aria-label')||x.textContent)+'：'+asked(j).replace(/\s+/g,' ').slice(0,20));
}
