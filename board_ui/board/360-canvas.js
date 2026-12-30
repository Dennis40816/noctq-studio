function createStudio(){
 const desktop=el('desktop'),history=el('history'),info=el('info'),glow=el('glowImage');
 const frame=el('canvasFrame'),photo=el('canvasPhoto'),zoom=wireCanvasZoom(frame,photo,el('canvasZoom'),[],{away:()=>narrow.matches,size:()=>reduced()?shownOne()?.size:null,grown:()=>void whole()});
 // of: the picture that stands on the canvas. A phone may show it with fewer pixels, see viewOf().
 const shownOne=()=>resultView?job?.result:job?null:slots[0]?.result,reduced=()=>!!photo.dataset.of&&photo.getAttribute('src')!==photo.dataset.of,trueSize=()=>reduced()&&shownOne()?.size||[photo.naturalWidth,photo.naturalHeight];
 // Enlarged it is the picture itself. The smaller one stays until all of that has come.
 let bringing='';
 async function whole(){
  const src=photo.dataset.of,image=new Image();if(!reduced()||bringing===src)return;
  bringing=src;image.src=src;await image.decode().catch(()=>{});if(bringing===src)bringing='';
  if(image.naturalWidth&&reduced()&&photo.dataset.of===src)photo.src=src;
 }
 const report=el('styleAnswer'),reader=el('reader'),toggle=el('viewReport'),reveal=el('canvasInfo');
 let job=null,resultView=false,checkedPair=null,landed=null,making=false;
 // home: a new picture is begun, see home.js. coming: the place that a page which was loaded again still waits for.
 const start=noctqHome.start;let coming=start&&!['home','photo'].includes(start.at)?start:null,home=!coming,settled=false;
 // Two sentences can wait, and they never mix: one for a new picture, which home has in its box, and a change, which every other place has there.
 // aside: the one that is not in the box, with all that belongs to it. What is chosen for every picture (ratio, number, quality, writing, seed) is common to both.
 // One that came from another device while it was not in the box brings its own choices (keeps, commons). Whoever goes to it gets them, and gets his own back on the way back. foreign: which of the two it is.
 const EMPTY={text:'',written:null,slots:[null,null],previous:null,pin:null,region:null,regionWaits:null,says:'',reach:true,role:'',size:'',backdrop:'',intent:'edit',adoptedStyle:'',wants:null,back:null,keeps:false,foreign:false,commons:null};
 let foreign=false;
 let aside={...EMPTY,kind:home?'change':'new',revision:0};
 const kind=()=>aside.kind==='new'?'change':'new';
 const pack=()=>({kind:kind(),text:prompt.value,written,slots:[...slots],previous,pin,region:regionFile,regionWaits,says:el('regionStatus').textContent,reach:el('regionReach').checked,role:window.noctqRole?.value??'',size:size.value,backdrop,intent,adoptedStyle,wants:awayBase,back:wordsBack,keeps:false,foreign,commons:null,revision:composerRevision});
 const box=of=>of===undefined||of===aside.kind?aside:pack();
 const common=()=>({art,artPicked,artBefore,preset:wantedPreset,aspect:wantedAspect,allSteps,negative:wantedNegative,lengths:{...lengths},writes:{...writes},vary:varyWords.checked,seed:testSeed.value,count:quantity.value});
 function setCommon(c){
  art=c.art;artPicked=c.artPicked;artBefore=c.artBefore;wantedPreset=c.preset;wantedAspect=c.aspect;const at=size.value;renderChoices();size.value=at;allSteps=c.allSteps;wantedNegative=c.negative;lengths={...c.lengths};writes={...c.writes};varyWords.checked=c.vary;
  if(testSeed.value!==c.seed){testSeed.value=c.seed;renderSeed();}quantity.value=c.count;controls(true);
 }
 const unsent=d=>!!(d.text.trim()||ownPhoto(d.slots[0])||d.region||d.regionWaits||d.size||d.adoptedStyle.trim());
 // Puts one of them into the box. The style of a picture is put on and taken off with it.
 // unsaid: that happened on the way, so it is told when somebody begins to change the picture.
 let unsaid=false;
 function unpack(d){
  const read=reportSlot,from=d.previous?.id??d.wants?.id,j=from&&data.jobs.find(x=>x.id===from&&x.result);reportSlot=null; // An analysis took a while, so it is not thrown away.
  intent='edit';clearRefs(true);intent=d.intent;adoptedStyle=d.adoptedStyle;
  const [base,second]=d.slots;
  if(base){setSlot(0,base.file,base.label,base.url,true,null,base);if(ownPhoto(base))layAside();else if(j)wearLook(j);}else if(j&&!d.wants?.parts&&!quietly)draftBox.base(j,null,d.wants?.shut===undefined?undefined:d.wants.shut&&!!j.folder);
  if(second)setSlot(1,second.file,second.label,second.url,true,null,second);
  if(base)previous=d.previous;pin=d.pin;awayBase=slots[0]?null:d.wants;
  if(d.region||d.regionWaits){regionFile=d.region;regionWaits=d.regionWaits;el('regionClear').hidden=false;}el('regionStatus').textContent=d.says||'只重畫選起來的地方。';el('regionReach').checked=d.reach;
  if(window.noctqRole&&window.noctqRole.value!==d.role){window.noctqRole.value=d.role;window.noctqRefreshRoles?.();}foreign=d.foreign;
  prompt.value=d.text;written=d.written;wordsBack=d.back;backdrop=d.backdrop;controls(true);if(d.size){size.value=d.size;controls(true);}
  reportSlot=read;composerRevision=d.revision||++revisions;count();unsaid=!!slots[0]?.url&&!(d.text.trim()||d.region||d.size||d.backdrop)&&!!(art.key||artBefore);
 }
 function swap(to){
  if(aside.kind!==to)return;const next=aside,lent=next.keeps;draftBox?.look();dropAhead();
  const out=pack();aside={...out,commons:common(),keeps:lent&&(out.kind==='new'||unsent(out))};unpack(next);if(lent)setCommon(next.commons);draftBox?.turned();
 }
 // Does something with a sentence, wherever it is. The one that is not in the box is there for that moment, and nobody sees it: no picture opens, and the cursor stays where it is.
 // came: another device wrote it, so it brings its own choices. over: it was sent or cleared there.
 function inBox(of,job,{came=false,over=false}={}){
  if(of===kind()){if(came)foreign=true;return job();}
  if(quietly)return job();
  const next=aside,own=common(),told=unsaid,area=el('regionStatus').textContent,here=document.activeElement===prompt,from=prompt.selectionStart,to=prompt.selectionEnd,top=prompt.scrollTop;
  quietly=true;aside=pack();const live=aside;
  try{
   unpack(next);if(next.keeps)setCommon(next.commons);
   try{return job();}
   finally{
    const now=pack();aside={...now,...(came?{commons:common(),keeps:true,foreign:true}:over?{commons:next.keeps&&live.foreign?common():null,keeps:next.keeps&&live.foreign,foreign:false}:{commons:next.commons,keeps:next.keeps,foreign:next.foreign})};
    unpack(live);size.value=live.size;setCommon(own);unsaid=told;el('regionStatus').textContent=area;if(here)prompt.setSelectionRange(from,to);prompt.scrollTop=top;
   }
  }finally{quietly=false;count();save();renderNext();renderReel();}
 }
 // The same sentence, with something of it that arrived only now.
 function amend(change){aside={...aside,...change};renderNext();renderReel();noctqShared.touched();}
 // Something else for the one that is not in the box.
 function lay(change){aside={...aside,...change,revision:++revisions};renderNext();renderReel();}
 function leaveHome(){if(!home)return;if(finger.matches)prompt.blur();el('wideDone').click();openSet(false);noctqHome.samples(false);home=false;swap('change');}
 // Home, with its own sentence. focus: somebody pressed for it, so the keyboard of a phone may come.
 function toHome(focus=false){
  coming=null;desktop.classList.remove('coming');openHistory(false);openInfo(false);openMore(false);about.close();report.hidden=true;el('deeds').open=false;if(making)el('wideDone').click();openSet(false);
  home=true;making=writing=wall=refsOpen=false;abreast=watched='';job=landed=null;resultView=false;swap('new');planAhead();zoom.reset();paint(false);foldRefs();desktop.scrollTop=0;save();
  if(focus&&(!finger.matches||isField(document.activeElement)))HTMLElement.prototype.focus.call(prompt,{preventScroll:true});else if(finger.matches)prompt.blur();else settle();
  noctqHome.look();
 }
 // Where words of a kind have their box. A change without a picture on the screen begins among the pictures.
 function goFor(to){if(to==='new'){if(!home)toHome();}else if(home){leaveHome();wall=true;job=newest();}}
 // The picture that the change in the box is about.
 function toBase(){const j=previous&&data.jobs.find(x=>x.id===previous.id&&x.result);wall=false;abreast='';job=ownPhoto(slots[0])||slots[0]?.shut?null:j??null;zoom.reset();paint(!!job);}
 // On from home: the picture that a sentence waits for, or the last one. back: the picture that was left, also without a sentence.
 function goOn(back=false){
  if(back&&aside.slots[0]||aside.text.trim()||ownPhoto(aside.slots[0])){leaveHome();if(!slots[0]&&awayBase?.gone)return homeless();toBase();caret();return;}
  if(noctqApart.last()){leaveHome();backTo(noctqApart.last()[0]);return;}
  const j=noctqHome.last();if(j){show(j);begin();}
 }
 // The words go along to home. The picture stays aside, unless it was taken away.
 function toNew(drop=false){
  const words=prompt.value,mark=written,look=drop&&intent==='style'?adoptedStyle:'';toHome(!drop);
  if(!drop&&words.trim()&&prompt.value.trim()){toast('這句留在那張圖。這裡是還沒送出的新圖。',()=>{aside={...aside,text:'',written:null,back:null};putWords(words,mark);renderNext();save();},'改用那句');return;} // Both have their own words, so both stay where they are.
  if(words.trim()&&!prompt.value.trim())draftBox.move('change','new');
  if(drop)aside={...EMPTY,kind:'change',revision:++revisions};
  if(look){intent='style';adoptedStyle=look;controls(true);}
  if(words.trim()){
   const had=prompt.value,hadMark=written;if(!drop)aside={...aside,text:'',written:null,back:null};
   putWords(words,mark);if(!had.trim())wordsBack=null;
   if(!drop)toast('這句改成畫新的。',()=>{const now=prompt.value,by=written;if(!had.trim())draftBox.move('new','change');putWords(had,hadMark);wordsBack=null;goOn(true);if(now.trim()){putWords(now,by);wordsBack=null;}fitWriting();},'回去改這張');
  }
  fitWriting();renderNext();save();
 }
 // The base picture is gone, so the words are for a new one. What only a base picture can use is told.
 function homeless(){
  const away=awayBase,more=[away?.parts?.pictures?.[1]&&'第二張圖',away?.parts?.area?.mask&&'選區'].filter(Boolean);toNew(true);
  if(away)showNotice('原本的底圖不在了，這句改成畫新的。'+(more.length?more.join('和')+'用不到，先拿掉了。':''));caret();
 }
 // A photo comes in on home: the words go along to it. A change that waited is one press away.
 function carry(){
  if(!home)return false;draftBox.look();const was={...aside,row:draftBox.of('change').shelve()},words=pack();noctqApart.put(was);openSet(false);noctqHome.samples(false);home=false;aside={...EMPTY,kind:'new',revision:++revisions};draftBox.move('new','change');
  wordsBack=was.text.trim()||ownPhoto(was.slots[0])?{text:was.text,mark:was.written,now:words.text,undone:false,draft:was}:null;return true;
 }
 // Is what stands in the box about this picture? With a pin, and while only the look is borrowed, it always is.
 const ours=j=>!slots[0]||intent==='style'||pin===true||(ownPhoto(slots[0])?!job||!job.result&&reuse?.id===job.id:previous?.id===j?.id);
 // The words that wait for this picture, wherever they lie. Among all pictures it is the sentence in the box, with the picture it was written for.
 const wordsFor=j=>wall||!j||ours(j)?prompt.value.trim()||(!wall&&j&&noctqApart.at(j.id)?.text.trim())||'':noctqApart.at(j.id)?.text.trim()||'';
 // The sentence in the box is put away for its picture, and another one comes. On the workbench the first one stays open. Without d the box is empty.
 function apart(d,always=true){
  draftBox.look();const kept=noctqApart.put(pack(),!!window.noctqUnapplied?.()),own=draftBox.of('change');if(!always&&!kept)return;
  const row=own.shelve();if(kept)noctqApart.open(kept,row);
  unpack({...EMPTY,kind:'change',...d,revision:0});if(d?.keeps)setCommon(d.commons);own.resume(d?.row);
 }
 // This picture is changed now. What was begun for another one is put away, and what waits for this one comes.
 function turnToThis(j){
  const d=noctqApart.take(j.id);apart(d,!!d);
  if(j===job)resultView=true;if(previous?.id!==j.id)asPrevious(j,true);else{paint(resultView);save();caret();}
 }
 // Back to a sentence that lies apart, in front of its picture.
 function backTo(key){const d=noctqApart.take(key);if(d){apart(d);toBase();save();fitWriting();caret();}}
 // Only its words, for the picture that is changed now.
 function takeHere(){const [key,d]=noctqApart.last()??[];if(!d)return;noctqApart.take(key);noctqApart.put({...d,text:'',written:null,row:null});putWords(d.text,d.written);wordsBack=null;draftBox.of('change').resume(d.row);fitWriting();renderNext();save();caret();}
 el('apartHere').onclick=takeHere;el('apartBack').onclick=()=>backTo(noctqApart.last()[0]);
 function exchange(draft,undone){draftBox.look();const own=draftBox.of(kind()),mine={...pack(),back:null,row:own.shelve()};unpack(draft);noctqApart.forget(draft);if(draft.keeps)setCommon(draft.commons);own.resume(draft.row);wordsBack={text:mine.text,mark:mine.written,now:prompt.value,undone,draft:mine};toBase();save();fitWriting();}
 // The draft of the last visit. other: the sentence that was not in the box then. A draft of an older version has only one.
 function wake(saved){
  const other=saved.aside,was=other?other.kind==='new'?'change':'new':saved.previous?'change':'new',wants=x=>typeof x?.previous==='string'?{id:x.previous,shut:x.shut===true,since:0}:null;
  // The pictures of a style for once are kept for the box only.
  const look=v=>{const a=savedArt(v);if(a.once?.waits){delete a.once.waits;a.once.pictures=[];}return a;},c=other?.keeps&&other.commons;
  const {text,written,pin,size,backdrop,intent,adoptedStyle}={...EMPTY,...other};
  aside={...EMPTY,text,written,pin,size,backdrop,intent,adoptedStyle,wants:wants(other),kind:was==='new'?'change':'new',revision:++revisions,foreign:other?.foreign===true,...(c?{keeps:true,commons:{...c,art:look(c.art),artBefore:c.artBefore&&{art:look(c.artBefore.art)}}}:{})};
  foreign=saved.foreign===true;awayBase=was==='change'?wants(saved):null;swap(home?'new':'change');
 }
 // The page knows its pictures now. A change finds its own again, or its words go on for a new one.
 function rebase(){
  const d=box('change'),away=d.wants;if(!away||d.slots[0])return;
  if(data.jobs.some(j=>j.id===away.id&&j.result&&!j.archived_at&&!j.missing)){draftBox.of('change').first();return;}
  away.gone=true;const words=d.text;if(!words.trim()||box('new').text.trim())return; // Home has a sentence of its own. This one waits, and goes there when somebody goes on with it.
  draftBox.move('change','new');
  if(home){aside={...EMPTY,kind:'change',revision:++revisions};prompt.value=words;written=d.written;}
  else{aside={...aside,text:words,written:d.written,revision:++revisions};prompt.value='';written=null;awayBase=null;}
  controls(true);count();save();renderReel();showNotice('原本的底圖不在了，這句改成畫新的。提示詞與設定都還在。');
 }
 const place=()=>coming?null:home?{at:'home'}:{few:!hasWall(),...(wall?{at:'wall'}:job?{at:'one',id:job.id}:ownPhoto(slots[0])?{at:'photo'}:previous&&!slots[0]?.shut?{at:'one',id:previous.id}:{at:'wall'})};
 // The way back, and the way forward again, as the browser asks for it. What lies over the place goes with it. A window that has something to say about that stays.
 function goTo(to){
  for(const d of [...document.querySelectorAll('dialog[open]')].reverse())if(d.dispatchEvent(new Event('cancel',{cancelable:true})))d.close();
  window.noctqGroup.close();island?.close();for(const p of pops)p.open=false;if(narrow.matches&&!el('talk').hidden)el('talkClose').click();
  if(to.at==='home')return toHome();
  const j=to.at==='one'&&data.jobs.find(x=>x.id===to.id&&!x.archived_at&&!x.missing);if(j)return show(j);
  if(to.at==='photo'&&ownPhoto(box('change').slots[0])){leaveHome();make(false);return toBase();}
  mark=to.top??mark;toWall();
 }
 // wall: the person is among all pictures, and the newest one is the current one. mark: where the wall stood when a picture was opened. followed: the picture that was drawn meanwhile, so a failure can be read.
 let wall=true,mark=0,watched='';
 const finished=()=>families(data.jobs.filter(j=>j.result&&!j.missing&&!j.archived_at&&!j.folder)),hasWall=()=>finished().length>=WALL_LEAST;
 const newest=()=>data.jobs.find(j=>j.id===data.active&&j.id!==data.redrawing)??finished()[0]?.shown??null;
 const onWall=()=>desktop.classList.contains('wall'),staysOnWall=()=>wall&&!making&&!!job&&hasWall();
 // Where the picture lies on the screen, without the empty room beside it.
 function lying(){const r=el('canvasSurface').getBoundingClientRect(),s=Number(desktop.style.getPropertyValue('--shape'))||1.5,w=Math.min(r.width,r.height*s),h=w/s;return {left:r.left+(r.width-w)/2,top:r.top+(r.height-h)/2,width:w,height:h};}
 // One of three screens: the wall, one picture, or the examples of the first visit. The place in the list is kept.
 function arrange(){
  const was=onWall(),now=staysOnWall();
  if(was&&!now)mark=desktop.scrollTop;
  desktop.classList.toggle('wall',now);desktop.classList.toggle('making',making);
  // A wide window gives the words, what can be done, and the box a column beside the picture. So nothing lies on it, however much is written. Else there may be room at its right for the others of its group.
  const s=Number(desktop.style.getPropertyValue('--shape'))||1.5,high=el('canvasSurface').clientHeight,column=!now&&!narrow.matches&&desktop.dataset.view==='stage'&&desktop.offsetWidth>=1000&&innerHeight>500;desktop.classList.toggle('column',column);
  desktop.classList.toggle('roomy',!now&&!column&&!narrow.matches&&(desktop.clientWidth-high*s)/2>=250);
  const beside_=!now&&innerHeight<=500,pic=el('canvasSurface');if((pic.dataset.keep==='soft')!==beside_){if(beside_)pic.dataset.keep='soft';else delete pic.dataset.keep;island?.look();} // On a phone that is turned the words stand beside the picture, and the island above them.
  const set_=backToSet(),back_=set_?'這 '+set_.total+' 張':'全部';if(el('toWall').dataset.to!==back_){el('toWall').dataset.to=back_;el('toWall').querySelector('b').textContent=back_;el('toWall').querySelector('i').hidden=!!set_;el('toWall').setAttribute('aria-label',set_?'回到這 '+set_.total+' 張':'全部圖片');}
  el('toWall').hidden=home||now||making&&!column||!hasWall()&&!set_;for(const id of ['bigOpen','reelAll','reelTop'])el(id).hidden=!now;el('bigDrop').hidden=!now||!job?.result||!eligible(job);
  if(was!==now){if(now){desktop.classList.add('still');renderReel();desktop.scrollTop=mark;requestAnimationFrame(()=>requestAnimationFrame(()=>desktop.classList.remove('still')));}else desktop.scrollTop=0;desktop.classList.toggle('far',now&&desktop.scrollTop>90);}
  setOut();
 }
 desktop.addEventListener('scroll',()=>{desktop.classList.toggle('far',onWall()&&desktop.scrollTop>90);wallAsks();},{passive:true});
 new ResizeObserver(()=>{if(onWall()){if(asWhole())shaped(1.5);renderReel();}else{arrange();if(job&&(resultView||!job.result))about.show(job);}}).observe(desktop);
 function shaped(value){const s=staysOnWall()?asWhole():null,few=s&&noctqFour.fit('place',Math.min(s.total,4),setShape(s),desktop.clientWidth*(narrow.matches?1:.6),innerHeight-(narrow.matches?300:240),4),v=String(few?few.width/few.height:value>0?value:1.5);if(desktop.style.getPropertyValue('--shape')===v)return;desktop.style.setProperty('--shape',v);if(onWall())renderReel();else arrange();}
 // The pictures of one press on 開始畫 stand side by side, all of the same size, from the first moment on and until one of them is chosen.
 // abreast: the key of the series that is seen as a whole. opened: the one of which all pictures are seen, also when there are more than four. While a series is drawn, the large place among all pictures shows it as well.
 let abreast='',opened='',batchOf=null;
 const cells=el('canvasSet'),drawnNow=()=>wall&&!home&&!!job&&!!data.batch?.ids?.includes(job.id),asWhole=()=>{const s=job&&!making&&(abreast||drawnNow())?seriesOf(job):null;return s?.total>1&&(drawnNow()||s.key===abreast)?s:null;};
 const setShape=s=>{const size=s.jobs.find(x=>x.result?.size)?.result.size;return size?size[0]/size[1]:waitShape(job);};
 function setOut(){
  const s=asWhole(),was=desktop.classList.contains('abreast');desktop.classList.toggle('abreast',!!s&&!onWall());cells.hidden=!s;el('setMore').hidden=!s;if(!s){if(was)renderNext();return;}
  const n=s.total,all=[...s.ids.map(id=>data.jobs.find(x=>x.id===id)).filter(x=>x&&!x.archived_at&&!x.missing),...Array(Math.max(0,n)).fill(null)].slice(0,n);
  const shape=setShape(s),upright=!onWall()&&narrow.matches&&innerHeight>500,gap=narrow.matches?4:8,surface=el('canvasSurface'),W=surface.clientWidth;let cols=1,w=0,h=0,H=surface.clientHeight,few=null,left=0,top=0;
  // Four cells at the most, until somebody asks for all of them, see four.js. On an upright phone the page is as high as they need, and they are seen without scrolling.
  if(n<5||opened!==s.key){
   if(upright)H=innerHeight-parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--foot'))-parseFloat(getComputedStyle(desktop).paddingTop)-140;
   few=noctqFour.fit(onWall()?'wall':'canvas',Math.min(n,4),shape,W,H,gap);left=Math.round((W-few.width)/2);if(upright)desktop.style.setProperty('--set-h',few.height+'px');else top=Math.round((H-few.height)/2);
  }else if(upright){
   cols=n>8?3:2;w=Math.floor((W-gap*(cols-1))/cols);h=Math.round(w/shape);H=Math.ceil(n/cols)*(h+gap)-gap;desktop.style.setProperty('--set-h',H+'px');
  }else{
   for(let c=1;c<=n;c++){const r=Math.ceil(n/c),x=Math.min((W-gap*(c-1))/c,(H-gap*(r-1))/r*shape);if(x>w){w=x;cols=c;}}
   if(w<150&&n>4){cols=Math.max(1,Math.floor((W+gap)/(200+gap)));w=(W-gap*(cols-1))/cols;} // More than one screen of them. They scroll.
   w=Math.floor(w);h=Math.floor(w/shape);
  }
  if(!few){cells.style.gridTemplateColumns='repeat('+cols+','+w+'px)';cells.style.gridAutoRows=h+'px';}
  noctqFour.fill(cells,(few?fourOf(n,noctqFour.at(all)):all.map((_,i)=>i)).map(i=>({i,job:all[i]})),(cell,{job:j})=>{cell.onclick=()=>pick(j?.id,cell);},few,left,top);
  noctqFour.rest(el('setMore'),n,few,left,top);if(!was&&!onWall())renderNext();
 }
 new ResizeObserver(()=>{if(!cells.hidden)setOut();}).observe(el('canvasSurface'));
 // One of them, large. The way back leads to the others.
 function pick(id,cell=null){
  const now=data.jobs.find(x=>x.id===id),key=now&&seriesOf(now)?.key;if(!now)return;const from=cell?.getBoundingClientRect(),src=cell?.querySelector('img')?.currentSrc;
  show(now);fromSet=key??'';arrange();renderNext();if(src&&now.result)noctqWall.fly(src,from,lying(),frame);
 }
 // all: every picture of it, also when there are more than four.
 function gather(j,all=false){const s=seriesOf(j);if(!s||s.total<2)return;leaveHome();if(all)opened=s.key;else if(fromSet!==s.key)opened='';abreast=s.key;fromSet='';wall=making=false;if(job?.id!==j.id)follow(j);else paint(true);desktop.scrollTop=0;}
 const pictures=(place=job?placeOf(job):'')=>families(data.jobs.filter(j=>j.result&&!j.missing&&!j.archived_at&&placeOf(j)===place)).flatMap(f=>f.all); // in the order of the strip, group by group. A folder has its own order.
 function turnTo(by){
  const next=beside(by);if(!next)return;
  wall=false;abreast='';if(seriesOf(next)?.key!==fromSet)fromSet='';follow(next);if(desktop.classList.contains('few'))bringAside(reel,tiles.get(familyOf(next)));
 }
 const beside=by=>{const all=pictures(),at=all.findIndex(j=>j.id===job?.id);return at<0?null:all[at+by]??null;};
 // Is there more than the screen shows? Then a finger on the picture moves the page along, up and down.
 const goesOn=()=>desktop.scrollHeight-desktop.clientHeight>2,tellOn=()=>desktop.classList.toggle('goes-on',goesOn());
 {const ends=new ResizeObserver(tellOn);for(const e of [desktop,...desktop.children,...el('stage').children])ends.observe(e);}
 let peeked=false; // The picture before was looked at: this touch does nothing else.
 // A finger may also start on the words below the picture, where the thumb is.
 const wiped=wireWipe(frame,e=>(frame.contains(e.target)||e.target===desktop||!onWall()&&!making&&!!e.target.closest('#canvasSurface,#canvasToolbar,#said,#about:not(.open)')&&!e.target.closest('#aboutMates,.sheet'))&&!peeked&&cells.hidden&&(!photo.hidden||!!frame.querySelector('.slide'))&&!tiled&&el('canvasZoom').value==='fit',(x,y)=>{
  if(Math.abs(x)>Math.abs(y))return turnTo(x<0?1:-1);
  // Upwards goes on below the picture, as everywhere, and the browser does that itself, see goesOn(). Where all of it is on the screen, the others of its group are spread out.
  if(y<0&&!goesOn()&&resultView&&groupAt(familyOf(job),placeOf(job))>1)window.noctqGroup.open(frame);
 },{image:photo,near:beside,touch:()=>el('canvasLarge').click(),ground:desktop});
 // Held down, a changed picture shows what it was before. Let go, and it is itself again.
 {
  const peek=el('beforePeek');let wait=0,at=null;
  const end=()=>{clearTimeout(wait);at=null;peek.hidden=true;};
  frame.addEventListener('pointerdown',e=>{
   end();peeked=false;if(!e.isPrimary||e.button||!resultView||!job.reference_url||making||tiled||el('canvasZoom').value!=='fit')return;
   const src=job.reference_url;at=[e.clientX,e.clientY];
   wait=setTimeout(()=>{const img=peek.firstElementChild;if(img.getAttribute('src')!==src)img.src=src;peek.hidden=false;peeked=true;},320);
  },true);
  frame.addEventListener('pointermove',e=>{if(peeked&&at)e.stopImmediatePropagation();else if(at&&Math.hypot(e.clientX-at[0],e.clientY-at[1])>10)end();},true);
  for(const kind of ['pointerup','pointercancel'])frame.addEventListener(kind,end,true);
 }
 // The canvas shows the base picture: the draft, or the finished picture that was taken for it.
 const atBase=()=>!job||resultView&&!!slots[0]&&intent==='edit'&&previous?.id===job.id;
 const expand='M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5';
 setIcon(el('canvasSave'),'下載成品','M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4');
 // The library, the info panel and the picture report share the right edge, one at a time.
 function openHistory(open){
  const was=!history.hidden;history.hidden=!open;el('historyToggle').setAttribute('aria-expanded',String(open));
  if(open){openMore(false);about.close();report.hidden=true;openInfo(false);}
  else if(was&&managing&&!history.classList.contains('for-talk')){managing=false;selected.clear();draw();}
 }
 function openInfo(open){
  open=open&&!!job;info.hidden=!open;reveal.setAttribute('aria-expanded',String(open));
  if(open){el('deeds').open=false;fillInfo(job);history.hidden=true;el('historyToggle').setAttribute('aria-expanded','false');report.hidden=true;}
 }
 // Its own button leads to all pictures. What was searched or filtered last time would look as if the others were gone.
 function browseAll(){if(showTrash)switchHistory(false);if(el('filter').value!=='all'||el('search').value){el('filter').value='all';el('search').value='';maxRows=PAGE_ROWS;history.scrollTop=0;draw();}openHistory(true);}
 el('historyToggle').onclick=()=>{if(history.hidden)browseAll();else openHistory(false);if(!history.hidden)caret(el('search'),el('historyClose'))};
 setIcon(el('reelAll'),'圖庫',SEEK);el('reelAll').onclick=()=>{browseAll();caret(el('search'),el('historyClose'));};
 el('historyClose').onclick=()=>{openHistory(false);el('moreOpen').focus({preventScroll:true});};
 reveal.onclick=()=>{openInfo(info.hidden);if(!info.hidden)el('infoClose').focus({preventScroll:true})};
 el('infoClose').onclick=()=>{openInfo(false);if(making)caret();else el('moreOpen').focus({preventScroll:true});};
 // Back to all pictures. The picture returns to its place there.
 function toWall(top=false){
  if(!newest())return toHome();
  if(top)mark=0;const from=lying(),src=resultView&&job?photo.currentSrc||photo.src:'',group=resultView&&job&&familyOf(job);leaveHome();
  openHistory(false);openInfo(false);openMore(false);report.hidden=true;prompt.blur();making=writing=false;wall=true;abreast=fromSet=watched='';job=newest();zoom.reset();paint(true);
  if(!onWall()||top){desktop.scrollTop=0;if(!onWall())return;}
  const tile=tiles.get(group)?.parentElement.isConnected?tiles.get(group):group===familyOf(job??{})?el('canvasSurface'):null;
  // Whoever went on from one picture to the next finds the last one there, not the place where the first one was.
  if(tile&&!top){const r=tile.getBoundingClientRect(),low=innerHeight-(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--foot'))||0);if(r.top<0&&r.bottom<r.height*.5||r.top>low-Math.min(60,r.height*.5))desktop.scrollTop+=r.top-Math.max(0,(low-r.height)/2);}
  const to=tile?.getBoundingClientRect();
  if(src&&to&&to.bottom>0&&to.top<innerHeight)noctqWall.fly(src,from,tile===el('canvasSurface')?lying():to,tile===el('canvasSurface')?frame:tile);
 }
 el('setMore').onclick=e=>{const next=cells.children.length;gather(job,true);if(!e.detail)cells.children[next]?.focus();};
 // One of the pictures of one press was opened among the others: the way back leads there first.
 let fromSet='';
 const backToSet=()=>{const s=fromSet&&job&&!onWall()?seriesOf(job):null;return s?.key===fromSet&&s.total>1?s:null;};
 const goBackOne=()=>backToSet()?gather(job):toWall();
 // One step back, as a pull or Escape does it: to that set, or to where the picture was opened from.
 const stepBack=()=>backToSet()?gather(job):noctqHome.back();
 // All of them, from the beginning. When every picture lies in a folder, the library has them.
 const toAll=()=>{if(newest())toWall(true);else{browseAll();caret(el('search'),el('historyClose'));}};
 el('home').onclick=e=>{e.preventDefault();toAll();};el('toWall').onclick=goBackOne;
 setIcon(el('reelTop'),'回到最上面','M12 19V5m-6 6 6-6 6 6');el('reelTop').onclick=()=>{desktop.scrollTo({top:0,behavior:calm.matches||desktop.scrollTop>innerHeight*6?'auto':'smooth'});el('moreOpen').focus({preventScroll:true});};
 // From the wall into one picture. It grows out of the place where it was pressed.
 function open(j,tile){
  const from=tile?tile.getBoundingClientRect():lying(),src=tile?tile.querySelector('img')?.currentSrc:photo.currentSrc;
  noctqWall.open(j);if(data.batch?.ids?.includes(j.id)&&data.batch.total>1)return gather(j); // The series is not done, so nobody has chosen one.
  if(tile)show(j);else{wall=false;paint(resultView);}
  if(src)noctqWall.fly(src,from,lying(),frame);
 }
 el('bigOpen').onclick=()=>open(job);
 // The large picture of the wall goes away like every other one there: with its group, and it can come back.
 el('bigCount').onclick=e=>{if(!samePress(e)&&job)window.noctqBatchView.openVersions(job.id,el('bigCount'));};
 el('bigDrop').onclick=e=>{if(!samePress(e)&&job)void trashFamily(familyOf(job),el('bigDrop'),()=>el('bigOpen'));};
 document.addEventListener('pointerdown',e=>{
  if(!history.hidden&&!history.contains(e.target)&&!el('historyToggle').contains(e.target)&&!e.target.closest('[data-way=historyToggle]')&&!el('reelAll').contains(e.target)&&!el('toast').contains(e.target)&&!document.querySelector('dialog[open]'))openHistory(false);
 });
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.key!=='Escape'||document.querySelector('dialog[open]')||!home&&pops.some(p=>p.open))return;
  if(pops.some(p=>p.open))for(const p of pops)p.open=false;
  else if(!el('samples').hidden)noctqHome.samples(false);
  else if(!el('moreBox').hidden){openMore(false);el('moreOpen').focus({preventScroll:true});}
  else if(about.isOpen())about.close();
  else if(!report.hidden)el('dismissStyle').click();
  else if(!info.hidden)el('infoClose').click();
  else if(!history.hidden)el('historyClose').click();
  else if(!el('talk').hidden)el('talkClose').click();
  else if(!el('setBox').hidden){openSet(false);el('setOpen').focus({preventScroll:true});}
  else if(!el('wideBar').hidden)el('wideDone').click();
  else if(making)el('backToLook').click();
  else if(!home&&!coming)stepBack();
  else return;
  e.preventDefault(); // Else a phone with a keyboard goes back one step more.
 });
 // The arrows turn to the picture before and after, as a wipe does.
 document.addEventListener('keydown',e=>{
  const by={ArrowLeft:-1,ArrowRight:1}[e.key];if(!by||e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||making||home||onWall()||!resultView||el('canvasZoom').value!=='fit'||document.querySelector('dialog[open]')||e.target.closest?.('input,select,textarea,.side,.history,#reel,#fan,summary,[role=radiogroup]'))return;
  e.preventDefault();turnTo(by);
 });
 function dock(large){
  const positions=[el('styleZh'),el('styleText')].map(p=>p.scrollTop);
  if(large){reader.append(report);reader.showModal()}
  else{reader.close();desktop.append(report)}
  const button=el('expandReport');button.replaceChildren();
  setIcon(button,large?'返回側欄閱讀':'放大閱讀',large?'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5':expand);
  [el('styleZh'),el('styleText')].forEach((p,i)=>p.scrollTop=positions[i]);
  if(!report.hidden)button.focus({preventScroll:true});
 }
 dock(false);
 el('expandReport').onclick=()=>dock(!reader.open);
 reader.oncancel=e=>{e.preventDefault();dock(false)};
 toggle.onclick=()=>{el('insight').open=false;report.hidden=!report.hidden};
 function refreshReport(){
  toggle.hidden=!styleText;toggle.setAttribute('aria-pressed',String(!report.hidden));
  if(!report.hidden){history.hidden=info.hidden=true;reveal.setAttribute('aria-expanded','false');el('historyToggle').setAttribute('aria-expanded','false');}
  if(reader.open&&report.hidden){dock(false);caret()}
 }
 new MutationObserver(refreshReport).observe(report,{attributes:true,attributeFilter:['hidden']});
 // The mask covers the base image with the same zoom and position.
 const veil=el('canvasVeil');
 new MutationObserver(()=>{veil.style.transform=photo.style.transform}).observe(photo,{attributes:true,attributeFilter:['style']});
 function maskState(){
  const draft=atBase()&&!!slots[0]&&intent==='edit';
  el('canvasMask').hidden=!draft||!regionFile;
  if(regionView?.file!==regionFile){
   if(regionView?.url)URL.revokeObjectURL(regionView.url);
   regionView=regionFile?{file:regionFile,url:null}:null;veil.removeAttribute('src');
   if(regionFile)void tintMask(regionView).then(()=>maskState(),()=>{});
  }
  if(regionView?.url&&veil.getAttribute('src')!==regionView.url)veil.src=regionView.url;
  veil.hidden=!draft||!regionView?.url;
 }
 async function tintMask(view){
  const bitmap=await createImageBitmap(view.file),cv=document.createElement('canvas');
  cv.width=bitmap.width;cv.height=bitmap.height;
  const ctx=cv.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();
  const img=ctx.getImageData(0,0,cv.width,cv.height),d=img.data;
  for(let i=0;i<d.length;i+=4){const on=d[i]>=128;d[i]=255;d[i+1]=90;d[i+2]=65;d[i+3]=on?115:0;}
  if(view.file.pose){ // The new pose, on top of the area.
   const figure=await createImageBitmap(view.file.pose);ctx.drawImage(figure,0,0,cv.width,cv.height);figure.close();
   const bones=ctx.getImageData(0,0,cv.width,cv.height).data;
   for(let i=0;i<d.length;i+=4)if(bones[i]+bones[i+1]+bones[i+2]>90){d[i]=bones[i];d[i+1]=bones[i+1];d[i+2]=bones[i+2];d[i+3]=255;}
  }
  ctx.putImageData(img,0,0);
  const blob=await new Promise(ok=>cv.toBlob(ok,'image/png'));
  if(regionView===view&&blob)view.url=URL.createObjectURL(blob);
 }
 const status=el('canvasStatus');
 function message(text){
  status.hidden=!text;status.textContent=text;
 }
 let seenId='';
 function paint(useResult){
  if(home)job=null;noctqHome.note();
  const base=job?job.reference_url:slots[0]?.url,output=job?.result?.url;
  resultView=!!output&&(useResult||!base);
  const src=resultView?output:base;
  const pair=resultView&&base?job.id:null;
  desktop.dataset.view=home?'home':'stage';el('home').hidden=el('canvasEdit').parentElement.inert=home;if(resultView&&!wall&&seenId!==job.id){seenId=job.id;noctqWall.open(job);}
  if(onWall()&&!staysOnWall())arrange(); // First of all, or the wall is laid out without the picture that was pressed, and its place is lost.
  const own_=job?.result?.size;shaped(resultView&&own_?own_[0]/own_[1]:src&&photo.dataset.of===src&&photo.naturalWidth?photo.naturalWidth/photo.naturalHeight:own_?own_[0]/own_[1]:job?waitShape(job):0);
  arrange();el('canvasToolbar').hidden=!src&&!job;reveal.hidden=!job;
  const light=src&&(resultView?job.result.thumb_url||src:(job?job.reference_thumb_url:slots[0].result?.thumb_url)||src);
  if(light&&glow.getAttribute('src')!==light)glow.src=light;
  glow.hidden=!light;renderReel();
  if(pair!==checkedPair){
   checkedPair=pair;el('weakEdit').hidden=true;
   // The check of the server may have said it already. Then only the way to see it is left to say.
   el('weakEdit').textContent=(job?.result?.checks?.items?.some?.(x=>x?.code==='unchanged')?'':'前後畫面差異很小，')+'請用「對照」確認改動。';
   if(pair&&!job.options?.refine&&!job.result.alpha)void compareVisible(base,output,()=>checkedPair===pair,job.reference_thumb_url&&job.result.thumb_url?[job.reference_thumb_url+'&w=640',job.result.thumb_url+'?w=640']:null).catch(()=>{});
  }
  maskState();about.show(job&&(resultView||!output)?job:null);frame.dataset.family=resultView?familyOf(job):'';frame.dataset.place=resultView?placeOf(job):'';
  noctqChain.show(resultView&&!job.archived_at?job:null);el('viewBase').hidden=!base||!resultView;el('viewResult').hidden=resultView||!output; // The base picture has a way back to what became of it.
  el('viewBase').setAttribute('aria-pressed',String(!resultView&&!!base));
  el('viewResult').setAttribute('aria-pressed',String(resultView));
  el('canvasCompare').hidden=!(output&&base);
  el('canvasActions').hidden=!resultView;renderNext();showChecks(el('canvasChecks'),resultView?{result:{checks:job.result.checks}}:null);showSaid(resultView?job:null);
  const own=resultView&&!job.archived_at,related=own?groupAt(familyOf(job),placeOf(job)):0,everywhere=own?groupAll(familyOf(job),placeOf(job)):0;el('canvasVersions').hidden=el('bigCount').hidden=everywhere<2;const turn=own?turnOf(job):null,count=turn?turn.join(' / '):String(everywhere);if(el('bigCount').textContent!==count){el('bigCount').textContent=count;el('bigCount').setAttribute('aria-label',(turn?'這組第 '+turn[0]+' 張，共 '+turn[1]+' 張':'這組 '+everywhere+' 張')+'，看整組');}if(el('canvasVersions').textContent!=='這組 '+everywhere+' 張')named(el('canvasVersions'),'這組 '+everywhere+' 張，看整組，並拿來對照','M8 8h12v12H8zM5 16H4V4h12v1','這組 '+everywhere+' 張');noctqFolders.canvas(own?job:null);
  el('canvasStar').hidden=!resultView||!!job.archived_at;if(resultView)showStar(el('canvasStar'),job);
  noctqRepair.draw(resultView?job:null);el('sameAgain').hidden=!resultView||!!job.archived_at||!noctqRepair.weighs(job);
  // One that did not come out says why, and what can be done now: in its place, or below the picture that it was to change.
  const lost=job?.status==='failed'&&!resultView,why=lost&&!wasStopped(job)?job.error||'':'',below=lost&&!!src;
  if(lost&&!onWall())failures.read(job);
  el('lost').hidden=!below;(below?el('lost'):status.parentElement).append(el('canvasNext'));el('canvasNext').hidden=!lost;if(below)el('lostWhy').textContent=wasStopped(job)?'已停止，沒有成品。':why||'沒有畫成。';
  if(job)el('canvasRetry').textContent=redoLabel(job,'帶回設定');
  showClear(photo,resultView?job.result:null);
  const pattern=resultView&&job.options?.backdrop==='tile';
  el('viewTiles').hidden=!pattern;if(!pattern)tiled=false;showTiles();
  // On a phone this menu also holds what stands beside it elsewhere, so it is there for every picture.
  const plain=!pattern&&(resultView?!job.result.alpha:!job&&!!slots[0]&&!isTile(slots[0]));const fell=job?.status==='failed'&&!job.archived_at; // Nothing came of it, so only the reason and the diagnosis are left to look at.
  el('deeds').hidden=!fell&&(!src||!plain&&!resultView);for(const id of ['refineNow','cutoutNow','extendDeed'])el(id).classList.toggle('unfit',!plain);
  for(const id of ['canvasLarge','deedSave','deedTalk'])el(id).classList.toggle('unfit',fell);
  el('deedRow').hidden=!resultView&&!fell;el('canvasDiagnose').hidden=!window.noctqDiagnose||!fell&&(!resultView||!!job.archived_at);
  const gone=!resultView&&!lost||!!job.archived_at||!eligible(job);el('bigDrop').title=related>1?allToTrash(related):'移到垃圾桶';el('bigDrop').setAttribute('aria-label',el('bigDrop').title);el('canvasDrop').hidden=gone||related>1;el('dropMenu').hidden=gone||related<2;
  if(!gone&&related>1){const kept=data.jobs.filter(j=>familyOf(j)===familyOf(job)&&placeOf(j)===placeOf(job)&&j.starred).length;el('dropAllText').textContent='移走整組 '+related+' 張';el('dropAllNote').textContent=kept?'收藏的 '+kept+' 張會留下。':'可以復原。';el('dropOneNote').textContent='同組的其他張留著。';}
  el('canvasSave').removeAttribute('href');
  if(resultView){
   el('canvasSave').href=output;
   el('canvasSave').download=job.result.image_path?.split(/[\\/]/).pop()||'noct-q.png';
  }
  wiped(src);
  const view=src&&shownOne()?viewOf(shownOne()):src;
  if(src&&photo.dataset.of===src&&!photo.hidden){if(reduced()&&photo.getAttribute('src')!==view)photo.src=view;return;}
  el('canvasSize').textContent='';photo.hidden=true;
  el('canvasZoom').disabled=el('canvasLarge').disabled=true;
  // Something of it is there at once, also far from the computer: what was on the screen when it is the same picture, or the small one.
  const same=!resultView&&(job?lastSeen.id&&job.options?.previous===lastSeen.id||base&&lastSeen.of===slots[0]?.url&&reuse?.id===job.id:false),clear=resultView?job.result.alpha:same&&lastSeen.alpha;
  const quick=src&&!clear&&el('canvasZoom').value==='fit'?same?lastSeen.src:resultView?job.result.thumb_url&&job.result.thumb_url+'?w=640':job?.reference_thumb_url||'':'';
  el('canvasSurface').style.backgroundImage=quick?'url("'+quick+'")':'';
  if(!src){
   photo.removeAttribute('src');delete photo.dataset.of;if(data.active)showRuntime();message(!job||job.id===data.active?'':lost?(wasStopped(job)?'已停止，沒有成品':kindName(job)+'失敗')+(why?'\n'+why:''):'排隊中，輪到後會自動開始。');return;
  }
  photo.alt=resultView?'目前成品':'目前底圖';message(quick?'':'載入圖片中…');photo.dataset.of=src;photo.src=view;if(!el('canvasWaiting').hidden)showRuntime();
 }
 let lastSeen={}; // the picture that was on the screen last, and whose it is
 photo.onload=()=>{
  lastSeen={id:resultView?job.id:null,of:photo.dataset.of,src:photo.currentSrc||photo.src,alpha:!!(resultView&&job.result.alpha)};
  photo.hidden=false;message('');shaped(photo.naturalWidth/photo.naturalHeight);zoom.refresh();el('canvasSurface').style.backgroundImage='';
  el('canvasSize').textContent=trueSize().join(' × ');renderDeeds();holdView(photo.getAttribute('src'));if(resultView)keepBeside(beside);
  el('canvasZoom').disabled=el('canvasLarge').disabled=false;
  if(resultView&&!job.archived_at)void firstCover(job.options?.style?.name,photo);
 };
 photo.onerror=()=>{if(reduced())photo.src=photo.dataset.of;else if(photo.hasAttribute('src'))message('圖片無法載入，請確認檔案是否存在。')}; // Without the smaller one it is the picture itself.
 let tiled=false;
 function showTiles(){
  const box=el('canvasTiles');box.hidden=!tiled;photo.classList.toggle('behind',tiled);
  if(!el('viewTiles').firstElementChild)named(el('viewTiles'),'重複排列，檢查接縫','M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z','平鋪');
  el('viewTiles').setAttribute('aria-pressed',String(tiled));box.style.backgroundImage=tiled?'url("'+job.result.url+'")':'';
 }
 el('viewTiles').onclick=()=>{tiled=!tiled;showTiles();};
 // What can be done with this picture without writing a word.
 const subject=()=>resultView?{previous:job.id}:previous?.id?{previous:previous.id}:{file:slots[0].file};
 function renderDeeds(){
  const [w,h]=trueSize(),larger=refineSize(limits.refine,w,h),p=presets[preset.value];
  el('refineNow').hidden=!larger;el('refineNote').textContent=larger?'構圖不變，細節重新畫過，放大到 '+larger.join(' × ')+(PAGE.turboLora?'。約 20 秒。':'。約 1 分鐘。'):'';
  el('extendRatios').replaceChildren(...Object.keys(ASPECT_NAMES).filter(ratio=>extendSize(p,w,h,ratio)).map(ratio=>btn(ratio,()=>act({extend:ratio}),'button direct')));
  el('extendRatios').parentElement.hidden=!el('extendRatios').children.length;setButton();
 }
 const act=body=>{el('deeds').open=false;void sendNow({...subject(),...body});};
 el('deeds').addEventListener('toggle',()=>{if(!el('deeds').open)return;renderDeeds();if(el('undoArchive').hidden&&el('toastClose').hidden)hideToast();}); // A message that was only told lies on the last deed.
 // The words of a new picture describe it. An instruction for an edit does not.
 el('refineNow').onclick=()=>act({refine:true,prompt:resultView&&!job.reference_url?job.prompt:''});
 el('cutoutNow').onclick=()=>act({backdrop:'none'});
 // The page shows a picture, or the panel to write in over it. The person goes from one to the other, and a picture that lands leaves an open panel alone.
 function make(on){
  if(on&&!home&&!slots[0])return prompt.value.trim()&&(!awayBase||awayBase.gone)?homeless():toHome(); // Only a picture has the panel. A new one is written on home.
  if(home||making===on)return;making=on;if(!on){openSet(false);refsOpen=false;el('wideDone').click();}else{about.close();openMore(false);if(desktop.classList.contains('column'))openInfo(false);} // It would lie on the box.
  if(!on&&!job&&!slots[0]){wall=true;job=newest();}
  (on?el('insight').querySelector('.sheet'):el('deedRow')).append(toggle); // The last analysis is found where the next one is asked for, and else among the ways of the picture.
  paint(resultView||!!job?.result&&!slots[0]);foldRefs();if(!on)settle();
 }
 // With a mouse the cursor waits in the box, also while nobody sees it. The first key, or the first stroke of a Chinese keyboard, opens the panel and is not lost.
 const settle=()=>{if(hasKeys.matches&&!finger.matches&&!making&&(document.activeElement===document.body||!document.activeElement?.checkVisibility())&&!document.querySelector('dialog[open]')&&history.hidden&&el('talk').hidden)HTMLElement.prototype.focus.call(prompt,{preventScroll:true});};
 for(const kind of ['beforeinput','compositionstart'])prompt.addEventListener(kind,()=>{if(!making&&!home)begin();});
 prompt.addEventListener('keydown',e=>{
  if(making||home||e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.key==='Process')return begin(); // A Chinese keyboard starts with the next event, and the box has to hold the right sentence by then.
  const by={ArrowUp:-90,ArrowDown:90,PageUp:-innerHeight*.8,PageDown:innerHeight*.8,Home:-1e6,End:1e6}[e.key],to={ArrowLeft:-1,ArrowRight:1}[e.key];
  if(by===undefined&&!to&&e.key!=='Enter')return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.key==='Enter')begin();else if(by)desktop.scrollBy({top:by,behavior:calm.matches?'auto':'smooth'});else if(!onWall()&&resultView)turnTo(to);
 },true);
 setIcon(el('backToLook'),'收起','M6 9.500l6 6 6-6');el('backToLook').onclick=()=>{if(finger.matches)prompt.blur();make(false);};
 narrow.addEventListener('change',()=>paint(resultView));
 for(const turned of [narrow,screen.orientation])turned?.addEventListener('change',()=>{if(reduced())paint(resultView);if(imagePreview.open&&previewJob&&!previewJob.wide&&!previewPhoto.dataset.whole)bringIn(previewPhoto,[previewPhoto.currentSrc,viewOf(previewJob.result)]);}); // Held the other way it needs other pixels.
 // The picture that the left half of the bar means: the one on the screen, or the one that is being changed.
 // Where the one before a change is looked at, it means that one, and never the changed one behind it.
 const editable=()=>resultView?job.archived_at?null:job:job?data.jobs.find(j=>j.id===job.options?.previous&&j.result&&!j.missing&&!j.archived_at)??(job.result&&!job.archived_at?job:null):null;
 // A base picture that was fixed by hand, or that work belongs to, is the one that the bar means, whatever is looked at.
 const keptBase=()=>!!slots[0]&&intent==='edit'&&(pinned()||!!tied());
 const thumb=j=>j.result.thumb_url||j.result.url,put=(img,src)=>{img.hidden=!src;if(src&&img.getAttribute('src')!==src)img.src=src;};
 // To the words: on with the sentence that waits, for the picture it was written for, or a new one about this picture.
 function begin(){
  if(home)return caret();
  const words=prompt.value.trim(),j=editable();
  if(j&&!wall&&!making&&(!ours(j)||!words&&noctqApart.at(j.id)))return turnToThis(j);
  if(words){
   const base=previous&&slots[0]&&!slots[0].file&&data.jobs.find(x=>x.id===previous.id&&x.result);
   if(slots[0]?.shut){if(resultView&&job?.id===previous?.id)draftBox.openBase();else{job=null;resultView=false;}} // Its sign is shown until he opens it himself.
   else if(base&&base.id!==job?.id&&!pinned()){job=base;resultView=true;zoom.reset();}else if(ownPhoto(slots[0])&&job&&reuse?.id!==job.id){job=null;resultView=false;}
  }else if(j&&!(slots[0]&&intent==='edit'&&(previous?.id===j.id&&!unsaid||keptBase()))&&!(ownPhoto(slots[0])&&!job)){if(unsaid)takeOffLook();unsaid=false;if(j===job)resultView=true;asPrevious(j,true);return;}
  else if(j&&!resultView&&j===job)resultView=true;
  caret();
 }
 el('canvasEdit').onclick=begin;document.querySelector('.skip').onclick=e=>{e.preventDefault();begin();};
 // The switch is the only thing that turns a sentence from one picture to a new one.
 el('modeNew').onclick=()=>toNew();el('modeEdit').onclick=begin;
 el('circleOpen').onclick=()=>el('drawOpen').click();el('circleOpen').title='只改圈起來的地方';
 // The bar, and what stands above the words. While a picture is edited, the box itself says when it would change another one.
 function renderNext(){
  const on=resultView&&!job.archived_at,j=editable(),words=shorten(wordsFor(j),120),here=wall||!j||ours(j);
  desktop.classList.toggle('looking',on&&!making);el('backToLook').hidden=!making;
  const editing=!!slots[0]&&intent==='edit',other=editing&&on&&previous?.id!==job.id,why=other&&!pinned()?tied():'';
  el('baseBox').hidden=!editing;el('drop1').classList.toggle('other',other);
  el('basePin').setAttribute('aria-pressed',String(pin===true));el('basePinText').textContent=pin===true?'已固定':'固定底圖';
  el('basePin').title=pin===true?'按一下，底圖就跟著你正在看的圖':'每次都從這張改，看別張或畫好新的都不換';
  const note=!other?'':why==='area'?'有選區，先不換':why==='size'?'要延伸，先不換':'和畫面的圖不同';if(el('baseNote').textContent!==note)el('baseNote').textContent=note;
  el('baseNote').title=!other?'':'底圖不是正在看的這張。'+(why==='area'?'選區是照底圖畫的，換底圖就會移除。':why==='size'?'延伸的設定還沒送出。':'');el('baseUse').hidden=!other;el('useHere').hidden=!on||!(prompt.value.trim()?!editing||other:noctqApart.last());
  el('backToDraft').hidden=atBase()||!slots[0]||reuse?.id===job.id; // its draft is this same base picture
  el('canvasAgain').hidden=!on;
  // The switch: the picture that is changed, or a new one.
  const base=slots[0],small=base&&(base.result?.thumb_url||base.url);put(el('modePicture'),small??(j?thumb(j):''));el('modeEdit').setAttribute('aria-pressed',String(!!base));el('modeNew').setAttribute('aria-pressed',String(!base));
  el('modeEdit').lastChild.textContent=base&&other?'改別張':base||j?'改這張':'改照片';el('circleOpen').hidden=!editing||!!slots[1]&&!regionFile;el('circleOpen').lastChild.textContent=regionFile?'改選區':'圈一塊';el('circleOpen').classList.toggle('on',!!regionFile);
  // The bar: a sentence that waits says what it is for. Else its left half means this picture. Of a series one is chosen first.
  noctqApart.draw(making&&!prompt.value.trim());el('modeNew').classList.toggle('waits',!!base&&!!aside.text.trim());
  const bar=el('canvasEdit'),drawn=!resultView&&job&&!job.result&&job.status!=='failed',waits=!words&&drawn&&!j,kept=!words&&here&&keptBase()&&job&&(!previous||previous.id!==j?.id),told=words||(waits?'畫好就能改':kept?'改固定的底圖':!resultView&&job?.result&&j?j===job?'接著改新的那張':'改這張原圖':'想改哪裡？');
  desktop.classList.toggle('drafted',!!words);put(el('barPicture'),here&&(words||keptBase())?small??'':!job&&base?small:j?thumb(j):'');
  bar.disabled=waits;bar.hidden=!words&&(!onWall()&&!!asWhole()||!waits&&!j&&!base);el('barMark').hidden=waits;if(el('barWords').textContent!==told)el('barWords').textContent=told;el('barOn').hidden=!words;
  bar.setAttribute('aria-label',words?(base||!here?'接著寫要改的地方：':'接著寫新的圖：')+words:told);
  const unsent=!home&&!!aside.text.trim(),way='回主頁'+(unsent?'，有一句還沒送出':'');el('newPicture').classList.toggle('waits',unsent);if(el('newPicture').title!==way){el('newPicture').title=way;el('newPicture').setAttribute('aria-label',way);}foldRefs();
  if(batchOf!==job?.id){batchOf=job?.id;window.noctqBatchView?.sync();} // 只留這張 always means the picture that is looked at.
 }
 el('newPicture').onclick=()=>toHome();
 // keep: the picture that is changed next stays the same.
 function makeWay(goes,all=pictures(),keep=false){
  const at=all.findIndex(j=>j.id===job?.id);if(at<0||!goes(job))return;
  const next=all.slice(at+1).find(j=>!goes(j))??all.slice(0,at).reverse().find(j=>!goes(j));if(next)follow(data.jobs.find(j=>j.id===next.id)??next,true,false,keep);
 }
 // The picture that is looked at goes away, alone or with its group, and the one beside it comes.
 function drop(whole){
  const id=job.id,group=familyOf(job),place=placeOf(job);
  el('dropMenu').open=false;if(archiving&&!atWork)return;
  makeWay(j=>whole?familyOf(j)===group&&!j.starred:j.id===id);
  if(whole)void trashFamily(group,el('canvasDrop'),null,place);else void archiveNow([id],true);
 }
 const BIN='M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5';
 setIcon(el('canvasDrop'),'移到垃圾桶',BIN);setIcon(el('bigDrop'),'移到垃圾桶',BIN);setIcon(el('dropMenu').querySelector('summary'),'移到垃圾桶：這張或整組',BIN);
 el('canvasDrop').onclick=e=>{if(!samePress(e))drop(false);};el('dropOne').onclick=()=>drop(false);el('dropAll').onclick=()=>drop(true);
 el('deedSave').onclick=()=>{el('deeds').open=false;el('canvasSave').click();};
 {const sign=(id,name,path,word)=>named(el(id),name,path,word);
  sign('canvasCompare','和前一張對照。按住圖片也看得到改之前','M12 4v16M4 6h5v12H4zM15 6h5v12h-5z','對照');sign('viewBase','看改之前的圖','M4 12a8 8 0 1 0 2.300-5.600L4 8.500M4 4v4.500h4.500M12 8v4.500l3 2','改之前');sign('viewResult','回到改好的圖','M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3','看改好的圖');sign('canvasLarge','放大預覽',expand,'放大');sign('deedSave','下載成品','M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4','下載');sign('canvasInfo','提示詞與設定','M12 11v6M12 7.200v.1M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0','詳細');
  sign('canvasMask','修改選區','M8.500 19c-3.500-1-5-3.600-5-6.500C3.500 7.700 7.300 4.500 12 4.500s8.500 3.200 8.500 7.500-3.800 7-8 7c-1.200 0-1.500 1.500-.500 2.200','修改選區');sign('viewReport','中英分析','M5 5h14M5 10h14M5 15h9M5 20h6','中英分析');}
 el('deedRow').addEventListener('click',e=>{if(e.target.closest('.way'))el('deeds').open=false;});
 el('canvasAgain').onclick=()=>void drawAgain(job,noctqRepair.weighs(job)?'/api/redraw':'/api/again');
 // Without a base picture there is nothing of its own to show, so the person is back among the pictures.
 function source(){openInfo(false);zoom.reset();if(slots[0]){home=false;job=null;wall=false;paint(false);}else if(home)paint(false);else{wall=true;watched='';job=newest();if(!job&&!making)return toHome();paint(true);}}
 let writing=false;for(const kind of ['focus','pointerdown','input'])prompt.addEventListener(kind,()=>{writing=true;}); // The cursor may still stand there from the words that were sent.
 function show(j,output=true,hold=false){leaveHome();openHistory(false);openMore(false);if(making)el('wideDone').click();making=writing=wall=false;abreast=fromSet='';openSet(false);refsOpen=false;follow(j,output,hold);foldRefs();settle();}
 // The canvas moves on by itself. Somebody who looks through the library stays there.
 function follow(j,output=true,hold=false,keep=false){
  if(!hold&&job?.id!==j.id)zoom.reset();
  job=j;report.hidden=true;if(slots[0]?.shut&&output&&previous?.id===j.id)draftBox.openBase();paint(output);if(resultView&&!keep)followBase(j);if(!info.hidden)fillInfo(j);
 }
 // A page that is loaded again is at the same place.
 if(start?.seed){testSeed.value=start.seed;noctqChain.borrow(!!start.lent);}if(start?.count)quantity.value=start.count;
 function sync(next){
  noctqWall.visit(next.jobs.filter(j=>j.result));el('firstWait')?.remove();
  if(coming){
   const {at,id,from,top=0,set}=coming,j=at==='one'&&next.jobs.find(j=>j.id===id&&!j.archived_at&&!j.missing);coming=null;desktop.classList.remove('coming');
   if(j){show(j);if(set)gather(j);}else if(at==='one'&&from!=='wall')toHome();else{mark=top;wall=true;job=newest();if(job){paint(true);void noctqHome.seek(top);}}
  }
  if(!settled){settled=true;if(start){noctqFolders.at(start.folder);if(start.library)openHistory(true);}}
  if(home){paint(false);settle();return;} // Home never opens a picture by itself.
  // Among all pictures the newest one is the current one, and so is one that is being drawn. A failure stays until it was read.
  // With a few pictures the one that is looked at stays: the page is a view of that one, not a wall.
  if(wall&&!making&&(hasWall()||!next.jobs.find(j=>j.id===job?.id)?.result)){const j=newest();if(j&&!j.result)watched=j.id;if(j&&j.id!==job?.id&&(hasWall()||!(watched===job?.id&&next.jobs.some(x=>x.id===job.id&&x.status==='failed'))))follow(j);}
  if(!job){if(!slots[0]&&!making)return toHome();settle();return;}
  const updated=next.jobs.find(j=>j.id===job.id);
  if(!updated||updated.archived_at||updated.missing){leaveBase();source();return}
  const lands=!job.result&&!!updated.result;
  job=updated;paint(lands||resultView);if(!info.hidden)fillInfo(job);
  if(lands)landed=job.id;
  if(landed&&!candidates){if(landed===job.id)followBase(job,true);landed=null;} // A series goes on from its last picture, not from each one that passes.
 }
 el('viewBase').onclick=()=>paint(false);
 el('viewResult').onclick=()=>paint(true);
 el('backToDraft').onclick=source;
 el('canvasCompare').onclick=()=>openCompare(job,el('canvasCompare'));
 el('canvasVersions').onclick=()=>window.noctqBatchView.openVersions(job.id,el('canvasVersions'));el('canvasStar').onclick=async()=>{const j=job,on=!j.starred;endOffer();if(await toggleStar(j)&&on&&!making)offerFolder(j);};
 // What the large view needs to show the same as the canvas.
 const large=()=>[resultView?job:{result:{...shownOne(),url:new URL(photo.dataset.of,location.href).href,size:trueSize()}},el('canvasLarge'),pictures,true,photo];
 el('canvasLarge').onclick=()=>openImagePreview(...large());
 el('baseUse').onclick=()=>asPrevious(job,true);el('useHere').onclick=()=>{el('deeds').open=false;if(prompt.value.trim())return asPrevious(job,true);if(!ours(job))asPrevious(job,true);takeHere();};
 // The words of a finished picture, to go on from: with its picture when they change one, and for a new one when they describe it.
 // Into the panel when it is open. Else home has the box for a new one, and a change goes to its picture.
 function toBox(j){
  if(making||home&&j?.reference_url===undefined)return;if(!j?.reference_url)return goFor('new');
  const there=x=>x?.result&&!x.missing&&!x.archived_at,from=data.jobs.find(x=>x.id===j.options?.previous&&there(x))??data.jobs.find(x=>x.id===j.id&&there(x));if(!from)return goFor('new');
  leaveHome();if(previous?.id!==from.id){epoch++;pin=null;intent='edit';setBase(from,true);controls(true);}job=from;wall=false;abreast='';paint(true);make(true);
 }
 function reuse_(j){if(!j)return;toBox(j);sayAgain(j);caret();}
 noctqChain.wire();noctqRepair.wire();noctqHow.wire();noctqPlan.wire();noctqTake.wire();el('basePin').onclick=()=>{pin=pin!==true;if(resultView)followBase(job);renderNext();save();};
 el('canvasRetry').onclick=()=>redo(job);
 el('canvasWhy').onclick=()=>{openInfo(true);el('infoClose').focus({preventScroll:true})};
 el('canvasMask').onclick=()=>{if(atBase()&&!el('drawOpen').disabled)el('drawOpen').click()};
 // A picture can be dropped anywhere. The two tiles take their own drops first.
 desktop.ondragover=e=>{if(!e.defaultPrevented&&e.dataTransfer?.types?.includes('Files')){e.preventDefault();desktop.classList.add('drag')}};
 desktop.ondragleave=e=>{if(!desktop.contains(e.relatedTarget))desktop.classList.remove('drag')};
 desktop.ondrop=e=>{
  desktop.classList.remove('drag');if(e.defaultPrevented||!e.dataTransfer.files?.length)return;
  e.preventDefault();el('drop1').dispatchEvent(new DragEvent('drop',{dataTransfer:e.dataTransfer}));
 };
 // The base picture, or the sentence, is another one than a moment ago, and nobody here did that.
 function refresh(){if(quietly)return;if(making&&!slots[0])make(false);if(home||!job&&(slots[0]||making))paint(false);else if(!job&&!wall)source();else renderNext();}
 if(home)paint(false);else{desktop.dataset.view='stage';desktop.classList.add('coming');}
 // A picture from somewhere else is changed now: the library, or the large view.
 function change(j){show(j);begin();}
 return {change,refresh,home:()=>home,place,top:()=>onWall()?desktop.scrollTop:mark,goTo,goFor,goOn,toNew,toAll,toBox,toBase,carry,exchange,lay,amend,inBox,common,setCommon,wake,rebase,kind,box,waiting:()=>shorten(aside.text,60)||(ownPhoto(aside.slots[0])?'你加入的圖':'')||(d=>d?shorten(d.text,60)||'還沒送出的修改':'')(noctqApart.last()?.[1]),stepBack,inSet:()=>backToSet()?.total??0,show,open,make,gather,browse:browseAll,setOut,making:()=>making,reuse:reuse_,toWall,rest:settle,onWall,makeWay,awaits:()=>coming?.id,source,sync,refreshReport,large,pictures,picture:()=>resultView&&photo.complete&&photo.naturalWidth?photo:null,info:openInfo,library:openHistory,current:()=>job?.id??null,waitsFor:id=>!job||job.id===id||id===data.redrawing&&!!data.jobs.find(j=>j.id===id&&j.options?.redraw_of===job.id),onDraft:atBase,maskState,renderNext,advance:(old,j)=>{if(old===job?.id&&!fromSet)follow(j)},pick,whole:()=>!!abreast&&!!asWhole()};
}
