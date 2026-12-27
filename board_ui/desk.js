'use strict';
/* What a mouse and a keyboard have beside the fingers: an arrow at each side of a picture, the arrow keys on the wall, and a menu under the right button.
   Every entry of the menu does what a button elsewhere does, so there is one of everything. Read after board.js and large.js. */
window.noctqDesk=(()=>{
 const by=id=>document.getElementById(id);
 const PATHS={
  open:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',edit:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',again:'M19.500 12a7.500 7.500 0 1 1-2.200-5.300L20 9.400M20 4v5.400h-5.400',
  star:'M12 4l2.400 5 5.600.700-4.100 3.800 1.100 5.500-5-2.700-5 2.700 1.100-5.500L4 9.700 9.600 9z',copy:'M9 9h11v11H9zM15 9V4H4v11h5',words:'M5 6h14M5 11h14M5 16h8',save:'M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4',
  size:'M4 6h16v12H4z',folder:'M4 6h5l2 2.500h9V18.500H4zM12 11v5M9.500 13.500h5',pick:'M4 12.500l4 4L16.500 8M11 16l.5.5L20 8',drop:'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',back:'M4 5v5h5M4.600 10a8 8 0 1 1-.6 4',
 };

 // ---- an arrow at each side of the picture, for a mouse. The keys do the same, so they are no stops for the Tab key.
 const sides=[];
 function side(holder,next,turn){
  for(const step of [-1,1]){
   const b=setIcon(btn('',()=>turn(step),'pic-turn turn-side'+(step>0?' next':'')),step>0?'下一張（→）':'上一張（←）',step>0?'m9 5 7 7-7 7':'m15 5-7 7 7 7');
   b.tabIndex=-1;b.hidden=true;
   // The keyboard stays where it was, and no press on it moves or enlarges the picture below.
   b.addEventListener('mousedown',e=>e.preventDefault());for(const kind of ['pointerdown','dblclick'])b.addEventListener(kind,e=>e.stopPropagation());
   holder.append(b);sides.push(()=>{b.hidden=!next(step);});
  }
 }
 let soon=0;
 const sync=()=>{soon||=requestAnimationFrame(()=>{soon=0;for(const s of sides)s();});};

 // ---- the arrow keys. In a box without words they have nothing to do, so they turn the picture there as well.
 const free=t=>{
  if(!(t instanceof Element))return true;
  const box=t.closest('textarea,input:not([type=checkbox],[type=radio],[type=range],[type=file])');
  if(t.closest('.side,.history,[role=radiogroup],[role=menu],details[open]'))return false;
  return box?!box.value:!t.closest('select,input,[contenteditable]:not([contenteditable=false])');
 };
 // Among all pictures the first press goes to one of them. From there the arrows move, and Enter opens.
 function onTheWall(e){
  const step={ArrowLeft:-1,ArrowRight:1}[e.key],large=by('bigOpen'),t=e.target;
  if(!step||e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||!studio.onWall()||document.querySelector('dialog[open]')||!free(t)||t.closest?.('#reel'))return;
  const first=document.querySelector('#reel .tile'),to=!large.checkVisibility()||t===large&&step>0?first:large;
  if(to){e.preventDefault();to.focus({preventScroll:to===large});if(to!==large)to.scrollIntoView({block:'nearest'});}
 }

 // ---- the menu under the right button
 let menu=null,from=null;
 const jobOf=id=>data.jobs.find(j=>j.id===id)??everyJob().find(j=>j.id===id);
 // While the page shows what it was before the change, the menu is about that one. Nobody throws away a picture that he does not see.
 function onStage(){
  const now=jobOf(studio.current()),before=!by('viewResult').hidden,old=before&&now?.options?.previous&&jobOf(now.options.previous);
  return {j:old||now,at:null,stage:true,sure:!before||!!old};
 }
 // Which picture is there. at: what the menu of choosing works on. many: the tile stands for its whole group, of so many pictures.
 // sure: whether j is the one under the pointer. An older one that is not known yet is asked for, and the next press finds it.
 function pictureAt(t){
  const standing=(shown,at,together)=>{
   const many=together&&shown&&!shown.archived_at?groupAt(familyOf(shown),placeOf(shown)):1,part=many>1?partAt(t):'',mine=part&&jobOf(part);
   if(part&&!mine)void wholeFamily(familyOf(shown),placeOf(shown)).catch(()=>{});
   return {j:mine||shown,at,shown,many,sure:!part||!!mine};
  };
  const card=t.closest('.batch-card[data-id]'),row=t.closest('#jobs .job'),tile=t.closest('#reel .tile-slot')?.querySelector('.tile');
  if(card)return {j:jobOf(card.dataset.id),at:card};
  if(row)return standing(everyJob().find(j=>'job-'+j.id===row.id),row,rowPiled());
  if(tile)return standing(jobOf(tile.dataset.job),tile,!noctqChoose.apart());
  const square=t.closest('#homeRow .sq[data-job]');if(square)return standing(jobOf(square.dataset.job),square,true);
  if(t.closest('#imagePreview .image-preview-frame'))return {j:previewJob?.id?jobOf(previewJob.id)??previewJob:null,large:true};
  const cell=t.closest('#canvasSet [data-id]');if(cell)return {j:jobOf(cell.dataset.id)};
  if(t.closest('#canvasSurface')&&!studio.home())return studio.onWall()?standing(jobOf(studio.current()),by('bigOpen'),!noctqChoose.apart()):onStage();
  return {};
 }
 const png=async j=>{
  try{await navigator.clipboard.write([new ClipboardItem({'image/png':fetch(j.result.url).then(r=>{if(!r.ok)throw Error();return r.blob();})})]);toast('已複製這張圖。');}
  catch{toast('沒有複製成功，可以改用下載。');}
 };
 const away=run=>()=>{noctqLarge.leave();run();};
 // As a press on it does, so the arrows lead to the same neighbours.
 function open({j,shown=j,at,stage}){
  if(!at)openImagePreview(j,document.activeElement,stage?studio.pictures:undefined);
  else if(at.matches('.batch-card'))openImagePreview(j,at.querySelector('.batch-open'),window.noctqBatchView.pictures);
  else if(at.matches('.job'))openImagePreview(j,at.querySelector('.preview'),cardsWith(shown,j));
  else studio.open(j,at);
 }
 // What the picture on the page has beside all others: a way to what it was, and to what is known about it. The size only tells.
 const ofStage=()=>['viewBase','canvasCompare','canvasMask','viewReport'].map(id=>by(id)).filter(b=>!b.hidden).map(b=>[b.textContent,b.querySelector('path').getAttribute('d'),()=>b.click()]);
 // A button with three dots opens the same list at its place, and a second press on it closes the list. id: another picture than the one on the page.
 let dotted={},pressedAt=null;
 addEventListener('pointerdown',()=>{pressedAt=menu&&dotted.menu===menu?dotted.button:null;},true);
 function dots(button,id){
  const again=pressedAt===button;pressedAt=null;const j=jobOf(id??studio.current()),r=button.getBoundingClientRect();if(again||!j)return;
  show({clientX:r.right,clientY:r.top,target:button},id?{j}:onStage());dotted={menu,button};
  // Beside the button and not on it, or the second of two quick presses would do what lies there.
  const left=r.left-8-menu.getBoundingClientRect().width;if(left>=8)menu.style.left=left+'px';
 }
 // [[name, sign, what it does, may it be pressed]], in groups. null: this one is not offered here.
 function entries(about){
  const {j,at,large,stage,many:tile=1,sure=true}=about;
  const chosen=at&&noctqChoose.chosen(at),busy=sending||restoring||pollingError;
  if(chosen?.length>1&&chosen.includes(j.id)){
   if(j.archived_at)return [[['還原這 '+chosen.length+' 筆',PATHS.back,()=>confirmArchive(chosen,false)]]];
   const all=chosen.map(jobOf).filter(Boolean),drawn=all.filter(x=>x.result).map(x=>x.id),starred=drawn.length>0&&drawn.every(id=>jobOf(id)?.starred);
   return [[
    [starred?'取消收藏這 '+drawn.length+' 張':'收藏這 '+drawn.length+' 張',PATHS.star,()=>void starAsked(drawn,!starred),drawn.length],
    ['移到資料夾',PATHS.folder,()=>noctqFolders.several(chosen)],
    talk&&['加入對話',by('previewTalk').querySelector('path').getAttribute('d'),away(()=>talk.bring(drawn)),drawn.length],
   ],[['把這 '+chosen.length+' 筆移到垃圾桶',PATHS.drop,()=>confirmArchive(chosen,true)]]];
  }
  if(j.archived_at)return [[!large&&['打開',PATHS.open,()=>open(about)],['還原',PATHS.back,()=>confirmArchive([j.id],false)],['複製提示詞',PATHS.words,()=>void copy(asked(j),'已複製提示詞。')]]];
  const sign=id=>by(id).querySelector('path').getAttribute('d'),ready=!!j.result&&!j.missing,plain=ready&&!j.result.alpha&&j.options?.backdrop!=='tile',size=plain&&j.result.size,larger=size&&refineSize(limits.refine,...size);
  const nth=tile>1&&sure&&turnOf(j)?.[0],one=nth?'第 '+nth+' 張':'這張'; // On a tile that stands for a group it is said which one is meant.
  const many=groupAll(familyOf(j),placeOf(j)),send=body=>away(()=>void sendNow({previous:j.id,...body}));
  return [stage?ofStage():[],[
   !large&&['打開大圖',PATHS.open,()=>open(about)],
   ready&&['改這張',PATHS.edit,away(()=>studio.change(j))],
   ready&&['再畫一張',PATHS.again,away(()=>void drawAgain(j,noctqRepair.weighs(j)?'/api/redraw':'/api/again')),!busy],
   larger&&['放大精修',sign('previewRefine'),send({refine:true,prompt:j.reference_url?'':j.prompt}),!busy],
   plain&&['去背',sign('previewCut'),send({backdrop:'none'}),!busy],
   ready&&['借畫風',sign('previewStyle'),away(()=>{studio.change(j);by('intentStyle').click();})],
   [redoLabel(j,'同樣設定'),sign('previewSame'),away(()=>redo(j))],
  ],[
   ready&&[j.starred?'取消收藏':'收藏',PATHS.star,()=>void starAsked([j.id],!j.starred)],
   ready&&sure&&[tile>1?'只移'+one+'到資料夾':'移到資料夾',PATHS.folder,()=>noctqFolders.several([j.id])],
   tile>1&&['整組 '+tile+' 張移到資料夾',PATHS.folder,()=>noctqFolders.group(familyOf(j),placeOf(j))],
   ready&&!!window.ClipboardItem&&['複製圖片',PATHS.copy,()=>void png(j)],
   ['複製提示詞',PATHS.words,()=>void copy(asked(j),'已複製提示詞。')],
   ready&&['下載',PATHS.save,()=>downloadPng(j.result).click()],
  ],[
   many>1&&['看整組 '+many+' 張',sign('previewGroup'),()=>{if(large)by('previewGroup').click();else window.noctqBatchView.openVersions(j.id,at??document.activeElement);}],
   ready&&talk&&['加入對話',sign('previewTalk'),away(()=>talk.bring([j.id]))],
   ready&&!!document.documentElement.dataset.video&&['做成影片',sign('previewVideo'),()=>location.assign('/video?from='+j.id)],
   window.noctqDiagnose&&['診斷',sign('previewDiagnose'),away(()=>noctqDiagnose.open(j,by('moreOpen'),null))],
  ],[
   at&&eligible(j)&&[chosen.includes(j.id)?'取消選取':'選取',PATHS.pick,()=>noctqChoose.pick(at,j)],
   eligible(j)&&sure&&[tile>1?'只把'+one+'移到垃圾桶':'把這張移到垃圾桶',PATHS.drop,()=>void archiveNow([j.id],true)],
   tile>1&&['整組 '+tile+' 張移到垃圾桶',PATHS.drop,()=>void trashFamily(familyOf(j),at,null,placeOf(j))],
  ],[stage&&j.result?.size&&[j.result.size.join(' × '),PATHS.size,()=>{},false]]];
 }
 function close(back=false){
  const m=menu;if(!m)return;menu=null;m.remove();
  if(back&&from?.isConnected)from.focus({preventScroll:true});
 }
 function show(e,about){
  close();from=document.activeElement;
  menu=document.createElement('div');menu.id='pictureMenu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','對這張圖');
  for(const group of entries(about)){
   const list=group.filter(Boolean);if(!list.length)continue;
   if(menu.children.length)menu.append(document.createElement('hr'));
   for(const [name,path,run,can=true] of list){
    const b=setIcon(btn('',()=>{close(true);run();},'menu-row'),name,path),says=document.createElement('span');
    b.removeAttribute('title');b.setAttribute('role','menuitem');b.disabled=!can;says.textContent=name;b.append(says);menu.append(b);
   }
  }
  // A window makes everything outside it deaf, so the menu goes into the one on top.
  ([...document.querySelectorAll('dialog[open]')].at(-1)??document.body).append(menu);
  // The keyboard asks for it without a place.
  const r=menu.getBoundingClientRect(),place=e.clientX||e.clientY?[e.clientX,e.clientY]:(b=>[b.left+b.width/2,b.top+b.height/2])((about.at??e.target).getBoundingClientRect()),EDGE=8;
  menu.style.left=Math.max(EDGE,place[0]+r.width+EDGE>innerWidth?place[0]-r.width:place[0])+'px';
  menu.style.top=Math.max(EDGE,Math.min(place[1],innerHeight-r.height-EDGE))+'px';
  menu.querySelector('.menu-row:not(:disabled)')?.focus({preventScroll:true});
 }
 function wire(){
  side(by('canvasSurface'),step=>studio.next(step),step=>studio.turn(step));
  const frame=imagePreview.querySelector('.image-preview-frame');
  side(frame,step=>imagePreview.open&&!!previewJob?.result&&by('previewZoom').value==='fit'&&previewBeside(step),turnPreview);
  for(const [node,names] of [[by('desktop'),['class','data-view']],[by('canvasPhoto'),['src','hidden','style']],[by('canvasSet'),['hidden']],[previewPhoto,['src','hidden','style']],[imagePreview,['open']]])new MutationObserver(sync).observe(node,{attributes:true,attributeFilter:names});
  for(const id of ['canvasZoom','previewZoom'])by(id).addEventListener('change',sync);
  document.addEventListener('keydown',onTheWall);
  // With Shift the browser shows its own menu, and words that are marked keep it as well.
  document.addEventListener('contextmenu',e=>{
   if(menu?.contains(e.target)){e.preventDefault();return;}
   close();const t=e.target;
   if(e.defaultPrevented||e.shiftKey||e.pointerType==='touch'||!e.pointerType&&lastPointer==='touch'||!(t instanceof Element)||t.closest('input,textarea,select,a')||!getSelection().isCollapsed)return;
   const about=pictureAt(t);if(!about.j?.id)return;
   e.preventDefault();show(e,about);
  });
  document.addEventListener('pointerdown',e=>{if(menu&&!menu.contains(e.target))close();},true);
  for(const kind of ['wheel','scroll'])document.addEventListener(kind,e=>{if(menu&&!menu.contains(e.target))close();},{capture:true,passive:true});
  for(const kind of ['resize','blur'])addEventListener(kind,()=>close());
  document.addEventListener('keydown',e=>{
   if(!menu)return;const rows=[...menu.querySelectorAll('.menu-row:not(:disabled)')],at=rows.indexOf(document.activeElement);
   const to={ArrowDown:at+1,ArrowUp:at-1,Home:0,End:-1}[e.key];
   if(e.key==='Escape'||e.key==='Tab')close(true);else if(to!==undefined)rows.at(to%rows.length).focus();else if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
   e.preventDefault();e.stopImmediatePropagation();
  },true);
  // A window that closes takes the menu along.
  document.addEventListener('close',e=>{if(menu&&e.target.contains?.(menu))close();},true);
 }
 document.addEventListener('DOMContentLoaded',wire,{once:true});
 return Object.freeze({sync,free,dots});
})();
