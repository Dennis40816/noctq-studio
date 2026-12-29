'use strict';
// The page /video: one picture and one sentence become a short video with sound.
// Three views share it: the works, the plan of one video (#plan=id) and its versions (#watch=id). The address tells which, so the button of the phone goes back.
// The browser keeps the sentence, choices and pose draft.
(()=>{
 const by=id=>document.getElementById(id),BUSY=['writing','line','drawing'],LONG=1920,FREE=!!document.documentElement.dataset.free;
 const make=(kind,name,text)=>{const e=document.createElement(kind);if(name)e.className=name;if(text!==undefined)e.textContent=text;return e;};
 const SIGNS={large:'M14 5h5v5M10 19H5v-5M19 5l-6 6M5 19l6-6',again:'M19 12a7 7 0 1 1-2.200-5.100M19 4.500v4h-4',words:'M5 7h14M5 12h14M5 17h9',save:'M12 5v10M7.500 11 12 15.500 16.500 11M5 18.500h14',stop:'M7.500 7.500h9v9h-9z',plus:'M12 5v14M5 12h14',
  camera:'M4 8h11v9H4zM15 11l5-3v9l-5-3',sound:'M5 10v4h3l4 3.500v-11L8 10zM15.500 9a4 4 0 0 1 0 6',speech:'M5 6h14v9h-8l-4 3.500V15H5z',music:'M9 17V6l9-1.500V15M9 17a2.200 2.200 0 1 1-4.400 0A2.200 2.200 0 0 1 9 17zM18 15a2.200 2.200 0 1 1-4.400 0A2.200 2.200 0 0 1 18 15z'};
 const drawn=what=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),d=document.createElementNS('http://www.w3.org/2000/svg','path');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');d.setAttribute('d',SIGNS[what]);s.append(d);return s;};
 let videos=[],timer=0,after=null,saving=Promise.resolve();
 const find=id=>videos.find(v=>v.id===id),at=v=>'/api/videos/'+v.id;
 let sure=0,sureOf='';const calm=()=>{clearTimeout(sure);sure=0;}; // The first of the two presses that delete, and for which video it was.

 async function call(path,body,signal){
  return answer(await fetch(path,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body),signal}));
 }
 async function answer(reply){
  const said=await reply.json().catch(()=>({}));
  if(!reply.ok)throw new Error(said.error||'工作台沒有正常回應（'+reply.status+'）。');
  return said;
 }
 // What went wrong is told in the view that is open.
 function problem(text){for(const e of document.querySelectorAll('[data-problem]')){const on=!!text&&!e.closest('section').hidden;e.textContent=on?text:'';e.hidden=!on;if(on)e.scrollIntoView({block:'nearest'});}}
 const plain=e=>e.message==='Failed to fetch'?'連不到工作台，請確認網路後再按一次。':e.message;
 async function run(button,act){
  if(button)button.disabled=true;problem('');
  try{await act();await look();}catch(e){problem(plain(e));}finally{if(button)button.disabled=false;}
 }

 // ---- the views
 const VIEWS=['works','plan','watch'];let inside=0,worksAt=0,last='';
 const here=()=>{const [view,id]=location.hash.slice(1).split('=');return VIEWS.includes(view)&&id?{view,id}:{view:'works',id:''};};
 function go(view,id='',instead=false){
  const to=view==='works'?location.pathname:'#'+view+'='+id;
  if(instead)history.replaceState(null,'',to);else{history.pushState(null,'',to);inside++;}
  show();
 }
 function back(){if(inside)history.back();else go('works','',true);}
 addEventListener('popstate',()=>{inside=Math.max(0,inside-1);show();});
 for(const b of document.querySelectorAll('[data-back]'))b.onclick=back;
 function show(){
  const {view,id}=here(),v=find(id);if(sure&&(view!=='watch'||id!==sureOf))calm();
  if(view!=='works'&&videos.length&&!v)return go('works','',true);
  if(view==='plan'&&v&&['line','drawing'].includes(v.state))return go('watch',id,true);
  if(view!==last){
   if(last==='works'||!last)worksAt=scrollY;
   for(const name of VIEWS)by(name).hidden=name!==view;
   if(last)problem('');last=view;by('cameraSet').close(); // It belongs to the view that it was opened in.
   if(view!=='watch')for(const film of document.querySelectorAll('#snap video'))film.pause();
   scrollTo(0,view==='works'?worksAt:0);
  }
  if(view==='works')works();else if(v&&view==='plan')plan(v);else if(v)watch(v);
 }

 // ---- the choices
 const NAMES={way:{told:'照描述',lively:'活潑'},long:{5:'5 秒',10:'10 秒'},size:{draft:'試看',fast:'中',tall:'直式',large:'大'}};
 const NOTES={told:'Qwen4 先寫描述，你看過再做。',lively:'直接用你的句子，鏡頭可能自己動。',draft:'試看的畫質低，最快。滿意再做大，開頭的動作一樣。',fast:'跟著圖片的比例，約 864 × 480。',tall:'800 × 1200。圖片比例不同時會裁掉邊緣。',large:'跟著圖片的比例，約 1344 × 768。'};
 const TOOK={draft:90,fast:150,tall:210,large:240},LONGER=2.3;
 const kept=name=>localStorage.getItem('noctq.video.'+name),chosen={};
 // As long as the last one of that kind took on this computer, or about as long as others did.
 const needs=(size,seconds)=>videos.find(v=>v.state==='done'&&v.took&&v.size===size&&v.seconds===seconds&&!v.before.length)?.took||TOOK[size]*(seconds>5?LONGER:1);
 const about=s=>{const n=Math.max(1,Math.round(s/30));return n===1?'半分鐘':Math.floor(n/2)+' 分'+(n%2?'半':'鐘');};
 const moveName=is=>by('camera').querySelector('[data-is='+is+']').textContent;
 function told(){
  const seconds=Number(chosen.long);
  const parts=[NAMES.way[chosen.way],NAMES.long[chosen.long],NAMES.size[chosen.size],...(chosen.many==='1'?[]:[chosen.many+' 支'])]; // In two lines on a small phone, and none of them is broken.
  if(by('setOpen').textContent!==parts.join(' · '))by('setOpen').replaceChildren(...parts.flatMap((part,n)=>n===parts.length-1?[make('span','',part)]:[make('span','',part+' ·'),' ']));
  by('lasts').textContent='約 '+about(needs(chosen.size,seconds)*Number(chosen.many));
  const turn=chosen.camera==='auto'?'':moveName(chosen.camera);by('cameraWord').textContent=turn;by('cameraWord').hidden=!turn;by('cameraOpen').title=by('cameraOpen').ariaLabel='鏡頭：'+(turn||'自動');
  by('go').title=by('go').ariaLabel=chosen.way==='told'?'先寫描述':'做影片';
  for(const b of by('size').children)b.lastElementChild.textContent=about(needs(b.dataset.is,seconds));
  by('setNote').textContent=(turn&&chosen.way==='lively'?'直接用你的句子，鏡頭照你選的。':NOTES[chosen.way])+NOTES[chosen.size];
 }
 function choose(name,value){
  const box=by(name),all=[...box.children];if(!all.some(b=>b.dataset.is===value))value=all[0].dataset.is;
  chosen[name]=value;for(const b of all)b.setAttribute('aria-pressed',String(b.dataset.is===value));
  localStorage.setItem('noctq.video.'+name,value);
  if(name==='size')videoDummy.refresh();if(name==='long')videoDummy.lasts(Number(value));
  if(chosen.many)told();
 }
 choose('camera',kept('camera'));
 for(const name of ['way','long','size','readBy','many']){choose(name,kept(name));by(name).onclick=e=>{const b=e.target.closest('button');if(b)choose(name,b.dataset.is);};}
 by('readerBox').hidden=!FREE;
 by('setOpen').onclick=()=>by('set').showModal();by('setClose').onclick=()=>by('set').close();
 // The movement of the camera: for the form, or for a plan that is already written. There one press changes the line, and nobody is asked.
 let aimed=null; // The version of the plan. It may become another one while a line before is being saved.
 function aim(id=''){
  const v=find(id),auto=v?.plan?.auto,now=v?v.camera||(auto&&auto.zh===v.plan.camera.zh?'auto':''):chosen.camera,own=aimed=v?{id,again:now&&v.plan?.own?.zh}:null; // again: the own words that a choice took the place of.
  if(own){edits.add(own);by('cameraSet').addEventListener('close',()=>edits.delete(own),{once:true});}
  for(const b of by('camera').children)b.setAttribute('aria-pressed',String(b.dataset.is===now));
  by('cameraOwn').hidden=!v;if(document.activeElement.matches('textarea,input'))document.activeElement.blur();by('cameraSet').showModal(); // Else the keyboard would come back with the page.
 }
 // The line comes into view with its frame, also when it was like that already.
 const turnTo=(id,is)=>{const own={id};edits.add(own);send(own,{camera:is==='auto'?'':is},kept=>{edits.delete(own);if(kept){pointed=own.id;planned='';}show();if(kept&&!find(own.id)?.plan)problem('英文改過，就不再分行了。鏡頭請直接改英文。');});};
 by('cameraOpen').onclick=()=>aim();by('cameraClose').onclick=()=>by('cameraSet').close();
 by('camera').onclick=e=>{const b=e.target.closest('button');if(!b)return;by('cameraSet').close();if(aimed)turnTo(aimed.id,b.dataset.is);else choose('camera',b.dataset.is);};
 by('cameraOwn').onclick=()=>{by('cameraSet').close();edit(aimed.id,'camera',aimed.again);};
 by('words').value=kept('words')||'';by('words').oninput=()=>localStorage.setItem('noctq.video.words',by('words').value);

 // ---- the first and the last picture. They are made smaller here, so a phone does not send a large file.
 const pictures={first:null,last:null};let pickFor='first';
 async function smaller(blob){
  let picture;try{picture=await createImageBitmap(blob);}catch{throw new Error('這張圖片讀不出來，請換成 PNG、JPG 或 WebP。');}
  const less=Math.min(1,LONG/Math.max(picture.width,picture.height)),canvas=document.createElement('canvas');
  canvas.width=Math.round(picture.width*less);canvas.height=Math.round(picture.height*less);
  const pen=canvas.getContext('2d');pen.fillStyle='#fff';pen.fillRect(0,0,canvas.width,canvas.height);pen.drawImage(picture,0,0,canvas.width,canvas.height);
  return new Promise(done=>canvas.toBlob(done,'image/jpeg',.95));
 }
 async function take(which,blob){
  let data=null;
  if(blob){const small=await smaller(blob);data=await new Promise(done=>{const r=new FileReader();r.onload=()=>done(r.result);r.readAsDataURL(small);});data=data.slice(data.indexOf(',')+1);}
  await put(which,data);
  if(which==='first'){after=null;onwards();}
  keep();
 }
 async function put(which,data){
  const img=by(which+'Shown');
  if(data){if(img.src)URL.revokeObjectURL(img.src);img.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/jpeg'}));await img.decode().catch(()=>{});}
  pictures[which]=data;img.hidden=!data;by(which).classList.toggle('full',!!data);
  const name=which==='first'?'開頭圖':'最後一格';by(which).title=by(which).ariaLabel=data?'換'+name:name;
  videoDummy.refresh();
 }
 // ---- the form as it is. The words, the choices and the movement lie in localStorage, and the pictures are too large for it.
 let aside=null,undone=[],filled=''; // aside: what waits while a video goes on. undone: all that somebody wrote and something else took the place of, the newest last. filled: what is in the form and would be no loss, because it was sent or belongs to a video.
 const store=(act,value)=>new Promise(done=>{setTimeout(done,3000,null);try{ // A browser that does not answer keeps nobody waiting.
  const r=indexedDB.open('noctq.video',1);r.onupgradeneeded=()=>r.result.createObjectStore('form');r.onerror=()=>done(null);
  r.onsuccess=()=>{const t=r.result.transaction('form','readwrite'),got=t.objectStore('form')[act](...(act==='put'?[value,'now']:['now']));t.oncomplete=()=>{r.result.close();done(got.result);};t.onerror=t.onabort=()=>{r.result.close();done(null);};};
 }catch{done(null);}});
 function offer(){const n=undone.length;by('undone').hidden=!n;by('undone').firstElementChild.textContent=n>1?'還有 '+n+' 份沒送出的內容。':'你沒送出的內容還在。';}
 function keep(){if(pictures.first&&location.search)history.replaceState(null,'',location.pathname+location.hash);offer(); // Once there is a picture, a reload must not put the one of the address over it.
  void store('put',{...pictures,after,aside,undone:undone.at(-1)??null,drafts:undone,filled});} // undone alone is for an older page, which knows only one.
 const held=()=>({words:by('words').value,first:pictures.first,last:pictures.last,after,aside,way:chosen.way,size:chosen.size,long:chosen.long,camera:chosen.camera,poses:videoDummy.get()});
 const holds=d=>!!(d.words.trim()||d.first&&!d.after||d.last||d.poses.length),mark=data=>data&&data.length+data.slice(-60),content=d=>JSON.stringify([d.words,mark(d.first),mark(d.last),d.after,d.poses]);
 const unsent=d=>holds(d)&&content(d)!==filled;
 const all=d=>content(d)+(d.aside?.unsent?content(d.aside):''),leave=(d,last=true)=>{undone=undone.filter(o=>all(o)!==all(d));undone[last?'push':'unshift'](d);}; // Each of them once.
 async function fill(d){
  await put('first',d.first);await put('last',d.last);after=d.after;aside=d.aside;onwards();by('words').value=d.words;by('words').oninput();
  for(const name of ['way','size','long','camera'])choose(name,d[name]);videoDummy.restore(d.poses,Number(d.long));filled='';keep();
 }
 // The video goes on no more: what waited comes back.
 async function giveBack(){const d=aside;aside=null;if(d?.unsent)return fill(d);await take('first',null);if(d){choose('size',d.size);choose('camera',d.camera);}}
 // The newest one comes back. What it takes the place of goes to the other end, so one press after the other shows them all.
 by('undoneBack').onclick=()=>run(by('undoneBack'),async()=>{const now=held(),d=undone.at(-1),rest=unsent(now)?now:now.aside?.unsent?now.aside:null;await fill(d);undone=undone.filter(o=>o!==d);if(rest&&!(aside&&content(aside)===content(rest)))leave(rest,false);keep();});
 by('undoneOff').onclick=()=>{undone.pop();keep();};
 // A video goes on: its last picture takes the place of the first one, and its size stays.
 const HINT=by('words').placeholder;
 function onwards(){
  const on=!!after;by('onward').hidden=!on;by('first').disabled=on;by('words').ariaLabel=on?'接下來發生什麼':'影片裡發生什麼';by('words').placeholder=on?'接下來發生什麼？例如：她停下來大笑。':HINT;
  for(const b of by('size').children)b.disabled=on;
 }
 async function goOn(v){
  const reply=await fetch(at(v)+'/end.png');if(!reply.ok)throw new Error('這支影片的最後一格拿不到，請再按一次。');
  const end=await reply.blob(),now=held(),lost=unsent(now);await take('first',end);await take('last',null);
  if(!now.after)aside={...now,unsent:lost};else if(lost)leave(now);
  after=v.id;choose('size',v.size);choose('camera','auto');videoDummy.restore([],Number(chosen.long));onwards();by('words').value='';by('words').oninput();filled=content(held());keep();go('works');scrollTo(0,0);
 }
 by('onwardOff').onclick=()=>run(null,async()=>{const now=held();if(aside?.unsent&&unsent(now))leave(now);await giveBack();});
 const fromBoard=async(which,id)=>{const reply=await fetch('/image/'+id);if(!reply.ok)throw new Error('這張圖拿不到，請換一張。');await take(which,await reply.blob());};
 by('upload').onclick=()=>by('file').click();
 by('file').onchange=()=>{const f=by('file').files[0];by('file').value='';if(f){by('pick').close();run(by(pickFor),()=>take(pickFor,f));}};
 by('pickOff').onclick=()=>{by('pick').close();run(null,()=>take(pickFor,null));};
 // Every finished picture, newest first, those in the folders too. The next ones come before the end is reached.
 let lists=[],picking=0;
 // His own words, or the plain name of a step that has none. The same as saysOf() in board.js, which this page does not load.
 const called=j=>{const o=j.options??{};return o.refine?'放大精修':o.extend_only?'延伸到 '+o.extend:o.cutout_only?'去背':o.typed||j.prompt||'';};
 const onePick=j=>{const b=make('button'),img=make('img');b.type='button';img.loading='lazy';img.src=j.result.thumb_url;img.alt='';b.setAttribute('aria-label','用這張：'+called(j).slice(0,40));b.append(img);b.onclick=()=>{by('pick').close();run(by(pickFor),()=>fromBoard(pickFor,j.id));};return b;};
 async function pickOn(){
  const mine=picking,more=by('pickMore'),got=[];if(more.disabled)return;
  more.disabled=true;more.textContent='載入中…';more.hidden=false;
  try{
   while(got.length<60){
    await Promise.all(lists.map(async s=>{while(!s.rows.length&&s.more){
     const ask=new URLSearchParams({...(s.last?{before:s.last}:{}),...(s.folder?{folder:s.folder}:{})}),page=await call('/api/jobs?'+ask);
     s.more=page.has_more===true&&page.jobs.length>0;s.last=page.jobs.at(-1)?.id;s.rows=page.jobs.filter(j=>j.result?.thumb_url&&!!j.folder===!!s.folder);
    }}));
    const next=lists.filter(s=>s.rows.length).sort((x,y)=>x.rows[0].created<y.rows[0].created?1:-1)[0];if(!next)break;got.push(next.rows.shift());
   }
   if(mine!==picking)return;
   by('pickGrid').append(...got.map(onePick));more.hidden=!lists.some(s=>s.rows.length||s.more);more.textContent='更多';by('pickNone').hidden=!more.hidden||!!by('pickGrid').children.length;
  }catch(e){if(mine===picking){by('pickGrid').append(...got.map(onePick));more.textContent='沒有載完，再試一次';more.dataset.lost='1';}return;}
  finally{if(mine===picking)more.disabled=false;}
  delete more.dataset.lost;if(!more.hidden&&by('pick').open&&more.getBoundingClientRect().top<innerHeight*2)void pickOn();
 }
 by('pickMore').onclick=()=>void pickOn();
 new IntersectionObserver(seen=>{if(seen.some(e=>e.isIntersecting)&&!by('pickMore').dataset.lost)void pickOn();},{root:by('pick'),rootMargin:'0px 0px 100% 0px'}).observe(by('pickMore'));
 function pick(which){
  pickFor=which;by('pickTitle').textContent=which==='first'?'開頭圖':'最後一格';by('pickOff').hidden=!pictures[which];
  picking++;lists=[{folder:'',rows:[],more:true},{folder:'any',rows:[],more:true}];by('pickGrid').replaceChildren();by('pickNone').hidden=true;by('pickMore').disabled=false;delete by('pickMore').dataset.lost;by('pick').showModal();by('pick').scrollTop=0;void pickOn();
 }
 by('first').onclick=()=>pick('first');by('last').onclick=()=>pick('last');
 by('pickClose').onclick=()=>by('pick').close();

 // The sentence and the pictures of a video go back into the form, to be tried in another way.
 async function reuse(v){
  const picture=async name=>{const r=await fetch(at(v)+'/'+name);if(!r.ok)throw new Error('這張圖拿不到，請換一張。');return r.blob();};
  const first=v.picture?await picture('first.png'):null,last=v.ending?await picture('ending.jpg'):null,now=held(),lost=unsent(now),waits=aside;
  await take('first',first);await take('last',last);if(lost)leave(now);else if(waits?.unsent)leave(waits);aside=null; // What is in the form brings back what waits beside it, too.
  by('words').value=v.words;by('words').oninput();choose('way',v.way);choose('camera',v.camera);choose('size',v.size);choose('long',String(v.seconds));videoDummy.restore(v.poses,v.seconds);filled=content(held());keep();go('works');scrollTo(0,0);
 }

 by('ask').onsubmit=e=>{e.preventDefault();run(by('go'),async()=>{
  const poses=videoDummy.get(),sent=content(held()),from=after,got=await call('/api/videos',{words:by('words').value,...(after?{after}:{picture:pictures.first}),last:pictures.last,way:chosen.way,size:chosen.size,seconds:Number(chosen.long),many:Number(chosen.many),...(chosen.camera==='auto'?{}:{camera:chosen.camera}),...(poses.length?{poses}:{}),reader:FREE?chosen.readBy:'usual',helper:localStorage.getItem('noctq.helper')||null});
  const now=held(),waited=after&&aside?.unsent;if(from===after)filled=sent;
  if(from&&from===after){if(unsent(now))leave(now);await take('last',null);videoDummy.restore([],Number(chosen.long));await giveBack();if(!waited)filled=content(held());} // Somebody may have written on while it was sent.
  keep();
  document.activeElement.blur();await look();go(got.way==='told'?'plan':'watch',got.id);
 });};

 // ---- the works: every wish once, with all of its versions behind it
 const clock=s=>s>=60?Math.floor(s/60)+' 分 '+s%60+' 秒':s+' 秒';
 const lasts=v=>Math.round(v.lasts||v.seconds)+' 秒';
 function state(v){
  if(v.state==='writing')return 'Qwen4 '+(v.plan?'正在改':'正在寫描述')+'（'+clock(v.now)+'）';
  if(v.state==='written')return v.waits?'改過的中文，做影片前會先補英文。':v.fresh?.length?'只改了框起來的地方。':v.plan?'點一行就能改。':'描述是一整段英文，可以直接改。';
  if(v.state==='odd')return '描述沒有照格式寫，也可能是模型不肯寫。下面是它的原文。';
  if(v.state==='line')return v.note||'排隊中，等顯示卡空出來';
  if(v.state==='drawing')return (v.which?v.which+'：':'')+(v.note||(v.steps?'正在做畫面，第 '+v.step+' / '+v.steps+' 步':'正在準備'))+'（'+clock(v.now)+'）';
  if(v.state==='done')return [lasts(v),NAMES.size[v.size],...(v.camera?['鏡頭'+moveName(v.camera)]:[]),...(v.took?['花了 '+clock(v.took)]:[])].join(' · ');
  if(v.state==='stopped')return '已停止';
  return '沒有完成：'+v.error;
 }
 const short=v=>v.state==='drawing'&&v.steps&&!v.note?'第 '+v.step+' / '+v.steps+' 步':{writing:'寫描述中',line:'排隊中',drawing:'製作中',written:'看描述',odd:'看描述',failed:'沒有完成',stopped:'已停止'}[v.state]||lasts(v);
 const part=v=>v.state==='drawing'&&v.steps?v.step/v.steps:0;
 const cover=(v,wide=640)=>v.picture?at(v)+'/first.png?w='+wide:v.state==='done'?at(v)+'/end.png?w='+wide:v.ending?at(v)+'/ending.jpg':''; // A small copy. The picture itself has some megabytes.
 const family=v=>videos.filter(o=>o.family===v.family).sort((a,b)=>a.at-b.at);
 const tiles=new Map();
 // The menu of a tile, see menu.js. The tile stands for all versions of one wish, so it says which of them goes.
 const tileMenu=(rows,open)=>()=>{
  const newest=rows[0],film=rows.find(v=>v.state==='done'),busy=BUSY.includes(newest.state);
  return {label:'影片：'+newest.words,groups:[[['打開','M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',open]],[
   ['放回輸入框','M5 19h3.500L18.500 9 15 5.500 5 15.500zM13 7.500l3.500 3.500',()=>run(null,()=>reuse(newest))],
   film&&['下載',SIGNS.save,()=>{const a=make('a');a.href=at(film)+'/video.mp4?save=1';a.download='';a.click();}],
   film&&['接著做',SIGNS.plus,()=>run(null,()=>goOn(film))],
  ],[!busy&&[rows.length>1?'刪除最新一版':'刪除','M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',()=>run(null,async()=>{await call(at(newest)+'/delete',{});videos=videos.filter(v=>v.id!==newest.id);}),true,'再按一次就永久刪除']]]};
 };
 function works(){
  const groups=new Map();for(const v of videos)groups.set(v.family,[...(groups.get(v.family)||[]),v]); // newest first
  for(const [key,tile] of tiles)if(!groups.has(key)){tile.box.remove();tiles.delete(key);}
  let n=0;
  for(const [key,rows] of groups){
   const newest=rows[0],now=rows.find(v=>v.state==='drawing')||rows.find(v=>BUSY.includes(v.state))||newest,face=rows.find(v=>v.state==='done')||newest,src=cover(face),mark=[src,rows.length,newest.words].join('|');
   let tile=tiles.get(key);
   if(tile?.mark!==mark){
    const box=make('button','work'),front=make('span','front'),said=make('b'),line=make('i');box.type='button';
    if(src){const img=make('img');img.src=src;img.alt='';img.loading='lazy';front.append(img);}
    front.append(said,line);if(rows.length>1)front.append(make('b','top',rows.length+' 版'));
    box.append(front,make('span','two',newest.words));tile?.box.remove();tiles.set(key,tile={box,said,line,mark});
   }
   tile.box.onclick=()=>['writing','written','odd'].includes(newest.state)?go('plan',newest.id):go('watch',now.id);
   noctqMenu.of(tile.box,tileMenu(rows,tile.box.onclick));
   if(tile.said.textContent!==short(now))tile.said.textContent=short(now);tile.said.className=['failed','odd'].includes(now.state)?'wrong':'';tile.line.style.width=100*part(now)+'%';
   if(by('list').children[n]!==tile.box)by('list').insertBefore(tile.box,by('list').children[n]||null);n++;
  }
 }

 // ---- the plan: what happens in which second. A line is changed by hand, or by one sentence to the helper.
 const LINES={camera:['鏡頭','自動。點一下可以選。'],sound:['聲音','沒有寫。點一下可以加。'],speech:['說話','沒有。點一下可以加台詞。'],music:['配樂','沒有。點一下可以加。']};
 const lineOf=(v,name)=>LINES[name]?v.plan[name]:v.plan.steps[Number(name.slice(1))];
 let planned='',pointed='',editing=null,unkept=[];const edits=new Set(); // unkept: words that could not be saved. A press on their line brings them back, and the English stays in its field. pointed: the plan whose camera was just chosen. editing: the field that somebody writes in. edits: that one and those that are being saved.
 // With the last of them in a video goes what was told about them. over: the line that they were written over.
 const unkeptOf=(id,line)=>unkept.find(e=>e.id===id&&e.line===line)?.words,forget=(id,line)=>{const had=unkept.some(e=>e.id===id);unkept=unkept.filter(e=>e.id!==id||e.line!==line);if(had&&!unkept.some(e=>e.id===id))problem('');},notKept=(own,line,words,over)=>{forget(own.id,line);unkept.push({id:own.id,line,words,over});};
 // The helper has written something else there. The words would take its place without a word, so they are told once and lie in no field any more.
 // Words that are there after all are saved: only the answer had been lost.
 const there=(v,e)=>e.line==='text'?v.text===e.words:!!v.plan&&lineOf(v,e.line)?.zh===e.words;
 const outdated=(id,test)=>{const v=find(id);for(const e of unkept)if(e.id===id&&v&&there(v,e))forget(id,e.line);const gone=unkept.filter(e=>e.id===id&&test(e));if(!gone.length)return;unkept=unkept.filter(e=>!gone.includes(e));problem('描述已經換過。你寫的沒有存：'+gone.map(e=>e.words).join(' '));};
 function rowsOf(v,name){
  const line=lineOf(v,name),face=make('span','when');if(LINES[name])face.append(drawn(name),LINES[name][0]);else face.textContent=line.from+'–'+line.to+' 秒';
  return [face,make('span',line.zh?'':'none',line.zh||(name==='camera'&&v.plan.auto?.zh?'沒有寫。點一下可以選。':LINES[name][1]))];
 }
 const press=name=>name==='camera'?aim(here().id):edit(here().id,name);
 function bars(v){by('bar').replaceChildren(...(v.plan?.steps||[]).map((s,n)=>{const e=make('span',v.fresh?.includes('s'+n)?'on':'');e.style.flex=String(s.to-s.from);return e;}));}
 function plan(v){
  const busy=v.state==='writing',words=!!v.text&&v.state!=='odd',src=cover(v),say=by('planState').firstElementChild,bar=by('planState').lastElementChild;
  say.textContent=v.miss&&!busy?'沒有改成，請換個說法再試。模型回的是：'+v.miss:state(v)+(v.error&&v.state!=='failed'?' '+v.error:'');say.className=['odd','failed'].includes(v.state)||v.miss?'wrong':'';bar.hidden=!busy;
  by('planStop').hidden=!busy;by('make').hidden=busy;by('rewrite').hidden=busy;
  const mark=JSON.stringify([v.id,v.state,v.text,v.plan,v.fresh,v.many]);if(mark===planned||editing&&editing.id===v.id&&!busy)return;
  planned=mark;editing=null;if(!busy)outdated(v.id,e=>e.over!==undefined&&(!v.plan||lineOf(v,e.line)?.zh!==e.over));const fresh=name=>pointed===v.id?name==='camera':v.fresh?.includes(name);
  by('planPicture').hidden=!src;if(src&&by('planPicture').getAttribute('src')!==src)by('planPicture').src=src;by('planWish').textContent=v.words;bars(v);
  const names=v.plan?[...v.plan.steps.map((s,n)=>'s'+n),...Object.keys(LINES)]:[];
  by('beats').replaceChildren(...names.map(name=>{const b=make('button','beat'+(fresh(name)?' new':''));b.type='button';b.dataset.name=name;b.disabled=busy;b.append(...rowsOf(v,name));b.onclick=()=>press(name);return b;}),...(v.state==='odd'?[make('p','sent',v.text)]:[]));
  by('planMore').hidden=!words||busy;const own=unkeptOf(v.id,'text');by('planText').value=own??v.text;by('planMore').firstElementChild.textContent='送給 H3 的英文'+(own===undefined?'':'（還沒存）');if(!v.plan)by('planMore').open=words;
  by('quick').hidden=by('fix').hidden=!v.plan||busy;
  // The other way on is always there: without a description the own sentence is enough.
  const ready=words,label=v.state==='done'?'用這份描述再做一支':'做'+(v.many>1?' '+v.many+' 支':'')+'影片（約 '+about(needs(v.size,v.seconds)*(v.many||1)*(v.before.length&&v.size==='large'?v.before.length+1:1))+'）';
  by('make').textContent=ready?label:'重寫';by('make').onclick=()=>run(by('make'),async()=>{await saving;const mine=find(here().id);if(!ready){await call(at(mine),{what:'write'});return;}const got=await call(at(mine),{what:mine.state==='done'?'again':'make'});await look();go('watch',got.id,true);});
  let plain=by('plain');if(ready||busy)plain?.remove();else if(!plain){plain=make('button','button','直接用我的句子');plain.type='button';plain.id='plain';plain.onclick=()=>run(plain,async()=>{const got=await call('/api/videos/'+here().id,{what:'plain'});await look();go('watch',got.id,true);});by('planMake').append(plain);}
  by('beats').querySelector('.new')?.scrollIntoView({block:'center',behavior:'smooth'});
 }
 // A finished video stays as it is: what changes comes back as another version.
 const stays=async(id,body)=>{pointed='';const got=await call('/api/videos/'+id,body);videos=[got,...videos.filter(v=>v.id!==got.id)];for(const e of [...edits,...unkept])if(e.id===id)e.id=got.id;if(here().view==='plan'&&here().id===id&&got.id!==id)go('plan',got.id,true);return got;};
 // What was written goes to the version that the change before it made. While another line is open already, only this one is put back.
 const begin=(id,line)=>{const own=editing={id,line};edits.add(own);return own;};
 // A changed text in English takes the lines away, also the one that is open: nothing written there would be kept.
 const over=(own,row)=>{const v=find(own.id);edits.delete(own);if(editing===own||editing?.line&&editing.id===own.id&&v&&!v.plan){editing=null;planned='';show();}else if(v?.plan)row?.(v);};
 const send=(own,body,end)=>{own.sent=(own.sent||0)+1;saving=saving.then(()=>stays(own.id,{what:'keep',...body})).finally(()=>own.sent--).then(()=>end(true),e=>{const more=end(false);problem(plain(e)+(more||''));});}; // The end may tell where the words are.
 function edit(id,name,again){
  const v=find(id),b=by('beats').querySelector('[data-name='+name+']'),field=make('textarea','beat-edit');if(!v?.plan||!b)return;let was=lineOf(v,name).zh,goal=was; // goal: what was sent last.
  if(b.localName==='textarea'){b.focus();return;} // It is open already.
  const own=begin(id,name);field.value=unkeptOf(id,name)??(again||was);field.dataset.name=name;field.rows=2;field.enterKeyHint='done';field.setAttribute('aria-label','改這一行：'+b.firstChild.textContent);field.placeholder={speech:'例如：她笑著說：「終於不下了！」',camera:'例如：鏡頭跟著她走。'}[name]||'';b.replaceWith(field);field.focus();
  field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing||e.key==='Escape'){e.preventDefault();if(e.key==='Escape')field.value=goal;field.blur();}};
  field.onblur=()=>{
   const zh=field.value.trim(),row=v=>{if(!field.isConnected)return;const b=make('button','beat');b.type='button';b.dataset.name=name;b.append(...rowsOf(v,name));b.onclick=()=>press(name);field.replaceWith(b);},open=()=>document.activeElement===field||own.sent,end=()=>{if(!open())over(own,row);}; // The same line may have been pressed again, and what was written then is on its way.
   forget(own.id,name);if(zh===goal){setTimeout(end,150);return;} // The page moves only after the press that ended this.
   goal=zh;send(own,{rows:{[name]:zh}},kept=>{if(kept){was=zh;forget(own.id,name);}else{if(goal===zh)goal=was;notKept(own,name,zh,name==='camera'?undefined:was);}end();if(kept&&!find(own.id)?.plan)problem('英文改過，就不再分行了。這一行沒有存：'+zh);if(!kept&&!open())return '你寫的還沒有存。點'+(name==='camera'?'「鏡頭」再按「自己寫」':'那一行')+'，字就會回來。';});
  };
 }
 let whole=null;by('planText').onfocus=()=>{whole=begin(here().id);};
 by('planText').onblur=()=>{const own=whole,v=find(own.id),text=by('planText').value.trim();forget(own.id,'text');if(!v||!text||text===v.text){setTimeout(over,150,own);return;}send(own,{text},kept=>{if(kept)forget(own.id,'text');else notKept(own,'text',text);over(own);if(!kept)return '你寫的英文還沒有存，字還留在框裡。點進去再離開，就會再存一次。';});}; // The button of the phone has changed the address by now.
 const revise=(button,say)=>run(button,async()=>{await saving;await stays(here().id,{what:'revise',say});by('say').value='';});
 by('fix').onsubmit=e=>{e.preventDefault();const say=by('say').value.trim();if(!say){by('say').focus();return;}by('say').blur();revise(by('fix').lastElementChild,say);};
 by('quick').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.line)edit(here().id,b.dataset.line);else if(b.dataset.camera)turnTo(here().id,b.dataset.camera);else revise(b,b.textContent);};
 by('rewrite').onclick=()=>run(by('rewrite'),async()=>{await saving;const got=await stays(here().id,{what:'write'});outdated(got.id,()=>true);});
 by('planStop').onclick=()=>run(by('planStop'),()=>call('/api/videos/'+here().id+'/stop',{}));

 // ---- the versions of one wish, beside each other. The older ones are at the left.
 const slides=new Map();let shownMark='';
 function slide(v){
  const mark=v.state+'|'+v.id;let it=slides.get(v.id);if(it?.mark===mark)return it;
  const box=make('div','slide'),src=cover(v,1280);it={box,mark};
  if(v.state==='done'){const film=make('video');film.controls=film.loop=film.playsInline=true;film.preload='metadata';if(src)film.poster=src;film.src=at(v)+'/video.mp4';box.append(film);it.film=film;}
  else{if(src){const img=make('img');img.src=src;img.alt='';box.append(img);}const note=make('div','note');it.told=make('p');it.bar=make('progress');note.append(it.told,it.bar);box.append(note);}
  slides.get(v.id)?.box.replaceWith(box);slides.set(v.id,it);return it;
 }
 const tool=(what,name,act,title=name)=>{const b=make('button','tool');b.type='button';b.title=title;b.append(drawn(what),make('span','',name));b.onclick=()=>run(b,act);return b;};
 function watch(v){
  const rows=family(v),boxes=rows.map(o=>slide(o).box),snap=by('snap'),moved=boxes.length!==snap.children.length||boxes.some((b,n)=>snap.children[n]!==b),n=rows.indexOf(v);
  if(moved){for(const [id,it] of slides)if(!rows.some(o=>o.id===id)){it.box.remove();slides.delete(id);}snap.replaceChildren(...boxes);}
  if(moved||Math.round(snap.scrollLeft/Math.max(1,snap.clientWidth))!==n&&!swiping){swiping=0;snap.scrollTo({left:n*snap.clientWidth,behavior:'instant'});}
  for(const o of rows){const it=slides.get(o.id);if(!it.told)continue;it.told.textContent=o.state==='written'?'描述寫好了':state(o);it.bar.hidden=!BUSY.includes(o.state)||o.state==='line';if(o.steps&&o.state==='drawing'){it.bar.max=o.steps;it.bar.value=o.step;}else it.bar.removeAttribute('value');}
  by('which').textContent=rows.length>1?(n+1)+' / '+rows.length:'影片';by('older').hidden=by('newer').hidden=rows.length<2;by('older').disabled=!n;by('newer').disabled=n===rows.length-1;
  if(!sure)by('watchState').textContent=v.state==='done'?state(v):'';
  const mark=JSON.stringify([v.id,v.state,v.words,v.sent,v.size]);if(mark===shownMark)return;shownMark=mark;
  const act=(what,more)=>async()=>{const got=await call(at(v),{what,...more});await look();if(got.id!==v.id)go('watch',got.id,true);},busy=BUSY.includes(v.state),written=tool('words',v.state==='done'?'改描述':'看描述',async()=>go('plan',v.id));
  by('tools').replaceChildren(...(busy?[tool('stop','停止',()=>call(at(v)+'/stop',{}))]:v.state==='done'?[...(v.size==='draft'?[tool('large','做大',act('larger'),'做成大的，約 '+about(needs('large',v.seconds)))]:[]),tool('again','再一支',act('again'),'換一個種子再做一支'),...(v.way==='told'?[written]:[])]:[...(['failed','stopped'].includes(v.state)?[tool('again','再做一次',act(v.text?'make':'write'))]:[]),...(v.way==='told'?[written]:[])]));
  if(v.state==='done'){const save=make('a','tool');save.href=at(v)+'/video.mp4?save=1';save.title='下載影片';save.append(drawn('save'),make('span','','下載'));by('tools').append(save);}
  const film=slides.get(v.id).film,parts=[...v.before,{words:v.words,at:v.begins}];
  by('segments').replaceChildren(...(parts.length>1&&film?parts.map((p,k)=>{const b=make('button','button',(k+1)+'　'+p.words);b.type='button';b.title='從第 '+(k+1)+' 段播';b.onclick=()=>{film.currentTime=p.at;film.play().catch(()=>{});};return b;}):[]));
  if(v.state==='done'){const more=make('button','button more');more.type='button';more.append(drawn('plus'),'接著做');more.onclick=()=>run(more,()=>goOn(v));by('segments').append(more);}
  by('segments').hidden=!by('segments').children.length;
  by('watchWish').textContent=v.words;by('watchMore').hidden=!v.sent||v.sent===v.words;
  by('watchBeats').replaceChildren(...(v.plan?[...v.plan.steps.map((s,k)=>'s'+k),...Object.keys(LINES).filter(name=>v.plan[name].zh)]:[]).map(name=>{const row=make('p','beat');row.append(...rowsOf(v,name));return row;}));if(!v.plan&&v.camera){const row=make('p','beat'),face=make('span','when');face.append(drawn('camera'),LINES.camera[0]);row.append(face,make('span','',moveName(v.camera)));by('watchBeats').append(row);}by('watchSent').textContent=v.sent;
 }
 // The version under the finger is the one of the address. Nothing is moved while a finger moves it.
 let swiping=0;
 by('snap').onscroll=()=>{
  clearTimeout(swiping);swiping=setTimeout(()=>{swiping=0;const v=find(here().id);if(here().view!=='watch'||!v)return;const rows=family(v),now=rows[Math.round(by('snap').scrollLeft/Math.max(1,by('snap').clientWidth))];if(now&&now.id!==v.id){for(const it of slides.values())it.film?.pause();calm();go('watch',now.id,true);}},120);
 };
 const step=by_=>{const v=find(here().id),rows=family(v),to=rows[rows.indexOf(v)+by_];if(to)by('snap').scrollBy({left:by_*by('snap').clientWidth,behavior:'smooth'});};
 by('older').onclick=()=>step(-1);by('newer').onclick=()=>step(1);
 by('snap').onkeydown=e=>{const to={ArrowLeft:-1,ArrowRight:1}[e.key];if(to&&e.target===by('snap')){e.preventDefault();step(to);}};
 addEventListener('resize',()=>{const v=find(here().id);if(here().view==='watch'&&v)by('snap').scrollTo({left:family(v).indexOf(v)*by('snap').clientWidth,behavior:'instant'});});
 by('reuse').onclick=()=>run(by('reuse'),()=>reuse(find(here().id)));
 by('bin').onclick=()=>run(by('bin'),async()=>{
  const v=find(here().id);if(BUSY.includes(v.state))throw new Error('這支影片正在做，請先停止。');
  if(!sure){by('watchState').textContent='再按一次就永久刪除，不能復原。';sureOf=v.id;sure=setTimeout(()=>{sure=0;show();},4000);return;}
  calm();const rows=family(v),n=rows.indexOf(v),next=rows[n-1]||rows[n+1];await call(at(v)+'/delete',{});videos=videos.filter(o=>o.id!==v.id);if(next)go('watch',next.id,true);else back();
 });

 // The whole list only comes when something in it has changed.
 let newest={tag:'',videos:[]};
 async function list(){
  const reply=await fetch('/api/videos',{cache:'no-store',headers:newest.tag?{'If-None-Match':newest.tag}:{}});
  if(reply.status!==304)newest={tag:reply.headers.get('ETag')||'',videos:(await answer(reply)).videos};
  videos=newest.videos;
 }
 async function look(){
  clearTimeout(timer);let busy=false;
  try{await list();busy=videos.some(v=>BUSY.includes(v.state));told();show();}
  finally{if(!document.hidden)timer=setTimeout(()=>look().catch(()=>{}),busy?1500:8000);} // Nobody sees a hidden page. It looks again when it comes back.
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)look().catch(()=>{});});
 videoDummy.init({call,problem,picture:()=>pictures.first});
 show();look().catch(e=>problem(plain(e)));
 // The pictures of the last time come back. A picture that the page was opened with takes the place of the first one only.
 store('get').then(async was=>{
  const from=new URLSearchParams(location.search).get('from');
  if(was){
   if(!pictures.first&&was.first){await put('first',was.first);after=was.after;aside=was.aside;onwards();}
   if(!pictures.last&&was.last)await put('last',was.last);
   undone=[].concat(was.drafts??was.undone??[],undone);filled=was.filled;if(from&&after){const now=held();if(unsent(now))leave(now);else if(aside?.unsent)leave(aside);aside=null;}offer();
  }
  if(from)await run(by('first'),()=>fromBoard('first',from));
 });
})();
