// Many names begin the same way and differ at their end. Where one has too little room, its middle gives way and never its end.
const nameParts=(name,end=8)=>{const all=[...String(name??'')];return all.length>end+4?[all.slice(0,-end).join(''),all.slice(-end).join('')]:null;};
function nameEnds(node,name){const parts=nameParts(name,node.classList.contains('folder-name')&&matchMedia('(max-width:380px)').matches?2:8);node.classList.toggle('ends',!!parts);node.replaceChildren(...(parts?parts.map(words=>{const b=document.createElement('bdi');b.textContent=words;return b;}):[String(name??'')]));return node;}
// The closed menu has one line, so it gets the beginning and the end of a long name. The open list shows the whole name, see below.
function nameOption(name,value,room=24){const o=new Option(name,value),wide=c=>c.charCodeAt(0)>0x2e7f?2:1,all=[...String(name)],size=list=>list.reduce((n,c)=>n+wide(c),0);if(size(all)<=room)return o;const from=[],to=[];while(from.length+to.length<all.length&&size(from)+size(to)<room-2){to.unshift(all[all.length-1-to.length]);if(size(from)+size(to)<room-2)from.push(all[from.length]);}o.dataset.short=o.label=from.join('')+'…'+to.join('');return o;}
// The same for a menu whose room changes: with the phone, the size of the letters and what stands beside it. It is measured, and again when its names or its width change.
function fitNames(menu,most=60){
 const probe=document.createElement('span');probe.textContent='永'.repeat(10);probe.setAttribute('aria-hidden','true');probe.className='name-probe';
 const fit=()=>{
  if(!menu.clientWidth)return;
  menu.after(probe);const css=getComputedStyle(menu);probe.style.font=css.font;const sign=probe.offsetWidth/20;probe.remove();if(!sign)return;
  const arrow=menu.classList.contains('plain-select')?16:24,room=Math.max(8,Math.min(most,Math.floor((menu.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-arrow)/sign)));
  for(const o of menu.options){const short=nameOption(o.textContent,'',room).dataset.short;if(short===o.dataset.short)continue;if(short)o.dataset.short=o.label=short;else{delete o.dataset.short;o.removeAttribute('label');}}
 };
 new ResizeObserver(fit).observe(menu);new MutationObserver(fit).observe(menu,{childList:true,subtree:true});
}
{const wholeNames=(menu,whole)=>{for(const o of menu.options)if(o.dataset.short){if(whole)o.removeAttribute('label');else o.label=o.dataset.short;}},menuOf=e=>e.target?.tagName==='SELECT'?e.target:e.target?.closest?.('select');
 for(const kind of ['pointerdown','keydown'])document.addEventListener(kind,e=>{const menu=menuOf(e);if(menu)wholeNames(menu,true);},true);
 for(const kind of ['change','blur','keyup'])document.addEventListener(kind,e=>{const menu=menuOf(e);if(menu&&!(kind==='keyup'&&CSS.supports('selector(:open)')&&menu.matches(':open')))wholeNames(menu,false);},true);}
/* Folders of one's own. What is put into one leaves the finished pictures, the strip and the row of swipes, and is found there. See app/noctq_folders.py.
   This file is read before board.js, which asks it from its first line on. What it needs from there, it uses later. */
