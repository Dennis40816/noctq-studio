'use strict';
/* The error of a training over the whole page. It goes on while it is open, and two fingers, a wheel or the keys come closer.
   Only the steps are enlarged. The scale of the error always fits what is in sight, so a small change can be seen as well. */
// BEGIN PURE
// Round numbers for the edge of a chart, at most as many as there is room for.
function chartTicks(from,to,most,least=0){
 const raw=Math.max((to-from)/Math.max(1,most),least,1e-9),ten=10**Math.floor(Math.log10(raw)+1e-9),step=[1,2,5,10].map(n=>n*ten).find(n=>n>=raw*.999),at=[];
 for(let n=Math.ceil(from/step-1e-6);n*step<=to+step*1e-6;n++)at.push(+(n*step).toPrecision(12));
 return {step,at,digits:Math.max(0,Math.ceil(-Math.log10(step)-1e-9))};
}
// A part of the steps, moved until it lies inside all of them.
function chartKept([from,to],[first,last]){const span=Math.min(to-from,last-first),a=Math.max(first,Math.min(last-span,from));return [a,a+span];}
// by: how many times closer. The step at stays where it is. least: so many steps are always in sight.
function chartZoomed(view,all,at,by,least){
 const span=Math.min(all[1]-all[0],Math.max(least,(view[1]-view[0])/by)),share=(at-view[0])/(view[1]-view[0]);
 return chartKept([at-share*span,at+(1-share)*span],all);
}
// New steps came. Whoever looks at the newest ones goes on with them, whoever looks at older ones stays there.
function chartOnward(view,was,all){return view&&view[1]>=was[1]-(was[1]-was[0])*.002?chartKept([view[0]+all[1]-was[1],all[1]],all):view;}
// END PURE
const noctqCurve=(()=>{
 const dialog=el('curveDialog'),box=el('curveView'),plot=el('curvePlot'),marks=el('curveMarks'),EVERY=3000;
 let run=null,saved=[],view=null,looked=null,timer=0,turn=0,due=0,silent=false,spots=new Map(),pinch=null,pressed=null;
 const points=()=>run?.curve??[],all=()=>[points()[0][0],points().at(-1)[0]],seen=()=>view??all();
 const least=()=>{const [a,b]=all();return Math.min(b-a,(b-a)/Math.max(1,points().length-1)*4);}; // Four steps of the list.
 const edge=()=>({left:56,right:16,top:16,bottom:32}),room=()=>{const e=edge();return {...e,w:Math.max(1,box.clientWidth-e.left-e.right),h:Math.max(1,box.clientHeight-e.top-e.bottom)};};
 const stepAt=x=>{const r=room(),[a,b]=seen();return a+(x-box.getBoundingClientRect().left-r.left)/r.w*(b-a);};
 const larger=()=>{const [a,b]=all(),[c,d]=seen();return (b-a)/(d-c);};
 function see(next){const [a,b]=all();view=next&&next[1]-next[0]<(b-a)*.999?next:null;later();}
 const closer=(by,at=(seen()[0]+seen()[1])/2)=>{if(points().length>1)see(chartZoomed(seen(),all(),at,by,least()));};
 const later=()=>{due||=requestAnimationFrame(()=>{due=0;if(dialog.open)draw();});};
 function draw(){
  const list=points(),r=room();if(list.length<2)return;
  const [from,to]=seen(),first=Math.max(0,list.findIndex(p=>p[0]>=from)-1),end=list.findIndex(p=>p[0]>to),part=list.slice(first,end<0?undefined:end+1),inside=part.filter(p=>p[0]>=from&&p[0]<=to),values=(inside.length>1?inside:part).map(p=>p[1]);
  const least=Math.min(...values),most=Math.max(...values),spare=(most-least)*.08||.01,low=least-spare,high=most+spare;
  const x=s=>r.left+(s-from)/(to-from)*r.w,y=v=>r.top+(high-v)/(high-low)*r.h,n=v=>v.toFixed(1),across=chartTicks(low,high,r.h/56),along=chartTicks(from,to,r.w/72,1);
  const path='M'+part.map(p=>n(x(p[0]))+' '+n(y(p[1]))).join('L'),bottom=r.top+r.h;
  plot.setAttribute('viewBox','0 0 '+box.clientWidth+' '+box.clientHeight);for(const [key,value] of Object.entries({x:r.left,y:0,width:r.w,height:bottom}))el('curveRoom').setAttribute(key,value);
  // Numbers only, nothing that somebody wrote.
  marks.innerHTML=across.at.map(v=>'<path class="grid" d="M'+r.left+' '+n(y(v))+'h'+r.w+'"/><text x="'+(r.left-8)+'" y="'+n(y(v)+4)+'" text-anchor="end">'+v.toFixed(Math.max(2,across.digits))+'</text>').join('')
   +along.at.map(s=>'<text x="'+n(x(s))+'" y="'+(bottom+20)+'" text-anchor="'+(x(s)>r.left+r.w-16?'end':x(s)<r.left+16?'start':'middle')+'">'+s+'</text>').join('')+saved.filter(s=>s>=from&&s<=to).map(s=>'<path class="saved" d="M'+n(x(s))+' '+bottom+'v-12"/>').join('');
  el('curveLine').setAttribute('d',path);el('curveUnder').setAttribute('d',path+'V'+bottom+'H'+n(x(part[0][0]))+'Z');
  const newest=list.at(-1),dot=el('curveDot');dot.hidden=newest[0]>to;dot.style.left=x(newest[0])+'px';dot.style.top=y(newest[1])+'px';dot.classList.toggle('goes',going());
  const at=looked===null?null:list[nearestPoint(list,looked)],spot=el('curveSpot');spot.hidden=!at||at[0]<from||at[0]>to;
  if(at){spot.style.left=x(at[0])+'px';spot.style.top=r.top+'px';spot.style.height=r.h+'px';spot.style.setProperty('--at',y(at[1])-r.top+'px');}
  say(at??newest,!!at);
 }
 const going=()=>!!run&&run.going!==false&&run.phase==='train'&&run.done<run.total;
 function say(at,chosen){
  const more=larger(),fixed=v=>v.toFixed(4),put=(id,text)=>{if(el(id).textContent!==text)el(id).textContent=text;};
  put('curveNow',(chosen?'':'最新 · ')+'第 '+at[0]+' 步 · 誤差 '+fixed(at[1]));
  const left=run.left!=null?Math.max(0,run.left+(run.after??0)):NaN;
  put('curveState',silent?'工作台沒有回應，正在重試':going()?'第 '+run.done+' / '+run.total+' 步'+(Number.isFinite(left)?' · 還要約 '+longLeft(left):''):run.failed?'訓練中斷了':run.phase==='try'&&run.going!==false?'訓練完成，正在試畫':'訓練已經結束');
  put('curveSize',more>1.001?(more<10?more.toFixed(1):Math.round(more))+' 倍':'整條');el('curveSize').disabled=!view;el('curveLess').disabled=!view;el('curveMore').disabled=seen()[1]-seen()[0]<=least()*1.001;
  for(const [key,value] of Object.entries({min:all()[0],max:all()[1],now:at[0],text:'第 '+at[0]+' 步，誤差 '+fixed(at[1])}))if(box.getAttribute('aria-value'+key)!==String(value))box.setAttribute('aria-value'+key,value);
 }
 // An answer without a curve is the end of the run, or another one that has not begun: what is drawn stays.
 function take(next){
  if(!(next?.curve?.length>1)){if(next&&run)run={...run,going:next.going,failed:next.failed,phase:next.began===run.began?next.phase:run.phase};return later();}
  if(run&&next.began===run.began)view=chartOnward(view,all(),[next.curve[0][0],next.curve.at(-1)[0]]);else{view=looked=null;if(run)saved=[];}
  run=next;later();
 }
 async function look(){
  clearTimeout(timer);const mine=++turn;
  try{const r=await fetch('/api/training-progress',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw 0;const next=await r.json();if(mine!==turn)return;silent=false;take(next);}catch{if(mine!==turn)return;silent=true;later();}
  if(dialog.open)timer=setTimeout(look,EVERY);
 }
 // steps: where a result was kept. live: it may still go on, so the page asks for more.
 function open(from,steps=[],live=true){
  if(!(from?.curve?.length>1)||dialog.open)return;
  run=from;saved=steps;view=looked=null;silent=false;dialog.showModal();draw();if(live)void look();
 }
 dialog.addEventListener('close',()=>{clearTimeout(timer);turn++;spots.clear();pinch=pressed=null;});
 const read=x=>{if(points().length>1){looked=points()[nearestPoint(points(),stepAt(x))][0];later();}};
 const middle=()=>{const [a,b]=[...spots.values()];return {x:(a.x+b.x)/2,far:Math.max(24,Math.hypot(a.x-b.x,a.y-b.y))};};
 box.addEventListener('pointerdown',e=>{
  if(e.button||points().length<2)return;box.setPointerCapture(e.pointerId);spots.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(spots.size===2){const m=middle();pinch={far:m.far,at:stepAt(m.x),view:seen()};pressed=null;}
  else if(spots.size===1)pressed={x:e.clientX,y:e.clientY,view:seen(),moved:false};
 });
 box.addEventListener('pointermove',e=>{
  if(!spots.has(e.pointerId)){if(e.pointerType==='mouse')read(e.clientX);return;}
  spots.set(e.pointerId,{x:e.clientX,y:e.clientY});const r=room();
  if(pinch&&spots.size===2){ // The step between the fingers stays between them.
   const m=middle(),[a,b]=pinch.view,span=Math.min(all()[1]-all()[0],Math.max(least(),(b-a)*pinch.far/m.far)),share=(m.x-box.getBoundingClientRect().left-r.left)/r.w;
   see(chartKept([pinch.at-share*span,pinch.at+(1-share)*span],all()));return;
  }
  if(!pressed)return;pressed.moved||=Math.hypot(e.clientX-pressed.x,e.clientY-pressed.y)>8;if(!pressed.moved)return;
  if(view){const [a,b]=pressed.view,by=(e.clientX-pressed.x)/r.w*(b-a);see(chartKept([a-by,b-by],all()));}else read(e.clientX); // All of it is there: the finger reads.
 });
 let tapped=null;
 const lift=e=>{
  if(!spots.delete(e.pointerId))return;if(pinch){if(!spots.size)pinch=null;pressed=null;return;}
  const was=pressed;pressed=null;if(!was||was.moved||e.type!=='pointerup')return;
  if(tapped&&e.timeStamp-tapped.at<320&&Math.abs(e.clientX-tapped.x)<24){tapped=null;if(view)see(null);else closer(4,stepAt(e.clientX));return;}
  tapped={at:e.timeStamp,x:e.clientX};read(e.clientX);
 };
 box.addEventListener('pointerup',lift);box.addEventListener('pointercancel',lift);
 box.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'&&!spots.size){looked=null;later();}});
 box.addEventListener('wheel',e=>{e.preventDefault();if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){const [a,b]=seen(),by=(e.deltaX||e.deltaY)/room().w*(b-a);see(chartKept([a+by,b+by],all()));}else closer(Math.exp(-Math.max(-120,Math.min(120,e.deltaY))*.003),stepAt(e.clientX));},{passive:false});
 box.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||points().length<2)return;const list=points(),by={ArrowLeft:-1,ArrowRight:1,Home:-Infinity,End:Infinity}[e.key];
  if(by){looked=list[Math.min(list.length-1,Math.max(0,(looked===null?list.length-1:nearestPoint(list,looked))+by))][0];const [a,b]=seen();if(view&&(looked<a||looked>b))see(chartKept([looked-(b-a)/2,looked+(b-a)/2],all()));}
  else if(['+','='].includes(e.key))closer(1.6,looked??undefined);else if(['-','_'].includes(e.key))closer(1/1.6,looked??undefined);else if(e.key==='0')see(null);else return;
  e.preventDefault();later();
 });
 el('curveMore').onclick=()=>closer(1.6,looked!==null&&looked>=seen()[0]&&looked<=seen()[1]?looked:undefined);el('curveLess').onclick=()=>closer(1/1.6);el('curveSize').onclick=()=>see(null);
 new ResizeObserver(later).observe(box);
 return {open};
})();
