/* Who is in front. Where things of a new picture overlap there is one place with a number, and the person puts them in order, from front to back.
   The sentences about it are written here and not by a model: a model that decides the order is often wrong. The writer gets them with the request, and keeps them. */
const noctqPlaces=(()=>{
 'use strict';
 // BEGIN PURE
 // A place: {things:[{name,how,seen}]}, from front to back. how: what the thing before it does to this one: 'part' of it can be seen, 'all' of it is hidden, or it is 'inside'. seen: what of it can still be seen.
 const HOW=['part','all','inside'];
 const tidy=v=>typeof v==='string'?v.trim().replace(/\s+/g,' ').replace(/[。.，,；;]+$/,''):'';
 const listed=v=>Array.isArray(v)?v:[],named=r=>listed(r?.things).filter(t=>tidy(t?.name));
 const whole=rows=>listed(rows).map(r=>{
  const names=new Set(),things=named(r).filter(t=>!names.has(tidy(t.name))&&names.add(tidy(t.name)));
  return {things:things.map((t,n)=>({name:tidy(t.name),how:n&&HOW.includes(t.how)?t.how:'part',seen:n&&t.how!=='all'?tidy(t.seen):''}))};
 }).filter(r=>r.things.length>1);
 // Each thing with the one right in front of it. These are the sentences that were measured.
 const pairs=rows=>whole(rows).flatMap(({things})=>things.slice(1).map((t,n)=>({front:things[n].name,back:t.name,how:t.how,seen:t.seen})));
 function lines(rows){
  const all=pairs(rows),behind=new Set(all.map(r=>r.back)),first=[...new Set(all.map(r=>r.front).filter(x=>!behind.has(x)))];
  return (first.length===1?`最靠近觀看者的是${first[0]}，整個都看得到。`:'')+all.map(({front,back,how,seen})=>
   (how==='inside'?`${front}的裡面是${back}。`:`${front}在${back}的前面。`)
   +(how==='all'?`${back}被${front}整個擋住，不畫出來。`:seen?`${back}有一部分被${front}擋住，只看得到${seen}，被擋住的部分不畫出來。`:'')).join('');
 }
 // The request with the sentences behind it.
 const withLines=(text,rows)=>{const said=lines(rows);return said&&text?text.replace(/[。.]+$/,'')+'。\n'+said:text;};
 // What was found goes behind what is there. Things that somebody put in order already stay as they are: two of them do not come again.
 const joined=(rows,found)=>{
  const kept=rows.filter(r=>named(r).length),has=whole(kept).map(r=>new Set(r.things.map(t=>t.name)));
  return [...kept,...whole(found).filter(r=>!has.some(names=>r.things.filter(t=>names.has(t.name)).length>1))];
 };
 // One thing comes one step nearer. How much is hidden was said of the place behind another, so it stays with the place, and what can be seen of the two is not known any more.
 const nearer=(things,n)=>{const next=things.map(t=>({...t}));if(!(n>0&&n<next.length))return next;[next[n-1].name,next[n].name]=[next[n].name,next[n-1].name];next[n-1].seen=next[n].seen='';if(next[n+1])next[n+1].seen='';return next;};
 const mark=n=>n<20?String.fromCharCode(0x2460+n):String(n+1);
 // END PURE
 let rows=[],finding=null;
 const now=()=>read(rows),many=()=>whole(rows).length;
 const empty=()=>({name:'',how:'part',seen:''});
 const read=v=>listed(v).filter(r=>Array.isArray(r?.things)).map(r=>({things:r.things.filter(t=>t&&typeof t==='object').map(t=>({name:String(t.name??''),how:HOW.includes(t.how)?t.how:'part',seen:String(t.seen??'')}))}));
 // To put them there without a change of the draft: another sentence came into the box.
 function put(v){rows=read(v);draw();}
 function change(next,list=true){touchComposer();rows=next;say();if(list)fill();count();save();planAhead();}
 const sent=text=>usesText()&&intent!=='style'?withLines(text,rows):text;
 function say(){
  const n=many();el('placesSay').textContent=n?'排好 '+n+' 處':'誰在前面，沒有排';el('placesOpen').classList.toggle('chosen',!!n);
  el('placesRow').hidden=!usesText()||intent==='style';
  const said=lines(rows);el('placesWords').hidden=!said;el('placesText').textContent=said;el('placesClear').hidden=!rows.length;
  el('placesHint').textContent=finding?'':rows.length?'每一處由前到後排。按 ↑ 往前移。':'東西疊在一起時，先說好誰在前面，畫出來比較準。';
 }
 function field(value,name,hint,change){
  const input=document.createElement('input');
  input.type='text';input.value=value;input.placeholder=hint;input.autocomplete='off';input.enterKeyHint='done';input.setAttribute('aria-label',name);input.oninput=()=>change(input.value);return input;
 }
 const SAYS=[['part','露出一部分'],['all','完全擋住'],['inside','在它裡面']];
 function thing(r,t,n,at){
  const li=document.createElement('li'),where=document.createElement('span'),end=r.things.length-1,which=at+'第 '+(n+1)+' 件';
  where.className='place-where';where.textContent=!n?'前':n===end?'後':'中';
  li.append(where,field(t.name,which+'的名稱',!n?'例：花瓶':'例：檸檬',v=>{t.name=v;change(rows,false);}));
  if(!n)return li;
  const up=btn('',()=>{r.things=nearer(r.things,n);change(rows);},'button place-up');setIcon(up,which+'往前移','M12 19V5M6 11l6-6 6 6');li.append(up);
  const how=document.createElement('select');how.setAttribute('aria-label',which+'被前一件擋住多少');how.append(...SAYS.map(([key,says])=>new Option(says,key)));how.value=t.how;how.onchange=()=>{t.how=how.value;change(rows);};
  li.append(how);
  if(t.how!=='all')li.append(field(t.seen,which+'還看得到什麼','看得到哪裡，可不寫',v=>{t.seen=v;change(rows,false);}));
  return li;
 }
 function card(r,n){
  const li=document.createElement('li'),head=document.createElement('div'),number=document.createElement('b'),at='第 '+(n+1)+' 處',drop=btn('×',()=>change(rows.filter(x=>x!==r)),'icon'),things=document.createElement('ol');
  number.textContent=mark(n);number.setAttribute('aria-label',at);drop.setAttribute('aria-label','拿掉'+at);
  head.className='place-head';head.append(number,drop);things.className='place-things';things.append(...r.things.map((t,k)=>thing(r,t,k,at)));
  const more=btn('再加一件',()=>{r.things.push(empty());change(rows);if(caret())el('placesList').children[n].querySelector('.place-things>li:last-child>input').focus();},'text-action place-more');
  li.append(head,things,more);return li;
 }
 function fill(){el('placesList').replaceChildren(...rows.map(card));}
 function draw(){say();if(el('placesDialog').open)fill();}
 // The large model finds them, also for somebody who lets the small one write: that one names other things and turns the order round.
 async function find(){
  if(finding){finding.abort();return;}
  const text=prompt.value.trim(),status=el('placesState');if(!text){status.textContent='先寫想畫什麼。';return;}
  const mine=finding=new AbortController(),button=el('placesFind');let began=performance.now();button.textContent='停止'; // began: when its turn came.
  const tick=()=>{const who=data.vision?.waits;if(who)began=performance.now();const words=inLine(who,'正在從句子找… '+Math.round((performance.now()-began)/1000)+' 秒');if(status.textContent!==words)status.textContent=words;};tick();say();const clock=setInterval(tick,1000);
  try{
   const r=await fetch('/api/places',{method:'POST',signal:AbortSignal.any([mine.signal,patience(slowHelper()||!quickest?100000:360000)]),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(slowHelper()||!quickest?withHelper({text}):{text,helper:quickest})});
   const got=await r.json();if(!r.ok)throw Error(got.error??'沒有找完。');
   if(prompt.value.trim()!==text){status.textContent='句子改過了，請再找一次。';return;}
   const next=joined(rows,got.places),more=next.length-rows.filter(r=>named(r).length).length;
   status.textContent=more?'找到 '+more+' 處，看一下前後對不對。':rows.length?'沒有找到別的。':'這句話裡沒有明顯疊在一起的東西。可以自己加。';
   if(more)change(next);
  }catch(e){status.textContent=mine.signal.aborted?'已停止。':reason(e,'沒有找完，請再試一次。');}
  finally{clearInterval(clock);finding=null;button.textContent='從句子找';say();}
 }
 function open(){el('placesState').textContent='';say();fill();el('placesDialog').showModal();el('placesDialog').scrollTop=0;}
 function wire(){
  el('placesOpen').onclick=open;el('placesFind').onclick=()=>void find();
  el('placesAdd').onclick=()=>{change([...rows,{things:[empty(),empty()]}]);const last=el('placesList').lastElementChild;last.scrollIntoView({block:'nearest'});if(caret())last.querySelector('input').focus();};
  el('placesClear').onclick=()=>{const before=now();change([]);el('placesState').textContent='';toast('已拿掉全部前後順序。',()=>change(before));};
  el('placesDialog').addEventListener('close',()=>{finding?.abort();if(el('placesDialog').contains(el('toast')))document.body.append(el('toast'));const full=rows.filter(r=>named(r).length).map(r=>({things:named(r)}));if(JSON.stringify(full)!==JSON.stringify(rows))change(full);});
  say();
 }
 return {lines,withLines,joined,whole,pairs,now,count:many,put,sent,draw:say,wire,open};
})();
