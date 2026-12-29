'use strict';
/* What a training asks its models about every picture, what they answer, and how long it takes, see app/noctq_asked.py. For whoever looks for a fault.
   It only shows. Nothing is stopped or changed because of a mark in here. */
// BEGIN PURE
const ASKED_LONG=60; // Seconds. An answer that takes longer is worth a look.
const ASKED_NOW={wait:'在等顯示卡',engine:'在等模型程式',read:'模型正在讀',think:'模型在想',write:'模型正在寫'};
const ASKED_FAULTS=[['failed','沒有成功'],['loop','一直重複同一句'],['cut','寫到上限就停了'],['slow','超過 1 分鐘'],['again','問了不只一次']]; // The worst first.
const askedTime=s=>{const n=Math.max(0,s||0);if(n<9.95)return Math.round(n*10)/10+' 秒';const m=Math.round(n);return m<60?m+' 秒':m<3600?Math.floor(m/60)+' 分 '+String(m%60).padStart(2,'0')+' 秒':Math.floor(m/3600)+' 小時 '+Math.floor(m%3600/60)+' 分';};
const askedTook=q=>Math.max(0,(q.seconds??0)-(q.waited??0)); // Without the wait for the card: that is no fault of the model.
const askedFaults=q=>({failed:+(q.end==='failed'),loop:+!!q.loop,cut:+!!q.cut,slow:+(askedTook(q)>ASKED_LONG),again:+(q.try>1)});
// The marks of one question, for its row.
const askedMarks=q=>{const of=askedFaults(q);return ASKED_FAULTS.filter(([key])=>of[key]).map(([key,says])=>key==='again'?'第 '+q.try+' 次問':says);};
// And in whole sentences, for the question that is open.
function askedWhy(q){
 const of=askedFaults(q),says={failed:()=>'沒有成功：'+(q.wrong||'沒有說明原因'),loop:()=>'一直重複同一句：「'+q.loop[0]+'」，共 '+q.loop[1]+' 次',cut:()=>'寫到 '+q.tokens+' 個 token 的上限就停了，後面沒有寫完',slow:()=>'這一題'+(q.end?'用了 ':'已經 ')+askedTime(askedTook(q))+'，比平常久很多',
  again:()=>'這是第 '+q.try+' 次問：'+(q.why==='script'?'上一次的回答夾了簡體字':'上一次沒有成功')};
 return ASKED_FAULTS.filter(([key])=>of[key]).map(([key])=>says[key]());
}
// How many questions of each kind, for a step or a whole picture.
const askedCounts=of=>ASKED_FAULTS.filter(([key])=>of[key]>0).map(([key,says])=>of[key]+' 題'+says);
const askedSum=questions=>questions.map(askedFaults).reduce((all,one)=>Object.fromEntries(Object.keys(all).map(k=>[k,all[k]+one[k]])),{failed:0,loop:0,cut:0,slow:0,again:0});
// The questions as steps, from the first to the last. One that comes back is a step of its own, so a run that goes round can be seen.
function askedSteps(rows,now=null,work=false){
 const steps=[],times={};
 for(const q of now?[...rows,now]:rows){
  if(steps.at(-1)?.stage===q.stage)steps.at(-1).questions.push(q);
  else{times[q.stage]=(times[q.stage]??0)+1;steps.push({key:q.stage+times[q.stage],stage:q.stage,name:(q.stage||'其他')+(times[q.stage]>1?' · 第 '+times[q.stage]+' 次':''),questions:[q]});}
 }
 return steps.map((s,i)=>{
  const q=s.questions.at(-1),last=i===steps.length-1;
  return {...s,state:q===now?now.over?'halt':'now':last&&work?'now':{failed:'bad',stopped:'halt'}[q.end]??'done',seconds:s.questions.reduce((sum,x)=>sum+(x.seconds??0),0),waited:s.questions.reduce((sum,x)=>sum+(x.waited??0),0),faults:askedCounts(askedSum(s.questions))};
 });
}
const askedHeld=now=>Math.max(0,now.seconds-Math.max(0,now.since-now.at)); // Seconds since it is like this.
// What happens right now, or how it ended.
function askedState({rows,now,work,folder}){
 if(now&&!now.over)return [now.stage,ASKED_NOW[now.state]??ASKED_NOW.write,askedTime(askedHeld(now))].filter(Boolean).join(' · ');
 if(work&&folder&&!rows.length)return '在等整個資料夾的清單 · '+askedTime(folder.seconds);
 if(work)return rows.length?'正在準備下一題':'正在準備第一題';
 const last=now??rows.at(-1);
 return !last?'還沒有問過模型':last.over||last.end==='stopped'?'停在「'+last.stage+'」，沒有做完':last.end==='failed'?'最後一題沒有成功':'都問完了';
}
function askedTotal(rows,now=null){
 const all=now?[...rows,now]:rows;if(!all.length)return '';
 const sum=key=>all.reduce((n,q)=>n+(q[key]??0),0),waited=sum('waited');return '問了 '+all.length+' 題，共 '+askedTime(sum('seconds'))+(waited>=5?'，其中等顯示卡 '+askedTime(waited):'');
}
// The settings of one question, in one line.
const askedFacts=q=>[q.model,q.picture?'看了圖':'沒有附圖','上限 '+q.tokens+' token','溫度 '+(q.heat??0),q.think?'會先想'+(typeof q.think==='string'?'（'+({low:'低',medium:'中',high:'高'}[q.think]??q.think)+'）':''):'不先想',
 q.waited>=1&&'等顯示卡 '+askedTime(q.waited),q.first!=null&&'第一個字 '+askedTime(q.first),q.thought>0&&'想了約 '+q.thought+' token','全部 '+askedTime(q.seconds)].filter(Boolean).join(' · ');
