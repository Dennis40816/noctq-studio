// A finger that moves here scrolls nothing. Without this the browser waits for the end of a scroll, and for half a second it hears no press on a button.
// Where the page goes on below the picture, one finger on it moves the page, as everywhere else.
const ridesPage=e=>e.touches.length===1&&e.currentTarget.id==='canvasFrame'&&!!e.currentTarget.closest('.goes-on:not(.wall,.making)')&&el('canvasZoom').value==='fit';
function noScroll(e){if(e.cancelable&&!(e.touches.length>1&&pageLarge())&&!ridesPage(e))e.preventDefault();}
// Somebody has enlarged the page itself. Then two fingers belong to the browser, wherever they are, or there would be no way back.
const pageLarge=()=>(window.visualViewport?.scale??1)>1.01;
window.visualViewport?.addEventListener('resize',()=>document.documentElement.classList.toggle('page-large',pageLarge()));
const calmly=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.classList.contains('motion-off');
// The middle between two fingers, and how far they are apart. One finger is its own middle.
const between=(a,b=a)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,wide:Math.hypot(a.x-b.x,a.y-b.y)});
// Past its edge a picture gives way less and less. side: how long the window is there. The second one finds the way that the finger went.
const SOFT=.55,fine=n=>+n.toFixed(4);
const soften=(d,far,side)=>{const o=Math.abs(d)-far;return o<=0?d:Math.sign(d)*(far+side*(1-1/(o*SOFT/side+1)));};
const harden=(d,far,side)=>{const o=Math.min(Math.abs(d)-far,side*.95);return o<=0?d:Math.sign(d)*(far+side*(1/(1-o/side)-1)/SOFT);};
// The last press on a small picture. When the second of two presses reaches the large one that the first has opened, it still counts.
let lastPress=null;
// Every picture that can be enlarged: with the wheel, the mouse, the keys, one finger or two. x and y say how far the middle of the picture
// lies from the middle of its frame, in parts of the size it is drawn with, and times how many times larger than all of it it is. null: as the list says.
// A finger only leaves its place behind. Once in a frame all of it is drawn with one transform, and meanwhile nothing on the page is measured.
// alike: every picture fills its frame as the first one does, whatever its own size is. size: how large the picture really is, while a smaller one stands there.
// away: a second finger is somebody else's here. stage: where the sign with the scale stands. grown: hears when it was enlarged, with the pixels of the screen that one of its own takes.
function wireCanvasZoom(frame,image,select,mirrors=[],{alike=false,size=()=>null,away=()=>false,stage=frame,grown=()=>{}}={}){
 const panes=[[frame,image],...mirrors],fingers=new Map(),boxes=new Map(); // fingers: whatever is down on a picture, {x, y, pane}.
 let x=0,y=0,times=null,first=null; // first: how the first picture fits, also while the next one is on its way.
 let held=null,two=false,taken=null,trail=[],tap=null,touched=-1e9,due=0,ride=0,rest=0;
 function boxOf(box){
  if(!boxes.has(box)){const r=box.getBoundingClientRect(),w=box.clientWidth,h=box.clientHeight;boxes.set(box,{w,h,x:r.left+w/2,y:r.top+h/2});}
  return boxes.get(box);
 }
 function sizeOf(picture){
  const own=[picture.naturalWidth,picture.naturalHeight],told=picture===image?size():null;
  return told&&(!own[0]||Math.abs(own[0]/own[1]/(told[0]/told[1])-1)<.02)?told:own;
 }
 // A picture and its larger version move together, so both count in the pixels of the larger one.
 function natural(picture){
  const own=sizeOf(picture);if(alike)return own;
  const shape=own[0]/own[1];
  return panes.map(([,p])=>sizeOf(p)).filter(([a,b])=>Math.abs(a/b/shape-1)<.01).sort((a,b)=>b[0]-a[0])[0]??[0,0];
 }
 function geometry(pane){
  const [box,picture]=pane,{w,h}=boxOf(box),[nw,nh]=natural(picture);
  if(!w||!h||!nw||!nh)return null;
  const fit=Math.min(w/nw,h/nh);
  if(picture===image)first=fit;
  const lead=alike?fit:first??fit; // what times counts from
  const ratio=times!==null?times*lead:select.value==='fit'?fit:Number(select.value)/100*(alike?fit/(first??fit):1);
  return {w,h,nw,nh,fit,lead,ratio,most:Math.max(fit*2,8),dw:nw*ratio,dh:nh*ratio};
 }
 const room=(long,side)=>Math.max(0,(long-side)/2);
 function bound(v,draw,side){const limit=room(draw,side)/draw;return Math.max(-limit,Math.min(limit,v));}
 const larger=g=>g.ratio>g.fit*1.001;
 function paint(active=panes[0]){
  const g=geometry(active);if(!g)return;
  const ox=(x-bound(x,g.dw,g.w))*g.dw,oy=(y-bound(y,g.dh,g.h))*g.dh; // how far it was pulled past its edge
  for(const pane of panes){
   const v=pane===active?g:geometry(pane);if(!v)continue;
   const to='translate('+fine(bound(x,v.dw,v.w)*v.dw+ox)+'px,'+fine(bound(y,v.dh,v.h)*v.dh+oy)+'px) scale('+fine(v.ratio/v.fit)+')';
   if(pane[1].style.transform!==to)pane[1].style.transform=to;
  }
 }
 // The scale for a finger, which has no list. A press on it shows all of the picture again.
 const sign=document.createElement('button'),says=document.createElement('span'),word=new Text(' ');says.append(word);sign.type='button';sign.className='zoom-sign';sign.hidden=true;sign.append(says);
 sign.insertAdjacentHTML('beforeend','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5"/></svg>');stage.append(sign);
 sign.onclick=()=>{go(null);frame.focus({preventScroll:true});};
 // moving: the fingers still hold it. Then only the words on the sign follow, for a change in the list makes the browser look at the whole page again.
 function tell(next,value='wheel',moving=false){
  const large=next!==null&&next>1.005,text=large?(next<9.95?next.toFixed(1):Math.round(next))+' 倍':'';
  if(large&&word.data!==text)word.data=text;
  if(moving&&sign.hidden!==large&&select.value==='wheel')return;
  if(sign.hidden===large)sign.hidden=!large;
  if(large)sign.setAttribute('aria-label','放大 '+text+'，按一下看整張');
  if(next===null||value!=='wheel'){select.value=next===null?'fit':value;return;}
  let opt=select.querySelector('[data-wheel]');
  if(!opt){opt=new Option('','wheel');opt.dataset.wheel='';opt.hidden=true;select.add(opt);}
  const share=next*first*100,percent=(share<10?share.toFixed(1):Math.round(share))+'%';
  if(opt.textContent!==percent)opt.textContent=percent;if(select.value!=='wheel')select.value='wheel';
 }
 // large: as times. Never a scale of the pixels, because a better picture with more of them can come while this one moves.
 // A scale out of the list stays what it is while the picture is only moved.
 function put(pane,large,px,py){let g=geometry(pane);if(!g)return;if(times!==null||Math.abs(large*g.lead/g.ratio-1)>1e-9){times=large;g=geometry(pane);}x=px/g.dw;y=py/g.dh;paint(pane);}
 function halt(){if(ride)cancelAnimationFrame(ride);ride=0;}
 // Somewhere else: the frame has another size, or there is another picture. What moves goes on.
 function refresh(pane=panes[0]){
  boxes.clear();if(image.naturalWidth||size())geometry(panes[0]);
  if(held||ride)return paint(held?.pane??pane);
  const g=geometry(pane)??panes.map(geometry).find(Boolean);if(!g)return;
  x=bound(x,g.dw,g.w);y=bound(y,g.dh,g.h);paint(geometry(pane)?pane:panes.find(geometry));
 }
 function reset(){
  halt();fingers.clear();held=taken=tap=null;two=false;x=y=0;times=null;
  select.querySelector('[data-wheel]')?.remove();tell(null);boxes.clear();for(const [,p] of panes)p.style.transform='translate(0px,0px) scale(1)'; // Nothing is measured here, for the frame often opens only after this.
 }
 // It goes to its place in a quarter of a second, or at once for somebody who wants no motion. to: {times, px, py}, or null for all of it.
 function go(to,{value,pane=panes[0],then=()=>{}}={}){
  halt();held=null;boxes.clear();const g=geometry(pane);if(!g)return;
  const from={times:g.ratio/g.lead,px:x*g.dw,py:y*g.dh},end=to??{times:g.fit/g.lead,px:0,py:0};tell(to&&end.times,value);
  const land=()=>{
   put(pane,end.times,end.px,end.py);if(!to){times=null;x=y=0;}else if(value)times=null;
   ride=0;refresh(pane);settled(pane);then();
  };
  if(calmly())return land();
  float();const began=performance.now(),step=now=>{
   const t=Math.min(1,Math.max(0,now-began)/240),e=1-(1-t)**3,at=k=>from[k]+(end[k]-from[k])*e;
   if(t===1)return land();
   put(pane,at('times'),at('px'),at('py'));ride=requestAnimationFrame(step);
  };
  ride=requestAnimationFrame(step);
 }
 // A picture that was pushed goes on for a while, and comes back when it was pulled past its edge.
 function glide(pane,vx,vy){
  const g=geometry(pane);if(!g)return;
  if(calmly()){refresh(pane);return settled(pane);}
  const large=g.ratio/g.lead,px={at:x*g.dw,v:vx,far:room(g.dw,g.w)},py={at:y*g.dh,v:vy,far:room(g.dh,g.h)};
  const over=a=>a.at-Math.max(-a.far,Math.min(a.far,a.at)),still=()=>[px,py].every(a=>Math.abs(a.v)<.02&&Math.abs(over(a))<.4);
  if(still()){refresh(pane);return settled(pane);}
  let last=performance.now();
  const step=now=>{
   for(let left=Math.min(48,Math.max(1,now-last));left>0;left-=4)for(const a of [px,py]){
    const d=Math.min(4,left),o=over(a);
    if(o)a.v+=(-o*.000256-a.v*.032)*d;else a.v*=Math.exp(-d/325); // a spring at the edge, and a slow end in between
    a.at+=a.v*d;
   }
   last=now;
   if(still()){ride=0;refresh(pane);return settled(pane);}
   put(pane,large,px.at,py.at);ride=requestAnimationFrame(step);
  };
  ride=requestAnimationFrame(step);
 }
 // While it moves, the graphics card holds it. After that it is drawn anew, as sharp as it is.
 function float(){clearTimeout(rest);for(const [,p] of panes)p.style.willChange='transform';}
 function settled(pane){
  clearTimeout(rest);rest=setTimeout(()=>{for(const [,p] of panes)p.style.willChange='';},160);
  const g=geometry(pane);if(g&&larger(g))grown(g.ratio*devicePixelRatio);
 }
 // The place below this point of the window stays where it is.
 function zoomAt(pane,ratio,at){
  halt();boxes.clear();const g=geometry(pane),b=boxOf(pane[0]);
  if(Math.abs(ratio/g.fit-1)<.00001||(g.ratio/g.fit-1)*(ratio/g.fit-1)<-1e-12)ratio=g.fit; // It stops at all of it. A scale that only differs in its last digit is all of it too.
  const px=at.x-b.x-(at.x-b.x-x*g.dw)*ratio/g.ratio,py=at.y-b.y-(at.y-b.y-y*g.dh)*ratio/g.ratio;
  put(pane,ratio/g.lead,px,py);if(ratio===g.fit)times=null;tell(times);refresh(pane);settled(pane);
 }
 // Two presses: all of it, or large around the place that was pressed. For a finger that is its own size too, unless that is hardly larger or very much. spot: the place on the picture, when the first press was elsewhere.
 function toggle(pane,at,touch,spot){
  boxes.clear();const g=geometry(pane),b=boxOf(pane[0]);if(!g)return;
  if(select.value!=='fit')return go(null,{pane});
  const own=1/first,next=touch?Math.max(2,Math.min(5,own)):own,ratio=next*g.lead,on=v=>Math.max(-.5,Math.min(.5,v));
  const u=on(spot?.u??(at.x-b.x)/g.dw-x),v=on(spot?.v??(at.y-b.y)/g.dh-y),w=g.nw*ratio,h=g.nh*ratio;
  go({times:ratio/g.lead,px:bound((at.x-b.x)/w-u,w,g.w)*w,py:bound((at.y-b.y)/h-v,h,g.h)*h},{pane,value:next===own?'100':undefined});
 }
 // Two fingers count wherever they are. One alone moves nothing when it lies on something that has a use of its own.
 const active=()=>fingers.size>1?[...fingers.values()]:[...fingers.values()].filter(f=>!f.idle),middle=list=>between(list[0],list.at(-1));
 const gives=(r,g)=>r<g.fit?g.fit*(r/g.fit)**.4:r>g.most?g.most*(r/g.most)**.3:r,gave=(r,g)=>r<g.fit?g.fit*(r/g.fit)**2.5:r>g.most?g.most*(r/g.most)**(1/.3):r;
 // From here on the fingers hold these places of the picture. It is asked again whenever one comes or goes.
 function hold(){
  halt();held=null;trail=[];const list=active(),pane=list[0]?.pane,g=pane&&geometry(pane);
  if(!g||list.length===1&&!larger(g)&&!taken)return;
  const b=boxOf(pane[0]),m=middle(list),free=!!taken,px=x*g.dw,py=y*g.dh;
  held={pane,free,m,times:(free?g.ratio:gave(g.ratio,g))/g.lead,wide:m.wide,u:(m.x-b.x-(free?px:harden(px,room(g.dw,g.w),g.w)))/g.dw,v:(m.y-b.y-(free?py:harden(py,room(g.dh,g.h),g.h)))/g.dh};float();
 }
 function follow(){
  if(due)cancelAnimationFrame(due);due=0;if(!held)return;
  const {pane,free}=held,list=active(),g=geometry(pane);if(!g||!list.length)return;
  const b=boxOf(pane[0]),m=held.m=middle(list),raw=held.times*g.lead*(list.length>1&&held.wide?m.wide/held.wide:1);
  const ratio=free?Math.min(raw,g.most):gives(raw,g),w=g.nw*ratio,h=g.nh*ratio,px=m.x-b.x-held.u*w,py=m.y-b.y-held.v*h;
  put(pane,ratio/g.lead,free?px:soften(px,room(w,g.w),g.w),free?py:soften(py,room(h,g.h),g.h));if(list.length>1)tell(times,'wheel',true);
 }
 function down(id,at){fingers.set(id,at);if(fingers.size>1)two=true;hold();}
 function move(id,px,py,t){
  const f=fingers.get(id);if(!f||f.x===px&&f.y===py)return; // The end of a push says once more where the finger was.
  f.x=px;f.y=py;if(f.from&&Math.hypot(px-f.from[0],py-f.from[1])>12)f.gone=true;if(!held)return;
  trail.push({t,...middle(active())});while(trail.length>3&&t-trail[0].t>90)trail.shift();
  if(!due)due=requestAnimationFrame(follow);
 }
 function lift(id,t=performance.now()){
  if(!fingers.has(id))return;
  follow();const was=held,path=trail,pane=held?.pane??panes[0];fingers.delete(id);
  if(active().length)return hold();
  held=null;const g=geometry(pane),start=taken,both=two;if(!fingers.size)two=false;taken=null;
  if(!g||!was&&!both)return;
  if(both)tell(times);
  if(start&&(times??1)<start.times*1.12)return go(start,{pane,then:start.leave});
  if(both&&g.ratio<g.fit*1.02)return go(null,{pane});
  if(both&&g.ratio>g.most*1.0001){const b=boxOf(pane[0]),w=g.nw*g.most,h=g.nh*g.most;return go({times:g.most/g.lead,px:bound(was?(was.m.x-b.x)/w-was.u:x,w,g.w)*w,py:bound(was?(was.m.y-b.y)/h-was.v:y,h,g.h)*h},{pane});}
  const z=path.at(-1),a=path.find(p=>z.t-p.t<130),ms=z?z.t-a.t:0,fast=ms>5&&t-z.t<80,cap=v=>Math.max(-4,Math.min(4,v));
  glide(pane,fast?cap((z.x-a.x)/ms):0,fast?cap((z.y-a.y)/ms):0);
 }
 function drop(){halt();fingers.clear();held=null;two=false;refresh();}
 // The fingers bring a picture along that they hold elsewhere on the page. at: where its middle lies and how wide it is there. leave: what follows when they put it back.
 function take(at,points,leave){
  reset();boxes.clear();const g=geometry(panes[0]),b=boxOf(frame);if(!g)return;
  taken={times:at.w/g.nw/g.lead,px:at.x-b.x,py:at.y-b.y,leave};
  put(panes[0],taken.times,taken.px,taken.py);for(const p of points)down(p.id,{x:p.x,y:p.y,pane:panes[0]});
 }
 select.addEventListener('change',()=>{halt();select.querySelector('[data-wheel]')?.remove();times=null;boxes.clear();const g=geometry(panes[0]);if(g)tell(select.value==='fit'?null:g.ratio/g.lead,select.value);refresh();settled(panes[0]);});
 const observer=new ResizeObserver(()=>refresh());
 // idle: something that lies on the picture and has a use of its own. A second finger makes the two of them hold the picture.
 function listen(node,pane,idle=false){
  node.addEventListener('pointerdown',e=>{
   if(e.button!==0||pane[1].hidden||!idle&&e.target.closest('button'))return;
   if(e.isPrimary){fingers.clear();two=false;}
   if(!fingers.size)boxes.clear();
   if(!geometry(pane))return;
   if(fingers.size&&(away()||pageLarge()))return drop();
   if(!idle||fingers.size)node.setPointerCapture(e.pointerId);
   if(!idle){node.focus({preventScroll:true});e.preventDefault();}
   if(fingers.size<2)down(e.pointerId,{x:e.clientX,y:e.clientY,from:[e.clientX,e.clientY],t:e.timeStamp,pane,idle});
  });
  node.addEventListener('pointermove',e=>move(e.pointerId,e.clientX,e.clientY,e.timeStamp));
  node.addEventListener('pointerup',e=>{
   const f=fingers.get(e.pointerId);if(!f)return;
   const press=e.pointerType==='touch'&&!two&&!idle&&!f.gone&&e.timeStamp-f.t<300&&Math.hypot(e.clientX-f.from[0],e.clientY-f.from[1])<12;
   move(e.pointerId,e.clientX,e.clientY,e.timeStamp);lift(e.pointerId,e.timeStamp);
   if(e.pointerType==='touch')touched=e.timeStamp;
   if(!press){tap=null;return;}
   const now={t:e.timeStamp,x:e.clientX,y:e.clientY},before=[tap,lastPress].find(p=>p&&now.t-p.t<320&&Math.hypot(p.x-now.x,p.y-now.y)<40);
   tap=before?null:now;lastPress=null;if(before)toggle(pane,now,true,before);
  });
  for(const type of ['pointercancel','lostpointercapture'])node.addEventListener(type,e=>lift(e.pointerId));
  node.addEventListener('touchmove',noScroll,{passive:false});
 }
 for(const pane of panes){
  const [box,picture]=pane;
  picture.draggable=false;box.tabIndex=0;
  box.title='滾輪縮放 · 拖曳移動 · 按兩下切換原尺寸與適合畫面';
  picture.addEventListener('load',()=>refresh());observer.observe(box);listen(box,pane);
  box.addEventListener('wheel',e=>{
   if(e.ctrlKey||e.metaKey||!e.deltaY||picture.hidden||select.disabled)return;
   boxes.clear();const g=geometry(pane);if(!g)return;
   e.preventDefault();
   const delta=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?g.h:1);
   const ratio=g.ratio*Math.exp(-Math.max(-160,Math.min(160,delta))*.002);
   zoomAt(pane,Math.max(Math.min(g.fit/4,0.1),Math.min(g.most,ratio)),{x:e.clientX,y:e.clientY});
  },{passive:false});
  box.addEventListener('keydown',e=>{
   const v={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
   const g=geometry(pane);if(!v||!g||e.target!==box)return;
   halt();x+=v[0]*24/g.dw;y+=v[1]*24/g.dh;refresh(pane);e.preventDefault();
  });
  box.addEventListener('dblclick',e=>{
   if(picture.hidden||e.target.closest('button')||e.timeStamp-touched<700)return; // A finger was heard above.
   toggle(pane,{x:e.clientX,y:e.clientY},false);e.preventDefault();
  });
 }
 return {reset,refresh,take,move,lift,join:node=>listen(node,panes[0],true),both:()=>fingers.size>1};
}
// Where a whole picture lies in the window, with what its frame cuts off.
function lies(img){
 const r=img.getBoundingClientRect(),style=getComputedStyle(img),k=(style.objectFit==='cover'?Math.max:Math.min)(r.width/img.naturalWidth,r.height/img.naturalHeight);
 const w=style.objectFit==='fill'?r.width:img.naturalWidth*k,h=style.objectFit==='fill'?r.height:img.naturalHeight*k,[px,py]=style.objectPosition.split(' ').map(v=>/%$/.test(v)?parseFloat(v)/100:.5);
 return {x:r.left+(r.width-w)*px+w/2,y:r.top+(r.height-h)*py+h/2,w,h};
}
// What one finger does on a picture that is not enlarged: a wipe turns to the next one, and a touch opens it. A second finger enlarges, so it ends both.
// near: the picture on that side, or null. It comes in beside the one that goes. Where there is none, the picture gives way a little and comes back.
const calm=matchMedia('(prefers-reduced-motion:reduce)'),smallOf=j=>!j.result.alpha&&j.result.thumb_url&&j.id?j.result.thumb_url+'?w=640':j.result.url;
// ground: where a finger may start, when that is more than the picture itself.
function wireWipe(box,free,turn,{image=null,down=false,touch=null,near=null,ground=box}={}){
 const GAP=20,warm=[];
 let from=null,side=0,next=null,cover=null,land=null; // cover: the picture that came in lies on its place until the place shows it itself. land: ends the way of the last wipe at once.
 const here=()=>cover??image,moved=e=>[e.clientX-from.x,e.clientY-from.y];
 const layer=j=>{const x=document.createElement('img');x.dataset.of=j.result.url;x.className='slide';x.alt='';x.draggable=false;if(j.result.size)showClear(x,j.result);x.src=smallOf(j);box.append(x);return x;};
 const ready=()=>{if(near)for(const by of [1,-1]){const j=near(by);if(j){const x=new Image();x.src=smallOf(j);warm.push(x);}}warm.splice(0,warm.length-4);};
 function uncover(){if(cover&&!image.hidden&&!from&&!land){cover.remove();cover=null;}}
 if(image){new MutationObserver(()=>{if(!image.hidden)void image.decode().catch(()=>{}).then(uncover);}).observe(image,{attributes:true,attributeFilter:['hidden']});image.addEventListener('error',()=>{cover?.remove();cover=null;});}
 const glide=(node,to,ms)=>node.animate([{translate:getComputedStyle(node).translate},{translate:to}],{duration:calm.matches?0:ms,easing:'cubic-bezier(.2,.75,.25,1)',fill:'forwards'});
 function back(){
  const away=next,at=here();next=null;side=0;if(!at)return;
  if(at.style.translate){const w=box.clientWidth+GAP,x=parseFloat(at.style.translate)||0,ways=[glide(at,'0px',160)];if(away)ways.push(glide(away,(x<0?w:-w)+'px',160));at.style.translate='';Promise.all(ways.map(a=>a.finished)).catch(()=>{}).then(()=>{ways[0].cancel();away?.remove();uncover();});}
  else{away?.remove();uncover();}
 }
 function slide(at){
  const by=side,goes=here(),comes=next,w=box.clientWidth+GAP,ways=[glide(goes,-by*w+'px',200),glide(comes,'0px',200)];next=null;side=0;
  let done=false;
  land=()=>{
   if(done)return;done=true;land=null;for(const a of ways)a.cancel();
   goes.style.translate='';comes.style.translate='';if(goes!==image)goes.remove();cover=comes;turn(...at);ready();uncover();
  };
  Promise.all(ways.map(a=>a.finished)).then(()=>land?.(),()=>{});
 }
 ground.addEventListener('pointerdown',e=>{
  land?.();if(from){from=null;back();}
  if(!e.isPrimary||e.pointerType==='mouse'||!free(e))return;
  from={x:e.clientX,y:e.clientY,t:e.timeStamp};ready();
 });
 ground.addEventListener('pointermove',e=>{
  if(!from||!image||!e.isPrimary)return;
  const [x,y]=moved(e);
  if(Math.abs(x)<Math.abs(y)){next?.remove();next=null;side=0;here().style.translate=down?'0 '+Math.max(0,y)+'px':'';return;}
  const by=x<0?1:-1;if(by!==side){next?.remove();side=by;const j=near?.(by);next=j?layer(j):null;}
  const to=next||!near?x:x*.25;here().style.translate=to+'px';if(next)next.style.translate=by*(box.clientWidth+GAP)+to+'px';
 });
 ground.addEventListener('pointerup',e=>{
  const at=from&&e.isPrimary&&free(e)?moved(e):null,quick=from&&e.timeStamp-from.t<260;from=null;if(!at)return back();
  const [x,y]=at.map(Math.abs),far=Math.max(x,y)>=48||quick&&x>=24&&x>y*1.5;
  if(far&&next&&x>=y)return slide(at);
  back();if(far)turn(...at);
 });
 ground.addEventListener('pointercancel',()=>{from=null;back();});
 if(ground!==box)ground.addEventListener('touchmove',e=>{if(from&&side&&e.cancelable)e.preventDefault();},{passive:false}); // Else the browser takes the wipe for a push of the page, and swallows the next touch.
 if(touch)box.addEventListener('click',e=>{if(e.pointerType==='touch'&&free(e))touch();});
 return src=>{if(cover&&cover.dataset.of!==src){cover.remove();cover=null;}}; // for whoever puts another picture there
}
