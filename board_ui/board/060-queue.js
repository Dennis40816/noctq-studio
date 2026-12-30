// A picture that is drawn again by itself makes way, so it does not count as busy.
const occupied=()=>!!data.active&&data.active!==data.redrawing;
const isBusy=()=>!!candidates||occupied()||!!data.analyzing||reading||assisting||Date.now()<busyAfter;
// Jobs that wait for their turn. The server starts them in this order.
const lineNow=()=>data.line??[];
const joinsLine=()=>!!candidates||occupied()||!!data.analyzing||lineNow().length>0;
// Words that are cut short: a tap or Enter shows all of them, and the next one puts them back. What somebody has marked stays marked.
function unfolds(words){
 const turn=()=>{if(!words.classList.toggle('open'))words.scrollTop=0;};
 words.classList.add('unfolds');words.tabIndex=0;words.onclick=()=>{if(getSelection().isCollapsed)turn();};
 words.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();turn();}};return words;
}
const shorten=(text,size)=>{const t=String(text??'').replace(/\s+/g,' ').trim();return t.length>size?t.slice(0,size)+'…':t;};
const linedUp=()=>{const ahead=lineNow().length-1+(occupied()?1:0);toast(ahead>0?'已加入排隊，前面還有 '+ahead+' 件。':'已加入排隊。');};
async function leaveLine(ids){
 const gone=data.jobs.filter(j=>ids.includes(j.id));
 try{
  const r=await fetch('/api/unqueue',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify({ids})});
  const answer=await r.json();if(!r.ok)throw Error(answer.error||'沒有取消。');
  const last=gone[0],sent=last&&sentWords.get(last.id),box=last&&studio.box(sent?.kind??purpose(last)),here=sent&&sent.slots.every((s,i)=>s===box.slots[i])&&sent.region===box.region;
  if(here&&!box.text.trim()&&giveBack(last.id,undefined,last)){toast(ids.length>1?'已取消 '+ids.length+' 件，最後一件的提示詞已放回。':'已取消，提示詞已放回輸入框。');}
  else if(last)showNotice('已取消 '+ids.length+' 件排隊。','帶回最後一件的設定',()=>void restore(last));
 }catch(e){toastError('沒有取消排隊。'+reason(e,'請再試一次。'));}
 finally{listingTag=null;listingBody=null;void poll();}
}
// Everything that is made or waits, from the canvas and from the training page. Each one can be taken out by itself.
const queue=(()=>{
 const dialog=el('queueDialog'),list=el('queueList'),note=el('queueNote'),all=el('queueAll'),STEPS={describe:'寫描述',check:'檢查描述',cut:'去背',train:'訓練',try:'試畫'};
 let run=null,timer=0,turn=0,drawn='',said='',failed=false;
 const more=[]; // Functions of other parts of the page. Each gives rows as below: {id, title, sub, doing, src, word, act}. act takes it out.
 const post=async(path,body)=>{
  const r=await fetch(path,{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)});
  const out=await r.json().catch(()=>({}));if(!r.ok)throw Error(out.error||'沒有取消。');return out;
 };
 const training=what=>'/api/training/'+encodeURIComponent(run.name)+'/'+what;
 function rows(){
  const found=[],job=data.jobs.find(j=>j.id===data.active);
  if(job)found.push({id:'a'+job.id,doing:true,title:asked(job).trim()||'沒有文字的圖',sub:'畫圖，正在做',word:data.stop?'停止':'',act:async()=>el('emergencyStop').click()});
  if(run)found.push({id:'r'+run.key,doing:true,src:run.file&&picture(run.file),title:run.file||run.name,sub:(run.stopping?'正在停止':STEPS[run.step]+'，正在做')+(run.total>1?'，'+run.done+' / '+run.total:'')+(run.file?'，畫風「'+run.name+'」':''),
   word:run.stopping?'':'停止',act:()=>post(training('stop'),{})});
  for(const x of run?.waits??[])found.push({id:'t'+run.key+x.place,src:picture(x.file),title:x.file,sub:(STEPS[x.step]??'工作')+'，畫風「'+run.name+'」',word:'取消',place:x.place,act:()=>post(training('unqueue'),{key:run.key,places:[x.place]})});
  for(const x of lineNow())found.push({id:'c'+x.id,title:x.text.trim()||'沒有文字的圖',sub:'畫圖'+(x.count>1?'，'+x.count+' 張':''),word:'取消',job:x.id,act:()=>post('/api/unqueue',{ids:[x.id]})});
  for(const w of hardware?.lease?.waiting??[])if(!w.mine||w.task==='chat')found.push({id:'w'+w.environment+w.task+w.seconds,title:w.task==='chat'?TASK_NAMES.chat:'「'+(w.environment||'其他')+'」環境的'+(TASK_NAMES[w.task]||'工作'),sub:'在別的地方排隊，請到那裡取消'});
  for(const extra of more)found.push(...extra());
  return found.sort((a,b)=>!!b.doing-!!a.doing);
 }
 const picture=file=>'/api/training/'+encodeURIComponent(run.name)+'/picture/'+encodeURIComponent(file);
 function draw(){
  if(!dialog.open)return;
  const found=rows(),waits=found.filter(x=>!x.doing),mine=waits.filter(x=>x.act);
  note.textContent=said||(waits.length?'排隊 '+waits.length+' 件。':found.length?'沒有工作在排隊。':'現在沒有工作。');note.className=failed?'error':'quiet';
  all.hidden=mine.length<2;
  const next=JSON.stringify(found);if(next===drawn)return;drawn=next;
  const at=document.activeElement?.dataset?.row,open=new Set([...list.querySelectorAll('.unfolds.open')].map(x=>x.dataset.of));let n=0;
  list.replaceChildren(...found.map(x=>{
   const row=document.createElement('li'),words=document.createElement('div'),title=document.createElement('b'),sub=document.createElement('small');
   const mark=x.src?Object.assign(document.createElement('img'),{src:x.src,alt:''}):document.createElement('span');
   if(!x.doing)n++;if(!x.src)if(x.doing){const spin=document.createElement('i');spin.className='spin';mark.append(spin);}else mark.textContent=n;
   title.textContent=title.title=x.title;unfolds(title).dataset.of=x.id;title.classList.toggle('open',open.has(x.id));sub.textContent=x.sub;words.append(title,sub);row.append(mark,words);
   if(x.word){const b=document.createElement('button');b.type='button';b.className='text-action';b.textContent=x.word;b.dataset.row=x.id;b.setAttribute('aria-label',x.word+'：'+shorten(x.title,60));b.onclick=()=>void take(b,x.act);row.append(b);}
   return row;
  }));
  if(at!==undefined&&!list.contains(document.activeElement))([...list.querySelectorAll('button')].find(b=>b.dataset.row===at)??list.querySelector('button')??dialog.querySelector('.image-preview-close')).focus();
 }
 async function look(){
  clearTimeout(timer);const mine=++turn;
  try{const r=await fetch('/api/training',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(r.ok&&mine===turn){run=(await r.json()).run??null;}}catch{/* The next look may do better. */}
  if(mine!==turn)return;draw();if(dialog.open)timer=setTimeout(()=>void look(),2000);
 }
 async function take(button,act){
  button.disabled=true;said='';failed=false;
  try{await act();}catch(e){said='沒有取消。'+reason(e,'請再試一次。');failed=true;button.disabled=false;}
  listingTag=null;listingBody=null;await Promise.all([poll(),look()]);trainingLook();
 }
 all.onclick=()=>void take(all,async()=>{
  const waits=rows().filter(x=>!x.doing&&x.act),jobs=waits.filter(x=>x.job).map(x=>x.job),places=waits.filter(x=>x.place!==undefined).map(x=>x.place);
  const done=await Promise.allSettled([places.length&&post(training('unqueue'),{key:run.key,places}),jobs.length&&post('/api/unqueue',{ids:jobs}),...waits.filter(x=>!x.job&&x.place===undefined).map(x=>x.act())]);
  const bad=done.find(x=>x.status==='rejected');if(bad)throw bad.reason;
 }).then(()=>{all.disabled=false;});
 const open=()=>{said='';failed=false;drawn='';if(!dialog.open)dialog.showModal();draw();void look();};
 dialog.addEventListener('close',()=>{clearTimeout(timer);turn++;});
 el('lineOpen').onclick=open;el('trainLine').onclick=open;
 return {draw,join:rowsOf=>{more.push(rowsOf);}};
})();
