/* The white box preview stays in the browser. Only the numbered poses are sent. */
'use strict';
window.videoDummy=(()=>{
 const P=VideoPose,by=id=>document.getElementById(id),key='noctq.video.poses',enabled=!!document.documentElement.dataset.control;
 let draft={poses:[],ratio:480/832,seconds:5},at=0,history=[],playing=false,began=0,time=0,grab=-1,gesture=null,miniBegan=performance.now(),page=null,asking=null,idle=''; // idle: the pose that only stands there because the window opened.
 try{const saved=JSON.parse(localStorage.getItem(key));if(saved&&[5,10].includes(saved.seconds)&&Array.isArray(saved.poses)&&saved.poses.every(p=>Number.isFinite(p.time)&&p.time<=saved.seconds&&p.joints?.length===18&&p.joints.every(q=>q.length===2&&q.every(Number.isFinite)))&&saved.poses.every((p,i)=>i?p.time>saved.poses[i-1].time:p.time===0)&&Number.isFinite(saved.ratio)&&saved.ratio>0)draft=saved;}catch{}
 const open=()=>by('dummy').open,save=()=>{localStorage.setItem(key,JSON.stringify(draft));preview();},snapshot=()=>history.push(P.copy({draft,at,idle}));
 const shape=()=>{const c=by('dummyCanvas');c.width=Math.round(832*draft.ratio);c.height=832;by('dummyStage').style.setProperty('--shape',draft.ratio);by('dummySeek').max=by('dummyTime').max=draft.seconds;};
 function refresh(){
  if(!enabled)return;
  const picture=by('firstShown').hidden?by('lastShown'):by('firstShown'),ratio=picture.hidden?2/3:picture.naturalWidth/picture.naturalHeight,size=document.querySelector('#size [aria-pressed=true]')?.dataset.is||'draft';
  const even=n=>{const f=Math.floor(n);return n-f===.5?f+(f%2):Math.round(n);};
  let w,h;if(size==='tall'){w=800;h=1216;}else{const r=Math.min(2.4,Math.max(1/2.4,ratio)),pixels=size==='fast'?864*480:1344*768;w=Math.max(256,even(Math.sqrt(pixels*r)/32)*32);h=Math.max(256,even(w/r/32)*32);if(size==='draft'){w=Math.max(256,even(w/64)*32);h=Math.max(256,even(h/64)*32);}}
  if(['tall','large'].includes(size)&&document.documentElement.dataset.grow){w=Math.max(256,even(w/64)*32);h=Math.max(256,even(h/64)*32);}
  const next=w/h;
  if(next!==draft.ratio){draft.ratio=next;save();}
  shape();preview();
 }
 function preview(){
  const on=enabled&&!!draft.poses.length;by('dummyMini').hidden=by('dummyNote').hidden=!on;by('dummyOpen').classList.toggle('full',on);by('dummyOpen').title=by('dummyOpen').ariaLabel=on?'改動作':'擺動作';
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
  by('dummyWish').placeholder=draft.poses.some(p=>p.said)?'要改哪裡？例如：手舉高一點':'說一個動作，例如：揮三下手';
  by('dummyTime').value=draft.poses[at].time;by('dummyTime').disabled=at===0;by('dummyUndo').disabled=!history.length;
 }
 function changed(){by('dummyError').hidden=true;save();strip();render();}
 function show(){refresh();const fresh=!draft.poses.length;if(fresh){draft.poses=P.preset('stand',draft.ratio,draft.seconds);idle=JSON.stringify(draft.poses);}at=0;time=0;stop();shape();strip();by('dummyError').hidden=true;by('dummy').showModal();by('dummyClose').focus({preventScroll:true});render();
  // The sentence of the video is there already, so the helper begins with it.
  if(fresh&&!asking&&by('words').value.trim()){by('dummyWish').value=by('words').value.trim();put();}
 }
 function play(){time=0;began=performance.now();playing=true;by('dummyPlay').title=by('dummyPlay').ariaLabel='停止';by('dummyPlay').innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10v10H7z"/></svg>';}
 const wrong=text=>{by('dummyError').textContent=text;by('dummyError').hidden=!text;};
 // The helper poses the dummy from a sentence. The same press takes it back.
 async function put(){
  if(asking){asking.abort();return;}
  const field=by('dummyWish'),button=by('dummyPut'),wish=field.value.trim();wrong('');
  if(!wish){wrong('先寫想要的動作。');return;}
  const mine=asking=new AbortController(),key=crypto.randomUUID(),face=button.innerHTML,asked=draft.seconds;let since=performance.now(),who=''; // who: has the card while this one stands in the line. since: when its turn came.
  const tell=()=>{const words=who?'排隊中 · '+who:'Qwen4 在擺動作（'+Math.floor((performance.now()-since)/1000)+' 秒）。第一次要載入，約 30 秒。';if(by('dummyState').textContent!==words)by('dummyState').textContent=words;};
  const look=async()=>{try{who=(await page.call('/api/turn/'+key)).waits;}catch{return;/* The next look may do better. */}if(asking!==mine)return;if(who)since=performance.now();tell();};
  document.activeElement.blur();stop();tell();by('dummyState').hidden=false;const clock=setInterval(()=>{tell();void look();},1000);
  button.title=button.ariaLabel='停止';button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10v10H7z"/></svg>';
  try{
   const got=await page.call('/api/dummy',{words:wish,seconds:draft.seconds,ratio:draft.ratio,picture:page.picture(),helper:localStorage.getItem('noctq.helper')||null,poses:draft.poses.some(p=>p.said)?draft.poses:[],key},mine.signal);
   if(mine.signal.aborted)return;
   snapshot();draft.poses=got.poses.map(q=>({...q,time:Math.min(draft.seconds,q.time*draft.seconds/asked)}));at=0; // Another length may have been chosen meanwhile.
   time=0;pointers.clear();gesture=null;grab=-1;
   if(!by('words').value.trim()){by('words').value=wish;by('words').oninput();}
   if(field.value.trim()===wish)field.value='';
   changed();by('dummyPoses').scrollLeft=0;if(open())play();
  }catch(e){if(!mine.signal.aborted){const text=e.message==='Failed to fetch'?'連不到工作台，請確認網路後再按一次。':e.message;wrong(text);if(!open())page.problem(text);}}
  finally{clearInterval(clock);asking=null;by('dummyState').hidden=true;button.title=button.ariaLabel='讓 Qwen4 擺';button.innerHTML=face;}
 }
 function tick(now){
  if(open()){
   if(playing){time=Math.min(draft.seconds,(now-began)/1000);if(time>=draft.seconds)stop();render();}
  }else if(enabled&&draft.poses.length&&!document.hidden)preview();
  requestAnimationFrame(tick);
 }
 function init(tools){
  page=tools;
  by('dummyOpen').hidden=!enabled;if(!enabled)return;
  for(const b of document.querySelectorAll('#dummy button')){if(!b.title)b.title=b.textContent;if(!b.ariaLabel)b.ariaLabel=b.textContent;}
  by('dummyOpen').onclick=show;
  by('dummyHelp').onclick=()=>{by('dummyHint').hidden=!by('dummyHint').hidden;by('dummyHelp').setAttribute('aria-expanded',String(!by('dummyHint').hidden));};
  by('dummyClose').onclick=()=>by('dummy').close();by('dummy').onclose=()=>{stop();if(idle&&JSON.stringify(draft.poses)===idle)draft.poses=[];idle='';save();gesture=null;grab=-1;pointers.clear();};
  by('dummyDone').onclick=()=>{idle='';save();by('dummy').close();};
  by('dummyOff').onclick=()=>{asking?.abort();snapshot();stop();draft.poses=[];save();by('dummy').close();};
  by('dummyUndo').onclick=()=>{const was=history.pop();if(!was)return;stop();({draft,at,idle}=was);if(!draft.poses.length){draft.poses=P.preset('stand',draft.ratio,draft.seconds);idle=JSON.stringify(draft.poses);}time=draft.poses[at].time;shape();changed();};
  by('dummyAdd').onclick=()=>{stop();snapshot();const a=draft.poses[at],b=draft.poses[at+1];let t=b?(a.time+b.time)/2:(a.time+draft.seconds)/2;if(!b&&a.time===draft.seconds){a.time=((draft.poses[at-1]?.time||0)+a.time)/2;t=draft.seconds;}draft.poses.splice(++at,0,{...P.copy(a),time:t});time=t;changed();by('dummyPoses').children[at].scrollIntoView({block:'nearest',inline:'nearest'});};
  by('dummyDelete').onclick=()=>{stop();snapshot();draft.poses.splice(at,1);if(!draft.poses.length){asking?.abort();save();by('dummy').close();return;}draft.poses[0].time=0;at=Math.min(at,draft.poses.length-1);time=draft.poses[at].time;changed();};
  by('dummyTime').onchange=()=>{const t=Number(by('dummyTime').value);if(!Number.isFinite(t)||t<=0||t>draft.seconds||draft.poses.some((p,i)=>i!==at&&p.time===t)){by('dummyError').textContent='時間要在 0 秒之後、結尾之前，和別的姿勢錯開。';by('dummyError').hidden=false;by('dummyTime').value=draft.poses[at].time;return;}snapshot();const row=draft.poses[at];row.time=t;draft.poses.sort((a,b)=>a.time-b.time);at=draft.poses.indexOf(row);time=t;by('dummyError').hidden=true;stop();changed();};
  const start=name=>{if(!name)return;snapshot();idle='';stop();draft.poses=P.preset(name,draft.ratio,draft.seconds);at=0;time=0;changed();};
  by('dummyPresets').onclick=e=>{const b=e.target.closest('[data-move]');if(b)start(b.dataset.move);};
  by('dummyPreset').onchange=()=>{start(by('dummyPreset').value);by('dummyPreset').value='';};
  by('dummyPlay').onclick=()=>{if(playing)stop();else play();};
  by('dummyAsk').onsubmit=e=>{e.preventDefault();put();};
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
   }else if(pointers.size===2){
    // Both fingers place the whole movement, so what the first one did alone does not count.
    const was=history.at(-1);draft.poses=P.copy(was.draft.poses);at=was.at;strip();
    const [a,b]=[...pointers.values()];gesture={all:draft.poses.map(p=>P.copy(p.joints)),centre:P.mix(a,b,.5),span:Math.hypot((a[0]-b[0])*draft.ratio,a[1]-b[1])};grab=-1;}
   render();
  };
  c.onpointermove=e=>{
   if(!pointers.has(e.pointerId)||!gesture)return;e.preventDefault();pointers.set(e.pointerId,pos(e));
   if(gesture.all){const [a,b]=[...pointers.values()];if(!b)return;
    const mid=P.mix(a,b,.5),scale=Math.hypot((a[0]-b[0])*draft.ratio,a[1]-b[1])/gesture.span;
    if(Number.isFinite(scale))draft.poses.forEach((row,i)=>{row.joints=gesture.all[i].map(p=>p.map((v,k)=>mid[k]+(v-gesture.centre[k])*scale));});
    render();return;
   }
   // Editing a stopped preview makes a pose at that moment. The body stays under the finger.
   if(draft.poses[at].time!==time){let row=draft.poses.find(p=>p.time===time);if(!row){row={time,joints:P.copy(gesture.base)};draft.poses.push(row);draft.poses.sort((a,b)=>a.time-b.time);}at=draft.poses.indexOf(row);strip();}
   if(pointers.size===1){const p=pos(e),target=grab===-1?gesture.base[1].map((v,k)=>v+p[k]-gesture.from[k]):p.map((v,k)=>v+gesture.offset[k]);draft.poses[at].joints=P.move(gesture.base,grab,target,draft.ratio);}
   render();
  };
  const end=e=>{if(!pointers.has(e.pointerId))return;pointers.delete(e.pointerId);gesture=null;grab=-1;changed();};
  c.onpointerup=c.onpointercancel=c.onlostpointercapture=end;
 }
 return {init,refresh,get:()=>enabled?P.copy(draft.poses):[],
  // Another length: the same movement, faster or slower.
  lasts(seconds){if(seconds===draft.seconds)return;for(const p of draft.poses)p.time=Math.min(seconds,p.time*seconds/draft.seconds);draft.seconds=seconds;history=[];at=0;save();refresh();},
  restore(poses,seconds=5){asking?.abort();draft.poses=P.copy(poses||[]);draft.seconds=seconds;at=0;save();refresh();}};
})();
