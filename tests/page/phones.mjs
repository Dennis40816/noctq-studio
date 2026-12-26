// What lies on top of something else, as a list of sentences for the page to answer. Words must be free of other words and of whatever would hide them,
// and no two controls may share a place. A sheet or a panel may lie over the page, for the person has opened it. The island and the way home lie on the pictures.
export const PHONES = [[390, 844], [360, 640], [844, 390], [740, 330]]; // upright and turned

export const OVERLAPS = `(()=>{
  const LAYER='.composer,#desktop:not(.wall)>#stage>#canvasToolbar,.drawer,.side,.history,.sheet,#previewMoreList,#styleAnswer,#toast,#tipBubble,#fan,.topbar,#newPicture,#homeWays,#islePill,#isleSheet,#isleShade,#setShade,#notice,#trainCutRow,#trainSlide,#trainVersions,#artOwnRow,.side-head,.bulk',
    MEANT='.tile-drop,.ref-remove,.tip,.select-hit,.select-job,.job-family,.tile-count,.four-more,.fan-number,.batch-star,.exhibit-large,.batch-deeds,.batch-open,.train-card .icon,#reelAll,#reelTop,#bigDrop,#bigCount,#talkDown,#runtimeOpen,.i-hit,#infoCopy,#liveRing'; // small, and in a corner of a picture or at the end of a list
  const out=new Set(),w=innerWidth,h=innerHeight,open=[...document.querySelectorAll('dialog[open]')],root=document.elementFromPoint(w/2,h/2)?.closest('dialog[open]')??open.at(-1)??document.body;
  const name=e=>{const q=e.closest('[id]');return e.tagName.toLowerCase()+(q&&q!==e?' in #'+q.id:e.id?'#'+e.id:'')+' "'+(e.getAttribute('aria-label')||e.textContent).trim().slice(0,14)+'"';},layer=e=>e.closest(LAYER),meant=e=>!!e.closest(MEANT);
  const unseen=e=>{for(let q=e;q&&q!==document.body;q=q.parentElement){const s=getComputedStyle(q);if(s.clipPath==='inset(50%)'||s.pointerEvents==='none')return true;}return !e.checkVisibility({visibilityProperty:true,opacityProperty:true});};
  const clip=(e,r)=>{let b={l:Math.max(0,r.left),t:Math.max(0,r.top),r:Math.min(w,r.right),b:Math.min(h,r.bottom)};
    for(let q=e;q&&q!==document.documentElement;q=q.parentElement){const s=getComputedStyle(q);if(s.overflowX!=='visible'||s.overflowY!=='visible'){const c=q.getBoundingClientRect();b={l:Math.max(b.l,c.left),t:Math.max(b.t,c.top),r:Math.min(b.r,c.right),b:Math.min(b.b,c.bottom)};}if(s.position==='fixed')break;}
    return b.r-b.l>3&&b.b-b.t>3?b:null;};
  const both=(a,c)=>[Math.min(a.r,c.r)-Math.max(a.l,c.l),Math.min(a.b,c.b)-Math.max(a.t,c.t)],apart=(a,c)=>a===c||a.contains(c)||c.contains(a)||layer(a)!==layer(c);
  const words=[],walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  for(let n;n=walk.nextNode();){
    const e=n.parentElement;if(!n.data.trim()||!e||e.closest('option,script,style,svg,noscript')||unseen(e))continue;
    const range=document.createRange();range.selectNodeContents(n);for(const r of range.getClientRects()){const b=clip(e,r);if(b)words.push({e,b});}
  }
  for(const {e,b} of words)for(const x of [b.l+2,(b.l+b.r)/2,b.r-2]){
    const hit=document.elementFromPoint(x,(b.t+b.b)/2);
    if(!hit||apart(e,hit)||meant(hit)||meant(e)||e.closest('label')?.contains(hit))continue;
    out.add(name(e)+' is covered by '+name(hit));
  }
  for(let i=0;i<words.length;i++)for(let j=i+1;j<words.length;j++){
    const a=words[i],c=words[j];if(apart(a.e,c.e)||meant(a.e)||meant(c.e))continue;
    const [x,y]=both(a.b,c.b);if(x>3&&y>4)out.add(name(a.e)+' runs into '+name(c.e));
  }
  const controls=[...root.querySelectorAll('button,a[href],summary,select,input:not([type=file],[type=hidden]),textarea')].filter(e=>!unseen(e)&&!meant(e)).map(e=>({e,b:clip(e,e.getBoundingClientRect())})).filter(c=>c.b);
  for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++){
    const a=controls[i],c=controls[j];if(apart(a.e,c.e))continue;
    const [x,y]=both(a.b,c.b);if(x>5&&y>5)out.add(name(a.e)+' shares its place with '+name(c.e));
  }
  return [...out];})()`;

