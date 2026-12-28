'use strict';
/* The line over a changed picture: left of it the picture before, right of it the one after, and a round handle that moves it.
   One piece of code for the large view, the picture on the page and the window that compares two. Read before board.js, whose names are used only when something is called. See curtain.css. */
const noctqCurtain=(()=>{
// BEGIN PURE
// All numbers are points of the frame that holds the picture. Only left and wide belong to the screen.
const HALF=22,EDGE=24,IN=8,REST=24,MOVES=4,TWICE=320; // half a handle, how far it stays from the edge of the screen and from that of the picture, how near to its edge the line goes to rest, from where on a finger pulls, time between two presses
// Where the whole picture lies in a frame of W to H. x, y, k: how far it was moved, and how many times larger than all of it.
const lying=(W,H,shape,{x=0,y=0,k=1}={})=>{const w=Math.min(W,H*shape)*k,h=w/shape;return {l:(W-w)/2+x,t:(H-h)/2+y,w,h};};
const movedBy=text=>{const n=/translate\((-?[\d.e-]+)px, ?(-?[\d.e-]+)px\)(?: scale\(([\d.e-]+)\))?/.exec(text??'');return n?{x:+n[1],y:+n[2],k:+(n[3]??1)}:{x:0,y:0,k:1};};
// What of it can be seen, from left to right. The line goes no further.
const spanOf=(pic,W)=>[Math.max(0,pic.l),Math.min(W,pic.l+pic.w)];
const within=(v,[a,b])=>Math.max(a,Math.min(b,v));
// Where the middle of the handle may stand. At the edge of the screen a finger means the way back of the phone, so the handle stays clear of it on both sides, and the line goes on without it.
// beside: what an arrow at the edge of the frame takes there.
function handleRoom([lo,hi],W,{left=0,wide=left+W,beside=0}={}){
 const a=Math.max(lo+IN+HALF,EDGE+HALF-left,beside+IN+HALF),b=Math.min(hi-IN-HALF,wide-EDGE-HALF-left,W-beside-IN-HALF);
 return a>b?[(lo+hi)/2,(lo+hi)/2]:[a,b];
}
// How high it stands: low, where the thumb is and faces seldom are, below the names and above what lies at the foot of the frame.
function handleHigh(pic,H,foot=0){
 const top=Math.max(0,pic.t),end=Math.min(H,pic.t+pic.h),a=top+40+HALF,b=Math.min(end-IN,H-foot)-HALF;
 return a>b?(top+end)/2:Math.max(a,Math.min(b,top+(end-top)*.72));
}
// The line below a finger that has moved by d. It began where it was, and it catches up with a handle that stood apart from it, so nothing jumps.
const pulled=(line,handle,d)=>{const apart=handle-line;return Math.abs(apart)<1||Math.sign(apart)!==Math.sign(d)?line+d:line+d+Math.sign(d)*Math.min(Math.abs(apart),Math.abs(d)/2);};
// The frame around a place that differs. It is found in cells of the picture, so what changed may go a little beyond it. In parts of the picture.
const markOf=({x,y,w,h},shape=1)=>{const u=.025*Math.max(1,1/shape),v=.025*Math.max(1,shape);return {l:Math.max(0,x-u),t:Math.max(0,y-v),r:Math.min(1,x+w+u),b:Math.min(1,y+h+v)};};
const fits=(a,b)=>a>0&&b>0&&Math.abs(a/b-1)<=.01; // Two shapes, each width through height.
// END PURE

 const load=src=>new Promise((ok,no)=>{const img=new Image();img.decoding='async';img.onload=()=>ok(img);img.onerror=()=>no(Error());img.src=src;});
 // From here on it is quiet: nobody turns any more, and the browser has nothing else to do.
 const quiet=go=>{const t=setTimeout(()=>{if(window.requestIdleCallback)requestIdleCallback(go,{timeout:1500});else go();},260);return ()=>clearTimeout(t);};
 // box: the frame, photo: the picture after in it. zoom: what enlarges it, so that a finger on the handle counts as one of two. changed: hears when the line leaves its rest and comes back.
 function on(box,photo,{zoom=null,changed=()=>{}}={}){
  const make=(name,kind='div')=>{const e=document.createElement(kind);e.className=name;return e;};
  const layer=make('curtain'),was=make('curtain-was'),image=new Image(),marks=make('curtain-marks'),names=[make('curtain-name'),make('curtain-name after')],line=make('curtain-line','i'),knob=make('curtain-knob','button');
  image.alt='';image.draggable=false;was.append(image);for(const n of names)n.append(make('','span'));
  knob.type='button';knob.title='拉動看改之前';knob.setAttribute('role','slider');knob.setAttribute('aria-label','拉動看改之前');knob.setAttribute('aria-valuemin','0');knob.setAttribute('aria-valuemax','100');
  knob.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/></svg>';
  layer.hidden=true;layer.append(was,marks,...names,line,knob);photo.after(layer);zoom?.join(knob);
  let spec=null,turn=0,shape=1,there=false,stop=()=>{}; // there: the picture before is here and fits
  let W=0,H=0,left=0,wide=0,move=movedBy(''),at=null; // at: where the line stands, in parts of the whole picture. null: at rest
  let drag=null,ride=0,tapped=-1e9,all=false,marked=-1,best='';
  const fit=()=>lying(W,H,shape),shareOf=x=>(x-fit().l)/fit().w;
  const seen=()=>spanOf(lying(W,H,shape,move),W);
  const lineAt=(span=seen())=>at===null?span[0]:within(fit().l+at*fit().w,span);
  function room(span){const high=handleHigh(fit(),H,finger.matches?64:0);return [handleRoom(span,W,{left,wide,beside:!finger.matches&&Math.abs(high-H/2)<60?60:0}),high];}
  function draw(){
   layer.hidden=!there||!W||photo.hidden;if(layer.hidden)return;
   const pic=lying(W,H,shape,move),span=seen(),x=lineAt(span),off=at!==null||all,[free,high]=room(span),stands=within(at===null?-1e9:x,free),top=Math.max(0,pic.t),low=Math.min(H,pic.t+pic.h);
   layer.classList.toggle('off',off);
   if(off){
    // An enlarged picture goes on beyond its frame on a phone, so only the side of the line cuts.
    was.style.clipPath=all?'none':'inset(-200vh '+(W-x)+'px -200vh -200vw)';
    image.style.transform=marks.style.transform=photo.style.transform;marks.style.setProperty('--k',move.k);
    line.style.cssText='translate:'+x+'px '+top+'px;height:'+Math.max(0,low-top)+'px';
    names[0].style.cssText='translate:'+span[0]+'px '+top+'px;width:'+Math.max(0,x-span[0])+'px';
    names[1].style.cssText='translate:'+x+'px '+top+'px;width:'+Math.max(0,span[1]-x)+'px';
   }
   knob.style.translate=stands+'px '+high+'px';
   const share=span[1]>span[0]?Math.round((x-span[0])/(span[1]-span[0])*100):0;
   knob.setAttribute('aria-valuenow',share);knob.setAttribute('aria-valuetext',at===null?'整張是改之後':'左邊 '+share+'% 是改之前');
  }
  function measure(){const r=box.getBoundingClientRect();W=box.clientWidth;H=box.clientHeight;left=r.left+box.clientLeft;wide=document.documentElement.clientWidth;draw();}
  // Where the two differ is asked for when somebody looks, and marked lightly on both sides.
  function mark(){
   if(marked===turn||!spec?.places)return;const mine=marked=turn;
   void Promise.resolve(spec.places()).then(found=>{if(mine!==turn)return;marks.replaceChildren(...(found?.kind==='places'?found.places:[]).map(p=>{const i=make('','i');const {l,t,r,b}=markOf(p,shape);i.style.cssText='left:'+l*100+'%;top:'+t*100+'%;right:'+(1-r)*100+'%;bottom:'+(1-b)*100+'%';return i;}));},()=>{});
  }
  // The small copy stands there first. One with the points of the screen follows when the handle is touched, and the picture itself when it is enlarged.
  function better(){
   if(!there||!spec)return;const src=move.k>1.01&&at!==null?spec.whole:spec.sharp??spec.whole;if(!src||src===best||best===spec.whole)return;
   const mine=turn;best=src;void load(src).then(img=>img.decode().then(()=>{if(mine===turn&&best===src)image.src=src;})).catch(()=>{});
  }
  function put(to){
   const was=at!==null;at=to;if(at!==null){mark();better();}draw();if(was!==(at!==null))changed(at!==null);
  }
  function halt(){cancelAnimationFrame(ride);ride=0;}
  // It goes to a place of the picture by itself, or at once for somebody who wants no motion. null: to its rest.
  function go(to){
   halt();if(!there)return;const rest=shareOf(seen()[0]),end=to??rest,from=at??rest;
   if(calmly()||to===null&&at===null)return put(to);
   const began=performance.now(),step=now=>{const t=Math.min(1,Math.max(0,now-began)/220),e=1-(1-t)**3;if(t===1){ride=0;return put(to);}put(from+(end-from)*e);ride=requestAnimationFrame(step);};
   ride=requestAnimationFrame(step);
  }
  const middle=()=>{const [a,b]=seen();return shareOf((a+b)/2);};
  const toggle=()=>go(at===null?middle():null);
  // It lets go of the line where it is. So near to its edge that nothing is seen, it goes to rest.
  function settle(){drag=null;layer.classList.remove('pulls');if(at!==null&&lineAt()-seen()[0]<REST)go(null);}
  knob.addEventListener('pointerenter',better);
  knob.addEventListener('pointerdown',e=>{
   if(e.button||!e.isPrimary)return;e.preventDefault();halt();measure();knob.setPointerCapture(e.pointerId);knob.focus({preventScroll:true,focusVisible:false});better();mark();
   const span=seen(),x=lineAt(span);drag={id:e.pointerId,x:e.clientX,y:e.clientY,line:x,handle:within(at===null?-1e9:x,room(span)[0]),gone:false};
  });
  knob.addEventListener('pointermove',e=>{
   if(drag?.id!==e.pointerId)return;let d=e.clientX-drag.x;
   if(!drag.gone){if(Math.abs(d)<MOVES){if(Math.abs(e.clientY-drag.y)>12)drag.long=true;return;}drag.gone=true;drag.x+=Math.sign(d)*MOVES;d=e.clientX-drag.x;layer.classList.add('pulls');}
   put(shareOf(within(pulled(drag.line,drag.handle,d),seen())));
  });
  knob.addEventListener('pointerup',e=>{
   if(drag?.id!==e.pointerId)return;const {gone,long}=drag;settle();if(gone||long)return;
   // One press opens it to the middle, for whoever does not think of pulling. Two bring it to rest.
   if(e.timeStamp-tapped<TWICE){tapped=-1e9;return go(null);}tapped=e.timeStamp;if(at===null)go(middle());
  });
  for(const type of ['pointercancel','lostpointercapture'])knob.addEventListener(type,e=>{if(drag?.id===e.pointerId)settle();});
  document.addEventListener('pointerdown',e=>{if(drag&&e.pointerId!==drag.id)settle();},true); // Two fingers enlarge.
  knob.addEventListener('dblclick',e=>e.stopPropagation());
  knob.addEventListener('keydown',e=>{
   if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!there)return;
   if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();if(!e.repeat)toggle();return;}
   const by={ArrowLeft:-.05,ArrowDown:-.05,ArrowRight:.05,ArrowUp:.05,PageDown:-.2,PageUp:.2}[e.key],edge={Home:0,End:1}[e.key];if(by===undefined&&edge===undefined)return;
   e.preventDefault();e.stopPropagation();halt();better();
   const [a,b]=seen(),x=edge===undefined?within(lineAt()+by*(b-a),[a,b]):[a,b][edge];put(x<=a+.5?null:shareOf(x));
  });
  new ResizeObserver(measure).observe(box);
  new MutationObserver(()=>{move=movedBy(photo.style.transform);if(there){if(move.k>1.01)better();else if(at!==null&&(at<0||at>1))at=within(at,[0,1]);draw();}else begin();}).observe(photo,{attributes:true,attributeFilter:['style','hidden']});
  // The small copy of the picture before comes when it is quiet. Without it, or when its shape is another one, there is no handle.
  function begin(){
   if(!spec||there||spec.asked||photo.hidden||!photo.naturalWidth)return;spec.asked=true;const mine=turn,own=spec;
   const ask=()=>{if(mine!==turn)return;void load(own.small??own.whole).then(async img=>{
    await img.decode().catch(()=>{});if(mine!==turn||!photo.naturalWidth)return;
    shape=own.shape??photo.naturalWidth/photo.naturalHeight;const before=img.naturalWidth/img.naturalHeight;if(!fits(before,shape))return own.ready?.(false);
    // As the engine laid it: drawn to the size of the new one, and cut at the edges by a refinement. Where nothing is to be laid it stands just as the other one does.
    layer.style.setProperty('--shape',shape);image.className=(own.alpha?'clear ':'')+(Math.abs(before/shape-1)<.0002&&!own.alpha&&!photo.classList.contains('clear')?'same':own.cut?'cut':'');
    image.src=img.src;best=img.src;there=true;move=movedBy(photo.style.transform);measure();if(own.at!=null)put(own.at);own.ready?.(true);
   },()=>{if(mine===turn)own.ready?.(false);});};
   if(own.now)ask();else stop=quiet(ask);
  }
  // what: {key, small, sharp, whole, shape, alpha, cut, places, names, at, now, ready}, or null when there is nothing to pull. The same key changes nothing, so it can be told again and again.
  function show(what){
   if((what?.key??null)===(spec?.key??null))return begin();
   stop();halt();turn++;const off=at!==null,held=knob===document.activeElement;spec=what?{...what}:null;there=false;at=null;drag=null;all=false;best='';layer.hidden=true;layer.classList.remove('off','pulls','differs');marks.replaceChildren();
   for(const [i,n] of names.entries())n.firstChild.textContent=(what?.names??['改之前','改之後'])[i];
   // The keys go on to the next picture.
   if(held){knob.blur();if(box.closest('dialog'))box.focus({preventScroll:true});}
   if(off)changed(false);begin();
  }
  return {show,go,rest:()=>go(null),ready:()=>there,off:()=>at!==null,layer,
   // All of the picture before over the one after, with only the difference left. For the window that compares two.
   difference(yes){all=yes;layer.classList.toggle('differs',yes);if(yes)better();draw();}};
 }
 // The keys belong to the handle while it has them.
 const has=node=>node instanceof Element&&!!node.closest('.curtain-knob');
 return Object.freeze({on,has,lying,movedBy,spanOf,handleRoom,handleHigh,pulled,markOf,fits});
})();
