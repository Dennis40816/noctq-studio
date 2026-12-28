/* Numbers, the strip's up arrow and a swipe all open the same sheet.
   A mouse can also rest on a group for a glance at its newest pictures. */
(() => {
 'use strict';
 function open(id,trigger,focus=false){
  if(!id||!trigger.isConnected||document.querySelector('dialog[open]'))return;
  close();
  window.noctqBatchView.openVersions(id,trigger);
  if(focus)document.querySelector('.batch-dialog[open] .batch-open')?.focus();
 }

 // The strip scrolls sideways and the wall up and down. A swipe across that
 // direction belongs to the group. Wait for the lift, in case a second finger joins.
 let start=null;
 document.addEventListener('pointerdown',e=>{
  close();start=null;if(noctqChoose.on())return;
  if(e.pointerType==='mouse'||!e.isPrimary||!e.target.closest('#reel .stacked :is(.tile,.tile-count)'))return;
  const tile=e.target.closest('.tile-slot').querySelector('.tile');
  start={tile,x:e.clientX,y:e.clientY,wall:reelStands(),ready:false};
 },true);
 reel.addEventListener('pointermove',e=>{
  if(noctqChoose.on())start=null;if(!start||start.ready||!e.isPrimary)return;
  const x=Math.abs(e.clientX-start.x),y=start.y-e.clientY;
  const [out,along]=start.wall?[x,Math.abs(y)]:[y,x];
  if(out<20||out<=along*1.2)return;
  start.ready=true;spent.add(e.pointerId);navigator.vibrate?.(8);
 });
 reel.addEventListener('touchmove',e=>{if(start?.ready&&e.cancelable)e.preventDefault();},{passive:false});
 reel.addEventListener('pointercancel',()=>{start=null;});
 reel.addEventListener('pointerup',e=>{
  const was=start;start=null;
  if(!was?.ready||!e.isPrimary||!was.wall&&e.clientY>was.y+24)return;
  if(was.tile.parentElement?.classList.contains('stacked'))open(was.tile.dataset.job,was.tile);
 });

 // The glance has no controls and cannot take a press away from the tile.
 const fan=document.createElement('div'),MOST=5;
 fan.id='fan';fan.popover='manual';fan.hidden=fan.inert=true;document.body.append(fan);
 let trigger=null,timer=0,shown='';
 function hide(){
  if(!fan.hidden){fan.hidePopover();fan.hidden=true;fan.replaceChildren();shown='';}
 }
 function close(){clearTimeout(timer);timer=0;trigger=null;hide();}
 const members=(id,where)=>data.jobs.filter(j=>familyOf(j)===id&&placeOf(j)===where);
 function sync(){
  if(!trigger||timer)return;
  const holder=trigger.closest('[data-family]'),id=holder?.dataset.family,where=holder?.dataset.place??'';
  if(!trigger.checkVisibility()||!id||groupAt(id,where)<2||document.querySelector('dialog[open]'))return close();
  const recent=members(id,where).filter(j=>j.result&&!j.missing).slice(0,MOST).reverse(); // The newest ones, from the first of them to the last as in every row.
  if(!recent.length)return hide();
  const key=JSON.stringify([studio.current(),recent.map(j=>[j.id,j.result.url])]);if(shown===key)return;shown=key;
  fan.replaceChildren(...recent.map(j=>{
   const img=new Image();img.alt='';img.dataset.id=j.id;
   if(j.id===studio.current())img.setAttribute('aria-current','true');
   setThumb(img,j.result.thumb_url,j.result.url);showClear(img,j.result);return img;
  }));
  const columns=recent.length===4?2:Math.min(3,recent.length);
  fan.style.gridTemplateColumns='repeat('+columns+',1fr)';
  fan.hidden=false;if(!fan.matches(':popover-open'))fan.showPopover();
  const a=trigger.getBoundingClientRect(),b=fan.getBoundingClientRect(),gap=spacing('s2');
  const inside=(v,size,room)=>Math.max(gap,Math.min(v,room-size-gap));
  fan.style.left=inside(a.left+(a.width-b.width)/2,b.width,innerWidth)+'px';
  const above=a.top-gap-b.height,under=el('islePill').getBoundingClientRect().bottom+gap;
  fan.style.top=inside(above>=under?above:a.bottom+gap,b.height,innerHeight)+'px';
 }
 // A page changing under a stationary pointer does not count as a hover.
 document.addEventListener('pointermove',e=>{
  if(e.pointerType!=='mouse'||e.buttons||finger.matches)return;
  const at=(reelStands()?e.target.closest('#reel .tile-count'):e.target.closest('#reel .tile-slot.stacked'))??e.target.closest('.job-family');
  if(at===trigger)return;
  close();if(!at)return;
  trigger=at;timer=setTimeout(()=>{
   timer=0;sync();if(!trigger)return;
   const {family,place=''}=at.closest('[data-family]').dataset;
   if(fan.childElementCount<MOST&&members(family,place).length<groupAt(family,place))void wholeFamily(family,place).then(sync,()=>{});
  },350);
 });
 document.documentElement.addEventListener('pointerleave',close);
 document.addEventListener('scroll',close,true);
 document.addEventListener('keydown',close,true);
 addEventListener('resize',close);
 window.noctqGroup=Object.freeze({open,close,sync});
})();