// What a finger can hardly hit. It counts how far a control answers around its middle, so a small sign with room around it is fine.
export const SMALL = `(()=>{
  const MEANT='.tile,.tile-drop,.four-more.tight,#pick1,#pick2,.select-hit,.select-job,.batch-star,#infoCopy,#liveRing,#saidWords,p a,li a,.hint a,#baseNote a,#modelList a', // in a corner of a picture, or in the middle of a sentence
    open=[...document.querySelectorAll('dialog[open]')],w=innerWidth,h=innerHeight,root=document.elementFromPoint(w/2,h/2)?.closest('dialog[open]')??open.at(-1)??document.body,over=document.querySelector('#history:not([hidden]),#canvasToolbar .pop[open]>.sheet')?.getBoundingClientRect(),out=[];
  for(const e of root.querySelectorAll('button,a[href],summary,select,input:not([type=file],[type=hidden])')){
    if(e.disabled||e.closest(MEANT)||!e.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue;
    const own=e.closest('label')??e,r=own.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,mine=(a,b)=>{const hit=a>=0&&b>=0&&a<w&&b<h&&document.elementFromPoint(a,b);return !!hit&&own.contains(hit);};
    if(r.width<2||getComputedStyle(own).clipPath==='inset(50%)'||!mine(x,y)||over&&!e.closest('#history,.sheet')&&r.bottom>over.top&&r.top<over.bottom&&r.right>over.left&&r.left<over.right)continue; // Half under the open library or an open menu it is no target: a press beside them only closes them.
    const reach=()=>{const r=own.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,far=(dx,dy)=>{let n=0;while(n<24&&mine(x+dx*(n+1),y+dy*(n+1)))n++;return n;};return [far(-1,0)+far(1,0)+1,far(0,-1)+far(0,1)+1];};
    let [wide,high]=reach();
    if(high<36||wide<28){ // A button that stays in place can lie over a part of a scrolled list. Its reader scrolls on, so it is measured in the middle.
      const boxes=[];for(let q=own.parentElement;q;q=q.parentElement)if(q.scrollHeight>q.clientHeight+1&&/auto|scroll/.test(getComputedStyle(q).overflowY))boxes.push([q,q.scrollTop]);
      if(boxes.length){own.scrollIntoView({block:'center',behavior:'instant'});[wide,high]=reach();for(const [q,top] of boxes)q.scrollTo({top,behavior:'instant'});}
    }
    let cut=false;for(let q=own.parentElement;q&&q!==document.body;q=q.parentElement){const s=getComputedStyle(q),c=q.getBoundingClientRect();if(s.overflowY!=='visible'&&(r.top-4<c.top||r.bottom+4>c.bottom)||s.overflowX!=='visible'&&(r.left<c.left||r.right>c.right))cut=true;}
    if(!cut&&(high<36||wide<28))out.push((e.id?'#'+e.id:e.className||e.tagName.toLowerCase())+' "'+(e.getAttribute('aria-label')||e.textContent).trim().slice(0,12)+'" answers on '+wide+' x '+high);
  }
  return out;})()`;