const noctqFolders=(()=>{
 'use strict';
 const FOLDER='M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z',INTO=FOLDER+'M12 11v5m-2.500-2.500h5',DOTS='M5.500 12h.01M12 12h.01M18.500 12h.01',GALLERY='M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z';
 const by=id=>document.getElementById(id),make=(tag,cls='',text='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;};
 const all=()=>data.folders??[],find=id=>all().find(f=>f.id===id),quoted=id=>'「'+(find(id)?.name??'資料夾')+'」';
 const LOST='?'; // Where a picture is that has just left its place. The server is asked, and meanwhile it is on no list.
 // pool: the rows of folders that this page has seen. The finished ones are the business of board.js.
 // side: how far a list goes, in the way of pastRows() there. finds: the same for a search through all folders, by its words.
 const pool=new Map(),groups=Object.create(null),sides=Object.create(null),finds=new Map();
 let open='',ready=false,turn=null,asking=null,job=null,busy=0,moves=0,known=false;

 // ---- what is where
 const sideOf=id=>sides[id]??={folder:id,more:'has_more',has:false,query:'',left:null,cursor:Object.create(null),last:null,get all(){return find(id)?.rows??0;}};
 const sizes=(place=open)=>place?groups[place]??{}:data.families??{};
 function keep(rows,found={}){
  for(const j of rows)if(j.folder)pool.set(j.id,j);
  for(const [id,some] of Object.entries(found))groups[id]={...groups[id],...some};
 }
 // Every answer of the server comes through here on its way to the page: the rows of folders join the finished ones, so whoever looks for a picture finds it.
 function join(out){
  if(!out.folders&&pool.size)return without(out);
  const {held={},also=[],placed}=out,own=new Set((out.folders??[]).map(f=>f.id)),trashed=new Set((out.trash??[]).map(j=>j.id)),fresh=new Set(),turned=!!placed&&turn!==null&&placed!==turn;
  delete out.held;delete out.also;
  for(const [id,{jobs,has_more,groups:many}] of Object.entries(held)){
   const old=[...pool.values()].filter(j=>j.folder===id);for(const j of old)pool.delete(j.id);
   for(const j of [...jobs,...has_more?pastPage(old,jobs,'created'):[]])pool.set(j.id,j);
   for(const j of jobs)fresh.add(j.id);
   groups[id]=many;Object.assign(sideOf(id),{has:has_more,last:jobs.at(-1)??null});
  }
  for(const j of also){if(j.folder)pool.set(j.id,j);else{past.jobs.rows.push(j);out.jobs.push(j);}fresh.add(j.id);}
  if(fresh.size){const other=j=>!fresh.has(j.id)||!pool.has(j.id);past.jobs.rows=past.jobs.rows.filter(other);out.jobs=out.jobs.filter(other);}
  const here=new Set(out.jobs.map(j=>j.id));
  if(turned)for(const j of data.jobs)if(!here.has(j.id)&&!pool.has(j.id))pool.set(j.id,{...j,folder:LOST});
  for(const [id,j] of pool){if(here.has(id)||trashed.has(id))pool.delete(id);else if(j.folder!==LOST&&!own.has(j.folder))pool.set(id,{...j,folder:LOST});}
  if(pool.size)out.jobs=[...out.jobs,...pool.values()].sort((a,b)=>a.created<b.created||a.created===b.created&&a.id<b.id?1:-1);
  if(placed&&placed!==turn){if(turn===null)turn=placed;else void verify(placed);}
  if(!known){known=true;if((out.folders??[]).some(f=>f.rows))void recall();}
  if(selected.size){const at=jobs=>new Map(jobs.map(j=>[j.id,placeOf(j)])),was=at(data.jobs),now=at(out.jobs);for(const id of selected)if(was.has(id)&&now.has(id)&&was.get(id)!==now.get(id))selected.delete(id);} // Whoever chose it meant it at its old place.
  if(open&&!own.has(open)){open='';if(!busy)queueMicrotask(()=>toast('這個資料夾刪掉了，圖都回到「成品」。'));}
  return out;
 }
 // The version before knows no folders. Every picture is a finished one there, and the list goes on from its first page once more.
 function without(out){
  past.jobs.rows.push(...[...pool.values()].map(({folder,...j})=>j));pool.clear();anew(past.jobs);past.jobs.cursor=Object.create(null);turn='';
  return withOlder({...out,jobs:out.jobs.slice(0,out.recent),trash:out.trash.slice(0,out.recent_trash)});
 }
 // What lies in folders also tells how long a picture takes, what was asked for last, and what belongs to a picture. So a page knows the newest ones, as it does when there is no folder.
 async function recall(){try{take(await anywhere());}catch{known=false;}}
 async function anywhere(more={}){const r=await fetch('/api/jobs?'+new URLSearchParams({folder:'any',...more}),{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error();return r.json();}
 // One that is known already is only fresher when nothing was moved in between.
 function take(page){const have=new Map(data.jobs.map(j=>[j.id,j.folder]));keep(page.jobs.filter(j=>!have.has(j.id)||page.placed===data.placed&&have.get(j.id)===j.folder),page.groups);again();loaded(page.placed);}
 // How far each list was loaded beyond its first page. Up to there it has every row. upto: its last one, or null when it went on to the end.
 const ends=()=>[past.jobs,...Object.values(sides)].flatMap(side=>{const last=side.cursor[''],all=!side.query&&side.left===false;return all||last?[{side,upto:all?null:[last.created,last.id]}]:[];});
 // A search starts from the beginning when something was moved, for nothing tells whether it would find more now.
 const anew=side=>{for(const words of Object.keys(side.cursor))if(words)delete side.cursor[words];if(side.query){side.query='';side.left=null;}};
 // Something was moved. The first page of a list tells it by itself. Where the older ones are now, and what the lists lack, is asked for.
 async function verify(placed){
  if(asking===placed)return;asking=placed;
  try{
   await null; // The answer that tells of it comes onto the page first.
   for(let steady=false;!steady;){
    const ids=new Set(data.jobs.map(j=>j.id)),lists=ends(),sent=lists.map(({side,upto})=>({folder:side.folder??null,upto})),before=moves,told=await post('/where',{ids:[...ids],lists:sent});
    if(asking!==placed)return;if(before!==moves)continue; // This answer may be older than what was moved here meanwhile.
    steady=JSON.stringify(sent)===JSON.stringify(ends().map(({side,upto})=>({folder:side.folder??null,upto}))); // Else an older page came in between.
    for(const j of data.jobs){
     if(!ids.has(j.id))continue;
     if(!(j.id in told.places)){forget([j.id]);pool.delete(j.id);data.jobs=data.jobs.filter(x=>x.id!==j.id);}
     else if((told.places[j.id]??'')!==placeOf(j))settle(j,told.places[j.id]);
    }
    keep([],told.groups);
    told.lists.forEach(({jobs,whole},n)=>{const {side}=lists[n];keep(jobs);past.jobs.rows.push(...jobs.filter(j=>!j.folder));if(!whole){side.cursor['']=jobs.at(-1);side.left=null;}}); // The button for older ones brings the others.
    for(const side of [past.jobs,...Object.values(sides)])anew(side);
    finds.clear();if(steady)turn=placed;again();
   }
  }catch{setTimeout(()=>{if(data.placed&&data.placed!==turn)void verify(data.placed);},3000);}finally{if(asking===placed)asking=null;}
 }
 // An older page came in, and something may have been moved between it and the last answer about that.
 function loaded(placed){if(placed&&turn!==null&&placed!==turn){turn='';if(data.placed)void verify(data.placed);}}
 // The newest page is a run without gaps, and what is older goes on from its last row. So it counts only a row that lies within it.
 function settle(j,to){
  const row={...j},page=firstPage('jobs'),last=page.at(-1);if(to)row.folder=to;else delete row.folder;if(placeOf(row)!==placeOf(j))selected.delete(j.id);
  forget([j.id]);pool.delete(j.id);
  if(to){pool.set(j.id,row);if(!j.folder&&page.some(x=>x.id===j.id))data.recent--;}
  else{past.jobs.rows.push(row);if(j.folder&&(data.has_more!==true||!last||j.created>last.created||j.created===last.created&&j.id>last.id))data.recent++;}
  data.jobs=data.jobs.map(x=>x.id===j.id?row:x);
 }
 // Also when every row of the first page has left. The next one is its first then, until the server tells the new page.
 function again(){data.recent||=1;data=withOlder({...data,jobs:firstPage('jobs'),trash:firstPage('trash')});studio.sync(data);draw();}
 const viewed=()=>!by('history').hidden;
 // Which folders the next answer should tell about, and pictures that may be in one.
 function asks(also){
  const at=data.jobs.find(j=>j.id===studio?.current()),ids=new Set([open&&viewed()?open:'',at?.folder].filter(id=>id&&id!==LOST)),other=at?.result?.redrawn||at?.options?.redraw_of,more=[...also,data.jobs.some(j=>j.id===other)?'':other].filter(id=>/^[a-f0-9]{32}$/.test(id??'')); // The two pictures of one request know each other, wherever they are.
  return {...(ids.size?{'X-NoctQ-Folders':[...ids].join()}:{}),...(more.length?{'X-NoctQ-Also':more.join()}:{})};
 }

 // ---- the library
 const searches=(words,filter)=>!!words.trim()||filter==='starred';
 const lying=(words,filter)=>data.jobs.filter(j=>open?j.folder===open:!j.folder||j.folder!==LOST&&searches(words,filter));
 function empty(words,filter){
  if(open&&words.trim())return quoted(open)+'裡沒有符合的圖。到「成品」搜尋，會找所有的資料夾。';
  if(open&&!searches(words,filter)&&filter==='all')return find(open)?.rows?'載入中…':'這裡還沒有圖。看圖時按下面的資料夾圖示，就會放進來。一次要放很多張，在圖庫按「多選」。';
  return !open&&!searches(words,filter)&&filter==='all'&&all().some(f=>f.rows)?'圖都收進資料夾了。新畫的圖會出現在這裡。':'';
 }
 // The list that goes on after its last row: the open folder, or a search through all of them when the finished ones have no more.
 function side(words){
  if(open)return sideOf(open);
  const found=words&&finds.get(words);
  return found?.left&&!(data.has_more===true&&(past.jobs.query!==words||past.jobs.left!==false))?found:null;
 }
 let looking=0,wanted='';
 // A search among the finished ones looks through the folders as well, without another press.
 function seek(words){
  if(words===wanted)return;clearTimeout(looking);wanted='';if(!words||finds.has(words)||!all().some(f=>f.rows))return;
  wanted=words;looking=setTimeout(async()=>{
   wanted='';
   const typed=by('search').value.trim(),found={folder:'any',more:'has_more',has:true,query:words,left:false,cursor:Object.create(null),last:null,all:NaN};finds.set(words,found);
   try{const page=await anywhere({...(typed?{q:typed}:{}),...(onlyStars()?{starred:'1'}:{})});found.left=page.has_more;found.cursor[words]=page.jobs.at(-1);take(page);}catch{finds.delete(words);}
  },200);
 }
 // Pictures for the conversation may come from several folders, so they stay chosen.
 function go(place,{focus=true}={}){
  if(showTrash)switchHistory(false);
  open=place;if(!el('history').classList.contains('for-talk')){managing=false;selected.clear();}el('filter').value='all';el('search').value='';maxRows=PAGE_ROWS;by('history').scrollTop=0;draw();void poll();
  if(focus)(shelf.querySelector('[aria-pressed=true]')??el('gallery')).focus({preventScroll:true});
 }
 // From somewhere else: the library opens at this folder.
 function show(place){document.querySelector('.batch-dialog[open]')?.close();if(imagePreview.open)imagePreview.close();studio.library(true);go(place);}
 const shelf=make('div','places'),shelves=btnOf('全部資料夾','ghost',FOLDER,()=>browse()),change=btnOf('資料夾的名稱與刪除','ghost',DOTS,()=>edit()),many=btnOf('','button','',()=>several([...selected]));
 function btnOf(label,cls,icon,press){
  const b=make('button',cls);b.type='button';b.onclick=press;
  if(icon)b.append(sign(icon));if(label){b.title=label;b.setAttribute('aria-label',label);}
  return b;
 }
 function sign(path){
  const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
  s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');p.setAttribute('d',path);s.append(p);return s;
 }
 const cover=(id,icon=FOLDER)=>{
  const box=make('span','folder-cover');box.append(sign(icon));if(!id)return box;
  const x=document.createElement('img');x.alt='';x.decoding='async';x.draggable=false;x.onerror=()=>x.remove();x.src='/api/thumb/'+id;box.append(x);return box;
 };
 const newest=()=>data.jobs.find(j=>!j.folder&&j.result&&!j.missing)?.id;
 const face=(name,n,id,icon,whole=false)=>[cover(id,icon),whole?make('span','folder-name whole',name):nameEnds(make('span','folder-name'),name),make('span','folder-count',n.toLocaleString())];
 const kept=new WeakMap(),differs=(node,key)=>kept.get(node)!==key&&!!kept.set(node,key);
 function drawShelf(){
  const list=[{id:'',name:'成品',count:data.pictures??0,cover:newest()},...all()],now=showTrash?null:open;
  change.hidden=!open||showTrash||!viewed();el('history').classList.toggle('in-folder',!!open&&!showTrash); // First of all, for it takes some of the room.
  if(differs(shelf,JSON.stringify([list.map(f=>[f.id,f.name,f.count,f.cover]),now]))){
   const had=shelf.contains(document.activeElement)&&document.activeElement.dataset.place;
   const old=new Map([...shelf.children].map(b=>[b.dataset.place,b]));
   shelf.replaceChildren(...list.map(f=>{
    const b=old.get(f.id)??(f.id?make('button','place'):el('gallery'));b.type='button';b.dataset.place=f.id;
    if(differs(b,JSON.stringify([f.name,f.count,f.cover]))){b.replaceChildren(...face(f.name,f.count,f.cover,f.id?FOLDER:GALLERY));b.setAttribute('aria-label',f.name+'，'+f.count+' 張');}
    b.setAttribute('aria-pressed',String(f.id===now));b.onclick=()=>f.id===now&&narrow.matches?browse():go(f.id); // On a phone only the open one has room, and it leads to the others.
    return b;
   }));
   if(typeof had==='string')[...shelf.children].find(b=>b.dataset.place===had)?.focus({preventScroll:true});
   shelf.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  shelves.classList.toggle('named',!all().length);if(shelves.lastChild.nodeType!==3)shelves.append('');shelves.lastChild.data=all().length?'':'新增資料夾';
 }
 function drawAll(){
  if(!ready)return;
  drawShelf();seek(open||showTrash?'':wantedRows());drawDeed();
  if(dialog.open&&asked)fill();
 }
 // A card of the library: a way into a folder, and where a picture is when a search has found it somewhere else.
 function card(node,j,whole){
  const words=node.querySelector('.job-meta'),actions=node.querySelector('.actions');let tag=words.querySelector('.job-place');
  const at=j.folder&&j.folder!==LOST&&(showTrash||j.folder!==open)?find(j.folder):null;
  if(!at)tag?.remove();
  else{
   if(!tag){tag=make('button','job-place text-action');tag.type='button';words.prepend(tag);}
   if(tag.dataset.at!==at.id+at.name){tag.dataset.at=at.id+at.name;tag.replaceChildren(sign(FOLDER),nameEnds(make('span'),at.name));tag.title='打開這個資料夾';tag.setAttribute('aria-label','在資料夾「'+at.name+'」，打開它');tag.onclick=()=>go(at.id);}
  }
  // The other controls are made anew now and then, see updateRow().
  queueMicrotask(()=>{
   const bin=actions.querySelector('.archive-row'),had=actions.querySelector('.into-folder');if(!ready||showTrash||!bin||!j.result||had&&had.dataset.whole===String(whole))return;had?.remove();
   const b=btnOf(whole?'整組移到資料夾':'移到資料夾','button inline-icon into-folder less',INTO,()=>void one(data.jobs.find(x=>x.id===j.id)??j,whole));b.dataset.whole=String(whole);b.setAttribute('aria-label',b.title+'：'+words.previousElementSibling.textContent.slice(0,20));actions.insertBefore(b,bin);
  });
 }
 function bulk(){if(ready){many.hidden=showTrash;many.disabled=!selected.size||archiving||!!busy;}}

 // ---- moving
 async function post(path,body){
  const r=await fetch('/api/folders'+path,{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'工作台沒有完成。');return out;
 }
 // One after the other: what is pressed while the server still works on the last one comes next.
 let queue=Promise.resolve();
 function act(work,failed){
  busy++;bulk();
  return queue=queue.then(async()=>{try{await work();}catch(e){toastError(failed+reason(e,'請再試一次。'));void poll();}finally{busy--;bulk();}});
 }
 // What lies beside the pictures that somebody looks at, from the moment of the press on. The list may tell of the move before its own answer is here.
 const around=()=>({canvas:studio.pictures(),large:imagePreview.open?previewList():[]});
 // The pictures leave the list that somebody looks at, and the one beside them comes, as when they are thrown away. undone: they come back, and the canvas stays as it is.
 function moved(places,beside,undone=false){
  const went=new Set(Object.keys(places)),goes=j=>{const now=data.jobs.find(x=>x.id===j.id);return went.has(j.id)||!now||placeOf(now)!==placeOf(j);};moves++;
  const large=imagePreview.open&&went.has(previewJob?.id)?beside.large:null,at=large?.findIndex(j=>j.id===previewJob.id),next=large&&(large.slice(at+1).find(j=>!goes(j))??large.slice(0,at).reverse().find(j=>!goes(j)));
  // The words in the box were written for the picture that they stand under. It is still there, so it stays the one that is changed.
  if(!undone&&went.has(studio.current()))studio.makeWay(goes,beside.canvas,!!prompt.value.trim()||ownPhoto(slots[0]));
  for(const [id,to] of Object.entries(places)){const j=data.jobs.find(x=>x.id===id)??(data.trash??[]).find(x=>x.id===id);if(j&&!j.archived_at)settle(j,to);selected.delete(id);}
  again();
  if(large&&imagePreview.open){
   if(previewList().some(j=>j.id===previewJob.id)){previewJob=data.jobs.find(j=>j.id===previewJob.id);previewPlace();}
   else if(next){fillPreview(next);if(previewLeads)studio.show(next);}else imagePreview.close();
  }
  void poll();
 }
 const nowhere=()=>{if(document.activeElement===document.body)restingPlace().focus({preventScroll:true});};
 const back=(from,made)=>()=>{const beside=around();return act(async()=>{await post('/move',{places:from,...(made?{unless_empty:made}:{})});moved(from,beside,true);toast('已復原。');nowhere();},'沒有復原。');};
 // As the number of a folder does, this counts the pictures. A try that failed is moved along, and is none.
 const count=ids=>ids.filter(id=>data.jobs.find(j=>j.id===id)?.status==='done').length;
 function put(ids,to){
  const beside=around();
  return act(async()=>{
   const {moved:from}=await post('/move',{ids,to:to||null}),went=Object.keys(from),n=count(went);moved(Object.fromEntries(went.map(id=>[id,to||null])),beside);
   const words=n>1?n+' 張':'';toast(!went.length?'已經在'+(to?quoted(to):'「成品」')+'了。':to?'已移'+(words&&' '+words)+'到'+quoted(to):'已放回「成品」'+(words&&'，'+words),went.length?back(from):false);nowhere();
  },'沒有移動。');
 }
 // The name of a folder that is there already means that one.
 function create(name,ids=null){
  const same=all().find(f=>f.name===name.trim().replace(/\s+/g,' '));
  if(same)return ids?put(ids,same.id):(viewed()?go:show)(same.id);
  const beside=around();
  return act(async()=>{
   const made=await post('',{name,...(ids?.length?{ids}:{})}),from=made.moved,went=Object.keys(from),n=count(went);
   if(!ids){await poll();(viewed()?go:show)(made.id);return;}
   data.folders=[{id:made.id,name:made.name,count:n,rows:went.length,cover:null},...all()];moved(Object.fromEntries(went.map(id=>[id,made.id])),beside);toast('已放進新的「'+made.name+'」'+(n>1?'，'+n+' 張':''),went.length?back(from,made.id):false);nowhere();
  },ids?'沒有移動。':'沒有新增。');
 }

 // ---- the window with the folders: where a picture goes, or which folder to look at
 const dialog=make('dialog','folder-dialog'),title=make('h2'),shut=make('button','image-preview-close','×'),scope=make('div','switch folder-scope'),grid=make('div','folder-grid'),none=make('p','quiet'),form=make('form','folder-new'),name=make('input'),add=make('button','button');
 let asked=null; // {title, ways: [[words, ids()]], way, from: the only place they are at, or null, act}
 function ask(what){
  if(dialog.open)return;asked={way:0,...what};editing.hidden=true;form.hidden=grid.hidden=false;name.value='';kept.delete(grid);fill();dialog.showModal();
  const first=grid.querySelector('button:not(:disabled)');if(first)first.focus({preventScroll:true});else caret(name,shut);grid.scrollTop=0;
 }
 function fill(){
  title.textContent=asked.title;scope.hidden=!(asked.ways?.length>1);
  if(!scope.hidden&&differs(scope,JSON.stringify([asked.way,asked.ways.map(([words])=>words)])))scope.replaceChildren(...asked.ways.map(([words],n)=>{const b=btnOf('','','',()=>{asked.way=n;fill();scope.children[n].focus({preventScroll:true});});b.textContent=words;b.setAttribute('aria-pressed',String(n===asked.way));return b;}));
  const moving=!!asked.ways,list=[...(!moving||asked.from!==''?[{id:'',name:'成品',count:data.pictures??0,cover:newest()}]:[]),...all()];
  none.hidden=all().length>0;none.textContent=moving?'還沒有資料夾。取個名字，圖就放進去。':'還沒有資料夾。取個名字新增一個，再把喜歡的圖移進去。';
  add.textContent=moving?'新增並移入':'新增';
  if(!differs(grid,JSON.stringify([list.map(f=>[f.id,f.name,f.count,f.cover]),asked.from,moving,showTrash?'trash':open])))return;
  const had=grid.contains(document.activeElement)&&document.activeElement.dataset.place;
  grid.replaceChildren(...list.map(f=>{
   const b=btnOf('','folder-tile','',()=>{const {act,ways,way}=asked;dialog.close();act(f.id,ways?.[way][1]);}),at=moving&&f.id===asked.from;
   b.dataset.place=f.id;b.append(...face(f.name,f.count,f.cover,f.id?FOLDER:GALLERY,true));b.disabled=at;b.setAttribute('aria-label',f.name+'，'+f.count+' 張'+(at?'，目前在這裡':''));
   if(at)b.lastChild.textContent='目前在這裡';if(!moving&&!showTrash&&f.id===open)b.setAttribute('aria-current','true');
   return b;
  }));
  if(typeof had==='string')[...grid.children].find(b=>b.dataset.place===had)?.focus({preventScroll:true});
 }
 const browse=()=>ask({title:'資料夾',act:id=>(viewed()?go:show)(id)});
 const onlyPlace=jobs=>{const at=new Set(jobs.map(placeOf));return at.size===1?[...at][0]:null;};
 const moveTo=async(to,ids,typed=name.value)=>{let list;try{list=await ids();}catch(e){return toastError(reason(e,'請稍後再試。'));}return to===null?create(typed,list):put(list,to);};
 const ofGroup=(id,place)=>async()=>(await wholeFamily(id,place)).filter(eligible).map(j=>j.id);
 function waysOf(j){const n=groupAt(familyOf(j),placeOf(j));return [['只移這張',()=>[j.id]],...(n>1?[['整組 '+n+' 張',ofGroup(familyOf(j),placeOf(j))]]:[])];}
 const one=(j,whole=false)=>ask({title:'移到資料夾',ways:waysOf(j),way:whole&&groupAt(familyOf(j),placeOf(j))>1?1:0,from:placeOf(j),act:moveTo});
 const group=(id,place)=>ask({title:'整組移到資料夾',ways:[['',ofGroup(id,place)]],from:place,act:moveTo});
 const several=ids=>{if(ids.length)ask({title:'移 '+ids.length+(count(ids)===ids.length?' 張':' 筆')+'到資料夾',ways:[['',()=>ids]],from:onlyPlace(data.jobs.filter(j=>ids.includes(j.id))),act:moveTo});};

 // ---- the name of a folder, and its end
 const editing=make('form','folder-edit'),label=make('label','','名稱'),newName=make('input'),deeds=make('div','actions'),erase=btnOf('','button danger-outline','',()=>{const id=open;dialog.close();throwAway(id);}),save=make('button','primary','改名'),told=make('p','quiet');
 function edit(){
  if(dialog.open||!open)return;asked=null;const f=find(open);scope.hidden=grid.hidden=form.hidden=none.hidden=true;editing.hidden=false;
  title.textContent=f.name;newName.value=f.name;told.textContent=f.rows?'刪除資料夾不會刪圖。'+(f.count?'裡面的 '+f.count+' 張會回到「成品」，':'')+'也可以復原。':'裡面沒有圖。';dialog.showModal();
  if(finger.matches)save.focus({preventScroll:true});else newName.select();
 }
 const rename=(id,to)=>act(async()=>{const {name:now,was}=await post('/name',{id,name:to});await poll();if(now!==was)toast('已改名為「'+now+'」',()=>rename(id,was));},'沒有改名。');
 const throwAway=id=>act(async()=>{
  const words=quoted(id),{changed}=await post('/delete',{id});open='';await poll();again();
  toast('已刪除'+words+(changed?'，'+changed+' 張回到「成品」':''),()=>act(async()=>{await post('/delete',{id,back:true});await poll();if(viewed()&&!showTrash)go(id);toast('已復原'+quoted(id)+'。');},'沒有復原。'));el('gallery').focus({preventScroll:true});
 },'沒有刪除。');

 // ---- the picture that is looked at
 const deed=make('div','deed');deed.id='folderDeed';const head=make('strong'),where=make('small'),which=make('div','switch'),chips=make('div','row');let whole=false,deedFor=null;
 function canvas(now){if(deedFor!==now?.id)whole=false;deedFor=now?.id;job=now;drawDeed();}
 // Two presses for the usual case: its sign in the row below the picture, and one of the folders that got something last.
 function drawDeed(){
  if(!ready)return;
  const j=job&&(data.jobs.find(x=>x.id===job.id)??job),ways=j?waysOf(j):[],at=j?placeOf(j):'',list=all().filter(f=>f.id!==at);deed.hidden=sentFrom.hidden=el('intoMenu').hidden=!j;if(!j)return;
  sentFrom.hidden=!find(at);if(find(at)&&differs(sentFrom,at+find(at).name)){sentFrom.replaceChildren(sign(FOLDER),nameEnds(make('span'),find(at).name));sentFrom.title='打開資料夾「'+find(at).name+'」';}
  if(!differs(deed,JSON.stringify([j.id,at,find(at)?.name,ways.map(w=>w[0]),whole,list.map(f=>[f.id,f.name])])))return;
  const had=deed.contains(document.activeElement)&&[...deed.querySelectorAll('button')].indexOf(document.activeElement);
  head.textContent=at?'換資料夾':'移到資料夾';where.textContent=at?'現在在'+quoted(at)+'。':'移進去就不在「成品」裡，只在那個資料夾看得到。';
  which.hidden=ways.length<2;which.replaceChildren(...ways.map(([words],n)=>{const b=btnOf('','','',()=>{whole=!!n;drawDeed();});b.textContent=words;b.setAttribute('aria-pressed',String(!!n===whole));return b;}));
  const pick=(words,icon,press)=>{const b=btnOf('','button',icon,()=>{el('intoMenu').open=false;press();});b.append(nameEnds(make('span'),words));return b;},ids=()=>ways[whole&&ways[1]?1:0][1];
  chips.replaceChildren(...(at?[pick('放回成品',GALLERY,()=>void moveTo('',ids()))]:[]),...list.slice(0,at?2:3).map(f=>pick(f.name,FOLDER,()=>void moveTo(f.id,ids()))),pick(all().length?'其他…':'新增資料夾',INTO,()=>one(j,whole)));
  if(had!==false&&had>=0)deed.querySelectorAll('button')[had]?.focus({preventScroll:true});
 }
 const sentFrom=btnOf('','ghost named','',()=>show(placeOf(data.jobs.find(j=>j.id===job?.id))));sentFrom.id='canvasFolder';sentFrom.hidden=true;
 // The other places of a group, in the window that shows it.
 function places(box,id,place,choose){
  const at=id?data.spread?.[id]:null;box.hidden=!at;if(!at)return;
  const list=['',...all().map(f=>f.id)].filter(p=>at[p]);if(!differs(box,JSON.stringify([id,place,list.map(p=>[p,at[p],find(p)?.name])])))return;
  box.replaceChildren(...list.map(p=>{const b=btnOf('','','',()=>{choose(p);[...box.children].find(x=>x.getAttribute('aria-pressed')==='true')?.focus({preventScroll:true});});b.append(nameEnds(make('span'),p?find(p).name:'成品'),' '+at[p]);b.setAttribute('aria-pressed',String(p===place));return b;}));
 }

 function start(){
  const group=el('gallery').parentElement,trash=el('trash');
  el('gallery').className='place';shelf.setAttribute('role','group');shelf.setAttribute('aria-label','看哪裡的圖');
  shelf.append(el('gallery'));group.replaceWith(shelf);shelf.after(shelves,change,trash);shelves.id='foldersOpen';change.id='folderEdit';change.hidden=true;
  trash.className='ghost named';const n=el('trash-count');trash.replaceChildren(sign('M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5'),make('span','when-wide','垃圾桶'),n);trash.title='垃圾桶';
  shelf.addEventListener('wheel',e=>{if(!e.shiftKey&&!e.deltaX&&shelf.scrollWidth>shelf.clientWidth){shelf.scrollLeft+=e.deltaY;e.preventDefault();}},{passive:false});
  many.id='bulkFolder';many.append('移到資料夾');el('bulkAction').before(many);
  // The menu of the canvas, and the large view of a phone.
  deed.append(head,where,which,chips);which.setAttribute('role','group');which.setAttribute('aria-label','移哪幾張');el('intoMenu').lastElementChild.append(deed);el('canvasSize').after(sentFrom);
  setIcon(el('canvasInto'),'移到資料夾',INTO);
  const into=btnOf('移到資料夾','ghost',INTO,()=>void one(data.jobs.find(j=>j.id===previewJob.id)??previewJob));into.id='previewFolder';el('previewDrop').before(into);
  // The window.
  dialog.id='folderDialog';title.id='folderTitle';dialog.setAttribute('aria-labelledby','folderTitle');shut.type='button';shut.title='關閉（Esc）';shut.setAttribute('aria-label','關閉');shut.onclick=()=>dialog.close();
  name.type=newName.type='text';name.id='folderName';newName.id='folderNewName';name.autocomplete=newName.autocomplete='off';name.enterKeyHint=newName.enterKeyHint='done';name.placeholder='新資料夾的名稱';name.setAttribute('aria-label','新資料夾的名稱');scope.setAttribute('role','group');scope.setAttribute('aria-label','移哪幾張');
  const top=make('div','queue-head');top.append(title,shut);form.append(name,add);form.id='folderNew';label.append(newName);save.id='folderSave';erase.id='folderErase';erase.append('刪除資料夾');deeds.append(erase,save);editing.append(label,told,deeds);editing.id='folderChange';
  dialog.append(top,scope,none,grid,form,editing);document.body.append(dialog);
  form.onsubmit=e=>{e.preventDefault();const {act,ways,way}=asked;dialog.close();if(ways)act(null,ways[way][1]);else create(name.value);};
  editing.onsubmit=e=>{e.preventDefault();const id=open,to=newName.value;dialog.close();void rename(id,to);};
  dialog.addEventListener('close',()=>{asked=null;});
  // A phone goes back from a folder to the finished ones first, and then out of the library.
  new MutationObserver(()=>{drawShelf();if(viewed()&&open)void poll();}).observe(el('history'),{attributes:true,attributeFilter:['hidden']});
  backCloses(change,()=>!change.hidden,()=>go(''));
  ready=true;draw();
 }
 document.addEventListener('DOMContentLoaded',start);
 // at: after a pull the same folder is open again. leave: the finished pictures are, for one of them has just come.
 return Object.freeze({join,keep,loaded,at:id=>{if(find(id))open=id;},leave:()=>{open='';},sizes,side,rows:lying,empty,asks,open:()=>open,draw:drawAll,card,bulk,canvas,places,one,group,several,show,browse,into:(j,to)=>put([j.id],to),says:j=>{const f=j&&find(j.folder);return f?'在「'+f.name+'」':'';},name:j=>find(j?.folder)?.name??''});
})();
