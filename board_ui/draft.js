'use strict';
/* The box for a picture, as shared.js sees it: what stands in it, and how it takes over what another device wrote.
   What is the same already is not touched, so nothing moves under a hand: no picture opens, nothing scrolls, and no keyboard comes up.
   This file is read after board.js. */
draftBox=(()=>{
 const files=noctqShared.pictures,isId=key=>/^[a-f0-9]{32}$/.test(key??''),NOT_YET={};
 const tile=sign=>URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320"><rect width="480" height="320" fill="#1b1d27"/><g fill="none" stroke="#8b90a5" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">'+sign+'</g></svg>'],{type:'image/svg+xml'}));
 const COMING=tile('<path d="M240 100v96m-40-38 40 40 40-40M170 232h140"/>'),CLOSED=tile('<path d="M160 108h56l20 24h84v84H160z"/>');
 // rest: what stays in the box after a job was sent. It is no draft before he changes something of it.
 let rest=saved.rest?{...saved.rest,pictures:[null,null],area:null}:null,theirs=null,device='';

 // ---------- what stands in the box ----------
 const nameOf=blob=>{const is=files.now(blob);if(is===undefined)throw NOT_YET;return is;};
 const shot=s=>{const name=s?.waits||(s?.file?nameOf(s.file):null);return name?{name,label:s.label,...(s.look?{look:s.look}:{})}:null;};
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
 // Without its base picture the box shows neither the second one nor the area. They go back as they came.
 function whole(){
  const lost=awayBase?.parts,area=lost?lost.area:regionWaits??(regionFile?{mask:nameOf(regionFile),pose:regionFile.pose?nameOf(regionFile.pose):null}:null);
  return {
   key:shot(slots[0])?'photo':previous?.id??awayBase?.id??'new',
   body:{prompt:prompt.value,intent,adoptedStyle,negative:wantedNegative,art:artOf(art),pictures:lost?lost.pictures??[null,null]:[shot(slots[0]),shot(slots[1])],area:area?.mask?{mask:area.mask,pose:area.pose??null}:null,
    settings:{preset:wantedPreset,aspect:wantedAspect,size:size.value,backdrop,allSteps,artPicked,artBefore:artBefore?{art:artOf(artBefore.art)}:null,pin,written,lengths:{...lengths},writes:{...writes},expand:writesNow(),
     vary:varyWords.checked,seed:testSeed.value,count:quantity.value,reach:el('regionReach').checked,role:window.noctqRole?.value??''}},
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
  else if(old.trim()&&old!==theirs)wordsBack={text:old,mark:written,now:text,undone:false,theirs:true};
  theirs=text;
  const here=document.activeElement===prompt,from=prompt.selectionStart,to=prompt.selectionEnd,top=prompt.scrollTop;
  prompt.value=text;if(here)prompt.setSelectionRange(caretAfter(old,text,from),caretAfter(old,text,to));prompt.scrollTop=top;
 }
 // The tile of a photo that is not here yet. The photo takes its place without another object, so nothing that hangs on it gets lost.
 function photo(i,{name,label,look,waits}){
  setSlot(i,null,label??'照片',COMING,true);const s=slots[i];s.waits=name??waits;s.since=Date.now();s.look=look??null;
  void files.bring(s.waits).then(blob=>{
   if(slots[i]!==s)return;
   const file=blob instanceof File?blob:new File([blob],s.label,{type:blob.type});files.know(file,s.waits);
   if(wroteAs&&!wroteAs.file&&i===0)wroteAs.file=file;
   s.file=file;s.url=URL.createObjectURL(file);s.blob=true;s.waits='';show(i);
  });
 }
 function show(i){el('thumb'+(i+1)).src=slots[i].url;controls(true);studio?.refresh();noctqShared.tell();noctqShared.touched();}
 function area(a){
  if(!a?.mask){if(regionFile||regionWaits)clearRegion();return;}
  if(regionWaits?regionWaits.mask===a.mask&&(regionWaits.pose??null)===(a.pose??null):regionFile&&files.now(regionFile)===a.mask&&(regionFile.pose?files.now(regionFile.pose):null)===(a.pose??null))return;
  regionFile=null;const w=regionWaits={mask:a.mask,pose:a.pose??null,since:Date.now()};el('regionClear').hidden=false;el('regionStatus').textContent='選區還沒傳到，傳完就會出現。';
  void Promise.all([w.mask,w.pose].map(name=>name&&files.bring(name))).then(([mask,pose])=>{
   if(regionWaits!==w)return;
   const png=(blob,name,is)=>{const f=new File([blob],name,{type:'image/png'});files.know(f,is);return f;};
   regionWaits=null;regionFile=png(mask,'選區.png',w.mask);if(pose)regionFile.pose=png(pose,'pose.png',w.pose);
   el('regionStatus').textContent='已帶回選區。';controls(true);noctqShared.tell();noctqShared.touched();
  });
 }
 function lookFrom(a){
  if(!a?.key)return NO_ART;
  const names=a.once?.pictures??[],now=savedArt({...a,once:a.once&&{...a.once,pictures:names}}),once=now.once;
  if(once?.waits){
   once.names=names;
   void Promise.all(names.map(files.bring)).then(all=>{if(art.once!==once&&artBefore?.art.once!==once)return;once.pictures=all;delete once.waits;delete once.names;keepOnce();controls(true);noctqShared.touched();});
  }
  return now;
 }
 const parts=b=>{const y=slots[0]?b.pictures?.[1]:null;if(!y)setSlot2();else if((slots[1]?.waits||slots[1]?.file&&files.now(slots[1].file))!==y.name)photo(1,y);area(slots[0]?b.area:null);};
 const setSlot2=()=>{if(slots[1])setSlot(1);};
 // The base picture is another one of the workbench. In a folder it stays closed: it may be nothing for whoever stands beside this screen.
 function base(j,b,shut=!!j.folder){
  setBase(j,true);const s=slots[0];if(shut){s.shut=s.url;s.url=CLOSED;el('thumb1').src=CLOSED;}
  if(b)parts(b);
 }
 const openBase=()=>{const s=slots[0];if(!s?.shut)return;s.url=s.shut;delete s.shut;show(0);save();};
 const found=id=>data.jobs.find(j=>j.id===id&&j.result&&!j.archived_at&&!j.missing);
 function pictures(row){
  const {key,body:b}=row,x=b.pictures?.[0];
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
  if([...size.options].some(o=>o.value===s.size))size.value=s.size;if(has('backdrop'))backdrop=s.backdrop??'';if(has('allSteps'))allSteps=s.allSteps===true;
  if(has('pin'))pin=s.pin??null;if(has('written'))written=s.written??null;if(s.lengths)lengths={...lengths,...s.lengths};if(s.writes)writes={...writes,...s.writes};
  if(typeof s.expand==='boolean'&&writesNow()!==s.expand&&(usesText()||slots[0]))bringWrites(s.expand);
  if(has('vary'))varyWords.checked=s.vary!==false;more(s);
 }
 // What the page keeps only here.
 function more(s={}){
  if(typeof s.seed==='string')testSeed.value=s.seed;if(typeof s.count==='string'&&s.count)quantity.value=s.count;if(typeof s.reach==='boolean')el('regionReach').checked=s.reach;
  if(typeof s.role==='string'&&window.noctqRole){window.noctqRole.value=s.role;window.noctqRefreshRoles?.();}
 }
 const drawn=()=>{controls(true);count();save();if(restoredDraft)studio?.refresh();};
 function put(row){
  const b=row.body,s=b.settings??{};device=noctqShared.by(row);rest=null;
  setWords(b.prompt??'');intent=b.intent==='style'?'style':'edit';adoptedStyle=b.adoptedStyle??'';wantedNegative=b.negative??null;
  const was=[art,artBefore];pictures(row);
  const same=(have,want)=>{try{return sameValue(artOf(have),want?.key?want:null)}catch{return false}};
  art=same(was[0],b.art)?was[0]:lookFrom(b.art);artPicked=s.artPicked===true;artBefore=!s.artBefore?null:same(was[1]?.art,s.artBefore.art)?was[1]:{art:lookFrom(s.artBefore.art)};
  choices(s);drawn();
 }
 // Sent or cleared elsewhere. A finished base picture stays, and the next one is a single picture again, as after 送出.
 function clear(){
  setWords('');wordsBack=null;rest=null;setSlot2();if(regionFile||regionWaits)clearRegion();size.value='';quantity.value='1';
  if(awayBase||slots[0]?.file||slots[0]?.waits){previous=pin=null;setSlot(0,null,null,null,true);}
  adoptedStyle='';intent='edit';drawn();
 }

 // ---------- after a reload ----------
 // The words and the choices are there already, see the last lines of board.js. Pictures come from this browser, or else from the workbench.
 function restore({key,body:b}){
  if(key==='photo'&&b.pictures?.[0]&&!slots[0]){photo(0,b.pictures[0]);parts(b);}
  else if(isId(key)&&!slots[0])awayBase={...(awayBase?.id===key?awayBase:{}),id:key,parts:b};
  more(b.settings);drawn();
 }
 // The list of pictures is here for the first time.
 function first(){
  const away=awayBase,j=away&&found(away.id);
  if(j&&!slots[0]){const kept=art,cut=backdrop;base(j,away.parts,!!away.shut&&!!j.folder);if(lookOf(j))art=kept;backdrop=cut;controls(true);}
  else{if(away)away.gone=true;if(!slots[0]&&artBefore&&!away?.parts){takeOffLook();controls(true);}}
 }
 // A picture that was not there may have come back from the trash, or out of a folder.
 function polled(seq){
  const away=awayBase;if(!away||slots[0])return;
  const j=found(away.id);if(!j){if(!away.gone&&seq>away.since){away.gone=true;noctqShared.tell();}return;}
  const kept=[art,artBefore,artPicked,backdrop,pin,size.value];base(j,away.parts);[art,artBefore,artPicked,backdrop,pin,size.value]=kept;controls(true);studio?.refresh();noctqShared.tell();
 }

 const coming=()=>[...slots.filter(s=>s?.waits).map(s=>[s.waits,s.since]),...(regionWaits?[[regionWaits.mask,regionWaits.since]]:[]),...(art.once?.names??[]).map(name=>[name,0])];
 const own=()=>[...slots.map(s=>s?.file),regionFile,regionFile?.pose,...(artPictures()??[])].filter(x=>x instanceof Blob);
 let composing=false;prompt.addEventListener('compositionstart',()=>{composing=true;});for(const kind of ['compositionend','blur'])prompt.addEventListener(kind,()=>{composing=false;});
 const box=noctqShared.addBox({
  name:'picture',line:'draftSay',mine:key=>!key.startsWith('talk:'),within:node=>el('form').contains(node),
  read,put,clear,restore,words:b=>({prompt:b?.prompt??'',adoptedStyle:b?.adoptedStyle??''}),
  calm:()=>restoredDraft&&!sending&&!restoring&&!assisting&&!reading&&!composing&&!document.querySelector('#drawDialog[open],#styleDialog[open]')&&!window.noctqUnapplied?.(),
  sent:()=>err(),
  lost(){
   const late=coming().filter(([,since])=>Date.now()-since>900);
   if(late.length)return [late.some(([name])=>files.here(name))?'照片正在傳過來。':'照片還'+(device?'在'+device+'上':'沒傳到')+'，傳完就會出現。'];
   if(slots[0]?.shut)return ['底圖在資料夾裡','顯示',openBase];
   return awayBase?.gone&&read()?['原本的底圖不在了，這句現在沒有底圖。']:null;
  },
  title:({body:b})=>b.prompt?.trim()||b.adoptedStyle?.trim()||'只有圖片，還沒寫字',
  picture:({body:b,base:j})=>{const name=b.pictures?.find(Boolean)?.name;return name?files.here(name)?'/api/shared/picture/'+name:'':j&&!j.folder&&!j.archived_at?j.result?.thumb_url??'':'';},
 });
 return {box,first,polled,photo,openBase,rest:()=>rest,
  // A job was sent, and he typed nothing new.
  rests(){rest=null;try{rest=material(whole());}catch(e){if(e!==NOT_YET)throw e;}},
  waiting:()=>coming().length>0,named:()=>files.settled(own()),
  // A reload would lose a picture: what is left of the last job is not kept, and one that was just added is on its way to the disk.
  unsafe:()=>{const all=[...slots.map(s=>s?.file),regionFile].filter(Boolean);return all.length>0&&(!read()||all.some(f=>{const is=files.now(f);return !is||!files.stored(is);}));}};
})();
