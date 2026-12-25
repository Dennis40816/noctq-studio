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

 // ---- a finger
 const OWN='input[type=range],canvas,.curve,.image-preview-frame,.compare-track,.pic-turn,#maskViewport,#trialCut,#fan';
 const layers=new Map(); // each one, and what it is: is it open, and how does it close
 const still=()=>document.documentElement.classList.contains('motion-off')||matchMedia('(prefers-reduced-motion:reduce)').matches;
 let pull=null;
 function rest(d){d.classList.remove('pulled');d.style.removeProperty('translate');d.style.removeProperty('--pull');}
 function leave(d,far,close){
  const end=()=>{rest(d);const it=layers.get(d);if(close&&it.open())it.close();};if(still())return end();
  const to=close?innerHeight-d.getBoundingClientRect().top+far:0;
  d.animate({translate:['0 '+far+'px','0 '+to+'px']},{duration:close?170:200,easing:close?'cubic-bezier(.4,0,1,1)':'cubic-bezier(.2,.8,.3,1)',fill:'forwards'}).finished.then(a=>{end();a.cancel();},end);
 }
 // The innermost one that the finger is on. A menu that is not among them keeps the finger for itself.
 const layerAt=node=>{const at=node.closest('dialog,.sheet,[data-pulls]');return layers.has(at)?at:null;};
 const pulls=(d,open=()=>d.open,close=()=>d.close())=>{
  layers.set(d,{open,close});if(d.localName!=='dialog')d.dataset.pulls='';
  d.addEventListener('touchstart',e=>{
   if(layerAt(e.target)!==d)return; // One that lies in another one is its own.
   if(pull?.on)leave(d,pull.far,false);pull=null;
   if(e.touches.length!==1||!narrow.matches||!open()||e.target.closest(OWN))return;
   for(let n=e.target;n;n=n.parentElement){if(n.scrollTop>0)return;if(n===d)break;} // It scrolls back first.
   const t=e.touches[0];pull={d,x:t.clientX,y:t.clientY,on:false,far:0,was:[]};
  },{passive:true});
  d.addEventListener('touchmove',e=>{
   if(pull?.d!==d)return;
   if(e.touches.length!==1){if(pull.on)leave(d,pull.far,false);pull=null;return;}
   const t=e.touches[0],x=t.clientX-pull.x,y=t.clientY-pull.y;
   if(!pull.on){
    if(!x&&!y)return;
    if(y<=0||Math.abs(x)>=y||!e.cancelable){pull=null;return;}
    e.preventDefault();if(y<10)return;
    pull.on=true;pull.y+=10;d.classList.add('pulled');if(document.activeElement?.matches('input,textarea'))document.activeElement.blur();
   }
   if(e.cancelable)e.preventDefault();
   pull.far=Math.max(0,t.clientY-pull.y);pull.was=[...pull.was.filter(([at])=>e.timeStamp-at<90),[e.timeStamp,pull.far]];
   d.style.translate='0 '+pull.far+'px';d.style.setProperty('--pull',String(Math.min(1,pull.far/(innerHeight*.6))));
  },{passive:false});
  const lift=e=>{
   const mine=pull;pull=null;if(mine?.d!==d||!mine.on)return;
   const [first,last]=[mine.was[0],mine.was.at(-1)],speed=last&&e.timeStamp-last[0]<90&&last[0]>first[0]?(last[1]-first[1])/(last[0]-first[0]):0;
   leave(d,mine.far,e.type==='touchend'&&(mine.far>Math.min(120,innerHeight*.2)||mine.far>24&&speed>.5));
  };
  d.addEventListener('touchend',lift);d.addEventListener('touchcancel',lift);
 };
 // The window of the folders is made when the page is ready.
 document.addEventListener('DOMContentLoaded',()=>{
  for(const d of document.querySelectorAll('dialog'))pulls(d);
  for(const p of pops)pulls(p.querySelector(':scope>.sheet'),()=>p.open,()=>{p.open=false;});
  for(const [panel,button] of [['history','historyClose'],['info','infoClose'],['styleAnswer','dismissStyle'],['talk','talkClose'],['moreBox','moreOpen'],['setBox','setOpen']])pulls(el(panel),()=>!el(panel).hidden,()=>el(button).click());
  pulls(about.box,about.isOpen,about.close);
  pulls(el('samples'),()=>!el('samples').hidden,()=>noctqHome.samples(false));
 },{once:true});
})();
