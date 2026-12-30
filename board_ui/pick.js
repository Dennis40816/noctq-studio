/* A window that walks through the folders of the computer that runs the workbench, and gives all pictures of one of them to whoever asked. See app/noctq_pick.py.
   noctqPick(done): done gets a list that looks like files, each with `at`, its path on the computer. No picture comes to this device but a few small previews.
   noctqPick(done,{title,start,about,at,own,left}): only a folder is wanted. about(here) says what will happen, at(here) is the path that done gets, own() is for whoever types the path, and left() is told when nothing was chosen. */
const noctqPick=(()=>{
 'use strict';
 const KEPT='noctq.pickFolder',SHOTS=12,ROWS=12; // so many previews and counts are asked for at once
 const FOLDER='M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z',DRIVE='M4 14l2.5-8h11l2.5 8v4.5H4zM4 14h16M16.5 16.3h.01',UP='M12 19V5.5M6 11.5l6-6 6 6',CLOUD='M7 18.5h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 10 4.3 4.3 0 0 0 7 18.5z',TORN='M4 5h16v14H4zM4 15l4.5-4.5 3 3 2-2L20 18M9 5l2 3-2 2';
 const make=(tag,cls='',text='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;};
 const button=(cls,press,text='')=>{const b=make('button',cls,text);b.type='button';b.onclick=press;return b;};
 const sign=path=>{const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');p.setAttribute('d',path);s.append(p);return s;};
 const dialog=make('dialog'),up=button('ghost',()=>void go(here.trail.at(-2)?.path??null)),trail=make('nav','pick-trail'),body=make('div','pick-body'),shots=make('div','pick-shots'),told=make('p','quiet'),list=make('ul','pick-list'),note=make('p'),below=make('label','pick-below'),deep=make('input'),title=make('h2'),close=button('image-preview-close',()=>dialog.close(),'×'),own=button('text-action button',()=>{const go=only.own;done=null;dialog.close();go();},'自己填路徑'),use=button('primary',take);
 {
  const head=make('div','queue-head'),way=make('div','pick-way'),foot=make('div','pick-foot');
  dialog.id='pickDialog';title.id='pickTitle';use.id='pickUse';own.id='pickOwn';dialog.setAttribute('aria-labelledby',title.id);note.setAttribute('role','status');
  close.title='關閉（Esc）';up.append(sign(UP));up.title='上一層';up.setAttribute('aria-label','上一層');trail.setAttribute('aria-label','現在的位置');
  head.append(title,close);way.append(up,trail);body.append(shots,told,list);deep.type='checkbox';deep.id='pickDeep';deep.onchange=()=>void go(here.path,false,'',deep.checked);below.append(deep,'連子資料夾一起加入');foot.append(below,note,own,use);dialog.append(head,way,body,foot);document.body.append(dialog);
 }
 let here=null,done=null,only=null,turn=0,quit=new AbortController(),walk=new AbortController(),slow=0;
 const join=(folder,name)=>{const mark=folder.includes('\\')?'\\':'/';return folder+(folder.endsWith(mark)?'':mark)+name;};
 const say=(text,failed=false)=>{clearTimeout(slow);note.textContent=text;note.className=failed?'error':'quiet';note.hidden=!text;};
 async function ask(what,sent,signal,wait=90000){
  const r=await fetch('/api/pick/'+what,{method:'POST',cache:'no-store',signal:AbortSignal.any([AbortSignal.timeout(wait),...(signal?[signal]:[])]),headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(sent)});
  if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'請再試一次。');
  return what==='preview'?r.blob():r.json();
 }
 const kept=()=>{try{return localStorage.getItem(KEPT);}catch{return null;}};
 const keep=path=>{try{if(path===null)localStorage.removeItem(KEPT);else localStorage.setItem(KEPT,path);}catch{}};
 const kinds={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};
 const asFile=p=>({name:p.name.split(/[\\/]/).pop(),size:p.size,type:kinds[p.name.split('.').pop().toLowerCase()],place:p.name,at:join(here.path,p.name)});
 // Which of them come in is the rule of an upload, see valid() in board.js.
 const fitting=()=>here?.path?here.pictures.map(asFile).filter(valid).length:0;
 function ready(on=true){
  if(only){use.disabled=!on||!here?.path;use.textContent='放在這裡';return;}
  const n=fitting();use.disabled=!on||!n;use.textContent=here?.path?'用這個資料夾（'+n+' 張）':'用這個資料夾';
 }
 function take(){const out=only?only.at(here):here.pictures.map(asFile),give=done;done=null;dialog.close();give(out);}

 // ---- one folder
 // path: null for the computer itself. first: the place of the last time, which may be gone. all: with what lies in the folders below, for this folder only.
 async function go(path,first=false,said='',all=false){
  const mine=++turn;walk.abort();walk=new AbortController();say(said);if(!said)slow=setTimeout(()=>say(all?'正在找子資料夾裡的圖…':'正在讀資料夾…'),400);ready(false);
  let out;try{out=await ask('folder',{path,...(all?{deep:true}:{})},walk.signal,all?3600000:undefined);}
  catch(e){
   if(mine!==turn)return;
   deep.checked=here?.shut!==undefined; // as it is in what is still shown
   if(first&&path!==null)return go(null,true,'上次的資料夾現在讀不到。');
   if(!here)way([]);say(reason(e,'請再試一次。'),true);ready();return;
  }
  if(mine!==turn)return;
  quit.abort();quit=new AbortController();here=out;say(said);if(!only)keep(out.path);deep.checked=all;below.hidden=!!only||!out.path||!out.folders.length;
  const by=(a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}),focused=body.contains(document.activeElement)||trail.contains(document.activeElement);
  out.pictures.sort(by);if(out.path)out.folders.sort((a,b)=>!!a.hidden-!!b.hidden||by(a,b)); // What Windows hides comes last.
  way(out.trail);strip();told.textContent=about();told.hidden=!told.textContent;
  watch.disconnect();waiting.clear();list.replaceChildren(...out.folders.map(row));body.scrollTop=0;ready();
  if(focused)(list.querySelector('button')??trail.lastElementChild).focus({preventScroll:true});
 }
 function way(steps){
  up.disabled=!here||!here.path;
  trail.replaceChildren(...[{name:'這台電腦',path:null},...steps].map(({name,path},i,all)=>{
   const b=button('',()=>void go(path));b.append(nameEnds(make('span'),name));b.title=name;if(i===all.length-1)b.setAttribute('aria-current','location');return b;
  }));
  end();wide.disconnect();wide.observe(trail);wide.observe(trail.lastElementChild);
 }
 // Where one is stays in sight, also when the phone is turned.
 const faded=()=>trail.classList.toggle('more',trail.scrollLeft>0),end=()=>{trail.scrollLeft=trail.scrollWidth;faded();},wide=new ResizeObserver(end);
 trail.onscroll=faded;
 // What the number on the button does not say.
 function about(){
  if(only)return only.about(here);
  if(!here.path)return '這些是工作台那台電腦上的資料夾。選一個放圖片的。';
  const {pictures,folders,words,others,shut}=here,n=pictures.length,away=pictures.filter(p=>p.away).length,big=pictures.filter(p=>p.size>limits.upload_mib*1048576).length;
  return [n?'':'這個資料夾裡沒有 PNG、JPG 或 WebP 圖片。',!n&&folders.length&&shut===undefined?'圖在下面的資料夾裡時，可以點進去，或勾選「連子資料夾一起加入」。':'',shut?shut+' 個子資料夾打不開，裡面的圖不會加入。':'',words?words+' 張有描述，會一起加入。':'',
   away?away+' 張還在雲端，加入時才下載。':'',big?big+' 張超過 '+limits.upload_mib+' MiB，不會加入。':'',n&&others?others+' 個不是圖片或格式不合，不會加入。':''].join('');
 }

 // ---- its pictures, in small. More of them come when somebody pushes the strip along.
 let shown=0;
 function strip(){shown=0;shots.replaceChildren();shots.scrollLeft=0;shots.hidden=!!only||!here.pictures.length;if(!only)more();}
 function more(){
  if(!here)return;
  const {signal}=quit,next=here.pictures.slice(shown,shown+SHOTS);shown+=next.length;
  for(const p of next){
   const box=make('span','pick-shot');box.title=p.name;shots.append(box);if(p.away){box.append(sign(CLOUD));continue;} // To show it would bring it down to the computer.
   const img=document.createElement('img');img.alt=p.name;img.draggable=false;img.onload=()=>URL.revokeObjectURL(img.src);
   ask('preview',{path:join(here.path,p.name)},signal).then(data=>{img.src=URL.createObjectURL(data);box.append(img);},()=>{if(!signal.aborted)box.append(sign(TORN));});
  }
  if(next.length&&shots.clientWidth&&shots.scrollWidth<=shots.clientWidth)more();
 }
 shots.onscroll=()=>{if(shots.scrollLeft+shots.clientWidth>shots.scrollWidth-300)more();};

 // ---- the folders in it. Only those that somebody sees are counted, for a drive can hold thousands.
 const waiting=new Map();let counting=false;
 function row(f){
  const line=make('li'),b=button('',()=>void go(at)),n=make('small'),at=f.path??join(here.path,f.name);
  b.append(sign(f.path&&!f.usual?DRIVE:FOLDER),nameEnds(make('span'),f.name),n);b.title=f.name;b.classList.toggle('tucked',!!f.hidden);line.append(b);
  if(!only&&(!f.path||f.usual)){line.pickAt=[at,n];watch.observe(line);}
  return line;
 }
 const watch=new IntersectionObserver(seen=>{
  for(const {target,isIntersecting} of seen)if(isIntersecting){watch.unobserve(target);waiting.set(...target.pickAt);}
  void counts();
 },{root:body,rootMargin:'200px 0px'});
 async function counts(){
  if(counting)return;counting=true;
  while(waiting.size&&dialog.open){
   const some=[...waiting].slice(0,ROWS),{signal}=quit;for(const [at] of some)waiting.delete(at);
   try{const {counts}=await ask('count',{paths:some.map(([at])=>at)},signal);some.forEach(([,n],i)=>{n.textContent=counts[i]===null?'打不開':counts[i]+' 張';});}catch{/* The folder opens all the same. */}
  }
  counting=false;
 }
 dialog.addEventListener('close',()=>{turn++;quit.abort();walk.abort();clearTimeout(slow);if(done)only?.left();}); // done is only still there when nothing was chosen.
 return (give,folder=null)=>{
  done=give;only=folder;here=null;title.textContent=only?.title??'從電腦選資料夾';close.setAttribute('aria-label','關閉'+title.textContent);own.hidden=!only;for(const part of [trail,shots,list])part.replaceChildren();shots.hidden=told.hidden=below.hidden=true;up.disabled=true;
  dialog.showModal();void go(only?only.start:kept(),true);
 };
})();
