'use strict';
/* Choosing several pictures where they stand. A long press begins it, on the wall and in the library. From then on each press takes one or leaves it out.
   Here is also the switch that says whether a group stands together as one. Read before board.js, and its names are used only when something is called. */
const noctqChoose=(()=>{
 const KEY='noctq.apart',LONG=450,STACK='M4 9h11v11H4zM8 9V5h12v12h-5',MANY='M4 12.500l2.500 2.500L11 10M4 5.500 6.500 8 11 3M14 6.500h6M14 13.500h6M4 20h16';
 const by=id=>document.getElementById(id),ids=new Set();
 let apart=false,on=false,bar=null,ate=false,last=null,parts={}; // last: where a row that is chosen with Shift begins
 try{apart=localStorage.getItem(KEY)==='1';}catch{}

 // ---- groups together, or every picture by itself
 const keyOf=j=>apart?j.id:familyOf(j);
 const tilesOf=(jobs,counts=null)=>apart?jobs.map(j=>({id:j.id,all:[j],shown:j,busy:null,size:1})):families(jobs,counts);
 function showSwitch(b){const says='同一組放在一起：'+(apart?'關':'開');if(b.title!==says){b.title=says;b.setAttribute('aria-label','同一組放在一起');}b.setAttribute('aria-pressed',String(!apart));return b;}
 function setApart(to){
  apart=to;try{localStorage.setItem(KEY,apart?'1':'0');}catch{}
  for(const b of document.querySelectorAll('.stack-switch'))showSwitch(b);
  draw();toast(apart?'每張圖各放一格。':'同一組的圖放成一格。');
 }
 const stackSwitch=cls=>showSwitch(setIcon(btn('',()=>setApart(!apart),cls+' stack-switch'),'同一組放在一起',STACK));

 // ---- which pictures a tile stands for. j: the one that it shows. together: it stands for the group at that place.
 // On a long wall each tile asks for its picture and its group. While quick() runs they come from two lists, made once. The next time data.jobs may be another one.
 let lists=null;
 const groupKey=j=>familyOf(j)+'\n'+placeOf(j),known=id=>lists?lists.one.get(id):data.jobs.find(j=>j.id===id);
 function quick(go){
  if(lists)return go();const one=new Map(),groups=new Map();
  for(const j of data.jobs){if(!one.has(j.id))one.set(j.id,j);if(j.archived_at||!eligible(j))continue;const key=groupKey(j);if(groups.has(key))groups.get(key).push(j);else groups.set(key,[j]);}
  lists={one,groups};try{return go();}finally{lists=null;}
 }
 const loaded=j=>lists?lists.groups.get(groupKey(j))??[]:data.jobs.filter(x=>familyOf(x)===familyOf(j)&&placeOf(x)===placeOf(j)&&!x.archived_at&&eligible(x));
 const members=(j,together)=>together?loaded(j).map(x=>x.id):eligible(j)?[j.id]:[];
 const state=(j,together,set)=>{const all=members(j,together),n=all.filter(id=>set.has(id)).length;return !n?'false':n<all.length?'mixed':'true';};
 // Takes them, or leaves them out. The older ones of a group come from the server, and go along unless somebody changed their mind.
 async function put(list,together,take,set,show){
  quick(()=>{for(const j of list)for(const id of members(j,together))if(take)set.add(id);else set.delete(id);});
  show();if(!take||!together)return;
  let lost=false;
  for(const j of quick(()=>list.filter(j=>groupAt(familyOf(j),placeOf(j))>members(j,true).length))){
   const had=members(j,true);if(groupAt(familyOf(j),placeOf(j))<=had.length)continue;
   try{const all=(await wholeFamily(familyOf(j),placeOf(j))).filter(eligible);if(had.some(id=>set.has(id)))for(const x of all)set.add(x.id);show();}catch{lost=true;}
  }
  if(lost)toastError('有些較早的圖沒有載入，所以沒有選到。');
 }

 // ---- on the wall
 const jobAt=t=>known(t.id==='bigOpen'?studio.current():t.closest('.tile-slot').querySelector('.tile').dataset.job);
 const paint=()=>quick(repaint);
 function repaint(){
  const page=by('desktop');page.classList.toggle('picking',on);if(!bar)return;
  for(const id of ids){const j=known(id);if(!j||j.archived_at||j.folder)ids.delete(id);}
  for(const t of [...document.querySelectorAll('#reel .tile'),by('bigOpen')]){
   const j=on&&jobAt(t),now=j?state(j,!apart,ids):null;
   if(now)t.setAttribute('aria-pressed',now);else t.removeAttribute('aria-pressed');
  }
  bar.hidden=!on;if(!on)return;
  const n=ids.size,all=everyOne();parts.count.textContent=n+' 張';parts.folder.disabled=parts.drop.disabled=!n;
  parts.more.hidden=n!==1;bar.querySelector('.stack-switch').hidden=n===1; // The menu of the one that is chosen takes the place of the switch, so no other button moves.
  const full=all.length>0&&all.every(j=>state(j,!apart,ids)==='true');parts.all.title=full?'全部不選':'全選';parts.all.setAttribute('aria-label',parts.all.title);parts.all.setAttribute('aria-pressed',String(full));
 }
 const everyOne=()=>{const seen=new Set();return [...document.querySelectorAll('#reel .tile'),by('bigOpen')].map(jobAt).filter(j=>j&&members(j,!apart).length&&!seen.has(keyOf(j))&&seen.add(keyOf(j)));};
 const press=t=>{const j=jobAt(t);if(!j)return;last=j.id;void put([j],!apart,state(j,!apart,ids)!=='true',ids,paint);};
 // From the last one that was pressed to this one, in the order in which they stand: the large picture first.
 function upTo(t){
  const list=[by('bigOpen'),...document.querySelectorAll('#reel .tile')].filter(x=>x.id!=='bigOpen'||x.checkVisibility()).map(jobAt).filter(Boolean),key=keyOf(jobAt(t)),had=known(last);
  const to=list.findIndex(j=>keyOf(j)===key),at=had?list.findIndex(j=>keyOf(j)===keyOf(had)):-1;if(at<0)return press(t);
  void put(list.slice(Math.min(at,to),Math.max(at,to)+1),!apart,true,ids,paint);
 }
 function start(t=null){
  if(!reelStands())return;on=true;last=null;ids.clear();window.noctqGroup.close();paint();if(t)press(t);
 }
 function end(){if(!on)return;on=false;ids.clear();paint();}
 // After every list that came. Whoever threw away or moved all that was chosen is done.
 function sync(){if(!on){return;}const had=ids.size;if(!reelStands())return end();paint();if(had&&!ids.size)end();}

 // ---- in the library, and from a row that has no room for it
 function inLibrary(j){
  const here=!by('history').hidden;if(!here)studio.browse();if(showTrash!==!!j.archived_at)return;
  if(!managing){managing=true;selected.clear();}
  void put([j],noctqChoose.piled(),true,selected,draw);if(!here)by('job-'+j.id)?.scrollIntoView({block:'nearest'}); // What was pressed in the library stays where it is.
 }

 // ---- a mouse, as in the Explorer: Ctrl takes one more, Shift takes the whole row, and Ctrl+A takes all of them.
 // The words of a card count as well, unless some of them are marked.
 const WORDS='#jobs :is(.prompt-preview,.failure)',keyed=e=>{const t=e.closest(PLACES+','+WORDS);return t?.matches(WORDS)&&!getSelection().isCollapsed?null:t;};
 function withKeys(e){
  const t=keyed(e.target),row=t?.closest('#jobs .job');if(!t)return false;
  if(t.closest('.batch-sheet')){const these=inGroup(t);if(these.length>1)noctqBatchView.pickAll(these);else if(these[0])noctqBatchView.pick(these[0],{range:e.shiftKey});return !!these.length;}
  if(row){
   const at=visibleJobs.findIndex(j=>'job-'+j.id===row.id),j=visibleJobs[at],piled=noctqChoose.piled();if(!j||!eligible(j))return false;
   const had=managing?visibleJobs.findIndex(x=>x.id===last):-1;if(!managing){managing=true;selected.clear();}
   if(e.shiftKey&&had>=0)void put(visibleJobs.slice(Math.min(had,at),Math.max(had,at)+1).filter(eligible),piled,true,selected,draw);
   else{last=j.id;void put([j],piled,state(j,piled,selected)!=='true',selected,draw);}
   return true;
  }
  const tile=t.closest('.tile-slot')?.querySelector('.tile')??by('bigOpen');
  if(!reelStands()){const j=jobAt(tile);if(!j||!eligible(j))return false;inLibrary(j);last=j.id;return true;}
  if(!on)start();if(e.shiftKey)upTo(tile);else press(tile);return true;
 }
 document.addEventListener('mousedown',e=>{if(e.shiftKey&&e.target instanceof Element&&keyed(e.target))e.preventDefault();},true); // Or the browser marks the words in between.
 // For the menu under the right button. at: the tile, the row or the card.
 // In the window of a group: which picture. The words of a request with several mean all of them.
 const inGroup=t=>{const {id,all}=t.closest('.batch-card,.vpic,.vstep')?.dataset??{};return id?[id]:all?.split(' ')??[];};
 const chosen=at=>at.closest('.batch-sheet')?noctqBatchView.chosen():at.matches('.job')?managing?[...selected]:[]:on?[...ids]:[];
 function pick(at,j){
  if(at.closest('.batch-sheet'))noctqBatchView.pick(j.id);
  else if(at.matches('.job')&&managing)void put([j],noctqChoose.piled(),state(j,noctqChoose.piled(),selected)!=='true',selected,draw);
  else if(at.matches('.job')||!reelStands())inLibrary(j);
  else if(on)press(at);else start(at);
 }

 // ---- the long press. A finger that moves on scrolls, and a second one means something else.
 const PLACES='#reel .tile,#reel .tile-count,#bigOpen,#jobs .preview,.batch-open,button.vstep,.vstep.several>.vwords,.vpic';
 let timer=0,at=null;
 const forget=()=>{clearTimeout(timer);timer=0;at=null;};
 document.addEventListener('pointerdown',e=>{
  ate=false;forget();const t=e.target instanceof Element&&e.target.closest(PLACES);
  if(!t||e.pointerType==='mouse'||!e.isPrimary||on)return;
  const r=t.getBoundingClientRect();at={x:e.clientX,y:e.clientY,t,left:r.x,top:r.y};timer=setTimeout(()=>{
   forget();if(!t.isConnected)return;
   if(t.closest('.batch-sheet')){const these=inGroup(t);if(!these.length||noctqBatchView.choosing())return;ate=true;navigator.vibrate?.(12);if(these.length>1)noctqBatchView.pickAll(these);else noctqBatchView.pick(these[0]);return;}
   if(document.querySelector('dialog[open]'))return;
   const row=t.closest('#jobs .job'),j=row?everyJob().find(x=>'job-'+x.id===row.id):jobAt(t);if(!j||row&&managing)return;
   ate=true;navigator.vibrate?.(12);if(!row&&reelStands())start(t);else inLibrary(j);
  },LONG);
 },true);
 document.addEventListener('pointermove',e=>{if(at&&(!e.isPrimary||Math.hypot(e.clientX-at.x,e.clientY-at.y)>10))forget();},true);
 for(const kind of ['pointerup','pointercancel'])document.addEventListener(kind,forget,true);
 // Only when the picture moves away under the finger. The news of a scroll from before comes late, and another list is none of its business.
 document.addEventListener('scroll',()=>{if(!at)return;const r=at.t.getBoundingClientRect();if(Math.abs(r.x-at.left)>1||Math.abs(r.y-at.top)>1)forget();},true);
 // The browser has a menu of its own for a long press.
 document.addEventListener('contextmenu',e=>{if((at||ate)&&e.target instanceof Element&&e.target.closest(PLACES))e.preventDefault();},true);
 document.addEventListener('click',e=>{
  if(ate){ate=false;e.preventDefault();e.stopImmediatePropagation();return;} // The lift of the finger that began it.
  if((e.ctrlKey||e.metaKey||e.shiftKey)&&e.detail&&e.target instanceof Element&&withKeys(e)){e.preventDefault();e.stopImmediatePropagation();return;}
  if(!on||!(e.target instanceof Element))return;
  const t=e.target.closest('#reel .tile-slot')?.querySelector('.tile')??(e.target.closest('#bigOpen,#bigCount')?by('bigOpen'):null);
  if(t){e.preventDefault();e.stopImmediatePropagation();press(t);}
 },true);
 document.addEventListener('keydown',e=>{
  const key=e.key.toLowerCase(),take=()=>{e.preventDefault();e.stopImmediatePropagation();},all=key==='a'&&(e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey;
  if(!on&&!(all&&studio.onWall()&&by('history').hidden)||e.defaultPrevented||document.querySelector('dialog[open]')||!noctqDesk.free(e.target))return;
  if(all&&!on)start();
  if(key==='escape'){take();end();}
  else if(key==='delete'&&!e.repeat){take();if(ids.size)parts.drop.click();}
  else if(all){take();void put(quick(everyOne),!apart,true,ids,paint);}
 },true);

 function wire(){
  bar=document.createElement('div');bar.id='chooseBar';bar.hidden=true;bar.setAttribute('role','group');bar.setAttribute('aria-label','選好的圖');
  const count=document.createElement('b');count.setAttribute('role','status');
  const sign=(id,says,path,go)=>{const b=setIcon(btn('',go,'ghost'),says,path);b.id=id;return b;};
  parts={count,all:sign('chooseAll','全選','M4 12.500l4 4L16.500 8M11 16l.5.5L20 8',()=>quick(()=>{const list=everyOne();void put(list,!apart,!list.every(j=>state(j,!apart,ids)==='true'),ids,paint);})),
   more:sign('chooseMore','更多','M5.500 12h.01M12 12h.01M18.500 12h.01',()=>{const [id]=ids;noctqDesk.dots(parts.more,id,document.querySelector('#reel .tile[data-job="'+id+'"]')??undefined);}),
   folder:sign('chooseFolder','移到資料夾','M4 6h5l2 2.500h9V18.500H4zM12 11v5M9.500 13.500h5',()=>noctqFolders.several([...ids])),
   drop:sign('chooseDrop','移到垃圾桶','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',()=>confirmArchive([...ids]))};
  bar.append(sign('chooseEnd','結束多選','M6 6l12 12M18 6 6 18',end),count,parts.all,stackSwitch('ghost'),parts.more,parts.folder,parts.drop);by('nextRow').append(bar);
  by('manage').before(stackSwitch('ghost'));
  parts.more.setAttribute('aria-haspopup','menu');backCloses(bar,()=>on,end);
 }
 document.addEventListener('DOMContentLoaded',wire);
 return Object.freeze({
  on:()=>on,chosen,pick,apart:()=>apart,keyOf,tilesOf,start,end,sync,
  // The library: a group is one card there too, except while pictures for the conversation are chosen, for those go in one by one.
  piled:()=>!apart&&!showTrash&&!(managing&&talk?.choosing()),
  state:(j,together)=>state(j,together,selected),put:(list,together,take)=>put(list,together,take,selected,draw),
  // For the row above the pictures.
  signs:()=>[stackSwitch('shelf'),setIcon(btn('',()=>start(),'shelf'),'多選',MANY)],
 });
})();
