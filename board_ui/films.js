'use strict';
/* The videos as the main page sees them: which one is being made, how far it is, and that it is ready. They are made on /video, see video.js and app/noctq_video.py.
   The island tells of them, the queue window lists them, and both can stop them. Read before board.js, which asks it from its first answer on. Without a video model it asks for nothing. */
const noctqFilms=(()=>{
 const THERE=!!document.documentElement.dataset.video,OFTEN=1500,SELDOM=15000,BUSY=['drawing','writing','line'],PLAN=['writing','written','odd'];
 let videos=[],tag='',timer=0,looked=0,ended=null;const stopping=new Set();
 const busy=()=>BUSY.flatMap(state=>videos.filter(v=>v.state===state).sort((a,b)=>a.at-b.at)); // The one that is made first, then the line in its order.
 const part=v=>v.state==='drawing'&&v.steps&&!v.note?v.step/v.steps:0;
 const says=v=>stopping.has(v.id)?'正在停止':v.state==='writing'?'正在寫描述':v.state==='line'?'排隊中':v.note||(v.steps?'第 '+v.step+' / '+v.steps+' 步':'正在準備');
 // As long as the last one of that kind took. Without one nobody knows.
 const left=v=>{const took=v.state==='drawing'&&videos.find(o=>o.state==='done'&&o.took&&o.size===v.size&&o.seconds===v.seconds&&o.before.length===v.before.length)?.took;return took>v.now?took-v.now:null;};
 const cover=v=>v.picture?'/api/videos/'+v.id+'/first.png?w=640':'';

 async function look(){
  if(!THERE)return;clearTimeout(timer);looked=Date.now();const was=new Set(busy().map(v=>v.id));
  try{
   const r=await fetch('/api/videos',{cache:'no-store',headers:tag?{'If-None-Match':tag}:{},signal:AbortSignal.timeout(8000)});
   if(r.status!==304){
    if(!r.ok)throw Error();
    tag=r.headers.get('ETag')??'';videos=(await r.json()).videos;for(const id of stopping)if(!busy().some(v=>v.id===id))stopping.delete(id);
    const over=videos.find(v=>was.has(v.id)&&!BUSY.includes(v.state)&&v.state!=='stopped');if(over)ended={id:over.id,words:over.words,state:over.state,error:over.error,src:cover(over),at:Date.now()};
   }
  }catch{/* The next look may do better. */}
  clearTimeout(timer);if(!document.hidden)timer=setTimeout(()=>void look(),busy().length?OFTEN:SELDOM);
  queue.draw();island?.look();
 }
 async function stop(id){
  stopping.add(id);queue.draw();island?.look();
  try{const r=await fetch('/api/videos/'+id+'/stop',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:'{}'});if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'');}
  catch(e){stopping.delete(id);toastError('影片沒有停下來。'+reason(e,'請再試一次。'));}
  await look();
 }
 // The lease calls a video a picture, because both are made by ComfyUI. Here it gets its own name.
 const drawing=()=>videos.some(v=>v.state==='drawing');
 function named(lease){
  if(!THERE||!lease?.mine||lease.state!=='busy'||lease.task!=='image')return lease;
  if(!drawing()&&!data.active&&Date.now()-looked>3000)void look(); // Something is made that is no picture.
  return drawing()?{...lease,task:'film',label:TASK_NAMES.film}:lease;
 }
 const waits=stage=>drawing()&&/^等待顯卡：/.test(stage??'')?stage.replace('（'+TASK_NAMES.image+'，','（'+TASK_NAMES.film+'，'):stage;
 const open=id=>{const v=videos.find(v=>v.id===id);ended=null;location.assign('/video'+(v?'#'+(PLAN.includes(v.state)?'plan':'watch')+'='+id:''));};

 document.addEventListener('DOMContentLoaded',()=>{
  if(!THERE)return;
  queue.join(()=>busy().map(v=>({id:'f'+v.id,doing:v.state!=='line',src:cover(v),title:v.words,sub:'做影片，'+says(v),word:stopping.has(v.id)?'':v.state==='line'?'取消':'停止',act:()=>stop(v.id)})));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void look();});addEventListener('pageshow',e=>{if(e.persisted)void look();});void look();
 },{once:true});
 return Object.freeze({
  look,stop,open,named,waits,seen(){ended=null;},
  // The one that the island tells of. waits: how many come after it.
  going(){const [v,...rest]=busy();return v?{id:v.id,words:v.words,state:v.state,says:says(v),share:part(v),left:left(v),gone:v.now,stopping:stopping.has(v.id),src:cover(v),waits:rest.length}:null;},
  ended:()=>ended&&{...ended,age:(Date.now()-ended.at)/1000},
 });
})();
