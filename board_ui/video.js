'use strict';
// The page /video: one picture and one sentence become a short video with sound. The browser keeps the sentence, choices and pose draft.
(()=>{
 const by=id=>document.getElementById(id),BUSY=['writing','line','drawing'],LONG=1920;
 const make=(kind,name,text)=>{const e=document.createElement(kind);if(name)e.className=name;if(text!==undefined)e.textContent=text;return e;};
 const SIGNS={save:'M12 5v10M7.500 11 12 15.500 16.500 11M5 18.500h14',again:'M19 12a7 7 0 1 1-2.200-5.100M19 4.500v4h-4',bin:'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',stop:'M7.500 7.500h9v9h-9z',edit:'M5 19h3.500L18.500 9 15 5.500 5 15.500zM13 7.500l3.500 3.500'};
 const sign=(what,name,act)=>{const b=make('button','icon');b.type='button';b.title=name;b.setAttribute('aria-label',name);b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+SIGNS[what]+'"/></svg>';b.onclick=()=>run(b,act);return b;};
 const word=(name,act,main)=>{const b=make('button',main?'primary':'button',name);b.type='button';b.onclick=()=>run(b,act);return b;};
 let first=null,timer=0,after=null;
 const cards=new Map();

 async function call(path,body,signal){
  const reply=await fetch(path,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body),signal});
  const said=await reply.json().catch(()=>({}));
  if(!reply.ok)throw new Error(said.error||'工作台沒有正常回應（'+reply.status+'）。');
  return said;
 }
 function problem(text){by('problem').textContent=text||'';by('problem').hidden=!text;if(text)by('problem').scrollIntoView({block:'nearest'});}
 async function run(button,act){
  button.disabled=true;problem('');
  try{await act();await look();}catch(e){problem(e.message==='Failed to fetch'?'連不到工作台，請確認網路後再按一次。':e.message);}finally{button.disabled=false;}
 }

 // ---- the choices
 const NOTES={
  way:{told:'Qwen4 先寫描述，你看過再做。',lively:'直接用你的句子，鏡頭可能自己動。'},
  size:{draft:'約 1 分半。滿意再做成大的，動作一樣。',fast:'約 2 分半。跟著圖片的比例，約 864 × 480。',tall:'約 3 分半。直式，圖片比例不同時會裁掉邊緣。',large:'約 4 分。跟著圖片的比例，約 1344 × 768。'}};
 const kept=name=>localStorage.getItem('noctq.video.'+name),chosen={};
 function choose(name,value){
  const box=by(name),all=[...box.children];if(!all.some(b=>b.dataset.is===value))value=all[0].dataset.is;
  chosen[name]=value;for(const b of all)b.setAttribute('aria-pressed',String(b.dataset.is===value));
  if(NOTES[name])by(name+'Note').textContent=NOTES[name][value];
  if(name==='way')by('go').textContent=value==='told'?'先寫描述':'做影片';
  localStorage.setItem('noctq.video.'+name,value);
  if(name==='size')videoDummy.refresh();
 }
 for(const name of ['way','size','readBy']){choose(name,kept(name));by(name).onclick=e=>{const b=e.target.closest('button');if(b)choose(name,b.dataset.is);};}
 by('readerBox').hidden=!document.documentElement.dataset.free;
 by('words').value=kept('words')||'';by('words').oninput=()=>localStorage.setItem('noctq.video.words',by('words').value);

 // ---- the first picture. It is made smaller here, so a phone does not send a large file.
 async function take(blob){
  let picture;try{picture=await createImageBitmap(blob);}catch{throw new Error('這張圖片讀不出來，請換成 PNG、JPG 或 WebP。');}
  const less=Math.min(1,LONG/Math.max(picture.width,picture.height)),canvas=document.createElement('canvas');
  canvas.width=Math.round(picture.width*less);canvas.height=Math.round(picture.height*less);
  const pen=canvas.getContext('2d');pen.fillStyle='#fff';pen.fillRect(0,0,canvas.width,canvas.height);pen.drawImage(picture,0,0,canvas.width,canvas.height);
  const small=await new Promise(done=>canvas.toBlob(done,'image/jpeg',.95)),data=await new Promise(done=>{const r=new FileReader();r.onload=()=>done(r.result);r.readAsDataURL(small);});
  first=data.slice(data.indexOf(',')+1);if(by('firstShown').src)URL.revokeObjectURL(by('firstShown').src);
  by('firstShown').src=URL.createObjectURL(small);await by('firstShown').decode();shown(true);
 }
 function shown(on){after=null;onwards();by('firstShown').hidden=by('firstOff').hidden=!on;by('firstNone').hidden=on;if(!on)first=null;videoDummy.refresh();}
 // ---- a video goes on: its last picture takes the place of the first one, and its size stays.
 const HINT=by('words').placeholder;
 function onwards(){
  const on=!!after;by('onward').hidden=!on;by('mine').hidden=by('upload').hidden=on;
  by('firstOff').title=by('firstOff').ariaLabel=on?'不接了':'拿掉這張圖';by('wordsTitle').textContent=on?'接下來發生什麼':'影片裡發生什麼';by('words').placeholder=on?'例如：她停下來，拉下帽子大笑。':HINT;
  for(const b of by('size').children)b.disabled=on;
 }
 async function goOn(v){
  const reply=await fetch('/api/videos/'+v.id+'/end.png');if(!reply.ok)throw new Error('這支影片的最後一格拿不到，請再按一次。');
  await take(await reply.blob());after=v.id;choose('size',v.size);videoDummy.restore([],5);onwards();by('words').value='';by('words').oninput();by('ask').scrollIntoView({behavior:'smooth',block:'start'});
 }
 const fromBoard=async id=>{const reply=await fetch('/image/'+id);if(!reply.ok)throw new Error('這張圖拿不到，請換一張。');await take(await reply.blob());};
 by('upload').onclick=()=>by('file').click();
 by('file').onchange=()=>{const f=by('file').files[0];by('file').value='';if(f)run(by('upload'),()=>take(f));};
 by('firstOff').onclick=()=>shown(false);
 // Every finished picture, newest first, those in the folders too. The next ones come before the end is reached.
 let lists=[],picking=0;
 const onePick=j=>{const b=make('button'),img=make('img');b.type='button';img.loading='lazy';img.src=j.result.thumb_url;img.alt='';b.setAttribute('aria-label','用這張：'+String(j.prompt||'').slice(0,40));b.append(img);b.onclick=()=>{by('pick').close();run(by('mine'),()=>fromBoard(j.id));};return b;};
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
 by('mine').onclick=()=>{picking++;lists=[{folder:'',rows:[],more:true},{folder:'any',rows:[],more:true}];by('pickGrid').replaceChildren();by('pickNone').hidden=true;by('pickMore').disabled=false;delete by('pickMore').dataset.lost;by('pick').showModal();by('pick').scrollTop=0;void pickOn();};
 by('pickClose').onclick=()=>by('pick').close();
 by('pick').onclick=e=>{if(e.target===by('pick'))by('pick').close();};

 // The sentence and the picture of a video go back into the form, to be tried in another way.
 async function back(v){
  const picture=v.picture?await fetch('/api/videos/'+v.id+'/first.png').then(r=>{if(!r.ok)throw new Error('這張圖拿不到，請換一張。');return r.blob();}):null;
  if(picture)await take(picture);else shown(false);
  by('words').value=v.words;by('words').oninput();choose('way',v.way);choose('size',v.size);videoDummy.restore(v.poses,v.seconds);by('ask').scrollIntoView({behavior:'smooth',block:'start'});
 }

 by('ask').onsubmit=e=>{e.preventDefault();run(by('go'),async()=>{
  const poses=videoDummy.get(),got=await call('/api/videos',{words:by('words').value,...(after?{after}:{picture:first}),way:chosen.way,size:chosen.size,seconds:videoDummy.seconds(),...(poses.length?{poses}:{}),reader:document.documentElement.dataset.free?chosen.readBy:'usual',helper:localStorage.getItem('noctq.helper')||null});
  if(after){shown(false);videoDummy.restore([],5);}
  await look();document.activeElement.blur();cards.get(got.id)?.box.scrollIntoView({behavior:'smooth',block:'start'});
 });};

 // ---- the videos
 const clock=s=>s>=60?Math.floor(s/60)+' 分 '+s%60+' 秒':s+' 秒';
 function state(v){
  if(v.state==='writing')return 'Qwen4 正在寫描述（'+clock(v.now)+'）';
  if(v.state==='written')return '描述寫好了。看過、改過，再做影片。';
  if(v.state==='odd')return '描述沒有照格式寫，也可能是模型不肯寫。下面是它的原文。';
  if(v.state==='line')return '排隊中，等顯示卡空出來';
  if(v.state==='drawing')return (v.which?v.which+'：':'')+(v.note||(v.steps?'正在做畫面，第 '+v.step+' / '+v.steps+' 步':'正在準備'))+'（'+clock(v.now)+'）';
  if(v.state==='done')return '做好了'+(v.lasts?'，共 '+Math.round(v.lasts)+' 秒':'')+(v.took?'，花了 '+clock(v.took):'');
  if(v.state==='stopped')return '已停止';
  return '沒有完成：'+v.error;
 }
 function build(v){
  const box=make('article','card'),at='/api/videos/'+v.id,act=(what,more)=>()=>call(at,{what,...more}),tools=make('div','row');
  if(v.state==='done'){const film=make('video');film.controls=film.loop=film.playsInline=true;film.preload='metadata';film.src=at+'/video.mp4';if(v.picture)film.poster=at+'/first.png';box.append(film);}
  else if(v.picture){const img=make('img','still');img.src=at+'/first.png';img.alt='開頭的畫面';box.append(img);}
  box.append(make('p','wish',v.words));
  const told=make('p','state '+v.state);told.setAttribute('role','status');const head=make('div','head');head.append(told);box.append(head);
  const bar=make('progress');bar.hidden=true;box.append(bar);
  let field=null;
  if(v.state==='written'){
   const label=make('label','block');label.append(make('strong','','送給 H3 的描述'));field=make('textarea');field.rows=9;field.value=v.text;label.append(field);box.append(label);
   tools.append(word('做影片',()=>act('make',{text:field.value})(),true),word('重寫',act('write')),word('直接用我的句子',act('plain')));
  }else if(v.state==='odd'){box.append(make('p','sent',v.text));tools.append(word('重寫',act('write'),true),word('直接用我的句子',act('plain')));}
  else if(v.sent){const more=make('details');more.append(make('summary','','送給 H3 的完整文字'),make('p','sent',v.sent));box.append(more);}
  if(BUSY.includes(v.state))tools.append(sign('stop','停止',()=>call(at+'/stop',{})));
  else{
   if(v.state==='done'){const save=make('a','icon');save.href=at+'/video.mp4?save=1';save.title='下載影片';save.setAttribute('aria-label','下載影片');if(v.size==='draft')tools.append(word('做成大的',act('larger'),true));tools.append(word('接著做',()=>goOn(v)));save.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+SIGNS.save+'"/></svg>';tools.append(save,sign('again','換一個種子再做一支',act('again')));}
   if(['failed','stopped'].includes(v.state))tools.append(v.text?word('再做一次',act('make'),true):word('重寫',act('write'),true),...(v.text?[]:[word('直接用我的句子',act('plain'))]));
   let sure=false;const bin=sign('bin','刪除這支影片',async()=>{if(!sure){sure=true;told.textContent='再按一次就永久刪除，不能復原。';setTimeout(()=>{sure=false;},4000);throw new Error('');}await call(at+'/delete',{});});const ends=make('div','row');ends.append(sign('edit',v.poses?.length?'放回表單':'把句子和圖放回上面，改了再做',()=>back(v)),bin);head.append(ends);
  }
  if(tools.children.length)box.append(tools);
  return {box,told,bar};
 }
 async function look(){
  clearTimeout(timer);let busy=false;
  try{
   const {videos}=await call('/api/videos'),there=new Set(videos.map(v=>v.id));
   for(const [id,card] of cards)if(!there.has(id)){card.box.remove();cards.delete(id);}
   videos.forEach((v,n)=>{
    let card=cards.get(v.id);const mark=v.state+'|'+v.words+'|'+v.text;
    if(!card||card.mark!==mark){const fresh=build(v);fresh.mark=mark;if(card)card.box.replaceWith(fresh.box);cards.set(v.id,card=fresh);card.told.textContent=state(v);}
    if(BUSY.includes(v.state)){busy=true;card.told.textContent=state(v);card.bar.hidden=v.state==='line';if(v.steps&&v.state==='drawing'){card.bar.max=v.steps;card.bar.value=v.step;}else card.bar.removeAttribute('value');}
    if(by('list').children[n]!==card.box)by('list').insertBefore(card.box,by('list').children[n]||null);
   });
  }finally{timer=setTimeout(()=>look().catch(()=>{}),busy?1500:8000);}
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)look().catch(()=>{});});
 videoDummy.init({call,picture:()=>first});
 look().catch(e=>problem(e.message));
 const from=new URLSearchParams(location.search).get('from');if(from)run(by('mine'),()=>fromBoard(from));
})();
