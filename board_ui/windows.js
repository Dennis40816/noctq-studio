/* What everything that opens has in common. A press beside a window closes it, and on a phone a pull downwards closes windows, panels, menus and drawers.
   Both do the same as the button that closes it, so whatever is kept for the next time is kept here as well. */
(() => {
 'use strict';
 // Beside it: the padding of a window belongs to the window.
 const beside=(d,e)=>{const r=d.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;};
 let down=null;
 document.addEventListener('pointerdown',e=>{
  const d=e.target;down=null;
  if(!(d instanceof HTMLDialogElement)||!d.open||!e.isPrimary||e.button||!beside(d,e))return;
  const menu=d.querySelector('details.pop[open]');if(menu)menu.open=false;else down=d; // An open menu goes first.
 },true);
 // The press has to begin there too. Whoever marks a text and lets go beside the window keeps the window.
 document.addEventListener('click',e=>{const d=down;down=null;if(d&&e.target===d&&d.open&&beside(d,e))d.close();});

 // ---- a mouse. A small window comes up at the button that opened it, and not in the middle of a wide screen. On a phone it stays where it was.
 const NEAR=8,EDGES=16,SMALL=880,wide=matchMedia('(min-width:1000px) and (min-height:560px) and (hover:hover) and (pointer:fine)');
 let pressedAt=null;const placed=new Map(); // each window at a button, and where the button was
 document.addEventListener('pointerdown',e=>{
  pressedAt=null;const b=e.pointerType==='mouse'&&e.target instanceof Element&&e.target.closest('button,summary,a,label,[role=button]');if(!b)return;
  const r=b.getBoundingClientRect(),large=r.width>320||r.height>160; // A picture is a button too. There the place of the pointer counts.
  pressedAt={t:performance.now(),r:large?{left:e.clientX,right:e.clientX,top:e.clientY,bottom:e.clientY}:{left:r.left,right:r.right,top:r.top,bottom:r.bottom}};
 },true);
 document.addEventListener('keydown',()=>{pressedAt=null;},true);
 function place(d,r){
  const w=d.offsetWidth,h=d.offsetHeight,inside=(v,size,room)=>Math.max(EDGES,Math.min(v,room-EDGES-size));
  let x=inside((r.left+r.right-w)/2,w,innerWidth),y=r.bottom+NEAR;
  if(y+h>innerHeight-EDGES&&r.top-NEAR-h>=EDGES)y=r.top-NEAR-h;
  else if(y+h>innerHeight-EDGES){
   y=inside((r.top+r.bottom-h)/2,h,innerHeight);
   if(r.right+NEAR+w<=innerWidth-EDGES)x=r.right+NEAR;else if(r.left-NEAR-w>=EDGES)x=r.left-NEAR-w;
  }
  d.style.margin='0';d.style.inset=y+'px auto auto '+x+'px';
 }
 const free=d=>{placed.delete(d);d.style.margin=d.style.inset='';};
 const grown=new ResizeObserver(all=>{for(const {target} of all)if(placed.has(target))place(target,placed.get(target));});
 function atButton(d){
  grown.observe(d);
  new MutationObserver(()=>{
   if(!d.open)return placed.has(d)&&free(d);
   if(!placed.has(d)&&pressedAt&&wide.matches&&performance.now()-pressedAt.t<1500&&d.offsetWidth<=Math.min(SMALL,innerWidth*.62)){placed.set(d,pressedAt.r);place(d,pressedAt.r);}
  }).observe(d,{attributes:true,attributeFilter:['open']});
 }
 addEventListener('resize',()=>{for(const d of [...placed.keys()])free(d);});

 // ---- a finger
 // To scroll comes first, to close second. At its upper edge, where the small bar and the title are, a pull always closes.
 // Below that, what scrolls is scrolled. How sure we are depends on when the list scrolled last: just now, and the finger still scrolls; a moment ago, and the pull
 // has to be longer and slow; not for a while, or never, and it closes as easily as what does not scroll. So a quick finger that wants back to the top never closes what it reads.
 // What counts is where the finger would come to rest: a short flick is enough, and a finger that turns back keeps the panel.
 const OWN='input[type=range],canvas,.curve,.curve-large,.image-preview-frame,.compare-track,.pic-turn,#maskViewport,#trialCut';
 const layers=new WeakMap(); // each one, and what it is: is it open, and how does it close
 const still=()=>document.documentElement.classList.contains('motion-off')||matchMedia('(prefers-reduced-motion:reduce)').matches;
 let pull=null;
 const moved=new WeakMap(),REST=450,CALM=1500,SLOW=180,EDGE=64,GLIDE=160; // when a list scrolled last; until when it still scrolls, until when a pull in it has to be long and slow, how slow, how high the edge is, and how many milliseconds a finger glides on
 document.addEventListener('scroll',e=>moved.set(e.target,performance.now()),{capture:true,passive:true});
 const scrolls=n=>n.scrollHeight>n.clientHeight+1&&/auto|scroll/.test(getComputedStyle(n).overflowY);
 const stays=(d,node)=>{for(let n=node;n&&n!==d;n=n.parentElement)if(getComputedStyle(n).position==='sticky')return true;return false;}; // a title that stays while the rest scrolls
 const writes=d=>{const a=document.activeElement;return a!==d&&d.contains(a)&&a.matches('textarea,input:not([type=range],[type=checkbox],[type=radio],[type=file])')||!getSelection().isCollapsed&&d.contains(getSelection().anchorNode);};
 // Every list between the finger and the panel. null: one of them has to scroll back first, or somebody writes or marks a text here.
 const listsAt=(d,node)=>{const all=[];for(let n=node;n;n=n.parentElement){if(n.scrollTop>0)return null;if(scrolls(n))all.push(n);if(n===d)break;}return all.length&&(writes(d)||all.some(n=>performance.now()-(moved.get(n)??-1e9)<REST))?null:all;};
 function rest(d){d.classList.remove('pulled','lets-go');d.style.removeProperty('translate');d.style.removeProperty('--pull');}
 function leave(d,far,close,speed=0){
  // The settings take their room from the picture. They go the moment the finger lets go, so the picture has its new size at once.
  const end=()=>{const it=layers.get(d);if(close&&it.open())it.close();rest(d);};if(still()||close&&d.id==='setBox')return end();
  const to=close?innerHeight-d.getBoundingClientRect().top+far:0;
  // It goes on as fast as the finger was, and comes to rest gently.
  const begins=Math.min(3,Math.max(1,speed*200/Math.max(1,to-far)))*.3;
  d.animate({translate:['0 '+far+'px','0 '+to+'px']},{duration:200,easing:close?'cubic-bezier(.3,'+begins.toFixed(3)+',.6,1)':'cubic-bezier(.2,.8,.3,1)',fill:'forwards'}).finished.then(a=>{end();a.cancel();},end);
 }
 // The innermost one that the finger is on. A menu that is not among them keeps the finger for itself.
 const layerAt=node=>{const at=node.closest('dialog,.sheet,[data-pulls]');return layers.has(at)?at:null;};
 const pulls=(d,open=()=>d.open,close=()=>d.close())=>{
  layers.set(d,{open,close});if(d.localName!=='dialog')d.dataset.pulls='';
  d.addEventListener('touchstart',e=>{
   if(layerAt(e.target)!==d)return; // A menu in a drawer: the drawer hears of the finger too, and leaves it to the menu.
   if(pull?.on)leave(pull.d,pull.far,false);pull=null;
   const phone=document.documentElement.classList.contains('video-page')?matchMedia('(max-width:820px),(pointer:coarse)').matches:narrow.matches;
   if(e.touches.length!==1||!phone||!open()||e.target.closest(OWN))return;
   const t=e.touches[0],lists=t.clientY-d.getBoundingClientRect().top<EDGE&&(!d.scrollTop||stays(d,e.target))?[]:listsAt(d,e.target);if(!lists)return;
   pull={d,x:t.clientX,y:t.clientY,on:false,far:0,was:[],list:lists.some(n=>performance.now()-(moved.get(n)??-1e9)<CALM),from:e.timeStamp};
  },{passive:true});
  d.addEventListener('touchmove',e=>{
   if(pull?.d!==d)return;
   if(e.touches.length!==1){if(pull.on)leave(d,pull.far,false);pull=null;return;}
   const t=e.touches[0],x=t.clientX-pull.x,y=t.clientY-pull.y;
   if(!pull.on){
    if(Math.hypot(x,y)<6&&y>-3){if(y>0&&e.cancelable)e.preventDefault();return;} // Too little to know where it goes: a thumb rolls a bit before it pulls. The browser waits as well.
    if(y<=0||Math.abs(x)>y*1.2||!e.cancelable){pull=null;return;}
    e.preventDefault();if(y<10)return;
    pull.on=true;pull.y+=10;d.classList.add('pulled');if(document.activeElement?.matches('input,textarea'))document.activeElement.blur();
   }
   if(e.cancelable)e.preventDefault();
   pull.far=Math.max(0,t.clientY-pull.y);pull.was=[...pull.was.filter(([at])=>e.timeStamp-at<90),[e.timeStamp,pull.far]];
   d.classList.toggle('lets-go',enough(pull,e.timeStamp));
   d.style.translate='0 '+pull.far+'px';d.style.setProperty('--pull',String(Math.min(1,pull.far/(innerHeight*.6))));
  },{passive:false});
  // A low panel needs less than a high window.
  const need=it=>{const high=d.offsetHeight;return it.list?Math.min(100,innerHeight*.16,high*.3):Math.min(56,innerHeight*.1,high*.2);};
  const enough=(it,at)=>it.far>need(it)&&(!it.list||at-it.from>SLOW);
  const lift=e=>{
   const mine=pull;pull=null;if(mine?.d!==d||!mine.on)return;
   // A finger that turned back is judged from where it turned. The way down before that would hide it.
   const last=mine.was.at(-1),far=mine.was.reduce((a,b)=>b[1]>a[1]?b:a,[0,0]),first=last&&far[1]-last[1]>8?far:mine.was[0],speed=last&&e.timeStamp-last[0]<90&&last[0]>first[0]?(last[1]-first[1])/(last[0]-first[0]):0;
   leave(d,mine.far,e.type==='touchend'&&(enough(mine,e.timeStamp)&&speed>-.2||!mine.list&&mine.far>12&&mine.far+speed*GLIDE>need(mine)),speed);
  };
  d.addEventListener('touchend',lift);d.addEventListener('touchcancel',lift);
 };
 window.noctqPulls=pulls; // For a sheet that is made when it opens, see menu.js.
 // The window of the folders is made when the page is ready.
 document.addEventListener('DOMContentLoaded',()=>{
  for(const d of document.querySelectorAll('dialog')){pulls(d);atButton(d);}
  if(document.documentElement.classList.contains('video-page'))return;
  pulls(el('previewMoreList'),()=>menuOfPicture.open,()=>{menuOfPicture.open=false;});
  pulls(el('previewDelete'),()=>!el('previewDelete').hidden,()=>previewDelete(false));
  for(const p of pops)pulls(p.querySelector(':scope>.sheet'),()=>p.open,()=>{p.open=false;});
  for(const [panel,button] of [['history','historyClose'],['styleAnswer','dismissStyle'],['talk','talkClose'],['moreBox','moreOpen'],['setBox','setOpen']])pulls(el(panel),()=>!el(panel).hidden,()=>el(button).click());
  pulls(el('samples'),()=>!el('samples').hidden,()=>noctqHome.samples(false));
 },{once:true});
})();
