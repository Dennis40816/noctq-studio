'use strict';
/* What happens after a picture: it is looked at, and drawn once more when something is missing or it came out broken.
   A change that changed nothing is drawn again in one way after the other, see noctq_ladder.py. The line says which try and which way.
   The line below the picture says the worst of it, with one button. Read before board.js, whose names it uses only when it is called. */
const noctqRepair=(()=>{
 const by=id=>document.getElementById(id),watched=new Set(); // watched: pictures that are drawn without being asked for, until it is known whether they are better
 let times='1',mends=true,known; // known: every picture that the page has heard of
 try{times=localStorage.getItem('noctq.redrawTimes')??times;mends=localStorage.getItem('noctq.mend')!=='0';}catch{}
 const keep=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
 // What is sent along with a picture. The server does the rest, also while the page is closed.
 const wish=()=>times==='all'?'all':times==='2'?2:true,ask=body=>mends?{...body,mend:true}:body;
 const rootOf=j=>j?.options?.round===undefined?j?.id:j.options.redraw_of;
 const going=x=>['waiting','queued','running'].includes(x.status),codeOf=j=>j?.result?.checks?.items?.find(i=>i.code in BROKEN)?.code;
 const BROKEN={unchanged:'看不出有改動',black:'畫面幾乎全黑',flat:'畫面只有一片單色',noise:'畫面像雜訊'};
 // The newest picture that was made from this one, step by step.
 function latest(j){
  let at=j;for(const seen=new Set();!seen.has(at.id);){seen.add(at.id);const next=data.jobs.find(x=>x.options?.previous===at.id&&x.result&&!x.missing&&!x.archived_at&&!x.result.behind);if(next)at=next;}
  return at;
 }
 // The picture goes on the screen when it is known to be better. Until then the first one stays there.
 function sync(){
  if(data.redrawing)watched.add(data.redrawing);
  // Another try waits in the line and is not data.redrawing. A quick one can be over before the page ever saw it going.
  const fresh=x=>known&&!known.has(x.id)&&known.has(x.options.redraw_of);
  for(const x of data.jobs)if(x.options?.ladder&&(going(x)||fresh(x)))watched.add(x.id);
  if(data.jobs.length)known=new Set([...(known??[]),...data.jobs.map(x=>x.id)]);
  for(const id of [...watched]){
   const j=data.jobs.find(x=>x.id===id);if(id===data.redrawing)continue;
   if(!j||j.status==='failed'){watched.delete(id);continue;}
   if(!j.result)continue;
   if(!j.result.behind){
    watched.delete(id);const on=data.jobs.find(x=>x.id===studio?.current());if(on&&on!==j&&rootOf(on)===rootOf(j))studio.advance(on.id,j);
    island?.again(j,j.options.missed??[]);
   }else if(![data.looking?.now,...(data.looking?.waiting??[])].includes(id))watched.delete(id); // Not better, or nobody looked.
  }
 }
 // {says, word, act}: what is done or can be done about this picture, or null.
 function offer(j){
  if(!j?.result||j.archived_at)return null;
  const now=data.jobs.find(x=>x.id===data.redrawing);
  if(now&&rootOf(now)===rootOf(j))return {says:'正在再畫一張'+(now.options.round>1?'，第 '+now.options.round+' 次':''),word:'不用了',act:()=>void enough(now)};
  const next=data.jobs.find(x=>x.options?.ladder&&x.options.redraw_of===rootOf(j)&&going(x));
  if(next){const o=next.options;const waits=next.status==='waiting',how=o.round?(waits?'排隊換做法':'正在換做法再畫')+'（第 '+o.round+' 次：'+o.ladder.name+'）':(waits?'排隊':'正在')+'換一個種子再畫';
   return {says:(BROKEN[o.broken]??'畫壞了')+'，'+how,word:'不用了',act:()=>void enough(next)};}
  const other=otherOf(j),code=codeOf(j);
  if(needsLook(j)){
   if(fixing(j))return {says:'正在重畫這張',word:''};
   if(code&&j.result.spent)return {says:'試了 '+j.result.spent+' 種做法，'+(code==='unchanged'?'都看不出有改動':'都沒有畫好'),word:'重畫修正',act:()=>fix(j)};
   if(code&&other?.options?.ladder&&!codeOf(other))return {says:'',word:'看改好的那張',act:()=>studio.show(other)};
   return {says:'',word:'重畫修正',act:()=>fix(j)};
  }
  if(other?.result.behind&&codeOf(other)!=='unchanged')return {says:'',word:'看第二張',act:()=>studio.show(other)};
  return j.options?.write_note&&!j.missing?{says:'',word:'再寫一次',act:()=>void drawAgain(j,'/api/again')}:null; // It was drawn from the sentence alone, because nothing was written.
 }
 // Wherever 請確認 stands, one press draws that picture anew: with weight on what is missing, or with another seed.
 const fixing=j=>data.jobs.some(x=>x.options?.redraw_of===j.id&&['waiting','queued','running'].includes(x.status));
 const canFix=j=>needsLook(j)&&!!j.result&&!j.missing&&!j.archived_at;
 function fix(j){
  const points=missedPoints(j),now=latest(j);
  if(points.length&&now!==j)mend(now,points);else void drawAgain(j);
 }
 // The picture was changed since. A new drawing of the old one would lose those changes, so the newest one is changed.
 function mend(j,points){studio.change(j);if(!prompt.value.trim()){prompt.value='補上'+points.join('、');prompt.dispatchEvent(new Event('input',{bubbles:true}));}}
 // The one that is drawn is stopped. One that still waits leaves the line.
 async function enough(job){
  try{
   const waits=job.status==='waiting',r=await fetch(waits?'/api/unqueue':'/api/stop',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(waits?{ids:[job.id]}:{key:job.id})});
   if(!r.ok)throw Error((await r.json()).error||'沒有確認。');
  }catch(e){toastError('沒有停止。'+reason(e,'請再試一次。'));}
  finally{listingTag=null;listingBody=null;void poll();}
 }
 // One line: the worst comes first, the rest is one press away in the panel about the picture.
 function draw(j){
  const now=offer(j),line=by('said'),button=by('canvasRedraw'),says=by('repairSays');
  button.hidden=!now?.word;if(now){if(button.textContent!==now.word)button.textContent=now.word;button.onclick=now.act;if(says.textContent!==now.says)says.textContent=now.says;}
  says.hidden=!now?.says;if(now)line.hidden=false;
  const broken=['black','flat','noise','unchanged'],first=j?.result?.checks?.items?.[0]?.code,shown=e=>!e.hidden;
  const parts=[...(broken.includes(first)?[by('canvasChecks')]:[]),...by('saidPoints').querySelectorAll('[data-verdict=no]'),by('canvasChecks'),by('weakEdit'),by('unwritten'),...by('saidPoints').querySelectorAll('[data-verdict=unsure]')].filter((e,i,all)=>shown(e)&&all.indexOf(e)===i);
  const lead=parts.filter((e,i)=>!i||e.dataset.verdict==='no'&&parts[0].dataset.verdict==='no'||e===by('weakEdit')&&parts[0]===by('canvasChecks'));
  for(const e of parts)e.classList.toggle('later',!!now?.says||!lead.includes(e));
  const left=now?.says?0:parts.length-lead.length,more=by('saidMore');more.hidden=!left;if(more.textContent!=='還有 '+left+' 項')more.textContent='還有 '+left+' 項';
 }
 // 再畫一張: what is missing gets more weight. The way without it stands under 更多.
 const weighs=j=>missedPoints(j).length>0&&!otherOf(j)&&latest(j)===j;
 function wire(){
  const often=by('redrawTimes'),mending=by('mendCheck'),state=()=>{often.disabled=redrawCheck.disabled||!redrawCheck.checked;};
  often.value=times;if(!often.value)often.value=times='1';mending.checked=mends;state();
  often.onchange=()=>{times=often.value;keep('noctq.redrawTimes',times);};mending.onchange=()=>{mends=mending.checked;keep('noctq.mend',mends?'1':'0');};
  for(const box of [redrawCheck,followCheck])box.addEventListener('change',state);

 }
 return Object.freeze({wish,ask,sync,draw,weighs,canFix,fixing,fix,wire,rootOf});
})();
