/* The white box preview stays in the browser. Only the numbered poses are sent. */
'use strict';
window.videoDummy=(()=>{
 const P=VideoPose,by=id=>document.getElementById(id),key='noctq.video.poses',enabled=!!document.documentElement.dataset.control;
 let draft={poses:[],ratio:480/832,seconds:5},at=0,history=[],playing=false,began=0,time=0,grab=-1,gesture=null,miniBegan=performance.now();
 try{const saved=JSON.parse(localStorage.getItem(key));if(saved&&[5,10].includes(saved.seconds)&&Array.isArray(saved.poses)&&saved.poses.every(p=>Number.isFinite(p.time)&&p.time<=saved.seconds&&p.joints?.length===18&&p.joints.every(q=>q.length===2&&q.every(Number.isFinite)))&&saved.poses.every((p,i)=>i?p.time>saved.poses[i-1].time:p.time===0)&&Number.isFinite(saved.ratio)&&saved.ratio>0)draft=saved;}catch{}
 const open=()=>by('dummy').open,save=()=>{localStorage.setItem(key,JSON.stringify(draft));preview();},snapshot=()=>history.push(P.copy({draft,at}));
 const shape=()=>{const c=by('dummyCanvas');c.width=Math.round(832*draft.ratio);c.height=832;by('dummyStage').style.setProperty('--shape',draft.ratio);by('dummySeek').max=by('dummyTime').max=draft.seconds;};
 function refresh(){
  if(!enabled)return;
  const picture=by('firstShown'),ratio=picture.hidden?2/3:picture.naturalWidth/picture.naturalHeight,size=document.querySelector('#size [aria-pressed=true]')?.dataset.is||'draft';
  const even=n=>{const f=Math.floor(n);return n-f===.5?f+(f%2):Math.round(n);};
  let w,h;if(size==='tall'){w=800;h=1216;}else{const r=Math.min(2.4,Math.max(1/2.4,ratio)),pixels=size==='fast'?864*480:1344*768;w=Math.max(256,even(Math.sqrt(pixels*r)/32)*32);h=Math.max(256,even(w/r/32)*32);if(size==='draft'){w=Math.max(256,even(w/64)*32);h=Math.max(256,even(h/64)*32);}}
  if(['tall','large'].includes(size)&&document.documentElement.dataset.grow){w=Math.max(256,even(w/64)*32);h=Math.max(256,even(h/64)*32);}
  const next=w/h;
  if(next!==draft.ratio){draft.ratio=next;save();}
  shape();preview();
 }
 function preview(){
  const on=enabled&&!!draft.poses.length;by('dummyChosen').hidden=by('dummyNote').hidden=!on;
  const c=by('dummyMini'),width=Math.round(180*draft.ratio);if(c.width!==width)c.width=width;if(c.height!==180)c.height=180;
  if(on)P.draw(c,P.between(draft.poses,((performance.now()-miniBegan)/1000)%draft.seconds));
 }
 function stop(){playing=false;by('dummyPlay').title=by('dummyPlay').ariaLabel='播放';by('dummyPlay').innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7z"/></svg>';}
 function render(){
  if(!draft.poses.length)return;
  P.draw(by('dummyCanvas'),P.between(draft.poses,time),{picture:by('firstShown').hidden?null:by('firstShown'),floor:true,grab});
  by('dummyClock').textContent=Number(time.toFixed(2))+' 秒';by('dummySeek').value=time;
 }
 function strip(){
  by('dummyPoses').replaceChildren(...draft.poses.map((p,i)=>{const b=document.createElement('button'),c=document.createElement('canvas'),s=document.createElement('span');b.type='button';b.setAttribute('aria-pressed',String(i===at));b.title=b.ariaLabel='第 '+(i+1)+' 個姿勢，'+Number(p.time.toFixed(3))+' 秒';c.width=Math.round(96*draft.ratio);c.height=96;c.ariaHidden='true';P.draw(c,p.joints);s.textContent=Number(p.time.toFixed(3))+' 秒';b.append(c,s);b.onclick=()=>{stop();at=i;time=p.time;strip();render();};return b;}));
  by('dummyTime').value=draft.poses[at].time;by('dummyTime').disabled=at===0;by('dummyUndo').disabled=!history.length;
 }
 function changed(){by('dummyError').hidden=true;save();strip();render();}
 function show(){refresh();if(!draft.poses.length)draft.poses=P.preset('stand',draft.ratio,draft.seconds);at=0;time=0;stop();shape();strip();by('dummyError').hidden=true;by('dummy').showModal();by('dummyClose').focus({preventScroll:true});render();}
 function tick(now){
  if(open()){
   if(playing){time=Math.min(draft.seconds,(now-began)/1000);if(time>=draft.seconds)stop();render();}
  }else if(enabled&&draft.poses.length&&!document.hidden)preview();
  requestAnimationFrame(tick);
 }
 function init(){
  by('dummyOpen').hidden=!enabled;if(!enabled)return;
  for(const b of document.querySelectorAll('#dummy button,#dummyChosen button')){if(!b.title)b.title=b.textContent;if(!b.ariaLabel)b.ariaLabel=b.textContent;}
  by('dummyOpen').onclick=by('dummyChange').onclick=show;
  by('dummyHelp').onclick=()=>{by('dummyHint').hidden=!by('dummyHint').hidden;by('dummyHelp').setAttribute('aria-expanded',String(!by('dummyHint').hidden));};
  by('dummyClose').onclick=()=>by('dummy').close();by('dummy').onclose=()=>{stop();save();gesture=null;grab=-1;pointers.clear();};
  by('dummyDone').onclick=()=>{save();by('dummy').close();};
  by('dummyOff').onclick=()=>{snapshot();draft.poses=[];save();};
  by('dummyUndo').onclick=()=>{const was=history.pop();if(!was)return;stop();draft=was.draft;at=was.at;if(!draft.poses.length)draft.poses=P.preset('stand',draft.ratio,draft.seconds);time=draft.poses[at].time;shape();changed();};
  by('dummyAdd').onclick=()=>{stop();snapshot();const a=draft.poses[at],b=draft.poses[at+1];let t=b?(a.time+b.time)/2:(a.time+draft.seconds)/2;if(!b&&a.time===draft.seconds){a.time=((draft.poses[at-1]?.time||0)+a.time)/2;t=draft.seconds;}draft.poses.splice(++at,0,{time:t,joints:P.copy(a.joints)});time=t;changed();by('dummyPoses').children[at].scrollIntoView({block:'nearest',inline:'nearest'});};
  by('dummyDelete').onclick=()=>{stop();snapshot();draft.poses.splice(at,1);if(!draft.poses.length){save();by('dummy').close();return;}draft.poses[0].time=0;at=Math.min(at,draft.poses.length-1);time=draft.poses[at].time;changed();};
  by('dummyTime').onchange=()=>{const t=Number(by('dummyTime').value);if(!Number.isFinite(t)||t<=0||t>draft.seconds||draft.poses.some((p,i)=>i!==at&&p.time===t)){by('dummyError').textContent='時間要在 0 秒之後、結尾之前，和別的姿勢錯開。';by('dummyError').hidden=false;by('dummyTime').value=draft.poses[at].time;return;}snapshot();const row=draft.poses[at];row.time=t;draft.poses.sort((a,b)=>a.time-b.time);at=draft.poses.indexOf(row);time=t;by('dummyError').hidden=true;stop();changed();};
  const start=name=>{if(!name)return;snapshot();stop();draft.poses=P.preset(name,draft.ratio,draft.seconds);at=0;time=0;changed();};
  by('dummyPresets').onclick=e=>{const b=e.target.closest('[data-move]');if(b)start(b.dataset.move);};
  by('dummyPreset').onchange=()=>{start(by('dummyPreset').value);by('dummyPreset').value='';};
  by('dummyPlay').onclick=()=>{if(playing){stop();return;}time=0;began=performance.now();playing=true;by('dummyPlay').title=by('dummyPlay').ariaLabel='停止';by('dummyPlay').innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10v10H7z"/></svg>';};
  by('dummySeek').oninput=()=>{stop();time=Number(by('dummySeek').value);render();};
  bind();refresh();requestAnimationFrame(tick);
 }
 const pointers=new Map();
 function bind(){
  const c=by('dummyCanvas'),pos=e=>{const r=c.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];};
  c.onpointerdown=e=>{
   if(e.button)return;e.preventDefault();c.setPointerCapture(e.pointerId);stop();
   pointers.set(e.pointerId,pos(e));const points=P.between(draft.poses,time);
   if(pointers.size===1){snapshot();const p=pos(e),r=c.getBoundingClientRect(),joints=[0,1,3,4,6,7,9,10,12,13,18],hip=P.mix(points[8],points[11],.5);let nearest=Infinity;grab=-1;
    for(const j of joints){const q=j===18?hip:points[j],d=Math.hypot((q[0]-p[0])*r.width,(q[1]-p[1])*r.height);if(d<=22&&d<nearest){nearest=d;grab=j;}}
    const q=grab===-1?p:grab===18?hip:points[grab];gesture={base:P.copy(points),from:p,offset:q.map((v,k)=>v-p[k])};
   }else if(pointers.size===2){const [a,b]=[...pointers.values()];gesture={base:P.copy(points),centre:P.mix(a,b,.5),span:Math.hypot((a[0]-b[0])*draft.ratio,a[1]-b[1])};grab=-1;}
   render();
  };
  c.onpointermove=e=>{
   if(!pointers.has(e.pointerId)||!gesture)return;e.preventDefault();pointers.set(e.pointerId,pos(e));
   // Editing a stopped preview makes a pose at that moment. The body stays under the finger.
   if(draft.poses[at].time!==time){let row=draft.poses.find(p=>p.time===time);if(!row){row={time,joints:P.copy(gesture.base)};draft.poses.push(row);draft.poses.sort((a,b)=>a.time-b.time);}at=draft.poses.indexOf(row);strip();}
   if(pointers.size===2){const [a,b]=[...pointers.values()],mid=P.mix(a,b,.5),scale=Math.hypot((a[0]-b[0])*draft.ratio,a[1]-b[1])/gesture.span;
    if(Number.isFinite(scale))draft.poses[at].joints=gesture.base.map(p=>p.map((v,k)=>mid[k]+(v-gesture.centre[k])*scale));
   }else if(pointers.size===1){const p=pos(e),target=grab===-1?gesture.base[1].map((v,k)=>v+p[k]-gesture.from[k]):p.map((v,k)=>v+gesture.offset[k]);draft.poses[at].joints=P.move(gesture.base,grab,target,draft.ratio);}
   render();
  };
  const end=e=>{if(!pointers.has(e.pointerId))return;pointers.delete(e.pointerId);gesture=null;grab=-1;changed();};
  c.onpointerup=c.onpointercancel=c.onlostpointercapture=end;
 }
 return {init,refresh,get:()=>enabled?P.copy(draft.poses):[],seconds:()=>draft.seconds,restore(poses,seconds=5){draft.poses=P.copy(poses||[]);draft.seconds=seconds;at=0;save();refresh();}};
})();
