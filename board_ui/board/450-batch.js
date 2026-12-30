;
/* v15.4 candidate; append after board.js. Exact accepted IDs only; no network submission. */
(() => {
 'use strict';
 const idOk=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
 let loading=false,toolsKey='',dismissed=null,batch=null,order=[],selected=new Set(),versionRoot=null,versionPlace='',mode='batch',lastKey='',opener=null,ofIsland=null;
 const host=el('stage');
 const bar=document.createElement('section');bar.className='batch-strip';bar.hidden=true;bar.setAttribute('aria-label','批次候選');
 const barText=document.createElement('span');barText.setAttribute('role','status');
 const open=document.createElement('button');open.type='button';open.className='text-action';open.textContent='挑選';open.title='一次選幾張，拿來對照、下載或移走';
 const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='icon';dismiss.textContent='×';dismiss.title='收起批次列';dismiss.setAttribute('aria-label','收起批次列');
 dismiss.onclick=()=>{if(candidates){toast('批次還在進行，完成後才能收起。');return}dismissed=batch?.id;batch=null;sync()};
 // The one on the screen was chosen. The others of the series go to the trash, except the favourites, and can come back.
 const only=document.createElement('button');only.type='button';only.className='text-action';only.textContent='只留這張';only.title='同一批的其他張移到垃圾桶，可以復原';
 only.onclick=()=>{const here=studio?.current(),rest=batch.ids.filter(id=>id!==here&&pickable(id)&&!starred(id));if(rest.length)void archiveNow(rest,true);};
 bar.append(barText,open,only,dismiss);host.append(bar);
 const dialog=document.createElement('dialog');dialog.className='batch-dialog';dialog.setAttribute('aria-labelledby','batchSheetTitle');
 const head=document.createElement('div');head.className='batch-dialog-head';
 const title=document.createElement('h2');title.id='batchSheetTitle';head.append(title);
 const close=document.createElement('button');close.type='button';close.className='button';close.textContent='關閉';close.onclick=()=>dialog.close();head.append(close);
 const note=document.createElement('p');note.className='quiet';note.setAttribute('role','status');
 const tools=document.createElement('div');tools.className='batch-actions';
 const compareNote=document.createElement('p');compareNote.className='quiet';compareNote.setAttribute('role','status');
 const grid=document.createElement('div');grid.className='batch-grid';
 close.classList.add('batch-close');head.insertBefore(note,close);
 const line=document.createElement('div');line.className='batch-line';line.append(compareNote,tools);
 const places=document.createElement('div');places.className='switch batch-places';places.setAttribute('role','group');places.setAttribute('aria-label','這組放在哪裡');places.hidden=true;head.insertBefore(places,close);
 dialog.append(head,line,grid);document.body.append(dialog);
 function jobs(){return Array.isArray(data.jobs)?data.jobs:[]}
 function find(id){return jobs().find(j=>j.id===id)}
 const starred=id=>!!find(id)?.starred;
 function available(j){return !!j&&idOk(j.id)&&j.status==='done'&&!j.archived_at&&!j.missing&&j.result?.url==='/image/'+j.id}
 const pickable=id=>{const j=find(id);return !!j&&eligible(j)&&!j.archived_at};
 let lastPick=null;
 function button(text,action,focusKey){const b=document.createElement('button');b.type='button';b.className='button';b.textContent=text;if(focusKey)b.dataset.batchFocus=focusKey;b.onclick=action;return b}
 function caption(j){
  if(!j)return '目前歷史未載入或記錄已移除';
  if(j.archived_at)return '在垃圾桶，無法選用';
  if(j.missing)return '原檔不可用';
  return j.status==='done'?'已完成':noPicture(j);
 }
 function sourceLabel(j){
  if(!j?.reference_url)return '沒有底圖';
  if(j.reference_url!=='/reference/'+j.id)return '底圖來源無法確認';
  const parent=j.options?.previous;
  return idOk(parent)?'來源：歷史成品 '+parent.slice(0,8)+' · 使用此任務保留的底圖副本':'來源：此任務保留的底圖副本';
 }
 function sourceLine(j,container){
  let node=container.querySelector('.batch-source-line');
  if(!j?.reference_url||j.archived_at){node?.remove();return}
  if(!node){node=document.createElement('div');node.className='batch-source-line';container.append(node)}
  node.replaceChildren();
  const label=document.createElement('span');label.className='quiet';label.textContent=sourceLabel(j);node.append(label);
  const link=button('看整組',()=>openVersions(j.id,link));node.append(link);
 }
 const idsAt=place=>familyIds(jobs().filter(j=>placeOf(j)===place),versionRoot).reverse();
 function currentIds(){
  if(mode!=='batch')return idsAt(versionPlace);
  const gone=new Set([...(data.trash??[]),...jobs().filter(placeOf)].map(j=>j.id)),left=order.filter(id=>!gone.has(id));
  return [...left.filter(starred),...left.filter(id=>!starred(id))];
 }
 // A few pictures need no wide sheet. The width stays while it is open, so that nothing moves away from the pointer.
 function openSheet(){const n=currentIds().length;dialog.style.maxWidth=n<=4?Math.max(620,n*360+60)+'px':'';lastKey='';dialog.showModal();render()}
 // Every picture keeps its number, however many of the older ones are loaded.
 const sizeOfGroup=ids=>Math.max(groupAt(versionRoot,versionPlace),ids.length),nameOf=(id,ids=currentIds())=>mode==='batch'?'候選 '+(batch.ids.indexOf(id)+1):'版本 '+(sizeOfGroup(ids)-ids.indexOf(id));
 function openVersions(id,trigger){
  if(!idOk(id)||dialog.open)return;
  const j=find(id);if(!j)return;
  mode='versions';versionPlace=placeOf(j);const root=versionRoot=familyOf(j);selected.clear();opener=trigger;loading=true;openSheet();
  const near=()=>grid.querySelector('[aria-current]')?.scrollIntoView({block:'center'});near();
  void wholeFamily(root).catch(e=>toastError(reason(e,'請稍後再試。'))).then(()=>{if(versionRoot!==root)return;loading=false;const had=lastKey;render();if(lastKey!==had)near();});
 }
 // Nothing else can run during a batch, so its jobs are the ones created right after the first.
 function follow(){
  const view=ofIsland??(data.batch||data.last_batch);if(!view||view.total<2||!ofIsland&&view.id===dismissed)return;
  if(batch?.id!==view.id){batch={id:view.id,ids:[]};order=[];selected.clear();}
  batch.total=view.total;const here=new Set([...jobs(),...(data.trash??[])].map(j=>j.id)),ids=view.ids.filter(id=>here.has(id));
  if(ids.length<=batch.ids.length)return;
  batch.ids=ids;
  order=[...order.filter(id=>batch.ids.includes(id)),...batch.ids.filter(id=>!order.includes(id))];lastKey='';
 }
 function stateKey(){
  const ids=currentIds();
  return JSON.stringify([mode,versionPlace,data.spread?.[versionRoot],sizeOfGroup(ids),ids,ids.map(id=>{const j=find(id);return [id,j?.status,j?.stage,j?.archived_at,j?.missing,j?.result?.url,j?.result?.checks,j?.result?.followed,j?.result?.seed,j?.reference_url,j?.options?.previous,j?.starred]}),[...selected]]);
 }
 function imageFor(j){
  const img=document.createElement('img');img.loading='lazy';img.decoding='async';img.alt='';img.onload=()=>img.classList.add('is-loaded');
  setThumb(img,j.result.thumb_url,j.result.url);showClear(img,j.result);
  img.addEventListener('error',()=>{if(img.src.endsWith(j.result.url)){img.hidden=true;img.parentElement.dataset.error='圖片無法載入'}});
  return img;
 }
 const pictures=()=>currentIds().map(find).filter(available);
 // On a phone it opens over the sheet, and a swipe turns to the next one of the group. The way back leads here again.
 function showResult(id){
  const j=find(id);if(!available(j)){lastKey='';render();return}
  if(mode!=='batch'&&narrow.matches){openImagePreview(j,document.activeElement,pictures,false);return}
  dialog.close();studio.show(j);
 }
 for(const id of ['previewEdit','previewInfo'])el(id).addEventListener('click',()=>{if(dialog.open)dialog.close()}); // They go on at the canvas.
 // The picture carries its controls, as in the library, so every card has the same height however many there are.
 function card(id){
  const j=find(id),ready=available(j),card=document.createElement('article');card.className='batch-card';
  const thumb=document.createElement('div');thumb.className='batch-thumb';
  const pick=document.createElement('label'),box=document.createElement('input');pick.className='batch-pick';pick.title='選取。按住 Shift 可以選一整段';box.type='checkbox';box.dataset.batchFocus='pick-'+id;
  box.onclick=e=>{
   const ids=currentIds(),from=ids.indexOf(lastPick),to=ids.indexOf(id);
   for(const at of e.shiftKey&&from>=0?ids.slice(Math.min(from,to),Math.max(from,to)+1):[id])if(box.checked&&pickable(at))selected.add(at);else selected.delete(at);
   lastPick=id;render();
  };
  pick.append(box);
  if(ready){
   const show=button('',()=>showResult(id),'view-'+id);show.className='batch-open';show.title='在畫布查看';show.append(imageFor(j));
   const star=button('',()=>void toggleStar(find(id)??j),'star-'+id);star.className='batch-star star';showStar(star,j);
   thumb.append(show,star);
  }else if(j&&!j.archived_at){const none=document.createElement('div');none.className='batch-open none';none.append(...lacking(j));thumb.append(none);} // laid out like a picture
  else{const state=document.createElement('p');state.className='batch-status';state.textContent=caption(j);thumb.append(state)}
  const deeds=document.createElement('div');deeds.className='batch-deeds';
  if(pickable(id)){
   thumb.append(pick);
   let place=0;const drop=archiveIcon(j,false,()=>grid.children[Math.min(place,grid.children.length-1)]?.querySelector('.archive-row'));
   drop.dataset.batchFocus='trash-'+id;drop.addEventListener('click',()=>{place=[...grid.children].indexOf(card)},true);deeds.append(drop);
  }
  if(deeds.children.length)thumb.append(deeds);
  const view=ready&&checkView(j.result.checks,j.result.followed);
  if(view){const flag=document.createElement('span');flag.className='job-flag';flag.textContent='請確認';flag.title=view.items.map(x=>x.title+(x.detail?'：'+x.detail:'')).join('\n');thumb.append(flag)}
  const line=document.createElement('div'),name=document.createElement('h3'),seed=document.createElement('span');line.className='batch-name';
  const actualSeed=j?.result?.seed??j?.options?.seed;seed.className='quiet';seed.textContent=Number.isInteger(actualSeed)?'種子 '+actualSeed:'';line.append(name,seed);
  card.append(thumb,line);
  if(mode!=='batch'&&j){const words=document.createElement('p');words.className='batch-words';words.textContent=words.title=asked(j)||kindName(j);card.append(unfolds(words))}
  if(j?.status==='failed'&&j.error){const failure=document.createElement('p');failure.className='quiet';failure.textContent=j.error;card.append(failure)}
  if(j?.status==='failed'&&!j.archived_at)card.append(button(redoLabel(j,'帶回設定（不送出）'),()=>{const fresh=find(id);if(!fresh||fresh.status!=='failed'||fresh.archived_at){lastKey='';render();return}dialog.close();redo(fresh)},'restore-'+id));
  return card;
 }
 let cards=new Map();
 function beside(label,a,b,ids){
  const apart=mode!=='batch'&&placeOf(a)!==placeOf(b),name=j=>(apart?(noctqFolders.name(j)||'成品')+' · 版本 '+(groupAt(versionRoot,placeOf(j))-idsAt(placeOf(j)).indexOf(j.id)):nameOf(j.id,ids))+(Number.isInteger(j.result.seed)?' · 種子 '+j.result.seed:'');
  const both=button(label,()=>openCompare({reference_url:a.result.url,result:b.result},both,[name(a),name(b)]),'compare');return both;
 }
 // One after the other, or the browser takes only some of them.
 async function saveAll(list){for(const j of list){downloadPng(j.result).click();await new Promise(ok=>setTimeout(ok,250))}}
 // Nothing is chosen: what can be done with all of the group.
 function wholeTools(pictures,ids){
  const [a,b]=[pictures.at(-1),pictures[0]];
  if(pictures.length>1){
   const on=!pictures.every(j=>j.starred);
   tools.append(beside('對照頭尾',a,b,ids),button(on?'整組收藏':'取消整組收藏',async()=>{if(await setStars(pictures.map(j=>j.id),on))toast(on?'已收藏整組 '+pictures.length+' 張':'已取消整組收藏')},'star'),
    button('整組下載',()=>void saveAll(pictures),'download'));
   tools.lastChild.title='一張一張下載，共 '+pictures.length+' 張。瀏覽器可能會先問你要不要允許。';tools.querySelector('[data-batch-focus=compare]').title=(data.spread?.[versionRoot]?'這裡':'')+'最早的一張和最新的一張並排';
  }
  const root=versionRoot,place=versionPlace,bin=button('整組移到垃圾桶',()=>void trashFamily(root,bin,null,place),'trash');tools.append(button('整組移到資料夾',()=>noctqFolders.group(root,place),'folder'),bin);
  if(narrow.matches&&tools.children.length>2){const more=button('更多',()=>{tools.classList.add('all');tools.querySelector('.button').focus({preventScroll:true});},'more');tools.append(more);}
 }
 function renderTools(){
  const ids=currentIds(),able=ids.filter(pickable),plain=able.filter(id=>!starred(id));
  const picks=(mode==='batch'?ids:familyIds(jobs(),versionRoot).reverse()).filter(id=>selected.has(id)),far=picks.filter(id=>!ids.includes(id)).length,pictures=picks.map(find).filter(available);if(mode!=='batch')pictures.reverse(); // the older one stands on the left
  // A check that comes in later is no reason to replace a button that is just being pressed.
  const key=JSON.stringify([mode,ids,able,plain,picks,ids.map(find).filter(available).map(j=>j.id)]);if(key===toolsKey)return;toolsKey=key;tools.replaceChildren();if(picks.length)tools.classList.remove('all');
  const group=mode!=='batch',kept=able.length-plain.length;
  compareNote.textContent=picks.length?'已選 '+picks.length+' 張'+(far?'，'+far+' 張在別的地方':''):able.length<2?group&&able.length?'勾選後可以移到資料夾、下載或移到垃圾桶。':'':!group?'勾選後可以對照、下載或移到垃圾桶。':kept?plain.length?'整組移到垃圾桶時，收藏的 '+kept+' 張會留下。':'這組都是收藏，移到垃圾桶之前會先問你。':'勾選圖片，就只處理那幾張。';
  if(able.length>1){
   // Favourites are kept out of "all", so that all but the good ones can go in two clicks.
   const every=plain.length?plain:able,full=every.every(id=>selected.has(id));
   tools.append(button(full?'取消選取':every.length<able.length?'全選（不含收藏）':'全選',()=>{selected=new Set(full?[]:[...selected,...every]);render()},'all'));
  }
  if(group&&window.noctqDiagnose){const look=button(noctqDiagnose.button(picks),()=>noctqDiagnose.open(find(ids.includes(studio.current())?studio.current():picks[0]??ids[0]),look,picks.length?picks:null),'diagnose');tools.append(look);}
  if(!picks.length){if(group&&able.length>1)wholeTools(ids.map(find).filter(available),ids);return}
  const [a,b]=pictures;
  if(picks.length===2&&b){
   tools.append(beside('對照',a,b,ids));
  }else if(picks.length===1&&a&&a.reference_url==='/reference/'+a.id){const before=button('和底圖對照',()=>openCompare(a,before),'compare');tools.append(before)}
  if(a)tools.append(button('下載',()=>void saveAll(pictures),'download'));
  tools.append(button('移到資料夾',()=>noctqFolders.several(picks),'folder'),button('移到垃圾桶',()=>void archiveNow(picks,true),'trash'));
 }
 function say(){
  const here=currentIds().length,all=groupAt(versionRoot,versionPlace),lost=currentIds().map(find).filter(j=>j?.status==='failed').length,words=mode==='batch'?'已開始 '+batch.ids.length+' / '+batch.total+' 張':all+' 張，新的在前'+(lost?'，'+lost+' 張沒畫出來':'')+(loading&&here<all?'。正在載入更早的…':'');
  if(note.textContent!==words)note.textContent=words;
 }
 function render(){
  if(!dialog.open)return;
  say();const key=stateKey();if(key===lastKey)return;lastKey=key;
  const active=document.activeElement,focus=dialog.contains(active)?active?.dataset?.batchFocus:null;
  const ids=currentIds(),keep=new Map(),now=studio?.current();
  if(!ids.length){dialog.close();return}
  selected=new Set([...selected].filter(id=>pickable(id)&&(mode==='batch'?ids.includes(id):familyOf(find(id))===versionRoot))); // What was chosen at another place of the group stays chosen, so two of them can be compared.
  title.textContent=mode==='batch'?'批次候選':'這組圖';noctqFolders.places(places,mode==='batch'?null:versionRoot,versionPlace,place=>{versionPlace=place;render();});
  // A few versions get large pictures, many get small ones. All stand in the shape of the first, and none is cut.
  const first=ids.map(find).find(available)?.result.size,shape=first?.[1]?first[0]/first[1]:4/3;
  grid.style.setProperty('--card',(ids.length<=4?300:ids.length<=10?230:186)+'px');grid.style.setProperty('--thumb',String(Math.max(.75,Math.min(1.8,shape))));
  const nodes=ids.map((id,i)=>{
   const j=find(id),own=JSON.stringify([mode,j?.status,j?.stage,j?.error,j?.archived_at,j?.missing,j?.result?.url,j?.result?.checks,j?.starred]);
   const old=cards.get(id),entry=old?.own===own?old:{own,node:card(id)};keep.set(id,entry);
   // The number changes when an older version goes. That needs no new picture.
   const name=nameOf(id,ids),node=entry.node;node.querySelector('h3').textContent=name+(id===now?' · 目前':'');node.classList.toggle('picked',selected.has(id));
   const box=node.querySelector('.batch-pick input');if(box)box.checked=selected.has(id);
   if(id===now)node.setAttribute('aria-current','true');else node.removeAttribute('aria-current');
   for(const [part,what] of [['.batch-open','在畫布查看'],['.batch-pick input','選取'],['.batch-star','收藏'],['.archive-row','移到垃圾桶']])node.querySelector(part)?.setAttribute('aria-label',what+'：'+name);
   return node;
  });
  cards=keep;nodes.forEach((node,i)=>{if(grid.children[i]!==node)grid.insertBefore(node,grid.children[i]??null)});
  while(grid.children.length>nodes.length)grid.lastElementChild.remove();
  renderTools();
  if(focus){const replacement=[...dialog.querySelectorAll('[data-batch-focus]')].find(n=>n.dataset.batchFocus===focus);if(replacement&&!replacement.disabled)replacement.focus({preventScroll:true})}
 }
 function sync(){
  const here=studio?.current();follow();bar.hidden=!batch||!!data.batch||!!here&&!batch.ids.includes(here)||batch.ids.filter(id=>find(id)&&!find(id).archived_at).length<2; // While it runs, the island counts. Another picture has nothing to do with it, and where one is left there is nothing to choose.
  if(batch){const drawn=batch.ids.filter(id=>{const j=find(id);return !j||!!j.result;}).length;barText.textContent=drawn<batch.total?'完成 '+drawn+' / '+batch.total+' 張':'';only.hidden=!batch.ids.includes(here)||!batch.ids.some(id=>id!==studio.current()&&pickable(id)&&!starred(id));}
  render();
 }
 // The island opens the series that it tells of. That one stays on the sheet, although another may have begun meanwhile.
 function openBatch(view,trigger){
  if(dialog.open)return;
  ofIsland=view;follow();mode='batch';selected.clear();opener=trigger;if(currentIds().length)openSheet();else ofIsland=null;
 }
 open.onclick=()=>{if(!batch||dialog.open)return;mode='batch';selected.clear();opener=open;openSheet()};
 dialog.addEventListener('close',()=>{if(dialog.open)return;document.body.append(el('toast'));lastKey=toolsKey='';selected.clear();cards.clear();grid.replaceChildren();if(opener?.isConnected)opener.focus({preventScroll:true});opener=null;if(ofIsland){ofIsland=null;if(batch?.id===dismissed)batch=null;sync();}});
 window.noctqBatchView=Object.freeze({sync,sourceLine,openVersions,openBatch,pictures});
})();

