const artPictures=()=>(artUse().key==='once'?art.once:artEntry())?.pictures??[];
// One list: the looks that come with the workbench, and those that the person made.
const GAME_LOOK={name:'日系 3D 遊戲動畫',text:"A still frame from a stylized 3D animated game cinematic, clearly a fully modeled and path-traced 3D character, not a drawing. An original character: [角色身分]. Face: Japanese anime proportions built as a smooth 3D model: very large [眼睛顏色] eyes set wide with big irises and bright catchlights, very tiny pointed nose with almost no nostrils, small mouth with barely any lip definition, small pointed chin, youthful soft doll-like face, clean poreless skin, no freckles. Hair: [髮型與髮色], built from large solid tapered clumps like a sculpted game model, matte, very few fine strands. Skin: warm, smooth, subsurface scattering, visible light and shadow modeling. [表情]. [服裝與動作]. Soft overcast daylight, rim light, shallow depth of field, blurred [背景]. 16:9, medium close-up. Japanese game CG style, not Western cartoon style. No ink outlines, no drawn eyeliner strokes, no cel shading, no 2D illustration look, no photorealism, no text, no logos."};
const artMenu=el('artMenu'),artFields=el('artFields'),NO_ART=Object.freeze({key:'',values:{}});
let looks=[],ownLooks=[],art=NO_ART;
// The looks of one's own are folders on this computer. They come with the page, and it asks for them again when the menu opens.
const otherTabs='BroadcastChannel' in window?new BroadcastChannel('noctq.looks'):null;
const ownNamed=name=>ownLooks.find(x=>x.name===name),asOwn=x=>({...styleTemplates.clean(x),cover:x.cover??undefined,pictures:x.pictures,version:x.version});
// One that has not changed stays the same object, so an open window can tell what it began with.
// One that cannot be read is left out and named in the menu. Its folder stays as it is, and the others do not suffer from it.
let brokenLooks=[];
function takeLooks({styles,broken}){
 const read=[],lost=[...broken];
 for(const x of styles)try{read.push(ownLooks.find(y=>y.name===x.name&&y.version===x.version)??asOwn(x));}catch{lost.push(x.folder);}
 ownLooks=read;brokenLooks=lost;
}
async function askLooks(path='',body){
 const r=await fetch('/api/styles'+path,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-NoctQ-Board':'1'},body:JSON.stringify(body)}:{})});
 const out=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(out.error||'請再試一次。'),{changed:r.status===409});
 return out;
}
let looksWritten=0,looksLine=Promise.resolve();
async function readOwnLooks(){
 let written,list;do{written=looksWritten;list=await askLooks();}while(written!==looksWritten); // An answer from before the last write is an old one.
 takeLooks(list);renderArt();
}
if(otherTabs)otherTabs.onmessage=()=>void readOwnLooks().catch(()=>{});
try{takeLooks(JSON.parse(PAGE.looks));}catch{/* The menu asks for them again. */}
// One write after the other, so each of them knows the version that the one before it left.
const inTurn=work=>looksLine=looksLine.catch(()=>{}).then(work);
function lookWritten(){looksWritten++;otherTabs?.postMessage('');renderArt();}
// A look that this page wrote stays the same object too: a window that is open does not take the change for one of somebody else.
async function keepLook(path,body){
 const now=asOwn(await askLooks(path,body)),was=ownNamed(now.name);
 if(was){for(const key in was)delete was[key];Object.assign(was,now);}else ownLooks.push(now);
 lookWritten();return was??now;
}
// The folder that gets it may have another name, when a different one with this name is there. taken: names that it must not get.
const addLook=({cover,pictures,taken,...look})=>inTurn(()=>keepLook('/add',{...styleTemplates.clean(look),cover,pictures,taken}));
// was: the look that it replaces, as this page read it. Without one the name must be new.
const saveLook=(look,was)=>inTurn(()=>keepLook('/save',{...look,version:was?.version}));
const deleteLook=look=>inTurn(async()=>{await askLooks('/delete',{name:look.name,version:look.version});ownLooks=ownLooks.filter(x=>x.name!==look.name);lookWritten();});
// A change that fits every version of the look, such as another file in use. When somebody else wrote it meanwhile, theirs gets the change.
const changeLook=(name,change)=>inTurn(async()=>{
 for(let again=false;;again=true){
  const look=ownNamed(name);if(!look)throw Error('找不到畫風「'+name+'」，可能已經刪除。');
  try{return await keepLook('/save',{...styleTemplates.clean(change(look)),version:look.version});}
  catch(e){if(again||!e.changed)throw e;await readOwnLooks();}
 }
});
// Before the looks had folders, this browser kept them. They go there once, one after the other, and stay here as they were. Nothing reads them after that.
// What has arrived is noted word for word, with its name there: a move that broke off goes on, and a look that is deleted later does not come back.
const moveLooks=(()=>{
 const MOVED='noctq.styleTemplates.moved',PINS='noctq-style-pins-v154',id=JSON.stringify,left=[],bare=new Set();let why='';
 const read=key=>{try{return JSON.parse(localStorage.getItem(key));}catch{return null;}},list=key=>{const v=read(key);return Array.isArray(v)?v:[];};
 const all=list('noctq.styleTemplates.v1'),moved=()=>Object(read(MOVED)),waiting=()=>{const names=moved();return all.filter(x=>!(id(x) in names));},mine=waiting(); // Before the draft is read, which another tab may be changing right now.
 // Another browser may have brought a different one with this name. The draft and the pins of this one mean its own.
 const follow=(old,name)=>{if(name&&name!==old.name&&art.key==='m:'+old.name)setArt({...art,key:'m:'+name});};
 return async()=>{
  if(!mine.length)return;
  await navigator.locks.request('noctq.looks',async()=>{ // Two tabs may open at once.
   for(const old of waiting())try{
    const look=styleTemplates.clean(old),sent=file=>bytes(file).catch(()=>{bare.add(look.name);});
    const [covers,pictures]=await Promise.all(['c:m:','m:'].map(key=>lookPictures.read(key+look.name)));
    const cover=covers[0]&&await sent(covers[0]),shown=(await Promise.all(pictures.map(sent))).filter(Boolean);
    const {name}=await addLook({...look,cover,pictures:shown,taken:all.filter(x=>x!==old).map(x=>x?.name)});
    follow(old,name);
    localStorage.setItem(PINS,id(list(PINS).map(x=>x===look.name?name:x)));localStorage.setItem(MOVED,id({...moved(),[id(old)]:name}));
   }catch(e){left.push(old?.name);why=reason(e,'');}
  });
  await readOwnLooks().catch(()=>{});
  for(const old of mine)follow(old,moved()[id(old)]);
  controls(true);
  if(left.length)toastError('自訂畫風「'+left.join('」、「')+'」還沒有搬到這台電腦的資料夾。它們還在這個瀏覽器裡，重新整理頁面會再搬一次。'+why);
  else if(bare.size)toastError('自訂畫風「'+[...bare].join('」、「')+'」有圖片讀不出來，沒有搬到資料夾。請打開它，再加一次圖片。');
 };
})();
const looksReady=lookPictures.read('once').catch(()=>[]).then(files=>{
 const once=onceNow();if(once?.waits&&!once.names){once.pictures=keptOnce=files;delete once.waits;}
 renderArt();noctqShared.touched();return moveLooks();
}).catch(()=>{});
// The LoRA files that the workbench can draw with: {file,name,text,bytes}. A training names its files <its name>-v<number>-<steps>.
let trainedFiles=[],trainedRead=false;
const trials=new Map();
async function readTrained(){
 try{const r=await fetch('/api/trained-styles',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(r.ok){trainedFiles=await r.json();trainedRead=true;trials.clear();return true;}}
 catch{/* The list stays as it is. */}
}
void readTrained();
const wordsOf=file=>trainedFiles.find(x=>x.file===file)?.text??'';
const madeBy=file=>{const m=/^(.+)-v(\d+)-(\d+)\.safetensors$/.exec(file);return m&&{name:m[1],version:Number(m[2]),steps:Number(m[3])};};
const loraName=(file,look='')=>{const m=madeBy(file);return m?(m.name===look?'':m.name+' ')+'第 '+m.version+' 版 · '+m.steps+' 步':file.replace(/\.safetensors$/,'');};
const loraLost=file=>trainedRead&&!trainedFiles.some(x=>x.file===file);
const loraLabel=(file,look)=>loraName(file,look)+(loraLost(file)?'（找不到檔案）':'');
// The newest training first, and in each the fewest steps first.
const inOrder=files=>files.map(file=>[file,madeBy(file)]).sort(([,a],[,b])=>!a-!b||a&&(b.version-a.version||a.name.localeCompare(b.name)||a.steps-b.steps)||0).map(x=>x[0]);
// What a file draws, to see before it is chosen: the first scenes that every result of its training drew, or else the last pictures that were made with it.
async function samplesOf(file){
 const made=madeBy(file);
 if(made&&!trials.has(made.name))trials.set(made.name,fetch('/api/training/'+encodeURIComponent(made.name),{cache:'no-store',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():null).catch(()=>null));
 const drawn=(made&&(await trials.get(made.name))?.results.find(r=>r.file===file)?.pictures.filter(Boolean)||[]).map(f=>'/api/training/'+encodeURIComponent(made.name)+'/picture/'+encodeURIComponent(f)+'?of=trial');
 return (drawn.length?drawn:data.jobs.filter(j=>j.status==='done'&&j.options?.style?.lora===file).map(j=>'/api/thumb/'+j.id)).slice(0,2);
}
// Pointing at a file shows that, and the words it is drawn with.
const samples=new WeakMap();
function sample(label,file,look){
 label.classList.add('sample');
 samples.set(label,{pictures:()=>samplesOf(file),words:()=>{
  if(loraLost(file))return '找不到這個檔案。請再匯入一次，或從路徑讀入。';
  const row=look.loras?.find(x=>x.file===file),said=row?.text??(row?look.text:wordsOf(file)||look.text)??'';
  return [said.length>90?said.slice(0,90)+'…':said,row&&row.strength!==1?'強度 '+row.strength:''].filter(Boolean).join('\n');
 }});
 return label;
}
// What a look can be drawn with: its own files, and the other results of the same training.
function loraOffers(look){
 const own=(look.loras??[]).map(x=>x.file),names=new Set([look.name,...own.map(f=>madeBy(f)?.name).filter(Boolean)]);
 return inOrder([...new Set([...own,...trainedFiles.map(x=>x.file).filter(f=>names.has(madeBy(f)?.name??''))])]);
}
// The look with this file in use. A file that was trained here brings its own words. They stay beside the words of the look, which the person may have written.
function withLora(look,file,{words='',source='',strength=1}={}){
 const rows=look.loras??[],had=rows.find(x=>x.file===file),first=!!words&&!look.text?.trim();
 const row={file,strength,...(words&&!first&&words!==look.text?{text:words,soft:true}:{}),...(source?{source}:{})};
 return {...look,...(first?{text:words,soft:true}:{}),loras:had?rows.map(x=>x===had&&source?{...x,source}:x):[...rows,row],lora:file};
}
// A result becomes a look of one's own: in the look that has others of the same training, in the one with this name, or as a new one.
async function addTrained(title,words,file){
 await readOwnLooks();
 const name=[GAME_LOOK,...looks].some(x=>x.name===title)?title+'（訓練）':title;
 const had=ownLooks.find(x=>x.loras?.some(l=>madeBy(l.file)?.name===title))??ownNamed(name),join=look=>withLora(look,file,{words});
 return (await (had?changeLook(had.name,join):addLook(join({name,text:''})))).name;
}
// A borrowed style is a style already.
const artAllowed=()=>intent!=='style';
// The style that a word of the sentence names, or the chosen one.
const artUse=()=>{const key=noctqPlan.now('style');return key&&key!==art.key?{key,values:{}}:art;};
function artEntry(key=artUse().key){
 if(key==='once')return art.once??null;
 return looks.find(x=>'s:'+x.id===key)??[GAME_LOOK,...ownLooks].find(x=>'m:'+x.name===key)??null;
}
const artAs=(entry=artEntry())=>entry&&styleTemplates.drawn(entry,artUse().lora);
const artKeys=()=>artUse().key==='once'?[]:styleTemplates.fields(artAs()?.text??'');
// {name,text} and its ways, or {name,problem} while it cannot be sent.
function artNow(){
 const entry=artAllowed()?artEntry():null;if(!entry)return null;
 const as=artAs(entry);
 if(artUse().key==='once')return {name:entry.name,...as};
 // A gap that nobody filled is filled when the picture is drawn, so it holds nothing up.
 const values=artUse().values,gaps=styleTemplates.fields(as.text).filter(k=>!values[k]?.trim());
 try{return {name:entry.name,...as,text:styleTemplates.render(as.text,{...values,...Object.fromEntries(gaps.map(k=>[k,'['+k+']']))}),...(gaps.length?{gaps}:{})};}
 catch(e){return {name:entry.name,problem:e.message};}
}
// The style that a picture was drawn in. Edits without one of their own keep the style of the picture they began with.
const lookOf=j=>j?.options?.style??j?.options?.wears??null;
// The base picture is in the chosen style already, so an edit keeps it and does not redraw the rest. art.anew: chosen once more, to have it redrawn.
function wearsArt(){
 const now=usesText()?null:artNow(),own=slots[0]?.look;
 return !!now?.text&&!!own&&!art.anew&&(now.text===own.text||now.name===own.name&&!artKeys().length);
}
const sameFile=()=>(artNow()?.lora??'')===(slots[0]?.look?.lora??'');
// What a style without words was sent for last. A second click must not repeat it.
let restyled=null;
// An edit needs only the style, when that is a new one for the picture. A new picture needs words, unless the person's own template holds them.
const artAlone=()=>!!artNow()?.text&&(usesText()?!artUse().key.startsWith('s:'):!(wearsArt()&&sameFile())&&!(restyled?.slot===slots[0]&&restyled.art===art));
const artLength=()=>artNow()?.text?.length??0;
// artPicked: the person chose it and it was not used yet, so no picture changes it. artBefore: what new pictures go on with when the base picture leaves.
let artPicked=false,artBefore=null;
// The looks that were chosen last, in this browser. The menu puts them first, and it changes the order only while it is closed.
const ART_USED='noctq.artUsed',artUsed=()=>{try{const kept=JSON.parse(localStorage.getItem(ART_USED));return Array.isArray(kept)?kept:[];}catch{return [];}};
let artOrder=artUsed();
const byUse=(list,key)=>{const at=x=>(n=>n<0?Infinity:n)(artOrder.indexOf(key(x)));return list.map((x,i)=>[x,at(x),i]).sort((a,b)=>a[1]===b[1]?a[2]-b[2]:a[1]-b[1]).map(x=>x[0]);};
function setArt(next){
 if(next.key&&next.key!=='once')try{localStorage.setItem(ART_USED,JSON.stringify([next.key,...artUsed().filter(k=>k!==next.key)].slice(0,40)));}catch{}
 noctqPlan.tap('style');touchComposer();art=next;artPicked=true;draftBox?.chose();controls(true);save();planAhead();}
// A base picture that has no style keeps the look it has. What was chosen for new pictures waits until it leaves. Gives the name of what waits.
function layAside(){
 if(artPicked||!art.key)return '';
 const name=artBefore?'':artEntry()?.name??'';artBefore??={art};art={...NO_ART};return name;
}
const ownWay=(text,name)=>toast(text+'畫風「'+name+'」先收起來。',()=>{if(artBefore)setArt({...artBefore.art});},'套用畫風');
// The style of this base picture.
function wearLook(j){
 if(artPicked)return '';
 const look=lookOf(j);
 if(!look)return layAside();
 const own=artFrom(look),entry=own.key==='once'&&[GAME_LOOK,...ownLooks].find(x=>x.name===look.name&&!styleTemplates.fields(x.text).length);
 artBefore??={art};art=entry?{key:'m:'+entry.name,values:{}}:own;return '';
}
function takeOffLook(){if(artBefore&&!artPicked)art=artBefore.art;artBefore=null;}
// Which file of the look the next pictures are drawn with. The look keeps the choice.
function chooseLora(file){
 const {key,values}=art,name=key.slice(2),i=ownLooks.findIndex(x=>'m:'+x.name===key);if(i<0)return;
 const change=look=>file?withLora(look,file,{words:wordsOf(file)}):{...look,lora:''};
 ownLooks[i]=change(ownLooks[i]);setArt({key,values}); // It counts at once. The folder follows.
 changeLook(name,change).catch(e=>toastError('這個選擇沒有存下來。'+reason(e,'請再選一次。')));
}
el('artLora').onchange=e=>chooseLora(e.target.value);
// Escape closes the list first, and the menu around it stays.
el('artLora').onkeydown=e=>{if(e.key==='Escape'&&e.target.localName==='option')e.stopPropagation();};
// art.lora: a file other than the one in use, for this draft only, as when the settings of a picture come back.
// pictures: what the job sent along with the style, or null when it could not send any.
function artFrom(style,pictures=null){
 if(!style?.name||!style.text)return NO_ART;
 const drawnBy=x=>[x.lora??'','',...(x.loras??[]).map(l=>l.file)].find(file=>{const as=styleTemplates.drawn(x,file);return as.text===style.text&&sameWays(as,style);});
 for(const [key,x] of [...looks.map(x=>['s:'+x.id,x]),...ownLooks.map(x=>['m:'+x.name,x])]){
  const file=x.name===style.name&&(!pictures||(x.pictures?.length??0)===pictures.length)?drawnBy(x):undefined;
  if(file!==undefined)return {key,values:{},...(file!==(x.lora??'')?{lora:file}:{})};
 }
 return {key:'once',values:{},once:{name:style.name,text:style.text,...lookWays(style),...(pictures?.length?{pictures}:{})}};
}
function savedArt(v){
 if(!v||typeof v.key!=='string'||!v.key)return NO_ART;
 const values=Object.fromEntries(Object.entries(v.values??{}).filter(x=>typeof x[1]==='string'));
 const once=typeof v.once?.name==='string'&&typeof v.once?.text==='string'?{name:v.once.name,text:v.once.text,...lookWays(v.once),...(v.once.pictures?.length||v.once.waits?{waits:true}:{})}:null;
 return v.key==='once'&&!once?NO_ART:{key:v.key,values,...(v.anew===true?{anew:true}:{}),...(once?{once}:{}),...(typeof v.lora==='string'?{lora:v.lora}:{})};
}
function lookItem(key,name,picture){
 const label=document.createElement('label'),radio=document.createElement('input'),shown=document.createElement('span'),said=document.createElement('span');
 label.className='look';radio.type='radio';radio.name='art-look';radio.value=key;shown.className='look-picture';said.textContent=name;shown.setAttribute('aria-hidden','true');
 shown.textContent=key?[...name][0]:'';
 if(picture){const img=document.createElement('img');img.alt='';img.loading='lazy';img.onerror=()=>img.remove();img.src=picture;shown.append(img);}
 radio.onchange=()=>setArt(key==='once'?art:key?{key,values:art.values}:{...NO_ART});
 // A mouse click is a decision, unless the look still has fields to fill or files to choose from. The arrow keys only walk through the list.
 label.onclick=e=>{if(e.detail&&e.target===radio&&key&&key===art.key&&!usesText())setArt({...art,anew:true});if(e.detail&&e.target===radio&&key!==artUse().key)radio.onchange(); // The browser tells of the change only after this, and what follows asks for the new one.
  if(e.detail&&e.target===radio)queueMicrotask(()=>{const entry=artEntry(),atHome=studio.home();if(!artKeys().length&&!(ownLooks.includes(entry)&&(atHome||loraOffers(entry).length>1))){artMenu.open=false;if(!atHome)caret();}});};
 radio.onclick=e=>{if(!e.detail)e.stopPropagation();};
 label.append(radio,shown,said);return label;
}
let artListed='',artShownFields='',artShownLoras='';
function renderArt(){
 const entry=artEntry(),now=artNow(),own=[GAME_LOOK,...ownLooks],shown=artPictures().length,listed=JSON.stringify([artOrder,looks.map(x=>x.id),own.map(x=>[x.name,lookCover('m:'+x.name)]),art.once&&[art.once.name,lookCover('once')]]);
 artMenu.hidden=!artAllowed()||!looks.length&&optionsState==='done'&&!own.length;artMenu.classList.toggle('on',!!now);
 nameEnds(el('artLabel'),now?.name??'不套用');artMenu.querySelector('summary').title=now?'畫風：'+now.name+(now.lora?' · '+loraName(now.lora,now.name):''):'畫風';
 if(artListed!==listed){
  artListed=listed;
  el('artLooks').replaceChildren(...byUse(looks,x=>'s:'+x.id).map(x=>lookItem('s:'+x.id,x.name,'/static/style-'+x.id+'.jpg')));
  el('artOwn').replaceChildren(lookItem('','不指定'),...(art.once?[lookItem('once',art.once.name,lookCover('once'))]:[]),...byUse(own,x=>'m:'+x.name).map(x=>lookItem('m:'+x.name,x.name,lookCover('m:'+x.name))));
  el('artNames').replaceChildren(...looks.map(x=>new Option(x.name,x.name)));
 }
 el('artBroken').hidden=!brokenLooks.length;
 el('artBroken').textContent=brokenLooks.length?'讀不出來的畫風：「'+brokenLooks.join('」、「')+'」。資料夾還在資料目錄的 styles 裡，沒有動過。請修好裡面的 畫風.json，或把資料夾移走，再打開一次選單。':'';
 for(const x of document.getElementsByName('art-look'))x.checked=x.value===(entry?artUse().key:'');
 // A look of one's own can be changed right here, and drawn with another of its files or with none.
 const mine=!!entry&&ownLooks.includes(entry),files=mine?loraOffers(entry):[],loras=JSON.stringify([files.length&&entry,files.map(f=>loraLabel(f,entry.name))]),list=el('artLora');
 el('artOwnRow').hidden=!mine;el('artLoraPick').hidden=!files.length;
 if(mine){nameEnds(el('artOwnName'),entry.name);el('artEdit').title='編輯「'+entry.name+'」';}
 if(artShownLoras!==loras){artShownLoras=loras;list.replaceChildren(...(files.length?[...files,'']:[]).map(file=>{
  const o=new Option(file?loraLabel(file,entry.name):'不使用',file);return file?sample(o,file,entry):o;
 }));}
 if(files.length){const file=artAs(entry).lora??'';list.value=file;if(file)samples.set(list,samples.get(list.selectedOptions[0]));else samples.delete(list);}
 const keys=entry?artKeys():[],shape=JSON.stringify([artUse().key,keys]);
 if(artShownFields!==shape){
  artShownFields=shape;
  artFields.replaceChildren(...keys.map(key=>{const label=document.createElement('label'),input=styleField(key,artUse().values[key]);label.textContent=key;input.oninput=()=>setArt({...artUse(),values:{...artUse().values,[key]:input.value}});label.append(input);return label;}));
 }else for(const input of artFields.querySelectorAll('input'))if(document.activeElement!==input)input.value=artUse().values[input.dataset.key]??'';
 artFields.hidden=!keys.length;
 noctqHome.dress();
 el('artNote').textContent=now?.problem??(!now?usesText()?'選一種畫風，提示詞照平常寫就好。':'改圖時維持這張圖原本的樣子。選一種畫風，整張圖就會重新畫成它。':(artUse().key==='once'?'這個畫風沒有儲存，只用這一次。':'')+(now.gaps?'空格會照你的句子自己補：'+now.gaps.join('、')+'。也可以先填。':'')+(usesText()?(shown?backdropNow()?'透明背景和無縫圖樣只用畫風的文字。':'會附上 '+shown+' 張參考圖。':'')+(artAlone()?'可以不寫提示詞。':''):(regionFile?'只重畫選區，選區外不變。':wearsArt()?'這張圖已經是這個畫風，改圖時會維持。要整張重畫，再點一次它。':'整張圖會重新畫成這個畫風。')+(artAlone()?'可以不寫提示詞。':'')+(shown?'改圖只用畫風的文字，不附參考圖。':'')));
}
// One input of a template. The field 畫風 offers the names of the list.
function styleField(key,value=''){
 const input=document.createElement('input');input.type='text';input.autocomplete='off';input.dataset.key=key;input.value=value;
 if(key==='畫風'||key==='風格')input.setAttribute('list','artNames');
 return input;
}
// ComfyUI may still be starting, so the open menu asks until there is an answer.
let menuTurn=0;
artMenu.addEventListener('toggle',async()=>{
 const turn=++menuTurn;if(!artMenu.open)return;
 artOrder=artUsed();renderArt();void readOwnLooks().catch(()=>{});
 while(artMenu.open&&turn===menuTurn){const read=await readTrained();renderArt();if(read)return;await new Promise(ok=>setTimeout(ok,2000));}
});
// A picture that has this shape already cannot grow to it.
el('thumb1').addEventListener('load',()=>{
 if(slots[0]?.waits)return;
 for(const o of size.options)o.disabled=!!o.value&&!!presets[preset.value]?.edit_side&&!extendSize(presets[preset.value],...baseSize(),o.value);
 if(size.selectedOptions[0]?.disabled){size.value='';controls(true);}
});
const examples=el('exampleMenu');
const pops=[...document.querySelectorAll('details.pop')];
document.addEventListener('close',()=>{for(const p of pops)if(p.back){p.back=false;if(document.activeElement===document.body||!document.activeElement?.checkVisibility())p.querySelector('summary').focus({preventScroll:true});}},true);
document.addEventListener('pointerdown',e=>{if(!document.querySelector('dialog[open]'))for(const p of pops)if(p.open&&!p.contains(e.target))p.open=false;});
for(const p of pops){
 p.addEventListener('toggle',()=>{if(p.open)for(const other of pops)if(other!==p&&!other.contains(p))other.open=false;});
 // A menu gives way to the dialog it opened, and gets the focus back afterwards.
 p.addEventListener('click',e=>{if(e.target.closest('[aria-haspopup=dialog]')){p.open=false;p.back=true;}});
 p.addEventListener('keydown',e=>{if(e.key==='Escape'&&p.open&&!e.defaultPrevented){e.preventDefault();p.open=false;p.querySelector('summary').focus();}});
}
// The bubble of an i, and of a file that can be seen before it is chosen. It opens under the mouse, with the keyboard and on a tap, and it lies above menus and dialogs.
{
 const bubble=document.createElement('div');bubble.id='tipBubble';bubble.popover='manual';bubble.setAttribute('aria-hidden','true');
 let shown=null,leaving;
 const at=e=>e.target.closest?.('.tip,.sample');
 const hide=()=>{clearTimeout(leaving);if(shown){shown=null;bubble.remove();}};
 const show=icon=>{
  clearTimeout(leaving);if(shown===icon)return;
  const seen=samples.get(icon),place=()=>{if(shown!==icon)return;
  const a=icon.getBoundingClientRect(),b=bubble.getBoundingClientRect(),gap=4,edge=8;
  // Beside a list, so the other choices stay in view.
  const right=a.right+12,side=icon.localName!=='option'?-1:right+b.width+edge<=innerWidth?right:a.left-12-b.width;
  bubble.style.left=(side>=edge?side:Math.max(edge,Math.min(a.left+a.width/2-b.width/2,innerWidth-b.width-edge)))+'px';
  bubble.style.top=(side>=edge?Math.max(edge,Math.min(a.top+a.height/2-b.height/2,innerHeight-b.height-edge)):a.top-gap-b.height>=edge?a.top-gap-b.height:a.bottom+gap)+'px';};
  hide();shown=icon;bubble.classList.toggle('seen',!!seen);bubble.textContent=seen?seen.words():icon.getAttribute('aria-label').slice(TIP.length);
  const lay=()=>{(icon.closest('dialog')??document.body).append(bubble);bubble.showPopover();place();};
  if(bubble.textContent)lay();
  void seen?.pictures().then(async urls=>{
   const row=document.createElement('div');row.append(...urls.map(src=>{const img=new Image();img.alt='';img.src=src;return img;}));
   await Promise.allSettled([...row.children].map(x=>x.decode()));for(const x of [...row.children])if(!x.naturalWidth)x.remove();
   if(shown!==icon||!row.childElementCount)return;
   bubble.prepend(row);if(bubble.isConnected)place();else lay();
  });
 };
 document.addEventListener('pointerover',e=>{if(e.pointerType==='mouse'){if(at(e))show(at(e));else if(bubble.contains(e.target))clearTimeout(leaving);}});
 document.addEventListener('pointerout',e=>{if(e.pointerType==='mouse'&&shown&&(at(e)===shown||bubble.contains(e.target))){clearTimeout(leaving);leaving=setTimeout(hide,150);}});
 document.addEventListener('focusin',e=>{const icon=at(e);if(icon&&e.target.matches(':focus-visible'))show(icon);else if(shown&&!icon)hide();});
 document.addEventListener('click',e=>{const icon=at(e);if(icon&&samples.has(icon)){hide();if(e.pointerType==='touch')show(icon.closest('select')??icon);}else if(icon){e.preventDefault();if(shown===icon&&e.pointerType!=='mouse')hide();else show(icon);}});
 document.addEventListener('pointerdown',e=>{if(shown&&at(e)!==shown&&!bubble.contains(e.target))hide();},true);
 document.addEventListener('change',()=>{if(shown?.localName==='option')hide();},true);
 // The first Escape only closes the bubble. The menu or dialog around it stays.
 document.addEventListener('keydown',e=>{if(shown&&e.key==='Escape'){e.preventDefault();e.stopPropagation();hide();}},true);
 document.addEventListener('scroll',e=>{if(shown&&e.target!==bubble)hide();},true);
 addEventListener('resize',hide);
}
// What was there comes back with one touch.
function takeExample(text){if(prompt.value.trim())replacePrompt(text,'已帶入範例。',null);else{prompt.value=text;prompt.dispatchEvent(new Event('input'));}if(studio.home())openSet(false);caret();}
el('realExample').onclick=()=>{
 examples.open=false;
 takeExample('A photorealistic full-body photograph of a woman in her twenties with long wavy blonde hair, blonde eyelashes and large blue eyes. She has very large fennec fox ears and a big fluffy fox tail. She wears a pink sweater, an oversized black winter coat with gold trim, a long blue maxi skirt and a red scarf. She sits beside a campfire in the wilderness at night, playing an acoustic guitar. Warm firelight falls on her face, and the Milky Way fills the sky above her.');
};
const testSeed=el('testSeed');
// A dot on 進階 when something in there differs from the defaults.
const deepChanged=()=>testSeed.value!==''||wantedNegative!==null&&wantedNegative!==negativePrompt||!!PAGE.turboLora&&!allSteps;
function markExtras(){examples.classList.toggle('changed',!!backdropNow()||deepChanged());}
// A field that has to be looked at may be behind several doors.
el('form').addEventListener('invalid',e=>reveal(e.target),true); // The browser says nothing about a field that is put away.
function reveal(node){studio.make(true);if(el('setBox').contains(node))openSet(true);for(let d=node.closest('details');d;d=d.parentElement.closest('details'))d.open=true;}
function renderSeed(){
 const fixed=testSeed.value!=='',summary=el('seedSummary');
 summary.textContent=fixed?'種子 · 固定 '+testSeed.value:'種子 · 每張隨機';
 el('draftNote').textContent=fixed?'種子固定 '+testSeed.value:'';markExtras();
}
testSeed.oninput=()=>{touchComposer();noctqChain.borrow(false);renderSeed();};
el('seed42').onclick=()=>{touchComposer();testSeed.value='42';noctqChain.borrow(false);renderSeed();};
el('seedClear').onclick=()=>{touchComposer();testSeed.value='';noctqChain.borrow(false);renderSeed();};
el('example').onclick=()=>{
 examples.open=false;
 takeExample(intent==='style'?'一艘黃色獨木舟停在平靜湖面，遠處是山脈，畫面不出現人物。':slots[1]?'以 pic1 為底，保留構圖和背景。只套用 pic2 的毛色，保留光線與紋理。':slots[0]?'只把狐狸改成趴著休息，保留倒木、秋林構圖和原本光線。':'寫實野生動物攝影。紅狐站在畫面右側、左側留霧林；清晨側逆光，毛髮清晰，遠景柔焦。');
};
function scrollCompose(){studio?.library(false);caret();prompt.scrollIntoView({block:'nearest',behavior:'instant'});}
