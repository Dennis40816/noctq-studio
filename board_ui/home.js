'use strict';
/* Home: the page where a new picture begins, and the ways between the places of the page. Read before board.js. It uses the names of board.js only when it is called.
   There are four places: home, the wall of all pictures, one picture, and a photo of one's own that is being changed. What opens over a place (the panel, a sheet, the library, a window) is none.
   Each place is a step in the history of the browser: {at, id, n: steps since home, from: the place before, top: how far the wall is scrolled, library, folder, seed, count}.
   So the way back of a phone needs no rules here, and a page that is loaded again finds the same place. */
// BEGIN PURE
// From one place to the next. was: what the history holds. to: {at, id, few} is what is shown. few: there is no wall yet, and 全部圖片 is the newest picture with a row of the others.
// push: a step forward. put: the same step with something else in it. go: steps back.
function placeStep(was,to){
 if(was.at===to.at&&(was.id??null)===(to.id??null))return null;
 const {few,...now}=to,from=was.from??'home';
 if(to.at==='home')return was.n>0?{go:-was.n}:{put:{at:'home',n:0}};
 if(was.at==='home'||was.at==='wall'&&!few)return {push:{...now,n:(was.n??0)+1,from:was.at}};
 if(to.at==='wall'&&from==='wall'&&was.n>0)return {go:-1};
 return {put:{...now,n:was.n??0,from}};
}
// Loaded again, or taken up after a sleep: the place where somebody was. Opened anew: none, which is home. The state alone does not tell it, for it is there as well when the same address is opened once more.
const placeAtStart=(kind,discarded,state)=>(discarded||kind==='reload'||kind==='back_forward')&&['home','wall','one','photo'].includes(state?.at)?state:null;
// The low row: the picture that is drawn, and then the newest one of every group. groups: families() of what is finished or drawn, newest first. ids: the series that is drawn now, which is one square.
function homeRow(groups,now,ids,places){
 const drawn=now&&groups.find(g=>g.all.some(j=>j.id===now.id)),row=now?[{id:now.id,now,job:drawn?.shown.result?drawn.shown:null}]:[];
 for(const g of groups)if(row.length<places&&g!==drawn&&g.shown.result&&!(now&&g.all.every(j=>ids.includes(j.id))))row.push({id:g.shown.id,now:null,job:g.shown});
 return row;
}
// END PURE
const noctqHome=(()=>{
 const by=id=>document.getElementById(id),PLACES=8; // The shelf that is open begins with MANY and goes on to the oldest picture. home.css shows as many of them as there is room for.
 const state=()=>history.state?.at?history.state:{at:'home',n:0},put=s=>{try{history.replaceState(s,'');}catch{}};

 // ---- the ways
 const start=placeAtStart(performance.getEntriesByType('navigation')[0]?.type,document.wasDiscarded===true,history.state);
 if(!start)put({at:'home',n:0});
 let due=false,walking=0,later=0;
 // Whatever is shown when a press is dealt with, the history follows. A way of several changes is one step.
 function note(){if(due)return;due=true;queueMicrotask(()=>{due=false;settle();});}
 function settle(){
  soon();const to=studio?.place(),was=state(),step=!walking&&to&&placeStep(was,to);if(!step)return;
  if(step.go){walking=setTimeout(()=>{walking=0;settle();},1500);history.go(step.go);return;}
  if(step.put)return put(step.put);
  if(was.at==='wall')put({...was,top:studio.top()});
  try{history.pushState(step.push,'');}catch{put(step.push);}
 }
 function stepped(){
  if(noctqPaper.stepped())return; // The text that was read over the whole screen is small again.
  const mine=walking;clearTimeout(walking);walking=0;
  if(mine)settle();else studio.goTo(state()); // The page shows already where its own step leads.
 }
 // One step back, as the way back of a phone does it.
 const from=()=>state().at==='wall'||state().from!=='wall'?'home':'wall';
 function back(){if(state().n>0)history.back();else studio.goTo({at:'home'});}
 // What belongs to the place goes into the history, for the case that the page is loaded again.
 function keep(){
  clearTimeout(later);later=0;const to=studio?.place(),was=state();if(!to)return;if(walking)return soon();
  const chosen={seed:testSeed.value,lent:noctqChain.lentNow(),count:quantity.value,usual:usualCount()}; // It belongs to the box, wherever the page is, and an older step must not bring an older choice back.
  put(placeStep(was,to)?{...was,...chosen}:{...was,...chosen,top:studio.top(),library:!by('history').hidden,set:studio.whole(),folder:noctqFolders.open()});
 }
 const soon=()=>{clearTimeout(later);later=setTimeout(keep,250);}; // Not only when the page goes: what is written then may come too late.
 // The wall comes back to where it was scrolled. Older pictures are fetched for it, until somebody scrolls.
 async function seek(top){
  const page=by('desktop');let mine=true;const stop=()=>{mine=false;};
  for(const kind of ['wheel','touchstart','pointerdown','keydown'])addEventListener(kind,stop,{once:true,passive:true,capture:true});
  for(let had=-1;mine&&studio.onWall();){
   page.scrollTop=top;const many=data.jobs.length;if(page.scrollTop>=top-4||!wallGoesOn()||many===had)break;
   had=many;if(olderBusy){had=-1;await new Promise(ok=>setTimeout(ok,120));}else await loadOlder({plain:true});if(olderRest)break;
  }
  for(const kind of ['wheel','touchstart','pointerdown','keydown'])removeEventListener(kind,stop,{capture:true});
 }

 // ---- what stands on home
 let first=false,heads='',style='',cells=[],shelf='row',most=30;const MANY=30;
 const words=j=>asked(j).replace(/\s+/g,' ').trim().slice(0,80)||kindName(j);
 // The last picture that is finished. When all of them lie in folders, the one in there.
 const last=()=>{const done=data.jobs.filter(j=>j.result&&!j.missing&&!j.archived_at);return done.find(j=>!j.folder)??done[0]??null;};
 function cell(i,key,tag,make){
  const old=cells[i];if(old?.dataset.key===key)return old;
  const e=document.createElement(tag);e.className='sq';e.dataset.key=key;if(tag==='button')e.type='button';make?.(e);
  if(old){const had=old===document.activeElement;old.replaceWith(e);if(had)e.focus({preventScroll:true});}else by('homeRow').append(e);
  return cells[i]=e;
 }
 function draw(){
  if(by('desktop').dataset.view!=='home')return;
  const known=lastBoardRead>0,now=data.jobs.find(j=>j.id===data.active&&!j.result)??null,done=last(),waits=studio.waiting();
  first=known&&!now&&!done&&!(data.folders??[]).length;by('homeLow').classList.toggle('unknown',!known);
  const head=JSON.stringify([first,!!done,waits]);
  if(head!==heads){
   heads=head;by('homeOn').hidden=first&&!waits;by('homeTry').hidden=!first||!!waits;by('homeOn').disabled=!done&&!waits;
   by('homeOn').querySelector('b').hidden=!waits;by('homeOn').lastChild.textContent=waits||'接著改';by('homeOn').title=waits?'接著寫':'改最後畫好的那張';
   by('homeAll').replaceChildren();named(by('homeAll'),first?'全部範例':'全部圖片',first?'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z':'M4 5h9v14H4zM16 5h4v6h-4zM16 14h4v5h-4z',first?'全部範例':'全部圖片');
  }
  const groups=families(data.jobs.filter(j=>j===now||j.result&&!j.missing&&!j.archived_at&&!j.folder),data.families??{});
  const row=first?[]:homeRow(groups,now,data.batch?.ids??[],shelf==='open'?most:PLACES),places=shelf==='open'?Math.max(PLACES,first?looks.length:row.length):PLACES;
  while(cells.length>places)cells.pop().remove();
  for(let i=0;i<places;i++){
   if(first&&looks[i]){const x=looks[i];cell(i,'s:'+x.id,'button',b=>{b.title=x.name;b.setAttribute('aria-label','用「'+x.name+'」畫畫看');b.append(picture('/static/style-'+x.id+'.jpg'));b.onclick=()=>borrow(x);});continue;}
   const one=row[i];if(!one){cell(i,'none','span');continue;}
   const {job,now:run}=one,fresh=!run&&noctqWall.fresh(job);
   const does=run&&doing(run),writes=does?.pen>=0;
   const many=!run||data.batch?.current!==run.id||data.batch.total<2?'':writes?does.of&&does.pen+1+' / '+data.batch.total:data.batch.ids.length+' / '+data.batch.total; // Which one of a series it is, or whose words are written.
   const group=groups.find(f=>f.shown.id===one.id),parts=!run&&group?.size>1?coverFor(group):[];
   const e=cell(i,JSON.stringify([one.id,!!run,job?.result.url,fresh,many,writes,parts.map(x=>x.id)]),'button',b=>{
    b.dataset.job=one.id;b.classList.toggle('run',!!run);b.classList.toggle('new',fresh);b.title=brief(words(run??job));b.setAttribute('aria-label',(writes?does.says+'：':run?'正在畫'+(many&&'第 '+many.replace(' / ',' 張，共 ')+' 張')+'：':fresh?'剛畫好：':'')+words(run??job));
    if(parts.length>1)b.append(cutCover(parts,null,result=>result.thumb_url));else if(job){const img=picture('');setThumb(img,job.result.thumb_url,job.result.url);showClear(img,job.result);b.append(img);}if(run){if(many){const of=document.createElement('b');of.className='cell-number';of.textContent=many;b.append(of);}b.append(document.createElement('span'));}
    b.onclick=()=>{const j=data.jobs.find(x=>x.id===one.id);if(j)studio.open(j,b);};
   });
   if(run){const part=run.total>0?run.step/run.total:0,far=part?Math.round(part*100)+'%':writes?'補寫':'…';e.style.setProperty('--done',part);if(e.lastChild.textContent!==far)e.lastChild.textContent=far;}
  }
 }
 // More of them before the end of the open shelf is reached.
 function asks(){
  const row=by('homeRow');if(shelf!=='open'||first||!studio?.home()||row.scrollHeight-row.scrollTop-row.clientHeight>row.clientHeight)return;
  if(cells.filter(c=>c.dataset.key!=='none').length>=most){most+=MANY;draw();asks();}else if(olderComes())void loadOlder({plain:true});
 }
 // ---- the shelf: folded to its heading, one row, or open. A finger takes it one step further, and so does the bar.
 const STEPS=['fold','row','open'],SAYS={fold:'顯示圖庫',row:'展開圖庫',open:'收起圖庫'};
 function setShelf(to){
  shelf=STEPS.includes(to)?to:'row';most=MANY;by('desktop').dataset.shelf=shelf;const b=by('lowGrip');b.title=SAYS[shelf];b.setAttribute('aria-label',SAYS[shelf]);b.setAttribute('aria-expanded',String(shelf!=='fold'));
  try{localStorage.setItem('noctq.shelf',shelf==='fold'?'fold':'row');}catch{} // An open one would hide the words of the next visit.
  by('homeRow').scrollTop=0;draw();asks();
 }
 function wireShelf(){
  const low=by('homeLow'),row=by('homeRow');let from=null,moved=false;
  let kept='row';try{kept=localStorage.getItem('noctq.shelf')??'row';}catch{}setShelf(kept);
  row.addEventListener('scroll',asks,{passive:true});
  by('lowGrip').onclick=()=>setShelf(shelf==='row'?'open':'row');
  low.addEventListener('touchstart',e=>{moved=false;from=e.touches.length===1&&matchMedia('(max-width:959px) and (min-height:501px)').matches?{x:e.touches[0].clientX,y:e.touches[0].clientY,list:shelf==='open'&&row.contains(e.target)}:null;},{passive:true});
  low.addEventListener('touchmove',e=>{
   if(!from)return;const x=e.touches[0].clientX-from.x,y=e.touches[0].clientY-from.y;
   if(from.list&&(y<0||row.scrollTop>0)){from=null;return;} // The open shelf scrolls. At its beginning a pull closes it.
   if(Math.abs(y)>6&&e.cancelable)e.preventDefault();
   if(Math.abs(y)<36||Math.abs(x)>Math.abs(y))return;
   const next=STEPS[STEPS.indexOf(shelf)+(y<0?1:-1)];moved=true;from.y=e.touches[0].clientY;if(next){setShelf(next);from.list=false;}
   if(!next||next==='row')from=null; // One stop on the way.
  },{passive:false});
  low.addEventListener('click',e=>{if(moved){moved=false;e.preventDefault();e.stopPropagation();}},true); // A finger that moved the shelf presses nothing.
 }
 const picture=src=>{const img=document.createElement('img');img.alt='';img.draggable=false;if(src)img.src=src;return img;};
 // The style of the next picture, one press away. The button of the settings does not name it here.
 function dress(){
  const b=by('homeArt'),name=artNow()?.name??'',at=artUse().key,src=!name?'':at.startsWith('s:')?'/static/style-'+at.slice(2)+'.jpg':lookCover(at)??'',key=name+'\n'+src;b.hidden=by('artMenu').hidden;if(key===style)return;style=key;
  b.replaceChildren();const says=name?'畫風：'+name:'畫風';b.classList.toggle('changed',!!name);
  if(src)b.append(picture(src));else{setIcon(b,says,'M12 3.500a8.500 8.500 0 1 0 0 17c1.500 0 2-1 1.600-2.200-.500-1.500.400-2.800 2-2.800h2c1.700 0 2.900-1.300 2.900-3C20.500 7.300 16.700 3.500 12 3.500zM7.800 12.500v.01M9.500 8.300v.01M14.300 7.800v.01');}
  b.title=name?'畫風：'+brief(name,11):'畫風';b.setAttribute('aria-label',says);b.append(nameEnds(document.createElement('span'),name||'畫風'));
 }
 // A sample of a style: its sentence and its style go into the box.
 function borrow(x){samples(false);setArt({key:'s:'+x.id,values:{}});takeExample('一隻紅狐狸坐在秋天的森林裡');}
 // All of them, large and with their names.
 function samples(on){
  const box=by('samples');if(box.hidden!==on)return;
  if(on&&!box.children.length){
   const say=document.createElement('p');say.textContent='寫一句話，就畫成一張圖。也可以先借一張來試。';
   box.append(say,...looks.map(x=>{const b=btn('',()=>borrow(x),'example'),img=picture('/static/style-'+x.id+'.jpg'),name=document.createElement('span');img.loading='lazy';name.textContent=x.name;b.append(img,name);b.setAttribute('aria-label','用「'+x.name+'」畫畫看');return b;}));
  }
  box.hidden=!on;if(on){box.scrollTop=0;box.focus({preventScroll:true});}else by('homeAll').focus({preventScroll:true});
 }

 // The ways that are used most, as small signs at the upper left. Each one is the button of the menu behind the round button, so there is one of everything.
 function signs(){
  for(const id of ['historyToggle','talkOpen','wayTrain','settingsOpen']){
   const own=by(id),name=own.querySelector('span').textContent,b=document.createElement('button');
   b.type='button';b.dataset.way=id;b.title=name;b.setAttribute('aria-label',name);b.append(own.querySelector('svg').cloneNode(true));b.onclick=()=>own.click();
   for(const what of ['aria-controls','aria-haspopup'])if(own.hasAttribute(what))b.setAttribute(what,own.getAttribute(what));
   const same=()=>{b.hidden=own.hidden;b.classList.toggle('calls',own.matches('.news,.warned'));if(own.hasAttribute('aria-expanded'))b.setAttribute('aria-expanded',own.getAttribute('aria-expanded'));};
   new MutationObserver(same).observe(own,{attributes:true,attributeFilter:['hidden','class','aria-expanded']});same();by('homeWays').append(b);
  }
  if(document.documentElement.dataset.video){ // A page of its own, and only where the model for it is.
   const b=document.createElement('button');b.type='button';b.dataset.way='video';b.title='影片';b.setAttribute('aria-label','影片');
   b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.500" y="5.500" width="17" height="13" rx="3"/><path d="M10.500 9.500v5l4-2.500z"/></svg>';b.onclick=()=>location.assign('/video');by('homeWays').append(b);
  }
 }

 // ---- what lies on home. A press beside it puts it away and does nothing else. A page of the settings goes first.
 let beside=null,stylesOpen=false;
 function pressed(e){
  beside=null;stylesOpen=by('form').classList.contains('direct')&&by('homeArt').contains(e.target);if(document.querySelector('dialog[open]'))return;
  if(studio.home()&&!by('samples').hidden&&!by('samples').contains(e.target)&&!e.target.closest('#isle,#toast'))beside=()=>samples(false);
  else if(e.target===by('setShade')){const page=pops.some(p=>p.open)&&!by('form').classList.contains('direct');beside=()=>{if(!page)openSet(false);};}
 }
 // The keyboard: only the title and the box stay, directly above it.
 const look=()=>by('desktop').classList.toggle('typing',studio.home()&&(island?.keyed()??false));

 // board.js calls it when it is there.
 function wire(){
  signs();wireShelf();
  addEventListener('popstate',stepped);addEventListener('pagehide',keep);document.addEventListener('visibilitychange',()=>{if(document.hidden)keep();});
  document.addEventListener('pointerdown',pressed,true);
  addEventListener('click',e=>{const go=beside;beside=null;if(go&&e.detail){e.preventDefault();e.stopImmediatePropagation();go();}},true);
  for(const kind of ['focusin','focusout'])document.addEventListener(kind,()=>setTimeout(look));addEventListener('resize',()=>{look();setTimeout(look);});window.visualViewport?.addEventListener('resize',look);
  by('homeOn').onclick=()=>studio.goOn();by('homeAll').onclick=()=>{if(first)samples(true);else studio.toAll();};
  by('setGo').onclick=()=>{openSet(false);if(!submit.disabled)submit.click();};by('setOk').onclick=()=>openSet(false);
  // The styles directly, without the settings around them. Whatever closes them leads to home.
  const form=by('form'),menu=by('artMenu');
  by('homeArt').onclick=()=>{if(stylesOpen){stylesOpen=false;openSet(false);return;}if(finger.matches)prompt.blur();openSet(true);form.classList.add('direct');menu.open=true;by('homeArt').setAttribute('aria-expanded','true');(menu.querySelector('input:checked')??menu.querySelector('.sheet-back')).focus({preventScroll:true});};
  const shut=()=>{if(!form.classList.contains('direct'))return;form.classList.remove('direct');by('homeArt').setAttribute('aria-expanded','false');openSet(false);if(!document.querySelector('dialog[open]')&&(!document.activeElement||document.activeElement===document.body||!document.activeElement.checkVisibility()))if(finger.matches)by('homeArt').focus({preventScroll:true});else studio.rest();};
  menu.addEventListener('toggle',()=>{if(!menu.open)shut();});new MutationObserver(()=>{if(by('setBox').hidden){menu.open=false;shut();}}).observe(by('setBox'),{attributes:true,attributeFilter:['hidden']});
  for(const kind of ['click','input','change'])addEventListener(kind,soon);by('desktop').addEventListener('scroll',soon,{passive:true});new MutationObserver(soon).observe(by('history'),{attributes:true,attributeFilter:['hidden']});
 }
 return Object.freeze({start,note,back,from,keep,seek,draw,dress,samples,last,look,wire,asks});
})();
