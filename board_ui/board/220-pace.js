let styleFillAvailable=false;
let lastBoardRead=0,hardware=null,cardSilent=false,metricsBusy=false,metricsNext=0,translatingStyle=false;
// Estimate only the operation measured. No countdown while the server is stale.
const etaKey=kind=>'noctq.vision-seconds.v1.'+kind+(otherHelper()?'.'+helper.value:'')+(helperThinks()?'.'+helperThinks():'');
let sampleRun=null,visionKind='',visionTypical=null;
// BEGIN PURE
function medianDuration(values){
 const list=values.filter(x=>Number.isFinite(x)&&x>0).sort((a,b)=>a-b);
 const m=Math.floor(list.length/2);
 return !list.length?null:list.length%2?list[m]:(list[m]+list[m-1])/2;
}
// What earlier jobs of one kind took, wait for the card left out: the whole job, one step, and what follows the last step.
// more: older jobs of the kind. Three kinds of pictures take different times, so each has a number of its own: right after its words were written (new),
// with other words that were ready (ready), and with the same words as the picture before (same). first: loading the writer and one text. next: one more text.
function jobPace(jobs,more=jobs){
 const rows=jobs.map(j=>({t:j.result?.timing,steps:j.result?.steps,seconds:j.result?.seconds})),number=x=>Number.isFinite(x)?x:0;
 const after=t=>number(t.decode)+number(t.save)+number(t.composite)+number(t.check);
 const all=more.map(j=>{const t=j.result?.timing;return {t,as:t?.write>0?'new':t?.words??'same',draw:t?.total>0?t.total-number(t.wait)-number(t.write):j.result?.seconds};});
 const drawn=as=>medianDuration(all.filter(r=>r.as===as).slice(0,5).map(r=>r.draw)),fresh=drawn('new'),ready=drawn('ready'),same=drawn('same');
 const wrote=all.filter(r=>r.as==='new').map(r=>r.t),first=number(medianDuration(wrote.slice(0,5).map(t=>t.write-number(t.more))));
 const draw={new:fresh??ready??same,ready:ready??fresh??same,same:same??ready??fresh};
 return {first,next:medianDuration(wrote.filter(t=>t.texts>1).slice(0,5).map(t=>t.more/(t.texts-1))),draw,total:draw.new&&draw.new+first,
  sample:medianDuration(rows.map(r=>number(r.t?.sample))),step:medianDuration(rows.map(r=>r.t?.sample>0&&r.steps>0?r.t.sample/r.steps:NaN)),
  tail:medianDuration(rows.map(r=>r.t?after(r.t):NaN))};
}
// So many pictures, each with words of its own. A large model writes several before it leaves the card, see WRITTEN_AT_ONCE and WRITTEN_WITHIN on the server.
// text: what one more text takes when nobody has measured it yet.
const nextText=(pace,text)=>pace.next??Math.min(pace.first,text);
const textsAtOnce=(large,next)=>large?Math.min(8,1+Math.ceil(45/Math.max(next,1))):1;
function ownSeconds(pace,pictures,large,text){
 const next=nextText(pace,text),loads=Math.ceil(pictures/textsAtOnce(large,next));
 return loads*(pace.draw.new+pace.first)+(pictures-loads)*(pace.draw.ready+next);
}
// What follows the picture of the moment. further: this one is still at its words, so a large model writes for the others too before it leaves. counted: its own time holds those texts already.
function restSeconds(pace,b,large,further,text,counted=false){
 if(!b.vary)return b.left*pace.draw.same;
 const next=nextText(pace,text),ready=b.left-b.texts,now=further?Math.min(b.texts,Math.max(0,textsAtOnce(large,next)-1-ready)):0;
 return (ready+now)*pace.draw.ready+(counted?0:now*next)+ownSeconds(pace,b.texts-now,large,text);
}
// One countdown for the whole job. A new estimate makes it faster or holds it still. It goes up only when it was far off.
function steadyLeft(held,id,target,now){
 if(!Number.isFinite(target))return held?.id===id?{...held,left:Math.max(0,(held.end-now)/1000)}:null;
 if(held?.id!==id||!Number.isFinite(held?.end))return {id,at:now,end:now+target*1000,left:target};
 const passed=Math.max(0,(now-held.at)/1000),left=(held.end-now)/1000,gap=target-left;
 const change=gap>Math.max(10,.6*Math.max(left,0))?gap:gap>0?Math.min(gap,passed):Math.max(gap,-passed);
 return {id,at:now,end:held.end+change*1000,left:Math.max(0,left+change)};
}
function roundLeft(seconds){
 const step=seconds>120?30:seconds>60?10:seconds>30?5:1;
 return Math.max(1,Math.ceil(seconds/step-.2)*step);
}
function formatDuration(seconds){
 const n=Math.max(1,Math.ceil(seconds));
 return n<60?n+' 秒':n>=3600?Math.floor(n/3600)+' 小時 '+Math.floor(n%3600/60)+' 分':Math.floor(n/60)+' 分 '+String(n%60).padStart(2,'0')+' 秒';
}
// The time that a long run still takes. Near its end every second counts, before that nobody wants to see them.
function longLeft(seconds){
 if(seconds<600)return formatDuration(roundLeft(seconds));
 const n=Math.round(seconds/60);return n<60?n+' 分鐘':Math.floor(n/60)+' 小時'+(n%60?' '+n%60+' 分':'');
}
// A curve in a box of 100 by 40. It grows to the right, up to the last step. at: where its points are. low, high: the ends of its scale.
function curveOf(points,total){
 const low=Math.min(...points.map(p=>p[1])),high=Math.max(...points.map(p=>p[1])),span=high-low||1,shift=high===low?.5:0;
 const at=points.map(([step,value])=>[step/total*100,4+32*(1-(value-low)/span-shift)].map(n=>+n.toFixed(2)));
 const line='M'+at.map(p=>p.join()).join('L');
 return {line,under:line+'V40H'+at[0][0]+'Z',at,low,high};
}
// The place in the list of the point that is closest to this step.
const nearestPoint=(points,step)=>points.reduce((best,p,n)=>Math.abs(p[0]-step)<Math.abs(points[best][0]-step)?n:best,0);
// What stands in the place of a trial picture that is not there: whether it will come by itself, and when.
function trialNote(run,next,{file,steps}){
 if(!run?.going||run.stopping||!['train','try'].includes(run.step))return next==='try'?'沒有畫成，按「試畫比較」補畫':'還沒畫';
 if(file&&run.phase!=='try'&&!(run.version&&file.includes('-v'+run.version+'-')))return '還沒畫'; // The result of an earlier training.
 if(run.trying===steps)return '正在畫這一份';
 return file&&run.phase==='train'&&(run.done>steps||run.trying===0)?'還沒畫，訓練完會自動補畫':'還沒畫，輪到就會自動畫';
}
// END PURE
function recentVision(kind){
 try{
  const rows=JSON.parse(localStorage.getItem(etaKey(kind))||'[]');
  if(Array.isArray(rows))return rows.filter(x=>Number.isFinite(x)&&x>=1&&x<=800).slice(-5);
 }catch{}
 return [];
}
function recordVision(seconds){
 if(!visionKind||!Number.isFinite(seconds)||seconds<1||seconds>800)return;
 try{localStorage.setItem(etaKey(visionKind),JSON.stringify([...recentVision(visionKind),Math.round(seconds)].slice(-5)));}catch{}
}
// expand: the longer text is still to be written. expanded: it is there. Both cost the same time, so a job keeps its kind.
const wrote=j=>!!(j.options?.expanded||j.options?.expand);
const kindOf=j=>JSON.stringify([!!j.options?.refine,!!j.options?.extend,j.options?.backdrop||'',!!j.reference_url,j.helpers?.length||0,j.options?.helper_size||'',!!j.options?.region_mask,!!j.options?.pose,j.options?.preset,j.options?.size||null,isOwn(j.options?.aspect)?'own':j.options?.aspect||'16:9',wrote(j),wrote(j)&&j.options.helper||'',wrote(j)&&j.options.think||'',wrote(j)&&j.options.detail||'',!!j.options?.turbo,!!j.options?.style_ref+!!j.options?.style_ref2]);
function pairSeconds(times,preset,base,helped){
 const points=times.pair[preset];
 return points&&base?.[0]>0?measuredPair(points,editSide(presets[preset],...base,helped)):null;
}
function measuredSeconds(){
 const times=turboNow()?MEASURED.turbo:MEASURED;
 if(usesText())return times[sentPictures().length?'like':'text'][preset.value];
 const points=times.edit[preset.value],own=baseSize();
 if(slots[1]){
  const known=pairSeconds(times,preset.value,own,'original');
  return known&&Math.round((regionFile?.pose?POSED:1)*known);
 }
 const grown=extendTo()&&extendSize(presets[preset.value],...own,extendTo());
 return points&&Math.round((regionFile?.pose?POSED:1)*measuredEdit(points,grown?Math.sqrt(grown[0]*grown[1]):editSide(presets[preset.value],...own)));
}
const showPace=()=>{const said=['畫質',presets[preset.value]?.note,taskSteps.pace()].filter(Boolean).join('。');if(preset.title!==said)preset.title=said;const s=taskSteps.expected(),lease=hardware?.lease;noctqHow.pace(lease?.state==='busy'&&(!lease.mine||lease.task==='chat')?'等待顯卡':s?taskSteps.about(s):'');}; // Nobody knows how long the work of another program takes.
function plannedJob(){
 const edit=!usesText();
 return {reference_url:edit,helpers:edit&&slots[1]?[slots[1]]:[],options:{helper_size:edit&&slots[1]?'original':undefined,region_mask:edit&&!!regionFile,pose:edit&&!!regionFile?.pose,preset:preset.value,extend:extendTo(),backdrop:backdropNow(),aspect:edit?null:aspectNow(),expanded:willWrite(),helper:otherHelper()?helper.value:undefined,think:helperThinks(),detail:lengthNow()==='usual'?undefined:lengthNow(),turbo:turboNow(),style_ref:sentPictures().length>0,style_ref2:sentPictures().length>1}};
}
function paceOf(job){
 const kind=kindOf(job);
 const same=data.jobs.filter(j=>j.status==='done'&&j.result?.seconds>0&&kindOf(j)===kind);
 return jobPace(same.slice(0,5),same);
}
const furtherWords=job=>!!job.options?.expanded&&/^補寫第/.test(job.stage||'');
const plainWriting=detail=>writingTime(detail,'builtin');
let countdown=null,startedAt=null,batchCountdown=null;
// For the first job of a kind: the times of another card, better than no number. drawnFor: without the writing.
function drawnFor(job){
 const o=job.options??{},helps=job.helpers?.length||0,times=o.turbo?MEASURED.turbo:MEASURED,pair=job.reference_url&&helps;
 // The size follows the base picture. Where that one is not known, there is no number, as before sending.
 const base=pair&&(sentWords.get(job.id)?.base??data.jobs.find(j=>j.id===o.previous)?.result?.size);
 const row=pair?pairSeconds(times,o.preset,base,o.helper_size||'small'):times[job.reference_url?'edit':helps?'like':'text']?.[o.preset];
 return !row||helps>1||o.refine||o.extend?null:Math.round((o.pose?POSED:1)*(Array.isArray(row)?row.at(-1)[1]:row));
}
function measuredFor(job){
 const drawn=drawnFor(job),o=job.options??{};
 return drawn==null||wrote(job)&&o.helper==='clip'?null:drawn+(wrote(job)?writingTime(o.detail,o.helper??'builtin'):0);
}
// Seconds until the picture is there, or null when nothing is known yet. The list of the steps shows the same work, so its time counts wherever there is one.
function secondsLeft(job,now){
 const left=job.way&&!job.way.over?taskSteps.remains(taskSteps.of(job)):null;if(left!=null)return left;
 const {step,total}=job,usual=paceOf(job),stage=job.stage||'',tail=usual.tail??3;
 if(step>0&&total>=step&&stage==='取樣中'){
  if(sampleRun?.id!==job.id||step<sampleRun.last)sampleRun={id:job.id,first:step,from:now,last:step,at:now};
  const r=sampleRun;
  if(step>r.last){r.last=step;r.at=now;}
  // The first steps say little, because the list arrives once a second or less.
  const own=r.last-r.first>=2?(r.at-r.from)/1000/(r.last-r.first):null,pace=own&&usual.step?(own+usual.step)/2:own??usual.step;
  return pace?Math.max(0,pace*(total-step)-Math.min(pace,(now-r.at)/1000))+tail:null; // A step that takes longer than usual does not use up the time of the others.
 }
 if(/解碼|儲存|貼回|檢查成品/.test(stage))return Math.min(tail,countdown?.id===job.id?Math.max(0,(countdown.end-now)/1000):tail);
 const before=usual.total?startedAt.written?usual.draw[startedAt.written]:usual.total:job.id===data.active&&measuredFor(job);
 return before?Math.max((usual.sample??0)+tail,before-(now-startedAt.at)/1000):null;
}
function samplingEstimate(job,now){
 if(!job||!['running','queued'].includes(job.status)){sampleRun=countdown=startedAt=null;return '';}
 if(job.status==='queued'){countdown=null;return '排隊中';}
 const elapsed=(now-Date.parse(job.created))/1000,used=elapsed>=1?'已用 '+formatDuration(elapsed):'';
 // The wait for the card belongs to someone else's work, so the clock of this job starts after it.
 if(splitStage(job.stage).detail){countdown=null;startedAt={id:job.id,at:now};return [used,'輪到後會自動開始'].filter(Boolean).join(' · ');}
 // A large model writes for the next pictures too. How many it manages is not known, so without a plan this picture counts down after that.
 if(furtherWords(job)&&!job.way){countdown=null;startedAt={id:job.id,at:now,written:'new'};return used;}
 if(startedAt?.id!==job.id)startedAt={id:job.id,at:Math.min(now,Date.parse(job.created)||now),written:candidates?.current===job.id&&candidates.id!==job.id&&!job.options?.expand?candidates.vary?'ready':'same':job.words??null};
 countdown=steadyLeft(countdown,job.id,secondsLeft(job,now),now);
 return !countdown?used||'正在準備':countdown.left<1.5?'快好了':'約剩 '+formatDuration(roundLeft(countdown.left));
}