// The first words of an answer, for its row.
const askedGist=(q,running)=>{if(running&&!q.said)return ASKED_NOW[q.state]??'';const line=String(q.said??'').trim().replace(/\s+/g,' ');return line?line.slice(0,80):q.end==='stopped'?'停止了，沒有回答':'沒有回答';};
// Everything about one picture as plain text. An instruction that comes again is only named.
function askedText({title,file,rows,now,rules={},state=''}){
 const marks=[],all=now?[...rows,now]:rows,out=['畫風訓練「'+title+'」'+(file?'，圖片 '+file:'，整個資料夾的清單'),state,askedTotal(rows,now)].filter(Boolean);let stage=null;
 for(const q of all){
  if(q.stage!==stage){stage=q.stage;out.push('\n======== '+(stage||'其他')+' ========');}
  const known=marks.indexOf(q.rule),number=known<0?marks.push(q.rule):known+1,why=askedWhy(q);
  out.push('\n---- 第 '+(all.indexOf(q)+1)+' 題'+(q===now&&!now.over?' · '+(ASKED_NOW[now.state]??''):q.end==='stopped'||q.over?' · 停止了':'')+' ----',new Date(q.at*1000).toLocaleTimeString('zh-TW',{hour12:false})+' · '+askedFacts(q),...why.map(w=>'注意：'+w),
   '【給模型的規則 '+number+'】'+(known<0?'\n'+(rules[q.rule]??'（沒有留下）'):'和前面的規則 '+number+' 一樣'),'【給模型的內容】\n'+q.asked,'【模型的回覆】\n'+(q.said||'（沒有）'),...q.sure?['【程式算出的把握】\n'+q.sure]:[]);
 }
 return out.join('\n');
}
// END PURE
window.noctqAsked=(()=>{
 const dialog=el('askedDialog'),body=el('askedBody'),list=el('askedList'),flow=el('askedFlow'),side=el('askedSide'),newest=el('askedNewest'),photo=el('askedPicture'),wide=matchMedia('(min-width:1440px)'),EVERY=1000,ALL='*';
 const make=(tag,cls='',text='')=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;},put=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
 const none=()=>({run:null,rows:[],rules:{},now:null,work:false,folder:null});
 let training='',file='',picture=()=>'',seen=none(),timer=0,turn=0,silent=false;
 let open=null,follow=true;const chosen=new Map(); // The number of the question that is open. follow: it is always the newest one. chosen: the steps that he opened or closed himself.
 const running=()=>seen.now&&!seen.now.over?seen.now:null,questions=()=>seen.now?[...seen.rows,seen.now]:seen.rows;
 // ---- asking. Once a second while somebody looks.
 const address=()=>'/api/training/'+encodeURIComponent(training)+'/asked'+(file?'/'+encodeURIComponent(file)+'?from='+seen.rows.length+(seen.run?'&run='+seen.run:''):'');
 async function look(){
  clearTimeout(timer);const mine=++turn;
  if(!document.hidden)try{
   const r=await fetch(address(),{cache:'no-store',signal:AbortSignal.timeout(8000)}),out=r.ok?await r.json():null;if(mine!==turn)return;
   silent=!out;if(out)take(out);else says();
  }catch{if(mine!==turn)return;silent=true;says();}
  if(dialog.open)timer=setTimeout(look,EVERY);
 }
 document.addEventListener('visibilitychange',()=>{if(dialog.open&&!document.hidden)void look();});
 function take(out){
  if(!file)return drawList(out);
  const first=!seen.known;if(!first&&out.run!==seen.run){open=null;follow=true;chosen.clear();} // Another run has begun with it.
  seen=out.run!==seen.run||!out.from?{...out,known:true}:{...out,rows:[...seen.rows.slice(0,out.from),...out.rows],rules:{...seen.rules,...out.rules},known:true};
  if(first&&!running()&&!seen.work){follow=false;if(wide.matches)open=(seen.rows.find(q=>askedMarks(q).length)??questions().at(-1))?.n??null;} // It is over. On a phone the steps come first.
  drawFlow();
 }
 // ---- the pictures
 const items=new Map();
 function drawList({pictures,folder}){
  const all=[...folder?[{...folder,file:ALL}]:[],...pictures];list.hidden=false;
  for(const [key,item] of items)if(!all.some(p=>p.file===key)){item.li.remove();items.delete(key);}
  all.forEach((p,i)=>{
   let item=items.get(p.file);
   if(!item){
    const li=make('li'),b=make('button','asked-item'),text=make('span','asked-says'),name=make('b','',p.file===ALL?'整個資料夾的清單':p.file),state=make('small'),marks=make('small','asked-warn'),time=make('span','asked-time');
    const img=p.file===ALL?make('i','asked-paper'):Object.assign(make('img'),{alt:'',loading:'lazy',src:picture(p.file)});if(p.file===ALL)setIcon(img,'','M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3').removeAttribute('title');
    b.type='button';b.onclick=()=>show(p.file);text.append(name,state,marks);b.append(img,text,time);li.append(b);items.set(p.file,item={li,state,marks,time});
   }
   item.li.classList.toggle('now',!!p.now);
   put(item.state,p.now?[p.stage,ASKED_NOW[p.now.state]].filter(Boolean).join(' · '):[p.old&&'之前的一次',p.halt&&'停在「'+p.stage+'」','問了 '+p.count+' 題'].filter(Boolean).join(' · '));put(item.marks,askedCounts(p).join('、'));put(item.time,askedTime(p.seconds));
   if(list.children[i]!==item.li)list.insertBefore(item.li,list.children[i]);
  });
  const works=pictures.filter(p=>p.now).length;put(el('askedState'),all.length?[works&&works+' 張正在問',pictures.length+' 張有紀錄'].filter(Boolean).join('，'):'還沒有問過模型。開始寫描述之後，這裡會列出每一張。');put(el('askedSum'),'');put(el('askedAlert'),'');says();
 }
 // ---- one picture: its steps, and their questions
 const steps=new Map(),rows=new Map();
 const press=(cls,tag='button')=>{const b=make(tag,cls),sign=make('i','asked-sign'),text=make('span','asked-says'),name=make('b'),told=make('small'),marks=make('small','asked-warn'),time=make('span','asked-time');b.type='button';text.append(name,told,marks);b.append(sign,text,time);return {b,sign,name,told,marks,time};};
 function stepOf(key){
  if(!steps.has(key)){const li=make('li'),head=press('asked-head'),inner=make('ol','asked-rows');head.b.onclick=()=>{chosen.set(key,inner.hidden);drawFlow();};li.append(head.b,inner);steps.set(key,{li,head,inner});}
  return steps.get(key);
 }
 function rowOf(n){
  if(!rows.has(n)){const li=make('li'),head=press('asked-row');head.b.onclick=()=>choose(n);li.append(head.b);rows.set(n,{li,head});}
  return rows.get(n);
 }
 function choose(n){
  const shut=open===n&&!wide.matches;open=shut?null:n;follow=!shut&&running()?.n===n;drawFlow();
  if(shut||follow)return;if(wide.matches)side.scrollTop=0;else rows.get(n).head.b.scrollIntoView({block:'start'});
 }
 function drawFlow(){
  const now=running(),all=questions(),list=askedSteps(seen.rows,seen.now,seen.work);flow.hidden=false;
  if(follow&&marked())follow=false;if(follow)open=now?.n??(seen.work?all.at(-1)?.n:open)??null;
  if(open!==null&&!all.some(q=>q.n===open))open=null;
  const keys=list.map(s=>s.key);for(const [key,s] of steps)if(!keys.includes(key)){s.li.remove();steps.delete(key);}
  for(const [n,r] of rows)if(!all.some(q=>q.n===n)){r.li.remove();rows.delete(n);}
  list.forEach((s,i)=>{
   const at=stepOf(s.key),opened=chosen.get(s.key)??(s.state==='now'||s.questions.some(q=>q.n===open));
   at.li.className=s.state;at.head.b.setAttribute('aria-expanded',opened);at.inner.hidden=!opened;at.head.sign.setAttribute('role','img');at.head.sign.setAttribute('aria-label',{now:'進行中',done:'做完了',bad:'沒有成功',halt:'停在這裡'}[s.state]);
   put(at.head.name,s.name);put(at.head.told,s.questions.length+' 題'+(s.waited>=5?' · 等顯示卡 '+askedTime(s.waited):''));put(at.head.marks,s.faults.join('、'));put(at.head.time,askedTime(s.seconds));
   if(opened)s.questions.forEach((q,k)=>{ // Its number is that among the questions about this picture. The run counts those of all pictures.
    const row=rowOf(q.n),live=q===now;row.li.className=live?'now':q.end==='failed'?'bad':q.end==='stopped'||q.over?'halt':'';row.head.b.setAttribute('aria-expanded',q.n===open);
    put(row.head.sign,String(all.indexOf(q)+1));put(row.head.name,askedGist(q,live));put(row.head.told,live&&q.said?ASKED_NOW[q.state]??'':q.waited>=5?'等顯示卡 '+askedTime(q.waited):'');put(row.head.marks,askedMarks(q).join('、'));put(row.head.time,askedTime(q.seconds));
    if(at.inner.children[k]!==row.li)at.inner.insertBefore(row.li,at.inner.children[k]??null);
   });
   if(flow.children[i]!==at.li)flow.insertBefore(at.li,flow.children[i]??null);
  });
  const q=all.find(x=>x.n===open);drawOne(q,q===now);
  put(el('askedState'),askedState(seen));put(el('askedSum'),askedTotal(seen.rows,seen.now));put(el('askedAlert'),now?askedMarks(now).join('、'):'');el('askedCopy').hidden=!all.length;says();
  sees();if(follow&&now)toEnd(); // The button takes room from what scrolls. So the end is looked for after it came or went.
 }
 // ---- the question that is open
 const one=make('section','asked-one'),why=make('ul','asked-why'),facts=make('p','asked-facts'),folded={rule:false,asked:true,said:true};
 one.append(why,facts);one.setAttribute('aria-label','這一題');
 function part(key,name){
  const box=make('details','asked-part fold'),head=make('summary'),title=make('span','',name),size=make('small'),text=make('p','words-text'),row=make('div','asked-line'),sign=setIcon(btn('',()=>void copy(text.textContent,'已複製「'+name+'」。'),'ghost inline-icon'),'複製：'+name.slice(3),copyPath);
  head.append(title,size);row.append(sign,text);box.append(head,row);box.open=folded[key];box.addEventListener('toggle',()=>{folded[key]=box.open;});one.append(box);
  return {box,text,fill(words,empty=''){
   const was=text.textContent,next=words||empty;box.toggleAttribute('data-none',!words);sign.hidden=!words;put(size,words?words.length.toLocaleString('en-US')+' 字':'');
   if(next===was)return;if(was&&next.startsWith(was)&&text.firstChild)text.firstChild.appendData(next.slice(was.length));else text.textContent=next; // What is marked stays marked while it grows.
  }};
 }
 const rule=part('rule','給模型的規則'),asked=part('asked','給模型的內容'),said=part('said','模型的回覆'),sure=part('sure','程式算出的把握');sure.box.open=true;
 function drawOne(q,live){
  one.hidden=!q;side.hidden=!wide.matches;el('askedHint').hidden=!!q;
  const home=wide.matches?side:q&&rows.get(q.n)?.li;if(home&&one.parentElement!==home)home.append(one);if(!home)one.remove();if(!q)return;
  const list=askedWhy(q);if(why.dataset.now!==JSON.stringify(list)){why.dataset.now=JSON.stringify(list);why.replaceChildren(...list.map(w=>make('li','',w)));}why.hidden=!list.length;
  put(facts,askedFacts(q));rule.fill(seen.rules[q.rule],'這段規則沒有留下。');asked.fill(q.asked);sure.box.hidden=!q.sure;sure.fill(q.sure??'');
  said.box.classList.toggle('live',live);
  said.fill(q.said,!live?q.end==='stopped'||q.over?'還沒有回答就停止了。':'沒有回答。':{wait:'還沒有送出去。顯示卡正在忙，輪到就會問。',engine:'還沒有送出去。模型程式沒有回應，會再試。',read:'模型正在讀，還沒有收到回覆。第一題要先載入模型，有的題目要整段寫完才看得到。',think:'模型在想，已經想了約 '+q.thought+' 個 token，還沒有開始寫。'}[q.state]??'');
 }
 // ---- the newest one. Whoever scrolls up is not pulled down again.
 const scroller=()=>wide.matches?side:body,before=new WeakMap(),marked=()=>{const s=getSelection();return !s.isCollapsed&&body.contains(s.anchorNode);}; // Nor whoever marks a text.
 function toEnd(){const box=scroller();box.scrollTop=box.scrollHeight;before.set(box,box.scrollTop);if(wide.matches){rows.get(open)?.head.b.scrollIntoView({block:'nearest'});before.set(flow,flow.scrollTop);}}
 for(const box of [body,side,flow])box.addEventListener('scroll',()=>{
  if(!file||box!==scroller()&&!(box===flow&&wide.matches))return;const at=box.scrollTop,far=box.scrollHeight-at-box.clientHeight,now=running();
  if(at<(before.get(box)??0)-1&&far>8)follow=false;else if(box!==flow&&far<8&&now&&open===now.n&&!marked())follow=true;before.set(box,at);sees();
 },{passive:true});
 const sees=()=>{newest.hidden=!file||follow||!running();};
 newest.onclick=()=>{getSelection().removeAllRanges();follow=true;drawFlow();newest.hidden=true;scroller().focus({preventScroll:true});};
 // ---- the window
 const says=()=>{const text=silent?'工作台沒有回應，正在重試':'';put(el('askedSilent'),text);el('askedSilent').hidden=!text;};
 function show(next){
  file=next;seen=none();open=null;follow=true;chosen.clear();for(const box of [body,side,flow])before.delete(box);silent=false;for(const map of [steps,rows,items])map.clear();list.replaceChildren();flow.replaceChildren();one.remove();
  list.hidden=flow.hidden=side.hidden=true;el('askedHint').hidden=true;el('askedBack').hidden=!file;el('askedCopy').hidden=true;newest.hidden=true;
  const own=file&&file!==ALL;photo.hidden=!own;if(own)photo.src=picture(file);else photo.removeAttribute('src');
  put(el('askedTitle'),!file?'問模型的過程':own?file:'整個資料夾的清單');put(el('askedState'),'正在讀取…');put(el('askedSum'),'');put(el('askedAlert'),'');says();body.scrollTop=0;dialog.dataset.view=file?'one':'all';
  if(!dialog.open)dialog.showModal();void look();
 }
 wide.addEventListener('change',()=>{if(dialog.open&&file&&seen.known)drawFlow();});
 photo.onerror=()=>{photo.hidden=true;}; // The picture was taken out of the training. What was asked about it is still there.
 setIcon(el('askedBack'),'所有圖片','M20 12H4m7-7-7 7 7 7');setIcon(el('askedCopy'),'複製整個過程',copyPath);setIcon(newest,'回到最新','M12 5v14m-6-6 6 6 6-6');
 el('askedBack').onclick=()=>{show('');body.focus({preventScroll:true});};
 el('askedCopy').onclick=()=>void copy(askedText({...seen,title:training,file:file===ALL?'':file,state:askedState(seen)}),'已複製整個過程。');
 dialog.addEventListener('close',()=>{clearTimeout(timer);turn++;});
 // of: a picture of this training, '*' for the questions about the whole folder, or nothing for the list. pictureOf(file) is the address of the small picture.
 return {open(name,of,pictureOf){training=name;picture=pictureOf;show(of??'');}};
})();
