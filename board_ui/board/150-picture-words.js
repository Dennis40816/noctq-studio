// One place for everything known about one picture.
// What was asked for, from the first picture of a group to this one.
function stepsTo(j){const all=[];for(let at=j;at&&!all.includes(at);at=everyJob().find(x=>x.id===at.options?.previous))all.unshift(at);return all;}
const saysOf=j=>{const o=j.options??{};return o.refine||o.extend_only||o.cutout_only?kindName(j):asked(j).trim()||kindName(j)+(o.style?.name?'：'+o.style.name:'');};
// The words of one picture where nobody has to look for them. closed: the first and the last step in a few lines. The rest is one press away.
function wireTold(box,facts,more){
 let key='',id='',open=false,job=null;
 const line=(name,words)=>{const p=document.createElement('p');if(name){const b=document.createElement('b');b.textContent=name;p.append(b);}p.append(words);return p;};
 function draw(){
  const steps=stepsTo(job),place=placeOf(job),members=data.jobs.filter(x=>familyOf(x)===familyOf(job)&&placeOf(x)===place),size=Math.max(groupAt(familyOf(job),place),members.length),at=members.indexOf(job);
  const written=job.options?.expanded&&job.prompt!==asked(job)?job.prompt:'';
  const told=[noctqFolders.says(job),kindName(job),size>1&&at>=0?'版本 '+(size-at)+' / '+size:'',job.options?.style?.name,new Date(job.created).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})].filter(Boolean).join(' · ');
  if(facts.textContent!==told)facts.textContent=told;
  const now=JSON.stringify([job.id,open,written,steps.map(saysOf)]);if(now===key)return;key=now;
  const name=(n)=>steps.length<2?'':!n?'原圖':n===steps.length-1?'這次改':'第 '+n+' 次改';
  const shown=steps.map((s,n)=>line(name(n),saysOf(s)));
  box.replaceChildren(...(open||shown.length<3?shown:[shown[0],shown.at(-1)]));if(open&&written)box.append(line('補寫後送出的全文，共 '+written.length.toLocaleString()+' 字',written));
  box.classList.toggle('open',open);box.classList.toggle('steps',steps.length>1);box.scrollTop=0;fit();
 }
 function fit(){
  if(!job)return;const cut=stepsTo(job).length>2||!!job.options?.expanded&&job.prompt!==asked(job)||[...box.children].some(p=>p.scrollHeight>p.clientHeight+2);
  more.hidden=!open&&!cut;more.textContent=open?'收起':'全文';more.setAttribute('aria-expanded',String(open));
 }
 const turn=()=>{open=!open;draw();};
 more.onclick=turn;box.onclick=()=>{if(!more.hidden&&!String(getSelection()))turn();};
 new ResizeObserver(fit).observe(box); // also when it comes into view
 return {show(j){if(j?.id!==id){id=j?.id;open=false;}job=j;if(j)draw();else key='';},fit};
}
document.querySelector('#saidRow>.advice').onclick=()=>{studio.info(true);el('infoClose').focus({preventScroll:true});};
el('saidWords').onclick=()=>studio.reuse(data.jobs.find(j=>j.id===studio.current()));
// The pictures that one press on 開始畫 made, in the order they were drawn. An older series is known by its sentence.
function seriesOf(j){
 const b=[data.batch,data.last_batch].find(b=>b?.total>1&&b.ids?.includes(j.id)),there=x=>x&&(x===j||(x.result||b&&x.status==='failed')&&!x.missing&&!x.archived_at&&placeOf(x)===placeOf(j)||x.id===data.active);
 if(b){const jobs=b.ids.map(id=>data.jobs.find(x=>x.id===id)).filter(there);return {jobs,key:b.id,ids:b===data.batch?b.ids:jobs.map(x=>x.id),total:b===data.batch?b.total:jobs.length};}
 if(j.reference_url)return null;
 const at=data.jobs.indexOf(j),like=x=>x&&!x.reference_url&&asked(x)===asked(j);let a=at,z=at;while(like(data.jobs[a-1]))a--;while(like(data.jobs[z+1]))z++;
 const jobs=data.jobs.slice(a,z+1).filter(there).reverse();return jobs.length>1?{jobs,key:jobs[0].id,ids:jobs.map(x=>x.id),total:jobs.length}:null;
}
// The words of the picture on the screen, and the other pictures of its group with theirs. Newest first, and the one that is shown stands among them.
// closed: a few lines. open: a sheet above the bar, where the text scrolls and what can be done with it stays in sight.
const about=(()=>{
 const box=el('about'),words=el('aboutWords'),more=el('aboutMore'),picture=el('aboutPicture'),place=el('aboutPlace');
 let job=null,key='',open=false,all=false,fetching=false;
 // One that did not come out shows what it was made from.
 const setPicture=(img,j)=>{const src=j.result?j.result.thumb_url||j.result.url:j.reference_thumb_url||j.reference_url||'';img.classList.toggle('none',!src);if(img.getAttribute('src')!==src)img.src=src;};
 // What the check did not find is underlined, where the sentence has the same words.
 function text(j){
  const said=saysOf(j),parts=[];let at=0;
  for(const [i,n] of missedPoints(j).map(w=>[said.indexOf(w),w.length]).filter(x=>x[0]>=0).sort((a,b)=>a[0]-b[0])){if(i<at)continue;const mark=document.createElement('span');mark.className='missed';mark.title='圖裡沒有看到';mark.textContent=said.slice(i,i+n);parts.push(said.slice(at,i),mark);at=i+n;}
  parts.push(said.slice(at));const p=document.createElement('p');p.append(...parts);return p;
 }
 function line(j){
  const b=btn('',()=>studio.show(j),'version'),img=document.createElement('img'),said=document.createElement('span');img.alt='';img.draggable=false;setPicture(img,j);said.textContent=(noPicture(j)&&noPicture(j)+'：')+saysOf(j);b.append(img,said);b.dataset.job=j.id;if(j===job){b.setAttribute('aria-current','true');said.textContent='這張';}b.title=shorten(saysOf(j),300);return b;
 }
 function show(j){
  if(j?.id!==job?.id&&familyOf(j??{})!==familyOf(job??{}))all=false;if(j?.id!==job?.id)open=false;job=j;box.hidden=!j;if(!j){key='';return box.classList.remove('open');}
  const group=data.jobs.filter(x=>x===j||familyOf(x)===familyOf(j)&&placeOf(x)===placeOf(j)&&!x.archived_at),size=j.archived_at?1:Math.max(groupAt(familyOf(j),placeOf(j)),group.length),written=j.options?.expanded&&j.prompt!==asked(j)?j.prompt:'';
  const beside=el('desktop').matches('.roomy,.column'),now=JSON.stringify([j.id,!!j.result,j.status,open,all,size,beside,written,saysOf(j),missedPoints(j),noctqFolders.name(j),group.map(x=>[x.id,saysOf(x),noPicture(x)]),seriesOf(j)?.jobs.map(x=>[x.id,!!x.result]),seriesOf(j)?.total]);if(now===key)return;key=now;
  box.classList.toggle('open',open);
  place.hidden=!placeOf(j);if(placeOf(j)){named(place,'打開資料夾「'+noctqFolders.name(j)+'」',FOLDER,noctqFolders.name(j));place.onclick=()=>noctqFolders.show(placeOf(j));}
  words.replaceChildren(text(j));if(open&&written){const p=document.createElement('p'),b=document.createElement('b');b.textContent='補寫後送出的全文，共 '+written.length.toLocaleString()+' 字';p.append(b,written);words.append(p);}words.classList.toggle('open',open);if(open)words.scrollTop=0;
  el('aboutFacts').textContent=[j.result?'':j.status==='failed'?'沒畫成':j.status==='running'?'正在畫':'排隊中',kindName(j),j.options?.style?.name,new Date(j.created).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})].filter(Boolean).join(' · ');
  const many=group.length>1&&!j.archived_at,series=j.archived_at?null:seriesOf(j),like=x=>saysOf(x)===saysOf(j)&&(x.options?.previous??'')===(j.options?.previous??'');
  // Several pictures from one sentence stand side by side, and the sentence is told once.
  const mates=series?.jobs??(many?group.filter(like).reverse():[]),row=mates.length>1||series?.total>1;
  el('aboutMates').hidden=!row;if(row)el('aboutMates').replaceChildren(...mates.map((x,i)=>{
   const b=btn('',()=>studio.show(x),'mate');b.dataset.job=x.id;b.setAttribute('aria-label','第 '+(i+1)+' 張');if(x===j)b.setAttribute('aria-current','true');
   if(x.result){const img=document.createElement('img');img.alt='';img.draggable=false;setPicture(img,x);b.append(img);}else if(x.status==='failed')b.append(...lacking(x));else b.classList.add('drawn');return b;
  }),...Array.from({length:Math.max(0,(series?.total??0)-mates.length)},()=>{const i=document.createElement('i');i.className='mate';return i;}));
  if(row&&series?.total>1){const b=btn('',()=>studio.gather(j,true),'mate whole');setIcon(b,'這 '+series.total+' 張一起看','M4.500 4.500h6v6h-6zM13.500 4.500h6v6h-6zM4.500 13.500h6v6h-6zM13.500 13.500h6v6h-6z');el('aboutMates').prepend(b);}
  if(row)bringAside(el('aboutMates'),el('aboutMates').querySelector('[aria-current]'));
  picture.hidden=!many||beside||row||!j.result;if(!picture.hidden)setPicture(picture,j);
  // The first and the last two, and the one that is shown. The rest is one press away.
  const at=group.indexOf(j),keep=x=>{const i=group.indexOf(x);return all||size<5||i<2||i===group.length-1&&size===group.length||i===at;},rest=group.filter(x=>beside&&!row?true:!row?x!==j:!like(x)),left=size-group.length+rest.filter(x=>!keep(x)).length;
  const unfold=btn('其他 '+left+' 個版本',()=>{all=true;key='';const g=job;show(g);if(!fetching&&groupAt(familyOf(g),placeOf(g))>group.length){fetching=true;void wholeFamily(familyOf(g),placeOf(g)).catch(e=>toastError(reason(e,'請稍後再試。'))).finally(()=>{fetching=false;if(job===g){key='';show(g);}});}},'version more');
  const newer=many&&!beside?rest.filter(x=>keep(x)&&group.indexOf(x)<at):[],older=many?rest.filter(x=>keep(x)&&(beside||group.indexOf(x)>at)):[],lists=[newer,older].map(l=>l.map(line));
  if(many&&left>0){const after=lists[1],last=size===group.length&&keep(group.at(-1))&&older.at(-1)===group.at(-1);after.splice(last?after.length-1:after.length,0,unfold);}
  for(const [i,id] of ['aboutBefore','aboutAfter'].entries())el(id).replaceChildren(...lists[i]);
  fit();
 }
 function fit(){
  if(!job)return;const cut=open||!!job.options?.expanded&&job.prompt!==asked(job)||[...words.children].some(p=>p.scrollHeight>p.clientHeight+2);
  more.hidden=!cut;more.textContent=open?'收起':'全文';more.setAttribute('aria-expanded',String(open));words.style.cursor=open?'auto':'';
 }
 function turn(on){if(open===on||!job)return;open=on;key='';show(job);if(!on)(more.checkVisibility()?more:el('moreOpen')).focus({preventScroll:true});}
 more.onclick=()=>turn(!open);words.onclick=()=>{if(!open&&!String(getSelection()))turn(true);}; // Short words too: this is where they are copied, or taken to go on from.
 // One text is copied at once. When more was written from it, the window asks which.
 named(el('aboutCopy'),'複製提示詞','M9 9h11v11H9zM5 15H4V4h11v1','複製');el('aboutCopy').onclick=()=>{const all=noctqWords.of(job);if(all.length>1)noctqWords.open(job);else void copy(all[0]?.text??asked(job),'已複製提示詞。');};
 el('aboutUse').onclick=()=>{const j=job;turn(false);studio.reuse(j);};
 document.addEventListener('pointerdown',e=>{if(open&&!box.contains(e.target)&&!document.querySelector('dialog[open]')){onlyAway(e);turn(false);}});
 new ResizeObserver(fit).observe(words);
 return {show,close:()=>turn(false),isOpen:()=>open,box};
})();
const infoRow={node:el('infoMore'),q:()=>el('infoMore')};
let infoKey=null;
const lookState=id=>{const l=data.looking;return !l?'':l.now===id?'now':l.waiting?.includes(id)?'waiting':l.failed?.id===id?'failed':'';};
async function lookAgain(j){
 try{
  const r=await fetch('/api/compare',{method:'POST',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({id:j.id,helper:lookHelper()})});
  const out=await r.json();if(!r.ok)throw Error(out.error||'沒有開始核對。');
  data.looking=out.looking;fillInfo(j);
 }catch(e){toast(reason(e,'沒有開始核對。'));}
 finally{listingTag=null;listingBody=null;void poll();}
}
function pointLine(p){
 const line=document.createElement('li'),mark=document.createElement('span'),want=document.createElement('span');line.dataset.verdict=p.verdict;
 [mark.textContent]=VERDICTS[p.verdict];mark.className='mark';mark.setAttribute('role','img');mark.setAttribute('aria-label',VERDICTS[p.verdict][1]);want.textContent=p.want;line.append(mark,want);
 if(p.verdict!=='yes'){const seen=document.createElement('small');seen.textContent=typeof p.note==='string'?p.note:'看到的是：'+p.seen;want.append(seen);}
 return line;
}
// Below the picture: what of the request it does not show. Nothing stands there when all is well, and the panel about the picture has the whole list.
let saidKey=null;
function showSaid(j){
 const words=j?.result?asked(j).trim():'',points=followPoints(j?.result?.followed).filter(p=>p.verdict!=='yes');
 const told=!el('canvasChecks').hidden||!el('weakEdit').hidden;
 const key=JSON.stringify([j?.id,words,points,told]);if(key===saidKey)return;saidKey=key;
 el('said').hidden=!points.length&&!told;el('saidWords').hidden=!words;el('saidWords').textContent=words;
 const rank=p=>['no','unsure','yes'].indexOf(p.verdict);
 el('saidPoints').replaceChildren(...[...points].sort((a,b)=>rank(a)-rank(b)).map(pointLine));
}
function showFollowed(j){
 const o=j.options??{},points=followPoints(j.result?.followed),state=lookState(j.id),busy=state==='now'||state==='waiting';
 el('infoFollowed').hidden=!j.result||!!j.archived_at||!!(o.refine||o.extend_only||o.cutout_only);
 el('infoPoints').replaceChildren(...points.map(pointLine));
 el('infoPoints').hidden=!points.length;
 el('infoLook').hidden=busy;el('infoLook').textContent=points.length?'再看一次':'看圖核對';el('infoLook').onclick=()=>void lookAgain(j);
 el('infoLookNote').textContent=state==='now'?'正在看圖核對…':state==='waiting'?'稍後會自動核對。':state==='failed'?'沒有核對成功：'+data.looking.failed.text:'';
 const other=otherOf(j),again=el('infoRedraw');again.hidden=!other&&(!missedPoints(j).length||!!data.redrawing);
 again.textContent=other?(o.redraw_of?'看第一張':'看補畫的那張'):'補畫一次，特別交代漏掉的地方';again.onclick=()=>other?studio.show(other):void drawAgain(j);
}
setIcon(el('infoCopy'),'複製送進模型的文字','M9 9h11v11H9zM5 15H4V4h11v1');
