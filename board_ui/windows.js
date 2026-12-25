/* What every window has in common. A press beside it closes it, and on a phone a pull downwards does too.
   Both do the same as the button that closes it, so whatever a window keeps for the next time is kept here as well. */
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
 const OWN='input[type=range],canvas,.curve,.image-preview-frame,.compare-track,.pic-turn,#maskViewport,#trialCut,.sheet';
 const still=()=>document.documentElement.classList.contains('motion-off')||matchMedia('(prefers-reduced-motion:reduce)').matches;
 let pull=null;
 function rest(d){d.classList.remove('pulled');d.style.removeProperty('translate');d.style.removeProperty('--pull');}
 function leave(d,far,close){
  const end=()=>{rest(d);if(close&&d.open)d.close();};if(still())return end();
  const to=close?innerHeight-d.getBoundingClientRect().top+far:0;
  d.animate({translate:['0 '+far+'px','0 '+to+'px']},{duration:close?170:200,easing:close?'cubic-bezier(.4,0,1,1)':'cubic-bezier(.2,.8,.3,1)',fill:'forwards'}).finished.then(a=>{end();a.cancel();},end);
 }
 const pulls=d=>{
  d.addEventListener('touchstart',e=>{
   if(pull?.on)leave(d,pull.far,false);pull=null;
   if(e.touches.length!==1||!narrow.matches||e.target.closest('dialog')!==d||e.target.closest(OWN))return;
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
 document.addEventListener('DOMContentLoaded',()=>{for(const d of document.querySelectorAll('dialog'))pulls(d);},{once:true});
})();
