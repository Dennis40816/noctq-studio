/* The newest pictures of a group, spread out beside the place that stands for it.
   A finger swipes up from the row below the picture, sideways on the wall, or taps the number on a card of the library. A finger that only rests does nothing.
   The mouse waits a moment on the row or on a number, or presses the number. The keyboard has the number, and one arrow in the strip. */
(() => {
 'use strict';
 const MOST=5,REST=350,GAP=10,EDGE=8;
 const fan=document.createElement('div'),grid=document.createElement('div'),words=document.createElement('p'),foot=document.createElement('div');
 const bin=btn('',()=>{const {id,trigger,where}=from;close();void trashFamily(id,trigger,null,where);},'button fan-bin');foot.className='fan-foot';
 fan.id='fan';fan.popover='manual';fan.hidden=true;fan.setAttribute('role','group');grid.className='fan-grid';words.className='fan-words';foot.append(words,setIcon(bin,'整組移到垃圾桶','M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5'));bin.append('刪整組');bin.tabIndex=-1;fan.append(grid,foot);document.body.append(fan);
 // from: what is spread out now, and where: only those that lie together, see folders.js. slide: the finger that opened it is still down. hover: it goes when the mouse leaves.
 let from=null,filled='',leaving=0,resting=null,rest=0,swallow=0;
 const holder=trigger=>trigger.closest('[data-family]'),inLibrary=trigger=>!!trigger.closest('#history');
 const sizeOf=(id,where=from?.where)=>groupAt(id,where),going=j=>['waiting','queued','running'].includes(j.status);
 const members=(id,where=from?.where??'')=>data.jobs.filter(j=>familyOf(j)===id&&placeOf(j)===where),pictures=(id,where)=>members(id,where).filter(j=>j.result&&!j.missing);
 const buttons=()=>[...grid.children],short=j=>asked(j).replace(/\s+/g,' ').trim()||kindName(j);

 function fill(){
  const {id}=from,all=members(id),size=Math.max(sizeOf(id),all.length),shown=all.slice(0,MOST),now=studio?.current();
  const key=JSON.stringify([size,now,shown.map(j=>[j.id,j.status,j.stage,j.missing,j.result?.url,j.step])]);if(key===filled)return;filled=key;
  const had=document.activeElement?.closest?.('#fan')&&document.activeElement.dataset.id;
  // The cells stand in the shape of the cover, and as large as six of them find room.
  const cells=shown.length+1,low=innerHeight<500,columns=low?cells:cells===4?2:Math.min(3,cells),cover=shown.find(j=>j.result)?.result.size,shape=Math.max(.8,Math.min(1.5,cover?.[1]?cover[0]/cover[1]:4/3));
  const wide=Math.min(finger.matches?132:150,(innerWidth-2*EDGE-20-8*(columns-1))/columns,((innerHeight-90)/Math.ceil(cells/columns)-8)*shape);
  grid.style.gridTemplateColumns='repeat('+columns+','+Math.floor(wide)+'px)';grid.style.setProperty('--shape',String(shape));
  const old=new Map(buttons().map(b=>[b.dataset.id,b]));
  grid.replaceChildren(...shown.map(j=>{
   const number=size-all.indexOf(j),none=noPicture(j),kept=old.get(j.id),same=kept?.dataset.url===(j.result?.url??'')+none,cell=same?kept:document.createElement('button');
   if(!same){
    cell.type='button';cell.className='fan-pic';cell.dataset.id=j.id;cell.dataset.url=(j.result?.url??'')+none;cell.tabIndex=-1;
    if(none)cell.append(...lacking(j));
    else{const x=document.createElement('img');x.alt='';x.draggable=false;setThumb(x,j.result.thumb_url,j.result.url);showClear(x,j.result);cell.append(x);}
    const mark=document.createElement('span');mark.className='fan-number';cell.append(mark);cell.onclick=()=>pick(j.id);
   }
   cell.lastChild.textContent=j.status!=='running'?number:j.total>0&&j.step?Math.round(j.step/j.total*100)+'%':'…';
   cell.dataset.words=short(j);cell.setAttribute('aria-label','版本 '+number+(none?'，'+none:'')+'：'+short(j).slice(0,40));
   if(j.id===now)cell.setAttribute('aria-current','true');else cell.removeAttribute('aria-current');
   return cell;
  }),(()=>{
   const cell=old.get('all')??document.createElement('button');cell.type='button';cell.className='fan-all';cell.dataset.id='all';cell.tabIndex=-1;cell.onclick=()=>pick('all');
   cell.textContent=size>shown.length?'全部 '+size+' 張':'看整組';cell.dataset.words='對照、收藏、下載，或整組移到垃圾桶';return cell;
  })());
  bin.title=allToTrash(size);bin.setAttribute('aria-label',bin.title);bin.hidden=all.some(going);
  fan.setAttribute('aria-label','這組最近的 '+shown.length+' 張，共 '+size+' 張');
  if(had)(buttons().find(b=>b.dataset.id===had)??grid.firstChild).focus({preventScroll:true});
  say();
 }
 // The line below tells what was asked for in the picture under the finger, the mouse or the keyboard.
 function say(){
  const at=grid.querySelector('.aim')??grid.querySelector(':focus-visible')??grid.querySelector(':hover');
  const text=at?at.dataset.words:from?.slide?'滑到一張再放開':'點一張來看';if(words.textContent!==text)words.textContent=text;
 }
 function place(){
  const {trigger,at}=from,a=(inLibrary(trigger)&&trigger.matches('.job-family')?holder(trigger).querySelector('.preview'):trigger).getBoundingClientRect(),b=fan.getBoundingClientRect();
  const inside=(v,size,room)=>Math.max(EDGE,Math.min(v,room-size-EDGE)),under=Math.max(EDGE,document.querySelector('.topbar').getBoundingClientRect().bottom+4); // The bar at the top stays free where it can.
  let left=inside(a.left+a.width/2-b.width/2,b.width,innerWidth),top;
  if(at){ // Never under the finger that opened it.
   const above=Math.min(a.top-GAP,at.y-28)-b.height,over=at.y-28-b.height;
   if(above>=under)top=above;else if(over>=under)top=under;
   else if(at.y+36+b.height<=innerHeight-EDGE)top=at.y+36;
   else if(over>=EDGE)top=EDGE;
   else{top=inside(at.y-b.height/2,b.height,innerHeight);const side=at.x>innerWidth/2?at.x-40-b.width:at.x+40;left=inside(side,b.width,innerWidth);}
  }else top=a.top-GAP-b.height>=under?a.top-GAP-b.height:a.bottom+GAP+b.height<=innerHeight-EDGE?a.bottom+GAP:inside(Math.max(under,a.top),b.height,innerHeight);
  fan.style.left=Math.round(left)+'px';fan.style.top=Math.round(top)+'px';
 }
 function open(trigger,{focus=false,hover=false,at=null}={}){
  const id=holder(trigger)?.dataset.family,where=holder(trigger)?.dataset.place??'';if(!id||sizeOf(id,where)<2||document.querySelector('dialog[open]'))return false;
  if(from)close();
  clearTimeout(rest);from={trigger,id,where,hover,at,slide:false};filled='';
  (trigger.closest('#history')??document.body).append(fan); // A press on it is then a press in the library, which stays open.
  fill();fan.hidden=false;fan.showPopover();place();trigger.setAttribute('aria-expanded','true');
  if(focus)grid.firstChild.focus({preventScroll:true});
  // Not all of the newest ones may be loaded yet.
  if(members(id).length<Math.min(sizeOf(id),MOST))void wholeFamily(id,where).then(()=>{if(from?.id===id){fill();place();}},()=>{});
  return true;
 }
 function close(back=false){
  if(!from)return;
  const {trigger}=from,inside=fan.contains(document.activeElement);from=null;clearTimeout(leaving);
  fan.hidePopover();fan.hidden=true;fan.removeAttribute('open');grid.querySelector('.aim')?.classList.remove('aim');trigger.removeAttribute('aria-expanded');
  if((back||inside)&&trigger.isConnected)trigger.focus({preventScroll:true});
 }
 function pick(id){
  const {trigger,id:group,where}=from,job=data.jobs.find(j=>j.id===id),library=inLibrary(trigger);close();
  if(id==='all'){const any=members(group,where)[0];if(any)window.noctqBatchView.openVersions(any.id,trigger);return;}
  if(!job)return;
  // As a tap in the library does on a phone: the picture alone, and a swipe turns to the next one of its group.
  if(library&&narrow.matches&&job.result)openImagePreview(job,trigger,()=>pictures(group,where),false);else{studio.show(job);if(!job.result)studio.info(true);} // Why there is no picture, and the way to try again.
 }
 // Two fingers on one of them, see bringLarge: it goes to the whole screen, and these are put away.
 function large(img,job){const trigger=from?.trigger??null;close();return [job,trigger,()=>pictures(familyOf(job),placeOf(job)),false,img];}
 // The number on a card or in the strip: it opens, and it closes again.
 function press(trigger,e){
  if(from?.trigger===trigger&&!from.hover)return close();
  if(from?.trigger===trigger){from.hover=false;return;}
  resting=trigger;open(trigger,{focus:e.detail===0});
 }
 function sync(){
  if(!from)return;
  if(!from.trigger.isConnected||holder(from.trigger)?.dataset.family!==from.id||(holder(from.trigger).dataset.place??'')!==from.where||sizeOf(from.id)<2)return close();
  fill();if(!from.slide)place();
 }

 // ---- a finger
 const wired=new WeakSet();
 let down=null; // Where a finger came down on the pictures that are spread out.
 let alone=null; // Forgets the one finger that is down.
 function wire(trigger){
  if(wired.has(trigger))return;wired.add(trigger);
  let start=null;
  const drop=()=>{start=null;};
  const spread=(x,y)=>{if(!open(trigger,{at:{x,y}}))return;from.slide=true;from.begin={x,y};say();navigator.vibrate?.(8);};
  trigger.addEventListener('pointerdown',e=>{
   drop();if(e.pointerType==='mouse'||!e.isPrimary||!holder(trigger)?.classList.contains('stacked'))return;
   alone=drop;start={x:e.clientX,y:e.clientY};
  });
  trigger.addEventListener('pointermove',e=>{
   if(!start||!e.isPrimary)return;
   const [dx,dy]=[e.clientX-start.x,e.clientY-start.y];
   if(from?.slide)return aim(e.clientX,e.clientY);
   const [out,along]=reelStands()?[Math.abs(dx),Math.abs(dy)]:[-dy,Math.abs(dx)]; // Up and down is the wall itself.
   if(out>=20&&out>along*1.2)spread(e.clientX,e.clientY);
  });
  const lift=e=>{
   if(!e.isPrimary)return drop();
   const was=start,mine=from?.slide&&from.trigger===trigger;drop();if(!mine)return;
   from.slide=false;swallow=performance.now()+500;const at=grid.querySelector('.aim');
   if(e.type==='pointerup'&&at)return pick(at.dataset.id);
   if(e.type==='pointerup'&&was&&e.clientY>was.y+24&&!reelStands())close();else{fan.toggleAttribute('open',true);say();} // It stays for a tap.
  };
  trigger.addEventListener('pointerup',lift);trigger.addEventListener('pointercancel',lift);
  // While it is spread out, the finger chooses and scrolls nothing. Before that, the page and the lists scroll as ever.
  trigger.addEventListener('touchmove',e=>{if(from?.slide&&e.cancelable)e.preventDefault();},{passive:false});
  trigger.addEventListener('dragstart',e=>e.preventDefault());
 }
 function aim(x,y){
  if(Math.hypot(x-from.begin.x,y-from.begin.y)<8&&!grid.querySelector('.aim'))return;
  const at=document.elementFromPoint(x,y)?.closest('.fan-grid button')??null,old=grid.querySelector('.aim');if(at===old)return;
  old?.classList.remove('aim');at?.classList.add('aim');say();if(at)navigator.vibrate?.(4);
 }
 // The tap that puts it away does nothing else, and the lift that ends a slide is no tap.
 addEventListener('click',e=>{if(performance.now()<swallow&&!fan.contains(e.target)){e.preventDefault();e.stopImmediatePropagation();}swallow=0;},true);
 document.addEventListener('pointerdown',e=>{
  // A second finger means the picture itself, which the two enlarge.
  if(e.pointerType==='touch'&&!e.isPrimary){alone?.();down=null;if(from?.slide)close();return;}
  clearTimeout(rest);swallow=0;if(!from||fan.contains(e.target)||e.target.closest?.('.tile-count,.job-family')&&holder(e.target)===holder(from.trigger))return;
  if(e.pointerType==='touch')swallow=performance.now()+700;close();
 },true);
 // A pull downwards puts it away, and it goes along with the finger.
 const settle=()=>{down=null;fan.style.removeProperty('translate');fan.style.removeProperty('opacity');};
 fan.addEventListener('pointerdown',e=>{settle();down=e.pointerType==='mouse'||!e.isPrimary?null:{x:e.clientX,y:e.clientY,at:e.timeStamp,far:0};});
 fan.addEventListener('pointermove',e=>{
  if(!down||!e.isPrimary)return;const y=e.clientY-down.y;
  if(!down.far&&(y<8||y<Math.abs(e.clientX-down.x)))return;
  down.far=Math.max(1,y);fan.style.translate='0 '+down.far+'px';fan.style.opacity=String(Math.max(.35,1-down.far/220));
 });
 const drop=e=>{
  if(!down||!e.isPrimary)return;const {far,at}=down;settle();if(!far)return;
  swallow=performance.now()+500;if(e.type==='pointerup'&&(far>40||far>16&&far/(e.timeStamp-at)>.4))close();
 };
 fan.addEventListener('pointerup',drop);fan.addEventListener('pointercancel',drop);

 // ---- the mouse
 // On the wall only the number opens it. There the mouse goes over many pictures on its way.
 const spot=node=>(reelStands()?node.closest?.('#reel .tile-count'):node.closest?.('#reel .tile-slot.stacked')?.querySelector('.tile'))??node.closest?.('.job-family')??null;
 document.addEventListener('pointerover',e=>{
  if(e.pointerType!=='mouse')return;
  if(fan.contains(e.target)){clearTimeout(leaving);clearTimeout(rest);resting=from?.trigger??null;say();return;}
  const at=spot(e.target);
  if(at!==resting){clearTimeout(rest);resting=at;if(at&&at!==from?.trigger&&!e.buttons&&(!from||from.hover))rest=setTimeout(()=>{if(at.isConnected)open(at,{hover:true});},REST);}
  clearTimeout(leaving);if(from?.hover&&at!==from.trigger)leaving=setTimeout(close,250);
 });
 document.documentElement.addEventListener('pointerleave',()=>{clearTimeout(rest);resting=null;if(from?.hover)close();});

 // ---- the keyboard
 fan.addEventListener('focusin',say);
 fan.addEventListener('keydown',e=>{
  if(e.key==='Tab')return close(true); // on to what follows the number
  const all=buttons(),at=all.indexOf(document.activeElement),row=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const to={ArrowRight:at+1,ArrowLeft:at-1,ArrowDown:at+row,ArrowUp:at-row,Home:0,End:all.length-1}[e.key];
  if(to===undefined||at<0||e.ctrlKey||e.altKey||e.metaKey)return;
  e.preventDefault();e.stopPropagation();all[Math.max(0,Math.min(all.length-1,to))].focus({preventScroll:true});
 });
 document.addEventListener('keydown',e=>{if(from&&e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);}},true);
 document.addEventListener('scroll',e=>{if(from&&!from.slide&&!fan.contains(e.target))close();},true);
 addEventListener('resize',()=>close());
 // Only a finger that was lifted counts as an action for the browser. Asked earlier, the way back would close the library as well.
 backCloses(fan,()=>!fan.hidden&&!from?.slide,()=>close());
 window.noctqGroup=Object.freeze({open,close,press,wire,sync,large});
 draw(); // What stood there already gets its finger.
})();
