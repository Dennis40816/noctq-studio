'use strict';
/* What happens after a picture: it is looked at, and drawn once more when something is missing or it came out broken.
   The line below the picture says the worst of it, with one button. Read before board.js, whose names it uses only when it is called. */
const noctqRepair=(()=>{
 const by=id=>document.getElementById(id),watched=new Set(); // watched: pictures that are drawn without being asked for, until it is known whether they are better
 let times='1',mends=true;
 try{times=localStorage.getItem('noctq.redrawTimes')??times;mends=localStorage.getItem('noctq.mend')!=='0';}catch{}
 const keep=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
 // What is sent along with a picture. The server does the rest, also while the page is closed.
 const wish=()=>times==='all'?'all':times==='2'?2:true,ask=body=>mends?{...body,mend:true}:body;
 const rootOf=j=>j?.options?.round===undefined?j?.id:j.options.redraw_of;
 // The newest picture that was made from this one, step by step.
 function latest(j){
  let at=j;for(const seen=new Set();!seen.has(at.id);){seen.add(at.id);const next=data.jobs.find(x=>x.options?.previous===at.id&&x.result&&!x.missing&&!x.archived_at&&!x.result.behind);if(next)at=next;}
  return at;
 }
 // The picture goes on the screen when it is known to be better. Until then the first one stays there.
 function sync(){
  if(data.redrawing)watched.add(data.redrawing);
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
  const going=data.jobs.find(x=>x.id===data.redrawing);
  if(going&&rootOf(going)===rootOf(j))return {says:'正在再畫一張'+(going.options.round>1?'，第 '+going.options.round+' 次':''),word:'不用了',act:()=>void enough(going.id)};
  const other=otherOf(j);
  if(needsLook(j))return fixing(j)?{says:'正在重畫這張',word:''}:{says:'',word:'重畫修正',act:()=>fix(j)};
  if(other?.result.behind)return {says:'',word:'看第二張',act:()=>studio.show(other)};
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
 async function enough(key){
  try{
   const r=await fetch('/api/stop',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({key})});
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
