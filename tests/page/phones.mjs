// What lies on top of something else, as a list of sentences for the page to answer. Words must be free of other words and of whatever would hide them,
// and no two controls may share a place. A sheet or a panel may lie over the page, for the person has opened it.
export const PHONES = [[390, 844], [360, 640], [844, 390], [740, 330]]; // upright and turned

export const OVERLAPS = `(()=>{
  const LAYER='.side,.history,.sheet,#styleAnswer,#toast,#tipBubble,.topbar,#notice,#trainCutRow,#trainSlide,#trainVersions,#artOwnRow,.side-head,.bulk',
    MEANT='.tile-drop,.ref-remove,.tip,.select-hit,.select-job,.job-family,.batch-star,.batch-deeds,.batch-open,.train-card .icon,#talkDown,#runtimeOpen,#runtime button,#infoCopy,#liveRing'; // small, and in a corner of a picture or at the end of a list
  const out=new Set(),w=innerWidth,h=innerHeight,open=[...document.querySelectorAll('dialog[open]')],root=open.find(d=>d.contains(document.elementFromPoint(w/2,h/2)))??open.at(-1)??document.body;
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
