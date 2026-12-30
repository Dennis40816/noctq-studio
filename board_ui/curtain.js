'use strict';
/* The line over a changed picture: left of it the picture before, right of it the one after, and a round handle that moves it.
   One piece of code for the large view, the picture on the page and the window that compares two. Read before board.js, whose names are used only when something is called. See curtain.css. */
const noctqCurtain=(()=>{
// BEGIN PURE
// All numbers are points of the frame that holds the picture. Only left and wide belong to the screen.
const HALF=22,EDGE=24,IN=8,REST=24,ROW=40,MOVES=4,STEEP=12,TWICE=320; // half a handle, how far it stays from the edge of the screen and from that of the picture, how near to its edge the line goes to rest, the row of the names, from where on a finger pulls or goes up and down, time between two presses
// Where the whole picture lies in a frame of W to H. x, y, k: how far it was moved, and how many times larger than all of it.
const lying=(W,H,shape,{x=0,y=0,k=1}={})=>{const w=Math.min(W,H*shape)*k,h=w/shape;return {l:(W-w)/2+x,t:(H-h)/2+y,w,h};};
const movedBy=text=>{const n=/translate\((-?[\d.e-]+)px, ?(-?[\d.e-]+)px\)(?: scale\(([\d.e-]+)\))?/.exec(text??'');return n?{x:+n[1],y:+n[2],k:+(n[3]??1)}:{x:0,y:0,k:1};};
// What of it can be seen, from left to right. The line goes no further.
const spanOf=(pic,W)=>[Math.max(0,pic.l),Math.min(W,pic.l+pic.w)];
const within=(v,[a,b])=>Math.max(a,Math.min(b,v));
// So near to its edge the line shows nothing and goes to rest. On a narrow picture that is less, or a short pull would never open it.
const restOf=([lo,hi])=>Math.min(REST,(hi-lo)*.12);
// Where the middle of the handle may stand. At the edge of the screen a finger means the way back of the phone, so the handle stays clear of it on both sides, and the line goes on without it.
// beside: what an arrow at the edge of the frame takes there.
function handleRoom([lo,hi],W,{left=0,wide=left+W,beside=0}={}){
 const a=Math.max(lo+IN+HALF,EDGE+HALF-left,beside+IN+HALF),b=Math.min(hi-IN-HALF,wide-EDGE-HALF-left,W-beside-IN-HALF);
 return a>b?[(lo+hi)/2,(lo+hi)/2]:[a,b];
}
// The same from top to bottom: below the names, and above what lies at the foot of the frame. low: a name stands at the foot of the picture.
function highRoom(pic,H,{foot=0,low=false}={}){
 const top=Math.max(0,pic.t),end=Math.min(H,pic.t+pic.h),a=top+ROW+HALF,b=Math.min(end-(low?ROW:IN),H-foot)-HALF;
 return a>b?[(top+end)/2,(top+end)/2]:[a,b];
}
// It stands low, where the thumb is and faces seldom are. places: the frames around what changed, {l, t, r, b}. The handle would hide a small one while the line goes over it, so it takes the next height at which it meets none on its whole way.
function handleHigh(pic,H,places=[],more){
 const top=Math.max(0,pic.t),room=highRoom(pic,H,more),usual=within(top+(Math.min(H,pic.t+pic.h)-top)*.72,room);
 const hidden=y=>Math.max(0,...places.map(p=>Math.max(0,Math.min(y+HALF,p.b)-Math.max(y-HALF,p.t))/(p.b-p.t)*Math.min(1,2*HALF/(p.r-p.l)))); // how much of one of them at the most
 const cost=y=>{const part=hidden(y);return (part>.05?part*1e4:0)+Math.abs(y-usual);}; // The frame stands around the place with some room, so a small part of it can be much of what changed.
 return places.flatMap(p=>[p.t-HALF-2,p.b+HALF+2]).map(y=>within(y,room)).reduce((best,y)=>cost(y)<cost(best)?y:best,usual);
}
// Whether the name in the upper corner of this side lies on what changed: 0 no, 1 yes, and the lower corner is free, 2 both are taken. size: of the name.
function nameLies(side,[w,h],[lo,hi],[top,end],places){
 const l=side?hi-IN-w:lo+IN,taken=y=>places.some(p=>p.l<l+w&&p.r>l&&p.t<y+h&&p.b>y);
 return !w||!taken(top+IN)?0:taken(end-IN-h)?2:1;
}
// The line below a finger that has moved by d. It began where it was, and it catches up with a handle that stood apart from it, so nothing jumps.
const pulled=(line,handle,d)=>{const apart=handle-line;return Math.abs(apart)<1||Math.sign(apart)!==Math.sign(d)?line+d:line+d+Math.sign(d)*Math.min(Math.abs(apart),Math.abs(d)/2);};
const fits=(a,b)=>a>0&&b>0&&Math.abs(a/b-1)<=.01; // Two shapes, each width through height.
// END PURE

 // From here on it is quiet: nobody turns any more, and the browser has nothing else to do.
 const quiet=go=>{const t=setTimeout(()=>{if(window.requestIdleCallback)requestIdleCallback(go,{timeout:1500});else go();},260);return ()=>clearTimeout(t);};
 const later=ms=>new Promise(ok=>setTimeout(ok,ms));
 // box: the frame, photo: the picture after in it. zoom: what enlarges it, so that a finger on the handle counts as one of two. changed: hears when the line leaves its rest and comes back. came: hears that the handle is there.
 // yields: takes a finger that came down on the handle and goes up or down. That is meant for the picture below it.
 function on(box,photo,{zoom=null,changed=()=>{},came=()=>{},yields=()=>{}}={}){
  const make=(name,kind='div')=>{const e=document.createElement(kind);e.className=name;return e;};
  const layer=make('curtain'),was=make('curtain-was'),image=new Image(),marks=make('curtain-marks'),names=[make('curtain-name'),make('curtain-name after')],line=make('curtain-line','i'),knob=make('curtain-knob','button');
  image.alt='';image.draggable=false;was.append(image);for(const n of names)n.append(make('','span'));
  knob.type='button';knob.setAttribute('role','slider');knob.setAttribute('aria-valuemin','0');knob.setAttribute('aria-valuemax','100');
  knob.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/></svg>';
  layer.hidden=true;layer.append(was,marks,...names,line,knob);photo.after(layer);zoom?.join(knob);
  let spec=null,turn=0,shape=1,there=false,stop=()=>{}; // there: the picture before is here and fits
  let W=0,H=0,left=0,wide=0,spills=false,move=movedBy(''),sizes=[[0,0],[0,0]]; // spills: an enlarged picture goes on beyond its frame, as on a phone. sizes: of the names
  let at=null,high=null,places=[]; // at: where the line stands, in parts of the whole picture. null: at rest. high: how high he put the handle, in the same way. null: where it hides nothing
  let drag=null,ride=0,soon=0,tapped=-1e9,lit=0,all=false,best='';
  const fit=()=>lying(W,H,shape),shareOf=x=>(x-fit().l)/fit().w;
  const end=()=>spills&&move.k>1.01?wide-left:W,seen=()=>spanOf(lying(W,H,shape,move),end());
  const lineAt=(span=seen())=>at===null?span[0]:within(fit().l+at*fit().w,span);
  // The places that changed, as frames on a picture that lies there.
  const frames=pic=>places.map(p=>({l:pic.l+p.l*pic.w,t:pic.t+p.t*pic.h,r:pic.l+p.r*pic.w,b:pic.t+p.b*pic.h}));
  // How everything stands. It is asked of the whole picture, so nothing changes its row while the picture is enlarged.
  function stand(){
   const whole=fit(),around=frames(whole),lie=[0,1].map(n=>nameLies(n,sizes[n],spanOf(whole,W),[Math.max(0,whole.t),Math.min(H,whole.t+whole.h)],around)),more={foot:finger.matches?64:0,low:lie.includes(1)};
   const y=high===null?handleHigh(whole,H,around,more):within(whole.t+high*whole.h,highRoom(lying(W,H,shape,move),H,more));
   return {lie,y,free:handleRoom(seen(),end(),{left,wide,beside:!finger.matches&&Math.abs(y-H/2)<60?60:0})};
  }
  function draw(){
   layer.hidden=!there||!W||photo.hidden;if(layer.hidden)return;
   const pic=lying(W,H,shape,move),span=seen(),x=lineAt(span),off=at!==null||all,{lie,y,free}=stand(),top=Math.max(0,pic.t),low=Math.min(H,pic.t+pic.h);
   layer.classList.toggle('off',off);
   if(off){
    // An enlarged picture goes on beyond its frame on a phone, so only the side of the line cuts.
    was.style.clipPath=all?'none':'inset(-200vh '+(W-x)+'px -200vh -200vw)';image.style.transform=photo.style.transform;
    line.style.cssText='translate:'+x+'px '+top+'px;height:'+Math.max(0,low-top)+'px';
    // Beyond the frame the head of the large view lies in the upper corner.
    for(const [n,name] of names.entries()){const [a,b]=n?[x,span[1]]:[span[0],x];name.classList.toggle('over',lie[n]===2);name.style.cssText='translate:'+a+'px '+(lie[n]===1||span[1]>W+1&&n?low-2*IN-sizes[n][1]:top)+'px;width:'+Math.max(0,b-a)+'px';}
    for(const [n,f] of frames(pic).entries())marks.children[n].style.cssText='translate:'+f.l+'px '+f.t+'px;width:'+(f.r-f.l)+'px;height:'+(f.b-f.t)+'px';
   }
   knob.style.translate=within(at===null?-1e9:x,free)+'px '+y+'px';
   const share=span[1]>span[0]?Math.round((x-span[0])/(span[1]-span[0])*100):0,[old,now]=names.map(n=>n.textContent);
   knob.setAttribute('aria-valuenow',share);knob.setAttribute('aria-valuetext',at===null?'整張是'+now:'左邊 '+share+'% 是'+old);
  }
  function measure(){
   const r=box.getBoundingClientRect();W=box.clientWidth;H=box.clientHeight;left=r.left+box.clientLeft;wide=document.documentElement.clientWidth;spills=getComputedStyle(box).overflowX==='visible';
   layer.hidden=!there||!W||photo.hidden;sizes=names.map(({firstChild:n})=>[n.offsetWidth,n.offsetHeight]);draw();
  }
  // The small copy stands there first. One with the points of the screen follows when the handle is touched, and the picture itself when it is enlarged.
  function better(){
   if(!there||!spec)return;const src=move.k>1.01?spec.whole:spec.sharp??spec.whole,old=best;if(!src||src===best||best===spec.whole)return;
   const mine=turn;best=src;void noctqChange.load(src).then(img=>img.decode().then(()=>{if(mine===turn&&best===src)image.src=src;})).catch(()=>{if(mine===turn&&best===src)best=old;});
  }
  function put(to){
   const was=at!==null;at=to;if(at===null)high=null;else better();draw();if(was!==(at!==null))changed(at!==null);
  }
  function halt(){cancelAnimationFrame(ride);ride=0;clearTimeout(soon);}
  // The frame that he was led to stands out for a moment. Two places can lie one above the other, and then the line alone would not tell which of them is meant.
  function point(to){
   clearTimeout(lit);const own=places.map(({of:p})=>p.x>=to.x-.001&&p.y>=to.y-.001&&p.x+p.w<=to.x+to.w+.001&&p.y+p.h<=to.y+to.h+.001);
   for(const [n,yes] of own.entries())marks.children[n].classList.toggle('here',yes);marks.classList.toggle('points',own.includes(true));lit=setTimeout(()=>marks.classList.remove('points'),1200);
  }
  // It goes there by itself, or at once for somebody who wants no motion. to: a part of the picture, or a place of noctqChange, then to the middle of it. null: to its rest. The handle takes the height again at which it hides nothing.
  function go(to){
   halt();if(!there)return;move=movedBy(photo.style.transform);
   if(to?.w){point(to);to=to.x+to.w/2;}
   const rest=shareOf(seen()[0]),from=[at??rest,high],set=high;high=null;const whole=fit(),aim=[to??rest,set===null?null:(stand().y-whole.t)/whole.h];
   if(calmly()||to===null&&at===null)return put(to);
   high=set;const began=performance.now(),step=now=>{
    const t=Math.min(1,Math.max(0,now-began)/220),e=1-(1-t)**3;if(t===1){ride=0;high=null;return put(to);}
    if(set!==null)high=from[1]+(aim[1]-from[1])*e;put(from[0]+(aim[0]-from[0])*e);ride=requestAnimationFrame(step);
   };
   ride=requestAnimationFrame(step);
  }
  const middle=()=>{const [a,b]=seen();return shareOf((a+b)/2);},atEdge=()=>at!==null&&lineAt()-seen()[0]<restOf(seen());
  const toggle=()=>go(at===null?middle():null);
  // It lets go of the line where it is. So near to its edge that nothing is seen, it goes to rest.
  function settle(){drag=null;layer.classList.remove('pulls');if(atEdge())go(null);}
  knob.addEventListener('pointerenter',better);
  knob.addEventListener('mousedown',e=>e.preventDefault()); // The keys stay with whatever had them. The Tab key brings them here.
  knob.addEventListener('pointerdown',e=>{
   if(e.button||!e.isPrimary)return;e.preventDefault();const rides=!!ride;halt();measure();knob.setPointerCapture(e.pointerId);better();
   const x=lineAt(),{y,free}=stand();drag={id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp,line:x,handle:within(at===null?-1e9:x,free),high:y,gone:false,rides};
  });
  knob.addEventListener('pointermove',e=>{
   if(drag?.id!==e.pointerId)return;let x=e.clientX-drag.x;const y=e.clientY-drag.y,mouse=e.pointerType==='mouse';
   if(!drag.gone){
    if(!mouse&&Math.abs(y)>2*Math.abs(x)){if(Math.abs(y)>STEEP){const {id,x,y,t}=drag;drag=null;knob.releasePointerCapture(id);yields({id,x,y,t,at:[e.clientX,e.clientY]});}return;}
    if(Math.abs(x)<MOVES&&(!mouse||at===null||Math.abs(y)<MOVES))return;
    drag.gone=true;if(Math.abs(x)>=MOVES){drag.x+=Math.sign(x)*MOVES;x=e.clientX-drag.x;}marks.classList.remove('points');layer.classList.add('pulls');
   }
   // The line goes from side to side only. The handle goes along with the finger, also up and down, so it can be taken from what it hides.
   const whole=fit();high=(drag.high+y-whole.t)/whole.h;put(shareOf(within(pulled(drag.line,drag.handle,x),seen())));
  });
  knob.addEventListener('pointerup',e=>{
   if(drag?.id!==e.pointerId)return;const {rides}=drag,still=!drag.gone&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<=STEEP;settle();spent.add(e.pointerId); // It is no press on what lies there when the handle has left.
   if(!still)return;
   // One press opens it to the middle, for whoever does not think of pulling. It waits for a second one, which would come down on the picture. Two bring it to rest, also when the second one comes a little late and the line is on its way.
   if(e.timeStamp-tapped<TWICE||rides){tapped=-1e9;return go(null);}tapped=e.timeStamp;if(at===null)soon=setTimeout(()=>go(middle()),TWICE);
  });
  for(const type of ['pointercancel','lostpointercapture'])knob.addEventListener(type,e=>{if(drag?.id===e.pointerId)settle();});
  knob.addEventListener('touchmove',e=>{if(drag?.gone&&e.cancelable)e.preventDefault();},{passive:false}); // Where the page goes on below the picture, the browser would take the pull for a push of the page.
  document.addEventListener('pointerdown',e=>{if(drag&&e.pointerId!==drag.id)settle();},true); // Two fingers enlarge.
  knob.addEventListener('dblclick',e=>e.stopPropagation());
  knob.addEventListener('keydown',e=>{
   if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!there)return;
   if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();if(!e.repeat)toggle();return;}
   const by={ArrowLeft:-.05,ArrowDown:-.05,ArrowRight:.05,ArrowUp:.05,PageDown:-.2,PageUp:.2}[e.key],edge={Home:0,End:1}[e.key];if(by===undefined&&edge===undefined)return;
   e.preventDefault();e.stopPropagation();halt();
   const [a,b]=seen(),x=edge===undefined?within(lineAt()+by*(b-a),[a,b]):[a,b][edge];put(x<=a+.5?null:shareOf(x));
  });
  new ResizeObserver(measure).observe(box);
  new MutationObserver(()=>{
   const large=move.k>1.01;move=movedBy(photo.style.transform);if(!there)return begin();
   if(at!==null&&move.k>1.01)better();
   else if(at!==null){at=within(at,[0,1]);if(large&&!drag&&!ride&&atEdge())return put(null);} // All of it is seen again, and the line came out at the edge.
   draw();
  }).observe(photo,{attributes:true,attributeFilter:['style','hidden']});
  function know(found){
   places=(found?.kind==='places'?found.places:[]).map(p=>({...noctqChange.markOf(p,shape),of:p}));marks.replaceChildren(...places.map(()=>make('','i')));draw();
  }
  // The small copy of the picture before comes when it is quiet. Without it, or when its shape is another one, there is no handle.
  function begin(){
   if(!spec||there||spec.asked||photo.hidden||!photo.naturalWidth)return;const own=spec,mine=turn,still=()=>mine===turn;own.asked=true;
   const ask=async()=>{
    if(!still())return;own.img??=await own.before(still);if(!still()||there||!own.img)return;
    if(photo.hidden||!photo.naturalWidth){own.asked=false;return;} // The finished one is still on its way. This begins again when it is there.
    shape=own.shape??photo.naturalWidth/photo.naturalHeight;const before=own.img.naturalWidth/own.img.naturalHeight;if(!fits(before,shape))return;
    // Where the two differ decides how high the handle stands. So it waits for that, but not for long.
    const told=Promise.resolve(own.places(own.img,photo,still)).then(found=>{if(still())know(found);},()=>{});if(!own.now){await Promise.race([told,later(700)]);if(!still()||there)return;}
    // As the engine laid it: drawn to the size of the new one, and cut at the edges by a refinement. Where nothing is to be laid it stands just as the other one does.
    layer.style.setProperty('--shape',shape);image.className=(own.alpha?'clear ':'')+(Math.abs(before/shape-1)<.0002&&!own.alpha&&!photo.classList.contains('clear')?'same':own.cut?'cut':'');
    image.src=best=own.img.getAttribute('src');there=true;move=movedBy(photo.style.transform);measure();if(own.x!=null)put(shareOf(within(own.x-left,seen())));else if(own.at!=null)put(own.at);came();
   };
   if(own.now||own.img)void ask();else stop=quiet(ask);
  }
  // what: {key, before, img, sharp, whole, shape, alpha, cut, places, names, at, now}, or null when there is nothing to pull. The same key changes nothing, so it can be told again and again.
  // before: brings the picture before, or null when there is none. img: the same when it is at hand. places: where the two differ. now: without waiting for a quiet moment.
  function show(what){
   if((what?.key??null)===(spec?.key??null))return begin();
   stop();halt();turn++;const off=at!==null,held=knob===document.activeElement;spec=what?{...what}:null;there=false;at=high=null;drag=null;all=false;best='';places=[];layer.hidden=true;layer.classList.remove('off','pulls','differs');marks.classList.remove('points');marks.replaceChildren();
   for(const [i,n] of names.entries())n.firstChild.textContent=(what?.names??['改之前','改之後'])[i];
   knob.title=what?.names?'拉動看另一張':'拉動看改之前';knob.setAttribute('aria-label',knob.title);
   // The keys go on to the next picture.
   if(held){knob.blur();if(box.closest('dialog'))box.focus({preventScroll:true});}
   if(off)changed(false);begin();
  }
  return {show,go,rest:()=>go(null),ready:()=>there,off:()=>at!==null,layer,
   // The line on its way to another frame that shows the same picture, and its place there. It stays where it is on the screen.
   along:()=>there&&at!==null?{key:spec.key,img:image,x:left+lineAt()}:null,
   take(from){if(!from||from.key!==spec?.key||there)return;stop();Object.assign(spec,{img:from.img,x:from.x,now:true,asked:false});begin();},
   // All of the picture before over the one after, with only the difference left. For the window that compares two.
   difference(yes){all=yes;layer.classList.toggle('differs',yes);if(yes)better();draw();}};
 }
 // The keys belong to the handle while it has them.
 const has=node=>node instanceof Element&&!!node.closest('.curtain-knob');
 return Object.freeze({on,has,fits});
})();
