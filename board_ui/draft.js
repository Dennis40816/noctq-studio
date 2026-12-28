'use strict';
/* The box for a picture, as shared.js sees it: what stands in it, and how it takes over what another device wrote.
   Two sentences wait there, see createStudio in board.js: one for a new picture, and a change. Each has a part of its own here, and is worked on in the same way, also while the other one is in the box.
   What is the same already is not touched, so nothing moves under a hand: no picture opens, nothing scrolls, and no keyboard comes up.
   This file is read after board.js. */
draftBox=(()=>{
 const files=noctqShared.pictures,isId=key=>/^[a-f0-9]{32}$/.test(key??''),NOT_YET={};
 const tile=sign=>URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320"><rect width="480" height="320" fill="#1b1d27"/><g fill="none" stroke="#8b90a5" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">'+sign+'</g></svg>'],{type:'image/svg+xml'}));
 const COMING=tile('<path d="M240 100v96m-40-38 40 40 40-40M170 232h140"/>'),CLOSED=tile('<path d="M160 108h56l20 24h84v84H160z"/>');

 // ---------- what stands in the box ----------
 const nameOf=blob=>{const is=files.now(blob);if(is===undefined)throw NOT_YET;return is;};
 const shot=s=>{const name=s?.waits||(s?.file?nameOf(s.file):null);return name?{name,label:s.label,...(s.look?{look:s.look}:{}),...(s.of?{of:s.of}:{})}:null;}; // of: the finished picture that this file is, see baseNow() in paper.js.
 // A picture of a look may still be an address. It gets its name when its bytes are here, and is left out when they cannot be read.
 const fetched=new Map();
 function lookName(x){
  if(typeof x!=='string')return nameOf(x);
  if(!fetched.has(x)){fetched.set(x,undefined);void pictureFile(x).then(files.name).catch(()=>null).then(name=>{fetched.set(x,name);noctqShared.touched();});}
  const name=fetched.get(x);if(name===undefined)throw NOT_YET;return name;
 }
 function artOf(a){
  if(!a?.key)return null;
  const {pictures,waits,names,...once}=a.once??{};
  if(waits&&!names)throw NOT_YET;
  return {key:a.key,values:a.values,...(a.anew?{anew:true}:{}),...(typeof a.lora==='string'?{lora:a.lora}:{}),...(a.once?{once:{...once,pictures:names??(pictures??[]).map(lookName).filter(Boolean)}}:{})};
 }
 // What is chosen for every picture belongs to the sentence that is in the box. The other one keeps what it was written with, until somebody goes to it.
 function choicesOf(c){
  const {art,artPicked,artBefore,negative,lengths,writes,...more}=c;
  return {art:artOf(art),negative,settings:{...more,artPicked,artBefore:artBefore?{art:artOf(artBefore.art)}:null,lengths,writes}};
 }
 const areaOf=f=>f?{mask:nameOf(f),pose:f.pose?nameOf(f.pose):null}:null;

 let composing=false;prompt.addEventListener('compositionstart',()=>{composing=true;});for(const kind of ['compositionend','blur'])prompt.addEventListener(kind,()=>{if(composing){composing=false;noctqShared.plan(0);}});
 const found=id=>data.jobs.find(j=>j.id===id&&j.result&&!j.archived_at&&!j.missing);
 const close=()=>{const s=slots[0];if(!s||s.shut)return;s.shut=s.url;s.url=CLOSED;s.hid=s.result;s.result=null;el('thumb1').src=CLOSED;};
 // What the button said was missing is here now, or was taken out.
 const coming=(d=studio.box(studio.kind()))=>[...d.slots.filter(s=>s?.waits).map(s=>[s.waits,s.since]),...(d.regionWaits?[[d.regionWaits.mask,d.regionWaits.since]]:[]),...(art.once?.names??[]).map(name=>[name,0])];
 const arrived=()=>{if(studio&&el('error').textContent===NOT_HERE&&!coming().length)err();};

 const now=()=>both[studio.kind()],old=saved.aside,before=old?old.kind==='new'?'change':'new':saved.previous?'change':'new'; // Which of the two was in the box.
 function one(kind){
 const from=kind===before?saved:old?.kind===kind?old:{},live=()=>studio.kind()===kind,sentence=()=>studio.box(kind),MINE=kind==='new'?'mine':'mine.change';
 // rest: what stays in the box after a job was sent. It is no draft before he changes something of it.
 let rest=from.rest?{...from.rest,pictures:[null,null],area:null}:null,theirs=null,device='',mine=from.mine?{...from.mine,art:savedArt(from.mine.art),artBefore:from.mine.artBefore&&{art:savedArt(from.mine.artBefore.art)}}:null;

 // Without its base picture the box shows neither the second one nor the area. They go back as they came.
 function whole(){
  const d=sentence(),lost=d.wants?.parts,area=lost?lost.area:d.regionWaits??areaOf(d.region),held=!live()&&box.held()?.body;
  const c=held?{art:held.art,negative:held.negative,settings:held.settings}:choicesOf(!live()&&d.commons||studio.common());
  return {
   key:kind==='new'?'new':shot(d.slots[0])?'photo':d.previous?.id??d.wants?.id??'new',
   body:{prompt:d.text,intent:d.intent,adoptedStyle:d.adoptedStyle,negative:c.negative,art:c.art,pictures:lost?lost.pictures??[null,null]:[shot(d.slots[0]),shot(d.slots[1])],area:area?.mask?{mask:area.mask,pose:area.pose??null}:null,
    settings:{...c.settings,size:d.size,backdrop:d.backdrop,pin:d.pin,written:d.written,guests:d.guests&&d.guests!==NO_GUESTS?d.guests:null,...(live()?{expand:writesNow()}:{}),reach:d.reach,role:d.role}},
  };
 }
 const material=({body:b})=>({prompt:b.prompt,pictures:b.pictures,area:b.area,adoptedStyle:b.adoptedStyle,size:b.settings.size});
 function read(){
  let now;try{now=whole();}catch(e){if(e===NOT_YET)return undefined;throw e;}
  const is=material(now);if(rest&&!sameValue(is,rest))rest=null;
  return !rest&&(is.prompt.trim()||is.pictures.some(Boolean)||is.area||is.adoptedStyle.trim()||is.size)?now:null;
 }

 // ---------- what comes from another device ----------
 function setWords(text){
  const old=prompt.value;if(old===text)return;
  // His own last words stay one press away.
  if(wordsBack?.theirs&&old===wordsBack.now)wordsBack.now=text;
  else if(old.trim()&&old!==theirs)wordsBack={text:old,mark:written,guests,now:text,undone:false,theirs:true};
  theirs=text;
  const here=document.activeElement===prompt,from=prompt.selectionStart,to=prompt.selectionEnd,top=prompt.scrollTop;
  prompt.value=text;if(here)prompt.setSelectionRange(caretAfter(old,text,from),caretAfter(old,text,to));prompt.scrollTop=top;
 }
 // The tile of a photo that is not here yet. The photo takes its place without another object, so nothing that hangs on it gets lost.
 function photo(i,{name,label,look,of,waits}){
  setSlot(i,null,label??'照片',COMING,true);const s=slots[i];s.waits=name??waits;s.since=Date.now();s.look=look??null;s.of=of;
  void files.bring(s.waits).then(blob=>{
   const here=slots[i]===s,file=blob instanceof File?blob:new File([blob],s.label,{type:blob.type});files.know(file,s.waits);
   if(here&&wroteAs&&!wroteAs.file&&i===0)wroteAs.file=file;
   s.file=file;s.url=URL.createObjectURL(file);s.blob=true;s.waits=''; // Also for a sentence that waits elsewhere.
   if(here)show(i);else if(studio.box().slots[i]===s)studio.amend({});arrived();
  });
 }
 function show(i){el('thumb'+(i+1)).src=slots[i].url;controls(true);studio.refresh();noctqShared.tell();noctqShared.touched();}
 function area(a){
  if(!a?.mask){if(regionFile||regionWaits)clearRegion();return;}
  if(regionWaits?regionWaits.mask===a.mask&&(regionWaits.pose??null)===(a.pose??null):regionFile&&files.now(regionFile)===a.mask&&(regionFile.pose?files.now(regionFile.pose):null)===(a.pose??null))return;
  regionFile=null;const w=regionWaits={mask:a.mask,pose:a.pose??null,since:Date.now()};el('regionClear').hidden=false;el('regionStatus').textContent='選區還沒傳到，傳完就會出現。';
  void Promise.all([w.mask,w.pose].map(name=>name&&files.bring(name))).then(([mask,pose])=>{
   const here=regionWaits===w;if(!here&&studio.box().regionWaits!==w)return;
   const png=(blob,name,is)=>{const f=new File([blob],name,{type:'image/png'});files.know(f,is);return f;},file=png(mask,'選區.png',w.mask),says='已帶回選區。';if(pose)file.pose=png(pose,'pose.png',w.pose);
   if(!here)return studio.amend({region:file,regionWaits:null,says});
   regionWaits=null;regionFile=file;el('regionStatus').textContent=says;controls(true);noctqShared.tell();noctqShared.touched();arrived();
  });
 }
 function lookFrom(a){
  if(!a?.key)return NO_ART;
  const names=a.once?.pictures??[],now=savedArt({...a,once:a.once&&{...a.once,pictures:names}}),once=now.once;
  if(once?.waits){
   once.names=names;
   void Promise.all(names.map(files.bring)).then(all=>{once.pictures=all;delete once.waits;delete once.names;if(art.once!==once&&artBefore?.art.once!==once)return;keepOnce();controls(true);noctqShared.touched();arrived();});
  }
  return now;
 }

 // ---------- the style that he chose here ----------
 // A style is no sentence, so nothing on the workbench holds it. When the first words come from the other device, the choice of this one is kept here.
 // mine: {art, artPicked, artBefore, count, stays}. stays: the sentence has no style of its own, so the box goes on with this one, and it goes along with the first thing that is written here.
 // Without stays the sentence has another one. Then this one waits until the sentence is over.
 const onceOf=m=>[m.art,m.artBefore?.art].map(a=>a?.once).find(once=>once?.pictures||once?.waits);
 function chosen(){
  const style=artPicked&&!!art.key||art.key==='once'||artBefore?.art.key==='once';
  return style||quantity.value!==usualCount()?{style,art,artPicked,artBefore,count:quantity.value,usual:usualCount(),stays:true}:null;
 }
 // Its pictures get a place of their own, for the ones of the sentence take the usual one.
 function putAway(){
  mine.stays=false;const once=onceOf(mine),all=once?.pictures;if(!all)return;
  void Promise.all(all.map(pictureFile)).then(async files=>{if(once.pictures===all)once.pictures=files;if(mine&&onceOf(mine)===once)await lookPictures.put(MINE,files);}).catch(()=>{});
 }
 if(mine&&!mine.stays){const once=onceOf(mine);if(once?.waits)void lookPictures.read(MINE).catch(()=>[]).then(files=>{once.pictures=files;delete once.waits;});}
 // The sentence is over.
 function giveBack(count){
  const m=mine;mine=null;if(!m)return;if(count||!m.stays)quantity.value=countOf(m);
  if(m.stays)return;void lookPictures.put(MINE,[]).catch(()=>{});if(!m.style)return;
  if(slots[0]&&!m.artPicked)artBefore={art:m.artBefore?.art??m.art};else{art=m.art;artPicked=m.artPicked;artBefore=m.artBefore;}
 }
 const parts=b=>{const y=slots[0]?b.pictures?.[1]:null;if(!y)setSlot2();else if((slots[1]?.waits||slots[1]?.file&&files.now(slots[1].file))!==y.name)photo(1,y);area(slots[0]?b.area:null);};
 const setSlot2=()=>{if(slots[1])setSlot(1);};
 // The base picture is another one of the workbench. In a folder it stays closed: it may be nothing for whoever stands beside this screen.
 function base(j,b,shut=!!j.folder&&(studio?.onWall()!==false||studio.current()!==j.id)){ // Not when he looks at it on the canvas.
  setBase(j,true);if(shut)close();
  if(b)parts(b);
 }
 const openBase=()=>{const s=slots[0];if(!s?.shut)return;s.url=s.shut;s.result=s.hid??null;delete s.shut;delete s.hid;show(0);save();};
 function pictures(row){
  const {key,body:b}=row,x=b.pictures?.[0];if(kind==='new'){if(slots[0]||awayBase||slots[1]||regionFile||regionWaits)clearRefs(true);return;}
  if(key==='photo'&&x){if((slots[0]?.waits||slots[0]?.file&&files.now(slots[0].file))!==x.name){previous=null;photo(0,x);}}
  else if(isId(key)){
   if(previous?.id!==key||!slots[0]){
    const j=found(key)??(row.base?.result?.url&&!row.base.archived_at&&!row.base.missing?row.base:null);
    if(j)return base(j,b);
    previous=null;if(slots[0])setSlot(0,null,null,null,true);setSlot2();awayBase={id:key,gone:row.base===null||!!row.base,since:requestNumber,parts:b};return;
   }
  }else{previous=null;if(slots[0]||awayBase)setSlot(0,null,null,null,true);}
  parts(b);
 }
 function choices(s={}){
  const has=k=>s[k]!==undefined;
  if(typeof s.preset==='string')wantedPreset=s.preset;if(typeof s.aspect==='string')wantedAspect=s.aspect;renderChoices();
  if([...size.options].some(o=>o.value===s.size))size.value=s.size;if(has('backdrop'))backdrop=s.backdrop??'';if(has('allSteps'))allSteps=s.allSteps===true;if(has('fineSteps'))fineSteps=s.fineSteps===true;if(STEP_KINDS.includes(s.editSteps))editSteps=s.editSteps;if(has('sampling'))noctqWays.put(s.sampling);if(has('places'))noctqPlaces.put(s.places);
  if(has('pin'))pin=s.pin??null;if(has('written'))written=s.written??null;guests=guestsFrom(s.guests);if(typeof s.avoid==='string')wantedAvoid=s.avoid;if(s.lengths)lengths={...lengths,...s.lengths};if(s.writes)writes={...writes,...s.writes};
  if(typeof s.expand==='boolean'&&writesNow()!==s.expand&&(usesText()||slots[0]))bringWrites(s.expand);
  if(has('vary'))varyWords.checked=s.vary!==false;more(s);
 }
 // What the page keeps only here.
 function more(s={}){
  if(typeof s.seed==='string')testSeed.value=s.seed;if(typeof s.count==='string'&&s.count)quantity.value=countOf(s);if(typeof s.reach==='boolean')el('regionReach').checked=s.reach;
  if(typeof s.role==='string'&&window.noctqRole){window.noctqRole.value=s.role;window.noctqRefreshRoles?.();}
 }
 const drawn=()=>{controls(true);count();save();if(restoredDraft)studio.refresh();};
 function put(row,before,asked){
  const b=row.body,s=b.settings??{},styled=!!(b.art?.key||s.artBefore),here=row.key==='new'||isId(row.key)&&previous?.id===row.key;device=noctqShared.by(row);rest=null;
  if(asked)composerRevision=++revisions; // A job that is on its way must not empty the box for it.
  if(!before&&!mine)mine=chosen();
  if(mine?.stays&&(asked||styled||mine.style&&!mine.artPicked&&!here))putAway();
  setWords(b.prompt??'');intent=b.intent==='style'?'style':'edit';adoptedStyle=b.adoptedStyle??'';wantedNegative=b.negative??null;
  const was=[art,artBefore];pictures(row);
  const same=(have,want)=>{try{return sameValue(artOf(have),want?.key?want:null)}catch{return false}};
  art=same(was[0],b.art)?was[0]:lookFrom(b.art);artPicked=s.artPicked===true;artBefore=!s.artBefore?null:same(was[1]?.art,s.artBefore.art)?was[1]:{art:lookFrom(s.artBefore.art)};
  choices(s);if(mine?.stays)goesOn(s);drawn();
 }
 function goesOn(s){if(mine.style)({art,artPicked,artBefore}=mine);if(countOf(s)===usualCount())quantity.value=countOf(mine);}
 // The first thing that is written here takes the choice along.
 function add(body,now){
  if(!mine?.stays)return;
  if(mine.style){body.art=now.art;body.settings={...body.settings,artPicked:now.settings.artPicked,artBefore:now.settings.artBefore};}
  body.settings={...body.settings,count:now.settings.count,usual:now.settings.usual};mine=null;
 }
 // Sent or cleared elsewhere. A finished base picture stays, and the next one is a single picture again, as after 送出.
 function clear(){
  setWords('');wordsBack=null;guests=NO_GUESTS;rest=null;setSlot2();if(regionFile||regionWaits)clearRegion();size.value='';quantity.value=usualCount();
  if(awayBase||slots[0]?.file||slots[0]?.waits){previous=pin=null;setSlot(0,null,null,null,true);}
  adoptedStyle='';intent='edit';giveBack(true);drawn();
 }

 // ---------- after a reload ----------
 // The words and the choices are there already, see the last lines of board.js. Pictures come from this browser, or else from the workbench.
 function restore({key,body:b}){
  if(kind==='new'){} // It has no pictures.
  else if(key==='photo'&&b.pictures?.[0]&&!slots[0]){photo(0,b.pictures[0]);parts(b);}
  else if(isId(key)&&!slots[0])awayBase={...(awayBase?.id===key?awayBase:{}),id:key,parts:b};
  more(b.settings);if(mine?.stays&&countOf(b.settings)===usualCount())quantity.value=countOf(mine);drawn();
 }
 // The list of pictures is here for the first time, and the base picture is in it.
 const first=()=>studio.inBox(kind,()=>{
  const away=awayBase,j=away&&found(away.id);if(!j||slots[0])return;
  const kept=art,cut=backdrop,held=pin,at=size.value;base(j,away.parts,!!away.shut&&!!j.folder);if(lookOf(j))art=kept;backdrop=cut;pin=held;controls(true);if(at){size.value=at;controls(true);}
 });
 // A picture that was not there may have come back from the trash, or out of a folder.
 function polled(seq){
  const {wants:away,slots:[there]}=sentence();if(!away||there)return;
  if(!found(away.id)){if(!away.gone&&seq>away.since){away.gone=true;noctqShared.tell();}return;}
  if(!live()&&composing)return; // The box is used for a moment, and that would end the word.
  studio.inBox(kind,()=>{
   const j=found(away.id),kept=[art,artBefore,artPicked,backdrop,pin,size.value];base(j,away.parts);[art,artBefore,artPicked,backdrop,pin,size.value]=kept;controls(true);studio.refresh();
  });noctqShared.tell();
 }

 const own=()=>{const d=sentence();return [...d.slots.map(s=>s?.file),d.region,d.region?.pose,...(live()?artPictures()??[]:[])].filter(x=>x instanceof Blob);};
 const box=noctqShared.addBox({
  name:kind,line:'draftSay',stored:true,mine:key=>!key.startsWith('talk:')&&(key==='new')===(kind==='new'),within:node=>el('form').contains(node),shown:live,
  // Another picture's sentence stays with its picture, see apart.js. It does not come into an empty box by itself.
  fits:row=>!noctqApart.rowOf(row.id),gone:id=>noctqApart.gone(id),says:id=>noctqApart.says(id),
  read,add,over(){if(mine)studio.inBox(kind,()=>{giveBack(false);controls(true);save();});},composing:()=>composing,words:b=>({prompt:b?.prompt??'',adoptedStyle:b?.adoptedStyle??''}),
  put:(...x)=>studio.inBox(kind,()=>put(...x),{came:true}),clear:()=>studio.inBox(kind,clear,{over:true}),restore(row){
   studio.inBox(kind,()=>restore(row));if(noctqHome.start||live()||sentence().keeps||now().held())return;
   const {seed,count,usual}=row.body.settings??{};more({seed,count,usual});renderSeed();controls(true); // What is chosen for every picture was there for the box on the screen as well. A page that is loaded again has it from its place, see home.js.
  },
  // Somebody takes a sentence of the other kind. Its box is on another page.
  enter:()=>studio.goFor(kind),entered(){if(kind==='new')return;studio.toBase();studio.make(true);},
  calm:()=>restoredDraft&&!sending&&!restoring&&!assisting&&!reading&&!composing&&!document.querySelector('#drawDialog[open],#styleDialog[open]')&&!window.noctqUnapplied?.(),
  sent:()=>err(),
  lost(){
   const late=coming().filter(([,since])=>Date.now()-since>900);
   if(late.length)return [late.some(([name])=>files.here(name))?'照片正在傳過來。':'照片還'+(device?'在'+device+'上':'沒傳到')+'，傳完就會出現。'];
   if(slots[0]?.shut)return ['底圖在資料夾裡','顯示',openBase];
   if(!awayBase?.gone||!read())return null;
   const more=[awayBase.parts?.pictures?.[1]&&'第二張圖',awayBase.parts?.area?.mask&&'選區'].filter(Boolean); // The box does not show them, and a job without a base picture cannot use them.
   return ['原本的底圖不在了，這句現在沒有底圖'+(more.length?'，'+more.join('和')+'也不會用到':'')+'。'];
  },
  title:({body:b})=>b.prompt?.trim()||b.adoptedStyle?.trim()||'只有圖片，還沒寫字',
  picture:({body:b,base:j})=>{const name=b.pictures?.find(Boolean)?.name;return name?files.here(name)?'/api/shared/picture/'+name:'':j&&!j.folder&&!j.archived_at?j.result?.thumb_url??'':'';},
 });
 return {box,first,polled,photo,openBase,base,rest:()=>rest,mine:()=>mine,
  // He chose another style by hand, in place of the one that waits.
  chose(){if(mine&&!mine.stays)mine=null;},
  // A job was sent, and he typed nothing new. here: its box is the one on the screen.
  rests(here=true){if(here)giveBack(false);else mine=null;rest=null;try{rest=material(whole());}catch(e){if(e!==NOT_YET)throw e;}},
  named:()=>files.settled(own()),held:()=>box.held()?.id??null,
  // It makes room for another one of its kind. What stood there stays open. resume: it comes back, see exchange() in board.js.
  shelve:()=>box.aside()?.id??null,resume:id=>box.resume(id),
  // A reload would lose a picture: what is left of the last job is not kept, and one that was just added is on its way to the disk.
  unsafe(){const d=sentence(),all=[...d.slots.map(s=>s?.file),d.region].filter(Boolean);return all.length>0&&(!read()||all.some(f=>{const is=files.now(f);return !is||!files.stored(is);}));}};
 }
 const both={new:one('new'),change:one('change')};
 return {of:kind=>both[kind],
  polled(seq){for(const x of Object.values(both))x.polled(seq);},
  photo:(...x)=>now().photo(...x),openBase:()=>now().openBase(),base:(...x)=>now().base(...x),chose:()=>now().chose(),close,arrived,waiting:()=>coming().length>0,
  unsafe:()=>both.new.unsafe()||both.change.unsafe(),
  // Before the two change places what was typed is written, and after it nothing has changed: whoever only goes to another page writes nothing.
  look(){for(const x of Object.values(both))x.box.note();},turned(){for(const x of Object.values(both))x.box.turned();},
  // The words go on as one of the other kind.
  move(from,to){noctqShared.move(both[from].box,both[to].box);}};
})();
